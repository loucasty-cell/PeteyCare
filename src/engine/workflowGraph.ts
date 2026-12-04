import type { AnnotationTask } from '../types/annotation.ts';
import {
  computeDatasetBucketCounts,
  computeSplitOverlaps,
  computeTaskBlockerReasons,
  type DatasetBucket,
  type ReviewBlockerBucket,
} from './labelingWorkflow.ts';
import {
  evaluatePersistedReleaseAudit,
  type ReleaseBlocker,
  type ReleaseView,
} from './releaseVerification.ts';

export type WorkflowNodeId =
  | 'import'
  | 'rights-dedupe'
  | 'human-label'
  | 'review-split'
  | 'train-calibrate'
  | 'locked-holdout'
  | 'evaluate'
  | 'release';

export type WorkflowEdgeId =
  | 'e-import-rights'
  | 'e-rights-label'
  | 'e-label-split'
  | 'e-split-train'
  | 'e-split-holdout'
  | 'e-train-eval'
  | 'e-holdout-eval'
  | 'e-eval-release'
  | 'e-feedback-next-batch';

export type WorkflowNodeStatus =
  | 'not-started'
  | 'ready'
  | 'running'
  | 'blocked'
  | 'complete'
  | 'unavailable';

export type WorkflowLane = 'main' | 'development' | 'holdout' | 'feedback';

export interface WorkflowActionTarget {
  label: string;
  destination: 'import-photos' | 'tasks' | 'focus' | 'review' | 'releases' | 'ml-ops' | 'trials';
  bucket?: DatasetBucket;
  blocker?: ReviewBlockerBucket | 'all';
  releaseId?: string;
}

export interface WorkflowReleaseSummary {
  id: string;
  releaseTag: string;
  view: ReleaseView;
  createdAt?: string;
}

export interface WorkflowRunRecord {
  id: string;
  runName: string;
  taskType: string;
  backbone: string;
  datasetReleaseId?: string | null;
  manifestSha256?: string | null;
  workerStatus?: string;
  status: string;
  leakageAuditPassed?: boolean;
  modelCardJson?: Record<string, unknown> | null;
  createdAt: string;
}

export interface RunEvaluationMetrics {
  runId: string;
  runName: string;
  backbone: string;
  holdoutReleaseId: string | null;
  acceptedPrecisionPct: number | null;
  knownCoveragePct: number | null;
  unknownFalseAcceptancePct: number | null;
  sampleSupport: number | null;
  groupSupport: number | null;
  uncertaintyNote: string | null;
}

export interface ComparableEvaluationSummary {
  comparability: 'comparable' | 'not-comparable' | 'not-measured';
  reason: string;
  holdoutReleaseId: string | null;
  baseline: RunEvaluationMetrics | null;
  candidate: RunEvaluationMetrics | null;
  deltas: {
    acceptedPrecisionDeltaPct: number | null;
    knownCoverageDeltaPct: number | null;
    unknownFalseAcceptanceDeltaPct: number | null;
  } | null;
  tradeoffNote: string | null;
}

export interface WorkflowNodeModel {
  id: WorkflowNodeId;
  stepCode: string;
  title: string;
  lane: WorkflowLane;
  status: WorkflowNodeStatus;
  statusLabel: string;
  primaryMetric: string;
  secondaryNote: string;
  inputs: string[];
  outputs: string[];
  gate: string;
  whatItImproves: string;
  evidenceLabel: string;
  evidenceTarget: WorkflowActionTarget;
  action: WorkflowActionTarget;
  blockerCount: number;
  blockerMessage?: string;
}

export interface WorkflowEdgeModel {
  id: WorkflowEdgeId;
  from: WorkflowNodeId;
  to: WorkflowNodeId;
  lane: WorkflowLane;
  label?: string;
  state: 'inactive' | 'ready' | 'active' | 'blocked';
  visible: boolean;
}

export interface WorkflowJoinReadiness {
  devReady: boolean;
  holdoutReady: boolean;
  status: 'both-blocked' | 'dev-only' | 'holdout-only' | 'both-ready';
  explanation: string;
}

export interface WorkflowGraphInput {
  tasks: readonly AnnotationTask[];
  frozenReleases: readonly WorkflowReleaseSummary[];
  selectedReleaseId?: string | null;
  mlRuns: readonly WorkflowRunRecord[];
  workerConfigured: boolean;
  storageConfigured: boolean;
  loading?: boolean;
  offlineOrStale?: boolean;
  pendingDraftCount?: number;
}

export interface WorkflowGraphModel {
  nodes: WorkflowNodeModel[];
  nodesById: Record<WorkflowNodeId, WorkflowNodeModel>;
  edges: WorkflowEdgeModel[];
  join: WorkflowJoinReadiness;
  evaluation: ComparableEvaluationSummary;
  selectedRelease: WorkflowReleaseSummary | null;
  hasRealData: boolean;
  hasSyntheticOnly: boolean;
  syntheticCount: number;
  totalBlockerCount: number;
  feedbackQueueCount: number;
  nextAction: {
    summary: string;
    blockerSummary: string;
    action: WorkflowActionTarget;
  };
  flags: {
    loading: boolean;
    offlineOrStale: boolean;
    workerConfigured: boolean;
    storageConfigured: boolean;
    pendingDraftCount: number;
  };
}

const STATUS_LABELS: Record<WorkflowNodeStatus, string> = {
  'not-started': 'Not started',
  ready: 'Ready',
  running: 'Running',
  blocked: 'Blocked',
  complete: 'Complete',
  unavailable: 'Unavailable',
};

function isSynthetic(task: AnnotationTask): boolean {
  return task.source === 'fixture-batch' || task.dataOrigin === 'synthetic';
}

function readFiniteNumber(obj: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
}

function readNonEmptyString(obj: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === 'string' && v.trim().length > 0) return v.trim();
  }
  return null;
}

