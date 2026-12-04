import type { AnnotationTask, BoundingBoxAnnotation, SymptomTag } from '../types/annotation.ts';
import {
  SUPPORTED_KNOWN_SPECIES_IDS,
  type HumanSpeciesChoice,
  type SymptomAssessmentState,
  type TaskDraft,
} from '../engine/labelingWorkflow.ts';

export const DEFAULT_TASK_STORE_KEY = 'petey-task-drafts-v1';

export type DraftSyncStatus = 'dirty' | 'sync_failed' | 'conflict' | 'local_only';

export interface PersistedTaskDraft extends TaskDraft {
  sampleId: string;
  updatedAt: string;
  syncStatus: DraftSyncStatus;
  lastSyncError?: string;
  lastSyncAttemptAt?: string;
  conflictActualRevision?: number;
  pendingAction?: 'save-label' | 'flag' | 'skip';
  flagReason?: string;
}

export interface TaskStoreWriteResult {
  ok: boolean;
  error?: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface TaskStoreEnvelopeV1 {
  schemaVersion: 1;
  savedAt: string;
  drafts: Record<string, PersistedTaskDraft>;
}

const VALID_OBSERVED_SYMPTOMS: ReadonlySet<string> = new Set<Exclude<SymptomTag, 'Healthy'>>([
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

const VALID_BBOX_LABELS = new Set<BoundingBoxAnnotation['label']>([
  'Foliage',
  'Leaf symptom',
  'Disease lesion',
  'Stem / Crown',
  'Root zone',
  'Pot / Soil',
  'Pest area',
]);

function getBrowserLocalStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function sanitizeChoice(raw: unknown): HumanSpeciesChoice | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as { kind?: unknown; speciesId?: unknown };
  if (obj.kind === 'unsure') {
    return { kind: 'unsure' };
  }
  if (
    obj.kind === 'known' &&
    typeof obj.speciesId === 'string' &&
    SUPPORTED_KNOWN_SPECIES_IDS.has(obj.speciesId.trim())
  ) {
    return { kind: 'known', speciesId: obj.speciesId.trim() };
  }
  return null;
}

function sanitizeSymptomAssessment(raw: unknown): SymptomAssessmentState {
  if (!raw || typeof raw !== 'object') {
    return { kind: 'not_assessed' };
  }
  const obj = raw as { kind?: unknown; symptoms?: unknown };
  if (obj.kind === 'no_visible_symptoms') {
    return { kind: 'no_visible_symptoms' };
  }
  if (obj.kind === 'observed' && Array.isArray(obj.symptoms)) {
    const clean = obj.symptoms.filter(
      (s): s is Exclude<SymptomTag, 'Healthy'> =>
        typeof s === 'string' && VALID_OBSERVED_SYMPTOMS.has(s)
    );
    if (clean.length > 0) {
      return { kind: 'observed', symptoms: clean };
    }
  }
  return { kind: 'not_assessed' };
}

function sanitizeBoxes(raw: unknown): BoundingBoxAnnotation[] {
  if (!Array.isArray(raw)) return [];
  const out: BoundingBoxAnnotation[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const b = item as Record<string, unknown>;
    if (
      typeof b.id === 'string' &&
      typeof b.label === 'string' &&
      VALID_BBOX_LABELS.has(b.label as BoundingBoxAnnotation['label']) &&
      typeof b.x === 'number' &&
      Number.isFinite(b.x) &&
      typeof b.y === 'number' &&
      Number.isFinite(b.y) &&
      typeof b.width === 'number' &&
      Number.isFinite(b.width) &&
      typeof b.height === 'number' &&
      Number.isFinite(b.height)
    ) {
      out.push({
        id: b.id,
        label: b.label as BoundingBoxAnnotation['label'],
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        source: b.source === 'pre-annotation' ? 'pre-annotation' : 'human',
      });
    }
  }
  return out;
}

function sanitizeSyncStatus(raw: unknown): DraftSyncStatus {
  if (raw === 'dirty' || raw === 'sync_failed' || raw === 'conflict' || raw === 'local_only') {
    return raw;
  }
  return 'dirty';
}

function sanitizePersistedDraft(raw: unknown): PersistedTaskDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const taskId = typeof obj.taskId === 'string' ? obj.taskId.trim() : '';
  const sampleId = typeof obj.sampleId === 'string' ? obj.sampleId.trim() : '';
  if (!taskId) return null;

  const baseRevision =
    typeof obj.baseRevision === 'number' &&
    Number.isInteger(obj.baseRevision) &&
    obj.baseRevision >= 0
      ? obj.baseRevision
      : 0;

  const pendingAction =
    obj.pendingAction === 'save-label' ||
    obj.pendingAction === 'flag' ||
    obj.pendingAction === 'skip'
      ? obj.pendingAction
      : undefined;

  return {
    taskId,
    sampleId: sampleId || taskId,
    baseRevision,
    choice: sanitizeChoice(obj.choice),
    symptomAssessment: sanitizeSymptomAssessment(obj.symptomAssessment),
    annotatorNote: typeof obj.annotatorNote === 'string' ? obj.annotatorNote.slice(0, 500) : '',
    boxes: sanitizeBoxes(obj.boxes),
    dirty: typeof obj.dirty === 'boolean' ? obj.dirty : true,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
    syncStatus: sanitizeSyncStatus(obj.syncStatus),
    lastSyncError: typeof obj.lastSyncError === 'string' ? obj.lastSyncError : undefined,
    lastSyncAttemptAt:
      typeof obj.lastSyncAttemptAt === 'string' ? obj.lastSyncAttemptAt : undefined,
    conflictActualRevision:
      typeof obj.conflictActualRevision === 'number' &&
      Number.isInteger(obj.conflictActualRevision)
        ? obj.conflictActualRevision
        : undefined,
    pendingAction,
    flagReason: typeof obj.flagReason === 'string' ? obj.flagReason.slice(0, 240) : undefined,
  };
}

/**
 * Persistent localStorage-backed TaskStore for session annotation drafts.
 * Ensures in-progress label edits, symptom assessments, ROI boxes, and failed sync attempts
 * survive browser refreshes without fabricating synced status or falling back to model guesses.
 */
export class TaskStore {
  private readonly storageKey: string;
  private readonly storageProvider: () => StorageLike | null;
  private drafts: Record<string, PersistedTaskDraft> = {};
  private listeners = new Set<() => void>();
  private lastWriteError: string | null = null;
  private crossTabBound = false;

