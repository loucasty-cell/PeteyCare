import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { eq, inArray } from 'drizzle-orm';
import { createApp } from '../server.ts';
import { db, hasSqlEnvConfig } from '../src/db/index.ts';
import { mlExperiments, users } from '../src/db/schema.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';

const RUN_TAG = `nrapi-${Date.now().toString(36)}`;
const RESEARCHER_UID = `uid-nr-${RUN_TAG}`;
const WORKER_TOKEN = `trusted-worker-secret-${RUN_TAG}`;
const VALID_SHA_1 = '1'.repeat(64);
const VALID_SHA_2 = '2'.repeat(64);

const createdRunIds: string[] = [];

let unauthServer: http.Server | null = null;
let unconfiguredWorkerServer: http.Server | null = null;
let configuredWorkerServer: http.Server | null = null;
let unauthBase = '';
let unconfiguredBase = '';
let configuredBase = '';

before(async () => {
  if (!hasSqlEnvConfig()) return;

  await db
    .insert(users)
    .values({
      uid: RESEARCHER_UID,
      email: `${RESEARCHER_UID}@peteycare.lab`,
      displayName: 'Nutrition Risk Researcher',
      role: 'researcher',
    })
    .onConflictDoNothing();

  // 1. Default real auth, no worker report token configured
  const { app: realApp } = createApp({ workerReportTokenOverride: null, workerUrlOverride: null });
  unauthServer = realApp.listen(0, '127.0.0.1');
  await new Promise<void>((r) => unauthServer!.once('listening', r));
  unauthBase = `http://127.0.0.1:${(unauthServer.address() as AddressInfo).port}`;

  // 2. Authenticated researcher, worker report token unset (503 test)
  const { app: unconfApp } = createApp({
    authMiddleware: (req: AuthRequest, _res, next) => {
      req.user = {
        uid: RESEARCHER_UID,
        email: `${RESEARCHER_UID}@peteycare.lab`,
        name: 'Nutrition Risk Researcher',
      } as unknown as AuthRequest['user'];
      next();
    },
    workerReportTokenOverride: null,
    workerUrlOverride: null,
  });
  unconfiguredWorkerServer = unconfApp.listen(0, '127.0.0.1');
  await new Promise<void>((r) => unconfiguredWorkerServer!.once('listening', r));
  unconfiguredBase = `http://127.0.0.1:${(unconfiguredWorkerServer.address() as AddressInfo).port}`;

  // 3. Authenticated researcher + trusted worker token configured
  const { app: confApp } = createApp({
    authMiddleware: (req: AuthRequest, _res, next) => {
      req.user = {
        uid: RESEARCHER_UID,
        email: `${RESEARCHER_UID}@peteycare.lab`,
        name: 'Nutrition Risk Researcher',
      } as unknown as AuthRequest['user'];
      next();
    },
    workerReportTokenOverride: WORKER_TOKEN,
    workerUrlOverride: null,
  });
  configuredWorkerServer = confApp.listen(0, '127.0.0.1');
  await new Promise<void>((r) => configuredWorkerServer!.once('listening', r));
  configuredBase = `http://127.0.0.1:${(configuredWorkerServer.address() as AddressInfo).port}`;
});

after(async () => {
  await Promise.all([
    unauthServer ? new Promise<void>((r) => unauthServer!.close(() => r())) : Promise.resolve(),
    unconfiguredWorkerServer
      ? new Promise<void>((r) => unconfiguredWorkerServer!.close(() => r()))
      : Promise.resolve(),
    configuredWorkerServer
      ? new Promise<void>((r) => configuredWorkerServer!.close(() => r()))
      : Promise.resolve(),
  ]);

  if (!hasSqlEnvConfig()) return;
  if (createdRunIds.length > 0) {
    await db.delete(mlExperiments).where(inArray(mlExperiments.id, createdRunIds));
  }
  await db.delete(users).where(eq(users.uid, RESEARCHER_UID));
});

test('GET /api/ml/nutrition-risk/summary returns honest status and zero household PII', async (t) => {
  if (!hasSqlEnvConfig()) {
    t.skip('Cloud SQL env not configured');
    return;
  }
  const res = await fetch(`${unauthBase}/api/ml/nutrition-risk/summary`);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { ok: boolean; summary: Record<string, unknown> };
  assert.equal(body.ok, true);
  assert.equal(body.summary.featureSchemaVersion, 'nutrition-risk-features-1.0.0');
  assert.equal(body.summary.labelSchemaVersion, 'nutrition-risk-adverse-followup-1.0.0');

  const rawJson = JSON.stringify(body);
  assert.equal(rawJson.includes('@peteycare.lab'), false, 'Summary must never leak emails');
  assert.equal(rawJson.includes('ownerUid'), false, 'Summary must never leak ownerUid');
});

