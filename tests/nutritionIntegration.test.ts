import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { eq, inArray } from 'drizzle-orm';
import { createApp } from '../server.ts';
import { db, hasSqlEnvConfig } from '../src/db/index.ts';
import {
  nutritionCheckups,
  nutritionDecisions,
  nutritionFollowups,
  nutritionInterventions,
  plantInstances,
  users,
} from '../src/db/schema.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import {
  NUTRITION_DEMO_FIXTURES,
  NUTRITION_POLICY_VERSION,
} from '../src/engine/nutritionPolicy.ts';

const RUN_TAG = `nit-${Date.now().toString(36)}`;
const OWNER_UID = `uid-owner-${RUN_TAG}`;
const OTHER_UID = `uid-other-${RUN_TAG}`;
const SPECIMEN_ID = `spec-${RUN_TAG}`;

let unauthServer: http.Server | null = null;
let ownerServer: http.Server | null = null;
let otherServer: http.Server | null = null;
let unauthBase = '';
let ownerBase = '';
let otherBase = '';

before(
  async () => {
    if (!hasSqlEnvConfig()) return;

  // Seed two researchers + one physical plant specimen owned by OWNER_UID
  await db
    .insert(users)
    .values([
      { uid: OWNER_UID, email: `${OWNER_UID}@peteycare.lab`, displayName: 'Owner Researcher', role: 'researcher' },
      { uid: OTHER_UID, email: `${OTHER_UID}@peteycare.lab`, displayName: 'Other Researcher', role: 'researcher' },
    ])
    .onConflictDoNothing();

  await db.insert(plantInstances).values({
    id: SPECIMEN_ID,
    instanceCode: `CODE-${RUN_TAG}`,
    speciesId: 'golden-pothos',
    ownerUid: OWNER_UID,
    domain: 'indoor',
    potVolumeL: 2.5,
    potHeightCm: 15,
    hasDrainageHole: true,
    substrateMix: 'chunky-aroid',
    carbonMaterial: 'none',
    hasBottomStoneLayer: false,
    notes: 'Integration test specimen',
  });

  // 1) Real requireAuth server (unauthenticated requests must fail with 401)
  const { app: realApp } = createApp();
  unauthServer = realApp.listen(0, '127.0.0.1');
  await new Promise<void>((r) => unauthServer!.once('listening', r));
  unauthBase = `http://127.0.0.1:${(unauthServer.address() as AddressInfo).port}`;

  // 2) Authenticated as OWNER_UID
  const { app: ownerApp } = createApp({
    authMiddleware: (req: AuthRequest, _res, next) => {
      req.user = {
        uid: OWNER_UID,
        email: `${OWNER_UID}@peteycare.lab`,
        name: 'Owner Researcher',
      } as unknown as AuthRequest['user'];
      next();
    },
  });
  ownerServer = ownerApp.listen(0, '127.0.0.1');
  await new Promise<void>((r) => ownerServer!.once('listening', r));
  ownerBase = `http://127.0.0.1:${(ownerServer.address() as AddressInfo).port}`;

  // 3) Authenticated as OTHER_UID (must receive 403 on OWNER_UID's specimen)
  const { app: otherApp } = createApp({
    authMiddleware: (req: AuthRequest, _res, next) => {
      req.user = {
        uid: OTHER_UID,
        email: `${OTHER_UID}@peteycare.lab`,
        name: 'Other Researcher',
      } as unknown as AuthRequest['user'];
      next();
    },
  });
  otherServer = otherApp.listen(0, '127.0.0.1');
  await new Promise<void>((r) => otherServer!.once('listening', r));
  otherBase = `http://127.0.0.1:${(otherServer.address() as AddressInfo).port}`;
  },
  { timeout: 30_000 }
);

