import {
  AnnotationTask,
  CarbonMaterialType,
  DataOrigin,
  DatasetSplit,
  DiseaseSeverity,
  HybridSensorSnapshot,
  PETEYPLANT_SYMPTOM_KEYS,
  PeteyPlantSymptomMap,
  QualityIssueTag,
  SubstrateSampleMeta,
  SymptomTag,
  TaskStatus,
} from '../types/annotation';
import {
  ALL_SPECIES_WITH_UNKNOWN,
  SPECIES_REGISTRY,
  speciesIdFromLegacyIndex,
  UNKNOWN_SPECIES_ID,
} from '../engine/careEngine';
import {
  DISEASE_LIBRARY,
  getBotanicalProfile,
  potSizeToHeightCm,
  potSizeToVolumeL,
  runHybridMultimodalDecision,
} from '../engine/botanicalScience';
import { DetectionRecord } from '../types/lab';

const DB_NAME = 'petey-label-studio-db';
const DB_VERSION = 1;
const STORE_NAME = 'datasets';
const DATASET_RECORD_KEY = 'primary-tasks-v1';

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openDatasetDb(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      cachedDbPromise = null;
      reject(new Error('IndexedDB is unavailable in this browser context.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => {
        cachedDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      cachedDbPromise = null;
      reject(req.error ?? new Error('Failed to open IndexedDB.'));
    };
  });
  return cachedDbPromise;
}

export async function loadAnnotationTasks(): Promise<{
  tasks: AnnotationTask[];
  error: string | null;
}> {
  try {
    const db = await openDatasetDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(DATASET_RECORD_KEY);
      req.onsuccess = () => {
        const value = req.result;
        if (Array.isArray(value)) {
          resolve({ tasks: value as AnnotationTask[], error: null });
        } else {
          resolve({ tasks: [], error: null });
        }
      };
      req.onerror = () => {
        resolve({
          tasks: [],
          error: 'Could not read offline cache from IndexedDB; starting empty in memory.',
        });
      };
    });
  } catch (err) {
    return {
      tasks: [],
      error:
        err instanceof Error
          ? err.message
          : 'IndexedDB offline cache unavailable; tasks remain active in memory.',
    };
  }
}

export async function saveAnnotationTasks(
  tasks: AnnotationTask[]
): Promise<string | null> {
  try {
    const db = await openDatasetDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(tasks, DATASET_RECORD_KEY);
      tx.oncomplete = () => resolve(null);
      tx.onerror = () =>
        resolve(
          'IndexedDB could not persist the offline cache. Export a backup JSON before closing.'
        );
    });
  } catch (err) {
    return err instanceof Error
      ? `IndexedDB offline cache warning: ${err.message}`
      : 'IndexedDB offline cache failed; tasks remain active in memory.';
  }
}

/**
 * Convert Detection Lens records into Label Studio AnnotationTasks without duplicating already-imported scans.
 */
export function buildTasksFromDetections(
  detections: DetectionRecord[],
  existingTasks: AnnotationTask[]
): AnnotationTask[] {
  const existingDetectionIds = new Set(
    existingTasks.map((t) => t.linkedDetectionId).filter(Boolean)
  );
  const created: AnnotationTask[] = [];

  for (const scan of detections) {
    if (existingDetectionIds.has(scan.id)) continue;
    const top = scan.candidates[0];
    const second = scan.candidates[1];
    const isResolved = scan.resolution !== 'unresolved' && scan.resolvedSpeciesId;

    created.push({
      id: `task-lens-${scan.id}`,
      sampleId: scan.sampleId,
      source: 'lens-import',
      dataOrigin: isResolved ? 'observed' : 'predicted',
      plantInstanceId: `plant-${scan.plantId || scan.sampleId}`,
      clusterId: `cluster-${scan.sampleId}`,
      humanReviewed: Boolean(isResolved),
      rightsReview: 'unreviewed',
      domain: 'indoor',
      originalPhoto: false,
      proposalStatus: isResolved ? 'approved' : 'pending_human_approval',
      captureContext:
        scan.captureContext || `Imported from Detection Lens (${scan.plantNameAtCapture})`,
      split: 'unassigned',
      status: isResolved ? 'labeled' : 'unlabeled',
      qualityIssue: scan.resolution === 'corrected' ? 'Label mismatch' : 'none',
      preAnnotation: top
        ? {
            speciesId: top.speciesId,
            confidence: top.confidence,
            modelVersion: scan.modelVersion || 'lens-record',
            runnerUpSpeciesId: second?.speciesId,
            runnerUpConfidence: second?.confidence,
          }
        : null,
      groundTruthSpeciesId: isResolved ? scan.resolvedSpeciesId : null,
      symptomTags: ['Healthy'],
      boxes: [],
      annotatorNote:
        scan.resolution === 'corrected'
          ? `Corrected in Detection Lens from ${top?.speciesId ?? 'unknown'} to ${scan.resolvedSpeciesId}`
          : '',
      linkedDetectionId: scan.id,
      createdAt: scan.createdAt,
      annotatedAt: scan.resolvedAt,
      revisionCount: isResolved ? 1 : 0,
    });
  }

  return created;
}

/**
 * Deterministic seeded PRNG (Mulberry32) so synthetic fixture batches are reproducible
 * and explicitly tagged as dataOrigin='synthetic' (strictly blocked from Gold PeteyPlant releases).
 */
function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function stableHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const CONTEXT_POOL = [
  'Synthetic fixture — north window diffused morning light, 45° top angle',
  'Synthetic fixture — warm evening indoor lamp, close foliage crop',
  'Synthetic fixture — south sill bright indirect light, full pot frame',
  'Synthetic fixture — overcast afternoon shelf, side silhouette',
  'Synthetic fixture — low-light corner, slight blur simulation',
  'Synthetic fixture — terracotta pot top-down soil and lower leaf view',
];

const CONFUSION_PAIRS: Record<string, string> = {
  monstera: 'golden-pothos',
  'golden-pothos': 'monstera',
  'snake-plant': 'aloe-vera',
  'aloe-vera': 'snake-plant',
  'spider-plant': 'areca-palm',
  'areca-palm': 'spider-plant',
  'peacock-plant': 'fiddle-leaf-fig',
  'fiddle-leaf-fig': 'peacock-plant',
};

/**
 * Generates a clearly labeled synthetic fixture batch (dataOrigin: 'synthetic', humanReviewed: false)
 * strictly for UI virtualization benchmarks, workflow testing, and explicitly labeled distillation experiments.
 * Hard-blocked from PeteyPlant Gold release manifests.
 */
