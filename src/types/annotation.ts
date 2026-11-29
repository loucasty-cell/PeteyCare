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
  hasStoneLayer: boolean;
  hasCarbonLayer: boolean;
  hasDrainageHole: boolean;
}

export interface HybridSensorSnapshot {
  moisture: number;
  temp: number;
  humidity: number;
  potSize: 'small' | 'medium' | 'large';
  light: 'low' | 'medium' | 'bright';
  leafState: 'healthy' | 'droopy' | 'yellow' | 'brown' | 'spots' | 'pale' | 'curling';
  hoursSinceWatered: number;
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
  predictedDiseaseId?: string; // 'healthy' | DiseaseProfile['id']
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
  imageDataUrl?: string;
  imageFileName?: string;
  captureContext: string;
  split: DatasetSplit;
  status: TaskStatus;
  qualityIssue: QualityIssueTag;
  preAnnotation: ModelPreAnnotation | null;
  /** Human ground-truth species label (canonical species ID or 'unknown') */
  groundTruthSpeciesId: string | null;
  /** Human ground-truth disease/disorder ID ('healthy' or DISEASE_LIBRARY id) */
  diseaseLabel?: string;
  diseaseSeverity?: DiseaseSeverity;
  /** Optional substrate stratigraphy metadata (soil mix, bottom stone & activated carbon layers) */
  substrateMeta?: SubstrateSampleMeta;
  /** Optional plant telemetry snapshot for Vision + Tabular Hybrid Model Testing */
  sensorSnapshot?: HybridSensorSnapshot;
  symptomTags: SymptomTag[];
  boxes: BoundingBoxAnnotation[];
  annotatorNote: string;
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
