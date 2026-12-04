import type {
  CareInput,
  CareResult,
  RuleVersion,
} from '../types/lab.ts';
import type {
  CarbonMaterialType,
  DataOrigin,
} from '../types/annotation.ts';
import {
  evaluateCare,
  getSpeciesById,
  SPECIES_REGISTRY,
  UNKNOWN_SPECIES_ID,
} from './careEngine.ts';

export interface SoilRecipeComponent {
  material: string;
  role: string;
  qualitativeProportion: 'Primary base' | 'Structural aeration' | 'Mineral grit' | 'Optional amendment';
}

export interface HydrologyGuidance {
  drainageHolePolicy: string;
  bottomStoneLayerVerdict: string;
  perchedWaterTablePhysics: string;
  evidenceStatus: DataOrigin;
}

export interface CarbonAmendmentGuidance {
  recommendedRole: string;
  horticulturalCharcoalNote: string;
  activatedCarbonNote: string;
  biocharNote: string;
  safetyWarning: string;
  evidenceStatus: DataOrigin;
  researchTaskId: string;
}

export interface SpeciesBotanicalProfile {
  speciesId: string;
  /** Exact key used by PeteyPlant backend/services/lens_taxonomy.py (petey-lens-1) */
  peteyPlantTaxonKey: string;
  /** Kew Plants of the World Online (POWO) accepted scientific name */
  kewAcceptedName: string;
  kewUrl: string | null;
  evidenceSummary: DataOrigin;
  rootArchitecture: {
    classification: string;
    morphology: string;
    /** Null until directly measured in indoor containers under Research Task RT-02 */
    measuredRootDepthCm: [number, number] | null;
    rootDepthEvidence: DataOrigin;
    rootDepthResearchTaskId: string;
    oxygenDemand: 'High' | 'Moderate-High' | 'Moderate' | 'Very High (Xerophytic)';
    rhizosphereSensitivity: string;
  };
  waterAbsorptionAndPlacement: {
    optimalPlacement: string;
    techniqueSteps: string[];
    crownAvoidanceWarning: string;
    waterQualityNote: string;
    absorptionCadence: string;
    /** Null until directly measured via container AFP protocol under Research Task RT-03 */
    measuredAfpTargetPct: [number, number] | null;
    afpEvidence: DataOrigin;
    afpResearchTaskId: string;
  };
  substratePractice: {
    mixName: string;
    /** Qualitative pH tendency — exact numeric ranges remain literature-general until container substrate testing */
    phTendency: string;
    drainageClass: 'Fast-draining chunky' | 'Gritty mineral-fast' | 'Aerated moisture-retentive' | 'Balanced indoor loam';
    components: SoilRecipeComponent[];
    hydrologyGuidance: HydrologyGuidance;
    carbonAmendmentGuidance: CarbonAmendmentGuidance;
    topCollarPractice: string;
  };
  commonDiseaseIds: string[];
}

export type PathogenClass =
  | 'Fungal / Oomycete'
  | 'Bacterial'
  | 'Physiological'
  | 'Arthropod Pest'
  | 'Abiotic Mineral';

export interface DiseaseProfile {
  id: string;
  name: string;
  scientificAgent: string;
  pathogenClass: PathogenClass;
  targetBboxLabel: 'Disease lesion' | 'Leaf symptom' | 'Root zone' | 'Pest area' | 'Stem / Crown' | 'Pot / Soil';
  visualDiagnosticCues: string[];
  rootAndSoilTriggers: string[];
  requiredVerificationSteps: string[];
  highRiskSpeciesIds: string[];
  bestSolutionPractices: string[];
  soilAndLayerRemediation: string;
  careEngineOverride: string;
  waterActionModifier: 'hold' | 'flush' | 'reduce' | 'normal';
}

export interface SubstrateEvaluationInput {
  speciesId: string;
  potHeightCm: number;
  hasDrainageHole: boolean;
  /** Height (cm) of any coarse gravel/stone/LECA layer placed at the pot bottom */
  stoneLayerCm: number;
  /** Optional height (cm) of a bottom charcoal/carbon layer if layered (0 when uniformly blended or absent) */
  carbonLayerCm: number;
  /** Explicit carbon material classification */
  carbonMaterial?: CarbonMaterialType;
  soilMixType: 'chunky-aroid' | 'gritty-succulent' | 'moisture-aerated' | 'standard-peat';
  compactionLevel: 'loose' | 'moderate' | 'compacted';
}

export interface SubstrateEvaluationResult {
  speciesId: string;
  speciesName: string;
  evidenceClass: DataOrigin;
  modelDisclaimer: string;
  aerationScore: number; // 0..100 qualitative hydrological index (not measured AFP%)
  breathingRating: 'Optimal' | 'Acceptable' | 'Hypoxia Risk';
  stoneLayerPct: number;
  carbonLayerPct: number;
  activeSoilPct: number;
  carbonMaterial: CarbonMaterialType;
  /** Estimated upward elevation of perched water zone caused by a coarse bottom textural barrier */
  perchedWaterShiftNote: string;
  perchedWaterRisk: 'Low' | 'Moderate' | 'High';
  effectiveDryThresholdDeltaPct: number;
  findings: string[];
  recommendations: string[];
}

export interface HybridMultimodalInput {
  speciesId: string;
  visionPredictedSpeciesId: string | null;
  visionConfidencePct: number | null;
  detectedDiseaseId: string | null; // 'healthy' | DiseaseProfile['id'] | null
  diseaseConfidencePct?: number | null;
  sensorInput: CareInput;
  /** Explicit container interior height in cm — never inferred from Litres */
  potHeightCm?: number;
  /** Explicit container volume in Litres — overrides sensorInput.pot if supplied */
  potVolumeL?: number;
  substrate: {
    hasStoneLayer: boolean;
    hasCarbonLayer: boolean;
    carbonMaterial?: CarbonMaterialType;
    hasDrainageHole: boolean;
    soilMixType: SubstrateEvaluationInput['soilMixType'];
  };
  ruleVersion?: RuleVersion;
}

export interface HybridMultimodalResult {
  epistemicMetadata: {
    evidenceClass: DataOrigin;
    notBiologicalGroundTruth: true;
    potVolumeL: number;
    potHeightCm: number;
    moistureUnitNote: string;
    missingEvidencePrompt: string | null;
  };
  tabularDecision: CareResult;
  visionSummary: {
    predictedSpeciesName: string;
    confidencePct: number | null;
    speciesAgreedWithProfile: boolean | null;
    diseaseProfile: DiseaseProfile | null;
    symptomHypothesisOnly: boolean;
  };
  substrateImpact: {
    aerationModifier: 'improved' | 'baseline' | 'hypoxia-risk';
    perchedWaterRisk: SubstrateEvaluationResult['perchedWaterRisk'];
    carbonMaterial: CarbonMaterialType;
    notes: string[];
  };
  fusedDecision: {
    action: string;
    urgency: CareResult['level'];
    waterMl: number | null;
    waterPlacement: string;
    overrideApplied: boolean;
    fusionRationale: string[];
    treatmentSteps: string[];
  };
}

/**
 * Canonical container physical-unit mappings so Litres (L) and interior height (cm)
 * are never confused across UI forms, dataset exports, or MCP tools.
 */
export function potSizeToVolumeL(potSize: 'small' | 'medium' | 'large'): number {
  if (potSize === 'small') return 1.2;
  if (potSize === 'large') return 5.5;
  return 2.8;
}

export function potSizeToHeightCm(potSize: 'small' | 'medium' | 'large'): number {
  if (potSize === 'small') return 12;
  if (potSize === 'large') return 24;
  return 16;
}

export const CARBON_MATERIAL_OPTIONS: Array<{
  id: CarbonMaterialType;
  label: string;
  shortDesc: string;
}> = [
  {
    id: 'none',
    label: 'None (uniform mix only)',
    shortDesc: 'Standard best practice for drained pots with porous bulk substrate.',
  },
  {
    id: 'biochar_amended',
    label: 'Pre-charged biochar (uniformly blended)',
    shortDesc: 'Pyrolyzed carbon blended evenly into mix (5–10% v/v); verify pH & pre-charging.',
  },
  {
    id: 'horticultural_charcoal',
    label: 'Horticultural charcoal (coarse wood chunks)',
    shortDesc: 'Raw wood charcoal; adds coarse inert fragments, does not cure poor drainage.',
  },
  {
    id: 'activated_carbon',
    label: 'Activated carbon (adsorptive granules)',
    shortDesc: 'High-surface-area carbon; temporarily adsorbs odors/organics until saturated.',
  },
];

export interface EvidenceRegistryEntry {
  claimId: string;
  domain: string;
  status: DataOrigin;
  statement: string;
  reference: string;
  openResearchTaskId: string | null;
}

