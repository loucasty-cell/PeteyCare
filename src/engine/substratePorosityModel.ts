import * as THREE from 'three';
import {
  SubstrateEvaluationInput,
  SubstrateEvaluationResult,
} from './botanicalScience';
import { CarbonMaterialType } from '../types/annotation';
import { LeafShape } from '../types/lab';
import {
  PlatformExperiment,
  PlatformPlantInstance,
  PlatformTelemetryRecord,
} from '../store/PlatformContext';
import {
  SOIL_HYDRAULIC_PRESETS,
  SoilHydraulicPresetId,
} from './sensorArrayMapper';

export type EpistemicOrigin =
  | 'measured'
  | 'observed'
  | 'literature_supported'
  | 'inferred'
  | 'unknown';

export type TelemetryMoistureReading =
  | {
      kind: 'calibrated_vwc';
      pct: number;
      provenance: 'measured';
      label: string;
    }
  | {
      kind: 'raw_probe';
      pct: number;
      provenance: 'observed';
      label: string;
    }
  | {
      kind: 'simulated_moisture';
      pct: number;
      provenance: 'inferred';
      label: string;
    }
  | {
      kind: 'unrecorded';
      pct: null;
      provenance: 'unknown';
      label: string;
    };

export type ExperimentTelemetryBinding =
  | {
      mode: 'telemetry';
      experiment: PlatformExperiment | null;
      plant: PlatformPlantInstance;
      record: PlatformTelemetryRecord | null;
      timelineIndex: number;
      timelineLength: number;
    }
  | {
      mode: 'sandbox';
    };

export type RootArchetypeId =
  | 'hemiepiphytic_dimorphic'
  | 'nodal_fibrous'
  | 'rhizomatous_creeping'
  | 'tuberous_storage'
  | 'succulent_shallow_fibrous'
  | 'clustered_palm_adventitious'
  | 'woody_structural_anchor';

export interface RootArchetypeSpec {
  readonly id: RootArchetypeId;
  readonly label: string;
  readonly defaultEnvelopeFrac: number;
}

export type RootDepthTelemetryReading =
  | {
      readonly kind: 'telemetry_measured';
      readonly depthCm: number;
      readonly potHeightCm: number;
      readonly depthRatioOfPot: number;
      readonly provenance: 'measured';
      readonly source: 'telemetry_note' | 'experiment_metrics' | 'plant_record';
      readonly label: string;
    }
  | {
      readonly kind: 'sandbox_override';
      readonly depthCm: number;
      readonly potHeightCm: number;
      readonly depthRatioOfPot: number;
      readonly provenance: 'inferred';
      readonly source: 'manual_slider';
      readonly label: string;
    }
  | {
      readonly kind: 'unmeasured_archetype_baseline';
      readonly depthCm: null;
      readonly potHeightCm: number;
      readonly depthRatioOfPot: number;
      readonly provenance: 'unknown';
      readonly source: 'rt02_pending';
      readonly label: string;
    };

export interface PoreNode {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  colorHex: number;
}

/**
 * Primitive CylinderGeometry instance for an internode root branch segment.
 * Oriented from start -> end via unit quaternion (qx, qy, qz, qw).
 */
export interface RootSegmentPrimitive {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly qx: number;
  readonly qy: number;
  readonly qz: number;
  readonly qw: number;
  readonly length: number;
  readonly radius: number;
  readonly order: 0 | 1 | 2 | 3;
  readonly isHypoxic: boolean;
  readonly colorHex: number;
}

/**
 * Primitive SphereGeometry instance for nodal branch forks, rhizome collars,
 * and swollen subterranean storage tubers (e.g., Zamioculcas).
 */
export interface RootJointPrimitive {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly scaleZ: number;
  readonly isStorageOrgan: boolean;
  readonly isHypoxic: boolean;
  readonly colorHex: number;
}

/**
 * Primitive ConeGeometry instance for terminal apical meristem root tips.
 */
export interface RootTipPrimitive {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly qx: number;
  readonly qy: number;
  readonly qz: number;
  readonly qw: number;
  readonly length: number;
  readonly radius: number;
  readonly isHypoxic: boolean;
  readonly colorHex: number;
}

export interface RootPrimitiveArchitecture {
  readonly archetype: RootArchetypeSpec;
  readonly depthReading: RootDepthTelemetryReading;
  readonly deepestTipY: number;
  readonly maxDepthWorld: number;
  readonly segments: readonly RootSegmentPrimitive[];
  readonly joints: readonly RootJointPrimitive[];
  readonly apicalTips: readonly RootTipPrimitive[];
  readonly primaryCount: number;
  readonly hypoxicTipCount: number;
  readonly totalTipCount: number;
}

export interface SubstratePorosityModel {
  // Container geometry in Three.js world units (1 unit ~ 12 cm visual scale)
  potH: number;
  outerBottomR: number;
  outerTopR: number;
  innerBottomR: number;
  innerTopR: number;
  baseFloorY: number;
  interiorH: number;
  cutawayStart: number;
  cutawayLength: number;
  stoneH: number;
  carbonH: number;
  soilBottomY: number;
  soilH: number;
  soilTopY: number;
  fringeBottomY: number;
  fringeH: number;
  fringeTopY: number;
  radiusAtY: (y: number) => number;

  // Epistemically honest biophysical porosity & telemetry metrics
  moistureReading: TelemetryMoistureReading;
  rootDepthReading: RootDepthTelemetryReading;
  modeledTotalPorosityPct: number;
  modeledAirPoreSharePct: number;
  modeledWaterPoreSharePct: number;
  solidMatrixSharePct: number;
  retainedWaterMl: number | null;
  gravimetricDeltaG: number | null;
  vpdKpa: number | null;
  hypoxicBranchCount: number;
  totalBranchCount: number;
  hypoxicRootPct: number;

  // Deterministic 3D instance clouds & primitive-mesh branching root archetype
  airPores: PoreNode[];
  waterPores: PoreNode[];
  stonePebbles: PoreNode[];
  carbonChunks: PoreNode[];
  rootArchitecture: RootPrimitiveArchitecture;
}

