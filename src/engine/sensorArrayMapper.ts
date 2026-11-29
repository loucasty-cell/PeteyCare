import * as THREE from 'three';
import { PlatformTelemetryRecord } from '../store/PlatformContext';
import { SubstrateEvaluationInput } from './botanicalScience';
import type { EpistemicOrigin } from './substratePorosityModel';

/**
 * Soil hydraulic texture presets parameterized by literature-supported saturated
 * hydraulic conductivity (K_sat in cm/h; USDA NRCS / Hillel / soilless container hydrology).
 */
export type SoilHydraulicPresetId = 'clay' | 'loam' | 'sandy_loam' | 'bark_pumice';

export interface SoilHydraulicPresetSpec {
  readonly id: SoilHydraulicPresetId;
  readonly label: string;
  readonly shortLabel: string;
  /** Representative saturated hydraulic conductivity K_sat (cm/h). */
  readonly kSatCmH: number;
  readonly kSatRangeLabel: string;
  /** Multiplier on WSU/Spomer perched water table fringe height. */
  readonly fringeMultiplier: number;
  /** Additive adjustment to substrate total porosity (%). */
  readonly porosityOffsetPct: number;
  /** Capillary water retention bias added to pore water fill fraction. */
  readonly waterRetentionBias: number;
  /** Normalized vertical Darcy percolation speed [0.15..1.0]. */
  readonly percolationVelocity01: number;
  /** Normalized lateral capillary wetting spread [0.18..0.92]. */
  readonly lateralSpread01: number;
  /** Outflow conductance multiplier through an open drainage hole [0.2..1.0]. */
  readonly drainageConductance01: number;
  /** Corresponding botanicalScience soilMixType for stratigraphy scoring. */
  readonly mappedSoilMixType: SubstrateEvaluationInput['soilMixType'];
  readonly provenance: 'literature_supported';
  readonly referenceNote: string;
}

export const SOIL_HYDRAULIC_PRESETS: Record<
  SoilHydraulicPresetId,
  SoilHydraulicPresetSpec
> = {
  clay: {
    id: 'clay',
    label: 'Clay (Low K_sat)',
    shortLabel: 'Clay',
    kSatCmH: 0.15,
    kSatRangeLabel: '0.05–0.3 cm/h',
    fringeMultiplier: 1.44,
    porosityOffsetPct: -10,
    waterRetentionBias: 0.24,
    percolationVelocity01: 0.18,
    lateralSpread01: 0.88,
    drainageConductance01: 0.26,
    mappedSoilMixType: 'standard-peat',
    provenance: 'literature_supported',
    referenceNote:
      'Fine micropores hold high capillary tension, raising the perched water table and slowing vertical percolation (USDA NRCS / Hillel).',
  },
  loam: {
    id: 'loam',
    label: 'Loam (Balanced K_sat)',
    shortLabel: 'Loam',
    kSatCmH: 1.3,
    kSatRangeLabel: '0.8–2.5 cm/h',
    fringeMultiplier: 1.0,
    porosityOffsetPct: 0,
    waterRetentionBias: 0.04,
    percolationVelocity01: 0.52,
    lateralSpread01: 0.56,
    drainageConductance01: 0.62,
    mappedSoilMixType: 'moisture-aerated',
    provenance: 'literature_supported',
    referenceNote:
      'Balanced sand-silt-clay pore distribution providing steady downward infiltration with moderate capillary water storage.',
  },
  sandy_loam: {
    id: 'sandy_loam',
    label: 'Sandy Loam (Fast K_sat)',
    shortLabel: 'Sandy Loam',
    kSatCmH: 4.8,
    kSatRangeLabel: '2.5–8.0 cm/h',
    fringeMultiplier: 0.74,
    porosityOffsetPct: 6,
    waterRetentionBias: -0.1,
    percolationVelocity01: 0.8,
    lateralSpread01: 0.34,
    drainageConductance01: 0.84,
    mappedSoilMixType: 'gritty-succulent',
    provenance: 'literature_supported',
    referenceNote:
      'Coarse mineral macropores promote rapid gravitational drainage and low capillary fringe height.',
  },
  bark_pumice: {
    id: 'bark_pumice',
    label: 'Chunky Bark / Pumice (Very High K_sat)',
    shortLabel: 'Bark-Pumice',
    kSatCmH: 18.0,
    kSatRangeLabel: '10–30 cm/h',
    fringeMultiplier: 0.56,
    porosityOffsetPct: 12,
    waterRetentionBias: -0.18,
    percolationVelocity01: 1.0,
    lateralSpread01: 0.2,
    drainageConductance01: 0.96,
    mappedSoilMixType: 'chunky-aroid',
    provenance: 'literature_supported',
    referenceNote:
      'Soilless container aroid/epiphyte matrix with preferential macropore air channels and fast free outflow.',
  },
};

