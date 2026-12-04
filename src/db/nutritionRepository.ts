import crypto from 'crypto';
import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  nutritionCheckups,
  nutritionDecisions,
  nutritionFollowups,
  nutritionInterventions,
  plantInstances,
  scientificExperiments,
  users,
} from './schema.ts';
import {
  evaluateNutritionCheckup,
  exportNutritionReviewCase,
  NUTRITION_POLICY_VERSION,
  stableCanonicalJson,
  SUPPORTED_NUTRITION_POLICY_VERSIONS,
  type NutritionCheckupSnapshot,
  type NutritionDecision,
  type NutritionReviewCaseExport,
  type SupportedNutritionPolicyVersion,
} from '../engine/nutritionPolicy.ts';
import type { DataOrigin } from '../types/annotation.ts';

const VALID_DATA_ORIGINS: ReadonlySet<string> = new Set([
  'measured',
  'observed',
  'literature_supported',
  'inferred',
  'predicted',
  'synthetic',
  'unknown',
]);

const VALID_ACTIONS_TAKEN: ReadonlySet<string> = new Set([
  'did_nothing',
  'adjusted_conditions',
  'fed',
  'unknown',
]);

const VALID_GROWTH_CHANGES: ReadonlySet<string> = new Set([
  'improved',
  'unchanged',
  'declined',
  'unknown',
]);

const VALID_TIP_BURN: ReadonlySet<string> = new Set([
  'none',
  'mild',
  'worsened',
  'unknown',
]);

export interface NutritionServiceError {
  ok: false;
  status: number;
  code: string;
  error: string;
}

export interface NutritionServiceOk<T> {
  ok: true;
  data: T;
}

export type NutritionServiceResult<T> = NutritionServiceOk<T> | NutritionServiceError;

function sha256Text(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

function parseFiniteOptionalNumber(
  raw: unknown,
  field: string,
  min: number,
  max: number
): { ok: true; value: number | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { ok: true, value: null };
  }
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) {
    return { ok: false, error: `${field} must be between ${min} and ${max}.` };
  }
  return { ok: true, value: n };
}

function parseIsoTimestamp(raw: unknown, field: string): { ok: true; date: Date; iso: string } | { ok: false; error: string } {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, error: `${field} must be a valid ISO timestamp.` };
  }
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) {
    return { ok: false, error: `${field} is not a valid timestamp.` };
  }
  const d = new Date(ms);
  return { ok: true, date: d, iso: d.toISOString() };
}

async function getActorRole(uid: string): Promise<string> {
  const [row] = await db.select({ role: users.role }).from(users).where(eq(users.uid, uid)).limit(1);
  return row?.role ?? 'researcher';
}

export async function assertSpecimenAccess(
  plantInstanceId: string,
  actorUid: string,
  mode: 'read' | 'write'
): Promise<
  | { ok: true; specimen: typeof plantInstances.$inferSelect; actorRole: string }
  | NutritionServiceError
> {
  const [specimen] = await db
    .select()
    .from(plantInstances)
    .where(eq(plantInstances.id, plantInstanceId))
    .limit(1);

  if (!specimen) {
    return {
      ok: false,
      status: 404,
      code: 'SPECIMEN_NOT_FOUND',
      error: `Specimen "${plantInstanceId}" does not exist.`,
    };
  }

  const actorRole = await getActorRole(actorUid);
  const isOwner = specimen.ownerUid === actorUid;
  const isUnassignedLegacy = specimen.ownerUid === null;
  const isReviewerOrLead = actorRole === 'reviewer' || actorRole === 'lead';

  if (mode === 'read') {
    if (!isOwner && !isUnassignedLegacy && !isReviewerOrLead) {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN_SPECIMEN_ACCESS',
        error: 'Access denied: this specimen belongs to another researcher.',
      };
    }
  } else {
    if (!isOwner && !isUnassignedLegacy && actorRole !== 'lead') {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN_SPECIMEN_WRITE',
        error: 'Access denied: only the specimen owner or Lab lead can record checkups or follow-ups.',
      };
    }
  }

  return { ok: true, specimen, actorRole };
}

