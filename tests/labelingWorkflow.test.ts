import test from 'node:test';
import assert from 'node:assert/strict';
import type { AnnotationTask } from '../src/types/annotation.ts';
import {
  applyConnectedStratifiedSplit,
  applyReviewIntent,
  approveTaskForEvaluation,
  computeSplitOverlaps,
  createDraftFromTask,
  extractHumanSpeciesChoice,
  extractSymptomAssessment,
  validateReviewIntent,
} from '../src/engine/labelingWorkflow.ts';

function makeTask(overrides: Partial<AnnotationTask> = {}): AnnotationTask {
  return {
    id: 'task-1',
    sampleId: 'sample-001',
    source: 'manual',
    dataOrigin: 'observed',
    plantInstanceId: 'PLT-001',
    clusterId: 'CLU-001',
    humanReviewed: false,
    rightsReview: 'approved',
    domain: 'indoor',
    originalPhoto: true,
    captureContext: 'North window indoor photo',
    split: 'unassigned',
    status: 'unlabeled',
    qualityIssue: 'none',
    preAnnotation: {
      speciesId: 'monstera',
      confidence: 92,
      modelVersion: 'petey-vision-v2',
    },
    groundTruthSpeciesId: null,
    symptomTags: [],
    boxes: [],
    annotatorNote: '',
    createdAt: '2026-12-01T10:00:00.000Z',
    annotatedAt: null,
    revisionCount: 0,
    ...overrides,
  };
}

test('validateReviewIntent rejects absent choice and unsupported taxonomy IDs', () => {
  const noChoice = validateReviewIntent({
    action: 'save-label',
    expectedRevision: 0,
  });
  assert.equal(noChoice.valid, false);
  assert.equal(noChoice.code, 'CHOICE_REQUIRED');

  const badSpecies = validateReviewIntent({
    action: 'save-label',
    choice: { kind: 'known', speciesId: 'ficus-not-in-taxonomy' },
    expectedRevision: 0,
  });
  assert.equal(badSpecies.valid, false);
  assert.equal(badSpecies.code, 'UNSUPPORTED_SPECIES');

  const unknownAsKnown = validateReviewIntent({
    action: 'save-label',
    choice: { kind: 'known', speciesId: 'unknown' },
    expectedRevision: 0,
  });
  assert.equal(unknownAsKnown.valid, false);
  assert.equal(unknownAsKnown.code, 'UNSUPPORTED_SPECIES');
});

test('extractHumanSpeciesChoice never falls back to model prediction', () => {
  const unlabeledWithModelGuess = makeTask({
    groundTruthSpeciesId: null,
    preAnnotation: { speciesId: 'golden-pothos', confidence: 98, modelVersion: 'v2' },
  });
  assert.equal(extractHumanSpeciesChoice(unlabeledWithModelGuess), null);
  const draft = createDraftFromTask(unlabeledWithModelGuess);
  assert.equal(draft.choice, null);
  assert.equal(draft.symptomAssessment.kind, 'not_assessed');
});

test('explicit unsure saves cleanly and keeps humanReviewed=false (not auto-approved for eval)', () => {
  const task = makeTask({ revisionCount: 2 });
  const res = applyReviewIntent(task, {
    action: 'save-label',
    choice: { kind: 'unsure' },
    expectedRevision: 2,
    symptomAssessment: { kind: 'not_assessed' },
  });

  assert.equal(res.ok, true);
  assert.ok(res.task);
  assert.equal(res.task.groundTruthSpeciesId, 'unknown');
  assert.equal(res.task.humanChoiceKind, 'unsure');
  assert.equal(res.task.status, 'labeled');
  assert.equal(res.task.humanReviewed, false);
  assert.equal(res.task.revisionCount, 3);
  assert.equal(res.task.symptomAssessment, 'not_assessed');
  assert.deepEqual(res.task.symptomTags, []);
});

test('symptom assessment keeps not_assessed separate from no_visible_symptoms and observed', () => {
  const base = makeTask({ revisionCount: 0 });

  const notAssessed = applyReviewIntent(base, {
    action: 'save-label',
    choice: { kind: 'known', speciesId: 'monstera' },
    expectedRevision: 0,
    symptomAssessment: { kind: 'not_assessed' },
  });
  assert.equal(notAssessed.ok, true);
  assert.deepEqual(notAssessed.task!.symptomTags, []);
  assert.equal(extractSymptomAssessment(notAssessed.task!).kind, 'not_assessed');

  const noVisible = applyReviewIntent(base, {
    action: 'save-label',
    choice: { kind: 'known', speciesId: 'monstera' },
    expectedRevision: 0,
    symptomAssessment: { kind: 'no_visible_symptoms' },
  });
  assert.equal(noVisible.ok, true);
  assert.deepEqual(noVisible.task!.symptomTags, ['Healthy']);
  assert.equal(extractSymptomAssessment(noVisible.task!).kind, 'no_visible_symptoms');

  const observed = applyReviewIntent(base, {
    action: 'save-label',
    choice: { kind: 'known', speciesId: 'monstera' },
    expectedRevision: 0,
    symptomAssessment: { kind: 'observed', symptoms: ['Yellowing', 'Brown tips'] },
  });
  assert.equal(observed.ok, true);
  assert.deepEqual(observed.task!.symptomTags, ['Yellowing', 'Brown tips']);
  assert.equal(extractSymptomAssessment(observed.task!).kind, 'observed');
});

