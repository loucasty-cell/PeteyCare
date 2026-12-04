import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createTaskStore,
  DEFAULT_TASK_STORE_KEY,
  type StorageLike,
} from '../src/store/taskStore.ts';

function createMemoryStorage(options?: { failSetItem?: boolean }): StorageLike & {
  dump: Map<string, string>;
} {
  const dump = new Map<string, string>();
  return {
    dump,
    getItem(key: string) {
      return dump.has(key) ? dump.get(key)! : null;
    },
    setItem(key: string, value: string) {
      if (options?.failSetItem) {
        throw new Error('QuotaExceededError: simulated storage full');
      }
      dump.set(key, value);
    },
    removeItem(key: string) {
      dump.delete(key);
    },
  };
}

test('TaskStore persists drafts across simulated browser refresh and hydrates cleanly', () => {
  const storage = createMemoryStorage();
  const store1 = createTaskStore(storage, DEFAULT_TASK_STORE_KEY);

  const writeRes = store1.saveDraft({
    taskId: 'task-101',
    sampleId: 'SMP-101',
    baseRevision: 2,
    choice: { kind: 'known', speciesId: 'golden-pothos' },
    symptomAssessment: { kind: 'observed', symptoms: ['Yellowing'] },
    annotatorNote: 'Lower leaf chlorosis observed near petiole.',
    boxes: [
      {
        id: 'box-1',
        label: 'Leaf symptom',
        x: 12,
        y: 18,
        width: 34,
        height: 28,
        source: 'human',
      },
    ],
    dirty: true,
  });

  assert.equal(writeRes.ok, true);
  assert.equal(store1.getPendingCount(), 1);

  // Simulate full browser reload by creating a new store instance over the same storage
  const store2 = createTaskStore(storage, DEFAULT_TASK_STORE_KEY);
  const recovered = store2.getDraft('task-101');
  assert.ok(recovered);
  assert.equal(recovered.sampleId, 'SMP-101');
  assert.deepEqual(recovered.choice, { kind: 'known', speciesId: 'golden-pothos' });
  assert.deepEqual(recovered.symptomAssessment, { kind: 'observed', symptoms: ['Yellowing'] });
  assert.equal(recovered.boxes.length, 1);
  assert.equal(recovered.boxes[0].width, 34);
  assert.equal(recovered.syncStatus, 'dirty');
});

test('TaskStore preserves failed sync & 409 revision conflict metadata across reload and supports sampleId fallback', () => {
  const storage = createMemoryStorage();
  const store1 = createTaskStore(storage);

  const taskMeta = { id: 'task-old-id', sampleId: 'SMP-CONFLICT-7', revisionCount: 3 };
  store1.markSyncFailed(
    taskMeta,
    {
      taskId: taskMeta.id,
      baseRevision: 3,
      choice: { kind: 'unsure' },
      symptomAssessment: { kind: 'no_visible_symptoms' },
      annotatorNote: 'Needs second opinion',
      boxes: [],
      dirty: true,
    },
    {
      error: 'Revision conflict (409): server has rev 4',
      conflict: true,
      actualRevision: 4,
      pendingAction: 'flag',
      flagReason: 'blurry petiole',
    }
  );

  // Reload and look up with a new internal id but matching sampleId
  const store2 = createTaskStore(storage);
  const found = store2.getDraftForTask({ id: 'task-new-id', sampleId: 'SMP-CONFLICT-7' });
  assert.ok(found);
  assert.equal(found.syncStatus, 'conflict');
  assert.equal(found.conflictActualRevision, 4);
  assert.equal(found.flagReason, 'blurry petiole');
  assert.equal(found.pendingAction, 'flag');
  assert.deepEqual(found.choice, { kind: 'unsure' });

  // Clearing by sampleId removes the draft completely
  store2.clearDraft('task-new-id', 'SMP-CONFLICT-7');
  assert.equal(store2.getPendingCount(), 0);
  assert.equal(storage.getItem(DEFAULT_TASK_STORE_KEY), null);
});

test('TaskStore backs up corrupted JSON instead of crashing and never coerces invalid species', () => {
  const storage = createMemoryStorage();
  storage.setItem(DEFAULT_TASK_STORE_KEY, '{corrupt-json');

  const store = createTaskStore(storage);
  assert.equal(store.getPendingCount(), 0);
  assert.equal(storage.getItem(DEFAULT_TASK_STORE_KEY), null);
  const backupKeys = [...storage.dump.keys()].filter((k) => k.includes('-corrupt-backup-'));
  assert.equal(backupKeys.length, 1);

  // Invalid species choice is sanitized to null (never coerced)
  store.saveDraft({
    taskId: 'task-bad-sp',
    sampleId: 'SMP-BAD-SP',
    baseRevision: 0,
    choice: { kind: 'known', speciesId: 'invented-model-species' } as never,
    symptomAssessment: { kind: 'not_assessed' },
    annotatorNote: '',
    boxes: [],
    dirty: true,
  });
  const saved = store.getDraft('task-bad-sp');
  assert.ok(saved);
  assert.equal(saved.choice, null);
});

test('TaskStore handles storage quota failures without throwing or dropping in-memory draft', () => {
  const storage = createMemoryStorage({ failSetItem: true });
  const store = createTaskStore(storage);

  const res = store.saveDraft({
    taskId: 'task-quota',
    sampleId: 'SMP-QUOTA',
    baseRevision: 0,
    choice: { kind: 'known', speciesId: 'snake-plant' },
    symptomAssessment: { kind: 'no_visible_symptoms' },
    annotatorNote: 'Keep in memory on quota error',
    boxes: [],
    dirty: true,
  });

  assert.equal(res.ok, false);
  assert.match(res.error ?? '', /QuotaExceededError/);
  assert.equal(store.getDraft('task-quota')?.annotatorNote, 'Keep in memory on quota error');
});