export const SOIL_HYDRAULIC_PRESET_LIST: readonly SoilHydraulicPresetSpec[] = [
  SOIL_HYDRAULIC_PRESETS.clay,
  SOIL_HYDRAULIC_PRESETS.loam,
  SOIL_HYDRAULIC_PRESETS.sandy_loam,
  SOIL_HYDRAULIC_PRESETS.bark_pumice,
];

export function deriveDefaultHydraulicPreset(
  soilMixType: SubstrateEvaluationInput['soilMixType']
): SoilHydraulicPresetId {
  switch (soilMixType) {
    case 'standard-peat':
      return 'clay';
    case 'gritty-succulent':
      return 'sandy_loam';
    case 'chunky-aroid':
      return 'bark_pumice';
    case 'moisture-aerated':
    default:
      return 'loam';
  }
}

/**
 * Byte-encoded epistemic provenance codes for zero-allocation TypedArray storage.
 * Raw moisture probe output (OBSERVED_RAW_PROBE) is NEVER promoted to MEASURED_CALIBRATED_VWC.
 */
export const PROVENANCE_CODE = {
  UNKNOWN: 0,
  OBSERVED_RAW_PROBE: 1,
  MEASURED_CALIBRATED_VWC: 2,
} as const;

export type MoistureProvenanceCode =
  (typeof PROVENANCE_CODE)[keyof typeof PROVENANCE_CODE];

/**
 * Single-pass, pre-indexed TypedArray representation of an experimental
 * moisture & drainage telemetry timeline.
 * Built once per experiment/plant selection so timeline scrubbing stays O(1)
 * with zero per-scrub heap allocation.
 */
export interface CompiledSensorArraySeries {
  readonly length: number;
  readonly timestampsMs: Float64Array;
  /** Calibrated VWC or raw probe index (0-100); NaN when unrecorded. */
  readonly moisturePct: Float32Array;
  /** Per-sample PROVENANCE_CODE guaranteeing raw probe vs calibrated VWC separation. */
  readonly moistureProvenance: Uint8Array;
  /** runoffMl / waterAppliedMl clamped to [0, 1]; NaN when either input is missing or applied <= 0. */
  readonly drainageRunoffRatio: Float32Array;
  /** Recorded runoff volume in mL; NaN when unrecorded. */
  readonly runoffMl: Float32Array;
  /** Recorded water applied in mL; NaN when unrecorded. */
  readonly waterAppliedMl: Float32Array;
  /** Retained water (waterAppliedMl - runoffMl) in mL; NaN when unrecorded. */
  readonly retainedMl: Float32Array;
  readonly summary: {
    readonly moistureSampleCount: number;
    readonly calibratedVwcCount: number;
    readonly rawProbeCount: number;
    readonly drainageSampleCount: number;
    readonly meanRunoffRatio: number | null;
    readonly latestValidMoistureIndex: number;
    readonly latestValidDrainageIndex: number;
  };
}

export interface DepthMoistureSensorNode3D {
  readonly id: string;
  readonly depthLabel: 'Upper' | 'Mid-Root' | 'Deep-Fringe';
  readonly depthFraction: number;
  /** Normalized reading (0-1), null when unrecorded. */
  readonly saturation01: number | null;
  /** Percentage readout (0-100), null when unrecorded. */
  readonly readingPct: number | null;
  readonly provenance: EpistemicOrigin;
  readonly isPrimarySensor: boolean;
  readonly colorHex: number;
}

