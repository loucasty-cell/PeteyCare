import {
  CareInput,
  CleaningRecord,
  DetectionRecord,
  FrozenTrial,
  MlEvaluationRecord,
  PlantRecord,
  RuleVersion,
} from '../types/lab';
import {
  createDefaultInput,
  evaluateCare,
  getSpeciesById,
  INPUT_UNITS,
  speciesIdFromLegacyIndex,
  UNKNOWN_SPECIES_ID,
} from '../engine/careEngine';

const KEYS = {
  garden: 'petey-garden',
  active: 'petey-active',
  logs: 'petey-logs',
  scans: 'petey-scans',
  notes: 'petey-notes',
  records: 'petey-records',
  ruleVersion: 'petey-rule-version',
} as const;

export interface StorageNotice {
  id: string;
  severity: 'warning' | 'error';
  message: string;
}

export interface HydratedLabData {
  plants: PlantRecord[];
  activePlantId: string;
  trials: FrozenTrial[];
  detections: DetectionRecord[];
  evaluations: MlEvaluationRecord[];
  cleaningRecords: CleaningRecord[];
  ruleVersion: RuleVersion;
  notices: StorageNotice[];
}

export function createInitialDemoPlants(): PlantRecord[] {
  const now = new Date().toISOString();
  const peteyInput = createDefaultInput('monstera');
  const oliveInput: CareInput = {
    ...createDefaultInput('snake-plant'),
    moisture: '43',
    soil: 'damp',
  };

  return [
    {
      id: 'plant-petey-demo',
      legacyId: 1,
      name: 'Petey',
      isDemo: true,
      speciesId: 'monstera',
      speciesConfirmed: true,
      unresolvedDetectionId: null,
      input: peteyInput,
      createdAt: now,
      lastSpeciesChange: null,
    },
    {
      id: 'plant-olive-demo',
      legacyId: 2,
      name: 'Olive',
      isDemo: true,
      speciesId: 'snake-plant',
      speciesConfirmed: true,
      unresolvedDetectionId: null,
      input: oliveInput,
      createdAt: now,
      lastSpeciesChange: null,
    },
  ];
}

function safeReadRaw(
  key: string,
  notices: StorageNotice[]
): { found: boolean; data: unknown } {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return { found: false, data: null };
    return { found: true, data: JSON.parse(raw) };
  } catch {
    try {
      const corrupt = window.localStorage.getItem(key);
      if (corrupt) {
        window.localStorage.setItem(`${key}-corrupt-backup-${Date.now()}`, corrupt);
      }
    } catch {
      // Ignore secondary storage errors during backup attempt
    }
    notices.push({
      id: `corrupt-${key}-${Date.now()}`,
      severity: 'warning',
      message: `Stored record "${key}" contained malformed JSON. A raw backup copy was preserved in browser storage while defaults were restored.`,
    });
    return { found: false, data: null };
  }
}