export function validateNutritionSnapshotPayload(
  raw: unknown,
  specimenId: string
): NutritionServiceResult<NutritionCheckupSnapshot> {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, status: 400, code: 'INVALID_SNAPSHOT', error: 'Snapshot payload is required.' };
  }
  const obj = raw as Record<string, unknown>;
  const dataOrigin = typeof obj.dataOrigin === 'string' && VALID_DATA_ORIGINS.has(obj.dataOrigin)
    ? (obj.dataOrigin as DataOrigin)
    : 'observed';

  const obs = parseIsoTimestamp(obj.observedAtIso ?? new Date().toISOString(), 'observedAtIso');
  if (!obs.ok) {
    return { ok: false, status: 400, code: 'INVALID_TIMESTAMP', error: obs.error };
  }
  // Prevent absurd future dates (> 24h ahead of server clock)
  if (obs.date.getTime() > Date.now() + 86_400_000) {
    return {
      ok: false,
      status: 400,
      code: 'FUTURE_OBSERVED_AT',
      error: 'observedAtIso cannot be more than 24 hours in the future.',
    };
  }

  const supplyRaw = (obj.supply ?? {}) as Record<string, unknown>;
  const accessRaw = (obj.access ?? {}) as Record<string, unknown>;
  const demandRaw = (obj.demand ?? {}) as Record<string, unknown>;
  const productLabelRaw = ((supplyRaw.productLabel ?? {}) as Record<string, unknown>);

  // Validate physical units strictly
  const potVol = parseFiniteOptionalNumber(accessRaw.potVolumeL, 'potVolumeL', 0.05, 500);
  if (!potVol.ok) {
    return { ok: false, status: 400, code: 'INVALID_UNIT_RANGE', error: potVol.error };
  }
  const rootDepth = parseFiniteOptionalNumber(accessRaw.rootDepthCm, 'rootDepthCm', 0.5, 200);
  if (!rootDepth.ok) {
    return { ok: false, status: 400, code: 'INVALID_UNIT_RANGE', error: rootDepth.error };
  }
  const intervalDays = parseFiniteOptionalNumber(
    productLabelRaw.recommendedIntervalDays,
    'recommendedIntervalDays',
    1,
    730
  );
  if (!intervalDays.ok) {
    return { ok: false, status: 400, code: 'INVALID_INTERVAL', error: intervalDays.error };
  }

  let lastFedAtIso: string | null = null;
  if (supplyRaw.lastFedState === 'known' && supplyRaw.lastFedAtIso) {
    const fedParsed = parseIsoTimestamp(supplyRaw.lastFedAtIso, 'lastFedAtIso');
    if (!fedParsed.ok) {
      return { ok: false, status: 400, code: 'INVALID_LAST_FED_DATE', error: fedParsed.error };
    }
    if (fedParsed.date.getTime() > obs.date.getTime()) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_DATE_ORDER',
        error: 'lastFedAtIso cannot be after checkup observedAtIso.',
      };
    }
    lastFedAtIso = fedParsed.iso;
  }

  let repottedAtIso: string | null = null;
  if (supplyRaw.repottedRecently === 'yes' && supplyRaw.repottedAtIso) {
    const repotParsed = parseIsoTimestamp(supplyRaw.repottedAtIso, 'repottedAtIso');
    if (!repotParsed.ok) {
      return { ok: false, status: 400, code: 'INVALID_REPOTTED_DATE', error: repotParsed.error };
    }
    if (repotParsed.date.getTime() > obs.date.getTime()) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_DATE_ORDER',
        error: 'repottedAtIso cannot be after checkup observedAtIso.',
      };
    }
    repottedAtIso = repotParsed.iso;
  }

  const labMeasurementsRaw = Array.isArray(accessRaw.labMeasurements) ? accessRaw.labMeasurements : [];
  const labMeasurements = labMeasurementsRaw.slice(0, 20).map((item, idx) => {
    const m = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const matrix =
      m.matrix === 'inflow' || m.matrix === 'runoff' || m.matrix === 'substrate_extract'
        ? m.matrix
        : 'runoff';
    const ecMsCm = m.ecMsCm === null || m.ecMsCm === undefined || m.ecMsCm === '' ? null : Number(m.ecMsCm);
    const ph = m.ph === null || m.ph === undefined || m.ph === '' ? null : Number(m.ph);
    return {
      id: typeof m.id === 'string' && m.id.trim() ? m.id.trim() : `lab-m-${idx + 1}`,
      matrix,
      ecMsCm: ecMsCm !== null && Number.isFinite(ecMsCm) ? ecMsCm : null,
      ph: ph !== null && Number.isFinite(ph) ? ph : null,
      calibrated: Boolean(m.calibrated),
      measuredAtIso: typeof m.measuredAtIso === 'string' ? m.measuredAtIso : obs.iso,
      provenance:
        typeof m.provenance === 'string' && VALID_DATA_ORIGINS.has(m.provenance)
          ? (m.provenance as DataOrigin)
          : 'measured',
      notes: typeof m.notes === 'string' ? m.notes.slice(0, 300) : undefined,
    } as const;
  });

  const snapshot: NutritionCheckupSnapshot = {
    specimenId,
    dataOrigin,
    observedAtIso: obs.iso,
    supply: {
      lastFedState:
        supplyRaw.lastFedState === 'known' || supplyRaw.lastFedState === 'never_fed'
          ? supplyRaw.lastFedState
          : 'unknown',
      lastFedAtIso,
      fertilizerType:
        supplyRaw.fertilizerType === 'liquid' ||
        supplyRaw.fertilizerType === 'slow_release' ||
        supplyRaw.fertilizerType === 'pre_fertilized_mix' ||
        supplyRaw.fertilizerType === 'none'
          ? supplyRaw.fertilizerType
          : 'unknown',
      activeStarterOrControlledRelease:
        supplyRaw.activeStarterOrControlledRelease === 'yes' ||
        supplyRaw.activeStarterOrControlledRelease === 'no'
          ? supplyRaw.activeStarterOrControlledRelease
          : 'unknown',
      repottedRecently:
        supplyRaw.repottedRecently === 'yes' || supplyRaw.repottedRecently === 'no'
          ? supplyRaw.repottedRecently
          : 'unknown',
      repottedAtIso,
      productLabel: {
        verifiedIndoorAppropriate: Boolean(productLabelRaw.verifiedIndoorAppropriate),
        labelRef:
          typeof productLabelRaw.labelRef === 'string' && productLabelRaw.labelRef.trim()
            ? productLabelRaw.labelRef.trim().slice(0, 160)
            : null,
        recommendedIntervalDays: intervalDays.value,
      },
    },
    access: {
      drainageState:
        accessRaw.drainageState === 'open_drainage' || accessRaw.drainageState === 'no_drainage'
          ? accessRaw.drainageState
          : 'unknown',
      moistureTrend:
        accessRaw.moistureTrend === 'standing_water' ||
        accessRaw.moistureTrend === 'repeatedly_wet' ||
        accessRaw.moistureTrend === 'normal_drydown' ||
        accessRaw.moistureTrend === 'very_dry'
          ? accessRaw.moistureTrend
          : 'unknown',
      rootHistory:
        accessRaw.rootHistory === 'healthy_observed' ||
        accessRaw.rootHistory === 'odor_or_soft_roots' ||
        accessRaw.rootHistory === 'potbound_observed'
          ? accessRaw.rootHistory
          : 'uninspected',
      saltCrustOnSurface:
        accessRaw.saltCrustOnSurface === 'yes' || accessRaw.saltCrustOnSurface === 'no'
          ? accessRaw.saltCrustOnSurface
          : 'unknown',
      leafTipBurn:
        accessRaw.leafTipBurn === 'yes' || accessRaw.leafTipBurn === 'no'
          ? accessRaw.leafTipBurn
          : 'unknown',
      lightLevel:
        accessRaw.lightLevel === 'bright_indirect' ||
        accessRaw.lightLevel === 'moderate' ||
        accessRaw.lightLevel === 'low_dim'
          ? accessRaw.lightLevel
          : 'unknown',
      substrateAgeCategory:
        accessRaw.substrateAgeCategory === 'fresh_mix' ||
        accessRaw.substrateAgeCategory === 'mature_mix' ||
        accessRaw.substrateAgeCategory === 'compacted_or_degraded'
          ? accessRaw.substrateAgeCategory
          : 'unknown',
      potVolumeL: potVol.value,
      rootDepthCm: rootDepth.value,
      labMeasurements,
    },
    demand: {
      speciesId:
        typeof demandRaw.speciesId === 'string' && demandRaw.speciesId.trim()
          ? demandRaw.speciesId.trim()
          : 'unknown-species',
      speciesConfirmed: Boolean(demandRaw.speciesConfirmed),
      growthStage:
        demandRaw.growthStage === 'active_new_growth' ||
        demandRaw.growthStage === 'steady_no_new_growth' ||
        demandRaw.growthStage === 'dormant_or_low_season'
          ? demandRaw.growthStage
          : 'unknown',
      foliarSymptoms: Array.isArray(demandRaw.foliarSymptoms)
        ? (demandRaw.foliarSymptoms.filter((s) => typeof s === 'string') as NutritionCheckupSnapshot['demand']['foliarSymptoms'])
        : ['unknown'],
      photoOnlyYellowing: Boolean(demandRaw.photoOnlyYellowing),
    },
    notes: typeof obj.notes === 'string' ? obj.notes.slice(0, 1000) : undefined,
  };

  return { ok: true, data: snapshot };
}