function extractRunMetrics(run: WorkflowRunRecord): RunEvaluationMetrics {
  const card = (run.modelCardJson ?? {}) as Record<string, unknown>;
  const evalObj =
    card.evaluation && typeof card.evaluation === 'object'
      ? (card.evaluation as Record<string, unknown>)
      : card;

  const holdoutReleaseId =
    readNonEmptyString(evalObj, ['holdoutReleaseId', 'holdout_release_id', 'lockedHoldoutId']) ??
    readNonEmptyString(card, ['holdoutReleaseId', 'holdout_release_id', 'datasetReleaseId']) ??
    (run.datasetReleaseId?.trim() || null);

  return {
    runId: run.id,
    runName: run.runName,
    backbone: run.backbone,
    holdoutReleaseId,
    acceptedPrecisionPct: readFiniteNumber(evalObj, [
      'acceptedPrecisionPct',
      'accepted_precision_pct',
      'acceptedPrecision',
    ]),
    knownCoveragePct: readFiniteNumber(evalObj, [
      'knownCoveragePct',
      'known_coverage_pct',
      'knownCoverage',
    ]),
    unknownFalseAcceptancePct: readFiniteNumber(evalObj, [
      'unknownFalseAcceptancePct',
      'unknown_false_acceptance_pct',
      'unknownFalseAcceptance',
    ]),
    sampleSupport: readFiniteNumber(evalObj, ['sampleSupport', 'sample_support', 'nSamples']),
    groupSupport: readFiniteNumber(evalObj, ['groupSupport', 'group_support', 'nGroups']),
    uncertaintyNote: readNonEmptyString(evalObj, [
      'uncertaintyNote',
      'uncertainty_note',
      'confidenceInterval',
    ]),
  };
}

function hasMeasuredEvaluation(metrics: RunEvaluationMetrics): boolean {
  return (
    metrics.acceptedPrecisionPct !== null ||
    metrics.knownCoveragePct !== null ||
    metrics.unknownFalseAcceptancePct !== null
  );
}

/**
 * Pure comparison selector for Baseline vs Candidate evaluation runs.
 * Enforces strict holdout matching: differing holdout IDs return 'not-comparable' with ZERO delta.
 * Missing metrics return 'not-measured' — never fabricates percentages.
 */
export function deriveComparableEvaluation(
  mlRuns: readonly WorkflowRunRecord[]
): ComparableEvaluationSummary {
  const measuredRuns = mlRuns
    .map((r) => ({ run: r, metrics: extractRunMetrics(r) }))
    .filter(({ metrics }) => hasMeasuredEvaluation(metrics));

  if (measuredRuns.length === 0) {
    return {
      comparability: 'not-measured',
      reason: 'Not measured — no stored held-out evaluation reports exist yet.',
      holdoutReleaseId: null,
      baseline: null,
      candidate: null,
      deltas: null,
      tradeoffNote: null,
    };
  }

  if (measuredRuns.length === 1) {
    const only = measuredRuns[0].metrics;
    return {
      comparability: 'not-measured',
      reason: 'Single evaluated run recorded; a matched baseline and candidate on the same locked holdout are needed for comparison.',
      holdoutReleaseId: only.holdoutReleaseId,
      baseline: only,
      candidate: null,
      deltas: null,
      tradeoffNote: null,
    };
  }

  // Sort oldest-to-newest to pick baseline vs latest candidate
  const sorted = [...measuredRuns].sort((a, b) =>
    a.run.createdAt.localeCompare(b.run.createdAt)
  );
  const candidate = sorted[sorted.length - 1].metrics;
  const baseline = sorted[sorted.length - 2].metrics;

  if (
    !baseline.holdoutReleaseId ||
    !candidate.holdoutReleaseId ||
    baseline.holdoutReleaseId !== candidate.holdoutReleaseId
  ) {
    return {
      comparability: 'not-comparable',
      reason: `Not comparable — baseline holdout (${baseline.holdoutReleaseId ?? 'missing'}) differs from candidate holdout (${candidate.holdoutReleaseId ?? 'missing'}).`,
      holdoutReleaseId: null,
      baseline,
      candidate,
      deltas: null,
      tradeoffNote: 'Run both models on the exact same locked holdout before comparing scores.',
    };
  }

  const precisionDelta =
    baseline.acceptedPrecisionPct !== null && candidate.acceptedPrecisionPct !== null
      ? Number((candidate.acceptedPrecisionPct - baseline.acceptedPrecisionPct).toFixed(2))
      : null;
  const coverageDelta =
    baseline.knownCoveragePct !== null && candidate.knownCoveragePct !== null
      ? Number((candidate.knownCoveragePct - baseline.knownCoveragePct).toFixed(2))
      : null;
  const unknownFaDelta =
    baseline.unknownFalseAcceptancePct !== null && candidate.unknownFalseAcceptancePct !== null
      ? Number(
          (candidate.unknownFalseAcceptancePct - baseline.unknownFalseAcceptancePct).toFixed(2)
        )
      : null;

  let tradeoffNote: string | null = null;
  if (precisionDelta !== null && coverageDelta !== null) {
    if (precisionDelta > 0 && coverageDelta < 0) {
      tradeoffNote = `Tradeoff: accepted precision increased (${precisionDelta > 0 ? '+' : ''}${precisionDelta} pp) while known coverage fell (${coverageDelta} pp).`;
    } else if (precisionDelta < 0 && coverageDelta > 0) {
      tradeoffNote = `Tradeoff: known coverage increased (+${coverageDelta} pp) while accepted precision fell (${precisionDelta} pp).`;
    } else if (unknownFaDelta !== null && unknownFaDelta > 0) {
      tradeoffNote = `Regression warning: unknown false acceptance rose by +${unknownFaDelta} pp.`;
    }
  }

  return {
    comparability: 'comparable',
    reason: `Matched comparison on locked holdout ${candidate.holdoutReleaseId}.`,
    holdoutReleaseId: candidate.holdoutReleaseId,
    baseline,
    candidate,
    deltas: {
      acceptedPrecisionDeltaPct: precisionDelta,
      knownCoverageDeltaPct: coverageDelta,
      unknownFalseAcceptanceDeltaPct: unknownFaDelta,
    },
    tradeoffNote,
  };
}

