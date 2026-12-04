import { desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  mlExperiments,
  nutritionCheckups,
  nutritionFollowups,
  nutritionInterventions,
  plantInstances,
} from './schema.ts';
import {
  extractNutritionNetworkArtifact,
  isSha256Hex,
  normalizeNutritionRunStatus,
  NUTRITION_RISK_FEATURE_SCHEMA_VERSION,
  NUTRITION_RISK_LABEL_SCHEMA_VERSION,
  NUTRITION_RISK_MIN_HOLDOUT_ADVERSE_GROUPS,
  NUTRITION_RISK_MIN_HOLDOUT_GROUPS,
  NUTRITION_RISK_OBSERVATION_WINDOW_DAYS,
  NUTRITION_RISK_RESEARCH_DOMAIN,
  NUTRITION_RISK_TASK_TYPE,
  type NutritionRiskLabSummary,
  type NutritionRunStatus,
} from '../engine/nutritionRiskContract.ts';

export type NutritionRiskRepoResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; code: string; error: string };

const ALLOWED_BACKBONES = new Set([
  'TabularMLP_32_16',
  'LogisticRegressionBaseline',
  'BaseRateReference',
]);

const ALLOWED_WORKER_REPORT_STATUSES = new Set<NutritionRunStatus>([
  'queued',
  'running',
  'failed',
  'evaluated',
  'blocked',
]);

const FORBIDDEN_PII_KEYS = new Set([
  'ownerUid',
  'owner_uid',
  'email',
  'userEmail',
  'user_email',
  'householdName',
  'household_name',
  'householdAddress',
  'imageDataUrl',
  'image_data_url',
  'privatePhotoUrl',
  'private_photo_url',
  'privateStoragePath',
  'private_storage_path',
]);

function stripForbiddenKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripForbiddenKeys(item));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_PII_KEYS.has(key)) continue;
      out[key] = stripForbiddenKeys(val);
    }
    return out;
  }
  return value;
}

function isSyntheticInstanceCode(code: string | null | undefined): boolean {
  const c = String(code ?? '').trim().toLowerCase();
  return c.startsWith('fx-') || c.startsWith('fixture-') || c.startsWith('synth-');
}

function classifyFollowupOutcome(row: {
  unobserved: boolean;
  newGrowthChange: string;
  tipBurnOrDecline: string;
}): 'adverse' | 'non_adverse' | 'unknown' {
  if (row.unobserved) return 'unknown';
  if (row.tipBurnOrDecline === 'yes') return 'adverse';
  if (row.tipBurnOrDecline === 'no' && row.newGrowthChange !== 'unknown') {
    return 'non_adverse';
  }
  return 'unknown';
}

/**
 * Computes the real, privacy-safe Nutrition Risk Research readiness summary directly from Cloud SQL.
 * Zero household PII, emails, owner UIDs, or private image paths are returned.
 */
