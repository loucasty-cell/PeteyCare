import {
  ALL_SPECIES_WITH_UNKNOWN,
  CARE_RULES,
  compareRuleVersions,
  evaluateCare,
  getSpeciesById,
  SPECIES_REGISTRY,
  UNKNOWN_SPECIES_ID,
} from '../engine/careEngine';
import {
  DISEASE_LIBRARY,
  diagnosePlantDisease,
  evaluateSubstrateStratigraphy,
  getBotanicalProfile,
  runHybridMultimodalDecision,
  SPECIES_BOTANICAL_PROFILES,
} from '../engine/botanicalScience';
import {
  applyStratifiedSplit,
  buildCocoExport,
  buildHybridMultimodalJsonlExport,
  buildLabelStudioExport,
  buildYoloCsvExport,
  computeDatasetAnalytics,
  generateFixtureDatasetBatch,
} from '../store/datasetDb';
import {
  AnnotationTask,
  DatasetSplit,
  DiseaseSeverity,
  TaskStatus,
} from '../types/annotation';
import { CareInput, RuleVersion } from '../types/lab';

export interface McpJsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface McpJsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpResourceDefinition {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

export interface McpPromptDefinition {
  name: string;
  description: string;
  arguments: Array<{ name: string; description: string; required: boolean }>;
}

export interface McpLabStateStore {
  tasks: AnnotationTask[];
  updatedAt: string;
  fixtureSeedCounter: number;
}

export const MCP_PROTOCOL_VERSION = '2024-11-05';
export const MCP_SERVER_INFO = {
  name: 'petey-plant-care-lab-mcp',
  version: '2.0.0',
};

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'evaluate_care_decision',
    description:
      'Run the exact 31-rule Petey Plant deterministic care engine (baseline or candidate) for a plant profile and current readings.',
    inputSchema: {
      type: 'object',
      properties: {
        speciesId: { type: 'string', description: 'Canonical species ID (e.g. monstera, snake-plant, unknown)' },
        moisture: { type: 'number', minimum: 0, maximum: 100 },
        temp: { type: 'number', minimum: -5, maximum: 50 },
        humidity: { type: 'number', minimum: 0, maximum: 100 },
        potSize: { type: 'string', enum: ['small', 'medium', 'large'] },
        light: { type: 'string', enum: ['low', 'medium', 'bright'] },
        leafState: { type: 'string', enum: ['healthy', 'droopy', 'yellow', 'brown', 'spots', 'pale', 'curling'] },
        hoursSinceWatered: { type: 'number', minimum: 0, maximum: 720 },
        standingWater: { type: 'boolean' },
        yellowLeaves: { type: 'boolean' },
        wilting: { type: 'boolean' },
        pests: { type: 'boolean' },
        leafSpots: { type: 'boolean' },
        ruleVersion: { type: 'string', enum: ['baseline', 'candidate'] },
      },
      required: ['speciesId', 'moisture'],
    },
  },
  {
    name: 'compare_rule_versions',
    description: 'Compare Baseline vs. Candidate watering rule outputs on identical input parameters.',
    inputSchema: {
      type: 'object',
      properties: {
        speciesId: { type: 'string' },
        moisture: { type: 'number' },
        temp: { type: 'number' },
        humidity: { type: 'number' },
        potSize: { type: 'string', enum: ['small', 'medium', 'large'] },
        light: { type: 'string', enum: ['low', 'medium', 'bright'] },
        leafState: { type: 'string' },
        hoursSinceWatered: { type: 'number' },
      },
      required: ['speciesId', 'moisture'],
    },
  },
  {
    name: 'get_species_botanical_profile',
    description:
      'Retrieve root structure architecture, water absorption depth zones, watering placement techniques, soil recipe, bottom stone layer, and activated carbon (coals) breathing layer specs for a species or all species.',
    inputSchema: {
      type: 'object',
      properties: {
        speciesId: {
          type: 'string',
          description: 'Optional canonical species ID; omit or pass "all" to return all profiles.',
        },
      },
    },
  },
  {
    name: 'evaluate_substrate_stratigraphy',
    description:
      'Analyze pot soil mix, bottom mineral stone layer depth, activated charcoal (carbon) layer depth, drainage hole presence, and perched water table root-breathing risk.',
    inputSchema: {
      type: 'object',
      properties: {
        speciesId: { type: 'string' },
        potHeightCm: { type: 'number', minimum: 8, maximum: 60 },
        hasDrainageHole: { type: 'boolean' },
        stoneLayerCm: { type: 'number', minimum: 0, maximum: 25 },
        carbonLayerCm: { type: 'number', minimum: 0, maximum: 15 },
        soilMixType: {
          type: 'string',
          enum: ['chunky-aroid', 'gritty-succulent', 'moisture-aerated', 'standard-peat'],
        },
        compactionLevel: { type: 'string', enum: ['loose', 'moderate', 'compacted'] },
      },
      required: ['speciesId', 'potHeightCm', 'hasDrainageHole', 'stoneLayerCm', 'carbonLayerCm', 'soilMixType'],
    },
  },
  {
    name: 'diagnose_plant_disease',
    description:
      'Run differential diagnosis against the indoor plant pathology library and return visual training cues, best solution practices, soil/stone/carbon remediation, and care engine overrides.',
    inputSchema: {
      type: 'object',
      properties: {
        speciesId: { type: 'string' },
        symptoms: {
          type: 'array',
          items: { type: 'string' },
          description: 'Observed symptoms such as yellow halo, mushy roots, webbing, brown tips, white powder',
        },
        moisturePct: { type: 'number', minimum: 0, maximum: 100 },
        hasStandingWater: { type: 'boolean' },
      },
      required: ['symptoms'],
    },
  },
  {
    name: 'run_hybrid_multimodal_evaluation',
    description:
      'Fuse Vision model outputs (species + disease detection) with Tabular plant telemetry and Substrate stratigraphy (stone + activated carbon layers) into a unified Petey hybrid care & treatment decision.',
    inputSchema: {
      type: 'object',
      properties: {
        speciesId: { type: 'string' },
        visionPredictedSpeciesId: { type: 'string' },
        visionConfidencePct: { type: 'number', minimum: 0, maximum: 100 },
        detectedDiseaseId: { type: 'string' },
        moisture: { type: 'number', minimum: 0, maximum: 100 },
        temp: { type: 'number' },
        humidity: { type: 'number' },
        potSize: { type: 'string', enum: ['small', 'medium', 'large'] },
        light: { type: 'string', enum: ['low', 'medium', 'bright'] },
        hasStoneLayer: { type: 'boolean' },
        hasCarbonLayer: { type: 'boolean' },
        hasDrainageHole: { type: 'boolean' },
        soilMixType: {
          type: 'string',
          enum: ['chunky-aroid', 'gritty-succulent', 'moisture-aerated', 'standard-peat'],
        },
        ruleVersion: { type: 'string', enum: ['baseline', 'candidate'] },
      },
      required: ['speciesId', 'moisture'],
    },
  },
  {
    name: 'list_status_rules',
    description: 'List the 31 deterministic Petey care rules with trigger rationales and suggested care adjustments.',
    inputSchema: {
      type: 'object',
      properties: {
        urgency: { type: 'string', enum: ['all', 'Emergency', 'Today', 'Check', 'Hold', 'Routine'] },
        search: { type: 'string' },
      },
    },
  },
  {
    name: 'list_annotation_tasks',
    description:
      'Query the Label Studio annotation dataset with active-learning sorting, status/split/species/disease filters, and pagination.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['all', 'unlabeled', 'labeled', 'review', 'rejected', 'skipped'] },
        split: { type: 'string', enum: ['all', 'train', 'val', 'test', 'unassigned'] },
        speciesId: { type: 'string' },
        diseaseId: { type: 'string' },
        disagreementOnly: { type: 'boolean' },
        lowConfidenceOnly: { type: 'boolean' },
        sortBy: {
          type: 'string',
          enum: ['default', 'lowest-confidence', 'margin-uncertainty', 'unlabeled-first', 'disagreements-first'],
        },
        limit: { type: 'number', minimum: 1, maximum: 200 },
        offset: { type: 'number', minimum: 0 },
      },
    },
  },
  {
    name: 'upsert_annotation_task',
    description:
      'Create or update an annotation task (species ground truth, disease label, severity, symptom tags, ROI boxes, substrate stone/carbon flags, and sensor snapshot).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        sampleId: { type: 'string' },
        groundTruthSpeciesId: { type: 'string' },
        diseaseLabel: { type: 'string' },
        diseaseSeverity: { type: 'string', enum: ['none', 'mild', 'moderate', 'severe'] },
        status: { type: 'string', enum: ['unlabeled', 'labeled', 'review', 'rejected', 'skipped'] },
        split: { type: 'string', enum: ['unassigned', 'train', 'val', 'test'] },
        captureContext: { type: 'string' },
        annotatorNote: { type: 'string' },
        hasStoneLayer: { type: 'boolean' },
        hasCarbonLayer: { type: 'boolean' },
        hasDrainageHole: { type: 'boolean' },
        soilMixType: {
          type: 'string',
          enum: ['chunky-aroid', 'gritty-succulent', 'moisture-aerated', 'standard-peat'],
        },
      },
      required: ['sampleId'],
    },
  },
  {
    name: 'bulk_update_tasks',
    description: 'Batch-update split, status, or approve model pre-annotations across a list of task IDs.',
    inputSchema: {
      type: 'object',
      properties: {
        taskIds: { type: 'array', items: { type: 'string' } },
        approvePredictions: { type: 'boolean' },
        split: { type: 'string', enum: ['unassigned', 'train', 'val', 'test'] },
        status: { type: 'string', enum: ['unlabeled', 'labeled', 'review', 'rejected', 'skipped'] },
      },
      required: ['taskIds'],
    },
  },
  {
    name: 'generate_fixture_batch',
    description:
      'Append a clearly labeled synthetic multimodal fixture batch (vision + disease + stone/carbon soil + sensor telemetry) for big-data benchmarking.',
    inputSchema: {
      type: 'object',
      properties: {
        count: { type: 'number', minimum: 10, maximum: 5000 },
      },
      required: ['count'],
    },
  },
  {
    name: 'apply_stratified_split',
    description: 'Run deterministic anti-leakage stratified Train/Val/Test split across all labeled tasks.',
    inputSchema: {
      type: 'object',
      properties: {
        trainRatio: { type: 'number', minimum: 0.5, maximum: 0.9 },
        valRatio: { type: 'number', minimum: 0.05, maximum: 0.3 },
      },
    },
  },
  {
    name: 'get_dataset_analytics',
    description:
      'Compute real-time dataset analytics: volume, class balance, per-class Precision/Recall/F1, confusion matrix, disease distribution, confidence calibration, and cross-split leakage check.',
    inputSchema: {
      type: 'object',
      properties: {
        gateThreshold: { type: 'number', minimum: 50, maximum: 95 },
      },
    },
  },
  {
    name: 'export_training_dataset',
    description:
      'Generate a training export payload in label-studio-json, coco-json, yolo-csv, or hybrid-multimodal-jsonl format (bounded preview or full count).',
    inputSchema: {
      type: 'object',
      properties: {
        format: {
          type: 'string',
          enum: ['label-studio-json', 'coco-json', 'yolo-csv', 'hybrid-multimodal-jsonl'],
        },
        maxRows: { type: 'number', minimum: 1, maximum: 2500 },
      },
      required: ['format'],
    },
  },
];

