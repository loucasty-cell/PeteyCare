import {
  SpeciesBotanicalProfile,
  SubstrateEvaluationInput,
  SubstrateEvaluationResult,
} from './botanicalScience';
import {
  MappedSensorArray3DState,
  SoilHydraulicPresetSpec,
} from './sensorArrayMapper';
import {
  EpistemicOrigin,
  RootDepthTelemetryReading,
} from './substratePorosityModel';
import { CarbonMaterialType } from '../types/annotation';
import {
  DEFAULT_SOIL_NPK_PROFILE,
  evaluateRootNutrientUptake,
  SoilNpkProfile,
} from './soilNutrientModel';

export type GrowthLimitingRegime =
  | 'optimal_hydraulic_window'
  | 'hypoxic_root_suppression'
  | 'moisture_deficit_stress'
  | 'rapid_drainage_drydown'
  | 'suboptimal_hydraulic_balance';

export interface DailyBiomassPoint {
  readonly day: number;
  readonly dayLabel: string;
  /** Predicted cumulative dry-mass biomass (g) under active K_sat & moisture parameters. */
  readonly cumulativeBiomassG: number;
  /** Predicted net biomass accumulated since Day 0 (g). */
  readonly netGainG: number;
  /** Predicted daily biomass growth rate (g/day). */
  readonly dailyGrowthRateGPerDay: number;
  /** Predicted optimal-condition benchmark cumulative biomass (g) for comparison. */
  readonly optimalBiomassG: number;
  /** Predicted optimal daily growth rate (g/day). */
  readonly optimalGrowthRateGPerDay: number;
  /** Combined hydraulic & rhizosphere efficiency factor (0–100%). */
  readonly hydraulicEfficiencyPct: number;
  /** Modeled root-zone oxygen sufficiency index (0–100%). */
  readonly oxygenSufficiencyPct: number;
  /** Modeled water availability factor (0–100%). */
  readonly waterAvailabilityPct: number;
  readonly provenance: 'predicted';
}

export interface BiomassProjectionInput {
  readonly speciesId: string;
  readonly profile: SpeciesBotanicalProfile;
  readonly hydraulicPreset: SoilHydraulicPresetSpec;
  readonly effectiveMoisturePct: number;
  readonly moistureProvenance: EpistemicOrigin;
  readonly hasDrainageHole: boolean;
  readonly stoneLayerCm: number;
  readonly potHeightCm: number;
  readonly potVolumeL: number | null;
  readonly compactionLevel: SubstrateEvaluationInput['compactionLevel'];
  readonly carbonMaterial: CarbonMaterialType;
  readonly stratEval: SubstrateEvaluationResult;
  readonly rootDepthReading: RootDepthTelemetryReading;
  readonly sensorArrayState: MappedSensorArray3DState;
  readonly npkProfile?: SoilNpkProfile;
  readonly horizonDays?: number;
}