export async function createNutritionCheckupAndDecision(params: {
  plantInstanceId: string;
  actorUid: string;
  snapshotPayload: unknown;
  idempotencyKey?: string;
  evaluatedAtIso?: string;
  policyVersion?: string;
}): Promise<
  NutritionServiceResult<{
    deduplicated: boolean;
    receiptId: string;
    checkup: typeof nutritionCheckups.$inferSelect;
    decision: typeof nutritionDecisions.$inferSelect;
  }>
> {
  const access = await assertSpecimenAccess(params.plantInstanceId, params.actorUid, 'write');
  if (!access.ok) return access;

  const trimmedKey = params.idempotencyKey?.trim() || null;
  if (trimmedKey) {
    const [existing] = await db
      .select()
      .from(nutritionCheckups)
      .where(
        and(
          eq(nutritionCheckups.ownerUid, params.actorUid),
          eq(nutritionCheckups.idempotencyKey, trimmedKey)
        )
      )
      .limit(1);

    if (existing) {
      const [existingDecision] = await db
        .select()
        .from(nutritionDecisions)
        .where(eq(nutritionDecisions.checkupId, existing.id))
        .orderBy(desc(nutritionDecisions.createdAt))
        .limit(1);

      if (existingDecision) {
        return {
          ok: true,
          data: {
            deduplicated: true,
            receiptId: existing.id,
            checkup: existing,
            decision: existingDecision,
          },
        };
      }
    }
  }

  const validated = validateNutritionSnapshotPayload(params.snapshotPayload, params.plantInstanceId);
  if (!validated.ok) return validated;

  const policyVersion = (params.policyVersion ?? NUTRITION_POLICY_VERSION) as SupportedNutritionPolicyVersion;
  if (!SUPPORTED_NUTRITION_POLICY_VERSIONS.includes(policyVersion)) {
    return {
      ok: false,
      status: 400,
      code: 'UNSUPPORTED_POLICY_VERSION',
      error: `Unsupported policy version "${params.policyVersion}".`,
    };
  }

  const evalParsed = parseIsoTimestamp(
    params.evaluatedAtIso ?? validated.data.observedAtIso,
    'evaluatedAtIso'
  );
  if (!evalParsed.ok) {
    return { ok: false, status: 400, code: 'INVALID_EVALUATED_AT', error: evalParsed.error };
  }

  // Compute monotonic revision number for this specimen (append-only, never overwrites old checkups)
  const existingCheckups = await db
    .select({ revisionNumber: nutritionCheckups.revisionNumber })
    .from(nutritionCheckups)
    .where(eq(nutritionCheckups.plantInstanceId, params.plantInstanceId))
    .orderBy(desc(nutritionCheckups.revisionNumber))
    .limit(1);

  const nextRevision = (existingCheckups[0]?.revisionNumber ?? 0) + 1;
  const snapshotSha256 = sha256Text(stableCanonicalJson(validated.data));

  // Server-authoritative deterministic evaluation (never trusts client-supplied decision)
  const decisionOutput: NutritionDecision = evaluateNutritionCheckup(
    validated.data,
    evalParsed.iso,
    policyVersion
  );

  const checkupId = makeId('nchk');
  const decisionId = makeId('ndec');

  const [checkupRow] = await db
    .insert(nutritionCheckups)
    .values({
      id: checkupId,
      plantInstanceId: params.plantInstanceId,
      ownerUid: params.actorUid,
      speciesId: validated.data.demand.speciesId,
      revisionNumber: nextRevision,
      idempotencyKey: trimmedKey,
      dataOrigin: validated.data.dataOrigin,
      observedAt: new Date(validated.data.observedAtIso),
      snapshotJson: validated.data,
      snapshotSha256,
    })
    .returning();

  const [decisionRow] = await db
    .insert(nutritionDecisions)
    .values({
      id: decisionId,
      checkupId,
      checkupRevision: nextRevision,
      checkupSha256: snapshotSha256,
      policyVersion,
      evaluatedAt: evalParsed.date,
      action: decisionOutput.action,
      reasonCodesJson: [...decisionOutput.reasonCodes],
      decisionJson: decisionOutput,
      isReplay: false,
    })
    .returning();

  return {
    ok: true,
    data: {
      deduplicated: false,
      receiptId: checkupRow.id,
      checkup: checkupRow,
      decision: decisionRow,
    },
  };
}