export const MCP_RESOURCES: McpResourceDefinition[] = [
  {
    uri: 'petey://species/registry',
    name: 'Canonical Species Registry',
    description: 'All 8 canonical Petey Plant species + conservative unknown fallback profile.',
    mimeType: 'application/json',
  },
  {
    uri: 'petey://rules/catalog',
    name: '31-Rule Deterministic Care Catalog',
    description: 'Complete 31-rule priority cascade with trigger rationales and suggested care adjustments.',
    mimeType: 'application/json',
  },
  {
    uri: 'petey://botany/root-and-soil-profiles',
    name: 'Root Architecture, Watering Placement & Stone/Carbon Stratigraphy Profiles',
    description: 'Species-level root zone biology, optimal water placement, soil mix recipes, bottom stone layers, and activated charcoal layers.',
    mimeType: 'application/json',
  },
  {
    uri: 'petey://pathology/disease-library',
    name: 'Indoor Plant Disease & Disorder Training Library',
    description: '10 indoor plant pathologies with vision labeling cues, root/soil triggers, and best solution practices.',
    mimeType: 'application/json',
  },
  {
    uri: 'petey://dataset/summary',
    name: 'Live Label Studio Dataset Analytics Summary',
    description: 'Real-time KPIs, class balance, per-class precision/recall/F1, confusion matrix, and split leakage checks.',
    mimeType: 'application/json',
  },
  {
    uri: 'petey://dataset/tasks',
    name: 'Label Studio Tasks Preview (first 100)',
    description: 'Current annotation queue records synced between browser UI and MCP server.',
    mimeType: 'application/json',
  },
];

