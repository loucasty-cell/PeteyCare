import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Box,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Droplets,
  ExternalLink,
  FileDown,
  FlaskConical,
  Layers,
  Microscope,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sprout,
} from 'lucide-react';
import { exportSoilLabReportJson } from '../engine/labReportExport';
import {
  ALL_SPECIES_WITH_UNKNOWN,
  getSpeciesById,
} from '../engine/careEngine';
import {
  CARBON_MATERIAL_OPTIONS,
  DISEASE_LIBRARY,
  diagnosePlantDisease,
  evaluateSubstrateStratigraphy,
  getBotanicalProfile,
  PathogenClass,
  SubstrateEvaluationInput,
} from '../engine/botanicalScience';
import {
  extractMoistureReading,
  normalizeCarbonMaterial,
  normalizeSubstrateMix,
  resolveRootDepthTelemetry,
} from '../engine/substratePorosityModel';
import {
  CompiledSensorArraySeries,
  compileExperimentalSensorSeries,
  deriveDefaultHydraulicPreset,
  EMPTY_COMPILED_SENSOR_SERIES,
  MappedSensorArray3DState,
  mapSensorArrayFrameTo3D,
  SOIL_HYDRAULIC_PRESET_LIST,
  SOIL_HYDRAULIC_PRESETS,
  SoilHydraulicPresetId,
} from '../engine/sensorArrayMapper';
import {
  DEFAULT_SOIL_NPK_PROFILE,
  evaluateRootNutrientUptake,
  NUTRIENT_LEVEL_OPTIONS,
  SoilNpkProfile,
} from '../engine/soilNutrientModel';
import { CarbonMaterialType } from '../types/annotation';
import { PlatformTelemetryRecord, usePlatform } from '../store/PlatformContext';
import { useLab } from '../store/LabContext';
import {
  DisclosureSection,
  MetricTile,
  PageHeader,
  SegmentedControl,
} from '../components/UiPrimitives';
import { WorkspaceErrorBoundary } from '../components/WorkspaceErrorBoundary';
import {
  HydrologyChamber3D,
  HydrologyChamber3DHandle,
} from '../components/HydrologyChamber3D';
import { BiomassAccumulationChart } from '../components/BiomassAccumulationChart';
import { RootTipGrowthHistoryChart } from '../components/RootTipGrowthHistoryChart';
import { BotanySymptomDecisionScorer } from '../components/BotanySymptomDecisionScorer';

type BotanyTab = 'stratigraphy' | 'pathology';
type VisualMode = '3d' | '2d';
type HydrologySourceMode = 'telemetry' | 'sandbox';

interface ManualHydrologyState {
  speciesId: string;
  potHeightCm: number;
  stoneLayerCm: number;
  carbonMaterial: CarbonMaterialType;
  carbonLayerCm: number;
  hasDrainageHole: boolean;
  soilMixType: SubstrateEvaluationInput['soilMixType'];
  compactionLevel: SubstrateEvaluationInput['compactionLevel'];
  /** Null keeps the honest RT-02 unmeasured archetype baseline until set. */
  rootDepthCm: number | null;
}

const DEFAULT_MANUAL_HYDROLOGY: ManualHydrologyState = {
  speciesId: 'monstera',
  potHeightCm: 18,
  stoneLayerCm: 0,
  carbonMaterial: 'none',
  carbonLayerCm: 0,
  hasDrainageHole: true,
  soilMixType: 'chunky-aroid',
  compactionLevel: 'loose',
  rootDepthCm: null,
};

interface LabScenarioPreset {
  readonly id: string;
  readonly label: string;
  readonly summary: string;
  readonly hydraulicPreset: SoilHydraulicPresetId;
  readonly moisturePct: number;
  readonly npk: SoilNpkProfile;
  readonly compactionLevel: SubstrateEvaluationInput['compactionLevel'];
  readonly stoneLayerCm?: number;
  readonly hasDrainageHole?: boolean;
  readonly rootDepthCm?: number;
}

const REAL_WORLD_SCENARIOS: ReadonlyArray<LabScenarioPreset> = [
  {
    id: 'optimal-aroid',
    label: 'Healthy Aroid Benchmark',
    summary: 'Aerated bark-pumice (K_sat 14.5 cm/h), 48% moisture, balanced NPK',
    hydraulicPreset: 'bark_pumice',
    moisturePct: 48,
    npk: { nitrogen: 'optimal', phosphorus: 'optimal', potassium: 'optimal' },
    compactionLevel: 'loose',
    stoneLayerCm: 0,
    hasDrainageHole: true,
    rootDepthCm: 11.5,
  },
  {
    id: 'clay-hypoxia',
    label: 'Clay Waterlogging',
    summary: 'Dense clay (K_sat 0.35 cm/h), 84% saturation, root-zone hypoxia',
    hydraulicPreset: 'clay',
    moisturePct: 84,
    npk: { nitrogen: 'optimal', phosphorus: 'deficient', potassium: 'optimal' },
    compactionLevel: 'compacted',
    stoneLayerCm: 0,
    hasDrainageHole: true,
    rootDepthCm: 13.5,
  },
  {
    id: 'n-deficient-peat',
    label: 'N/P Depleted Loam',
    summary: 'Loam substrate with Nitrogen & Phosphorus deficiency at moderate moisture',
    hydraulicPreset: 'loam',
    moisturePct: 44,
    npk: { nitrogen: 'deficient', phosphorus: 'deficient', potassium: 'optimal' },
    compactionLevel: 'moderate',
    stoneLayerCm: 0,
    hasDrainageHole: true,
    rootDepthCm: 10,
  },
  {
    id: 'high-ec-burn',
    label: 'High-EC Fertilizer Stress',
    summary: 'Excess N & K salts in sandy loam causing osmotic root-tip burn',
    hydraulicPreset: 'sandy_loam',
    moisturePct: 32,
    npk: { nitrogen: 'excess', phosphorus: 'optimal', potassium: 'excess' },
    compactionLevel: 'loose',
    stoneLayerCm: 0,
    hasDrainageHole: true,
    rootDepthCm: 11,
  },
  {
    id: 'perched-stone-trap',
    label: 'Perched Stone Trap (WSU)',
    summary: '4.0 cm bottom gravel discontinuity elevating the saturated fringe into roots',
    hydraulicPreset: 'loam',
    moisturePct: 72,
    npk: { nitrogen: 'optimal', phosphorus: 'optimal', potassium: 'optimal' },
    compactionLevel: 'moderate',
    stoneLayerCm: 4.0,
    hasDrainageHole: true,
    rootDepthCm: 12.5,
  },
];

/**
 * Performance-optimized sensor-array mapping utility scoped to BotanySoilLabView.
 * Compiles experimental moisture & drainage timelines into TypedArrays once per
 * plant/experiment selection, maps the active timepoint in O(1), and defers 3D
 * scene propagation via React useDeferredValue so rapid timeline scrubbing stays fluid.
 */
function useExperimentalSensorArray3D(
  plantTimeline: readonly PlatformTelemetryRecord[],
  activeIndex: number,
  hasDrainageHole: boolean,
  stoneLayerCm: number,
  soilHydraulicPreset: SoilHydraulicPresetId,
  enabled: boolean
): {
  series: CompiledSensorArraySeries;
  immediateState: MappedSensorArray3DState;
  deferredSceneState: MappedSensorArray3DState;
} {
  const series = useMemo(
    () =>
      enabled && plantTimeline.length > 0
        ? compileExperimentalSensorSeries(plantTimeline)
        : EMPTY_COMPILED_SENSOR_SERIES,
    [enabled, plantTimeline]
  );

  const immediateState = useMemo(
    () =>
      mapSensorArrayFrameTo3D({
        series,
        activeIndex,
        hasDrainageHole,
        stoneLayerCm,
        soilHydraulicPreset,
      }),
    [series, activeIndex, hasDrainageHole, stoneLayerCm, soilHydraulicPreset]
  );

  const deferredSceneState = useDeferredValue(immediateState);

  return { series, immediateState, deferredSceneState };
}

