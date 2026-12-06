import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Flag,
  ImagePlus,
  Keyboard,
  Plus,
  ScanSearch,
  Search,
  SkipForward,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  ALL_SYMPTOM_TAGS,
  AnnotationTask,
  BBoxLabel,
  BoundingBoxAnnotation,
  DatasetSplit,
  DiseaseSeverity,
  QualityIssueTag,
  SubstrateSampleMeta,
  SymptomTag,
  TaskFilterState,
  TaskSortMode,
  TaskStatus,
} from '../types/annotation';
import {
  ALL_SPECIES_WITH_UNKNOWN,
  getSpeciesById,
  SPECIES_REGISTRY,
  UNKNOWN_SPECIES_ID,
} from '../engine/careEngine';
import {
  DISEASE_LIBRARY,
  getDiseaseById,
} from '../engine/botanicalScience';
import { VirtualTaskList } from './VirtualTaskList';
import { AnnotationCanvas, compressImageFileToDataUrl } from './AnnotationCanvas';

interface AnnotationStudioPanelProps {
  tasks: AnnotationTask[];
  filter: TaskFilterState;
  onFilterChange: (next: TaskFilterState) => void;
  onUpdateTask: (id: string, updater: (t: AnnotationTask) => AnnotationTask) => void;
  onBulkUpdateTasks: (ids: Set<string>, updater: (t: AnnotationTask) => AnnotationTask) => void;
  onBulkDeleteTasks: (ids: Set<string>) => void;
  onCreateBlankTask: () => AnnotationTask;
  onBatchAddPhotoTasks: (items: Array<{ fileName: string; dataUrl: string }>) => number;
  onImportFromLens: () => number;
  onLoadFixtureBatch: (count: number) => void;
  onRecordMismatchToCleaning: (task: AnnotationTask) => void;
  onUndo: () => void;
  canUndo: boolean;
  dbStatusText: string;
}