export type DrainageSensorState3D =
  | {
      readonly kind: 'open_outflow';
      readonly runoffRatio: number;
      readonly runoffMl: number;
      readonly waterAppliedMl: number | null;
      readonly retainedMl: number | null;
      readonly provenance: 'measured';
      readonly label: string;
    }
  | {
      readonly kind: 'sealed_blocked';
      readonly runoffRatio: 0;
      readonly runoffMl: number | null;
      readonly waterAppliedMl: number | null;
      readonly retainedMl: number | null;
      readonly provenance: 'observed';
      readonly label: string;
    }
  | {
      readonly kind: 'unrecorded';
      readonly runoffRatio: null;
      readonly runoffMl: null;
      readonly waterAppliedMl: number | null;
      readonly retainedMl: null;
      readonly provenance: 'unknown';
      readonly label: string;
    };

export interface DrainageStreamNode3D {
  readonly offsetX: number;
  readonly offsetZ: number;
  readonly dropY: number;
  readonly scale: number;
  readonly colorHex: number;
}

/**
 * Compact, immutable 3D scene payload produced in O(1) time from a
 * CompiledSensorArraySeries, active timeline index, and soil K_sat hydraulic preset.
 */
export interface MappedSensorArray3DState {
  readonly activeIndex: number;
  readonly seriesLength: number;
  readonly activeTimestampMs: number | null;
  readonly primaryMoisturePct: number | null;
  readonly primaryMoistureProvenance: EpistemicOrigin;
  /** Moisture delta vs previous valid sample (percentage points), null if unavailable. */
  readonly moistureDeltaPct: number | null;
  /** Drying or wetting trend derived from adjacent samples, null if unavailable. */
  readonly moistureTrend: 'wetting' | 'drying' | 'stable' | null;
  readonly hydraulicPreset: SoilHydraulicPresetSpec;
  /** Normalized Darcy infiltration velocity [0.05..1.0] driving 3D water flow streamlines. */
  readonly infiltrationVelocity01: number;
  /** Normalized lateral capillary wetting spread [0.18..0.95]. */
  readonly lateralSpread01: number;
  /** Normalized drainage outflow flux [0..1] beneath container collar. */
  readonly effectiveDrainageFlux01: number;
  /** Normalized root water-uptake flux [0.08..1.0] driving upward xylem flow particles. */
  readonly rootUptakeFlux01: number;
  readonly depthProbes: readonly DepthMoistureSensorNode3D[];
  readonly drainageState: DrainageSensorState3D;
  /** Fixed-upper-bound instanced droplet/stagnation markers beneath container base. */
  readonly drainageMarkers: readonly DrainageStreamNode3D[];
  /** Sparkline points (pre-sampled <= 48 buckets) for lightweight HUD display. */
  readonly compactMoistureSparkline: Float32Array;
  readonly compactRunoffSparkline: Float32Array;
}

export interface MapSensorFrameInput {
  readonly series: CompiledSensorArraySeries;
  readonly activeIndex: number;
  readonly hasDrainageHole: boolean;
  readonly stoneLayerCm: number;
  readonly soilHydraulicPreset?: SoilHydraulicPresetId;
}

const EMPTY_F64 = new Float64Array(0);
const EMPTY_F32 = new Float32Array(0);
const EMPTY_U8 = new Uint8Array(0);

export const EMPTY_COMPILED_SENSOR_SERIES: CompiledSensorArraySeries = {
  length: 0,
  timestampsMs: EMPTY_F64,
  moisturePct: EMPTY_F32,
  moistureProvenance: EMPTY_U8,
  drainageRunoffRatio: EMPTY_F32,
  runoffMl: EMPTY_F32,
  waterAppliedMl: EMPTY_F32,
  retainedMl: EMPTY_F32,
  summary: {
    moistureSampleCount: 0,
    calibratedVwcCount: 0,
    rawProbeCount: 0,
    drainageSampleCount: 0,
    meanRunoffRatio: null,
    latestValidMoistureIndex: -1,
    latestValidDrainageIndex: -1,
  },
};