export async function replayPersistedNutritionCheckup(params: {
  checkupId: string;
  actorUid: string;
  policyVersion?: string;
  evaluatedAtIso?: string;
}): Promise<
  NutritionServiceResult<{
    checkup: typeof nutritionCheckups.$inferSelect;
    previousDecision: typeof nutritionDecisions.$inferSelect | null;
    replayedDecision: typeof nutritionDecisions.$inferSelect;
    changed: boolean;
  }>
> {
  const [checkup] = await db
    .select()
    .from(nutritionCheckups)
    .where(eq(nutritionCheckups.id, params.checkupId))
    .limit(1);

  if (!checkup) {
    return { ok: false, status: 404, code: 'CHECKUP_NOT_FOUND', error: 'Nutrition checkup not found.' };
  }

  const access = await assertSpecimenAccess(checkup.plantInstanceId, params.actorUid, 'read');
  if (!access.ok) return access;

  const policyVersion = (params.policyVersion ?? NUTRITION_POLICY_VERSION) as SupportedNutritionPolicyVersion;
  if (!SUPPORTED_NUTRITION_POLICY_VERSIONS.includes(policyVersion)) {
    return {
      ok: false,
      status: 400,
      code: 'UNSUPPORTED_POLICY_VERSION',
      error: `Unsupported policy version "${params.policyVersion}".`,
    };
  }

  const [previousDecision] = await db
    .select()
    .from(nutritionDecisions)
    .where(eq(nutritionDecisions.checkupId, checkup.id))
    .orderBy(desc(nutritionDecisions.createdAt))
    .limit(1);

  const evalIso = params.evaluatedAtIso ?? previousDecision?.evaluatedAt.toISOString() ?? checkup.observedAt.toISOString();
  const evalParsed = parseIsoTimestamp(evalIso, 'evaluatedAtIso');
  if (!evalParsed.ok) {
    return { ok: false, status: 400, code: 'INVALID_EVALUATED_AT', error: evalParsed.error };
  }

  const snapshot = checkup.snapshotJson as NutritionCheckupSnapshot;
  const replayedOutput = evaluateNutritionCheckup(snapshot, evalParsed.iso, policyVersion);

  // Append-only: never overwrite prior decisions
  const [replayedRow] = await db
    .insert(nutritionDecisions)
    .values({
      id: makeId('ndec'),
      checkupId: checkup.id,
      checkupRevision: checkup.revisionNumber,
      checkupSha256: checkup.snapshotSha256,
      policyVersion,
      evaluatedAt: evalParsed.date,
      action: replayedOutput.action,
      reasonCodesJson: [...replayedOutput.reasonCodes],
      decisionJson: replayedOutput,
      isReplay: true,
    })
    .returning();

  return {
    ok: true,
    data: {
      checkup,
      previousDecision: previousDecision ?? null,
      replayedDecision: replayedRow,
      changed: previousDecision ? previousDecision.action !== replayedRow.action : false,
    },
  };
}

