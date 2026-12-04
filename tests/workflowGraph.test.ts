import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveComparableEvaluation,
  deriveWorkflowGraph,
  type WorkflowReleaseSummary,
  type WorkflowRunRecord,
} from '../src/engine/workflowGraph.ts';
import type { AnnotationTask } from '../src/types/annotation.ts';

function makeTask(overrides: Partial<AnnotationTask> = {}): AnnotationTask {
  return {
    id: overrides.id ?? 'task-1',
    sampleId: overrides.sampleId ?? 'SMP-1',
    source: overrides.source ?? 'manual',
    dataOrigin: overrides.dataOrigin ?? 'observed',
    plantInstanceId: overrides.plantInstanceId ?? 'PLT-1',
    clusterId: overrides.clusterId ?? 'CLU-1',
    householdId: overrides.householdId ?? 'HH-1',
    humanReviewed: overrides.humanReviewed ?? true,
    rightsReview: overrides.rightsReview ?? 'approved',
    domain: overrides.domain ?? 'indoor',
    originalPhoto: overrides.originalPhoto ?? true,
    sourceUrl: overrides.sourceUrl ?? 'internal://real/1',
    creator: overrides.creator ?? 'Researcher',
    license: overrides.license ?? 'CC-BY-4.0',
    proposalStatus: 'none',
    captureContext: 'indoor',
    split: overrides.split ?? 'train',
    status: overrides.status ?? 'labeled',
    qualityIssue: overrides.qualityIssue ?? 'none',
    preAnnotation: null,
    groundTruthSpeciesId: overrides.groundTruthSpeciesId ?? 'golden-pothos',
    humanChoiceKind: 'known',
    symptomAssessment: 'no_visible_symptoms',
    symptomTags: ['Healthy'],
    boxes: [],
    annotatorNote: '',
    createdAt: '2026-06-01T00:00:00.000Z',
    annotatedAt: '2026-06-01T01:00:00.000Z',
    revisionCount: 1,
    ...overrides,
  };
}

test('Empty dataset marks Import as not-started and keeps downstream stages inactive/blocked', () => {
  const graph = deriveWorkflowGraph({
    tasks: [],
    frozenReleases: [],
    mlRuns: [],
    workerConfigured: false,
    storageConfigured: false,
  });

  assert.equal(graph.hasRealData, false);
  assert.equal(graph.nodesById.import.status, 'not-started');
  assert.equal(graph.nodesById['train-calibrate'].status, 'unavailable');
  assert.equal(graph.join.status, 'both-blocked');
  assert.equal(graph.evaluation.comparability, 'not-measured');
  const feedbackEdge = graph.edges.find((e) => e.id === 'e-feedback-next-batch');
  assert.equal(feedbackEdge?.visible, false);
});

test('Synthetic-only tasks never mark real dataset stages as ready or complete', () => {
  const synth = makeTask({
    id: 'fx-1',
    sampleId: 'petey-fx-001',
    source: 'fixture-batch',
    dataOrigin: 'synthetic',
  });
  const graph = deriveWorkflowGraph({
    tasks: [synth],
    frozenReleases: [],
    mlRuns: [],
    workerConfigured: true,
    storageConfigured: true,
  });

  assert.equal(graph.hasRealData, false);
  assert.equal(graph.hasSyntheticOnly, true);
  assert.equal(graph.syntheticCount, 1);
  assert.equal(graph.nodesById.import.status, 'not-started');
  assert.notEqual(graph.nodesById['human-label'].status, 'complete');
  assert.notEqual(graph.nodesById.release.status, 'complete');
});

test('Blocked rights and pending review surface accurately in node statuses and blocker counts', () => {
  const unapproved = makeTask({
    id: 't-unapproved',
    sampleId: 'SMP-RIGHTS',
    rightsReview: 'unreviewed',
    humanReviewed: false,
    status: 'review',
  });
  const graph = deriveWorkflowGraph({
    tasks: [unapproved],
    frozenReleases: [],
    mlRuns: [],
    workerConfigured: false,
    storageConfigured: true,
  });

  assert.equal(graph.hasRealData, true);
  assert.equal(graph.nodesById['rights-dedupe'].status, 'blocked');
  assert.ok(graph.nodesById['rights-dedupe'].blockerCount >= 1);
  // Real flagged/review item exposes conditional Next batch feedback edge
  const feedbackEdge = graph.edges.find((e) => e.id === 'e-feedback-next-batch');
  assert.equal(feedbackEdge?.visible, true);
});

