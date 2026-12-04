export type ViewId =
  | 'datasets'
  | 'care-trials'
  | 'nutrition'
  | 'model-runs'
  | 'reference'
  | 'overview'
  | 'data-ops'
  | 'experiments'
  | 'ml-ops'
  | 'memory'
  | 'releases'
  | 'lab'
  | 'garden'
  | 'species'
  | 'botany'
  | 'states'
  | 'lens'
  | 'models'
  | 'log';

export type UrgencyLevel = 'Emergency' | 'Today' | 'Check' | 'Monitor' | 'Routine';

export type RuleVersion = 'Baseline' | 'Candidate';

export type EngineMode = 'local-simulation' | 'live-petey-service';

export type LeafShape =
  | 'split'
  | 'heart'
  | 'spear'
  | 'rosette'
  | 'ribbon'
  | 'palm'
  | 'oval'
  | 'fiddle'
  | 'unknown';

export type LightLevel = '' | 'bright' | 'low' | 'direct';
export type SoilMix = '' | 'standard' | 'airy' | 'dense';
export type DrainageState = '' | 'yes' | 'no';
export type SoilFeel = '' | 'dry' | 'damp' | 'wet';
export type PlantSymptom =
  | ''
  | 'none'
  | 'standing'
  | 'rot'
  | 'wilt'
  | 'yellow'
  | 'tips'
  | 'scorch'
  | 'pests';

export interface SpeciesProfile {
  id: string;
  legacyIndex: number | null;
  commonName: string;
  latinName: string;
  dryThreshold: number;
  leafShape: LeafShape;
  lightPreference: string;
  careNote: string;
  isFallbackFixture?: boolean;
}

export interface CareInput {
  speciesId: string;
  moisture: string;
  temp: string;
  humidity: string;
  light: LightLevel;
  mix: SoilMix;
  pot: string;
  drain: DrainageState;
  soil: SoilFeel;
  symptom: PlantSymptom;
  age: string;
  days: string;
  lens: string;
  inputSource: 'manual' | 'fixture' | 'sensor-sim' | 'migrated';
  updatedAt: string;
}

export interface MissingFieldAdvice {
  key: keyof CareInput;
  label: string;
  whyItHelps: string;
}

export interface ReviewFlag {
  code: string;
  message: string;
  sourceRuleOrInput: string;
}

export interface CareResult {
  ruleId: string;
  ruleOrder: number;
  status: string;
  level: UrgencyLevel;
  action: string;
  shortReason: string;
  timingLabel: string;
  ml: number | null;
  mlExplanation: string;
  threshold: number;
  thresholdBasis: string;
  missing: MissingFieldAdvice[];
  flags: ReviewFlag[];
  certaintyLabel: 'Complete inputs' | 'Needs review';
  certaintyBasis: string;
  trace: string[];
  matchedRuleIds: string[];
  ruleVersion: RuleVersion;
  engineSource: string;
  isUnknownSpeciesFallback: boolean;
  evaluatedAt: string;
}

export interface SpeciesChangeImpact {
  changedAt: string;
  previousSpeciesId: string;
  newSpeciesId: string;
  summaryPoints: string[];
}

export interface PlantRecord {
  id: string;
  legacyId?: number;
  name: string;
  isDemo?: boolean;
  speciesId: string;
  speciesConfirmed: boolean;
  unresolvedDetectionId: string | null;
  input: CareInput;
  createdAt: string;
  lastSpeciesChange?: SpeciesChangeImpact | null;
}

export type ValidationOutcome = 'Pending' | 'Matched' | 'Mismatch' | 'Inconclusive';

export interface FieldValidation {
  outcome: ValidationOutcome;
  actualAction: string;
  actualAmountMl: string;
  actionTakenAt: string;
  observedFollowUp: string;
  updatedAt: string;
}

export interface FrozenTrial {
  id: string;
  plantId: string;
  plantNameSnapshot: string;
  speciesIdSnapshot: string;
  speciesNameSnapshot: string;
  speciesConfirmedSnapshot: boolean;
  createdAt: string;
  dateLabel: string;
  ruleVersion: RuleVersion;
  engineSource: string;
  units: {
    moisture: '%';
    temp: '°C';
    humidity: '%';
    pot: 'L';
    age: 'hours';
    days: 'days';
    waterAmount: 'mL';
  };
  inputSnapshot: CareInput;
  resultSnapshot: CareResult;
  fieldValidation: FieldValidation;
}

export interface DetectionCandidate {
  speciesId: string;
  confidence: number;
}

export type DetectionResolution = 'unresolved' | 'confirmed' | 'corrected';

export interface DetectionRecord {
  id: string;
  plantId: string;
  plantNameAtCapture: string;
  source: 'manual' | 'model';
  modelVersion: string;
  sampleId: string;
  captureContext: string;
  candidates: DetectionCandidate[];
  createdAt: string;
  resolution: DetectionResolution;
  resolvedSpeciesId: string | null;
  resolvedAt: string | null;
  impactSummary: string[] | null;
  linkedEvaluationId: string | null;
}

export type EvidenceKind = 'manual' | 'annotated' | 'measured';

export interface MlEvaluationRecord {
  id: string;
  kind: EvidenceKind;
  modelRole: 'baseline' | 'fine-tuned' | 'other';
  modelVersion: string;
  checkpointVersion: string;
  datasetVersion: string;
  splitName: string;
  classCoverage: string;
  decisionThreshold: string;
  sampleSize: string;
  metric: string;
  measuredResult: string;
  failureExample: string;
  linkedDetectionId: string | null;
  notes: string;
  createdAt: string;
}

export type CleaningIssue =
  | 'Duplicate'
  | 'Label mismatch'
  | 'Missing reading'
  | 'Leakage risk'
  | 'Outlier';

export type CleaningDisposition = 'Pending' | 'Corrected' | 'Excluded' | 'Verified';

export interface CleaningRecord {
  id: string;
  sample: string;
  issue: CleaningIssue;
  status: CleaningDisposition;
  linkedDetectionId?: string | null;
  note?: string;
  updatedAt: string;
}

export interface CareRuleDefinition {
  id: string;
  order: number;
  status: string;
  level: UrgencyLevel;
  action: string;
  triggerSummary: string;
  triggerRationale: string;
  suggestedCareAdjustment: string;
  timingLabel: string;
  reachable: boolean;
  expressionCue: string;
  match: (p: CareInput, threshold: number) => boolean;
}

export interface ServiceAdapterStatus {
  mode: EngineMode;
  available: boolean;
  label: string;
  sourceBadge: string;
  errorTitle?: string;
  errorMessage?: string;
  missingDependency?: string;
  contractSummary: {
    method: string;
    expectedRequestFields: string[];
    expectedResponseFields: string[];
  };
}
