import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
  Flag,
  HelpCircle,
  Loader2,
  PanelLeft,
  RefreshCw,
  Search,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import {
  ALL_SYMPTOM_TAGS,
  type AnnotationTask,
  type BBoxLabel,
  type BoundingBoxAnnotation,
  type SymptomTag,
} from '../types/annotation';
import { getSpeciesById, SPECIES_REGISTRY } from '../engine/careEngine';
import {
  createDraftFromTask,
  validateReviewIntent,
  type HumanSpeciesChoice,
  type ReviewIntent,
  type SaveLifecycleState,
  type SymptomAssessmentState,
  type TaskDraft,
} from '../engine/labelingWorkflow';
import { AnnotationCanvas } from './AnnotationCanvas';
import { VirtualTaskList } from './VirtualTaskList';
import { taskStore, type PersistedTaskDraft, type TaskStore } from '../store/taskStore';

interface FocusLabelingViewProps {
  tasks: AnnotationTask[];
  activeTaskId: string | null;
  onSelectTask: (taskId: string) => void;
  onBack: () => void;
  onCommitIntent: (
    task: AnnotationTask,
    intent: ReviewIntent
  ) => Promise<{
    ok: boolean;
    durable: boolean;
    task?: AnnotationTask;
    conflict?: boolean;
    actualRevision?: number;
    error?: string;
    localReason?: string;
  }>;
  onAttachImage: (taskId: string, dataUrl: string | undefined, fileName?: string) => void;
  onRefreshTask?: (sampleId: string) => Promise<void>;
  onOpenSpeciesReference?: () => void;
  isDemoWorkspace?: boolean;
  draftStore?: TaskStore;
}

const OBSERVABLE_SYMPTOMS: Exclude<SymptomTag, 'Healthy'>[] = ALL_SYMPTOM_TAGS.filter(
  (tag): tag is Exclude<SymptomTag, 'Healthy'> => tag !== 'Healthy'
);