function moistureHexForSaturation(sat01: number | null): number {
  if (sat01 === null) return 0x8b9288; // Unknown / neutral mineral gray
  if (sat01 >= 0.72) return 0x1e6c8e; // Saturated / high water-filled pore risk
  if (sat01 >= 0.45) return 0x2e86ab; // Moist capillary equilibrium
  if (sat01 >= 0.25) return 0x4f9d73; // Well-aerated moist zone
  return 0xc68a3e; // Dry substrate tension
}

function provenanceCodeToEpistemic(code: number): EpistemicOrigin {
  if (code === PROVENANCE_CODE.MEASURED_CALIBRATED_VWC) return 'measured';
  if (code === PROVENANCE_CODE.OBSERVED_RAW_PROBE) return 'observed';
  return 'unknown';
}

/**
 * Single-pass compiler converting a chronological PlatformTelemetryRecord array
 * into cache-friendly TypedArrays for zero-lag 3D scene scrubbing.
 */
export function compileExperimentalSensorSeries(
  chronologicalRecords: readonly PlatformTelemetryRecord[]
): CompiledSensorArraySeries {
  const n = chronologicalRecords.length;
  if (n === 0) return EMPTY_COMPILED_SENSOR_SERIES;

  const timestampsMs = new Float64Array(n);
  const moisturePct = new Float32Array(n);
  const moistureProvenance = new Uint8Array(n);
  const drainageRunoffRatio = new Float32Array(n);
  const runoffMl = new Float32Array(n);
  const waterAppliedMl = new Float32Array(n);
  const retainedMl = new Float32Array(n);

  let moistureSampleCount = 0;
  let calibratedVwcCount = 0;
  let rawProbeCount = 0;
  let drainageSampleCount = 0;
  let runoffRatioSum = 0;
  let latestValidMoistureIndex = -1;
  let latestValidDrainageIndex = -1;

  for (let i = 0; i < n; i++) {
    const rec = chronologicalRecords[i];
    const parsedTs = Date.parse(rec.observedAt);
    timestampsMs[i] = Number.isFinite(parsedTs) ? parsedTs : i;

    if (rec.calibratedVwcPct !== null && Number.isFinite(rec.calibratedVwcPct)) {
      moisturePct[i] = THREE.MathUtils.clamp(rec.calibratedVwcPct, 0, 100);
      moistureProvenance[i] = PROVENANCE_CODE.MEASURED_CALIBRATED_VWC;
      moistureSampleCount++;
      calibratedVwcCount++;
      latestValidMoistureIndex = i;
    } else if (
      rec.rawMoistureIndexPct !== null &&
      Number.isFinite(rec.rawMoistureIndexPct)
    ) {
      moisturePct[i] = THREE.MathUtils.clamp(rec.rawMoistureIndexPct, 0, 100);
      moistureProvenance[i] = PROVENANCE_CODE.OBSERVED_RAW_PROBE;
      moistureSampleCount++;
      rawProbeCount++;
      latestValidMoistureIndex = i;
    } else {
      moisturePct[i] = Number.NaN;
      moistureProvenance[i] = PROVENANCE_CODE.UNKNOWN;
    }

    const applied =
      rec.waterAppliedMl !== null && Number.isFinite(rec.waterAppliedMl)
        ? Math.max(0, rec.waterAppliedMl)
        : Number.NaN;
    const runoff =
      rec.runoffMl !== null && Number.isFinite(rec.runoffMl)
        ? Math.max(0, rec.runoffMl)
        : Number.NaN;

    waterAppliedMl[i] = applied;
    runoffMl[i] = runoff;

    if (!Number.isNaN(applied) && !Number.isNaN(runoff)) {
      retainedMl[i] = Math.max(0, applied - runoff);
      if (applied > 0) {
        const ratio = THREE.MathUtils.clamp(runoff / applied, 0, 1);
        drainageRunoffRatio[i] = ratio;
        runoffRatioSum += ratio;
        drainageSampleCount++;
        latestValidDrainageIndex = i;
      } else {
        drainageRunoffRatio[i] = Number.NaN;
      }
    } else {
      retainedMl[i] = Number.NaN;
      drainageRunoffRatio[i] = Number.NaN;
    }
  }

  return {
    length: n,
    timestampsMs,
    moisturePct,
    moistureProvenance,
    drainageRunoffRatio,
    runoffMl,
    waterAppliedMl,
    retainedMl,
    summary: {
      moistureSampleCount,
      calibratedVwcCount,
      rawProbeCount,
      drainageSampleCount,
      meanRunoffRatio:
        drainageSampleCount > 0 ? runoffRatioSum / drainageSampleCount : null,
      latestValidMoistureIndex,
      latestValidDrainageIndex,
    },
  };
}

