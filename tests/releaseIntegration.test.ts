import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { inArray, eq } from 'drizzle-orm';
import { createApp } from '../server.ts';
import { db, hasSqlEnvConfig } from '../src/db/index.ts';
import {
  annotationRevisions,
  annotationTasks,
  datasetReleases,
  mlExperiments,
  users,
} from '../src/db/schema.ts';
import type { AnnotationTask } from '../src/types/annotation.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';

const TEST_RUN_PREFIX = `it-${Date.now().toString(36)}`;
const TEST_UID = `test-uid-${TEST_RUN_PREFIX}`;
const SAMPLE_IDS = [
  `${TEST_RUN_PREFIX}-train-1`,
  `${TEST_RUN_PREFIX}-val-1`,
  `${TEST_RUN_PREFIX}-test-1`,
];
const CREATED_RELEASE_IDS: string[] = [];
const CREATED_ML_IDS: string[] = [];

// Tiny valid 1x1 PNG data URL for original photo upload tests
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

let tempStorageDir = '';
let authServer: http.Server | null = null;
let unauthServer: http.Server | null = null;
let authBaseUrl = '';
let unauthBaseUrl = '';

function makeImportTask(sampleId: string, split: 'train' | 'val' | 'test'): AnnotationTask {
  return {
    id: `task-${sampleId}`,
    sampleId,
    source: 'manual',
    dataOrigin: 'observed',
    plantInstanceId: `PLT-${sampleId}`,
    clusterId: `CLU-${sampleId}`,
    householdId: `HH-${sampleId}`,
    humanReviewed: false,
    rightsReview: 'approved',
    domain: 'indoor',
    originalPhoto: true,
    sourceUrl: `internal://peteycare-it/${sampleId}`,
    creator: 'Integration Test',
    license: 'CC-BY-4.0',
    proposalStatus: 'none',
    imageDataUrl: TINY_PNG_DATA_URL,
    imageFileName: `${sampleId}.png`,
    captureContext: 'Integration test indoor specimen',
    split,
    status: 'unlabeled',
    qualityIssue: 'none',
    preAnnotation: null,
    groundTruthSpeciesId: null,
    symptomAssessment: 'not_assessed',
    symptomTags: [],
    boxes: [],
    annotatorNote: '',
    createdAt: new Date().toISOString(),
    annotatedAt: null,
    revisionCount: 0,
  };
}

before(
  async () => {
    if (!hasSqlEnvConfig()) return;
  tempStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'petey-private-store-'));

  // 1) Server using REAL production requireAuth to verify 401 rejection on unauthenticated calls
  const { app: realAuthApp } = createApp({
    privateStorageDirOverride: tempStorageDir,
  });
  unauthServer = realAuthApp.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => unauthServer!.once('listening', resolve));
  unauthBaseUrl = `http://127.0.0.1:${(unauthServer.address() as AddressInfo).port}`;

  // 2) Server with test-only auth middleware bound to TEST_UID against real Postgres + real temp storage
  const { app: authedApp } = createApp({
    privateStorageDirOverride: tempStorageDir,
    authMiddleware: (req: AuthRequest, _res, next) => {
      req.user = {
        uid: TEST_UID,
        email: `${TEST_UID}@test.peteycare.lab`,
        name: 'Integration Tester',
      } as unknown as AuthRequest['user'];
      next();
    },
  });
  authServer = authedApp.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => authServer!.once('listening', resolve));
  authBaseUrl = `http://127.0.0.1:${(authServer.address() as AddressInfo).port}`;
  },
  { timeout: 30_000 }
);

after(
  async () => {
    await Promise.all([
    authServer ? new Promise<void>((resolve) => authServer!.close(() => resolve())) : Promise.resolve(),
    unauthServer ? new Promise<void>((resolve) => unauthServer!.close(() => resolve())) : Promise.resolve(),
  ]);

  if (hasSqlEnvConfig()) {
    try {
      if (CREATED_ML_IDS.length > 0) {
        await db.delete(mlExperiments).where(inArray(mlExperiments.id, CREATED_ML_IDS));
      }
      if (CREATED_RELEASE_IDS.length > 0) {
        await db.delete(datasetReleases).where(inArray(datasetReleases.id, CREATED_RELEASE_IDS));
      }
      const taskRows = await db
        .select({ id: annotationTasks.id })
        .from(annotationTasks)
        .where(inArray(annotationTasks.sampleId, SAMPLE_IDS));
      if (taskRows.length > 0) {
        await db
          .delete(annotationRevisions)
          .where(inArray(annotationRevisions.taskId, taskRows.map((r) => r.id)));
      }
      await db.delete(annotationTasks).where(inArray(annotationTasks.sampleId, SAMPLE_IDS));
      await db.delete(users).where(eq(users.uid, TEST_UID));
    } catch (err) {
      console.error('Integration test DB cleanup warning:', err);
    }
  }

  if (tempStorageDir) {
    await fs.rm(tempStorageDir, { recursive: true, force: true });
  }
  },
  { timeout: 30_000 }
);