export const SCIENTIFIC_EVIDENCE_REGISTRY: EvidenceRegistryEntry[] = [
  {
    claimId: 'HYDRO-01',
    domain: 'Container soil hydrology',
    status: 'literature_supported',
    statement:
      'Placing coarse gravel, stones, or LECA at the bottom of a drained pot creates a textural discontinuity that raises the perched water table upward into the root zone rather than improving drainage.',
    reference:
      'WSU Extension (Chalker-Scott, "The Myth of Drainage Material in Container Plantings"); Spomer (1974/1980) container soil water retention physics.',
    openResearchTaskId: 'RT-03',
  },
  {
    claimId: 'HYDRO-02',
    domain: 'Drainage hole requirement',
    status: 'literature_supported',
    statement:
      'An unobstructed bottom drainage hole combined with a uniformly porous, species-appropriate bulk substrate is the primary defense against rhizosphere hypoxia.',
    reference: 'University horticultural extension container production standards; PeteyPlant soil_substrates.py.',
    openResearchTaskId: null,
  },
  {
    claimId: 'CARB-01',
    domain: 'Carbon amendments',
    status: 'literature_supported',
    statement:
      'Horticultural charcoal, activated carbon, and pre-charged uniformly blended biochar are physically and chemically distinct materials; none substitutes for a drainage hole, and BBQ briquettes are phytotoxic.',
    reference: 'International Biochar Initiative / university soilless substrate literature.',
    openResearchTaskId: 'RT-04',
  },
  {
    claimId: 'ROOT-01',
    domain: 'Species root-depth percentages',
    status: 'unknown',
    statement:
      'Exact indoor container root-uptake depth percentage bands are not yet experimentally measured for the 8 launch species and are withheld (null) pending RhizoVision Explorer container trials.',
    reference: 'Open Research Task RT-02 (GRooT / RhizoVision Explorer protocol).',
    openResearchTaskId: 'RT-02',
  },
  {
    claimId: 'AFP-01',
    domain: 'Species air-filled porosity targets',
    status: 'unknown',
    statement:
      'Species-specific numeric AFP (%) targets are withheld (null) until gravimetric container capacity and air-filled porosity curves are measured across standardized mixes.',
    reference: 'Open Research Task RT-03 (Gravimetric Container Capacity & AFP Protocol).',
    openResearchTaskId: 'RT-03',
  },
  {
    claimId: 'SENS-01',
    domain: 'Moisture sensing units',
    status: 'unknown',
    statement:
      'Raw capacitance/resistance moisture probe readings (%) are uncalibrated indices and must never be treated as gravimetric or volumetric water content (VWC %) without substrate-specific calibration.',
    reference: 'Open Research Task RT-01 (Multi-Substrate Sensor Calibration Protocol).',
    openResearchTaskId: 'RT-01',
  },
  {
    claimId: 'PATH-01',
    domain: 'Visual symptom triage',
    status: 'inferred',
    statement:
      'Visual leaf or root cues generate differential hypotheses only; confirmed fungal, oomycete, or bacterial pathogen diagnoses require physical inspection, microscopy, or lab assay.',
    reference: 'Plant diagnostic clinic standards; PeteyPlant lens_pipeline/symptoms.py (8 visual symptom classes).',
    openResearchTaskId: 'RT-05',
  },
  {
    claimId: 'TAX-01',
    domain: 'Nomenclature alignment',
    status: 'literature_supported',
    statement:
      'PeteyPlant launch taxonomy key Dypsis lutescens corresponds to Kew POWO accepted name Chrysalidocarpus lutescens (https://powo.science.kew.org/taxon/665962-1).',
    reference: 'Kew Plants of the World Online (POWO) & PeteyPlant backend/services/lens_taxonomy.py (8ec780c).',
    openResearchTaskId: null,
  },
];

const SHARED_HYDROLOGY_NOTE =
  'Container soil physics (Spomer / WSU Extension): water moves from fine potting mix into coarse bottom gravel only after the fine layer directly above the interface becomes fully saturated. A bottom stone/gravel layer therefore raises the perched water table upward and reduces effective rooting depth. Use an unobstructed drainage hole and uniformly porous substrate throughout the pot.';

const SHARED_CARBON_GUIDANCE: CarbonAmendmentGuidance = {
  recommendedRole:
    'Optional bulk amendment — never required as a bottom drainage layer in a pot with a drainage hole.',
  horticulturalCharcoalNote:
    'Raw wood charcoal chunks provide inert coarse pore structure if mixed evenly; placed as a bottom layer it behaves like gravel and does not cure poor drainage.',
  activatedCarbonNote:
    'High-surface-area activated carbon temporarily adsorbs dissolved organic compounds and odors in enclosed vessels until adsorption sites saturate; it does not eliminate anaerobic saturation.',
  biocharNote:
    'Pre-charged, low-ash biochar blended uniformly (typically 5–10% by volume) can modestly support cation buffering and microbial pore space; uncharged alkaline biochar can temporarily tie up nitrogen or raise pH (RT-04).',
  safetyWarning:
    'Never use BBQ charcoal briquettes — they contain chemical accelerants, coal dust, binders, and caustic ash.',
  evidenceStatus: 'literature_supported',
  researchTaskId: 'RT-04',
};

