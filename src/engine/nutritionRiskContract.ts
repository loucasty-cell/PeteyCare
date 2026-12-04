/**
 * Nutrition Risk Research — Shared TypeScript Contract, Artifact Parser & Workflow DAG Engine
 *
 * Strictly exploratory Lab research contract:
 *  - Estimates risk of a reviewer-defined adverse follow-up after documented feeding.
 *  - Does NOT establish causality, tell users whether to feed, diagnose a deficiency, or output a dose.
 *  - Never mixed with Lens vision datasets, species classification runs, or PeteyPlant production rules.
 */

export const NUTRITION_RISK_TASK_TYPE = 'nutrition_adverse_followup_risk' as const;
export const NUTRITION_RISK_RESEARCH_DOMAIN = 'nutrition_risk' as const;
export const NUTRITION_RISK_FEATURE_SCHEMA_VERSION = 'nutrition-risk-features-1.0.0' as const;
export const NUTRITION_RISK_LABEL_SCHEMA_VERSION = 'nutrition-risk-adverse-followup-1.0.0' as const;
export const NUTRITION_RISK_MIN_HOLDOUT_GROUPS = 6;
export const NUTRITION_RISK_MIN_HOLDOUT_ADVERSE_GROUPS = 2;
export const NUTRITION_RISK_OBSERVATION_WINDOW_DAYS = { min: 14, max: 42 } as const;

export const NUTRITION_RUN_STATUSES = [
  'waiting_for_data',
  'worker_unavailable',
  'queued',
  'running',
  'failed',
  'evaluated',
  'blocked',
] as const;

export type NutritionRunStatus = (typeof NUTRITION_RUN_STATUSES)[number];

export type NutritionInferenceStatus =
  | 'evaluated'
  | 'insufficient_evidence'
  | 'out_of_supported_scope'
  | 'artifact_unavailable';

export type NutritionComparisonVerdict =
  | 'keep_baseline'
  | 'not_enough_evidence'
  | 'candidate_supported'
  | 'unavailable';

export type ProvenanceClass =
  | 'measured'
  | 'observed'
  | 'literature_supported'
  | 'inferred'
  | 'predicted'
  | 'synthetic'
  | 'unknown';

export interface NutritionFeatureGroupSpec {
  id: string;
  label: string;
  fields: string[];
  unitNote: string;
  provenanceRequired: string;
  unknownHandling: string;
}

export const NUTRITION_RISK_FEATURE_GROUPS: readonly NutritionFeatureGroupSpec[] = [
  {
    id: 'specimen_context',
    label: 'Specimen & Species Group',
    fields: ['species_group', 'pot_volume_l', 'substrate_age_months'],
    unitNote: 'Volume strictly in L; substrate age in months',
    provenanceRequired: 'observed | measured',
    unknownHandling: 'Explicit =unknown category + is_missing flags',
  },
  {
    id: 'environment_growth',
    label: 'Light, Growth & Moisture',
    fields: ['light_tier', 'growth_state', 'moisture_drainage_state', 'root_health_history'],
    unitNote: 'Decision-time categorical observations only',
    provenanceRequired: 'observed',
    unknownHandling: 'Dedicated =unknown bucket (never imputed to healthy)',
  },
  {
    id: 'salt_and_foliage',
    label: 'Baseline Salt Crust & Tip Burn',
    fields: ['salt_crust_present', 'baseline_tip_burn'],
    unitNote: 'Pre-feed baseline only (post-feed decline forbidden)',
    provenanceRequired: 'observed',
    unknownHandling: 'Dedicated =unknown bucket',
  },
  {
    id: 'feeding_history',
    label: 'Prior Feeding & Product Context',
    fields: ['recent_feeding_history', 'product_type'],
    unitNote: 'Decision-time documented history (no dose recommendation)',
    provenanceRequired: 'observed',
    unknownHandling: 'Dedicated =unknown bucket',
  },
  {
    id: 'paired_ec',
    label: 'Calibrated Paired EC Delta',
    fields: ['paired_ec_delta_ms_cm'],
    unitNote: 'Strictly mS/cm, calibrated probe, paired inflow/runoff matrix',
    provenanceRequired: 'measured',
    unknownHandling: 'is_missing=1 when absent, uncalibrated, or mismatched matrix',
  },
] as const;

export interface NutritionHiddenLayerSpec {
  name: string;
  width: number;
  activation: string;
}

export interface NutritionVerifiedTraceLayer {
  layerName: string;
  width: number;
  activation: string;
  values: number[];
}

export interface NutritionVerifiedCaseTrace {
  caseRef: string;
  inferenceStatus: NutritionInferenceStatus;
  featureValues: Array<{
    field: string;
    displayValue: string;
    isUnknown: boolean;
    provenance: ProvenanceClass;
  }>;
  hiddenLayers: NutritionVerifiedTraceLayer[];
  rawLogit: number | null;
  calibratedProbability: number | null;
  calibrationNote: string;
  nonExplanationDisclaimer: string;
}

export interface NutritionHoldoutMetrics {
  nSamples: number;
  nGroups: number;
  nAdverse: number;
  nAdverseGroups: number;
  brierScore: number | null;
  ece: number | null;
  auroc: number | null;
  prAuc: number | null;
}