test(
  'unauthorized requests to protected task write and release routes are rejected with 401',
  { timeout: 30_000 },
  async (t) => {
    if (!hasSqlEnvConfig()) {
      t.skip('PostgreSQL env not configured');
      return;
    }

    const freezeRes = await fetch(`${unauthBaseUrl}/api/releases/freeze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(freezeRes.status, 401);

    const downloadRes = await fetch(`${unauthBaseUrl}/api/releases/rel-nonexistent/download`);
    assert.equal(downloadRes.status, 401);

    const intentRes = await fetch(`${unauthBaseUrl}/api/tasks/${SAMPLE_IDS[0]}/intent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save-label',
        choice: { kind: 'known', speciesId: 'monstera' },
        expectedRevision: 0,
      }),
    });
    assert.equal(intentRes.status, 401);
  }
);

test(
  'end-to-end import -> intent write -> conflict check -> review approve -> immutable freeze -> edit -> identical re-download -> ML run handoff',
  { timeout: 30_000 },
  async (t) => {
  if (!hasSqlEnvConfig()) {
    t.skip('PostgreSQL env not configured');
    return;
  }

  // 1) Import 3 real test photos into Postgres + isolated private storage
  const importRes = await fetch(`${authBaseUrl}/api/tasks/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tasks: [
        makeImportTask(SAMPLE_IDS[0], 'train'),
        makeImportTask(SAMPLE_IDS[1], 'val'),
        makeImportTask(SAMPLE_IDS[2], 'test'),
      ],
    }),
  });
  assert.equal(importRes.status, 201);
  const importBody = (await importRes.json()) as {
    ok: boolean;
    durable: boolean;
    importedCount: number;
    storageConfigured: boolean;
    tasks: AnnotationTask[];
  };
  assert.equal(importBody.ok, true);
  assert.equal(importBody.durable, true);
  assert.equal(importBody.importedCount, 3);
  assert.equal(importBody.storageConfigured, true);
  assert.ok(importBody.tasks[0].assetSha256);

  // 2) Label all 3 via authoritative POST /api/tasks/:sampleId/intent
  for (const sid of SAMPLE_IDS) {
    const res = await fetch(`${authBaseUrl}/api/tasks/${encodeURIComponent(sid)}/intent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save-label',
        choice: { kind: 'known', speciesId: 'monstera' },
        expectedRevision: 0,
        symptomAssessment: { kind: 'not_assessed' },
      }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; durable: boolean; task: AnnotationTask };
    assert.equal(body.durable, true);
    assert.equal(body.task.revisionCount, 1);
    assert.equal(body.task.humanReviewed, false, 'Saved label must not auto-approve evaluation');
  }

  // 2b) Stale revision must return 409 conflict
  const conflictRes = await fetch(
    `${authBaseUrl}/api/tasks/${encodeURIComponent(SAMPLE_IDS[0])}/intent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save-label',
        choice: { kind: 'known', speciesId: 'snake-plant' },
        expectedRevision: 0, // stale — now at rev 1
      }),
    }
  );
  assert.equal(conflictRes.status, 409);

  // 2c) Freeze BEFORE review approval must be blocked (val/test unreviewed)
  const blockedFreeze = await fetch(`${authBaseUrl}/api/releases/freeze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      releaseTag: `${TEST_RUN_PREFIX}-blocked`,
      sampleIdFilter: SAMPLE_IDS,
    }),
  });
  assert.equal(blockedFreeze.status, 409);

  // 3) Explicitly approve all 3 in Review
  for (const sid of SAMPLE_IDS) {
    const approveRes = await fetch(
      `${authBaseUrl}/api/tasks/${encodeURIComponent(sid)}/approve-review`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedRevision: 1 }),
      }
    );
    assert.equal(approveRes.status, 200);
    const approveBody = (await approveRes.json()) as { task: AnnotationTask };
    assert.equal(approveBody.task.humanReviewed, true);
    assert.equal(approveBody.task.revisionCount, 2);
  }

  // 4) Freeze verified release
  const freezeRes = await fetch(`${authBaseUrl}/api/releases/freeze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      releaseTag: `${TEST_RUN_PREFIX}-verified-v1`,
      idempotencyKey: `idem-${TEST_RUN_PREFIX}-v1`,
      sampleIdFilter: SAMPLE_IDS,
    }),
  });
  assert.equal(freezeRes.status, 201);
  const freezeBody = (await freezeRes.json()) as {
    ok: boolean;
    release: {
      status: string;
      releaseId: string;
      manifestSha256: string;
      auditSha256: string;
      assetCount: number;
    };
  };
  assert.equal(freezeBody.ok, true);
  assert.equal(freezeBody.release.status, 'verified');
  assert.equal(freezeBody.release.assetCount, 3);
  const releaseId = freezeBody.release.releaseId;
  CREATED_RELEASE_IDS.push(releaseId);

  // 5) Download canonical manifest + development bundle (train/val only)
  const dl1 = await fetch(
    `${authBaseUrl}/api/releases/${encodeURIComponent(releaseId)}/download?bundle=canonical`
  );
  assert.equal(dl1.status, 200);
  const manifestBeforeEdit = await dl1.text();
  const shaBeforeEdit = dl1.headers.get('x-manifest-sha256');
  assert.equal(shaBeforeEdit, freezeBody.release.manifestSha256);

  const dlDev = await fetch(
    `${authBaseUrl}/api/releases/${encodeURIComponent(releaseId)}/download?bundle=development`
  );
  assert.equal(dlDev.status, 200);
  const devText = await dlDev.text();
  const devRows = devText
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { split: string });
  assert.equal(devRows.length, 2);
  assert.equal(
    devRows.some((r) => r.split === 'test'),
    false,
    'development.jsonl must never include test split rows'
  );

  // 6) IMMUTABILITY PROOF: Edit a task AFTER freezing, then re-download the SAME release ID
  const editAfterFreeze = await fetch(
    `${authBaseUrl}/api/tasks/${encodeURIComponent(SAMPLE_IDS[0])}/intent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save-label',
        choice: { kind: 'known', speciesId: 'golden-pothos' },
        expectedRevision: 2,
      }),
    }
  );
  assert.equal(editAfterFreeze.status, 200);

  const dl2 = await fetch(
    `${authBaseUrl}/api/releases/${encodeURIComponent(releaseId)}/download?bundle=canonical`
  );
  assert.equal(dl2.status, 200);
  const manifestAfterEdit = await dl2.text();
  assert.equal(
    manifestAfterEdit,
    manifestBeforeEdit,
    'Frozen release download must be byte-for-byte identical even after mutable annotation_tasks are edited'
  );
  assert.equal(dl2.headers.get('x-manifest-sha256'), shaBeforeEdit);

  // 7) Wrong release ID returns 404
  const notFoundRes = await fetch(`${authBaseUrl}/api/releases/rel-does-not-exist/download`);
  assert.equal(notFoundRes.status, 404);

  // 8) Register ML run against verified release -> honest worker_not_configured
  const mlRes = await fetch(`${authBaseUrl}/api/platform/ml-experiments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      runName: `${TEST_RUN_PREFIX}-bioclip`,
      taskType: 'species_classification',
      backbone: 'BioCLIP',
      datasetReleaseId: releaseId,
    }),
  });
  assert.equal(mlRes.status, 201);
  const mlBody = (await mlRes.json()) as {
    run: { id: string; status: string; workerStatus: string; manifestSha256: string };
  };
  CREATED_ML_IDS.push(mlBody.run.id);
  assert.equal(mlBody.run.workerStatus, 'worker_not_configured');
  assert.equal(mlBody.run.manifestSha256, freezeBody.release.manifestSha256);

  // 9) Altering original asset bytes on disk must block a new freeze (409)
  const storedKey = importBody.tasks[1].storageObjectKey!;
  await fs.writeFile(path.join(tempStorageDir, storedKey), Buffer.from('corrupted-bytes'));
  const tamperedFreeze = await fetch(`${authBaseUrl}/api/releases/freeze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      releaseTag: `${TEST_RUN_PREFIX}-tampered`,
      sampleIdFilter: SAMPLE_IDS,
    }),
  });
  assert.equal(tamperedFreeze.status, 409);
});