export const SPECIES_BOTANICAL_PROFILES: Record<string, SpeciesBotanicalProfile> = {
  monstera: {
    speciesId: 'monstera',
    peteyPlantTaxonKey: 'Monstera deliciosa',
    kewAcceptedName: 'Monstera deliciosa Liebm.',
    kewUrl: 'https://powo.science.kew.org/taxon/87478-1',
    evidenceSummary: 'literature_supported',
    rootArchitecture: {
      classification: 'Hemiepiphytic dimorphic (fleshy subterranean + adventitious aerial roots)',
      morphology:
        'Thick fleshy subterranean roots explore coarse aerated pockets, supplemented by adventitious aerial roots along climbing stem nodes.',
      measuredRootDepthCm: null,
      rootDepthEvidence: 'unknown',
      rootDepthResearchTaskId: 'RT-02',
      oxygenDemand: 'High',
      rhizosphereSensitivity:
        'Prone to hypoxic root necrosis when fine compacted media remain waterlogged around lateral feeder roots.',
    },
    waterAbsorptionAndPlacement: {
      optimalPlacement: 'Slow perimeter drench inside pot rim until runoff exits the drainage hole',
      techniqueSteps: [
        'Pour slowly in two short pulses around the outer perimeter so coarse bark wets evenly instead of channeling straight down the pot wall.',
        'Allow excess gravitational water to exit freely through the bottom drainage hole, then empty the saucer after 10 minutes.',
        'Avoid soaking emerging leaf sheaths or burying petioles below the substrate surface.',
      ],
      crownAvoidanceWarning:
        'Keep petiole bases and emerging leaf sheaths dry to minimize soft rot risk at nodes.',
      waterQualityNote: 'Room-temperature water; avoid cold water (<16°C) that stresses tropical roots.',
      absorptionCadence: 'Wait until upper substrate has visibly dried and pot weight has dropped noticeably (exact VWC threshold pending RT-01).',
      measuredAfpTargetPct: null,
      afpEvidence: 'unknown',
      afpResearchTaskId: 'RT-03',
    },
    substratePractice: {
      mixName: 'Uniformly Coarse Aerated Aroid Mix',
      phTendency: 'Slightly acidic to neutral (general horticultural literature; exact cultivar optimum unmeasured indoors)',
      drainageClass: 'Fast-draining chunky',
      components: [
        { material: 'Aged pine / orchid bark (coarse grade)', qualitativeProportion: 'Structural aeration', role: 'Maintains macro-pores throughout the full pot depth' },
        { material: 'Buffered coco coir or peat base', qualitativeProportion: 'Primary base', role: 'Capillary moisture reserve' },
        { material: 'Pumice or coarse perlite', qualitativeProportion: 'Mineral grit', role: 'Non-compacting mineral porosity' },
        { material: 'Pre-charged biochar or rinsed horticultural charcoal (blended evenly)', qualitativeProportion: 'Optional amendment', role: 'Optional structural/cation buffer — blended uniformly, not as a bottom layer' },
      ],
      hydrologyGuidance: {
        drainageHolePolicy: 'Open bottom drainage hole required for routine indoor culture.',
        bottomStoneLayerVerdict: 'Do NOT place a gravel/stone layer at the bottom of a drained pot — it raises the perched water table.',
        perchedWaterTablePhysics: SHARED_HYDROLOGY_NOTE,
        evidenceStatus: 'literature_supported',
      },
      carbonAmendmentGuidance: SHARED_CARBON_GUIDANCE,
      topCollarPractice: 'Keep stem base proud of the substrate line; avoid burying petioles.',
    },
    commonDiseaseIds: ['root-rot-pythium', 'fungal-leaf-spot', 'edema-mesophyll', 'spider-mites'],
  },
  'golden-pothos': {
    speciesId: 'golden-pothos',
    peteyPlantTaxonKey: 'Epipremnum aureum',
    kewAcceptedName: 'Epipremnum aureum (Linden & André) G.S.Bunting',
    kewUrl: 'https://powo.science.kew.org/taxon/87000-1',
    evidenceSummary: 'literature_supported',
    rootArchitecture: {
      classification: 'Adventitious nodal & fibrous root network',
      morphology:
        'Fibrous roots radiate from buried vine nodes through aerated container media; tolerates brief drydowns better than sustained saturation.',
      measuredRootDepthCm: null,
      rootDepthEvidence: 'unknown',
      rootDepthResearchTaskId: 'RT-02',
      oxygenDemand: 'Moderate-High',
      rhizosphereSensitivity:
        'Prolonged waterlogged compaction leads to stem-base blackening and lower-leaf chlorosis.',
    },
    waterAbsorptionAndPlacement: {
      optimalPlacement: 'Even spiral pour across substrate surface or brief bottom-watering soak when hydrophobic',
      techniqueSteps: [
        'Water evenly across the potting surface so rooted vine nodes rehydrate uniformly.',
        'If coir/peat pulls away from the pot wall, bottom-water briefly then drain completely.',
        'Empty the catch saucer so trailing stems and lower roots never sit in standing water.',
      ],
      crownAvoidanceWarning: 'Avoid pooling water over tightly crowded cuttings in dim, low-airflow rooms.',
      waterQualityNote: 'Standard room-temperature water is generally tolerated.',
      absorptionCadence: 'Water thoroughly after upper substrate dries and container feels noticeably lighter (calibrated VWC pending RT-01).',
      measuredAfpTargetPct: null,
      afpEvidence: 'unknown',
      afpResearchTaskId: 'RT-03',
    },
    substratePractice: {
      mixName: 'Uniform Aerated Trailing Aroid Mix',
      phTendency: 'Slightly acidic to neutral',
      drainageClass: 'Fast-draining chunky',
      components: [
        { material: 'Buffered coco coir / indoor potting base', qualitativeProportion: 'Primary base', role: 'Even lateral capillary moisture distribution' },
        { material: 'Fine-medium pine bark', qualitativeProportion: 'Structural aeration', role: 'Resists long-term compaction' },
        { material: 'Pumice or coarse perlite', qualitativeProportion: 'Mineral grit', role: 'Uniform root-zone gas exchange' },
        { material: 'Pre-charged biochar (optional, blended)', qualitativeProportion: 'Optional amendment', role: 'Optional uniformly blended carbon amendment' },
      ],
      hydrologyGuidance: {
        drainageHolePolicy: 'Use a pot with unobstructed bottom drainage holes.',
        bottomStoneLayerVerdict: 'Avoid bottom stone/gravel layers — keep the porous mix uniform all the way to the drainage hole.',
        perchedWaterTablePhysics: SHARED_HYDROLOGY_NOTE,
        evidenceStatus: 'literature_supported',
      },
      carbonAmendmentGuidance: SHARED_CARBON_GUIDANCE,
      topCollarPractice: 'Keep soil ~1.5 cm below pot rim for clean watering without overflow.',
    },
    commonDiseaseIds: ['root-rot-pythium', 'fungus-gnats', 'mealybugs-scale', 'chlorosis-nutrient'],
  },
  'snake-plant': {
    speciesId: 'snake-plant',
    peteyPlantTaxonKey: 'Dracaena trifasciata',
    kewAcceptedName: 'Dracaena trifasciata (Prain) Mabb.',
    kewUrl: 'https://powo.science.kew.org/taxon/77174600-1',
    evidenceSummary: 'literature_supported',
    rootArchitecture: {
      classification: 'Fleshy creeping rhizomes + succulent fibrous anchor roots (CAM xerophyte)',
      morphology:
        'Horizontal succulent rhizomes with wiry feeder roots adapted to rapid dry-down cycles; CAM photosynthesis minimizes daytime water loss.',
      measuredRootDepthCm: null,
      rootDepthEvidence: 'unknown',
      rootDepthResearchTaskId: 'RT-02',
      oxygenDemand: 'Very High (Xerophytic)',
      rhizosphereSensitivity:
        'Highly vulnerable to cold-wet rhizome rot; tolerates extended dry periods far better than excess moisture.',
    },
    waterAbsorptionAndPlacement: {
      optimalPlacement: 'Narrow perimeter pour along pot wall — strictly outside the leaf rosette',
      techniqueSteps: [
        'Confirm substrate has dried thoroughly through the container profile before watering.',
        'Direct water strictly along the outer pot perimeter, keeping leaf funnels completely dry.',
        'Allow rapid gravitational runoff and discard all saucer water immediately.',
      ],
      crownAvoidanceWarning:
        'Never pour water into the central leaf cup/rosette — trapped moisture promotes soft crown rot.',
      waterQualityNote: 'Room-temperature water; avoid cold water during cool indoor seasons.',
      absorptionCadence: 'Infrequent thorough watering followed by complete dry-down (exact VWC threshold pending RT-01).',
      measuredAfpTargetPct: null,
      afpEvidence: 'unknown',
      afpResearchTaskId: 'RT-03',
    },
    substratePractice: {
      mixName: 'Uniform Gritty Mineral Xerophyte Mix',
      phTendency: 'Slightly acidic to neutral',
      drainageClass: 'Gritty mineral-fast',
      components: [
        { material: 'Pumice or scoria lava grit', qualitativeProportion: 'Mineral grit', role: 'High drainage rate and permanent root aeration throughout full depth' },
        { material: 'Screened indoor organic base', qualitativeProportion: 'Primary base', role: 'Minimal capillary film for pulse uptake' },
        { material: 'Coarse granite grit / horticultural sand', qualitativeProportion: 'Structural aeration', role: 'Ballast for tall vertical blades without fine-silt sealing' },
        { material: 'Optional pre-charged biochar (uniformly blended)', qualitativeProportion: 'Optional amendment', role: 'Not required; never substituted for drainage' },
      ],
      hydrologyGuidance: {
        drainageHolePolicy: 'Open drainage hole is strongly required; breathable terracotta further speeds evaporation.',
        bottomStoneLayerVerdict: 'Do NOT add bottom gravel — in shallow xerophyte pots, raising the perched water table puts saturated soil directly against rhizomes.',
        perchedWaterTablePhysics: SHARED_HYDROLOGY_NOTE,
        evidenceStatus: 'literature_supported',
      },
      carbonAmendmentGuidance: SHARED_CARBON_GUIDANCE,
      topCollarPractice: 'Keep rhizome crown dry; coarse mineral grit collar helps keep lower blades off damp organic particles.',
    },
    commonDiseaseIds: ['bacterial-blight', 'root-rot-pythium', 'mealybugs-scale', 'fungal-leaf-spot'],
  },
  'spider-plant': {
    speciesId: 'spider-plant',
    peteyPlantTaxonKey: 'Chlorophytum comosum',
    kewAcceptedName: 'Chlorophytum comosum (Thunb.) Jacques',
    kewUrl: 'https://powo.science.kew.org/taxon/532775-1',
    evidenceSummary: 'literature_supported',
    rootArchitecture: {
      classification: 'Fleshy tuberous storage roots + fine terminal feeder hairs',
      morphology:
        'Thick fleshy white storage roots hold water and carbohydrates while finer lateral root hairs perform active nutrient and water uptake.',
      measuredRootDepthCm: null,
      rootDepthEvidence: 'unknown',
      rootDepthResearchTaskId: 'RT-02',
      oxygenDemand: 'Moderate',
      rhizosphereSensitivity:
        'Documented sensitivity to fluoride and soluble salt buildup, frequently associated with brown necrotic leaf tips.',
    },
    waterAbsorptionAndPlacement: {
      optimalPlacement: 'Slow perimeter drench with periodic low-mineral leach flushing',
      techniqueSteps: [
        'Use low-fluoride (filtered, rain, or distilled) water at room temperature around the crown perimeter.',
        'Periodically flush thoroughly through the drainage hole to leach accumulated soluble salts.',
        'Empty the catch tray promptly so fleshy roots do not sit submerged.',
      ],
      crownAvoidanceWarning: 'Avoid saturating the dense central rosette in dim, cool spaces.',
      waterQualityNote: 'Literature-documented fluoride sensitivity: prefer filtered, rain, or distilled water.',
      absorptionCadence: 'Moderate even watering after upper mix dries; storage roots tolerate brief drying.',
      measuredAfpTargetPct: null,
      afpEvidence: 'unknown',
      afpResearchTaskId: 'RT-03',
    },
    substratePractice: {
      mixName: 'Uniform Low-Salt Aerated Indoor Mix',
      phTendency: 'Slightly acidic to neutral',
      drainageClass: 'Balanced indoor loam',
      components: [
        { material: 'Washed low-EC coco coir or potting base', qualitativeProportion: 'Primary base', role: 'Even moisture retention with lower initial salt load' },
        { material: 'Pumice (fluoride-free preferred over high-fluoride perlite)', qualitativeProportion: 'Mineral grit', role: 'Aeration around expanding tuberous roots' },
        { material: 'Fine bark fines', qualitativeProportion: 'Structural aeration', role: 'Prevents compaction as roots fill the container' },
        { material: 'Optional pre-charged biochar (uniformly blended)', qualitativeProportion: 'Optional amendment', role: 'Optional amendment — does not replace leach flushing for fluoride' },
      ],
      hydrologyGuidance: {
        drainageHolePolicy: 'Open drainage hole required so periodic salt-leaching flushes exit cleanly.',
        bottomStoneLayerVerdict: 'Do NOT use a bottom stone layer — unobstructed uniform substrate flushes salts out more effectively without raising the saturated zone.',
        perchedWaterTablePhysics: SHARED_HYDROLOGY_NOTE,
        evidenceStatus: 'literature_supported',
      },
      carbonAmendmentGuidance: SHARED_CARBON_GUIDANCE,
      topCollarPractice: 'Keep tuber crowns just below the substrate line; repot when fleshy roots lift the rootball.',
    },
    commonDiseaseIds: ['fluoride-salt-burn', 'root-rot-pythium', 'spider-mites', 'fungus-gnats'],
  },
  'aloe-vera': {
    speciesId: 'aloe-vera',
    peteyPlantTaxonKey: 'Aloe vera',
    kewAcceptedName: 'Aloe vera (L.) Burm.f.',
    kewUrl: 'https://powo.science.kew.org/taxon/529980-1',
    evidenceSummary: 'literature_supported',
    rootArchitecture: {
      classification: 'Spreading succulent fibrous root system (CAM xerophyte)',
      morphology:
        'Relatively shallow, spreading fibrous roots adapted to rapid water uptake after intermittent rain followed by thorough aeration.',
      measuredRootDepthCm: null,
      rootDepthEvidence: 'unknown',
      rootDepthResearchTaskId: 'RT-02',
      oxygenDemand: 'Very High (Xerophytic)',
      rhizosphereSensitivity:
        'Root hairs collapse quickly in saturated low-oxygen media; standing water in lower leaf axils triggers basal stem rot.',
    },
    waterAbsorptionAndPlacement: {
      optimalPlacement: 'Infrequent thorough rim soak or brief bottom-draw only after complete dry-down',
      techniqueSteps: [
        'Verify the substrate is dry and lightweight before applying water.',
        'Water strictly around the outer pot perimeter so the fleshy basal rosette remains dry.',
        'Allow rapid drainage out the bottom hole and discard all saucer runoff.',
      ],
      crownAvoidanceWarning: 'Keep water completely out of basal leaf axils and rosette center.',
      waterQualityNote: 'Room-temperature water; never mist succulent foliage.',
      absorptionCadence: 'Infrequent thorough pulse watering with complete dry-out interval between events.',
      measuredAfpTargetPct: null,
      afpEvidence: 'unknown',
      afpResearchTaskId: 'RT-03',
    },
    substratePractice: {
      mixName: 'Uniform High-Porosity Succulent Mineral Mix',
      phTendency: 'Slightly acidic to neutral',
      drainageClass: 'Gritty mineral-fast',
      components: [
        { material: 'Pumice & volcanic scoria grit', qualitativeProportion: 'Mineral grit', role: 'Rapid percolation and continuous root aeration' },
        { material: 'Screened low-peat organic base', qualitativeProportion: 'Primary base', role: 'Light moisture retention for brief uptake' },
        { material: 'Coarse granite sand / decomposed granite', qualitativeProportion: 'Structural aeration', role: 'Stability for heavy succulent rosettes' },
        { material: 'Optional pre-charged biochar (blended)', qualitativeProportion: 'Optional amendment', role: 'Optional — never substitute for mineral grit or drainage hole' },
      ],
      hydrologyGuidance: {
        drainageHolePolicy: 'Open drainage hole required; avoid oversized deep containers that retain a wet lower column.',
        bottomStoneLayerVerdict: 'Avoid bottom gravel/stone layers — raising the perched water table in a shallow succulent pot directly threatens Aloe roots.',
        perchedWaterTablePhysics: SHARED_HYDROLOGY_NOTE,
        evidenceStatus: 'literature_supported',
      },
      carbonAmendmentGuidance: SHARED_CARBON_GUIDANCE,
      topCollarPractice: 'Keep lower succulent leaf bases lifted off damp organic particles.',
    },
    commonDiseaseIds: ['root-rot-pythium', 'bacterial-blight', 'mealybugs-scale', 'edema-mesophyll'],
  },
  'peacock-plant': {
    speciesId: 'peacock-plant',
    peteyPlantTaxonKey: 'Goeppertia makoyana',
    kewAcceptedName: 'Goeppertia makoyana (É.Morren) Borchs. & S.Suárez',
    kewUrl: 'https://powo.science.kew.org/taxon/77122575-1',
    evidenceSummary: 'literature_supported',
    rootArchitecture: {
      classification: 'Fine fibrous rhizomatous understory root mat',
      morphology:
        'Delicate moisture-sensitive fibrous roots arising from slender rhizomes, native to humid shaded forest understories with aerated organic litter.',
      measuredRootDepthCm: null,
      rootDepthEvidence: 'unknown',
      rootDepthResearchTaskId: 'RT-02',
      oxygenDemand: 'High',
      rhizosphereSensitivity:
        'Sensitive to both severe desiccation (leaf curling) and stagnant hypoxia or dissolved tap-water minerals (margin necrosis).',
    },
    waterAbsorptionAndPlacement: {
      optimalPlacement: 'Gentle even substrate watering with low-mineral room-temperature water',
      techniqueSteps: [
        'Use filtered, rainwater, or distilled water at room temperature to minimize dissolved salt margin burn.',
        'Maintain evenly damp — never soggy — substrate across the full container depth.',
        'Empty saucer runoff completely; provide humidity via room air rather than standing saucer water.',
      ],
      crownAvoidanceWarning: 'Avoid letting water linger on folded foliage in stagnant low-light rooms.',
      waterQualityNote: 'Sensitive to dissolved fluoride, chlorine, and high soluble salts in tap water.',
      absorptionCadence: 'Steady moderate moisture maintenance without full drought collapse (calibrated VWC pending RT-01).',
      measuredAfpTargetPct: null,
      afpEvidence: 'unknown',
      afpResearchTaskId: 'RT-03',
    },
    substratePractice: {
      mixName: 'Uniform Aerated Understory Capillary Mix',
      phTendency: 'Slightly acidic',
      drainageClass: 'Aerated moisture-retentive',
      components: [
        { material: 'Washed coco coir / fine organic base', qualitativeProportion: 'Primary base', role: 'Steady capillary moisture without soggy collapse' },
        { material: 'Fine pine bark', qualitativeProportion: 'Structural aeration', role: 'Forest-floor loft and oxygen channels' },
        { material: 'Fluoride-free pumice', qualitativeProportion: 'Mineral grit', role: 'Permanent aeration while mix remains evenly moist' },
        { material: 'Optional pre-charged biochar (uniformly blended)', qualitativeProportion: 'Optional amendment', role: 'Optional bulk amendment; monitor pH so mix stays slightly acidic' },
      ],
      hydrologyGuidance: {
        drainageHolePolicy: 'Open drainage hole required so consistently moist substrate never turns stagnant.',
        bottomStoneLayerVerdict: 'Do NOT place bottom stones inside a drained pot — raising the saturated fringe directly increases root hypoxia in moisture-retentive mixes.',
        perchedWaterTablePhysics: SHARED_HYDROLOGY_NOTE,
        evidenceStatus: 'literature_supported',
      },
      carbonAmendmentGuidance: SHARED_CARBON_GUIDANCE,
      topCollarPractice: 'Keep slender rhizomes lightly covered in airy mix; never pack surface down.',
    },
    commonDiseaseIds: ['fluoride-salt-burn', 'spider-mites', 'fungal-leaf-spot', 'root-rot-pythium'],
  },
  'areca-palm': {
    speciesId: 'areca-palm',
    peteyPlantTaxonKey: 'Dypsis lutescens',
    kewAcceptedName: 'Chrysalidocarpus lutescens H.Wendl.',
    kewUrl: 'https://powo.science.kew.org/taxon/665962-1',
    evidenceSummary: 'literature_supported',
    rootArchitecture: {
      classification: 'Adventitious fibrous clustered palm root crown',
      morphology:
        'Uniform adventitious fibrous roots arise from the root initiation zone at clustered cane bases; palm roots recover poorly from severe shearing or anaerobic compaction.',
      measuredRootDepthCm: null,
      rootDepthEvidence: 'unknown',
      rootDepthResearchTaskId: 'RT-02',
      oxygenDemand: 'High',
      rhizosphereSensitivity:
        'Sensitive to soluble salt tip-burn, micronutrient lockout in compacted/high-pH mixes, and basal rot when cane crowns are buried.',
    },
    waterAbsorptionAndPlacement: {
      optimalPlacement: 'Even perimeter and inter-cane slow drench with periodic clean-water salt leach',
      techniqueSteps: [
        'Pour tepid filtered or rested water slowly across the substrate surface so clustered cane roots hydrate evenly.',
        'Allow gravitational runoff out the bottom drainage hole and empty the saucer promptly.',
        'Avoid burying cane bases deeper than their original root initiation line.',
      ],
      crownAvoidanceWarning: 'Do not flood emerging spear tips or bury the basal root initiation zone.',
      waterQualityNote: 'Prefers low-mineral water; sensitive to excess fluoride and sodium-softened water.',
      absorptionCadence: 'Thorough soak once upper substrate aerates, avoiding both bone-dry wilt and stagnant saturation.',
      measuredAfpTargetPct: null,
      afpEvidence: 'unknown',
      afpResearchTaskId: 'RT-03',
    },
    substratePractice: {
      mixName: 'Uniform Aerated Palm Structural Mix',
      phTendency: 'Slightly acidic',
      drainageClass: 'Aerated moisture-retentive',
      components: [
        { material: 'Buffered coco coir / peat base', qualitativeProportion: 'Primary base', role: 'Uniform moisture across dense cane root crowns' },
        { material: 'Pine bark fines', qualitativeProportion: 'Structural aeration', role: 'Long-term aeration structure for sensitive palm roots' },
        { material: 'Pumice & coarse silica grit', qualitativeProportion: 'Mineral grit', role: 'Free drainage and ballast for tall fronds' },
        { material: 'Optional pre-charged biochar (uniformly blended)', qualitativeProportion: 'Optional amendment', role: 'Optional bulk amendment; watch pH so micronutrient availability stays acidic' },
      ],
      hydrologyGuidance: {
        drainageHolePolicy: 'Use a pot with unobstructed bottom drainage holes.',
        bottomStoneLayerVerdict: 'Do NOT rely on a bottom gravel layer — use a taller container with uniformly porous palm mix instead of raising the perched water table.',
        perchedWaterTablePhysics: SHARED_HYDROLOGY_NOTE,
        evidenceStatus: 'literature_supported',
      },
      carbonAmendmentGuidance: SHARED_CARBON_GUIDANCE,
      topCollarPractice: 'Keep root initiation zone at cane bases level with the substrate surface.',
    },
    commonDiseaseIds: ['fluoride-salt-burn', 'spider-mites', 'chlorosis-nutrient', 'root-rot-pythium'],
  },
  'fiddle-leaf-fig': {
    speciesId: 'fiddle-leaf-fig',
    peteyPlantTaxonKey: 'Ficus lyrata',
    kewAcceptedName: 'Ficus lyrata Warb.',
    kewUrl: 'https://powo.science.kew.org/taxon/853115-1',
    evidenceSummary: 'literature_supported',
    rootArchitecture: {
      classification: 'Woody structural anchor roots + fine peripheral absorbing root hairs',
      morphology:
        'Woody scaffold roots stabilize the vertical trunk while finer absorbing root hairs depend on steady oxygen diffusion throughout an uncompacted container column.',
      measuredRootDepthCm: null,
      rootDepthEvidence: 'unknown',
      rootDepthResearchTaskId: 'RT-02',
      oxygenDemand: 'High',
      rhizosphereSensitivity:
        'Sensitive to abrupt drought-to-flood swings (associated with mesophyll edema spots) and lower-pot hypoxia (rapid dark leaf drop).',
    },
    waterAbsorptionAndPlacement: {
      optimalPlacement: 'Consistent, measured perimeter soak around the outer root zone',
      techniqueSteps: [
        'Water consistently when upper substrate dries rather than alternating between extreme drought and flooding.',
        'Pour slowly around the outer perimeter until runoff exits the drainage hole.',
        'Empty saucer runoff within 10 minutes to prevent lower-pot hypoxia.',
      ],
      crownAvoidanceWarning: 'Keep woody trunk flare exposed and dry; never pile wet organic matter against bark.',
      waterQualityNote: 'Room-temperature water; avoid cold water shocks.',
      absorptionCadence: 'Steady measured watering cadence paired with bright indirect light.',
      measuredAfpTargetPct: null,
      afpEvidence: 'unknown',
      afpResearchTaskId: 'RT-03',
    },
    substratePractice: {
      mixName: 'Uniform High-Oxygen Ficus Structural Mix',
      phTendency: 'Slightly acidic to neutral',
      drainageClass: 'Fast-draining chunky',
      components: [
        { material: 'Pine bark chips', qualitativeProportion: 'Structural aeration', role: 'High macro-porosity and woody-root anchorage' },
        { material: 'Buffered coco coir / quality peat', qualitativeProportion: 'Primary base', role: 'Steady moisture buffering against drought-flood swings' },
        { material: 'Coarse pumice or perlite', qualitativeProportion: 'Mineral grit', role: 'Rapid excess-water evacuation throughout full pot depth' },
        { material: 'Optional pre-charged biochar (uniformly blended)', qualitativeProportion: 'Optional amendment', role: 'Optional bulk amendment — never a substitute for drainage holes' },
      ],
      hydrologyGuidance: {
        drainageHolePolicy: 'Abundant bottom drainage holes required (never plant directly in a sealed cachepot).',
        bottomStoneLayerVerdict: 'Do NOT place bottom stones inside a drained pot — raising the perched water table worsens lower-pot hypoxia in Ficus lyrata.',
        perchedWaterTablePhysics: SHARED_HYDROLOGY_NOTE,
        evidenceStatus: 'literature_supported',
      },
      carbonAmendmentGuidance: SHARED_CARBON_GUIDANCE,
      topCollarPractice: 'Keep structural root flare cleanly visible at the substrate surface.',
    },
    commonDiseaseIds: ['root-rot-pythium', 'edema-mesophyll', 'bacterial-blight', 'spider-mites'],
  },
  [UNKNOWN_SPECIES_ID]: {
    speciesId: UNKNOWN_SPECIES_ID,
    peteyPlantTaxonKey: '__unknown__',
    kewAcceptedName: 'Unconfirmed taxon — human or verified visual ID required',
    kewUrl: null,
    evidenceSummary: 'unknown',
    rootArchitecture: {
      classification: 'Unknown — conservative aerated assumption until species is identified',
      morphology:
        'Species identity is not yet verified. Avoid guessing species-specific water thresholds until visual or manual confirmation classifies root habit.',
      measuredRootDepthCm: null,
      rootDepthEvidence: 'unknown',
      rootDepthResearchTaskId: 'RT-02',
      oxygenDemand: 'High',
      rhizosphereSensitivity:
        'When species biology is unknown, holding unnecessary water is safer than risking root hypoxia.',
    },
    waterAbsorptionAndPlacement: {
      optimalPlacement: 'Request observation and confirm species before applying routine volume guidance',
      techniqueSteps: [
        'Hold automatic water volume recommendations until species is confirmed.',
        'Inspect upper substrate dryness, pot weight, and drainage saucer manually.',
        'Keep stem crowns and leaf rosettes dry until morphology is verified.',
      ],
      crownAvoidanceWarning: 'Keep central crown dry until species identity is confirmed.',
      waterQualityNote: 'Default to room-temperature filtered water to protect potentially salt-sensitive taxa.',
      absorptionCadence: 'Wait for manual observation and species confirmation before scheduling cadence.',
      measuredAfpTargetPct: null,
      afpEvidence: 'unknown',
      afpResearchTaskId: 'RT-03',
    },
    substratePractice: {
      mixName: 'Conservative Uniform Aerated Mix (Provisional)',
      phTendency: 'Slightly acidic to neutral (provisional)',
      drainageClass: 'Fast-draining chunky',
      components: [
        { material: 'Buffered coco coir / balanced base', qualitativeProportion: 'Primary base', role: 'Moderate capillary moisture' },
        { material: 'Coarse pumice or perlite', qualitativeProportion: 'Mineral grit', role: 'Safety margin against hypoxia' },
        { material: 'Pine bark fines', qualitativeProportion: 'Structural aeration', role: 'Resists compaction' },
      ],
      hydrologyGuidance: {
        drainageHolePolicy: 'Open drainage hole required.',
        bottomStoneLayerVerdict: 'Do not place bottom gravel layers inside drained containers.',
        perchedWaterTablePhysics: SHARED_HYDROLOGY_NOTE,
        evidenceStatus: 'literature_supported',
      },
      carbonAmendmentGuidance: SHARED_CARBON_GUIDANCE,
      topCollarPractice: 'Keep stem collar exposed and dry until species is identified.',
    },
    commonDiseaseIds: ['root-rot-pythium', 'fungus-gnats', 'spider-mites'],
  },
};

