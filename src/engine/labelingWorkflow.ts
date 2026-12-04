import {
  SPECIES_REGISTRY,
  UNKNOWN_SPECIES_ID,
} from './careEngine.ts';
import type {
  AnnotationTask,
  BoundingBoxAnnotation,
  DatasetSplit,
  SymptomTag,
} from '../types/annotation.ts';

/**
 * Authoritative discriminated intent contract for human labeling writes.
 * An absent choice is strictly a draft and NEVER coerced to 'unsure' or a model prediction.
 */
export type HumanSpeciesChoice =
  | { kind: 'known'; speciesId: string }
  | { kind: 'unsure' };

export type SymptomAssessmentState =
  | { kind: 'not_assessed' }
  | { kind: 'no_visible_symptoms' }
  | { kind: 'observed'; symptoms: Exclude<SymptomTag, 'Healthy'>[] };

export type ReviewIntent =
  | {
      action: 'save-label';
      choice: HumanSpeciesChoice;
      expectedRevision: number;
      symptomAssessment?: SymptomAssessmentState;
      annotatorNote?: string;
      boxes?: BoundingBoxAnnotation[];
      durationMs?: number;
    }
  | {
      action: 'flag';
      reason: string;
      expectedRevision: number;
      annotatorNote?: string;
    }
  | {
      action: 'skip';
      expectedRevision: number;
    };

export type SaveLifecycleState =
  | { kind: 'idle' }
  | { kind: 'draft' }
  | { kind: 'saving' }
  | { kind: 'saved-durable'; revision: number; savedAt: string }
  | { kind: 'saved-local-demo'; revision: number; savedAt: string; reason: string }
  | { kind: 'conflict'; message: string; actualRevision?: number }
  | { kind: 'error'; message: string };

export interface TaskDraft {
  taskId: string;
  baseRevision: number;
  choice: HumanSpeciesChoice | null;
  symptomAssessment: SymptomAssessmentState;
  annotatorNote: string;
  boxes: BoundingBoxAnnotation[];
  dirty: boolean;
}

export type DatasetBucket =
  | 'to-label'
  | 'needs-review'
  | 'blocked'
  | 'approved'
  | 'all';

export type ReviewBlockerBucket =
  | 'missing-rights'
  | 'missing-original'
  | 'pending-review'
  | 'duplicate'
  | 'split-overlap'
  | 'model-disagreement'
  | 'synthetic';

export interface IntentValidationResult {
  valid: boolean;
  code?:
    | 'INVALID_INTENT'
    | 'CHOICE_REQUIRED'
    | 'UNSUPPORTED_SPECIES'
    | 'INVALID_REVISION'
    | 'REASON_REQUIRED'
    | 'INVALID_SYMPTOM_ASSESSMENT';
  error?: string;
}

export interface IntentApplicationResult {
  ok: boolean;
  code?:
    | 'INVALID_INTENT'
    | 'CHOICE_REQUIRED'
    | 'UNSUPPORTED_SPECIES'
    | 'INVALID_REVISION'
    | 'REASON_REQUIRED'
    | 'INVALID_SYMPTOM_ASSESSMENT'
    | 'CONFLICT_REVISION_MISMATCH';
  error?: string;
  actualRevision?: number;
  task?: AnnotationTask;
}

export const SUPPORTED_KNOWN_SPECIES_IDS: ReadonlySet<string> = new Set(
  SPECIES_REGISTRY.map((s) => s.id)
);

const ALLOWED_OBSERVED_SYMPTOMS: ReadonlySet<string> = new Set<Exclude<SymptomTag, 'Healthy'>>([
  'Wilting',
  'Yellowing',
  'Brown tips',
  'Leaf scorch',
  'Pests',
  'Root rot cue',
  'Standing water',
  'Low light / blur',
  'Occluded',
]);

/**
 * Runtime validator for ReviewIntent.
 * Enforces that:
 * - save-label carries an explicit HumanSpeciesChoice (known in taxonomy, or explicit unsure)
 * - known speciesId is in the supported canonical taxonomy (never 'unknown' or arbitrary text)
 * - expectedRevision is a non-negative integer
 * - flag includes a non-empty reason
 * - symptomAssessment preserves separation between not_assessed, no_visible_symptoms, and observed symptoms
 */