  constructor(
    storage?: StorageLike | null,
    storageKey: string = DEFAULT_TASK_STORE_KEY
  ) {
    this.storageKey = storageKey;
    this.storageProvider =
      storage !== undefined ? () => storage : () => getBrowserLocalStorage();
    this.hydrate();
    this.bindCrossTabSync();
  }

  private bindCrossTabSync(): void {
    if (this.crossTabBound || typeof window === 'undefined' || !window.addEventListener) {
      return;
    }
    this.crossTabBound = true;
    window.addEventListener('storage', (event: StorageEvent) => {
      if (event.key === this.storageKey) {
        this.hydrate();
        this.emit();
      }
    });
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private flush(): TaskStoreWriteResult {
    const storage = this.storageProvider();
    if (!storage) {
      this.lastWriteError = 'Browser localStorage is unavailable in this environment.';
      return { ok: false, error: this.lastWriteError };
    }
    const payload: TaskStoreEnvelopeV1 = {
      schemaVersion: 1,
      savedAt: new Date().toISOString(),
      drafts: this.drafts,
    };
    try {
      if (Object.keys(this.drafts).length === 0) {
        storage.removeItem(this.storageKey);
      } else {
        storage.setItem(this.storageKey, JSON.stringify(payload));
      }
      this.lastWriteError = null;
      return { ok: true };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Browser localStorage write failed (quota exceeded or restricted).';
      this.lastWriteError = msg;
      return { ok: false, error: msg };
    }
  }

  /**
   * Reads and validates persisted drafts from localStorage.
   * Preserves a backup copy if stored JSON is corrupted and never throws.
   */
  hydrate(): Record<string, PersistedTaskDraft> {
    const storage = this.storageProvider();
    if (!storage) {
      return { ...this.drafts };
    }
    let raw: string | null = null;
    try {
      raw = storage.getItem(this.storageKey);
    } catch {
      return { ...this.drafts };
    }
    if (!raw) {
      this.drafts = {};
      return {};
    }

    try {
      const parsed = JSON.parse(raw) as Partial<TaskStoreEnvelopeV1> | Record<string, unknown>;
      const rawDrafts =
        parsed &&
        typeof parsed === 'object' &&
        'drafts' in parsed &&
        parsed.drafts &&
        typeof parsed.drafts === 'object'
          ? (parsed.drafts as Record<string, unknown>)
          : {};

      const clean: Record<string, PersistedTaskDraft> = {};
      for (const value of Object.values(rawDrafts)) {
        const sanitized = sanitizePersistedDraft(value);
        if (sanitized) {
          clean[sanitized.taskId] = sanitized;
        }
      }
      this.drafts = clean;
      return { ...this.drafts };
    } catch {
      try {
        storage.setItem(`${this.storageKey}-corrupt-backup-${Date.now()}`, raw);
        storage.removeItem(this.storageKey);
      } catch {
        // Ignore secondary backup errors
      }
      this.drafts = {};
      return {};
    }
  }

  getSnapshot(): Record<string, PersistedTaskDraft> {
    return this.drafts;
  }

  getLastWriteError(): string | null {
    return this.lastWriteError;
  }

  getDraft(taskId: string): PersistedTaskDraft | null {
    return this.drafts[taskId] ?? null;
  }

  /**
   * Lookup draft by task.id first, then by task.sampleId so drafts still recover
   * even if the task's internal row ID changes across server/local hydration.
   */
  getDraftForTask(task: Pick<AnnotationTask, 'id' | 'sampleId'>): PersistedTaskDraft | null {
    if (this.drafts[task.id]) {
      return this.drafts[task.id];
    }
    for (const draft of Object.values(this.drafts)) {
      if (draft.sampleId === task.sampleId) {
        return draft;
      }
    }
    return null;
  }

  listDrafts(): PersistedTaskDraft[] {
    return Object.values(this.drafts).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  getPendingCount(): number {
    return Object.keys(this.drafts).length;
  }

  saveDraft(
    input: Omit<PersistedTaskDraft, 'updatedAt' | 'syncStatus'> & {
      updatedAt?: string;
      syncStatus?: DraftSyncStatus;
    }
  ): TaskStoreWriteResult {
    const nextDraft: PersistedTaskDraft = {
      ...input,
      sampleId: input.sampleId || input.taskId,
      choice: sanitizeChoice(input.choice),
      symptomAssessment: sanitizeSymptomAssessment(input.symptomAssessment),
      annotatorNote: input.annotatorNote.slice(0, 500),
      boxes: sanitizeBoxes(input.boxes),
      dirty: true,
      syncStatus: input.syncStatus ?? 'dirty',
      updatedAt: input.updatedAt ?? new Date().toISOString(),
    };

    const nextMap: Record<string, PersistedTaskDraft> = { ...this.drafts };
    // Avoid duplicate entries for the same sampleId under an older internal taskId
    for (const [key, existing] of Object.entries(nextMap)) {
      if (key !== nextDraft.taskId && existing.sampleId === nextDraft.sampleId) {
        delete nextMap[key];
      }
    }
    nextMap[nextDraft.taskId] = nextDraft;

    this.drafts = nextMap;
    const res = this.flush();
    this.emit();
    return res;
  }

  /**
   * Records a failed or conflicted sync attempt so the draft and its error context
   * survive a page reload and can be immediately retried.
   */
  markSyncFailed(
    task: Pick<AnnotationTask, 'id' | 'sampleId' | 'revisionCount'>,
    draftFallback: TaskDraft,
    details: {
      error: string;
      conflict?: boolean;
      actualRevision?: number;
      pendingAction?: 'save-label' | 'flag' | 'skip';
      flagReason?: string;
    }
  ): TaskStoreWriteResult {
    const existing = this.getDraftForTask(task);
    const nowIso = new Date().toISOString();
    const base: TaskDraft = existing ?? draftFallback;

    return this.saveDraft({
      ...base,
      taskId: task.id,
      sampleId: task.sampleId,
      baseRevision: existing?.baseRevision ?? task.revisionCount,
      dirty: true,
      syncStatus: details.conflict ? 'conflict' : 'sync_failed',
      lastSyncError: details.error,
      lastSyncAttemptAt: nowIso,
      conflictActualRevision: details.actualRevision,
      pendingAction: details.pendingAction ?? existing?.pendingAction,
      flagReason: details.flagReason ?? existing?.flagReason,
      updatedAt: nowIso,
    });
  }

  /**
   * Marks a draft as locally stored when server persistence is unavailable or signed out.
   */
  markLocalOnly(
    task: Pick<AnnotationTask, 'id' | 'sampleId' | 'revisionCount'>,
    draftFallback: TaskDraft,
    reason: string
  ): TaskStoreWriteResult {
    const existing = this.getDraftForTask(task);
    const nowIso = new Date().toISOString();
    const base: TaskDraft = existing ?? draftFallback;

    return this.saveDraft({
      ...base,
      taskId: task.id,
      sampleId: task.sampleId,
      baseRevision: existing?.baseRevision ?? task.revisionCount,
      dirty: true,
      syncStatus: 'local_only',
      lastSyncError: reason,
      lastSyncAttemptAt: nowIso,
      updatedAt: nowIso,
    });
  }

  /**
   * Clears a persisted draft ONLY after confirmed durable sync or explicit discard.
   */
  clearDraft(taskId: string, sampleId?: string): TaskStoreWriteResult {
    let changed = false;
    const nextMap: Record<string, PersistedTaskDraft> = { ...this.drafts };
    if (taskId in nextMap) {
      delete nextMap[taskId];
      changed = true;
    }
    if (sampleId) {
      for (const [key, value] of Object.entries(nextMap)) {
        if (value.sampleId === sampleId) {
          delete nextMap[key];
          changed = true;
        }
      }
    }
    if (!changed) {
      return { ok: true };
    }
    this.drafts = nextMap;
    const res = this.flush();
    this.emit();
    return res;
  }

  clearAll(): TaskStoreWriteResult {
    this.drafts = {};
    const res = this.flush();
    this.emit();
    return res;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export function createTaskStore(
  storage?: StorageLike | null,
  storageKey: string = DEFAULT_TASK_STORE_KEY
): TaskStore {
  return new TaskStore(storage, storageKey);
}

/**
 * Default browser-backed TaskStore singleton used across PeteyCare Lab labeling views.
 */
export const taskStore = createTaskStore();
