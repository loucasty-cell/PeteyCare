import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ListChecks,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import type { AnnotationTask } from '../types/annotation';
import type {
  CalibratedNoulCheck,
  DatasetTriageDecisionResult,
  DatasetTriageLane,
} from '../types/decisions';
import { getSpeciesById, UNKNOWN_SPECIES_ID } from '../engine/careEngine';
import { requestDatasetTaskDecisionTriage } from '../services/decisionsClient';
import { DecisionSkeletonBlock } from './UiPrimitives';

export const TRIAGE_LANE_LABELS: Record<DatasetTriageLane | 'human_review', string> = {
  ready_for_focus_label: 'Ready for Focus labeling',
  needs_rights_or_source_check: 'Rights / provenance check',
  needs_pathology_review: 'Pathology / lesion review',
  flag_low_quality: 'Quarantine low quality',
  other: 'Manual triage',
  human_review: 'Human review (low confidence)',
};

export interface DatasetDecisionTriagePanelProps {
  visibleTasks: AnnotationTask[];
  decisionsBySampleId: Record<string, DatasetTriageDecisionResult>;
  onRecordDecision: (result: DatasetTriageDecisionResult) => void;
  onClearDecisions: () => void;
  selectedSampleId: string | null;
  onSelectSampleId: (sampleId: string | null) => void;
  sortByReadiness: boolean;
  onToggleSortByReadiness: (enabled: boolean) => void;
  laneFilter: DatasetTriageLane | 'human_review' | 'all';
  onChangeLaneFilter: (lane: DatasetTriageLane | 'human_review' | 'all') => void;
  onOpenFocusTask: (taskId: string) => void;
  computeBlockersForTask: (task: AnnotationTask) => string[];
}

function buildPayloadForTask(
  task: AnnotationTask,
  computeBlockersForTask: (t: AnnotationTask) => string[]
) {
  const speciesLabel = task.groundTruthSpeciesId
    ? task.groundTruthSpeciesId === UNKNOWN_SPECIES_ID
      ? 'Unsure / unknown'
      : getSpeciesById(task.groundTruthSpeciesId).commonName
    : 'Unassigned';

  return {
    sampleId: task.sampleId,
    fileName: task.imageFileName || `${task.sampleId}.jpg`,
    speciesId: task.groundTruthSpeciesId || undefined,
    speciesLabel,
    source: task.source,
    dataOrigin: task.dataOrigin,
    rightsStatus: task.rightsReview,
    status: task.status,
    split: task.split,
    notes:
      [task.captureContext, task.annotatorNote, task.flagReason].filter(Boolean).join(' · ') ||
      undefined,
    existingBlockers: computeBlockersForTask(task),
    hasOriginalAsset: Boolean(task.imageDataUrl || task.storageObjectKey),
    imageDataUrl:
      typeof task.imageDataUrl === 'string' && task.imageDataUrl.startsWith('data:image/')
        ? task.imageDataUrl
        : undefined,
  };
}