export const DISEASE_LIBRARY: DiseaseProfile[] = [
  {
    id: 'root-rot-pythium',
    name: 'Suspected Root Rot (Pythium / Phytophthora)',
    scientificAgent: 'Pythium spp. / Phytophthora spp. (requires root inspection or lab assay to confirm)',
    pathogenClass: 'Fungal / Oomycete',
    targetBboxLabel: 'Root zone',
    visualDiagnosticCues: [
      'Lower leaves turning soft yellow-brown with darkening petiole bases',
      'Persistent wilting despite wet, heavy substrate',
      'Visual hypothesis only until rootball is physically unpotted and inspected',
    ],
    rootAndSoilTriggers: [
      'Standing water in saucer or sealed container without a drainage hole',
      'Compacted fine peat or raised perched water table saturating feeder roots',
      'Cool indoor temperatures paired with frequent watering',
    ],
    requiredVerificationSteps: [
      'Unpot and physically inspect roots for dark, mushy sloughing cortex vs. firm pale tissue.',
      'Check for anaerobic sour odor and verify drainage hole is unobstructed.',
      'Confirm pathogen genus only via plant diagnostic lab assay if clinical confirmation is needed.',
    ],
    highRiskSpeciesIds: ['fiddle-leaf-fig', 'monstera', 'snake-plant', 'aloe-vera', 'golden-pothos'],
    bestSolutionPractices: [
      'Hold watering immediately and inspect the rootball before applying any treatment.',
      'Rinse away saturated media gently; prune clearly mushy dark roots back to firm tissue with alcohol-sanitized shears.',
      'Repot into a sanitized container with open drainage holes and fresh uniformly porous species-appropriate mix (no bottom gravel layer).',
      'Place in bright indirect light and allow upper substrate to aerate before resuming conservative watering.',
    ],
    soilAndLayerRemediation:
      'Discard saturated infected media. Repot into a clean drained pot filled uniformly from bottom to top with high-porosity species-appropriate mix (avoid bottom stone layers that elevate the perched water table).',
    careEngineOverride: 'Hold water (0 mL) pending physical root inspection — wilting in wet media indicates root uptake failure, not drought.',
    waterActionModifier: 'hold',
  },
  {
    id: 'edema-mesophyll',
    name: 'Suspected Cellular Edema (Intumescence)',
    scientificAgent: 'Abiotic turgor over-pressure (physiological — non-pathogenic)',
    pathogenClass: 'Physiological',
    targetBboxLabel: 'Disease lesion',
    visualDiagnosticCues: [
      'Pinpoint reddish-brown or water-soaked translucent spots on young leaves',
      'Raised corky blisters on leaf undersides without powdery spores',
    ],
    rootAndSoilTriggers: [
      'Heavy watering after prolonged drought during dim light and high indoor humidity',
      'Root water uptake temporarily exceeding stomatal transpiration rate',
    ],
    requiredVerificationSteps: [
      'Inspect leaf undersides under magnification to distinguish corky blisters from scale insects or fungal fruiting bodies.',
      'Review recent watering intervals and light/humidity swings.',
    ],
    highRiskSpeciesIds: ['fiddle-leaf-fig', 'monstera', 'aloe-vera'],
    bestSolutionPractices: [
      'Do not apply fungicides for physiological edema.',
      'Stabilize watering cadence with consistent moderate volumes rather than drought-flood cycles.',
      'Increase bright indirect light and gentle air circulation to support steady transpiration.',
    ],
    soilAndLayerRemediation:
      'Use a uniformly porous mix with open drainage holes so excess water drains immediately instead of surging into roots.',
    careEngineOverride: 'Reduce next watering dose conservatively and review watering consistency.',
    waterActionModifier: 'reduce',
  },
  {
    id: 'fungal-leaf-spot',
    name: 'Suspected Fungal Leaf Spot',
    scientificAgent: 'Cercospora / Alternaria / Septoria spp. (requires microscopy/lab assay to confirm)',
    pathogenClass: 'Fungal / Oomycete',
    targetBboxLabel: 'Disease lesion',
    visualDiagnosticCues: [
      'Circular dark brown or black necrotic lesions bordered by a yellow chlorotic halo',
      'Dry papery centers sometimes showing concentric rings',
    ],
    rootAndSoilTriggers: [
      'Overhead misting or water splashing onto foliage in stagnant indoor air',
      'Persistently damp foliage crowns in low light',
    ],
    requiredVerificationSteps: [
      'Distinguish dry necrotic spots from greasy bacterial water-soaking or abiotic sun/cold scorch.',
      'Submit sample to diagnostic extension lab if pathogen-specific treatment is required.',
    ],
    highRiskSpeciesIds: ['monstera', 'peacock-plant', 'fiddle-leaf-fig', 'snake-plant'],
    bestSolutionPractices: [
      'Isolate plant from neighboring foliage and stop all leaf misting immediately.',
      'Prune heavily spotted leaves using shears sanitized in 70% isopropyl alcohol between cuts.',
      'Water strictly at the substrate surface so foliage remains dry and improve gentle air circulation.',
    ],
    soilAndLayerRemediation:
      'Remove fallen leaf debris, allow upper substrate surface to dry slightly between waterings, and maintain unobstructed bottom drainage.',
    careEngineOverride: 'Keep foliage 100% dry; switch strictly to substrate perimeter watering.',
    waterActionModifier: 'reduce',
  },
  {
    id: 'bacterial-blight',
    name: 'Suspected Bacterial Soft Rot / Blight',
    scientificAgent: 'Erwinia / Xanthomonas spp. (requires lab assay to confirm)',
    pathogenClass: 'Bacterial',
    targetBboxLabel: 'Disease lesion',
    visualDiagnosticCues: [
      'Rapidly expanding dark, greasy, water-soaked blotches with soft mushy margins',
      'Foul-smelling ooze or collapsing basal rosette leaves',
    ],
    rootAndSoilTriggers: [
      'Water trapped inside succulent rosettes or leaf axils',
      'Warm stagnant air paired with wet damaged tissue',
    ],
    requiredVerificationSteps: [
      'Inspect tissue firmness and odor; check for bacterial streaming or submit to extension lab for confirmation.',
      'Inspect crown and rhizome base for pooled moisture.',
    ],
    highRiskSpeciesIds: ['snake-plant', 'aloe-vera', 'fiddle-leaf-fig', 'monstera'],
    bestSolutionPractices: [
      'Quarantine immediately — bacterial exudate spreads via splash droplets and tools.',
      'Excise soft water-soaked tissue well into clean firm tissue, sterilizing shears after every cut.',
      'Hold water completely and keep foliage and cut surfaces dry to callus.',
    ],
    soilAndLayerRemediation:
      'Repot into sterile, uniformly gritty drained substrate; keep rhizome/crown collar completely dry.',
    careEngineOverride: 'Hold watering (0 mL) and flag quarantine inspection.',
    waterActionModifier: 'hold',
  },
  {
    id: 'powdery-mildew',
    name: 'Suspected Powdery Mildew',
    scientificAgent: 'Erysiphales spp. (visual sign strongly suggestive; confirm microscopically if uncertain)',
    pathogenClass: 'Fungal / Oomycete',
    targetBboxLabel: 'Disease lesion',
    visualDiagnosticCues: [
      'White talcum-like powdery patches on upper leaf blades and petioles',
      'Mild curling or yellowing beneath white patches',
    ],
    rootAndSoilTriggers: [
      'High night humidity paired with stagnant indoor airflow and shaded foliage',
    ],
    requiredVerificationSteps: [
      'Confirm white coating wipes off leaf surface (distinguishing from hard-water mineral residue or mealybug wax).',
    ],
    highRiskSpeciesIds: ['peacock-plant', 'monstera', 'golden-pothos'],
    bestSolutionPractices: [
      'Isolate plant and gently wipe visible patches with a damp disposable cloth (discard immediately).',
      'Increase cross-ventilation and bright indirect light.',
      'Follow labeled horticultural guidelines if lesions expand.',
    ],
    soilAndLayerRemediation:
      'Water strictly at the substrate surface without wetting foliage; avoid excess nitrogen feeding.',
    careEngineOverride: 'Keep root watering normal at soil line; block misting.',
    waterActionModifier: 'normal',
  },
  {
    id: 'spider-mites',
    name: 'Suspected Spider Mite Infestation',
    scientificAgent: 'Tetranychus urticae (confirm mites/eggs with 10x hand lens)',
    pathogenClass: 'Arthropod Pest',
    targetBboxLabel: 'Pest area',
    visualDiagnosticCues: [
      'Fine pale stippling across upper leaf surfaces',
      'Fine silken webbing in leaf axils, petioles, and undersides',
    ],
    rootAndSoilTriggers: [
      'Hot, dry indoor air paired with chronic drought stress',
    ],
    requiredVerificationSteps: [
      'Tap leaf over white paper or inspect undersides with a 10x loupe to verify moving mites/eggs.',
    ],
    highRiskSpeciesIds: ['peacock-plant', 'areca-palm', 'fiddle-leaf-fig', 'monstera', 'spider-plant'],
    bestSolutionPractices: [
      'Quarantine plant and rinse leaf undersides thoroughly with tepid water while shielding the pot from flooding.',
      'Apply labeled insecticidal potassium-salts soap or horticultural oil thoroughly across leaf undersides in repeated intervals to cover egg hatch.',
      'Address chronic drought stress and low room humidity.',
    ],
    soilAndLayerRemediation:
      'Shield pot surface during foliar rinses and confirm unobstructed drainage so soil does not become waterlogged.',
    careEngineOverride: 'Maintain steady hydration (drought stress accelerates mite outbreaks) + flag pest check.',
    waterActionModifier: 'normal',
  },
  {
    id: 'mealybugs-scale',
    name: 'Suspected Mealybugs / Soft Scale',
    scientificAgent: 'Pseudococcidae / Coccidae (confirm insects physically)',
    pathogenClass: 'Arthropod Pest',
    targetBboxLabel: 'Pest area',
    visualDiagnosticCues: [
      'White cottony waxy clusters in leaf nodes, stem crevices, and underside midribs',
      'Flat brown/tan shell bumps with sticky honeydew residue',
    ],
    rootAndSoilTriggers: [
      'Root-zone stress or root mealybugs sheltering in dry crevices of older potting media',
    ],
    requiredVerificationSteps: [
      'Inspect cottony clusters or bumps under magnification to confirm insect bodies vs. perlite dust or sap exudate.',
      'Check upper root collar if infestation recurs.',
    ],
    highRiskSpeciesIds: ['golden-pothos', 'snake-plant', 'aloe-vera', 'fiddle-leaf-fig', 'monstera'],
    bestSolutionPractices: [
      'Quarantine plant and remove visible clusters using a swab dipped in 70% isopropyl alcohol (test sensitivity on one leaf first).',
      'Follow labeled insecticidal soap or horticultural oil coverage into stem crevices over multiple weeks.',
      'Inspect upper root collar for root mealybugs if problem persists.',
    ],
    soilAndLayerRemediation:
      'If root mealybugs are physically confirmed, wash roots clean, sanitize container, and repot in fresh uniformly aerated mix.',
    careEngineOverride: 'Pause liquid fertilizer during pest treatment; inspect stem crevices before watering.',
    waterActionModifier: 'normal',
  },
  {
    id: 'fungus-gnats',
    name: 'Suspected Fungus Gnat Activity',
    scientificAgent: 'Bradysia spp. (confirm adults on sticky traps / larvae in upper mix)',
    pathogenClass: 'Arthropod Pest',
    targetBboxLabel: 'Pot / Soil',
    visualDiagnosticCues: [
      'Tiny dark flies skimming across persistently damp potting substrate',
      'Translucent larvae with dark head capsules in upper 2–3 cm of wet organic mix',
    ],
    rootAndSoilTriggers: [
      'Persistently damp organic top layer, slow drainage, or decaying surface leaf litter',
    ],
    requiredVerificationSteps: [
      'Place yellow sticky card at soil level to confirm adult fungus gnats (distinguishing from shore flies or fruit flies).',
    ],
    highRiskSpeciesIds: ['golden-pothos', 'spider-plant', 'monstera', 'peacock-plant'],
    bestSolutionPractices: [
      'Allow upper substrate to dry between waterings where species tolerates it.',
      'Apply Bacillus thuringiensis israelensis (BTI) soil drench per label across consecutive waterings to target larvae.',
      'Use yellow sticky traps at soil level to monitor and reduce adult count.',
    ],
    soilAndLayerRemediation:
      'Remove decaying surface debris, verify open drainage hole, and avoid keeping the top organic layer continuously saturated.',
    careEngineOverride: 'Extend dry-down interval slightly and consider temporary bottom watering so top surface stays drier.',
    waterActionModifier: 'reduce',
  },
  {
    id: 'fluoride-salt-burn',
    name: 'Suspected Fluoride / Soluble Salt Burn',
    scientificAgent: 'Abiotic halide or soluble salt accumulation (confirm via water/EC check)',
    pathogenClass: 'Abiotic Mineral',
    targetBboxLabel: 'Leaf symptom',
    visualDiagnosticCues: [
      'Dry tan-brown necrotic tips and leaf margins with a narrow yellow border',
      'White crusty mineral ring on pot rim or substrate surface',
    ],
    rootAndSoilTriggers: [
      'Tap water containing fluoride/chlorine or frequent shallow watering without drainage runoff',
      'Excess fertilizer salt accumulation in substrate',
    ],
    requiredVerificationSteps: [
      'Check municipal water report for fluoride/hardness and measure leachate EC if meter is available.',
      'Verify watering produces drainage runoff rather than shallow top-ups.',
    ],
    highRiskSpeciesIds: ['peacock-plant', 'spider-plant', 'areca-palm'],
    bestSolutionPractices: [
      'Switch to filtered, rainwater, or distilled water for salt-sensitive species.',
      'Perform a slow leach-flush with low-mineral water through the bottom drainage hole.',
      'Pause fertilizer temporarily until leachate conductivity normalizes.',
    ],
    soilAndLayerRemediation:
      'Use low-EC washed substrate with an unobstructed bottom drainage hole so periodic flushing removes dissolved salts cleanly.',
    careEngineOverride: 'Recommend gentle low-mineral leach flush at next watering; pause fertilizer.',
    waterActionModifier: 'flush',
  },
  {
    id: 'chlorosis-nutrient',
    name: 'Suspected Interveinal Chlorosis / Nutrient Lockout',
    scientificAgent: 'Abiotic Fe / Mg / N deficiency or substrate pH/hypoxia lockout (confirm via substrate pH/root check)',
    pathogenClass: 'Abiotic Mineral',
    targetBboxLabel: 'Leaf symptom',
    visualDiagnosticCues: [
      'Yellowing tissue between dark green veins or uniform paling on older leaves',
      'Weak or stunted new leaf expansion',
    ],
    rootAndSoilTriggers: [
      'Depleted multi-year substrate, substrate pH drift, or hypoxic roots unable to absorb dissolved ions',
    ],
    requiredVerificationSteps: [
      'Verify root health and drainage first — suffocated roots mimic nutrient deficiency.',
      'Check substrate pH and feeding history before adding fertilizer.',
    ],
    highRiskSpeciesIds: ['areca-palm', 'golden-pothos', 'monstera', 'fiddle-leaf-fig'],
    bestSolutionPractices: [
      'Confirm substrate drainage and root health before applying any fertilizer.',
      'If roots are healthy and feeding has been absent, apply a diluted balanced indoor fertilizer with chelated micronutrients per label.',
      'Refresh depleted compacted substrate during active growth.',
    ],
    soilAndLayerRemediation:
      'Refresh compacted old potting mix with uniformly aerated, species-appropriate pH-balanced substrate in a drained pot.',
    careEngineOverride: 'Keep hydration steady; never fertilize drought-wilted or hypoxic roots.',
    waterActionModifier: 'normal',
  },
];