export interface DerivePorosityModelInput {
  speciesId: string;
  leafShape: LeafShape;
  potHeightCm: number;
  stoneLayerCm: number;
  carbonLayerCm: number;
  carbonMaterial: CarbonMaterialType;
  hasDrainageHole: boolean;
  soilMixType: SubstrateEvaluationInput['soilMixType'];
  compactionLevel: SubstrateEvaluationInput['compactionLevel'];
  stratEval: SubstrateEvaluationResult;
  telemetryRecord: PlatformTelemetryRecord | null;
  /** Optional pre-resolved experimental or counterfactual root-depth telemetry. */
  rootDepthReading?: RootDepthTelemetryReading | null;
  /** Optional soil hydraulic conductivity preset (clay / loam / sandy_loam / bark_pumice). */
  soilHydraulicPreset?: SoilHydraulicPresetId | null;
  /** Optional simulated counterfactual surface moisture % (0-100) from the diffusion slider (strictly tagged inferred). */
  simulatedMoisturePct?: number | null;
}

const CUTAWAY_START = Math.PI * 0.25;
const CUTAWAY_LENGTH = Math.PI * 1.5;

const SUBSTRATE_BASE_POROSITY: Record<
  SubstrateEvaluationInput['soilMixType'],
  { totalPorosityPct: number; baselineFringeFrac: number }
> = {
  'chunky-aroid': { totalPorosityPct: 68, baselineFringeFrac: 0.14 },
  'gritty-succulent': { totalPorosityPct: 62, baselineFringeFrac: 0.12 },
  'moisture-aerated': { totalPorosityPct: 60, baselineFringeFrac: 0.21 },
  'standard-peat': { totalPorosityPct: 48, baselineFringeFrac: 0.30 },
};

const COMPACTION_POROSITY_MULTIPLIER: Record<
  SubstrateEvaluationInput['compactionLevel'],
  number
> = {
  loose: 1.0,
  moderate: 0.86,
  compacted: 0.68,
};

/**
 * Pure deterministic linear congruential PRNG so 3D pore spaces, stones,
 * and root branching remain reproducible across renders with zero jitter.
 */
function createSeededRng(initialSeed: number): () => number {
  let state = initialSeed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function hashStringSeed(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Normalizes Cloud SQL plant_instances.substrate_mix strings into the canonical
 * hydrology engine union without silent mislabeling.
 */
export function normalizeSubstrateMix(
  rawMix: string | null | undefined
): SubstrateEvaluationInput['soilMixType'] {
  const hay = (rawMix ?? '').toLowerCase();
  if (/succulent|grit|pumice|cactus|mineral/.test(hay)) return 'gritty-succulent';
  if (/aroid|bark|chunk|orchid|perlite/.test(hay)) return 'chunky-aroid';
  if (/peat|dense|potting|compact/.test(hay)) return 'standard-peat';
  return 'moisture-aerated';
}

/**
 * Normalizes Cloud SQL plant_instances.carbon_material strings into the strict
 * CarbonMaterialType union (preserving explicit separation of charcoal, activated
 * carbon, and uniformly blended biochar).
 */
export function normalizeCarbonMaterial(
  rawCarbon: string | null | undefined
): CarbonMaterialType {
  const hay = (rawCarbon ?? '').toLowerCase().trim();
  if (hay === 'horticultural_charcoal') return 'horticultural_charcoal';
  if (hay === 'activated_carbon') return 'activated_carbon';
  if (hay === 'biochar_amended') return 'biochar_amended';
  return 'none';
}

/**
 * Extracts an epistemically labeled moisture reading from a registered telemetry record.
 * Raw capacitive probe outputs are NEVER upgraded to calibrated VWC.
 */
export function extractMoistureReading(
  record: PlatformTelemetryRecord | null
): TelemetryMoistureReading {
  if (!record) {
    return {
      kind: 'unrecorded',
      pct: null,
      provenance: 'unknown',
      label: 'No telemetry linked (sandbox default)',
    };
  }
  if (record.calibratedVwcPct !== null && Number.isFinite(record.calibratedVwcPct)) {
    return {
      kind: 'calibrated_vwc',
      pct: THREE.MathUtils.clamp(record.calibratedVwcPct, 0, 100),
      provenance: 'measured',
      label: `${record.calibratedVwcPct.toFixed(1)}% calibrated VWC (measured)`,
    };
  }
  if (
    record.rawMoistureIndexPct !== null &&
    Number.isFinite(record.rawMoistureIndexPct)
  ) {
    return {
      kind: 'raw_probe',
      pct: THREE.MathUtils.clamp(record.rawMoistureIndexPct, 0, 100),
      provenance: 'observed',
      label: `${record.rawMoistureIndexPct.toFixed(0)}% raw probe index (uncalibrated)`,
    };
  }
  return {
    kind: 'unrecorded',
    pct: null,
    provenance: 'unknown',
    label: 'Moisture reading null in telemetry record',
  };
}

function computeVpdFallback(record: PlatformTelemetryRecord | null): number | null {
  if (!record) return null;
  if (record.vpdKpa !== null && Number.isFinite(record.vpdKpa)) {
    return Number(record.vpdKpa.toFixed(2));
  }
  if (record.tempC !== null && record.humidityPct !== null) {
    const svp = 0.6108 * Math.exp((17.27 * record.tempC) / (record.tempC + 237.3));
    return Number((svp * (1 - record.humidityPct / 100)).toFixed(2));
  }
  return null;
}

/**
 * Maps each species in PeteyCare's botanical taxonomy to its structural indoor
 * root archetype (consistent with botanicalScience.ts rootArchitecture classifications).
 */
export function resolveRootArchetype(
  speciesId: string,
  leafShape: LeafShape
): RootArchetypeSpec {
  const key = speciesId.toLowerCase();
  if (key === 'monstera' || leafShape === 'split') {
    return {
      id: 'hemiepiphytic_dimorphic',
      label: 'Hemiepiphytic dimorphic (thick subterranean + adventitious collar)',
      defaultEnvelopeFrac: 0.72,
    };
  }
  if (key === 'zz') {
    return {
      id: 'tuberous_storage',
      label: 'Tuberous rhizome storage organs + fine terminal feeders',
      defaultEnvelopeFrac: 0.56,
    };
  }
  if (key === 'snake' || leafShape === 'spear') {
    return {
      id: 'rhizomatous_creeping',
      label: 'Horizontal creeping rhizomes + short anchor roots',
      defaultEnvelopeFrac: 0.46,
    };
  }
  if (key === 'succulent' || leafShape === 'rosette') {
    return {
      id: 'succulent_shallow_fibrous',
      label: 'Shallow spreading succulent fibrous web',
      defaultEnvelopeFrac: 0.38,
    };
  }
  if (key === 'areca_palm' || leafShape === 'palm') {
    return {
      id: 'clustered_palm_adventitious',
      label: 'Adventitious clustered fibrous palm crown',
      defaultEnvelopeFrac: 0.76,
    };
  }
  if (key === 'fiddle_leaf' || leafShape === 'fiddle') {
    return {
      id: 'woody_structural_anchor',
      label: 'Woody structural anchor trunks + peripheral feeder hairs',
      defaultEnvelopeFrac: 0.78,
    };
  }
  return {
    id: 'nodal_fibrous',
    label: 'Multi-order nodal & fibrous branching network',
    defaultEnvelopeFrac: 0.66,
  };
}

const ROOT_DEPTH_NOTE_REGEX =
  /(?:max[_\s-]?)?(?:root[_\s-]?depth(?:[_\s-]?cm)?|rhizovision[_\s-]?depth)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(?:cm)?/i;

function parseRootDepthCmFromNote(note: string | null | undefined): number | null {
  if (!note) return null;
  const match = ROOT_DEPTH_NOTE_REGEX.exec(note);
  if (!match) return null;
  const val = Number(match[1]);
  return Number.isFinite(val) && val > 0.5 && val <= 120 ? Number(val.toFixed(1)) : null;
}

function parseRootDepthCmFromMetrics(
  metrics: Record<string, unknown> | null | undefined
): number | null {
  if (!metrics || typeof metrics !== 'object') return null;
  const candidateKeys = [
    'measuredRootDepthCm',
    'rootDepthCm',
    'maxRootDepthCm',
    'root_depth_cm',
    'max_root_depth_cm',
  ];
  for (const key of candidateKeys) {
    const raw = metrics[key];
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0.5 && raw <= 120) {
      return Number(raw.toFixed(1));
    }
    if (typeof raw === 'string' && raw.trim() !== '') {
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0.5 && n <= 120) {
        return Number(n.toFixed(1));
      }
    }
  }
  return null;
}