function isEditableElement(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export const FocusLabelingView: React.FC<FocusLabelingViewProps> = ({
  tasks,
  activeTaskId,
  onSelectTask,
  onBack,
  onCommitIntent,
  onAttachImage,
  onRefreshTask,
  onOpenSpeciesReference,
  isDemoWorkspace = false,
  draftStore = taskStore,
}) => {
  const activeIndex = useMemo(() => {
    if (tasks.length === 0) return -1;
    const idx = tasks.findIndex((t) => t.id === activeTaskId);
    return idx >= 0 ? idx : 0;
  }, [tasks, activeTaskId]);

  const activeTask = activeIndex >= 0 ? tasks[activeIndex] : null;

  // Authoritative localStorage-backed TaskStore subscription so drafts & failed syncs survive browser refreshes
  const persistedDrafts = useSyncExternalStore(
    useCallback((listener) => draftStore.subscribe(listener), [draftStore]),
    useCallback(() => draftStore.getSnapshot(), [draftStore])
  );

  const [saveState, setSaveState] = useState<SaveLifecycleState>({ kind: 'idle' });
  const [showFilmstrip, setShowFilmstrip] = useState(false);
  const [speciesSearch, setSpeciesSearch] = useState('');
  const [revealModelSuggestion, setRevealModelSuggestion] = useState(false);
  const [showNoteDrawer, setShowNoteDrawer] = useState(false);
  const [showProvenanceDrawer, setShowProvenanceDrawer] = useState(false);
  const [flagPromptOpen, setFlagPromptOpen] = useState(false);
  const [flagReasonInput, setFlagReasonInput] = useState('');
  const [drawMode, setDrawMode] = useState(false);
  const [activeBoxLabel, setActiveBoxLabel] = useState<BBoxLabel>('Foliage');

  const taskOpenedAtRef = useRef<number>(Date.now());
  const flagInputRef = useRef<HTMLInputElement | null>(null);
  const preserveSaveBannerOnAdvanceRef = useRef<boolean>(false);
  const selectedIdsEmpty = useMemo(() => new Set<string>(), []);

  const persistedDraft: PersistedTaskDraft | null = useMemo(() => {
    if (!activeTask) return null;
    if (persistedDrafts[activeTask.id]) return persistedDrafts[activeTask.id];
    for (const draft of Object.values(persistedDrafts)) {
      if (draft.sampleId === activeTask.sampleId) return draft;
    }
    return null;
  }, [activeTask, persistedDrafts]);

  // Reset per-task ephemeral UI panels when moving to another task and restore any persisted sync-failure context
  useEffect(() => {
    const keepSaveBanner = preserveSaveBannerOnAdvanceRef.current;
    preserveSaveBannerOnAdvanceRef.current = false;
    taskOpenedAtRef.current = Date.now();
    setRevealModelSuggestion(false);
    setSpeciesSearch('');
    setDrawMode(false);
    if (!activeTask) {
      setFlagPromptOpen(false);
      setFlagReasonInput('');
      setSaveState({ kind: 'idle' });
      return;
    }
    const existing = draftStore.getDraftForTask(activeTask);
    if (existing) {
      if (existing.pendingAction === 'flag' && existing.flagReason) {
        setFlagPromptOpen(true);
        setFlagReasonInput(existing.flagReason);
      } else {
        setFlagPromptOpen(false);
        setFlagReasonInput('');
      }
      if (existing.syncStatus === 'conflict') {
        setSaveState({
          kind: 'conflict',
          message:
            existing.lastSyncError ??
            'Recovered draft had a revision conflict. Refresh to load the latest revision or retry.',
          actualRevision: existing.conflictActualRevision,
        });
      } else if (existing.syncStatus === 'sync_failed') {
        setSaveState({
          kind: 'error',
          message:
            existing.lastSyncError ??
            'Previous sync failed — your draft was restored from browser storage. Retry save when ready.',
        });
      } else if (existing.syncStatus === 'local_only') {
        setSaveState({
          kind: 'saved-local-demo',
          revision: existing.baseRevision,
          savedAt: existing.updatedAt,
          reason:
            existing.lastSyncError ??
            'Local draft only — sign in for durable server save',
        });
      } else {
        setSaveState({ kind: 'draft' });
      }
    } else {
      setFlagPromptOpen(false);
      setFlagReasonInput('');
      if (!keepSaveBanner) {
        setSaveState({ kind: 'idle' });
      }
    }
  }, [activeTask?.id, activeTask?.sampleId, draftStore]);

  // Derived draft for current task (pure fallback from task without cascading effects)
  const currentDraft: TaskDraft | null = useMemo(() => {
    if (!activeTask) return null;
    if (persistedDraft) {
      return persistedDraft;
    }
    return createDraftFromTask(activeTask);
  }, [activeTask, persistedDraft]);

  const updateDraft = useCallback(
    (updater: (prev: TaskDraft) => TaskDraft) => {
      if (!activeTask) return;
      const existing = draftStore.getDraftForTask(activeTask);
      const base: TaskDraft = existing ?? createDraftFromTask(activeTask);
      const next = updater(base);
      const writeRes = draftStore.saveDraft({
        ...next,
        taskId: activeTask.id,
        sampleId: activeTask.sampleId,
        baseRevision: existing?.baseRevision ?? activeTask.revisionCount,
        dirty: true,
        syncStatus: 'dirty',
      });
      if (!writeRes.ok) {
        setSaveState({
          kind: 'error',
          message: `Draft kept in memory, but browser localStorage write failed (${writeRes.error ?? 'quota exceeded'}).`,
        });
      } else {
        setSaveState({ kind: 'draft' });
      }
    },
    [activeTask, draftStore]
  );

  const handleDiscardDraft = useCallback(() => {
    if (!activeTask) return;
    draftStore.clearDraft(activeTask.id, activeTask.sampleId);
    setFlagPromptOpen(false);
    setFlagReasonInput('');
    setSaveState({ kind: 'idle' });
  }, [activeTask, draftStore]);

  const filteredSpecies = useMemo(() => {
    const q = speciesSearch.trim().toLowerCase();
    if (!q) return SPECIES_REGISTRY;
    return SPECIES_REGISTRY.filter(
      (sp) =>
        sp.commonName.toLowerCase().includes(q) ||
        sp.latinName.toLowerCase().includes(q) ||
        sp.id.toLowerCase().includes(q)
    );
  }, [speciesSearch]);

  const nextTaskId = useMemo(() => {
    if (tasks.length <= 1 || activeIndex < 0) return null;
    // Prefer next unlabeled task after current index, else next sequential row
    for (let i = activeIndex + 1; i < tasks.length; i++) {
      if (tasks[i].status === 'unlabeled') return tasks[i].id;
    }
    if (activeIndex + 1 < tasks.length) return tasks[activeIndex + 1].id;
    return null;
  }, [tasks, activeIndex]);

  const prevTaskId = activeIndex > 0 ? tasks[activeIndex - 1].id : null;

  const canSaveLabel = useMemo(() => {
    if (!activeTask || !currentDraft || !currentDraft.choice) return false;
    const check = validateReviewIntent({
      action: 'save-label',
      choice: currentDraft.choice,
      expectedRevision: activeTask.revisionCount,
      symptomAssessment: currentDraft.symptomAssessment,
      annotatorNote: currentDraft.annotatorNote,
      boxes: currentDraft.boxes,
    });
    return check.valid;
  }, [activeTask, currentDraft]);

  const executeIntent = useCallback(
    async (intent: ReviewIntent, advanceOnSuccess: boolean) => {
      if (!activeTask) return;
      const validation = validateReviewIntent(intent);
      if (!validation.valid) {
        setSaveState({
          kind: 'error',
          message: validation.error ?? 'Complete the required fields before saving.',
        });
        return;
      }

      setSaveState({ kind: 'saving' });
      const res = await onCommitIntent(activeTask, intent);

      if (!res.ok) {
        const fallbackDraft = currentDraft ?? createDraftFromTask(activeTask);
        const errMsg = res.conflict
          ? res.error ??
            'This task was modified elsewhere. Refresh to load the latest revision or retry.'
          : res.error ?? 'Save failed — your draft has been preserved in browser storage.';

        draftStore.markSyncFailed(activeTask, fallbackDraft, {
          error: errMsg,
          conflict: Boolean(res.conflict),
          actualRevision: res.actualRevision,
          pendingAction: intent.action,
          flagReason: intent.action === 'flag' ? intent.reason : undefined,
        });

        if (res.conflict) {
          setSaveState({
            kind: 'conflict',
            message: errMsg,
            actualRevision: res.actualRevision,
          });
        } else {
          setSaveState({
            kind: 'error',
            message: errMsg,
          });
        }
        return;
      }

      const savedRev = res.task?.revisionCount ?? activeTask.revisionCount + 1;
      const nowIso = new Date().toISOString();
      if (res.durable) {
        // Clear persisted localStorage draft ONLY after confirmed durable server save
        draftStore.clearDraft(activeTask.id, activeTask.sampleId);
        setSaveState({ kind: 'saved-durable', revision: savedRev, savedAt: nowIso });
      } else {
        const localReason =
          res.localReason ??
          (isDemoWorkspace
            ? 'Synthetic demo draft — excluded from releases'
            : 'Local draft only — sign in for durable server save');
        if (
          isDemoWorkspace ||
          activeTask.source === 'fixture-batch' ||
          activeTask.dataOrigin === 'synthetic'
        ) {
          draftStore.clearDraft(activeTask.id, activeTask.sampleId);
        } else {
          draftStore.markLocalOnly(
            activeTask,
            currentDraft ?? createDraftFromTask(activeTask),
            localReason
          );
        }
        setSaveState({
          kind: 'saved-local-demo',
          revision: savedRev,
          savedAt: nowIso,
          reason: localReason,
        });
      }

      setFlagPromptOpen(false);
      setFlagReasonInput('');

      if (advanceOnSuccess && nextTaskId) {
        preserveSaveBannerOnAdvanceRef.current = true;
        onSelectTask(nextTaskId);
      }
    },
    [activeTask, currentDraft, draftStore, onCommitIntent, isDemoWorkspace, nextTaskId, onSelectTask]
  );

  const handleSaveAndNext = useCallback(() => {
    if (!activeTask || !currentDraft || !currentDraft.choice) {
      setSaveState({
        kind: 'error',
        message: 'Choose a species (1–8) or explicitly mark Unsure (9) before saving.',
      });
      return;
    }
    const durationMs = Math.max(0, Date.now() - taskOpenedAtRef.current);
    void executeIntent(
      {
        action: 'save-label',
        choice: currentDraft.choice,
        expectedRevision: activeTask.revisionCount,
        symptomAssessment: currentDraft.symptomAssessment,
        annotatorNote: currentDraft.annotatorNote,
        boxes: currentDraft.boxes,
        durationMs,
      },
      true
    );
  }, [activeTask, currentDraft, executeIntent]);

  const handleConfirmFlag = useCallback(() => {
    if (!activeTask) return;
    const reason = flagReasonInput.trim();
    if (!reason) {
      setSaveState({
        kind: 'error',
        message: 'Enter a short reason before flagging this task for review.',
      });
      flagInputRef.current?.focus();
      return;
    }
    void executeIntent(
      {
        action: 'flag',
        reason,
        expectedRevision: activeTask.revisionCount,
        annotatorNote: currentDraft?.annotatorNote,
      },
      true
    );
  }, [activeTask, flagReasonInput, currentDraft, executeIntent]);

  const handleSkip = useCallback(() => {
    if (!activeTask) return;
    void executeIntent(
      {
        action: 'skip',
        expectedRevision: activeTask.revisionCount,
      },
      true
    );
  }, [activeTask, executeIntent]);

  const handleChooseSpecies = useCallback(
    (choice: HumanSpeciesChoice) => {
      updateDraft((prev) => ({ ...prev, choice }));
    },
    [updateDraft]
  );

  const handleSetSymptomMode = useCallback(
    (mode: SymptomAssessmentState['kind']) => {
      updateDraft((prev) => {
        if (mode === 'not_assessed') {
          return { ...prev, symptomAssessment: { kind: 'not_assessed' } };
        }
        if (mode === 'no_visible_symptoms') {
          return { ...prev, symptomAssessment: { kind: 'no_visible_symptoms' } };
        }
        const existing =
          prev.symptomAssessment.kind === 'observed' ? prev.symptomAssessment.symptoms : [];
        return {
          ...prev,
          symptomAssessment: {
            kind: 'observed',
            symptoms: existing.length > 0 ? existing : ['Yellowing'],
          },
        };
      });
    },
    [updateDraft]
  );

  const handleToggleSymptomTag = useCallback(
    (tag: Exclude<SymptomTag, 'Healthy'>) => {
      updateDraft((prev) => {
        const current =
          prev.symptomAssessment.kind === 'observed' ? prev.symptomAssessment.symptoms : [];
        const exists = current.includes(tag);
        const nextList = exists ? current.filter((t) => t !== tag) : [...current, tag];
        if (nextList.length === 0) {
          return { ...prev, symptomAssessment: { kind: 'not_assessed' } };
        }
        return {
          ...prev,
          symptomAssessment: { kind: 'observed', symptoms: nextList },
        };
      });
    },
    [updateDraft]
  );

  const handleAddBox = useCallback(
    (box: Omit<BoundingBoxAnnotation, 'id'>) => {
      updateDraft((prev) => ({
        ...prev,
        boxes: [
          ...prev.boxes,
          { ...box, id: `roi-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
        ],
      }));
    },
    [updateDraft]
  );

  const handleDeleteBox = useCallback(
    (boxId: string) => {
      updateDraft((prev) => ({
        ...prev,
        boxes: prev.boxes.filter((b) => b.id !== boxId),
      }));
    },
    [updateDraft]
  );

  // Keyboard shortcuts that strictly respect text inputs and never trap focus
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableElement(e.target)) return;
      if (!activeTask) return;

      if (e.key >= '1' && e.key <= '8') {
        const sp = SPECIES_REGISTRY[Number(e.key) - 1];
        if (sp) {
          e.preventDefault();
          handleChooseSpecies({ kind: 'known', speciesId: sp.id });
        }
        return;
      }
      if (e.key === '9') {
        e.preventDefault();
        handleChooseSpecies({ kind: 'unsure' });
        return;
      }
      if (e.key === 'Enter' && !flagPromptOpen) {
        if (canSaveLabel && saveState.kind !== 'saving') {
          e.preventDefault();
          handleSaveAndNext();
        }
        return;
      }
      const lower = e.key.toLowerCase();
      if (lower === 'f') {
        e.preventDefault();
        setFlagPromptOpen(true);
        requestAnimationFrame(() => flagInputRef.current?.focus());
        return;
      }
      if (lower === 's') {
        if (saveState.kind !== 'saving') {
          e.preventDefault();
          handleSkip();
        }
        return;
      }
      if (lower === 'j' && nextTaskId) {
        e.preventDefault();
        onSelectTask(nextTaskId);
        return;
      }
      if (lower === 'k' && prevTaskId) {
        e.preventDefault();
        onSelectTask(prevTaskId);
        return;
      }
      if (lower === 'b') {
        e.preventDefault();
        setDrawMode((d) => !d);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTask,
    canSaveLabel,
    flagPromptOpen,
    handleChooseSpecies,
    handleSaveAndNext,
    handleSkip,
    nextTaskId,
    onSelectTask,
    prevTaskId,
    saveState.kind,
  ]);

  if (!activeTask || !currentDraft) {
    return (
      <div className="h-[100dvh] flex flex-col bg-[#F4F3EE]">
        <header className="min-h-14 shrink-0 border-b border-[#DCDFD5] bg-[#FCFBF8] px-4 py-2 flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 type-label text-[#1E4332] hover:text-[#153124] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to dataset
          </button>
        </header>
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
          <h2 className="type-section-title text-[#1A241D]">No tasks available in this queue</h2>
          <p className="mt-2 type-body text-[#4F5D53] max-w-md">
            Import real specimen photos or adjust your dataset filter to start labeling.
          </p>
          <button
            type="button"
            onClick={onBack}
            className="mt-5 px-4 py-2 rounded-lg bg-[#1E4332] text-white type-label hover:bg-[#163426] cursor-pointer"
          >
            Return to dataset
          </button>
        </div>
      </div>
    );
  }

  // Merge draft boxes into canvas task view so newly drawn ROI boxes appear immediately
  const canvasTask: AnnotationTask = {
    ...activeTask,
    boxes: currentDraft.boxes,
    groundTruthSpeciesId:
      currentDraft.choice?.kind === 'known'
        ? currentDraft.choice.speciesId
        : currentDraft.choice?.kind === 'unsure'
          ? 'unknown'
          : null,
  };

  const isSyntheticTask =
    activeTask.source === 'fixture-batch' || activeTask.dataOrigin === 'synthetic';
  const taskType = activeTask.taskType ?? 'species_photo';
  const predictedSpecies = activeTask.preAnnotation
    ? getSpeciesById(activeTask.preAnnotation.speciesId)
    : null;

  return (
    <div
      className="h-[100dvh] w-full flex flex-col bg-[#F4F3EE] text-[#1A241D] overflow-hidden"
      data-testid="focus-labeling-view"
    >
      {/* Compact single-line focus header */}
      <header className="min-h-14 shrink-0 border-b border-[#DCDFD5] bg-[#FCFBF8] px-3 sm:px-4 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCDFD5] bg-white type-label text-[#1A241D] hover:bg-[#F4F3EE] shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          <span className="type-data font-semibold text-[#1A241D] truncate">
            {activeTask.sampleId}
          </span>

          <span className="type-data text-[13px] text-[#4F5D53] shrink-0">
            {activeIndex + 1} / {tasks.length}
          </span>

          {isSyntheticTask && (
            <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded bg-[#F5ECDC] text-[#78490B] type-meta font-semibold shrink-0">
              Synthetic demo
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Explicit save state indicator — never calls local draft "synced" */}
          <div
            className="type-meta font-semibold flex items-center gap-1.5 truncate max-w-[210px] sm:max-w-[320px]"
            aria-live="polite"
            data-testid="focus-save-state"
          >
            {saveState.kind === 'saving' && (
              <span className="inline-flex items-center gap-1 text-[#1E4332]">
                <Loader2 className="w-4 h-4 animate-spin" />
                Saving…
              </span>
            )}
            {saveState.kind === 'draft' && (
              <span className="text-[#78490B]">Draft saved locally (unsynced)</span>
            )}
            {saveState.kind === 'saved-durable' && (
              <span className="inline-flex items-center gap-1 text-[#1E4332]">
                <Check className="w-4 h-4" />
                Saved to server · <span className="type-data text-[13px]">rev {saveState.revision}</span>
              </span>
            )}
            {saveState.kind === 'saved-local-demo' && (
              <span className="text-[#78490B]" title={saveState.reason}>
                Local draft only (not synced)
              </span>
            )}
            {saveState.kind === 'conflict' && (
              <span className="inline-flex items-center gap-1 text-[#8F241E]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Revision conflict
              </span>
            )}
            {saveState.kind === 'error' && (
              <span className="inline-flex items-center gap-1 text-[#8F241E]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Save failed
              </span>
            )}
            {saveState.kind === 'idle' && (
              <span className="text-[#5A685E] type-data text-[13px]">
                rev {activeTask.revisionCount}
              </span>
            )}
          </div>

          <div className="hidden sm:flex items-center border border-[#DCDFD5] rounded-lg bg-white overflow-hidden">
            <button
              type="button"
              disabled={!prevTaskId}
              onClick={() => prevTaskId && onSelectTask(prevTaskId)}
              title="Previous task (K)"
              className="p-2 text-[#334138] hover:bg-[#F4F3EE] disabled:opacity-35 cursor-pointer"
              aria-label="Previous task"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={!nextTaskId}
              onClick={() => nextTaskId && onSelectTask(nextTaskId)}
              title="Next task (J)"
              className="p-2 border-l border-[#DCDFD5] text-[#334138] hover:bg-[#F4F3EE] disabled:opacity-35 cursor-pointer"
              aria-label="Next task"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowFilmstrip((v) => !v)}
            className={`hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border type-label cursor-pointer ${
              showFilmstrip
                ? 'border-[#1E4332] bg-[#E8F0EB] text-[#1E4332]'
                : 'border-[#DCDFD5] bg-white text-[#334138] hover:bg-[#F4F3EE]'
            }`}
          >
            <PanelLeft className="w-4 h-4" />
            Queue
          </button>
        </div>
      </header>

      {/* Main 2-or-3 column desktop / image-first mobile layout */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Optional 248px desktop filmstrip reusing VirtualTaskList */}
        {showFilmstrip && (
          <aside className="hidden lg:flex lg:w-[248px] shrink-0 flex-col border-r border-[#DCDFD5] bg-[#FCFBF8] min-h-0">
            <div className="px-3 py-2 border-b border-[#ECECE5] flex items-center justify-between type-meta text-[#4F5D53]">
              <span className="font-semibold text-[#1A241D]">Queue</span>
              <span className="type-data text-[13px]">{tasks.length}</span>
            </div>
            <div className="flex-1 min-h-0 overflow-hidden">
              <VirtualTaskList
                tasks={tasks}
                activeTaskId={activeTask.id}
                selectedIds={selectedIdsEmpty}
                onSelectActive={onSelectTask}
                onToggleChecked={() => {}}
                height={760}
              />
            </div>
          </aside>
        )}

        {/* Center image & canvas — image-first on mobile, full workspace on desktop */}
        <section className="h-[38dvh] min-h-[190px] lg:h-auto lg:flex-1 shrink-0 lg:shrink min-w-0 bg-[#ECECE5]/60 overflow-y-auto p-2.5 sm:p-4 flex flex-col">
          <div className="w-full max-w-3xl mx-auto my-auto">
            <AnnotationCanvas
              task={canvasTask}
              drawMode={drawMode}
              activeBoxLabel={activeBoxLabel}
              onActiveBoxLabelChange={setActiveBoxLabel}
              onToggleDrawMode={() => setDrawMode((d) => !d)}
              onAddBox={handleAddBox}
              onDeleteBox={handleDeleteBox}
              onAttachImage={(dataUrl, fileName) => onAttachImage(activeTask.id, dataUrl, fileName)}
            />
            {activeTask.captureContext && (
              <p className="mt-2 type-meta text-[#4F5D53] px-1 truncate">
                {activeTask.captureContext}
              </p>
            )}
          </div>
        </section>

        {/* Right desktop inspector (380px) / bottom mobile inspector with pinned Save & next bar */}
        <aside className="flex-1 lg:flex-initial lg:w-[380px] shrink-0 min-h-0 border-t lg:border-t-0 lg:border-l border-[#DCDFD5] bg-[#FCFBF8] flex flex-col">
          {/* Error / conflict banner retaining user draft in localStorage across refreshes */}
          {(saveState.kind === 'error' || saveState.kind === 'conflict') && (
            <div
              role="alert"
              className="shrink-0 px-3.5 py-2.5 bg-[#FDF1F0] border-b border-[#E7C2BE] type-meta text-[#7D1D18] flex flex-col gap-2"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{saveState.message}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveAndNext}
                  className="px-2.5 py-1 rounded bg-[#7D1D18] text-white type-meta font-semibold hover:bg-[#621612] cursor-pointer"
                >
                  Retry save
                </button>
                {onRefreshTask && (
                  <button
                    type="button"
                    onClick={() => void onRefreshTask(activeTask.sampleId)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#D8ABA6] bg-white text-[#7D1D18] type-meta font-semibold hover:bg-[#FAF4F3] cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Refresh task
                  </button>
                )}
                {persistedDraft && (
                  <button
                    type="button"
                    onClick={handleDiscardDraft}
                    className="px-2 py-1 rounded text-[#7D1D18] type-meta font-semibold hover:underline cursor-pointer"
                  >
                    Discard draft
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Recovered local draft notice when returning after a refresh without sync error */}
          {persistedDraft && saveState.kind === 'draft' && (
            <div className="shrink-0 px-3.5 py-2 bg-[#FAF6EC] border-b border-[#E2D9C5] type-meta text-[#5C3706] flex items-center justify-between gap-2">
              <span>Local draft persisted in this browser — not synced yet.</span>
              <button
                type="button"
                onClick={handleDiscardDraft}
                className="font-semibold underline hover:text-[#3E2403] shrink-0 cursor-pointer"
              >
                Discard
              </button>
            </div>
          )}

          {/* Scrollable task-relevant fields */}
          <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3 space-y-3.5">
            {/* Species choice (primary task field) */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="focus-species-search"
                  className="type-label text-[#1A241D]"
                >
                  Species label
                </label>
                <span className="type-meta text-[#5A685E]">
                  Keys <span className="type-data text-[13px]">1–8</span> ·{' '}
                  <span className="type-data text-[13px]">9</span> Unsure
                </span>
              </div>

              <div className="relative mb-2">
                <Search className="w-4 h-4 text-[#5A685E] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="focus-species-search"
                  type="text"
                  value={speciesSearch}
                  onChange={(e) => setSpeciesSearch(e.target.value)}
                  placeholder="Filter species or scientific name…"
                  className="w-full pl-9 pr-3 py-1.5 type-label font-normal rounded-lg border border-[#DCDFD5] bg-white text-[#1A241D] focus:outline-none focus:border-[#1E4332]"
                />
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {filteredSpecies.map((sp) => {
                  const keyNum = SPECIES_REGISTRY.findIndex((s) => s.id === sp.id) + 1;
                  const isSelected =
                    currentDraft.choice?.kind === 'known' &&
                    currentDraft.choice.speciesId === sp.id;
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => handleChooseSpecies({ kind: 'known', speciesId: sp.id })}
                      data-testid={`species-option-${sp.id}`}
                      aria-pressed={isSelected}
                      className={`px-2.5 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[#1E4332] bg-[#1E4332] text-white'
                          : 'border-[#DCDFD5] bg-white text-[#1A241D] hover:border-[#9EB0A3] hover:bg-[#F7F8F5]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="type-label text-inherit truncate">{sp.commonName}</span>
                        <span
                          className={`type-data text-[13px] shrink-0 ${
                            isSelected ? 'text-white/80' : 'text-[#6A786E]'
                          }`}
                        >
                          {keyNum}
                        </span>
                      </div>
                      <p
                        className={`type-meta italic truncate ${
                          isSelected ? 'text-white/80' : 'text-[#5A685E]'
                        }`}
                      >
                        {sp.latinName}
                      </p>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => handleChooseSpecies({ kind: 'unsure' })}
                data-testid="species-option-unsure"
                aria-pressed={currentDraft.choice?.kind === 'unsure'}
                className={`mt-1.5 w-full px-3 py-2 rounded-lg border type-label flex items-center justify-between transition-colors cursor-pointer ${
                  currentDraft.choice?.kind === 'unsure'
                    ? 'border-[#78490B] bg-[#F7EBD7] text-[#5C3706]'
                    : 'border-[#DCDFD5] bg-white text-[#334138] hover:bg-[#F7F8F5]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <HelpCircle className="w-4 h-4" />
                  Unsure / cannot confirm species
                </span>
                <span className="type-data text-[13px]">9</span>
              </button>
            </div>

            {/* Hidden-by-default model suggestion for blind human labeling */}
            {activeTask.preAnnotation && predictedSpecies && (
              <div className="rounded-lg border border-[#E2E4DC] bg-[#F7F6F1] px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 type-label text-[#334138]">
                    <Sparkles className="w-4 h-4 text-[#4F5D53]" />
                    Model suggestion
                  </span>
                  <button
                    type="button"
                    onClick={() => setRevealModelSuggestion((v) => !v)}
                    className="inline-flex items-center gap-1 type-meta font-semibold text-[#1E4332] hover:underline cursor-pointer"
                  >
                    {revealModelSuggestion ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" /> Hide
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" /> Reveal
                      </>
                    )}
                  </button>
                </div>

                {revealModelSuggestion ? (
                  <div className="mt-2 pt-2 border-t border-[#E2E4DC] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="type-label text-[#1A241D] truncate">
                        {predictedSpecies.commonName} ·{' '}
                        <span className="type-data">
                          {activeTask.preAnnotation.confidence}%
                        </span>
                      </p>
                      <p className="type-meta text-[#5A685E] truncate">
                        <span className="type-data text-[13px]">
                          {activeTask.preAnnotation.modelVersion}
                        </span>{' '}
                        (predicted — never auto-saved)
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleChooseSpecies({
                          kind: 'known',
                          speciesId: activeTask.preAnnotation!.speciesId,
                        })
                      }
                      className="px-2.5 py-1 rounded border border-[#1E4332] type-meta font-semibold text-[#1E4332] hover:bg-[#E8F0EB] shrink-0 cursor-pointer"
                    >
                      Use
                    </button>
                  </div>
                ) : (
                  <p className="mt-1 type-meta text-[#5A685E]">
                    Hidden during independent review to prevent anchoring bias.
                  </p>
                )}
              </div>
            )}

            {/* Explicit Symptom Assessment — Not assessed is strictly separate from No visible symptoms */}
            <div className="pt-2 border-t border-[#ECECE5]">
              <p className="type-label text-[#1A241D] mb-1.5">
                Foliar symptom check
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'not_assessed', label: 'Not assessed' },
                    { id: 'no_visible_symptoms', label: 'None visible' },
                    { id: 'observed', label: 'Observed' },
                  ] as const
                ).map((opt) => {
                  const active = currentDraft.symptomAssessment.kind === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSetSymptomMode(opt.id)}
                      data-testid={`symptom-mode-${opt.id}`}
                      aria-pressed={active}
                      className={`px-2 py-1.5 rounded-lg border type-meta font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'border-[#1E4332] bg-[#E8F0EB] text-[#1E4332]'
                          : 'border-[#DCDFD5] bg-white text-[#4F5D53] hover:bg-[#F7F8F5]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {currentDraft.symptomAssessment.kind === 'observed' && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {OBSERVABLE_SYMPTOMS.map((tag) => {
                    const checked =
                      currentDraft.symptomAssessment.kind === 'observed' &&
                      currentDraft.symptomAssessment.symptoms.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => handleToggleSymptomTag(tag)}
                        aria-pressed={checked}
                        className={`px-2.5 py-1 rounded border type-meta transition-colors cursor-pointer ${
                          checked
                            ? 'border-[#8F241E] bg-[#FDF1F0] text-[#7D1D18] font-semibold'
                            : 'border-[#DCDFD5] bg-white text-[#4F5D53] hover:bg-[#F7F8F5]'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              )}
              <p className="mt-1.5 type-meta text-[#5A685E]">
                Visual symptoms are differential observations, never confirmed lab diagnoses.
              </p>
            </div>

            {/* Only show substrate metadata if this task is explicitly a root/soil photo task */}
            {taskType === 'root_soil_photo' && activeTask.substrateMeta && (
              <div className="pt-2 border-t border-[#ECECE5] type-meta text-[#4F5D53] space-y-1">
                <p className="type-label text-[#1A241D]">Root / substrate metadata</p>
                <p>
                  Mix:{' '}
                  <span className="type-data text-[13px] text-[#1A241D]">
                    {activeTask.substrateMeta.soilMixType}
                  </span>{' '}
                  · Drainage hole:{' '}
                  <span className="type-data text-[13px] text-[#1A241D]">
                    {activeTask.substrateMeta.hasDrainageHole ? 'yes' : 'no'}
                  </span>
                </p>
              </div>
            )}

            {/* Collapsible Note drawer */}
            <div className="border-t border-[#ECECE5] pt-2">
              <button
                type="button"
                onClick={() => setShowNoteDrawer((v) => !v)}
                className="w-full flex items-center justify-between type-label text-[#334138] hover:text-[#1A241D] cursor-pointer"
              >
                <span>
                  Annotator note {currentDraft.annotatorNote.trim() ? '· added' : '(optional)'}
                </span>
                {showNoteDrawer ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>
              {showNoteDrawer && (
                <textarea
                  rows={2}
                  value={currentDraft.annotatorNote}
                  onChange={(e) =>
                    updateDraft((prev) => ({ ...prev, annotatorNote: e.target.value }))
                  }
                  placeholder="Optional observation about leaf angle, lighting, or ambiguity…"
                  className="mt-2 w-full rounded-lg border border-[#DCDFD5] bg-white px-2.5 py-1.5 type-label font-normal text-[#1A241D] focus:outline-none focus:border-[#1E4332]"
                />
              )}
            </div>

            {/* Collapsible Provenance drawer */}
            <div className="border-t border-[#ECECE5] pt-2">
              <button
                type="button"
                onClick={() => setShowProvenanceDrawer((v) => !v)}
                className="w-full flex items-center justify-between type-label text-[#334138] hover:text-[#1A241D] cursor-pointer"
              >
                <span>Provenance &amp; rights</span>
                {showProvenanceDrawer ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>
              {showProvenanceDrawer && (
                <dl className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1 type-meta text-[#4F5D53]">
                  <dt>Origin</dt>
                  <dd className="type-data text-[13px] text-[#1A241D]">
                    {activeTask.dataOrigin ?? 'observed'}
                  </dd>
                  <dt>Rights</dt>
                  <dd className="type-data text-[13px] text-[#1A241D]">
                    {activeTask.rightsReview ?? 'unreviewed'}
                  </dd>
                  <dt>Original photo</dt>
                  <dd className="type-data text-[13px] text-[#1A241D]">
                    {activeTask.originalPhoto ? 'yes' : 'no'}
                  </dd>
                  <dt>Plant group</dt>
                  <dd className="type-data text-[13px] text-[#1A241D] truncate">
                    {activeTask.plantInstanceId ?? '—'}
                  </dd>
                  <dt>Eval approved</dt>
                  <dd className="type-meta font-semibold text-[#1A241D]">
                    {activeTask.humanReviewed ? 'yes' : 'pending review'}
                  </dd>
                </dl>
              )}
              {onOpenSpeciesReference && (
                <button
                  type="button"
                  onClick={onOpenSpeciesReference}
                  className="mt-2 type-meta font-semibold text-[#1E4332] hover:underline cursor-pointer"
                >
                  Open species identification reference →
                </button>
              )}
            </div>
          </div>

          {/* Inline Flag prompt when active */}
          {flagPromptOpen && (
            <div className="shrink-0 border-t border-[#E2D9C5] bg-[#FAF6EC] px-3.5 py-2.5 space-y-2">
              <label htmlFor="focus-flag-reason" className="block type-label text-[#5C3706]">
                Flag reason (sent to Review queue)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  ref={flagInputRef}
                  id="focus-flag-reason"
                  type="text"
                  value={flagReasonInput}
                  onChange={(e) => setFlagReasonInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleConfirmFlag();
                    } else if (e.key === 'Escape') {
                      setFlagPromptOpen(false);
                    }
                  }}
                  placeholder="e.g. Blurry leaf, duplicate photo, wrong crop"
                  className="flex-1 rounded-lg border border-[#D8C9A9] bg-white px-2.5 py-1.5 type-label font-normal text-[#1A241D] focus:outline-none focus:border-[#78490B]"
                />
                <button
                  type="button"
                  onClick={handleConfirmFlag}
                  disabled={saveState.kind === 'saving'}
                  className="px-3 py-1.5 rounded-lg bg-[#78490B] text-white type-meta font-semibold hover:bg-[#5E3808] disabled:opacity-50 cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setFlagPromptOpen(false)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#DCDFD5] bg-white type-meta text-[#4F5D53] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Pinned bottom action bar — always visible without page scroll at 1440×960 and 390×844 */}
          <div className="shrink-0 border-t border-[#DCDFD5] bg-[#FCFBF8] px-3.5 py-2.5">
            {!currentDraft.choice && (
              <p className="mb-1.5 type-meta text-[#5A685E]">
                Select a species (1–8) or mark Unsure (9) to enable saving.
              </p>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="focus-save-next-btn"
                disabled={!canSaveLabel || saveState.kind === 'saving'}
                onClick={handleSaveAndNext}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1E4332] text-white type-label hover:bg-[#163426] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                {saveState.kind === 'saving' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                <span>Save &amp; next</span>
              </button>

              <button
                type="button"
                data-testid="focus-flag-btn"
                disabled={saveState.kind === 'saving'}
                onClick={() => {
                  setFlagPromptOpen((v) => !v);
                  requestAnimationFrame(() => flagInputRef.current?.focus());
                }}
                title="Flag for review (F)"
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#DCDFD5] bg-white type-meta font-semibold text-[#334138] hover:bg-[#F4F3EE] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Flag className="w-3.5 h-3.5" />
                <span>Flag</span>
              </button>

              <button
                type="button"
                data-testid="focus-skip-btn"
                disabled={saveState.kind === 'saving'}
                onClick={handleSkip}
                title="Skip task (S)"
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#DCDFD5] bg-white type-meta font-semibold text-[#334138] hover:bg-[#F4F3EE] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <SkipForward className="w-3.5 h-3.5" />
                <span>Skip</span>
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