export function getBotanicalProfile(speciesId: string): SpeciesBotanicalProfile {
  return SPECIES_BOTANICAL_PROFILES[speciesId] ?? SPECIES_BOTANICAL_PROFILES[UNKNOWN_SPECIES_ID];
}

export function getDiseaseById(diseaseId: string | null | undefined): DiseaseProfile | null {
  if (!diseaseId || diseaseId === 'healthy') return null;
  return DISEASE_LIBRARY.find((d) => d.id === diseaseId) ?? null;
}

/**
 * Container Soil Hydrology & Substrate Evaluator (Phase 1 Corrected Physics):
 * - Models WSU Extension (Chalker-Scott) & Spomer perched water table physics accurately:
 *   a coarse bottom stone/gravel layer inside a drained pot RAISES the perched water table
 *   and reduces effective rooting volume rather than improving drainage.
 * - Explicitly distinguishes carbon material classes: none, horticultural_charcoal,
 *   activated_carbon, and uniformly blended pre-charged biochar.
 * - Clearly tags output as a qualitative literature-supported hydrological model,
 *   not a direct gravimetric AFP% measurement (Research Task RT-03).
 */
export function evaluateSubstrateStratigraphy(
  input: SubstrateEvaluationInput
): SubstrateEvaluationResult {
  const sp = getSpeciesById(input.speciesId);
  const profile = getBotanicalProfile(input.speciesId);
  const potH = Math.max(8, Math.min(60, input.potHeightCm));
  const stoneCm = Math.max(0, Math.min(potH * 0.45, input.stoneLayerCm));
  const carbonMaterial: CarbonMaterialType =
    input.carbonMaterial ??
    (input.carbonLayerCm > 0 ? 'horticultural_charcoal' : 'none');

  // Uniformly blended biochar occupies bulk volume rather than a separate bottom layer
  const effectiveBottomCarbonCm =
    carbonMaterial === 'biochar_amended' || carbonMaterial === 'none'
      ? 0
      : Math.max(0, Math.min(potH * 0.25, input.carbonLayerCm));

  const stoneLayerPct = Math.round((stoneCm / potH) * 100);
  const carbonLayerPct = Math.round((effectiveBottomCarbonCm / potH) * 100);
  const activeSoilPct = Math.max(20, 100 - stoneLayerPct - carbonLayerPct);

  let aerationScore = 66;
  const findings: string[] = [];
  const recommendations: string[] = [];
  let effectiveDryThresholdDeltaPct = 0;

  // 1. Drainage hole physics (primary hydrological control)
  if (input.hasDrainageHole) {
    aerationScore += 16;
    findings.push(
      'Open bottom drainage hole allows gravitational water to exit freely out of the container.'
    );
  } else {
    aerationScore -= 34;
    findings.push(
      'No bottom drainage hole — gravitational water cannot exit, creating a persistent saturated sump and elevated root hypoxia risk.'
    );
    recommendations.push(
      'Move the plant into an inner nursery pot with open bottom drainage holes inside a decorative cachepot; bottom stones or charcoal do not replace a drainage hole.'
    );
    effectiveDryThresholdDeltaPct -= 5;
  }

  // 2. Bottom stone/gravel layer physics (WSU Extension / Spomer perched water table)
  let perchedWaterShiftNote =
    'Perched water zone remains at the lowest point of the container (no textural discontinuity above the drainage hole).';

  if (stoneLayerPct === 0) {
    if (input.hasDrainageHole) {
      aerationScore += 8;
      findings.push(
        'No bottom stone/gravel layer (0% of pot height) — avoids a coarse textural discontinuity and keeps the perched water table as low as physically possible.'
      );
    } else {
      findings.push(
        'No bottom stone layer in a sealed pot — without a drainage hole, water pools directly at the bottom of the substrate.'
      );
    }
  } else if (input.hasDrainageHole) {
    // In a drained pot, bottom gravel/stones RAISE the perched water table and cut active rooting depth
    const penalty = stoneLayerPct > 18 ? 16 : stoneLayerPct > 8 ? 11 : 6;
    aerationScore -= penalty;
    effectiveDryThresholdDeltaPct -= stoneLayerPct > 15 ? 3 : 2;
    perchedWaterShiftNote = `Bottom coarse layer (${stoneCm.toFixed(1)} cm / ${stoneLayerPct}% of pot height) raises the perched water table upward by ~${stoneCm.toFixed(1)} cm into the active root zone (textural discontinuity effect).`;
    findings.push(
      `Bottom gravel/stone layer (${stoneLayerPct}% of pot height) creates a textural boundary that elevates the saturated perched water zone closer to ${sp.commonName} roots and reduces usable soil depth to ${activeSoilPct}%.`
    );
    recommendations.push(
      'Remove the bottom stone/gravel layer at next repotting; fill the drained container uniformly from bottom to top with a porous species-appropriate mix (use a small mesh screen over the hole only if media washes out).'
    );
  } else {
    // Sealed vessel: stones only create a temporary false-bottom sump, still High hypoxia risk
    aerationScore -= 8;
    perchedWaterShiftNote = `Sealed pot with ${stoneCm.toFixed(1)} cm bottom stones acts only as an enclosed sump — perched water still saturates the mix above it and cannot drain out.`;
    findings.push(
      `Bottom stone layer (${stoneLayerPct}%) inside a sealed pot acts only as a limited overflow reservoir while still shrinking root volume to ${activeSoilPct}%.`
    );
  }

  // 3. Carbon material differentiation (none vs horticultural charcoal vs activated carbon vs biochar)
  if (carbonMaterial === 'none') {
    findings.push(
      'No carbon amendment selected — not penalized when an open drainage hole and porous bulk mix are present.'
    );
  } else if (carbonMaterial === 'biochar_amended') {
    aerationScore += 4;
    findings.push(
      'Uniformly blended pre-charged biochar selected — may modestly support bulk macro-porosity and cation buffering without introducing a bottom textural discontinuity (verify low ash and neutral/target pH; RT-04).'
    );
  } else if (carbonMaterial === 'activated_carbon') {
    if (carbonLayerPct > 0) {
      aerationScore -= 3;
      findings.push(
        `Activated carbon layered at base (${carbonLayerPct}%) temporarily adsorbs dissolved organics and odors until pore sites saturate, but does not lower the perched water table or prevent root hypoxia.`
      );
    } else {
      findings.push(
        'Activated carbon noted — offers temporary odor/organic adsorption until saturated, not drainage remediation.'
      );
    }
    recommendations.push(
      'Do not rely on activated carbon to fix overwatering or substitute for open drainage; never use BBQ charcoal briquettes.'
    );
  } else if (carbonMaterial === 'horticultural_charcoal') {
    if (carbonLayerPct > 0) {
      aerationScore -= 4;
      findings.push(
        `Bottom horticultural charcoal layer (${carbonLayerPct}%) adds inert coarse fragments but acts as another textural discontinuity above the base rather than curing drainage.`
      );
      recommendations.push(
        'If using rinsed horticultural charcoal, blend small amounts evenly into the bulk mix rather than stacking a thick bottom layer; never use BBQ briquettes.'
      );
    } else {
      aerationScore += 1;
      findings.push(
        'Horticultural charcoal blended in bulk mix adds inert coarse chunks without replacing proper drainage.'
      );
    }
  }

  // 4. Bulk substrate mix alignment with species biology
  const idealMix =
    profile.substratePractice.drainageClass === 'Gritty mineral-fast'
      ? 'gritty-succulent'
      : profile.substratePractice.drainageClass === 'Fast-draining chunky'
        ? 'chunky-aroid'
        : 'moisture-aerated';

  if (input.soilMixType === idealMix) {
    aerationScore += 12;
    findings.push(
      `Uniform bulk mix matches ${sp.commonName}’s qualitative ${profile.substratePractice.drainageClass.toLowerCase()} substrate class.`
    );
  } else if (input.soilMixType === 'standard-peat') {
    aerationScore -= 16;
    findings.push(
      `Dense standard peat retains excessive capillary water for ${sp.commonName} (exact species AFP% curve pending gravimetric protocol RT-03).`
    );
    recommendations.push(
      `Amend uniformly throughout the container with ${profile.substratePractice.mixName} (coarse pumice/bark) rather than adding bottom gravel.`
    );
    effectiveDryThresholdDeltaPct -= 3;
  } else if (idealMix === 'gritty-succulent' && input.soilMixType === 'moisture-aerated') {
    aerationScore -= 20;
    findings.push(
      `High-retention organic mix creates elevated rhizome/root rot risk for xerophytic ${sp.commonName}.`
    );
    recommendations.push(
      'Switch to a uniformly gritty mineral succulent mix (pumice/scoria + coarse grit) in a drained container.'
    );
    effectiveDryThresholdDeltaPct -= 5;
  } else {
    aerationScore += 2;
    findings.push(
      `Bulk mix is workable, though ${profile.substratePractice.mixName} gives closer qualitative drainage alignment.`
    );
  }

  // 5. Compaction
  if (input.compactionLevel === 'compacted') {
    aerationScore -= 18;
    findings.push(
      'Compacted substrate collapses air-filled macro-pores, directly restricting rhizosphere oxygen diffusion.'
    );
    recommendations.push(
      'Repot into fresh, non-compacting coarse pumice/bark substrate without compressing the rootball.'
    );
  } else if (input.compactionLevel === 'loose') {
    aerationScore += 4;
  }

  aerationScore = Math.max(5, Math.min(100, Math.round(aerationScore)));

  const perchedWaterRisk: SubstrateEvaluationResult['perchedWaterRisk'] =
    !input.hasDrainageHole ||
    stoneLayerPct >= 15 ||
    (input.soilMixType === 'standard-peat' && input.compactionLevel === 'compacted')
      ? 'High'
      : stoneLayerPct > 0 || aerationScore < 68
        ? 'Moderate'
        : 'Low';

  const breathingRating: SubstrateEvaluationResult['breathingRating'] =
    aerationScore >= 78 && perchedWaterRisk === 'Low'
      ? 'Optimal'
      : aerationScore >= 55 && input.hasDrainageHole
        ? 'Acceptable'
        : 'Hypoxia Risk';

  if (recommendations.length === 0) {
    recommendations.push(
      `Container hydrology aligns with literature-supported best practice for ${sp.commonName}. Follow: ${profile.waterAbsorptionAndPlacement.optimalPlacement.toLowerCase()}.`
    );
  }

  return {
    speciesId: sp.id,
    speciesName: sp.commonName,
    evidenceClass: 'literature_supported',
    modelDisclaimer:
      'Qualitative hydrological risk index based on WSU Extension / Spomer container physics — not a direct gravimetric air-filled porosity measurement (Research Task RT-03).',
    aerationScore,
    breathingRating,
    stoneLayerPct,
    carbonLayerPct,
    activeSoilPct,
    carbonMaterial,
    perchedWaterShiftNote,
    perchedWaterRisk,
    effectiveDryThresholdDeltaPct,
    findings,
    recommendations,
  };
}