export interface NutritionNetworkArtifactView {
  runId: string;
  runName: string;
  backbone: string;
  status: NutritionRunStatus;
  statusLabel: string;
  isNutritionRisk: boolean;
  isFailedOrUnavailable: boolean;
  hasEvaluatedOutput: boolean;
  datasetReleaseId: string | null;
  schemaVersion: string | null;
  labelSchemaVersion: string | null;
  preprocessingHash: string | null;
  modelArtifactHash: string | null;
  evaluationReportId: string | null;
  architecture: {
    modelKind: 'tabular_mlp' | 'logistic_regression' | 'base_rate' | 'unavailable';
    inputDim: number | null;
    hiddenLayers: NutritionHiddenLayerSpec[];
    outputActivation: string;
    parameterCount: number | null;
  };
  calibration: {
    method: string | null;
    fittedOn: string | null;
    slope: number | null;
    intercept: number | null;
    valBrierBefore: number | null;
    valBrierAfter: number | null;
  } | null;
  holdoutMetrics: NutritionHoldoutMetrics | null;
  baselineMetrics: NutritionHoldoutMetrics | null;
  baseRateMetrics: NutritionHoldoutMetrics | null;
  rulesReviewScorecard: {
    flaggedCount: number;
    flaggedAdverseCount: number;
    unflaggedCount: number;
    unflaggedAdverseCount: number;
    note: string;
  } | null;
  comparisonVerdict: NutritionComparisonVerdict;
  comparisonReason: string;
  outputSummary: {
    inferenceStatus: NutritionInferenceStatus;
    calibratedMeanRisk: number | null;
    displayBadge: string;
    limitations: string[];
  };
  verifiedTrace: NutritionVerifiedCaseTrace | null;
  failureReason: string | null;
}

export interface NutritionRiskLabSummary {
  contractVersion: string;
  featureSchemaVersion: string;
  labelSchemaVersion: string;
  targetDefinition: string;
  observationWindowDays: { min: number; max: number };
  readinessStatus: 'awaiting_reviewed_outcomes' | 'insufficient_group_support' | 'ready_for_worker';
  readinessLabel: string;
  totalCheckups: number;
  documentedFeedingInterventions: number;
  eligibleReviewedOutcomes: number;
  unknownOrUnobservedOutcomes: number;
  distinctSpecimenGroups: number;
  adverseOutcomeCount: number;
  nonAdverseOutcomeCount: number;
  workerConfigured: boolean;
  workerReportAuthConfigured: boolean;
  syntheticBlockedNote: string;
  latestRun: {
    id: string;
    runName: string;
    status: NutritionRunStatus;
    backbone: string;
    datasetReleaseId: string | null;
    evaluationReportId: string | null;
    preprocessingHash: string | null;
    modelArtifactHash: string | null;
    comparisonVerdict: NutritionComparisonVerdict;
    createdAt: string;
  } | null;
  runsCount: number;
}

export type NutritionResearchNodeId =
  | 'reviewed-followups'
  | 'eligibility-splits'
  | 'train-val'
  | 'baseline-mlp'
  | 'calibration'
  | 'locked-test'
  | 'evaluate'
  | 'reviewer-decision';

export type NutritionNodeStatus =
  | 'done'
  | 'active'
  | 'blocked'
  | 'not-started'
  | 'keep-baseline'
  | 'not-enough-evidence';

export type NutritionActionTarget =
  | 'care-trials-nutrition'
  | 'model-runs-network'
  | 'review-queue'
  | 'experiments';

export interface NutritionResearchNode {
  id: NutritionResearchNodeId;
  code: string;
  title: string;
  shortMetric: string;
  lane: 'main' | 'dev-branch' | 'holdout-branch' | 'join';
  status: NutritionNodeStatus;
  statusLabel: string;
  inputs: string[];
  outputArtifact: string;
  blocker: string | null;
  nextActionLabel: string;
  nextActionTarget: NutritionActionTarget;
  detailNote: string;
}

export interface NutritionResearchEdge {
  from: NutritionResearchNodeId;
  to: NutritionResearchNodeId;
  kind: 'main' | 'dev' | 'holdout' | 'join';
  active: boolean;
}

export interface NutritionResearchWorkflowModel {
  branchTitle: string;
  readinessLabel: string;
  overallBlocker: string | null;
  comparisonVerdict: NutritionComparisonVerdict;
  verdictBadge: string;
  nodes: NutritionResearchNode[];
  edges: NutritionResearchEdge[];
  joinReady: boolean;
  hasDevArtifact: boolean;
  hasLockedHoldoutReport: boolean;
}

export function normalizeNutritionRunStatus(raw: string | null | undefined): NutritionRunStatus {
  const s = String(raw ?? '').trim().toLowerCase();
  if ((NUTRITION_RUN_STATUSES as readonly string[]).includes(s)) {
    return s as NutritionRunStatus;
  }
  if (s === 'worker_not_configured') return 'worker_unavailable';
  if (s === 'blocked_no_gold_data') return 'waiting_for_data';
  if (s === 'completed') return 'evaluated';
  return 'blocked';
}

