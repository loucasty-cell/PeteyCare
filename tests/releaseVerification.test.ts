import test from 'node:test';
import assert from 'node:assert/strict';
import type { AnnotationTask } from '../src/types/annotation.ts';
import {
  evaluatePersistedReleaseAudit,
  mapTaskSymptomsToTernary,
  serializeCanonicalJsonl,
  verifyDevelopmentBundleExcludesTest,
  type StorageVerificationAdapter,
} from '../src/engine/releaseVerification.ts';

function makeValidTask(
  sampleId: string,
  split: 'train' | 'val' | 'test',
  overrides: Partial<AnnotationTask> = {}
): AnnotationTask {
  return {
    id: `id-${sampleId}`,
    sampleId,
    source: 'manual',
    dataOrigin: 'observed',
    plantInstanceId: `PLT-${sampleId}`,
    clusterId: `CLU-${sampleId}`,
    householdId: `HH-${sampleId}`,
    humanReviewed: true,
    rightsReview: 'approved',
    domain: 'indoor',
    originalPhoto: true,
    sourceUrl: `internal://peteycare-lab/${sampleId}`,
    creator: 'Lab Researcher',
    license: 'CC-BY-4.0',
    proposalStatus: 'none',
    captureContext: 'Indoor specimen photo',
    split,
    status: 'labeled',
    qualityIssue: 'none',
    preAnnotation: null,
    groundTruthSpeciesId: 'monstera',
    humanChoiceKind: 'known',
    symptomAssessment: 'not_assessed',
    symptomTags: [],
    boxes: [],
    annotatorNote: '',
    storageObjectKey: `originals/${sampleId}/abc123.jpg`,
    storageObjectVersion: `sha256:${'a'.repeat(64)}`,
    assetSha256: 'a'.repeat(64),
    createdAt: '2026-12-01T10:00:00.000Z',
    annotatedAt: '2026-12-01T10:05:00.000Z',
    revisionCount: 2,
    ...overrides,
  };
}

const okStorage: StorageVerificationAdapter = {
  configured: true,
  verifyAsset(task: AnnotationTask) {
    return {
      sampleId: task.sampleId,
      objectKey: task.storageObjectKey ?? `originals/${task.sampleId}/img.jpg`,
      objectVersion: task.storageObjectVersion ?? `sha256:${'a'.repeat(64)}`,
      sha256: task.assetSha256 ?? 'a'.repeat(64),
      byteLength: 4096,
      verified: true,
    };
  },
};

test('mapTaskSymptomsToTernary keeps not_assessed as -1 across all 8 PeteyPlant keys', () => {
  const unassessed = makeValidTask('s-1', 'train', {
    symptomAssessment: 'not_assessed',
    symptomTags: [],
  });
  const map = mapTaskSymptomsToTernary(unassessed);
  for (const val of Object.values(map)) {
    assert.equal(val, -1);
  }
});

test('valid persisted dataset passes audit, sorts canonically, and dev bundle excludes test rows', () => {
  const tasks = [
    makeValidTask('z-test-1', 'test'),
    makeValidTask('b-train-2', 'train'),
    makeValidTask('a-train-1', 'train'),
    makeValidTask('m-val-1', 'val'),
  ];

  const report = evaluatePersistedReleaseAudit(tasks, {
    requireVerifiedStorage: true,
    storageAdapter: okStorage,
  });
  assert.equal(report.ok, true);
  assert.equal(report.releaseBlocked, false);
  assert.equal(report.blockers.length, 0);
  assert.deepEqual(report.splitCounts, { train: 2, val: 1, test: 1 });
  assert.equal(report.plantCount, 4);

  // Deterministic canonical ordering: train -> val -> test, then id
  assert.deepEqual(
    report.canonicalRows.map((r) => `${r.split}:${r.id}`),
    ['train:a-train-1', 'train:b-train-2', 'val:m-val-1', 'test:z-test-1']
  );

  const devJsonl = serializeCanonicalJsonl(report.developmentRows);
  const devCheck = verifyDevelopmentBundleExcludesTest(devJsonl);
  assert.equal(devCheck.ok, true);
  assert.equal(report.developmentRows.length, 3);
  assert.equal(report.lockedTestRows.length, 1);

  // Negative check: canonical jsonl (containing test) MUST fail development bundle check
  const canonicalJsonl = serializeCanonicalJsonl(report.canonicalRows);
  assert.equal(verifyDevelopmentBundleExcludesTest(canonicalJsonl).ok, false);
});