after(
  async () => {
    await Promise.all([
    unauthServer ? new Promise<void>((r) => unauthServer!.close(() => r())) : Promise.resolve(),
    ownerServer ? new Promise<void>((r) => ownerServer!.close(() => r())) : Promise.resolve(),
    otherServer ? new Promise<void>((r) => otherServer!.close(() => r())) : Promise.resolve(),
  ]);

  if (!hasSqlEnvConfig()) return;
  try {
    await db.delete(nutritionFollowups).where(eq(nutritionFollowups.plantInstanceId, SPECIMEN_ID));
    await db.delete(nutritionInterventions).where(eq(nutritionInterventions.plantInstanceId, SPECIMEN_ID));
    const chkRows = await db
      .select({ id: nutritionCheckups.id })
      .from(nutritionCheckups)
      .where(eq(nutritionCheckups.plantInstanceId, SPECIMEN_ID));
    if (chkRows.length > 0) {
      await db.delete(nutritionDecisions).where(
        inArray(
          nutritionDecisions.checkupId,
          chkRows.map((c) => c.id)
        )
      );
    }
    await db.delete(nutritionCheckups).where(eq(nutritionCheckups.plantInstanceId, SPECIMEN_ID));
    await db.delete(plantInstances).where(eq(plantInstances.id, SPECIMEN_ID));
    await db.delete(users).where(inArray(users.uid, [OWNER_UID, OTHER_UID]));
  } catch (err) {
    console.error('Nutrition integration cleanup warning:', err);
  }
  },
  { timeout: 30_000 }
);

test(
  'Unauthenticated nutrition requests are rejected with 401',
  { timeout: 30_000 },
  async (t) => {
    if (!hasSqlEnvConfig()) {
      t.skip('DATABASE_URL not configured');
      return;
    }
    const res = await fetch(`${unauthBase}/api/nutrition/specimens/${SPECIMEN_ID}/cases`);
    assert.equal(res.status, 401);
  }
);