export function formatNutritionStatusLabel(status: NutritionRunStatus): string {
  switch (status) {
    case 'waiting_for_data':
      return 'Awaiting reviewed outcomes';
    case 'worker_unavailable':
      return 'Worker unavailable';
    case 'queued':
      return 'Queued for worker';
    case 'running':
      return 'Running on worker';
    case 'failed':
      return 'Run failed';
    case 'evaluated':
      return 'Evaluated (Lab research)';
    case 'blocked':
      return 'Blocked';
  }
}

export function isSha256Hex(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value.trim());
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val) ? (val as Record<string, unknown>) : null;
}

function asFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return null;
}

function parseHoldoutMetrics(raw: unknown): NutritionHoldoutMetrics | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const nSamples = asFiniteNumber(rec.nSamples ?? rec.n_samples);
  const nGroups = asFiniteNumber(rec.nGroups ?? rec.n_groups);
  const nAdverse = asFiniteNumber(rec.nAdverse ?? rec.n_adverse);
  const nAdverseGroups = asFiniteNumber(rec.nAdverseGroups ?? rec.n_adverse_groups);
  if (nSamples === null || nGroups === null) return null;
  return {
    nSamples,
    nGroups,
    nAdverse: nAdverse ?? 0,
    nAdverseGroups: nAdverseGroups ?? 0,
    brierScore: asFiniteNumber(rec.brierScore ?? rec.brier_score),
    ece: asFiniteNumber(rec.ece),
    auroc: asFiniteNumber(rec.auroc),
    prAuc: asFiniteNumber(rec.prAuc ?? rec.pr_auc),
  };
}