function mapBlockerCodeToTarget(
  blocker: ReleaseBlocker | undefined,
  releaseId?: string
): WorkflowActionTarget {
  if (!blocker) {
    return { label: 'Open releases', destination: 'releases', releaseId };
  }
  switch (blocker.code) {
    case 'MISSING_RIGHTS':
    case 'MISSING_ATTRIBUTION':
      return { label: 'Resolve missing rights', destination: 'review', blocker: 'missing-rights' };
    case 'MISSING_ORIGINAL':
    case 'MISSING_ASSET_BYTES':
    case 'ASSET_HASH_MISMATCH':
      return {
        label: 'Inspect missing originals',
        destination: 'review',
        blocker: 'missing-original',
      };
    case 'UNREVIEWED_EVAL_ROW':
    case 'PENDING_PROPOSAL':
    case 'UNASSIGNED_OR_UNLABELED':
      return { label: 'Open pending review', destination: 'review', blocker: 'pending-review' };
    case 'DUPLICATE_CONFLICT':
      return { label: 'Resolve duplicates', destination: 'review', blocker: 'duplicate' };
    case 'PLANT_SPLIT_OVERLAP':
    case 'CLUSTER_SPLIT_OVERLAP':
    case 'HOUSEHOLD_SPLIT_OVERLAP':
      return { label: 'Fix split overlap', destination: 'review', blocker: 'split-overlap' };
    case 'SYNTHETIC_CONTAMINATION':
      return { label: 'Inspect synthetic rows', destination: 'review', blocker: 'synthetic' };
    default:
      return { label: 'Open release gate', destination: 'releases', releaseId };
  }
}

/**
 * Single authoritative pure selector deriving the complete directed Botanical Workflow Graph
 * from real dataset rows, immutable frozen releases, and stored ML run records.
 *
 * Guarantees:
 * - Synthetic/demo tasks never mark a real workflow ready or complete.
 * - Empty dataset never marks Import or any downstream stage complete.
 * - Browser preview audit never marks Release verified/complete.
 * - Unconfigured worker never reports a running job.
 * - Evaluation join explicitly distinguishes development readiness vs locked holdout readiness.
 */