export async function createNutritionInterventionRecord(params: {
  checkupId: string;
  decisionId?: string | null;
  actorUid: string;
  idempotencyKey?: string;
  actionTaken: string;
  performedAtIso: string;
  productLabelRef?: string | null;
  concentrateMl?: unknown;
  mixedVolumeMl?: unknown;
  appliedSolutionMl?: unknown;
  runoffMl?: unknown;
  otherChanges?: string;
}): Promise<
  NutritionServiceResult<{
    deduplicated: boolean;
    receiptId: string;
    intervention: typeof nutritionInterventions.$inferSelect;
  }>
> {
  const [checkup] = await db
    .select()
    .from(nutritionCheckups)
    .where(eq(nutritionCheckups.id, params.checkupId))
    .limit(1);

  if (!checkup) {
    return { ok: false, status: 404, code: 'CHECKUP_NOT_FOUND', error: 'Nutrition checkup not found.' };
  }

  const access = await assertSpecimenAccess(checkup.plantInstanceId, params.actorUid, 'write');
  if (!access.ok) return access;

  const trimmedKey = params.idempotencyKey?.trim() || null;
  if (trimmedKey) {
    const [existing] = await db
      .select()
      .from(nutritionInterventions)
      .where(
        and(
          eq(nutritionInterventions.ownerUid, params.actorUid),
          eq(nutritionInterventions.idempotencyKey, trimmedKey)
        )
      )
      .limit(1);

    if (existing) {
      return {
        ok: true,
        data: { deduplicated: true, receiptId: existing.id, intervention: existing },
      };
    }
  }

  if (!VALID_ACTIONS_TAKEN.has(params.actionTaken)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_ACTION_TAKEN',
      error: 'actionTaken must be one of: did_nothing, adjusted_conditions, fed, unknown.',
    };
  }

  const performed = parseIsoTimestamp(params.performedAtIso, 'performedAtIso');
  if (!performed.ok) {
    return { ok: false, status: 400, code: 'INVALID_PERFORMED_AT', error: performed.error };
  }
  if (performed.date.getTime() < checkup.observedAt.getTime()) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_DATE_ORDER',
      error: 'performedAtIso cannot be earlier than the checkup observedAt timestamp.',
    };
  }

  const concentrate = parseFiniteOptionalNumber(params.concentrateMl, 'concentrateMl', 0, 5000);
  if (!concentrate.ok) return { ok: false, status: 400, code: 'INVALID_UNIT_RANGE', error: concentrate.error };
  const mixed = parseFiniteOptionalNumber(params.mixedVolumeMl, 'mixedVolumeMl', 0, 50_000);
  if (!mixed.ok) return { ok: false, status: 400, code: 'INVALID_UNIT_RANGE', error: mixed.error };
  const applied = parseFiniteOptionalNumber(params.appliedSolutionMl, 'appliedSolutionMl', 0, 50_000);
  if (!applied.ok) return { ok: false, status: 400, code: 'INVALID_UNIT_RANGE', error: applied.error };
  const runoff = parseFiniteOptionalNumber(params.runoffMl, 'runoffMl', 0, 50_000);
  if (!runoff.ok) return { ok: false, status: 400, code: 'INVALID_UNIT_RANGE', error: runoff.error };

  if (
    applied.value !== null &&
    runoff.value !== null &&
    runoff.value > applied.value * 1.1 + 5
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_VOLUME_BALANCE',
      error: 'runoffMl cannot exceed appliedSolutionMl.',
    };
  }

  const [row] = await db
    .insert(nutritionInterventions)
    .values({
      id: makeId('nint'),
      checkupId: checkup.id,
      decisionId: params.decisionId ?? null,
      plantInstanceId: checkup.plantInstanceId,
      ownerUid: params.actorUid,
      idempotencyKey: trimmedKey,
      actionTaken: params.actionTaken,
      performedAt: performed.date,
      productLabelRef: params.productLabelRef ? params.productLabelRef.trim().slice(0, 160) : null,
      concentrateMl: concentrate.value,
      mixedVolumeMl: mixed.value,
      appliedSolutionMl: applied.value,
      runoffMl: runoff.value,
      otherChanges: (params.otherChanges ?? '').slice(0, 600),
      dataOrigin: checkup.dataOrigin,
    })
    .returning();

  return {
    ok: true,
    data: { deduplicated: false, receiptId: row.id, intervention: row },
  };
}