export const AnnotationStudioPanel: React.FC<AnnotationStudioPanelProps> = ({
  tasks,
  filter,
  onFilterChange,
  onUpdateTask,
  onBulkUpdateTasks,
  onBulkDeleteTasks,
  onCreateBlankTask,
  onBatchAddPhotoTasks,
  onImportFromLens,
  onLoadFixtureBatch,
  onRecordMismatchToCleaning,
  onUndo,
  canUndo,
  dbStatusText,
}) => {
  const deferredSearch = useDeferredValue(filter.search);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(tasks[0]?.id ?? null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [drawMode, setDrawMode] = useState(false);
  const [activeBoxLabel, setActiveBoxLabel] = useState<BBoxLabel>('Foliage');
  const [bulkSplit, setBulkSplit] = useState<DatasetSplit>('train');
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const taskOpenedAtRef = useRef<number>(Date.now());
  const batchPhotoInputRef = useRef<HTMLInputElement | null>(null);

  const filteredTasks = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const list = tasks.filter((t) => {
      if (filter.status !== 'all' && t.status !== filter.status) return false;
      if (filter.split !== 'all' && t.split !== filter.split) return false;
      if (filter.speciesId !== 'all') {
        const matchesSpecies =
          t.groundTruthSpeciesId === filter.speciesId ||
          t.preAnnotation?.speciesId === filter.speciesId;
        if (!matchesSpecies) return false;
      }
      if (filter.diseaseId !== 'all') {
        const curDisease = t.diseaseLabel ?? 'healthy';
        if (curDisease !== filter.diseaseId) return false;
      }
      if (filter.disagreementOnly) {
        if (
          !t.groundTruthSpeciesId ||
          !t.preAnnotation ||
          t.groundTruthSpeciesId === t.preAnnotation.speciesId
        ) {
          return false;
        }
      }
      if (filter.lowConfidenceOnly) {
        if (!t.preAnnotation || t.preAnnotation.confidence >= 70) return false;
      }
      if (filter.confusionPair) {
        if (
          t.preAnnotation?.speciesId !== filter.confusionPair.predicted ||
          t.groundTruthSpeciesId !== filter.confusionPair.actual
        ) {
          return false;
        }
      }
      if (!q) return true;
      return (
        t.sampleId.toLowerCase().includes(q) ||
        t.captureContext.toLowerCase().includes(q) ||
        t.annotatorNote.toLowerCase().includes(q) ||
        (t.diseaseLabel && t.diseaseLabel.toLowerCase().includes(q)) ||
        (t.groundTruthSpeciesId &&
          getSpeciesById(t.groundTruthSpeciesId).commonName.toLowerCase().includes(q)) ||
        (t.preAnnotation &&
          getSpeciesById(t.preAnnotation.speciesId).commonName.toLowerCase().includes(q))
      );
    });

    // Active Learning Priority Sorting
    if (filter.sortBy === 'lowest-confidence') {
      return [...list].sort(
        (a, b) => (a.preAnnotation?.confidence ?? 101) - (b.preAnnotation?.confidence ?? 101)
      );
    }
    if (filter.sortBy === 'margin-uncertainty') {
      const margin = (t: AnnotationTask) =>
        t.preAnnotation
          ? t.preAnnotation.confidence - (t.preAnnotation.runnerUpConfidence ?? 0)
          : 101;
      return [...list].sort((a, b) => margin(a) - margin(b));
    }
    if (filter.sortBy === 'unlabeled-first') {
      return [...list].sort(
        (a, b) => (a.status === 'unlabeled' ? 0 : 1) - (b.status === 'unlabeled' ? 0 : 1)
      );
    }
    if (filter.sortBy === 'disagreements-first') {
      const dis = (t: AnnotationTask) =>
        t.groundTruthSpeciesId &&
        t.preAnnotation &&
        t.groundTruthSpeciesId !== t.preAnnotation.speciesId
          ? 0
          : 1;
      return [...list].sort((a, b) => dis(a) - dis(b));
    }
    return list;
  }, [tasks, deferredSearch, filter]);

  useEffect(() => {
    if (filteredTasks.length === 0) {
      setActiveTaskId(null);
      return;
    }
    if (!activeTaskId || !filteredTasks.some((t) => t.id === activeTaskId)) {
      setActiveTaskId(filteredTasks[0].id);
    }
  }, [filteredTasks, activeTaskId]);

  useEffect(() => {
    taskOpenedAtRef.current = Date.now();
  }, [activeTaskId]);

  const activeIndex = useMemo(
    () => filteredTasks.findIndex((t) => t.id === activeTaskId),
    [filteredTasks, activeTaskId]
  );

  const activeTask = activeIndex >= 0 ? filteredTasks[activeIndex] : null;

  const advanceToNext = (preferUnlabeled = false) => {
    if (filteredTasks.length === 0) return;
    if (preferUnlabeled) {
      const nextUnlabeled = filteredTasks.find(
        (t, idx) => idx > activeIndex && t.status === 'unlabeled'
      );
      if (nextUnlabeled) {
        setActiveTaskId(nextUnlabeled.id);
        return;
      }
    }
    const nextIdx = Math.min(filteredTasks.length - 1, activeIndex + 1);
    if (filteredTasks[nextIdx]) setActiveTaskId(filteredTasks[nextIdx].id);
  };

  const goPrevious = () => {
    if (filteredTasks.length === 0) return;
    const prevIdx = Math.max(0, activeIndex - 1);
    if (filteredTasks[prevIdx]) setActiveTaskId(filteredTasks[prevIdx].id);
  };

  const applySpeciesLabel = (speciesId: string, submitImmediately = false) => {
    if (!activeTask) return;
    const elapsed = Math.max(250, Date.now() - taskOpenedAtRef.current);
    const now = new Date().toISOString();
    onUpdateTask(activeTask.id, (prev) => {
      const hasMismatch =
        Boolean(prev.preAnnotation) && prev.preAnnotation?.speciesId !== speciesId;
      return {
        ...prev,
        groundTruthSpeciesId: speciesId,
        status: submitImmediately
          ? 'labeled'
          : prev.status === 'unlabeled'
            ? 'labeled'
            : prev.status,
        qualityIssue:
          hasMismatch && prev.qualityIssue === 'none' ? 'Label mismatch' : prev.qualityIssue,
        annotatedAt: now,
        annotationDurationMs: elapsed,
        revisionCount: prev.revisionCount + 1,
      };
    });
    if (submitImmediately) {
      advanceToNext(true);
    }
  };

  const handleSubmitAndNext = () => {
    if (!activeTask) return;
    if (!activeTask.groundTruthSpeciesId) {
      setBannerMsg(
        'Select a species (1–8) or explicitly choose Unknown (9) before saving. Model predictions are never saved by fallback.'
      );
      return;
    }
    applySpeciesLabel(activeTask.groundTruthSpeciesId, true);
  };

  const handleSetStatus = (status: TaskStatus, moveNext = false) => {
    if (!activeTask) return;
    onUpdateTask(activeTask.id, (prev) => ({
      ...prev,
      status,
      revisionCount: prev.revisionCount + 1,
    }));
    if (moveNext) advanceToNext(false);
  };

  const toggleSymptom = (tag: SymptomTag) => {
    if (!activeTask) return;
    onUpdateTask(activeTask.id, (prev) => {
      const exists = prev.symptomTags.includes(tag);
      let next = exists
        ? prev.symptomTags.filter((t) => t !== tag)
        : [...prev.symptomTags, tag];
      if (tag === 'Healthy' && !exists) {
        next = ['Healthy'];
      } else if (tag !== 'Healthy' && !exists) {
        next = next.filter((t) => t !== 'Healthy');
      }
      return { ...prev, symptomTags: next };
    });
  };

  const updateSubstrate = (patch: Partial<SubstrateSampleMeta>) => {
    if (!activeTask) return;
    onUpdateTask(activeTask.id, (prev) => ({
      ...prev,
      substrateMeta: {
        soilMixType: prev.substrateMeta?.soilMixType ?? 'chunky-aroid',
        hasStoneLayer: prev.substrateMeta?.hasStoneLayer ?? false,
        hasCarbonLayer: prev.substrateMeta?.hasCarbonLayer ?? false,
        hasDrainageHole: prev.substrateMeta?.hasDrainageHole ?? true,
        ...patch,
      },
    }));
  };

  // Single-binding ref-backed keyboard handler (zero per-render listener churn)
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
        target.isContentEditable)
    ) {
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      if (canUndo) {
        e.preventDefault();
        onUndo();
        setBannerMsg('Undid last annotation change.');
      }
      return;
    }
    if (!activeTask) return;

    if (e.key >= '1' && e.key <= '8') {
      const sp = SPECIES_REGISTRY[Number(e.key) - 1];
      if (sp) {
        e.preventDefault();
        applySpeciesLabel(sp.id, false);
      }
    } else if (e.key === '9') {
      e.preventDefault();
      applySpeciesLabel(UNKNOWN_SPECIES_ID, false);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      handleSubmitAndNext();
    } else if (e.key === 'j' || e.key === 'ArrowDown') {
      e.preventDefault();
      advanceToNext(false);
    } else if (e.key === 'k' || e.key === 'ArrowUp') {
      e.preventDefault();
      goPrevious();
    } else if (e.key === 's' || e.key === 'S') {
      e.preventDefault();
      handleSetStatus('skipped', true);
    } else if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      handleSetStatus('review', false);
    } else if (e.key === 'b' || e.key === 'B') {
      e.preventDefault();
      setDrawMode((v) => !v);
    }
  };

  useEffect(() => {
    const listener = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const handleBatchPhotoFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).filter((f) => f.type.startsWith('image/'));
    e.target.value = '';
    if (files.length === 0) return;
    const bounded = files.slice(0, 60);
    const items: Array<{ fileName: string; dataUrl: string }> = [];
    for (const file of bounded) {
      try {
        const dataUrl = await compressImageFileToDataUrl(file);
        items.push({ fileName: file.name, dataUrl });
      } catch {
        // skip unreadable file
      }
    }
    if (items.length > 0) {
      const added = onBatchAddPhotoTasks(items);
      setBannerMsg(
        `Added ${added} real plant photo${added === 1 ? '' : 's'} into the Vision Fine-Tuning queue (auto-scaled to <=1024px).`
      );
    }
  };

  const handleToggleChecked = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    if (selectedIds.size === filteredTasks.length && filteredTasks.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredTasks.map((t) => t.id)));
    }
  };

  const handleBulkFlagForReview = () => {
    onBulkUpdateTasks(selectedIds, (t) => ({
      ...t,
      status: 'review',
      humanReviewed: false,
      revisionCount: t.revisionCount + 1,
    }));
    setBannerMsg(
      `Flagged ${selectedIds.size} selected tasks for human review. Bulk model predictions cannot be accepted as evaluation truth.`
    );
    setSelectedIds(new Set());
  };

  const handleBulkAssignSplit = () => {
    onBulkUpdateTasks(selectedIds, (t) => ({ ...t, split: bulkSplit }));
    setBannerMsg(`Assigned ${selectedIds.size} tasks to "${bulkSplit}" split.`);
    setSelectedIds(new Set());
  };

  const handleBulkDelete = () => {
    const count = selectedIds.size;
    onBulkDeleteTasks(selectedIds);
    setSelectedIds(new Set());
    setBannerMsg(`Removed ${count} tasks from the local annotation dataset.`);
  };

  const handleAddBox = (box: Omit<BoundingBoxAnnotation, 'id'>) => {
    if (!activeTask) return;
    onUpdateTask(activeTask.id, (prev) => ({
      ...prev,
      boxes: [
        ...prev.boxes,
        {
          ...box,
          id: `roi-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        },
      ],
      revisionCount: prev.revisionCount + 1,
    }));
  };

  const handleDeleteBox = (boxId: string) => {
    if (!activeTask) return;
    onUpdateTask(activeTask.id, (prev) => ({
      ...prev,
      boxes: prev.boxes.filter((b) => b.id !== boxId),
    }));
  };

  const handleAttachImage = (dataUrl: string | undefined, fileName?: string) => {
    if (!activeTask) return;
    onUpdateTask(activeTask.id, (prev) => ({
      ...prev,
      imageDataUrl: dataUrl,
      imageFileName: fileName,
    }));
  };

  const activeDisagreement =
    Boolean(activeTask?.groundTruthSpeciesId && activeTask?.preAnnotation) &&
    activeTask?.groundTruthSpeciesId !== activeTask?.preAnnotation?.speciesId;

  const activeDiseaseObj = getDiseaseById(activeTask?.diseaseLabel);

  return (
    <div className="space-y-4">
      {/* Studio Action & Filter Header */}
      <section className="mac-panel p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const created = onCreateBlankTask();
                setActiveTaskId(created.id);
                setBannerMsg(`Created manual annotation task ${created.sampleId}.`);
              }}
              className="mac-button-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg type-label cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>New sample</span>
            </button>

            <input
              ref={batchPhotoInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleBatchPhotoFiles}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => batchPhotoInputRef.current?.click()}
              className="mac-button-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg type-label cursor-pointer whitespace-nowrap"
            >
              <ImagePlus className="w-4 h-4 text-[#224434]" aria-hidden="true" />
              <span>Upload photos</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const imported = onImportFromLens();
                setBannerMsg(
                  imported > 0
                    ? `Imported ${imported} scan${imported === 1 ? '' : 's'} from Detection Lens.`
                    : 'All Detection Lens records are already in the annotation queue.'
                );
              }}
              className="mac-button-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg type-label cursor-pointer whitespace-nowrap"
            >
              <ScanSearch className="w-4 h-4 text-[#224434]" aria-hidden="true" />
              <span>Sync from Lens</span>
            </button>

            <button
              type="button"
              disabled={!canUndo}
              onClick={() => {
                onUndo();
                setBannerMsg('Undid last annotation change.');
              }}
              className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-lg type-label disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              <Undo2 className="w-4 h-4" aria-hidden="true" />
              <span>Undo</span>
            </button>

            {tasks.length === 0 && (
              <button
                type="button"
                onClick={() => {
                  onLoadFixtureBatch(500);
                  setBannerMsg('Loaded 500-row multimodal synthetic fixture batch.');
                }}
                className="mac-button-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg type-label cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4 text-[#224434]" aria-hidden="true" />
                <span>Load 500-row fixture batch</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 type-meta text-[#556258] tabular-nums">
            <span>
              Showing{' '}
              <span className="type-data text-[13px] text-[#1B261E]">
                {filteredTasks.length.toLocaleString()} / {tasks.length.toLocaleString()}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>{dbStatusText}</span>
          </div>
        </div>

        {/* Multi-facet Filter + Active Learning Priority Sort Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 pt-3 border-t border-[#ECECE5]">
          <div className="relative lg:col-span-3">
            <Search
              className="w-4 h-4 text-[#556258] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={filter.search}
              onChange={(e) => onFilterChange({ ...filter, search: e.target.value })}
              placeholder="Search ID, species, disease..."
              aria-label="Search annotation queue"
              className="mac-input w-full pl-9 pr-3 py-1.5 type-label font-normal"
            />
          </div>

          <select
            aria-label="Active learning queue sort"
            value={filter.sortBy}
            onChange={(e) =>
              onFilterChange({ ...filter, sortBy: e.target.value as TaskSortMode })
            }
            className="mac-input lg:col-span-2 px-2.5 py-1.5 type-label font-medium"
          >
            <option value="default">Sort: Default</option>
            <option value="lowest-confidence">AL: Lowest confidence</option>
            <option value="margin-uncertainty">AL: Tightest margin</option>
            <option value="unlabeled-first">Queue: Unlabeled first</option>
            <option value="disagreements-first">QA: Disagreements first</option>
          </select>

          <select
            aria-label="Filter by annotation status"
            value={filter.status}
            onChange={(e) =>
              onFilterChange({ ...filter, status: e.target.value as TaskFilterState['status'] })
            }
            className="mac-input lg:col-span-1 px-2 py-1.5 type-label font-normal"
          >
            <option value="all">Status</option>
            <option value="unlabeled">Unlabeled</option>
            <option value="labeled">Labeled</option>
            <option value="review">Review</option>
            <option value="skipped">Skipped</option>
            <option value="rejected">Rejected</option>
          </select>

          <select
            aria-label="Filter by dataset split"
            value={filter.split}
            onChange={(e) =>
              onFilterChange({ ...filter, split: e.target.value as TaskFilterState['split'] })
            }
            className="mac-input lg:col-span-1 px-2 py-1.5 type-label font-normal"
          >
            <option value="all">Split</option>
            <option value="train">Train</option>
            <option value="val">Val</option>
            <option value="test">Test</option>
            <option value="unassigned">None</option>
          </select>

          <select
            aria-label="Filter by species"
            value={filter.speciesId}
            onChange={(e) => onFilterChange({ ...filter, speciesId: e.target.value })}
            className="mac-input lg:col-span-2 px-2.5 py-1.5 type-label font-normal"
          >
            <option value="all">All species</option>
            {ALL_SPECIES_WITH_UNKNOWN.map((s) => (
              <option key={s.id} value={s.id}>
                {s.commonName}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by disease class"
            value={filter.diseaseId}
            onChange={(e) => onFilterChange({ ...filter, diseaseId: e.target.value })}
            className="mac-input lg:col-span-1 px-2 py-1.5 type-label font-normal"
          >
            <option value="all">Disease</option>
            <option value="healthy">Healthy</option>
            {DISEASE_LIBRARY.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name.split(' (')[0]}
              </option>
            ))}
          </select>

          <div className="lg:col-span-2 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onFilterChange({ ...filter, disagreementOnly: !filter.disagreementOnly })
              }
              aria-pressed={filter.disagreementOnly}
              className={`flex-1 px-2.5 py-1.5 rounded-lg type-meta font-semibold cursor-pointer whitespace-nowrap border ${
                filter.disagreementOnly
                  ? 'bg-[#F7DFDA] border-[#E5B9B0] text-[#8A2B24]'
                  : 'bg-white border-[#C8CBBD] text-[#3F4E43]'
              }`}
            >
              Mismatches
            </button>
            <button
              type="button"
              onClick={() =>
                onFilterChange({ ...filter, lowConfidenceOnly: !filter.lowConfidenceOnly })
              }
              aria-pressed={filter.lowConfidenceOnly}
              className={`flex-1 px-2.5 py-1.5 rounded-lg type-meta font-semibold cursor-pointer whitespace-nowrap border ${
                filter.lowConfidenceOnly
                  ? 'bg-[#F5E9CE] border-[#E2CCA0] text-[#6B4A14]'
                  : 'bg-white border-[#C8CBBD] text-[#3F4E43]'
              }`}
            >
              &lt;70%
            </button>
          </div>
        </div>

        {/* Confusion Matrix Active Drilldown Banner */}
        {filter.confusionPair && (
          <div className="px-3.5 py-2.5 rounded-[9px] bg-[#F7DFDA] border border-[#E5B9B0] type-body text-[#8A2B24] flex items-center justify-between gap-3">
            <span>
              Filtered by confusion pair: Model predicted{' '}
              <strong>{getSpeciesById(filter.confusionPair.predicted).commonName}</strong> vs.
              Actual <strong>{getSpeciesById(filter.confusionPair.actual).commonName}</strong>
            </span>
            <button
              type="button"
              onClick={() => onFilterChange({ ...filter, confusionPair: null })}
              className="inline-flex items-center gap-1 type-label text-[#8A2B24] underline cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" /> Clear drilldown
            </button>
          </div>
        )}

        {/* Batch Operations Toolbar when rows are checked */}
        {selectedIds.size > 0 && (
          <div className="px-3.5 py-2.5 rounded-[9px] bg-[#E3ECE0] border border-[#C6D7C2] flex flex-wrap items-center justify-between gap-2">
            <span className="type-label text-[#1B261E]">
              <span className="type-data">{selectedIds.size.toLocaleString()}</span> selected
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleBulkFlagForReview}
                className="mac-button-secondary px-3 py-1.5 rounded-md type-meta font-semibold cursor-pointer"
              >
                Flag for review
              </button>
              <div className="inline-flex items-center gap-1.5">
                <select
                  aria-label="Batch split target"
                  value={bulkSplit}
                  onChange={(e) => setBulkSplit(e.target.value as DatasetSplit)}
                  className="mac-input px-2.5 py-1.5 type-meta"
                >
                  <option value="train">Train</option>
                  <option value="val">Val</option>
                  <option value="test">Test</option>
                  <option value="unassigned">Unassigned</option>
                </select>
                <button
                  type="button"
                  onClick={handleBulkAssignSplit}
                  className="mac-button-secondary px-3 py-1.5 rounded-md type-meta font-semibold cursor-pointer"
                >
                  Set split
                </button>
              </div>
              <button
                type="button"
                onClick={handleBulkDelete}
                className="px-3 py-1.5 rounded-md bg-[#F7DFDA] border border-[#E5B9B0] text-[#8A2B24] type-meta font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </button>
            </div>
          </div>
        )}

        {bannerMsg && (
          <div
            role="status"
            className="px-3.5 py-2.5 rounded-[9px] bg-[#F4F3EE] border border-[#DBDCD3] type-body text-[#224434] flex items-center justify-between gap-2"
          >
            <span className="font-medium">{bannerMsg}</span>
            <button
              type="button"
              onClick={() => setBannerMsg(null)}
              aria-label="Dismiss status message"
              className="text-[#556258] hover:text-[#1B261E] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </section>

      {/* Main 3-Pane Label Studio Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT PANE (3 cols): Virtualized Big-Data Queue */}
        <section className="mac-panel overflow-hidden lg:col-span-3">
          <div className="px-3.5 py-2.5 border-b border-[#DBDCD3] bg-[#F4F3EE] flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 type-label text-[#1B261E] cursor-pointer">
              <input
                type="checkbox"
                checked={
                  filteredTasks.length > 0 && selectedIds.size === filteredTasks.length
                }
                onChange={handleSelectAllFiltered}
                className="accent-[#224434]"
              />
              <span>Task queue</span>
            </label>
            <span className="type-data text-[13px] text-[#4B5950]">
              {activeIndex >= 0 ? `${activeIndex + 1}/${filteredTasks.length}` : '0/0'}
            </span>
          </div>

          <VirtualTaskList
            tasks={filteredTasks}
            activeTaskId={activeTaskId}
            selectedIds={selectedIds}
            onSelectActive={setActiveTaskId}
            onToggleChecked={handleToggleChecked}
            height={610}
          />
        </section>

        {/* CENTER + RIGHT PANES (9 cols): Canvas Annotator + Multimodal Taxonomy & Pathology Inspector */}
        {!activeTask ? (
          <section className="mac-panel p-12 text-center lg:col-span-9 space-y-3">
            <h3 className="type-section-title text-[#1B261E]">
              Vision &amp; Multimodal Annotation Studio ready
            </h3>
            <p className="type-body text-[#556258] max-w-lg mx-auto">
              Upload real plant photos for vision-model fine-tuning, pull scans from Detection
              Lens, or load a 500-row multimodal fixture batch (species, diseases, ROI boxes,
              stone/carbon soil metadata, and sensor telemetry).
            </p>
            <div className="pt-2 flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={() => batchPhotoInputRef.current?.click()}
                className="mac-button-primary px-4 py-2 rounded-lg type-label cursor-pointer"
              >
                Upload plant photos
              </button>
              <button
                type="button"
                onClick={() => {
                  onLoadFixtureBatch(500);
                  setBannerMsg('Loaded 500-row synthetic multimodal fixture batch.');
                }}
                className="mac-button-secondary px-4 py-2 rounded-lg type-label cursor-pointer"
              >
                Load 500-row fixture batch
              </button>
            </div>
          </section>
        ) : (
          <>
            {/* CENTER PANE (5 cols): Interactive Specimen / Image Bounding-Box Annotator */}
            <section className="mac-panel p-5 lg:col-span-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="type-data font-semibold text-[#1B261E] truncate">
                    {activeTask.sampleId}
                  </p>
                  <p className="type-meta text-[#556258] truncate mt-0.5">
                    {activeTask.captureContext}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={goPrevious}
                    disabled={activeIndex <= 0}
                    aria-label="Previous task"
                    className="mac-button-secondary p-2 rounded-lg disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => advanceToNext(false)}
                    disabled={activeIndex >= filteredTasks.length - 1}
                    aria-label="Next task"
                    className="mac-button-secondary p-2 rounded-lg disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <AnnotationCanvas
                task={activeTask}
                drawMode={drawMode}
                activeBoxLabel={activeBoxLabel}
                onActiveBoxLabelChange={setActiveBoxLabel}
                onToggleDrawMode={() => setDrawMode((v) => !v)}
                onAddBox={handleAddBox}
                onDeleteBox={handleDeleteBox}
                onAttachImage={handleAttachImage}
              />

              {/* Attached Hybrid Telemetry Summary (when present) */}
              {activeTask.sensorSnapshot && (
                <div className="p-3.5 rounded-[9px] bg-[#F4F3EE] border border-[#DBDCD3] space-y-1">
                  <p className="type-label text-[#1B261E]">
                    Coupled plant telemetry (hybrid training vector)
                  </p>
                  <p className="type-data text-[13px] text-[#334138]">
                    Moisture {activeTask.sensorSnapshot.moisture}% · Temp{' '}
                    {activeTask.sensorSnapshot.temp}°C · RH {activeTask.sensorSnapshot.humidity}% ·
                    Pot {activeTask.sensorSnapshot.potSize} · Light {activeTask.sensorSnapshot.light} ·
                    Watered {activeTask.sensorSnapshot.hoursSinceWatered}h ago
                  </p>
                </div>
              )}

              {/* Keyboard Shortcut Guide */}
              <div className="pt-3 border-t border-[#ECECE5] flex flex-wrap items-center gap-x-3 gap-y-1.5 type-meta text-[#4B5950]">
                <span className="inline-flex items-center gap-1 font-semibold text-[#334138]">
                  <Keyboard className="w-4 h-4" aria-hidden="true" /> Shortcuts:
                </span>
                <span><span className="type-data text-[13px]">1–9</span> Species</span>
                <span><span className="type-data text-[13px]">Enter</span> Submit</span>
                <span><span className="type-data text-[13px]">J/K</span> Nav</span>
                <span><span className="type-data text-[13px]">B</span> Draw ROI</span>
                <span><span className="type-data text-[13px]">Del</span> Remove ROI</span>
                <span><span className="type-data text-[13px]">R</span> Review</span>
                <span><span className="type-data text-[13px]">S</span> Skip</span>
              </div>
            </section>

            {/* RIGHT PANE (4 cols): Ground-Truth Species, Disease, Soil Stratigraphy & QA */}
            <section className="mac-panel p-5 lg:col-span-4 space-y-4">
              {/* Pre-annotation & Disagreement Banner */}
              {activeTask.preAnnotation ? (
                <div
                  className={`p-3.5 rounded-[10px] border space-y-1.5 ${
                    activeDisagreement
                      ? 'bg-[#F7DFDA] border-[#E5B9B0] text-[#8A2B24]'
                      : 'bg-[#F4F3EE] border-[#DBDCD3] text-[#1B261E]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="type-label text-inherit">
                      {activeDisagreement ? 'Model vs. human mismatch' : 'Vision pre-annotation'}
                    </span>
                    <span className="type-data text-[13px]">
                      {activeTask.preAnnotation.confidence}% · {activeTask.preAnnotation.modelVersion}
                    </span>
                  </div>
                  <p className="type-body text-inherit">
                    Species:{' '}
                    <strong>{getSpeciesById(activeTask.preAnnotation.speciesId).commonName}</strong>
                    {activeTask.preAnnotation.predictedDiseaseId && (
                      <span className="opacity-85">
                        {' · '}Pathology:{' '}
                        <strong>
                          {activeTask.preAnnotation.predictedDiseaseId === 'healthy'
                            ? 'Healthy'
                            : getDiseaseById(activeTask.preAnnotation.predictedDiseaseId)?.name ??
                              activeTask.preAnnotation.predictedDiseaseId}
                        </strong>
                      </span>
                    )}
                  </p>
                  {activeDisagreement && (
                    <button
                      type="button"
                      onClick={() => {
                        onRecordMismatchToCleaning(activeTask);
                        setBannerMsg(`Logged ${activeTask.sampleId} into Data Cleaning Queue.`);
                      }}
                      className="type-meta font-semibold underline cursor-pointer pt-0.5 text-inherit"
                    >
                      Send mismatch to Data Cleaning Queue
                    </button>
                  )}
                </div>
              ) : (
                <div className="p-3.5 rounded-[10px] bg-[#F4F3EE] border border-[#DBDCD3] type-body text-[#556258]">
                  No model pre-annotation attached — assign ground truth manually below.
                </div>
              )}

              {/* Species Ground-Truth Hotkey Grid */}
              <div>
                <p className="type-label text-[#4B5950] mb-2">
                  Ground-truth species (keys <span className="type-data text-[13px]">1–9</span>)
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {ALL_SPECIES_WITH_UNKNOWN.map((sp, idx) => {
                    const selected = activeTask.groundTruthSpeciesId === sp.id;
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => applySpeciesLabel(sp.id, false)}
                        className={`px-2.5 py-2 rounded-[8px] border text-left type-label flex items-center justify-between gap-1.5 cursor-pointer transition-colors ${
                          selected
                            ? 'bg-[#1E4332] border-[#153124] text-white'
                            : 'bg-white border-[#C8CBBD] text-[#162019] hover:bg-[#F4F3EE] font-medium'
                        }`}
                      >
                        <span className="truncate">{sp.commonName}</span>
                        <span
                          className={`type-data text-[13px] shrink-0 ${
                            selected ? 'text-white/85' : 'text-[#4B5950]'
                          }`}
                        >
                          {idx + 1}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Disease Detection Ground-Truth & Severity */}
              <div className="pt-3 border-t border-[#ECECE5] space-y-2">
                <div className="grid grid-cols-12 gap-2">
                  <div className="col-span-8">
                    <label
                      htmlFor="task-disease-select"
                      className="block type-label text-[#4B5950] mb-1"
                    >
                      Disease detection label
                    </label>
                    <select
                      id="task-disease-select"
                      value={activeTask.diseaseLabel ?? 'healthy'}
                      onChange={(e) => {
                        const val = e.target.value;
                        onUpdateTask(activeTask.id, (prev) => ({
                          ...prev,
                          diseaseLabel: val,
                          diseaseSeverity:
                            val === 'healthy'
                              ? 'none'
                              : prev.diseaseSeverity && prev.diseaseSeverity !== 'none'
                                ? prev.diseaseSeverity
                                : 'moderate',
                          revisionCount: prev.revisionCount + 1,
                        }));
                      }}
                      className="mac-input w-full px-2.5 py-1.5 type-label font-normal"
                    >
                      <option value="healthy">Healthy (No disease)</option>
                      {DISEASE_LIBRARY.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-4">
                    <label
                      htmlFor="task-severity-select"
                      className="block type-label text-[#4B5950] mb-1"
                    >
                      Severity
                    </label>
                    <select
                      id="task-severity-select"
                      value={activeTask.diseaseSeverity ?? 'none'}
                      onChange={(e) =>
                        onUpdateTask(activeTask.id, (prev) => ({
                          ...prev,
                          diseaseSeverity: e.target.value as DiseaseSeverity,
                        }))
                      }
                      className="mac-input w-full px-2 py-1.5 type-label font-normal"
                    >
                      <option value="none">None</option>
                      <option value="mild">Mild</option>
                      <option value="moderate">Moderate</option>
                      <option value="severe">Severe</option>
                    </select>
                  </div>
                </div>
                {activeDiseaseObj && (
                  <p className="type-meta text-[#8F241E] bg-[#F7DFDA] border border-[#E5B9B0] px-2.5 py-1.5 rounded-[7px]">
                    <strong>Protocol:</strong> {activeDiseaseObj.bestSolutionPractices[0]}
                  </p>
                )}
              </div>

              {/* Pot Stratigraphy Metadata (Stone + Activated Carbon Layer + Soil Mix) */}
              <div className="pt-3 border-t border-[#ECECE5] space-y-2">
                <p className="type-label text-[#4B5950]">
                  Substrate &amp; container hydrology
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="Soil mix type"
                    value={activeTask.substrateMeta?.soilMixType ?? 'chunky-aroid'}
                    onChange={(e) =>
                      updateSubstrate({
                        soilMixType: e.target.value as SubstrateSampleMeta['soilMixType'],
                      })
                    }
                    className="mac-input col-span-2 px-2.5 py-1.5 type-label font-normal"
                  >
                    <option value="chunky-aroid">Chunky Aroid Mix</option>
                    <option value="gritty-succulent">Gritty Mineral Succulent Mix</option>
                    <option value="moisture-aerated">Aerated Rainforest Capillary Mix</option>
                    <option value="standard-peat">Standard Dense Peat</option>
                  </select>

                  <label className="inline-flex items-center gap-1.5 type-label font-normal text-[#162019] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeTask.substrateMeta?.hasStoneLayer ?? false}
                      onChange={(e) => updateSubstrate({ hasStoneLayer: e.target.checked })}
                      className="accent-[#1E4332]"
                    />
                    <span>Bottom stone layer</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 type-label font-normal text-[#162019] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeTask.substrateMeta?.hasCarbonLayer ?? false}
                      onChange={(e) => updateSubstrate({ hasCarbonLayer: e.target.checked })}
                      className="accent-[#1E4332]"
                    />
                    <span>Carbon / biochar</span>
                  </label>
                </div>
              </div>

              {/* Multi-Label Symptom & Condition Tags */}
              <div className="pt-3 border-t border-[#ECECE5]">
                <p className="type-label text-[#4B5950] mb-2">
                  Symptom tags
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_SYMPTOM_TAGS.map((tag) => {
                    const active = activeTask.symptomTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleSymptom(tag)}
                        aria-pressed={active}
                        className={`px-2.5 py-1 rounded-[6px] border type-meta font-semibold cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#E3ECE0] border-[#1E4332] text-[#173626]'
                            : 'bg-white border-[#D4D7CC] text-[#4B5950] hover:text-[#162019]'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Split & QA Disposition */}
              <div className="pt-3 border-t border-[#ECECE5] grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="task-split-select"
                    className="block type-label text-[#4B5950] mb-1"
                  >
                    Dataset split
                  </label>
                  <select
                    id="task-split-select"
                    value={activeTask.split}
                    onChange={(e) =>
                      onUpdateTask(activeTask.id, (prev) => ({
                        ...prev,
                        split: e.target.value as DatasetSplit,
                      }))
                    }
                    className="mac-input w-full px-2.5 py-1.5 type-label font-normal"
                  >
                    <option value="unassigned">Unassigned</option>
                    <option value="train">Train</option>
                    <option value="val">Validation</option>
                    <option value="test">Test</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="task-issue-select"
                    className="block type-label text-[#4B5950] mb-1"
                  >
                    Quality issue
                  </label>
                  <select
                    id="task-issue-select"
                    value={activeTask.qualityIssue}
                    onChange={(e) =>
                      onUpdateTask(activeTask.id, (prev) => ({
                        ...prev,
                        qualityIssue: e.target.value as QualityIssueTag,
                      }))
                    }
                    className="mac-input w-full px-2.5 py-1.5 type-label font-normal"
                  >
                    <option value="none">None</option>
                    <option value="Label mismatch">Label mismatch</option>
                    <option value="Blurry / low light">Blurry / low light</option>
                    <option value="Duplicate">Duplicate</option>
                    <option value="Leakage risk">Leakage risk</option>
                    <option value="Outlier">Outlier</option>
                    <option value="Missing reading">Missing reading</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="task-annotator-note"
                  className="block type-label text-[#4B5950] mb-1"
                >
                  Annotator note
                </label>
                <textarea
                  id="task-annotator-note"
                  rows={2}
                  value={activeTask.annotatorNote}
                  onChange={(e) =>
                    onUpdateTask(activeTask.id, (prev) => ({
                      ...prev,
                      annotatorNote: e.target.value,
                    }))
                  }
                  placeholder="Optional visual cues, soil/root observations..."
                  className="mac-input w-full px-2.5 py-1.5 type-label font-normal"
                />
              </div>

              {/* Submit / Review / Skip Action Row */}
              <div className="pt-3 border-t border-[#DBDCD3] flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSubmitAndNext}
                  className="mac-button-primary flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg type-label cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-4 h-4" aria-hidden="true" />
                  <span>Submit &amp; next</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSetStatus('review', false)}
                  className="mac-button-secondary inline-flex items-center gap-1 px-3 py-2 rounded-lg type-label cursor-pointer"
                >
                  <Flag className="w-4 h-4 text-[#8A2B24]" aria-hidden="true" />
                  <span>Review</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSetStatus('skipped', true)}
                  className="mac-button-secondary inline-flex items-center gap-1 px-3 py-2 rounded-lg type-label cursor-pointer"
                >
                  <SkipForward className="w-4 h-4" aria-hidden="true" />
                  <span>Skip</span>
                </button>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
};