export function generateFixtureDatasetBatch(
  count: number,
  seedOffset = 1
): AnnotationTask[] {
  const rand = mulberry32(20261128 + count * 17 + seedOffset * 131);
  const tasks: AnnotationTask[] = [];
  const baseTime = Date.now() - count * 45_000;

  const weights = [0.2, 0.18, 0.16, 0.12, 0.1, 0.09, 0.08, 0.07];
  const pickSpecies = () => {
    const r = rand();
    let acc = 0;
    for (let i = 0; i < SPECIES_REGISTRY.length; i++) {
      acc += weights[i];
      if (r <= acc) return SPECIES_REGISTRY[i].id;
    }
    return SPECIES_REGISTRY[0].id;
  };

  for (let i = 0; i < count; i++) {
    const trueSp = pickSpecies();
    const isHardCase = rand() < 0.16;
    const predictedSp = isHardCase ? CONFUSION_PAIRS[trueSp] ?? trueSp : trueSp;
    const confidence = isHardCase
      ? Math.round((42 + rand() * 36) * 10) / 10
      : Math.round((71 + rand() * 27.5) * 10) / 10;

    const statusRoll = rand();
    let status: TaskStatus = 'labeled';
    if (statusRoll < 0.24) status = 'unlabeled';
    else if (statusRoll < 0.31) status = 'review';
    else if (statusRoll < 0.34) status = 'skipped';

    const splitRoll = rand();
    const split: DatasetSplit =
      status === 'unlabeled'
        ? 'unassigned'
        : splitRoll < 0.7
          ? 'train'
          : splitRoll < 0.85
            ? 'val'
            : 'test';

    const symptomPool: SymptomTag[] = [
      'Healthy',
      'Wilting',
      'Yellowing',
      'Brown tips',
      'Leaf scorch',
      'Pests',
      'Root rot cue',
    ];
    const symRoll = rand();
    const symptomTags: SymptomTag[] =
      symRoll < 0.62
        ? ['Healthy']
        : [symptomPool[1 + Math.floor(rand() * (symptomPool.length - 1))]];

    const botany = getBotanicalProfile(trueSp);
    const hasDisease = symRoll >= 0.62 && rand() < 0.72;
    const diseasePool =
      botany.commonDiseaseIds.length > 0 ? botany.commonDiseaseIds : ['root-rot-pythium'];
    const trueDisease = hasDisease
      ? diseasePool[Math.floor(rand() * diseasePool.length)]
      : 'healthy';
    const predictedDisease =
      hasDisease && rand() < 0.18
        ? 'healthy'
        : !hasDisease && rand() < 0.06
          ? diseasePool[0]
          : trueDisease;
    const diseaseSeverity: DiseaseSeverity = !hasDisease
      ? 'none'
      : rand() < 0.45
        ? 'mild'
        : rand() < 0.82
          ? 'moderate'
          : 'severe';

    const idealMix: SubstrateSampleMeta['soilMixType'] =
      botany.substratePractice.drainageClass === 'Gritty mineral-fast'
        ? 'gritty-succulent'
        : botany.substratePractice.drainageClass === 'Fast-draining chunky'
          ? 'chunky-aroid'
          : 'moisture-aerated';

    const carbonRoll = rand();
    const carbonMaterial: CarbonMaterialType =
      carbonRoll < 0.48
        ? 'none'
        : carbonRoll < 0.72
          ? 'biochar_amended'
          : carbonRoll < 0.88
            ? 'horticultural_charcoal'
            : 'activated_carbon';

    const substrateMeta: SubstrateSampleMeta = {
      soilMixType: rand() < 0.74 ? idealMix : 'standard-peat',
      hasStoneLayer: rand() < 0.28, // Minority still have bottom gravel (useful for perched-water audit tests)
      hasCarbonLayer: carbonMaterial !== 'none',
      carbonMaterial,
      hasDrainageHole: rand() < 0.88,
    };

    const moisture =
      trueDisease === 'root-rot-pythium'
        ? Math.round(72 + rand() * 24)
        : Math.round(12 + rand() * 68);
    const leafState: HybridSensorSnapshot['leafState'] =
      symptomTags.includes('Wilting')
        ? 'droopy'
        : symptomTags.includes('Yellowing')
          ? 'yellow'
          : symptomTags.includes('Brown tips')
            ? 'brown'
            : hasDisease
              ? 'spots'
              : 'healthy';

    const potSize: HybridSensorSnapshot['potSize'] =
      rand() < 0.25 ? 'small' : rand() < 0.78 ? 'medium' : 'large';

    const sensorSnapshot: HybridSensorSnapshot = {
      moisture,
      rawMoistureIndexPct: moisture,
      volumetricWaterContentPct: null,
      temp: Math.round(17 + rand() * 11),
      humidity: Math.round(30 + rand() * 45),
      potSize,
      potVolumeL: potSizeToVolumeL(potSize),
      potHeightCm: potSizeToHeightCm(potSize),
      light: rand() < 0.25 ? 'low' : rand() < 0.72 ? 'medium' : 'bright',
      leafState,
      hoursSinceWatered: Math.round(12 + rand() * 220),
      measurementOrigin: 'synthetic',
    };

    const qualityIssue: QualityIssueTag =
      isHardCase && status === 'labeled'
        ? 'Label mismatch'
        : confidence < 55
          ? 'Blurry / low light'
          : 'none';

    const createdAt = new Date(baseTime + i * 45_000).toISOString();

    const boxes: AnnotationTask['boxes'] =
      status === 'labeled' && rand() < 0.6
        ? [
            {
              id: `box-${seedOffset}-${i}-1`,
              label: 'Foliage',
              x: 0.2,
              y: 0.1,
              width: 0.6,
              height: 0.54,
              source: 'pre-annotation',
            },
            {
              id: `box-${seedOffset}-${i}-2`,
              label: 'Pot / Soil',
              x: 0.34,
              y: 0.63,
              width: 0.32,
              height: 0.26,
              source: 'pre-annotation',
            },
            ...(hasDisease
              ? [
                  {
                    id: `box-${seedOffset}-${i}-3`,
                    label: (trueDisease === 'root-rot-pythium'
                      ? 'Root zone'
                      : 'Disease lesion') as AnnotationTask['boxes'][number]['label'],
                    x: 0.36,
                    y: trueDisease === 'root-rot-pythium' ? 0.66 : 0.24,
                    width: 0.24,
                    height: 0.2,
                    source: 'pre-annotation' as const,
                  },
                ]
              : []),
          ]
        : [];

    const sampleId = `petey-fx-${String(seedOffset).padStart(2, '0')}-${String(i + 1).padStart(5, '0')}`;
    tasks.push({
      id: `fx-${seedOffset}-${i + 1}`,
      sampleId,
      source: 'fixture-batch',
      dataOrigin: 'synthetic',
      plantInstanceId: `syn-plant-${seedOffset}-${i + 1}`,
      clusterId: `syn-cluster-${seedOffset}-${i + 1}`,
      humanReviewed: false,
      rightsReview: 'unreviewed',
      domain: 'indoor',
      originalPhoto: false,
      proposalStatus: 'none',
      captureContext: CONTEXT_POOL[i % CONTEXT_POOL.length],
      split,
      status,
      qualityIssue,
      preAnnotation: {
        speciesId: predictedSp,
        confidence,
        modelVersion: i % 3 === 0 ? 'petey-vision-ft-v2' : 'petey-vision-base-v1',
        runnerUpSpeciesId: predictedSp === trueSp ? CONFUSION_PAIRS[trueSp] : trueSp,
        runnerUpConfidence: Math.round(Math.max(1, (100 - confidence) * 0.65) * 10) / 10,
        predictedDiseaseId: predictedDisease,
        diseaseConfidence: Math.round((64 + rand() * 34) * 10) / 10,
      },
      groundTruthSpeciesId: status === 'labeled' || status === 'review' ? trueSp : null,
      diseaseLabel: status === 'labeled' || status === 'review' ? trueDisease : undefined,
      diseaseSeverity: status === 'labeled' || status === 'review' ? diseaseSeverity : 'none',
      substrateMeta,
      sensorSnapshot,
      symptomTags,
      boxes,
      annotatorNote:
        qualityIssue === 'Label mismatch'
          ? 'Synthetic fixture row (excluded from PeteyPlant Gold release) illustrating visual confusion.'
          : 'Synthetic benchmark fixture — excluded from biological ground truth.',
      createdAt,
      annotatedAt: status === 'labeled' ? createdAt : null,
      annotationDurationMs: status === 'labeled' ? Math.round(2800 + rand() * 8200) : undefined,
      revisionCount: status === 'labeled' ? 1 : 0,
    });
  }

  return tasks;
}

/**
 * Deterministic grouped stratified Train / Val / Test split keyed by plantInstanceId / clusterId / sampleId
 * to guarantee zero cross-split leakage across physical plant instances and duplicate clusters.
 */
export function applyStratifiedSplit(
  tasks: AnnotationTask[],
  trainRatio = 0.7,
  valRatio = 0.15
): { updated: AnnotationTask[]; splitCounts: Record<DatasetSplit, number> } {
  const byClass = new Map<string, string[]>();
  const groupSplitMap = new Map<string, DatasetSplit>();

  const getGroupKey = (t: AnnotationTask): string =>
    (t.plantInstanceId?.trim() || t.clusterId?.trim() || t.sampleId).toLowerCase();

  for (const t of tasks) {
    if (t.status !== 'labeled' || !t.groundTruthSpeciesId) continue;
    const gKey = getGroupKey(t);
    if (groupSplitMap.has(gKey)) continue;
    const spKey = t.groundTruthSpeciesId;
    const arr = byClass.get(spKey) ?? [];
    arr.push(gKey);
    byClass.set(spKey, arr);
    groupSplitMap.set(gKey, 'unassigned');
  }

  for (const [, groupKeys] of byClass.entries()) {
    groupKeys.sort((a, b) => stableHash(a) - stableHash(b));
    const total = groupKeys.length;
    const trainEnd = Math.max(1, Math.round(total * trainRatio));
    const valCount =
      total >= 3 ? Math.max(1, Math.round(total * valRatio)) : Math.round(total * valRatio);
    const valEnd = Math.min(total, trainEnd + valCount);
    groupKeys.forEach((gk, idx) => {
      if (idx < trainEnd) groupSplitMap.set(gk, 'train');
      else if (idx < valEnd) groupSplitMap.set(gk, 'val');
      else groupSplitMap.set(gk, 'test');
    });
  }

  const splitCounts: Record<DatasetSplit, number> = {
    train: 0,
    val: 0,
    test: 0,
    unassigned: 0,
  };

  const updated = tasks.map((t) => {
    const assigned =
      t.status === 'labeled' && t.groundTruthSpeciesId
        ? groupSplitMap.get(getGroupKey(t)) ?? 'unassigned'
        : 'unassigned';
    splitCounts[assigned]++;
    return { ...t, split: assigned };
  });

  return { updated, splitCounts };
}

