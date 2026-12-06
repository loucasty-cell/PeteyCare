import { GoogleGenAI } from '@google/genai';
import type {
  BotanyDifferentialCategory,
  BotanySymptomDecisionResult,
  BotanySymptomTriageRequestPayload,
  CalibratedChoiceResult,
  CalibratedNoulCheck,
  CalibratedScoreResult,
  DatasetTriageDecisionResult,
  DatasetTriageLane,
  DatasetTriageRequestPayload,
  DecisionApiErrorResponse,
} from '../types/decisions.ts';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB strict ceiling for multimodal triage
const MAX_TEXT_FIELD_LEN = 1200;

export class DecisionsServiceError extends Error {
  readonly status: number;
  readonly code: DecisionApiErrorResponse['code'];

  constructor(status: number, code: DecisionApiErrorResponse['code'], message: string) {
    super(message);
    this.name = 'DecisionsServiceError';
    this.status = status;
    this.code = code;
  }
}

let cachedClient: { apiKey: string; client: GoogleGenAI } | null = null;

function getDecisionsClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new DecisionsServiceError(
      503,
      'API_KEY_MISSING',
      'Gemini Decisions API is unavailable because GEMINI_API_KEY is not configured on the server.'
    );
  }
  if (cachedClient && cachedClient.apiKey === apiKey) {
    return cachedClient.client;
  }
  const client = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  cachedClient = { apiKey, client };
  return client;
}

function sanitizeText(value: unknown, maxLen = MAX_TEXT_FIELD_LEN): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function parseValidatedImageDataUrl(
  rawUrl: unknown
): { mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; base64Data: string } | null {
  if (rawUrl === undefined || rawUrl === null || rawUrl === '') return null;
  if (typeof rawUrl !== 'string') {
    throw new DecisionsServiceError(400, 'INVALID_INPUT', 'imageDataUrl must be a base64 data URL.');
  }
  const trimmed = rawUrl.trim();
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(trimmed);
  if (!match) {
    throw new DecisionsServiceError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'Only JPEG, PNG, or WebP base64 image data URLs are accepted for multimodal scoring.'
    );
  }
  const mimeType = match[1].toLowerCase() as 'image/jpeg' | 'image/png' | 'image/webp';
  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
    throw new DecisionsServiceError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'Unsupported image MIME type. Use JPEG, PNG, or WebP.'
    );
  }
  const base64Data = match[2].replace(/\s+/g, '');
  const approxBytes = Math.floor((base64Data.length * 3) / 4);
  if (approxBytes === 0 || approxBytes > MAX_IMAGE_BYTES) {
    throw new DecisionsServiceError(
      413,
      'IMAGE_TOO_LARGE',
      'Image exceeds the 5 MB multimodal scoring limit. Compress or resize the photo and retry.'
    );
  }
  return { mimeType, base64Data };
}

function mapUpstreamError(err: unknown): DecisionsServiceError {
  if (err instanceof DecisionsServiceError) return err;
  const rawMessage = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const lower = rawMessage.toLowerCase();

  if (
    lower.includes('safety') ||
    lower.includes('prohibited_content') ||
    lower.includes('blocklist') ||
    lower.includes('content_blocked') ||
    lower.includes('image_safety')
  ) {
    return new DecisionsServiceError(
      400,
      'SAFETY_BLOCKED',
      'Input was blocked by Gemini safety filters. Adjust the image or symptom notes and retry.'
    );
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return new DecisionsServiceError(
      429,
      'UPSTREAM_QUOTA',
      'Gemini Decisions API rate limit or quota reached. Please wait briefly and try again.'
    );
  }
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return new DecisionsServiceError(
      503,
      'API_KEY_MISSING',
      'Gemini API key was rejected or lacks permission. Verify GEMINI_API_KEY in server secrets.'
    );
  }
  return new DecisionsServiceError(
    502,
    'UPSTREAM_ERROR',
    'Gemini Decision 1 request failed upstream. Please retry in a moment.'
  );
}