test('audit blocks unconfigured storage, synthetic rows, missing rights, and hash mismatches', () => {
  const validTasks = [
    makeValidTask('t-1', 'train'),
    makeValidTask('v-1', 'val'),
    makeValidTask('e-1', 'test'),
  ];

  // Unconfigured storage
  const noStorageReport = evaluatePersistedReleaseAudit(validTasks, {
    requireVerifiedStorage: true,
    storageAdapter: {
      configured: false,
      verifyAsset(task: AnnotationTask) {
        return {
          sampleId: task.sampleId,
          objectKey: '',
          objectVersion: '',
          sha256: '',
          byteLength: 0,
          verified: false,
        };
      },
    },
  });
  assert.equal(noStorageReport.releaseBlocked, true);
  assert.ok(noStorageReport.blockers.some((b) => b.code === 'STORAGE_UNCONFIGURED'));

  // Synthetic contamination
  const withSynth = [
    ...validTasks,
    makeValidTask('syn-1', 'train', { source: 'fixture-batch', dataOrigin: 'synthetic' }),
  ];
  const synthReport = evaluatePersistedReleaseAudit(withSynth, {
    requireVerifiedStorage: true,
    storageAdapter: okStorage,
  });
  assert.equal(synthReport.releaseBlocked, true);
  assert.ok(synthReport.blockers.some((b) => b.code === 'SYNTHETIC_CONTAMINATION'));

  // Missing rights
  const missingRights = [
    makeValidTask('t-1', 'train', { rightsReview: 'unreviewed' }),
    makeValidTask('v-1', 'val'),
    makeValidTask('e-1', 'test'),
  ];
  const rightsReport = evaluatePersistedReleaseAudit(missingRights, {
    requireVerifiedStorage: true,
    storageAdapter: okStorage,
  });
  assert.equal(rightsReport.releaseBlocked, true);
  assert.ok(rightsReport.blockers.some((b) => b.code === 'MISSING_RIGHTS'));

  // Asset hash mismatch
  const hashMismatchReport = evaluatePersistedReleaseAudit(validTasks, {
    requireVerifiedStorage: true,
    storageAdapter: {
      configured: true,
      verifyAsset(task: AnnotationTask) {
        return {
          sampleId: task.sampleId,
          objectKey: task.storageObjectKey ?? '',
          objectVersion: task.storageObjectVersion ?? '',
          sha256: 'b'.repeat(64),
          byteLength: 4096,
          verified: false,
          reason: 'SHA-256 digest mismatch',
        };
      },
    },
  });
  assert.equal(hashMismatchReport.releaseBlocked, true);
  assert.ok(hashMismatchReport.blockers.some((b) => b.code === 'ASSET_HASH_MISMATCH'));
});

test('audit blocks unreviewed eval rows and cross-split household/plant leakage', () => {
  const unreviewedEval = [
    makeValidTask('t-1', 'train'),
    makeValidTask('v-1', 'val', { humanReviewed: false }),
    makeValidTask('e-1', 'test'),
  ];
  const evalReport = evaluatePersistedReleaseAudit(unreviewedEval, {
    requireVerifiedStorage: true,
    storageAdapter: okStorage,
  });
  assert.equal(evalReport.releaseBlocked, true);
  assert.ok(evalReport.blockers.some((b) => b.code === 'UNREVIEWED_EVAL_ROW'));

  const householdLeak = [
    makeValidTask('t-1', 'train', { householdId: 'HH-SAME' }),
    makeValidTask('v-1', 'val', { householdId: 'HH-SAME' }),
    makeValidTask('e-1', 'test', { householdId: 'HH-OTHER' }),
  ];
  const leakReport = evaluatePersistedReleaseAudit(householdLeak, {
    requireVerifiedStorage: true,
    storageAdapter: okStorage,
  });
  assert.equal(leakReport.releaseBlocked, true);
  assert.ok(leakReport.blockers.some((b) => b.code === 'HOUSEHOLD_SPLIT_OVERLAP'));
});
