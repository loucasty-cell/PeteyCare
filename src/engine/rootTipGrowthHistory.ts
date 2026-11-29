import {
  SpeciesBotanicalProfile,
  SubstrateEvaluationResult,
} from './botanicalScience';
import {
  MappedSensorArray3DState,
  SoilHydraulicPresetSpec,
} from './sensorArrayMapper';
import {
  evaluateRootNutrientUptake,
  SoilNpkProfile,
  SoilNutrientUptakeEvaluation,
} from './soilNutrientModel';
import {
  EpistemicOrigin,
  extractMoistureReading,
  RootDepthTelemetryReading,
} from './substratePorosityModel';
import { PlatformTelemetryRecord } from '../store/PlatformContext';

export interface HistoricalRootTipPoint {
  readonly index: number;
  readonly dateLabel: string;
  readonly fullTimestampLabel: string;
  /** Predicted/inferred apical root-tip elongation rate (mm/day). */
  readonly rootTipGrowthRateMmDay: number;
  /** Effective NPK nutrient uptake efficiency at this checkpoint (0–100%). */
  readonly npkUptakeEfficiencyPct: number;
  /** Structural root-architecture development index (0–100, branching + feeder density). */
  readonly structuralDevelopmentIndex: number;
  /** Modeled active apical meristem tip count scaling with structural development. */
  readonly activeTipCountEstimate: number;
  /** Soil moisture % at checkpoint (recorded or simulated), null if unrecorded. */
  readonly moisturePct: number | null;
  readonly isActiveTimelineCursor: boolean;
  readonly provenance: EpistemicOrigin;
}

export interface RootTipHistoryInput {
  readonly speciesId: string;
  readonly profile: SpeciesBotanicalProfile;
  readonly hydraulicPreset: SoilHydraulicPresetSpec;
  readonly effectiveMoisturePct: number;
  readonly hasDrainageHole: boolean;
  readonly stoneLayerCm: number;
  readonly potHeightCm: number;
  readonly stratEval: SubstrateEvaluationResult;
  readonly rootDepthReading: RootDepthTelemetryReading;
  readonly sensorArrayState: MappedSensorArray3DState | null;
  readonly npkProfile: SoilNpkProfile;
  readonly nutrientEvaluation: SoilNutrientUptakeEvaluation;
  readonly plantTimeline: readonly PlatformTelemetryRecord[];
  readonly activeTimelineIndex: number;
  readonly sourceMode: 'telemetry' | 'sandbox';
}

export interface RootTipHistoryResult {
  readonly dataBasis: 'telemetry_timeline' | 'simulated_retrospective';
  readonly provenance: EpistemicOrigin;
  readonly basisLabel: string;
  readonly meanTipGrowthRateMmDay: number;
  readonly latestTipGrowthRateMmDay: number;
  readonly structuralIndexLatest: number;
  readonly structuralGainPts: number;
  /** Pearson correlation coefficient r between NPK uptake efficiency and root-tip growth rate. */
  readonly pearsonR: number | null;
  /** Estimated tip elongation response (mm/day) per +10 percentage points of NPK efficiency. */
  readonly sensitivityMmPer10PctNpk: number;
  readonly structuralDriverSummary: string;
  readonly modelNote: string;
  readonly points: readonly HistoricalRootTipPoint[];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function roundTo(v: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
}

function computePearsonR(xs: readonly number[], ys: readonly number[]): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  const denom = Math.sqrt(varX * varY);
  if (denom < 1e-6) return null;
  return roundTo(clamp(cov / denom, -1, 1), 2);
}

function speciesMaxTipElongationMmDay(profile: SpeciesBotanicalProfile): number {
  switch (profile.substratePractice.drainageClass) {
    case 'Fast-draining chunky':
      return 3.8; // Vigorous hemiepiphytic / climbing aroid meristems
    case 'Aerated moisture-retentive':
      return 3.1;
    case 'Gritty mineral-fast':
      return 1.65; // Slower xerophytic root elongation
    case 'Balanced indoor loam':
    default:
      return 2.75;
  }
}