function extractNoul(
  answers: Record<string, unknown>,
  key: string,
  label: string,
  threshold = 0.55
): CalibratedNoulCheck {
  const raw = answers[key] as
    | { type?: string; noul?: number; confidence?: number }
    | undefined;
  if (!raw || raw.type !== 'noul' || typeof raw.noul !== 'number') {
    throw new DecisionsServiceError(
      502,
      'UPSTREAM_ERROR',
      `Gemini Decision 1 omitted expected yes/no gate "${key}".`
    );
  }
  const probability = raw.noul;
  const confidence = typeof raw.confidence === 'number' ? raw.confidence : Math.max(probability, 1 - probability);
  return {
    key,
    label,
    probability,
    confidence,
    passed: probability >= threshold,
  };
}

function extractChoice<T extends string>(
  answers: Record<string, unknown>,
  key: string,
  allowedKeys: ReadonlyArray<T>,
  confidenceThreshold: number
): CalibratedChoiceResult<T> {
  const raw = answers[key] as
    | {
        type?: string;
        choice?: string;
        confidence?: number;
        probabilities?: Record<string, number>;
      }
    | undefined;
  if (!raw || raw.type !== 'choice' || typeof raw.choice !== 'string') {
    throw new DecisionsServiceError(
      502,
      'UPSTREAM_ERROR',
      `Gemini Decision 1 omitted expected classification "${key}".`
    );
  }
  const choice = (allowedKeys.includes(raw.choice as T) ? raw.choice : 'other') as T;
  const confidence = typeof raw.confidence === 'number' ? raw.confidence : 0;
  const probabilities: Record<string, number> = {};
  if (raw.probabilities && typeof raw.probabilities === 'object') {
    for (const [k, v] of Object.entries(raw.probabilities)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        probabilities[k] = v;
      }
    }
  }
  return {
    choice,
    effectiveChoice: confidence >= confidenceThreshold ? choice : 'human_review',
    confidence,
    confidenceThreshold,
    probabilities,
  };
}

function extractScore(
  answers: Record<string, unknown>,
  key: string,
  criteria: ReadonlyArray<string>
): CalibratedScoreResult {
  const raw = answers[key] as
    | {
        type?: string;
        score?: number;
        confidence?: number;
        legend?: Record<string, string>;
        probabilities?: Record<string, number>;
      }
    | undefined;
  if (!raw || raw.type !== 'score' || typeof raw.score !== 'number') {
    throw new DecisionsServiceError(
      502,
      'UPSTREAM_ERROR',
      `Gemini Decision 1 omitted expected rubric score "${key}".`
    );
  }
  const maxLevel = Math.max(1, criteria.length - 1);
  const probabilities: Record<string, number> = {};
  if (raw.probabilities && typeof raw.probabilities === 'object') {
    for (const [k, v] of Object.entries(raw.probabilities)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        probabilities[k] = v;
      }
    }
  }
  const legend: Record<string, string> = {};
  if (raw.legend && typeof raw.legend === 'object') {
    for (const [k, v] of Object.entries(raw.legend)) {
      if (typeof v === 'string') legend[k] = v;
    }
  } else {
    criteria.forEach((desc, idx) => {
      legend[String(idx)] = desc;
    });
  }

  const topEntry = Object.entries(probabilities).sort(([, a], [, b]) => b - a)[0];
  const topLevelIndex = topEntry ? Number(topEntry[0]) : Math.round(raw.score);
  const topLevelLabel =
    legend[String(topLevelIndex)] ?? criteria[topLevelIndex] ?? criteria[0];

  return {
    score: raw.score,
    maxLevel,
    normalized: Math.max(0, Math.min(1, raw.score / maxLevel)),
    confidence: typeof raw.confidence === 'number' ? raw.confidence : 0,
    topLevelIndex,
    topLevelLabel,
    legend,
    probabilities,
  };
}

const DATASET_TRIAGE_LANES: ReadonlyArray<DatasetTriageLane> = [
  'ready_for_focus_label',
  'needs_rights_or_source_check',
  'needs_pathology_review',
  'flag_low_quality',
  'other',
];