const NoulGateRow: React.FC<{ gate: CalibratedNoulCheck; invertTone?: boolean }> = ({
  gate,
  invertTone = false,
}) => {
  const pct = Math.round(gate.probability * 100);
  const confPct = Math.round(gate.confidence * 100);
  const isGood = invertTone ? !gate.passed : gate.passed;

  return (
    <div className="py-2 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="type-label text-[#141E18] flex items-center gap-1.5">
          {isGood ? (
            <CheckCircle2 className="w-4 h-4 text-[#1E4332] shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-[#78490B] shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">{gate.label}</span>
        </p>
        <p className="type-meta text-[#425048] mt-0.5">
          {gate.passed ? 'Yes' : 'No'} · confidence{' '}
          <span className="type-data text-[13px]">{confPct}%</span>
        </p>
      </div>
      <div className="text-right shrink-0">
        <span
          className={`type-data text-[13px] font-semibold ${
            isGood ? 'text-[#1E4332]' : 'text-[#8F241E]'
          }`}
        >
          P(yes) {pct}%
        </span>
      </div>
    </div>
  );
};

export const DatasetDecisionTriagePanel: React.FC<DatasetDecisionTriagePanelProps> = ({
  visibleTasks,
  decisionsBySampleId,
  onRecordDecision,
  onClearDecisions,
  selectedSampleId,
  onSelectSampleId,
  sortByReadiness,
  onToggleSortByReadiness,
  laneFilter,
  onChangeLaneFilter,
  onOpenFocusTask,
  computeBlockersForTask,
}) => {
  const [runningSingleId, setRunningSingleId] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const activeTask = useMemo(() => {
    if (selectedSampleId) {
      const found = visibleTasks.find((t) => t.sampleId === selectedSampleId);
      if (found) return found;
    }
    return visibleTasks[0] ?? null;
  }, [selectedSampleId, visibleTasks]);

  const activeDecision = activeTask ? decisionsBySampleId[activeTask.sampleId] ?? null : null;

  const scoredCount = useMemo(
    () => visibleTasks.filter((t) => Boolean(decisionsBySampleId[t.sampleId])).length,
    [visibleTasks, decisionsBySampleId]
  );

  const avgReadiness = useMemo(() => {
    const scored = visibleTasks
      .map((t) => decisionsBySampleId[t.sampleId])
      .filter((d): d is DatasetTriageDecisionResult => Boolean(d));
    if (scored.length === 0) return null;
    const sum = scored.reduce((acc, item) => acc + item.readiness.score, 0);
    return (sum / scored.length).toFixed(2);
  }, [visibleTasks, decisionsBySampleId]);

  const handleScoreSingleTask = async (task: AnnotationTask) => {
    setErrorMessage(null);
    setRunningSingleId(task.sampleId);
    onSelectSampleId(task.sampleId);
    try {
      const payload = buildPayloadForTask(task, computeBlockersForTask);
      const res = await requestDatasetTaskDecisionTriage(payload);
      onRecordDecision(res);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not run calibrated Decision 1 triage.'
      );
    } finally {
      setRunningSingleId(null);
    }
  };

  const handleBatchTriageQueue = async () => {
    if (visibleTasks.length === 0 || batchProgress) return;
    setErrorMessage(null);
    const unscored = visibleTasks.filter((t) => !decisionsBySampleId[t.sampleId]);
    const batchTargets = (unscored.length > 0 ? unscored : visibleTasks).slice(0, 6);
    setBatchProgress({ done: 0, total: batchTargets.length });

    try {
      for (let i = 0; i < batchTargets.length; i++) {
        const target = batchTargets[i];
        const payload = buildPayloadForTask(target, computeBlockersForTask);
        const res = await requestDatasetTaskDecisionTriage(payload);
        onRecordDecision(res);
        if (i === 0 && !selectedSampleId) {
          onSelectSampleId(target.sampleId);
        }
        setBatchProgress({ done: i + 1, total: batchTargets.length });
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Batch Decision 1 triage stopped due to an error.'
      );
    } finally {
      setBatchProgress(null);
    }
  };

  const isBusy = Boolean(runningSingleId || batchProgress);

  return (
    <section
      aria-label="Calibrated Gemini Decision 1 Dataset Triage"
      data-testid="dataset-decision-triage-panel"
      className="wf-cartoon-card rounded-2xl p-5 space-y-4"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3.5 border-b border-[#D8DAD0]">
        <div>
          <p className="type-meta font-semibold text-[#425048]">
            Calibrated sort, score &amp; yes/no gates ·{' '}
            <span className="type-data text-[13px] text-[#1E4332]">gemini-decision-1</span> ·
            Provenance: <span className="type-data text-[13px]">predicted</span> (proposal only)
          </p>
          <h3 className="type-card-title text-[#141E18] mt-0.5">
            Specimen Readiness &amp; Routing Triage
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTask && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => handleScoreSingleTask(activeTask)}
              data-testid="run-single-decision-triage-btn"
              className="wf-cartoon-card mac-button-primary inline-flex items-center gap-2 px-3.5 py-2 rounded-xl type-label whitespace-nowrap cursor-pointer"
            >
              <ListChecks className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
              <span>
                {runningSingleId === activeTask.sampleId
                  ? `Scoring ${activeTask.sampleId}…`
                  : `Score ${activeTask.sampleId}`}
              </span>
            </button>
          )}

          <button
            type="button"
            disabled={isBusy || visibleTasks.length === 0}
            onClick={handleBatchTriageQueue}
            data-testid="run-batch-decision-triage-btn"
            className="mac-button-secondary inline-flex items-center gap-2 px-3.5 py-2 rounded-xl type-label whitespace-nowrap cursor-pointer"
          >
            <RefreshCw
              className={`w-4 h-4 text-[#1E4332] ${batchProgress ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>
              {batchProgress
                ? `Triaging ${batchProgress.done}/${batchProgress.total}…`
                : 'Triage top 6 in queue'}
            </span>
          </button>

          {scoredCount > 0 && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onClearDecisions}
              className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl type-label text-[#425048] whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear scores</span>
            </button>
          )}
        </div>
      </div>

      {/* Queue Sort & Triage Lane Filter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 type-meta text-[#425048]">
        <div className="flex flex-wrap items-center gap-2">
          <span>
            Scored in view:{' '}
            <strong className="type-data text-[13px] text-[#141E18]">
              {scoredCount}/{visibleTasks.length}
            </strong>
          </span>
          {avgReadiness !== null && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                Mean readiness:{' '}
                <strong className="type-data text-[13px] text-[#1E4332]">{avgReadiness}/3.00</strong>
              </span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>Zero output tokens · Human sign-off required for Gold</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleSortByReadiness(!sortByReadiness)}
            aria-pressed={sortByReadiness}
            className={`px-3 py-1.5 rounded-xl border type-label whitespace-nowrap cursor-pointer transition-colors ${
              sortByReadiness
                ? 'wf-cartoon-card mac-button-primary text-[#1E4332]'
                : 'mac-button-secondary text-[#29362E]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 inline mr-1.5" aria-hidden="true" />
            <span>{sortByReadiness ? 'Sorted by readiness' : 'Sort by readiness'}</span>
          </button>

          <select
            aria-label="Filter queue by calibrated triage lane"
            value={laneFilter}
            onChange={(e) =>
              onChangeLaneFilter(e.target.value as DatasetTriageLane | 'human_review' | 'all')
            }
            className="mac-input px-3 py-1.5 type-label font-normal"
          >
            <option value="all">All triage lanes</option>
            <option value="ready_for_focus_label">Ready for Focus labeling</option>
            <option value="needs_rights_or_source_check">Rights / provenance check</option>
            <option value="needs_pathology_review">Pathology / lesion review</option>
            <option value="flag_low_quality">Quarantine low quality</option>
            <option value="human_review">Human review (low confidence)</option>
          </select>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-[#FBE4DF] border border-[#E4B4AB] flex items-start justify-between gap-3 type-body text-[#8F241E]"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-1" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="type-label text-[#8F241E] hover:underline shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {isBusy && !activeDecision ? (
        <DecisionSkeletonBlock
          rows={3}
          label={
            batchProgress
              ? `Evaluating specimen ${batchProgress.done + 1} of ${batchProgress.total} with gemini-decision-1…`
              : `Evaluating ${activeTask?.sampleId ?? 'specimen'} with gemini-decision-1…`
          }
        />
      ) : activeDecision && activeTask ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2 border-t border-[#E2E0D6]">
          {/* Column 1: Ordered Rubric Readiness Score (0–3) */}
          <div className="lg:col-span-4 space-y-2.5 lg:pr-4 lg:border-r lg:border-[#E2E0D6]">
            <div className="flex items-baseline justify-between gap-2">
              <p className="type-meta font-semibold text-[#425048]">
                Annotation readiness (<span className="type-data text-[13px]">{activeDecision.sampleId}</span>)
              </p>
              <span className="type-meta text-[#425048]">
                conf{' '}
                <span className="type-data text-[13px]">
                  {Math.round(activeDecision.readiness.confidence * 100)}%
                </span>
              </span>
            </div>

            <div className="flex items-baseline gap-2">
              <span className="type-kpi text-[#1E4332]">
                {activeDecision.readiness.score.toFixed(2)}
              </span>
              <span className="type-meta text-[#425048]">
                / {activeDecision.readiness.maxLevel}.00 rubric index
              </span>
            </div>

            <div className="h-2.5 w-full rounded-md bg-[#E4E2D8] overflow-hidden border border-[#CECBC0]">
              <div
                className="h-full bg-[#1E4332] transition-transform duration-150 origin-left"
                style={{
                  transform: `scaleX(${Math.max(0.04, activeDecision.readiness.normalized)})`,
                }}
              />
            </div>

            <p className="type-body text-[#29362E]">
              <strong className="text-[#141E18]">Top level ({activeDecision.readiness.topLevelIndex}):</strong>{' '}
              {activeDecision.readiness.topLevelLabel}
            </p>
          </div>

          {/* Column 2: Calibrated Routing Choice + Probability Distribution */}
          <div className="lg:col-span-4 space-y-2.5 lg:pr-4 lg:border-r lg:border-[#E2E0D6]">
            <div className="flex items-baseline justify-between gap-2">
              <p className="type-meta font-semibold text-[#425048]">Recommended routing lane</p>
              <span className="type-meta text-[#425048]">
                conf{' '}
                <span className="type-data text-[13px]">
                  {Math.round(activeDecision.triageLane.confidence * 100)}%
                </span>
              </span>
            </div>

            <p className="type-card-title text-[#141E18]">
              {TRIAGE_LANE_LABELS[activeDecision.triageLane.effectiveChoice]}
            </p>

            <div className="space-y-1.5 pt-1">
              {Object.entries(activeDecision.triageLane.probabilities)
                .sort(([, a], [, b]) => b - a)
                .slice(0, 3)
                .map(([laneKey, prob]) => {
                  const pct = Math.round(prob * 100);
                  const label =
                    TRIAGE_LANE_LABELS[laneKey as DatasetTriageLane] ?? laneKey;
                  return (
                    <div key={laneKey} className="space-y-0.5">
                      <div className="flex items-center justify-between type-meta">
                        <span className="text-[#29362E] truncate">{label}</span>
                        <span className="type-data text-[13px] text-[#141E18]">{pct}%</span>
                      </div>
                      <div className="h-1.5 w-full rounded bg-[#E4E2D8] overflow-hidden">
                        <div
                          className="h-full bg-[#35634C] origin-left"
                          style={{ transform: `scaleX(${Math.max(0.02, prob)})` }}
                        />
                      </div>
                    </div>
                  );
                })}
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={() => onOpenFocusTask(activeTask.id)}
                className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl type-label text-[#1E4332] whitespace-nowrap cursor-pointer"
              >
                <span>Open {activeTask.sampleId} in Focus</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Column 3: 3 Calibrated Yes/No Quality Gates */}
          <div className="lg:col-span-4 divide-y divide-[#E4E2D8]">
            <NoulGateRow gate={activeDecision.gates.photoIsClearFocused} />
            <NoulGateRow gate={activeDecision.gates.containsVisibleFoliage} />
            <NoulGateRow
              gate={activeDecision.gates.suspectedSyntheticOrPlaceholder}
              invertTone
            />
          </div>
        </div>
      ) : (
        <p className="type-body text-[#425048]">
          Select a specimen row below or click{' '}
          <strong className="text-[#141E18]">
            {activeTask ? `Score ${activeTask.sampleId}` : 'Triage top 6 in queue'}
          </strong>{' '}
          to run calibrated yes/no quality checks, routing classification, and annotation readiness
          scoring with zero output tokens.
        </p>
      )}
    </section>
  );
};