export interface ResolveRootDepthTelemetryInput {
  speciesId: string;
  leafShape: LeafShape;
  potHeightCm: number;
  activeTelemetryRecord: PlatformTelemetryRecord | null;
  plantTimeline?: readonly PlatformTelemetryRecord[];
  boundPlant?: PlatformPlantInstance | null;
  experiments?: readonly PlatformExperiment[];
  activeExperiment?: PlatformExperiment | null;
  manualRootDepthCm?: number | null;
}

/**
 * Epistemically strict resolver for experimental root-depth telemetry (RT-02).
 * Inspects registered telemetry notes, linked root_morphology experiment metrics,
 * and plant instance logs before falling back to an explicit unknown/RT-02-pending state.
 */
export function resolveRootDepthTelemetry(
  input: ResolveRootDepthTelemetryInput
): RootDepthTelemetryReading {
  const {
    speciesId,
    leafShape,
    potHeightCm,
    activeTelemetryRecord,
    plantTimeline = [],
    boundPlant = null,
    experiments = [],
    activeExperiment = null,
    manualRootDepthCm = null,
  } = input;

  const safePotHeightCm = Math.max(6, potHeightCm);
  const archetype = resolveRootArchetype(speciesId, leafShape);

  // 1. Direct measurement on the active telemetry observation
  const activeNoteDepth = parseRootDepthCmFromNote(activeTelemetryRecord?.notes);
  if (activeNoteDepth !== null) {
    const ratio = THREE.MathUtils.clamp(activeNoteDepth / safePotHeightCm, 0.12, 0.96);
    return {
      kind: 'telemetry_measured',
      depthCm: activeNoteDepth,
      potHeightCm: safePotHeightCm,
      depthRatioOfPot: ratio,
      provenance: 'measured',
      source: 'telemetry_note',
      label: `${activeNoteDepth.toFixed(1)} cm / ${safePotHeightCm} cm pot (measured · telemetry)`,
    };
  }

  // 2. Most recent root-depth reading logged earlier in the same plant's timeline
  if (plantTimeline.length > 0) {
    for (let i = plantTimeline.length - 1; i >= 0; i--) {
      const histDepth = parseRootDepthCmFromNote(plantTimeline[i].notes);
      if (histDepth !== null) {
        const ratio = THREE.MathUtils.clamp(histDepth / safePotHeightCm, 0.12, 0.96);
        return {
          kind: 'telemetry_measured',
          depthCm: histDepth,
          potHeightCm: safePotHeightCm,
          depthRatioOfPot: ratio,
          provenance: 'measured',
          source: 'telemetry_note',
          label: `${histDepth.toFixed(1)} cm / ${safePotHeightCm} cm pot (measured · timeline)`,
        };
      }
    }
  }

  // 3. Linked root_morphology experiment metricsJson for this plant instance
  const candidateExperiments: PlatformExperiment[] = [];
  if (activeExperiment) candidateExperiments.push(activeExperiment);
  if (boundPlant) {
    for (const exp of experiments) {
      if (
        exp.id !== activeExperiment?.id &&
        (exp.plantInstanceId === boundPlant.id || exp.protocolType === 'root_morphology')
      ) {
        candidateExperiments.push(exp);
      }
    }
  }
  for (const exp of candidateExperiments) {
    const expDepth = parseRootDepthCmFromMetrics(exp.metricsJson);
    if (expDepth !== null) {
      const ratio = THREE.MathUtils.clamp(expDepth / safePotHeightCm, 0.12, 0.96);
      return {
        kind: 'telemetry_measured',
        depthCm: expDepth,
        potHeightCm: safePotHeightCm,
        depthRatioOfPot: ratio,
        provenance: 'measured',
        source: 'experiment_metrics',
        label: `${expDepth.toFixed(1)} cm / ${safePotHeightCm} cm pot (measured · ${exp.code})`,
      };
    }
  }

  // 4. Plant instance registration notes (e.g., repotting RT-02 caliper measurement)
  const plantNoteDepth = parseRootDepthCmFromNote(boundPlant?.notes);
  if (plantNoteDepth !== null) {
    const ratio = THREE.MathUtils.clamp(plantNoteDepth / safePotHeightCm, 0.12, 0.96);
    return {
      kind: 'telemetry_measured',
      depthCm: plantNoteDepth,
      potHeightCm: safePotHeightCm,
      depthRatioOfPot: ratio,
      provenance: 'measured',
      source: 'plant_record',
      label: `${plantNoteDepth.toFixed(1)} cm / ${safePotHeightCm} cm pot (measured · plant log)`,
    };
  }

  // 5. Explicit counterfactual manual root-depth simulation in sandbox mode
  if (manualRootDepthCm !== null && Number.isFinite(manualRootDepthCm) && manualRootDepthCm > 0) {
    const clampedCm = Number(
      THREE.MathUtils.clamp(manualRootDepthCm, 2, safePotHeightCm).toFixed(1)
    );
    const ratio = THREE.MathUtils.clamp(clampedCm / safePotHeightCm, 0.12, 0.96);
    return {
      kind: 'sandbox_override',
      depthCm: clampedCm,
      potHeightCm: safePotHeightCm,
      depthRatioOfPot: ratio,
      provenance: 'inferred',
      source: 'manual_slider',
      label: `${clampedCm.toFixed(1)} cm / ${safePotHeightCm} cm pot (simulated counterfactual)`,
    };
  }

  // 6. Scientifically honest unknown baseline — never fabricates a measured depth
  return {
    kind: 'unmeasured_archetype_baseline',
    depthCm: null,
    potHeightCm: safePotHeightCm,
    depthRatioOfPot: archetype.defaultEnvelopeFrac,
    provenance: 'unknown',
    source: 'rt02_pending',
    label: `Unmeasured (RT-02 pending) · ${Math.round(archetype.defaultEnvelopeFrac * 100)}% archetype envelope`,
  };
}