/**
 * RFC-4180 compliant CSV parser handling quoted fields, escaped quotes (""), and embedded commas/newlines.
 */
function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell !== '')) {
    rows.push(row);
  }
  return rows;
}

const VALID_BBOX_LABELS = new Set<AnnotationTask['boxes'][number]['label']>([
  'Foliage',
  'Disease lesion',
  'Leaf symptom',
  'Stem / Crown',
  'Root zone',
  'Pot / Soil',
  'Pest area',
]);

const VALID_SYMPTOMS = new Set<SymptomTag>([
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
]);

const VALID_QUALITY_ISSUES = new Set<QualityIssueTag>([
  'none',
  'Duplicate',
  'Label mismatch',
  'Missing reading',
  'Leakage risk',
  'Outlier',
  'Blurry / low light',
]);

const VALID_STATUSES = new Set<TaskStatus>([
  'unlabeled',
  'labeled',
  'review',
  'rejected',
  'skipped',
]);

function parseYoloBoxesString(raw: unknown, idx: number): AnnotationTask['boxes'] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  const boxes: AnnotationTask['boxes'] = [];
  const parts = raw
    .split('|')
    .map((p) => p.trim())
    .filter(Boolean);
  parts.forEach((part, bIdx) => {
    const colonIdx = part.lastIndexOf(':');
    if (colonIdx <= 0) return;
    const labelStr = part.slice(0, colonIdx).trim() as AnnotationTask['boxes'][number]['label'];
    const nums = part
      .slice(colonIdx + 1)
      .trim()
      .split(/\s+/)
      .map(Number);
    if (nums.length !== 4 || nums.some((n) => Number.isNaN(n))) return;
    const [cx, cy, w, h] = nums;
    const x = Math.min(1, Math.max(0, +(cx - w / 2).toFixed(4)));
    const y = Math.min(1, Math.max(0, +(cy - h / 2).toFixed(4)));
    boxes.push({
      id: `imp-box-${idx}-${bIdx}`,
      label: VALID_BBOX_LABELS.has(labelStr) ? labelStr : 'Foliage',
      x,
      y,
      width: Math.min(1 - x, Math.max(0.01, +w.toFixed(4))),
      height: Math.min(1 - y, Math.max(0.01, +h.toFixed(4))),
      source: 'human',
    });
  });
  return boxes;
}

/**
 * Parse uploaded Label Studio JSON, flat JSON, JSONL, or RFC-4180 CSV into AnnotationTask records.
 */