/**
 * Downsamples a TypedArray series into <= maxBuckets points using stride sampling
 * so HUD micro-charts stay O(1) even for 10,000+ sensor observations.
 */
function downsampleSeries(source: Float32Array, maxBuckets = 40): Float32Array {
  const n = source.length;
  if (n <= maxBuckets) return source;
  const out = new Float32Array(maxBuckets);
  const stride = (n - 1) / (maxBuckets - 1);
  for (let i = 0; i < maxBuckets; i++) {
    out[i] = source[Math.round(i * stride)];
  }
  return out;
}

/**
 * O(1) mapper transforming the active frame of a CompiledSensorArraySeries
 * and selected soil hydraulic conductivity coefficient (K_sat) into 3D scene
 * moisture probe nodes, drainage outflow markers, and percolation/uptake flux metrics.
 * Never fabricates measured telemetry; marks K_sat-driven depth adaptations as `inferred`.
 */
export function mapSensorArrayFrameTo3D(
  input: MapSensorFrameInput
): MappedSensorArray3DState {
  const {
    series,
    activeIndex,
    hasDrainageHole,
    stoneLayerCm,
    soilHydraulicPreset = 'loam',
  } = input;
  const hydraulicPreset = SOIL_HYDRAULIC_PRESETS[soilHydraulicPreset];
  const compactMoistureSparkline = downsampleSeries(series.moisturePct, 40);
  const compactRunoffSparkline = downsampleSeries(series.drainageRunoffRatio, 40);

  const stoneFringeBoost = stoneLayerCm > 0 ? Math.min(0.18, stoneLayerCm * 0.03) : 0;
  const sealedBoost = hasDrainageHole ? 0 : 0.16;

  // Hydraulic conductivity adaptation: low K_sat (clay) slows vertical drainage, retains higher
  // upper & deep capillary moisture, and widens lateral wetting; high K_sat (sandy loam / bark)
  // drains upper pores quickly and drives crisp vertical percolation.
  const kSatNorm = THREE.MathUtils.clamp(
    Math.log10(hydraulicPreset.kSatCmH / 0.1) / Math.log10(200),
    0,
    1
  );
  const stoneImpedance = stoneLayerCm > 0 ? 0.82 : 1.0;
  const infiltrationVelocity01 = THREE.MathUtils.clamp(
    hydraulicPreset.percolationVelocity01 * stoneImpedance * (hasDrainageHole ? 1.0 : 0.42),
    0.08,
    1.0
  );
  const lateralSpread01 = THREE.MathUtils.clamp(
    hydraulicPreset.lateralSpread01 + (stoneLayerCm > 0 ? 0.1 : 0) + (hasDrainageHole ? 0 : 0.14),
    0.18,
    0.96
  );

  if (series.length === 0) {
    // Sandbox / unlinked mode: render K_sat-adapted inferred profile so soil-type toggling
    // immediately demonstrates clay vs loam vs sandy loam moisture & flow dynamics.
    const simBaseSat = THREE.MathUtils.clamp(
      0.46 + hydraulicPreset.waterRetentionBias + sealedBoost * 0.6,
      0.16,
      0.92
    );
    const simUpperSat = THREE.MathUtils.clamp(
      simBaseSat - (0.06 + kSatNorm * 0.16),
      0.08,
      0.94
    );
    const simDeepSat = THREE.MathUtils.clamp(
      simBaseSat + 0.12 + (1 - kSatNorm) * 0.14 + stoneFringeBoost + sealedBoost,
      0.14,
      0.98
    );
    const simRunoffRatio = hasDrainageHole
      ? THREE.MathUtils.clamp(hydraulicPreset.drainageConductance01 * 0.45, 0.08, 0.55)
      : 0;
    const simOutflowMl = hasDrainageHole ? Math.round(simRunoffRatio * 180) : 0;
    const effectiveDrainageFlux01 = hasDrainageHole
      ? THREE.MathUtils.clamp(hydraulicPreset.drainageConductance01 * stoneImpedance, 0.12, 1.0)
      : 0;
    const aerationFactor = THREE.MathUtils.clamp(1.15 - simDeepSat * 0.85, 0.14, 1.0);
    const rootUptakeFlux01 = THREE.MathUtils.clamp(
      Math.min(1, simBaseSat * 1.45) * aerationFactor * (0.55 + kSatNorm * 0.45),
      0.1,
      0.95
    );

    return {
      activeIndex: 0,
      seriesLength: 0,
      activeTimestampMs: null,
      primaryMoisturePct: null,
      primaryMoistureProvenance: 'unknown',
      moistureDeltaPct: null,
      moistureTrend: null,
      hydraulicPreset,
      infiltrationVelocity01,
      lateralSpread01,
      effectiveDrainageFlux01,
      rootUptakeFlux01,
      depthProbes: [
        {
          id: 'probe-upper',
          depthLabel: 'Upper',
          depthFraction: 0.24,
          saturation01: simUpperSat,
          readingPct: Math.round(simUpperSat * 100),
          provenance: 'inferred',
          isPrimarySensor: false,
          colorHex: moistureHexForSaturation(simUpperSat),
        },
        {
          id: 'probe-mid',
          depthLabel: 'Mid-Root',
          depthFraction: 0.54,
          saturation01: simBaseSat,
          readingPct: Math.round(simBaseSat * 100),
          provenance: 'inferred',
          isPrimarySensor: true,
          colorHex: moistureHexForSaturation(simBaseSat),
        },
        {
          id: 'probe-deep',
          depthLabel: 'Deep-Fringe',
          depthFraction: 0.84,
          saturation01: simDeepSat,
          readingPct: Math.round(simDeepSat * 100),
          provenance: 'inferred',
          isPrimarySensor: false,
          colorHex: moistureHexForSaturation(simDeepSat),
        },
      ],
      drainageState: hasDrainageHole
        ? {
            kind: 'unrecorded',
            runoffRatio: null,
            runoffMl: null,
            waterAppliedMl: null,
            retainedMl: null,
            provenance: 'unknown',
            label: `Simulated ${hydraulicPreset.shortLabel} outflow (K_sat ${hydraulicPreset.kSatCmH} cm/h)`,
          }
        : {
            kind: 'sealed_blocked',
            runoffRatio: 0,
            runoffMl: 0,
            waterAppliedMl: null,
            retainedMl: null,
            provenance: 'observed',
            label: 'Sealed base — zero outflow path',
          },
      drainageMarkers: hasDrainageHole
        ? buildOpenOutflowDropletMarkers(simRunoffRatio, simOutflowMl)
        : buildBlockedDrainageRingMarkers(),
      compactMoistureSparkline,
      compactRunoffSparkline,
    };
  }

  const idx = Math.max(0, Math.min(activeIndex, series.length - 1));
  const rawMoisture = series.moisturePct[idx];
  const hasMoisture = !Number.isNaN(rawMoisture);
  const primaryMoisturePct = hasMoisture ? Number(rawMoisture.toFixed(1)) : null;
  const primaryMoistureProvenance = hasMoisture
    ? provenanceCodeToEpistemic(series.moistureProvenance[idx])
    : 'unknown';

  // Walk backwards at most 8 samples for O(1)-bounded previous reading delta
  let moistureDeltaPct: number | null = null;
  let moistureTrend: 'wetting' | 'drying' | 'stable' | null = null;
  if (hasMoisture && idx > 0) {
    const searchFloor = Math.max(0, idx - 8);
    for (let prev = idx - 1; prev >= searchFloor; prev--) {
      const prevVal = series.moisturePct[prev];
      if (!Number.isNaN(prevVal)) {
        const delta = Number((rawMoisture - prevVal).toFixed(1));
        moistureDeltaPct = delta;
        moistureTrend =
          delta > 1.5 ? 'wetting' : delta < -1.5 ? 'drying' : 'stable';
        break;
      }
    }
  }

  // Build 3-tier vertical moisture sensor array profile adapted to K_sat:
  // Mid-Root carries the direct recorded sensor value (measured/observed);
  // Upper and Deep-Fringe reflect K_sat-governed capillary gradient & perched fringe (tagged `inferred`).
  const baseSat01 = hasMoisture ? THREE.MathUtils.clamp(rawMoisture / 100, 0, 1) : null;
  const clayRetentionLift = hydraulicPreset.waterRetentionBias * 0.48;

  const upperSat01 =
    baseSat01 !== null
      ? THREE.MathUtils.clamp(
          baseSat01 -
            (0.05 + kSatNorm * 0.18) +
            clayRetentionLift +
            (moistureTrend === 'wetting' ? 0.08 : 0),
          0.04,
          0.98
        )
      : null;
  const deepSat01 =
    baseSat01 !== null
      ? THREE.MathUtils.clamp(
          baseSat01 +
            0.1 +
            (1 - kSatNorm) * 0.16 +
            stoneFringeBoost +
            sealedBoost,
          0.08,
          0.99
        )
      : null;

  const depthProbes: DepthMoistureSensorNode3D[] = [
    {
      id: 'probe-upper',
      depthLabel: 'Upper',
      depthFraction: 0.24,
      saturation01: upperSat01,
      readingPct: upperSat01 !== null ? Math.round(upperSat01 * 100) : null,
      provenance: upperSat01 !== null ? 'inferred' : 'unknown',
      isPrimarySensor: false,
      colorHex: moistureHexForSaturation(upperSat01),
    },
    {
      id: 'probe-mid',
      depthLabel: 'Mid-Root',
      depthFraction: 0.54,
      saturation01: baseSat01,
      readingPct: primaryMoisturePct,
      provenance: primaryMoistureProvenance,
      isPrimarySensor: true,
      colorHex: moistureHexForSaturation(baseSat01),
    },
    {
      id: 'probe-deep',
      depthLabel: 'Deep-Fringe',
      depthFraction: 0.84,
      saturation01: deepSat01,
      readingPct: deepSat01 !== null ? Math.round(deepSat01 * 100) : null,
      provenance: deepSat01 !== null ? 'inferred' : 'unknown',
      isPrimarySensor: false,
      colorHex: moistureHexForSaturation(deepSat01),
    },
  ];

  // Drainage sensor channel resolution
  const recRunoff = series.runoffMl[idx];
  const recApplied = series.waterAppliedMl[idx];
  const recRetained = series.retainedMl[idx];
  const recRatio = series.drainageRunoffRatio[idx];

  const waterAppliedMl = !Number.isNaN(recApplied) ? Math.round(recApplied) : null;
  const runoffMl = !Number.isNaN(recRunoff) ? Math.round(recRunoff) : null;
  const retainedMl = !Number.isNaN(recRetained) ? Math.round(recRetained) : null;

  let drainageState: DrainageSensorState3D;
  let drainageMarkers: DrainageStreamNode3D[];

  if (!hasDrainageHole) {
    drainageState = {
      kind: 'sealed_blocked',
      runoffRatio: 0,
      runoffMl: 0,
      waterAppliedMl,
      retainedMl: waterAppliedMl,
      provenance: 'observed',
      label: 'Sealed base — outflow blocked (hypoxia risk)',
    };
    drainageMarkers = buildBlockedDrainageRingMarkers();
  } else if (!Number.isNaN(recRatio) && runoffMl !== null) {
    drainageState = {
      kind: 'open_outflow',
      runoffRatio: recRatio,
      runoffMl,
      waterAppliedMl,
      retainedMl,
      provenance: 'measured',
      label: `${Math.round(recRatio * 100)}% runoff fraction (${runoffMl} mL outflow)`,
    };
    drainageMarkers = buildOpenOutflowDropletMarkers(
      THREE.MathUtils.clamp(recRatio * (0.65 + hydraulicPreset.drainageConductance01 * 0.55), 0.08, 1),
      runoffMl
    );
  } else if (runoffMl !== null && runoffMl > 0) {
    const inferredRatio = THREE.MathUtils.clamp(runoffMl / 250, 0.08, 0.85);
    drainageState = {
      kind: 'open_outflow',
      runoffRatio: inferredRatio,
      runoffMl,
      waterAppliedMl,
      retainedMl,
      provenance: 'measured',
      label: `${runoffMl} mL measured outflow`,
    };
    drainageMarkers = buildOpenOutflowDropletMarkers(inferredRatio, runoffMl);
  } else {
    drainageState = {
      kind: 'unrecorded',
      runoffRatio: null,
      runoffMl: null,
      waterAppliedMl,
      retainedMl: null,
      provenance: 'unknown',
      label:
        waterAppliedMl !== null
          ? `${waterAppliedMl} mL applied · runoff unrecorded`
          : `Drainage unrecorded · K_sat ${hydraulicPreset.kSatCmH} cm/h`,
    };
    drainageMarkers = buildOpenOutflowDropletMarkers(
      hydraulicPreset.drainageConductance01 * 0.35,
      Math.round(hydraulicPreset.drainageConductance01 * 90)
    );
  }

  const effectiveDrainageFlux01 = !hasDrainageHole
    ? 0
    : drainageState.kind === 'open_outflow'
      ? THREE.MathUtils.clamp(
          (0.35 + drainageState.runoffRatio * 0.65) *
            hydraulicPreset.drainageConductance01 *
            stoneImpedance,
          0.1,
          1.0
        )
      : THREE.MathUtils.clamp(
          hydraulicPreset.drainageConductance01 * 0.6 * stoneImpedance,
          0.08,
          0.92
        );

  const satForUptake = baseSat01 ?? 0.45;
  const deepForAeration = deepSat01 ?? 0.55;
  const aerationHealth = THREE.MathUtils.clamp(1.18 - deepForAeration * 0.88, 0.12, 1.0);
  const waterAvailability = THREE.MathUtils.clamp(satForUptake * 1.5, 0.12, 1.0);
  const rootUptakeFlux01 = THREE.MathUtils.clamp(
    waterAvailability * aerationHealth * (0.48 + kSatNorm * 0.52),
    0.08,
    0.98
  );

  return {
    activeIndex: idx,
    seriesLength: series.length,
    activeTimestampMs: series.timestampsMs[idx],
    primaryMoisturePct,
    primaryMoistureProvenance,
    moistureDeltaPct,
    moistureTrend,
    hydraulicPreset,
    infiltrationVelocity01,
    lateralSpread01,
    effectiveDrainageFlux01,
    rootUptakeFlux01,
    depthProbes,
    drainageState,
    drainageMarkers,
    compactMoistureSparkline,
    compactRunoffSparkline,
  };
}