/**
 * Pure biophysical derivation powering the React Three Fiber Substrate Porosity
 * & Root Architecture Chamber. Every coordinate, pore occupancy ratio, perched
 * water table boundary, and root hypoxia classification is deterministically computed here.
 */
export function deriveSubstratePorosityModel(
  input: DerivePorosityModelInput
): SubstratePorosityModel {
  const {
    speciesId,
    leafShape,
    potHeightCm,
    stoneLayerCm,
    carbonMaterial,
    hasDrainageHole,
    soilMixType,
    compactionLevel,
    stratEval,
    telemetryRecord,
    soilHydraulicPreset = null,
    simulatedMoisturePct = null,
  } = input;

  const hydraulicSpec = soilHydraulicPreset
    ? SOIL_HYDRAULIC_PRESETS[soilHydraulicPreset]
    : null;

  const potH = THREE.MathUtils.clamp(0.96 + (potHeightCm / 40) * 0.88, 1.15, 1.84);
  const outerBottomR = 0.72;
  const outerTopR = 0.96;
  const wallThickness = 0.075;
  const innerBottomR = outerBottomR - wallThickness;
  const innerTopR = outerTopR - wallThickness;
  const baseFloorY = 0.09;
  const interiorH = potH - baseFloorY - 0.06;

  const stoneFrac = THREE.MathUtils.clamp(stratEval.stoneLayerPct / 100, 0, 0.45);
  const carbonFrac = THREE.MathUtils.clamp(stratEval.carbonLayerPct / 100, 0, 0.25);
  const stoneH = stoneFrac * interiorH;
  const carbonH =
    carbonMaterial === 'horticultural_charcoal' || carbonMaterial === 'activated_carbon'
      ? carbonFrac * interiorH
      : 0;

  const soilBottomY = baseFloorY + stoneH + carbonH;
  const soilH = Math.max(0.28, baseFloorY + interiorH - soilBottomY);
  const soilTopY = soilBottomY + soilH;

  const radiusAtY = (y: number): number =>
    THREE.MathUtils.lerp(
      innerBottomR - 0.02,
      innerTopR - 0.02,
      THREE.MathUtils.clamp((y - baseFloorY) / interiorH, 0, 1)
    );

  // Telemetry-driven saturation & porosity partition (adapted to selected K_sat soil texture)
  const moistureReading: TelemetryMoistureReading =
    simulatedMoisturePct !== null && Number.isFinite(simulatedMoisturePct)
      ? {
          kind: 'simulated_moisture',
          pct: Math.round(THREE.MathUtils.clamp(simulatedMoisturePct, 5, 98)),
          provenance: 'inferred',
          label: `${Math.round(THREE.MathUtils.clamp(simulatedMoisturePct, 5, 98))}% simulated moisture (inferred)`,
        }
      : extractMoistureReading(telemetryRecord);
  const substrateSpec = SUBSTRATE_BASE_POROSITY[soilMixType];
  const compactionMult = COMPACTION_POROSITY_MULTIPLIER[compactionLevel];
  const biocharBoost = carbonMaterial === 'biochar_amended' ? 3 : 0;
  const hydraulicPorosityOffset = hydraulicSpec ? hydraulicSpec.porosityOffsetPct : 0;

  const modeledTotalPorosityPct = Math.round(
    THREE.MathUtils.clamp(
      substrateSpec.totalPorosityPct * compactionMult + biocharBoost + hydraulicPorosityOffset,
      24,
      80
    )
  );

  // Convert observed/measured moisture into pore water occupancy without fabricating calibrated VWC
  const saturationRatio =
    moistureReading.pct !== null
      ? THREE.MathUtils.clamp(moistureReading.pct / 100, 0.06, 0.96)
      : hasDrainageHole
        ? 0.44
        : 0.78;

  const drainageSaturationPenalty = hasDrainageHole ? 0 : 0.18;
  const stoneDiscontinuityPenalty = stoneLayerCm > 0 ? Math.min(0.16, stoneLayerCm * 0.022) : 0;
  const hydraulicRetentionShift = hydraulicSpec ? hydraulicSpec.waterRetentionBias * 0.75 : 0;
  const effectiveWaterFillFraction = THREE.MathUtils.clamp(
    saturationRatio +
      drainageSaturationPenalty +
      stoneDiscontinuityPenalty +
      hydraulicRetentionShift,
    0.08,
    0.96
  );

  const modeledWaterPoreSharePct = Math.round(
    modeledTotalPorosityPct * effectiveWaterFillFraction
  );
  const modeledAirPoreSharePct = Math.max(
    2,
    modeledTotalPorosityPct - modeledWaterPoreSharePct
  );
  const solidMatrixSharePct = Math.max(
    18,
    100 - modeledWaterPoreSharePct - modeledAirPoreSharePct
  );

  // WSU Extension / Spomer perched water table fringe:
  // Always sits directly above the textural discontinuity (stone/carbon interface or pot base).
  // Scales higher when K_sat is low (clay), telemetry moisture is high, soil is compacted, or pot is sealed.
  const telemetryFringeScale = 0.72 + saturationRatio * 0.65;
  const hydraulicFringeMult = hydraulicSpec ? hydraulicSpec.fringeMultiplier : 1.0;
  const rawFringeFrac =
    substrateSpec.baselineFringeFrac *
    hydraulicFringeMult *
    (compactionLevel === 'compacted' ? 1.35 : compactionLevel === 'moderate' ? 1.12 : 1.0) *
    telemetryFringeScale;

  const fringeH = Math.min(
    soilH * 0.88,
    hasDrainageHole ? interiorH * rawFringeFrac : soilH * Math.max(0.54, saturationRatio * 0.82)
  );
  const fringeBottomY = soilBottomY;
  const fringeTopY = soilBottomY + fringeH;

  // Derived gravimetric & runoff retention metrics (remain null when unmeasured)
  const retainedWaterMl =
    telemetryRecord &&
    telemetryRecord.waterAppliedMl !== null &&
    telemetryRecord.runoffMl !== null
      ? Math.max(0, Math.round(telemetryRecord.waterAppliedMl - telemetryRecord.runoffMl))
      : null;

  const gravimetricDeltaG =
    telemetryRecord &&
    telemetryRecord.potMassBeforeG !== null &&
    telemetryRecord.potMassAfterG !== null
      ? Number((telemetryRecord.potMassAfterG - telemetryRecord.potMassBeforeG).toFixed(1))
      : null;

  const vpdKpa = computeVpdFallback(telemetryRecord);

  // 1. Deterministic coarse bottom stone / gravel discontinuity pebbles
  const stonePebbles: PoreNode[] = [];
  if (stoneH > 0.02) {
    const rng = createSeededRng(9183);
    const count = Math.min(92, Math.max(24, Math.round(stoneH * 145)));
    for (let i = 0; i < count; i++) {
      const y = baseFloorY + 0.04 + rng() * Math.max(0.02, stoneH - 0.06);
      const maxR = Math.max(0.12, radiusAtY(y) - 0.08);
      const rad = Math.sqrt(rng()) * maxR;
      const ang = CUTAWAY_START + 0.1 + rng() * (CUTAWAY_LENGTH - 0.2);
      stonePebbles.push({
        x: Math.sin(ang) * rad,
        y,
        z: Math.cos(ang) * rad,
        scale: 0.82 + rng() * 0.34,
        rotX: rng() * Math.PI,
        rotY: rng() * Math.PI,
        rotZ: rng() * Math.PI,
        colorHex: i % 3 === 0 ? 0x9b9488 : i % 3 === 1 ? 0x7e786d : 0xb3ab9e,
      });
    }
  }

  // 2. Deterministic layered carbon / horticultural charcoal band
  const carbonChunks: PoreNode[] = [];
  if (carbonH > 0.015) {
    const rng = createSeededRng(3311);
    const count = Math.min(64, Math.max(18, Math.round(carbonH * 150)));
    const isActivated = carbonMaterial === 'activated_carbon';
    for (let i = 0; i < count; i++) {
      const y = baseFloorY + stoneH + 0.03 + rng() * Math.max(0.015, carbonH - 0.04);
      const maxR = Math.max(0.12, radiusAtY(y) - 0.07);
      const rad = Math.sqrt(rng()) * maxR;
      const ang = CUTAWAY_START + 0.1 + rng() * (CUTAWAY_LENGTH - 0.2);
      carbonChunks.push({
        x: Math.sin(ang) * rad,
        y,
        z: Math.cos(ang) * rad,
        scale: 0.74 + rng() * 0.38,
        rotX: rng() * 2.2,
        rotY: rng() * 2.2,
        rotZ: rng() * 2.2,
        colorHex: isActivated ? 0x1a201e : 0x2a302d,
      });
    }
  }

  // 3. Deterministic 3D Substrate Porosity Field (Air-Filled Macro-Pores vs Capillary Water Pores)
  const airPores: PoreNode[] = [];
  const waterPores: PoreNode[] = [];
  const poreSeed = hashStringSeed(`${speciesId}-${soilMixType}-${compactionLevel}`);
  const poreRng = createSeededRng(poreSeed);
  const totalPoreNodes = Math.round(
    THREE.MathUtils.clamp((modeledTotalPorosityPct / 70) * 190, 75, 210)
  );
  const poreRadiusScale =
    soilMixType === 'chunky-aroid'
      ? 1.18
      : soilMixType === 'gritty-succulent'
        ? 1.04
        : soilMixType === 'moisture-aerated'
          ? 0.9
          : 0.72;

  for (let i = 0; i < totalPoreNodes; i++) {
    const normH = poreRng();
    const y = soilBottomY + 0.04 + normH * Math.max(0.16, soilH - 0.08);
    const maxR = Math.max(0.12, radiusAtY(y) - 0.07);
    const rad = Math.sqrt(poreRng()) * maxR;
    const ang = CUTAWAY_START + 0.08 + poreRng() * (CUTAWAY_LENGTH - 0.16);

    const node: PoreNode = {
      x: Math.sin(ang) * rad,
      y,
      z: Math.cos(ang) * rad,
      scale: (0.72 + poreRng() * 0.56) * poreRadiusScale,
      rotX: poreRng() * Math.PI,
      rotY: poreRng() * Math.PI,
      rotZ: poreRng() * Math.PI,
      colorHex: 0xffffff,
    };

    // Inside perched water fringe: capillary pores are overwhelmingly water-filled.
    // Above fringe: water vs air pore split follows effectiveWaterFillFraction with vertical gravity gradient.
    const insideFringe = y <= fringeTopY;
    const heightAboveFringeFrac = insideFringe
      ? 0
      : THREE.MathUtils.clamp((y - fringeTopY) / Math.max(0.08, soilTopY - fringeTopY), 0, 1);

    const waterProbability = insideFringe
      ? 0.9
      : THREE.MathUtils.clamp(
          effectiveWaterFillFraction * (1.05 - heightAboveFringeFrac * 0.55),
          0.08,
          0.88
        );

    if (poreRng() < waterProbability) {
      node.colorHex = insideFringe ? 0x1e6c8e : 0x3b95ba;
      waterPores.push(node);
    } else {
      node.colorHex = carbonMaterial === 'biochar_amended' && i % 5 === 0 ? 0x2c6e52 : 0x8cc8a7;
      airPores.push(node);
    }
  }

  // 4. Primitive-Mesh Branching Root Archetype scaled proportionally to root-depth telemetry
  const rootDepthReading: RootDepthTelemetryReading =
    input.rootDepthReading ??
    resolveRootDepthTelemetry({
      speciesId,
      leafShape,
      potHeightCm,
      activeTelemetryRecord: telemetryRecord,
    });

  const rootArchitecture = buildPrimitiveRootArchetype({
    speciesId,
    leafShape,
    rootDepthReading,
    baseFloorY,
    interiorH,
    soilTopY,
    fringeTopY,
    hasDrainageHole,
    effectiveWaterFillFraction,
    radiusAtY,
  });

  const hypoxicBranchCount = rootArchitecture.hypoxicTipCount;
  const totalBranchCount = rootArchitecture.totalTipCount;
  const hypoxicRootPct =
    totalBranchCount > 0 ? Math.round((hypoxicBranchCount / totalBranchCount) * 100) : 0;

  return {
    potH,
    outerBottomR,
    outerTopR,
    innerBottomR,
    innerTopR,
    baseFloorY,
    interiorH,
    cutawayStart: CUTAWAY_START,
    cutawayLength: CUTAWAY_LENGTH,
    stoneH,
    carbonH,
    soilBottomY,
    soilH,
    soilTopY,
    fringeBottomY,
    fringeH,
    fringeTopY,
    radiusAtY,
    moistureReading,
    rootDepthReading,
    modeledTotalPorosityPct,
    modeledAirPoreSharePct,
    modeledWaterPoreSharePct,
    solidMatrixSharePct,
    retainedWaterMl,
    gravimetricDeltaG,
    vpdKpa,
    hypoxicBranchCount,
    totalBranchCount,
    hypoxicRootPct,
    airPores,
    waterPores,
    stonePebbles,
    carbonChunks,
    rootArchitecture,
  };
}