export const MCP_PROMPTS: McpPromptDefinition[] = [
  {
    name: 'diagnose_and_water_plan',
    description: 'Create an end-to-end bioscience care, disease triage, and watering placement plan for a plant.',
    arguments: [
      { name: 'speciesId', description: 'Canonical species ID (e.g. monstera, snake-plant)', required: true },
      { name: 'symptoms', description: 'Comma-separated observed symptoms', required: false },
    ],
  },
  {
    name: 'design_potting_stratigraphy',
    description: 'Design a layered pot recipe including bottom stone layer, activated charcoal/carbon layer, and species soil mix.',
    arguments: [
      { name: 'speciesId', description: 'Canonical species ID', required: true },
      { name: 'potHeightCm', description: 'Interior pot height in cm', required: false },
    ],
  },
  {
    name: 'audit_dataset_for_finetuning',
    description: 'Audit the Label Studio dataset for class imbalance, confusion bottlenecks, leakage, and hybrid model readiness.',
    arguments: [],
  },
];

function buildCareInputFromArgs(args: Record<string, unknown>): CareInput {
  const speciesId =
    typeof args.speciesId === 'string' && args.speciesId.trim()
      ? args.speciesId.trim()
      : UNKNOWN_SPECIES_ID;
  const rawMoisture =
    typeof args.moisture === 'number'
      ? args.moisture
      : typeof args.moisturePct === 'number'
        ? args.moisturePct
        : undefined;
  const moistureNum =
    typeof rawMoisture === 'number' && !Number.isNaN(rawMoisture)
      ? Math.min(100, Math.max(0, rawMoisture))
      : 35;
  const rawTemp =
    typeof args.temp === 'number'
      ? args.temp
      : typeof args.tempC === 'number'
        ? args.tempC
        : undefined;
  const tempNum =
    typeof rawTemp === 'number' && !Number.isNaN(rawTemp)
      ? Math.min(50, Math.max(-5, rawTemp))
      : 22;
  const rawHumidity =
    typeof args.humidity === 'number'
      ? args.humidity
      : typeof args.humidityPct === 'number'
        ? args.humidityPct
        : undefined;
  const humidityNum =
    typeof rawHumidity === 'number' && !Number.isNaN(rawHumidity)
      ? Math.min(100, Math.max(0, rawHumidity))
      : 48;

  // CareInput.pot is in Liters (e.g. small ~1.2L, medium ~2.8L, large ~5.5L)
  let potLiters = 2.8;
  const rawPotLiters =
    typeof args.potLiters === 'number'
      ? args.potLiters
      : typeof args.pot === 'number'
        ? args.pot
        : undefined;
  if (typeof rawPotLiters === 'number' && !Number.isNaN(rawPotLiters)) {
    potLiters = Math.min(40, Math.max(0.2, +rawPotLiters.toFixed(2)));
  } else if (typeof args.potCm === 'number' && !Number.isNaN(args.potCm)) {
    const clampedCm = Math.min(60, Math.max(6, args.potCm));
    potLiters = Math.min(35, Math.max(0.3, +(Math.pow(clampedCm / 12, 3) * 1.1).toFixed(1)));
  } else if (args.potSize === 'small') {
    potLiters = 1.2;
  } else if (args.potSize === 'large') {
    potLiters = 5.5;
  }

  const light: CareInput['light'] =
    args.light === 'low' || args.light === 'direct' || args.light === 'bright'
      ? args.light
      : 'bright';
  const mix: CareInput['mix'] =
    args.soilMixType === 'standard-peat' || args.mix === 'dense'
      ? 'dense'
      : args.soilMixType === 'chunky-aroid' ||
          args.soilMixType === 'gritty-succulent' ||
          args.mix === 'airy'
        ? 'airy'
        : 'standard';
  const drain: CareInput['drain'] = args.hasDrainageHole === false || args.drain === 'no' ? 'no' : 'yes';
  const soil: CareInput['soil'] =
    moistureNum <= 25 ? 'dry' : moistureNum >= 70 ? 'wet' : 'damp';

  let symptom: CareInput['symptom'] = 'none';
  if (args.standingWater) symptom = 'standing';
  else if (args.rot) symptom = 'rot';
  else if (args.wilting) symptom = 'wilt';
  else if (args.yellowLeaves) symptom = 'yellow';
  else if (args.pests) symptom = 'pests';
  else if (args.leafSpots) symptom = 'tips';

  const hoursSinceWatered =
    typeof args.hoursSinceWatered === 'number' && !Number.isNaN(args.hoursSinceWatered)
      ? Math.max(0, Math.min(720, args.hoursSinceWatered))
      : 96;

  return {
    speciesId,
    moisture: String(moistureNum),
    temp: String(tempNum),
    humidity: String(humidityNum),
    light,
    mix,
    pot: String(potLiters),
    drain,
    soil,
    symptom,
    age: '18',
    days: String(Math.round(hoursSinceWatered / 24)),
    lens: '',
    inputSource: 'manual',
    updatedAt: new Date().toISOString(),
  };
}