export function deriveWorkflowGraph(input: WorkflowGraphInput): WorkflowGraphModel {
  const realTasks = input.tasks.filter((t) => !isSynthetic(t));
  const syntheticCount = input.tasks.length - realTasks.length;
  const hasRealData = realTasks.length > 0;
  const hasSyntheticOnly = !hasRealData && syntheticCount > 0;

  const overlaps = computeSplitOverlaps(realTasks);
  const bucketCounts = computeDatasetBucketCounts(realTasks);

  // 1. Import metrics
  const originalCount = realTasks.filter((t) => Boolean(t.originalPhoto)).length;
  const plantIds = new Set(
    realTasks.map((t) => t.plantInstanceId?.trim()).filter((v): v is string => Boolean(v))
  );

  // 2. Rights + dedupe metrics
  const clearedAssets = realTasks.filter(
    (t) =>
      t.rightsReview === 'approved' &&
      Boolean(t.originalPhoto) &&
      t.qualityIssue !== 'Duplicate'
  ).length;
  const missingRightsCount = realTasks.filter((t) => t.rightsReview !== 'approved').length;
  const missingOriginalsCount = realTasks.filter((t) => !t.originalPhoto).length;
  const unresolvedClustersCount = realTasks.filter(
    (t) => !t.clusterId?.trim() || t.qualityIssue === 'Duplicate'
  ).length;
  const rightsBlockers = missingRightsCount + missingOriginalsCount + unresolvedClustersCount;

  // 3. Human label metrics
  const manuallyLabeledCount = realTasks.filter(
    (t) => t.status === 'labeled' && Boolean(t.groundTruthSpeciesId)
  ).length;
  const remainingToLabelCount = bucketCounts['to-label'];

  // 4. Group review + split metrics
  const approvedTasks = realTasks.filter(
    (t) => t.status === 'labeled' && Boolean(t.humanReviewed)
  );
  const approvedGroupIds = new Set(
    approvedTasks
      .map((t) => t.plantInstanceId?.trim() || t.clusterId?.trim() || t.id)
      .filter(Boolean)
  );
  const splitCounts = {
    train: realTasks.filter((t) => t.split === 'train').length,
    val: realTasks.filter((t) => t.split === 'val').length,
    test: realTasks.filter((t) => t.split === 'test').length,
  };
  const leakageCount =
    overlaps.overlappingPlantIds.size + overlaps.overlappingClusterIds.size;
  const unreviewedEvalCount = realTasks.filter(
    (t) => (t.split === 'val' || t.split === 'test') && !t.humanReviewed
  ).length;
  const flaggedReviewCount = realTasks.filter((t) => t.status === 'review').length;
  const modelDisagreementCount = realTasks.filter((t) =>
    computeTaskBlockerReasons(
      t,
      overlaps.overlappingPlantIds,
      overlaps.overlappingClusterIds
    ).includes('model-disagreement')
  ).length;

  // Preview metadata audit (strictly informational — NEVER satisfies verified release gate)
  const localPreviewAudit = evaluatePersistedReleaseAudit(realTasks, {
    requireVerifiedStorage: false,
  });

  // Select active frozen release (explicit selection or latest verified, else latest frozen)
  const verifiedReleases = input.frozenReleases.filter((r) => r.view.status === 'verified');
  const selectedRelease =
    (input.selectedReleaseId
      ? input.frozenReleases.find((r) => r.id === input.selectedReleaseId)
      : null) ??
    verifiedReleases[0] ??
    input.frozenReleases[0] ??
    null;

  const activeVerifiedRelease =
    selectedRelease && selectedRelease.view.status === 'verified' ? selectedRelease : null;

  // Runs linked to selected/verified release (or all runs if none selected)
  const relevantRuns = activeVerifiedRelease
    ? input.mlRuns.filter((r) => r.datasetReleaseId === activeVerifiedRelease.id)
    : input.mlRuns;

  const runningJob = relevantRuns.find(
    (r) => r.status === 'running' || r.workerStatus === 'running'
  );
  const completedTrainedRun = relevantRuns.find(
    (r) =>
      r.status === 'completed' ||
      r.status === 'evaluated' ||
      hasMeasuredEvaluation(extractRunMetrics(r))
  );

  // Evaluate comparable baseline vs candidate summary
  const evaluation = deriveComparableEvaluation(input.mlRuns);

  // Failure feedback queue (only live when an actual flagged review queue or failure report exists)
  const failureReportCount = input.mlRuns.filter(
    (r) => r.status === 'failed' || r.workerStatus === 'failed'
  ).length;
  const feedbackQueueCount = flaggedReviewCount + failureReportCount;

  // --- NODE STATUS DERIVATION ---
  // Node 1: Import originals
  const importStatus: WorkflowNodeStatus = !hasRealData
    ? 'not-started'
    : originalCount === 0
      ? 'blocked'
      : 'complete';

  // Node 2: Rights + dedupe
  const rightsStatus: WorkflowNodeStatus = !hasRealData
    ? 'not-started'
    : rightsBlockers > 0
      ? 'blocked'
      : 'complete';

  // Node 3: Human labels
  const labelStatus: WorkflowNodeStatus = !hasRealData
    ? 'not-started'
    : remainingToLabelCount > 0
      ? 'ready'
      : manuallyLabeledCount > 0
        ? 'complete'
        : 'not-started';

  // Node 4: Group review + split
  const splitHasAllThree =
    splitCounts.train > 0 && splitCounts.val > 0 && splitCounts.test > 0;
  const reviewSplitBlockers =
    leakageCount + unreviewedEvalCount + flaggedReviewCount + bucketCounts['needs-review'];
  const reviewSplitStatus: WorkflowNodeStatus = !hasRealData
    ? 'not-started'
    : leakageCount > 0 || unreviewedEvalCount > 0
      ? 'blocked'
      : approvedTasks.length > 0 && splitHasAllThree && bucketCounts['needs-review'] === 0
        ? 'complete'
        : manuallyLabeledCount > 0 || flaggedReviewCount > 0
          ? 'ready'
          : 'not-started';

  // Node 5 (Development lane): Train + calibrate
  const trainStatus: WorkflowNodeStatus = runningJob
    ? 'running'
    : completedTrainedRun && activeVerifiedRelease
      ? 'complete'
      : !input.workerConfigured
        ? 'unavailable'
        : activeVerifiedRelease
          ? 'ready'
          : hasRealData
            ? 'blocked'
            : 'not-started';

  // Node 6 (Locked holdout lane): Locked holdout
  const holdoutVerified = Boolean(
    activeVerifiedRelease &&
      activeVerifiedRelease.view.status === 'verified' &&
      activeVerifiedRelease.view.splitCounts.test > 0
  );
  const holdoutStatus: WorkflowNodeStatus = holdoutVerified
    ? 'complete'
    : hasRealData
      ? 'blocked'
      : 'not-started';

  // Join readiness for Evaluate
  const devReady = trainStatus === 'complete';
  const holdoutReady = holdoutStatus === 'complete';
  const joinStatus: WorkflowJoinReadiness['status'] =
    devReady && holdoutReady
      ? 'both-ready'
      : devReady && !holdoutReady
        ? 'dev-only'
        : !devReady && holdoutReady
          ? 'holdout-only'
          : 'both-blocked';

  const joinExplanation =
    joinStatus === 'both-ready'
      ? 'Both a trained candidate (development train/val) and a locked server-verified holdout exist for matched evaluation.'
      : joinStatus === 'dev-only'
        ? 'Development run exists, but the locked holdout release is not verified yet.'
        : joinStatus === 'holdout-only'
          ? input.workerConfigured
            ? 'Locked holdout is verified, waiting on a completed training run from development.jsonl.'
            : 'Locked holdout is verified, but the training worker is not configured yet.'
          : !hasRealData
            ? 'Import, label, and freeze a verified dataset before evaluation can run.'
            : 'Requires both a completed development run and a server-verified locked holdout.';

  // Node 7: Evaluate
  const evaluateStatus: WorkflowNodeStatus =
    evaluation.comparability === 'comparable' && holdoutReady
      ? 'complete'
      : evaluation.comparability === 'not-comparable'
        ? 'blocked'
        : joinStatus === 'both-ready'
          ? 'ready'
          : !input.workerConfigured && holdoutReady
            ? 'unavailable'
            : hasRealData
              ? 'blocked'
              : 'not-started';

  // Node 8: Release
  const firstReleaseBlocker: ReleaseBlocker | undefined =
    selectedRelease?.view.status === 'blocked'
      ? selectedRelease.view.blockers[0]
      : localPreviewAudit.blockers[0];

  const releaseStatus: WorkflowNodeStatus = activeVerifiedRelease
    ? 'complete'
    : !hasRealData
      ? 'not-started'
      : !input.storageConfigured
        ? 'blocked'
        : 'blocked';

  const releaseBlockerReason = activeVerifiedRelease
    ? undefined
    : !hasRealData
      ? 'No real specimen records imported yet.'
      : !input.storageConfigured
        ? 'Private original-image storage not configured (PETEY_PRIVATE_STORAGE_DIR); preview audit cannot verify bytes.'
        : firstReleaseBlocker?.message ??
          'Freeze an immutable verified release on the server to enable verified downloads.';

  // Build typed nodes
  const importNode: WorkflowNodeModel = {
    id: 'import',
    stepCode: '01',
    title: 'Import originals',
    lane: 'main',
    status: importStatus,
    statusLabel: STATUS_LABELS[importStatus],
    primaryMetric: hasRealData
      ? `${originalCount} original${originalCount === 1 ? '' : 's'} · ${plantIds.size} plant${plantIds.size === 1 ? '' : 's'}`
      : '0 originals · 0 plants',
    secondaryNote: hasSyntheticOnly
      ? `${syntheticCount} synthetic demo rows isolated (excluded from real pipeline)`
      : hasRealData
        ? `${realTasks.length} real specimen record${realTasks.length === 1 ? '' : 's'} ingested`
        : 'Import real specimen photos to begin',
    inputs: ['Original specimen photos, CSV/JSONL manifests, or Detection Lens scans'],
    outputs: ['Persisted raw specimen tasks with plant_instance_id and source provenance'],
    gate: 'At least 1 original non-synthetic specimen photograph with intact image bytes.',
    whatItImproves:
      'Capturing independent plants under real indoor lighting expands species diversity instead of repeating the same pot.',
    evidenceLabel: hasRealData
      ? `${realTasks.length} persisted rows (${originalCount} original)`
      : 'No real specimen photos imported',
    evidenceTarget: { label: 'View imported tasks', destination: 'tasks', bucket: 'all' },
    action: {
      label: hasRealData ? 'Import more photos' : 'Import photos',
      destination: 'import-photos',
    },
    blockerCount: hasRealData && originalCount === 0 ? realTasks.length : 0,
    blockerMessage:
      hasRealData && originalCount === 0
        ? 'Imported rows are missing original photograph flags.'
        : undefined,
  };

  const rightsNode: WorkflowNodeModel = {
    id: 'rights-dedupe',
    stepCode: '02',
    title: 'Rights + dedupe',
    lane: 'main',
    status: rightsStatus,
    statusLabel: STATUS_LABELS[rightsStatus],
    primaryMetric: hasRealData
      ? `${clearedAssets} cleared · ${missingOriginalsCount} missing orig · ${unresolvedClustersCount} clusters`
      : '0 cleared · 0 clusters',
    secondaryNote:
      missingRightsCount > 0
        ? `${missingRightsCount} asset${missingRightsCount === 1 ? '' : 's'} awaiting rights approval`
        : hasRealData
          ? 'All ingested assets have approved rights and cluster IDs'
          : 'Waiting on imported originals',
    inputs: ['Raw specimen tasks with creator, license, and source URL metadata'],
    outputs: ['Rights-approved, deduplicated specimen records grouped by cluster_id'],
    gate: 'Every row requires rights_review="approved", original=true, attribution fields, and a non-duplicate cluster_id.',
    whatItImproves:
      'Deduplicating burst shots and verifying rights prevents near-identical images from inflating evaluation metrics and protects dataset provenance.',
    evidenceLabel: hasRealData
      ? `${missingRightsCount} rights · ${missingOriginalsCount} missing orig · ${unresolvedClustersCount} clusters`
      : 'No records audited yet',
    evidenceTarget: {
      label: 'Inspect rights & dedupe queue',
      destination: 'review',
      blocker:
        missingRightsCount > 0
          ? 'missing-rights'
          : missingOriginalsCount > 0
            ? 'missing-original'
            : 'duplicate',
    },
    action: {
      label:
        missingRightsCount > 0
          ? 'Review missing rights'
          : missingOriginalsCount > 0
            ? 'Review missing originals'
            : unresolvedClustersCount > 0
              ? 'Resolve duplicate clusters'
              : 'Open Review queue',
      destination: 'review',
      blocker:
        missingRightsCount > 0
          ? 'missing-rights'
          : missingOriginalsCount > 0
            ? 'missing-original'
            : unresolvedClustersCount > 0
              ? 'duplicate'
              : 'all',
    },
    blockerCount: rightsBlockers,
    blockerMessage:
      rightsBlockers > 0
        ? `${missingRightsCount} missing rights, ${missingOriginalsCount} missing originals, ${unresolvedClustersCount} unresolved clusters.`
        : undefined,
  };

  const labelNode: WorkflowNodeModel = {
    id: 'human-label',
    stepCode: '03',
    title: 'Human labels',
    lane: 'main',
    status: labelStatus,
    statusLabel: STATUS_LABELS[labelStatus],
    primaryMetric: `${manuallyLabeledCount} labeled · ${remainingToLabelCount} remaining`,
    secondaryNote:
      modelDisagreementCount > 0
        ? `${modelDisagreementCount} model disagreement${modelDisagreementCount === 1 ? '' : 's'} · predictions are hints only`
        : 'Explicit human species choice required (predictions are hints only)',
    inputs: ['Unlabeled specimen photos (model suggestions hidden by default)'],
    outputs: ['Human species choice (known or explicit Unsure) + ternary foliar symptom assessment'],
    gate: 'Explicit human decision via discriminated ReviewIntent; absent choice stays a draft and never falls back to a model guess.',
    whatItImproves:
      'Blind human labeling with an explicit Unsure option and separate Not-assessed symptom state stops model anchoring bias and false Healthy labels.',
    evidenceLabel: `${manuallyLabeledCount} saved · ${remainingToLabelCount} to label`,
    evidenceTarget: { label: 'View To-label queue', destination: 'tasks', bucket: 'to-label' },
    action: {
      label: remainingToLabelCount > 0 ? 'Label next' : 'Review labeled tasks',
      destination: remainingToLabelCount > 0 ? 'focus' : 'tasks',
      bucket: remainingToLabelCount > 0 ? 'to-label' : 'all',
    },
    blockerCount: remainingToLabelCount,
  };

  const reviewSplitNode: WorkflowNodeModel = {
    id: 'review-split',
    stepCode: '04',
    title: 'Group review + split',
    lane: 'main',
    status: reviewSplitStatus,
    statusLabel: STATUS_LABELS[reviewSplitStatus],
    primaryMetric: `${approvedGroupIds.size} approved groups · T:${splitCounts.train} V:${splitCounts.val} Te:${splitCounts.test}`,
    secondaryNote:
      leakageCount > 0
        ? `${leakageCount} cross-split leakage warning${leakageCount === 1 ? '' : 's'}`
        : unreviewedEvalCount > 0
          ? `${unreviewedEvalCount} eval row${unreviewedEvalCount === 1 ? '' : 's'} pending human approval`
          : hasRealData
            ? 'Connected components grouped by plant, cluster, and household'
            : 'Waiting on human-labeled tasks',
    inputs: ['Saved human labels, plant_instance_id, cluster_id, and household_id'],
    outputs: ['Human-approved groups split cleanly into Development (train/val) and Locked holdout (test)'],
    gate: 'Zero plant/cluster/household overlap across splits; all val/test rows human_reviewed=true and domain="indoor".',
    whatItImproves:
      'Grouping photos of the same plant keeps a near-duplicate from making the test score look better.',
    evidenceLabel:
      leakageCount > 0
        ? `${leakageCount} split overlap warnings`
        : `${approvedTasks.length} approved · ${bucketCounts['needs-review']} needs review`,
    evidenceTarget: {
      label: 'Open Review & Split queue',
      destination: 'review',
      blocker: leakageCount > 0 ? 'split-overlap' : 'pending-review',
    },
    action: {
      label:
        leakageCount > 0
          ? 'Fix split overlaps'
          : bucketCounts['needs-review'] > 0
            ? 'Approve pending review'
            : 'Open Review & Split',
      destination: 'review',
      blocker: leakageCount > 0 ? 'split-overlap' : 'pending-review',
    },
    blockerCount: reviewSplitBlockers,
    blockerMessage:
      leakageCount > 0
        ? `${leakageCount} cross-split plant/cluster overlaps detected.`
        : unreviewedEvalCount > 0
          ? `${unreviewedEvalCount} val/test rows require human evaluation approval.`
          : undefined,
  };

  const trainNode: WorkflowNodeModel = {
    id: 'train-calibrate',
    stepCode: '05A',
    title: 'Train + calibrate',
    lane: 'development',
    status: trainStatus,
    statusLabel: STATUS_LABELS[trainStatus],
    primaryMetric: activeVerifiedRelease
      ? `${activeVerifiedRelease.releaseTag} · ${
          runningJob
            ? 'Worker running'
            : input.workerConfigured
              ? `${relevantRuns.length} run${relevantRuns.length === 1 ? '' : 's'}`
              : 'Worker not configured'
        }`
      : input.workerConfigured
        ? 'No verified dataset linked'
        : 'Worker not configured',
    secondaryNote: 'Receives development.jsonl (train + val ONLY — test split strictly excluded)',
    inputs: ['Immutable development.jsonl (train + val) + verified manifest SHA-256'],
    outputs: ['Calibrated candidate checkpoint + model card bound to dataset_release_id'],
    gate: 'Verified immutable release ID, verified digest, zero test rows in development bundle, and configured training worker.',
    whatItImproves:
      'Calibrating confidence thresholds on validation splits lets the model abstain on uncertain specimens instead of overconfident misclassifications.',
    evidenceLabel: runningJob
      ? `Running: ${runningJob.runName}`
      : completedTrainedRun
        ? `Latest run: ${completedTrainedRun.runName}`
        : input.workerConfigured
          ? 'No training runs recorded yet'
          : 'Worker not configured (set PETEY_TRAINING_WORKER_URL)',
    evidenceTarget: { label: 'Open Model Runs', destination: 'ml-ops' },
    action: {
      label: activeVerifiedRelease ? 'Open Model Runs' : 'Verify dataset release',
      destination: activeVerifiedRelease ? 'ml-ops' : 'releases',
      releaseId: activeVerifiedRelease?.id,
    },
    blockerCount: trainStatus === 'blocked' || trainStatus === 'unavailable' ? 1 : 0,
    blockerMessage: !input.workerConfigured
      ? 'Training worker is not configured (PETEY_TRAINING_WORKER_URL). No job is running.'
      : !activeVerifiedRelease
        ? 'Requires a server-verified frozen release before development.jsonl can be dispatched.'
        : undefined,
  };

  const holdoutNode: WorkflowNodeModel = {
    id: 'locked-holdout',
    stepCode: '05B',
    title: 'Locked holdout',
    lane: 'holdout',
    status: holdoutStatus,
    statusLabel: STATUS_LABELS[holdoutStatus],
    primaryMetric:
      activeVerifiedRelease && activeVerifiedRelease.view.status === 'verified'
        ? `${activeVerifiedRelease.releaseTag} · ${activeVerifiedRelease.view.splitCounts.test} test`
        : 'Not prepared',
    secondaryNote: 'Frozen evaluation_test.jsonl — never exposed to training or feedback edits',
    inputs: ['Human-approved indoor test split frozen at server release time'],
    outputs: ['Immutable evaluation_test.jsonl + cryptographic SHA-256 digest'],
    gate: 'Server-frozen verified release with original asset SHA-256 checks, human_reviewed=true, and zero leakage.',
    whatItImproves:
      'Locking an untouched holdout prevents training leakage and guarantees baseline and candidate runs are scored against identical specimens.',
    evidenceLabel:
      activeVerifiedRelease && activeVerifiedRelease.view.status === 'verified'
        ? `Digest ${activeVerifiedRelease.view.manifestSha256.slice(0, 12)}…`
        : localPreviewAudit.releaseBlocked
          ? `Preview blocked (${localPreviewAudit.blockers.length} findings)`
          : 'Metadata preview passed — server freeze still required',
    evidenceTarget: {
      label: 'Inspect Releases',
      destination: 'releases',
      releaseId: activeVerifiedRelease?.id,
    },
    action: {
      label: holdoutVerified ? 'Inspect locked holdout' : 'Prepare verified release',
      destination: 'releases',
      releaseId: activeVerifiedRelease?.id,
    },
    blockerCount: holdoutVerified ? 0 : hasRealData ? 1 : 0,
    blockerMessage: holdoutVerified
      ? undefined
      : !input.storageConfigured
        ? 'Private original-image storage is not configured; locked holdout cannot be verified.'
        : 'No server-verified frozen release with a locked test split exists yet.',
  };

  const evaluateNode: WorkflowNodeModel = {
    id: 'evaluate',
    stepCode: '06',
    title: 'Evaluate',
    lane: 'main',
    status: evaluateStatus,
    statusLabel: STATUS_LABELS[evaluateStatus],
    primaryMetric:
      evaluation.comparability === 'comparable' && evaluation.candidate
        ? `Prec ${evaluation.candidate.acceptedPrecisionPct ?? '—'}% · Cov ${evaluation.candidate.knownCoveragePct ?? '—'}%`
        : evaluation.comparability === 'not-comparable'
          ? 'Not comparable'
          : 'Not measured',
    secondaryNote:
      evaluation.comparability === 'comparable'
        ? evaluation.tradeoffNote ?? evaluation.reason
        : joinExplanation,
    inputs: [
      'Trained candidate from Development (train/val)',
      'Immutable Locked holdout (evaluation_test.jsonl)',
    ],
    outputs: [
      'Matched baseline vs candidate report: accepted precision, known coverage, unknown false acceptance, support & uncertainty',
    ],
    gate: 'Both prerequisites ready AND baseline/candidate scored on the exact same locked holdout release ID.',
    whatItImproves:
      'Reporting precision, coverage, and unknown false acceptance together on the same locked holdout reveals real tradeoffs instead of cherry-picking a single accuracy number.',
    evidenceLabel:
      evaluation.comparability === 'comparable'
        ? `Holdout ${evaluation.holdoutReleaseId}`
        : evaluation.comparability === 'not-comparable'
          ? 'Holdout IDs differ — not comparable'
          : 'Not measured',
    evidenceTarget: { label: 'Inspect evaluation runs', destination: 'ml-ops' },
    action: {
      label: holdoutReady ? 'Inspect Model Runs' : 'Inspect holdout blockers',
      destination: holdoutReady ? 'ml-ops' : 'releases',
      releaseId: activeVerifiedRelease?.id,
    },
    blockerCount: evaluateStatus === 'blocked' || evaluateStatus === 'unavailable' ? 1 : 0,
    blockerMessage:
      evaluation.comparability === 'not-comparable'
        ? evaluation.reason
        : joinStatus !== 'both-ready'
          ? joinExplanation
          : undefined,
  };

  const releaseActionTarget = activeVerifiedRelease
    ? {
        label: 'Open verified release',
        destination: 'releases' as const,
        releaseId: activeVerifiedRelease.id,
      }
    : mapBlockerCodeToTarget(firstReleaseBlocker, selectedRelease?.id);

  const releaseNode: WorkflowNodeModel = {
    id: 'release',
    stepCode: '07',
    title: 'Release',
    lane: 'main',
    status: releaseStatus,
    statusLabel: STATUS_LABELS[releaseStatus],
    primaryMetric:
      activeVerifiedRelease && activeVerifiedRelease.view.status === 'verified'
        ? `${activeVerifiedRelease.releaseTag} · Verified (${activeVerifiedRelease.view.assetCount} rows)`
        : !hasRealData
          ? 'Not started'
          : !input.storageConfigured
            ? 'Blocked · storage unconfigured'
            : `Blocked · ${Math.max(1, localPreviewAudit.blockers.length)} gate finding${localPreviewAudit.blockers.length === 1 ? '' : 's'}`,
    secondaryNote:
      activeVerifiedRelease && activeVerifiedRelease.view.status === 'verified'
        ? `Immutable snapshot · SHA ${activeVerifiedRelease.view.manifestSha256.slice(0, 10)}…`
        : releaseBlockerReason ?? 'Server freeze required before verified export',
    inputs: ['Server-verified immutable snapshot + SHA-256 asset digests + audit report'],
    outputs: ['Downstream-compatible PeteyPlant verified artifact (canonical, development, locked-test, audit)'],
    gate: 'Server-verified status only; browser previews are strictly labeled Preview manifest (unverified).',
    whatItImproves:
      'Freezing immutable manifests and verifying original file hashes ensures downstream consumers always reproduce the exact audited dataset.',
    evidenceLabel: activeVerifiedRelease
      ? `Verified release ${activeVerifiedRelease.releaseTag}`
      : releaseBlockerReason ?? 'Unverified',
    evidenceTarget: releaseActionTarget,
    action: releaseActionTarget,
    blockerCount: activeVerifiedRelease
      ? 0
      : hasRealData
        ? Math.max(1, localPreviewAudit.blockers.length + (input.storageConfigured ? 0 : 1))
        : 0,
    blockerMessage: releaseBlockerReason,
  };

  const nodes: WorkflowNodeModel[] = [
    importNode,
    rightsNode,
    labelNode,
    reviewSplitNode,
    trainNode,
    holdoutNode,
    evaluateNode,
    releaseNode,
  ];

  const nodesById: Record<WorkflowNodeId, WorkflowNodeModel> = {
    import: importNode,
    'rights-dedupe': rightsNode,
    'human-label': labelNode,
    'review-split': reviewSplitNode,
    'train-calibrate': trainNode,
    'locked-holdout': holdoutNode,
    evaluate: evaluateNode,
    release: releaseNode,
  };

  const edgeStateFromNodes = (
    from: WorkflowNodeStatus,
    to: WorkflowNodeStatus
  ): WorkflowEdgeModel['state'] => {
    if (from === 'not-started') return 'inactive';
    if (from === 'blocked' || to === 'blocked') return 'blocked';
    if (from === 'complete' && (to === 'complete' || to === 'running')) return 'active';
    if (from === 'complete' && to === 'ready') return 'ready';
    if (from === 'complete' && to === 'unavailable') return 'inactive';
    return 'inactive';
  };

  const edges: WorkflowEdgeModel[] = [
    {
      id: 'e-import-rights',
      from: 'import',
      to: 'rights-dedupe',
      lane: 'main',
      state: edgeStateFromNodes(importStatus, rightsStatus),
      visible: true,
    },
    {
      id: 'e-rights-label',
      from: 'rights-dedupe',
      to: 'human-label',
      lane: 'main',
      state: edgeStateFromNodes(rightsStatus, labelStatus),
      visible: true,
    },
    {
      id: 'e-label-split',
      from: 'human-label',
      to: 'review-split',
      lane: 'main',
      state: edgeStateFromNodes(labelStatus, reviewSplitStatus),
      visible: true,
    },
    {
      id: 'e-split-train',
      from: 'review-split',
      to: 'train-calibrate',
      lane: 'development',
      label: 'train + val',
      state: edgeStateFromNodes(reviewSplitStatus, trainStatus),
      visible: true,
    },
    {
      id: 'e-split-holdout',
      from: 'review-split',
      to: 'locked-holdout',
      lane: 'holdout',
      label: 'locked test',
      state: edgeStateFromNodes(reviewSplitStatus, holdoutStatus),
      visible: true,
    },
    {
      id: 'e-train-eval',
      from: 'train-calibrate',
      to: 'evaluate',
      lane: 'development',
      state: devReady
        ? holdoutReady
          ? 'active'
          : 'ready'
        : trainStatus === 'blocked'
          ? 'blocked'
          : 'inactive',
      visible: true,
    },
    {
      id: 'e-holdout-eval',
      from: 'locked-holdout',
      to: 'evaluate',
      lane: 'holdout',
      state: holdoutReady
        ? devReady
          ? 'active'
          : 'ready'
        : holdoutStatus === 'blocked'
          ? 'blocked'
          : 'inactive',
      visible: true,
    },
    {
      id: 'e-eval-release',
      from: 'evaluate',
      to: 'release',
      lane: 'main',
      state: edgeStateFromNodes(evaluateStatus, releaseStatus),
      visible: true,
    },
    {
      id: 'e-feedback-next-batch',
      from: 'evaluate',
      to: 'import',
      lane: 'feedback',
      label: 'Next batch',
      state: feedbackQueueCount > 0 ? 'ready' : 'inactive',
      visible: feedbackQueueCount > 0,
    },
  ];

  // Aggregate real blocker count & actual next action for Tasks summary strip
  const totalBlockerCount =
    rightsBlockers +
    leakageCount +
    unreviewedEvalCount +
    flaggedReviewCount +
    (hasRealData && !input.storageConfigured ? 1 : 0);

  let nextAction: WorkflowGraphModel['nextAction'];
  if (!hasRealData) {
    nextAction = {
      summary: 'Import original specimen photos to start the pipeline.',
      blockerSummary: hasSyntheticOnly
        ? 'Demo fixtures are isolated — 0 real photos'
        : 'No real photos imported',
      action: { label: 'Import photos', destination: 'import-photos' },
    };
  } else if (remainingToLabelCount > 0) {
    nextAction = {
      summary: `Label ${remainingToLabelCount} remaining specimen photo${remainingToLabelCount === 1 ? '' : 's'} in Focus mode.`,
      blockerSummary:
        totalBlockerCount > 0
          ? `${totalBlockerCount} pipeline blocker${totalBlockerCount === 1 ? '' : 's'}`
          : 'No active blockers',
      action: { label: 'Label next', destination: 'focus', bucket: 'to-label' },
    };
  } else if (rightsBlockers > 0 || leakageCount > 0 || bucketCounts['needs-review'] > 0) {
    nextAction = {
      summary: `Resolve ${Math.max(1, rightsBlockers + leakageCount + bucketCounts['needs-review'])} review or rights finding${rightsBlockers + leakageCount + bucketCounts['needs-review'] === 1 ? '' : 's'}.`,
      blockerSummary: `${totalBlockerCount} pipeline blocker${totalBlockerCount === 1 ? '' : 's'}`,
      action: rightsBlockers > 0 ? rightsNode.action : reviewSplitNode.action,
    };
  } else if (!activeVerifiedRelease) {
    nextAction = {
      summary: input.storageConfigured
        ? 'Freeze an immutable verified dataset release on the server.'
        : 'Configure PETEY_PRIVATE_STORAGE_DIR to verify original bytes and freeze a release.',
      blockerSummary: `${Math.max(1, totalBlockerCount)} release gate blocker`,
      action: { label: 'Open releases', destination: 'releases' },
    };
  } else if (!input.workerConfigured) {
    nextAction = {
      summary: `Verified release ${activeVerifiedRelease.releaseTag} is ready; configure training worker to run calibration.`,
      blockerSummary: 'Worker not configured',
      action: { label: 'Open Model Runs', destination: 'ml-ops' },
    };
  } else {
    nextAction = {
      summary: `Inspect evaluation and release readiness for ${activeVerifiedRelease.releaseTag}.`,
      blockerSummary:
        totalBlockerCount > 0 ? `${totalBlockerCount} blockers` : '0 blockers',
      action: {
        label: 'Open releases',
        destination: 'releases',
        releaseId: activeVerifiedRelease.id,
      },
    };
  }

  return {
    nodes,
    nodesById,
    edges,
    join: {
      devReady,
      holdoutReady,
      status: joinStatus,
      explanation: joinExplanation,
    },
    evaluation,
    selectedRelease,
    hasRealData,
    hasSyntheticOnly,
    syntheticCount,
    totalBlockerCount,
    feedbackQueueCount,
    nextAction,
    flags: {
      loading: Boolean(input.loading),
      offlineOrStale: Boolean(input.offlineOrStale),
      workerConfigured: input.workerConfigured,
      storageConfigured: input.storageConfigured,
      pendingDraftCount: input.pendingDraftCount ?? 0,
    },
  };
}
