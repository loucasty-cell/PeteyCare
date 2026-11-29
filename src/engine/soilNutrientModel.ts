import {
  SpeciesBotanicalProfile,
  SubstrateEvaluationResult,
} from './botanicalScience';
import {
  MappedSensorArray3DState,
  SoilHydraulicPresetSpec,
} from './sensorArrayMapper';
import {
  RootTipPrimitive,
  SubstratePorosityModel,
} from './substratePorosityModel';

export type NutrientLevel = 'deficient' | 'optimal' | 'excess';

export interface SoilNpkProfile {
  readonly nitrogen: NutrientLevel;
  readonly phosphorus: NutrientLevel;
  readonly potassium: NutrientLevel;
}

export const DEFAULT_SOIL_NPK_PROFILE: SoilNpkProfile = {
  nitrogen: 'optimal',
  phosphorus: 'optimal',
  potassium: 'optimal',
};

export const NUTRIENT_LEVEL_OPTIONS: ReadonlyArray<{
  readonly value: NutrientLevel;
  readonly shortLabel: string;
  readonly label: string;
}> = [
  { value: 'deficient', shortLabel: 'Low', label: 'Deficient' },
  { value: 'optimal', shortLabel: 'Opt', label: 'Optimal' },
  { value: 'excess', shortLabel: 'High', label: 'Excess (High EC)' },
];

export type NutrientUptakeRegime =
  | 'high_efficiency'
  | 'moderate_efficiency'
  | 'deficient_limited'
  | 'excess_osmotic_stress'
  | 'hypoxic_blocked';

export interface SoilNutrientUptakeEvaluation {
  readonly provenance: 'inferred';
  readonly npkProfile: SoilNpkProfile;
  /** Composite root-tip nutrient uptake efficiency [0..1]. */
  readonly uptakeEfficiency01: number;
  readonly uptakeEfficiencyPct: number;
  /** Osmotic / EC salt stress factor from excess N, P, or K [0..1]. */
  readonly osmoticStress01: number;
  /** Per-macronutrient effective root uptake efficiency (0–100%). */
  readonly nitrogenUptakePct: number;
  readonly phosphorusUptakePct: number;
  readonly potassiumUptakePct: number;
  readonly regime: NutrientUptakeRegime;
  readonly limitingLabel: string;
  readonly limitingDetail: string;
  /** Compact shorthand e.g. "N:Opt · P:Low · K:Opt". */
  readonly summaryCode: string;
}