export async function createNutritionFollowupRecord(params: {
  checkupId: string;
  interventionId?: string | null;
  experimentId?: string | null;
  actorUid: string;
  idempotencyKey?: string;
  observedAtIso: string;
  unobserved?: boolean;
  newGrowthChange?: string;
  tipBurnOrDecline?: string;
  comparablePhotoRef?: string | null;
  notes?: string;
}): Promise<
  NutritionServiceResult<{
    deduplicated: boolean;
    receiptId: string;
    followup: typeof nutritionFollowups.$inferSelect;
  }>
> {
  const [checkup] = await db
    .select()
    .from(nutritionCheckups)
    .where(eq(nutritionCheckups.id, params.checkupId))
    .limit(1);

  if (!checkup) {
    return { ok: false, status: 404, code: 'CHECKUP_NOT_FOUND', error: 'Nutrition checkup not found.' };
  }

  const access = await assertSpecimenAccess(checkup.plantInstanceId, params.actorUid, 'write');
  if (!access.ok) return access;

  const trimmedKey = params.idempotencyKey?.trim() || null;
  if (trimmedKey) {
    const [existing] = await db
      .select()
      .from(nutritionFollowups)
      .where(
        and(
          eq(nutritionFollowups.ownerUid, params.actorUid),
          eq(nutritionFollowups.idempotencyKey, trimmedKey)
        )
      )
      .limit(1);

    if (existing) {
      return {
        ok: true,
        data: { deduplicated: true, receiptId: existing.id, followup: existing },
      };
    }
  }

  const obs = parseIsoTimestamp(params.observedAtIso, 'observedAtIso');
  if (!obs.ok) {
    return { ok: false, status: 400, code: 'INVALID_OBSERVED_AT', error: obs.error };
  }
  if (obs.date.getTime() < checkup.observedAt.getTime()) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_DATE_ORDER',
      error: 'Follow-up observedAtIso cannot be earlier than the checkup timestamp.',
    };
  }

  if (params.interventionId) {
    const [inter] = await db
      .select()
      .from(nutritionInterventions)
      .where(eq(nutritionInterventions.id, params.interventionId))
      .limit(1);
    if (!inter || inter.checkupId !== checkup.id) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_INTERVENTION_LINK',
        error: 'Linked intervention does not belong to this checkup.',
      };
    }
    if (obs.date.getTime() < inter.performedAt.getTime()) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_DATE_ORDER',
        error: 'Follow-up observedAtIso cannot be earlier than the linked intervention.',
      };
    }
  }

  if (params.experimentId) {
    const [exp] = await db
      .select({ id: scientificExperiments.id })
      .from(scientificExperiments)
      .where(eq(scientificExperiments.id, params.experimentId))
      .limit(1);
    if (!exp) {
      return {
        ok: false,
        status: 400,
        code: 'EXPERIMENT_NOT_FOUND',
        error: 'Referenced scientific experiment does not exist.',
      };
    }
  }

  const unobserved = Boolean(params.unobserved);
  const newGrowthChange = unobserved
    ? 'unknown'
    : VALID_GROWTH_CHANGES.has(params.newGrowthChange ?? 'unknown')
      ? (params.newGrowthChange ?? 'unknown')
      : 'unknown';
  const tipBurnOrDecline = unobserved
    ? 'unknown'
    : VALID_TIP_BURN.has(params.tipBurnOrDecline ?? 'unknown')
      ? (params.tipBurnOrDecline ?? 'unknown')
      : 'unknown';

  const [row] = await db
    .insert(nutritionFollowups)
    .values({
      id: makeId('nfup'),
      checkupId: checkup.id,
      interventionId: params.interventionId ?? null,
      plantInstanceId: checkup.plantInstanceId,
      experimentId: params.experimentId ?? null,
      ownerUid: params.actorUid,
      idempotencyKey: trimmedKey,
      observedAt: obs.date,
      unobserved,
      newGrowthChange,
      tipBurnOrDecline,
      comparablePhotoRef: params.comparablePhotoRef
        ? params.comparablePhotoRef.trim().slice(0, 200)
        : null,
      notes: (params.notes ?? '').slice(0, 1000),
      dataOrigin: checkup.dataOrigin,
    })
    .returning();

  return {
    ok: true,
    data: { deduplicated: false, receiptId: row.id, followup: row },
  };
}