export function validateReviewIntent(
  raw: unknown,
  supportedSpeciesIds: ReadonlySet<string> = SUPPORTED_KNOWN_SPECIES_IDS
): IntentValidationResult {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, code: 'INVALID_INTENT', error: 'Review intent payload must be an object.' };
  }

  const intent = raw as Partial<ReviewIntent> & { choice?: unknown; reason?: unknown; symptomAssessment?: unknown };

  if (
    typeof intent.expectedRevision !== 'number' ||
    !Number.isInteger(intent.expectedRevision) ||
    intent.expectedRevision < 0
  ) {
    return {
      valid: false,
      code: 'INVALID_REVISION',
      error: 'expectedRevision must be a non-negative integer.',
    };
  }

  if (intent.action === 'save-label') {
    const choice = intent.choice as Partial<HumanSpeciesChoice> | null | undefined;
    if (!choice || typeof choice !== 'object' || (choice.kind !== 'known' && choice.kind !== 'unsure')) {
      return {
        valid: false,
        code: 'CHOICE_REQUIRED',
        error: 'Select a supported species or explicitly choose Unsure before saving.',
      };
    }

    if (choice.kind === 'known') {
      const speciesId = typeof choice.speciesId === 'string' ? choice.speciesId.trim() : '';
      if (!speciesId || speciesId === UNKNOWN_SPECIES_ID || !supportedSpeciesIds.has(speciesId)) {
        return {
          valid: false,
          code: 'UNSUPPORTED_SPECIES',
          error: `Species "${speciesId || '(empty)'}" is not in the supported canonical taxonomy.`,
        };
      }
    }

    if (intent.symptomAssessment !== undefined) {
      const sa = intent.symptomAssessment as Partial<SymptomAssessmentState> | null;
      if (
        !sa ||
        typeof sa !== 'object' ||
        (sa.kind !== 'not_assessed' && sa.kind !== 'no_visible_symptoms' && sa.kind !== 'observed')
      ) {
        return {
          valid: false,
          code: 'INVALID_SYMPTOM_ASSESSMENT',
          error: 'Invalid symptom assessment state.',
        };
      }
      if (sa.kind === 'observed') {
        if (
          !Array.isArray(sa.symptoms) ||
          sa.symptoms.length === 0 ||
          sa.symptoms.some((s) => typeof s !== 'string' || !ALLOWED_OBSERVED_SYMPTOMS.has(s))
        ) {
          return {
            valid: false,
            code: 'INVALID_SYMPTOM_ASSESSMENT',
            error: 'Observed symptom assessment requires at least one valid non-Healthy visible symptom.',
          };
        }
      }
    }

    return { valid: true };
  }

  if (intent.action === 'flag') {
    if (typeof intent.reason !== 'string' || intent.reason.trim().length < 2) {
      return {
        valid: false,
        code: 'REASON_REQUIRED',
        error: 'Provide a brief reason when flagging a task for review.',
      };
    }
    return { valid: true };
  }

  if (intent.action === 'skip') {
    return { valid: true };
  }

  return {
    valid: false,
    code: 'INVALID_INTENT',
    error: 'Unsupported review intent action.',
  };
}

/**
 * Derive initial symptom assessment state from an existing AnnotationTask without fabricating "Healthy".
 */
export function extractSymptomAssessment(task: AnnotationTask): SymptomAssessmentState {
  if (task.symptomAssessment === 'not_assessed') {
    return { kind: 'not_assessed' };
  }
  if (task.symptomAssessment === 'no_visible_symptoms') {
    return { kind: 'no_visible_symptoms' };
  }
  if (task.symptomAssessment === 'observed') {
    const obs = task.symptomTags.filter((t): t is Exclude<SymptomTag, 'Healthy'> =>
      ALLOWED_OBSERVED_SYMPTOMS.has(t)
    );
    return obs.length > 0 ? { kind: 'observed', symptoms: obs } : { kind: 'not_assessed' };
  }

  // Backward-compatible derivation for legacy tasks:
  // Unlabeled tasks default to not_assessed rather than asserting "Healthy".
  const observed = task.symptomTags.filter((t): t is Exclude<SymptomTag, 'Healthy'> =>
    ALLOWED_OBSERVED_SYMPTOMS.has(t)
  );
  if (observed.length > 0) {
    return { kind: 'observed', symptoms: observed };
  }
  if (task.status === 'labeled' && task.symptomTags.includes('Healthy') && task.humanReviewed) {
    return { kind: 'no_visible_symptoms' };
  }
  return { kind: 'not_assessed' };
}