test(
  'End-to-end Postgres flow: save checkup (idempotent), isolate unrelated user (403), reject bad units/dates, log intervention + follow-up, append-only replay, and privacy export',
  { timeout: 30_000 },
  async (t) => {
  if (!hasSqlEnvConfig()) {
    t.skip('DATABASE_URL not configured');
    return;
  }

  const baseSnapshot = {
    ...NUTRITION_DEMO_FIXTURES[0].snapshot,
    specimenId: SPECIMEN_ID,
    dataOrigin: 'observed' as const,
    observedAtIso: '2026-06-10T12:00:00.000Z',
  };

  // 1) Create checkup with Idempotency-Key
  const idemKey = `chk-idem-${RUN_TAG}`;
  const createRes1 = await fetch(`${ownerBase}/api/nutrition/checkups`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idemKey },
    body: JSON.stringify({
      plantInstanceId: SPECIMEN_ID,
      snapshot: baseSnapshot,
      evaluatedAtIso: '2026-06-10T12:00:00.000Z',
    }),
  });
  assert.equal(createRes1.status, 201);
  const body1 = (await createRes1.json()) as {
    ok: boolean;
    durable: boolean;
    deduplicated: boolean;
    receiptId: string;
    checkup: { id: string; revisionNumber: number };
    decision: { id: string; action: string; policyVersion: string };
  };
  assert.equal(body1.ok, true);
  assert.equal(body1.durable, true);
  assert.equal(body1.deduplicated, false);
  assert.equal(body1.checkup.revisionNumber, 1);
  assert.equal(body1.decision.action, 'FIX_CONDITIONS_FIRST');

  // 2) Duplicate retry with same Idempotency-Key returns same receipt without creating a second row
  const createRes2 = await fetch(`${ownerBase}/api/nutrition/checkups`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idemKey },
    body: JSON.stringify({
      plantInstanceId: SPECIMEN_ID,
      snapshot: baseSnapshot,
      evaluatedAtIso: '2026-06-10T12:00:00.000Z',
    }),
  });
  assert.equal(createRes2.status, 200);
  const body2 = (await createRes2.json()) as { deduplicated: boolean; receiptId: string };
  assert.equal(body2.deduplicated, true);
  assert.equal(body2.receiptId, body1.receiptId);

  // 3) Unrelated user is hard-blocked with 403 on read and write
  const forbiddenRead = await fetch(`${otherBase}/api/nutrition/specimens/${SPECIMEN_ID}/cases`);
  assert.equal(forbiddenRead.status, 403);
  const forbiddenWrite = await fetch(`${otherBase}/api/nutrition/checkups`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ plantInstanceId: SPECIMEN_ID, snapshot: baseSnapshot }),
  });
  assert.equal(forbiddenWrite.status, 403);

  // 4) Invalid physical unit & invalid date order fail with 400
  const badUnitRes = await fetch(`${ownerBase}/api/nutrition/checkups`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      plantInstanceId: SPECIMEN_ID,
      snapshot: {
        ...baseSnapshot,
        access: { ...baseSnapshot.access, potVolumeL: -5 },
      },
    }),
  });
  assert.equal(badUnitRes.status, 400);

  const badDateInt = await fetch(`${ownerBase}/api/nutrition/interventions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      checkupId: body1.checkup.id,
      actionTaken: 'did_nothing',
      performedAtIso: '2026-06-01T12:00:00.000Z', // earlier than checkup observedAt!
    }),
  });
  assert.equal(badDateInt.status, 400);

  // 5) Log valid intervention ("did_nothing") + longitudinal follow-up
  const intRes = await fetch(`${ownerBase}/api/nutrition/interventions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `int-${RUN_TAG}` },
    body: JSON.stringify({
      checkupId: body1.checkup.id,
      decisionId: body1.decision.id,
      actionTaken: 'did_nothing',
      performedAtIso: '2026-06-10T14:00:00.000Z',
      otherChanges: 'Emptied saucer and paused watering',
    }),
  });
  assert.equal(intRes.status, 201);
  const intBody = (await intRes.json()) as { intervention: { id: string } };

  const fupRes = await fetch(`${ownerBase}/api/nutrition/followups`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `fup-${RUN_TAG}` },
    body: JSON.stringify({
      checkupId: body1.checkup.id,
      interventionId: intBody.intervention.id,
      observedAtIso: '2026-06-24T12:00:00.000Z',
      unobserved: false,
      newGrowthChange: 'improved',
      tipBurnOrDecline: 'none',
      comparablePhotoRef: 'SMP-FOLLOWUP-01',
      notes: 'Two new leaves unfurled after drydown',
    }),
  });
  assert.equal(fupRes.status, 201);

  // 6) Append-only replay preserves original decision row and appends a new replay row
  const replayRes = await fetch(
    `${ownerBase}/api/nutrition/checkups/${body1.checkup.id}/replay`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ policyVersion: NUTRITION_POLICY_VERSION }),
    }
  );
  assert.equal(replayRes.status, 201);
  const replayBody = (await replayRes.json()) as {
    changed: boolean;
    replayedDecision: { id: string; isReplay: boolean };
  };
  assert.equal(replayBody.changed, false);
  assert.equal(replayBody.replayedDecision.isReplay, true);
  assert.notEqual(replayBody.replayedDecision.id, body1.decision.id);

  // 7) Reload cases and verify original decision + replay decision + intervention + follow-up all exist
  const reloadRes = await fetch(`${ownerBase}/api/nutrition/specimens/${SPECIMEN_ID}/cases`);
  assert.equal(reloadRes.status, 200);
  const reloadBody = (await reloadRes.json()) as {
    checkups: Array<{ id: string }>;
    decisions: Array<{ id: string; isReplay: boolean }>;
    interventions: Array<{ id: string }>;
    followups: Array<{ id: string }>;
  };
  assert.equal(reloadBody.checkups.length, 1);
  assert.equal(reloadBody.decisions.length, 2);
  assert.equal(reloadBody.interventions.length, 1);
  assert.equal(reloadBody.followups.length, 1);

  // 8) Export review contract strips raw UID/email and flags synthetic vs observed eligibility
  const synthCheckupRes = await fetch(`${ownerBase}/api/nutrition/checkups`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      plantInstanceId: SPECIMEN_ID,
      snapshot: { ...baseSnapshot, dataOrigin: 'synthetic' },
      evaluatedAtIso: '2026-06-11T12:00:00.000Z',
    }),
  });
  assert.equal(synthCheckupRes.status, 201);

  const exportRes = await fetch(
    `${ownerBase}/api/nutrition/export?plantInstanceId=${encodeURIComponent(SPECIMEN_ID)}`
  );
  assert.equal(exportRes.status, 200);
  const exportBody = (await exportRes.json()) as {
    contractVersion: string;
    cases: Array<{ dataOrigin: string; eligibleAsFieldEvidence: boolean; specimenGroupId: string }>;
  };
  assert.equal(exportBody.contractVersion, 'petey-nutrition-review-1.0');
  assert.equal(exportBody.cases.length, 2);
  const synthExport = exportBody.cases.find((c) => c.dataOrigin === 'synthetic');
  const obsExport = exportBody.cases.find((c) => c.dataOrigin === 'observed');
  assert.equal(synthExport?.eligibleAsFieldEvidence, false);
  assert.equal(obsExport?.eligibleAsFieldEvidence, true);
  assert.ok(!JSON.stringify(exportBody).includes(OWNER_UID));
});
