import { BiomassProjectionResult } from './biomassGrowthModel';
import { SpeciesBotanicalProfile, SubstrateEvaluationResult } from './botanicalScience';
import { RootTipHistoryResult } from './rootTipGrowthHistory';
import { MappedSensorArray3DState, SoilHydraulicPresetSpec } from './sensorArrayMapper';
import { SoilNpkProfile, SoilNutrientUptakeEvaluation } from './soilNutrientModel';
import { EpistemicOrigin, RootDepthTelemetryReading } from './substratePorosityModel';
import { CarbonMaterialType } from '../types/annotation';

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function slugifyLabToken(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'specimen';
}

export function formatUtcFileStamp(date = new Date()): string {
  return date.toISOString().slice(0, 19).replace(/[:T]/g, '-');
}

/**
 * Builds an RFC-4180 CSV export of the 30-day predicted biomass accumulation series
 * with explicit epistemic provenance tags for downstream R / Python / Excel analysis.
 */
export function exportBiomassProjectionCsv(params: {
  speciesId: string;
  speciesName: string;
  kewAcceptedName: string;
  hydraulicPreset: SoilHydraulicPresetSpec;
  effectiveMoisturePct: number;
  moistureProvenance: EpistemicOrigin;
  npkProfile: SoilNpkProfile;
  projection: BiomassProjectionResult;
  telemetryLabel: string | null;
}): string {
  const exportedAtIso = new Date().toISOString();
  const header = [
    'day',
    'day_label',
    'cumulative_biomass_g',
    'net_gain_g',
    'daily_growth_rate_g_per_day',
    'optimal_biomass_g',
    'optimal_growth_rate_g_per_day',
    'water_availability_pct',
    'oxygen_sufficiency_pct',
    'hydraulic_efficiency_pct',
    'k_sat_cm_h',
    'hydraulic_preset',
    'moisture_pct',
    'moisture_provenance',
    'soil_n',
    'soil_p',
    'soil_k',
    'species_id',
    'kew_accepted_name',
    'telemetry_ref',
    'row_provenance',
    'exported_at_utc',
  ];

  const rows = params.projection.points.map((pt) =>
    [
      pt.day,
      pt.dayLabel,
      pt.cumulativeBiomassG.toFixed(3),
      pt.netGainG.toFixed(3),
      pt.dailyGrowthRateGPerDay.toFixed(4),
      pt.optimalBiomassG.toFixed(3),
      pt.optimalGrowthRateGPerDay.toFixed(4),
      pt.waterAvailabilityPct,
      pt.oxygenSufficiencyPct,
      pt.hydraulicEfficiencyPct,
      params.hydraulicPreset.kSatCmH,
      params.hydraulicPreset.id,
      Math.round(params.effectiveMoisturePct),
      params.moistureProvenance,
      params.npkProfile.nitrogen,
      params.npkProfile.phosphorus,
      params.npkProfile.potassium,
      params.speciesId,
      params.kewAcceptedName,
      params.telemetryLabel ?? 'manual_sandbox',
      pt.provenance,
      exportedAtIso,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const csv = [header.join(','), ...rows].join('\n');
  const filename = `peteycare-biomass-30d-${slugifyLabToken(params.speciesId)}-${params.hydraulicPreset.id}-${formatUtcFileStamp()}.csv`;
  downloadTextFile(filename, csv, 'text/csv;charset=utf-8');
  return filename;
}

/**
 * Builds an RFC-4180 CSV export of the historical root-tip elongation & NPK structural correlation series.
 */
export function exportRootTipHistoryCsv(params: {
  speciesId: string;
  kewAcceptedName: string;
  hydraulicPreset: SoilHydraulicPresetSpec;
  npkProfile: SoilNpkProfile;
  nutrientEvaluation: SoilNutrientUptakeEvaluation;
  history: RootTipHistoryResult;
  telemetryLabel: string | null;
}): string {
  const exportedAtIso = new Date().toISOString();
  const header = [
    'checkpoint_index',
    'date_label',
    'timestamp_label',
    'root_tip_growth_rate_mm_day',
    'npk_uptake_efficiency_pct',
    'structural_development_index',
    'active_tip_count_est',
    'moisture_pct',
    'pearson_r_window',
    'soil_n',
    'soil_p',
    'soil_k',
    'k_sat_cm_h',
    'species_id',
    'kew_accepted_name',
    'telemetry_ref',
    'row_provenance',
    'exported_at_utc',
  ];

  const rows = params.history.points.map((pt, idx) =>
    [
      idx + 1,
      pt.dateLabel,
      pt.fullTimestampLabel,
      pt.rootTipGrowthRateMmDay.toFixed(3),
      pt.npkUptakeEfficiencyPct,
      pt.structuralDevelopmentIndex.toFixed(2),
      pt.activeTipCountEstimate,
      pt.moisturePct ?? '',
      params.history.pearsonR !== null ? params.history.pearsonR.toFixed(4) : '',
      params.npkProfile.nitrogen,
      params.npkProfile.phosphorus,
      params.npkProfile.potassium,
      params.hydraulicPreset.kSatCmH,
      params.speciesId,
      params.kewAcceptedName,
      params.telemetryLabel ?? 'manual_sandbox',
      pt.provenance,
      exportedAtIso,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const csv = [header.join(','), ...rows].join('\n');
  const filename = `peteycare-root-tip-history-${slugifyLabToken(params.speciesId)}-${formatUtcFileStamp()}.csv`;
  downloadTextFile(filename, csv, 'text/csv;charset=utf-8');
  return filename;
}

/**
 * Exports a complete, reproducible PeteyCare Lab Soil & Root Hydrology dossier (JSON)
 * capturing physical container units (cm, L, cm/h), NPK evaluation, RT-02 root depth,
 * substrate stratigraphy, and epistemic provenance metadata.
 */
export function exportSoilLabReportJson(params: {
  speciesId: string;
  speciesName: string;
  profile: SpeciesBotanicalProfile;
  sourceMode: 'telemetry' | 'sandbox';
  telemetryLabel: string | null;
  experimentLabel: string | null;
  potHeightCm: number;
  potVolumeL: number | null;
  hasDrainageHole: boolean;
  stoneLayerCm: number;
  carbonMaterial: CarbonMaterialType;
  carbonLayerCm: number;
  soilMixType: string;
  compactionLevel: string;
  hydraulicPreset: SoilHydraulicPresetSpec;
  effectiveMoisturePct: number;
  moistureProvenance: EpistemicOrigin;
  rootDepthReading: RootDepthTelemetryReading;
  stratEval: SubstrateEvaluationResult;
  sensorArrayState: MappedSensorArray3DState;
  npkProfile: SoilNpkProfile;
  nutrientEvaluation: SoilNutrientUptakeEvaluation;
}): string {
  const exportedAtIso = new Date().toISOString();
  const payload = {
    schema: 'peteycare.botany_soil_lab_report.v1',
    platform: 'PeteyCare Lab — Botanical Data Engineering & ML Platform',
    exportedAtUtc: exportedAtIso,
    sourceMode: params.sourceMode,
    specimen: {
      speciesId: params.speciesId,
      commonName: params.speciesName,
      kewAcceptedName: params.profile.kewAcceptedName,
      kewUrl: params.profile.kewUrl,
      telemetryRef: params.telemetryLabel,
      experimentRef: params.experimentLabel,
    },
    containerContract: {
      potHeightCm: params.potHeightCm,
      potVolumeL: params.potVolumeL,
      hasDrainageHole: params.hasDrainageHole,
      bottomStoneLayerCm: params.stoneLayerCm,
      carbonMaterial: params.carbonMaterial,
      carbonLayerCm: params.carbonLayerCm,
      soilMixType: params.soilMixType,
      compactionLevel: params.compactionLevel,
    },
    hydraulics: {
      presetId: params.hydraulicPreset.id,
      label: params.hydraulicPreset.label,
      kSatCmH: params.hydraulicPreset.kSatCmH,
      kSatRangeLabel: params.hydraulicPreset.kSatRangeLabel,
      provenance: params.hydraulicPreset.provenance,
      effectiveMoisturePct: params.effectiveMoisturePct,
      moistureProvenance: params.moistureProvenance,
      infiltrationVelocityPct: Math.round(params.sensorArrayState.infiltrationVelocity01 * 100),
      lateralSpreadPct: Math.round(params.sensorArrayState.lateralSpread01 * 100),
      rootUptakeFluxPct: Math.round(params.sensorArrayState.rootUptakeFlux01 * 100),
      depthProbes: params.sensorArrayState.depthProbes,
    },
    rootDepthTelemetryRt02: {
      depthCm: params.rootDepthReading.depthCm,
      depthRatioOfPot: Number(params.rootDepthReading.depthRatioOfPot.toFixed(3)),
      kind: params.rootDepthReading.kind,
      provenance: params.rootDepthReading.provenance,
      source: params.rootDepthReading.source,
    },
    soilNutrientsNpk: {
      profile: params.npkProfile,
      summaryCode: params.nutrientEvaluation.summaryCode,
      uptakeEfficiencyPct: params.nutrientEvaluation.uptakeEfficiencyPct,
      nitrogenUptakePct: params.nutrientEvaluation.nitrogenUptakePct,
      phosphorusUptakePct: params.nutrientEvaluation.phosphorusUptakePct,
      potassiumUptakePct: params.nutrientEvaluation.potassiumUptakePct,
      regime: params.nutrientEvaluation.regime,
      limitingLabel: params.nutrientEvaluation.limitingLabel,
      limitingDetail: params.nutrientEvaluation.limitingDetail,
      provenance: params.nutrientEvaluation.provenance,
    },
    stratigraphyVerdict: {
      aerationScore: params.stratEval.aerationScore,
      breathingRating: params.stratEval.breathingRating,
      perchedWaterRisk: params.stratEval.perchedWaterRisk,
      activeSoilPct: params.stratEval.activeSoilPct,
      stoneLayerPct: params.stratEval.stoneLayerPct,
      carbonLayerPct: params.stratEval.carbonLayerPct,
      perchedWaterShiftNote: params.stratEval.perchedWaterShiftNote,
      recommendations: params.stratEval.recommendations,
      modelDisclaimer: params.stratEval.modelDisclaimer,
    },
  };

  const filename = `peteycare-soil-lab-report-${slugifyLabToken(params.speciesId)}-${formatUtcFileStamp()}.json`;
  downloadTextFile(filename, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
  return filename;
}