export function parseImportedDatasetText(
  filename: string,
  text: string
): { tasks: AnnotationTask[]; error: string | null } {
  const trimmed = text.trim();
  if (!trimmed) return { tasks: [], error: 'The uploaded file is empty.' };

  const now = new Date().toISOString();
  const batchStamp = Date.now();

  const normalizeRecord = (raw: Record<string, unknown>, idx: number): AnnotationTask => {
    const lsData =
      raw.data && typeof raw.data === 'object' ? (raw.data as Record<string, unknown>) : null;
    const lsPred =
      Array.isArray(raw.predictions) && raw.predictions[0] && typeof raw.predictions[0] === 'object'
        ? (raw.predictions[0] as Record<string, unknown>)
        : null;
    const lsAnn =
      Array.isArray(raw.annotations) && raw.annotations[0] && typeof raw.annotations[0] === 'object'
        ? (raw.annotations[0] as Record<string, unknown>)
        : null;

    let lsPredSpecies: unknown;
    let lsPredScore: number | undefined;
    let lsPredVersion: string | undefined;
    if (lsPred) {
      lsPredVersion = typeof lsPred.model_version === 'string' ? lsPred.model_version : undefined;
      if (typeof lsPred.score === 'number') {
        lsPredScore = lsPred.score <= 1 ? Math.round(lsPred.score * 1000) / 10 : lsPred.score;
      }
      const res = Array.isArray(lsPred.result) ? lsPred.result : [];
      const spItem = res.find(
        (r) => r && typeof r === 'object' && (r as Record<string, unknown>).from_name === 'species'
      ) as Record<string, unknown> | undefined;
      const choices = (spItem?.value as Record<string, unknown> | undefined)?.choices;
      if (Array.isArray(choices) && choices.length > 0) lsPredSpecies = choices[0];
    }

    let lsGtSpecies: unknown;
    let lsSymptoms: SymptomTag[] = [];
    const lsBoxes: AnnotationTask['boxes'] = [];
    if (lsAnn) {
      const res = Array.isArray(lsAnn.result) ? lsAnn.result : [];
      res.forEach((entry, bIdx) => {
        if (!entry || typeof entry !== 'object') return;
        const item = entry as Record<string, unknown>;
        const val = (item.value ?? {}) as Record<string, unknown>;
        if (item.from_name === 'species' && Array.isArray(val.choices) && val.choices[0]) {
          lsGtSpecies = val.choices[0];
        } else if (item.from_name === 'symptoms' && Array.isArray(val.choices)) {
          lsSymptoms = val.choices.filter(
            (c): c is SymptomTag => typeof c === 'string' && VALID_SYMPTOMS.has(c as SymptomTag)
          );
        } else if (item.type === 'rectanglelabels') {
          const labels = Array.isArray(val.rectanglelabels) ? val.rectanglelabels : [];
          const labelName = String(
            labels[0] ?? 'Foliage'
          ) as AnnotationTask['boxes'][number]['label'];
          const x = Number(val.x ?? 0) / 100;
          const y = Number(val.y ?? 0) / 100;
          const w = Number(val.width ?? 0) / 100;
          const h = Number(val.height ?? 0) / 100;
          if (![x, y, w, h].some(Number.isNaN) && w > 0 && h > 0) {
            lsBoxes.push({
              id: typeof item.id === 'string' ? item.id : `ls-box-${idx}-${bIdx}`,
              label: VALID_BBOX_LABELS.has(labelName) ? labelName : 'Foliage',
              x: +Math.min(1, Math.max(0, x)).toFixed(4),
              y: +Math.min(1, Math.max(0, y)).toFixed(4),
              width: +Math.min(1, Math.max(0.01, w)).toFixed(4),
              height: +Math.min(1, Math.max(0.01, h)).toFixed(4),
              source: 'human',
            });
          }
        }
      });
    }

    const sampleId = String(
      lsData?.sample_id ??
        raw.sampleId ??
        raw.sample_id ??
        raw.id ??
        `${filename.replace(/\.[^.]+$/, '')}-${idx + 1}`
    ).trim();

    const predRaw =
      lsPredSpecies ?? raw.predictedSpecies ?? raw.predicted_species ?? raw.prediction;
    const gtRaw =
      lsGtSpecies ??
      raw.groundTruthSpeciesId ??
      raw.ground_truth_species ??
      raw.ground_truth ??
      raw.species_id ??
      raw.label ??
      raw.species;
    const confRaw =
      lsPredScore !== undefined
        ? lsPredScore
        : Number(raw.confidence_pct ?? raw.confidence ?? raw.score ?? 0);

    const predSp =
      predRaw !== undefined && predRaw !== '' ? speciesIdFromLegacyIndex(predRaw) : null;
    const gtSp = gtRaw !== undefined && gtRaw !== '' ? speciesIdFromLegacyIndex(gtRaw) : null;

    const rawSplit = String(lsData?.split ?? raw.split ?? 'unassigned').toLowerCase();
    const split: DatasetSplit =
      rawSplit === 'train' || rawSplit === 'val' || rawSplit === 'test'
        ? rawSplit
        : 'unassigned';

    const rawStatus = String(raw.status ?? '').toLowerCase() as TaskStatus;
    const status: TaskStatus = VALID_STATUSES.has(rawStatus)
      ? rawStatus
      : gtSp
        ? 'labeled'
        : 'unlabeled';

    const rawQuality = String(raw.qualityIssue ?? raw.quality_issue ?? 'none') as QualityIssueTag;
    const qualityIssue: QualityIssueTag = VALID_QUALITY_ISSUES.has(rawQuality)
      ? rawQuality
      : 'none';

    let symptomTags: SymptomTag[] = lsSymptoms;
    if (symptomTags.length === 0) {
      if (Array.isArray(raw.symptomTags)) {
        symptomTags = raw.symptomTags.filter(
          (s): s is SymptomTag => typeof s === 'string' && VALID_SYMPTOMS.has(s as SymptomTag)
        );
      } else if (typeof raw.symptom_tags === 'string' && raw.symptom_tags.trim()) {
        symptomTags = raw.symptom_tags
          .split(/[;,]/)
          .map((s) => s.trim())
          .filter((s): s is SymptomTag => VALID_SYMPTOMS.has(s as SymptomTag));
      }
    }
    if (symptomTags.length === 0) symptomTags = ['Healthy'];

    const boxes: AnnotationTask['boxes'] =
      lsBoxes.length > 0
        ? lsBoxes
        : Array.isArray(raw.boxes)
          ? (raw.boxes as AnnotationTask['boxes'])
          : parseYoloBoxesString(raw.yolo_boxes_cx_cy_w_h, idx);

    const rawDisease = String(
      lsData?.disease_label ?? raw.diseaseLabel ?? raw.disease_label ?? raw.disease ?? ''
    ).trim();
    const validDiseaseIds = new Set(['healthy', ...DISEASE_LIBRARY.map((d) => d.id)]);
    const diseaseLabel = validDiseaseIds.has(rawDisease) ? rawDisease : undefined;

    const rawOrigin = String(raw.dataOrigin ?? raw.data_origin ?? '').toLowerCase() as DataOrigin;
    const validOrigins = new Set<DataOrigin>([
      'measured',
      'observed',
      'literature_supported',
      'inferred',
      'predicted',
      'synthetic',
      'unknown',
    ]);
    const dataOrigin: DataOrigin = validOrigins.has(rawOrigin) ? rawOrigin : 'observed';

    return {
      id: `imp-${batchStamp}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      sampleId,
      source: 'file-import',
      dataOrigin,
      plantInstanceId: String(raw.plant_instance_id ?? raw.plantInstanceId ?? '').trim() || undefined,
      clusterId: String(raw.cluster_id ?? raw.clusterId ?? '').trim() || undefined,
      humanReviewed: Boolean(raw.human_reviewed ?? raw.humanReviewed ?? false),
      rightsReview:
        raw.rights_review === 'approved' || raw.rightsReview === 'approved'
          ? 'approved'
          : raw.rights_review === 'rejected' || raw.rightsReview === 'rejected'
            ? 'rejected'
            : 'unreviewed',
      domain:
        raw.domain === 'indoor' || raw.domain === 'outdoor'
          ? raw.domain
          : 'unknown',
      originalPhoto: Boolean(raw.original ?? raw.originalPhoto ?? false),
      sourceUrl: String(raw.source_url ?? raw.sourceUrl ?? '').trim() || undefined,
      creator: String(raw.creator ?? '').trim() || undefined,
      license: String(raw.license ?? '').trim() || undefined,
      proposalStatus: 'none',
      captureContext: String(
        lsData?.capture_context ?? raw.captureContext ?? raw.context ?? `Imported from ${filename}`
      ),
      split,
      status,
      qualityIssue,
      preAnnotation: predSp
        ? {
            speciesId: predSp,
            confidence: Number.isNaN(confRaw) ? 0 : Math.min(100, Math.max(0, confRaw)),
            modelVersion: String(
              lsPredVersion ?? raw.modelVersion ?? raw.model_version ?? 'imported-model'
            ),
          }
        : null,
      groundTruthSpeciesId: gtSp,
      diseaseLabel,
      diseaseSeverity: diseaseLabel && diseaseLabel !== 'healthy' ? 'moderate' : 'none',
      symptomTags,
      boxes,
      annotatorNote: String(raw.notes ?? raw.annotatorNote ?? ''),
      createdAt: now,
      annotatedAt: gtSp ? now : null,
      revisionCount: gtSp ? 1 : 0,
    };
  };

  try {
    if (filename.toLowerCase().endsWith('.csv')) {
      const rows = parseCsvRows(trimmed);
      if (rows.length < 2) {
        return { tasks: [], error: 'CSV requires a header row and at least one data row.' };
      }
      const headers = rows[0].map((h) => h.trim());
      const tasks: AnnotationTask[] = [];
      for (let i = 1; i < rows.length; i++) {
        const cols = rows[i];
        const rowObj: Record<string, unknown> = {};
        headers.forEach((h, idx) => {
          rowObj[h] = cols[idx] ?? '';
        });
        tasks.push(normalizeRecord(rowObj, i - 1));
      }
      return { tasks, error: null };
    }

    if (filename.toLowerCase().endsWith('.jsonl')) {
      const lines = trimmed.split(/\r?\n/).filter(Boolean);
      const tasks = lines.map((line, i) =>
        normalizeRecord(JSON.parse(line) as Record<string, unknown>, i)
      );
      return { tasks, error: null };
    }

    const parsed = JSON.parse(trimmed);
    const list: unknown[] = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.tasks)
        ? parsed.tasks
        : [];
    if (list.length === 0) {
      return {
        tasks: [],
        error: 'JSON must be an array of task objects or an object containing a "tasks" array.',
      };
    }
    const tasks = list
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item, idx) => normalizeRecord(item, idx));
    return { tasks, error: null };
  } catch (err) {
    return {
      tasks: [],
      error: `Could not parse ${filename}: ${err instanceof Error ? err.message : 'invalid format'}.`,
    };
  }
}

/**
 * PeteyPlant Downstream Export Contract (Phase 6 — exact parity with PeteyPlant/backend/lens_pipeline/manifest.py @ 8ec780c)
 */
export const PETEYPLANT_TAXONOMY_VERSION = 'petey-lens-1';

export function mapSpeciesToPeteyPlantKey(speciesId: string | null | undefined): string {
  if (!speciesId || speciesId === UNKNOWN_SPECIES_ID) return '__unknown__';
  const profile = getBotanicalProfile(speciesId);
  return profile.peteyPlantTaxonKey || '__unknown__';
}

export function mapSymptomsToPeteyPlantTernary(tags: SymptomTag[]): PeteyPlantSymptomMap {
  const has = (tag: SymptomTag) => tags.includes(tag);
  const chlorosis = has('Yellowing');
  const necrosis = has('Brown tips') || has('Leaf scorch');
  const spotsRot = has('Root rot cue');
  const wilting = has('Wilting');
  const pests = has('Pests');
  const anySymptom = chlorosis || necrosis || spotsRot || wilting || pests;
  const explicitlyHealthy = has('Healthy') && !anySymptom;

  return {
    healthy: anySymptom ? 0 : explicitlyHealthy ? 1 : -1,
    chlorosis_yellowing: chlorosis ? 1 : explicitlyHealthy ? 0 : -1,
    necrosis_brown_tips_edges: necrosis ? 1 : explicitlyHealthy ? 0 : -1,
    spots_lesions_rot: spotsRot ? 1 : explicitlyHealthy ? 0 : -1,
    wilting_turgor_loss: wilting ? 1 : explicitlyHealthy ? 0 : -1,
    pest_damage_signs: pests ? 1 : explicitlyHealthy ? 0 : -1,
    etiolation_light_stress: explicitlyHealthy ? 0 : -1,
    mechanical_or_senescence: explicitlyHealthy ? 0 : -1,
  };
}

export interface PeteyPlantManifestAuditResult {
  ok: boolean;
  releaseBlocked: boolean;
  taxonomyVersion: string;
  totalInspected: number;
  eligibleCount: number;
  blockedCount: number;
  syntheticExcludedCount: number;
  splitCounts: { train: number; val: number; test: number };
  leakagePlantInstances: string[];
  leakageClusters: string[];
  blockers: string[];
  eligibleRows: Array<Record<string, unknown>>;
}

export function auditPeteyPlantManifest(
  tasks: AnnotationTask[]
): PeteyPlantManifestAuditResult {
  const blockers: string[] = [];
  let syntheticExcludedCount = 0;
  let blockedCount = 0;

  const missingRights: string[] = [];
  const missingAttribution: string[] = [];
  const missingOriginal: string[] = [];
  const missingGroupingIds: string[] = [];
  const unreviewedEvalRows: string[] = [];
  const nonIndoorEvalRows: string[] = [];
  const unassignedOrUnlabeled: string[] = [];
  const pendingProposals: string[] = [];

  const plantSplits = new Map<string, Set<string>>();
  const clusterSplits = new Map<string, Set<string>>();
  const splitCounts = { train: 0, val: 0, test: 0 };
  const eligibleRows: Array<Record<string, unknown>> = [];

  for (const t of tasks) {
    if (t.source === 'fixture-batch' || t.dataOrigin === 'synthetic') {
      syntheticExcludedCount++;
      blockedCount++;
      continue;
    }

    if (t.proposalStatus === 'pending_human_approval') {
      pendingProposals.push(t.sampleId);
      blockedCount++;
      continue;
    }

    if (t.status !== 'labeled' || !t.groundTruthSpeciesId || t.split === 'unassigned') {
      unassignedOrUnlabeled.push(t.sampleId);
      blockedCount++;
      continue;
    }

    let rowFailed = false;
    if (t.rightsReview !== 'approved') {
      missingRights.push(t.sampleId);
      rowFailed = true;
    }
    if (!t.sourceUrl?.trim() || !t.creator?.trim() || !t.license?.trim()) {
      missingAttribution.push(t.sampleId);
      rowFailed = true;
    }
    if (!t.originalPhoto) {
      missingOriginal.push(t.sampleId);
      rowFailed = true;
    }
    if (!t.plantInstanceId?.trim() || !t.clusterId?.trim()) {
      missingGroupingIds.push(t.sampleId);
      rowFailed = true;
    }
    if ((t.split === 'val' || t.split === 'test') && !t.humanReviewed) {
      unreviewedEvalRows.push(t.sampleId);
      rowFailed = true;
    }
    if ((t.split === 'val' || t.split === 'test') && t.domain !== 'indoor') {
      nonIndoorEvalRows.push(t.sampleId);
      rowFailed = true;
    }

    if (rowFailed) {
      blockedCount++;
      continue;
    }

    const plantId = t.plantInstanceId!.trim();
    const clusterId = t.clusterId!.trim();
    const pSet = plantSplits.get(plantId) ?? new Set<string>();
    pSet.add(t.split);
    plantSplits.set(plantId, pSet);

    const cSet = clusterSplits.get(clusterId) ?? new Set<string>();
    cSet.add(t.split);
    clusterSplits.set(clusterId, cSet);

    splitCounts[t.split]++;
    const symptoms = mapSymptomsToPeteyPlantTernary(t.symptomTags);
    eligibleRows.push({
      id: t.sampleId,
      path: t.imageFileName?.trim() || `${t.sampleId}.jpg`,
      source_url: t.sourceUrl!.trim(),
      creator: t.creator!.trim(),
      license: t.license!.trim(),
      rights_review: 'approved',
      source_id: t.source,
      plant_instance_id: plantId,
      cluster_id: clusterId,
      split: t.split,
      species_id: mapSpeciesToPeteyPlantKey(t.groundTruthSpeciesId),
      domain: t.domain ?? 'unknown',
      original: true,
      human_reviewed: Boolean(t.humanReviewed),
      symptoms,
    });
  }

  const leakagePlantInstances: string[] = [];
  for (const [pid, splits] of plantSplits.entries()) {
    if (splits.size > 1) leakagePlantInstances.push(pid);
  }
  const leakageClusters: string[] = [];
  for (const [cid, splits] of clusterSplits.entries()) {
    if (splits.size > 1) leakageClusters.push(cid);
  }

  if (syntheticExcludedCount > 0) {
    blockers.push(
      `${syntheticExcludedCount} synthetic fixture rows hard-blocked (synthetic data cannot enter PeteyPlant Gold manifests).`
    );
  }
  if (pendingProposals.length > 0) {
    blockers.push(
      `${pendingProposals.length} agent-proposed tasks awaiting mandatory human adjudication.`
    );
  }
  if (missingRights.length > 0) {
    blockers.push(
      `${missingRights.length} real records lack rights_review="approved".`
    );
  }
  if (missingAttribution.length > 0) {
    blockers.push(
      `${missingAttribution.length} real records lack required attribution (source_url, creator, license).`
    );
  }
  if (missingOriginal.length > 0) {
    blockers.push(
      `${missingOriginal.length} real records are not verified original photographs (original=true required).`
    );
  }
  if (missingGroupingIds.length > 0) {
    blockers.push(
      `${missingGroupingIds.length} real records lack plant_instance_id or cluster_id for grouped leakage checks.`
    );
  }
  if (unreviewedEvalRows.length > 0) {
    blockers.push(
      `${unreviewedEvalRows.length} val/test rows lack human_reviewed=true.`
    );
  }
  if (nonIndoorEvalRows.length > 0) {
    blockers.push(
      `${nonIndoorEvalRows.length} val/test rows do not have domain="indoor".`
    );
  }
  if (leakagePlantInstances.length > 0) {
    blockers.push(
      `Cross-split plant_instance_id leakage detected on ${leakagePlantInstances.length} physical plants (${leakagePlantInstances.slice(0, 5).join(', ')}).`
    );
  }
  if (leakageClusters.length > 0) {
    blockers.push(
      `Cross-split cluster_id duplicate leakage detected on ${leakageClusters.length} clusters (${leakageClusters.slice(0, 5).join(', ')}).`
    );
  }
  if (eligibleRows.length === 0) {
    blockers.push(
      'Zero PeteyPlant-eligible real indoor records exist. Collect rights-approved, human-reviewed original photographs across train/val/test.'
    );
  } else {
    if (splitCounts.train === 0) blockers.push('Missing eligible rows in train split.');
    if (splitCounts.val === 0) blockers.push('Missing eligible indoor human-reviewed rows in val split.');
    if (splitCounts.test === 0) blockers.push('Missing eligible indoor human-reviewed rows in test split.');
  }

  // Ensure every row satisfies the exact 8 ternary PeteyPlant SYMPTOMS keys without healthy==1 conflict
  for (const row of eligibleRows) {
    const syms = row.symptoms as PeteyPlantSymptomMap;
    const keysOk = PETEYPLANT_SYMPTOM_KEYS.every((k) => k in syms);
    const conflict =
      syms.healthy === 1 &&
      PETEYPLANT_SYMPTOM_KEYS.some((k) => k !== 'healthy' && syms[k] === 1);
    if (!keysOk || conflict) {
      blockers.push(`Symptom schema conflict on row ${String(row.id)}.`);
      break;
    }
  }

  const ok =
    eligibleRows.length > 0 &&
    splitCounts.train > 0 &&
    splitCounts.val > 0 &&
    splitCounts.test > 0 &&
    leakagePlantInstances.length === 0 &&
    leakageClusters.length === 0 &&
    missingRights.length === 0 &&
    missingAttribution.length === 0 &&
    missingOriginal.length === 0 &&
    missingGroupingIds.length === 0 &&
    unreviewedEvalRows.length === 0 &&
    nonIndoorEvalRows.length === 0 &&
    pendingProposals.length === 0;

  return {
    ok,
    releaseBlocked: !ok,
    taxonomyVersion: PETEYPLANT_TAXONOMY_VERSION,
    totalInspected: tasks.length,
    eligibleCount: eligibleRows.length,
    blockedCount,
    syntheticExcludedCount,
    splitCounts,
    leakagePlantInstances,
    leakageClusters,
    blockers,
    eligibleRows,
  };
}

export function buildPeteyPlantManifestJsonl(tasks: AnnotationTask[]): {
  audit: PeteyPlantManifestAuditResult;
  jsonl: string;
} {
  const audit = auditPeteyPlantManifest(tasks);
  const jsonl = audit.eligibleRows.map((row) => JSON.stringify(row)).join('\n');
  return { audit, jsonl };
}

/**
 * Configurable Data Quality Intelligence Scanner (Section 09)
 * Classifies findings into blocking, review_required, and informational queues.
 */
export interface QualityFinding {
  id: string;
  sampleId: string;
  ruleCode: string;
  severity: 'blocking' | 'review_required' | 'informational';
  summary: string;
}

export function runDataQualityAudit(tasks: AnnotationTask[]): {
  blockingCount: number;
  reviewRequiredCount: number;
  informationalCount: number;
  findings: QualityFinding[];
} {
  const findings: QualityFinding[] = [];
  const plantSplits = new Map<string, Set<string>>();
  const validSpeciesIds = new Set(ALL_SPECIES_WITH_UNKNOWN.map((s) => s.id));

  for (const t of tasks) {
    if (t.plantInstanceId && t.split !== 'unassigned') {
      const s = plantSplits.get(t.plantInstanceId) ?? new Set<string>();
      s.add(t.split);
      plantSplits.set(t.plantInstanceId, s);
    }

    if (t.dataOrigin === 'synthetic' || t.source === 'fixture-batch') {
      findings.push({
        id: `dq-syn-${t.id}`,
        sampleId: t.sampleId,
        ruleCode: 'DQ-SYNTHETIC-CONTAMINATION',
        severity: 'blocking',
        summary: 'Synthetic fixture record — strictly blocked from Gold PeteyPlant release manifests.',
      });
    }

    if (t.groundTruthSpeciesId && !validSpeciesIds.has(t.groundTruthSpeciesId)) {
      findings.push({
        id: `dq-tax-${t.id}`,
        sampleId: t.sampleId,
        ruleCode: 'DQ-INVALID-TAXONOMY',
        severity: 'blocking',
        summary: `Species ID "${t.groundTruthSpeciesId}" is not in the canonical taxonomy registry.`,
      });
    }

    if (t.proposalStatus === 'pending_human_approval') {
      findings.push({
        id: `dq-prop-${t.id}`,
        sampleId: t.sampleId,
        ruleCode: 'DQ-UNREVIEWED-AI-PROPOSAL',
        severity: 'review_required',
        summary: `Agent proposal (${t.proposedSpeciesId ?? 'unassigned'}) awaits human adjudication.`,
      });
    }

    if (t.source !== 'fixture-batch' && t.rightsReview !== 'approved') {
      findings.push({
        id: `dq-rights-${t.id}`,
        sampleId: t.sampleId,
        ruleCode: 'DQ-MISSING-USAGE-RIGHTS',
        severity: 'blocking',
        summary: 'Real specimen record lacks verified rights_review="approved" and source attribution.',
      });
    }

    if (
      t.sensorSnapshot &&
      t.sensorSnapshot.volumetricWaterContentPct == null
    ) {
      findings.push({
        id: `dq-cal-${t.id}`,
        sampleId: t.sampleId,
        ruleCode: 'DQ-UNCALIBRATED-MOISTURE',
        severity: 'informational',
        summary: 'Moisture reading is an uncalibrated raw probe index (%) — gravimetric VWC calibration pending (RT-01).',
      });
    }

    if (
      t.groundTruthSpeciesId &&
      t.preAnnotation &&
      t.groundTruthSpeciesId !== t.preAnnotation.speciesId
    ) {
      findings.push({
        id: `dq-dis-${t.id}`,
        sampleId: t.sampleId,
        ruleCode: 'DQ-SPECIES-DISAGREEMENT',
        severity: 'review_required',
        summary: `Label disagreement: model predicted ${t.preAnnotation.speciesId} (${t.preAnnotation.confidence}%) vs. assigned ${t.groundTruthSpeciesId}.`,
      });
    }

    for (const box of t.boxes) {
      if (box.width <= 0 || box.height <= 0 || box.x < 0 || box.y < 0 || box.x + box.width > 1.01 || box.y + box.height > 1.01) {
        findings.push({
          id: `dq-box-${t.id}-${box.id}`,
          sampleId: t.sampleId,
          ruleCode: 'DQ-INVALID-BBOX',
          severity: 'blocking',
          summary: `Normalized bounding box (${box.label}) falls outside [0, 1] image bounds.`,
        });
      }
    }
  }

  for (const [plantId, splits] of plantSplits.entries()) {
    if (splits.size > 1) {
      findings.push({
        id: `dq-leak-${plantId}`,
        sampleId: plantId,
        ruleCode: 'DQ-CROSS-SPLIT-LEAKAGE',
        severity: 'blocking',
        summary: `Physical plant instance "${plantId}" appears across multiple splits (${Array.from(splits).join(', ')}).`,
      });
    }
  }

  let blockingCount = 0;
  let reviewRequiredCount = 0;
  let informationalCount = 0;
  for (const f of findings) {
    if (f.severity === 'blocking') blockingCount++;
    else if (f.severity === 'review_required') reviewRequiredCount++;
    else informationalCount++;
  }

  return {
    blockingCount,
    reviewRequiredCount,
    informationalCount,
    findings: findings.slice(0, 500),
  };
}

/**
 * Exporters for real ML workflows: Label Studio JSON, COCO JSON, and YOLO/CSV Manifest.
 */
export function buildLabelStudioExport(tasks: AnnotationTask[]) {
  return tasks.map((t, index) => ({
    id: index + 1,
    inner_id: t.id,
    data: {
      sample_id: t.sampleId,
      data_origin: t.dataOrigin ?? (t.source === 'fixture-batch' ? 'synthetic' : 'observed'),
      plant_instance_id: t.plantInstanceId ?? null,
      cluster_id: t.clusterId ?? null,
      human_reviewed: Boolean(t.humanReviewed),
      rights_review: t.rightsReview ?? 'unreviewed',
      domain: t.domain ?? 'unknown',
      capture_context: t.captureContext,
      split: t.split,
      source: t.source,
    },
    predictions: t.preAnnotation
      ? [
          {
            model_version: t.preAnnotation.modelVersion,
            score: t.preAnnotation.confidence / 100,
            result: [
              {
                from_name: 'species',
                to_name: 'specimen',
                type: 'choices',
                value: { choices: [t.preAnnotation.speciesId] },
              },
            ],
          },
        ]
      : [],
    annotations:
      t.status === 'labeled' && t.groundTruthSpeciesId
        ? [
            {
              created_at: t.annotatedAt ?? t.createdAt,
              lead_time: t.annotationDurationMs ? t.annotationDurationMs / 1000 : undefined,
              result: [
                {
                  from_name: 'species',
                  to_name: 'specimen',
                  type: 'choices',
                  value: { choices: [t.groundTruthSpeciesId] },
                },
                {
                  from_name: 'symptoms',
                  to_name: 'specimen',
                  type: 'choices',
                  value: { choices: t.symptomTags },
                },
                ...t.boxes.map((b) => ({
                  id: b.id,
                  from_name: 'roi_boxes',
                  to_name: 'specimen',
                  type: 'rectanglelabels',
                  value: {
                    x: +(b.x * 100).toFixed(2),
                    y: +(b.y * 100).toFixed(2),
                    width: +(b.width * 100).toFixed(2),
                    height: +(b.height * 100).toFixed(2),
                    rectanglelabels: [b.label],
                  },
                })),
              ],
            },
          ]
        : [],
  }));
}

export function buildCocoExport(tasks: AnnotationTask[]) {
  const categories = [
    ...SPECIES_REGISTRY.map((s, idx) => ({
      id: idx + 1,
      name: s.id,
      peteyplant_taxon_key: getBotanicalProfile(s.id).peteyPlantTaxonKey,
      supercategory: 'houseplant',
      display_name: s.commonName,
    })),
    {
      id: SPECIES_REGISTRY.length + 1,
      name: UNKNOWN_SPECIES_ID,
      peteyplant_taxon_key: '__unknown__',
      supercategory: 'houseplant',
      display_name: 'Unknown species',
    },
  ];
  const catIdBySpecies = new Map(categories.map((c) => [c.name, c.id]));

  const images: Array<Record<string, unknown>> = [];
  const annotations: Array<Record<string, unknown>> = [];
  let annId = 1;

  tasks.forEach((t, idx) => {
    const imgId = idx + 1;
    const width = 460;
    const height = 340;
    images.push({
      id: imgId,
      file_name: t.imageFileName ?? `${t.sampleId}.jpg`,
      width,
      height,
      split: t.split,
      source: t.source,
      data_origin: t.dataOrigin ?? (t.source === 'fixture-batch' ? 'synthetic' : 'observed'),
      human_reviewed: Boolean(t.humanReviewed),
    });
    if (t.status === 'labeled' && t.groundTruthSpeciesId) {
      const catId = catIdBySpecies.get(t.groundTruthSpeciesId) ?? categories.length;
      if (t.boxes.length === 0) {
        annotations.push({
          id: annId++,
          image_id: imgId,
          category_id: catId,
          bbox: [0, 0, width, height],
          area: width * height,
          iscrowd: 0,
          attributes: { symptoms: t.symptomTags, full_frame_classification: true },
        });
      } else {
        for (const b of t.boxes) {
          const bx = +(b.x * width).toFixed(1);
          const by = +(b.y * height).toFixed(1);
          const bw = +(b.width * width).toFixed(1);
          const bh = +(b.height * height).toFixed(1);
          annotations.push({
            id: annId++,
            image_id: imgId,
            category_id: catId,
            bbox: [bx, by, bw, bh],
            area: +(bw * bh).toFixed(1),
            iscrowd: 0,
            attributes: { roi_label: b.label, symptoms: t.symptomTags },
          });
        }
      }
    }
  });

  return {
    info: {
      description: 'PeteyCare Lab — COCO Vision Export (check data_origin before training)',
      date_created: new Date().toISOString(),
    },
    categories,
    images,
    annotations,
  };
}

export function buildYoloCsvExport(tasks: AnnotationTask[]): string {
  const header = [
    'sample_id',
    'data_origin',
    'human_reviewed',
    'rights_review',
    'plant_instance_id',
    'cluster_id',
    'split',
    'status',
    'source',
    'ground_truth_species',
    'predicted_species',
    'confidence_pct',
    'disease_label',
    'bottom_stone_layer',
    'carbon_material',
    'symptom_tags',
    'quality_issue',
    'yolo_boxes_cx_cy_w_h',
  ];

  const rows = tasks.map((t) => {
    const yoloStr = t.boxes
      .map((b) => {
        const cx = (b.x + b.width / 2).toFixed(4);
        const cy = (b.y + b.height / 2).toFixed(4);
        const w = b.width.toFixed(4);
        const h = b.height.toFixed(4);
        return `${b.label}:${cx} ${cy} ${w} ${h}`;
      })
      .join(' | ');

    const cols = [
      t.sampleId,
      t.dataOrigin ?? (t.source === 'fixture-batch' ? 'synthetic' : 'observed'),
      String(Boolean(t.humanReviewed)),
      t.rightsReview ?? 'unreviewed',
      t.plantInstanceId ?? '',
      t.clusterId ?? '',
      t.split,
      t.status,
      t.source,
      t.groundTruthSpeciesId ?? '',
      t.preAnnotation?.speciesId ?? '',
      t.preAnnotation ? String(t.preAnnotation.confidence) : '',
      t.diseaseLabel ?? '',
      t.substrateMeta ? String(t.substrateMeta.hasStoneLayer) : '',
      t.substrateMeta?.carbonMaterial ?? (t.substrateMeta?.hasCarbonLayer ? 'horticultural_charcoal' : 'none'),
      t.symptomTags.join(';'),
      t.qualityIssue,
      yoloStr,
    ];
    return cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',');
  });

  return [header.join(','), ...rows].join('\n');
}

/**
 * Multimodal Hybrid JSONL Export (Explicitly Tagged as Heuristic Simulation / Distillation Only):
 * Uses canonical physical units (potVolumeL in Litres, potHeightCm in cm) and explicitly declares
 * not_biological_ground_truth: true so rule-generated targets never contaminate verified datasets.
 */
export function buildHybridMultimodalJsonlExport(tasks: AnnotationTask[]): string {
  return tasks
    .map((t) => {
      const spId = t.groundTruthSpeciesId ?? t.preAnnotation?.speciesId ?? UNKNOWN_SPECIES_ID;
      const potVolumeL =
        t.sensorSnapshot?.potVolumeL ??
        (t.sensorSnapshot ? potSizeToVolumeL(t.sensorSnapshot.potSize) : 2.8);
      const potHeightCm =
        t.sensorSnapshot?.potHeightCm ??
        (t.sensorSnapshot ? potSizeToHeightCm(t.sensorSnapshot.potSize) : 16);

      const hybridTarget =
        t.sensorSnapshot && t.substrateMeta
          ? runHybridMultimodalDecision({
              speciesId: spId,
              visionPredictedSpeciesId: t.preAnnotation?.speciesId ?? null,
              visionConfidencePct: t.preAnnotation?.confidence ?? null,
              detectedDiseaseId: t.diseaseLabel ?? 'healthy',
              potVolumeL,
              potHeightCm,
              sensorInput: {
                speciesId: spId,
                moisture: String(t.sensorSnapshot.rawMoistureIndexPct ?? t.sensorSnapshot.moisture),
                temp: String(t.sensorSnapshot.temp),
                humidity: String(t.sensorSnapshot.humidity),
                light:
                  t.sensorSnapshot.light === 'low' ? 'low' : 'bright',
                mix:
                  t.substrateMeta.soilMixType === 'standard-peat'
                    ? 'dense'
                    : t.substrateMeta.soilMixType === 'chunky-aroid' ||
                        t.substrateMeta.soilMixType === 'gritty-succulent'
                      ? 'airy'
                      : 'standard',
                pot: String(potVolumeL),
                drain: t.substrateMeta.hasDrainageHole ? 'yes' : 'no',
                soil:
                  t.sensorSnapshot.moisture <= 25
                    ? 'dry'
                    : t.sensorSnapshot.moisture >= 70
                      ? 'wet'
                      : 'damp',
                symptom: t.symptomTags.includes('Standing water')
                  ? 'standing'
                  : t.symptomTags.includes('Root rot cue')
                    ? 'rot'
                    : t.symptomTags.includes('Wilting')
                      ? 'wilt'
                      : t.symptomTags.includes('Yellowing')
                        ? 'yellow'
                        : t.symptomTags.includes('Pests')
                          ? 'pests'
                          : t.symptomTags.includes('Brown tips')
                            ? 'tips'
                            : 'none',
                age: '18',
                days: String(Math.max(0, Math.round(t.sensorSnapshot.hoursSinceWatered / 24))),
                lens: '',
                inputSource: t.source === 'fixture-batch' ? 'fixture' : 'manual',
                updatedAt: t.createdAt,
              },
              substrate: t.substrateMeta,
            }).fusedDecision
          : null;

      return JSON.stringify({
        sample_id: t.sampleId,
        data_origin: t.dataOrigin ?? (t.source === 'fixture-batch' ? 'synthetic' : 'observed'),
        not_biological_ground_truth: true,
        target_provenance: 'heuristic_simulation_distillation_only',
        human_reviewed: Boolean(t.humanReviewed),
        rights_review: t.rightsReview ?? 'unreviewed',
        plant_instance_id: t.plantInstanceId ?? null,
        cluster_id: t.clusterId ?? null,
        split: t.split,
        status: t.status,
        source: t.source,
        image_ref: t.imageFileName ?? `${t.sampleId}.jpg`,
        has_embedded_photo: Boolean(t.imageDataUrl),
        vision: {
          ground_truth_species: t.groundTruthSpeciesId,
          peteyplant_taxon_key: mapSpeciesToPeteyPlantKey(t.groundTruthSpeciesId),
          predicted_species: t.preAnnotation?.speciesId ?? null,
          confidence_pct: t.preAnnotation?.confidence ?? null,
          disease_hypothesis: t.diseaseLabel ?? null,
          disease_severity: t.diseaseSeverity ?? 'none',
          symptom_tags: t.symptomTags,
          roi_boxes: t.boxes.map((b) => ({
            label: b.label,
            xywh_norm: [b.x, b.y, b.width, b.height],
          })),
        },
        substrate_hydrology: t.substrateMeta ?? null,
        plant_telemetry: t.sensorSnapshot
          ? {
              ...t.sensorSnapshot,
              potVolumeL,
              potHeightCm,
              rawMoistureIndexPct: t.sensorSnapshot.rawMoistureIndexPct ?? t.sensorSnapshot.moisture,
              volumetricWaterContentPct: t.sensorSnapshot.volumetricWaterContentPct ?? null,
            }
          : null,
        heuristic_distillation_target: hybridTarget
          ? {
              action: hybridTarget.action,
              urgency: hybridTarget.urgency,
              water_ml: hybridTarget.waterMl,
              water_placement: hybridTarget.waterPlacement,
              override_applied: hybridTarget.overrideApplied,
            }
          : null,
      });
    })
    .join('\n');
}

export interface ClassMetricRow {
  speciesId: string;
  commonName: string;
  support: number;
  precisionPct: number | null;
  recallPct: number | null;
  f1Pct: number | null;
}

export interface DatasetAnalyticsSummary {
  total: number;
  labeled: number;
  review: number;
  unlabeled: number;
  syntheticCount: number;
  humanVerifiedCount: number;
  pendingProposalCount: number;
  peteyPlantReleaseEligibleCount: number;
  independentPlantInstanceCount: number;
  totalWithGroundTruth: number;
  totalBoxes: number;
  withPhotosCount: number;
  withTelemetryCount: number;
  withDrainedUniformMixCount: number;
  comparable: number;
  agreements: number;
  agreementPct: number | null;
  diseaseComparable: number;
  diseaseAgreementPct: number | null;
  avgLeadTimeSec: number | null;
  classDistribution: Record<
    string,
    { total: number; train: number; val: number; test: number; unassigned: number }
  >;
  diseaseCounts: Record<string, number>;
  perClassMetrics: ClassMetricRow[];
  maxClassCount: number;
  imbalanceRatio: number | null;
  confusion: Record<string, Record<string, number>>;
  buckets: Array<{ label: string; min: number; max: number; total: number; correct: number }>;
  leakageSamples: string[];
  gateStats: {
    threshold: number;
    eligible: number;
    accepted: number;
    coveragePct: number | null;
    precisionPct: number | null;
    acceptedErrors: number;
  };
}

/**
 * Shared analytics kernel used by both the React UI (DatasetAnalyticsPanel)
 * and the MCP Server (`get_dataset_analytics` tool).
 * Explicitly separates synthetic fixtures from human-verified real specimens.
 */
export function computeDatasetAnalytics(
  tasks: AnnotationTask[],
  gateThreshold = 70
): DatasetAnalyticsSummary {
  const total = tasks.length;
  let labeled = 0;
  let review = 0;
  let unlabeled = 0;
  let syntheticCount = 0;
  let humanVerifiedCount = 0;
  let pendingProposalCount = 0;
  let totalWithGroundTruth = 0;
  let totalBoxes = 0;
  let withPhotosCount = 0;
  let withTelemetryCount = 0;
  let withDrainedUniformMixCount = 0;
  let comparable = 0;
  let agreements = 0;
  let diseaseComparable = 0;
  let diseaseAgreements = 0;
  let totalDurationMs = 0;
  let durationSamples = 0;

  const uniquePlantInstances = new Set<string>();

  const classDistribution: DatasetAnalyticsSummary['classDistribution'] = {};
  ALL_SPECIES_WITH_UNKNOWN.forEach((s) => {
    classDistribution[s.id] = { total: 0, train: 0, val: 0, test: 0, unassigned: 0 };
  });

  const diseaseCounts: Record<string, number> = { healthy: 0 };
  DISEASE_LIBRARY.forEach((d) => {
    diseaseCounts[d.id] = 0;
  });

  const confusion: Record<string, Record<string, number>> = {};
  SPECIES_REGISTRY.forEach((actual) => {
    confusion[actual.id] = {};
    SPECIES_REGISTRY.forEach((pred) => {
      confusion[actual.id][pred.id] = 0;
    });
  });

  const buckets = [
    { label: '0–49%', min: 0, max: 50, total: 0, correct: 0 },
    { label: '50–69%', min: 50, max: 70, total: 0, correct: 0 },
    { label: '70–84%', min: 70, max: 85, total: 0, correct: 0 },
    { label: '85–100%', min: 85, max: 101, total: 0, correct: 0 },
  ];

  const splitsByGroup = new Map<string, Set<string>>();

  let gateEligible = 0;
  let gateAccepted = 0;
  let gateAcceptedErrors = 0;

  for (const t of tasks) {
    const isSynthetic = t.source === 'fixture-batch' || t.dataOrigin === 'synthetic';
    if (isSynthetic) syntheticCount++;
    if (!isSynthetic && t.humanReviewed && t.status === 'labeled') humanVerifiedCount++;
    if (t.proposalStatus === 'pending_human_approval') pendingProposalCount++;
    if (t.plantInstanceId && !isSynthetic) uniquePlantInstances.add(t.plantInstanceId);

    totalBoxes += t.boxes.length;
    if (t.imageDataUrl) withPhotosCount++;
    if (t.sensorSnapshot) withTelemetryCount++;
    if (t.substrateMeta?.hasDrainageHole && !t.substrateMeta.hasStoneLayer) {
      withDrainedUniformMixCount++;
    }
    if (t.status === 'labeled') labeled++;
    else if (t.status === 'review') review++;
    else if (t.status === 'unlabeled') unlabeled++;

    if (t.annotationDurationMs && t.annotationDurationMs > 0) {
      totalDurationMs += t.annotationDurationMs;
      durationSamples++;
    }

    if (t.split !== 'unassigned') {
      const groupKey = t.plantInstanceId || t.sampleId;
      const set = splitsByGroup.get(groupKey) ?? new Set<string>();
      set.add(t.split);
      splitsByGroup.set(groupKey, set);
    }

    if (t.diseaseLabel && t.diseaseLabel in diseaseCounts) {
      diseaseCounts[t.diseaseLabel]++;
      if (t.preAnnotation?.predictedDiseaseId) {
        diseaseComparable++;
        if (t.preAnnotation.predictedDiseaseId === t.diseaseLabel) diseaseAgreements++;
      }
    }

    if (t.groundTruthSpeciesId) {
      totalWithGroundTruth++;
      const entry = classDistribution[t.groundTruthSpeciesId];
      if (entry) {
        entry.total++;
        entry[t.split]++;
      }

      if (t.preAnnotation) {
        comparable++;
        gateEligible++;
        const isCorrect = t.groundTruthSpeciesId === t.preAnnotation.speciesId;
        if (isCorrect) agreements++;

        if (t.preAnnotation.confidence >= gateThreshold) {
          gateAccepted++;
          if (!isCorrect) gateAcceptedErrors++;
        }

        if (
          confusion[t.groundTruthSpeciesId] &&
          t.preAnnotation.speciesId in confusion[t.groundTruthSpeciesId]
        ) {
          confusion[t.groundTruthSpeciesId][t.preAnnotation.speciesId]++;
        }

        const conf = t.preAnnotation.confidence;
        const b = buckets.find((bk) => conf >= bk.min && conf < bk.max);
        if (b) {
          b.total++;
          if (isCorrect) b.correct++;
        }
      }
    }
  }

  const manifestAudit = auditPeteyPlantManifest(tasks);

  const perClassMetrics: ClassMetricRow[] = SPECIES_REGISTRY.map((sp) => {
    const tp = confusion[sp.id]?.[sp.id] ?? 0;
    let rowTotal = 0;
    let colTotal = 0;
    for (const other of SPECIES_REGISTRY) {
      rowTotal += confusion[sp.id]?.[other.id] ?? 0;
      colTotal += confusion[other.id]?.[sp.id] ?? 0;
    }
    const precision = colTotal > 0 ? tp / colTotal : null;
    const recall = rowTotal > 0 ? tp / rowTotal : null;
    const f1 =
      precision !== null && recall !== null && precision + recall > 0
        ? (2 * precision * recall) / (precision + recall)
        : null;

    return {
      speciesId: sp.id,
      commonName: sp.commonName,
      support: rowTotal,
      precisionPct: precision !== null ? Math.round(precision * 1000) / 10 : null,
      recallPct: recall !== null ? Math.round(recall * 1000) / 10 : null,
      f1Pct: f1 !== null ? Math.round(f1 * 1000) / 10 : null,
    };
  });

  const leakageSamples: string[] = [];
  for (const [groupKey, splitSet] of splitsByGroup.entries()) {
    if (splitSet.size > 1) leakageSamples.push(groupKey);
  }

  const canonicalCounts = SPECIES_REGISTRY.map(
    (s) => classDistribution[s.id]?.total ?? 0
  );
  const maxClassCount = Math.max(1, ...canonicalCounts);
  const nonZeroCounts = canonicalCounts.filter((c) => c > 0);
  const minNonZeroCount = nonZeroCounts.length > 0 ? Math.min(...nonZeroCounts) : 0;
  const imbalanceRatio =
    minNonZeroCount > 0 ? +(maxClassCount / minNonZeroCount).toFixed(2) : null;

  return {
    total,
    labeled,
    review,
    unlabeled,
    syntheticCount,
    humanVerifiedCount,
    pendingProposalCount,
    peteyPlantReleaseEligibleCount: manifestAudit.eligibleCount,
    independentPlantInstanceCount: uniquePlantInstances.size,
    totalWithGroundTruth,
    totalBoxes,
    withPhotosCount,
    withTelemetryCount,
    withDrainedUniformMixCount,
    comparable,
    agreements,
    agreementPct: comparable > 0 ? Math.round((agreements / comparable) * 1000) / 10 : null,
    diseaseComparable,
    diseaseAgreementPct:
      diseaseComparable > 0 ? Math.round((diseaseAgreements / diseaseComparable) * 1000) / 10 : null,
    avgLeadTimeSec:
      durationSamples > 0 ? Math.round((totalDurationMs / durationSamples / 1000) * 10) / 10 : null,
    classDistribution,
    diseaseCounts,
    perClassMetrics,
    maxClassCount,
    imbalanceRatio,
    confusion,
    buckets,
    leakageSamples,
    gateStats: {
      threshold: gateThreshold,
      eligible: gateEligible,
      accepted: gateAccepted,
      coveragePct: gateEligible > 0 ? Math.round((gateAccepted / gateEligible) * 1000) / 10 : null,
      precisionPct:
        gateAccepted > 0
          ? Math.round(((gateAccepted - gateAcceptedErrors) / gateAccepted) * 1000) / 10
          : null,
      acceptedErrors: gateAcceptedErrors,
    },
  };
}

export function triggerTextDownload(filename: string, content: string, mime = 'text/csv') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