export async function listSpecimenNutritionCases(params: {
  plantInstanceId: string;
  actorUid: string;
}) {
  const access = await assertSpecimenAccess(params.plantInstanceId, params.actorUid, 'read');
  if (!access.ok) return access;

  const [checkups, interventions, followups] = await Promise.all([
    db
      .select()
      .from(nutritionCheckups)
      .where(eq(nutritionCheckups.plantInstanceId, params.plantInstanceId))
      .orderBy(desc(nutritionCheckups.observedAt)),
    db
      .select()
      .from(nutritionInterventions)
      .where(eq(nutritionInterventions.plantInstanceId, params.plantInstanceId))
      .orderBy(desc(nutritionInterventions.performedAt)),
    db
      .select()
      .from(nutritionFollowups)
      .where(eq(nutritionFollowups.plantInstanceId, params.plantInstanceId))
      .orderBy(desc(nutritionFollowups.observedAt)),
  ]);

  const checkupIds = checkups.map((c) => c.id);
  const allDecisions: Array<typeof nutritionDecisions.$inferSelect> = [];
  for (const cid of checkupIds) {
    const decs = await db
      .select()
      .from(nutritionDecisions)
      .where(eq(nutritionDecisions.checkupId, cid))
      .orderBy(desc(nutritionDecisions.createdAt));
    allDecisions.push(...decs);
  }

  return {
    ok: true as const,
    data: {
      specimen: access.specimen,
      checkups,
      decisions: allDecisions,
      interventions,
      followups,
    },
  };
}

