export type DecisionProvenance = 'predicted';

export interface CalibratedNoulCheck {
  key: string;
  label: string;
  /** Calibrated P(true) from gemini-decision-1, clamped by API to [0.01, 0.99] */
  probability: number;
  /** Calibrated max(p, 1 - p) */
  confidence: number;
  /** Thresholded verdict derived strictly inside (0.01, 0.99) */
  passed: boolean;
}

export interface CalibratedChoiceResult<T extends string = string> {
  choice: T;
  effectiveChoice: T | 'human_review';
  confidence: number;
  confidenceThreshold: number;
  probabilities: Record<string, number>;
}

export interface CalibratedScoreResult {
  score: number;
  maxLevel: number;
  normalized: number;
  confidence: number;
  topLevelIndex: number;
  topLevelLabel: string;
  legend: Record<string, string>;
  probabilities: Record<string, number>;
}

export type DatasetTriageLane =
  | 'ready_for_focus_label'
  | 'needs_rights_or_source_check'
  | 'needs_pathology_review'
  | 'flag_low_quality'
  | 'other';

export interface DatasetTriageRequestPayload {
  sampleId: string;
  fileName: string;
  speciesId?: string;
  speciesLabel?: string;
  source?: string;
  dataOrigin?: string;
  rightsStatus?: string;
  status?: string;
  split?: string;
  notes?: string;
  existingBlockers?: string[];
  hasOriginalAsset?: boolean;
  /** Optional validated image data URL (jpeg/png/webp, <= 5 MB) */
  imageDataUrl?: string;
}

export interface DatasetTriageDecisionResult {
  sampleId: string;
  model: 'gemini-decision-1';
  provenance: DecisionProvenance;
  proposalOnly: true;
  evaluatedAt: string;
  multimodalUsed: boolean;
  gates: {
    photoIsClearFocused: CalibratedNoulCheck;
    containsVisibleFoliage: CalibratedNoulCheck;
    suspectedSyntheticOrPlaceholder: CalibratedNoulCheck;
  };
  triageLane: CalibratedChoiceResult<DatasetTriageLane>;
  readiness: CalibratedScoreResult;
}

export type BotanyDifferentialCategory =
  | 'abiotic_hydrology_stress'
  | 'fungal_or_oomycete_hypothesis'
  | 'bacterial_lesion_hypothesis'
  | 'arthropod_pest_hypothesis'
  | 'abiotic_mineral_or_light'
  | 'other';

export interface BotanySymptomTriageRequestPayload {
  speciesId: string;
  speciesCommonName: string;
  speciesScientificName?: string;
  observedSymptoms: string;
  /** Strictly uncalibrated raw probe reading (0–100) */
  rawMoistureIndexPct: number;
  standingSaucerWater: boolean;
  hydrologyContext: {
    potHeightCm: number;
    hasDrainageHole: boolean;
    stoneLayerCm: number;
    soilMixType: string;
    compactionLevel: string;
    perchedWaterRisk: string;
    carbonMaterial: string;
  };
  /** Optional validated leaf/root photo data URL (jpeg/png/webp, <= 5 MB) */
  imageDataUrl?: string;
}

export interface BotanySymptomDecisionResult {
  model: 'gemini-decision-1';
  provenance: DecisionProvenance;
  confirmedDiagnosis: false;
  evaluatedAt: string;
  multimodalUsed: boolean;
  gates: {
    suggestsRootHypoxiaRisk: CalibratedNoulCheck;
    suggestsFoliarPathogenLesion: CalibratedNoulCheck;
    suggestsPestInfestation: CalibratedNoulCheck;
    requiresPhysicalRootInspection: CalibratedNoulCheck;
  };
  primaryDifferential: CalibratedChoiceResult<BotanyDifferentialCategory>;
  inspectionUrgency: CalibratedScoreResult;
}

export interface DecisionApiErrorResponse {
  ok: false;
  code:
    | 'INVALID_INPUT'
    | 'IMAGE_TOO_LARGE'
    | 'UNSUPPORTED_MEDIA_TYPE'
    | 'RATE_LIMITED'
    | 'API_KEY_MISSING'
    | 'SAFETY_BLOCKED'
    | 'UPSTREAM_QUOTA'
    | 'UPSTREAM_ERROR';
  error: string;
}
