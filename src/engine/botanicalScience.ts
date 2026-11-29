import {
  CareInput,
  CareResult,
  RuleVersion,
} from '../types/lab';
import {
  evaluateCare,
  getSpeciesById,
  SPECIES_REGISTRY,
  UNKNOWN_SPECIES_ID,
} from './careEngine';

export interface SoilRecipeComponent {
  material: string;
  percent: number;
  role: string;
}

export interface StratigraphyLayerSpec {
  layerName: string;
  depthPercent: [number, number]; // e.g., [10, 15] % of pot height
  material: string;
  particleSizeMm: string;
  physiologicalRole: string;
}

export interface SpeciesBotanicalProfile {
  speciesId: string;
  rootArchitecture: {
    classification: string;
    morphology: string;
    primaryUptakeDepthPct: [number, number]; // e.g., [20, 70] % from soil surface
    oxygenDemand: 'High' | 'Moderate-High' | 'Moderate' | 'Very High (Xerophytic)';
    rhizosphereSensitivity: string;
  };
  waterAbsorptionAndPlacement: {
    optimalPlacement: string;
    techniqueSteps: string[];
    crownAvoidanceWarning: string;
    waterQualityNote: string;
    absorptionCadence: string;
    targetAirFilledPorosityPct: [number, number];
  };
  substratePractice: {
    mixName: string;
    targetPh: [number, number];
    drainageClass: 'Fast-draining chunky' | 'Gritty mineral-fast' | 'Aerated moisture-retentive' | 'Balanced indoor loam';
    components: SoilRecipeComponent[];
    stoneBaseLayer: StratigraphyLayerSpec;
    activatedCarbonLayer: StratigraphyLayerSpec;
    topCollarPractice: string;
    perchedWaterTableNote: string;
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
  stoneLayerCm: number;
  carbonLayerCm: number;
  soilMixType: 'chunky-aroid' | 'gritty-succulent' | 'moisture-aerated' | 'standard-peat';
  compactionLevel: 'loose' | 'moderate' | 'compacted';
}

export interface SubstrateEvaluationResult {
  speciesId: string;
  speciesName: string;
  aerationScore: number; // 0..100
  breathingRating: 'Optimal' | 'Acceptable' | 'Hypoxia Risk';
  stoneLayerPct: number;
  carbonLayerPct: number;
  activeSoilPct: number;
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
  substrate: {
    hasStoneLayer: boolean;
    hasCarbonLayer: boolean;
    hasDrainageHole: boolean;
    soilMixType: SubstrateEvaluationInput['soilMixType'];
  };
  ruleVersion?: RuleVersion;
}

export interface HybridMultimodalResult {
  tabularDecision: CareResult;
  visionSummary: {
    predictedSpeciesName: string;
    confidencePct: number | null;
    speciesAgreedWithProfile: boolean | null;
    diseaseProfile: DiseaseProfile | null;
  };
  substrateImpact: {
    aerationModifier: 'improved' | 'baseline' | 'hypoxia-risk';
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

export const SPECIES_BOTANICAL_PROFILES: Record<string, SpeciesBotanicalProfile> = {
  monstera: {
    speciesId: 'monstera',
    rootArchitecture: {
      classification: 'Hemiepiphytic dimorphic (fleshy subterranean + aerial)',
      morphology:
        'Thick white-cream subterranean feeder roots branch through coarse air pockets, supplemented by adventitious aerial roots coated in absorbent epidermal tissue.',
      primaryUptakeDepthPct: [18, 72],
      oxygenDemand: 'High',
      rhizosphereSensitivity:
        'Rapidly develops hypoxic root necrosis if perched water saturates fine lateral feeder tips for >24 hours.',
    },
    waterAbsorptionAndPlacement: {
      optimalPlacement: 'Slow perimeter drench 2–4 cm inside pot rim, cycling 360° around the rootball',
      techniqueSteps: [
        'Pour slowly in two 30-second pulses around the outer perimeter so water penetrates bark crevices without channeling straight down the pot wall.',
        'Allow 10–15% runoff into saucer, then empty saucer completely after 10 minutes so the stone layer stays aerated.',
        'Redirect aerial roots into the upper soil collar or a damp moss pole rather than misting foliage heavily.',
      ],
      crownAvoidanceWarning:
        'Keep petiole bases and emerging leaf sheaths dry to prevent Erwinia soft rot at the node.',
      waterQualityNote: 'Tolerates room-temperature tap water; avoid cold water (<16°C) which shocks tropical root hairs.',
      absorptionCadence: 'Deep soak when top 5 cm reads dry (~35% moisture), followed by full gravitational drain.',
      targetAirFilledPorosityPct: [22, 32],
    },
    substratePractice: {
      mixName: 'Chunky Aerated Aroid Mix',
      targetPh: [5.5, 6.8],
      drainageClass: 'Fast-draining chunky',
      components: [
        { material: 'Aged pine / orchid bark (9–15 mm)', percent: 35, role: 'Structural air channels & epiphytic grip' },
        { material: 'Buffered coco coir / chunky peat', percent: 25, role: 'Capillary moisture reserve' },
        { material: 'Pumice or coarse perlite (4–8 mm)', percent: 20, role: 'Permanent non-compacting macro-porosity' },
        { material: 'Granular horticultural charcoal', percent: 10, role: 'Toxin/salt adsorption & microbial O₂ pores' },
        { material: 'Screened worm castings', percent: 10, role: 'Gentle slow-release micronutrients' },
      ],
      stoneBaseLayer: {
        layerName: 'Bottom mineral stone breathing layer',
        depthPercent: [10, 14],
        material: 'Washed lava rock, coarse pumice, or LECA pebbles',
        particleSizeMm: '8–14 mm',
        physiologicalRole:
          'Creates a sub-soil oxygen plenum above drainage holes so excess gravitational water clears fleshy subterranean roots immediately.',
      },
      activatedCarbonLayer: {
        layerName: 'Activated horticultural carbon (coals) layer',
        depthPercent: [5, 8],
        material: 'Granular activated hardwood charcoal / biochar (rinsed)',
        particleSizeMm: '3–6 mm',
        physiologicalRole:
          'Sits directly over the stone layer to prevent fine coir from clogging stone air pockets while adsorbing anaerobic tannins, odors, and excess mineral salts.',
      },
      topCollarPractice: 'Leave stem base 1–2 cm proud of soil surface; avoid dense decorative gravel directly against petioles.',
      perchedWaterTableNote:
        'Use a drainage hole whenever possible; keep stone + carbon combined <= 22% of pot height so the saturated capillary fringe stays below the primary 18–72% root zone.',
    },
    commonDiseaseIds: ['root-rot-pythium', 'fungal-leaf-spot', 'edema-mesophyll', 'spider-mites'],
  },
  'golden-pothos': {
    speciesId: 'golden-pothos',
    rootArchitecture: {
      classification: 'Adventitious nodal & fine-medium fibrous network',
      morphology:
        'Fast-colonizing fibrous roots radiate horizontally from buried vine nodes, maximizing surface contact in the upper two-thirds of the container.',
      primaryUptakeDepthPct: [15, 65],
      oxygenDemand: 'Moderate-High',
      rhizosphereSensitivity:
        'Forgiving of brief dry spells, but prolonged wet compaction causes rapid stem-base blackening and lower-leaf yellowing.',
    },
    waterAbsorptionAndPlacement: {
      optimalPlacement: 'Even spiral pour across mid-surface and rim, or 12-minute bottom capillary soak',
      techniqueSteps: [
        'Water evenly across the potting surface avoiding dense vine crowns so every rooted node receives moisture.',
        'If soil pulls away from the pot wall (hydrophobic coir), bottom-water for 10–15 minutes then drain completely.',
        'Drain saucer fully; never let trailing vines rest in standing saucer runoff.',
      ],
      crownAvoidanceWarning: 'Avoid pooling water on tightly crowded cuttings where airflow is restricted.',
      waterQualityNote: 'Standard room-temperature tap water is fine; let heavily chlorinated water rest overnight.',
      absorptionCadence: 'Moderate-to-deep soak once soil moisture drops near 30% and upper 4 cm feels dry.',
      targetAirFilledPorosityPct: [18, 28],
    },
    substratePractice: {
      mixName: 'Aerated Trailing Aroid Blend',
      targetPh: [6.0, 6.8],
      drainageClass: 'Fast-draining chunky',
      components: [
        { material: 'Buffered coco coir / indoor peat base', percent: 40, role: 'Even lateral capillary wicking for fibrous roots' },
        { material: 'Fine-medium orchid bark (5–10 mm)', percent: 25, role: 'Prevents compaction over multi-year trailing growth' },
        { material: 'Pumice or perlite (3–6 mm)', percent: 20, role: 'Root-zone oxygen diffusion' },
        { material: 'Granular horticultural charcoal', percent: 8, role: 'Sweetens enclosed indoor pots & binds leachates' },
        { material: 'Compost / worm castings', percent: 7, role: 'Sustained chlorophyll & foliage vigor' },
      ],
      stoneBaseLayer: {
        layerName: 'Bottom mineral stone breathing layer',
        depthPercent: [10, 14],
        material: 'Washed pumice, river gravel, or LECA',
        particleSizeMm: '6–12 mm',
        physiologicalRole: 'Prevents pot-bottom sealing and maintains airflow beneath dense fibrous root mats.',
      },
      activatedCarbonLayer: {
        layerName: 'Activated horticultural carbon (coals) layer',
        depthPercent: [5, 8],
        material: 'Granular horticultural charcoal',
        particleSizeMm: '2–5 mm',
        physiologicalRole: 'Traps anaerobic compounds and keeps fine peat from silting into the stone drainage bed.',
      },
      topCollarPractice: 'Keep soil 1.5 cm below rim for even watering; pin bare vine nodes lightly onto surface only if propagating.',
      perchedWaterTableNote:
        'Combined stone + charcoal height should stay under 20–22% of pot depth to preserve ample rooting volume for vigorous vines.',
    },
    commonDiseaseIds: ['root-rot-pythium', 'fungus-gnats', 'mealybugs-scale', 'chlorosis-nutrient'],
  },
  'snake-plant': {
    speciesId: 'snake-plant',
    rootArchitecture: {
      classification: 'Shallow fleshy creeping rhizomes + succulent anchor roots',
      morphology:
        'Thick horizontal orange-tan rhizomes run 2–8 cm below the surface with wiry fibrous feeder roots extending downward. Uses CAM photosynthesis, opening stomata mostly at night.',
      primaryUptakeDepthPct: [12, 55],
      oxygenDemand: 'Very High (Xerophytic)',
      rhizosphereSensitivity:
        'Extremely susceptible to cold-wet rhizome rot; can remain dry for weeks with minimal turgor loss, whereas a single waterlogged week can trigger soft bacterial collapse.',
    },
    waterAbsorptionAndPlacement: {
      optimalPlacement: 'Perimeter-only narrow pour along pot inner wall — strictly outside the leaf rosette',
      techniqueSteps: [
        'Verify substrate is dry all the way to the bottom third (<= 15% moisture) before watering.',
        'Direct a narrow watering spout along the pot rim perimeter only, keeping leaf funnels completely dry.',
        'Stop as soon as a few drops exit the drainage hole; discard saucer runoff immediately.',
      ],
      crownAvoidanceWarning:
        'NEVER pour water into the central leaf cup/rosette — trapped moisture causes rapid Erwinia crown rot.',
      waterQualityNote: 'Room-temperature low-mineral water; never water with cold tap water in winter.',
      absorptionCadence: 'Infrequent pulse watering followed by complete dry-down cycle (often 14–28 days indoors).',
      targetAirFilledPorosityPct: [28, 40],
    },
    substratePractice: {
      mixName: 'Gritty Mineral Xerophyte Mix',
      targetPh: [5.5, 7.2],
      drainageClass: 'Gritty mineral-fast',
      components: [
        { material: 'Pumice / scoria lava grit (3–6 mm)', percent: 45, role: 'Fast gravitational percolation & permanent O₂ channels' },
        { material: 'Coarse screened indoor potting base', percent: 30, role: 'Light moisture film for rapid root hair pulse uptake' },
        { material: 'Coarse horticultural sand / granite grit', percent: 15, role: 'Ballast for tall vertical blades + zero waterlogging' },
        { material: 'Granular horticultural charcoal', percent: 10, role: 'Absorbs excess moisture films & prevents rhizome souring' },
      ],
      stoneBaseLayer: {
        layerName: 'Bottom mineral stone breathing layer',
        depthPercent: [10, 15],
        material: 'Coarse volcanic scoria or pumice stones',
        particleSizeMm: '8–14 mm',
        physiologicalRole: 'Ensures rapid bottom ventilation and prevents damp saucer back-wicking into rhizomes.',
      },
      activatedCarbonLayer: {
        layerName: 'Activated horticultural carbon (coals) layer',
        depthPercent: [6, 9],
        material: 'Granular activated hardwood charcoal',
        particleSizeMm: '3–6 mm',
        physiologicalRole: 'Critical moisture-vapor & bacterial-metabolite buffer directly beneath gritty succulent soil.',
      },
      topCollarPractice: 'Top-dress lightly with 1 cm coarse lava grit or pumice to keep the rhizome collar bone-dry and discourage fungus gnats.',
      perchedWaterTableNote:
        'In shallow pots (<14 cm), keep the stone base thin (<=12%) with a mandatory open drainage hole so the perched capillary zone never reaches the shallow rhizome band.',
    },
    commonDiseaseIds: ['bacterial-blight', 'root-rot-pythium', 'mealybugs-scale', 'fungal-leaf-spot'],
  },
  'spider-plant': {
    speciesId: 'spider-plant',
    rootArchitecture: {
      classification: 'Fleshy white tuberous storage roots + fine feeder hairs',
      morphology:
        'Thick cylindrical rhizomatous tubers store water and starch, expanding strongly downward and laterally while fine terminal hair roots perform active ion/water absorption.',
      primaryUptakeDepthPct: [20, 80],
      oxygenDemand: 'Moderate',
      rhizosphereSensitivity:
        'Highly sensitive to fluoride, chlorine, and accumulated soluble fertilizer salts, which rapidly cause necrotic brown leaf tips.',
    },
    waterAbsorptionAndPlacement: {
      optimalPlacement: 'Slow perimeter drench with periodic clean-water salt flush',
      techniqueSteps: [
        'Pour filtered, rain, or distilled water slowly around the crown perimeter until 15% drains out.',
        'Once every 4–6 weeks, flush gently with double volume to leach accumulated fluoride and soluble salts out past the charcoal layer.',
        'Empty the catch tray promptly so fleshy tubers do not sit submerged.',
      ],
      crownAvoidanceWarning: 'Avoid soaking the tightly packed central rosette heart in dim rooms.',
      waterQualityNote: 'Strongly prefers filtered, rainwater, or distilled water to eliminate fluoride tip burn.',
      absorptionCadence: 'Even moderate watering when soil drops to ~35% moisture; tubers forgive brief drying.',
      targetAirFilledPorosityPct: [18, 26],
    },
    substratePractice: {
      mixName: 'Balanced Salt-Flushing Indoor Blend',
      targetPh: [6.0, 7.0],
      drainageClass: 'Balanced indoor loam',
      components: [
        { material: 'Buffered coco coir (low-EC washed)', percent: 45, role: 'Neutral low-salt capillary moisture matrix' },
        { material: 'Pumice or perlite (fluoride-free pumice preferred)', percent: 30, role: 'Aeration around expanding tuberous roots' },
        { material: 'Fine bark fines', percent: 15, role: 'Prevents root-bound compaction' },
        { material: 'Granular horticultural charcoal', percent: 10, role: 'Adsorbs trace dissolved salts & organic leachates' },
      ],
      stoneBaseLayer: {
        layerName: 'Bottom mineral stone breathing layer',
        depthPercent: [10, 14],
        material: 'Washed pumice or quartz gravel',
        particleSizeMm: '6–10 mm',
        physiologicalRole: 'Supports clean leach-through during periodic salt-flush waterings.',
      },
      activatedCarbonLayer: {
        layerName: 'Activated horticultural carbon (coals) layer',
        depthPercent: [5, 8],
        material: 'Granular activated charcoal (rinsed)',
        particleSizeMm: '2–5 mm',
        physiologicalRole: 'Captures dissolved impurities and keeps fine coir separated from the mineral flush bed.',
      },
      topCollarPractice: 'Keep tuber crowns just below surface (1 cm); repot when tubers visibly lift the rootball.',
      perchedWaterTableNote:
        'Deep tuberous roots utilize up to 80% of pot depth — pair a modest 10–12% stone layer with an unobstructed bottom drain hole.',
    },
    commonDiseaseIds: ['fluoride-salt-burn', 'root-rot-pythium', 'spider-mites', 'fungus-gnats'],
  },
  'aloe-vera': {
    speciesId: 'aloe-vera',
    rootArchitecture: {
      classification: 'Shallow spreading succulent fibrous root fan',
      morphology:
        'Wide, relatively shallow fibrous roots occupy the top 45–55% of pot depth, adapted to episodic desert rainfall with fast osmotic uptake followed by rapid rhizosphere drying.',
      primaryUptakeDepthPct: [10, 52],
      oxygenDemand: 'Very High (Xerophytic)',
      rhizosphereSensitivity:
        'Root hairs collapse rapidly under low-oxygen wet conditions; leaf-base collar rot spreads irreversibly when water pools in lower leaf axils.',
    },
    waterAbsorptionAndPlacement: {
      optimalPlacement: 'Deep infrequent rim soak or 10-minute bottom capillary draw when bone-dry',
      techniqueSteps: [
        'Confirm moisture is <= 15% and pot feels light before watering.',
        'Water strictly around the outer pot rim or via brief bottom-soak so the fleshy basal rosette never gets wet.',
        'Allow complete rapid drainage through mineral stone layer; never mist Aloe foliage.',
      ],
      crownAvoidanceWarning:
        'Never allow water to sit between the basal leaf sheaths — causes rapid soft stem collapse.',
      waterQualityNote: 'Room-temperature tap or rain water; avoid hard cold water.',
      absorptionCadence: 'Infrequent thorough soak + complete dry-out interval (14–21+ days indoors).',
      targetAirFilledPorosityPct: [30, 42],
    },
    substratePractice: {
      mixName: 'High-Porosity Succulent & Aloe Grit',
      targetPh: [6.0, 7.2],
      drainageClass: 'Gritty mineral-fast',
      components: [
        { material: 'Pumice & volcanic lava grit (3–6 mm)', percent: 50, role: 'Immediate gravitational percolation & root respiration' },
        { material: 'Screened coco coir / low-peat succulent base', percent: 25, role: 'Brief capillary film during pulse absorption' },
        { material: 'Coarse granite sand / decomposed granite', percent: 15, role: 'Structural support for heavy succulent rosettes' },
        { material: 'Granular horticultural charcoal', percent: 10, role: 'Moisture-film sweetening & anaerobic odor control' },
      ],
      stoneBaseLayer: {
        layerName: 'Bottom mineral stone breathing layer',
        depthPercent: [10, 14],
        material: 'Coarse lava rock or washed pumice',
        particleSizeMm: '8–14 mm',
        physiologicalRole: 'Maximizes sub-root airflow and speeds dry-down after pulse watering.',
      },
      activatedCarbonLayer: {
        layerName: 'Activated horticultural carbon (coals) layer',
        depthPercent: [6, 8],
        material: 'Granular hardwood charcoal / biochar',
        particleSizeMm: '3–6 mm',
        physiologicalRole: 'Adsorbs stagnant moisture residues and stops gritty sand from migrating into the stone plenum.',
      },
      topCollarPractice: 'Use a 1–1.5 cm coarse pumice collar around the base to lift lower succulent leaves completely off damp soil.',
      perchedWaterTableNote:
        'Use breathable terracotta pots with a drainage hole; avoid oversized deep pots where lower substrate stays wet far below Aloe’s shallow root fan.',
    },
    commonDiseaseIds: ['root-rot-pythium', 'bacterial-blight', 'mealybugs-scale', 'edema-mesophyll'],
  },
  'peacock-plant': {
    speciesId: 'peacock-plant',
    rootArchitecture: {
      classification: 'Delicate fibrous rhizomatous root mat',
      morphology:
        'Fine, silky moisture-sensitive feeder roots arise from thin subterranean rhizomes. Evolved on humid rainforest floors where organic litter stays evenly damp yet springy and oxygenated.',
      primaryUptakeDepthPct: [15, 68],
      oxygenDemand: 'High',
      rhizosphereSensitivity:
        'Dual vulnerability: dries to irreversible leaf curling if moisture plunges, yet suffers rapid root hypoxia and mineral leaf-margin burn in heavy tap-watered peat.',
    },
    waterAbsorptionAndPlacement: {
      optimalPlacement: 'Gentle even surface mist-free pour or filtered bottom-watering to keep capillary moisture steady',
      techniqueSteps: [
        'Use filtered, rainwater, or distilled water at room temperature (20–24°C) to prevent mineral edge scorch.',
        'Water gently across the whole rootzone when moisture approaches 45%, keeping soil evenly damp like a wrung-out sponge.',
        'Drain excess runoff completely — high humidity should come from ambient air, not a flooded saucer.',
      ],
      crownAvoidanceWarning: 'Do not leave water droplets pooling on velvety leaf crowns in low airflow (triggers fungal leaf spot).',
      waterQualityNote: 'CRITICAL: Highly sensitive to tap-water chlorine, chloramines, fluoride, and hard-water calcium.',
      absorptionCadence: 'Frequent small-to-moderate filtered waterings maintaining consistent 45–62% moisture.',
      targetAirFilledPorosityPct: [20, 28],
    },
    substratePractice: {
      mixName: 'Fluffy Rainforest Capillary Mix',
      targetPh: [6.0, 6.6],
      drainageClass: 'Aerated moisture-retentive',
      components: [
        { material: 'Washed coco coir / low-acid peat', percent: 45, role: 'Steady even moisture retention without soggy collapse' },
        { material: 'Fine pine bark (4–8 mm)', percent: 20, role: 'Forest-floor loft & fungal balance' },
        { material: 'Pumice (fluoride-free, 3–5 mm)', percent: 20, role: 'Continuous root-zone O₂ supply' },
        { material: 'Granular horticultural charcoal', percent: 10, role: 'Binds trace minerals/chlorides & keeps constantly moist mix sweet' },
        { material: 'Worm castings', percent: 5, role: 'Gentle organic trace minerals' },
      ],
      stoneBaseLayer: {
        layerName: 'Bottom mineral stone breathing layer',
        depthPercent: [10, 14],
        material: 'Washed pumice or LECA clay pebbles',
        particleSizeMm: '6–10 mm',
        physiologicalRole: 'Prevents waterlogging in consistently moist substrates by maintaining an oxygenated lower drainage void.',
      },
      activatedCarbonLayer: {
        layerName: 'Activated horticultural carbon (coals) layer',
        depthPercent: [6, 9],
        material: 'Activated horticultural charcoal (rinsed)',
        particleSizeMm: '2–5 mm',
        physiologicalRole: 'Essential in high-moisture rainforest mixes to adsorb organic acids, salts, and anaerobic compounds.',
      },
      topCollarPractice: 'Keep delicate rhizome tips just covered (1 cm) with light airy coir; never compact the soil surface.',
      perchedWaterTableNote:
        'Because Calathea stays consistently moist, the charcoal + stone breathing base must drain freely out a bottom hole to prevent stagnant hypoxia.',
    },
    commonDiseaseIds: ['fluoride-salt-burn', 'spider-mites', 'fungal-leaf-spot', 'root-rot-pythium'],
  },
  'areca-palm': {
    speciesId: 'areca-palm',
    rootArchitecture: {
      classification: 'Dense adventitious fibrous palm root crown',
      morphology:
        'Hundreds of uniform pencil-thin fibrous roots radiate continuously from clustered cane bases. Palm roots do not regenerate well if severely sheared or suffocated in compacted muck.',
      primaryUptakeDepthPct: [18, 78],
      oxygenDemand: 'High',
      rhizosphereSensitivity:
        'Prone to salt tip-burn, potassium/magnesium lockout in overly alkaline soil, and suffocation when dense cane clusters trap wet peat.',
    },
    waterAbsorptionAndPlacement: {
      optimalPlacement: 'Even perimeter & inter-cane slow drench with quarterly salt leach',
      techniqueSteps: [
        'Pour tepid filtered or rested water slowly around the perimeter and lightly between outer cane clusters so the full fibrous column wets evenly.',
        'Allow 15% gravitational drainage through the stone base and empty the saucer promptly.',
        'Avoid disturbing or packing soil around cane bases; palms require undisturbed root-zone aeration.',
      ],
      crownAvoidanceWarning: 'Do not flood emerging spear tips or bury cane bases deeper than their original nursery line.',
      waterQualityNote: 'Prefers filtered or rainwater; sensitive to fluoride and softened sodium-rich water.',
      absorptionCadence: 'Thorough soak when moisture dips to ~38%, allowing top 3–4 cm to aerate between waterings.',
      targetAirFilledPorosityPct: [22, 30],
    },
    substratePractice: {
      mixName: 'Aerated Palm & Cane Structural Mix',
      targetPh: [6.0, 6.5],
      drainageClass: 'Aerated moisture-retentive',
      components: [
        { material: 'Buffered coco coir / peat base', percent: 40, role: 'Uniform moisture across dense cane root crowns' },
        { material: 'Pine bark fines (5–10 mm)', percent: 25, role: 'Long-term aeration structure for sensitive palm roots' },
        { material: 'Pumice & coarse silica grit', percent: 20, role: 'Rapid percolation & stability for tall fronds' },
        { material: 'Granular horticultural charcoal', percent: 10, role: 'Adsorbs excess salts & improves rhizosphere breathing' },
        { material: 'Palm-grade compost / castings', percent: 5, role: 'Trace Mg/K availability' },
      ],
      stoneBaseLayer: {
        layerName: 'Bottom mineral stone breathing layer',
        depthPercent: [10, 15],
        material: 'Coarse pumice or washed river lava rock',
        particleSizeMm: '8–14 mm',
        physiologicalRole: 'Provides ballast for tall palm fronds while preventing deep fibrous roots from sitting in stagnant runoff.',
      },
      activatedCarbonLayer: {
        layerName: 'Activated horticultural carbon (coals) layer',
        depthPercent: [5, 8],
        material: 'Granular horticultural charcoal',
        particleSizeMm: '3–6 mm',
        physiologicalRole: 'Filters excess salts during flushing and prevents fine bark/coir from clogging the stone aeration zone.',
      },
      topCollarPractice: 'Keep root initiation zone at the cane base exposed at soil level; burying palm crowns triggers fatal basal rot.',
      perchedWaterTableNote:
        'Tall palm pots benefit greatly from a 12% stone + 6% carbon base paired with wide drainage holes to keep the deep root column oxygenated.',
    },
    commonDiseaseIds: ['fluoride-salt-burn', 'spider-mites', 'chlorosis-nutrient', 'root-rot-pythium'],
  },
  'fiddle-leaf-fig': {
    speciesId: 'fiddle-leaf-fig',
    rootArchitecture: {
      classification: 'Woody structural anchor roots + fine peripheral feeder hairs',
      morphology:
        'A woody tap/anchor scaffold stabilizes the vertical trunk while delicate absorbing root hairs concentrate in the oxygenated upper-mid outer third of the pot.',
      primaryUptakeDepthPct: [16, 70],
      oxygenDemand: 'High',
      rhizosphereSensitivity:
        'Extremely sensitive to inconsistent moisture swings — abrupt heavy watering after drought bursts leaf mesophyll cells (reddish-brown edema spots), while stagnant bottom water triggers rapid black leaf drop.',
    },
    waterAbsorptionAndPlacement: {
      optimalPlacement: 'Measured, consistent perimeter ring soak targeting the outer feeder-root band',
      techniqueSteps: [
        'Water consistently at ~32% soil moisture rather than swinging between parched and flooded.',
        'Deliver measured water slowly around the outer 60% ring of the pot where active feeder hairs reside.',
        'Verify immediate free drainage into saucer and empty runoff within 10 minutes.',
      ],
      crownAvoidanceWarning: 'Keep woody trunk flare dry and unobstructed; never pile wet mulch against the lower bark.',
      waterQualityNote: 'Room-temperature tap or filtered water (20–24°C); cold water triggers immediate leaf abscission.',
      absorptionCadence: 'Predictable rhythm — deep, measured soak followed by steady aeration back to ~32%.',
      targetAirFilledPorosityPct: [24, 34],
    },
    substratePractice: {
      mixName: 'High-Oxygen Ficus Structural Blend',
      targetPh: [6.0, 6.8],
      drainageClass: 'Fast-draining chunky',
      components: [
        { material: 'Pine bark chips (6–12 mm)', percent: 35, role: 'High air-filled porosity & woody-root anchorage' },
        { material: 'Buffered coco coir / quality peat', percent: 30, role: 'Steady moisture buffering to prevent edema swings' },
        { material: 'Coarse pumice or perlite', percent: 20, role: 'Rapid excess-water evacuation' },
        { material: 'Granular horticultural charcoal', percent: 10, role: 'Root-zone O₂ retention & pathogen suppression' },
        { material: 'Worm castings', percent: 5, role: 'Balanced trace nutrition' },
      ],
      stoneBaseLayer: {
        layerName: 'Bottom mineral stone breathing layer',
        depthPercent: [10, 15],
        material: 'Coarse lava stone or LECA pebbles',
        particleSizeMm: '8–16 mm',
        physiologicalRole: 'Guarantees zero standing water beneath deep woody roots and acts as a lower air-exchange reservoir.',
      },
      activatedCarbonLayer: {
        layerName: 'Activated horticultural carbon (coals) layer',
        depthPercent: [6, 8],
        material: 'Granular activated hardwood charcoal',
        particleSizeMm: '3–6 mm',
        physiologicalRole: 'Separates fine soil from bottom stones while adsorbing root-rot metabolites and sweetening enclosed indoor planters.',
      },
      topCollarPractice: 'Expose top of structural root flare cleanly at soil line; ensure container has abundant bottom drainage holes.',
      perchedWaterTableNote:
        'Because Ficus lyrata drops leaves quickly from lower-pot hypoxia, pair a 12% coarse stone layer + 6% charcoal buffer with a well-draining pot (never a sealed cachepot without inner drainage).',
    },
    commonDiseaseIds: ['root-rot-pythium', 'edema-mesophyll', 'bacterial-blight', 'spider-mites'],
  },
  [UNKNOWN_SPECIES_ID]: {
    speciesId: UNKNOWN_SPECIES_ID,
    rootArchitecture: {
      classification: 'Unverified — conservative aerated rhizosphere assumption',
      morphology:
        'Species is not yet confirmed. Treat as moderate-to-high oxygen-demand indoor root system until Detection Lens or manual confirmation identifies whether roots are succulent, fibrous, or epiphytic.',
      primaryUptakeDepthPct: [15, 65],
      oxygenDemand: 'High',
      rhizosphereSensitivity:
        'Overwatering causes far faster irreversible damage than brief underwatering when species biology is unknown.',
    },
    waterAbsorptionAndPlacement: {
      optimalPlacement: 'Conservative outer-rim perimeter test pour only when top 5 cm is clearly dry',
      techniqueSteps: [
        'Hold automatic water volume recommendations until species is confirmed.',
        'Inspect top 5 cm of soil and drainage saucer before applying any water.',
        'Avoid wetting stem crowns or leaf rosettes until leaf morphology is classified.',
      ],
      crownAvoidanceWarning: 'Keep center crown and foliage completely dry until species identity is verified.',
      waterQualityNote: 'Default to room-temperature filtered water to protect unknown salt-sensitive species.',
      absorptionCadence: 'Wait until conservative 22% moisture threshold before watering.',
      targetAirFilledPorosityPct: [22, 32],
    },
    substratePractice: {
      mixName: 'Conservative Universal Aerated Mix',
      targetPh: [6.0, 6.8],
      drainageClass: 'Fast-draining chunky',
      components: [
        { material: 'Coco coir / balanced potting base', percent: 40, role: 'Moderate capillary moisture' },
        { material: 'Pumice / perlite', percent: 30, role: 'Safety margin against root hypoxia' },
        { material: 'Fine-medium pine bark', percent: 20, role: 'Aeration and compaction resistance' },
        { material: 'Granular horticultural charcoal', percent: 10, role: 'Root breathing buffer & leachate adsorption' },
      ],
      stoneBaseLayer: {
        layerName: 'Bottom mineral stone breathing layer',
        depthPercent: [10, 14],
        material: 'Washed pumice or lava stone',
        particleSizeMm: '6–12 mm',
        physiologicalRole: 'Baseline drainage plenum protecting unverified roots from stagnant water.',
      },
      activatedCarbonLayer: {
        layerName: 'Activated horticultural carbon (coals) layer',
        depthPercent: [5, 8],
        material: 'Granular horticultural charcoal',
        particleSizeMm: '3–6 mm',
        physiologicalRole: 'Adsorbs excess salts and organic fermentation byproducts while preserving airflow.',
      },
      topCollarPractice: 'Keep stem collar visible and dry.',
      perchedWaterTableNote: 'Use a pot with drainage holes and confirm species before repotting into specialized succulent or bog mixes.',
    },
    commonDiseaseIds: ['root-rot-pythium', 'fungus-gnats', 'spider-mites'],
  },
};

export const DISEASE_LIBRARY: DiseaseProfile[] = [
  {
    id: 'root-rot-pythium',
    name: 'Root Rot (Pythium / Phytophthora)',
    scientificAgent: 'Pythium spp. / Phytophthora spp. (Oomycete water molds)',
    pathogenClass: 'Fungal / Oomycete',
    targetBboxLabel: 'Root zone',
    visualDiagnosticCues: [
      'Lower leaves turning soft yellow-brown with wet black petiole bases',
      'Wilting foliage despite wet or heavy soil (>65% moisture)',
      'Mushy dark brown/black roots with outer cortex sloughing off (sheathing)',
      'Sour, swampy anaerobic odor from pot bottom',
    ],
    rootAndSoilTriggers: [
      'Prolonged standing water in saucer or sealed pot without drainage hole',
      'Compacted peat lacking stone + activated charcoal breathing layers',
      'Cool indoor temperatures (<18°C) paired with frequent watering',
    ],
    highRiskSpeciesIds: ['fiddle-leaf-fig', 'monstera', 'snake-plant', 'aloe-vera', 'golden-pothos'],
    bestSolutionPractices: [
      'Immediately hold all watering and remove plant from saturated pot.',
      'Rinse roots gently in lukewarm water; prune all mushy dark roots back to firm white tissue with alcohol-sterilized shears.',
      'Optional biological/oxidative dip: brief 2-minute soak in diluted 3% hydrogen peroxide (1:3 with water) or beneficial Trichoderma root inoculant.',
      'Repot into a sanitized drained pot with a fresh 12% washed stone base, 6% activated charcoal layer, and airy species-matched chunky/gritty mix.',
      'Place in bright indirect light and withhold watering 4–7 days until callus forms and moisture drops to species dry threshold.',
    ],
    soilAndLayerRemediation:
      'Discard all infected soil. Rebuild pot stratigraphy from scratch: 12% coarse pumice/lava stone base -> 6% rinsed horticultural charcoal layer -> fresh high-porosity species mix (AFP >= 25%).',
    careEngineOverride: 'Force Emergency Hold (0 mL) regardless of wilting leaves — wilting is caused by dead roots, not dry soil.',
    waterActionModifier: 'hold',
  },
  {
    id: 'edema-mesophyll',
    name: 'Cellular Edema (Intumescence)',
    scientificAgent: 'Abiotic turgor over-pressure (non-pathogenic)',
    pathogenClass: 'Physiological',
    targetBboxLabel: 'Disease lesion',
    visualDiagnosticCues: [
      'Clusters of tiny pinpoint reddish-brown or water-soaked translucent spots on new leaves',
      'Raised corky blisters on leaf undersides (especially Fiddle-Leaf Fig & Monstera)',
      'No spreading yellow bacterial halo and no powdery spores',
    ],
    rootAndSoilTriggers: [
      'Sudden heavy soak after prolonged drought while humidity is high and light is dim',
      'Root water uptake velocity exceeds leaf stomatal transpiration rate',
    ],
    highRiskSpeciesIds: ['fiddle-leaf-fig', 'monstera', 'aloe-vera'],
    bestSolutionPractices: [
      'Do NOT apply fungicides — edema is physiological, not infectious.',
      'Stabilize watering cadence with smaller, consistent measured doses instead of drought-flood swings.',
      'Increase bright indirect light and gentle room air circulation to raise stomatal transpiration.',
      'Existing spots fade partially as leaves mature; focus on healthy new growth.',
    ],
    soilAndLayerRemediation:
      'Ensure fast gravitational drainage with >=20% pumice/bark and an active stone + carbon aeration base so excess water cannot surge into roots overnight.',
    careEngineOverride: 'Reduce next single watering dose by 20–30% and tighten moisture tracking cadence.',
    waterActionModifier: 'reduce',
  },
  {
    id: 'fungal-leaf-spot',
    name: 'Fungal Leaf Spot',
    scientificAgent: 'Cercospora / Alternaria / Septoria spp.',
    pathogenClass: 'Fungal / Oomycete',
    targetBboxLabel: 'Disease lesion',
    visualDiagnosticCues: [
      'Circular dark brown or black necrotic lesions encircled by a crisp yellow chlorotic halo',
      'Dry papery lesion centers sometimes showing concentric target rings',
      'Concentrated on lower shaded leaves or where water droplets lingered',
    ],
    rootAndSoilTriggers: [
      'Overhead misting or splashing soil onto foliage in stagnant indoor air',
      'Persistently damp soil surface hosting fungal spores',
    ],
    highRiskSpeciesIds: ['monstera', 'peacock-plant', 'fiddle-leaf-fig', 'snake-plant'],
    bestSolutionPractices: [
      'Quarantine plant from nearby foliage and stop all leaf misting immediately.',
      'Prune heavily spotted leaves with sterilized blades; sanitize blades between cuts.',
      'Switch strictly to perimeter root-zone or bottom watering to keep foliage 100% dry.',
      'Improve airflow and apply targeted copper octanoate or potassium bicarbonate bio-fungicide if lesions actively expand.',
    ],
    soilAndLayerRemediation:
      'Refresh top 2 cm of damp surface soil, ensure active charcoal layer beneath mix to keep rhizosphere clean, and allow upper soil collar to dry between waterings.',
    careEngineOverride: 'Switch watering placement strictly to soil perimeter or bottom draw; zero overhead wetting.',
    waterActionModifier: 'reduce',
  },
  {
    id: 'bacterial-blight',
    name: 'Bacterial Soft Rot & Leaf Blight',
    scientificAgent: 'Erwinia / Xanthomonas spp.',
    pathogenClass: 'Bacterial',
    targetBboxLabel: 'Disease lesion',
    visualDiagnosticCues: [
      'Rapidly expanding dark, greasy water-soaked blotches with soft mushy margins',
      'Foul-smelling ooze or collapsing basal rosette leaves (common in Snake Plant & Aloe)',
      'Progression noticeably faster than dry fungal spots (days rather than weeks)',
    ],
    rootAndSoilTriggers: [
      'Water poured directly into succulent rosettes or leaf axils',
      'Warm humid stagnant air combined with wet damaged stem tissue',
    ],
    highRiskSpeciesIds: ['snake-plant', 'aloe-vera', 'fiddle-leaf-fig', 'monstera'],
    bestSolutionPractices: [
      'Isolate immediately; bacterial blight spreads via splash droplets and contaminated tools.',
      'Excise infected leaves/stems well into clean firm tissue, sterilizing shears in 70% isopropyl alcohol after EVERY cut.',
      'Hold water completely and lower ambient leaf humidity until cut surfaces dry and callus.',
      'Fungicides do not cure bacterial infections; copper-based bactericide may protect adjacent healthy tissue.',
    ],
    soilAndLayerRemediation:
      'Repot into sterile gritty mineral mix over rinsed stone + activated carbon layers; add a 1 cm dry lava-grit collar so the crown stays dry.',
    careEngineOverride: 'Hold watering (0 mL) and flag Emergency quarantine review.',
    waterActionModifier: 'hold',
  },
  {
    id: 'powdery-mildew',
    name: 'Powdery Mildew',
    scientificAgent: 'Erysiphales spp.',
    pathogenClass: 'Fungal / Oomycete',
    targetBboxLabel: 'Disease lesion',
    visualDiagnosticCues: [
      'White talcum-like powdery patches on upper leaf blades and petioles',
      'Mild leaf curling or premature yellowing beneath dense fungal colonies',
    ],
    rootAndSoilTriggers: [
      'High night humidity + dry stagnant indoor airflow + crowded shade',
    ],
    highRiskSpeciesIds: ['peacock-plant', 'monstera', 'golden-pothos'],
    bestSolutionPractices: [
      'Isolate and gently wipe visible spores off leaves with a damp disposable cloth (discard cloth immediately).',
      'Increase gentle cross-ventilation and bright indirect light.',
      'Apply potassium bicarbonate or diluted horticultural neem/sulfur spray per label, testing one leaf first.',
    ],
    soilAndLayerRemediation:
      'Keep watering steady at the soil line without wetting foliage; avoid excess high-nitrogen fertilizer which creates soft susceptible leaves.',
    careEngineOverride: 'Keep root watering normal at soil line; block misting.',
    waterActionModifier: 'normal',
  },
  {
    id: 'spider-mites',
    name: 'Two-Spotted Spider Mites',
    scientificAgent: 'Tetranychus urticae',
    pathogenClass: 'Arthropod Pest',
    targetBboxLabel: 'Pest area',
    visualDiagnosticCues: [
      'Fine pale yellow stippling (pinprick dots) across upper leaf surfaces',
      'Microscopic silken webbing in leaf axils, petioles, and undersides',
      'Dusty bronze cast on Calathea, Areca Palm, and Fiddle-Leaf Fig leaves',
    ],
    rootAndSoilTriggers: [
      'Hot, overly dry indoor heating air (<35% RH) + drought-stressed plants',
    ],
    highRiskSpeciesIds: ['peacock-plant', 'areca-palm', 'fiddle-leaf-fig', 'monstera', 'spider-plant'],
    bestSolutionPractices: [
      'Quarantine plant and rinse leaf undersides thoroughly with a lukewarm shower stream (shielding soil so it does not flood).',
      'Treat all leaf surfaces and undersides with insecticidal potassium-salts soap or horticultural oil every 5 days for 3 cycles to break egg-to-adult lifecycle.',
      'Raise ambient room humidity to 50–60% and eliminate drought stress.',
    ],
    soilAndLayerRemediation:
      'Shield pot surface during foliar rinses so excess water does not waterlog the substrate; verify soil drains freely through stone + carbon base.',
    careEngineOverride: 'Maintain timely hydration (drought accelerates mite reproduction) + trigger Pest inspection flag.',
    waterActionModifier: 'normal',
  },
  {
    id: 'mealybugs-scale',
    name: 'Mealybugs & Soft Scale',
    scientificAgent: 'Pseudococcidae / Coccidae',
    pathogenClass: 'Arthropod Pest',
    targetBboxLabel: 'Pest area',
    visualDiagnosticCues: [
      'White cottony waxy clusters tucked into leaf nodes, stem crevices, and underside midribs',
      'Flat brown/tan shell bumps (scale) plus sticky clear honeydew residue or black sooty mold',
    ],
    rootAndSoilTriggers: [
      'Over-fertilized soft foliage or root-zone stress weakening plant defenses',
      'Root mealybugs hiding in dry crevices of compacted soil',
    ],
    highRiskSpeciesIds: ['golden-pothos', 'snake-plant', 'aloe-vera', 'fiddle-leaf-fig', 'monstera'],
    bestSolutionPractices: [
      'Quarantine immediately and dab visible cottony clusters directly with a cotton swab dipped in 70% isopropyl alcohol.',
      'Follow with thorough insecticidal soap or horticultural oil coverage into stem crevices weekly for 3–4 weeks.',
      'Inspect upper root collar for root mealybugs if infestation recurs.',
    ],
    soilAndLayerRemediation:
      'If root mealybugs are found, wash roots bare, sanitize pot, and repot with fresh aerated soil over rinsed stone + activated carbon layers.',
    careEngineOverride: 'Pause liquid fertilizers during treatment; inspect stem crevices before watering.',
    waterActionModifier: 'normal',
  },
  {
    id: 'fungus-gnats',
    name: 'Fungus Gnat Infestation',
    scientificAgent: 'Bradysia spp. (larvae feed on root hairs & fungi)',
    pathogenClass: 'Arthropod Pest',
    targetBboxLabel: 'Pot / Soil',
    visualDiagnosticCues: [
      'Tiny dark mosquito-like flies skimming across damp potting soil surface',
      'Translucent larvae with black head capsules in top 2–3 cm of wet organic peat',
    ],
    rootAndSoilTriggers: [
      'Persistently damp organic top layer + slow drainage + decaying surface debris',
    ],
    highRiskSpeciesIds: ['golden-pothos', 'spider-plant', 'monstera', 'peacock-plant'],
    bestSolutionPractices: [
      'Allow top 3–5 cm of soil to dry thoroughly between waterings (breaks larval survival).',
      'Drench soil with Bacillus thuringiensis israelensis (BTI / mosquito-bit tea) for 3 consecutive waterings to target larvae selectively.',
      'Place yellow sticky cards at soil level to trap egg-laying adults.',
    ],
    soilAndLayerRemediation:
      'Switch to bottom watering temporarily, remove decaying leaf litter, add a 1 cm dry coarse pumice top-dress, and ensure stone + activated carbon base layers keep the lower mix sweet and non-anaerobic.',
    careEngineOverride: 'Extend dry-down interval slightly and prefer bottom-watering capillary draw until top 3 cm stays dry.',
    waterActionModifier: 'reduce',
  },
  {
    id: 'fluoride-salt-burn',
    name: 'Fluoride & Soluble Salt Burn',
    scientificAgent: 'Abiotic halide / excess EC accumulation',
    pathogenClass: 'Abiotic Mineral',
    targetBboxLabel: 'Leaf symptom',
    visualDiagnosticCues: [
      'Crisp, dry tan-brown necrotic tips and leaf margins bordered by a narrow yellow band',
      'White crusty mineral ring on pot rim or upper soil surface',
    ],
    rootAndSoilTriggers: [
      'Hard tap water containing fluoride/chlorine or frequent shallow watering without runoff flushing',
      'Lack of activated charcoal filtration/adsorption in enclosed pots',
    ],
    highRiskSpeciesIds: ['peacock-plant', 'spider-plant', 'areca-palm'],
    bestSolutionPractices: [
      'Switch permanently to filtered, rainwater, or distilled water.',
      'Perform a slow leach-flush with low-mineral water equal to 2x pot volume to wash accumulated salts out the drainage hole.',
      'Trim dead brown tips cleanly along the natural leaf angle without cutting into green tissue.',
    ],
    soilAndLayerRemediation:
      'Include 8–10% rinsed granular horticultural charcoal in the mix AND a 5–8% charcoal barrier layer above the bottom stone layer to adsorb trace salts and allow clean flushing.',
    careEngineOverride: 'Recommend gentle filtered-water salt flush when substrate is ready for watering; pause fertilizer 4 weeks.',
    waterActionModifier: 'flush',
  },
  {
    id: 'chlorosis-nutrient',
    name: 'Interveinal Chlorosis (Nutrient Lockout)',
    scientificAgent: 'Abiotic Fe / Mg / N deficiency or pH lockout',
    pathogenClass: 'Abiotic Mineral',
    targetBboxLabel: 'Leaf symptom',
    visualDiagnosticCues: [
      'Yellowing leaf tissue between dark green veins (iron/magnesium deficiency) or uniform pale older leaves (nitrogen)',
      'Stunted new leaves with weak thin petioles',
    ],
    rootAndSoilTriggers: [
      'Exhausted multi-year soil, pH drift above 7.2, or compacted anaerobic roots unable to absorb dissolved ions',
    ],
    highRiskSpeciesIds: ['areca-palm', 'golden-pothos', 'monstera', 'fiddle-leaf-fig'],
    bestSolutionPractices: [
      'Verify substrate drainage and root health first — suffocated roots cannot absorb fertilizer even when present.',
      'Flush excess salts, then feed at half-strength with a balanced chelated micronutrient indoor plant fertilizer (with Fe + Mg).',
      'Refresh top soil or repot in spring if substrate is >2 years old and compacted.',
    ],
    soilAndLayerRemediation:
      'Restore target pH (6.0–6.8) using fresh buffered coco/bark/pumice mix with 5–10% worm castings above a stone + activated charcoal breathing base.',
    careEngineOverride: 'Keep hydration steady; avoid fertilizing dry wilted roots (always hydrate first).',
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
 * Scientifically reasoned pot-stratigraphy analyzer modeling:
 * - Stone drainage layer proportion & perched water table physics
 * - Activated carbon (horticultural charcoal) layer depth & root-zone breathing buffer
 * - Species-matched growing mix porosity & drainage hole requirement
 */
export function evaluateSubstrateStratigraphy(
  input: SubstrateEvaluationInput
): SubstrateEvaluationResult {
  const sp = getSpeciesById(input.speciesId);
  const profile = getBotanicalProfile(input.speciesId);
  const potH = Math.max(8, Math.min(60, input.potHeightCm));
  const stoneCm = Math.max(0, Math.min(potH * 0.45, input.stoneLayerCm));
  const carbonCm = Math.max(0, Math.min(potH * 0.25, input.carbonLayerCm));

  const stoneLayerPct = Math.round((stoneCm / potH) * 100);
  const carbonLayerPct = Math.round((carbonCm / potH) * 100);
  const activeSoilPct = Math.max(20, 100 - stoneLayerPct - carbonLayerPct);

  let aerationScore = 62;
  const findings: string[] = [];
  const recommendations: string[] = [];
  let effectiveDryThresholdDeltaPct = 0;

  // 1. Drainage hole physics
  if (input.hasDrainageHole) {
    aerationScore += 14;
    findings.push('Open bottom drainage hole allows gravitational water to exit instead of stagnating.');
  } else {
    aerationScore -= 24;
    findings.push(
      'No drainage hole detected — perched water accumulates permanently at the pot base, increasing anaerobic root rot risk.'
    );
    recommendations.push(
      'Use an inner nursery pot with drainage holes inside a decorative cachepot, or reduce single watering volumes by 35% and rely on the stone + charcoal sump carefully.'
    );
    effectiveDryThresholdDeltaPct -= 4;
  }

  // 2. Stone layer breathing & perched water table reasoning
  if (stoneLayerPct === 0) {
    aerationScore -= 8;
    findings.push('No bottom stone/LECA layer — pot bottom can compact and restrict upward air exchange.');
    recommendations.push(
      `Add a ${profile.substratePractice.stoneBaseLayer.depthPercent[0]}–${profile.substratePractice.stoneBaseLayer.depthPercent[1]}% washed stone/pumice layer (${profile.substratePractice.stoneBaseLayer.particleSizeMm}) at the pot base.`
    );
  } else if (stoneLayerPct >= 8 && stoneLayerPct <= 16) {
    aerationScore += 10;
    findings.push(
      `Stone breathing base (${stoneLayerPct}% of pot height) sits in the optimal 8–16% band, creating an air-exchange plenum without crowding active roots.`
    );
  } else if (stoneLayerPct > 22) {
    aerationScore -= 10;
    findings.push(
      `Stone layer is overly thick (${stoneLayerPct}%), elevating the perched water table closer to ${sp.commonName}’s ${profile.rootArchitecture.primaryUptakeDepthPct[0]}–${profile.rootArchitecture.primaryUptakeDepthPct[1]}% root absorption band.`
    );
    recommendations.push(
      'Reduce the bottom stone layer to 10–15% of pot height so active roots have deep oxygenated soil above the capillary fringe.'
    );
  } else {
    aerationScore += 5;
    findings.push(`Stone layer (${stoneLayerPct}%) provides baseline sub-root separation.`);
  }

  // 3. Activated Carbon (Charcoal / Coals) layer reasoning
  if (carbonLayerPct === 0) {
    aerationScore -= 7;
    findings.push(
      'Missing activated carbon (horticultural charcoal) barrier layer — fine soil particles can silt into the stone base and anaerobic leachates are unbuffered.'
    );
    recommendations.push(
      `Add a ${profile.substratePractice.activatedCarbonLayer.depthPercent[0]}–${profile.substratePractice.activatedCarbonLayer.depthPercent[1]}% granular horticultural charcoal layer (${profile.substratePractice.activatedCarbonLayer.particleSizeMm}) directly above the stones to adsorb toxins, sweeten moisture, and protect stone air cavities.`
    );
  } else if (carbonLayerPct >= 4 && carbonLayerPct <= 10) {
    aerationScore += 12;
    findings.push(
      `Activated carbon / charcoal layer (${carbonLayerPct}%) acts as a physical silt baffle and porous O₂/toxin buffer directly beneath the growing medium.`
    );
    effectiveDryThresholdDeltaPct += 1;
  } else {
    aerationScore += 5;
    findings.push(
      `Charcoal layer (${carbonLayerPct}%) is generous; verify it is rinsed granular horticultural charcoal (not briquettes with chemical lighter additives).`
    );
  }

  // 4. Soil mix alignment with species biology
  const idealMix =
    profile.substratePractice.drainageClass === 'Gritty mineral-fast'
      ? 'gritty-succulent'
      : profile.substratePractice.drainageClass === 'Fast-draining chunky'
        ? 'chunky-aroid'
        : 'moisture-aerated';

  if (input.soilMixType === idealMix) {
    aerationScore += 12;
    findings.push(`Primary soil mix matches ${sp.commonName}’s native ${profile.substratePractice.drainageClass.toLowerCase()} porosity target.`);
  } else if (input.soilMixType === 'standard-peat') {
    aerationScore -= 14;
    findings.push(
      `Dense standard peat holds excessive capillary water for ${sp.commonName} (target AFP ${profile.waterAbsorptionAndPlacement.targetAirFilledPorosityPct[0]}–${profile.waterAbsorptionAndPlacement.targetAirFilledPorosityPct[1]}%).`
    );
    recommendations.push(`Amend with ${profile.substratePractice.mixName}: add coarse pumice/bark and 8–10% horticultural charcoal.`);
    effectiveDryThresholdDeltaPct -= 3;
  } else if (idealMix === 'gritty-succulent' && input.soilMixType === 'moisture-aerated') {
    aerationScore -= 18;
    findings.push(
      `High-retention mix creates severe rhizome/root rot risk for xerophytic ${sp.commonName}.`
    );
    recommendations.push('Switch immediately to a 50% mineral pumice/lava grit succulent mix.');
    effectiveDryThresholdDeltaPct -= 5;
  } else {
    aerationScore += 2;
    findings.push(`Soil mix is workable, though ${profile.substratePractice.mixName} provides tighter porosity alignment.`);
  }

  // 5. Compaction
  if (input.compactionLevel === 'compacted') {
    aerationScore -= 16;
    findings.push('Compacted substrate collapses macro-pores, starving absorbing root hairs of oxygen.');
    recommendations.push('Gently aerate upper root zone or repot with non-compacting pumice and aged pine bark.');
  } else if (input.compactionLevel === 'loose') {
    aerationScore += 4;
  }

  aerationScore = Math.max(5, Math.min(100, Math.round(aerationScore)));

  const perchedWaterRisk: SubstrateEvaluationResult['perchedWaterRisk'] =
    !input.hasDrainageHole || stoneLayerPct > 24 || (input.soilMixType === 'standard-peat' && stoneLayerPct === 0)
      ? 'High'
      : aerationScore < 65
        ? 'Moderate'
        : 'Low';

  const breathingRating: SubstrateEvaluationResult['breathingRating'] =
    aerationScore >= 78 && perchedWaterRisk === 'Low'
      ? 'Optimal'
      : aerationScore >= 55
        ? 'Acceptable'
        : 'Hypoxia Risk';

  if (recommendations.length === 0) {
    recommendations.push(
      `Stratigraphy is well-tuned for ${sp.commonName}. Follow ${profile.waterAbsorptionAndPlacement.optimalPlacement.toLowerCase()}.`
    );
  }

  return {
    speciesId: sp.id,
    speciesName: sp.commonName,
    aerationScore,
    breathingRating,
    stoneLayerPct,
    carbonLayerPct,
    activeSoilPct,
    perchedWaterRisk,
    effectiveDryThresholdDeltaPct,
    findings,
    recommendations,
  };
}

/**
 * Matches observed visual symptoms + substrate/watering clues to ranked differential diagnoses
 * for Disease Detection model validation and care override guidance.
 */
export function diagnosePlantDisease(params: {
  speciesId?: string;
  symptoms: string[];
  moisturePct?: number;
  hasStandingWater?: boolean;
}): Array<{ disease: DiseaseProfile; matchScore: number; matchedReasons: string[] }> {
  const normalizedSymptoms = params.symptoms.map((s) => s.toLowerCase().trim()).filter(Boolean);

  return DISEASE_LIBRARY.map((disease) => {
    let score = 0;
    const matchedReasons: string[] = [];

    if (params.speciesId && disease.highRiskSpeciesIds.includes(params.speciesId)) {
      score += 18;
      matchedReasons.push(`Known high-risk pathology for ${getSpeciesById(params.speciesId).commonName}`);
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
        matchedReasons.push(`Matches observed cue "${sym}"`);
      }
    }

    if (params.hasStandingWater && disease.id === 'root-rot-pythium') {
      score += 35;
      matchedReasons.push('Standing water strongly elevates Pythium/Phytophthora root rot probability');
    }
    if (
      typeof params.moisturePct === 'number' &&
      params.moisturePct >= 65 &&
      (disease.id === 'root-rot-pythium' || disease.id === 'fungus-gnats' || disease.id === 'edema-mesophyll')
    ) {
      score += 15;
      matchedReasons.push(`Elevated soil moisture (${params.moisturePct}%) aligns with trigger profile`);
    }
    if (
      typeof params.moisturePct === 'number' &&
      params.moisturePct <= 25 &&
      disease.id === 'spider-mites'
    ) {
      score += 14;
      matchedReasons.push(`Dry rhizosphere (${params.moisturePct}%) favors spider mite flare-ups`);
    }

    return {
      disease,
      matchScore: Math.min(99, score),
      matchedReasons,
    };
  })
    .filter((entry) => entry.matchScore > 0)
    .sort((a, b) => b.matchScore - a.matchScore);
}

/**
 * Hybrid Multimodal Decision Engine:
 * Fuses Vision model outputs (species + disease detection) + Tabular plant sensor parameters
 * + Pot Substrate Stratigraphy (stone layer, activated carbon layer, drainage) into a unified,
 * traceable care & remediation plan.
 */
export function runHybridMultimodalDecision(
  input: HybridMultimodalInput
): HybridMultimodalResult {
  const version: RuleVersion = input.ruleVersion ?? 'Baseline';
  const tabularDecision = evaluateCare(
    { ...input.sensorInput, speciesId: input.speciesId },
    version,
    'Local simulation'
  );

  const botany = getBotanicalProfile(input.speciesId);
  const disease = getDiseaseById(input.detectedDiseaseId);
  const predictedSpName = input.visionPredictedSpeciesId
    ? getSpeciesById(input.visionPredictedSpeciesId).commonName
    : 'None supplied';
  const speciesAgreed = input.visionPredictedSpeciesId
    ? input.visionPredictedSpeciesId === input.speciesId
    : null;

  // Substrate breathing modifier
  const parsedPot = Number(input.sensorInput.pot);
  const potHeightCm = !Number.isNaN(parsedPot) && parsedPot >= 8 ? parsedPot : 18;
  const subEval = evaluateSubstrateStratigraphy({
    speciesId: input.speciesId,
    potHeightCm,
    hasDrainageHole: input.substrate.hasDrainageHole,
    stoneLayerCm: input.substrate.hasStoneLayer ? 2.2 : 0,
    carbonLayerCm: input.substrate.hasCarbonLayer ? 1.2 : 0,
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
  const fusionRationale: string[] = [];
  const treatmentSteps: string[] = [];

  if (speciesAgreed === false) {
    overrideApplied = true;
    waterMl = null;
    urgency = urgency === 'Emergency' ? 'Emergency' : 'Check';
    fusionRationale.push(
      `Vision-Profile conflict: Vision predicted ${predictedSpName} (${input.visionConfidencePct ?? '?'}%) while plant profile is ${getSpeciesById(input.speciesId).commonName}. Water volume held pending species confirmation.`
    );
  } else if (speciesAgreed === true) {
    fusionRationale.push(
      `Vision agrees with plant profile (${predictedSpName}, ${input.visionConfidencePct ?? '—'}% confidence).`
    );
  }

  if (disease) {
    treatmentSteps.push(...disease.bestSolutionPractices);
    if (disease.waterActionModifier === 'hold') {
      overrideApplied = true;
      action = `Hold water — treat ${disease.name}`;
      urgency = 'Emergency';
      waterMl = null;
      fusionRationale.push(
        `Vision disease override (${disease.name}): ${disease.careEngineOverride}`
      );
    } else if (disease.waterActionModifier === 'reduce' && waterMl !== null) {
      overrideApplied = true;
      waterMl = Math.max(30, Math.round((waterMl * 0.75) / 10) * 10);
      if (urgency === 'Routine') urgency = 'Check';
      fusionRationale.push(
        `Vision disease adjustment (${disease.name}): reduced water volume by 25% to ${waterMl} mL; ${disease.careEngineOverride}`
      );
    } else if (disease.waterActionModifier === 'flush') {
      overrideApplied = true;
      if (urgency === 'Routine') urgency = 'Check';
      fusionRationale.push(
        `Vision mineral-burn detection (${disease.name}): ${disease.careEngineOverride}`
      );
    } else {
      fusionRationale.push(
        `Vision detected ${disease.name}: keep root hydration stable while applying targeted treatment.`
      );
    }
  }

  if (aerationModifier === 'hypoxia-risk' && waterMl !== null) {
    overrideApplied = true;
    waterMl = Math.max(30, Math.round((waterMl * 0.7) / 10) * 10);
    fusionRationale.push(
      `Substrate hypoxia safety throttle (aeration score ${subEval.aerationScore}/100, perched water risk ${subEval.perchedWaterRisk}): reduced dose to ${waterMl} mL until stone + activated charcoal drainage layers are added.`
    );
  } else if (aerationModifier === 'improved') {
    fusionRationale.push(
      `Substrate stratigraphy optimal (${subEval.aerationScore}/100): stone drainage + activated carbon (charcoal) breathing layers support full calculated volume.`
    );
  }

  return {
    tabularDecision,
    visionSummary: {
      predictedSpeciesName: predictedSpName,
      confidencePct: input.visionConfidencePct,
      speciesAgreedWithProfile: speciesAgreed,
      diseaseProfile: disease,
    },
    substrateImpact: {
      aerationModifier,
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