export interface DiseaseDifferentialMatch {
  disease: DiseaseProfile;
  matchScore: number;
  matchedReasons: string[];
  confirmedDiagnosis: false;
  evidenceClass: 'inferred';
  requiredVerificationSteps: string[];
}

/**
 * Matches observed visual symptoms + substrate/watering clues to ranked differential HYPOTHESES.
 * Visible symptoms are never returned as confirmed lab pathogen diagnoses.
 */
export function diagnosePlantDisease(params: {
  speciesId?: string;
  symptoms: string[];
  moisturePct?: number;
  hasStandingWater?: boolean;
}): DiseaseDifferentialMatch[] {
  const normalizedSymptoms = params.symptoms.map((s) => s.toLowerCase().trim()).filter(Boolean);

  return DISEASE_LIBRARY.map((disease) => {
    let score = 0;
    const matchedReasons: string[] = [];

    if (params.speciesId && disease.highRiskSpeciesIds.includes(params.speciesId)) {
      score += 18;
      matchedReasons.push(`Known risk hypothesis for ${getSpeciesById(params.speciesId).commonName}`);
    }

    const combinedText = [
      disease.name,
      ...disease.visualDiagnosticCues,
      ...disease.rootAndSoilTriggers,
    ]
      .join(' ')
      .toLowerCase();

    for (const sym of normalizedSymptoms) {
      const tokens = sym.split(/[\s,/]+/).filter((t) => t.length >= 3);
      const hit = tokens.some((tok) => combinedText.includes(tok));
      if (hit) {
        score += 24;
        matchedReasons.push(`Matches observed visual/substrate cue "${sym}"`);
      }
    }

    if (params.hasStandingWater && disease.id === 'root-rot-pythium') {
      score += 35;
      matchedReasons.push('Standing water strongly elevates root-hypoxia / root-rot hypothesis');
    }
    if (
      typeof params.moisturePct === 'number' &&
      params.moisturePct >= 65 &&
      (disease.id === 'root-rot-pythium' || disease.id === 'fungus-gnats' || disease.id === 'edema-mesophyll')
    ) {
      score += 15;
      matchedReasons.push(`High raw moisture index (${params.moisturePct}%, uncalibrated) aligns with wet-substrate hypothesis`);
    }
    if (
      typeof params.moisturePct === 'number' &&
      params.moisturePct <= 25 &&
      disease.id === 'spider-mites'
    ) {
      score += 14;
      matchedReasons.push(`Low raw moisture index (${params.moisturePct}%, uncalibrated) aligns with dry-stress mite hypothesis`);
    }

    return {
      disease,
      matchScore: Math.min(99, score),
      matchedReasons,
      confirmedDiagnosis: false as const,
      evidenceClass: 'inferred' as const,
      requiredVerificationSteps: disease.requiredVerificationSteps,
    };
  })
    .filter((entry) => entry.matchScore > 0)
    .sort((a, b) => b.matchScore - a.matchScore);
}