/**
 * Computes historical root-tip elongation rate (mm/day), NPK nutrient uptake
 * efficiency (%), and structural root-branching development (0–100) across either
 * the registered plant's chronological telemetry timeline or an explicitly labeled
 * 28-day simulated retrospective baseline.
 */
export function deriveRootTipGrowthHistory(
  input: RootTipHistoryInput
): RootTipHistoryResult {
  const {
    profile,
    hydraulicPreset,
    effectiveMoisturePct,
    hasDrainageHole,
    stoneLayerCm,
    stratEval,
    rootDepthReading,
    sensorArrayState,
    npkProfile,
    nutrientEvaluation,
    plantTimeline,
    activeTimelineIndex,
    sourceMode,
  } = input;

  const maxElongationMmDay = speciesMaxTipElongationMmDay(profile);
  const aeration01 = clamp(stratEval.aerationScore / 100, 0.16, 1.0);
  const stonePenalty = stoneLayerCm > 0 ? clamp(1 - stoneLayerCm * 0.035, 0.72, 1.0) : 1.0;

  // Phosphorus governs apical meristem division & lateral branching proliferation;
  // Potassium governs cell turgor elongation; Nitrogen governs biomass allocation.
  const phosphorusBranchingFactor =
    npkProfile.phosphorus === 'deficient'
      ? 0.56
      : npkProfile.phosphorus === 'excess'
        ? 0.82
        : 1.0;
  const potassiumTurgorFactor =
    npkProfile.potassium === 'deficient'
      ? 0.7
      : npkProfile.potassium === 'excess'
        ? 0.76
        : 1.0;
  const nitrogenForagingBias =
    npkProfile.nitrogen === 'deficient'
      ? 0.88 // Mild initial foraging elongation before carbon starvation slows branching
      : npkProfile.nitrogen === 'excess'
        ? 0.74 // High N suppresses root-to-shoot investment
        : 1.0;

  const useTelemetryTimeline =
    sourceMode === 'telemetry' && plantTimeline.length >= 3;

  const points: HistoricalRootTipPoint[] = [];

  if (useTelemetryTimeline) {
    // Downsample gracefully if a plant has > 24 logged observations so chart remains legible
    const stride = plantTimeline.length > 24 ? Math.ceil(plantTimeline.length / 24) : 1;
    let structuralIndex = clamp(
      26 + rootDepthReading.depthRatioOfPot * 32,
      20,
      62
    );

    for (let i = 0; i < plantTimeline.length; i += stride) {
      const rec = plantTimeline[i];
      const reading = extractMoistureReading(rec);
      const localMoisturePct = reading.pct ?? effectiveMoisturePct;

      const localNutrient = evaluateRootNutrientUptake({
        npkProfile,
        hydraulicPreset,
        effectiveMoisturePct: localMoisturePct,
        hasDrainageHole,
        stratEval,
        sensorArrayState,
        profile,
      });

      const localMoisture01 = clamp(localMoisturePct / 100, 0.08, 0.96);
      const hydrationFilm01 =
        localMoisture01 < 0.24
          ? clamp(localMoisture01 / 0.24, 0.2, 1.0)
          : localMoisture01 > 0.76
            ? clamp(1 - (localMoisture01 - 0.76) * 2.1, 0.24, 1.0)
            : 1.0;

      const tipRate = roundTo(
        clamp(
          maxElongationMmDay *
            (0.18 + localNutrient.uptakeEfficiency01 * 0.82) *
            aeration01 *
            hydrationFilm01 *
            stonePenalty *
            potassiumTurgorFactor *
            nitrogenForagingBias,
          0.14,
          maxElongationMmDay * 1.05
        ),
        2
      );

      // Structural development accumulates proportionally to tip elongation × phosphorus branching efficiency
      const structuralDelta =
        i === 0
          ? 0
          : clamp(
              (tipRate / maxElongationMmDay) *
                6.4 *
                phosphorusBranchingFactor *
                (1 - localNutrient.osmoticStress01 * 0.45) *
                (hasDrainageHole ? 1 : 0.45),
              0.25,
              7.2
            );
      structuralIndex = clamp(structuralIndex + structuralDelta, 15, 98);

      const obsDate = new Date(rec.observedAt);
      const dateLabel = Number.isFinite(obsDate.getTime())
        ? obsDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
        : `#${i + 1}`;
      const fullTimestampLabel = Number.isFinite(obsDate.getTime())
        ? obsDate.toLocaleDateString(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
          })
        : `Observation #${i + 1}`;

      points.push({
        index: i,
        dateLabel,
        fullTimestampLabel,
        rootTipGrowthRateMmDay: tipRate,
        npkUptakeEfficiencyPct: localNutrient.uptakeEfficiencyPct,
        structuralDevelopmentIndex: roundTo(structuralIndex, 1),
        activeTipCountEstimate: Math.round(14 + (structuralIndex / 100) * 58),
        moisturePct: reading.pct !== null ? Math.round(reading.pct) : null,
        isActiveTimelineCursor:
          Math.abs(i - activeTimelineIndex) < Math.max(1, stride),
        provenance: 'inferred',
      });
    }
  } else {
    // Simulated 28-day retrospective (10 historical 3-day intervals T-27d -> Today)
    // Models realistic irrigation wetting/drying cycles + NPK availability trajectory
    const intervals = 10;
    let structuralIndex = clamp(
      24 + rootDepthReading.depthRatioOfPot * 28,
      20,
      58
    );

    for (let idx = 0; idx < intervals; idx++) {
      const daysAgo = (intervals - 1 - idx) * 3;
      // Deterministic historical irrigation-cycle oscillation around current effectiveMoisturePct
      const cycleWave = Math.sin(idx * 1.15 - 0.6) * (hydraulicPreset.kSatCmH >= 4 ? 13 : 8);
      const driftTowardCurrent = (idx / (intervals - 1) - 1) * 5;
      const pointMoisture = clamp(
        effectiveMoisturePct + cycleWave + driftTowardCurrent,
        12,
        94
      );

      const localNutrient = evaluateRootNutrientUptake({
        npkProfile,
        hydraulicPreset,
        effectiveMoisturePct: pointMoisture,
        hasDrainageHole,
        stratEval,
        sensorArrayState,
        profile,
      });

      const localMoisture01 = clamp(pointMoisture / 100, 0.08, 0.96);
      const hydrationFilm01 =
        localMoisture01 < 0.24
          ? clamp(localMoisture01 / 0.24, 0.2, 1.0)
          : localMoisture01 > 0.76
            ? clamp(1 - (localMoisture01 - 0.76) * 2.1, 0.24, 1.0)
            : 1.0;

      // Progressive acclimation or chronic stress decay over the 28-day window
      const chronicModifier =
        !hasDrainageHole || localNutrient.osmoticStress01 > 0.4
          ? clamp(1 - idx * 0.032, 0.62, 1.0)
          : clamp(0.88 + idx * 0.015, 0.88, 1.04);

      const tipRate = roundTo(
        clamp(
          maxElongationMmDay *
            (0.18 + localNutrient.uptakeEfficiency01 * 0.82) *
            aeration01 *
            hydrationFilm01 *
            stonePenalty *
            potassiumTurgorFactor *
            nitrogenForagingBias *
            chronicModifier,
          0.14,
          maxElongationMmDay * 1.06
        ),
        2
      );

      const structuralDelta =
        idx === 0
          ? 0
          : clamp(
              (tipRate / maxElongationMmDay) *
                5.4 *
                phosphorusBranchingFactor *
                (1 - localNutrient.osmoticStress01 * 0.45) *
                (hasDrainageHole ? 1 : 0.42),
              0.2,
              6.4
            );
      structuralIndex = clamp(structuralIndex + structuralDelta, 15, 98);

      points.push({
        index: idx,
        dateLabel: daysAgo === 0 ? 'Today' : `T-${daysAgo}d`,
        fullTimestampLabel:
          daysAgo === 0 ? 'Current state (Today)' : `${daysAgo} days prior (simulated)`,
        rootTipGrowthRateMmDay: tipRate,
        npkUptakeEfficiencyPct: localNutrient.uptakeEfficiencyPct,
        structuralDevelopmentIndex: roundTo(structuralIndex, 1),
        activeTipCountEstimate: Math.round(14 + (structuralIndex / 100) * 58),
        moisturePct: Math.round(pointMoisture),
        isActiveTimelineCursor: idx === intervals - 1,
        provenance: 'inferred',
      });
    }
  }

  const rates = points.map((p) => p.rootTipGrowthRateMmDay);
  const npks = points.map((p) => p.npkUptakeEfficiencyPct);
  const meanTipGrowthRateMmDay = roundTo(
    rates.reduce((acc, v) => acc + v, 0) / Math.max(1, rates.length),
    2
  );
  const firstPoint = points[0];
  const latestPoint = points[points.length - 1];
  const structuralGainPts = roundTo(
    latestPoint.structuralDevelopmentIndex - firstPoint.structuralDevelopmentIndex,
    1
  );
  const pearsonR = computePearsonR(npks, rates);

  // Estimate linear slope sensitivity (mm/day gained per +10% NPK efficiency)
  const sensitivityMmPer10PctNpk = roundTo(
    maxElongationMmDay * 0.082 * aeration01 * stonePenalty * potassiumTurgorFactor,
    2
  );

  let structuralDriverSummary: string;
  if (!hasDrainageHole || stratEval.breathingRating === 'Hypoxia Risk') {
    structuralDriverSummary =
      'Anaerobic perched fringe inhibits apical meristem respiration; structural branching stalls even when soil NPK is optimal.';
  } else if (nutrientEvaluation.osmoticStress01 >= 0.42) {
    structuralDriverSummary = `Excess ${nutrientEvaluation.summaryCode} salts raise rhizosphere EC, scorching distal root caps and flattening structural branching gain.`;
  } else if (npkProfile.phosphorus === 'deficient') {
    structuralDriverSummary =
      'Phosphorus deficiency bottlenecks ATP-driven meristem cell division, limiting secondary & tertiary lateral root proliferation.';
  } else if (npkProfile.nitrogen === 'deficient') {
    structuralDriverSummary =
      'Low Nitrogen triggers shallow foraging elongation initially, but low protein synthesis restricts sustained lateral branching density.';
  } else if (npkProfile.potassium === 'deficient') {
    structuralDriverSummary =
      'Low Potassium reduces cell-wall osmotic turgor pressure needed for rapid apical root-tip extension through substrate pores.';
  } else {
    structuralDriverSummary = `Balanced NPK uptake (${nutrientEvaluation.uptakeEfficiencyPct}%) paired with ${hydraulicPreset.shortLabel} aeration sustains steady apical elongation (+${structuralGainPts.toFixed(1)} structural pts).`;
  }

  return {
    dataBasis: useTelemetryTimeline ? 'telemetry_timeline' : 'simulated_retrospective',
    provenance: 'inferred',
    basisLabel: useTelemetryTimeline
      ? `Derived from ${plantTimeline.length} logged telemetry checkpoints`
      : '28-day simulated retrospective (log ≥3 readings for plant-specific timeline)',
    meanTipGrowthRateMmDay,
    latestTipGrowthRateMmDay: latestPoint.rootTipGrowthRateMmDay,
    structuralIndexLatest: latestPoint.structuralDevelopmentIndex,
    structuralGainPts,
    pearsonR,
    sensitivityMmPer10PctNpk,
    structuralDriverSummary,
    modelNote:
      'Correlates inferred root-tip elongation (mm/day) and structural branching index (0–100) against NPK uptake efficiency across historical moisture/aeration states. Labeled inferred until direct RT-02 rhizotron time-lapse imaging is logged.',
    points,
  };
}
