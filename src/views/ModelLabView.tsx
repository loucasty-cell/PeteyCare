import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Database,
  Download,
  GitCompareArrows,
  Layers,
  Plus,
  Shuffle,
  Trash2,
  Upload,
} from 'lucide-react';
import { useLab } from '../store/LabContext';
import { usePlatform } from '../store/PlatformContext';
import { parseSafeJsonResponse } from '../lib/safeJsonFetch';
import { compareRuleVersions, getSpeciesById } from '../engine/careEngine';
import {
  CleaningDisposition,
  CleaningIssue,
  EvidenceKind,
} from '../types/lab';
import {
  AnnotationTask,
  TaskFilterState,
} from '../types/annotation';
import {
  applyStratifiedSplit,
  auditPeteyPlantManifest,
  buildCocoExport,
  buildHybridMultimodalJsonlExport,
  buildLabelStudioExport,
  buildPeteyPlantManifestJsonl,
  buildTasksFromDetections,
  buildYoloCsvExport,
  generateFixtureDatasetBatch,
  loadAnnotationTasks,
  parseImportedDatasetText,
  saveAnnotationTasks,
  triggerTextDownload,
} from '../store/datasetDb';
import { triggerJsonDownload } from '../store/storage';
import {
  PageHeader,
  SegmentedControl,
  UrgencyTag,
} from '../components/UiPrimitives';
import { AnnotationStudioPanel } from '../components/AnnotationStudioPanel';
import { DatasetAnalyticsPanel } from '../components/DatasetAnalyticsPanel';
import { HybridTestingPanel } from '../components/HybridTestingPanel';
import { McpConsolePanel } from '../components/McpConsolePanel';

export type LabTab = 'studio' | 'analytics' | 'training' | 'rules' | 'mcp';

const INITIAL_FILTER: TaskFilterState = {
  search: '',
  status: 'all',
  split: 'all',
  speciesId: 'all',
  diseaseId: 'all',
  sortBy: 'default',
  disagreementOnly: false,
  lowConfidenceOnly: false,
  confusionPair: null,
};

interface ModelLabViewProps {
  forcedTab?: LabTab;
  onTabChange?: (tab: LabTab) => void;
  hideHeaderTabs?: boolean;
}