/**
 * Hybrid Multimodal Heuristic Simulation Engine:
 * Fuses Vision outputs + Tabular sensor snapshot (explicit Litres & cm) + Corrected Container Hydrology.
 * Explicitly tagged as synthetic/heuristic output — may support simulations and labeled distillation
 * experiments, never independently verified biological ground truth.
 */
export function runHybridMultimodalDecision(
  input: HybridMultimodalInput
): HybridMultimodalResult {
  const version: RuleVersion = input.ruleVersion ?? 'Baseline';

  // Enforce explicit physical units: Litres (L) for CareInput.pot, centimetres (cm) for container height.
  const rawPotVal = Number(input.sensorInput.pot);
  const potVolumeL =
    typeof input.potVolumeL === 'number' && !Number.isNaN(input.potVolumeL) && input.potVolumeL > 0
      ? Math.min(40, Math.max(0.2, +input.potVolumeL.toFixed(2)))
      : !Number.isNaN(rawPotVal) && rawPotVal > 0 && rawPotVal <= 40
        ? +rawPotVal.toFixed(2)
        : 2.8;

  const potHeightCm =
    typeof input.potHeightCm === 'number' && !Number.isNaN(input.potHeightCm)
      ? Math.min(60, Math.max(8, input.potHeightCm))
      : potVolumeL <= 1.6
        ? 12
        : potVolumeL >= 4.5
          ? 24
          : 16;

  const normalizedSensorInput: CareInput = {
    ...input.sensorInput,
    speciesId: input.speciesId,
    pot: String(potVolumeL),
  };

  const tabularDecision = evaluateCare(normalizedSensorInput, version, 'Local simulation');

  const botany = getBotanicalProfile(input.speciesId);
  const disease = getDiseaseById(input.detectedDiseaseId);
  const predictedSpName = input.visionPredictedSpeciesId
    ? getSpeciesById(input.visionPredictedSpeciesId).commonName
    : 'None supplied';
  const speciesAgreed = input.visionPredictedSpeciesId
    ? input.visionPredictedSpeciesId === input.speciesId
    : null;

  const carbonMaterial: CarbonMaterialType =
    input.substrate.carbonMaterial ??
    (input.substrate.hasCarbonLayer ? 'horticultural_charcoal' : 'none');

  const subEval = evaluateSubstrateStratigraphy({
    speciesId: input.speciesId,
    potHeightCm,
    hasDrainageHole: input.substrate.hasDrainageHole,
    stoneLayerCm: input.substrate.hasStoneLayer ? 2.5 : 0,
    carbonLayerCm:
      carbonMaterial === 'horticultural_charcoal' || carbonMaterial === 'activated_carbon'
        ? 1.2
        : 0,
    carbonMaterial,
    soilMixType: input.substrate.soilMixType,
    compactionLevel: 'loose',
  });

  const aerationModifier: HybridMultimodalResult['substrateImpact']['aerationModifier'] =
    subEval.breathingRating === 'Optimal'
      ? 'improved'
      : subEval.breathingRating === 'Hypoxia Risk'
        ? 'hypoxia-risk'
        : 'baseline';

  let action = tabularDecision.action;
  let urgency = tabularDecision.level;
  let waterMl = tabularDecision.ml;
  let overrideApplied = false;
  let missingEvidencePrompt: string | null = null;
  const fusionRationale: string[] = [];
  const treatmentSteps: string[] = [];

  if (input.speciesId === UNKNOWN_SPECIES_ID) {
    overrideApplied = true;
    waterMl = null;
    urgency = urgency === 'Emergency' ? 'Emergency' : 'Check';
    missingEvidencePrompt =
      'Species is unconfirmed — capture a clear foliage photo or confirm species manually before applying routine watering volume.';
    fusionRationale.push(missingEvidencePrompt);
  }

  if (speciesAgreed === false) {
    overrideApplied = true;
    waterMl = null;
    urgency = urgency === 'Emergency' ? 'Emergency' : 'Check';
    missingEvidencePrompt = `Vision-Profile conflict: vision predicted ${predictedSpName} (${input.visionConfidencePct ?? '?'}%) while profile is ${getSpeciesById(input.speciesId).commonName}. Requesting manual observation before issuing a water dose.`;
    fusionRationale.push(missingEvidencePrompt);
  } else if (speciesAgreed === true) {
    fusionRationale.push(
      `Vision agrees with plant profile (${predictedSpName}, ${input.visionConfidencePct ?? '—'}% confidence).`
    );
  }

  if (disease) {
    treatmentSteps.push(...disease.bestSolutionPractices);
    if (disease.waterActionModifier === 'hold') {
      overrideApplied = true;
      action = `Hold water — inspect ${disease.name}`;
      urgency = 'Emergency';
      waterMl = null;
      fusionRationale.push(
        `Visual symptom hypothesis (${disease.name}, not lab-confirmed): ${disease.careEngineOverride}`
      );
    } else if (disease.waterActionModifier === 'reduce' && waterMl !== null) {
      overrideApplied = true;
      waterMl = Math.max(30, Math.round((waterMl * 0.75) / 10) * 10);
      if (urgency === 'Routine') urgency = 'Check';
      fusionRationale.push(
        `Visual symptom adjustment (${disease.name}): reduced heuristic dose by 25% to ${waterMl} mL; ${disease.careEngineOverride}`
      );
    } else if (disease.waterActionModifier === 'flush') {
      overrideApplied = true;
      if (urgency === 'Routine') urgency = 'Check';
      fusionRationale.push(
        `Visual mineral-burn hypothesis (${disease.name}): ${disease.careEngineOverride}`
      );
    } else {
      fusionRationale.push(
        `Visual symptom hypothesis (${disease.name}): verify physically while keeping hydration stable.`
      );
    }
  }

  if (aerationModifier === 'hypoxia-risk' && waterMl !== null) {
    overrideApplied = true;
    waterMl = Math.max(30, Math.round((waterMl * 0.7) / 10) * 10);
    fusionRationale.push(
      `Container hydrology safety throttle (perched water risk: ${subEval.perchedWaterRisk}, index ${subEval.aerationScore}/100): reduced heuristic dose to ${waterMl} mL until drainage hole & uniform porous mix are restored.`
    );
  } else if (input.substrate.hasStoneLayer && input.substrate.hasDrainageHole) {
    fusionRationale.push(
      `Perched water table caution: bottom stone layer raises saturated zone inside this ${potHeightCm} cm pot; consider removing bottom gravel at next repot.`
    );
  } else if (aerationModifier === 'improved') {
    fusionRationale.push(
      `Container hydrology favorable (index ${subEval.aerationScore}/100, perched water risk: Low): open drainage + uniform porous mix support standard watering volume (${potVolumeL} L container).`
    );
  }

  return {
    epistemicMetadata: {
      evidenceClass: 'synthetic',
      notBiologicalGroundTruth: true,
      potVolumeL,
      potHeightCm,
      moistureUnitNote:
        'Moisture input is treated as an uncalibrated raw sensor index (%) — not calibrated gravimetric VWC (RT-01).',
      missingEvidencePrompt,
    },
    tabularDecision,
    visionSummary: {
      predictedSpeciesName: predictedSpName,
      confidencePct: input.visionConfidencePct,
      speciesAgreedWithProfile: speciesAgreed,
      diseaseProfile: disease,
      symptomHypothesisOnly: true,
    },
    substrateImpact: {
      aerationModifier,
      perchedWaterRisk: subEval.perchedWaterRisk,
      carbonMaterial,
      notes: subEval.findings.slice(0, 3),
    },
    fusedDecision: {
      action,
      urgency,
      waterMl,
      waterPlacement: botany.waterAbsorptionAndPlacement.optimalPlacement,
      overrideApplied,
      fusionRationale,
      treatmentSteps,
    },
  };
}

export const ALL_SPECIES_IDS = [...SPECIES_REGISTRY.map((s) => s.id), UNKNOWN_SPECIES_ID];
