export type DataOrigin =
  | 'measured'
  | 'observed'
  | 'literature_supported'
  | 'inferred'
  | 'predicted'
  | 'synthetic'
  | 'unknown';

export type RightsReviewStatus = 'unreviewed' | 'approved' | 'rejected';

export type SpecimenDomain = 'indoor' | 'outdoor' | 'unknown';

export type AgentProposalStatus =
  | 'none'
  | 'pending_human_approval'
  | 'approved'
  | 'rejected';

export type CarbonMaterialType =
  | 'none'
  | 'horticultural_charcoal'
  | 'activated_carbon'
  | 'biochar_amended';

/**
 * Exact 8 visual symptom labels matching PeteyPlant/backend/lens_pipeline/manifest.py (8ec780c).
 * Ternary values: -1 = unknown/unannotated, 0 = absent, 1 = present.
 */
export const PETEYPLANT_SYMPTOM_KEYS = [
  'healthy',
  'chlorosis_yellowing',
  'necrosis_brown_tips_edges',
  'spots_lesions_rot',
  'wilting_turgor_loss',
  'pest_damage_signs',
  'etiolation_light_stress',
  'mechanical_or_senescence',
] as const;

export type PeteyPlantSymptomKey = (typeof PETEYPLANT_SYMPTOM_KEYS)[number];
export type TernarySymptomValue = -1 | 0 | 1;
export type PeteyPlantSymptomMap = Record<PeteyPlantSymptomKey, TernarySymptomValue>;

export type TaskStatus =
  | 'unlabeled'
  | 'labeled'
  | 'review'
  | 'rejected'
  | 'skipped';

export type DatasetSplit = 'unassigned' | 'train' | 'val' | 'test';

export type QualityIssueTag =
  | 'none'
  | 'Duplicate'
  | 'Label mismatch'
  | 'Missing reading'
  | 'Leakage risk'
  | 'Outlier'
  | 'Blurry / low light';

export type BBoxLabel =
  | 'Foliage'
  | 'Leaf symptom'
  | 'Disease lesion'
  | 'Stem / Crown'
  | 'Root zone'
  | 'Pot / Soil'
  | 'Pest area';

export type DiseaseSeverity = 'none' | 'mild' | 'moderate' | 'severe';

export interface SubstrateSampleMeta {
  soilMixType: 'chunky-aroid' | 'gritty-succulent' | 'moisture-aerated' | 'standard-peat';
  /** Coarse bottom gravel/stone/LECA layer inside pot — note: elevates perched water table in drained pots */
  hasStoneLayer: boolean;
  /** Legacy boolean kept for backward compatibility; prefer carbonMaterial for material distinction */
  hasCarbonLayer: boolean;
  /** Distinct carbon material classification (horticultural charcoal vs activated carbon vs uniformly blended biochar) */
  carbonMaterial?: CarbonMaterialType;
  hasDrainageHole: boolean;
}

/**
 * Telemetry snapshot with explicit physical units.
 * Legacy fields (`moisture`, `temp`, `humidity`, `potSize`) are preserved for backward-compatible reads
 * alongside explicit physical-unit fields (`rawMoistureIndexPct`, `volumetricWaterContentPct`, `potVolumeL`, `potHeightCm`).
 */
export interface HybridSensorSnapshot {
  /** Uncalibrated raw moisture probe index (0..100%) — distinct from calibrated VWC */
  moisture: number;
  rawMoistureIndexPct?: number;
  /** Calibrated volumetric water content (%) — null unless physically calibrated for the substrate */
  volumetricWaterContentPct?: number | null;
  /** Ambient air temperature (°C) */
  temp: number;
  /** Ambient relative humidity (%) */
  humidity: number;
  /** Qualitative pot class */
  potSize: 'small' | 'medium' | 'large';
  /** Explicit container volume in Litres (L) — never confused with cm */
  potVolumeL?: number;
  /** Explicit interior container height in centimetres (cm) — never confused with Litres */
  potHeightCm?: number;
  light: 'low' | 'medium' | 'bright';
  leafState: 'healthy' | 'droopy' | 'yellow' | 'brown' | 'spots' | 'pale' | 'curling';
  hoursSinceWatered: number;
  measurementOrigin?: DataOrigin;
}

export interface BoundingBoxAnnotation {
  id: string;
  label: BBoxLabel;
  /** Normalized coordinates 0..1 relative to canvas width/height */
  x: number;
  y: number;
  width: number;
  height: number;
  source: 'human' | 'pre-annotation';
}

export interface ModelPreAnnotation {
  speciesId: string;
  confidence: number; // 0..100
  modelVersion: string;
  runnerUpSpeciesId?: string;
  runnerUpConfidence?: number;
  /** Visual symptom / differential hypothesis ID — never a confirmed lab pathogen diagnosis */
  predictedDiseaseId?: string;
  diseaseConfidence?: number; // 0..100
}

export type SymptomTag =
  | 'Healthy'
  | 'Wilting'
  | 'Yellowing'
  | 'Brown tips'
  | 'Leaf scorch'
  | 'Pests'
  | 'Root rot cue'
  | 'Standing water'
  | 'Low light / blur'
  | 'Occluded';