function normalizeCareInput(raw: Record<string, unknown> | undefined): CareInput {
  const base = createDefaultInput('monstera');
  if (!raw || typeof raw !== 'object') return base;
  const speciesId =
    typeof raw.speciesId === 'string'
      ? speciesIdFromLegacyIndex(raw.speciesId)
      : speciesIdFromLegacyIndex(raw.species);

  return {
    speciesId,
    moisture: raw.moisture !== undefined && raw.moisture !== null ? String(raw.moisture) : '',
    temp: raw.temp !== undefined && raw.temp !== null ? String(raw.temp) : '',
    humidity: raw.humidity !== undefined && raw.humidity !== null ? String(raw.humidity) : '',
    light: (['', 'bright', 'low', 'direct'].includes(String(raw.light ?? ''))
      ? String(raw.light ?? '')
      : '') as CareInput['light'],
    mix: (['', 'standard', 'airy', 'dense'].includes(String(raw.mix ?? ''))
      ? String(raw.mix ?? '')
      : '') as CareInput['mix'],
    pot: raw.pot !== undefined && raw.pot !== null ? String(raw.pot) : '',
    drain: (['', 'yes', 'no'].includes(String(raw.drain ?? ''))
      ? String(raw.drain ?? '')
      : '') as CareInput['drain'],
    soil: (['', 'dry', 'damp', 'wet'].includes(String(raw.soil ?? ''))
      ? String(raw.soil ?? '')
      : '') as CareInput['soil'],
    symptom: ([
      '',
      'none',
      'standing',
      'rot',
      'wilt',
      'yellow',
      'tips',
      'scorch',
      'pests',
    ].includes(String(raw.symptom ?? ''))
      ? String(raw.symptom ?? '')
      : '') as CareInput['symptom'],
    age: raw.age !== undefined && raw.age !== null ? String(raw.age) : '',
    days: raw.days !== undefined && raw.days !== null ? String(raw.days) : '',
    lens: raw.lens !== undefined && raw.lens !== null ? String(raw.lens) : '',
    inputSource:
      raw.inputSource === 'manual' ||
      raw.inputSource === 'fixture' ||
      raw.inputSource === 'sensor-sim'
        ? raw.inputSource
        : 'migrated',
    updatedAt:
      typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
}

function migratePlants(raw: unknown): PlantRecord[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const migrated: PlantRecord[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const input = normalizeCareInput(obj.input as Record<string, unknown> | undefined);
    const speciesId =
      typeof obj.speciesId === 'string'
        ? speciesIdFromLegacyIndex(obj.speciesId)
        : input.speciesId;
    input.speciesId = speciesId;

    const id =
      typeof obj.id === 'string'
        ? obj.id
        : typeof obj.id === 'number'
          ? `plant-legacy-${obj.id}`
          : `plant-${Date.now()}-${i}`;

    migrated.push({
      id,
      legacyId: typeof obj.id === 'number' ? obj.id : undefined,
      name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : `Plant ${i + 1}`,
      isDemo: Boolean(obj.isDemo),
      speciesId,
      speciesConfirmed:
        typeof obj.speciesConfirmed === 'boolean'
          ? obj.speciesConfirmed
          : speciesId !== UNKNOWN_SPECIES_ID,
      unresolvedDetectionId:
        typeof obj.unresolvedDetectionId === 'string' ? obj.unresolvedDetectionId : null,
      input,
      createdAt:
        typeof obj.createdAt === 'string' ? obj.createdAt : new Date().toISOString(),
      lastSpeciesChange: (obj.lastSpeciesChange as PlantRecord['lastSpeciesChange']) ?? null,
    });
  }
  return migrated.length > 0 ? migrated : null;
}

function migrateTrials(raw: unknown, plants: PlantRecord[]): FrozenTrial[] {
  if (!Array.isArray(raw)) return [];
  const trials: FrozenTrial[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;

    // Modern FrozenTrial format
    if (typeof obj.id === 'string' && obj.inputSnapshot && obj.resultSnapshot) {
      const ft = obj as unknown as FrozenTrial;
      trials.push({
        ...ft,
        units: ft.units ?? INPUT_UNITS,
        fieldValidation: ft.fieldValidation ?? {
          outcome: 'Pending',
          actualAction: '',
          actualAmountMl: '',
          actionTakenAt: '',
          observedFollowUp: '',
          updatedAt: ft.createdAt,
        },
      });
      continue;
    }

    // Legacy app_ee0b092d.js trial format: { date, name, input, r, outcome, observed }
    if (obj.input && typeof obj.input === 'object') {
      const normalizedInput = normalizeCareInput(obj.input as Record<string, unknown>);
      const sp = getSpeciesById(normalizedInput.speciesId);
      const matchedPlant = plants.find((p) => p.name === obj.name);
      const evaluated = evaluateCare(normalizedInput, 'Candidate', 'Local simulation · Candidate (migrated)');
      const legacyR = (obj.r as Record<string, unknown>) ?? {};
      const createdAt = new Date().toISOString();

      trials.push({
        id: `trial-legacy-${i}-${Date.now()}`,
        plantId: matchedPlant?.id ?? 'plant-migrated',
        plantNameSnapshot: typeof obj.name === 'string' ? obj.name : 'Saved plant',
        speciesIdSnapshot: sp.id,
        speciesNameSnapshot: sp.commonName,
        speciesConfirmedSnapshot: !sp.isFallbackFixture,
        createdAt,
        dateLabel: typeof obj.date === 'string' ? obj.date : new Date().toLocaleDateString(),
        ruleVersion: 'Candidate',
        engineSource: 'Local simulation · Candidate (migrated)',
        units: INPUT_UNITS,
        inputSnapshot: normalizedInput,
        resultSnapshot: {
          ...evaluated,
          status: typeof legacyR.status === 'string' ? legacyR.status : evaluated.status,
          action: typeof legacyR.action === 'string' ? legacyR.action : evaluated.action,
          ml:
            typeof legacyR.ml === 'number' || legacyR.ml === null
              ? (legacyR.ml as number | null)
              : evaluated.ml,
        },
        fieldValidation: {
          outcome: (['Pending', 'Matched', 'Mismatch', 'Inconclusive'].includes(
            String(obj.outcome ?? 'Pending')
          )
            ? String(obj.outcome ?? 'Pending')
            : 'Pending') as FrozenTrial['fieldValidation']['outcome'],
          actualAction: '',
          actualAmountMl: '',
          actionTakenAt: '',
          observedFollowUp: typeof obj.observed === 'string' ? obj.observed : '',
          updatedAt: createdAt,
        },
      });
    }
  }
  return trials;
}

function migrateDetections(raw: unknown, fallbackPlant: PlantRecord): DetectionRecord[] {
  if (!Array.isArray(raw)) return [];
  const list: DetectionRecord[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.id === 'string' && Array.isArray(obj.candidates)) {
      list.push(obj as unknown as DetectionRecord);
      continue;
    }
    // Legacy format: { species, confidence, version, sample }
    const speciesId = speciesIdFromLegacyIndex(obj.species);
    const conf = Number(obj.confidence ?? 0);
    list.push({
      id: `scan-legacy-${i}-${Date.now()}`,
      plantId: fallbackPlant.id,
      plantNameAtCapture: fallbackPlant.name,
      source: 'manual',
      modelVersion: typeof obj.version === 'string' ? obj.version : 'legacy-import',
      sampleId: typeof obj.sample === 'string' ? obj.sample : `sample-${i + 1}`,
      captureContext: 'Migrated from prior Care Lab storage',
      candidates: [{ speciesId, confidence: Number.isNaN(conf) ? 0 : conf }],
      createdAt: new Date().toISOString(),
      resolution: 'unresolved',
      resolvedSpeciesId: null,
      resolvedAt: null,
      impactSummary: null,
      linkedEvaluationId: null,
    });
  }
  return list;
}