/**
 * Derive explicit HumanSpeciesChoice from an existing task.
 * Returns null if no human choice has been recorded (NEVER falls back to preAnnotation!).
 */
export function extractHumanSpeciesChoice(task: AnnotationTask): HumanSpeciesChoice | null {
  if (task.humanChoiceKind === 'unsure') {
    return { kind: 'unsure' };
  }
  if (
    task.humanChoiceKind === 'known' &&
    task.groundTruthSpeciesId &&
    SUPPORTED_KNOWN_SPECIES_IDS.has(task.groundTruthSpeciesId)
  ) {
    return { kind: 'known', speciesId: task.groundTruthSpeciesId };
  }

  // Legacy tasks that already had a saved groundTruthSpeciesId
  if (task.groundTruthSpeciesId === UNKNOWN_SPECIES_ID && task.status === 'labeled') {
    return { kind: 'unsure' };
  }
  if (
    task.groundTruthSpeciesId &&
    SUPPORTED_KNOWN_SPECIES_IDS.has(task.groundTruthSpeciesId)
  ) {
    return { kind: 'known', speciesId: task.groundTruthSpeciesId };
  }

  return null;
}

export function createDraftFromTask(task: AnnotationTask): TaskDraft {
  return {
    taskId: task.id,
    baseRevision: task.revisionCount,
    choice: extractHumanSpeciesChoice(task),
    symptomAssessment: extractSymptomAssessment(task),
    annotatorNote: task.annotatorNote ?? '',
    boxes: Array.isArray(task.boxes) ? [...task.boxes] : [],
    dirty: false,
  };
}

/**
 * Pure authoritative transition for applying a validated ReviewIntent to an AnnotationTask.
 * Guarantees:
 * - Optimistic concurrency check on expectedRevision
 * - Model predictions NEVER substitute for human choice
 * - Saving a label does NOT automatically set humanReviewed=true (evaluation approval is separate!)
 * - Symptom 'not_assessed' writes [] (mapped to -1 unknown in PeteyPlant manifest), never ['Healthy']
 */
export function applyReviewIntent(
  task: AnnotationTask,
  intent: ReviewIntent,
  nowIso: string = new Date().toISOString()
): IntentApplicationResult {
  const validation = validateReviewIntent(intent);
  if (!validation.valid) {
    return {
      ok: false,
      code: validation.code,
      error: validation.error,
    };
  }

  if (task.revisionCount !== intent.expectedRevision) {
    return {
      ok: false,
      code: 'CONFLICT_REVISION_MISMATCH',
      error: `Revision conflict on ${task.sampleId}: expected rev ${intent.expectedRevision}, found rev ${task.revisionCount}.`,
      actualRevision: task.revisionCount,
    };
  }

  if (intent.action === 'save-label') {
    const resolvedSpeciesId =
      intent.choice.kind === 'known' ? intent.choice.speciesId.trim() : UNKNOWN_SPECIES_ID;
    const symptomAssessment = intent.symptomAssessment ?? extractSymptomAssessment(task);
    const nextSymptomTags: SymptomTag[] =
      symptomAssessment.kind === 'not_assessed'
        ? []
        : symptomAssessment.kind === 'no_visible_symptoms'
          ? ['Healthy']
          : [...symptomAssessment.symptoms];

    const hasModelDisagreement =
      Boolean(task.preAnnotation) && task.preAnnotation?.speciesId !== resolvedSpeciesId;

    const nextTask: AnnotationTask = {
      ...task,
      groundTruthSpeciesId: resolvedSpeciesId,
      humanChoiceKind: intent.choice.kind,
      symptomAssessment: symptomAssessment.kind,
      symptomTags: nextSymptomTags,
      // Keep diseaseLabel untouched (no implicit 'healthy' fallback when unassessed)
      diseaseLabel: task.diseaseLabel,
      status: 'labeled',
      // Crucial invariant: saving a label is NOT automatically an approved evaluation label.
      humanReviewed: false,
      proposalStatus: task.proposalStatus === 'pending_human_approval' ? 'approved' : task.proposalStatus,
      qualityIssue:
        hasModelDisagreement && task.qualityIssue === 'none'
          ? 'Label mismatch'
          : task.qualityIssue,
      annotatorNote:
        intent.annotatorNote !== undefined ? intent.annotatorNote.slice(0, 500) : task.annotatorNote,
      boxes: intent.boxes !== undefined ? intent.boxes : task.boxes,
      annotatedAt: nowIso,
      annotationDurationMs:
        typeof intent.durationMs === 'number' && intent.durationMs > 0
          ? Math.round(intent.durationMs)
          : task.annotationDurationMs,
      revisionCount: task.revisionCount + 1,
    };

    return { ok: true, task: nextTask };
  }

  if (intent.action === 'flag') {
    const reason = intent.reason.trim().slice(0, 240);
    const noteBase = intent.annotatorNote !== undefined ? intent.annotatorNote.trim() : task.annotatorNote.trim();
    const combinedNote = noteBase.includes(reason)
      ? noteBase
      : noteBase
        ? `${noteBase} | Flagged: ${reason}`
        : `Flagged: ${reason}`;

    const nextTask: AnnotationTask = {
      ...task,
      status: 'review',
      humanReviewed: false,
      flagReason: reason,
      annotatorNote: combinedNote.slice(0, 500),
      revisionCount: task.revisionCount + 1,
    };

    return { ok: true, task: nextTask };
  }

  // intent.action === 'skip'
  const nextTask: AnnotationTask = {
    ...task,
    status: 'skipped',
    revisionCount: task.revisionCount + 1,
  };
  return { ok: true, task: nextTask };
}