function parseVerifiedTrace(raw: unknown): NutritionVerifiedCaseTrace | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const caseRef = typeof rec.caseRef === 'string' ? rec.caseRef : typeof rec.case_ref === 'string' ? rec.case_ref : null;
  const hiddenRaw = Array.isArray(rec.hiddenLayers)
    ? rec.hiddenLayers
    : Array.isArray(rec.hidden_layers)
      ? rec.hidden_layers
      : null;
  const featuresRaw = Array.isArray(rec.featureValues)
    ? rec.featureValues
    : Array.isArray(rec.feature_values)
      ? rec.feature_values
      : [];
  if (!caseRef || !hiddenRaw) return null;

  const hiddenLayers: NutritionVerifiedTraceLayer[] = [];
  for (const item of hiddenRaw) {
    const lr = asRecord(item);
    if (!lr || !Array.isArray(lr.values)) continue;
    const values = lr.values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    hiddenLayers.push({
      layerName: String(lr.layerName ?? lr.layer_name ?? 'hidden'),
      width: asFiniteNumber(lr.width) ?? values.length,
      activation: String(lr.activation ?? 'relu'),
      values,
    });
  }
  if (hiddenLayers.length === 0) return null;

  const featureValues = featuresRaw
    .map((f) => {
      const fr = asRecord(f);
      if (!fr) return null;
      return {
        field: String(fr.field ?? 'unknown_field'),
        displayValue: String(fr.displayValue ?? fr.display_value ?? 'unknown'),
        isUnknown: Boolean(fr.isUnknown ?? fr.is_unknown),
        provenance: (typeof fr.provenance === 'string' ? fr.provenance : 'unknown') as ProvenanceClass,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const rawStatus = String(rec.inferenceStatus ?? rec.inference_status ?? 'evaluated');
  const inferenceStatus: NutritionInferenceStatus =
    rawStatus === 'evaluated' ||
    rawStatus === 'insufficient_evidence' ||
    rawStatus === 'out_of_supported_scope' ||
    rawStatus === 'artifact_unavailable'
      ? rawStatus
      : 'artifact_unavailable';

  return {
    caseRef,
    inferenceStatus,
    featureValues,
    hiddenLayers,
    rawLogit: asFiniteNumber(rec.rawLogit ?? rec.raw_logit),
    calibratedProbability: asFiniteNumber(rec.calibratedProbability ?? rec.calibrated_probability),
    calibrationNote: String(
      rec.calibrationNote ??
        rec.calibration_note ??
        'Platt sigmoid calibration fitted strictly on development validation logits.'
    ),
    nonExplanationDisclaimer:
      'Hidden activations are not explanations and are not nutrient measurements.',
  };
}

export interface RunArtifactSource {
  id: string;
  runName: string;
  taskType: string;
  backbone: string;
  researchDomain?: string | null;
  datasetReleaseId?: string | null;
  schemaVersion?: string | null;
  labelSchemaVersion?: string | null;
  preprocessingHash?: string | null;
  modelArtifactHash?: string | null;
  evaluationReportId?: string | null;
  status: string;
  metricsJson?: Record<string, unknown> | null;
  modelCardJson?: Record<string, unknown> | null;
}

/**
 * Pure parser turning a persisted ML run row into an honest Network Inspector view.
 * Never fabricates weights, activations, scores, or calibration numbers on failed/waiting runs.
 */
export function extractNutritionNetworkArtifact(run: RunArtifactSource): NutritionNetworkArtifactView {
  const status = normalizeNutritionRunStatus(run.status);
  const isNutritionRisk =
    run.researchDomain === NUTRITION_RISK_RESEARCH_DOMAIN ||
    run.taskType === NUTRITION_RISK_TASK_TYPE;

  const card = asRecord(run.modelCardJson) ?? {};
  const metrics = asRecord(run.metricsJson) ?? {};

  const isFailedOrUnavailable = status !== 'evaluated';
  const evaluationReportId =
    run.evaluationReportId ??
    (typeof card.evaluationReportId === 'string' ? card.evaluationReportId : null);
  const preprocessingHash =
    run.preprocessingHash ??
    (typeof card.preprocessingHash === 'string' ? card.preprocessingHash : null);
  const modelArtifactHash =
    run.modelArtifactHash ??
    (typeof card.modelArtifactHash === 'string' ? card.modelArtifactHash : null);

  const hasVerifiedHashes = isSha256Hex(preprocessingHash) && isSha256Hex(modelArtifactHash) && Boolean(evaluationReportId);
  const hasEvaluatedOutput = status === 'evaluated' && hasVerifiedHashes;

  const archRec = asRecord(card.architecture);
  const hiddenRaw = Array.isArray(archRec?.hiddenLayers)
    ? archRec.hiddenLayers
    : Array.isArray(archRec?.hidden_layers)
      ? archRec.hidden_layers
      : [];

  const hiddenLayers: NutritionHiddenLayerSpec[] = hiddenRaw
    .map((layer, idx) => {
      const lr = asRecord(layer);
      if (!lr) return null;
      const width = asFiniteNumber(lr.width);
      if (width === null || width <= 0) return null;
      return {
        name: String(lr.name ?? `Dense_${idx + 1}`),
        width,
        activation: String(lr.activation ?? 'ReLU'),
      };
    })
    .filter((l): l is NutritionHiddenLayerSpec => l !== null);

  const rawModelKind = String(archRec?.modelKind ?? archRec?.model_kind ?? '');
  const modelKind: NutritionNetworkArtifactView['architecture']['modelKind'] =
    rawModelKind === 'tabular_mlp' || rawModelKind === 'logistic_regression' || rawModelKind === 'base_rate'
      ? rawModelKind
      : hiddenLayers.length > 0
        ? 'tabular_mlp'
        : 'unavailable';

  const holdoutMetrics = hasEvaluatedOutput ? parseHoldoutMetrics(metrics.holdout ?? metrics.mlpHoldout) : null;
  const baselineMetrics = hasEvaluatedOutput
    ? parseHoldoutMetrics(metrics.logisticBaselineHoldout ?? metrics.baselineHoldout)
    : null;
  const baseRateMetrics = hasEvaluatedOutput
    ? parseHoldoutMetrics(metrics.baseRateHoldout)
    : null;

  const calRec = hasEvaluatedOutput ? asRecord(card.calibration ?? metrics.calibration) : null;
  const calibration = calRec
    ? {
        method: typeof calRec.method === 'string' ? calRec.method : 'platt_sigmoid',
        fittedOn: typeof calRec.fittedOn === 'string' ? calRec.fittedOn : 'development_validation_logits',
        slope: asFiniteNumber(calRec.slope),
        intercept: asFiniteNumber(calRec.intercept),
        valBrierBefore: asFiniteNumber(calRec.valBrierBefore ?? calRec.val_brier_before),
        valBrierAfter: asFiniteNumber(calRec.valBrierAfter ?? calRec.val_brier_after),
      }
    : null;

  const rulesRec = hasEvaluatedOutput ? asRecord(metrics.rulesReviewScorecard ?? card.rulesReviewScorecard) : null;
  const rulesReviewScorecard = rulesRec
    ? {
        flaggedCount: asFiniteNumber(rulesRec.flaggedCount) ?? 0,
        flaggedAdverseCount: asFiniteNumber(rulesRec.flaggedAdverseCount) ?? 0,
        unflaggedCount: asFiniteNumber(rulesRec.unflaggedCount) ?? 0,
        unflaggedAdverseCount: asFiniteNumber(rulesRec.unflaggedAdverseCount) ?? 0,
        note: String(
          rulesRec.note ??
            'Non-probabilistic deterministic rules review-flag scorecard (reported separately from calibrated probabilities).'
        ),
      }
    : null;

  let comparisonVerdict: NutritionComparisonVerdict = 'unavailable';
  let comparisonReason = 'No locked holdout evaluation artifact has been reported by a trusted worker.';

  if (hasEvaluatedOutput && holdoutMetrics) {
    const rawVerdict = String(metrics.comparisonVerdict ?? card.comparisonVerdict ?? '');
    if (
      holdoutMetrics.nGroups < NUTRITION_RISK_MIN_HOLDOUT_GROUPS ||
      holdoutMetrics.nAdverseGroups < NUTRITION_RISK_MIN_HOLDOUT_ADVERSE_GROUPS ||
      rawVerdict === 'not_enough_evidence'
    ) {
      comparisonVerdict = 'not_enough_evidence';
      comparisonReason = `Holdout has ${holdoutMetrics.nGroups} independent groups (${holdoutMetrics.nAdverseGroups} adverse); minimum ${NUTRITION_RISK_MIN_HOLDOUT_GROUPS} groups and ${NUTRITION_RISK_MIN_HOLDOUT_ADVERSE_GROUPS} adverse groups required before comparing models.`;
    } else if (rawVerdict === 'keep_baseline') {
      comparisonVerdict = 'keep_baseline';
      comparisonReason = String(
        metrics.comparisonReason ??
          'Tabular MLP did not improve locked holdout Brier score and calibration over the logistic regression baseline — keep baseline.'
      );
    } else if (
      baselineMetrics &&
      holdoutMetrics.brierScore !== null &&
      baselineMetrics.brierScore !== null &&
      holdoutMetrics.brierScore >= baselineMetrics.brierScore
    ) {
      comparisonVerdict = 'keep_baseline';
      comparisonReason = `MLP locked holdout Brier (${holdoutMetrics.brierScore.toFixed(3)}) did not improve over logistic baseline (${baselineMetrics.brierScore.toFixed(3)}) — keep baseline.`;
    } else if (rawVerdict === 'candidate_supported') {
      comparisonVerdict = 'candidate_supported';
      comparisonReason = String(
        metrics.comparisonReason ??
          'MLP improved locked holdout Brier and calibration over the logistic baseline with sufficient group support; awaiting human reviewer decision.'
      );
    } else {
      comparisonVerdict = 'keep_baseline';
      comparisonReason = 'No verified holdout gain over logistic regression baseline recorded; default to keeping baseline.';
    }
  }

  const failureReason =
    status === 'failed'
      ? String(card.failureReason ?? metrics.failureReason ?? 'Worker reported a run failure; no model artifact or score is available.')
      : status === 'waiting_for_data'
        ? 'Awaiting reviewed real feeding outcomes with 14–42 day follow-up and valid provenance.'
        : status === 'worker_unavailable'
          ? 'No external training worker is configured (PETEY_TRAINING_WORKER_URL unset).'
          : status === 'blocked'
            ? String(card.failureReason ?? 'Run is blocked by data provenance, leakage, or schema policy.')
            : null;

  const verifiedTrace = hasEvaluatedOutput ? parseVerifiedTrace(card.verifiedCaseTrace ?? metrics.verifiedCaseTrace) : null;

  const rawInfStatus = String(
    metrics.inferenceStatus ?? card.inferenceStatus ?? (hasEvaluatedOutput ? 'evaluated' : 'artifact_unavailable')
  );
  const inferenceStatus: NutritionInferenceStatus = hasEvaluatedOutput
    ? rawInfStatus === 'evaluated' ||
      rawInfStatus === 'insufficient_evidence' ||
      rawInfStatus === 'out_of_supported_scope'
      ? rawInfStatus
      : 'evaluated'
    : 'artifact_unavailable';

  const calibratedMeanRisk =
    hasEvaluatedOutput && inferenceStatus === 'evaluated'
      ? asFiniteNumber(metrics.calibratedMeanRisk ?? holdoutMetrics?.brierScore !== null ? metrics.calibratedMeanRisk : null)
      : null;

  const limitations = [
    'Exploratory Lab risk estimate only — does not establish that feeding caused the follow-up outcome.',
    'Does not tell a user whether to feed, diagnose a nutrient deficiency, or recommend an NPK dose.',
    'Deterministic nutrition rules remain authoritative; PeteyPlant is never edited automatically.',
  ];

  return {
    runId: run.id,
    runName: run.runName,
    backbone: run.backbone,
    status,
    statusLabel: formatNutritionStatusLabel(status),
    isNutritionRisk,
    isFailedOrUnavailable,
    hasEvaluatedOutput,
    datasetReleaseId: run.datasetReleaseId ?? null,
    schemaVersion: run.schemaVersion ?? (typeof card.schemaVersion === 'string' ? card.schemaVersion : null),
    labelSchemaVersion: run.labelSchemaVersion ?? (typeof card.labelSchemaVersion === 'string' ? card.labelSchemaVersion : null),
    preprocessingHash,
    modelArtifactHash,
    evaluationReportId,
    architecture: {
      modelKind,
      inputDim: asFiniteNumber(archRec?.inputDim ?? archRec?.input_dim),
      hiddenLayers,
      outputActivation: String(archRec?.outputActivation ?? archRec?.output_activation ?? '1 logit → Platt sigmoid'),
      parameterCount: asFiniteNumber(archRec?.parameterCount ?? archRec?.parameter_count),
    },
    calibration,
    holdoutMetrics,
    baselineMetrics,
    baseRateMetrics,
    rulesReviewScorecard,
    comparisonVerdict,
    comparisonReason,
    outputSummary: {
      inferenceStatus,
      calibratedMeanRisk,
      displayBadge: hasEvaluatedOutput
        ? inferenceStatus === 'evaluated'
          ? 'Calibrated holdout report available'
          : inferenceStatus === 'insufficient_evidence'
            ? 'Abstained: insufficient evidence'
            : 'Abstained: out of supported scope'
        : formatNutritionStatusLabel(status),
      limitations,
    },
    verifiedTrace,
    failureReason,
  };
}

/**
 * Derives the Nutrition Research split/join workflow graph strictly from real Lab summary + latest Nutrition Risk run.
 * True join rule: `evaluate` CANNOT complete without BOTH a calibrated development artifact AND a locked test holdout report.
 */
export function deriveNutritionResearchWorkflow(input: {
  summary: NutritionRiskLabSummary | null;
  latestRunArtifact: NutritionNetworkArtifactView | null;
}): NutritionResearchWorkflowModel {
  const summary = input.summary;
  const run = input.latestRunArtifact;

  const eligible = summary?.eligibleReviewedOutcomes ?? 0;
  const unknownCount = summary?.unknownOrUnobservedOutcomes ?? 0;
  const distinctGroups = summary?.distinctSpecimenGroups ?? 0;
  const adverseCount = summary?.adverseOutcomeCount ?? 0;
  const workerConfigured = Boolean(summary?.workerConfigured);

  const hasEligibleData = eligible > 0;
  const hasMinimumSplitGroups = distinctGroups >= NUTRITION_RISK_MIN_HOLDOUT_GROUPS + 2 && adverseCount >= NUTRITION_RISK_MIN_HOLDOUT_ADVERSE_GROUPS;

  const hasDevArtifact = Boolean(
    run &&
      run.status === 'evaluated' &&
      isSha256Hex(run.preprocessingHash) &&
      isSha256Hex(run.modelArtifactHash) &&
      run.calibration !== null
  );

  const hasLockedHoldoutReport = Boolean(
    run &&
      run.status === 'evaluated' &&
      Boolean(run.evaluationReportId) &&
      run.holdoutMetrics !== null &&
      run.baselineMetrics !== null
  );

  const joinReady = hasDevArtifact && hasLockedHoldoutReport;
  const verdict: NutritionComparisonVerdict = joinReady && run ? run.comparisonVerdict : 'unavailable';

  const verdictBadge =
    !hasEligibleData
      ? 'Awaiting reviewed outcomes'
      : verdict === 'keep_baseline'
        ? 'Keep baseline'
        : verdict === 'not_enough_evidence'
          ? 'Not enough evidence'
          : verdict === 'candidate_supported'
            ? 'Candidate ready for human review'
            : !joinReady
              ? 'Evaluation join blocked'
              : 'Awaiting review';

  const nodes: NutritionResearchNode[] = [
    {
      id: 'reviewed-followups',
      code: 'NR-01',
      title: 'Reviewed follow-ups',
      shortMetric: hasEligibleData ? `${eligible} eligible · ${distinctGroups} groups` : 'Awaiting reviewed outcomes',
      lane: 'main',
      status: hasEligibleData ? 'done' : 'blocked',
      statusLabel: hasEligibleData ? 'Verified' : 'Blocked',
      inputs: ['Documented feeding interventions (actionTaken = fed)', '14–42 day follow-up observations', 'Observed / measured provenance'],
      outputArtifact: hasEligibleData ? `${eligible} reviewed feeding follow-up cases` : '0 eligible real outcomes',
      blocker: hasEligibleData
        ? null
        : `Awaiting reviewed outcomes (${summary?.documentedFeedingInterventions ?? 0} documented feedings, ${unknownCount} unknown/unobserved). Missing outcomes are never filled with "no harm".`,
      nextActionLabel: 'Open Care Trials → Nutrition',
      nextActionTarget: 'care-trials-nutrition',
      detailNote: 'Only real, non-synthetic specimens with documented feeding and reviewer-defined adverse/non-adverse 14–42d follow-up enter this research pipeline.',
    },
    {
      id: 'eligibility-splits',
      code: 'NR-02',
      title: 'Eligibility + group splits',
      shortMetric: hasMinimumSplitGroups ? `${distinctGroups} groups · 0 overlap` : `${distinctGroups} groups (need ≥${NUTRITION_RISK_MIN_HOLDOUT_GROUPS + 2})`,
      lane: 'main',
      status: !hasEligibleData ? 'not-started' : hasMinimumSplitGroups ? 'done' : 'blocked',
      statusLabel: !hasEligibleData ? 'Waiting' : hasMinimumSplitGroups ? 'Grouped' : 'Blocked',
      inputs: ['Reviewed follow-ups', 'Connected-component grouping by (household_id, plant_instance_id)', 'Decision-time predictor allowlist'],
      outputArtifact: hasMinimumSplitGroups
        ? `Pinned group splits (${NUTRITION_RISK_FEATURE_SCHEMA_VERSION})`
        : 'Pending sufficient independent specimen groups',
      blocker: !hasEligibleData
        ? 'Waiting for reviewed feeding follow-ups.'
        : hasMinimumSplitGroups
          ? null
          : `Not enough independent groups (${distinctGroups}) or adverse outcomes (${adverseCount}) to build zero-overlap train/val/locked-test splits.`,
      nextActionLabel: 'Open Care Trials → Nutrition',
      nextActionTarget: 'care-trials-nutrition',
      detailNote: 'Rejects post-feed readings, follow-up columns, IDs, simulator percentages, and uncalibrated or mismatched EC matrices.',
    },
    {
      id: 'train-val',
      code: 'NR-03A',
      title: 'Train / validation',
      shortMetric: hasDevArtifact ? 'Fit on train only' : workerConfigured ? 'Awaiting run' : 'Worker unavailable',
      lane: 'dev-branch',
      status: !hasMinimumSplitGroups ? 'not-started' : hasDevArtifact ? 'done' : run?.status === 'running' ? 'active' : 'blocked',
      statusLabel: !hasMinimumSplitGroups ? 'Waiting' : hasDevArtifact ? 'Fitted' : run?.status === 'failed' ? 'Failed' : 'Blocked',
      inputs: ['Development train split', 'Development validation split', 'Locked test strictly excluded'],
      outputArtifact: run?.preprocessingHash ? `Preprocessor sha256:${run.preprocessingHash.slice(0, 12)}…` : 'No preprocessing hash recorded',
      blocker: !hasMinimumSplitGroups
        ? 'Blocked until eligibility & group splits pass.'
        : hasDevArtifact
          ? null
          : !workerConfigured
            ? 'External training worker is not configured (PETEY_TRAINING_WORKER_URL unset).'
            : run?.failureReason ?? 'No trusted worker run has reported fitted preprocessing.',
      nextActionLabel: 'Open Model Runs → Network',
      nextActionTarget: 'model-runs-network',
      detailNote: 'Encoders, scalers, and missingness statistics are fitted strictly on training rows.',
    },
    {
      id: 'baseline-mlp',
      code: 'NR-04A',
      title: 'Baseline + neural net',
      shortMetric: hasDevArtifact
        ? `LogReg + MLP (${run?.architecture.hiddenLayers.map((l) => l.width).join('→') || 'linear'})`
        : 'Base-rate · LogReg · MLP(32→16)',
      lane: 'dev-branch',
      status: !hasMinimumSplitGroups ? 'not-started' : hasDevArtifact ? 'done' : run?.status === 'failed' ? 'blocked' : 'not-started',
      statusLabel: !hasMinimumSplitGroups ? 'Waiting' : hasDevArtifact ? 'Trained' : run?.status === 'failed' ? 'Failed' : 'Waiting',
      inputs: ['Train/validation preprocessor', 'Logistic regression baseline', 'Base-rate reference', 'Tabular MLP Dense(32)→ReLU→Dense(16)→ReLU→1'],
      outputArtifact: run?.modelArtifactHash ? `Model artifact sha256:${run.modelArtifactHash.slice(0, 12)}…` : 'No model artifact hash',
      blocker: !hasMinimumSplitGroups
        ? 'Waiting for development splits.'
        : hasDevArtifact
          ? null
          : run?.failureReason ?? 'No trusted worker has reported a trained candidate + baseline artifact.',
      nextActionLabel: 'Open Model Runs → Network',
      nextActionTarget: 'model-runs-network',
      detailNote: 'Browser never trains or writes its own success state. Only trusted workers report completed artifacts.',
    },
    {
      id: 'calibration',
      code: 'NR-05A',
      title: 'Calibration',
      shortMetric:
        run?.calibration && run.calibration.valBrierAfter !== null
          ? `Platt · Val Brier ${run.calibration.valBrierAfter.toFixed(3)}`
          : 'Platt on val logits',
      lane: 'dev-branch',
      status: !hasDevArtifact ? 'not-started' : 'done',
      statusLabel: hasDevArtifact ? 'Calibrated' : 'Waiting',
      inputs: ['Development validation logits', 'Platt sigmoid calibrator'],
      outputArtifact: run?.calibration
        ? `Platt (a=${run.calibration.slope?.toFixed(2) ?? '?'}, b=${run.calibration.intercept?.toFixed(2) ?? '?'})`
        : 'No calibration parameters',
      blocker: hasDevArtifact ? null : 'Requires trained development artifact before fitting validation-only calibration.',
      nextActionLabel: 'Open Model Runs → Network',
      nextActionTarget: 'model-runs-network',
      detailNote: 'Calibration is fitted strictly on development validation logits and reported separately from discrimination.',
    },
    {
      id: 'locked-test',
      code: 'NR-03B',
      title: 'Locked test',
      shortMetric: hasLockedHoldoutReport
        ? `${run?.holdoutMetrics?.nSamples ?? 0} rows · ${run?.holdoutMetrics?.nGroups ?? 0} groups`
        : 'Sealed holdout',
      lane: 'holdout-branch',
      status: !hasMinimumSplitGroups ? 'not-started' : hasLockedHoldoutReport ? 'done' : 'blocked',
      statusLabel: !hasMinimumSplitGroups ? 'Waiting' : hasLockedHoldoutReport ? 'Reported' : 'Sealed',
      inputs: ['Disjoint holdout groups (zero overlap)', 'Pinned datasetReleaseId & labelSchemaVersion'],
      outputArtifact: run?.evaluationReportId ? `Evaluation report ${run.evaluationReportId}` : 'No locked holdout report',
      blocker: !hasMinimumSplitGroups
        ? 'Insufficient independent groups for a locked holdout.'
        : hasLockedHoldoutReport
          ? null
          : 'Locked test holdout report has not been submitted by a trusted worker.',
      nextActionLabel: 'Open Model Runs → Network',
      nextActionTarget: 'model-runs-network',
      detailNote: 'Holdout rows are never seen during preprocessing, feature selection, model fitting, or calibration.',
    },
    {
      id: 'evaluate',
      code: 'NR-06',
      title: 'Evaluate (join)',
      shortMetric: joinReady
        ? `Brier ${run?.holdoutMetrics?.brierScore?.toFixed(3) ?? '—'} · ECE ${run?.holdoutMetrics?.ece?.toFixed(3) ?? '—'}`
        : 'Needs Dev + Locked Test',
      lane: 'join',
      status: !hasEligibleData
        ? 'not-started'
        : !joinReady
          ? 'blocked'
          : verdict === 'not_enough_evidence'
            ? 'not-enough-evidence'
            : verdict === 'keep_baseline'
              ? 'keep-baseline'
              : 'done',
      statusLabel: !hasEligibleData
        ? 'Waiting'
        : !joinReady
          ? 'Join blocked'
          : verdict === 'not_enough_evidence'
            ? 'Not enough evidence'
            : verdict === 'keep_baseline'
              ? 'Keep baseline'
              : 'Evaluated',
      inputs: [
        `Calibrated dev artifact (${hasDevArtifact ? 'present' : 'missing'})`,
        `Locked test holdout report (${hasLockedHoldoutReport ? 'present' : 'missing'})`,
        'Non-probabilistic rules review-flag scorecard',
      ],
      outputArtifact: joinReady && run?.evaluationReportId ? `Report ${run.evaluationReportId} · ${verdictBadge}` : 'Join incomplete',
      blocker: !hasEligibleData
        ? 'Awaiting reviewed outcomes.'
        : !joinReady
          ? `True join gate: requires BOTH calibrated dev artifact (${hasDevArtifact ? 'ready' : 'missing'}) AND locked test report (${hasLockedHoldoutReport ? 'ready' : 'missing'}).`
          : verdict === 'not_enough_evidence'
            ? run?.comparisonReason ?? 'Not enough holdout group support.'
            : verdict === 'keep_baseline'
              ? run?.comparisonReason ?? 'MLP did not improve over logistic baseline — keep baseline.'
              : null,
      nextActionLabel: joinReady ? 'Inspect Network & Metrics' : hasEligibleData ? 'Open Model Runs → Network' : 'Open Review Queue',
      nextActionTarget: joinReady || hasEligibleData ? 'model-runs-network' : 'review-queue',
      detailNote: 'Compares MLP vs logistic regression vs base-rate on locked holdout; deterministic rules stay authoritative.',
    },
    {
      id: 'reviewer-decision',
      code: 'NR-07',
      title: 'Reviewer decision',
      shortMetric: verdictBadge,
      lane: 'join',
      status: !joinReady
        ? 'not-started'
        : verdict === 'not_enough_evidence'
          ? 'not-enough-evidence'
          : verdict === 'keep_baseline'
            ? 'keep-baseline'
            : 'active',
      statusLabel: verdictBadge,
      inputs: ['Locked evaluation report', 'Calibration & abstention audit', 'Human researcher sign-off'],
      outputArtifact: 'Lab-only decision note (zero automatic promotion; PeteyPlant read-only)',
      blocker: !joinReady
        ? 'Blocked until Evaluate join completes.'
        : verdict === 'not_enough_evidence'
          ? 'Not enough evidence: gather more independent reviewed specimen groups before selecting a model.'
          : verdict === 'keep_baseline'
            ? 'Keep baseline: logistic regression baseline remains preferred over the MLP.'
            : 'Awaiting explicit human reviewer decision (never auto-promoted).',
      nextActionLabel: !hasEligibleData ? 'Open Care Trials → Nutrition' : 'Inspect Network & Artifacts',
      nextActionTarget: !hasEligibleData ? 'care-trials-nutrition' : 'model-runs-network',
      detailNote: 'No automatic promotion. Deterministic nutrition rules remain in charge, and PeteyPlant is never edited.',
    },
  ];

  const edges: NutritionResearchEdge[] = [
    { from: 'reviewed-followups', to: 'eligibility-splits', kind: 'main', active: hasEligibleData },
    { from: 'eligibility-splits', to: 'train-val', kind: 'dev', active: hasMinimumSplitGroups },
    { from: 'train-val', to: 'baseline-mlp', kind: 'dev', active: hasDevArtifact },
    { from: 'baseline-mlp', to: 'calibration', kind: 'dev', active: hasDevArtifact },
    { from: 'eligibility-splits', to: 'locked-test', kind: 'holdout', active: hasMinimumSplitGroups },
    { from: 'calibration', to: 'evaluate', kind: 'join', active: hasDevArtifact },
    { from: 'locked-test', to: 'evaluate', kind: 'join', active: hasLockedHoldoutReport },
    { from: 'evaluate', to: 'reviewer-decision', kind: 'main', active: joinReady },
  ];

  const overallBlocker = !hasEligibleData
    ? 'Awaiting reviewed outcomes: record real feeding interventions with 14–42 day follow-up in Care Trials → Nutrition.'
    : !hasMinimumSplitGroups
      ? `Not enough independent groups (${distinctGroups}) to unlock grouped train/val/locked-test splits.`
      : !joinReady
        ? 'Evaluate join blocked until a trusted worker reports both a calibrated development artifact and a locked test report.'
        : verdict === 'keep_baseline'
          ? 'Keep baseline: tabular MLP did not beat the logistic regression baseline on locked holdout.'
          : verdict === 'not_enough_evidence'
            ? 'Not enough evidence on locked holdout groups to claim improvement.'
            : null;

  return {
    branchTitle: 'Nutrition Research — Adverse Follow-up Risk',
    readinessLabel: summary?.readinessLabel ?? 'Awaiting reviewed outcomes',
    overallBlocker,
    comparisonVerdict: verdict,
    verdictBadge,
    nodes,
    edges,
    joinReady,
    hasDevArtifact,
    hasLockedHoldoutReport,
  };
}