export const BotanySoilLabView: React.FC = () => {
  const { overview } = usePlatform();
  const { navigate } = useLab();

  const [activeTab, setActiveTab] = useState<BotanyTab>('stratigraphy');
  const [visualMode, setVisualMode] = useState<VisualMode>('3d');
  const [sourceModeOverride, setSourceModeOverride] =
    useState<HydrologySourceMode | null>(null);

  // Telemetry binding selection (purely resolved during render — zero derived-state effects)
  const [selectedExperimentId, setSelectedExperimentId] = useState<string>('all');
  const [selectedPlantId, setSelectedPlantId] = useState<string | null>(null);
  const [timelineCursor, setTimelineCursor] = useState<number | null>(null);

  // Instant Soil Hydraulic Conductivity (K_sat) simulation toggle & counterfactual root-depth / moisture overrides
  const [hydraulicPresetOverride, setHydraulicPresetOverride] =
    useState<SoilHydraulicPresetId | null>(null);
  const [rootDepthCounterfactualCm, setRootDepthCounterfactualCm] =
    useState<number | null>(null);
  const [simulatedMoisturePct, setSimulatedMoisturePct] = useState<number | null>(null);
  const [moistureDiffusionNonce, setMoistureDiffusionNonce] = useState<number>(0);
  const [npkProfile, setNpkProfile] = useState<SoilNpkProfile>(DEFAULT_SOIL_NPK_PROFILE);

  // High-resolution 3D snapshot capture ref & transient confirmation state
  const chamber3DRef = useRef<HydrologyChamber3DHandle | null>(null);
  const snapshotTimerRef = useRef<number | null>(null);
  const [capturingSnapshot, setCapturingSnapshot] = useState(false);
  const [snapshotStatus, setSnapshotStatus] = useState<string | null>(null);
  const [activeScenarioId, setActiveScenarioId] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (snapshotTimerRef.current !== null) {
        window.clearTimeout(snapshotTimerRef.current);
      }
    };
  }, []);

  // Manual sandbox state (scientifically sound defaults: 0 cm bottom stone layer, open drainage)
  const [manual, setManual] = useState<ManualHydrologyState>(DEFAULT_MANUAL_HYDROLOGY);

  // Visual Symptom Differential Hypothesis Matcher State
  const [pathogenFilter, setPathogenFilter] = useState<'all' | PathogenClass>('all');
  const [triageSymptoms, setTriageSymptoms] = useState(
    'yellow lower leaves, wilting, mushy roots'
  );
  const [triageMoisture, setTriageMoisture] = useState(78);
  const [triageStanding, setTriageStanding] = useState(false);

  const experiments = overview?.experiments ?? [];
  const registeredPlants = overview?.plants ?? [];
  const allTelemetry = overview?.telemetry ?? [];

  // Default to Registered Telemetry automatically when registered plants exist
  const sourceMode: HydrologySourceMode =
    sourceModeOverride ?? (registeredPlants.length > 0 ? 'telemetry' : 'sandbox');

  // Plants eligible under the selected experiment filter
  const eligiblePlants = useMemo(() => {
    if (selectedExperimentId === 'all') return registeredPlants;
    const plantIdsInExp = new Set(
      allTelemetry
        .filter((t) => t.experimentId === selectedExperimentId)
        .map((t) => t.plantInstanceId)
    );
    const matched = registeredPlants.filter((p) => plantIdsInExp.has(p.id));
    return matched.length > 0 ? matched : registeredPlants;
  }, [registeredPlants, allTelemetry, selectedExperimentId]);

  const boundPlant =
    sourceMode === 'telemetry'
      ? eligiblePlants.find((p) => p.id === selectedPlantId) ?? eligiblePlants[0] ?? null
      : null;

  // Chronological telemetry timeline for the bound plant (and optional experiment filter)
  const plantTimeline = useMemo(() => {
    if (!boundPlant) return [];
    return allTelemetry
      .filter(
        (t) =>
          t.plantInstanceId === boundPlant.id &&
          (selectedExperimentId === 'all' || t.experimentId === selectedExperimentId)
      )
      .slice()
      .sort((a, b) => new Date(a.observedAt).getTime() - new Date(b.observedAt).getTime());
  }, [allTelemetry, boundPlant, selectedExperimentId]);

  const clampedTimelineIdx =
    plantTimeline.length > 0
      ? Math.max(
          0,
          Math.min(
            timelineCursor ?? plantTimeline.length - 1,
            plantTimeline.length - 1
          )
        )
      : 0;

  const activeTelemetryRecord =
    sourceMode === 'telemetry' && plantTimeline.length > 0
      ? plantTimeline[clampedTimelineIdx]
      : null;

  const activeExperiment =
    activeTelemetryRecord?.experimentId
      ? experiments.find((e) => e.id === activeTelemetryRecord.experimentId) ?? null
      : selectedExperimentId !== 'all'
        ? experiments.find((e) => e.id === selectedExperimentId) ?? null
        : null;

  // Resolve effective physical container parameters from either bound telemetry plant or manual sandbox
  const speciesId = boundPlant ? boundPlant.speciesId : manual.speciesId;
  const potHeightCm = boundPlant
    ? Math.max(10, Math.min(40, Math.round(boundPlant.potHeightCm ?? 18)))
    : manual.potHeightCm;
  const stoneLayerCm = boundPlant
    ? boundPlant.hasBottomStoneLayer
      ? 3.0
      : 0
    : manual.stoneLayerCm;
  const carbonMaterial = boundPlant
    ? normalizeCarbonMaterial(boundPlant.carbonMaterial)
    : manual.carbonMaterial;
  const carbonLayerCm = boundPlant
    ? carbonMaterial === 'horticultural_charcoal' || carbonMaterial === 'activated_carbon'
      ? 1.5
      : 0
    : manual.carbonLayerCm;
  const hasDrainageHole = boundPlant ? boundPlant.hasDrainageHole : manual.hasDrainageHole;
  const baseSoilMixType = boundPlant
    ? normalizeSubstrateMix(boundPlant.substrateMix)
    : manual.soilMixType;
  const activeHydraulicPreset: SoilHydraulicPresetId =
    hydraulicPresetOverride ?? deriveDefaultHydraulicPreset(baseSoilMixType);
  const activeHydraulicSpec = SOIL_HYDRAULIC_PRESETS[activeHydraulicPreset];
  const soilMixType: SubstrateEvaluationInput['soilMixType'] = hydraulicPresetOverride
    ? activeHydraulicSpec.mappedSoilMixType
    : baseSoilMixType;
  const compactionLevel = manual.compactionLevel;

  const species = getSpeciesById(speciesId);
  const profile = getBotanicalProfile(speciesId);
  const activeMoistureReading = extractMoistureReading(activeTelemetryRecord);

  // Map experimental moisture & drainage sensor arrays into compact O(1) 3D buffers
  // dynamically adapted to the active K_sat soil hydraulic conductivity coefficient
  const {
    series: compiledSensorSeries,
    immediateState: sensorArrayImmediate,
    deferredSceneState: sensorArrayFor3D,
  } = useExperimentalSensorArray3D(
    plantTimeline,
    clampedTimelineIdx,
    hasDrainageHole,
    stoneLayerCm,
    activeHydraulicPreset,
    sourceMode === 'telemetry'
  );
  const deferredTelemetryRecord = useDeferredValue(activeTelemetryRecord);
  const deferredHydraulicPreset = useDeferredValue(activeHydraulicPreset);
  const deferredSimulatedMoisturePct = useDeferredValue(simulatedMoisturePct);

  const effectiveMoisturePct =
    simulatedMoisturePct ?? activeMoistureReading.pct ?? (hasDrainageHole ? 44 : 78);
  const effectiveMoistureProvenance =
    simulatedMoisturePct !== null ? 'inferred' : activeMoistureReading.provenance;

  // Resolve registered RT-02 root-depth telemetry for the specific plant instance,
  // allowing an explicit counterfactual depth simulation slider override in either mode
  const effectiveManualRootDepthCm =
    rootDepthCounterfactualCm ?? (sourceMode === 'sandbox' ? manual.rootDepthCm : null);
  const rootDepthReading = useMemo(
    () =>
      resolveRootDepthTelemetry({
        speciesId,
        leafShape: species.leafShape,
        potHeightCm,
        activeTelemetryRecord:
          rootDepthCounterfactualCm !== null ? null : activeTelemetryRecord,
        plantTimeline: rootDepthCounterfactualCm !== null ? [] : plantTimeline,
        boundPlant: rootDepthCounterfactualCm !== null ? null : boundPlant,
        experiments: rootDepthCounterfactualCm !== null ? [] : experiments,
        activeExperiment: rootDepthCounterfactualCm !== null ? null : activeExperiment,
        manualRootDepthCm: effectiveManualRootDepthCm,
      }),
    [
      speciesId,
      species.leafShape,
      potHeightCm,
      activeTelemetryRecord,
      plantTimeline,
      boundPlant,
      experiments,
      activeExperiment,
      rootDepthCounterfactualCm,
      effectiveManualRootDepthCm,
    ]
  );
  const deferredRootDepthReading = useDeferredValue(rootDepthReading);

  const handleSelectSpecies = (nextId: string) => {
    const nextProf = getBotanicalProfile(nextId);
    const nextMix: SubstrateEvaluationInput['soilMixType'] =
      nextProf.substratePractice.drainageClass === 'Gritty mineral-fast'
        ? 'gritty-succulent'
        : nextProf.substratePractice.drainageClass === 'Fast-draining chunky'
          ? 'chunky-aroid'
          : 'moisture-aerated';
    setSourceModeOverride('sandbox');
    setManual((prev) => ({
      ...prev,
      speciesId: nextId,
      soilMixType: nextMix,
    }));
  };

  const handleForkTelemetryToSandbox = () => {
    setManual({
      speciesId,
      potHeightCm,
      stoneLayerCm,
      carbonMaterial,
      carbonLayerCm,
      hasDrainageHole,
      soilMixType,
      compactionLevel,
      rootDepthCm: rootDepthReading.depthCm,
    });
    setSourceModeOverride('sandbox');
  };

  /**
   * Captures a high-resolution PNG snapshot of the current 3D chamber scene
   * (including branching root-depth telemetry, centimeter calibration ruler,
   * GLSL water diffusion shader, porosity clouds, and an annotated telemetry plate)
   * and triggers a direct file download.
   */
  const captureAndDownload3DSnapshot = async () => {
    if (capturingSnapshot || visualMode !== '3d' || !chamber3DRef.current) return;
    setCapturingSnapshot(true);
    setSnapshotStatus(null);
    try {
      const result = await chamber3DRef.current.captureHighResSnapshot({
        kewAcceptedName: profile.kewAcceptedName,
        experimentLabel: activeExperiment
          ? `${activeExperiment.code} · ${activeExperiment.title}`
          : null,
      });
      if (!result) {
        setSnapshotStatus('3D snapshot unavailable');
        return;
      }

      const objectUrl = URL.createObjectURL(result.blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = result.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);

      setSnapshotStatus(`Saved PNG (${result.width}×${result.height})`);
      if (snapshotTimerRef.current !== null) {
        window.clearTimeout(snapshotTimerRef.current);
      }
      snapshotTimerRef.current = window.setTimeout(() => {
        setSnapshotStatus(null);
      }, 4000);
    } finally {
      setCapturingSnapshot(false);
    }
  };

  const stratEval = useMemo(
    () =>
      evaluateSubstrateStratigraphy({
        speciesId,
        potHeightCm,
        hasDrainageHole,
        stoneLayerCm,
        carbonLayerCm,
        carbonMaterial,
        soilMixType,
        compactionLevel,
      }),
    [
      speciesId,
      potHeightCm,
      hasDrainageHole,
      stoneLayerCm,
      carbonLayerCm,
      carbonMaterial,
      soilMixType,
      compactionLevel,
    ]
  );

  const nutrientEvaluation = useMemo(
    () =>
      evaluateRootNutrientUptake({
        npkProfile,
        hydraulicPreset: activeHydraulicSpec,
        effectiveMoisturePct,
        hasDrainageHole,
        stratEval,
        sensorArrayState: sensorArrayImmediate,
        profile,
      }),
    [
      npkProfile,
      activeHydraulicSpec,
      effectiveMoisturePct,
      hasDrainageHole,
      stratEval,
      sensorArrayImmediate,
      profile,
    ]
  );
  const deferredNutrientEvaluation = useDeferredValue(nutrientEvaluation);
  const isNpkModified =
    npkProfile.nitrogen !== 'optimal' ||
    npkProfile.phosphorus !== 'optimal' ||
    npkProfile.potassium !== 'optimal';

  const hasAnySimulationOverride =
    hydraulicPresetOverride !== null ||
    simulatedMoisturePct !== null ||
    rootDepthCounterfactualCm !== null ||
    isNpkModified ||
    activeScenarioId !== null;

  const applyRealWorldScenario = (scenario: LabScenarioPreset) => {
    setActiveScenarioId(scenario.id);
    setHydraulicPresetOverride(scenario.hydraulicPreset);
    setSimulatedMoisturePct(scenario.moisturePct);
    setMoistureDiffusionNonce((n) => n + 1);
    setNpkProfile(scenario.npk);
    if (scenario.rootDepthCm !== undefined) {
      const clampedDepth = Math.min(potHeightCm, scenario.rootDepthCm);
      setRootDepthCounterfactualCm(clampedDepth);
    }
    if (scenario.stoneLayerCm !== undefined || scenario.hasDrainageHole !== undefined) {
      // Switch to sandbox cleanly if the scenario explicitly demonstrates container geometry (e.g., bottom stone trap)
      if (scenario.stoneLayerCm && scenario.stoneLayerCm > 0) {
        setSourceModeOverride('sandbox');
      }
      setManual((prev) => ({
        ...prev,
        speciesId,
        potHeightCm,
        compactionLevel: scenario.compactionLevel,
        stoneLayerCm: scenario.stoneLayerCm ?? prev.stoneLayerCm,
        hasDrainageHole: scenario.hasDrainageHole ?? prev.hasDrainageHole,
        rootDepthCm:
          scenario.rootDepthCm !== undefined
            ? Math.min(potHeightCm, scenario.rootDepthCm)
            : prev.rootDepthCm,
      }));
    } else {
      setManual((prev) => ({ ...prev, compactionLevel: scenario.compactionLevel }));
    }
  };

  const resetAllSimulationOverrides = () => {
    setActiveScenarioId(null);
    setHydraulicPresetOverride(null);
    setSimulatedMoisturePct(null);
    setMoistureDiffusionNonce((n) => n + 1);
    setRootDepthCounterfactualCm(null);
    setNpkProfile(DEFAULT_SOIL_NPK_PROFILE);
    setManual((prev) => ({
      ...prev,
      stoneLayerCm: 0,
      hasDrainageHole: true,
      compactionLevel: 'loose',
      rootDepthCm: null,
    }));
  };

  const handleExportLabReport = () => {
    const filename = exportSoilLabReportJson({
      speciesId,
      speciesName: species.commonName,
      profile,
      sourceMode,
      telemetryLabel: boundPlant
        ? `${boundPlant.instanceCode}${activeExperiment ? ` · ${activeExperiment.code}` : ''}`
        : null,
      experimentLabel: activeExperiment
        ? `${activeExperiment.code} · ${activeExperiment.title}`
        : null,
      potHeightCm,
      potVolumeL: boundPlant?.potVolumeL ?? null,
      hasDrainageHole,
      stoneLayerCm,
      carbonMaterial,
      carbonLayerCm,
      soilMixType,
      compactionLevel,
      hydraulicPreset: activeHydraulicSpec,
      effectiveMoisturePct,
      moistureProvenance: effectiveMoistureProvenance,
      rootDepthReading,
      stratEval,
      sensorArrayState: sensorArrayImmediate,
      npkProfile,
      nutrientEvaluation,
    });
    setSnapshotStatus(`Saved Lab Report (${filename})`);
    if (snapshotTimerRef.current !== null) {
      window.clearTimeout(snapshotTimerRef.current);
    }
    snapshotTimerRef.current = window.setTimeout(() => {
      setSnapshotStatus(null);
    }, 4000);
  };

  const differentialMatches = useMemo(() => {
    const tokens = triageSymptoms
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return diagnosePlantDisease({
      speciesId,
      symptoms: tokens,
      moisturePct: triageMoisture,
      hasStandingWater: triageStanding,
    });
  }, [speciesId, triageSymptoms, triageMoisture, triageStanding]);

  const filteredDiseases = useMemo(
    () =>
      DISEASE_LIBRARY.filter(
        (d) => pathogenFilter === 'all' || d.pathogenClass === pathogenFilter
      ),
    [pathogenFilter]
  );

  // Proportional cross-section heights for flat SVG pot diagram (interior Y from 52 to 248 -> 196px)
  const potInteriorH = 196;
  const stoneH = Math.round((stratEval.stoneLayerPct / 100) * potInteriorH);
  const carbonH = Math.round((stratEval.carbonLayerPct / 100) * potInteriorH);
  const soilH = Math.max(40, potInteriorH - stoneH - carbonH);
  const soilTopY = 52;
  const carbonTopY = soilTopY + soilH;
  const stoneTopY = carbonTopY + carbonH;

  // Saturated perched water table fringe sits immediately above the textural boundary (stone/carbon interface or pot base).
  const fringeThickness =
    soilMixType === 'standard-peat' || compactionLevel === 'compacted'
      ? 42
      : soilMixType === 'moisture-aerated'
        ? 30
        : 22;
  const perchedFringeH = Math.min(
    soilH - 8,
    hasDrainageHole ? fringeThickness : Math.round(soilH * 0.55)
  );
  const perchedFringeTopY = Math.max(soilTopY + 4, soilTopY + soilH - perchedFringeH);

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="Plant bioscience, container soil hydrology & symptom triage"
        title="Botany & Soil Lab"
        description="Inspect 3D container perched-water-table physics (WSU Extension / Spomer), carbon material classifications, Kew POWO taxonomy, and visual symptom differential hypotheses."
        action={
          <SegmentedControl
            ariaLabel="Botany Lab view"
            options={[
              { value: 'stratigraphy', label: 'Roots, Hydrology & Carbon' },
              { value: 'pathology', label: 'Symptom Hypotheses (10)' },
            ]}
            value={activeTab}
            onChange={setActiveTab}
          />
        }
      />

      {/* Species Selector Strip */}
      <section className="mac-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {ALL_SPECIES_WITH_UNKNOWN.map((sp) => {
            const active = sp.id === speciesId;
            return (
              <button
                key={sp.id}
                type="button"
                onClick={() => handleSelectSpecies(sp.id)}
                className={`px-3 py-1.5 rounded-[7px] type-label border whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#1E4332] border-[#153124] text-white'
                    : 'bg-white border-[#D8DAD0] text-[#29362E] hover:bg-[#F4F3EE]'
                }`}
              >
                {sp.commonName}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-3 type-meta">
          <span className="text-[#425048]">
            Kew POWO: <strong className="italic font-semibold text-[#141E18]">{profile.kewAcceptedName}</strong>
          </span>
          {profile.kewUrl && (
            <a
              href={profile.kewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 type-label text-[#1E4332] hover:underline whitespace-nowrap"
            >
              <span>POWO</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
      </section>

      {activeTab === 'stratigraphy' && (
        <div className="space-y-6">
          {/* Registered Experiment Telemetry Binding Panel */}
          <section className="mac-panel p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="type-meta font-semibold text-[#425048] inline-flex items-center gap-1.5">
                  <FlaskConical className="w-3.5 h-3.5 text-[#1E4332]" aria-hidden="true" />
                  <span>3D Porosity &amp; Root Architecture Data Source</span>
                </p>
                <p className="type-body text-[#29362E] mt-1">
                  {sourceMode === 'telemetry' && boundPlant ? (
                    <>
                      Bound to registered plant{' '}
                      <span className="type-data text-[13px] font-semibold text-[#141E18]">
                        {boundPlant.instanceCode}
                      </span>{' '}
                      ({species.commonName})
                      {activeExperiment ? (
                        <>
                          {' '}
                          · <span className="type-data text-[13px]">{activeExperiment.code}</span>
                        </>
                      ) : null}
                    </>
                  ) : (
                    'Manual sandbox mode — adjust container hydrology and compaction sliders directly.'
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <SegmentedControl
                  ariaLabel="Hydrology data source mode"
                  options={[
                    {
                      value: 'telemetry',
                      label: `Registered Telemetry (${allTelemetry.length})`,
                    },
                    { value: 'sandbox', label: 'Manual Sandbox' },
                  ]}
                  value={sourceMode}
                  onChange={(next) => setSourceModeOverride(next)}
                />
                {sourceMode === 'telemetry' && boundPlant && (
                  <button
                    type="button"
                    onClick={handleForkTelemetryToSandbox}
                    className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg type-label cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Fork to Sandbox</span>
                  </button>
                )}
              </div>
            </div>

            {sourceMode === 'telemetry' && (
              <>
                {registeredPlants.length === 0 ? (
                  <div className="p-4 rounded-[10px] bg-[#F4F3EE] border border-[#D8DAD0] flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="type-card-title text-[#141E18]">
                        No registered plant instances found yet
                      </p>
                      <p className="type-body text-[#425048] mt-1">
                        Register a plant instance and log protocol RT-01 / RT-02 readings in Experiments &amp; Telemetry, or use Manual Sandbox.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => navigate('experiments')}
                        className="mac-button-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg type-label whitespace-nowrap cursor-pointer"
                      >
                        <span>Open Experiments</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSourceModeOverride('sandbox')}
                        className="mac-button-secondary px-3 py-1.5 rounded-lg type-label whitespace-nowrap cursor-pointer"
                      >
                        Use Sandbox
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                      <div className="md:col-span-4">
                        <label
                          htmlFor="botany-exp-select"
                          className="block type-label text-[#141E18] mb-1"
                        >
                          Registered experiment
                        </label>
                        <select
                          id="botany-exp-select"
                          value={selectedExperimentId}
                          onChange={(e) => {
                            setSelectedExperimentId(e.target.value);
                            setTimelineCursor(null);
                          }}
                          className="mac-input w-full px-3 py-1.5 type-label font-normal"
                        >
                          <option value="all">
                            All experiments ({experiments.length})
                          </option>
                          {experiments.map((exp) => (
                            <option key={exp.id} value={exp.id}>
                              {exp.code} · {exp.title}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="md:col-span-4">
                        <label
                          htmlFor="botany-plant-select"
                          className="block type-label text-[#141E18] mb-1"
                        >
                          Registered plant instance
                        </label>
                        <select
                          id="botany-plant-select"
                          value={boundPlant?.id ?? ''}
                          onChange={(e) => {
                            setSelectedPlantId(e.target.value);
                            setTimelineCursor(null);
                          }}
                          className="mac-input w-full px-3 py-1.5 type-label font-normal"
                        >
                          {eligiblePlants.map((pl) => (
                            <option key={pl.id} value={pl.id}>
                              {pl.instanceCode} · {getSpeciesById(pl.speciesId).commonName} (
                              {pl.potHeightCm ?? '—'} cm)
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="md:col-span-4">
                        <p className="type-label text-[#141E18] mb-1">
                          Telemetry timepoint ({plantTimeline.length} logged)
                        </p>
                        {plantTimeline.length > 0 ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={clampedTimelineIdx <= 0}
                              onClick={() =>
                                setTimelineCursor(Math.max(0, clampedTimelineIdx - 1))
                              }
                              aria-label="Previous telemetry observation"
                              className="mac-button-secondary p-1.5 rounded-lg disabled:opacity-40 cursor-pointer"
                            >
                              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                            </button>
                            <div className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#F4F3EE] border border-[#D8DAD0] type-data text-[13px] text-[#141E18] text-center truncate">
                              #{clampedTimelineIdx + 1}/{plantTimeline.length} ·{' '}
                              {activeTelemetryRecord
                                ? new Date(activeTelemetryRecord.observedAt).toLocaleDateString()
                                : '—'}
                            </div>
                            <button
                              type="button"
                              disabled={clampedTimelineIdx >= plantTimeline.length - 1}
                              onClick={() =>
                                setTimelineCursor(
                                  Math.min(plantTimeline.length - 1, clampedTimelineIdx + 1)
                                )
                              }
                              aria-label="Next telemetry observation"
                              className="mac-button-secondary p-1.5 rounded-lg disabled:opacity-40 cursor-pointer"
                            >
                              <ChevronRight className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <div className="px-3 py-1.5 rounded-lg bg-[#FBF0D9] border border-[#DFC28B] type-meta font-semibold text-[#78490B]">
                            No readings logged for this plant yet
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Live Physical Telemetry Readout Strip */}
                    <div className="rounded-[10px] border border-[#D8DAD0] bg-[#FCFBF8] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#D8DAD0]">
                      <MetricTile
                        label={
                          activeMoistureReading.kind === 'calibrated_vwc'
                            ? 'Calibrated VWC'
                            : 'Raw moisture probe'
                        }
                        value={
                          activeMoistureReading.pct !== null
                            ? activeMoistureReading.pct.toFixed(
                                activeMoistureReading.kind === 'calibrated_vwc' ? 1 : 0
                              )
                            : 'Null'
                        }
                        unit={activeMoistureReading.pct !== null ? '%' : undefined}
                        subtext={`Provenance: ${activeMoistureReading.provenance}`}
                        tone={
                          activeMoistureReading.kind === 'calibrated_vwc'
                            ? 'good'
                            : activeMoistureReading.kind === 'raw_probe'
                              ? 'warn'
                              : 'default'
                        }
                      />
                      <MetricTile
                        label="Water applied / runoff"
                        value={
                          activeTelemetryRecord?.waterAppliedMl !== null &&
                          activeTelemetryRecord?.waterAppliedMl !== undefined
                            ? `${activeTelemetryRecord.waterAppliedMl} / ${activeTelemetryRecord.runoffMl ?? '—'}`
                            : '—'
                        }
                        unit="mL"
                        subtext={
                          activeTelemetryRecord?.potMassBeforeG !== null &&
                          activeTelemetryRecord?.potMassAfterG !== null &&
                          activeTelemetryRecord
                            ? `Mass Δ +${(activeTelemetryRecord.potMassAfterG - activeTelemetryRecord.potMassBeforeG).toFixed(0)} g`
                            : 'Mass delta unrecorded'
                        }
                      />
                      <MetricTile
                        label="Ambient VPD / Climate"
                        value={
                          activeTelemetryRecord?.vpdKpa !== null &&
                          activeTelemetryRecord?.vpdKpa !== undefined
                            ? activeTelemetryRecord.vpdKpa.toFixed(2)
                            : '—'
                        }
                        unit={activeTelemetryRecord?.vpdKpa != null ? 'kPa' : undefined}
                        subtext={
                          activeTelemetryRecord?.tempC !== null &&
                          activeTelemetryRecord?.tempC !== undefined
                            ? `${activeTelemetryRecord.tempC}°C · ${activeTelemetryRecord.humidityPct ?? '—'}% RH`
                            : 'Climate unrecorded'
                        }
                      />
                      <MetricTile
                        label="Container contract"
                        value={`${potHeightCm}`}
                        unit="cm"
                        subtext={`${boundPlant?.potVolumeL ?? '—'} L · ${
                          hasDrainageHole ? 'Open drain' : 'Sealed base'
                        }`}
                        tone={hasDrainageHole ? 'good' : 'alert'}
                      />
                    </div>

                    {/* Experimental Moisture & Drainage Sensor Array Strip + Fast Scrubber */}
                    <div className="rounded-[10px] border border-[#D8DAD0] bg-[#F4F3EE] p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="type-label text-[#141E18] inline-flex items-center gap-1.5">
                          <Activity className="w-3.5 h-3.5 text-[#1E4332]" aria-hidden="true" />
                          <span>Mapped 3D Moisture &amp; Drainage Sensor Array</span>
                        </span>
                        <span className="type-data text-[13px] text-[#425048]">
                          {compiledSensorSeries.summary.moistureSampleCount} moisture ·{' '}
                          {compiledSensorSeries.summary.drainageSampleCount} drainage samples
                          {sensorArrayImmediate.moistureDeltaPct !== null && (
                            <>
                              {' '}
                              · Δ {sensorArrayImmediate.moistureDeltaPct > 0 ? '+' : ''}
                              {sensorArrayImmediate.moistureDeltaPct}% ({sensorArrayImmediate.moistureTrend})
                            </>
                          )}
                        </span>
                      </div>

                      {plantTimeline.length > 1 && (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-3">
                            <label
                              htmlFor="sensor-array-scrubber"
                              className="type-label text-[#29362E] whitespace-nowrap"
                            >
                              Scrub array
                            </label>
                            <input
                              id="sensor-array-scrubber"
                              type="range"
                              min={0}
                              max={plantTimeline.length - 1}
                              step={1}
                              value={clampedTimelineIdx}
                              onChange={(e) => setTimelineCursor(Number(e.target.value))}
                              className="flex-1 accent-[#1E4332] cursor-pointer"
                            />
                            <span className="type-data text-[13px] text-[#141E18] w-14 text-right">
                              {clampedTimelineIdx + 1}/{plantTimeline.length}
                            </span>
                          </div>
                          {/* Downsampled O(1) moisture & runoff profile bars (<= 40 buckets) */}
                          <div
                            className="h-6 flex items-end gap-0.5 px-1 py-0.5 rounded bg-[#FCFBF8] border border-[#D8DAD0]"
                            aria-hidden="true"
                          >
                            {Array.from(sensorArrayImmediate.compactMoistureSparkline).map(
                              (val, idx, arr) => {
                                const bucketRatio =
                                  arr.length > 1 ? idx / (arr.length - 1) : 0;
                                const cursorRatio =
                                  plantTimeline.length > 1
                                    ? clampedTimelineIdx / (plantTimeline.length - 1)
                                    : 0;
                                const isCurrent =
                                  Math.abs(bucketRatio - cursorRatio) <=
                                  0.5 / Math.max(1, arr.length - 1);
                                const pct = Number.isNaN(val) ? 8 : Math.max(12, Math.min(100, val));
                                return (
                                  <div
                                    key={idx}
                                    style={{ height: `${pct}%` }}
                                    className={`flex-1 rounded-t-[2px] ${
                                      isCurrent
                                        ? 'bg-[#1E4332]'
                                        : Number.isNaN(val)
                                          ? 'bg-[#D8DAD0]'
                                          : 'bg-[#7BA9B8]'
                                    }`}
                                  />
                                );
                              }
                            )}
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                        {sensorArrayImmediate.depthProbes.map((probe) => (
                          <div
                            key={probe.id}
                            className="px-2.5 py-2 rounded-md bg-[#FCFBF8] border border-[#D8DAD0] flex items-center justify-between gap-2"
                          >
                            <div>
                              <p className="type-label text-[#141E18]">{probe.depthLabel}</p>
                              <p className="type-data text-[13px] text-[#425048]">{probe.provenance}</p>
                            </div>
                            <span className="type-data text-[13px] font-semibold text-[#141E18]">
                              {probe.readingPct !== null ? `${probe.readingPct}%` : '—'}
                            </span>
                          </div>
                        ))}
                        <div className="px-2.5 py-2 rounded-md bg-[#FCFBF8] border border-[#D8DAD0] flex items-center justify-between gap-2">
                          <div>
                            <p className="type-label text-[#141E18]">Drainage sensor</p>
                            <p className="type-data text-[13px] text-[#425048]">
                              {sensorArrayImmediate.drainageState.provenance}
                            </p>
                          </div>
                          <span
                            className={`type-data text-[13px] font-semibold ${
                              sensorArrayImmediate.drainageState.kind === 'sealed_blocked'
                                ? 'text-[#8F241E]'
                                : 'text-[#1E4332]'
                            }`}
                          >
                            {sensorArrayImmediate.drainageState.kind === 'open_outflow'
                              ? `${Math.round(sensorArrayImmediate.drainageState.runoffRatio * 100)}%`
                              : sensorArrayImmediate.drainageState.kind === 'sealed_blocked'
                                ? 'Blocked'
                                : '—'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT (6 cols): Interactive 3D Cutaway / 2D Schematic + Hydrology Controls */}
          <section className="mac-panel p-6 lg:col-span-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#D8DAD0]">
              <div>
                <h2 className="type-section-title text-[#141E18] inline-flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
                  <span>3D substrate porosity &amp; root architecture</span>
                </h2>
                <p className="type-meta text-[#425048] mt-1">
                  Interactive React Three Fiber cutaway showing air-filled vs. water-filled pores,
                  perched water fringe (WSU/Spomer), and species root oxygenation.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <SegmentedControl
                  ariaLabel="Hydrology visualization mode"
                  options={[
                    { value: '3d', label: '3D Cutaway' },
                    { value: '2d', label: '2D Schematic' },
                  ]}
                  value={visualMode}
                  onChange={setVisualMode}
                />
                {visualMode === '3d' && (
                  <button
                    type="button"
                    disabled={capturingSnapshot}
                    onClick={captureAndDownload3DSnapshot}
                    className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] type-label cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-55"
                  >
                    <Camera className="w-3.5 h-3.5 text-[#1E4332]" aria-hidden="true" />
                    <span>{capturingSnapshot ? 'Capturing…' : 'Export HD Snapshot'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleExportLabReport}
                  className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] type-label cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileDown className="w-3.5 h-3.5 text-[#1E4332]" aria-hidden="true" />
                  <span>Export Report</span>
                </button>
                <span
                  className={`px-2.5 py-1.5 rounded-[6px] border type-meta font-semibold whitespace-nowrap shrink-0 ${
                    stratEval.breathingRating === 'Optimal'
                      ? 'bg-[#E3ECE0] border-[#BFD3BA] text-[#1E4332]'
                      : stratEval.breathingRating === 'Acceptable'
                        ? 'bg-[#FBF0D9] border-[#DFC28B] text-[#78490B]'
                        : 'bg-[#FBE4DF] border-[#E4B4AB] text-[#8F241E]'
                  }`}
                >
                  <span className="type-data text-[13px]">{stratEval.aerationScore}/100</span> ·{' '}
                  {stratEval.breathingRating}
                </span>
              </div>
            </div>
            {snapshotStatus && (
              <div
                role="status"
                aria-live="polite"
                className="px-3 py-2 rounded-lg bg-[#E3ECE0] border border-[#BFD3BA] type-meta font-semibold text-[#1E4332] flex flex-wrap items-center justify-between gap-2"
              >
                <span className="type-data text-[13px]">{snapshotStatus}</span>
                <span className="font-normal text-[#29362E]">
                  Branded with PeteyCare Lab emblem &amp; provenance metadata
                </span>
              </div>
            )}

            {/* Real-World Greenhouse Diagnostic Scenario Presets */}
            <div className="rounded-[10px] border border-[#D8DAD0] bg-[#FCFBF8] px-3.5 py-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="type-label text-[#141E18]">
                  Real-world greenhouse scenarios
                </span>
                {hasAnySimulationOverride && (
                  <button
                    type="button"
                    onClick={resetAllSimulationOverrides}
                    className="inline-flex items-center gap-1 type-label text-[#1E4332] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Reset all overrides</span>
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {REAL_WORLD_SCENARIOS.map((sc) => {
                  const active = activeScenarioId === sc.id;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      title={sc.summary}
                      aria-pressed={active}
                      onClick={() => applyRealWorldScenario(sc)}
                      className={`px-2.5 py-1.5 rounded-[7px] border type-label transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#1E4332] border-[#142C21] text-white'
                          : 'bg-[#F4F3EE] border-[#D8DAD0] text-[#29362E] hover:bg-[#E3ECE0] hover:border-[#BFD3BA] hover:text-[#141E18]'
                      }`}
                    >
                      {sc.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Instant Soil Hydraulic Conductivity (K_sat) Toggle Control */}
            <div className="rounded-[10px] border border-[#D8DAD0] bg-[#F4F3EE] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="type-label text-[#141E18]">
                  <span>Soil hydraulic conductivity simulator (K_sat):</span>{' '}
                  <span className="type-data text-[13px] text-[#1E4332] font-semibold">
                    {activeHydraulicSpec.kSatCmH} cm/h
                  </span>{' '}
                  <span className="type-data text-[13px] text-[#425048]">
                    ({activeHydraulicSpec.kSatRangeLabel} · {activeHydraulicSpec.provenance})
                  </span>
                </div>
                {hydraulicPresetOverride !== null && (
                  <button
                    type="button"
                    onClick={() => setHydraulicPresetOverride(null)}
                    className="type-label text-[#1E4332] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    Reset to substrate default
                  </button>
                )}
              </div>

              <div
                className="grid grid-cols-2 sm:grid-cols-4 gap-1.5"
                role="group"
                aria-label="Soil hydraulic texture toggle"
              >
                {SOIL_HYDRAULIC_PRESET_LIST.map((preset) => {
                  const isActive = preset.id === activeHydraulicPreset;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => {
                        setActiveScenarioId(null);
                        setHydraulicPresetOverride(preset.id);
                      }}
                      className={`px-2.5 py-2 rounded-[8px] border text-left transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#1E4332] border-[#142C21] text-white'
                          : 'bg-white border-[#C4C8BA] text-[#141E18] hover:bg-[#FCFBF8]'
                      }`}
                    >
                      <p className={`type-label leading-tight ${isActive ? 'text-white' : 'text-[#141E18]'}`}>
                        {preset.shortLabel}
                      </p>
                      <p
                        className={`type-data text-[13px] mt-0.5 ${
                          isActive ? 'text-[#DCEBE1]' : 'text-[#425048]'
                        }`}
                      >
                        K_sat {preset.kSatCmH} cm/h
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1">
                <div className="px-2.5 py-1.5 rounded bg-[#FCFBF8] border border-[#D8DAD0]">
                  <p className="type-meta text-[#425048]">Water percolation</p>
                  <p className="type-data text-[13px] font-semibold text-[#141E18]">
                    {Math.round(sensorArrayImmediate.infiltrationVelocity01 * 100)}% rate
                  </p>
                </div>
                <div className="px-2.5 py-1.5 rounded bg-[#FCFBF8] border border-[#D8DAD0]">
                  <p className="type-meta text-[#425048]">Lateral spread</p>
                  <p className="type-data text-[13px] font-semibold text-[#141E18]">
                    {Math.round(sensorArrayImmediate.lateralSpread01 * 100)}% width
                  </p>
                </div>
                <div className="px-2.5 py-1.5 rounded bg-[#FCFBF8] border border-[#D8DAD0]">
                  <p className="type-meta text-[#425048]">Root xylem uptake</p>
                  <p className="type-data text-[13px] font-semibold text-[#1E4332]">
                    {Math.round(sensorArrayImmediate.rootUptakeFlux01 * 100)}% flux
                  </p>
                </div>
              </div>
              <p className="type-meta text-[#425048]">
                {activeHydraulicSpec.referenceNote}
              </p>

              {/* Surface Moisture & GLSL Water Diffusion Shader Slider */}
              <div className="pt-2.5 border-t border-[#D8DAD0] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="surface-moisture-diffusion"
                    className="inline-flex items-center gap-1.5 type-label text-[#141E18]"
                  >
                    <Droplets className="w-3.5 h-3.5 text-[#1E6C8E]" aria-hidden="true" />
                    <span>Surface moisture &amp; diffusion wave:</span>
                    <span className="type-data text-[13px] text-[#1E6C8E]">
                      {effectiveMoisturePct}%
                    </span>
                    <span className="type-data text-[13px] font-normal text-[#425048]">
                      ({effectiveMoistureProvenance})
                    </span>
                  </label>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveScenarioId(null);
                        const nextPct = Math.min(95, Math.max(35, effectiveMoisturePct + 18));
                        setSimulatedMoisturePct(nextPct);
                        setMoistureDiffusionNonce((n) => n + 1);
                      }}
                      className="px-2.5 py-1.5 rounded-md border border-[#BFD3BA] bg-[#E3ECE0] type-label text-[#1E4332] hover:bg-[#D5E4D0] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Pulse Watering
                    </button>
                    {simulatedMoisturePct !== null && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveScenarioId(null);
                          setSimulatedMoisturePct(null);
                          setMoistureDiffusionNonce((n) => n + 1);
                        }}
                        className="type-label text-[#1E4332] hover:underline cursor-pointer whitespace-nowrap"
                      >
                        Reset to telemetry
                      </button>
                    )}
                  </div>
                </div>
                <input
                  id="surface-moisture-diffusion"
                  type="range"
                  min={10}
                  max={95}
                  step={1}
                  value={effectiveMoisturePct}
                  onChange={(e) => {
                    setActiveScenarioId(null);
                    setSimulatedMoisturePct(Number(e.target.value));
                    setMoistureDiffusionNonce((n) => n + 1);
                  }}
                  className="w-full accent-[#1E6C8E] cursor-pointer"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 type-meta text-[#425048]">
                  <span>
                    Drag slider to trigger the GLSL wetting front diffusing from the perimeter
                    watering rim down to the root zone ({activeHydraulicSpec.shortLabel},{' '}
                    <span className="type-data text-[13px]">K_sat {activeHydraulicSpec.kSatCmH} cm/h</span>).
                  </span>
                </div>
              </div>

              {/* Soil Nitrogen, Phosphorus & Potassium (NPK) Simulation Toggles */}
              <div className="pt-2.5 border-t border-[#D8DAD0] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex flex-wrap items-center gap-1.5 type-label text-[#141E18]">
                    <Sprout className="w-3.5 h-3.5 text-[#1E4332]" aria-hidden="true" />
                    <span>Soil NPK nutrient simulation:</span>
                    <span className="type-data text-[13px] font-semibold text-[#1E4332]">
                      {nutrientEvaluation.uptakeEfficiencyPct}% tip uptake
                    </span>
                    <span className="type-data text-[13px] text-[#425048]">
                      ({nutrientEvaluation.limitingLabel} · {nutrientEvaluation.provenance})
                    </span>
                  </div>
                  {isNpkModified && (
                    <button
                      type="button"
                      onClick={() => setNpkProfile(DEFAULT_SOIL_NPK_PROFILE)}
                      className="type-label text-[#1E4332] hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Reset NPK
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      {
                        key: 'nitrogen',
                        symbol: 'N',
                        name: 'Nitrogen',
                        role: 'Shoot / mass-flow',
                        uptakePct: nutrientEvaluation.nitrogenUptakePct,
                      },
                      {
                        key: 'phosphorus',
                        symbol: 'P',
                        name: 'Phosphorus',
                        role: 'Root ATP / diffusion',
                        uptakePct: nutrientEvaluation.phosphorusUptakePct,
                      },
                      {
                        key: 'potassium',
                        symbol: 'K',
                        name: 'Potassium',
                        role: 'Stomatal / osmotic',
                        uptakePct: nutrientEvaluation.potassiumUptakePct,
                      },
                    ] as const
                  ).map((item) => {
                    const currentLevel = npkProfile[item.key];
                    return (
                      <div
                        key={item.key}
                        className="px-2.5 py-2 rounded-[8px] bg-[#FCFBF8] border border-[#D8DAD0] space-y-1.5"
                      >
                        <div className="flex items-baseline justify-between gap-1">
                          <span className="type-label text-[#141E18]">
                            {item.name} ({item.symbol})
                          </span>
                          <span className="type-data text-[13px] text-[#1E4332] font-semibold">
                            {item.uptakePct}%
                          </span>
                        </div>
                        <p className="type-meta text-[#425048] leading-tight">{item.role}</p>
                        <div
                          className="grid grid-cols-3 gap-1"
                          role="group"
                          aria-label={`${item.name} soil level`}
                        >
                          {NUTRIENT_LEVEL_OPTIONS.map((opt) => {
                            const active = currentLevel === opt.value;
                            const activeTone =
                              opt.value === 'optimal'
                                ? 'bg-[#1E4332] border-[#142C21] text-white'
                                : opt.value === 'deficient'
                                  ? 'bg-[#A6531A] border-[#7A3B10] text-white'
                                  : 'bg-[#7A2E4B] border-[#591F35] text-white';
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                aria-pressed={active}
                                title={`${item.name}: ${opt.label}`}
                                onClick={() => {
                                  setActiveScenarioId(null);
                                  setNpkProfile((prev) => ({
                                    ...prev,
                                    [item.key]: opt.value,
                                  }));
                                }}
                                className={`px-1.5 py-1 rounded-[6px] border type-label transition-colors cursor-pointer whitespace-nowrap ${
                                  active
                                    ? activeTone
                                    : 'bg-white border-[#C4C8BA] text-[#29362E] hover:bg-[#F4F3EE]'
                                }`}
                              >
                                {opt.shortLabel}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 type-meta text-[#425048]">
                  <span>{nutrientEvaluation.limitingDetail}</span>
                  <div className="flex flex-wrap items-center gap-3 font-semibold text-[#29362E] shrink-0">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#18A974]" aria-hidden="true" />
                      <span>High</span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#D99B2B]" aria-hidden="true" />
                      <span>Mod</span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#C45335]" aria-hidden="true" />
                      <span>Low</span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#8E3B56]" aria-hidden="true" />
                      <span>High EC</span>
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {visualMode === '3d' ? (
              <WorkspaceErrorBoundary
                sectionLabel="3D Substrate Porosity & Root Architecture Chamber"
                onFallbackAction={() => setVisualMode('2d')}
                fallbackActionLabel="Switch to 2D Schematic"
              >
                <HydrologyChamber3D
                  ref={chamber3DRef}
                  speciesId={speciesId}
                  potHeightCm={potHeightCm}
                  stoneLayerCm={stoneLayerCm}
                  carbonLayerCm={carbonLayerCm}
                  carbonMaterial={carbonMaterial}
                  hasDrainageHole={hasDrainageHole}
                  soilMixType={soilMixType}
                  compactionLevel={compactionLevel}
                  stratEval={stratEval}
                  telemetryRecord={deferredTelemetryRecord}
                  sensorArrayState={sensorArrayFor3D}
                  rootDepthReading={deferredRootDepthReading}
                  soilHydraulicPreset={deferredHydraulicPreset}
                  simulatedMoisturePct={deferredSimulatedMoisturePct}
                  moistureChangeNonce={moistureDiffusionNonce}
                  nutrientEvaluation={deferredNutrientEvaluation}
                  telemetryLabel={
                    boundPlant
                      ? `${boundPlant.instanceCode}${activeExperiment ? ` · ${activeExperiment.code}` : ''}`
                      : null
                  }
                  onRequestSnapshot={captureAndDownload3DSnapshot}
                  onSwitchTo2D={() => setVisualMode('2d')}
                />
              </WorkspaceErrorBoundary>
            ) : (
              <div className="rounded-[12px] border border-[#D8DAD0] bg-[#E8EDE4] p-4 space-y-2">
                <div className="flex items-center justify-between type-label text-[#29362E]">
                  <span className="inline-flex items-center gap-1.5">
                    <Box className="w-3.5 h-3.5 text-[#1E4332]" aria-hidden="true" />
                    <span>2D cross-section schematic</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setVisualMode('3d')}
                    className="type-label text-[#1E4332] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    Open interactive 3D cutaway
                  </button>
                </div>
                <svg
                  viewBox="0 0 390 284"
                  className="w-full h-auto"
                  role="img"
                  aria-label={`${species.commonName} pot cross-section showing uniform substrate, perched water table fringe, and optional bottom textural discontinuity`}
                >
                  <line x1="78" y1="16" x2="78" y2="44" stroke="#1E4332" strokeWidth="2" />
                  <polygon points="73,39 83,39 78,48" fill="#1E4332" />
                  <line x1="202" y1="16" x2="202" y2="44" stroke="#1E4332" strokeWidth="2" />
                  <polygon points="197,39 207,39 202,48" fill="#1E4332" />
                  <text
                    x="140"
                    y="22"
                    textAnchor="middle"
                    fill="#141E18"
                    fontSize="12"
                    fontWeight="600"
                    fontFamily="'Plus Jakarta Sans', sans-serif"
                  >
                    Perimeter watering zone
                  </text>
                  <text
                    x="140"
                    y="36"
                    textAnchor="middle"
                    fill="#8F241E"
                    fontSize="12"
                    fontFamily="'Plus Jakarta Sans', sans-serif"
                  >
                    Keep central stem crown dry
                  </text>

                  <rect x="134" y="38" width="12" height="16" rx="2" fill="#2F5943" />

                  <rect
                    x="56"
                    y="50"
                    width="168"
                    height="202"
                    rx="10"
                    fill="#FCFBF8"
                    stroke="#6B5A48"
                    strokeWidth="3"
                  />

                  <rect x="59" y={soilTopY} width="162" height={soilH} fill="#C6B49B" />

                  <rect
                    x="59"
                    y={perchedFringeTopY}
                    width="162"
                    height={perchedFringeH}
                    fill={stoneH > 0 || !hasDrainageHole ? '#7A5448' : '#7B8F8E'}
                    fillOpacity="0.48"
                  />
                  <line
                    x1="59"
                    y1={perchedFringeTopY}
                    x2="221"
                    y2={perchedFringeTopY}
                    stroke={stoneH > 0 || !hasDrainageHole ? '#8F241E' : '#1E4332'}
                    strokeDasharray="4 3"
                    strokeWidth="1.5"
                  />

                  <path
                    d={`M 140 ${soilTopY + 2} C 122 ${soilTopY + 34}, 96 ${soilTopY + 62}, 86 ${Math.min(soilTopY + soilH - 8, soilTopY + 115)}`}
                    stroke="#F4EFE6"
                    strokeWidth="2.2"
                    fill="none"
                  />
                  <path
                    d={`M 140 ${soilTopY + 2} C 158 ${soilTopY + 34}, 182 ${soilTopY + 62}, 194 ${Math.min(soilTopY + soilH - 8, soilTopY + 115)}`}
                    stroke="#F4EFE6"
                    strokeWidth="2.2"
                    fill="none"
                  />
                  <path
                    d={`M 140 ${soilTopY + 4} C 136 ${soilTopY + 40}, 130 ${soilTopY + 75}, 126 ${Math.min(soilTopY + soilH - 6, soilTopY + 125)}`}
                    stroke="#F4EFE6"
                    strokeWidth="1.8"
                    fill="none"
                  />
                  <path
                    d={`M 140 ${soilTopY + 4} C 148 ${soilTopY + 38}, 156 ${soilTopY + 74}, 162 ${Math.min(soilTopY + soilH - 6, soilTopY + 125)}`}
                    stroke="#F4EFE6"
                    strokeWidth="1.8"
                    fill="none"
                  />

                  {carbonH > 0 && (
                    <g>
                      <rect x="59" y={carbonTopY} width="162" height={carbonH} fill="#2A2F2C" />
                      {[72, 95, 118, 144, 168, 194].map((cx) => (
                        <circle
                          key={cx}
                          cx={cx}
                          cy={carbonTopY + carbonH / 2}
                          r={Math.min(3.5, Math.max(1.5, carbonH / 4))}
                          fill="#474F4A"
                        />
                      ))}
                    </g>
                  )}

                  {stoneH > 0 && (
                    <g>
                      <rect x="59" y={stoneTopY} width="162" height={stoneH} fill="#A3A79E" />
                      {[74, 96, 120, 142, 166, 190, 206].map((sx, idx) => (
                        <ellipse
                          key={sx}
                          cx={sx}
                          cy={stoneTopY + stoneH / 2 + (idx % 2 === 0 ? -2 : 2)}
                          rx="8"
                          ry={Math.min(5, Math.max(2.5, stoneH / 3.2))}
                          fill={idx % 2 === 0 ? '#7E847A' : '#BFC3BA'}
                          stroke="#5E635B"
                          strokeWidth="0.7"
                        />
                      ))}
                    </g>
                  )}

                  {hasDrainageHole ? (
                    <g>
                      <rect x="128" y="249" width="24" height="6" fill="#E8EDE4" />
                      <text
                        x="140"
                        y="271"
                        textAnchor="middle"
                        fill="#1E4332"
                        fontSize="12"
                        fontWeight="600"
                        fontFamily="'Plus Jakarta Sans', sans-serif"
                      >
                        Open drainage hole · Free outflow
                      </text>
                    </g>
                  ) : (
                    <text
                      x="140"
                      y="271"
                      textAnchor="middle"
                      fill="#8F241E"
                      fontSize="12"
                      fontWeight="600"
                      fontFamily="'Plus Jakarta Sans', sans-serif"
                    >
                      Sealed pot bottom · Severe hypoxia risk
                    </text>
                  )}

                  <line x1="224" y1={soilTopY + 26} x2="244" y2={soilTopY + 26} stroke="#4B5950" strokeWidth="1" />
                  <text
                    x="248"
                    y={soilTopY + 23}
                    fill="#141E18"
                    fontSize="12"
                    fontWeight="600"
                    fontFamily="'Plus Jakarta Sans', sans-serif"
                  >
                    Active Soil ({stratEval.activeSoilPct}%)
                  </text>
                  <text
                    x="248"
                    y={soilTopY + 37}
                    fill="#425048"
                    fontSize="12"
                    fontFamily="'IBM Plex Mono', monospace"
                  >
                    {rootDepthReading.depthCm !== null
                      ? `Root: ${rootDepthReading.depthCm} cm (${rootDepthReading.provenance})`
                      : 'Root: Unmeasured (RT-02)'}
                  </text>

                  <line
                    x1="224"
                    y1={perchedFringeTopY + perchedFringeH / 2}
                    x2="244"
                    y2={perchedFringeTopY + perchedFringeH / 2}
                    stroke={stoneH > 0 || !hasDrainageHole ? '#8F241E' : '#1E4332'}
                    strokeWidth="1"
                  />
                  <text
                    x="248"
                    y={perchedFringeTopY + perchedFringeH / 2 - 2}
                    fill={stoneH > 0 || !hasDrainageHole ? '#8F241E' : '#1E4332'}
                    fontSize="12"
                    fontWeight="600"
                    fontFamily="'Plus Jakarta Sans', sans-serif"
                  >
                    Perched Water Fringe
                  </text>
                  <text
                    x="248"
                    y={perchedFringeTopY + perchedFringeH / 2 + 12}
                    fill="#425048"
                    fontSize="12"
                    fontFamily="'Plus Jakarta Sans', sans-serif"
                  >
                    {stoneH > 0
                      ? `Elevated +${stoneLayerCm.toFixed(1)} cm by stone`
                      : hasDrainageHole
                        ? 'Lowest at pot base'
                        : 'Accumulates without drain'}
                  </text>

                  <line
                    x1="224"
                    y1={stoneH > 0 ? stoneTopY + stoneH / 2 : 242}
                    x2="244"
                    y2={stoneH > 0 ? stoneTopY + stoneH / 2 : 242}
                    stroke="#4B5950"
                    strokeWidth="1"
                  />
                  <text
                    x="248"
                    y={(stoneH > 0 ? stoneTopY + stoneH / 2 : 242) - 2}
                    fill="#141E18"
                    fontSize="12"
                    fontWeight="600"
                    fontFamily="'Plus Jakarta Sans', sans-serif"
                  >
                    Bottom Stone ({stratEval.stoneLayerPct}%)
                  </text>
                  <text
                    x="248"
                    y={(stoneH > 0 ? stoneTopY + stoneH / 2 : 242) + 12}
                    fill={stoneH > 0 ? '#8F241E' : '#1E4332'}
                    fontSize="12"
                    fontFamily="'Plus Jakarta Sans', sans-serif"
                  >
                    {stoneH > 0 ? 'Discontinuity raises water table' : '0 cm (Recommended)'}
                  </text>
                </svg>
              </div>
            )}

            {/* Interactive Hydrology Controls (Editable in Manual Sandbox; read-only snapshot when bound to Registered Telemetry) */}
            {sourceMode === 'telemetry' && boundPlant && (
              <div className="px-3.5 py-2.5 rounded-[9px] bg-[#F4F3EE] border border-[#D8DAD0] flex flex-wrap items-center justify-between gap-2 type-meta text-[#29362E]">
                <span>
                  Container geometry locked to registered specimen{' '}
                  <strong className="type-data text-[13px] font-semibold text-[#141E18]">
                    {boundPlant.instanceCode}
                  </strong>
                  . Adjust compaction below or fork to sandbox to simulate counterfactual mixes.
                </span>
                <button
                  type="button"
                  onClick={handleForkTelemetryToSandbox}
                  className="type-label text-[#1E4332] hover:underline whitespace-nowrap cursor-pointer shrink-0"
                >
                  Fork to Sandbox
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="pot-h" className="block type-label text-[#141E18] mb-1">
                  Pot interior height: <span className="type-data text-[13px]">{potHeightCm} cm</span>
                </label>
                <input
                  id="pot-h"
                  type="range"
                  min={10}
                  max={40}
                  step={1}
                  disabled={sourceMode === 'telemetry' && Boolean(boundPlant)}
                  value={potHeightCm}
                  onChange={(e) =>
                    setManual((prev) => ({ ...prev, potHeightCm: Number(e.target.value) }))
                  }
                  className="w-full accent-[#1E4332] cursor-pointer disabled:opacity-45"
                />
              </div>
              <div>
                <label htmlFor="stone-h" className="block type-label text-[#141E18] mb-1">
                  Bottom stone layer:{' '}
                  <span className="type-data text-[13px]">{stoneLayerCm.toFixed(1)} cm</span>
                </label>
                <input
                  id="stone-h"
                  type="range"
                  min={0}
                  max={8}
                  step={0.2}
                  disabled={sourceMode === 'telemetry' && Boolean(boundPlant)}
                  value={stoneLayerCm}
                  onChange={(e) =>
                    setManual((prev) => ({ ...prev, stoneLayerCm: Number(e.target.value) }))
                  }
                  className="w-full accent-[#1E4332] cursor-pointer disabled:opacity-45"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="carbon-mat" className="block type-label text-[#141E18] mb-1">
                  Carbon material classification
                </label>
                <select
                  id="carbon-mat"
                  disabled={sourceMode === 'telemetry' && Boolean(boundPlant)}
                  value={carbonMaterial}
                  onChange={(e) => {
                    const next = e.target.value as CarbonMaterialType;
                    setManual((prev) => ({
                      ...prev,
                      carbonMaterial: next,
                      carbonLayerCm:
                        next === 'none' || next === 'biochar_amended' ? 0 : prev.carbonLayerCm,
                    }));
                  }}
                  className="mac-input w-full px-3 py-2 type-label font-normal disabled:opacity-55"
                >
                  {CARBON_MATERIAL_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="carbon-h" className="block type-label text-[#141E18] mb-1">
                  Layered carbon band:{' '}
                  <span className="type-data text-[13px]">{carbonLayerCm.toFixed(1)} cm</span>
                </label>
                <input
                  id="carbon-h"
                  type="range"
                  min={0}
                  max={4}
                  step={0.2}
                  disabled={
                    (sourceMode === 'telemetry' && Boolean(boundPlant)) ||
                    carbonMaterial === 'none' ||
                    carbonMaterial === 'biochar_amended'
                  }
                  value={carbonLayerCm}
                  onChange={(e) =>
                    setManual((prev) => ({ ...prev, carbonLayerCm: Number(e.target.value) }))
                  }
                  className="w-full accent-[#1E4332] cursor-pointer disabled:opacity-40"
                />
              </div>
              <div>
                <label htmlFor="strat-mix" className="block type-label text-[#141E18] mb-1">
                  Primary soil mix
                </label>
                <select
                  id="strat-mix"
                  disabled={sourceMode === 'telemetry' && Boolean(boundPlant)}
                  value={soilMixType}
                  onChange={(e) =>
                    setManual((prev) => ({
                      ...prev,
                      soilMixType: e.target.value as SubstrateEvaluationInput['soilMixType'],
                    }))
                  }
                  className="mac-input w-full px-3 py-2 type-label font-normal disabled:opacity-55"
                >
                  <option value="chunky-aroid">Chunky Aroid Mix</option>
                  <option value="gritty-succulent">Gritty Mineral Succulent</option>
                  <option value="moisture-aerated">Aerated Rainforest Mix</option>
                  <option value="standard-peat">Standard Dense Peat</option>
                </select>
              </div>
              <div>
                <label htmlFor="strat-compact" className="block type-label text-[#141E18] mb-1">
                  Soil compaction
                </label>
                <select
                  id="strat-compact"
                  value={compactionLevel}
                  onChange={(e) =>
                    setManual((prev) => ({
                      ...prev,
                      compactionLevel: e.target
                        .value as SubstrateEvaluationInput['compactionLevel'],
                    }))
                  }
                  className="mac-input w-full px-3 py-2 type-label font-normal"
                >
                  <option value="loose">Loose / Fresh</option>
                  <option value="moderate">Moderate</option>
                  <option value="compacted">Compacted / Old</option>
                </select>
              </div>
              <div className="flex items-end pb-1">
                <label className="inline-flex items-center gap-2 type-label text-[#141E18] cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={sourceMode === 'telemetry' && Boolean(boundPlant)}
                    checked={hasDrainageHole}
                    onChange={(e) =>
                      setManual((prev) => ({ ...prev, hasDrainageHole: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#1E4332] disabled:opacity-45"
                  />
                  <span>Bottom drainage hole</span>
                </label>
              </div>
              <div className="sm:col-span-2 pt-2 border-t border-[#E4E5DC]">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label htmlFor="root-depth-cm" className="type-label text-[#141E18]">
                    Experimental root-depth scale (RT-02):{' '}
                    <span className="type-data text-[13px] text-[#1E4332]">
                      {rootDepthReading.depthCm !== null
                        ? `${rootDepthReading.depthCm.toFixed(1)} cm / ${potHeightCm} cm (${Math.round(rootDepthReading.depthRatioOfPot * 100)}%)`
                        : `Unmeasured · ${Math.round(rootDepthReading.depthRatioOfPot * 100)}% baseline`}
                    </span>
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="type-meta text-[#425048]">
                      Provenance:{' '}
                      <span className="type-data text-[13px]">{rootDepthReading.provenance}</span>
                    </span>
                    {(rootDepthCounterfactualCm !== null || manual.rootDepthCm !== null) && (
                      <button
                        type="button"
                        onClick={() => {
                          setRootDepthCounterfactualCm(null);
                          setManual((prev) => ({ ...prev, rootDepthCm: null }));
                        }}
                        className="type-label text-[#1E4332] hover:underline whitespace-nowrap cursor-pointer"
                      >
                        Reset to RT-02 telemetry
                      </button>
                    )}
                  </div>
                </div>
                <input
                  id="root-depth-cm"
                  type="range"
                  min={2}
                  max={potHeightCm}
                  step={0.5}
                  value={
                    rootDepthReading.depthCm ??
                    Number((potHeightCm * rootDepthReading.depthRatioOfPot).toFixed(1))
                  }
                  onChange={(e) => {
                    const nextDepth = Number(e.target.value);
                    setRootDepthCounterfactualCm(nextDepth);
                    setManual((prev) => ({
                      ...prev,
                      rootDepthCm: nextDepth,
                    }));
                  }}
                  className="w-full accent-[#1E4332] cursor-pointer"
                />
                <p className="type-meta text-[#425048] mt-1">
                  {rootDepthReading.kind === 'telemetry_measured' && boundPlant
                    ? `Scaled proportionally from registered ${rootDepthReading.source.replace('_', ' ')} for ${boundPlant.instanceCode}. Drag slider to simulate counterfactual root growth against the perched fringe.`
                    : rootDepthReading.kind === 'sandbox_override'
                      ? 'Simulating counterfactual root depth (inferred) — watch apical root tips and xylem uptake flow respond as roots cross the perched water table fringe.'
                      : 'Drag to simulate root depth against container height and perched fringe, or log "root_depth_cm: <value>" under RT-02 telemetry for registered plants.'}
                </p>
              </div>
            </div>

            {/* Key Verdict Always Visible */}
            <div className="pt-3 border-t border-[#D8DAD0] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="type-card-title text-[#141E18]">
                  Perched water table risk:{' '}
                  <span
                    className={
                      stratEval.perchedWaterRisk === 'High'
                        ? 'text-[#8F241E]'
                        : stratEval.perchedWaterRisk === 'Moderate'
                          ? 'text-[#78490B]'
                          : 'text-[#1E4332]'
                    }
                  >
                    {stratEval.perchedWaterRisk}
                  </span>
                </p>
              </div>
              <p className="type-body text-[#29362E]">
                {stratEval.perchedWaterShiftNote}
              </p>
              <div className="p-3.5 rounded-[9px] bg-[#E3ECE0] border border-[#BFD3BA] text-[#141E18] space-y-1.5">
                <p className="type-label text-[#1E4332]">Evidence-backed recommendation</p>
                {stratEval.recommendations.map((r, i) => (
                  <p key={i} className="type-body text-[#29362E]">
                    {r}
                  </p>
                ))}
              </div>

              <DisclosureSection
                title="Detailed hydrology findings & model caveats"
                summary={`${stratEval.findings.length} notes`}
              >
                <ul className="list-disc pl-5 space-y-1.5 type-body text-[#29362E]">
                  {stratEval.findings.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
                <p className="mt-2.5 type-meta text-[#425048]">{stratEval.modelDisclaimer}</p>
              </DisclosureSection>
            </div>
          </section>

          {/* RIGHT (6 cols): Species Root Structure, Water Placement & Formulation */}
          <div className="lg:col-span-6 space-y-6">
            <section className="mac-panel p-6 space-y-5">
              <div className="pb-3.5 border-b border-[#D8DAD0] flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <p className="type-meta font-semibold text-[#425048]">
                    Root anatomy &amp; uptake · Provenance:{' '}
                    <span className="type-data text-[13px]">{profile.evidenceSummary}</span>
                  </p>
                  <h2 className="mt-1 type-section-title text-[#141E18]">
                    {species.commonName}
                  </h2>
                </div>
                <span className="type-data text-[13px] text-[#1E4332] font-semibold">
                  O₂ Demand: {profile.rootArchitecture.oxygenDemand} · AFP:{' '}
                  {profile.waterAbsorptionAndPlacement.measuredAfpTargetPct
                    ? `${profile.waterAbsorptionAndPlacement.measuredAfpTargetPct[0]}–${profile.waterAbsorptionAndPlacement.measuredAfpTargetPct[1]}%`
                    : `Unmeasured (${profile.waterAbsorptionAndPlacement.afpResearchTaskId})`}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-2">
                  <p className="type-card-title text-[#141E18] inline-flex items-center gap-1.5">
                    <Sprout className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
                    <span>Root structure</span>
                  </p>
                  <p className="type-label text-[#1E4332]">
                    {profile.rootArchitecture.classification}
                  </p>
                  <p className="type-body text-[#29362E]">
                    {profile.rootArchitecture.morphology}
                  </p>
                  <p className="type-meta text-[#425048]">
                    Measured root depth:{' '}
                    <span className="type-data text-[13px]">
                      {profile.rootArchitecture.measuredRootDepthCm
                        ? `${profile.rootArchitecture.measuredRootDepthCm[0]}–${profile.rootArchitecture.measuredRootDepthCm[1]} cm`
                        : `null — pending ${profile.rootArchitecture.rootDepthResearchTaskId}`}
                    </span>
                  </p>
                </div>

                <div className="space-y-2">
                  <p className="type-card-title text-[#141E18] inline-flex items-center gap-1.5">
                    <Droplets className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
                    <span>Water absorption placement</span>
                  </p>
                  <p className="type-label text-[#1E4332]">
                    {profile.waterAbsorptionAndPlacement.optimalPlacement}
                  </p>
                  <ol className="list-decimal pl-5 space-y-1.5 type-body text-[#29362E]">
                    {profile.waterAbsorptionAndPlacement.techniqueSteps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-[#D8DAD0]">
                <div className="p-3.5 rounded-[9px] bg-[#FBE4DF] border border-[#E4B4AB] text-[#8F241E]">
                  <p className="type-label text-[#8F241E] inline-flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Crown avoidance rule</span>
                  </p>
                  <p className="mt-1 type-body text-[#8F241E]">
                    {profile.waterAbsorptionAndPlacement.crownAvoidanceWarning}
                  </p>
                </div>
                <div className="p-3.5 rounded-[9px] bg-[#F4F3EE] border border-[#D8DAD0] text-[#141E18]">
                  <p className="type-label text-[#141E18]">Water chemistry &amp; cadence</p>
                  <p className="mt-1 type-body text-[#29362E]">
                    {profile.waterAbsorptionAndPlacement.waterQualityNote}
                  </p>
                </div>
              </div>

              <DisclosureSection title="Rhizosphere hypoxia sensitivity">
                <p className="type-body text-[#29362E]">
                  {profile.rootArchitecture.rhizosphereSensitivity}
                </p>
              </DisclosureSection>
            </section>

            {/* Soil Formulation + Collapsible Hydrology & Carbon Science Reference */}
            <section className="mac-panel p-6 space-y-4">
              <div className="pb-3 border-b border-[#D8DAD0] flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h3 className="type-card-title text-[#141E18]">
                    {profile.substratePractice.mixName}
                  </h3>
                  <p className="type-meta text-[#425048] mt-1">
                    {profile.substratePractice.drainageClass} · pH tendency:{' '}
                    <span className="font-semibold text-[#141E18]">
                      {profile.substratePractice.phTendency}
                    </span>
                  </p>
                </div>
              </div>

              <div className="divide-y divide-[#E4E5DC]">
                {profile.substratePractice.components.map((comp) => (
                  <div key={comp.material} className="py-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="type-label text-[#141E18]">{comp.material}</span>
                      <span className="type-data text-[13px] text-[#1E4332] font-semibold">
                        {comp.qualitativeProportion}
                      </span>
                    </div>
                    <p className="type-body text-[#425048]">{comp.role}</p>
                  </div>
                ))}
              </div>

              <DisclosureSection
                title="Container hydrology physics & carbon amendment safety"
                summary="WSU / Spomer & BBQ charcoal prohibition"
              >
                <div className="space-y-4 type-body text-[#29362E]">
                  <div className="space-y-1.5">
                    <p className="type-label text-[#141E18]">
                      1. Container Drainage &amp; Perched Water Table
                    </p>
                    <p className="text-[#1E4332] font-medium">
                      {profile.substratePractice.hydrologyGuidance.drainageHolePolicy}
                    </p>
                    <p className="text-[#8F241E]">
                      {profile.substratePractice.hydrologyGuidance.bottomStoneLayerVerdict}
                    </p>
                    <p>{profile.substratePractice.hydrologyGuidance.perchedWaterTablePhysics}</p>
                  </div>

                  <div className="space-y-1.5 pt-3 border-t border-[#D8DAD0]">
                    <p className="type-label text-[#141E18]">
                      2. Carbon Materials (Charcoal vs. Activated Carbon vs. Biochar)
                    </p>
                    <p>
                      <strong>Horticultural charcoal:</strong>{' '}
                      {profile.substratePractice.carbonAmendmentGuidance.horticulturalCharcoalNote}
                    </p>
                    <p>
                      <strong>Activated carbon:</strong>{' '}
                      {profile.substratePractice.carbonAmendmentGuidance.activatedCarbonNote}
                    </p>
                    <p>
                      <strong>Biochar:</strong>{' '}
                      {profile.substratePractice.carbonAmendmentGuidance.biocharNote}
                    </p>
                    <p className="text-[#8F241E] font-semibold">
                      {profile.substratePractice.carbonAmendmentGuidance.safetyWarning}
                    </p>
                  </div>
                </div>
              </DisclosureSection>
            </section>
          </div>
          </div>

          {/* 30-Day Recharts Predicted Biomass Accumulation & Growth Rate Trajectory */}
          <WorkspaceErrorBoundary sectionLabel="Biomass Accumulation Chart">
            <BiomassAccumulationChart
              speciesId={speciesId}
              speciesName={species.commonName}
              profile={profile}
              hydraulicPreset={activeHydraulicSpec}
              effectiveMoisturePct={effectiveMoisturePct}
              moistureProvenance={effectiveMoistureProvenance}
              hasDrainageHole={hasDrainageHole}
              stoneLayerCm={stoneLayerCm}
              potHeightCm={potHeightCm}
              potVolumeL={boundPlant?.potVolumeL ?? null}
              compactionLevel={compactionLevel}
              carbonMaterial={carbonMaterial}
              stratEval={stratEval}
              rootDepthReading={rootDepthReading}
              sensorArrayState={sensorArrayImmediate}
              npkProfile={npkProfile}
              telemetryLabel={
                boundPlant
                  ? `${boundPlant.instanceCode}${activeExperiment ? ` · ${activeExperiment.code}` : ''}`
                  : null
              }
            />
          </WorkspaceErrorBoundary>

          {/* Secondary Chart: Historical Root-Tip Elongation & NPK-to-Structure Correlation */}
          <WorkspaceErrorBoundary sectionLabel="Historical Root-Tip Growth & NPK Correlation">
            <RootTipGrowthHistoryChart
              speciesId={speciesId}
              speciesName={species.commonName}
              profile={profile}
              hydraulicPreset={activeHydraulicSpec}
              effectiveMoisturePct={effectiveMoisturePct}
              hasDrainageHole={hasDrainageHole}
              stoneLayerCm={stoneLayerCm}
              potHeightCm={potHeightCm}
              stratEval={stratEval}
              rootDepthReading={rootDepthReading}
              sensorArrayState={sensorArrayImmediate}
              npkProfile={npkProfile}
              nutrientEvaluation={nutrientEvaluation}
              plantTimeline={plantTimeline}
              activeTimelineIndex={clampedTimelineIdx}
              sourceMode={sourceMode}
              telemetryLabel={
                boundPlant
                  ? `${boundPlant.instanceCode}${activeExperiment ? ` · ${activeExperiment.code}` : ''}`
                  : null
              }
            />
          </WorkspaceErrorBoundary>
        </div>
      )}

      {activeTab === 'pathology' && (
        <div className="space-y-6">
          {/* Interactive Visual Symptom Differential Hypothesis Matcher */}
          <section className="mac-panel p-6 space-y-4">
            <div className="pb-3 border-b border-[#D8DAD0]">
              <h2 className="type-section-title text-[#141E18] inline-flex items-center gap-2">
                <Microscope className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
                <span>Visual Symptom Differential Hypothesis Matcher</span>
              </h2>
              <p className="type-body text-[#29362E] mt-1">
                Ranks candidate abiotic/biotic hypotheses from visible symptoms and uncalibrated
                probe cues for {species.commonName}. Visible foliar lesions are{' '}
                <strong>never</strong> confirmed laboratory pathogen diagnoses.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <div className="md:col-span-6">
                <label htmlFor="tri-sym" className="block type-label text-[#141E18] mb-1">
                  Observed visual symptoms (comma-separated)
                </label>
                <input
                  id="tri-sym"
                  value={triageSymptoms}
                  onChange={(e) => setTriageSymptoms(e.target.value)}
                  placeholder="e.g. yellow halo, brown spots, webbing, white powder, mushy roots"
                  className="mac-input w-full px-3 py-2 type-label font-normal"
                />
              </div>
              <div className="md:col-span-3">
                <label htmlFor="tri-moist" className="block type-label text-[#141E18] mb-1">
                  Raw moisture index (<span className="type-data text-[13px]">{triageMoisture}%</span>{' '}
                  · uncalibrated)
                </label>
                <input
                  id="tri-moist"
                  type="range"
                  min={0}
                  max={100}
                  value={triageMoisture}
                  onChange={(e) => setTriageMoisture(Number(e.target.value))}
                  className="w-full accent-[#1E4332] cursor-pointer"
                />
              </div>
              <div className="md:col-span-3 pb-1.5">
                <label className="inline-flex items-center gap-2 type-label text-[#141E18] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={triageStanding}
                    onChange={(e) => setTriageStanding(e.target.checked)}
                    className="w-4 h-4 accent-[#1E4332]"
                  />
                  <span>Standing saucer water</span>
                </label>
              </div>
            </div>

            {differentialMatches.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                {differentialMatches.slice(0, 3).map((m) => (
                  <div
                    key={m.disease.id}
                    className="p-4 rounded-[10px] bg-[#F4F3EE] border border-[#D8DAD0] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="type-card-title text-[#141E18]">
                        {m.disease.name}
                      </span>
                      <span className="type-data text-[13px] font-semibold text-[#8F241E] shrink-0">
                        Score {m.matchScore}
                      </span>
                    </div>
                    <p className="type-meta font-semibold text-[#78490B]">
                      Inferred hypothesis · Unconfirmed
                    </p>
                    <p className="type-body text-[#29362E]">
                      <strong>Care override:</strong> {m.disease.careEngineOverride}
                    </p>
                    {m.requiredVerificationSteps.length > 0 && (
                      <div className="pt-2 border-t border-[#D8DAD0]">
                        <p className="type-label text-[#141E18]">
                          Verification required:
                        </p>
                        <ul className="list-disc pl-4 type-meta text-[#425048] space-y-1 mt-1">
                          {m.requiredVerificationSteps.slice(0, 2).map((step, idx) => (
                            <li key={idx}>{step}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            <BotanySymptomDecisionScorer
              speciesId={speciesId}
              speciesCommonName={species.commonName}
              speciesScientificName={species.latinName}
              observedSymptoms={triageSymptoms}
              rawMoistureIndexPct={triageMoisture}
              standingSaucerWater={triageStanding}
              hydrologyContext={{
                potHeightCm,
                hasDrainageHole,
                stoneLayerCm,
                soilMixType,
                compactionLevel,
                perchedWaterRisk: stratEval.perchedWaterRisk,
                carbonMaterial,
              }}
            />
          </section>

          {/* Complete 10-Pathology Training & Remediation Catalog */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="type-section-title text-[#141E18]">
                Visual symptom annotation catalog &amp; verification protocols
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    'all',
                    'Fungal / Oomycete',
                    'Bacterial',
                    'Physiological',
                    'Arthropod Pest',
                    'Abiotic Mineral',
                  ] as const
                ).map((cls) => (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => setPathogenFilter(cls)}
                    aria-pressed={pathogenFilter === cls}
                    className={`px-3.5 py-1.5 rounded-xl type-label whitespace-nowrap cursor-pointer ${
                      pathogenFilter === cls
                        ? 'wf-cartoon-card mac-button-primary text-[#1E4332]'
                        : 'mac-button-secondary text-[#29362E]'
                    }`}
                  >
                    {cls === 'all' ? 'All classes' : cls}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {filteredDiseases.map((d) => (
                <article key={d.id} className="mac-panel p-5 space-y-3.5">
                  <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#D8DAD0]">
                    <div>
                      <h4 className="type-card-title text-[#141E18]">{d.name}</h4>
                      <p className="type-meta italic text-[#425048] mt-0.5">
                        {d.scientificAgent}
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded bg-[#F4F3EE] border border-[#D8DAD0] type-data text-[13px] font-semibold text-[#29362E] shrink-0">
                      ROI: {d.targetBboxLabel}
                    </span>
                  </div>

                  <div>
                    <p className="type-label text-[#141E18] mb-1">
                      Visual symptom labeling cues (unconfirmed without inspection)
                    </p>
                    <ul className="list-disc pl-5 space-y-1 type-body text-[#29362E]">
                      {d.visualDiagnosticCues.map((cue, i) => (
                        <li key={i}>{cue}</li>
                      ))}
                    </ul>
                  </div>

                  <p className="type-body text-[#8F241E] inline-flex items-start gap-1.5">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-1" aria-hidden="true" />
                    <span>
                      <strong>Care engine override:</strong> {d.careEngineOverride}
                    </span>
                  </p>

                  <DisclosureSection
                    title="Horticultural remediation & substrate protocol"
                    summary={`${d.bestSolutionPractices.length} steps`}
                  >
                    <div className="space-y-3 type-body text-[#29362E]">
                      <div>
                        <p className="type-label text-[#1E4332] mb-1 inline-flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                          <span>Horticultural best practices</span>
                        </p>
                        <ol className="list-decimal pl-5 space-y-1">
                          {d.bestSolutionPractices.map((step, i) => (
                            <li key={i}>{step}</li>
                          ))}
                        </ol>
                      </div>
                      <div className="pt-2 border-t border-[#D8DAD0]">
                        <p className="type-label text-[#141E18]">
                          Container hydrology &amp; substrate remediation
                        </p>
                        <p className="mt-1">{d.soilAndLayerRemediation}</p>
                      </div>
                    </div>
                  </DisclosureSection>
                </article>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