/**
 * Pure human adjudication helper for the Review queue (explicitly separate from initial labeling).
 * Blocks synthetic rows and tasks without an explicit human species label from being approved as evaluation truth.
 */
export function approveTaskForEvaluation(
  task: AnnotationTask,
  expectedRevision: number,
  overrides?: {
    rightsReview?: AnnotationTask['rightsReview'];
    originalPhoto?: boolean;
    sourceUrl?: string;
    creator?: string;
    license?: string;
    plantInstanceId?: string;
    clusterId?: string;
    householdId?: string;
    domain?: AnnotationTask['domain'];
  }
): IntentApplicationResult {
  if (task.revisionCount !== expectedRevision) {
    return {
      ok: false,
      code: 'CONFLICT_REVISION_MISMATCH',
      error: `Revision conflict: expected ${expectedRevision}, found ${task.revisionCount}.`,
      actualRevision: task.revisionCount,
    };
  }
  if (task.dataOrigin === 'synthetic' || task.source === 'fixture-batch') {
    return {
      ok: false,
      code: 'INVALID_INTENT',
      error: 'Synthetic/demo rows can never be approved as evaluation ground truth.',
    };
  }
  const choice = extractHumanSpeciesChoice(task);
  if (!choice) {
    return {
      ok: false,
      code: 'CHOICE_REQUIRED',
      error: 'A human species choice (known species or explicit Unsure) is required before evaluation approval.',
    };
  }

  return {
    ok: true,
    task: {
      ...task,
      rightsReview: overrides?.rightsReview ?? task.rightsReview,
      originalPhoto: overrides?.originalPhoto ?? task.originalPhoto,
      sourceUrl: overrides?.sourceUrl !== undefined ? overrides.sourceUrl.trim() : task.sourceUrl,
      creator: overrides?.creator !== undefined ? overrides.creator.trim() : task.creator,
      license: overrides?.license !== undefined ? overrides.license.trim() : task.license,
      plantInstanceId:
        overrides?.plantInstanceId !== undefined
          ? overrides.plantInstanceId.trim() || undefined
          : task.plantInstanceId,
      clusterId:
        overrides?.clusterId !== undefined
          ? overrides.clusterId.trim() || undefined
          : task.clusterId,
      householdId:
        overrides?.householdId !== undefined
          ? overrides.householdId.trim() || undefined
          : task.householdId,
      domain: overrides?.domain ?? task.domain,
      status: 'labeled',
      humanReviewed: true,
      proposalStatus: 'approved',
      revisionCount: task.revisionCount + 1,
    },
  };
}

/**
 * Pure connected-component grouping over plantInstanceId, clusterId, and householdId.
 * Guarantees two tasks sharing ANY physical plant, duplicate cluster, or household boundary
 * are placed in the exact same split component (zero leakage).
 */