test('optimistic concurrency blocks stale expectedRevision without mutating task', () => {
  const task = makeTask({ revisionCount: 5 });
  const conflict = applyReviewIntent(task, {
    action: 'save-label',
    choice: { kind: 'known', speciesId: 'snake-plant' },
    expectedRevision: 4,
  });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.code, 'CONFLICT_REVISION_MISMATCH');
  assert.equal(conflict.actualRevision, 5);
});

test('flag requires non-empty reason and sets status=review without approving evaluation', () => {
  const emptyReason = validateReviewIntent({
    action: 'flag',
    reason: '   ',
    expectedRevision: 0,
  });
  assert.equal(emptyReason.valid, false);
  assert.equal(emptyReason.code, 'REASON_REQUIRED');

  const flagged = applyReviewIntent(makeTask({ revisionCount: 1 }), {
    action: 'flag',
    reason: 'Blurry leaf photo',
    expectedRevision: 1,
  });
  assert.equal(flagged.ok, true);
  assert.equal(flagged.task!.status, 'review');
  assert.equal(flagged.task!.humanReviewed, false);
  assert.equal(flagged.task!.flagReason, 'Blurry leaf photo');
});

test('approveTaskForEvaluation blocks synthetic fixtures and unlabeled rows', () => {
  const synthetic = makeTask({
    source: 'fixture-batch',
    dataOrigin: 'synthetic',
    status: 'labeled',
    groundTruthSpeciesId: 'monstera',
    revisionCount: 1,
  });
  const synRes = approveTaskForEvaluation(synthetic, 1);
  assert.equal(synRes.ok, false);

  const unlabeled = makeTask({ status: 'unlabeled', groundTruthSpeciesId: null, revisionCount: 0 });
  const unlabRes = approveTaskForEvaluation(unlabeled, 0);
  assert.equal(unlabRes.ok, false);

  const validReal = makeTask({
    status: 'labeled',
    groundTruthSpeciesId: 'monstera',
    humanChoiceKind: 'known',
    revisionCount: 1,
  });
  const okRes = approveTaskForEvaluation(validReal, 1);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.task!.humanReviewed, true);
  assert.equal(okRes.task!.revisionCount, 2);
});

test('connected-component split grouping prevents plant, cluster, and household leakage', () => {
  // Task A & B share plantInstanceId; B & C share clusterId; C & D share householdId.
  // All 4 must land in the exact same split!
  const tasks: AnnotationTask[] = [
    makeTask({
      id: 't1',
      sampleId: 's1',
      status: 'labeled',
      groundTruthSpeciesId: 'monstera',
      plantInstanceId: 'P-SHARED',
      clusterId: 'C-1',
      householdId: 'H-A',
    }),
    makeTask({
      id: 't2',
      sampleId: 's2',
      status: 'labeled',
      groundTruthSpeciesId: 'monstera',
      plantInstanceId: 'P-SHARED',
      clusterId: 'C-LINK',
      householdId: 'H-A',
    }),
    makeTask({
      id: 't3',
      sampleId: 's3',
      status: 'labeled',
      groundTruthSpeciesId: 'monstera',
      plantInstanceId: 'P-OTHER',
      clusterId: 'C-LINK',
      householdId: 'H-BRIDGE',
    }),
    makeTask({
      id: 't4',
      sampleId: 's4',
      status: 'labeled',
      groundTruthSpeciesId: 'monstera',
      plantInstanceId: 'P-FOURTH',
      clusterId: 'C-FOURTH',
      householdId: 'H-BRIDGE',
    }),
    // Independent plant in another household
    makeTask({
      id: 't5',
      sampleId: 's5',
      status: 'labeled',
      groundTruthSpeciesId: 'monstera',
      plantInstanceId: 'P-IND-2',
      clusterId: 'C-IND-2',
      householdId: 'H-2',
    }),
    makeTask({
      id: 't6',
      sampleId: 's6',
      status: 'labeled',
      groundTruthSpeciesId: 'monstera',
      plantInstanceId: 'P-IND-3',
      clusterId: 'C-IND-3',
      householdId: 'H-3',
    }),
  ];

  const { updated } = applyConnectedStratifiedSplit(tasks);
  const splitsForLinked = new Set(
    updated.filter((t) => ['s1', 's2', 's3', 's4'].includes(t.sampleId)).map((t) => t.split)
  );
  assert.equal(splitsForLinked.size, 1, 'Transitively linked plant/cluster/household must share one split');

  const overlaps = computeSplitOverlaps(updated);
  assert.equal(overlaps.overlappingPlantIds.size, 0);
  assert.equal(overlaps.overlappingClusterIds.size, 0);
});