export async function getNutritionRiskLabSummary(opts?: {
  workerUrlOverride?: string | null;
  workerReportTokenConfigured?: boolean;
}): Promise<NutritionRiskLabSummary> {
  const workerConfigured = Boolean(
    (opts?.workerUrlOverride !== undefined ? opts.workerUrlOverride : process.env.PETEY_TRAINING_WORKER_URL)?.trim()
  );
  const workerReportAuthConfigured =
    opts?.workerReportTokenConfigured !== undefined
      ? opts.workerReportTokenConfigured
      : Boolean(process.env.PETEY_WORKER_REPORT_TOKEN?.trim());

  const [checkups, interventions, followups, plants, nutritionRuns] = await Promise.all([
    db.select().from(nutritionCheckups),
    db.select().from(nutritionInterventions),
    db.select().from(nutritionFollowups),
    db.select({ id: plantInstances.id, instanceCode: plantInstances.instanceCode }).from(plantInstances),
    db
      .select()
      .from(mlExperiments)
      .where(eq(mlExperiments.researchDomain, NUTRITION_RISK_RESEARCH_DOMAIN))
      .orderBy(desc(mlExperiments.createdAt))
      .limit(25),
  ]);

  const plantCodeById = new Map(plants.map((p) => [p.id, p.instanceCode]));
  const checkupById = new Map(checkups.map((c) => [c.id, c]));

  const fedInterventions = interventions.filter((i) => {
    if (i.actionTaken !== 'fed') return false;
    const checkup = checkupById.get(i.checkupId);
    if (!checkup) return false;
    const code = plantCodeById.get(checkup.plantInstanceId);
    return !isSyntheticInstanceCode(code);
  });

  const followupsByCheckup = new Map<string, typeof followups>();
  for (const f of followups) {
    const arr = followupsByCheckup.get(f.checkupId) ?? [];
    arr.push(f);
    followupsByCheckup.set(f.checkupId, arr);
  }

  let eligibleReviewedOutcomes = 0;
  let unknownOrUnobservedOutcomes = 0;
  let adverseOutcomeCount = 0;
  let nonAdverseOutcomeCount = 0;
  const distinctGroups = new Set<string>();

  for (const iv of fedInterventions) {
    const checkup = checkupById.get(iv.checkupId);
    if (!checkup) continue;
    const candidates = (followupsByCheckup.get(iv.checkupId) ?? []).filter(
      (f) => !f.interventionId || f.interventionId === iv.id
    );
    if (candidates.length === 0) {
      unknownOrUnobservedOutcomes += 1;
      continue;
    }
    const fedMs = new Date(iv.performedAt).getTime();
    let matchedEligible: 'adverse' | 'non_adverse' | null = null;
    for (const f of candidates) {
      const obsMs = new Date(f.observedAt).getTime();
      const deltaDays = (obsMs - fedMs) / (1000 * 60 * 60 * 24);
      if (
        !Number.isFinite(deltaDays) ||
        deltaDays < NUTRITION_RISK_OBSERVATION_WINDOW_DAYS.min ||
        deltaDays > NUTRITION_RISK_OBSERVATION_WINDOW_DAYS.max
      ) {
        continue;
      }
      const cls = classifyFollowupOutcome(f);
      if (cls !== 'unknown') {
        matchedEligible = cls;
        break;
      }
    }
    if (!matchedEligible) {
      unknownOrUnobservedOutcomes += 1;
      continue;
    }
    eligibleReviewedOutcomes += 1;
    distinctGroups.add(checkup.plantInstanceId);
    if (matchedEligible === 'adverse') {
      adverseOutcomeCount += 1;
    } else {
      nonAdverseOutcomeCount += 1;
    }
  }

  const latestRow = nutritionRuns[0] ?? null;
  let latestRun: NutritionRiskLabSummary['latestRun'] = null;
  if (latestRow) {
    const artifact = extractNutritionNetworkArtifact({
      id: latestRow.id,
      runName: latestRow.runName,
      taskType: latestRow.taskType,
      backbone: latestRow.backbone,
      researchDomain: latestRow.researchDomain,
      datasetReleaseId: latestRow.datasetReleaseId,
      schemaVersion: latestRow.schemaVersion,
      labelSchemaVersion: latestRow.labelSchemaVersion,
      preprocessingHash: latestRow.preprocessingHash,
      modelArtifactHash: latestRow.modelArtifactHash,
      evaluationReportId: latestRow.evaluationReportId,
      status: latestRow.status,
      metricsJson: (latestRow.metricsJson as Record<string, unknown> | null) ?? null,
      modelCardJson: (latestRow.modelCardJson as Record<string, unknown> | null) ?? null,
    });
    latestRun = {
      id: latestRow.id,
      runName: latestRow.runName,
      status: artifact.status,
      backbone: latestRow.backbone,
      datasetReleaseId: latestRow.datasetReleaseId ?? null,
      evaluationReportId: latestRow.evaluationReportId ?? null,
      preprocessingHash: latestRow.preprocessingHash ?? null,
      modelArtifactHash: latestRow.modelArtifactHash ?? null,
      comparisonVerdict: artifact.comparisonVerdict,
      createdAt: latestRow.createdAt.toISOString(),
    };
  }

  const minTotalGroups = NUTRITION_RISK_MIN_HOLDOUT_GROUPS + 2;
  const readinessStatus: NutritionRiskLabSummary['readinessStatus'] =
    eligibleReviewedOutcomes === 0
      ? 'awaiting_reviewed_outcomes'
      : distinctGroups.size < minTotalGroups || adverseOutcomeCount < NUTRITION_RISK_MIN_HOLDOUT_ADVERSE_GROUPS
        ? 'insufficient_group_support'
        : 'ready_for_worker';

  const readinessLabel =
    readinessStatus === 'awaiting_reviewed_outcomes'
      ? 'Awaiting reviewed outcomes'
      : readinessStatus === 'insufficient_group_support'
        ? 'Not enough evidence (group support below threshold)'
        : workerConfigured
          ? 'Eligible outcomes ready for worker run'
          : 'Eligible outcomes ready · worker unavailable';

  return {
    contractVersion: 'petey-nutrition-risk-lab-1.0',
    featureSchemaVersion: NUTRITION_RISK_FEATURE_SCHEMA_VERSION,
    labelSchemaVersion: NUTRITION_RISK_LABEL_SCHEMA_VERSION,
    targetDefinition:
      'Reviewer-defined adverse follow-up (14–42d) after a documented feeding intervention. Exploratory risk estimate only — not causal, not a feeding recommendation, not a diagnosis, and not a dose.',
    observationWindowDays: { ...NUTRITION_RISK_OBSERVATION_WINDOW_DAYS },
    readinessStatus,
    readinessLabel,
    totalCheckups: checkups.length,
    documentedFeedingInterventions: fedInterventions.length,
    eligibleReviewedOutcomes,
    unknownOrUnobservedOutcomes,
    distinctSpecimenGroups: distinctGroups.size,
    adverseOutcomeCount,
    nonAdverseOutcomeCount,
    workerConfigured,
    workerReportAuthConfigured,
    syntheticBlockedNote:
      'Synthetic plumbing fixtures and soilNutrientModel.ts simulation percentages are hard-blocked from Nutrition Risk training and evaluation.',
    latestRun,
    runsCount: nutritionRuns.length,
  };
}