export function buildConnectedSplitComponents(tasks: AnnotationTask[]): Map<string, string> {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let root = x;
    while (parent.get(root) !== root) {
      root = parent.get(root)!;
    }
    let cur = x;
    while (cur !== root) {
      const nxt = parent.get(cur)!;
      parent.set(cur, root);
      cur = nxt;
    }
    return root;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    if (ra < rb) parent.set(rb, ra);
    else parent.set(ra, rb);
  };

  for (const t of tasks) {
    const nodeKey = `task:${t.id}`;
    if (!parent.has(nodeKey)) parent.set(nodeKey, nodeKey);

    const keys: string[] = [];
    if (t.plantInstanceId?.trim()) keys.push(`plant:${t.plantInstanceId.trim().toLowerCase()}`);
    if (t.clusterId?.trim()) keys.push(`cluster:${t.clusterId.trim().toLowerCase()}`);
    if (t.householdId?.trim()) keys.push(`household:${t.householdId.trim().toLowerCase()}`);

    for (const k of keys) {
      if (!parent.has(k)) parent.set(k, k);
      union(nodeKey, k);
    }
  }

  const componentByTaskId = new Map<string, string>();
  for (const t of tasks) {
    componentByTaskId.set(t.id, find(`task:${t.id}`));
  }
  return componentByTaskId;
}

function stableHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic connected-component stratified split.
 * Never splits connected physical plants, duplicate clusters, or household boundaries across train/val/test.
 */
export function applyConnectedStratifiedSplit(
  tasks: AnnotationTask[],
  trainRatio = 0.7,
  valRatio = 0.15
): { updated: AnnotationTask[]; splitCounts: Record<DatasetSplit, number> } {
  const labeledReal = tasks.filter(
    (t) =>
      t.status === 'labeled' &&
      Boolean(t.groundTruthSpeciesId) &&
      t.dataOrigin !== 'synthetic' &&
      t.source !== 'fixture-batch'
  );
  const compByTask = buildConnectedSplitComponents(labeledReal);

  // Representative species per connected component (first sorted species)
  const compSpecies = new Map<string, string>();
  for (const t of labeledReal) {
    const comp = compByTask.get(t.id)!;
    if (!compSpecies.has(comp)) {
      compSpecies.set(comp, t.groundTruthSpeciesId!);
    }
  }

  const bySpecies = new Map<string, string[]>();
  for (const [comp, sp] of compSpecies.entries()) {
    const list = bySpecies.get(sp) ?? [];
    list.push(comp);
    bySpecies.set(sp, list);
  }

  const compSplit = new Map<string, DatasetSplit>();
  for (const [, comps] of bySpecies.entries()) {
    comps.sort((a, b) => stableHash(a) - stableHash(b));
    const total = comps.length;
    if (total === 1) {
      compSplit.set(comps[0], 'train');
    } else if (total === 2) {
      compSplit.set(comps[0], 'train');
      compSplit.set(comps[1], 'val');
    } else {
      const trainEnd = Math.max(1, Math.min(total - 2, Math.round(total * trainRatio)));
      const valCount = Math.max(1, Math.min(total - trainEnd - 1, Math.round(total * valRatio)));
      const valEnd = trainEnd + valCount;
      comps.forEach((c, idx) => {
        if (idx < trainEnd) compSplit.set(c, 'train');
        else if (idx < valEnd) compSplit.set(c, 'val');
        else compSplit.set(c, 'test');
      });
    }
  }

  const splitCounts: Record<DatasetSplit, number> = {
    train: 0,
    val: 0,
    test: 0,
    unassigned: 0,
  };

  const updated = tasks.map((t) => {
    const comp = compByTask.get(t.id);
    const assigned: DatasetSplit = comp ? compSplit.get(comp) ?? 'unassigned' : 'unassigned';
    splitCounts[assigned]++;
    return { ...t, split: assigned };
  });

  return { updated, splitCounts };
}

/**
 * Pure selector identifying per-row review blockers and dataset buckets.
 */
export function computeTaskBlockerReasons(
  task: AnnotationTask,
  overlappingPlantIds: ReadonlySet<string>,
  overlappingClusterIds: ReadonlySet<string>
): ReviewBlockerBucket[] {
  const reasons: ReviewBlockerBucket[] = [];
  if (task.dataOrigin === 'synthetic' || task.source === 'fixture-batch') {
    reasons.push('synthetic');
  }
  if (task.rightsReview !== 'approved') {
    reasons.push('missing-rights');
  }
  if (!task.originalPhoto) {
    reasons.push('missing-original');
  }
  if (
    task.proposalStatus === 'pending_human_approval' ||
    task.status === 'review' ||
    (task.status === 'labeled' && !task.humanReviewed)
  ) {
    reasons.push('pending-review');
  }
  if (task.qualityIssue === 'Duplicate') {
    reasons.push('duplicate');
  }
  if (
    (task.plantInstanceId && overlappingPlantIds.has(task.plantInstanceId.trim())) ||
    (task.clusterId && overlappingClusterIds.has(task.clusterId.trim()))
  ) {
    reasons.push('split-overlap');
  }
  if (
    task.groundTruthSpeciesId &&
    task.preAnnotation &&
    task.groundTruthSpeciesId !== task.preAnnotation.speciesId
  ) {
    reasons.push('model-disagreement');
  }
  return reasons;
}