const DATASET_READINESS_RUBRIC = [
  'Unusable: severely blurry, empty, placeholder, synthetic fixture, or missing diagnostic plant subject.',
  'Partial: plant visible but occluded, cropped, poorly lit, or missing required provenance/rights metadata.',
  'Usable with minor review: clear houseplant subject with minor angle, lighting, or metadata ambiguity.',
  'Lab-grade diagnostic framing: sharp focus, clear foliage and context, clean real-world provenance ready for Focus labeling.',
] as const;

export async function runDatasetTaskDecisionTriage(
  rawPayload: unknown
): Promise<DatasetTriageDecisionResult> {
  if (!rawPayload || typeof rawPayload !== 'object') {
    throw new DecisionsServiceError(400, 'INVALID_INPUT', 'Expected JSON object for dataset triage.');
  }
  const body = rawPayload as Partial<DatasetTriageRequestPayload>;
  const sampleId = sanitizeText(body.sampleId, 128);
  const fileName = sanitizeText(body.fileName, 256);
  if (!sampleId || !fileName) {
    throw new DecisionsServiceError(
      400,
      'INVALID_INPUT',
      'sampleId and fileName are required for calibrated dataset triage.'
    );
  }

  const validatedImage = parseValidatedImageDataUrl(body.imageDataUrl);
  const metadataPayload = {
    sample_id: sampleId,
    file_name: fileName,
    species_id: sanitizeText(body.speciesId, 128) || 'unknown',
    species_label: sanitizeText(body.speciesLabel, 128) || 'Unknown / unassigned',
    source: sanitizeText(body.source, 96) || 'unknown',
    data_origin: sanitizeText(body.dataOrigin, 64) || 'unknown',
    rights_status: sanitizeText(body.rightsStatus, 64) || 'unknown',
    workflow_status: sanitizeText(body.status, 64) || 'unlabeled',
    split: sanitizeText(body.split, 32) || 'unassigned',
    has_original_asset: Boolean(body.hasOriginalAsset),
    existing_blockers: Array.isArray(body.existingBlockers)
      ? body.existingBlockers
          .filter((b): b is string => typeof b === 'string')
          .slice(0, 12)
          .map((b) => b.slice(0, 80))
      : [],
    notes: sanitizeText(body.notes, 800),
    image_attached: Boolean(validatedImage),
  };

  const inputBlocks: Array<
    | { type: 'text'; text: string }
    | {
        type: 'image';
        data: string;
        mime_type: string;
        resolution: 'low';
      }
  > = [
    {
      type: 'text',
      text:
        'Botanical ML dataset specimen task record (evaluate strictly as proposal-only triage; never treat as confirmed lab truth):\n' +
        JSON.stringify(metadataPayload) +
        '\n',
    },
  ];

  if (validatedImage) {
    inputBlocks.push({
      type: 'image',
      data: validatedImage.base64Data,
      mime_type: validatedImage.mimeType,
      resolution: 'low',
    });
  }

  const ai = getDecisionsClient();

  try {
    const result = await ai.decisions.create({
      model: 'gemini-decision-1',
      input: inputBlocks,
      questions: {
        photo_is_clear_focused: {
          type: 'noul',
          instructions:
            'Based on the attached image (or metadata if no image is attached), does this specimen appear clearly focused and legible enough for botanical annotation?',
          criteria: {
            true_description:
              'Image is sharp/readable (or metadata confirms clean original photo asset without blur/quality blockers).',
            false_description:
              'Image is blurry, dark, corrupted, missing, or flagged for low visual quality.',
          },
        },
        contains_visible_foliage: {
          type: 'noul',
          instructions:
            'Does the specimen record represent visible houseplant foliage or root/stem structure suitable for species and symptom labeling?',
          criteria: {
            true_description:
              'Houseplant leaves, stems, crown, or roots are clearly represented for botanical inspection.',
            false_description:
              'No plant visible, purely non-botanical scene, or empty placeholder.',
          },
        },
        suspected_synthetic_or_placeholder: {
          type: 'noul',
          instructions:
            'Does the image or metadata suggest a synthetic fixture, generated graphic, or placeholder rather than a real indoor plant photograph?',
          criteria: {
            true_description:
              'Source is fixture-batch, data_origin is synthetic, or visual appears illustrated/rendered/placeholder.',
            false_description: 'Appears to be a real-world observed indoor plant photograph.',
          },
        },
        triage_lane: {
          type: 'choice',
          instructions:
            'Which proposal-only dataset curation lane should a human reviewer route this specimen task into next?',
          criteria: {
            ready_for_focus_label:
              'Real-world clear specimen with acceptable provenance ready for human Focus labeling.',
            needs_rights_or_source_check:
              'Missing/unverified rights status, missing original asset, or ambiguous provenance requiring intake review.',
            needs_pathology_review:
              'Notes or visible cues indicate leaf lesions, rot, pests, or stress needing botanical pathology inspection.',
            flag_low_quality:
              'Synthetic fixture, blurry/empty photo, duplicate risk, or unusable framing that should be quarantined.',
            other: 'Does not cleanly fit the above dataset triage lanes.',
          },
        },
        annotation_readiness_score: {
          type: 'score',
          instructions:
            'Rate how ready this specimen record is for human Gold-standard botanical annotation on the 4-level rubric.',
          criteria: [...DATASET_READINESS_RUBRIC],
        },
      },
    });

    const answers = result.answers as Record<string, unknown> | undefined;
    if (!answers) {
      throw new DecisionsServiceError(
        400,
        'SAFETY_BLOCKED',
        'Gemini Decision 1 returned no answers for this specimen (input may have been filtered).'
      );
    }

    return {
      sampleId,
      model: 'gemini-decision-1',
      provenance: 'predicted',
      proposalOnly: true,
      evaluatedAt: new Date().toISOString(),
      multimodalUsed: Boolean(validatedImage),
      gates: {
        photoIsClearFocused: extractNoul(answers, 'photo_is_clear_focused', 'Clear visual focus', 0.6),
        containsVisibleFoliage: extractNoul(
          answers,
          'contains_visible_foliage',
          'Visible plant structure',
          0.6
        ),
        suspectedSyntheticOrPlaceholder: extractNoul(
          answers,
          'suspected_synthetic_or_placeholder',
          'Synthetic / placeholder risk',
          0.5
        ),
      },
      triageLane: extractChoice(answers, 'triage_lane', DATASET_TRIAGE_LANES, 0.6),
      readiness: extractScore(answers, 'annotation_readiness_score', DATASET_READINESS_RUBRIC),
    };
  } catch (err) {
    throw mapUpstreamError(err);
  }
}