export interface BiomassProjectionResult {
  readonly provenance: 'predicted';
  readonly horizonDays: number;
  readonly baselineDryMassG: number;
  readonly finalBiomassG: number;
  readonly totalNetGainG: number;
  readonly optimalTotalNetGainG: number;
  readonly meanGrowthRateGPerDay: number;
  readonly peakGrowthRateGPerDay: number;
  readonly day30GrowthRateGPerDay: number;
  readonly hydraulicEfficiencyPct: number;
  readonly waterFactorPct: number;
  readonly oxygenFactorPct: number;
  readonly kSatConductanceFactorPct: number;
  readonly optimalMoistureBandPct: readonly [number, number];
  readonly limitingRegime: GrowthLimitingRegime;
  readonly limitingSummary: string;
  readonly modelNote: string;
  readonly points: readonly DailyBiomassPoint[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

interface SpeciesGrowthParameters {
  readonly optimalMoistureMinPct: number;
  readonly optimalMoistureMaxPct: number;
  readonly idealKSatCmH: number;
  readonly maxRelativeGrowthRatePerDay: number;
  readonly hypoxiaSensitivity: number;
}

/**
 * Maps species botanical drainage class and O2 demand to physiological
 * moisture-window and relative growth rate (RGR) priors for container modeling.
 */
function resolveSpeciesGrowthParameters(
  profile: SpeciesBotanicalProfile
): SpeciesGrowthParameters {
  const drainageClass = profile.substratePractice.drainageClass;
  const o2Demand = profile.rootArchitecture.oxygenDemand;

  const hypoxiaSensitivity =
    o2Demand === 'Very High (Xerophytic)'
      ? 1.45
      : o2Demand === 'High'
        ? 1.25
        : o2Demand === 'Moderate-High'
          ? 1.05
          : 0.85;

  switch (drainageClass) {
    case 'Gritty mineral-fast':
      return {
        optimalMoistureMinPct: 22,
        optimalMoistureMaxPct: 40,
        idealKSatCmH: 6.0,
        maxRelativeGrowthRatePerDay: 0.014,
        hypoxiaSensitivity,
      };
    case 'Fast-draining chunky':
      return {
        optimalMoistureMinPct: 36,
        optimalMoistureMaxPct: 58,
        idealKSatCmH: 8.5,
        maxRelativeGrowthRatePerDay: 0.024,
        hypoxiaSensitivity,
      };
    case 'Aerated moisture-retentive':
      return {
        optimalMoistureMinPct: 45,
        optimalMoistureMaxPct: 68,
        idealKSatCmH: 1.8,
        maxRelativeGrowthRatePerDay: 0.021,
        hypoxiaSensitivity,
      };
    case 'Balanced indoor loam':
    default:
      return {
        optimalMoistureMinPct: 38,
        optimalMoistureMaxPct: 60,
        idealKSatCmH: 2.2,
        maxRelativeGrowthRatePerDay: 0.02,
        hypoxiaSensitivity,
      };
  }
}

/**
 * Pure deterministic 30-day container biomass accumulation projection driven by
 * saturated hydraulic conductivity (K_sat), substrate moisture %, perched water
 * table physics (WSU / Spomer), root-zone depth ratio, and species O2 demand.
 *
 * Strictly labeled `provenance: 'predicted'` — never presented as measured harvest mass.
 */
export function computeBiomassAccumulationProjection(
  input: BiomassProjectionInput
): BiomassProjectionResult {
  const {
    profile,
    hydraulicPreset,
    effectiveMoisturePct,
    hasDrainageHole,
    stoneLayerCm,
    potHeightCm,
    potVolumeL,
    compactionLevel,
    carbonMaterial,
    stratEval,
    rootDepthReading,
    sensorArrayState,
    npkProfile = DEFAULT_SOIL_NPK_PROFILE,
    horizonDays = 30,
  } = input;

  const nutrientEval = evaluateRootNutrientUptake({
    npkProfile,
    hydraulicPreset,
    effectiveMoisturePct,
    hasDrainageHole,
    stratEval,
    sensorArrayState,
    profile,
  });
  const nutrientGrowthModifier = clamp(
    0.34 + nutrientEval.uptakeEfficiency01 * 0.66,
    0.3,
    1.0
  );

  const speciesParams = resolveSpeciesGrowthParameters(profile);
  const optMin = speciesParams.optimalMoistureMinPct;
  const optMax = speciesParams.optimalMoistureMaxPct;
  const optMid = (optMin + optMax) * 0.5;

  // Container-scaled initial dry biomass (g) and carrying capacity K_pot (g)
  const inferredPotVolumeL =
    potVolumeL !== null && Number.isFinite(potVolumeL) && potVolumeL > 0
      ? potVolumeL
      : clamp(Math.pow(potHeightCm / 15, 2.2) * 2.2, 0.7, 22);
  const baselineDryMassG = roundTo(clamp(6.5 + inferredPotVolumeL * 3.4, 8, 52), 1);
  const carryingCapacityG = baselineDryMassG * 3.1;

  // 1. Effective moisture in the root zone shifts with K_sat water-retention bias and drainage state
  const effectiveRootMoisturePct = clamp(
    effectiveMoisturePct +
      hydraulicPreset.waterRetentionBias * 26 +
      (hasDrainageHole ? 0 : 14) +
      (stoneLayerCm > 0 ? Math.min(12, stoneLayerCm * 2.2) : 0),
    6,
    98
  );

  // Feddes-style water availability response: peak 1.0 inside [optMin, optMax],
  // steep decline under drought (< optMin) or waterlogging (> optMax)
  let waterAvailability01: number;
  if (effectiveRootMoisturePct < optMin) {
    const dryDeficit = (optMin - effectiveRootMoisturePct) / Math.max(12, optMin);
    waterAvailability01 = clamp(1 - Math.pow(dryDeficit, 1.35) * 0.92, 0.14, 1.0);
  } else if (effectiveRootMoisturePct > optMax) {
    const excessSat =
      (effectiveRootMoisturePct - optMax) / Math.max(16, 100 - optMax);
    waterAvailability01 = clamp(
      1 - Math.pow(excessSat, 1.25) * 0.78 * speciesParams.hypoxiaSensitivity,
      0.12,
      1.0
    );
  } else {
    const centerOffset = Math.abs(effectiveRootMoisturePct - optMid) / ((optMax - optMin) * 0.5);
    waterAvailability01 = clamp(1 - centerOffset * 0.06, 0.94, 1.0);
  }

  // 2. Hydraulic conductivity (K_sat) matching to species drainage requirement (log-ratio distance)
  const logDist = Math.abs(
    Math.log10(Math.max(0.05, hydraulicPreset.kSatCmH) / speciesParams.idealKSatCmH)
  );
  // High K_sat with low moisture amplifies inter-irrigation dry-down stress
  const dryDownPenalty =
    hydraulicPreset.kSatCmH >= 4.0 && effectiveMoisturePct < optMin + 4
      ? clamp((optMin + 4 - effectiveMoisturePct) * 0.012, 0, 0.24)
      : 0;
  // Low K_sat with elevated moisture amplifies capillary waterlogging
  const lowKSatWaterlogPenalty =
    hydraulicPreset.kSatCmH <= 0.5 && effectiveMoisturePct > optMin + 10
      ? clamp((effectiveMoisturePct - optMin) * 0.0085 * speciesParams.hypoxiaSensitivity, 0, 0.34)
      : 0;
  const kSatConductance01 = clamp(
    1 - logDist * 0.18 - dryDownPenalty - lowKSatWaterlogPenalty,
    0.26,
    1.0
  );

  // 3. Rhizosphere O2 & perched water table aeration factor
  const aerationBase = clamp(stratEval.aerationScore / 100, 0.18, 1.0);
  const compactionFactor =
    compactionLevel === 'compacted' ? 0.8 : compactionLevel === 'moderate' ? 0.92 : 1.0;
  const stoneDiscontinuityFactor =
    stoneLayerCm > 0 ? clamp(1 - stoneLayerCm * 0.032, 0.74, 1.0) : 1.0;
  const sealedDrainageFactor = hasDrainageHole ? 1.0 : 0.54;
  const biocharBuffer = carbonMaterial === 'biochar_amended' ? 1.04 : 1.0;

  // Deep roots reaching into a high perched fringe suffer additional hypoxic tip loss
  const deepFringeOverlap =
    rootDepthReading.depthRatioOfPot > 0.65 &&
    (hydraulicPreset.fringeMultiplier > 1.1 || stoneLayerCm > 0 || !hasDrainageHole)
      ? clamp((rootDepthReading.depthRatioOfPot - 0.62) * 0.45, 0, 0.22)
      : 0;

  const oxygenAeration01 = clamp(
    aerationBase *
      compactionFactor *
      stoneDiscontinuityFactor *
      sealedDrainageFactor *
      biocharBuffer *
      (1 - deepFringeOverlap) *
      (0.65 + sensorArrayState.rootUptakeFlux01 * 0.35),
    0.14,
    1.0
  );

  // Chronic hypoxia compounding slope over 30 days when aeration is severely compromised
  const chronicHypoxiaDecayPerDay =
    oxygenAeration01 < 0.55 || !hasDrainageHole
      ? clamp((0.58 - oxygenAeration01) * 0.022 * speciesParams.hypoxiaSensitivity, 0.003, 0.024)
      : 0;

  // Slight acclimation boost for healthy well-aerated root systems over weeks 2–4
  const healthyAcclimationGainPerDay =
    oxygenAeration01 >= 0.76 && waterAvailability01 >= 0.82 ? 0.0035 : 0;

  // Determine dominant physiological limiting regime (explicit text, never hue-only)
  let limitingRegime: GrowthLimitingRegime;
  let limitingSummary: string;
  if (
    !hasDrainageHole ||
    (oxygenAeration01 < 0.58 && effectiveRootMoisturePct >= optMid) ||
    lowKSatWaterlogPenalty >= 0.18
  ) {
    limitingRegime = 'hypoxic_root_suppression';
    limitingSummary = !hasDrainageHole
      ? `Sealed container base blocks free outflow; perched water accumulation suppresses root O₂ uptake for ${profile.kewAcceptedName}.`
      : `Low K_sat (${hydraulicPreset.kSatCmH} cm/h) with ${Math.round(effectiveMoisturePct)}% moisture elevates the perched capillary fringe, limiting rhizosphere oxygenation.`;
  } else if (dryDownPenalty >= 0.08) {
    limitingRegime = 'rapid_drainage_drydown';
    limitingSummary = `High K_sat (${hydraulicPreset.kSatCmH} cm/h) drains macropores rapidly at ${Math.round(effectiveMoisturePct)}% moisture, increasing inter-watering stomatal closure.`;
  } else if (effectiveRootMoisturePct < optMin) {
    limitingRegime = 'moisture_deficit_stress';
    limitingSummary = `Moisture (${Math.round(effectiveMoisturePct)}%) sits below the ${optMin}–${optMax}% optimal uptake window, throttling cell expansion and transpiration.`;
  } else if (waterAvailability01 >= 0.86 && oxygenAeration01 >= 0.76 && kSatConductance01 >= 0.78) {
    limitingRegime = 'optimal_hydraulic_window';
    limitingSummary = `K_sat (${hydraulicPreset.kSatCmH} cm/h) and ${Math.round(effectiveMoisturePct)}% moisture align within the species aeration-hydration envelope.`;
  } else {
    limitingRegime = 'suboptimal_hydraulic_balance';
    limitingSummary = `Moderate hydraulic mismatch (K_sat ${hydraulicPreset.kSatCmH} cm/h, compaction: ${compactionLevel}) reduces predicted carbon assimilation below optimal baseline.`;
  }

  // Day-by-day 30-day integration (Day 0 to Day horizonDays)
  const points: DailyBiomassPoint[] = [];
  let currentBiomass = baselineDryMassG;
  let optimalBiomass = baselineDryMassG;

  let peakRate = 0;
  let rateSum = 0;

  for (let day = 0; day <= horizonDays; day++) {
    // Sub-weekly irrigation-cycle ripple reflecting realistic container wetting/drying oscillation
    const cyclePhase = Math.sin((day / 4.8) * Math.PI * 2);
    const rippleAmp = hydraulicPreset.kSatCmH >= 4.0 ? 0.055 : hydraulicPreset.kSatCmH <= 0.5 ? 0.025 : 0.038;
    const dayWaterFactor = clamp(waterAvailability01 + cyclePhase * rippleAmp, 0.1, 1.0);

    const dayOxygenFactor = clamp(
      oxygenAeration01 * Math.exp(-chronicHypoxiaDecayPerDay * day) +
        healthyAcclimationGainPerDay * Math.min(day, 18),
      0.1,
      1.0
    );

    const dayCombinedFactor = clamp(
      dayWaterFactor *
        (0.52 * dayOxygenFactor + 0.48 * kSatConductance01) *
        nutrientGrowthModifier,
      0.06,
      1.0
    );

    const logisticHeadroom = Math.max(0.12, 1 - currentBiomass / carryingCapacityG);
    const optimalHeadroom = Math.max(0.12, 1 - optimalBiomass / carryingCapacityG);

    const dailyRate =
      day === 0
        ? roundTo(
            baselineDryMassG *
              speciesParams.maxRelativeGrowthRatePerDay *
              logisticHeadroom *
              dayCombinedFactor,
            3
          )
        : roundTo(
            currentBiomass *
              speciesParams.maxRelativeGrowthRatePerDay *
              logisticHeadroom *
              dayCombinedFactor,
            3
          );

    const optimalDailyRate = roundTo(
      optimalBiomass * speciesParams.maxRelativeGrowthRatePerDay * optimalHeadroom * 0.96,
      3
    );

    if (day > 0) {
      currentBiomass += dailyRate;
      optimalBiomass += optimalDailyRate;
      rateSum += dailyRate;
    }

    if (dailyRate > peakRate) peakRate = dailyRate;

    points.push({
      day,
      dayLabel: `D${day}`,
      cumulativeBiomassG: roundTo(currentBiomass, 2),
      netGainG: roundTo(currentBiomass - baselineDryMassG, 2),
      dailyGrowthRateGPerDay: dailyRate,
      optimalBiomassG: roundTo(optimalBiomass, 2),
      optimalGrowthRateGPerDay: optimalDailyRate,
      hydraulicEfficiencyPct: Math.round(dayCombinedFactor * 100),
      oxygenSufficiencyPct: Math.round(dayOxygenFactor * 100),
      waterAvailabilityPct: Math.round(dayWaterFactor * 100),
      provenance: 'predicted',
    });
  }

  const finalPoint = points[points.length - 1];
  const totalNetGainG = roundTo(finalPoint.cumulativeBiomassG - baselineDryMassG, 2);
  const optimalTotalNetGainG = roundTo(finalPoint.optimalBiomassG - baselineDryMassG, 2);
  const meanGrowthRateGPerDay = roundTo(rateSum / Math.max(1, horizonDays), 3);
  const hydraulicEfficiencyPct =
    optimalTotalNetGainG > 0
      ? Math.round(clamp((totalNetGainG / optimalTotalNetGainG) * 100, 5, 108))
      : 0;

  return {
    provenance: 'predicted',
    horizonDays,
    baselineDryMassG,
    finalBiomassG: finalPoint.cumulativeBiomassG,
    totalNetGainG,
    optimalTotalNetGainG,
    meanGrowthRateGPerDay,
    peakGrowthRateGPerDay: roundTo(peakRate, 3),
    day30GrowthRateGPerDay: finalPoint.dailyGrowthRateGPerDay,
    hydraulicEfficiencyPct,
    waterFactorPct: Math.round(waterAvailability01 * 100),
    oxygenFactorPct: Math.round(oxygenAeration01 * 100),
    kSatConductanceFactorPct: Math.round(kSatConductance01 * 100),
    optimalMoistureBandPct: [optMin, optMax],
    limitingRegime,
    limitingSummary,
    modelNote:
      'Mechanistic 30-day container growth projection (Feddes water-uptake curve × WSU/Spomer perched-table aeration × K_sat conductance). Strictly labeled predicted until validated against destructive dry-mass trials.',
    points,
  };
}