export interface EvaluateNutrientUptakeInput {
  readonly npkProfile: SoilNpkProfile;
  readonly hydraulicPreset: SoilHydraulicPresetSpec;
  readonly effectiveMoisturePct: number;
  readonly hasDrainageHole: boolean;
  readonly stratEval: SubstrateEvaluationResult;
  readonly sensorArrayState: MappedSensorArray3DState | null;
  readonly profile?: SpeciesBotanicalProfile;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function levelShortCode(level: NutrientLevel): string {
  return level === 'deficient' ? 'Low' : level === 'excess' ? 'High' : 'Opt';
}

function baseAvailabilityForLevel(level: NutrientLevel): number {
  if (level === 'deficient') return 0.28;
  if (level === 'excess') return 0.64; // Osmotic / ionic antagonism reduces effective assimilation
  return 1.0;
}

/**
 * Pure deterministic model evaluating root-tip nutrient uptake efficiency from
 * simulated Nitrogen (N), Phosphorus (P), and Potassium (K) levels coupled with
 * container hydraulic conductivity (K_sat), moisture %, and rhizosphere aeration.
 *
 * Strictly labeled `provenance: 'inferred'` — never presented as lab soil assay data.
 */
export function evaluateRootNutrientUptake(
  input: EvaluateNutrientUptakeInput
): SoilNutrientUptakeEvaluation {
  const {
    npkProfile,
    hydraulicPreset,
    effectiveMoisturePct,
    hasDrainageHole,
    stratEval,
    sensorArrayState,
  } = input;

  const moisture01 = clamp(effectiveMoisturePct / 100, 0.05, 0.98);
  const aeration01 = clamp(stratEval.aerationScore / 100, 0.16, 1.0);
  const flux01 = sensorArrayState ? sensorArrayState.rootUptakeFlux01 : 0.62;

  // Mass-flow vs diffusion transport coupling:
  // - Nitrate (N) moves via mass flow: dry substrate stalls flow; very high K_sat + wet leaches N.
  const dryTransportPenalty = moisture01 < 0.28 ? clamp((0.28 - moisture01) * 1.9, 0, 0.45) : 0;
  const leachingPenaltyN =
    hydraulicPreset.kSatCmH >= 4.5 && moisture01 > 0.68
      ? clamp((moisture01 - 0.68) * 0.65, 0, 0.22)
      : 0;
  // - Phosphate (P) moves via short-range diffusion & ATP active transport (needs O2 + moisture film).
  const diffusionFactorP = clamp(
    (0.45 + Math.min(moisture01, 0.72) * 0.78) * (0.42 + aeration01 * 0.58),
    0.22,
    1.0
  );
  // - Potassium (K+) needs active membrane H+-ATPase pumping (sensitive to hypoxia & drought).
  const activePumpFactorK = clamp(
    (1 - dryTransportPenalty) * (0.48 + aeration01 * 0.52) * (0.72 + flux01 * 0.28),
    0.2,
    1.0
  );
  const massFlowFactorN = clamp(
    (1 - dryTransportPenalty - leachingPenaltyN) * (0.55 + aeration01 * 0.45),
    0.2,
    1.0
  );

  // Ionic antagonism: excess K suppresses P/cation balance; excess P locks trace uptake;
  // excess N + K raises rhizosphere EC (osmotic stress), especially in sealed pots without flush.
  const excessCount =
    (npkProfile.nitrogen === 'excess' ? 1 : 0) +
    (npkProfile.phosphorus === 'excess' ? 1 : 0) +
    (npkProfile.potassium === 'excess' ? 1 : 0);

  const sealedSaltMultiplier = hasDrainageHole ? 1.0 : 1.38;
  const drySaltConcentration = moisture01 < 0.35 ? 1.25 : 1.0;
  const osmoticStress01 = clamp(
    (excessCount / 3) * 0.82 * sealedSaltMultiplier * drySaltConcentration,
    0,
    1
  );
  const osmoticPenaltyFactor = clamp(1 - osmoticStress01 * 0.44, 0.46, 1.0);

  const nEff01 = clamp(
    baseAvailabilityForLevel(npkProfile.nitrogen) * massFlowFactorN * osmoticPenaltyFactor,
    0.08,
    1.0
  );
  const pEff01 = clamp(
    baseAvailabilityForLevel(npkProfile.phosphorus) * diffusionFactorP * osmoticPenaltyFactor,
    0.08,
    1.0
  );
  const kEff01 = clamp(
    baseAvailabilityForLevel(npkProfile.potassium) * activePumpFactorK * osmoticPenaltyFactor,
    0.08,
    1.0
  );

  // Liebig's Law of the Minimum (55% weight) blended with geometric mean (45% weight)
  const minNutrient01 = Math.min(nEff01, pEff01, kEff01);
  const geomMean01 = Math.cbrt(nEff01 * pEff01 * kEff01);
  const sealedHypoxiaCap = hasDrainageHole ? 1.0 : 0.62;
  const uptakeEfficiency01 = clamp(
    (minNutrient01 * 0.55 + geomMean01 * 0.45) * sealedHypoxiaCap,
    0.08,
    1.0
  );

  const deficientKeys: string[] = [];
  if (npkProfile.nitrogen === 'deficient') deficientKeys.push('Nitrogen (N)');
  if (npkProfile.phosphorus === 'deficient') deficientKeys.push('Phosphorus (P)');
  if (npkProfile.potassium === 'deficient') deficientKeys.push('Potassium (K)');

  const excessKeys: string[] = [];
  if (npkProfile.nitrogen === 'excess') excessKeys.push('N');
  if (npkProfile.phosphorus === 'excess') excessKeys.push('P');
  if (npkProfile.potassium === 'excess') excessKeys.push('K');

  let regime: NutrientUptakeRegime;
  let limitingLabel: string;
  let limitingDetail: string;

  if (!hasDrainageHole || aeration01 < 0.44) {
    regime = 'hypoxic_blocked';
    limitingLabel = 'Hypoxia-inhibited transport';
    limitingDetail =
      'Low root-zone O₂ stalls ATP-driven ion pumps at apical meristems, suppressing NPK uptake regardless of soil supply.';
  } else if (osmoticStress01 >= 0.42) {
    regime = 'excess_osmotic_stress';
    limitingLabel = `High EC osmotic stress (${excessKeys.join('/')})`;
    limitingDetail =
      'Excess soluble salts raise osmotic potential around root tips, causing meristem tip burn and reduced water-ion influx.';
  } else if (deficientKeys.length > 0) {
    regime = 'deficient_limited';
    limitingLabel = `${deficientKeys[0]} limited`;
    limitingDetail = `Liebig bottleneck: deficient ${deficientKeys.join(' & ')} throttles apical meristem assimilation and new tissue synthesis.`;
  } else if (uptakeEfficiency01 >= 0.74) {
    regime = 'high_efficiency';
    limitingLabel = 'High apical uptake';
    limitingDetail =
      'Balanced N-P-K availability with adequate aeration and capillary moisture supports vigorous meristem ion transport.';
  } else {
    regime = 'moderate_efficiency';
    limitingLabel = 'Moderate uptake efficiency';
    limitingDetail =
      'Hydraulic or moisture conditions moderately constrain mass-flow (N/K) or rhizosphere diffusion (P) to active root tips.';
  }

  return {
    provenance: 'inferred',
    npkProfile,
    uptakeEfficiency01,
    uptakeEfficiencyPct: Math.round(uptakeEfficiency01 * 100),
    osmoticStress01,
    nitrogenUptakePct: Math.round(nEff01 * 100),
    phosphorusUptakePct: Math.round(pEff01 * 100),
    potassiumUptakePct: Math.round(kEff01 * 100),
    regime,
    limitingLabel,
    limitingDetail,
    summaryCode: `N:${levelShortCode(npkProfile.nitrogen)} · P:${levelShortCode(npkProfile.phosphorus)} · K:${levelShortCode(npkProfile.potassium)}`,
  };
}

/**
 * Computes spatial per-tip nutrient uptake efficiency [0..1] for each individual
 * apical root tip cone in the 3D scene based on vertical rhizosphere position
 * (upper aeration zone vs deep hypoxic perched fringe) and active NPK profile.
 */
export function computeLocalTipUptakeEfficiency01(
  tip: RootTipPrimitive,
  model: SubstratePorosityModel,
  evaluation: SoilNutrientUptakeEvaluation
): number {
  const soilSpan = Math.max(0.18, model.soilTopY - model.soilBottomY);
  const depthFromTop01 = clamp((model.soilTopY - tip.y) / soilSpan, 0, 1);

  // Hypoxic submerged tips suffer acute ATP ion-pump suppression
  if (tip.isHypoxic) {
    return clamp(evaluation.uptakeEfficiency01 * 0.24, 0.05, 0.34);
  }

  // Aerated mid-rhizosphere (depth 0.22..0.72) achieves highest capillary film + O2 balance
  const rhizosphereOptimum = 1 - Math.abs(depthFromTop01 - 0.44) * 0.28;

  // Phosphorus deficiency hits upper-mid fine feeders hardest; N leaching hits top collar when wet
  const npk = evaluation.npkProfile;
  const shallowNBoost =
    npk.nitrogen === 'optimal' && depthFromTop01 > 0.35 ? 1.04 : 1.0;
  const upperPBoost =
    npk.phosphorus === 'optimal' && depthFromTop01 < 0.55 ? 1.05 : 1.0;

  return clamp(
    evaluation.uptakeEfficiency01 * rhizosphereOptimum * shallowNBoost * upperPBoost,
    0.06,
    1.0
  );
}