function migrateEvaluations(raw: unknown): MlEvaluationRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: MlEvaluationRecord[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.id === 'string' && typeof obj.kind === 'string') {
      out.push(obj as unknown as MlEvaluationRecord);
      continue;
    }
    // Legacy format: { version, dataset, metric, result, note }
    out.push({
      id: `eval-legacy-${i}-${Date.now()}`,
      kind: 'manual',
      modelRole: 'other',
      modelVersion: typeof obj.version === 'string' ? obj.version : 'Unknown model',
      checkpointVersion: '',
      datasetVersion: typeof obj.dataset === 'string' ? obj.dataset : 'Unspecified dataset',
      splitName: 'unspecified',
      classCoverage: '',
      decisionThreshold: '',
      sampleSize: '',
      metric: typeof obj.metric === 'string' ? obj.metric : 'Note',
      measuredResult: typeof obj.result === 'string' ? obj.result : '',
      failureExample: '',
      linkedDetectionId: null,
      notes: typeof obj.note === 'string' ? obj.note : '',
      createdAt: new Date().toISOString(),
    });
  }
  return out;
}

function migrateCleaningRecords(raw: unknown): CleaningRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: CleaningRecord[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.sample !== 'string') continue;
    out.push({
      id: typeof obj.id === 'string' ? obj.id : `clean-legacy-${i}-${Date.now()}`,
      sample: obj.sample,
      issue: ([
        'Duplicate',
        'Label mismatch',
        'Missing reading',
        'Leakage risk',
        'Outlier',
      ].includes(String(obj.issue))
        ? String(obj.issue)
        : 'Duplicate') as CleaningRecord['issue'],
      status: (['Pending', 'Corrected', 'Excluded', 'Verified'].includes(String(obj.status))
        ? String(obj.status)
        : 'Pending') as CleaningRecord['status'],
      linkedDetectionId:
        typeof obj.linkedDetectionId === 'string' ? obj.linkedDetectionId : null,
      note: typeof obj.note === 'string' ? obj.note : '',
      updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
    });
  }
  return out;
}

export function hydrateLabStorage(): HydratedLabData {
  const notices: StorageNotice[] = [];

  const rawGarden = safeReadRaw(KEYS.garden, notices);
  const migratedPlants = rawGarden.found ? migratePlants(rawGarden.data) : null;
  const plants = migratedPlants ?? createInitialDemoPlants();

  const rawActive = safeReadRaw(KEYS.active, notices);
  let activePlantId = plants[0].id;
  if (rawActive.found) {
    const matchById = plants.find((p) => p.id === rawActive.data);
    const matchByLegacy =
      typeof rawActive.data === 'number'
        ? plants.find((p) => p.legacyId === rawActive.data)
        : undefined;
    if (matchById) activePlantId = matchById.id;
    else if (matchByLegacy) activePlantId = matchByLegacy.id;
  }

  const rawLogs = safeReadRaw(KEYS.logs, notices);
  const trials = rawLogs.found ? migrateTrials(rawLogs.data, plants) : [];

  const rawScans = safeReadRaw(KEYS.scans, notices);
  const detections = rawScans.found ? migrateDetections(rawScans.data, plants[0]) : [];

  const rawNotes = safeReadRaw(KEYS.notes, notices);
  const evaluations = rawNotes.found ? migrateEvaluations(rawNotes.data) : [];

  const rawRecords = safeReadRaw(KEYS.records, notices);
  const cleaningRecords = rawRecords.found ? migrateCleaningRecords(rawRecords.data) : [];

  const rawVersion = safeReadRaw(KEYS.ruleVersion, notices);
  const ruleVersion: RuleVersion =
    rawVersion.data === 'Baseline' || rawVersion.data === 'Candidate'
      ? rawVersion.data
      : 'Candidate';

  return {
    plants,
    activePlantId,
    trials,
    detections,
    evaluations,
    cleaningRecords,
    ruleVersion,
    notices,
  };
}

export function persistKey(
  key: keyof typeof KEYS,
  value: unknown
): StorageNotice | null {
  try {
    window.localStorage.setItem(KEYS[key], JSON.stringify(value));
    return null;
  } catch (err) {
    return {
      id: `save-error-${key}-${Date.now()}`,
      severity: 'error',
      message: `Browser storage could not save "${KEYS[key]}" (${
        err instanceof Error ? err.message : 'storage unavailable or quota exceeded'
      }). Your current session remains active in memory—export a JSON backup before closing.`,
    };
  }
}

export function triggerJsonDownload(filename: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
