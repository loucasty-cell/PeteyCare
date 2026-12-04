import {
  ALL_SPECIES_WITH_UNKNOWN,
  CARE_RULES,
  compareRuleVersions,
  evaluateCare,
  getSpeciesById,
  UNKNOWN_SPECIES_ID,
} from '../engine/careEngine.ts';
import {
  DISEASE_LIBRARY,
  diagnosePlantDisease,
  evaluateSubstrateStratigraphy,
  getBotanicalProfile,
  potSizeToHeightCm,
  potSizeToVolumeL,
  runHybridMultimodalDecision,
  SCIENTIFIC_EVIDENCE_REGISTRY,
  SPECIES_BOTANICAL_PROFILES,
} from '../engine/botanicalScience.ts';
import {
  applyStratifiedSplit,
  auditPeteyPlantManifest,
  buildCocoExport,
  buildHybridMultimodalJsonlExport,
  buildLabelStudioExport,
  buildPeteyPlantManifestJsonl,
  buildYoloCsvExport,
  computeDatasetAnalytics,
  generateFixtureDatasetBatch,
  runDataQualityAudit,
} from '../store/datasetDb.ts';
import type {
  AnnotationTask,
  CarbonMaterialType,
  DatasetSplit,
  DiseaseSeverity,
  TaskStatus,
} from '../types/annotation.ts';
import type { CareInput, RuleVersion } from '../types/lab.ts';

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
  name: 'peteycare-botanical-lab-mcp',
  version: '3.0.0',
};

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'evaluate_care_decision',
    description:
      'Run the deterministic 31-rule Petey care engine (Baseline or Candidate) with explicit physical units (Litres for container volume, uncalibrated % raw sensor index).',
    inputSchema: {
      type: 'object',
      properties: {
        speciesId: { type: 'string', description: 'Canonical species ID (e.g. monstera, snake-plant, unknown)' },
        moisture: { type: 'number', minimum: 0, maximum: 100, description: 'Uncalibrated raw moisture probe index (%)' },
        temp: { type: 'number', minimum: -5, maximum: 50 },
        humidity: { type: 'number', minimum: 0, maximum: 100 },
        potVolumeL: { type: 'number', minimum: 0.2, maximum: 40, description: 'Container volume in Litres (L)' },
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
    description: 'Compare Baseline vs. Candidate deterministic watering rule outputs on identical physical inputs.',
    inputSchema: {
      type: 'object',
      properties: {
        speciesId: { type: 'string' },
        moisture: { type: 'number' },
        temp: { type: 'number' },
        humidity: { type: 'number' },
        potVolumeL: { type: 'number' },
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
      'Retrieve Kew POWO nomenclature, PeteyPlant taxonomy key, literature-supported root/hydrology guidance, carbon amendment distinctions, and open measurement research tasks (RT-01..RT-05).',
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
      'Evaluate container hydrology using corrected perched-water-table physics (WSU Extension / Spomer) and explicit carbon material classification (none, horticultural_charcoal, activated_carbon, biochar_amended).',
    inputSchema: {
      type: 'object',
      properties: {
        speciesId: { type: 'string' },
        potHeightCm: { type: 'number', minimum: 8, maximum: 60 },
        hasDrainageHole: { type: 'boolean' },
        stoneLayerCm: { type: 'number', minimum: 0, maximum: 25, description: 'Height (cm) of bottom gravel/stone layer (0 recommended in drained pots)' },
        carbonLayerCm: { type: 'number', minimum: 0, maximum: 15 },
        carbonMaterial: {
          type: 'string',
          enum: ['none', 'horticultural_charcoal', 'activated_carbon', 'biochar_amended'],
        },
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
      'Generate ranked visual symptom differential hypotheses (explicitly NOT confirmed lab pathogen diagnoses) with required physical/lab verification steps.',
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
      'Run the explicitly labeled synthetic/heuristic multimodal simulation fusing vision predictions, explicit physical telemetry (potVolumeL & potHeightCm), and corrected container hydrology.',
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
        potVolumeL: { type: 'number', minimum: 0.2, maximum: 40 },
        potHeightCm: { type: 'number', minimum: 8, maximum: 60 },
        light: { type: 'string', enum: ['low', 'medium', 'bright'] },
        hasStoneLayer: { type: 'boolean' },
        hasCarbonLayer: { type: 'boolean' },
        carbonMaterial: {
          type: 'string',
          enum: ['none', 'horticultural_charcoal', 'activated_carbon', 'biochar_amended'],
        },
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
      'Query the PeteyCare annotation dataset with active-learning sorting, status/split/species/disease filters, provenance metadata, and pagination.',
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
      'Create or update an agent ANNOTATION PROPOSAL (proposalStatus="pending_human_approval", status="review"). Agents are strictly prohibited from certifying status="labeled" or humanReviewed=true. Supports optimistic concurrency via expectedRevision.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        sampleId: { type: 'string' },
        expectedRevision: { type: 'number', description: 'Optional optimistic concurrency check against revisionCount' },
        proposedSpeciesId: { type: 'string' },
        groundTruthSpeciesId: { type: 'string', description: 'Treated as proposedSpeciesId; human adjudication required before certification' },
        proposedByAgent: { type: 'string' },
        diseaseLabel: { type: 'string' },
        diseaseSeverity: { type: 'string', enum: ['none', 'mild', 'moderate', 'severe'] },
        status: { type: 'string', enum: ['unlabeled', 'review', 'rejected', 'skipped'] },
        humanReviewed: { type: 'boolean', description: 'Must be false for MCP agents (HUMAN_APPROVAL_REQUIRED)' },
        split: { type: 'string', enum: ['unassigned', 'train', 'val', 'test'] },
        plantInstanceId: { type: 'string' },
        clusterId: { type: 'string' },
        captureContext: { type: 'string' },
        annotatorNote: { type: 'string' },
        hasStoneLayer: { type: 'boolean' },
        hasCarbonLayer: { type: 'boolean' },
        carbonMaterial: {
          type: 'string',
          enum: ['none', 'horticultural_charcoal', 'activated_carbon', 'biochar_amended'],
        },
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
    description:
      'Batch-assign splits or flag review/skipped status across task IDs. Strictly blocks approvePredictions=true or status="labeled" (HUMAN_APPROVAL_REQUIRED).',
    inputSchema: {
      type: 'object',
      properties: {
        taskIds: { type: 'array', items: { type: 'string' } },
        approvePredictions: { type: 'boolean', description: 'Forbidden for agents — rejected with HUMAN_APPROVAL_REQUIRED' },
        split: { type: 'string', enum: ['unassigned', 'train', 'val', 'test'] },
        status: { type: 'string', enum: ['unlabeled', 'review', 'rejected', 'skipped'] },
      },
      required: ['taskIds'],
    },
  },
  {
    name: 'generate_fixture_batch',
    description:
      'Append a clearly labeled synthetic fixture batch (dataOrigin="synthetic", humanReviewed=false — hard-blocked from Gold releases) for UI/pipeline stress testing.',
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
    description:
      'Run deterministic grouped anti-leakage Train/Val/Test split keyed by plantInstanceId / clusterId.',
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
      'Compute real-time dataset analytics cleanly separating synthetic fixtures, human-verified records, pending agent proposals, PeteyPlant release eligibility, and cross-split leakage.',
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
      'Generate a bounded export preview in label-studio-json, coco-json, yolo-csv, hybrid-multimodal-jsonl (explicitly distillation-only), or peteyplant-manifest-jsonl (strictly gated).',
    inputSchema: {
      type: 'object',
      properties: {
        format: {
          type: 'string',
          enum: [
            'label-studio-json',
            'coco-json',
            'yolo-csv',
            'hybrid-multimodal-jsonl',
            'peteyplant-manifest-jsonl',
          ],
        },
        maxRows: { type: 'number', minimum: 1, maximum: 2500 },
      },
      required: ['format'],
    },
  },
  {
    name: 'audit_peteyplant_release_manifest',
    description:
      'Run the strict PeteyPlant manifest.py (petey-lens-1) release-readiness audit checking rights review, attribution, original photos, indoor val/test human review, zero synthetic contamination, and zero plant_instance_id/cluster_id leakage.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'run_data_quality_audit',
    description:
      'Run the configurable Data Quality Intelligence scanner returning blocking, review_required, and informational findings.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
];

export const MCP_RESOURCES: McpResourceDefinition[] = [
  {
    uri: 'petey://species/registry',
    name: 'Canonical Species Registry',
    description: 'All 8 canonical PeteyCare species + conservative unknown fallback profile.',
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
    name: 'Botanical Profiles, Kew POWO Alignment & Corrected Container Hydrology',
    description: 'Species-level root biology, perched-water-table hydrology guidance, carbon material distinctions, and unmeasured RT-02/RT-03 markers.',
    mimeType: 'application/json',
  },
  {
    uri: 'petey://pathology/disease-library',
    name: 'Visual Symptom Differential Library (Non-Diagnostic Hypotheses)',
    description: '10 indoor plant symptom hypothesis profiles with physical/lab verification steps and care overrides.',
    mimeType: 'application/json',
  },
  {
    uri: 'petey://dataset/summary',
    name: 'Live Dataset Analytics Summary (Provenance-Separated)',
    description: 'Real-time KPIs separating synthetic fixtures, human-verified specimens, pending proposals, and release eligibility.',
    mimeType: 'application/json',
  },
  {
    uri: 'petey://dataset/tasks',
    name: 'Annotation Queue Preview (first 100)',
    description: 'Current annotation queue records synced with PeteyCare Lab.',
    mimeType: 'application/json',
  },
  {
    uri: 'petey://governance/scientific-evidence-registry',
    name: 'Scientific Evidence Registry & Open Research Tasks (RT-01..RT-05)',
    description: 'Claim-by-claim provenance ledger distinguishing literature-supported physics, inferred hypotheses, and unmeasured unknowns.',
    mimeType: 'application/json',
  },
  {
    uri: 'petey://governance/release-policy',
    name: 'PeteyCare Governance & Downstream Release Contract Policy',
    description: 'Proposal-only agent rules, epistemic provenance classes, and PeteyPlant manifest.py release gate rules.',
    mimeType: 'application/json',
  },
];

export const MCP_PROMPTS: McpPromptDefinition[] = [
  {
    name: 'diagnose_and_water_plan',
    description: 'Generate a scientifically honest visual differential hypothesis and root-safe watering plan.',
    arguments: [
      { name: 'speciesId', description: 'Canonical species ID (e.g. monstera, snake-plant)', required: true },
      { name: 'symptoms', description: 'Comma-separated observed symptoms', required: false },
    ],
  },
  {
    name: 'audit_container_hydrology',
    description: 'Evaluate pot drainage hole, bottom stone perched-water-table risk, and carbon amendment material.',
    arguments: [
      { name: 'speciesId', description: 'Canonical species ID', required: true },
      { name: 'potHeightCm', description: 'Interior pot height in cm', required: false },
    ],
  },
  {
    name: 'audit_dataset_for_release',
    description: 'Audit PeteyCare dataset quality, synthetic separation, cross-split leakage, and PeteyPlant Gold release blockers.',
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

  // CareInput.pot is strictly in Litres (L)
  let potLiters = 2.8;
  const rawPotLiters =
    typeof args.potVolumeL === 'number'
      ? args.potVolumeL
      : typeof args.potLiters === 'number'
        ? args.potLiters
        : typeof args.pot === 'number'
          ? args.pot
          : undefined;
  if (typeof rawPotLiters === 'number' && !Number.isNaN(rawPotLiters)) {
    potLiters = Math.min(40, Math.max(0.2, +rawPotLiters.toFixed(2)));
  } else if (args.potSize === 'small' || args.potSize === 'medium' || args.potSize === 'large') {
    potLiters = potSizeToVolumeL(args.potSize);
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
  const drain: CareInput['drain'] =
    args.hasDrainageHole === false || args.drain === 'no' ? 'no' : 'yes';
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

function parseCarbonMaterial(raw: unknown, fallbackHasCarbon?: boolean): CarbonMaterialType {
  if (
    raw === 'none' ||
    raw === 'horticultural_charcoal' ||
    raw === 'activated_carbon' ||
    raw === 'biochar_amended'
  ) {
    return raw;
  }
  return fallbackHasCarbon ? 'horticultural_charcoal' : 'none';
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
        data: {
          ...decision,
          physicalUnits: {
            potVolumeL: Number(input.pot),
            moistureUnit: 'uncalibrated_raw_sensor_index_pct',
          },
          evidenceClass: 'synthetic',
        },
        summaryText: `${decision.action} (${decision.level}, rule ${decision.ruleId}) — ${decision.ml === null ? 'Hold water volume' : `${decision.ml} mL`} for ${input.pot} L pot.`,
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
          summaryText: `Returned Kew-aligned botanical profiles, corrected container hydrology, and open research tasks for ${Object.keys(SPECIES_BOTANICAL_PROFILES).length} entries.`,
        };
      }
      const profile = getBotanicalProfile(spId);
      return {
        data: profile,
        summaryText: `Loaded botanical profile for ${getSpeciesById(profile.speciesId).commonName} (Kew: ${profile.kewAcceptedName}).`,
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
      const carbonLayerCm = Number(args.carbonLayerCm ?? 0);
      const carbonMaterial = parseCarbonMaterial(args.carbonMaterial, carbonLayerCm > 0);
      const res = evaluateSubstrateStratigraphy({
        speciesId,
        potHeightCm: Number(args.potHeightCm ?? 16),
        hasDrainageHole: args.hasDrainageHole !== false,
        stoneLayerCm: Number(args.stoneLayerCm ?? 0),
        carbonLayerCm,
        carbonMaterial,
        soilMixType,
        compactionLevel,
      });
      return {
        data: res,
        summaryText: `${res.speciesName} container hydrology: ${res.breathingRating} (index ${res.aerationScore}/100, perched water risk: ${res.perchedWaterRisk}, carbon: ${res.carbonMaterial}).`,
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
            ? `Top visual differential hypothesis (unconfirmed): ${matches[0].disease.name} (score ${matches[0].matchScore}/99) among ${matches.length} candidates — physical/lab verification required.`
            : 'No visual hypothesis matched the supplied symptoms; record manual observation or inspect DISEASE_LIBRARY.',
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
      const potSize =
        args.potSize === 'small' || args.potSize === 'large' ? args.potSize : 'medium';
      const potVolumeL =
        typeof args.potVolumeL === 'number' ? args.potVolumeL : Number(sensorInput.pot);
      const potHeightCm =
        typeof args.potHeightCm === 'number' ? args.potHeightCm : potSizeToHeightCm(potSize);
      const carbonMaterial = parseCarbonMaterial(
        args.carbonMaterial,
        Boolean(args.hasCarbonLayer)
      );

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
        potVolumeL,
        potHeightCm,
        substrate: {
          hasStoneLayer: Boolean(args.hasStoneLayer),
          hasCarbonLayer: carbonMaterial !== 'none',
          carbonMaterial,
          hasDrainageHole: args.hasDrainageHole !== false,
          soilMixType,
        },
        ruleVersion:
          String(args.ruleVersion ?? '').toLowerCase() === 'candidate' ? 'Candidate' : 'Baseline',
      });
      return {
        data: res,
        summaryText: `Heuristic hybrid simulation (${potVolumeL} L / ${potHeightCm} cm): ${res.fusedDecision.action} (${res.fusedDecision.urgency}, ${res.fusedDecision.waterMl === null ? 'Hold water' : `${res.fusedDecision.waterMl} mL`}).`,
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
          t.preAnnotation?.speciesId !== speciesId &&
          t.proposedSpeciesId !== speciesId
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
          t.groundTruthSpeciesId &&
          t.preAnnotation &&
          t.groundTruthSpeciesId !== t.preAnnotation.speciesId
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
      // Governance Gate: MCP agents may NEVER self-certify status='labeled' or humanReviewed=true
      if (args.status === 'labeled' || args.humanReviewed === true) {
        return {
          isError: true,
          data: {
            code: 'HUMAN_APPROVAL_REQUIRED',
            policy: 'AGENTS.md §MCP Governance',
            attemptedStatus: args.status ?? null,
            attemptedHumanReviewed: Boolean(args.humanReviewed),
          },
          summaryText:
            'HUMAN_APPROVAL_REQUIRED: MCP agents cannot certify status="labeled" or humanReviewed=true. Submit a proposal (status="review") for human adjudication.',
        };
      }

      const sampleId = String(args.sampleId ?? '').trim().slice(0, 120);
      if (!sampleId) {
        return { isError: true, data: null, summaryText: 'sampleId is required.' };
      }
      const now = new Date().toISOString();
      const existingIdx = store.tasks.findIndex(
        (t) => (typeof args.id === 'string' && t.id === args.id) || t.sampleId === sampleId
      );

      // Optimistic concurrency check
      if (existingIdx >= 0 && typeof args.expectedRevision === 'number') {
        const currentRev = store.tasks[existingIdx].revisionCount;
        if (currentRev !== args.expectedRevision) {
          return {
            isError: true,
            data: {
              code: 'CONFLICT_REVISION_MISMATCH',
              sampleId,
              expectedRevision: args.expectedRevision,
              actualRevision: currentRev,
            },
            summaryText: `CONFLICT_REVISION_MISMATCH: expected revision ${args.expectedRevision} but record ${sampleId} is at revision ${currentRev}.`,
          };
        }
      }

      const validAgentStatuses: TaskStatus[] = ['unlabeled', 'review', 'rejected', 'skipped'];
      const validSplits: DatasetSplit[] = ['unassigned', 'train', 'val', 'test'];
      const validSeverities: DiseaseSeverity[] = ['none', 'mild', 'moderate', 'severe'];

      const proposedSpecies =
        typeof args.proposedSpeciesId === 'string' && args.proposedSpeciesId.trim()
          ? args.proposedSpeciesId.trim()
          : typeof args.groundTruthSpeciesId === 'string' && args.groundTruthSpeciesId.trim()
            ? args.groundTruthSpeciesId.trim()
            : null;
      const proposedByAgent =
        typeof args.proposedByAgent === 'string' && args.proposedByAgent.trim()
          ? args.proposedByAgent.trim().slice(0, 80)
          : 'mcp-agent';

      const nextStatus: TaskStatus = validAgentStatuses.includes(args.status as TaskStatus)
        ? (args.status as TaskStatus)
        : 'review';
      const nextSplit = validSplits.includes(args.split as DatasetSplit)
        ? (args.split as DatasetSplit)
        : undefined;
      const nextSeverity = validSeverities.includes(args.diseaseSeverity as DiseaseSeverity)
        ? (args.diseaseSeverity as DiseaseSeverity)
        : undefined;

      const carbonMaterial = parseCarbonMaterial(
        args.carbonMaterial,
        Boolean(args.hasCarbonLayer)
      );

      if (existingIdx >= 0) {
        const prev = store.tasks[existingIdx];
        const updated: AnnotationTask = {
          ...prev,
          dataOrigin: prev.humanReviewed ? prev.dataOrigin : 'predicted',
          proposalStatus: proposedSpecies ? 'pending_human_approval' : prev.proposalStatus ?? 'pending_human_approval',
          proposedSpeciesId: proposedSpecies ?? prev.proposedSpeciesId ?? null,
          proposedByAgent,
          humanReviewed: false,
          diseaseLabel:
            typeof args.diseaseLabel === 'string' ? args.diseaseLabel : prev.diseaseLabel,
          diseaseSeverity: nextSeverity ?? prev.diseaseSeverity,
          status: nextStatus,
          split: nextSplit ?? prev.split,
          plantInstanceId:
            typeof args.plantInstanceId === 'string'
              ? args.plantInstanceId.trim().slice(0, 100)
              : prev.plantInstanceId,
          clusterId:
            typeof args.clusterId === 'string'
              ? args.clusterId.trim().slice(0, 100)
              : prev.clusterId,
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
            args.carbonMaterial !== undefined ||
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
                      : prev.substrateMeta?.hasStoneLayer ?? false,
                  hasCarbonLayer:
                    args.carbonMaterial !== undefined
                      ? carbonMaterial !== 'none'
                      : args.hasCarbonLayer !== undefined
                        ? Boolean(args.hasCarbonLayer)
                        : prev.substrateMeta?.hasCarbonLayer ?? false,
                  carbonMaterial:
                    args.carbonMaterial !== undefined
                      ? carbonMaterial
                      : prev.substrateMeta?.carbonMaterial ?? 'none',
                  hasDrainageHole:
                    args.hasDrainageHole !== undefined
                      ? Boolean(args.hasDrainageHole)
                      : prev.substrateMeta?.hasDrainageHole ?? true,
                }
              : prev.substrateMeta,
          revisionCount: prev.revisionCount + 1,
        };
        store.tasks[existingIdx] = updated;
        store.updatedAt = now;
        return {
          data: updated,
          summaryText: `Updated agent proposal on ${updated.sampleId} (proposalStatus: ${updated.proposalStatus}, status: ${updated.status}, rev ${updated.revisionCount}). Human approval required before ground-truth certification.`,
        };
      }

      const created: AnnotationTask = {
        id: `mcp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sampleId,
        source: 'mcp-agent',
        dataOrigin: 'predicted',
        plantInstanceId:
          typeof args.plantInstanceId === 'string' ? args.plantInstanceId.trim().slice(0, 100) : undefined,
        clusterId:
          typeof args.clusterId === 'string' ? args.clusterId.trim().slice(0, 100) : undefined,
        humanReviewed: false,
        rightsReview: 'unreviewed',
        domain: 'unknown',
        originalPhoto: false,
        proposalStatus: 'pending_human_approval',
        proposedSpeciesId: proposedSpecies,
        proposedByAgent,
        captureContext:
          typeof args.captureContext === 'string'
            ? args.captureContext.slice(0, 240)
            : 'Proposed via MCP agent tool',
        split: nextSplit ?? 'unassigned',
        status: nextStatus,
        qualityIssue: 'none',
        preAnnotation: proposedSpecies
          ? {
              speciesId: proposedSpecies,
              confidence: 0,
              modelVersion: proposedByAgent,
            }
          : null,
        groundTruthSpeciesId: null,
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
          hasStoneLayer: Boolean(args.hasStoneLayer),
          hasCarbonLayer: carbonMaterial !== 'none',
          carbonMaterial,
          hasDrainageHole: args.hasDrainageHole !== false,
        },
        symptomTags: ['Healthy'],
        boxes: [],
        annotatorNote:
          typeof args.annotatorNote === 'string' ? args.annotatorNote.slice(0, 500) : '',
        createdAt: now,
        annotatedAt: null,
        revisionCount: 1,
      };
      store.tasks = [created, ...store.tasks];
      store.updatedAt = now;
      return {
        data: created,
        summaryText: `Created pending agent proposal ${created.sampleId} (proposalStatus: pending_human_approval). Human adjudication required to certify ground truth.`,
      };
    }

    case 'bulk_update_tasks': {
      // Governance Gate: strictly block bulk prediction auto-approval or status='labeled'
      if (args.approvePredictions === true || args.status === 'labeled') {
        return {
          isError: true,
          data: {
            code: 'HUMAN_APPROVAL_REQUIRED',
            policy: 'AGENTS.md §MCP Governance',
          },
          summaryText:
            'HUMAN_APPROVAL_REQUIRED: Agents cannot bulk-approve predictions (approvePredictions=true) or certify status="labeled". Route records to human adjudication instead.',
        };
      }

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
        const next = { ...t };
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
        summaryText: `Batch-updated ${affected} non-certified task metadata entries.`,
      };
    }

    case 'generate_fixture_batch': {
      const count = Math.min(5000, Math.max(10, Math.round(Number(args.count ?? 250))));
      const batch = generateFixtureDatasetBatch(count, store.fixtureSeedCounter++);
      store.tasks = [...batch, ...store.tasks].slice(0, 15000);
      store.updatedAt = new Date().toISOString();
      return {
        data: {
          added: batch.length,
          totalTasks: store.tasks.length,
          source: 'fixture-batch',
          dataOrigin: 'synthetic',
          peteyPlantReleaseEligible: false,
        },
        summaryText: `Appended ${batch.length} synthetic fixture rows (dataOrigin="synthetic", hard-blocked from Gold releases; dataset total: ${store.tasks.length}).`,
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
        summaryText: `Applied grouped anti-leakage stratified split: Train ${splitCounts.train}, Val ${splitCounts.val}, Test ${splitCounts.test}, Unassigned ${splitCounts.unassigned}.`,
      };
    }

    case 'get_dataset_analytics': {
      const gateThreshold = Math.min(95, Math.max(50, Number(args.gateThreshold ?? 70)));
      const summary = computeDatasetAnalytics(store.tasks, gateThreshold);
      return {
        data: summary,
        summaryText: `Analytics (${summary.total} rows): ${summary.humanVerifiedCount} human-verified, ${summary.syntheticCount} synthetic fixtures, ${summary.pendingProposalCount} pending proposals, ${summary.peteyPlantReleaseEligibleCount} PeteyPlant-eligible, ${summary.leakageSamples.length} leakage flags.`,
      };
    }

    case 'export_training_dataset': {
      const format = String(args.format ?? 'hybrid-multimodal-jsonl');
      const maxRows = Math.min(2500, Math.max(1, Number(args.maxRows ?? 50)));
      const subset = store.tasks.slice(0, maxRows);
      if (format === 'peteyplant-manifest-jsonl') {
        const { audit, jsonl } = buildPeteyPlantManifestJsonl(store.tasks);
        return {
          isError: audit.releaseBlocked,
          data: {
            format,
            releaseBlocked: audit.releaseBlocked,
            audit,
            jsonlPreview: audit.releaseBlocked ? '' : jsonl.split('\n').slice(0, maxRows).join('\n'),
          },
          summaryText: audit.releaseBlocked
            ? `RELEASE BLOCKED: ${audit.blockers.join(' ')}`
            : `PeteyPlant manifest ready (${audit.eligibleCount} Gold rows across train/val/test).`,
        };
      }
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
        summaryText: `Exported ${subset.length} rows in ${format} format (total available: ${store.tasks.length}).`,
      };
    }

    case 'audit_peteyplant_release_manifest': {
      const audit = auditPeteyPlantManifest(store.tasks);
      return {
        data: {
          ...audit,
          eligibleRows: undefined,
        },
        summaryText: audit.releaseBlocked
          ? `RELEASE BLOCKED (${audit.eligibleCount} eligible / ${audit.blockedCount} blocked): ${audit.blockers.slice(0, 3).join(' ')}`
          : `PeteyPlant manifest PASSED (${audit.eligibleCount} eligible rows: train=${audit.splitCounts.train}, val=${audit.splitCounts.val}, test=${audit.splitCounts.test}).`,
      };
    }

    case 'run_data_quality_audit': {
      const report = runDataQualityAudit(store.tasks);
      return {
        data: report,
        summaryText: `Data Quality Audit: ${report.blockingCount} blocking, ${report.reviewRequiredCount} review-required, ${report.informationalCount} informational findings.`,
      };
    }

    default:
      return {
        isError: true,
        data: null,
        summaryText: `Unknown MCP tool "${toolName}". Call tools/list to inspect available PeteyCare Lab tools.`,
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
    case 'petey://governance/scientific-evidence-registry':
      return {
        found: true,
        mimeType: 'application/json',
        text: JSON.stringify(
          {
            updatedAt: new Date().toISOString(),
            openResearchTasks: ['RT-01', 'RT-02', 'RT-03', 'RT-04', 'RT-05'],
            entries: SCIENTIFIC_EVIDENCE_REGISTRY,
          },
          null,
          2
        ),
      };
    case 'petey://governance/release-policy':
      return {
        found: true,
        mimeType: 'application/json',
        text: JSON.stringify(
          {
            platformRole: 'PeteyCare Lab — Independent Botanical Data Engineering & ML Platform',
            downstreamConsumer: 'PeteyPlant (read-only contract parity with manifest.py @ 8ec780c)',
            agentMutationPolicy: 'Proposal-only (HUMAN_APPROVAL_REQUIRED for status=labeled or approvePredictions=true)',
            syntheticDataPolicy: 'Hard-blocked from Gold releases and biological ground truth',
            physicalUnitPolicy: 'potVolumeL (Litres) strictly separated from potHeightCm (cm); rawMoistureIndexPct strictly separated from calibrated volumetricWaterContentPct',
          },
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
            description: 'Scientifically grounded symptom differential and watering triage plan',
            messages: [
              {
                role: 'user',
                content: {
                  type: 'text',
                  text: `Call get_species_botanical_profile(speciesId="${spId}"), diagnose_plant_disease(speciesId="${spId}", symptoms=[${syms
                    .split(',')
                    .map((s) => `"${s.trim()}"`)
                    .join(', ')}]), and run_hybrid_multimodal_evaluation. Clearly separate visual hypotheses from confirmed lab diagnoses.`,
                },
              },
            ],
          },
        };
      }
      if (name === 'audit_container_hydrology') {
        const spId = promptArgs.speciesId || 'monstera';
        const potH = promptArgs.potHeightCm || '16';
        return {
          jsonrpc: '2.0',
          id,
          result: {
            description: 'Container hydrology & carbon amendment evaluation',
            messages: [
              {
                role: 'user',
                content: {
                  type: 'text',
                  text: `Call get_species_botanical_profile(speciesId="${spId}") and evaluate_substrate_stratigraphy(speciesId="${spId}", potHeightCm=${potH}, hasDrainageHole=true, stoneLayerCm=0, carbonLayerCm=0, carbonMaterial="biochar_amended", soilMixType="chunky-aroid") and compare against a 3 cm bottom stone layer.`,
                },
              },
            ],
          },
        };
      }
      if (name === 'audit_dataset_for_release') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            description: 'Dataset quality and PeteyPlant Gold release-readiness audit',
            messages: [
              {
                role: 'user',
                content: {
                  type: 'text',
                  text: 'Call get_dataset_analytics, run_data_quality_audit, and audit_peteyplant_release_manifest. Report exact release blockers and required data collection tasks.',
                },
              },
            ],
          },
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: `Unknown MCP prompt: ${name}` },
      };
    }

    default:
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `MCP method not found: ${req.method}` },
      };
  }
}