// Module-scoped scratch vectors for deterministic primitive orientation math (zero GC churn)
const _upAxis = new THREE.Vector3(0, 1, 0);
const _segDir = new THREE.Vector3();
const _segQuat = new THREE.Quaternion();

interface BuildRootArchetypeInput {
  speciesId: string;
  leafShape: LeafShape;
  rootDepthReading: RootDepthTelemetryReading;
  baseFloorY: number;
  interiorH: number;
  soilTopY: number;
  fringeTopY: number;
  hasDrainageHole: boolean;
  effectiveWaterFillFraction: number;
  radiusAtY: (y: number) => number;
}

/**
 * Generates species-specific branching root archetypes composed purely of
 * GPU-instanced primitive meshes (CylinderGeometry segments, SphereGeometry joints/tubers,
 * ConeGeometry apical root tips), scaled strictly proportionally to rootDepthReading.
 */
function buildPrimitiveRootArchetype(
  input: BuildRootArchetypeInput
): RootPrimitiveArchitecture {
  const {
    speciesId,
    leafShape,
    rootDepthReading,
    baseFloorY,
    interiorH,
    soilTopY,
    fringeTopY,
    hasDrainageHole,
    effectiveWaterFillFraction,
    radiusAtY,
  } = input;

  const archetype = resolveRootArchetype(speciesId, leafShape);
  const rng = createSeededRng(hashStringSeed(`prim-roots-${speciesId}-${archetype.id}`));

  // Proportional world-unit root depth from registered telemetry ratio (or honest RT-02 baseline)
  const maxDepthWorld = THREE.MathUtils.clamp(
    rootDepthReading.depthRatioOfPot * interiorH,
    0.16,
    interiorH * 0.94
  );
  const floorLimitY = baseFloorY + 0.045;
  const sealedHypoxic = !hasDrainageHole && effectiveWaterFillFraction > 0.7;

  const segments: RootSegmentPrimitive[] = [];
  const joints: RootJointPrimitive[] = [];
  const apicalTips: RootTipPrimitive[] = [];

  let deepestTipY = soilTopY - 0.04;
  let hypoxicTipCount = 0;

  const clampPointToPot = (x: number, y: number, z: number): [number, number, number] => {
    const clampedY = THREE.MathUtils.clamp(y, floorLimitY, soilTopY - 0.012);
    const maxR = Math.max(0.1, radiusAtY(clampedY) - 0.06);
    const radial = Math.hypot(x, z);
    if (radial > maxR && radial > 1e-5) {
      const k = maxR / radial;
      return [x * k, clampedY, z * k];
    }
    return [x, clampedY, z];
  };

  const isPointHypoxic = (y: number): boolean => y < fringeTopY || sealedHypoxic;

  const healthySegmentHex = (order: 0 | 1 | 2 | 3): number => {
    if (archetype.id === 'woody_structural_anchor') {
      return order <= 1 ? 0x9c7b58 : order === 2 ? 0xc2a882 : 0xe3d8c2;
    }
    if (archetype.id === 'rhizomatous_creeping' && order === 0) return 0xd4a45a;
    if (archetype.id === 'tuberous_storage' && order === 0) return 0xcab892;
    return order <= 1 ? 0xd8cbb0 : order === 2 ? 0xe4dac4 : 0xefe8d8;
  };

  const pushSegment = (
    pA: [number, number, number],
    pB: [number, number, number],
    radius: number,
    order: 0 | 1 | 2 | 3
  ) => {
    const dx = pB[0] - pA[0];
    const dy = pB[1] - pA[1];
    const dz = pB[2] - pA[2];
    const length = Math.hypot(dx, dy, dz);
    if (length < 0.012) return;

    _segDir.set(dx / length, dy / length, dz / length);
    _segQuat.setFromUnitVectors(_upAxis, _segDir);

    const hypoxic = isPointHypoxic(Math.min(pA[1], pB[1]));
    segments.push({
      x: (pA[0] + pB[0]) * 0.5,
      y: (pA[1] + pB[1]) * 0.5,
      z: (pA[2] + pB[2]) * 0.5,
      qx: _segQuat.x,
      qy: _segQuat.y,
      qz: _segQuat.z,
      qw: _segQuat.w,
      length,
      radius,
      order,
      isHypoxic: hypoxic,
      colorHex: hypoxic ? 0xb64a2d : healthySegmentHex(order),
    });
  };

  const pushJoint = (
    pt: [number, number, number],
    sx: number,
    sy: number,
    sz: number,
    isStorageOrgan: boolean
  ) => {
    const hypoxic = isPointHypoxic(pt[1]);
    joints.push({
      x: pt[0],
      y: pt[1],
      z: pt[2],
      scaleX: sx,
      scaleY: sy,
      scaleZ: sz,
      isStorageOrgan,
      isHypoxic: hypoxic,
      colorHex: hypoxic
        ? 0xa43f26
        : isStorageOrgan
          ? 0xcfb98f
          : archetype.id === 'woody_structural_anchor'
            ? 0xa48360
            : 0xddd1b8,
    });
  };

  const pushApicalTip = (
    prevPt: [number, number, number],
    tipPt: [number, number, number],
    radius: number
  ) => {
    const dx = tipPt[0] - prevPt[0];
    const dy = tipPt[1] - prevPt[1];
    const dz = tipPt[2] - prevPt[2];
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 1e-4) {
      _segDir.set(dx / dist, dy / dist, dz / dist);
    } else {
      _segDir.set(0, -1, 0);
    }
    _segQuat.setFromUnitVectors(_upAxis, _segDir);

    const tipLen = Math.max(0.032, radius * 3.1);
    const hypoxic = isPointHypoxic(tipPt[1]);
    if (hypoxic) hypoxicTipCount++;
    if (tipPt[1] < deepestTipY) deepestTipY = tipPt[1];

    apicalTips.push({
      x: tipPt[0] + _segDir.x * tipLen * 0.45,
      y: Math.max(floorLimitY, tipPt[1] + _segDir.y * tipLen * 0.45),
      z: tipPt[2] + _segDir.z * tipLen * 0.45,
      qx: _segQuat.x,
      qy: _segQuat.y,
      qz: _segQuat.z,
      qw: _segQuat.w,
      length: tipLen,
      radius: radius * 1.08,
      isHypoxic: hypoxic,
      colorHex: hypoxic ? 0x9b361e : 0xf4eee0,
    });
  };

  const crownBase: [number, number, number] = [0, soilTopY - 0.03, 0];
  pushJoint(crownBase, 0.058, 0.044, 0.058, false);

  // Archetype-specific structural geometry parameters
  const archetypeConfig = (() => {
    switch (archetype.id) {
      case 'hemiepiphytic_dimorphic':
        return { primaryCount: 8, baseRadius: 0.025, spreadFactor: 0.86, forkOrder3: true };
      case 'tuberous_storage':
        return { primaryCount: 7, baseRadius: 0.02, spreadFactor: 0.78, forkOrder3: false };
      case 'rhizomatous_creeping':
        return { primaryCount: 6, baseRadius: 0.022, spreadFactor: 0.9, forkOrder3: false };
      case 'succulent_shallow_fibrous':
        return { primaryCount: 9, baseRadius: 0.013, spreadFactor: 0.94, forkOrder3: true };
      case 'clustered_palm_adventitious':
        return { primaryCount: 14, baseRadius: 0.014, spreadFactor: 0.68, forkOrder3: false };
      case 'woody_structural_anchor':
        return { primaryCount: 7, baseRadius: 0.028, spreadFactor: 0.88, forkOrder3: true };
      case 'nodal_fibrous':
      default:
        return { primaryCount: 10, baseRadius: 0.017, spreadFactor: 0.82, forkOrder3: true };
    }
  })();

  const topMaxR = Math.max(0.24, radiusAtY(soilTopY) - 0.09);

  // Special subterranean storage organs / creeping rhizomes for authentic archetypes
  const primaryOrigins: Array<{ pt: [number, number, number]; ang: number }> = [];

  if (archetype.id === 'tuberous_storage') {
    const tuberCount = 3;
    for (let t = 0; t < tuberCount; t++) {
      const tAng = (t / tuberCount) * Math.PI * 2 + 0.45;
      const tDist = topMaxR * 0.25;
      const tuberPt = clampPointToPot(
        Math.cos(tAng) * tDist,
        soilTopY - Math.min(0.22, maxDepthWorld * 0.28),
        Math.sin(tAng) * tDist
      );
      pushSegment(crownBase, tuberPt, 0.026, 0);
      pushJoint(tuberPt, 0.092, 0.068, 0.074, true);
      primaryOrigins.push({ pt: tuberPt, ang: tAng });
    }
  } else if (archetype.id === 'rhizomatous_creeping') {
    const rhizomeArms = 3;
    for (let r = 0; r < rhizomeArms; r++) {
      const rAng = (r / rhizomeArms) * Math.PI * 2 + 0.25;
      const rReach = topMaxR * (0.44 + rng() * 0.16);
      const rPt = clampPointToPot(
        Math.cos(rAng) * rReach,
        soilTopY - Math.min(0.18, maxDepthWorld * 0.26),
        Math.sin(rAng) * rReach
      );
      pushSegment(crownBase, rPt, 0.032, 0);
      pushJoint(rPt, 0.044, 0.038, 0.044, true);
      primaryOrigins.push({ pt: rPt, ang: rAng });
    }
  } else if (archetype.id === 'hemiepiphytic_dimorphic') {
    // Two elevated adventitious collar roots arching into the upper substrate
    for (let a = 0; a < 2; a++) {
      const aAng = 0.55 + a * 2.15;
      const collarTop: [number, number, number] = [
        Math.cos(aAng) * 0.06,
        soilTopY + 0.12,
        Math.sin(aAng) * 0.06,
      ];
      const collarKnee = clampPointToPot(
        Math.cos(aAng) * topMaxR * 0.36,
        soilTopY - 0.02,
        Math.sin(aAng) * topMaxR * 0.36
      );
      const collarTip = clampPointToPot(
        Math.cos(aAng) * topMaxR * 0.56,
        soilTopY - maxDepthWorld * 0.42,
        Math.sin(aAng) * topMaxR * 0.56
      );
      pushSegment(collarTop, collarKnee, 0.02, 0);
      pushJoint(collarKnee, 0.022, 0.022, 0.022, false);
      pushSegment(collarKnee, collarTip, 0.017, 1);
      pushApicalTip(collarKnee, collarTip, 0.015);
    }
  }

  // Primary, secondary, and tertiary articulated primitive-mesh branches
  for (let i = 0; i < archetypeConfig.primaryCount; i++) {
    const originEntry =
      primaryOrigins.length > 0 ? primaryOrigins[i % primaryOrigins.length] : null;
    const origin = originEntry ? originEntry.pt : crownBase;
    const baseAng =
      originEntry
        ? originEntry.ang + ((i % 3) - 1) * 0.52 + (rng() - 0.5) * 0.18
        : (i / archetypeConfig.primaryCount) * Math.PI * 2 + 0.18 + (rng() - 0.5) * 0.22;

    const branchDepth = maxDepthWorld * (0.62 + rng() * 0.38);
    const radialReach =
      topMaxR * archetypeConfig.spreadFactor * (0.48 + rng() * 0.46);

    // Three articulated internode cylinders per primary axis
    const n1 = clampPointToPot(
      origin[0] + Math.sin(baseAng) * radialReach * 0.36,
      soilTopY - branchDepth * (archetype.id === 'succulent_shallow_fibrous' ? 0.28 : 0.34),
      origin[2] + Math.cos(baseAng) * radialReach * 0.36
    );
    const n2 = clampPointToPot(
      origin[0] + Math.sin(baseAng + 0.18) * radialReach * 0.72,
      soilTopY - branchDepth * 0.68,
      origin[2] + Math.cos(baseAng + 0.18) * radialReach * 0.72
    );
    const n3 = clampPointToPot(
      origin[0] + Math.sin(baseAng + 0.08) * radialReach,
      soilTopY - branchDepth,
      origin[2] + Math.cos(baseAng + 0.08) * radialReach
    );

    const r1 = archetypeConfig.baseRadius;
    const r2 = r1 * 0.78;
    const r3 = r1 * 0.58;

    pushSegment(origin, n1, r1, 1);
    pushJoint(n1, r1 * 1.08, r1 * 1.08, r1 * 1.08, false);
    pushSegment(n1, n2, r2, 1);
    pushJoint(n2, r2 * 1.08, r2 * 1.08, r2 * 1.08, false);
    pushSegment(n2, n3, r3, 1);
    pushApicalTip(n2, n3, r3);

    // Secondary lateral fork sprouting from mid-node n1 (and optionally n2)
    const latCount = archetype.id === 'clustered_palm_adventitious' ? 1 : 2;
    for (let l = 0; l < latCount; l++) {
      const parentPt = l === 0 ? n1 : n2;
      const sideSign = (i + l) % 2 === 0 ? 1 : -1;
      const latAng = baseAng + sideSign * (0.58 + rng() * 0.36);
      const latSpan = radialReach * (l === 0 ? 0.44 : 0.32);
      const latDrop = branchDepth * (0.2 + rng() * 0.18);

      const latMid = clampPointToPot(
        parentPt[0] + Math.sin(latAng) * latSpan * 0.55,
        parentPt[1] - latDrop * 0.48,
        parentPt[2] + Math.cos(latAng) * latSpan * 0.55
      );
      const latEnd = clampPointToPot(
        parentPt[0] + Math.sin(latAng + sideSign * 0.16) * latSpan,
        parentPt[1] - latDrop,
        parentPt[2] + Math.cos(latAng + sideSign * 0.16) * latSpan
      );

      const latR = Math.max(0.007, r2 * 0.64);
      pushSegment(parentPt, latMid, latR, 2);
      pushJoint(latMid, latR * 1.06, latR * 1.06, latR * 1.06, false);
      pushSegment(latMid, latEnd, latR * 0.78, 2);
      pushApicalTip(latMid, latEnd, latR * 0.78);

      // Tertiary absorbing feeder fork for fine/woody/hemiepiphytic archetypes
      if (archetypeConfig.forkOrder3 && l === 0) {
        const tertAng = latAng - sideSign * 0.48;
        const tertEnd = clampPointToPot(
          latMid[0] + Math.sin(tertAng) * latSpan * 0.48,
          latMid[1] - latDrop * 0.52,
          latMid[2] + Math.cos(tertAng) * latSpan * 0.48
        );
        const tertR = Math.max(0.0055, latR * 0.62);
        pushSegment(latMid, tertEnd, tertR, 3);
        pushApicalTip(latMid, tertEnd, tertR);
      }
    }
  }

  return {
    archetype,
    depthReading: rootDepthReading,
    deepestTipY,
    maxDepthWorld,
    segments,
    joints,
    apicalTips,
    primaryCount: archetypeConfig.primaryCount,
    hypoxicTipCount,
    totalTipCount: apicalTips.length,
  };
}