export const ModelLabView: React.FC<ModelLabViewProps> = ({
  forcedTab,
  onTabChange,
  hideHeaderTabs = false,
}) => {
  const {
    activePlant,
    trials,
    detections,
    evaluations,
    addEvaluation,
    cleaningRecords,
    addCleaningRecord,
    updateCleaningDisposition,
    exportModelRecordsJson,
    compareTargetTrialId,
    setCompareTargetTrialId,
  } = useLab();
  const { setLabTasksCached } = usePlatform();

  const [internalTab, setInternalTab] = useState<LabTab>(() =>
    compareTargetTrialId !== 'current' ? 'rules' : 'studio'
  );
  const activeTab = forcedTab ?? internalTab;
  const setActiveTab = useCallback(
    (next: LabTab) => {
      setInternalTab(next);
      onTabChange?.(next);
    },
    [onTabChange]
  );

  const lastCompareTargetRef = useRef(compareTargetTrialId);
  useEffect(() => {
    if (
      compareTargetTrialId !== lastCompareTargetRef.current &&
      compareTargetTrialId !== 'current'
    ) {
      setActiveTab('rules');
    }
    lastCompareTargetRef.current = compareTargetTrialId;
  }, [compareTargetTrialId, setActiveTab]);

  // Big-Data IndexedDB Annotation Dataset State + 20-step Undo Stack
  const [tasks, setTasks] = useState<AnnotationTask[]>([]);
  const [undoStack, setUndoStack] = useState<AnnotationTask[][]>([]);
  const [dbLoaded, setDbLoaded] = useState(false);
  const [dbStatusText, setDbStatusText] = useState('Loading workspace…');
  const [dbWarning, setDbWarning] = useState<string | null>(null);
  const [filter, setFilter] = useState<TaskFilterState>(INITIAL_FILTER);
  const [pipelineMsg, setPipelineMsg] = useState<string | null>(null);
  const [fixtureSeedCounter, setFixtureSeedCounter] = useState(1);
  const manualSeqRef = useRef(1);
  const saveTimerRef = useRef<number | null>(null);
  const fileUploadRef = useRef<HTMLInputElement | null>(null);

  const commitTasksWithUndo = useCallback(
    (updater: (prev: AnnotationTask[]) => AnnotationTask[]) => {
      setTasks((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        setUndoStack((hist) => [prev, ...hist].slice(0, 20));
        return next;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setUndoStack((hist) => {
      if (hist.length === 0) return hist;
      const [previousSnapshot, ...rest] = hist;
      setTasks(previousSnapshot);
      return rest;
    });
  }, []);

  // Hydrate big dataset asynchronously from IndexedDB without blocking first paint
  useEffect(() => {
    let cancelled = false;
    loadAnnotationTasks().then(({ tasks: loaded, error }) => {
      if (cancelled) return;
      if (error) setDbWarning(error);
      if (loaded.length > 0) {
        setTasks(loaded);
        setDbStatusText('Saved');
      } else {
        const fromLens = buildTasksFromDetections(detections, []);
        setTasks(fromLens);
        setDbStatusText(fromLens.length > 0 ? 'Synced from Lens' : 'Ready');
      }
      setDbLoaded(true);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced offline cache persistence + server mirror sync
  useEffect(() => {
    if (!dbLoaded) return;
    setDbStatusText('Saving…');
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      setLabTasksCached(tasks);
      saveAnnotationTasks(tasks).then((err) => {
        if (err) {
          setDbWarning(err);
          setDbStatusText('Unsaved session');
        } else {
          setDbStatusText('Saved');
        }
      });
      fetch('/api/lab/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tasks }),
      }).catch(() => {});
    }, 320);

    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [tasks, dbLoaded, setLabTasksCached]);

  const handleReloadFromMcpServer = useCallback(() => {
    fetch('/api/lab/state', { cache: 'no-store' })
      .then((r) => (r.ok ? parseSafeJsonResponse<{ tasks?: AnnotationTask[] }>(r) : null))
      .then((parsed) => {
        if (parsed?.ok && parsed.data && Array.isArray(parsed.data.tasks)) {
          setTasks(parsed.data.tasks);
          setDbStatusText('Refreshed');
        }
      })
      .catch(() => {});
  }, []);

  const handleUpdateTask = useCallback(
    (id: string, updater: (t: AnnotationTask) => AnnotationTask) => {
      commitTasksWithUndo((prev) => prev.map((t) => (t.id === id ? updater(t) : t)));
    },
    [commitTasksWithUndo]
  );

  const handleBulkUpdateTasks = useCallback(
    (ids: Set<string>, updater: (t: AnnotationTask) => AnnotationTask) => {
      commitTasksWithUndo((prev) => prev.map((t) => (ids.has(t.id) ? updater(t) : t)));
    },
    [commitTasksWithUndo]
  );

  const handleBulkDeleteTasks = useCallback(
    (ids: Set<string>) => {
      commitTasksWithUndo((prev) => prev.filter((t) => !ids.has(t.id)));
    },
    [commitTasksWithUndo]
  );

  const handleCreateBlankTask = useCallback((): AnnotationTask => {
    const now = new Date().toISOString();
    const seq = manualSeqRef.current++;
    const created: AnnotationTask = {
      id: `manual-${Date.now()}-${seq}`,
      sampleId: `petey-manual-${String(seq).padStart(4, '0')}`,
      source: 'manual',
      dataOrigin: 'observed',
      humanReviewed: false,
      rightsReview: 'unreviewed',
      domain: 'indoor',
      originalPhoto: true,
      captureContext: 'Manual studio entry — attach an original photo and verify species, symptoms, and container hydrology',
      split: 'unassigned',
      status: 'unlabeled',
      qualityIssue: 'none',
      preAnnotation: null,
      groundTruthSpeciesId: null,
      diseaseLabel: 'healthy',
      diseaseSeverity: 'none',
      substrateMeta: {
        soilMixType: 'chunky-aroid',
        hasStoneLayer: false,
        hasCarbonLayer: false,
        carbonMaterial: 'none',
        hasDrainageHole: true,
      },
      symptomTags: ['Healthy'],
      boxes: [],
      annotatorNote: '',
      createdAt: now,
      annotatedAt: null,
      revisionCount: 0,
    };
    commitTasksWithUndo((prev) => [created, ...prev]);
    return created;
  }, [commitTasksWithUndo]);

  const handleBatchAddPhotoTasks = useCallback(
    (items: Array<{ fileName: string; dataUrl: string }>): number => {
      const now = new Date().toISOString();
      const stamp = Date.now();
      const created: AnnotationTask[] = items.map((item, idx) => {
        const cleanBase = item.fileName
          .replace(/\.[^.]+$/, '')
          .replace(/[^a-zA-Z0-9_-]/g, '-')
          .slice(0, 32);
        return {
          id: `photo-${stamp}-${idx}`,
          sampleId: `${cleanBase || 'plant-photo'}-${String(idx + 1).padStart(3, '0')}`,
          source: 'file-import',
          dataOrigin: 'observed',
          humanReviewed: false,
          rightsReview: 'unreviewed',
          domain: 'indoor',
          originalPhoto: true,
          imageDataUrl: item.dataUrl,
          imageFileName: item.fileName,
          captureContext: `Uploaded original specimen photo (${item.fileName})`,
          split: 'unassigned',
          status: 'unlabeled',
          qualityIssue: 'none',
          preAnnotation: null,
          groundTruthSpeciesId: null,
          diseaseLabel: 'healthy',
          diseaseSeverity: 'none',
          substrateMeta: {
            soilMixType: 'chunky-aroid',
            hasStoneLayer: false,
            hasCarbonLayer: false,
            carbonMaterial: 'none',
            hasDrainageHole: true,
          },
          symptomTags: ['Healthy'],
          boxes: [],
          annotatorNote: '',
          createdAt: now,
          annotatedAt: null,
          revisionCount: 0,
        };
      });
      if (created.length > 0) {
        commitTasksWithUndo((prev) => [...created, ...prev]);
      }
      return created.length;
    },
    [commitTasksWithUndo]
  );

  const handleImportFromLens = useCallback((): number => {
    const fresh = buildTasksFromDetections(detections, tasks);
    if (fresh.length > 0) {
      commitTasksWithUndo((prev) => [...fresh, ...prev]);
    }
    return fresh.length;
  }, [detections, tasks, commitTasksWithUndo]);

  const handleLoadFixtureBatch = useCallback(
    (count: number) => {
      const batch = generateFixtureDatasetBatch(count, fixtureSeedCounter);
      setFixtureSeedCounter((c) => c + 1);
      commitTasksWithUndo((prev) => [...batch, ...prev]);
      setPipelineMsg(
        `Appended ${count.toLocaleString()} synthetic stress-test fixtures (dataOrigin="synthetic", hard-blocked from PeteyPlant Gold release manifests).`
      );
    },
    [fixtureSeedCounter, commitTasksWithUndo]
  );

  const handleDatasetFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const { tasks: parsed, error } = parseImportedDatasetText(file.name, text);
      if (error) {
        setPipelineMsg(error);
      } else {
        commitTasksWithUndo((prev) => [...parsed, ...prev]);
        setPipelineMsg(
          `Imported ${parsed.length.toLocaleString()} annotation tasks from ${file.name}.`
        );
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleAutoStratifiedSplit = (trainRatio: number, valRatio: number) => {
    const { updated, splitCounts } = applyStratifiedSplit(tasks, trainRatio, valRatio);
    commitTasksWithUndo(() => updated);
    setPipelineMsg(
      `Applied stratified anti-leakage split: Train ${splitCounts.train.toLocaleString()} · Val ${splitCounts.val.toLocaleString()} · Test ${splitCounts.test.toLocaleString()} · Unassigned ${splitCounts.unassigned.toLocaleString()}.`
    );
  };

  const handleRecordMismatchToCleaning = useCallback(
    (task: AnnotationTask) => {
      const pred = task.preAnnotation
        ? getSpeciesById(task.preAnnotation.speciesId).commonName
        : 'None';
      const gt = task.groundTruthSpeciesId
        ? getSpeciesById(task.groundTruthSpeciesId).commonName
        : 'Unlabeled';
      addCleaningRecord(
        task.sampleId,
        'Label mismatch',
        `Annotation Studio mismatch: predicted ${pred} vs. ground truth ${gt}`,
        task.linkedDetectionId ?? null
      );
    },
    [addCleaningRecord]
  );

  const handleDrillDownConfusion = useCallback(
    (predicted: string, actual: string) => {
      setFilter({
        ...INITIAL_FILTER,
        confusionPair: { predicted, actual },
      });
      setActiveTab('studio');
    },
    [setActiveTab]
  );

  const handleDrillDownDisease = useCallback(
    (diseaseId: string) => {
      setFilter({
        ...INITIAL_FILTER,
        diseaseId,
      });
      setActiveTab('studio');
    },
    [setActiveTab]
  );

  // Watering Rule Comparison Snapshot Selection (Active plant OR any frozen saved trial)
  const selectedTrial = useMemo(
    () => trials.find((t) => t.id === compareTargetTrialId) ?? null,
    [trials, compareTargetTrialId]
  );

  const comparedInput = selectedTrial ? selectedTrial.inputSnapshot : activePlant.input;
  const comparedLabel = selectedTrial
    ? `Frozen trial · ${selectedTrial.plantNameSnapshot} (${selectedTrial.dateLabel})`
    : `Current inputs · ${activePlant.name}`;
  const comparedSpecies = getSpeciesById(comparedInput.speciesId);

  const comparison = useMemo(
    () => compareRuleVersions(comparedInput, 'Local simulation'),
    [comparedInput]
  );

  // ML Evaluation Form State
  const [kind, setKind] = useState<EvidenceKind>('measured');
  const [modelRole, setModelRole] = useState<'baseline' | 'fine-tuned' | 'other'>('baseline');
  const [modelVersion, setModelVersion] = useState('');
  const [checkpointVersion, setCheckpointVersion] = useState('');
  const [datasetVersion, setDatasetVersion] = useState('');
  const [splitName, setSplitName] = useState('val');
  const [classCoverage, setClassCoverage] = useState('');
  const [decisionThreshold, setDecisionThreshold] = useState('70%');
  const [sampleSize, setSampleSize] = useState('');
  const [metric, setMetric] = useState('Top-1 accuracy');
  const [measuredResult, setMeasuredResult] = useState('');
  const [failureExample, setFailureExample] = useState('');
  const [notes, setNotes] = useState('');

  // Cleaning Queue Form State
  const [cleanSample, setCleanSample] = useState('');
  const [cleanIssue, setCleanIssue] = useState<CleaningIssue>('Duplicate');
  const [cleanNote, setCleanNote] = useState('');
  const [evalSavedMsg, setEvalSavedMsg] = useState<string | null>(null);
  const [cleanSavedMsg, setCleanSavedMsg] = useState<string | null>(null);

  const handleSaveEval = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modelVersion.trim() || !datasetVersion.trim() || !notes.trim()) return;
    addEvaluation({
      kind,
      modelRole,
      modelVersion: modelVersion.trim(),
      checkpointVersion: checkpointVersion.trim(),
      datasetVersion: datasetVersion.trim(),
      splitName: splitName.trim() || 'unspecified',
      classCoverage: classCoverage.trim(),
      decisionThreshold: decisionThreshold.trim(),
      sampleSize: sampleSize.trim(),
      metric: metric.trim(),
      measuredResult: measuredResult.trim(),
      failureExample: failureExample.trim(),
      linkedDetectionId: null,
      notes: notes.trim(),
    });
    setEvalSavedMsg(`Saved ${kind} record for ${modelVersion.trim()}.`);
    setModelVersion('');
    setCheckpointVersion('');
    setMeasuredResult('');
    setFailureExample('');
    setNotes('');
  };

  const handleAddClean = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cleanSample.trim()) return;
    addCleaningRecord(cleanSample, cleanIssue, cleanNote);
    setCleanSavedMsg(`Added ${cleanSample.trim()} to cleaning queue.`);
    setCleanSample('');
    setCleanNote('');
  };

  const measuredBaseline = evaluations.filter(
    (e) =>
      e.kind === 'measured' &&
      e.modelRole === 'baseline' &&
      e.measuredResult !== '' &&
      e.sampleSize !== ''
  );
  const measuredFineTuned = evaluations.filter(
    (e) =>
      e.kind === 'measured' &&
      e.modelRole === 'fine-tuned' &&
      e.measuredResult !== '' &&
      e.sampleSize !== ''
  );
  const hasComparableModelPair =
    measuredBaseline.length > 0 && measuredFineTuned.length > 0;

  const manifestAudit = useMemo(() => auditPeteyPlantManifest(tasks), [tasks]);

  const tabHeaders: Record<LabTab, { kicker: string; title: string; description: string }> = {
    studio: {
      kicker: 'Detection & labeling workbench',
      title: 'Annotation Studio',
      description:
        'Annotate original specimen photos, draw symptom ROI boxes, verify container hydrology metadata, and adjudicate MCP proposals.',
    },
    analytics: {
      kicker: 'Dataset quality & error diagnostics',
      title: 'Dataset Analytics',
      description:
        'Inspect provenance readiness, per-species F1, confusion pairs, and symptom distributions across all annotation tasks.',
    },
    training: {
      kicker: 'Multimodal benchmarks & training exports',
      title: 'Hybrid & Training Pipeline',
      description:
        'Benchmark hybrid visual + telemetry pipelines, apply stratified anti-leakage splits, and export standard ML packages.',
    },
    rules: {
      kicker: 'Deterministic care rules (separate from species ML)',
      title: 'Watering Rule Comparison',
      description:
        'Compare Baseline and Candidate deterministic rule versions side by side against the active specimen or any frozen saved trial.',
    },
    mcp: {
      kicker: 'Proposal-only AI agent governance',
      title: 'MCP Server Console',
      description:
        'Inspect and invoke the 16-tool proposal-only MCP endpoint while keeping human approval strictly enforced on Gold labels.',
    },
  };

  const currentMeta = tabHeaders[activeTab];

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={currentMeta.kicker}
        title={currentMeta.title}
        description={currentMeta.description}
        action={
          !hideHeaderTabs ? (
            <SegmentedControl
              ariaLabel="Model Lab workspace view"
              options={[
                {
                  value: 'studio',
                  label: `Studio (${tasks.length.toLocaleString()})`,
                },
                { value: 'analytics', label: 'Analytics' },
                { value: 'training', label: 'Hybrid & Training' },
                { value: 'rules', label: 'Watering Rules' },
                { value: 'mcp', label: 'MCP Server' },
              ]}
              value={activeTab}
              onChange={setActiveTab}
            />
          ) : undefined
        }
      />

      {dbWarning && (
        <div
          role="alert"
          className="px-4 py-3 rounded-[10px] bg-[#F5E9CE] border border-[#E2CCA0] type-meta font-medium text-[#6B4A14] flex items-center justify-between gap-3"
        >
          <span>{dbWarning}</span>
          <button
            type="button"
            onClick={() => setDbWarning(null)}
            className="type-label text-[#6B4A14] underline whitespace-nowrap cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: LABEL STUDIO ANNOTATION WORKSPACE */}
      {activeTab === 'studio' && (
        <AnnotationStudioPanel
          tasks={tasks}
          filter={filter}
          onFilterChange={setFilter}
          onUpdateTask={handleUpdateTask}
          onBulkUpdateTasks={handleBulkUpdateTasks}
          onBulkDeleteTasks={handleBulkDeleteTasks}
          onCreateBlankTask={handleCreateBlankTask}
          onBatchAddPhotoTasks={handleBatchAddPhotoTasks}
          onImportFromLens={handleImportFromLens}
          onLoadFixtureBatch={handleLoadFixtureBatch}
          onRecordMismatchToCleaning={handleRecordMismatchToCleaning}
          onUndo={handleUndo}
          canUndo={undoStack.length > 0}
          dbStatusText={dbStatusText}
        />
      )}

      {/* TAB 2: DATASET ANALYTICS, F1 & CONFUSION MATRIX */}
      {activeTab === 'analytics' && (
        <DatasetAnalyticsPanel
          tasks={tasks}
          onDrillDownConfusion={handleDrillDownConfusion}
          onDrillDownDisease={handleDrillDownDisease}
        />
      )}

      {/* TAB 3: HYBRID MULTIMODAL TESTING, TRAINING PIPELINE, EXPORTS & CLEANING */}
      {activeTab === 'training' && (
        <div className="space-y-6">
          <HybridTestingPanel tasks={tasks} />

          {/* Big-Data Import, Stratified Split & ML Export Bar */}
          <section className="mac-panel p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#DBDCD3]">
              <div>
                <p className="type-meta font-semibold text-[#425048]">
                  Dataset ingestion, grouped splits &amp; PeteyPlant Gold release gate
                </p>
                <h2 className="mt-1 type-section-title text-[#141E18]">
                  PeteyCare training dataset pipeline
                </h2>
                <p className="type-body text-[#425048] mt-1">
                  Virtualizes thousands of tasks smoothly while hard-blocking synthetic fixtures from downstream PeteyPlant Gold manifests.
                </p>
              </div>
              <span className="type-data text-[13px] text-[#425048]">
                {tasks.length.toLocaleString()} total samples · {dbStatusText}
              </span>
            </div>

            {/* Live PeteyPlant Gold Manifest Gate Summary */}
            <div
              className={`p-4 rounded-[10px] border type-meta flex flex-wrap items-center justify-between gap-3 ${
                manifestAudit.releaseBlocked
                  ? 'bg-[#F7DFDA] border-[#E5B9B0] text-[#8A2B24]'
                  : 'bg-[#E3ECE0] border-[#C6D7C2] text-[#173626]'
              }`}
            >
              <div className="space-y-1 max-w-2xl">
                <p className="type-label text-current">
                  PeteyPlant Gold Manifest Gate (
                  <span className="type-data text-[13px]">{manifestAudit.taxonomyVersion}</span>):{' '}
                  {manifestAudit.releaseBlocked
                    ? `BLOCKED (${manifestAudit.eligibleCount} eligible / ${manifestAudit.blockedCount} blocked)`
                    : `READY (${manifestAudit.eligibleCount} verified indoor rows)`}
                </p>
                {manifestAudit.blockers.length > 0 && (
                  <p className="type-meta text-current">
                    Primary blocker: {manifestAudit.blockers[0]}
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={manifestAudit.releaseBlocked}
                onClick={() => {
                  const { audit, jsonl } = buildPeteyPlantManifestJsonl(tasks);
                  if (!audit.releaseBlocked) {
                    triggerTextDownload(
                      'peteyplant-gold-manifest.jsonl',
                      jsonl,
                      'application/x-ndjson'
                    );
                  }
                }}
                className="mac-button-primary px-3.5 py-2 rounded-lg type-label whitespace-nowrap cursor-pointer disabled:opacity-40"
              >
                Export Gold Manifest JSONL
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* 1. Ingestion & Stress Batch */}
              <div className="p-4 rounded-[10px] bg-[#F4F3EE] border border-[#DBDCD3] space-y-3">
                <div className="flex items-center gap-2 type-card-title text-[#141E18]">
                  <Upload className="w-4 h-4 text-[#224434]" aria-hidden="true" />
                  <span>Import or benchmark dataset</span>
                </div>
                <p className="type-body text-[#425048]">
                  Import CSV, JSON, or JSONL labeling tables, or append a clearly labeled synthetic fixture batch to test big-data performance.
                </p>
                <input
                  ref={fileUploadRef}
                  type="file"
                  accept=".json,.jsonl,.csv"
                  onChange={handleDatasetFileUpload}
                  className="hidden"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => fileUploadRef.current?.click()}
                    className="mac-button-primary px-3 py-1.5 rounded-lg type-label whitespace-nowrap cursor-pointer"
                  >
                    Import CSV / JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLoadFixtureBatch(500)}
                    className="mac-button-secondary px-3 py-1.5 rounded-lg type-label whitespace-nowrap cursor-pointer"
                  >
                    +500 fixtures
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLoadFixtureBatch(2500)}
                    className="mac-button-secondary px-3 py-1.5 rounded-lg type-label whitespace-nowrap cursor-pointer"
                  >
                    +2,500 fixtures
                  </button>
                </div>
              </div>

              {/* 2. Stratified Anti-Leakage Split */}
              <div className="p-4 rounded-[10px] bg-[#F4F3EE] border border-[#DBDCD3] space-y-3">
                <div className="flex items-center gap-2 type-card-title text-[#141E18]">
                  <Shuffle className="w-4 h-4 text-[#224434]" aria-hidden="true" />
                  <span>Stratified anti-leakage split</span>
                </div>
                <p className="type-body text-[#425048]">
                  Balances every species across Train / Val / Test while locking duplicate sample IDs into a single split to prevent data leakage.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleAutoStratifiedSplit(0.7, 0.15)}
                    className="mac-button-secondary px-3 py-1.5 rounded-lg type-label whitespace-nowrap cursor-pointer"
                  >
                    Split 70 / 15 / 15
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAutoStratifiedSplit(0.8, 0.1)}
                    className="mac-button-secondary px-3 py-1.5 rounded-lg type-label whitespace-nowrap cursor-pointer"
                  >
                    Split 80 / 10 / 10
                  </button>
                  {tasks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setTasks([]);
                        setPipelineMsg('Cleared local annotation dataset.');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#F7DFDA] border border-[#E5B9B0] text-[#8A2B24] type-label inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> Clear
                    </button>
                  )}
                </div>
              </div>

              {/* 3. Standard ML Format Exporters */}
              <div className="p-4 rounded-[10px] bg-[#F4F3EE] border border-[#DBDCD3] space-y-3">
                <div className="flex items-center gap-2 type-card-title text-[#141E18]">
                  <Download className="w-4 h-4 text-[#224434]" aria-hidden="true" />
                  <span>Export training package</span>
                </div>
                <p className="type-body text-[#425048]">
                  Download annotations, ROI bounding boxes, splits, and provenance in industry-standard ML formats.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      triggerTextDownload(
                        'petey-hybrid-multimodal.jsonl',
                        buildHybridMultimodalJsonlExport(tasks),
                        'application/x-ndjson'
                      )
                    }
                    className="mac-button-primary px-3 py-1.5 rounded-lg type-label whitespace-nowrap cursor-pointer"
                  >
                    Hybrid JSONL
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerJsonDownload(
                        'petey-label-studio.json',
                        buildLabelStudioExport(tasks)
                      )
                    }
                    className="mac-button-secondary px-3 py-1.5 rounded-lg type-label whitespace-nowrap cursor-pointer"
                  >
                    Label Studio JSON
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerJsonDownload('petey-coco.json', buildCocoExport(tasks))
                    }
                    className="mac-button-secondary px-3 py-1.5 rounded-lg type-label whitespace-nowrap cursor-pointer"
                  >
                    COCO JSON
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerTextDownload(
                        'petey-yolo-manifest.csv',
                        buildYoloCsvExport(tasks)
                      )
                    }
                    className="mac-button-secondary px-3 py-1.5 rounded-lg type-label whitespace-nowrap cursor-pointer"
                  >
                    YOLO CSV
                  </button>
                  <button
                    type="button"
                    onClick={exportModelRecordsJson}
                    className="mac-button-secondary px-3 py-1.5 rounded-lg type-label whitespace-nowrap cursor-pointer"
                  >
                    Eval JSON
                  </button>
                </div>
              </div>
            </div>

            {pipelineMsg && (
              <p
                role="status"
                className="px-4 py-2.5 rounded-[9px] bg-[#E3ECE0] border border-[#C6D7C2] type-meta font-semibold text-[#141E18]"
              >
                {pipelineMsg}
              </p>
            )}
          </section>

          {/* Baseline vs Fine-tuned measured evaluation comparison */}
          <section className="mac-panel p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#DBDCD3]">
              <h3 className="type-card-title text-[#141E18] inline-flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#224434]" aria-hidden="true" />
                <span>Baseline vs. fine-tuned model comparison</span>
              </h3>
              <span className="type-meta text-[#425048]">
                Metrics display only when backed by recorded measured evaluations
              </span>
            </div>

            {!hasComparableModelPair ? (
              <p className="mt-3 type-body text-[#425048]">
                No comparable measured evaluation pair recorded yet. Log at least one{' '}
                <strong>Measured evaluation</strong> for a <strong>Baseline</strong> model and one
                for a <strong>Fine-tuned</strong> model (with sample size and split) below to
                compare them side by side.
              </p>
            ) : (
              <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                {[
                  { label: 'Latest baseline measured evaluation', item: measuredBaseline[0] },
                  { label: 'Latest fine-tuned measured evaluation', item: measuredFineTuned[0] },
                ].map(({ label, item }) => (
                  <div
                    key={item.id}
                    className="p-4 rounded-[10px] bg-[#F4F3EE] border border-[#DBDCD3] space-y-1.5"
                  >
                    <p className="type-meta font-semibold text-[#425048]">{label}</p>
                    <p className="type-data font-semibold text-[#141E18]">
                      {item.modelVersion}
                      {item.checkpointVersion ? ` (${item.checkpointVersion})` : ''}
                    </p>
                    <p className="type-kpi text-[22px] text-[#1E4332]">
                      {item.metric}: {item.measuredResult}
                    </p>
                    <p className="type-data text-[13px] text-[#29362E]">
                      Dataset {item.datasetVersion} · Split {item.splitName} · n={item.sampleSize}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* ML Evaluations Form + Log */}
            <section className="mac-panel p-6 lg:col-span-7 space-y-5">
              <form onSubmit={handleSaveEval} className="space-y-4">
                <div className="pb-3 border-b border-[#DBDCD3]">
                  <h3 className="type-card-title text-[#141E18]">
                    Record ML training run or evaluation
                  </h3>
                  <p className="type-meta text-[#425048] mt-1">
                    Distinguish manual notes, annotated Lens examples, and measured split evaluations.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <SegmentedControl
                    ariaLabel="Evidence kind"
                    options={[
                      { value: 'measured', label: 'Measured evaluation' },
                      { value: 'annotated', label: 'Annotated example' },
                      { value: 'manual', label: 'Manual note' },
                    ]}
                    value={kind}
                    onChange={setKind}
                  />

                  <SegmentedControl
                    ariaLabel="Model role"
                    options={[
                      { value: 'baseline', label: 'Baseline' },
                      { value: 'fine-tuned', label: 'Fine-tuned' },
                      { value: 'other', label: 'Other' },
                    ]}
                    value={modelRole}
                    onChange={setModelRole}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="ml-model"
                      className="block type-label text-[#141E18] mb-1"
                    >
                      Model version
                    </label>
                    <input
                      id="ml-model"
                      required
                      maxLength={100}
                      placeholder="e.g. mobilenetv3-plant-v1"
                      value={modelVersion}
                      onChange={(e) => setModelVersion(e.target.value)}
                      className="mac-input w-full px-3 py-1.5 type-data font-normal"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ml-ckpt"
                      className="block type-label text-[#141E18] mb-1"
                    >
                      Checkpoint version
                    </label>
                    <input
                      id="ml-ckpt"
                      maxLength={100}
                      placeholder="e.g. epoch-18-ema"
                      value={checkpointVersion}
                      onChange={(e) => setCheckpointVersion(e.target.value)}
                      className="mac-input w-full px-3 py-1.5 type-data font-normal"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ml-dataset"
                      className="block type-label text-[#141E18] mb-1"
                    >
                      Dataset version
                    </label>
                    <input
                      id="ml-dataset"
                      required
                      maxLength={100}
                      placeholder="e.g. petey-indoor-v2.1"
                      value={datasetVersion}
                      onChange={(e) => setDatasetVersion(e.target.value)}
                      className="mac-input w-full px-3 py-1.5 type-data font-normal"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ml-split"
                      className="block type-label text-[#141E18] mb-1"
                    >
                      Split & sample size
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        id="ml-split"
                        maxLength={40}
                        placeholder="val / test"
                        value={splitName}
                        onChange={(e) => setSplitName(e.target.value)}
                        className="mac-input w-full px-2.5 py-1.5 type-data font-normal"
                      />
                      <input
                        aria-label="Sample size"
                        type="number"
                        min={1}
                        placeholder="n samples"
                        value={sampleSize}
                        onChange={(e) => setSampleSize(e.target.value)}
                        className="mac-input w-full px-2.5 py-1.5 type-data font-normal"
                      />
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="ml-coverage"
                      className="block type-label text-[#141E18] mb-1"
                    >
                      Class coverage
                    </label>
                    <input
                      id="ml-coverage"
                      maxLength={120}
                      placeholder="e.g. 8/8 canonical species"
                      value={classCoverage}
                      onChange={(e) => setClassCoverage(e.target.value)}
                      className="mac-input w-full px-3 py-1.5 type-label font-normal"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ml-threshold"
                      className="block type-label text-[#141E18] mb-1"
                    >
                      Confidence threshold
                    </label>
                    <input
                      id="ml-threshold"
                      maxLength={60}
                      placeholder="e.g. 70% confirmation gate"
                      value={decisionThreshold}
                      onChange={(e) => setDecisionThreshold(e.target.value)}
                      className="mac-input w-full px-3 py-1.5 type-data font-normal"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ml-metric"
                      className="block type-label text-[#141E18] mb-1"
                    >
                      Metric
                    </label>
                    <input
                      id="ml-metric"
                      maxLength={80}
                      value={metric}
                      onChange={(e) => setMetric(e.target.value)}
                      className="mac-input w-full px-3 py-1.5 type-label font-normal"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ml-result"
                      className="block type-label text-[#141E18] mb-1"
                    >
                      Measured result (leave blank if unmeasured)
                    </label>
                    <input
                      id="ml-result"
                      maxLength={80}
                      placeholder="e.g. 88.4%"
                      value={measuredResult}
                      onChange={(e) => setMeasuredResult(e.target.value)}
                      className="mac-input w-full px-3 py-1.5 type-data font-normal"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="ml-failure"
                    className="block type-label text-[#141E18] mb-1"
                  >
                    Failure example (optional)
                  </label>
                  <input
                    id="ml-failure"
                    maxLength={180}
                    placeholder="e.g. Low-light Golden Pothos misclassified as Monstera"
                    value={failureExample}
                    onChange={(e) => setFailureExample(e.target.value)}
                    className="mac-input w-full px-3 py-1.5 type-label font-normal"
                  />
                </div>

                <div>
                  <label
                    htmlFor="ml-notes"
                    className="block type-label text-[#141E18] mb-1"
                  >
                    Evaluation notes
                  </label>
                  <textarea
                    id="ml-notes"
                    required
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Summarize augmentation, class balance, or observed failure modes..."
                    className="mac-input w-full px-3 py-2 type-label font-normal"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    className="mac-button-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-lg type-label whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>Save ML record</span>
                  </button>
                  {evalSavedMsg && (
                    <span role="status" className="type-meta font-semibold text-[#1E4332]">
                      {evalSavedMsg}
                    </span>
                  )}
                </div>
              </form>

              {/* Recorded ML Evidence List */}
              <div className="pt-4 border-t border-[#DBDCD3]">
                <p className="type-label text-[#141E18] mb-2">
                  Recorded evidence (<span className="type-data">{evaluations.length}</span>)
                </p>
                {evaluations.length === 0 ? (
                  <p className="type-body text-[#425048] py-3">
                    No ML evaluations recorded yet. You can also link reviewed scans directly from Detection Lens.
                  </p>
                ) : (
                  <div className="divide-y divide-[#ECECE5]">
                    {evaluations.map((ev) => (
                      <article key={ev.id} className="py-3.5 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="type-label text-[#141E18]">
                            <span className="type-data text-[13px]">{ev.modelVersion}</span>
                            {ev.checkpointVersion && (
                              <span className="type-data text-[13px] text-[#425048]">
                                {' '}
                                · {ev.checkpointVersion}
                              </span>
                            )}
                            {ev.measuredResult && (
                              <span className="text-[#1E4332]">
                                {' · '}
                                {ev.metric}:{' '}
                                <span className="type-data text-[13px]">{ev.measuredResult}</span>
                              </span>
                            )}
                          </p>
                          <span className="type-meta font-semibold text-[#425048]">
                            {ev.kind === 'measured'
                              ? 'Measured evaluation'
                              : ev.kind === 'annotated'
                                ? 'Annotated example'
                                : 'Manual entry'}
                            {ev.modelRole !== 'other' ? ` · ${ev.modelRole}` : ''}
                          </span>
                        </div>
                        <p className="type-data text-[13px] text-[#425048]">
                          Dataset {ev.datasetVersion} · Split {ev.splitName}
                          {ev.sampleSize ? ` · n=${ev.sampleSize}` : ''}
                          {ev.classCoverage ? ` · ${ev.classCoverage}` : ''}
                          {ev.decisionThreshold ? ` · Gate ${ev.decisionThreshold}` : ''}
                        </p>
                        <p className="type-body text-[#29362E]">{ev.notes}</p>
                        {ev.failureExample && (
                          <p className="type-meta font-semibold text-[#8F241E]">
                            Failure case: {ev.failureExample}
                          </p>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Data Cleaning Queue */}
            <section className="mac-panel p-6 lg:col-span-5 space-y-5">
              <form onSubmit={handleAddClean} className="space-y-3.5">
                <div className="pb-3 border-b border-[#DBDCD3]">
                  <h3 className="type-card-title text-[#141E18] inline-flex items-center gap-2">
                    <Database className="w-4 h-4 text-[#224434]" aria-hidden="true" />
                    <span>Data cleaning queue</span>
                  </h3>
                  <p className="type-meta text-[#425048] mt-1">
                    Track duplicates, label mismatches, leakage risks, and cleaning dispositions.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="clean-sample"
                    className="block type-label text-[#141E18] mb-1"
                  >
                    Sample ID
                  </label>
                  <input
                    id="clean-sample"
                    required
                    maxLength={100}
                    placeholder="e.g. img-pothos-112"
                    value={cleanSample}
                    onChange={(e) => setCleanSample(e.target.value)}
                    className="mac-input w-full px-3 py-1.5 type-data font-normal"
                  />
                </div>

                <div>
                  <label
                    htmlFor="clean-issue"
                    className="block type-label text-[#141E18] mb-1"
                  >
                    Issue category
                  </label>
                  <select
                    id="clean-issue"
                    value={cleanIssue}
                    onChange={(e) => setCleanIssue(e.target.value as CleaningIssue)}
                    className="mac-input w-full px-3 py-1.5 type-label font-normal"
                  >
                    <option value="Duplicate">Duplicate</option>
                    <option value="Label mismatch">Label mismatch</option>
                    <option value="Missing reading">Missing reading</option>
                    <option value="Leakage risk">Leakage risk</option>
                    <option value="Outlier">Outlier</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="clean-note"
                    className="block type-label text-[#141E18] mb-1"
                  >
                    Cleaning note (optional)
                  </label>
                  <input
                    id="clean-note"
                    maxLength={140}
                    placeholder="Reason or corrective action"
                    value={cleanNote}
                    onChange={(e) => setCleanNote(e.target.value)}
                    className="mac-input w-full px-3 py-1.5 type-label font-normal"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    className="mac-button-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-lg type-label whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>Add sample</span>
                  </button>
                  {cleanSavedMsg && (
                    <span role="status" className="type-meta font-semibold text-[#1E4332]">
                      {cleanSavedMsg}
                    </span>
                  )}
                </div>
              </form>

              <div className="pt-4 border-t border-[#DBDCD3]">
                <p className="type-label text-[#141E18] mb-2">
                  Queue items (<span className="type-data">{cleaningRecords.length}</span>)
                </p>
                {cleaningRecords.length === 0 ? (
                  <p className="type-body text-[#425048] py-3">
                    Cleaning queue is empty. Corrected Lens scans and Studio mismatches can be sent here in one click.
                  </p>
                ) : (
                  <div className="divide-y divide-[#ECECE5]">
                    {cleaningRecords.map((rec) => (
                      <div key={rec.id} className="py-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="type-data text-[13px] font-semibold text-[#141E18] break-all">
                            {rec.sample}
                          </span>
                          <span className="type-meta text-[#425048] shrink-0">{rec.issue}</span>
                        </div>
                        {rec.note && <p className="type-body text-[#29362E]">{rec.note}</p>}
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor={`disp-${rec.id}`}
                            className="type-meta font-semibold text-[#425048]"
                          >
                            Disposition
                          </label>
                          <select
                            id={`disp-${rec.id}`}
                            value={rec.status}
                            onChange={(e) =>
                              updateCleaningDisposition(
                                rec.id,
                                e.target.value as CleaningDisposition
                              )
                            }
                            className="mac-input px-2.5 py-1 type-label font-normal"
                          >
                            <option value="Pending">Pending</option>
                            <option value="Corrected">Corrected</option>
                            <option value="Excluded">Excluded</option>
                            <option value="Verified">Verified</option>
                          </select>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* TAB 4: WATERING RULE VERSION COMPARISON (SEPARATE FROM SPECIES ML) */}
      {activeTab === 'rules' && (
        <section className="mac-panel overflow-hidden">
          <div className="p-5 sm:p-6 border-b border-[#DBDCD3] bg-[#F4F3EE] flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <p className="type-meta font-semibold text-[#425048]">
                Watering rules · Deterministic simulator comparison (separate from species ML)
              </p>
              <h2 className="mt-1 type-section-title text-[#141E18]">
                Rule version comparison (Baseline vs. Candidate)
              </h2>
              <p className="type-body text-[#425048] mt-1">
                Both versions run on the identical input snapshot below. Source: Local deterministic simulation.
              </p>
            </div>

            <div className="min-w-[260px]">
              <label
                htmlFor="compare-snapshot-select"
                className="block type-label text-[#141E18] mb-1"
              >
                Input snapshot
              </label>
              <select
                id="compare-snapshot-select"
                value={selectedTrial ? selectedTrial.id : 'current'}
                onChange={(e) => setCompareTargetTrialId(e.target.value)}
                className="mac-input w-full px-3 py-2 type-label font-normal"
              >
                <option value="current">
                  Current active plant ({activePlant.name} —{' '}
                  {getSpeciesById(activePlant.speciesId).commonName})
                </option>
                {trials.map((t) => (
                  <option key={t.id} value={t.id}>
                    Frozen trial: {t.plantNameSnapshot} · {t.speciesNameSnapshot} ({t.dateLabel})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="px-6 py-3.5 border-b border-[#DBDCD3] bg-[#FCFBF8] type-meta text-[#29362E] flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="type-label text-[#141E18]">{comparedLabel}</span>
            <span>
              Species: {comparedSpecies.commonName} (
              <span className="type-data text-[13px]">{comparedSpecies.id}</span>)
            </span>
            <span>
              Moisture:{' '}
              <span className="type-data text-[13px]">
                {comparedInput.moisture === '' ? 'Unknown' : `${comparedInput.moisture}%`}
              </span>
            </span>
            <span>
              Mix: <span className="type-data text-[13px]">{comparedInput.mix || 'Unknown'}</span>
            </span>
            <span>
              Pot:{' '}
              <span className="type-data text-[13px]">
                {comparedInput.pot === '' ? 'Unknown' : `${comparedInput.pot} L`}
              </span>
            </span>
            <span>
              Age:{' '}
              <span className="type-data text-[13px]">
                {comparedInput.age === '' ? 'Unknown' : `${comparedInput.age} h`}
              </span>
            </span>
            <span>Soil feel: {comparedInput.soil || 'Unknown'}</span>
            <span>Symptom: {comparedInput.symptom || 'Unknown'}</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#DBDCD3] type-meta font-semibold text-[#425048] bg-[#FCFBF8]">
                  <th className="py-3 pl-6 pr-3">Rule version</th>
                  <th className="py-3 px-3">Dry threshold</th>
                  <th className="py-3 px-3">Status & urgency</th>
                  <th className="py-3 px-3">Timing & action</th>
                  <th className="py-3 px-3">Trial amount (mL)</th>
                  <th className="py-3 pl-3 pr-6">Reasoning trace</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECECE5]">
                {[comparison.baseline, comparison.candidate].map((res) => (
                  <tr key={res.ruleVersion} className="align-top">
                    <td className="py-4 pl-6 pr-3 whitespace-nowrap">
                      <p className="type-label text-[#141E18]">{res.ruleVersion}</p>
                      <p className="type-data text-[13px] text-[#425048] mt-0.5">
                        {res.ruleVersion === 'Baseline' ? 'v1 · 55 mL/L' : 'v2 · 65 mL/L + mix'}
                      </p>
                    </td>
                    <td className="py-4 px-3 type-data font-semibold text-[#141E18] whitespace-nowrap">
                      {res.threshold}%
                    </td>
                    <td className="py-4 px-3">
                      <p className="type-label text-[#141E18]">{res.status}</p>
                      <div className="mt-1">
                        <UrgencyTag level={res.level} compact />
                      </div>
                    </td>
                    <td className="py-4 px-3 max-w-xs">
                      <p className="type-label text-[#141E18]">{res.action}</p>
                      <p className="type-meta text-[#425048] mt-0.5">{res.timingLabel}</p>
                    </td>
                    <td className="py-4 px-3 type-data font-semibold text-[#1E4332] whitespace-nowrap">
                      {res.ml === null ? 'Hold watering' : `${res.ml} mL`}
                    </td>
                    <td className="py-4 pl-3 pr-6 type-meta text-[#29362E] max-w-xs">
                      {res.trace.join(' -> ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-6 py-4 bg-[#F4F3EE] border-t border-[#DBDCD3]">
            <div className="flex items-center gap-2 type-label text-[#141E18]">
              <GitCompareArrows className="w-4 h-4 text-[#224434]" aria-hidden="true" />
              <span>
                {comparison.hasDifferences
                  ? 'Observed divergence between Baseline and Candidate'
                  : 'No divergence on this input'}
              </span>
            </div>
            {comparison.hasDifferences ? (
              <ul className="mt-2 space-y-1 type-body text-[#29362E] list-disc pl-5">
                {comparison.divergences.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1.5 type-body text-[#425048]">
                Both versions produced identical thresholds, statuses, actions, and water amounts
                for this snapshot. Try testing an <span className="type-data text-[13px]">airy</span> or{' '}
                <span className="type-data text-[13px]">dense</span> soil mix, or a moisture reading that
                triggers watering, to inspect divergence.
              </p>
            )}
          </div>
        </section>
      )}

      {/* TAB 5: MCP SERVER & AGENT INTEGRATION CONSOLE */}
      {activeTab === 'mcp' && (
        <McpConsolePanel onDatasetMutatedByMcp={handleReloadFromMcpServer} />
      )}
    </div>
  );
};