export interface AnnotationTask {
  id: string;
  sampleId: string;
  source: 'manual' | 'lens-import' | 'file-import' | 'fixture-batch' | 'mcp-agent';
  /** Explicit epistemic provenance — prevents synthetic or predicted rows from contaminating biological ground truth */
  dataOrigin?: DataOrigin;
  /** Physical plant instance identifier required by PeteyPlant manifest.py for leak-free grouped splits */
  plantInstanceId?: string;
  /** Near-duplicate / burst-capture cluster identifier required by PeteyPlant manifest.py */
  clusterId?: string;
  /** Explicitly true only when a human reviewer has adjudicated the record */
  humanReviewed?: boolean;
  /** Rights review status required by PeteyPlant manifest.py ("approved" required for release) */
  rightsReview?: RightsReviewStatus;
  /** Capture environment domain ("indoor" required for PeteyPlant val/test splits) */
  domain?: SpecimenDomain;
  /** True only for original unmodified specimen photographs */
  originalPhoto?: boolean;
  /** Attribution metadata for PeteyPlant manifest release */
  sourceUrl?: string;
  creator?: string;
  license?: string;
  /** Agent proposal governance status — MCP agents may propose, never self-certify */
  proposalStatus?: AgentProposalStatus;
  proposedSpeciesId?: string | null;
  proposedByAgent?: string | null;
  imageDataUrl?: string;
  imageFileName?: string;
  captureContext: string;
  split: DatasetSplit;
  status: TaskStatus;
  qualityIssue: QualityIssueTag;
  preAnnotation: ModelPreAnnotation | null;
  /** Human-adjudicated species label (canonical species ID or 'unknown') */
  groundTruthSpeciesId: string | null;
  /** Visual symptom differential hypothesis ID ('healthy' or DISEASE_LIBRARY id) — not a lab-confirmed diagnosis unless verified */
  diseaseLabel?: string;
  diseaseSeverity?: DiseaseSeverity;
  /** Optional substrate metadata (soil mix, drainage hole, carbon material, bottom gravel presence) */
  substrateMeta?: SubstrateSampleMeta;
  /** Optional telemetry snapshot with explicit physical units */
  sensorSnapshot?: HybridSensorSnapshot;
  symptomTags: SymptomTag[];
  boxes: BoundingBoxAnnotation[];
  annotatorNote: string;
  /** Explicit human species choice kind — prevents absent choices from collapsing to unsure */
  humanChoiceKind?: 'known' | 'unsure';
  /** Explicit symptom assessment state — distinguishes not_assessed from no_visible_symptoms */
  symptomAssessment?: 'not_assessed' | 'no_visible_symptoms' | 'observed';
  /** Reason captured when a reviewer explicitly flags a task */
  flagReason?: string;
  /** Optional household / site grouping ID to prevent cross-split leakage across co-located plants */
  householdId?: string;
  /** Task specialization so Focus mode shows only fields relevant to the task type */
  taskType?: 'species_photo' | 'symptom_photo' | 'root_soil_photo' | 'field_observation';
  /** Private object-storage key for the immutable original photo (server-verified on release freeze) */
  storageObjectKey?: string;
  /** Private object-storage version / content address pinned during release freeze */
  storageObjectVersion?: string;
  /** SHA-256 hex digest of the original photo bytes in private storage */
  assetSha256?: string;
  linkedDetectionId?: string | null;
  createdAt: string;
  annotatedAt: string | null;
  annotationDurationMs?: number;
  revisionCount: number;
}

export type TaskSortMode =
  | 'default'
  | 'lowest-confidence'
  | 'margin-uncertainty'
  | 'unlabeled-first'
  | 'disagreements-first';

export interface TaskFilterState {
  search: string;
  status: 'all' | TaskStatus;
  split: 'all' | DatasetSplit;
  speciesId: 'all' | string;
  diseaseId: 'all' | string;
  sortBy: TaskSortMode;
  disagreementOnly: boolean;
  lowConfidenceOnly: boolean;
  /** Optional confusion-matrix drilldown: predicted species -> actual species */
  confusionPair: { predicted: string; actual: string } | null;
}

export const BBOX_LABELS: Array<{
  label: BBoxLabel;
  stroke: string;
  fill: string;
  badgeBg: string;
  badgeText: string;
}> = [
  {
    label: 'Foliage',
    stroke: '#224434',
    fill: 'rgba(34, 68, 52, 0.10)',
    badgeBg: '#224434',
    badgeText: '#FFFFFF',
  },
  {
    label: 'Disease lesion',
    stroke: '#8A2B24',
    fill: 'rgba(138, 43, 36, 0.15)',
    badgeBg: '#8A2B24',
    badgeText: '#FFFFFF',
  },
  {
    label: 'Leaf symptom',
    stroke: '#B04B3E',
    fill: 'rgba(176, 75, 62, 0.12)',
    badgeBg: '#B04B3E',
    badgeText: '#FFFFFF',
  },
  {
    label: 'Stem / Crown',
    stroke: '#5C6F3A',
    fill: 'rgba(92, 111, 58, 0.12)',
    badgeBg: '#5C6F3A',
    badgeText: '#FFFFFF',
  },
  {
    label: 'Root zone',
    stroke: '#4B5B78',
    fill: 'rgba(75, 91, 120, 0.13)',
    badgeBg: '#4B5B78',
    badgeText: '#FFFFFF',
  },
  {
    label: 'Pot / Soil',
    stroke: '#8A5638',
    fill: 'rgba(138, 86, 56, 0.12)',
    badgeBg: '#8A5638',
    badgeText: '#FFFFFF',
  },
  {
    label: 'Pest area',
    stroke: '#8B5E14',
    fill: 'rgba(139, 94, 20, 0.14)',
    badgeBg: '#8B5E14',
    badgeText: '#FFFFFF',
  },
];

export const ALL_SYMPTOM_TAGS: SymptomTag[] = [
  'Healthy',
  'Wilting',
  'Yellowing',
  'Brown tips',
  'Leaf scorch',
  'Pests',
  'Root rot cue',
  'Standing water',
  'Low light / blur',
  'Occluded',
];