export function computeSplitOverlaps(tasks: AnnotationTask[]): {
  overlappingPlantIds: Set<string>;
  overlappingClusterIds: Set<string>;
} {
  const plantSplits = new Map<string, Set<string>>();
  const clusterSplits = new Map<string, Set<string>>();
  for (const t of tasks) {
    if (t.split === 'unassigned') continue;
    if (t.plantInstanceId?.trim()) {
      const k = t.plantInstanceId.trim();
      const s = plantSplits.get(k) ?? new Set<string>();
      s.add(t.split);
      plantSplits.set(k, s);
    }
    if (t.clusterId?.trim()) {
      const k = t.clusterId.trim();
      const s = clusterSplits.get(k) ?? new Set<string>();
      s.add(t.split);
      clusterSplits.set(k, s);
    }
  }
  const overlappingPlantIds = new Set<string>();
  const overlappingClusterIds = new Set<string>();
  for (const [k, s] of plantSplits.entries()) {
    if (s.size > 1) overlappingPlantIds.add(k);
  }
  for (const [k, s] of clusterSplits.entries()) {
    if (s.size > 1) overlappingClusterIds.add(k);
  }
  return { overlappingPlantIds, overlappingClusterIds };
}

export function taskMatchesBucket(
  task: AnnotationTask,
  bucket: DatasetBucket,
  overlaps?: { overlappingPlantIds: Set<string>; overlappingClusterIds: Set<string> }
): boolean {
  if (bucket === 'all') return true;
  const isSynthetic = task.dataOrigin === 'synthetic' || task.source === 'fixture-batch';
  const hasOverlap =
    overlaps &&
    ((task.plantInstanceId && overlaps.overlappingPlantIds.has(task.plantInstanceId.trim())) ||
      (task.clusterId && overlaps.overlappingClusterIds.has(task.clusterId.trim())));

  const isBlocked =
    isSynthetic ||
    task.status === 'rejected' ||
    task.rightsReview !== 'approved' ||
    !task.originalPhoto ||
    !task.plantInstanceId?.trim() ||
    !task.clusterId?.trim() ||
    Boolean(hasOverlap);

  const isApproved =
    !isSynthetic &&
    task.status === 'labeled' &&
    Boolean(task.humanReviewed) &&
    task.proposalStatus !== 'pending_human_approval' &&
    !isBlocked;

  const isNeedsReview =
    task.status === 'review' ||
    task.proposalStatus === 'pending_human_approval' ||
    (task.status === 'labeled' && !task.humanReviewed) ||
    Boolean(
      task.groundTruthSpeciesId &&
        task.preAnnotation &&
        task.groundTruthSpeciesId !== task.preAnnotation.speciesId &&
        !task.humanReviewed
    );

  const isToLabel = task.status === 'unlabeled';

  switch (bucket) {
    case 'to-label':
      return isToLabel;
    case 'needs-review':
      return isNeedsReview;
    case 'blocked':
      return isBlocked;
    case 'approved':
      return isApproved;
  }
}

export function computeDatasetBucketCounts(
  tasks: AnnotationTask[]
): Record<DatasetBucket, number> {
  const overlaps = computeSplitOverlaps(tasks);
  const counts: Record<DatasetBucket, number> = {
    'to-label': 0,
    'needs-review': 0,
    blocked: 0,
    approved: 0,
    all: tasks.length,
  };
  for (const t of tasks) {
    if (taskMatchesBucket(t, 'to-label', overlaps)) counts['to-label']++;
    if (taskMatchesBucket(t, 'needs-review', overlaps)) counts['needs-review']++;
    if (taskMatchesBucket(t, 'blocked', overlaps)) counts.blocked++;
    if (taskMatchesBucket(t, 'approved', overlaps)) counts.approved++;
  }
  return counts;
}
