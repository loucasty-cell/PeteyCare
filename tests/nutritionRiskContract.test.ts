import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveNutritionResearchWorkflow,
  extractNutritionNetworkArtifact,
  NUTRITION_RISK_FEATURE_SCHEMA_VERSION,
  NUTRITION_RISK_LABEL_SCHEMA_VERSION,
  NUTRITION_RISK_RESEARCH_DOMAIN,
  NUTRITION_RISK_TASK_TYPE,
  type NutritionRiskLabSummary,
} from '../src/engine/nutritionRiskContract.ts';

const VALID_SHA_A = 'a'.repeat(64);
const VALID_SHA_B = 'b'.repeat(64);

function makeSummary(overrides: Partial<NutritionRiskLabSummary> = {}): NutritionRiskLabSummary {
  return {
    contractVersion: 'petey-nutrition-risk-lab-1.0',
    featureSchemaVersion: NUTRITION_RISK_FEATURE_SCHEMA_VERSION,
    labelSchemaVersion: NUTRITION_RISK_LABEL_SCHEMA_VERSION,
    targetDefinition: 'Exploratory risk of adverse follow-up after documented feeding.',
    observationWindowDays: { min: 14, max: 42 },
    readinessStatus: 'awaiting_reviewed_outcomes',
    readinessLabel: 'Awaiting reviewed outcomes',
    totalCheckups: 0,
    documentedFeedingInterventions: 0,
    eligibleReviewedOutcomes: 0,
    unknownOrUnobservedOutcomes: 0,
    distinctSpecimenGroups: 0,
    adverseOutcomeCount: 0,
    nonAdverseOutcomeCount: 0,
    workerConfigured: false,
    workerReportAuthConfigured: false,
    syntheticBlockedNote: 'Synthetic fixtures blocked.',
    latestRun: null,
    runsCount: 0,
    ...overrides,
  };
}

test('failed run exposes zero calibrated risk score and marks output unavailable', () => {
  const artifact = extractNutritionNetworkArtifact({
    id: 'nr-failed-1',
    runName: 'Nutrition Risk MLP Failed',
    researchDomain: NUTRITION_RISK_RESEARCH_DOMAIN,
    taskType: NUTRITION_RISK_TASK_TYPE,
    backbone: 'TabularMLP_32_16',
    status: 'failed',
    metricsJson: {
      failureReason: 'Worker exited with code 1 during feature validation.',
      calibratedMeanRisk: 0.99, // Must be ignored on failed run!
    },
    modelCardJson: {
      failureReason: 'Worker exited with code 1 during feature validation.',
      architecture: {
        modelKind: 'tabular_mlp',
        hiddenLayers: [
          { name: 'Dense_1', width: 32, activation: 'ReLU' },
          { name: 'Dense_2', width: 16, activation: 'ReLU' },
        ],
      },
    },
  });

  assert.equal(artifact.status, 'failed');
  assert.equal(artifact.hasEvaluatedOutput, false);
  assert.equal(artifact.outputSummary.inferenceStatus, 'artifact_unavailable');
  assert.equal(artifact.outputSummary.calibratedMeanRisk, null);
  assert.equal(artifact.holdoutMetrics, null);
  assert.equal(artifact.verifiedTrace, null);
  assert.equal(artifact.architecture.hiddenLayers.length, 2);
});

test('evaluated run with worse MLP Brier than logistic baseline produces Keep baseline verdict', () => {
  const artifact = extractNutritionNetworkArtifact({
    id: 'nr-eval-keep',
    runName: 'Nutrition Risk MLP Evaluated',
    researchDomain: NUTRITION_RISK_RESEARCH_DOMAIN,
    taskType: NUTRITION_RISK_TASK_TYPE,
    backbone: 'TabularMLP_32_16',
    status: 'evaluated',
    preprocessingHash: VALID_SHA_A,
    modelArtifactHash: VALID_SHA_B,
    evaluationReportId: 'evalrep-1234567890ab',
    metricsJson: {
      holdout: { nSamples: 24, nGroups: 8, nAdverse: 6, nAdverseGroups: 3, brierScore: 0.21, ece: 0.08, auroc: 0.69, prAuc: 0.55 },
      logisticBaselineHoldout: { nSamples: 24, nGroups: 8, nAdverse: 6, nAdverseGroups: 3, brierScore: 0.17, ece: 0.05, auroc: 0.72, prAuc: 0.60 },
      baseRateHoldout: { nSamples: 24, nGroups: 8, nAdverse: 6, nAdverseGroups: 3, brierScore: 0.24, ece: 0.01, auroc: 0.5, prAuc: 0.25 },
    },
    modelCardJson: {
      calibration: { method: 'platt_sigmoid', fittedOn: 'development_validation_logits', slope: 1.1, intercept: -0.2, valBrierBefore: 0.22, valBrierAfter: 0.19 },
    },
  });

  assert.equal(artifact.hasEvaluatedOutput, true);
  assert.equal(artifact.comparisonVerdict, 'keep_baseline');
});