export async function exportActorNutritionReviewCases(params: {
  actorUid: string;
  plantInstanceId?: string;
}): Promise<NutritionServiceResult<NutritionReviewCaseExport[]>> {
  const actorRole = await getActorRole(params.actorUid);
  const isReviewerOrLead = actorRole === 'reviewer' || actorRole === 'lead';

  let checkups: Array<typeof nutritionCheckups.$inferSelect>;
  if (params.plantInstanceId) {
    const access = await assertSpecimenAccess(params.plantInstanceId, params.actorUid, 'read');
    if (!access.ok) return access;
    checkups = await db
      .select()
      .from(nutritionCheckups)
      .where(eq(nutritionCheckups.plantInstanceId, params.plantInstanceId))
      .orderBy(desc(nutritionCheckups.observedAt))
      .limit(200);
  } else if (isReviewerOrLead) {
    checkups = await db
      .select()
      .from(nutritionCheckups)
      .orderBy(desc(nutritionCheckups.observedAt))
      .limit(200);
  } else {
    checkups = await db
      .select()
      .from(nutritionCheckups)
      .where(eq(nutritionCheckups.ownerUid, params.actorUid))
      .orderBy(desc(nutritionCheckups.observedAt))
      .limit(200);
  }

  const exportsList: NutritionReviewCaseExport[] = [];
  for (const chk of checkups) {
    const [latestDecision] = await db
      .select()
      .from(nutritionDecisions)
      .where(eq(nutritionDecisions.checkupId, chk.id))
      .orderBy(desc(nutritionDecisions.createdAt))
      .limit(1);
    if (!latestDecision) continue;

    const [inters, fups] = await Promise.all([
      db
        .select()
        .from(nutritionInterventions)
        .where(eq(nutritionInterventions.checkupId, chk.id))
        .orderBy(desc(nutritionInterventions.performedAt)),
      db
        .select()
        .from(nutritionFollowups)
        .where(eq(nutritionFollowups.checkupId, chk.id))
        .orderBy(desc(nutritionFollowups.observedAt)),
    ]);

    exportsList.push(
      exportNutritionReviewCase({
        caseId: chk.id,
        specimenId: chk.plantInstanceId,
        ownerGroupSeed: chk.ownerUid,
        snapshot: chk.snapshotJson as NutritionCheckupSnapshot,
        decision: latestDecision.decisionJson as NutritionDecision,
        interventions: inters.map((i) => ({
          id: i.id,
          actionTaken: i.actionTaken as 'did_nothing' | 'adjusted_conditions' | 'fed' | 'unknown',
          performedAtIso: i.performedAt.toISOString(),
          productLabelRef: i.productLabelRef,
          concentrateMl: i.concentrateMl,
          mixedVolumeMl: i.mixedVolumeMl,
          appliedSolutionMl: i.appliedSolutionMl,
          runoffMl: i.runoffMl,
          otherChanges: i.otherChanges,
        })),
        followups: fups.map((f) => ({
          id: f.id,
          observedAtIso: f.observedAt.toISOString(),
          unobserved: f.unobserved,
          newGrowthChange: f.newGrowthChange as 'improved' | 'unchanged' | 'declined' | 'unknown',
          tipBurnOrDecline: f.tipBurnOrDecline as 'none' | 'mild' | 'worsened' | 'unknown',
          hasComparablePhotoRef: Boolean(f.comparablePhotoRef),
        })),
      })
    );
  }

  return { ok: true, data: exportsList };
}