function buildOpenOutflowDropletMarkers(
  runoffRatio: number,
  runoffMl: number
): DrainageStreamNode3D[] {
  const count = Math.min(18, Math.max(4, Math.round(4 + runoffRatio * 14)));
  const markers: DrainageStreamNode3D[] = [];
  const magnitudeScale = THREE.MathUtils.clamp(0.75 + runoffMl / 160, 0.75, 1.45);
  for (let i = 0; i < count; i++) {
    const t = i / count;
    const angle = i * 2.39996; // Golden angle spiral for clean distribution beneath drainage collar
    const radial = 0.03 + Math.sqrt(t) * 0.11;
    markers.push({
      offsetX: Math.cos(angle) * radial,
      offsetZ: Math.sin(angle) * radial,
      dropY: -0.02 - t * 0.14,
      scale: (0.85 - t * 0.3) * magnitudeScale,
      colorHex: runoffRatio > 0.35 ? 0x1e6c8e : 0x3b95ba,
    });
  }
  return markers;
}

function buildBlockedDrainageRingMarkers(): DrainageStreamNode3D[] {
  const count = 12;
  const markers: DrainageStreamNode3D[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    markers.push({
      offsetX: Math.cos(angle) * 0.24,
      offsetZ: Math.sin(angle) * 0.24,
      dropY: 0.012,
      scale: 0.9,
      colorHex: 0x8f241e,
    });
  }
  return markers;
}