export function executeMcpTool(
  toolName: string,
  rawArgs: Record<string, unknown> | undefined,
  store: McpLabStateStore
): { isError?: boolean; data: unknown; summaryText: string } {
  const args = rawArgs ?? {};

  switch (toolName) {
    case 'evaluate_care_decision': {
      const input = buildCareInputFromArgs(args);
      const version: RuleVersion =
        String(args.ruleVersion ?? '').toLowerCase() === 'candidate' ? 'Candidate' : 'Baseline';
      const decision = evaluateCare(input, version, 'Local simulation');
      return {
        data: decision,
        summaryText: `${decision.action} (${decision.level}, rule ${decision.ruleId}) — ${decision.ml === null ? 'Hold water volume' : `${decision.ml} mL`}.`,
      };
    }

    case 'compare_rule_versions': {
      const input = buildCareInputFromArgs(args);
      const comparison = compareRuleVersions(input, 'Local simulation');
      return {
        data: comparison,
        summaryText: comparison.hasDifferences
          ? `Baseline (${comparison.baseline.ruleId}) vs Candidate (${comparison.candidate.ruleId}) differ: ${comparison.divergences.join(' ')}`
          : `Baseline and Candidate agree (${comparison.baseline.ruleId}: ${comparison.baseline.action}).`,
      };
    }

    case 'get_species_botanical_profile': {
      const spId = typeof args.speciesId === 'string' ? args.speciesId.trim() : '';
      if (!spId || spId === 'all') {
        return {
          data: Object.values(SPECIES_BOTANICAL_PROFILES),
          summaryText: `Returned complete root architecture, watering placement, soil mix, stone layer, and activated carbon layer profiles for ${Object.keys(SPECIES_BOTANICAL_PROFILES).length} species entries.`,
        };
      }
      const profile = getBotanicalProfile(spId);
      return {
        data: profile,
        summaryText: `Loaded botanical stratigraphy & root absorption profile for ${getSpeciesById(profile.speciesId).commonName}.`,
      };
    }

    case 'evaluate_substrate_stratigraphy': {
      const speciesId = typeof args.speciesId === 'string' ? args.speciesId : UNKNOWN_SPECIES_ID;
      const soilMixType =
        args.soilMixType === 'chunky-aroid' ||
        args.soilMixType === 'gritty-succulent' ||
        args.soilMixType === 'moisture-aerated' ||
        args.soilMixType === 'standard-peat'
          ? args.soilMixType
          : 'chunky-aroid';
      const compactionLevel =
        args.compactionLevel === 'loose' ||
        args.compactionLevel === 'moderate' ||
        args.compactionLevel === 'compacted'
          ? args.compactionLevel
          : 'loose';
      const res = evaluateSubstrateStratigraphy({
        speciesId,
        potHeightCm: Number(args.potHeightCm ?? 18),
        hasDrainageHole: Boolean(args.hasDrainageHole ?? true),
        stoneLayerCm: Number(args.stoneLayerCm ?? 2),
        carbonLayerCm: Number(args.carbonLayerCm ?? 1.2),
        soilMixType,
        compactionLevel,
      });
      return {
        data: res,
        summaryText: `${res.speciesName} stratigraphy: ${res.breathingRating} (${res.aerationScore}/100 aeration, perched water risk: ${res.perchedWaterRisk}).`,
      };
    }

    case 'diagnose_plant_disease': {
      const symptoms = Array.isArray(args.symptoms)
        ? args.symptoms.map((s) => String(s)).slice(0, 20)
        : [];
      const matches = diagnosePlantDisease({
        speciesId: typeof args.speciesId === 'string' ? args.speciesId : undefined,
        symptoms,
        moisturePct: typeof args.moisturePct === 'number' ? args.moisturePct : undefined,
        hasStandingWater: Boolean(args.hasStandingWater),
      });
      return {
        data: matches,
        summaryText:
          matches.length > 0
            ? `Top match: ${matches[0].disease.name} (score ${matches[0].matchScore}/99) among ${matches.length} candidates.`
            : 'No pathology matched the supplied symptoms; review visual cues or inspect full DISEASE_LIBRARY.',
      };
    }

    case 'run_hybrid_multimodal_evaluation': {
      const sensorInput = buildCareInputFromArgs(args);
      const soilMixType =
        args.soilMixType === 'chunky-aroid' ||
        args.soilMixType === 'gritty-succulent' ||
        args.soilMixType === 'moisture-aerated' ||
        args.soilMixType === 'standard-peat'
          ? args.soilMixType
          : 'chunky-aroid';
      const res = runHybridMultimodalDecision({
        speciesId: sensorInput.speciesId,
        visionPredictedSpeciesId:
          typeof args.visionPredictedSpeciesId === 'string'
            ? args.visionPredictedSpeciesId
            : sensorInput.speciesId,
        visionConfidencePct:
          typeof args.visionConfidencePct === 'number' ? args.visionConfidencePct : 88,
        detectedDiseaseId:
          typeof args.detectedDiseaseId === 'string' ? args.detectedDiseaseId : 'healthy',
        sensorInput,
        substrate: {
          hasStoneLayer: args.hasStoneLayer !== false,
          hasCarbonLayer: args.hasCarbonLayer !== false,
          hasDrainageHole: args.hasDrainageHole !== false,
          soilMixType,
        },
        ruleVersion:
          String(args.ruleVersion ?? '').toLowerCase() === 'candidate' ? 'Candidate' : 'Baseline',
      });
      return {
        data: res,
        summaryText: `Hybrid fused decision: ${res.fusedDecision.action} (${res.fusedDecision.urgency}, ${res.fusedDecision.waterMl === null ? 'Hold water' : `${res.fusedDecision.waterMl} mL`}).`,
      };
    }

    case 'list_status_rules': {
      const urgency = typeof args.urgency === 'string' ? args.urgency : 'all';
      const q = typeof args.search === 'string' ? args.search.trim().toLowerCase() : '';
      const filtered = CARE_RULES.filter((r) => {
        if (urgency !== 'all' && r.level !== urgency) return false;
        if (!q) return true;
        return (
          r.id.toLowerCase().includes(q) ||
          r.status.toLowerCase().includes(q) ||
          r.action.toLowerCase().includes(q) ||
          r.triggerSummary.toLowerCase().includes(q) ||
          r.suggestedCareAdjustment.toLowerCase().includes(q)
        );
      });
      return {
        data: filtered,
        summaryText: `Returned ${filtered.length} of ${CARE_RULES.length} deterministic Petey care rules.`,
      };
    }

    case 'list_annotation_tasks': {
      const status = typeof args.status === 'string' ? args.status : 'all';
      const split = typeof args.split === 'string' ? args.split : 'all';
      const speciesId = typeof args.speciesId === 'string' ? args.speciesId : 'all';
      const diseaseId = typeof args.diseaseId === 'string' ? args.diseaseId : 'all';
      const disagreementOnly = Boolean(args.disagreementOnly);
      const lowConfidenceOnly = Boolean(args.lowConfidenceOnly);
      const sortBy = typeof args.sortBy === 'string' ? args.sortBy : 'default';
      const limit = Math.min(200, Math.max(1, Number(args.limit ?? 25)));
      const offset = Math.max(0, Number(args.offset ?? 0));

      let filtered = store.tasks.filter((t) => {
        if (status !== 'all' && t.status !== status) return false;
        if (split !== 'all' && t.split !== split) return false;
        if (
          speciesId !== 'all' &&
          t.groundTruthSpeciesId !== speciesId &&
          t.preAnnotation?.speciesId !== speciesId
        ) {
          return false;
        }
        if (diseaseId !== 'all' && (t.diseaseLabel ?? 'healthy') !== diseaseId) return false;
        if (disagreementOnly) {
          if (
            !t.groundTruthSpeciesId ||
            !t.preAnnotation ||
            t.groundTruthSpeciesId === t.preAnnotation.speciesId
          ) {
            return false;
          }
        }
        if (lowConfidenceOnly && (!t.preAnnotation || t.preAnnotation.confidence >= 70)) {
          return false;
        }
        return true;
      });

      if (sortBy === 'lowest-confidence') {
        filtered = [...filtered].sort(
          (a, b) => (a.preAnnotation?.confidence ?? 101) - (b.preAnnotation?.confidence ?? 101)
        );
      } else if (sortBy === 'margin-uncertainty') {
        const margin = (t: AnnotationTask) =>
          t.preAnnotation
            ? t.preAnnotation.confidence - (t.preAnnotation.runnerUpConfidence ?? 0)
            : 101;
        filtered = [...filtered].sort((a, b) => margin(a) - margin(b));
      } else if (sortBy === 'unlabeled-first') {
        filtered = [...filtered].sort(
          (a, b) => (a.status === 'unlabeled' ? 0 : 1) - (b.status === 'unlabeled' ? 0 : 1)
        );
      } else if (sortBy === 'disagreements-first') {
        const dis = (t: AnnotationTask) =>
          t.groundTruthSpeciesId && t.preAnnotation && t.groundTruthSpeciesId !== t.preAnnotation.speciesId
            ? 0
            : 1;
        filtered = [...filtered].sort((a, b) => dis(a) - dis(b));
      }

      const slice = filtered.slice(offset, offset + limit).map((t) => ({
        ...t,
        imageDataUrl: t.imageDataUrl ? '[embedded-image-omitted-for-mcp-bandwidth]' : undefined,
      }));
      return {
        data: { totalMatched: filtered.length, offset, limit, tasks: slice },
        summaryText: `Returned ${slice.length} of ${filtered.length} matching annotation tasks (dataset total: ${store.tasks.length}).`,
      };
    }

    case 'upsert_annotation_task': {
      const sampleId = String(args.sampleId ?? '').trim().slice(0, 120);
      if (!sampleId) {
        return { isError: true, data: null, summaryText: 'sampleId is required.' };
      }
      const now = new Date().toISOString();
      const existingIdx = store.tasks.findIndex(
        (t) => (typeof args.id === 'string' && t.id === args.id) || t.sampleId === sampleId
      );
      const validStatuses: TaskStatus[] = ['unlabeled', 'labeled', 'review', 'rejected', 'skipped'];
      const validSplits: DatasetSplit[] = ['unassigned', 'train', 'val', 'test'];
      const validSeverities: DiseaseSeverity[] = ['none', 'mild', 'moderate', 'severe'];

      const nextStatus = validStatuses.includes(args.status as TaskStatus)
        ? (args.status as TaskStatus)
        : typeof args.groundTruthSpeciesId === 'string' && args.groundTruthSpeciesId
          ? 'labeled'
          : undefined;
      const nextSplit = validSplits.includes(args.split as DatasetSplit)
        ? (args.split as DatasetSplit)
        : undefined;
      const nextSeverity = validSeverities.includes(args.diseaseSeverity as DiseaseSeverity)
        ? (args.diseaseSeverity as DiseaseSeverity)
        : undefined;

      if (existingIdx >= 0) {
        const prev = store.tasks[existingIdx];
        const updated: AnnotationTask = {
          ...prev,
          groundTruthSpeciesId:
            typeof args.groundTruthSpeciesId === 'string'
              ? args.groundTruthSpeciesId
              : prev.groundTruthSpeciesId,
          diseaseLabel:
            typeof args.diseaseLabel === 'string' ? args.diseaseLabel : prev.diseaseLabel,
          diseaseSeverity: nextSeverity ?? prev.diseaseSeverity,
          status: nextStatus ?? prev.status,
          split: nextSplit ?? prev.split,
          captureContext:
            typeof args.captureContext === 'string'
              ? args.captureContext.slice(0, 240)
              : prev.captureContext,
          annotatorNote:
            typeof args.annotatorNote === 'string'
              ? args.annotatorNote.slice(0, 500)
              : prev.annotatorNote,
          substrateMeta:
            args.hasStoneLayer !== undefined ||
            args.hasCarbonLayer !== undefined ||
            args.soilMixType !== undefined
              ? {
                  soilMixType:
                    args.soilMixType === 'chunky-aroid' ||
                    args.soilMixType === 'gritty-succulent' ||
                    args.soilMixType === 'moisture-aerated' ||
                    args.soilMixType === 'standard-peat'
                      ? args.soilMixType
                      : prev.substrateMeta?.soilMixType ?? 'chunky-aroid',
                  hasStoneLayer:
                    args.hasStoneLayer !== undefined
                      ? Boolean(args.hasStoneLayer)
                      : prev.substrateMeta?.hasStoneLayer ?? true,
                  hasCarbonLayer:
                    args.hasCarbonLayer !== undefined
                      ? Boolean(args.hasCarbonLayer)
                      : prev.substrateMeta?.hasCarbonLayer ?? true,
                  hasDrainageHole:
                    args.hasDrainageHole !== undefined
                      ? Boolean(args.hasDrainageHole)
                      : prev.substrateMeta?.hasDrainageHole ?? true,
                }
              : prev.substrateMeta,
          annotatedAt: nextStatus === 'labeled' ? now : prev.annotatedAt,
          revisionCount: prev.revisionCount + 1,
        };
        store.tasks[existingIdx] = updated;
        store.updatedAt = now;
        return {
          data: updated,
          summaryText: `Updated annotation task ${updated.sampleId} (status: ${updated.status}, rev ${updated.revisionCount}).`,
        };
      }

      const created: AnnotationTask = {
        id: `mcp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sampleId,
        source: 'mcp-agent',
        captureContext:
          typeof args.captureContext === 'string'
            ? args.captureContext.slice(0, 240)
            : 'Created via MCP agent tool',
        split: nextSplit ?? 'unassigned',
        status: nextStatus ?? 'unlabeled',
        qualityIssue: 'none',
        preAnnotation: null,
        groundTruthSpeciesId:
          typeof args.groundTruthSpeciesId === 'string' ? args.groundTruthSpeciesId : null,
        diseaseLabel: typeof args.diseaseLabel === 'string' ? args.diseaseLabel : 'healthy',
        diseaseSeverity: nextSeverity ?? 'none',
        substrateMeta: {
          soilMixType:
            args.soilMixType === 'chunky-aroid' ||
            args.soilMixType === 'gritty-succulent' ||
            args.soilMixType === 'moisture-aerated' ||
            args.soilMixType === 'standard-peat'
              ? args.soilMixType
              : 'chunky-aroid',
          hasStoneLayer: args.hasStoneLayer !== false,
          hasCarbonLayer: args.hasCarbonLayer !== false,
          hasDrainageHole: args.hasDrainageHole !== false,
        },
        symptomTags: ['Healthy'],
        boxes: [],
        annotatorNote:
          typeof args.annotatorNote === 'string' ? args.annotatorNote.slice(0, 500) : '',
        createdAt: now,
        annotatedAt: nextStatus === 'labeled' ? now : null,
        revisionCount: nextStatus === 'labeled' ? 1 : 0,
      };
      store.tasks = [created, ...store.tasks];
      store.updatedAt = now;
      return {
        data: created,
        summaryText: `Created new MCP annotation task ${created.sampleId}.`,
      };
    }

    case 'bulk_update_tasks': {
      const idList = Array.isArray(args.taskIds) ? args.taskIds.map(String) : [];
      const idSet = new Set(idList);
      if (idSet.size === 0) {
        return { isError: true, data: null, summaryText: 'taskIds array must contain at least one ID.' };
      }
      const now = new Date().toISOString();
      let affected = 0;
      store.tasks = store.tasks.map((t) => {
        if (!idSet.has(t.id) && !idSet.has(t.sampleId)) return t;
        affected++;
        let next = { ...t };
        if (args.approvePredictions && t.preAnnotation) {
          next.groundTruthSpeciesId = t.preAnnotation.speciesId;
          if (t.preAnnotation.predictedDiseaseId) {
            next.diseaseLabel = t.preAnnotation.predictedDiseaseId;
          }
          next.status = 'labeled';
          next.annotatedAt = now;
        }
        if (
          args.split === 'unassigned' ||
          args.split === 'train' ||
          args.split === 'val' ||
          args.split === 'test'
        ) {
          next.split = args.split;
        }
        if (
          args.status === 'unlabeled' ||
          args.status === 'labeled' ||
          args.status === 'review' ||
          args.status === 'rejected' ||
          args.status === 'skipped'
        ) {
          next.status = args.status;
        }
        next.revisionCount += 1;
        return next;
      });
      store.updatedAt = now;
      return {
        data: { affected },
        summaryText: `Batch-updated ${affected} annotation tasks.`,
      };
    }

    case 'generate_fixture_batch': {
      const count = Math.min(5000, Math.max(10, Math.round(Number(args.count ?? 250))));
      const batch = generateFixtureDatasetBatch(count, store.fixtureSeedCounter++);
      store.tasks = [...batch, ...store.tasks].slice(0, 15000);
      store.updatedAt = new Date().toISOString();
      return {
        data: { added: batch.length, totalTasks: store.tasks.length, source: 'fixture-batch' },
        summaryText: `Generated and appended ${batch.length} clearly labeled synthetic fixture rows (dataset total: ${store.tasks.length}).`,
      };
    }

    case 'apply_stratified_split': {
      const trainRatio = Math.min(0.9, Math.max(0.5, Number(args.trainRatio ?? 0.7)));
      const valRatio = Math.min(0.3, Math.max(0.05, Number(args.valRatio ?? 0.15)));
      const { updated, splitCounts } = applyStratifiedSplit(store.tasks, trainRatio, valRatio);
      store.tasks = updated;
      store.updatedAt = new Date().toISOString();
      return {
        data: splitCounts,
        summaryText: `Applied anti-leakage stratified split: Train ${splitCounts.train}, Val ${splitCounts.val}, Test ${splitCounts.test}, Unassigned ${splitCounts.unassigned}.`,
      };
    }

    case 'get_dataset_analytics': {
      const gateThreshold = Math.min(95, Math.max(50, Number(args.gateThreshold ?? 70)));
      const summary = computeDatasetAnalytics(store.tasks, gateThreshold);
      return {
        data: summary,
        summaryText: `Dataset analytics (${summary.total} samples): ${summary.labeled} labeled, ${summary.agreementPct ?? '—'}% species agreement, ${summary.leakageSamples.length} cross-split leakage flags.`,
      };
    }

    case 'export_training_dataset': {
      const format = String(args.format ?? 'hybrid-multimodal-jsonl');
      const maxRows = Math.min(2500, Math.max(1, Number(args.maxRows ?? 50)));
      const subset = store.tasks.slice(0, maxRows);
      let payload: unknown;
      if (format === 'label-studio-json') {
        payload = buildLabelStudioExport(subset);
      } else if (format === 'coco-json') {
        payload = buildCocoExport(subset);
      } else if (format === 'yolo-csv') {
        payload = buildYoloCsvExport(subset);
      } else {
        payload = buildHybridMultimodalJsonlExport(subset);
      }
      return {
        data: { format, exportedCount: subset.length, totalAvailable: store.tasks.length, payload },
        summaryText: `Exported ${subset.length} tasks in ${format} format (total available: ${store.tasks.length}).`,
      };
    }

    default:
      return {
        isError: true,
        data: null,
        summaryText: `Unknown MCP tool "${toolName}". Call tools/list to inspect available Petey Plant Care Lab tools.`,
      };
  }
}

export function readMcpResource(
  uri: string,
  store: McpLabStateStore
): { found: boolean; mimeType: string; text: string } {
  switch (uri) {
    case 'petey://species/registry':
      return {
        found: true,
        mimeType: 'application/json',
        text: JSON.stringify(ALL_SPECIES_WITH_UNKNOWN, null, 2),
      };
    case 'petey://rules/catalog':
      return {
        found: true,
        mimeType: 'application/json',
        text: JSON.stringify(CARE_RULES, null, 2),
      };
    case 'petey://botany/root-and-soil-profiles':
      return {
        found: true,
        mimeType: 'application/json',
        text: JSON.stringify(SPECIES_BOTANICAL_PROFILES, null, 2),
      };
    case 'petey://pathology/disease-library':
      return {
        found: true,
        mimeType: 'application/json',
        text: JSON.stringify(DISEASE_LIBRARY, null, 2),
      };
    case 'petey://dataset/summary':
      return {
        found: true,
        mimeType: 'application/json',
        text: JSON.stringify(computeDatasetAnalytics(store.tasks, 70), null, 2),
      };
    case 'petey://dataset/tasks':
      return {
        found: true,
        mimeType: 'application/json',
        text: JSON.stringify(
          store.tasks.slice(0, 100).map((t) => ({
            ...t,
            imageDataUrl: t.imageDataUrl ? '[omitted]' : undefined,
          })),
          null,
          2
        ),
      };
    default:
      return { found: false, mimeType: 'application/json', text: '' };
  }
}

export function handleMcpJsonRpc(
  req: McpJsonRpcRequest,
  store: McpLabStateStore
): McpJsonRpcResponse {
  const id = req.id ?? null;

  if (!req || typeof req.method !== 'string') {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request: missing method.' },
    };
  }

  switch (req.method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: MCP_SERVER_INFO,
        },
      };

    case 'notifications/initialized':
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };

    case 'tools/list':
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOLS },
      };

    case 'tools/call': {
      const params = req.params ?? {};
      const name = typeof params.name === 'string' ? params.name : '';
      const toolArgs =
        params.arguments && typeof params.arguments === 'object'
          ? (params.arguments as Record<string, unknown>)
          : {};
      const outcome = executeMcpTool(name, toolArgs, store);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: Boolean(outcome.isError),
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                { summary: outcome.summaryText, data: outcome.data },
                null,
                2
              ),
            },
          ],
        },
      };
    }

    case 'resources/list':
      return {
        jsonrpc: '2.0',
        id,
        result: { resources: MCP_RESOURCES },
      };

    case 'resources/read': {
      const uri = typeof req.params?.uri === 'string' ? req.params.uri : '';
      const res = readMcpResource(uri, store);
      if (!res.found) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32002, message: `MCP resource not found: ${uri}` },
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [{ uri, mimeType: res.mimeType, text: res.text }],
        },
      };
    }

    case 'prompts/list':
      return {
        jsonrpc: '2.0',
        id,
        result: { prompts: MCP_PROMPTS },
      };

    case 'prompts/get': {
      const name = typeof req.params?.name === 'string' ? req.params.name : '';
      const promptArgs =
        req.params?.arguments && typeof req.params.arguments === 'object'
          ? (req.params.arguments as Record<string, string>)
          : {};
      if (name === 'diagnose_and_water_plan') {
        const spId = promptArgs.speciesId || 'monstera';
        const syms = promptArgs.symptoms || 'yellowing lower leaves, damp soil';
        return {
          jsonrpc: '2.0',
          id,
          result: {
            description: 'Bioscience diagnostic and watering placement plan',
            messages: [
              {
                role: 'user',
                content: {
                  type: 'text',
                  text: `Call get_species_botanical_profile(speciesId="${spId}"), diagnose_plant_disease(speciesId="${spId}", symptoms=[${syms
                    .split(',')
                    .map((s) => `"${s.trim()}"`)
                    .join(', ')}]), and run_hybrid_multimodal_evaluation to produce a root-zone safe watering placement and treatment plan.`,
                },
              },
            ],
          },
        };
      }
      if (name === 'design_potting_stratigraphy') {
        const spId = promptArgs.speciesId || 'monstera';
        const potH = promptArgs.potHeightCm || '18';
        return {
          jsonrpc: '2.0',
          id,
          result: {
            description: 'Layered stone + activated charcoal + soil potting stratigraphy design',
            messages: [
              {
                role: 'user',
                content: {
                  type: 'text',
                  text: `Call get_species_botanical_profile(speciesId="${spId}") and evaluate_substrate_stratigraphy(speciesId="${spId}", potHeightCm=${potH}, hasDrainageHole=true, stoneLayerCm=2.2, carbonLayerCm=1.2, soilMixType="chunky-aroid") to specify the exact bottom stone layer, activated charcoal (coals) layer, and species soil recipe.`,
                },
              },
            ],
          },
        };
      }
      if (name === 'audit_dataset_for_finetuning') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            description: 'Audit Label Studio dataset readiness for vision & hybrid model fine-tuning',
            messages: [
              {
                role: 'user',
                content: {
                  type: 'text',
                  text: `Call get_dataset_analytics(gateThreshold=70), inspect perClassMetrics and leakageSamples, then call list_annotation_tasks(disagreementOnly=true, sortBy="lowest-confidence", limit=20) to prioritize active-learning review before exporting hybrid-multimodal-jsonl.`,
                },
              },
            ],
          },
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: `Unknown prompt "${name}".` },
      };
    }

    default:
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${req.method}` },
      };
  }
}

export const SUPPORTED_SPECIES_COUNT = SPECIES_REGISTRY.length;