/**
 * Registers a Nutrition Risk Research run with honest server-derived status.
 * Never fabricates metrics, hashes, or training completion from the browser.
 */
export async function registerNutritionRiskRun(input: {
  runName: string;
  backbone: string;
  datasetReleaseId?: string | null;
  createdByUid: string;
  workerUrlOverride?: string | null;
}): Promise<NutritionRiskRepoResult<typeof mlExperiments.$inferSelect>> {
  const cleanName = input.runName.trim().slice(0, 120);
  if (!cleanName) {
    return { ok: false, status: 400, code: 'INVALID_RUN_NAME', error: 'runName is required.' };
  }
  const backbone = ALLOWED_BACKBONES.has(input.backbone) ? input.backbone : 'TabularMLP_32_16';
  const summary = await getNutritionRiskLabSummary({ workerUrlOverride: input.workerUrlOverride });

  let status: NutritionRunStatus;
  let failureReason: string | null = null;
  if (summary.eligibleReviewedOutcomes === 0) {
    status = 'waiting_for_data';
    failureReason =
      'Awaiting reviewed real feeding outcomes (14–42d follow-up with valid provenance). Missing outcomes are never filled with "no harm".';
  } else if (!summary.workerConfigured) {
    status = 'worker_unavailable';
    failureReason = 'No external training worker is configured (PETEY_TRAINING_WORKER_URL unset).';
  } else if (summary.readinessStatus === 'insufficient_group_support') {
    status = 'blocked';
    failureReason = `Insufficient independent specimen groups (${summary.distinctSpecimenGroups}) or adverse outcomes (${summary.adverseOutcomeCount}) for leak-free grouped splits.`;
  } else {
    status = 'queued';
  }

  const architecture =
    backbone === 'TabularMLP_32_16'
      ? {
          modelKind: 'tabular_mlp',
          inputDim: null,
          hiddenLayers: [
            { name: 'Dense_1', width: 32, activation: 'ReLU' },
            { name: 'Dense_2', width: 16, activation: 'ReLU' },
          ],
          outputActivation: '1 logit → Platt sigmoid (val-fitted)',
          parameterCount: null,
        }
      : backbone === 'LogisticRegressionBaseline'
        ? {
            modelKind: 'logistic_regression',
            inputDim: null,
            hiddenLayers: [],
            outputActivation: '1 logit → Platt sigmoid (val-fitted)',
            parameterCount: null,
          }
        : {
            modelKind: 'base_rate',
            inputDim: 0,
            hiddenLayers: [],
            outputActivation: 'Empirical training prevalence',
            parameterCount: 1,
          };

  const id = `nr-run-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const [row] = await db
    .insert(mlExperiments)
    .values({
      id,
      runName: cleanName,
      researchDomain: NUTRITION_RISK_RESEARCH_DOMAIN,
      taskType: NUTRITION_RISK_TASK_TYPE,
      backbone,
      datasetReleaseId: input.datasetReleaseId ?? null,
      schemaVersion: NUTRITION_RISK_FEATURE_SCHEMA_VERSION,
      labelSchemaVersion: NUTRITION_RISK_LABEL_SCHEMA_VERSION,
      preprocessingHash: null,
      modelArtifactHash: null,
      evaluationReportId: null,
      workerStatus: status,
      status,
      leakageAuditPassed: false,
      hyperparamsJson: {
        researchDomain: NUTRITION_RISK_RESEARCH_DOMAIN,
        observationWindowDays: NUTRITION_RISK_OBSERVATION_WINDOW_DAYS,
        eligibleOutcomesAtRegistration: summary.eligibleReviewedOutcomes,
        distinctGroupsAtRegistration: summary.distinctSpecimenGroups,
      },
      metricsJson: failureReason ? { failureReason } : {},
      modelCardJson: {
        researchDomain: NUTRITION_RISK_RESEARCH_DOMAIN,
        schemaVersion: NUTRITION_RISK_FEATURE_SCHEMA_VERSION,
        labelSchemaVersion: NUTRITION_RISK_LABEL_SCHEMA_VERSION,
        architecture,
        failureReason,
        scopeBoundary:
          'Exploratory Lab risk estimate for adverse follow-up after documented feeding. Not causal, not a feeding instruction, not a deficiency diagnosis, and not a dose.',
      },
      onnxExportReady: false,
      createdByUid: input.createdByUid,
    })
    .returning();

  return { ok: true, data: row };
}

/**
 * Trusted-worker-only update path for run status, SHA-256 artifact hashes, calibration, and locked holdout reports.
 * Never exposed to browser clients; protected by timing-safe Bearer token verification in server.ts.
 */
export async function recordTrustedWorkerRunReport(
  runId: string,
  payload: Record<string, unknown>
): Promise<NutritionRiskRepoResult<typeof mlExperiments.$inferSelect>> {
  const cleanRunId = runId.trim();
  if (!cleanRunId) {
    return { ok: false, status: 400, code: 'INVALID_RUN_ID', error: 'runId is required.' };
  }

  const [existing] = await db
    .select()
    .from(mlExperiments)
    .where(eq(mlExperiments.id, cleanRunId))
    .limit(1);

  if (!existing) {
    return { ok: false, status: 404, code: 'RUN_NOT_FOUND', error: `Run ${cleanRunId} not found.` };
  }

  const rawStatus = String(payload.status ?? '').trim().toLowerCase();
  if (!ALLOWED_WORKER_REPORT_STATUSES.has(rawStatus as NutritionRunStatus)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_WORKER_STATUS',
      error: `Invalid worker status "${rawStatus}". Allowed: queued, running, failed, evaluated, blocked.`,
    };
  }
  const nextStatus = rawStatus as NutritionRunStatus;

  const datasetReleaseId =
    typeof payload.datasetReleaseId === 'string' && payload.datasetReleaseId.trim()
      ? payload.datasetReleaseId.trim()
      : existing.datasetReleaseId;
  const schemaVersion =
    typeof payload.schemaVersion === 'string' && payload.schemaVersion.trim()
      ? payload.schemaVersion.trim().slice(0, 80)
      : existing.schemaVersion ?? NUTRITION_RISK_FEATURE_SCHEMA_VERSION;
  const labelSchemaVersion =
    typeof payload.labelSchemaVersion === 'string' && payload.labelSchemaVersion.trim()
      ? payload.labelSchemaVersion.trim().slice(0, 80)
      : existing.labelSchemaVersion ?? NUTRITION_RISK_LABEL_SCHEMA_VERSION;

  let preprocessingHash: string | null = existing.preprocessingHash ?? null;
  let modelArtifactHash: string | null = existing.modelArtifactHash ?? null;
  let evaluationReportId: string | null = existing.evaluationReportId ?? null;
  let leakageAuditPassed = existing.leakageAuditPassed;

  const existingCard = (existing.modelCardJson as Record<string, unknown> | null) ?? {};
  let nextMetrics: Record<string, unknown> = {};
  let nextModelCard: Record<string, unknown> = {
    ...existingCard,
    schemaVersion,
    labelSchemaVersion,
  };

  if (nextStatus === 'evaluated') {
    if (
      !isSha256Hex(payload.preprocessingHash) ||
      !isSha256Hex(payload.modelArtifactHash) ||
      typeof payload.evaluationReportId !== 'string' ||
      !payload.evaluationReportId.trim()
    ) {
      return {
        ok: false,
        status: 400,
        code: 'MISSING_VERIFIED_ARTIFACT_PROVENANCE',
        error:
          'Evaluated worker reports MUST include 64-char SHA-256 preprocessingHash, 64-char SHA-256 modelArtifactHash, and evaluationReportId.',
      };
    }
    if (payload.isSynthetic === true || payload.dataOrigin === 'synthetic') {
      return {
        ok: false,
        status: 400,
        code: 'SYNTHETIC_RESULTS_BLOCKED',
        error: 'Synthetic plumbing runs cannot be reported as evaluated Nutrition Risk research results.',
      };
    }

    preprocessingHash = payload.preprocessingHash.trim().toLowerCase();
    modelArtifactHash = payload.modelArtifactHash.trim().toLowerCase();
    evaluationReportId = payload.evaluationReportId.trim().slice(0, 120);
    leakageAuditPassed = payload.leakageAuditPassed === true;

    const sanitizedMetrics =
      payload.metrics && typeof payload.metrics === 'object'
        ? (stripForbiddenKeys(payload.metrics) as Record<string, unknown>)
        : {};
    const sanitizedCard =
      payload.modelCard && typeof payload.modelCard === 'object'
        ? (stripForbiddenKeys(payload.modelCard) as Record<string, unknown>)
        : {};

    nextMetrics = {
      ...sanitizedMetrics,
      evaluationReportId,
      reportedAtIso: new Date().toISOString(),
    };
    nextModelCard = {
      ...nextModelCard,
      ...sanitizedCard,
      preprocessingHash,
      modelArtifactHash,
      evaluationReportId,
      failureReason: null,
    };
  } else if (nextStatus === 'failed' || nextStatus === 'blocked') {
    const failureReason =
      typeof payload.failureReason === 'string' && payload.failureReason.trim()
        ? payload.failureReason.trim().slice(0, 500)
        : nextStatus === 'failed'
          ? 'Worker reported execution failure.'
          : 'Worker marked run blocked.';
    preprocessingHash = null;
    modelArtifactHash = null;
    evaluationReportId = null;
    leakageAuditPassed = false;
    nextMetrics = { failureReason, reportedAtIso: new Date().toISOString() };
    nextModelCard = {
      ...nextModelCard,
      preprocessingHash: null,
      modelArtifactHash: null,
      evaluationReportId: null,
      calibration: null,
      verifiedCaseTrace: null,
      failureReason,
    };
  } else {
    // queued or running
    nextMetrics = {
      workerStateUpdatedAtIso: new Date().toISOString(),
    };
  }

  const [updated] = await db
    .update(mlExperiments)
    .set({
      datasetReleaseId,
      schemaVersion,
      labelSchemaVersion,
      preprocessingHash,
      modelArtifactHash,
      evaluationReportId,
      workerStatus: normalizeNutritionRunStatus(nextStatus),
      status: normalizeNutritionRunStatus(nextStatus),
      leakageAuditPassed,
      metricsJson: nextMetrics,
      modelCardJson: nextModelCard,
    })
    .where(eq(mlExperiments.id, cleanRunId))
    .returning();

  return { ok: true, data: updated };
}