test('evaluated run with fewer than 6 holdout groups produces Not enough evidence', () => {
  const artifact = extractNutritionNetworkArtifact({
    id: 'nr-eval-small',
    runName: 'Nutrition Risk MLP Small Holdout',
    researchDomain: NUTRITION_RISK_RESEARCH_DOMAIN,
    taskType: NUTRITION_RISK_TASK_TYPE,
    backbone: 'TabularMLP_32_16',
    status: 'evaluated',
    preprocessingHash: VALID_SHA_A,
    modelArtifactHash: VALID_SHA_B,
    evaluationReportId: 'evalrep-small000001',
    metricsJson: {
      holdout: { nSamples: 10, nGroups: 4, nAdverse: 3, nAdverseGroups: 2, brierScore: 0.12, ece: 0.04, auroc: 0.85, prAuc: 0.78 },
      logisticBaselineHoldout: { nSamples: 10, nGroups: 4, nAdverse: 3, nAdverseGroups: 2, brierScore: 0.18, ece: 0.06, auroc: 0.74, prAuc: 0.65 },
    },
    modelCardJson: {
      calibration: { method: 'platt_sigmoid', fittedOn: 'development_validation_logits', slope: 1.0, intercept: 0.0 },
    },
  });

  assert.equal(artifact.comparisonVerdict, 'not_enough_evidence');
});

test('Nutrition Research workflow starts with Awaiting reviewed outcomes when 0 eligible real cases exist', () => {
  const wf = deriveNutritionResearchWorkflow({
    summary: makeSummary(),
    latestRunArtifact: null,
  });

  assert.equal(wf.verdictBadge, 'Awaiting reviewed outcomes');
  assert.equal(wf.joinReady, false);
  const first = wf.nodes.find((n) => n.id === 'reviewed-followups');
  assert.equal(first?.status, 'blocked');
  assert.equal(first?.nextActionTarget, 'care-trials-nutrition');
});

test('Evaluate true join stays blocked if dev artifact exists without locked holdout report', () => {
  const summary = makeSummary({
    readinessStatus: 'ready_for_worker',
    readinessLabel: 'Eligible outcomes ready for worker run',
    eligibleReviewedOutcomes: 32,
    distinctSpecimenGroups: 12,
    adverseOutcomeCount: 8,
    nonAdverseOutcomeCount: 24,
    workerConfigured: true,
  });

  // Dev calibration present, but NO holdoutMetrics/evaluationReportId
  const partialArtifact = extractNutritionNetworkArtifact({
    id: 'nr-partial',
    runName: 'Dev Only Run',
    researchDomain: NUTRITION_RISK_RESEARCH_DOMAIN,
    taskType: NUTRITION_RISK_TASK_TYPE,
    backbone: 'TabularMLP_32_16',
    status: 'evaluated',
    preprocessingHash: VALID_SHA_A,
    modelArtifactHash: VALID_SHA_B,
    evaluationReportId: null,
    modelCardJson: {
      calibration: { method: 'platt_sigmoid', fittedOn: 'development_validation_logits', slope: 1.0, intercept: 0.0 },
    },
  });

  const wf = deriveNutritionResearchWorkflow({
    summary,
    latestRunArtifact: partialArtifact,
  });

  assert.equal(wf.hasLockedHoldoutReport, false);
  assert.equal(wf.joinReady, false);
  const evalNode = wf.nodes.find((n) => n.id === 'evaluate');
  assert.equal(evalNode?.status, 'blocked');
});

test('Evaluate join completes and surfaces Keep baseline when both dev and locked holdout reports exist', () => {
  const summary = makeSummary({
    readinessStatus: 'ready_for_worker',
    readinessLabel: 'Eligible outcomes ready for worker run',
    eligibleReviewedOutcomes: 36,
    distinctSpecimenGroups: 14,
    adverseOutcomeCount: 9,
    nonAdverseOutcomeCount: 27,
    workerConfigured: true,
  });

  const completeArtifact = extractNutritionNetworkArtifact({
    id: 'nr-complete',
    runName: 'Complete Run',
    researchDomain: NUTRITION_RISK_RESEARCH_DOMAIN,
    taskType: NUTRITION_RISK_TASK_TYPE,
    backbone: 'TabularMLP_32_16',
    status: 'evaluated',
    preprocessingHash: VALID_SHA_A,
    modelArtifactHash: VALID_SHA_B,
    evaluationReportId: 'evalrep-joined001',
    metricsJson: {
      holdout: { nSamples: 12, nGroups: 7, nAdverse: 3, nAdverseGroups: 3, brierScore: 0.22, ece: 0.09, auroc: 0.65, prAuc: 0.50 },
      logisticBaselineHoldout: { nSamples: 12, nGroups: 7, nAdverse: 3, nAdverseGroups: 3, brierScore: 0.16, ece: 0.04, auroc: 0.74, prAuc: 0.61 },
    },
    modelCardJson: {
      calibration: { method: 'platt_sigmoid', fittedOn: 'development_validation_logits', slope: 1.0, intercept: -0.1, valBrierBefore: 0.23, valBrierAfter: 0.20 },
    },
  });

  const wf = deriveNutritionResearchWorkflow({
    summary,
    latestRunArtifact: completeArtifact,
  });

  assert.equal(wf.hasDevArtifact, true);
  assert.equal(wf.hasLockedHoldoutReport, true);
  assert.equal(wf.joinReady, true);
  assert.equal(wf.verdictBadge, 'Keep baseline');
  assert.equal(wf.nodes.find((n) => n.id === 'evaluate')?.status, 'keep-baseline');
  assert.equal(wf.nodes.find((n) => n.id === 'reviewer-decision')?.status, 'keep-baseline');
});