test('Partial join: locked holdout ready without completed candidate run keeps Evaluate incomplete', () => {
  const tasks = [
    makeTask({ id: 't1', sampleId: 'S1', plantInstanceId: 'P1', clusterId: 'C1', householdId: 'H1', split: 'train' }),
    makeTask({ id: 't2', sampleId: 'S2', plantInstanceId: 'P2', clusterId: 'C2', householdId: 'H2', split: 'val' }),
    makeTask({ id: 't3', sampleId: 'S3', plantInstanceId: 'P3', clusterId: 'C3', householdId: 'H3', split: 'test' }),
  ];
  const verifiedRelease: WorkflowReleaseSummary = {
    id: 'rel-v1',
    releaseTag: 'gold-2026-06',
    view: {
      status: 'verified',
      releaseId: 'rel-v1',
      releaseTag: 'gold-2026-06',
      taxonomyVersion: 'petey-lens-1',
      manifestSha256: 'abc123',
      auditSha256: 'def456',
      assetCount: 3,
      plantCount: 3,
      splitCounts: { train: 1, val: 1, test: 1 },
      createdAt: '2026-06-02T00:00:00.000Z',
    },
  };

  const graph = deriveWorkflowGraph({
    tasks,
    frozenReleases: [verifiedRelease],
    selectedReleaseId: 'rel-v1',
    mlRuns: [],
    workerConfigured: false,
    storageConfigured: true,
  });

  assert.equal(graph.nodesById['locked-holdout'].status, 'complete');
  assert.equal(graph.nodesById['train-calibrate'].status, 'unavailable');
  assert.equal(graph.join.holdoutReady, true);
  assert.equal(graph.join.devReady, false);
  assert.equal(graph.join.status, 'holdout-only');
  assert.notEqual(graph.nodesById.evaluate.status, 'complete');
});

test('deriveComparableEvaluation marks mismatched holdouts Not comparable and matched holdouts Comparable with tradeoff note', () => {
  const baselineRun: WorkflowRunRecord = {
    id: 'run-base',
    runName: 'Baseline BioCLIP',
    taskType: 'species_classification',
    backbone: 'BioCLIP',
    datasetReleaseId: 'rel-A',
    status: 'completed',
    createdAt: '2026-06-01T00:00:00.000Z',
    modelCardJson: {
      role: 'baseline',
      evaluation: {
        holdoutReleaseId: 'rel-A',
        acceptedPrecisionPct: 88.0,
        knownCoveragePct: 80.0,
        unknownFalseAcceptancePct: 4.5,
        sampleSupport: 120,
        groupSupport: 40,
      },
    },
  };

  const mismatchedCandidate: WorkflowRunRecord = {
    id: 'run-cand-mismatch',
    runName: 'Candidate DINOv2',
    taskType: 'species_classification',
    backbone: 'DINOv2',
    datasetReleaseId: 'rel-B',
    status: 'completed',
    createdAt: '2026-06-05T00:00:00.000Z',
    modelCardJson: {
      role: 'candidate',
      evaluation: {
        holdoutReleaseId: 'rel-B',
        acceptedPrecisionPct: 92.0,
        knownCoveragePct: 82.0,
        unknownFalseAcceptancePct: 3.0,
        sampleSupport: 150,
        groupSupport: 50,
      },
    },
  };

  const mismatchSummary = deriveComparableEvaluation([baselineRun, mismatchedCandidate]);
  assert.equal(mismatchSummary.comparability, 'not-comparable');

  const matchedCandidate: WorkflowRunRecord = {
    ...mismatchedCandidate,
    id: 'run-cand-match',
    datasetReleaseId: 'rel-A',
    modelCardJson: {
      role: 'candidate',
      evaluation: {
        holdoutReleaseId: 'rel-A',
        acceptedPrecisionPct: 93.0,
        knownCoveragePct: 74.0, // Coverage dropped while precision rose -> tradeoff!
        unknownFalseAcceptancePct: 2.5,
        sampleSupport: 120,
        groupSupport: 40,
      },
    },
  };

  const matchedSummary = deriveComparableEvaluation([baselineRun, matchedCandidate]);
  assert.equal(matchedSummary.comparability, 'comparable');
  assert.equal(matchedSummary.deltas?.acceptedPrecisionDeltaPct, 5);
  assert.equal(matchedSummary.deltas?.knownCoverageDeltaPct, -6);
  assert.ok(matchedSummary.tradeoffNote && matchedSummary.tradeoffNote.length > 0);
});