const BOTANY_DIFFERENTIAL_CATEGORIES: ReadonlyArray<BotanyDifferentialCategory> = [
  'abiotic_hydrology_stress',
  'fungal_or_oomycete_hypothesis',
  'bacterial_lesion_hypothesis',
  'arthropod_pest_hypothesis',
  'abiotic_mineral_or_light',
  'other',
];

const BOTANY_URGENCY_RUBRIC = [
  'Routine observation: mild or ambiguous cues; log baseline and re-check at next watering cycle.',
  'Inspect within 48 hours: moderate stress cues; verify substrate aeration and foliage underside.',
  'Prompt isolation and root check today: active lesion spread, pest signal, or high perched-water hypoxia risk.',
  'Immediate intervention: severe active decline, soft crown/root rot indicators, or undrained standing-water hypoxia.',
] as const;

export async function runBotanySymptomDecisionTriage(
  rawPayload: unknown
): Promise<BotanySymptomDecisionResult> {
  if (!rawPayload || typeof rawPayload !== 'object') {
    throw new DecisionsServiceError(400, 'INVALID_INPUT', 'Expected JSON object for botany triage.');
  }
  const body = rawPayload as Partial<BotanySymptomTriageRequestPayload>;
  const speciesId = sanitizeText(body.speciesId, 96);
  const speciesCommonName = sanitizeText(body.speciesCommonName, 128);
  const observedSymptoms = sanitizeText(body.observedSymptoms, 900);

  if (!speciesId || !speciesCommonName) {
    throw new DecisionsServiceError(
      400,
      'INVALID_INPUT',
      'speciesId and speciesCommonName are required.'
    );
  }

  const validatedImage = parseValidatedImageDataUrl(body.imageDataUrl);
  if (!observedSymptoms && !validatedImage) {
    throw new DecisionsServiceError(
      400,
      'INVALID_INPUT',
      'Provide observed visual symptoms or attach a specimen photo to run calibrated scoring.'
    );
  }

  const rawMoisture = Number(body.rawMoistureIndexPct);
  const clampedMoisture = Number.isFinite(rawMoisture)
    ? Math.max(0, Math.min(100, Math.round(rawMoisture)))
    : 50;

  const hydro = body.hydrologyContext ?? ({} as BotanySymptomTriageRequestPayload['hydrologyContext']);
  const potHeightCm = Number(hydro.potHeightCm);
  const stoneLayerCm = Number(hydro.stoneLayerCm);

  const structuredContext = {
    species_id: speciesId,
    species_common_name: speciesCommonName,
    species_scientific_name: sanitizeText(body.speciesScientificName, 128) || null,
    observed_visual_symptoms: observedSymptoms || 'No text symptoms entered; rely on attached photo.',
    raw_moisture_probe_index_pct_uncalibrated: clampedMoisture,
    standing_saucer_water: Boolean(body.standingSaucerWater),
    container_hydrology: {
      pot_height_cm: Number.isFinite(potHeightCm) ? Math.max(5, Math.min(80, potHeightCm)) : null,
      has_drainage_hole: Boolean(hydro.hasDrainageHole),
      bottom_stone_layer_cm: Number.isFinite(stoneLayerCm)
        ? Math.max(0, Math.min(20, stoneLayerCm))
        : 0,
      soil_mix_type: sanitizeText(hydro.soilMixType, 64) || 'unknown',
      compaction_level: sanitizeText(hydro.compactionLevel, 48) || 'unknown',
      perched_water_risk: sanitizeText(hydro.perchedWaterRisk, 32) || 'unknown',
      carbon_material: sanitizeText(hydro.carbonMaterial, 64) || 'none',
    },
    scientific_constraints: {
      foliar_symptoms_are_unconfirmed_hypotheses_only: true,
      bottom_stone_layers_raise_perched_water_table: true,
    },
    photo_attached: Boolean(validatedImage),
  };

  const inputBlocks: Array<
    | { type: 'text'; text: string }
    | {
        type: 'image';
        data: string;
        mime_type: string;
        resolution: 'low';
      }
  > = [
    {
      type: 'text',
      text:
        'Houseplant visual symptom and container hydrology triage snapshot (all outputs are unconfirmed differential hypotheses, never lab diagnoses):\n' +
        JSON.stringify(structuredContext) +
        '\n',
    },
  ];

  if (validatedImage) {
    inputBlocks.push({
      type: 'image',
      data: validatedImage.base64Data,
      mime_type: validatedImage.mimeType,
      resolution: 'low',
    });
  }

  const ai = getDecisionsClient();

  try {
    const result = await ai.decisions.create({
      model: 'gemini-decision-1',
      input: inputBlocks,
      questions: {
        suggests_root_hypoxia_risk: {
          type: 'noul',
          instructions:
            'Do the observed symptoms, standing saucer water, lack of drainage, bottom stone discontinuity, or high uncalibrated moisture cues suggest rhizosphere oxygen starvation / root hypoxia risk?',
          criteria: {
            true_description:
              'Standing water, absent drainage, compacted wet mix, mushy roots, or lower-leaf chlorosis consistent with root-zone hypoxia.',
            false_description:
              'Dry substrate cues, crisp leaf scorch, or strictly foliar/pest cues without over-saturation risk.',
          },
        },
        suggests_foliar_pathogen_lesion: {
          type: 'noul',
          instructions:
            'Do the symptoms or attached photo show discrete foliar lesion patterns consistent with a candidate fungal, oomycete, or bacterial hypothesis (requiring verification)?',
          criteria: {
            true_description:
              'Yellow halos, concentric dark spots, water-soaked margins, powdery coating, or spreading necrotic rings.',
            false_description:
              'Uniform dehydration, mechanical tear, mineral tip burn, or strictly pest stippling.',
          },
        },
        suggests_pest_infestation: {
          type: 'noul',
          instructions:
            'Do the symptoms or photo suggest an arthropod pest hypothesis such as spider mites, thrips, mealybugs, or scale?',
          criteria: {
            true_description:
              'Fine webbing, silvery stippling, cottony clusters, honeydew/sticky residue, or visible insects.',
            false_description: 'No arthropod feeding or residue cues described or visible.',
          },
        },
        requires_physical_root_inspection: {
          type: 'noul',
          instructions:
            'Should the researcher physically inspect the root ball and crown before watering or applying treatments?',
          criteria: {
            true_description:
              'Unclear systemic wilt, standing water, mushy stems, high perched water table, or persistent wet probe readings.',
            false_description:
              'Localized foliar/surface check is sufficient without disturbing the root ball immediately.',
          },
        },
        primary_differential_category: {
          type: 'choice',
          instructions:
            'Which candidate differential category best fits the combined visual symptoms and container hydrology context as an unconfirmed starting hypothesis?',
          criteria: {
            abiotic_hydrology_stress:
              'Root hypoxia, perched water table, drainage failure, or severe under/over-watering stress.',
            fungal_or_oomycete_hypothesis:
              'Candidate fungal leaf spot, powdery mildew, or oomycete root/crown rot cues.',
            bacterial_lesion_hypothesis:
              'Candidate water-soaked margins, rapid dark oozing, or angular yellow-haloed bacterial lesions.',
            arthropod_pest_hypothesis:
              'Candidate spider mites, thrips, scale, fungus gnats, or mealybug activity.',
            abiotic_mineral_or_light:
              'Candidate soluble salt/fluoride tip burn, sun scorch, cold draft, or low-light etiolation.',
            other: 'Insufficient or ambiguous cues outside the categories above.',
          },
        },
        inspection_urgency_score: {
          type: 'score',
          instructions:
            'Rate the human inspection urgency for this specimen on the 4-level ordered rubric (lowest first).',
          criteria: [...BOTANY_URGENCY_RUBRIC],
        },
      },
    });

    const answers = result.answers as Record<string, unknown> | undefined;
    if (!answers) {
      throw new DecisionsServiceError(
        400,
        'SAFETY_BLOCKED',
        'Gemini Decision 1 returned no answers for this symptom check (input may have been filtered).'
      );
    }

    return {
      model: 'gemini-decision-1',
      provenance: 'predicted',
      confirmedDiagnosis: false,
      evaluatedAt: new Date().toISOString(),
      multimodalUsed: Boolean(validatedImage),
      gates: {
        suggestsRootHypoxiaRisk: extractNoul(
          answers,
          'suggests_root_hypoxia_risk',
          'Root hypoxia risk',
          0.55
        ),
        suggestsFoliarPathogenLesion: extractNoul(
          answers,
          'suggests_foliar_pathogen_lesion',
          'Foliar lesion cue',
          0.55
        ),
        suggestsPestInfestation: extractNoul(
          answers,
          'suggests_pest_infestation',
          'Arthropod pest cue',
          0.55
        ),
        requiresPhysicalRootInspection: extractNoul(
          answers,
          'requires_physical_root_inspection',
          'Physical root check advised',
          0.55
        ),
      },
      primaryDifferential: extractChoice(
        answers,
        'primary_differential_category',
        BOTANY_DIFFERENTIAL_CATEGORIES,
        0.55
      ),
      inspectionUrgency: extractScore(answers, 'inspection_urgency_score', BOTANY_URGENCY_RUBRIC),
    };
  } catch (err) {
    throw mapUpstreamError(err);
  }
}