test('POST /api/ml/nutrition-risk/runs rejects unauthenticated callers with 401', async (t) => {
  if (!hasSqlEnvConfig()) {
    t.skip('Cloud SQL env not configured');
    return;
  }
  const res = await fetch(`${unauthBase}/api/ml/nutrition-risk/runs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ runName: 'unauth-attempt', backbone: 'TabularMLP_32_16' }),
  });
  assert.equal(res.status, 401);
});

test('Trusted worker report endpoint enforces 503 when unconfigured, 401 on wrong token, and persists verified artifacts + failed state cleanup', async (t) => {
  if (!hasSqlEnvConfig()) {
    t.skip('Cloud SQL env not configured');
    return;
  }

  // Register a real Nutrition Risk run via authenticated researcher
  const createRes = await fetch(`${configuredBase}/api/ml/nutrition-risk/runs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      runName: `nr-int-run-${RUN_TAG}`,
      backbone: 'TabularMLP_32_16',
    }),
  });
  assert.equal(createRes.status, 201);
  const createBody = (await createRes.json()) as {
    ok: boolean;
    run: {
      id: string;
      status: string;
      researchDomain: string;
      schemaVersion: string;
      labelSchemaVersion: string;
      preprocessingHash: string | null;
      modelArtifactHash: string | null;
      evaluationReportId: string | null;
    };
  };
  const runId = createBody.run.id;
  createdRunIds.push(runId);

  assert.equal(createBody.run.researchDomain, 'nutrition_risk');
  assert.equal(createBody.run.schemaVersion, 'nutrition-risk-features-1.0.0');
  assert.equal(createBody.run.labelSchemaVersion, 'nutrition-risk-adverse-followup-1.0.0');
  assert.equal(createBody.run.preprocessingHash, null);
  assert.equal(createBody.run.modelArtifactHash, null);
  assert.equal(createBody.run.evaluationReportId, null);

  // 1) Unconfigured server must return 503
  const res503 = await fetch(`${unconfiguredBase}/api/ml/runs/${runId}/worker-report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'running' }),
  });
  assert.equal(res503.status, 503);

  // 2) Missing or wrong Bearer token must return 401 (browser clients blocked)
  const res401Missing = await fetch(`${configuredBase}/api/ml/runs/${runId}/worker-report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'evaluated' }),
  });
  assert.equal(res401Missing.status, 401);

  const res401Wrong = await fetch(`${configuredBase}/api/ml/runs/${runId}/worker-report`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer wrong-token',
    },
    body: JSON.stringify({ status: 'evaluated' }),
  });
  assert.equal(res401Wrong.status, 401);

  // 3) Valid worker token, evaluated WITHOUT SHA-256 hashes must return 400
  const res400NoHash = await fetch(`${configuredBase}/api/ml/runs/${runId}/worker-report`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${WORKER_TOKEN}`,
    },
    body: JSON.stringify({ status: 'evaluated', evaluationReportId: 'evalrep-missing-hash' }),
  });
  assert.equal(res400NoHash.status, 400);

  // 4) Valid worker token, synthetic flag on evaluated must return 400
  const res400Synth = await fetch(`${configuredBase}/api/ml/runs/${runId}/worker-report`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${WORKER_TOKEN}`,
    },
    body: JSON.stringify({
      status: 'evaluated',
      isSynthetic: true,
      preprocessingHash: VALID_SHA_1,
      modelArtifactHash: VALID_SHA_2,
      evaluationReportId: 'evalrep-synth-blocked',
    }),
  });
  assert.equal(res400Synth.status, 400);

  // 5) Valid worker token, properly verified evaluated report persists hashes & strips PII keys
  const res200Eval = await fetch(`${configuredBase}/api/ml/runs/${runId}/worker-report`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${WORKER_TOKEN}`,
    },
    body: JSON.stringify({
      status: 'evaluated',
      preprocessingHash: VALID_SHA_1,
      modelArtifactHash: VALID_SHA_2,
      evaluationReportId: `evalrep-${RUN_TAG}`,
      leakageAuditPassed: true,
      metrics: {
        email: 'must-be-stripped@example.com',
        holdout: { nSamples: 20, nGroups: 8, nAdverse: 5, nAdverseGroups: 3, brierScore: 0.21, ece: 0.07, auroc: 0.68, prAuc: 0.54 },
        logisticBaselineHoldout: { nSamples: 20, nGroups: 8, nAdverse: 5, nAdverseGroups: 3, brierScore: 0.17, ece: 0.04, auroc: 0.72, prAuc: 0.60 },
      },
      modelCard: {
        ownerUid: 'must-be-stripped',
        calibration: { method: 'platt_sigmoid', fittedOn: 'development_validation_logits', slope: 1.05, intercept: -0.15 },
      },
    }),
  });
  assert.equal(res200Eval.status, 200);
  const evalBody = (await res200Eval.json()) as {
    ok: boolean;
    run: {
      status: string;
      preprocessingHash: string;
      modelArtifactHash: string;
      evaluationReportId: string;
      metricsJson: Record<string, unknown>;
      modelCardJson: Record<string, unknown>;
    };
  };
  assert.equal(evalBody.run.status, 'evaluated');
  assert.equal(evalBody.run.preprocessingHash, VALID_SHA_1);
  assert.equal(evalBody.run.modelArtifactHash, VALID_SHA_2);
  assert.equal(evalBody.run.evaluationReportId, `evalrep-${RUN_TAG}`);
  assert.equal('email' in evalBody.run.metricsJson, false);
  assert.equal('ownerUid' in evalBody.run.modelCardJson, false);

  // 6) Reporting failed status clears evaluationReportId & hashes so failed runs show zero score
  const res200Fail = await fetch(`${configuredBase}/api/ml/runs/${runId}/worker-report`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${WORKER_TOKEN}`,
    },
    body: JSON.stringify({
      status: 'failed',
      failureReason: 'OOM on worker node',
    }),
  });
  assert.equal(res200Fail.status, 200);
  const failBody = (await res200Fail.json()) as {
    run: { status: string; modelArtifactHash: string | null; evaluationReportId: string | null };
  };
  assert.equal(failBody.run.status, 'failed');
  assert.equal(failBody.run.modelArtifactHash, null);
  assert.equal(failBody.run.evaluationReportId, null);
});
