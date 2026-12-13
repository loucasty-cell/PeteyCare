import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Filter,
  FlaskConical,
  ImagePlus,
  Layers,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  ScanSearch,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AnnotationTask, DatasetSplit, RightsReviewStatus } from '../types/annotation';
import { getSpeciesById, SPECIES_REGISTRY, UNKNOWN_SPECIES_ID } from '../engine/careEngine';
import {
  applyConnectedStratifiedSplit,
  applyReviewIntent,
  approveTaskForEvaluation,
  computeDatasetBucketCounts,
  computeSplitOverlaps,
  computeTaskBlockerReasons,
  taskMatchesBucket,
  type DatasetBucket,
  type ReviewBlockerBucket,
  type ReviewIntent,
} from '../engine/labelingWorkflow';
import {
  evaluatePersistedReleaseAudit,
  serializeCanonicalJsonl,
  type ReleaseBlocker,
  type ReleaseView,
} from '../engine/releaseVerification';
import {
  buildTasksFromDetections,
  generateFixtureDatasetBatch,
  loadAnnotationTasks,
  parseImportedDatasetText,
  saveAnnotationTasks,
  triggerTextDownload,
} from '../store/datasetDb';
import { compressImageFileToDataUrl } from './AnnotationCanvas';
import { FocusLabelingView } from './FocusLabelingView';
import { DatasetAnalyticsPanel } from './DatasetAnalyticsPanel';
import { useLab } from '../store/LabContext';
import { useAuth } from '../store/AuthContext';
import { usePlatform } from '../store/PlatformContext';
import { parseSafeJsonResponse, safeFetchJson } from '../lib/safeJsonFetch';
import { taskStore, type PersistedTaskDraft } from '../store/taskStore';
import {
  deriveWorkflowGraph,
  type WorkflowActionTarget,
  type WorkflowNodeId,
} from '../engine/workflowGraph';
import {
  deriveNutritionResearchWorkflow,
  extractNutritionNetworkArtifact,
  NUTRITION_RISK_RESEARCH_DOMAIN,
  NUTRITION_RISK_TASK_TYPE,
  type NutritionActionTarget,
  type NutritionRiskLabSummary,
} from '../engine/nutritionRiskContract';
import { NutritionWorkflowBranch } from './workflow/NutritionWorkflowBranch';
import { PeteyPlantMeasuredExportGatePanel } from './workflow/PeteyPlantMeasuredExportGatePanel';
import {
  DatasetDecisionTriagePanel,
  TRIAGE_LANE_LABELS,
} from './DatasetDecisionTriagePanel';
import type {
  DatasetTriageDecisionResult,
  DatasetTriageLane,
} from '../types/decisions';

const LazyWorkflowGraphView = lazy(() =>
  import('./workflow/WorkflowGraphView').then((m) => ({ default: m.WorkflowGraphView }))
);

export type DatasetTab = 'tasks' | 'focus' | 'review' | 'workflow' | 'releases' | 'insights' | 'demo';

interface DatasetsWorkbenchProps {
  initialTab?: DatasetTab;
  onFocusModeChange?: (active: boolean) => void;
}

interface FrozenReleaseListItem {
  id: string;
  releaseTag: string;
  view: ReleaseView;
}

const VALID_TABS: DatasetTab[] = [
  'tasks',
  'focus',
  'review',
  'workflow',
  'releases',
  'insights',
  'demo',
];
const VALID_WORKFLOW_NODES: WorkflowNodeId[] = [
  'import',
  'rights-dedupe',
  'human-label',
  'review-split',
  'train-calibrate',
  'locked-holdout',
  'evaluate',
  'release',
];
const VALID_BUCKETS: DatasetBucket[] = ['to-label', 'needs-review', 'blocked', 'approved', 'all'];
const VALID_BLOCKERS: Array<ReviewBlockerBucket | 'all'> = [
  'all',
  'missing-rights',
  'missing-original',
  'pending-review',
  'duplicate',
  'split-overlap',
  'model-disagreement',
  'synthetic',
];

const BLOCKER_LABELS: Record<ReviewBlockerBucket, string> = {
  'missing-rights': 'Missing rights',
  'missing-original': 'Missing original',
  'pending-review': 'Pending review',
  duplicate: 'Possible duplicate',
  'split-overlap': 'Split overlap',
  'model-disagreement': 'Model disagreement',
  synthetic: 'Synthetic',
};

function readDatasetQueryFromHash(): {
  tab: DatasetTab | null;
  bucket: DatasetBucket | null;
  blocker: ReviewBlockerBucket | 'all' | null;
  taskId: string | null;
  demo: boolean;
  nodeId: WorkflowNodeId | null;
  releaseId: string | null;
  search: string | null;
  species: string | null;
  split: string | null;
} {
  const hash = window.location.hash || '';
  const qIndex = hash.indexOf('?');
  if (qIndex < 0) {
    return {
      tab: null,
      bucket: null,
      blocker: null,
      taskId: null,
      demo: false,
      nodeId: null,
      releaseId: null,
      search: null,
      species: null,
      split: null,
    };
  }
  const params = new URLSearchParams(hash.slice(qIndex + 1));
  const rawTab = params.get('tab') as DatasetTab | null;
  const rawBucket = params.get('bucket') as DatasetBucket | null;
  const rawBlocker = params.get('blocker') as ReviewBlockerBucket | 'all' | null;
  const rawNode = params.get('node') as WorkflowNodeId | null;
  return {
    tab: rawTab && VALID_TABS.includes(rawTab) ? rawTab : null,
    bucket: rawBucket && VALID_BUCKETS.includes(rawBucket) ? rawBucket : null,
    blocker: rawBlocker && VALID_BLOCKERS.includes(rawBlocker) ? rawBlocker : null,
    taskId: params.get('task'),
    demo: params.get('demo') === '1',
    nodeId: rawNode && VALID_WORKFLOW_NODES.includes(rawNode) ? rawNode : null,
    releaseId: params.get('release'),
    search: params.get('q'),
    species: params.get('species'),
    split: params.get('split'),
  };
}

function writeDatasetQueryToHash(state: {
  tab: DatasetTab;
  bucket: DatasetBucket;
  blocker: ReviewBlockerBucket | 'all';
  taskId: string | null;
  demo: boolean;
  nodeId: WorkflowNodeId | null;
  releaseId: string | null;
  search: string;
  species: string;
  split: string;
}) {
  const params = new URLSearchParams();
  if (state.tab !== 'tasks') params.set('tab', state.tab);
  if (state.bucket !== 'all') params.set('bucket', state.bucket);
  if (state.blocker !== 'all') params.set('blocker', state.blocker);
  if (state.taskId) params.set('task', state.taskId);
  if (state.tab === 'focus' && state.demo) params.set('demo', '1');
  if (state.tab === 'workflow' && state.nodeId) params.set('node', state.nodeId);
  if (state.releaseId) params.set('release', state.releaseId);
  if (state.search.trim()) params.set('q', state.search.trim());
  if (state.species !== 'all') params.set('species', state.species);
  if (state.split !== 'all') params.set('split', state.split);

  const query = params.toString();
  const nextHash = query ? `#datasets?${query}` : '#datasets';
  if (window.location.hash !== nextHash) {
    window.history.replaceState(null, '', nextHash);
  }
}

function isSyntheticTask(task: AnnotationTask): boolean {
  return task.source === 'fixture-batch' || task.dataOrigin === 'synthetic';
}

export const DatasetsWorkbench: React.FC<DatasetsWorkbenchProps> = ({
  initialTab,
  onFocusModeChange,
}) => {
  const { detections, navigate } = useLab();
  const { user, signInWithGoogle, getIdToken } = useAuth();
  const { overview, loading: platformLoading, error: platformError, refreshPlatform } = usePlatform();

  const initialQuery = useMemo(() => readDatasetQueryFromHash(), []);

  const [tasks, setTasks] = useState<AnnotationTask[]>([]);
  const [loadingTasks, setLoadingTasks] = useState(true);
  const [serverDurableAvailable, setServerDurableAvailable] = useState(false);
  const [storageConfigured, setStorageConfigured] = useState(false);

  // Reactive localStorage draft snapshot from TaskStore
  const persistedDraftsMap = useSyncExternalStore(
    useCallback((listener) => taskStore.subscribe(listener), []),
    useCallback(() => taskStore.getSnapshot(), [])
  );
  const recoveredDrafts = useMemo(
    () => Object.values(persistedDraftsMap).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [persistedDraftsMap]
  );
  const findDraftForTask = useCallback(
    (task: AnnotationTask): PersistedTaskDraft | null => {
      if (persistedDraftsMap[task.id]) return persistedDraftsMap[task.id];
      for (const d of recoveredDrafts) {
        if (d.sampleId === task.sampleId) return d;
      }
      return null;
    },
    [persistedDraftsMap, recoveredDrafts]
  );

  const [activeTab, setActiveTab] = useState<DatasetTab>(
    initialQuery.tab ?? initialTab ?? 'tasks'
  );
  const [bucket, setBucket] = useState<DatasetBucket>(initialQuery.bucket ?? 'to-label');
  const [blockerFilter, setBlockerFilter] = useState<ReviewBlockerBucket | 'all'>(
    initialQuery.blocker ?? 'all'
  );
  const [search, setSearch] = useState(initialQuery.search ?? '');
  const [speciesFilter, setSpeciesFilter] = useState(initialQuery.species ?? 'all');
  const [splitFilter, setSplitFilter] = useState(initialQuery.split ?? 'all');
  const [disagreementOnly, setDisagreementOnly] = useState(false);
  const [lowConfOnly, setLowConfOnly] = useState(false);
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);

  const [focusTaskId, setFocusTaskId] = useState<string | null>(initialQuery.taskId);
  const [focusIsDemo, setFocusIsDemo] = useState<boolean>(initialQuery.demo);
  const [reviewTaskId, setReviewTaskId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'info' | 'warn' | 'ok'; text: string } | null>(
    null
  );

  // Import sheet state
  const [importOpen, setImportOpen] = useState(false);
  const [importSourceTab, setImportSourceTab] = useState<'photos' | 'csv' | 'lens'>('photos');
  const [importBusy, setImportBusy] = useState(false);
  const [importCreator, setImportCreator] = useState('');
  const [importLicense, setImportLicense] = useState('CC-BY-4.0 (original lab capture)');
  const [importSourceUrl, setImportSourceUrl] = useState('internal://peteycare-lab/upload');
  const [importRights, setImportRights] = useState<RightsReviewStatus>('unreviewed');
  const [importOriginalPhoto, setImportOriginalPhoto] = useState(true);
  const [importPlantPrefix, setImportPlantPrefix] = useState('PLT');
  const [importHouseholdId, setImportHouseholdId] = useState('');
  const [pendingPhotoFiles, setPendingPhotoFiles] = useState<File[]>([]);
  const [csvText, setCsvText] = useState('');
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const csvFileInputRef = useRef<HTMLInputElement | null>(null);

  // Review editor draft state
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewRevealModel, setReviewRevealModel] = useState(false);
  const [reviewRights, setReviewRights] = useState<RightsReviewStatus>('unreviewed');
  const [reviewOriginal, setReviewOriginal] = useState(false);
  const [reviewCreator, setReviewCreator] = useState('');
  const [reviewLicense, setReviewLicense] = useState('');
  const [reviewSourceUrl, setReviewSourceUrl] = useState('');
  const [reviewPlantId, setReviewPlantId] = useState('');
  const [reviewClusterId, setReviewClusterId] = useState('');
  const [reviewHouseholdId, setReviewHouseholdId] = useState('');
  const [reviewSplit, setReviewSplit] = useState<DatasetSplit>('unassigned');

  // Releases & Workflow view state
  const [frozenReleases, setFrozenReleases] = useState<FrozenReleaseListItem[]>([]);
  const [selectedWorkflowReleaseId, setSelectedWorkflowReleaseId] = useState<string | null>(
    initialQuery.releaseId
  );
  const [selectedWorkflowNodeId, setSelectedWorkflowNodeId] = useState<WorkflowNodeId>(
    initialQuery.nodeId ?? 'import'
  );
  const [releaseTagInput, setReleaseTagInput] = useState('');
  const [freezingRelease, setFreezingRelease] = useState(false);
  const [freezeBlockers, setFreezeBlockers] = useState<ReleaseBlocker[]>([]);
  const [previewAuditView, setPreviewAuditView] = useState<ReleaseView | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  // Sync external initialTab alias switches (e.g. #releases -> releases)
  useEffect(() => {
    if (initialTab && initialTab !== activeTab && !readDatasetQueryFromHash().tab) {
      setActiveTab(initialTab);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab]);

  // Keep browser Back/Forward deep links working cleanly across Datasets sub-tabs & filters
  useEffect(() => {
    const onHashChange = () => {
      const q = readDatasetQueryFromHash();
      if (q.tab) setActiveTab(q.tab);
      if (q.bucket) setBucket(q.bucket);
      if (q.blocker) setBlockerFilter(q.blocker);
      if (q.nodeId) setSelectedWorkflowNodeId(q.nodeId);
      if (q.releaseId !== null) setSelectedWorkflowReleaseId(q.releaseId);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Inform App shell whenever Focus mode is active so sidebar & global bars hide cleanly
  useEffect(() => {
    onFocusModeChange?.(activeTab === 'focus');
    return () => {
      onFocusModeChange?.(false);
    };
  }, [activeTab, onFocusModeChange]);

  // Keep URL query parameters in sync for shareable / reload-safe filter state
  useEffect(() => {
    writeDatasetQueryToHash({
      tab: activeTab,
      bucket,
      blocker: blockerFilter,
      taskId: activeTab === 'focus' ? focusTaskId : null,
      demo: focusIsDemo,
      nodeId: activeTab === 'workflow' ? selectedWorkflowNodeId : null,
      releaseId: selectedWorkflowReleaseId,
      search,
      species: speciesFilter,
      split: splitFilter,
    });
  }, [
    activeTab,
    bucket,
    blockerFilter,
    focusTaskId,
    focusIsDemo,
    selectedWorkflowNodeId,
    selectedWorkflowReleaseId,
    search,
    speciesFilter,
    splitFilter,
  ]);

  const [serverTasksIssue, setServerTasksIssue] = useState<{
    code: string;
    message: string;
    retryable: boolean;
  } | null>(null);

  // Hydrate tasks from authoritative Postgres API + offline IndexedDB cache (kept separate for synthetic/local drafts)
  const hydrateTasks = useCallback(async () => {
    setLoadingTasks(true);
    setServerTasksIssue(null);
    try {
      const [localResult, serverResult] = await Promise.all([
        loadAnnotationTasks(),
        safeFetchJson<{
          ok?: boolean;
          durable?: boolean;
          storageConfigured?: boolean;
          items?: AnnotationTask[];
        }>('/api/tasks?includeSynthetic=false&limit=200'),
      ]);

      let merged: AnnotationTask[] = [...localResult.tasks];

      if (serverResult.ok && serverResult.data && typeof serverResult.data === 'object') {
        const payload = serverResult.data;
        setServerDurableAvailable(Boolean(payload.durable));
        setStorageConfigured(Boolean(payload.storageConfigured));

        if (Array.isArray(payload.items)) {
          const bySample = new Map<string, AnnotationTask>();
          // Keep synthetic local fixtures & unsynced local photo dataUrls cleanly
          for (const localTask of localResult.tasks) {
            bySample.set(localTask.sampleId, localTask);
          }
          for (const serverTask of payload.items) {
            const localMatch = bySample.get(serverTask.sampleId);
            bySample.set(serverTask.sampleId, {
              ...serverTask,
              // Preserve local preview imageDataUrl if server omits inline base64
              imageDataUrl: serverTask.imageDataUrl ?? localMatch?.imageDataUrl,
            });
          }
          merged = Array.from(bySample.values());
        }
      } else {
        setServerDurableAvailable(false);
        if (!serverResult.ok) {
          setServerTasksIssue({
            code: serverResult.code,
            message: serverResult.error,
            retryable: serverResult.retryable,
          });
        }
      }

      setTasks(merged);
    } finally {
      setLoadingTasks(false);
    }
  }, []);

  useEffect(() => {
    void hydrateTasks();
  }, [hydrateTasks]);

  const loadServerReleases = useCallback(async () => {
    if (!user) {
      setFrozenReleases([]);
      return;
    }
    try {
      const token = await getIdToken();
      if (!token) return;
      const result = await safeFetchJson<{
        storageConfigured?: boolean;
        releases?: FrozenReleaseListItem[];
      }>('/api/releases', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!result.ok || !result.data || typeof result.data !== 'object') return;
      const data = result.data;
      if (typeof data.storageConfigured === 'boolean') {
        setStorageConfigured(data.storageConfigured);
      }
      if (Array.isArray(data.releases)) {
        setFrozenReleases(data.releases);
      }
    } catch {
      // Handled gracefully in Releases tab
    }
  }, [user, getIdToken]);

  useEffect(() => {
    if (activeTab === 'releases' || activeTab === 'workflow') {
      void loadServerReleases();
    }
  }, [activeTab, loadServerReleases]);

  // Separate real specimens from synthetic Demo workspace rows
  const realTasks = useMemo(() => tasks.filter((t) => !isSyntheticTask(t)), [tasks]);
  const demoTasks = useMemo(() => tasks.filter((t) => isSyntheticTask(t)), [tasks]);

  const splitOverlaps = useMemo(() => computeSplitOverlaps(realTasks), [realTasks]);
  const bucketCounts = useMemo(
    () => computeDatasetBucketCounts(realTasks),
    [realTasks]
  );

  // Per-blocker counts for clickable Review buckets
  const reviewBlockerCounts = useMemo(() => {
    const counts: Record<ReviewBlockerBucket, number> = {
      'missing-rights': 0,
      'missing-original': 0,
      'pending-review': 0,
      duplicate: 0,
      'split-overlap': 0,
      'model-disagreement': 0,
      synthetic: 0,
    };
    for (const t of realTasks) {
      const reasons = computeTaskBlockerReasons(
        t,
        splitOverlaps.overlappingPlantIds,
        splitOverlaps.overlappingClusterIds
      );
      for (const r of reasons) {
        counts[r] = (counts[r] ?? 0) + 1;
      }
    }
    return counts;
  }, [realTasks, splitOverlaps]);

  // Compute local preview audit for Releases tab (explicitly Preview / Blocked — never Verified!)
  useEffect(() => {
    const report = evaluatePersistedReleaseAudit(realTasks, {
      requireVerifiedStorage: false,
      storageAdapter: {
        configured: storageConfigured,
        verifyAsset(task: AnnotationTask) {
          return {
            sampleId: task.sampleId,
            objectKey: task.storageObjectKey ?? '',
            objectVersion: task.storageObjectVersion ?? '',
            sha256: task.assetSha256 ?? '',
            byteLength: task.imageDataUrl ? task.imageDataUrl.length : 0,
            verified: Boolean(task.storageObjectKey && task.assetSha256),
            reason: task.storageObjectKey
              ? undefined
              : 'Original bytes are verified only on server freeze.',
          };
        },
      },
    });
    if (report.releaseBlocked) {
      setPreviewAuditView({
        status: 'blocked',
        blockers: report.blockers,
        inspectedCount: report.inspectedCount,
        eligibleCount: report.eligibleCount,
      });
    } else {
      setPreviewAuditView({
        status: 'preview',
        inspectedCount: report.inspectedCount,
        eligibleCount: report.eligibleCount,
        blockers: report.blockers,
      });
    }
  }, [realTasks, storageConfigured]);

  const persistLocalCache = useCallback((nextTasks: AnnotationTask[]) => {
    setTasks(nextTasks);
    void saveAnnotationTasks(nextTasks);
  }, []);

  // Filtered real tasks for Tasks table
  const filteredRealTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return realTasks.filter((t) => {
      if (!taskMatchesBucket(t, bucket, splitOverlaps)) return false;
      if (blockerFilter !== 'all') {
        const reasons = computeTaskBlockerReasons(
          t,
          splitOverlaps.overlappingPlantIds,
          splitOverlaps.overlappingClusterIds
        );
        if (!reasons.includes(blockerFilter)) return false;
      }
      if (speciesFilter !== 'all') {
        const sp = t.groundTruthSpeciesId ?? t.preAnnotation?.speciesId ?? '';
        if (sp !== speciesFilter) return false;
      }
      if (splitFilter !== 'all' && t.split !== splitFilter) return false;
      if (disagreementOnly) {
        if (
          !t.groundTruthSpeciesId ||
          !t.preAnnotation ||
          t.groundTruthSpeciesId === t.preAnnotation.speciesId
        ) {
          return false;
        }
      }
      if (lowConfOnly && (!t.preAnnotation || t.preAnnotation.confidence >= 70)) {
        return false;
      }
      if (q) {
        const hay = [
          t.sampleId,
          t.plantInstanceId ?? '',
          t.clusterId ?? '',
          t.householdId ?? '',
          t.captureContext,
          t.annotatorNote,
          t.groundTruthSpeciesId ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    realTasks,
    bucket,
    blockerFilter,
    speciesFilter,
    splitFilter,
    disagreementOnly,
    lowConfOnly,
    search,
    splitOverlaps,
  ]);

  // Calibrated Gemini Decision 1 Triage state (proposal-only session cache)
  const [decisionsBySampleId, setDecisionsBySampleId] = useState<
    Record<string, DatasetTriageDecisionResult>
  >({});
  const [selectedTriageSampleId, setSelectedTriageSampleId] = useState<string | null>(null);
  const [sortByReadiness, setSortByReadiness] = useState(false);
  const [triageLaneFilter, setTriageLaneFilter] = useState<
    DatasetTriageLane | 'human_review' | 'all'
  >('all');

  const handleRecordDecision = useCallback((result: DatasetTriageDecisionResult) => {
    setDecisionsBySampleId((prev) => ({
      ...prev,
      [result.sampleId]: result,
    }));
  }, []);

  const handleClearDecisions = useCallback(() => {
    setDecisionsBySampleId({});
    setTriageLaneFilter('all');
    setSortByReadiness(false);
  }, []);

  const displayedRealTasks = useMemo(() => {
    let list = filteredRealTasks;
    if (triageLaneFilter !== 'all') {
      list = list.filter(
        (t) => decisionsBySampleId[t.sampleId]?.triageLane.effectiveChoice === triageLaneFilter
      );
    }
    if (sortByReadiness) {
      list = [...list].sort((a, b) => {
        const scoreA = decisionsBySampleId[a.sampleId]?.readiness.score ?? -1;
        const scoreB = decisionsBySampleId[b.sampleId]?.readiness.score ?? -1;
        return scoreB - scoreA;
      });
    }
    return list;
  }, [filteredRealTasks, triageLaneFilter, sortByReadiness, decisionsBySampleId]);

  // Review queue tasks
  const reviewQueueTasks = useMemo(() => {
    return realTasks.filter((t) => {
      if (blockerFilter !== 'all') {
        return computeTaskBlockerReasons(
          t,
          splitOverlaps.overlappingPlantIds,
          splitOverlaps.overlappingClusterIds
        ).includes(blockerFilter);
      }
      return (
        taskMatchesBucket(t, 'needs-review', splitOverlaps) ||
        taskMatchesBucket(t, 'blocked', splitOverlaps) ||
        (t.status === 'labeled' && !t.humanReviewed)
      );
    });
  }, [realTasks, blockerFilter, splitOverlaps]);

  const activeReviewTask = useMemo(() => {
    if (reviewQueueTasks.length === 0) return null;
    return reviewQueueTasks.find((t) => t.id === reviewTaskId) ?? reviewQueueTasks[0];
  }, [reviewQueueTasks, reviewTaskId]);

  // Populate Review editor fields whenever activeReviewTask changes
  useEffect(() => {
    if (!activeReviewTask) return;
    setReviewRevealModel(false);
    setReviewRights(activeReviewTask.rightsReview ?? 'unreviewed');
    setReviewOriginal(Boolean(activeReviewTask.originalPhoto));
    setReviewCreator(activeReviewTask.creator ?? '');
    setReviewLicense(activeReviewTask.license ?? '');
    setReviewSourceUrl(activeReviewTask.sourceUrl ?? '');
    setReviewPlantId(activeReviewTask.plantInstanceId ?? '');
    setReviewClusterId(activeReviewTask.clusterId ?? '');
    setReviewHouseholdId(activeReviewTask.householdId ?? '');
    setReviewSplit(activeReviewTask.split);
  }, [activeReviewTask?.id, activeReviewTask?.revisionCount]);

  // Single authoritative write handler for Focus mode intents
  const handleCommitIntent = useCallback(
    async (task: AnnotationTask, intent: ReviewIntent) => {
      const isSynth = isSyntheticTask(task);

      // Durable server write path when signed in & non-synthetic & server Postgres available
      if (!isSynth && user && serverDurableAvailable) {
        try {
          const token = await getIdToken();
          if (!token) {
            return {
              ok: false,
              durable: false,
              error: 'Session token expired. Sign in again to save durably (your draft is kept).',
            };
          }
          const res = await fetch(`/api/tasks/${encodeURIComponent(task.sampleId)}/intent`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(intent),
          });
          const parsed = await parseSafeJsonResponse<{
            ok?: boolean;
            durable?: boolean;
            code?: string;
            error?: string;
            actualRevision?: number;
            task?: AnnotationTask;
          }>(res);
          const body = parsed.ok ? parsed.data : {};
          if (!parsed.ok || !res.ok || !body.ok || !body.task) {
            return {
              ok: false,
              durable: false,
              conflict: res.status === 409 || body.code === 'CONFLICT_REVISION_MISMATCH',
              actualRevision: body.actualRevision,
              error: !parsed.ok
                ? `${parsed.code}: ${parsed.error} Draft preserved.`
                : body.error ?? `Server returned HTTP ${res.status}. Draft preserved.`,
            };
          }
          const updatedTask: AnnotationTask = {
            ...body.task,
            imageDataUrl: task.imageDataUrl ?? body.task.imageDataUrl,
          };
          const nextTasks = tasks.map((t) => (t.id === task.id ? updatedTask : t));
          persistLocalCache(nextTasks);
          void refreshPlatform();
          return { ok: true, durable: Boolean(body.durable), task: updatedTask };
        } catch (err) {
          return {
            ok: false,
            durable: false,
            error:
              err instanceof Error
                ? `${err.message} — draft preserved.`
                : 'Network error while saving — draft preserved.',
          };
        }
      }

      // Local / demo fallback path: explicitly marked non-durable, never called "synced"
      const applied = applyReviewIntent(task, intent);
      if (!applied.ok || !applied.task) {
        return {
          ok: false,
          durable: false,
          conflict: applied.code === 'CONFLICT_REVISION_MISMATCH',
          actualRevision: applied.actualRevision,
          error: applied.error ?? 'Invalid review intent.',
        };
      }
      const nextTasks = tasks.map((t) => (t.id === task.id ? applied.task! : t));
      persistLocalCache(nextTasks);
      return {
        ok: true,
        durable: false,
        task: applied.task,
        localReason: isSynth
          ? 'Synthetic demo draft — excluded from verified releases'
          : !user
            ? 'Local browser draft — sign in with Google for durable server saves'
            : 'Local browser draft — server persistence unavailable',
      };
    },
    [user, serverDurableAvailable, getIdToken, tasks, persistLocalCache, refreshPlatform]
  );

  const handleAttachImage = useCallback(
    (taskId: string, dataUrl: string | undefined, fileName?: string) => {
      const nextTasks = tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              imageDataUrl: dataUrl,
              imageFileName: fileName ?? t.imageFileName,
              originalPhoto: Boolean(dataUrl),
            }
          : t
      );
      persistLocalCache(nextTasks);
    },
    [tasks, persistLocalCache]
  );

  const handleRefreshSingleTask = useCallback(async () => {
    await hydrateTasks();
  }, [hydrateTasks]);

  // Launch Focus Mode on the next unlabeled task (or specific task)
  const openFocusMode = useCallback(
    (taskId?: string | null, demo = false) => {
      const pool = demo ? demoTasks : realTasks;
      const target =
        (taskId && pool.find((t) => t.id === taskId)) ||
        pool.find((t) => t.status === 'unlabeled') ||
        pool[0];
      if (!target) {
        setNotice({
          tone: 'info',
          text: demo
            ? 'Load a synthetic fixture batch first to try Focus mode in Demo workspace.'
            : 'Import photos first to begin labeling.',
        });
        return;
      }
      setFocusIsDemo(demo);
      setFocusTaskId(target.id);
      setActiveTab('focus');
    },
    [demoTasks, realTasks]
  );

  // Import execution across Photos / CSV / Detection Lens
  const handleRunImport = useCallback(async () => {
    setImportBusy(true);
    setNotice(null);
    try {
      let incoming: AnnotationTask[] = [];
      const nowIso = new Date().toISOString();
      const existingIds = new Set(tasks.map((t) => t.sampleId));

      if (importSourceTab === 'photos') {
        if (pendingPhotoFiles.length === 0) {
          setNotice({ tone: 'warn', text: 'Choose one or more specimen photos to import.' });
          return;
        }
        const prefix = importPlantPrefix.trim() || 'PLT';
        for (let i = 0; i < pendingPhotoFiles.length; i++) {
          const file = pendingPhotoFiles[i];
          const dataUrl = await compressImageFileToDataUrl(file);
          const seq = String(realTasks.length + i + 1).padStart(4, '0');
          const sampleId = `petey-photo-${Date.now().toString(36).slice(-4)}-${seq}`;
          if (existingIds.has(sampleId)) continue;
          incoming.push({
            id: `task-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
            sampleId,
            source: 'manual',
            dataOrigin: 'observed',
            taskType: 'species_photo',
            plantInstanceId: `${prefix}-${seq}`,
            clusterId: `cluster-${sampleId}`,
            householdId: importHouseholdId.trim() || undefined,
            humanReviewed: false,
            rightsReview: importRights,
            domain: 'indoor',
            originalPhoto: importOriginalPhoto,
            sourceUrl: importSourceUrl.trim() || undefined,
            creator: importCreator.trim() || undefined,
            license: importLicense.trim() || undefined,
            proposalStatus: 'none',
            imageDataUrl: dataUrl,
            imageFileName: file.name,
            captureContext: `Imported photo (${file.name})`,
            split: 'unassigned',
            status: 'unlabeled',
            qualityIssue: 'none',
            preAnnotation: null,
            groundTruthSpeciesId: null,
            symptomAssessment: 'not_assessed',
            symptomTags: [],
            boxes: [],
            annotatorNote: '',
            createdAt: nowIso,
            annotatedAt: null,
            revisionCount: 0,
          });
        }
      } else if (importSourceTab === 'csv') {
        if (!csvText.trim()) {
          setNotice({ tone: 'warn', text: 'Paste CSV/JSONL rows or select a file first.' });
          return;
        }
        const parsed = parseImportedDatasetText(csvText, 'import.jsonl');
        incoming = parsed.tasks
          .filter((t) => !existingIds.has(t.sampleId) && !isSyntheticTask(t))
          .map((t) => ({
            ...t,
            taskType: 'species_photo',
            humanReviewed: false,
            rightsReview: t.rightsReview ?? importRights,
            creator: t.creator ?? (importCreator.trim() || undefined),
            license: t.license ?? (importLicense.trim() || undefined),
            sourceUrl: t.sourceUrl ?? (importSourceUrl.trim() || undefined),
            householdId: t.householdId ?? (importHouseholdId.trim() || undefined),
            symptomAssessment: t.symptomAssessment ?? 'not_assessed',
            symptomTags: t.symptomAssessment ? t.symptomTags : [],
          }));
      } else {
        incoming = buildTasksFromDetections(detections, tasks).map((t) => ({
          ...t,
          humanReviewed: false,
          rightsReview: importRights,
          creator: importCreator.trim() || undefined,
          license: importLicense.trim() || undefined,
          sourceUrl: importSourceUrl.trim() || undefined,
        }));
      }

      if (incoming.length === 0) {
        setNotice({
          tone: 'info',
          text: 'No new non-duplicate rows were found to import.',
        });
        return;
      }

      let finalImported = incoming;
      let durableMessage = 'Saved locally as browser draft (sign in for durable Postgres import).';

      if (user && serverDurableAvailable) {
        const token = await getIdToken();
        if (token) {
          const res = await fetch('/api/tasks/import', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ tasks: incoming }),
          });
          if (res.ok) {
            const parsed = await parseSafeJsonResponse<{
              tasks?: AnnotationTask[];
              storageConfigured?: boolean;
            }>(res);
            const serverTasks = parsed.ok ? parsed.data?.tasks : undefined;
            if (parsed.ok && Array.isArray(serverTasks)) {
              const payload = parsed.data;
              const localBySample = new Map(incoming.map((t) => [t.sampleId, t]));
              finalImported = serverTasks.map((st) => ({
                ...st,
                imageDataUrl: localBySample.get(st.sampleId)?.imageDataUrl ?? st.imageDataUrl,
              }));
              durableMessage = payload.storageConfigured
                ? 'Imported durably to PostgreSQL + private original-image storage.'
                : 'Imported durably to PostgreSQL (configure PETEY_PRIVATE_STORAGE_DIR for verified release freeze).';
            }
          }
        }
      }

      const nextAll = [...finalImported, ...tasks];
      persistLocalCache(nextAll);
      setPendingPhotoFiles([]);
      setCsvText('');
      setImportOpen(false);
      setBucket('to-label');
      setActiveTab('tasks');
      setNotice({
        tone: 'ok',
        text: `Imported ${finalImported.length} photo${finalImported.length === 1 ? '' : 's'}. ${durableMessage}`,
      });
      void refreshPlatform();
    } catch (err) {
      setNotice({
        tone: 'warn',
        text: err instanceof Error ? err.message : 'Import failed.',
      });
    } finally {
      setImportBusy(false);
    }
  }, [
    importSourceTab,
    pendingPhotoFiles,
    csvText,
    detections,
    tasks,
    realTasks.length,
    importPlantPrefix,
    importHouseholdId,
    importRights,
    importOriginalPhoto,
    importSourceUrl,
    importCreator,
    importLicense,
    user,
    serverDurableAvailable,
    getIdToken,
    persistLocalCache,
    refreshPlatform,
  ]);

  // Connected-component grouping & splitting across plant/cluster/household
  const handleAssignConnectedSplits = useCallback(async () => {
    const { updated, splitCounts } = applyConnectedStratifiedSplit(realTasks);
    const merged = [...updated, ...demoTasks];
    persistLocalCache(merged);
    setNotice({
      tone: 'ok',
      text: `Assigned connected-component grouped splits across plant/cluster/household boundaries (Train ${splitCounts.train} · Val ${splitCounts.val} · Test ${splitCounts.test}).`,
    });
  }, [realTasks, demoTasks, persistLocalCache]);

  // Explicit Review-stage adjudication (Approve for evaluation)
  const handleApproveReview = useCallback(async () => {
    if (!activeReviewTask) return;
    setReviewBusy(true);
    setNotice(null);
    try {
      const overrides = {
        rightsReview: reviewRights,
        originalPhoto: reviewOriginal,
        creator: reviewCreator.trim(),
        license: reviewLicense.trim(),
        sourceUrl: reviewSourceUrl.trim(),
        plantInstanceId: reviewPlantId.trim(),
        clusterId: reviewClusterId.trim(),
        householdId: reviewHouseholdId.trim() || undefined,
        split: reviewSplit,
      };

      if (user && serverDurableAvailable) {
        const token = await getIdToken();
        if (!token) {
          setNotice({ tone: 'warn', text: 'Sign in with Google to record durable review approval.' });
          return;
        }
        const res = await fetch(
          `/api/tasks/${encodeURIComponent(activeReviewTask.sampleId)}/approve-review`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              expectedRevision: activeReviewTask.revisionCount,
              ...overrides,
            }),
          }
        );
        const parsed = await parseSafeJsonResponse<{
          ok?: boolean;
          error?: string;
          task?: AnnotationTask;
        }>(res);
        const body = parsed.ok ? parsed.data : {};
        if (!parsed.ok || !res.ok || !body.ok || !body.task) {
          setNotice({
            tone: 'warn',
            text: !parsed.ok
              ? `${parsed.code}: ${parsed.error}`
              : body.error ?? 'Could not approve task review.',
          });
          return;
        }
        const updated: AnnotationTask = {
          ...body.task,
          imageDataUrl: activeReviewTask.imageDataUrl ?? body.task.imageDataUrl,
        };
        persistLocalCache(tasks.map((t) => (t.id === updated.id ? updated : t)));
        setNotice({
          tone: 'ok',
          text: `Approved ${updated.sampleId} for evaluation (rev ${updated.revisionCount}).`,
        });
        void refreshPlatform();
        return;
      }

      // Local demo fallback
      const mergedTask: AnnotationTask = { ...activeReviewTask, ...overrides };
      const res = approveTaskForEvaluation(mergedTask, activeReviewTask.revisionCount);
      if (!res.ok || !res.task) {
        setNotice({ tone: 'warn', text: res.error ?? 'Approval blocked.' });
        return;
      }
      persistLocalCache(tasks.map((t) => (t.id === res.task!.id ? res.task! : t)));
      setNotice({
        tone: 'info',
        text: `Approved locally (not synced to server). Sign in to record durable evaluation approval.`,
      });
    } finally {
      setReviewBusy(false);
    }
  }, [
    activeReviewTask,
    reviewRights,
    reviewOriginal,
    reviewCreator,
    reviewLicense,
    reviewSourceUrl,
    reviewPlantId,
    reviewClusterId,
    reviewHouseholdId,
    reviewSplit,
    user,
    serverDurableAvailable,
    getIdToken,
    tasks,
    persistLocalCache,
    refreshPlatform,
  ]);

  // Freeze verified immutable release on server
  const handleFreezeVerifiedRelease = useCallback(async () => {
    if (!user) {
      setNotice({ tone: 'warn', text: 'Sign in with Google to freeze a verified server release.' });
      return;
    }
    setFreezingRelease(true);
    setFreezeBlockers([]);
    setNotice(null);
    try {
      const token = await getIdToken();
      if (!token) {
        setNotice({ tone: 'warn', text: 'Authentication token unavailable.' });
        return;
      }
      const tag = releaseTagInput.trim() || undefined;
      const res = await fetch('/api/releases/freeze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          releaseTag: tag,
          idempotencyKey: tag ? `freeze-${tag}` : undefined,
        }),
      });
      const parsed = await parseSafeJsonResponse<{
        ok?: boolean;
        error?: string;
        release?: ReleaseView;
        audit?: { blockers?: ReleaseBlocker[] };
      }>(res);
      const body = parsed.ok ? parsed.data : {};
      if (!parsed.ok || !res.ok || !body.ok) {
        const blockers =
          body.release?.status === 'blocked'
            ? [...body.release.blockers]
            : body.audit?.blockers ?? [];
        setFreezeBlockers(blockers);
        setNotice({
          tone: 'warn',
          text: !parsed.ok
            ? `${parsed.code}: ${parsed.error}`
            : body.error ??
              `Release freeze blocked (${blockers.length} finding${blockers.length === 1 ? '' : 's'}). Click any blocker below to resolve it in Review.`,
        });
        return;
      }

      setReleaseTagInput('');
      setNotice({
        tone: 'ok',
        text:
          body.release?.status === 'verified'
            ? `Verified release ${body.release.releaseTag} frozen (${body.release.assetCount} assets · SHA-256 ${body.release.manifestSha256.slice(0, 12)}…).`
            : 'Verified release frozen.',
      });
      await loadServerReleases();
      void refreshPlatform();
    } finally {
      setFreezingRelease(false);
    }
  }, [user, getIdToken, releaseTagInput, loadServerReleases, refreshPlatform]);

  // Authenticated download of verified release bundle by immutable release ID
  const handleDownloadVerifiedBundle = useCallback(
    async (
      releaseId: string,
      releaseTag: string,
      bundle: 'canonical' | 'development' | 'locked-test' | 'audit'
    ) => {
      if (!user) return;
      const key = `${releaseId}:${bundle}`;
      setDownloadingKey(key);
      try {
        const token = await getIdToken();
        if (!token) return;
        const res = await fetch(
          `/api/releases/${encodeURIComponent(releaseId)}/download?bundle=${encodeURIComponent(bundle)}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        if (!res.ok) {
          const parsedErr = await parseSafeJsonResponse<{ error?: string }>(res);
          const errText = parsedErr.ok
            ? parsedErr.data?.error ?? `Download failed (HTTP ${res.status}).`
            : `${parsedErr.code}: ${parsedErr.error}`;
          setNotice({ tone: 'warn', text: errText });
          return;
        }
        const text = await res.text();
        const ext = bundle === 'audit' ? 'json' : 'jsonl';
        const suffix =
          bundle === 'canonical'
            ? 'manifest'
            : bundle === 'development'
              ? 'development'
              : bundle === 'locked-test'
                ? 'evaluation_test'
                : 'audit';
        triggerTextDownload(
          `${releaseTag}-${suffix}.${ext}`,
          text,
          bundle === 'audit' ? 'application/json' : 'application/x-ndjson'
        );
      } finally {
        setDownloadingKey(null);
      }
    },
    [user, getIdToken]
  );

  // Local preview manifest download (explicitly labeled Preview — never Verified!)
  const handleDownloadPreviewManifest = useCallback(() => {
    const report = evaluatePersistedReleaseAudit(realTasks, {
      requireVerifiedStorage: false,
      storageAdapter: {
        configured: false,
        verifyAsset(task: AnnotationTask) {
          return {
            sampleId: task.sampleId,
            objectKey: task.storageObjectKey ?? '',
            objectVersion: task.storageObjectVersion ?? '',
            sha256: task.assetSha256 ?? '',
            byteLength: 0,
            verified: false,
          };
        },
      },
    });
    const jsonl = serializeCanonicalJsonl(report.canonicalRows);
    triggerTextDownload(
      `peteycare-preview-manifest-unverified-${new Date().toISOString().slice(0, 10)}.jsonl`,
      jsonl || '{"note":"No release-eligible preview rows yet"}\n',
      'application/x-ndjson'
    );
  }, [realTasks]);

  // Jump from a Release blocker directly to filtered Review queue
  const handleJumpToBlocker = useCallback((blocker: ReleaseBlocker) => {
    const mapped: ReviewBlockerBucket | 'all' =
      blocker.bucket === 'missing-rights' ||
      blocker.bucket === 'missing-original' ||
      blocker.bucket === 'pending-review' ||
      blocker.bucket === 'duplicate' ||
      blocker.bucket === 'split-overlap'
        ? blocker.bucket
        : 'all';
    setBlockerFilter(mapped);
    setActiveTab('review');
  }, []);

  // Synthetic Demo Workspace controls (strictly isolated from real dataset)
  const handleLoadDemoFixtures = useCallback(
    (count: number) => {
      const generated = generateFixtureDatasetBatch(count, demoTasks.length + 1);
      persistLocalCache([...realTasks, ...generated]);
      setNotice({
        tone: 'info',
        text: `Loaded ${generated.length} synthetic demo fixtures inside Demo workspace (excluded from real tasks and releases).`,
      });
    },
    [demoTasks.length, realTasks, persistLocalCache]
  );

  const handleClearDemoFixtures = useCallback(() => {
    persistLocalCache([...realTasks]);
    setNotice({ tone: 'info', text: 'Cleared synthetic fixtures from Demo workspace.' });
  }, [realTasks, persistLocalCache]);

  // Pure derived Botanical Workflow Graph (single source of truth for Tasks summary & Workflow tab)
  const workflowGraph = useMemo(
    () =>
      deriveWorkflowGraph({
        tasks,
        frozenReleases,
        selectedReleaseId: selectedWorkflowReleaseId,
        mlRuns: overview?.mlRuns ?? [],
        workerConfigured: Boolean(overview?.workerConfigured),
        storageConfigured: Boolean(storageConfigured || overview?.storageConfigured),
        loading: loadingTasks || platformLoading,
        offlineOrStale: Boolean(platformError) || !serverDurableAvailable,
        pendingDraftCount: recoveredDrafts.length,
      }),
    [
      tasks,
      frozenReleases,
      selectedWorkflowReleaseId,
      overview?.mlRuns,
      overview?.workerConfigured,
      overview?.storageConfigured,
      storageConfigured,
      loadingTasks,
      platformLoading,
      platformError,
      serverDurableAvailable,
      recoveredDrafts.length,
    ]
  );

  const [workflowBranch, setWorkflowBranch] = useState<'lens' | 'nutrition'>(() => {
    const hash = typeof window !== 'undefined' ? window.location.hash : '';
    const qIdx = hash.indexOf('?');
    if (qIdx >= 0) {
      const params = new URLSearchParams(hash.slice(qIdx + 1));
      if (params.get('branch') === 'nutrition') return 'nutrition';
    }
    return 'lens';
  });
  const [nutritionRiskSummary, setNutritionRiskSummary] = useState<NutritionRiskLabSummary | null>(
    null
  );
  const [nutritionRiskSummaryIssue, setNutritionRiskSummaryIssue] = useState<{
    code: string;
    message: string;
    retryable: boolean;
  } | null>(null);

  const loadWorkflowNutritionSummary = useCallback(async () => {
    setNutritionRiskSummaryIssue(null);
    const result = await safeFetchJson<{ summary?: NutritionRiskLabSummary }>(
      '/api/ml/nutrition-risk/summary'
    );
    if (result.ok && result.data?.summary) {
      setNutritionRiskSummary(result.data.summary);
    } else if (!result.ok) {
      setNutritionRiskSummary(null);
      setNutritionRiskSummaryIssue({
        code: result.code,
        message: result.error,
        retryable: result.retryable,
      });
    }
  }, []);

  useEffect(() => {
    if (activeTab !== 'workflow') return;
    void loadWorkflowNutritionSummary();
  }, [activeTab, loadWorkflowNutritionSummary]);

  const nutritionWorkflowModel = useMemo(() => {
    const nrRun = (overview?.mlRuns ?? []).find(
      (r) =>
        r.researchDomain === NUTRITION_RISK_RESEARCH_DOMAIN ||
        r.taskType === NUTRITION_RISK_TASK_TYPE
    );
    return deriveNutritionResearchWorkflow({
      summary: nutritionRiskSummary,
      latestRunArtifact: nrRun ? extractNutritionNetworkArtifact(nrRun) : null,
    });
  }, [nutritionRiskSummary, overview?.mlRuns]);

  const handleNutritionWorkflowAction = useCallback(
    (target: NutritionActionTarget) => {
      switch (target) {
        case 'care-trials-nutrition':
          navigate('nutrition');
          return;
        case 'model-runs-network':
          navigate('ml-ops');
          return;
        case 'review-queue':
          setActiveTab('review');
          return;
        case 'experiments':
          navigate('experiments');
          return;
      }
    },
    [navigate]
  );

  const handleWorkflowAction = useCallback(
    (target: WorkflowActionTarget) => {
      if (target.releaseId) {
        setSelectedWorkflowReleaseId(target.releaseId);
      }
      switch (target.destination) {
        case 'import-photos':
          setImportSourceTab('photos');
          setImportOpen(true);
          return;
        case 'tasks':
          if (target.bucket) setBucket(target.bucket);
          setActiveTab('tasks');
          return;
        case 'focus':
          if (target.bucket) setBucket(target.bucket);
          openFocusMode(null, false);
          return;
        case 'review':
          setBlockerFilter(target.blocker ?? 'all');
          setActiveTab('review');
          return;
        case 'releases':
          setActiveTab('releases');
          return;
        case 'ml-ops':
          navigate('ml-ops');
          return;
        case 'trials':
          navigate('log');
          return;
      }
    },
    [navigate, openFocusMode]
  );

  // Render distraction-free Focus Mode when active (strictly zero workflow graph or 3D code mounted!)
  if (activeTab === 'focus') {
    const isDemoFocus =
      focusIsDemo || Boolean(focusTaskId && demoTasks.some((t) => t.id === focusTaskId));
    const queue = isDemoFocus
      ? demoTasks
      : filteredRealTasks.length > 0
        ? filteredRealTasks
        : realTasks;
    return (
      <FocusLabelingView
        tasks={queue}
        activeTaskId={focusTaskId}
        onSelectTask={setFocusTaskId}
        onBack={() => setActiveTab(isDemoFocus ? 'demo' : 'tasks')}
        onCommitIntent={handleCommitIntent}
        onAttachImage={handleAttachImage}
        onRefreshTask={handleRefreshSingleTask}
        onOpenSpeciesReference={() => navigate('species')}
        isDemoWorkspace={isDemoFocus}
      />
    );
  }

  const activeFilterCount =
    (speciesFilter !== 'all' ? 1 : 0) +
    (splitFilter !== 'all' ? 1 : 0) +
    (blockerFilter !== 'all' ? 1 : 0) +
    (disagreementOnly ? 1 : 0) +
    (lowConfOnly ? 1 : 0);

  return (
    <div className="space-y-5" data-testid="datasets-workbench">
      {/* Dataset Header — calm, focused, single primary CTA */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#DCDFD5] pb-4">
        <div>
          <p className="type-meta font-semibold text-[#5A685E]">PeteyCare Lab · Datasets</p>
          <h1 className="mt-1 type-page-title sm:text-[32px] text-[#1A241D]">
            Specimen Dataset
          </h1>
          <p className="mt-1.5 type-body text-[#4F5D53] tabular-nums">
            {realTasks.length === 0 ? (
              '0 photos imported · import real specimen photos to begin labeling'
            ) : (
              <>
                <span className="type-data text-[#1A241D]">{realTasks.length}</span> photos ·{' '}
                <span className="type-data text-[#1A241D]">{bucketCounts['to-label']}</span> to label ·{' '}
                <span className="type-data text-[#1A241D]">{bucketCounts['needs-review']}</span> needs review ·{' '}
                <span className="type-data text-[#1A241D]">{bucketCounts.approved}</span> approved
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {realTasks.length === 0 ? (
            <button
              type="button"
              data-testid="empty-import-photos-btn"
              onClick={() => {
                setImportSourceTab('photos');
                setImportOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1E4332] text-white type-label hover:bg-[#163426] cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              Import photos
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setImportSourceTab('photos');
                  setImportOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#DCDFD5] bg-[#FCFBF8] type-label text-[#1A241D] hover:bg-[#F0EFE9] cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                Import
              </button>
              <button
                type="button"
                data-testid="label-next-primary-btn"
                onClick={() => openFocusMode(null, false)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1E4332] text-white type-label hover:bg-[#163426] cursor-pointer whitespace-nowrap"
              >
                <Play className="w-4 h-4" />
                Label next
              </button>
            </>
          )}
        </div>
      </header>

      {/* Sub-navigation: Tasks / Review / Workflow / Releases / Insights + isolated Demo workspace */}
      <nav
        aria-label="Dataset views"
        className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E6DF] pb-2.5"
      >
        <div className="flex items-center gap-1 overflow-x-auto">
          {(
            [
              { id: 'tasks', label: 'Tasks', count: realTasks.length },
              {
                id: 'review',
                label: 'Review',
                count: bucketCounts['needs-review'] + bucketCounts.blocked,
              },
              {
                id: 'workflow',
                label: 'Workflow',
                count: workflowGraph.totalBlockerCount > 0 ? workflowGraph.totalBlockerCount : null,
              },
              { id: 'releases', label: 'Releases', count: frozenReleases.length },
              { id: 'insights', label: 'Insights', count: null },
            ] as const
          ).map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`dataset-tab-${item.id}`}
                onClick={() => setActiveTab(item.id)}
                className={`px-3 py-1.5 rounded-lg type-label inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                  active
                    ? 'bg-[#1E4332] text-white'
                    : 'text-[#334138] hover:bg-[#EAECE4]'
                }`}
              >
                <span>{item.label}</span>
                {item.count !== null && item.count > 0 && (
                  <span
                    className={`type-data text-[13px] ${
                      active ? 'text-white/85' : 'text-[#5A685E]'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          data-testid="dataset-tab-demo"
          onClick={() => setActiveTab('demo')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg type-label border transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'demo'
              ? 'border-[#78490B] bg-[#F7EBD7] text-[#5C3706]'
              : 'border-[#DCDFD5] bg-[#FCFBF8] text-[#4F5D53] hover:bg-[#F0EFE9]'
          }`}
        >
          <FlaskConical className="w-4 h-4" />
          <span>Demo workspace</span>
          {demoTasks.length > 0 && (
            <span className="type-data text-[13px]">{demoTasks.length}</span>
          )}
        </button>
      </nav>

      {/* Structured server unavailability banner for /api/tasks (HTML warming / 503 DB unconfigured) */}
      {serverTasksIssue && (
        <div
          role="status"
          data-testid="datasets-server-unavailable-banner"
          className="px-4 py-3 rounded-lg border border-[#E6C7A8] bg-[#FAF4E4] text-[#5C3706] type-body flex flex-wrap items-center justify-between gap-3"
        >
          <span>
            <code className="type-data text-[12px] font-semibold mr-1.5">
              {serverTasksIssue.code}
            </code>
            {serverTasksIssue.message}
          </span>
          {serverTasksIssue.retryable && (
            <button
              type="button"
              data-testid="datasets-server-retry-btn"
              onClick={() => void hydrateTasks()}
              disabled={loadingTasks}
              className="underline type-label text-[#5C3706] cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Inline status notice */}
      {notice && (
        <div
          role="status"
          className={`px-4 py-3 rounded-lg border type-body flex items-center justify-between gap-3 ${
            notice.tone === 'warn'
              ? 'bg-[#FDF1F0] border-[#E7C2BE] text-[#7D1D18]'
              : notice.tone === 'ok'
                ? 'bg-[#EAF3ED] border-[#BBD4C4] text-[#1E4332]'
                : 'bg-[#F7F6F1] border-[#DCDFD5] text-[#334138]'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
            aria-label="Dismiss notice"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Recovered localStorage draft recovery bar (survives browser refreshes and failed syncs) */}
      {recoveredDrafts.length > 0 && (
        <div
          data-testid="recovered-drafts-banner"
          className="rounded-lg border border-[#E2D9C5] bg-[#FAF6EC] px-4 py-3 type-body text-[#5C3706] flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#78490B]" />
            <span>
              <strong className="type-data">{recoveredDrafts.length}</strong> unsynced annotation draft
              {recoveredDrafts.length === 1 ? '' : 's'} saved in this browser
              {recoveredDrafts.some((d) => d.syncStatus === 'sync_failed' || d.syncStatus === 'conflict')
                ? ' (includes failed sync ready to retry)'
                : ''}
              .
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const firstDraft = recoveredDrafts[0];
                const match =
                  tasks.find(
                    (t) => t.id === firstDraft.taskId || t.sampleId === firstDraft.sampleId
                  ) ?? null;
                if (match) {
                  openFocusMode(match.id, isSyntheticTask(match));
                } else {
                  openFocusMode(null, false);
                }
              }}
              className="px-3 py-1.5 rounded bg-[#78490B] text-white type-meta font-semibold hover:bg-[#5E3808] cursor-pointer"
            >
              Resume draft
            </button>
            <button
              type="button"
              onClick={() => taskStore.clearAll()}
              className="px-3 py-1.5 rounded border border-[#D8C9A9] bg-white text-[#5C3706] type-meta font-semibold hover:bg-[#F5EFE2] cursor-pointer"
            >
              Clear drafts
            </button>
          </div>
        </div>
      )}

      {/* ==================== TAB 1: TASKS ==================== */}
      {activeTab === 'tasks' && (
        <section className="space-y-4">
          {/* Compact single-row pipeline summary — NO large graph above the task table */}
          <div
            data-testid="tasks-workflow-summary"
            className="wf-cartoon-card rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
              <span className="type-label text-[#141E18]">Next:</span>
              <span className="type-body text-[#29362E]">{workflowGraph.nextAction.summary}</span>
              <span aria-hidden="true" className="text-[#9AA89F]">
                ·
              </span>
              <span
                className={`type-meta font-semibold tabular-nums ${
                  workflowGraph.totalBlockerCount > 0 ? 'text-[#8F241E]' : 'text-[#1D5A3D]'
                }`}
              >
                {workflowGraph.nextAction.blockerSummary}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleWorkflowAction(workflowGraph.nextAction.action)}
                className="wf-cartoon-card mac-button-primary inline-flex items-center justify-center px-4 py-2 rounded-xl type-label cursor-pointer whitespace-nowrap"
              >
                {workflowGraph.nextAction.action.label}
              </button>
              <button
                type="button"
                data-testid="open-workflow-btn"
                onClick={() => setActiveTab('workflow')}
                className="wf-cartoon-card mac-button-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl type-label cursor-pointer whitespace-nowrap"
              >
                <span>Open workflow</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {loadingTasks ? (
            <div className="mac-panel p-10 flex items-center justify-center gap-2 type-body text-[#4F5D53]">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading dataset…
            </div>
          ) : realTasks.length === 0 ? (
            /* Clean Empty State — ONE primary Import photos button, NO "Done" or "Ready" badges */
            <div
              className="mac-panel px-6 py-12 text-center max-w-2xl mx-auto"
              data-testid="empty-dataset-state"
            >
              <div className="w-11 h-11 rounded-xl bg-[#EAF1EC] text-[#1E4332] mx-auto flex items-center justify-center">
                <ImagePlus className="w-5 h-5" />
              </div>
              <h2 className="mt-4 type-section-title text-[#1A241D]">
                Start with real specimen photos
              </h2>
              <p className="mt-2 type-body text-[#4F5D53] max-w-md mx-auto">
                Import a batch of original plant photos, CSV/JSONL records, or Detection Lens scans.
                Once imported, click <strong className="text-[#1A241D]">Label next</strong> to label
                photos one by one in distraction-free Focus mode.
              </p>
              <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setImportSourceTab('photos');
                    setImportOpen(true);
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#1E4332] text-white type-label hover:bg-[#163426] cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-4 h-4" />
                  Import photos
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('demo')}
                  className="type-label text-[#4F5D53] hover:text-[#1E4332] hover:underline cursor-pointer"
                >
                  Try synthetic fixtures in Demo workspace →
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Saved bucket tabs + Search + Filters drawer button */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex items-center gap-1 overflow-x-auto">
                  {(
                    [
                      { id: 'to-label', label: 'To label' },
                      { id: 'needs-review', label: 'Needs review' },
                      { id: 'blocked', label: 'Blocked' },
                      { id: 'approved', label: 'Approved' },
                      { id: 'all', label: 'All' },
                    ] as const
                  ).map((b) => {
                    const active = bucket === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        data-testid={`bucket-tab-${b.id}`}
                        onClick={() => setBucket(b.id)}
                        className={`px-3 py-1.5 rounded-lg type-label inline-flex items-center gap-1.5 border transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                          active
                            ? 'border-[#1E4332] bg-[#E8F0EB] text-[#1E4332]'
                            : 'border-transparent bg-transparent text-[#4F5D53] hover:bg-[#EAECE4]'
                        }`}
                      >
                        <span>{b.label}</span>
                        <span className="type-data text-[13px]">
                          {bucketCounts[b.id]}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1 sm:w-64">
                    <Search className="w-4 h-4 text-[#5A685E] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search sample ID, plant, species…"
                      className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-[#DCDFD5] bg-[#FCFBF8] type-label font-normal text-[#1A241D] focus:outline-none focus:border-[#1E4332]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setFilterDrawerOpen(true)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border type-label cursor-pointer shrink-0 whitespace-nowrap ${
                      activeFilterCount > 0
                        ? 'border-[#1E4332] bg-[#E8F0EB] text-[#1E4332]'
                        : 'border-[#DCDFD5] bg-[#FCFBF8] text-[#334138] hover:bg-[#F0EFE9]'
                    }`}
                  >
                    <SlidersHorizontal className="w-4 h-4" />
                    <span>Filters</span>
                    {activeFilterCount > 0 && (
                      <span className="type-data text-[13px]">{activeFilterCount}</span>
                    )}
                  </button>
                </div>
              </div>

              {/* Calibrated Gemini Decision 1 Triage Panel */}
              <DatasetDecisionTriagePanel
                visibleTasks={filteredRealTasks}
                decisionsBySampleId={decisionsBySampleId}
                onRecordDecision={handleRecordDecision}
                onClearDecisions={handleClearDecisions}
                selectedSampleId={selectedTriageSampleId}
                onSelectSampleId={setSelectedTriageSampleId}
                sortByReadiness={sortByReadiness}
                onToggleSortByReadiness={setSortByReadiness}
                laneFilter={triageLaneFilter}
                onChangeLaneFilter={setTriageLaneFilter}
                onOpenFocusTask={(taskId) => openFocusMode(taskId, false)}
                computeBlockersForTask={(t) =>
                  computeTaskBlockerReasons(
                    t,
                    splitOverlaps.overlappingPlantIds,
                    splitOverlaps.overlappingClusterIds
                  ).map((b) => BLOCKER_LABELS[b])
                }
              />

              {/* Clean scannable table */}
              <div className="mac-panel overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E5E6DF] bg-[#F7F6F1] text-[#4F5D53]">
                        <th className="py-2.5 px-3 type-meta font-semibold">Specimen</th>
                        <th className="py-2.5 px-3 type-meta font-semibold">Plant / Group</th>
                        <th className="py-2.5 px-3 type-meta font-semibold">Human label</th>
                        <th className="py-2.5 px-3 type-meta font-semibold">Status</th>
                        <th className="py-2.5 px-3 type-meta font-semibold">Blockers</th>
                        <th className="py-2.5 px-3 type-meta font-semibold">Calibrated Triage</th>
                        <th className="py-2.5 px-3 type-meta font-semibold text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECECE5]">
                      {displayedRealTasks.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 px-4 text-center type-body text-[#5A685E]">
                            No tasks match the current view and filters.
                          </td>
                        </tr>
                      ) : (
                        displayedRealTasks.slice(0, 100).map((task) => {
                          const blockers = computeTaskBlockerReasons(
                            task,
                            splitOverlaps.overlappingPlantIds,
                            splitOverlaps.overlappingClusterIds
                          );
                          const speciesName = task.groundTruthSpeciesId
                            ? task.groundTruthSpeciesId === UNKNOWN_SPECIES_ID
                              ? 'Unsure'
                              : getSpeciesById(task.groundTruthSpeciesId).commonName
                            : 'Unlabeled';
                          const decision = decisionsBySampleId[task.sampleId];
                          const isSelectedTriage = selectedTriageSampleId === task.sampleId;
                          return (
                            <tr
                              key={task.id}
                              onClick={() => setSelectedTriageSampleId(task.sampleId)}
                              className={`transition-colors cursor-pointer ${
                                isSelectedTriage
                                  ? 'bg-[#EAEFE7]'
                                  : 'hover:bg-[#F7F6F1]/80'
                              }`}
                            >
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-2.5">
                                  <div className="w-9 h-9 rounded-md border border-[#DCDFD5] bg-[#EFEFE9] overflow-hidden shrink-0 flex items-center justify-center">
                                    {task.imageDataUrl ? (
                                      <img
                                        src={task.imageDataUrl}
                                        alt={task.sampleId}
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      <ImagePlus className="w-4 h-4 text-[#7A877E]" />
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="type-data text-[13px] font-semibold text-[#1A241D] truncate">
                                      {task.sampleId}
                                    </p>
                                    <p className="type-meta text-[#5A685E]">
                                      <span className="type-data text-[13px]">rev {task.revisionCount}</span> · {task.split}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 type-data text-[13px] text-[#334138]">
                                {task.plantInstanceId || '—'}
                              </td>
                              <td className="py-2.5 px-3 type-label text-[#1A241D]">
                                {speciesName}
                              </td>
                                <td className="py-2.5 px-3">
                                  <div className="flex flex-col gap-0.5 type-meta">
                                    {task.humanReviewed ? (
                                      <span className="text-[#1E4332] font-semibold">Approved</span>
                                    ) : task.status === 'review' ? (
                                      <span className="text-[#8F241E] font-semibold">Flagged</span>
                                    ) : task.status === 'labeled' ? (
                                      <span className="text-[#78490B] font-semibold">
                                        Saved · pending review
                                      </span>
                                    ) : (
                                      <span className="text-[#5A685E]">{task.status}</span>
                                    )}
                                    {(() => {
                                      const draft = findDraftForTask(task);
                                      if (!draft) return null;
                                      return (
                                        <span
                                          className={`type-meta font-semibold ${
                                            draft.syncStatus === 'sync_failed' ||
                                            draft.syncStatus === 'conflict'
                                              ? 'text-[#8F241E]'
                                              : 'text-[#78490B]'
                                          }`}
                                        >
                                          {draft.syncStatus === 'conflict'
                                            ? 'Draft · conflict'
                                            : draft.syncStatus === 'sync_failed'
                                              ? 'Draft · sync failed'
                                              : 'Local draft (unsynced)'}
                                        </span>
                                      );
                                    })()}
                                  </div>
                                </td>
                              <td className="py-2.5 px-3 type-meta">
                                {blockers.length === 0 ? (
                                  <span className="text-[#1E4332]">None</span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setBlockerFilter(blockers[0]);
                                      setReviewTaskId(task.id);
                                      setActiveTab('review');
                                    }}
                                    className="text-[#8F241E] font-semibold hover:underline text-left cursor-pointer"
                                  >
                                    {BLOCKER_LABELS[blockers[0]]}
                                    {blockers.length > 1 ? ` +${blockers.length - 1}` : ''}
                                  </button>
                                )}
                              </td>
                              <td className="py-2.5 px-3 type-meta">
                                {decision ? (
                                  <div className="space-y-0.5">
                                    <p className="text-[#141E18] font-semibold">
                                      <span className="type-data text-[13px] text-[#1E4332]">
                                        {decision.readiness.score.toFixed(2)}/3
                                      </span>{' '}
                                      · {TRIAGE_LANE_LABELS[decision.triageLane.effectiveChoice]}
                                    </p>
                                    <p className="text-[#425048]">
                                      predicted · conf{' '}
                                      <span className="type-data text-[13px]">
                                        {Math.round(decision.triageLane.confidence * 100)}%
                                      </span>
                                    </p>
                                  </div>
                                ) : (
                                  <span className="text-[#5A685E]">Not scored</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openFocusMode(task.id, false);
                                  }}
                                  className="mac-button-secondary inline-flex items-center gap-1 px-3 py-1.5 rounded-lg type-meta font-semibold text-[#1E4332] cursor-pointer whitespace-nowrap"
                                >
                                  <span>{task.status === 'unlabeled' ? 'Label' : 'Open'}</span>
                                  <ArrowRight className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {/* ==================== TAB 2: REVIEW ==================== */}
      {activeTab === 'review' && (
        <section className="space-y-4" data-testid="dataset-review-tab">
          {/* Clickable Blocker Buckets + Connected Split Grouping */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setBlockerFilter('all')}
                className={`px-3 py-1.5 rounded-lg border type-label cursor-pointer whitespace-nowrap ${
                  blockerFilter === 'all'
                    ? 'border-[#1E4332] bg-[#1E4332] text-white'
                    : 'border-[#DCDFD5] bg-[#FCFBF8] text-[#334138] hover:bg-[#F0EFE9]'
                }`}
              >
                All review (<span className="type-data text-[13px]">{reviewQueueTasks.length}</span>)
              </button>
              {(
                [
                  'missing-rights',
                  'missing-original',
                  'pending-review',
                  'duplicate',
                  'split-overlap',
                  'model-disagreement',
                ] as const
              ).map((bKey) => {
                const count = reviewBlockerCounts[bKey];
                const active = blockerFilter === bKey;
                return (
                  <button
                    key={bKey}
                    type="button"
                    data-testid={`review-blocker-${bKey}`}
                    onClick={() => setBlockerFilter(active ? 'all' : bKey)}
                    className={`px-3 py-1.5 rounded-lg border type-label cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                      active
                        ? 'border-[#8F241E] bg-[#FDF1F0] text-[#7D1D18]'
                        : 'border-[#DCDFD5] bg-[#FCFBF8] text-[#334138] hover:bg-[#F0EFE9]'
                    }`}
                  >
                    <span>{BLOCKER_LABELS[bKey]}</span>
                    <span className="type-data text-[13px]">{count}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={realTasks.length === 0}
              onClick={handleAssignConnectedSplits}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#DCDFD5] bg-[#FCFBF8] type-label text-[#1A241D] hover:bg-[#F0EFE9] disabled:opacity-45 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Layers className="w-4 h-4" />
              Group &amp; split by plant/cluster
            </button>
          </div>

          {reviewQueueTasks.length === 0 || !activeReviewTask ? (
            <div className="mac-panel p-8 text-center type-body text-[#4F5D53]">
              No items require review in this bucket.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Review queue list */}
              <div className="lg:col-span-4 mac-panel overflow-hidden divide-y divide-[#ECECE5] max-h-[600px] overflow-y-auto">
                {reviewQueueTasks.slice(0, 100).map((t) => {
                  const selected = t.id === activeReviewTask.id;
                  const reasons = computeTaskBlockerReasons(
                    t,
                    splitOverlaps.overlappingPlantIds,
                    splitOverlaps.overlappingClusterIds
                  );
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setReviewTaskId(t.id)}
                      className={`w-full text-left px-3.5 py-3 transition-colors cursor-pointer ${
                        selected ? 'bg-[#E8F0EB]' : 'bg-[#FCFBF8] hover:bg-[#F5F5F0]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="type-data text-[13px] font-semibold text-[#1A241D] truncate">
                          {t.sampleId}
                        </span>
                        <span className="type-data text-[13px] text-[#5A685E]">{t.split}</span>
                      </div>
                      <p className="mt-0.5 type-label text-[#334138]">
                        {t.groundTruthSpeciesId
                          ? t.groundTruthSpeciesId === UNKNOWN_SPECIES_ID
                            ? 'Unsure'
                            : getSpeciesById(t.groundTruthSpeciesId).commonName
                          : 'Unlabeled'}
                        {t.flagReason ? ` · Flag: ${t.flagReason}` : ''}
                      </p>
                      {reasons.length > 0 && (
                        <p className="mt-0.5 type-meta text-[#8F241E]">
                          {reasons.map((r) => BLOCKER_LABELS[r]).join(' · ')}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Side-by-side Review Inspector */}
              <div className="lg:col-span-8 mac-panel p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECECE5] pb-3">
                  <div>
                    <h3 className="type-card-title type-data text-[#1A241D]">
                      {activeReviewTask.sampleId}
                    </h3>
                    <p className="type-meta text-[#5A685E] mt-0.5">
                      Human label:{' '}
                      <strong className="text-[#1A241D]">
                        {activeReviewTask.groundTruthSpeciesId
                          ? activeReviewTask.groundTruthSpeciesId === UNKNOWN_SPECIES_ID
                            ? 'Unsure'
                            : getSpeciesById(activeReviewTask.groundTruthSpeciesId).commonName
                          : 'Not labeled yet'}
                      </strong>{' '}
                      · <span className="type-data text-[13px]">rev {activeReviewTask.revisionCount}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openFocusMode(activeReviewTask.id, false)}
                    className="px-3.5 py-2 rounded-lg border border-[#DCDFD5] bg-white type-label text-[#1E4332] hover:bg-[#E8F0EB] cursor-pointer whitespace-nowrap"
                  >
                    Edit label in Focus mode
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Photo preview */}
                  <div className="rounded-lg border border-[#DCDFD5] bg-[#EFEFE9] aspect-[4/3] overflow-hidden flex items-center justify-center">
                    {activeReviewTask.imageDataUrl ? (
                      <img
                        src={activeReviewTask.imageDataUrl}
                        alt={activeReviewTask.sampleId}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <p className="type-meta text-[#5A685E] px-4 text-center">
                        No preview photo attached locally.
                      </p>
                    )}
                  </div>

                  {/* Rights, attribution & grouping controls */}
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="space-y-1">
                        <span className="block type-meta font-semibold text-[#4F5D53]">Rights review</span>
                        <select
                          value={reviewRights}
                          onChange={(e) => setReviewRights(e.target.value as RightsReviewStatus)}
                          className="w-full rounded-lg border border-[#DCDFD5] bg-white px-2.5 py-1.5 type-label font-normal"
                        >
                          <option value="unreviewed">Unreviewed</option>
                          <option value="approved">Approved</option>
                          <option value="rejected">Rejected</option>
                        </select>
                      </label>

                      <label className="space-y-1">
                        <span className="block type-meta font-semibold text-[#4F5D53]">Dataset split</span>
                        <select
                          value={reviewSplit}
                          onChange={(e) => setReviewSplit(e.target.value as DatasetSplit)}
                          className="w-full rounded-lg border border-[#DCDFD5] bg-white px-2.5 py-1.5 type-label font-normal"
                        >
                          <option value="unassigned">Unassigned</option>
                          <option value="train">Train</option>
                          <option value="val">Val</option>
                          <option value="test">Test (locked eval)</option>
                        </select>
                      </label>
                    </div>

                    <label className="flex items-center gap-2 pt-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={reviewOriginal}
                        onChange={(e) => setReviewOriginal(e.target.checked)}
                        className="accent-[#1E4332]"
                      />
                      <span className="type-label font-normal text-[#1A241D]">
                        Original unmodified specimen photograph
                      </span>
                    </label>

                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="space-y-1">
                        <span className="block type-meta font-semibold text-[#4F5D53]">Plant instance ID</span>
                        <input
                          type="text"
                          value={reviewPlantId}
                          onChange={(e) => setReviewPlantId(e.target.value)}
                          placeholder="PLT-MON-001"
                          className="w-full rounded-lg border border-[#DCDFD5] bg-white px-2.5 py-1.5 type-data"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block type-meta font-semibold text-[#4F5D53]">Cluster ID</span>
                        <input
                          type="text"
                          value={reviewClusterId}
                          onChange={(e) => setReviewClusterId(e.target.value)}
                          placeholder="cluster-001"
                          className="w-full rounded-lg border border-[#DCDFD5] bg-white px-2.5 py-1.5 type-data"
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="space-y-1">
                        <span className="block type-meta font-semibold text-[#4F5D53]">Household / site ID</span>
                        <input
                          type="text"
                          value={reviewHouseholdId}
                          onChange={(e) => setReviewHouseholdId(e.target.value)}
                          placeholder="optional"
                          className="w-full rounded-lg border border-[#DCDFD5] bg-white px-2.5 py-1.5 type-data"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block type-meta font-semibold text-[#4F5D53]">Creator</span>
                        <input
                          type="text"
                          value={reviewCreator}
                          onChange={(e) => setReviewCreator(e.target.value)}
                          placeholder="Photographer name"
                          className="w-full rounded-lg border border-[#DCDFD5] bg-white px-2.5 py-1.5 type-label font-normal"
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="space-y-1">
                        <span className="block type-meta font-semibold text-[#4F5D53]">License</span>
                        <input
                          type="text"
                          value={reviewLicense}
                          onChange={(e) => setReviewLicense(e.target.value)}
                          placeholder="CC-BY-4.0"
                          className="w-full rounded-lg border border-[#DCDFD5] bg-white px-2.5 py-1.5 type-label font-normal"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block type-meta font-semibold text-[#4F5D53]">Source URL / URI</span>
                        <input
                          type="text"
                          value={reviewSourceUrl}
                          onChange={(e) => setReviewSourceUrl(e.target.value)}
                          placeholder="internal://..."
                          className="w-full rounded-lg border border-[#DCDFD5] bg-white px-2.5 py-1.5 type-label font-normal"
                        />
                      </label>
                    </div>

                    {activeReviewTask.preAnnotation && (
                      <div className="pt-1 flex items-center justify-between type-meta text-[#5A685E]">
                        <span>
                          Model prediction:{' '}
                          {reviewRevealModel
                            ? `${getSpeciesById(activeReviewTask.preAnnotation.speciesId).commonName} (${activeReviewTask.preAnnotation.confidence}%)`
                            : 'hidden'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setReviewRevealModel((v) => !v)}
                          className="type-meta font-semibold text-[#1E4332] hover:underline cursor-pointer"
                        >
                          {reviewRevealModel ? 'Hide' : 'Reveal'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-[#ECECE5] flex flex-wrap items-center justify-between gap-2">
                  <p className="type-meta text-[#5A685E]">
                    Approving records explicit human evaluation review — bulk model guesses are never
                    accepted as evaluation truth.
                  </p>
                  <button
                    type="button"
                    data-testid="approve-evaluation-btn"
                    disabled={reviewBusy || !activeReviewTask.groundTruthSpeciesId}
                    onClick={handleApproveReview}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1E4332] text-white type-label hover:bg-[#163426] disabled:opacity-45 cursor-pointer whitespace-nowrap"
                  >
                    {reviewBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-4 h-4" />
                    )}
                    Approve for evaluation
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ==================== TAB 2B: WORKFLOW (LENS & NUTRITION RESEARCH BRANCHES) ==================== */}
      {activeTab === 'workflow' && (
        <div className="w-full min-w-0 space-y-4">
          <div className="w-full min-w-0 wf-cartoon-card rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex-1 basis-[260px] min-w-0 space-y-0.5">
              <p className="type-label text-[#425048]">
                Research Pipeline Branch
              </p>
              <p className="type-body text-[#29362E]">
                Lens species vision and Nutrition Risk Research stay strictly separated with independent datasets, splits, and gates.
              </p>
            </div>
            <div
              role="tablist"
              aria-label="Workflow branch selector"
              className="inline-flex flex-wrap items-center gap-2.5 shrink-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={workflowBranch === 'lens'}
                data-testid="workflow-branch-lens"
                onClick={() => setWorkflowBranch('lens')}
                className="wf-cartoon-card mac-button-primary inline-flex items-center justify-center px-4 py-2 rounded-xl type-label cursor-pointer whitespace-nowrap"
              >
                Lens Vision Pipeline
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={workflowBranch === 'nutrition'}
                data-testid="workflow-branch-nutrition"
                onClick={() => setWorkflowBranch('nutrition')}
                className="wf-cartoon-card mac-button-primary inline-flex items-center justify-center px-4 py-2 rounded-xl type-label cursor-pointer whitespace-nowrap"
              >
                Nutrition Research
              </button>
            </div>
          </div>

          {workflowBranch === 'nutrition' && nutritionRiskSummaryIssue && (
            <div
              role="status"
              data-testid="workflow-nutrition-summary-unavailable"
              className="rounded-xl border border-[#E6C7A8] bg-[#FAF4E4] px-4 py-3 type-body text-[#5C3706] flex flex-wrap items-center justify-between gap-3"
            >
              <span>
                <code className="type-data text-[12px] font-semibold mr-1.5">
                  {nutritionRiskSummaryIssue.code}
                </code>
                {nutritionRiskSummaryIssue.message}
              </span>
              {nutritionRiskSummaryIssue.retryable && (
                <button
                  type="button"
                  onClick={() => void loadWorkflowNutritionSummary()}
                  className="underline type-label text-[#5C3706] cursor-pointer whitespace-nowrap"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {workflowBranch === 'nutrition' ? (
            <NutritionWorkflowBranch
              model={nutritionWorkflowModel}
              onAction={handleNutritionWorkflowAction}
            />
          ) : (
            <Suspense
              fallback={
                <div className="mac-panel p-10 flex items-center justify-center gap-2 type-body text-[#4F5D53]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading pipeline map…
                </div>
              }
            >
              <LazyWorkflowGraphView
                graph={workflowGraph}
                frozenReleases={frozenReleases}
                selectedReleaseId={selectedWorkflowReleaseId}
                onSelectReleaseId={setSelectedWorkflowReleaseId}
                selectedNodeId={selectedWorkflowNodeId}
                onSelectNodeId={setSelectedWorkflowNodeId}
                onAction={handleWorkflowAction}
              />
            </Suspense>
          )}

          {/* Fail-Closed PeteyPlant Measured Intake Export & n8n Orchestration Gate */}
          <PeteyPlantMeasuredExportGatePanel />
        </div>
      )}

      {/* ==================== TAB 3: RELEASES ==================== */}
      {activeTab === 'releases' && (
        <section className="space-y-5" data-testid="dataset-releases-tab">
          {/* Freeze Verified Release Panel */}
          <div className="mac-panel p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <p className="type-meta font-semibold text-[#5A685E]">
                  Immutable Server Release Contract · Taxonomy{' '}
                  <span className="type-data text-[13px]">petey-lens-1</span>
                </p>
                <h2 className="mt-0.5 type-section-title text-[#1A241D]">
                  Verified Dataset Releases
                </h2>
                <p className="mt-1 type-body text-[#4F5D53] max-w-2xl">
                  Freezing reads persisted PostgreSQL annotations, verifies original image bytes and
                  SHA-256 digests in private storage, checks plant/cluster/household split isolation,
                  and seals an immutable release record.
                </p>
              </div>
              <div className="type-meta text-[#4F5D53] shrink-0">
                Private storage:{' '}
                <span
                  className={`type-data text-[13px] font-semibold ${
                    storageConfigured ? 'text-[#1E4332]' : 'text-[#8F241E]'
                  }`}
                >
                  {storageConfigured ? 'configured' : 'not configured'}
                </span>
              </div>
            </div>

            {!user && (
              <div className="rounded-lg border border-[#E2D9C5] bg-[#FAF6EC] px-4 py-3 flex items-center justify-between gap-3 type-body text-[#5C3706]">
                <span>Sign in with Google to freeze or download verified server releases.</span>
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  className="px-3.5 py-2 rounded-lg bg-[#1E4332] text-white type-label cursor-pointer whitespace-nowrap"
                >
                  Sign in
                </button>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                type="text"
                value={releaseTagInput}
                onChange={(e) => setReleaseTagInput(e.target.value)}
                placeholder="Optional release tag (e.g. petey-lens-1-2026-12-03)"
                className="flex-1 rounded-lg border border-[#DCDFD5] bg-white px-3 py-2 type-data text-[#1A241D] focus:outline-none focus:border-[#1E4332]"
              />
              <button
                type="button"
                data-testid="freeze-verified-release-btn"
                disabled={!user || freezingRelease}
                onClick={handleFreezeVerifiedRelease}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#1E4332] text-white type-label hover:bg-[#163426] disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                {freezingRelease ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Lock className="w-4 h-4" />
                )}
                Freeze verified release
              </button>
              <button
                type="button"
                onClick={handleDownloadPreviewManifest}
                data-testid="download-preview-manifest-btn"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#DCDFD5] bg-white type-label text-[#334138] hover:bg-[#F4F3EE] cursor-pointer whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                Preview manifest (unverified)
              </button>
            </div>

            {/* Clickable Blockers from server freeze or local preview */}
            {(freezeBlockers.length > 0 ||
              (previewAuditView?.status === 'blocked' && previewAuditView.blockers.length > 0)) && (
              <div className="rounded-lg border border-[#E7C2BE] bg-[#FDF1F0] p-4 space-y-2">
                <p className="type-label text-[#7D1D18] flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" />
                  Release blocked — click a blocker to fix affected rows in Review
                </p>
                <ul className="space-y-1.5">
                  {(freezeBlockers.length > 0
                    ? freezeBlockers
                    : previewAuditView?.status === 'blocked'
                      ? previewAuditView.blockers
                      : []
                  ).map((b, idx) => (
                    <li key={`${b.code}-${idx}`} className="flex items-start justify-between gap-2 type-body">
                      <span className="text-[#7D1D18]">{b.message}</span>
                      {b.bucket !== 'other' && b.bucket !== 'storage-integrity' && (
                        <button
                          type="button"
                          onClick={() => handleJumpToBlocker(b)}
                          className="type-label text-[#1E4332] hover:underline shrink-0 cursor-pointer"
                        >
                          Fix in Review →
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Frozen Releases Registry — Download Verified Release enabled ONLY when status === 'verified' */}
          <div className="mac-panel overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E5E6DF] flex items-center justify-between">
              <h3 className="type-card-title text-[#1A241D]">Frozen server releases</h3>
              <button
                type="button"
                onClick={() => void loadServerReleases()}
                className="inline-flex items-center gap-1.5 type-meta font-semibold text-[#4F5D53] hover:text-[#1E4332] cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                Refresh
              </button>
            </div>

            {frozenReleases.length === 0 ? (
              <div className="p-8 text-center type-body text-[#5A685E]">
                No verified server releases frozen yet. Only releases with{' '}
                <code className="type-data text-[13px]">status=&quot;verified&quot;</code> enable verified
                bundle downloads.
              </div>
            ) : (
              <div className="divide-y divide-[#ECECE5]">
                {frozenReleases.map(({ id, releaseTag, view }) => (
                  <div
                    key={id}
                    className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="type-data font-semibold text-[#1A241D]">
                          {releaseTag}
                        </span>
                        <span className="type-data text-[13px] text-[#5A685E]">{id}</span>
                        {view.status === 'verified' ? (
                          <span className="inline-flex items-center gap-1 type-meta font-semibold text-[#1E4332]">
                            <CheckCircle2 className="w-4 h-4" />
                            Verified
                          </span>
                        ) : (
                          <span className="type-meta font-semibold text-[#8F241E]">
                            {view.status === 'preview' ? 'Preview (unverified)' : 'Blocked'}
                          </span>
                        )}
                      </div>

                      {view.status === 'verified' ? (
                        <p className="type-data text-[13px] text-[#4F5D53]">
                          {view.assetCount} assets · {view.plantCount} plants · T:{view.splitCounts.train}{' '}
                          V:{view.splitCounts.val} Te:{view.splitCounts.test} · manifest{' '}
                          {view.manifestSha256.slice(0, 12)}… · audit {view.auditSha256.slice(0, 12)}…
                        </p>
                      ) : (
                        <p className="type-meta text-[#5A685E]">
                          Not eligible for verified download.
                        </p>
                      )}
                    </div>

                    {view.status === 'verified' && (
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {(
                          [
                            { bundle: 'canonical', label: 'Manifest' },
                            { bundle: 'development', label: 'Dev (train/val)' },
                            { bundle: 'locked-test', label: 'Locked test' },
                            { bundle: 'audit', label: 'Audit JSON' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.bundle}
                            type="button"
                            disabled={downloadingKey === `${view.releaseId}:${opt.bundle}`}
                            onClick={() =>
                              void handleDownloadVerifiedBundle(
                                view.releaseId,
                                view.releaseTag,
                                opt.bundle
                              )
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#1E4332] bg-[#FCFBF8] type-meta font-semibold text-[#1E4332] hover:bg-[#E8F0EB] cursor-pointer whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5" />
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* ==================== TAB 4: INSIGHTS ==================== */}
      {activeTab === 'insights' && (
        <DatasetAnalyticsPanel
          tasks={realTasks}
          onDrillDownConfusion={(_pred, actual) => {
            setSpeciesFilter(actual);
            setDisagreementOnly(true);
            setBucket('all');
            setActiveTab('tasks');
          }}
        />
      )}

      {/* ==================== TAB 5: ISOLATED DEMO WORKSPACE ==================== */}
      {activeTab === 'demo' && (
        <section className="space-y-4" data-testid="demo-workspace-tab">
          <div className="rounded-xl border border-[#DFC79C] bg-[#FAF4E8] p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="type-meta font-semibold text-[#78490B] uppercase tracking-wide">
                  Isolated Synthetic Sandbox · Excluded from Releases
                </p>
                <h2 className="mt-0.5 type-section-title text-[#1A241D]">
                  Demo Workspace ({demoTasks.length} synthetic rows)
                </h2>
                <p className="mt-1 type-body text-[#5C3706] max-w-2xl">
                  Synthetic fixtures live strictly inside this workspace so you can test Focus mode,
                  keyboard shortcuts, and virtualized queues without contaminating your real dataset
                  or verified releases.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="load-demo-batch-btn"
                  onClick={() => handleLoadDemoFixtures(15)}
                  className="px-3.5 py-2 rounded-lg bg-[#78490B] text-white type-label hover:bg-[#5C3706] cursor-pointer whitespace-nowrap"
                >
                  Load 15 demo fixtures
                </button>
                {demoTasks.length > 0 && (
                  <>
                    <button
                      type="button"
                      data-testid="label-demo-next-btn"
                      onClick={() => openFocusMode(null, true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1E4332] text-white type-label hover:bg-[#163426] cursor-pointer whitespace-nowrap"
                    >
                      <Play className="w-4 h-4" />
                      Label demo batch
                    </button>
                    <button
                      type="button"
                      onClick={handleClearDemoFixtures}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[#D8C299] bg-white type-label text-[#5C3706] hover:bg-[#F7EFE0] cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-4 h-4" />
                      Clear
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          {demoTasks.length > 0 && (
            <div className="mac-panel overflow-hidden">
              <div className="divide-y divide-[#ECECE5]">
                {demoTasks.slice(0, 30).map((t) => (
                  <div
                    key={t.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 type-label font-normal">
                      <span className="type-data font-semibold text-[#1A241D]">{t.sampleId}</span>
                      <span className="ml-2 type-meta font-semibold text-[#78490B]">Synthetic</span>
                      <span className="ml-2 text-[#4F5D53]">
                        {t.groundTruthSpeciesId
                          ? getSpeciesById(t.groundTruthSpeciesId).commonName
                          : 'Unlabeled'}{' '}
                        · {t.status}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openFocusMode(t.id, true)}
                      className="px-3 py-1.5 rounded border border-[#DCDFD5] bg-white type-meta font-semibold text-[#1E4332] hover:bg-[#E8F0EB] cursor-pointer whitespace-nowrap"
                    >
                      Open in Focus
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* ==================== SLIDE-OVER ADVANCED FILTER DRAWER ==================== */}
      {filterDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/25">
          <div className="w-full max-w-sm bg-[#FCFBF8] h-full border-l border-[#DCDFD5] p-5 flex flex-col justify-between overflow-y-auto">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-[#ECECE5] pb-3">
                <h3 className="type-card-title text-[#1A241D] flex items-center gap-2">
                  <Filter className="w-4 h-4" />
                  Advanced filters
                </h3>
                <button
                  type="button"
                  onClick={() => setFilterDrawerOpen(false)}
                  className="p-1 text-[#4F5D53] hover:text-[#1A241D] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <label className="block space-y-1">
                <span className="block type-label text-[#334138]">Species</span>
                <select
                  value={speciesFilter}
                  onChange={(e) => setSpeciesFilter(e.target.value)}
                  className="w-full rounded-lg border border-[#DCDFD5] bg-white px-3 py-2 type-label font-normal"
                >
                  <option value="all">All species</option>
                  {SPECIES_REGISTRY.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.commonName} ({sp.latinName})
                    </option>
                  ))}
                  <option value={UNKNOWN_SPECIES_ID}>Unsure</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="block type-label text-[#334138]">Split</span>
                <select
                  value={splitFilter}
                  onChange={(e) => setSplitFilter(e.target.value)}
                  className="w-full rounded-lg border border-[#DCDFD5] bg-white px-3 py-2 type-label font-normal"
                >
                  <option value="all">All splits</option>
                  <option value="unassigned">Unassigned</option>
                  <option value="train">Train</option>
                  <option value="val">Val</option>
                  <option value="test">Test</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="block type-label text-[#334138]">Blocker reason</span>
                <select
                  value={blockerFilter}
                  onChange={(e) =>
                    setBlockerFilter(e.target.value as ReviewBlockerBucket | 'all')
                  }
                  className="w-full rounded-lg border border-[#DCDFD5] bg-white px-3 py-2 type-label font-normal"
                >
                  <option value="all">Any</option>
                  {(Object.keys(BLOCKER_LABELS) as ReviewBlockerBucket[]).map((k) => (
                    <option key={k} value={k}>
                      {BLOCKER_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>

              <div className="space-y-2.5 pt-2 border-t border-[#ECECE5]">
                <label className="flex items-center gap-2 type-label font-normal cursor-pointer">
                  <input
                    type="checkbox"
                    checked={disagreementOnly}
                    onChange={(e) => setDisagreementOnly(e.target.checked)}
                    className="accent-[#1E4332]"
                  />
                  <span>Model vs human disagreements only</span>
                </label>
                <label className="flex items-center gap-2 type-label font-normal cursor-pointer">
                  <input
                    type="checkbox"
                    checked={lowConfOnly}
                    onChange={(e) => setLowConfOnly(e.target.checked)}
                    className="accent-[#1E4332]"
                  />
                  <span>Model confidence below 70%</span>
                </label>
              </div>
            </div>

            <div className="pt-4 border-t border-[#ECECE5] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setSpeciesFilter('all');
                  setSplitFilter('all');
                  setBlockerFilter('all');
                  setDisagreementOnly(false);
                  setLowConfOnly(false);
                }}
                className="type-label text-[#4F5D53] hover:text-[#1A241D] cursor-pointer"
              >
                Reset filters
              </button>
              <button
                type="button"
                onClick={() => setFilterDrawerOpen(false)}
                className="px-4 py-2 rounded-lg bg-[#1E4332] text-white type-label cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== UNIFIED IMPORT SHEET (Photos / CSV-JSONL / Detection Lens) ==================== */}
      {importOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
          data-testid="import-sheet-modal"
        >
          <div className="w-full max-w-xl rounded-xl border border-[#DCDFD5] bg-[#FCFBF8] shadow-xl overflow-hidden flex flex-col max-h-[90dvh]">
            <div className="px-5 py-3.5 border-b border-[#ECECE5] flex items-center justify-between">
              <div>
                <h2 className="type-section-title text-[#1A241D]">
                  Import specimen data
                </h2>
                <p className="type-meta text-[#5A685E]">
                  Choose source, attach provenance/rights metadata, and import directly into Tasks.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="p-1 text-[#4F5D53] hover:text-[#1A241D] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {/* Source tabs (all backed by real existing adapters) */}
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'photos', label: 'Photos', icon: ImagePlus },
                    { id: 'csv', label: 'CSV / JSONL', icon: FileSpreadsheet },
                    {
                      id: 'lens',
                      label: `Detection Lens (${detections.length})`,
                      icon: ScanSearch,
                    },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = importSourceTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setImportSourceTab(tab.id)}
                      className={`px-3 py-2 rounded-lg border type-label flex items-center justify-center gap-1.5 cursor-pointer ${
                        active
                          ? 'border-[#1E4332] bg-[#E8F0EB] text-[#1E4332]'
                          : 'border-[#DCDFD5] bg-white text-[#4F5D53] hover:bg-[#F5F5F0]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {importSourceTab === 'photos' && (
                <div className="rounded-lg border border-dashed border-[#BFC7BC] bg-white p-4 text-center space-y-2">
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) =>
                      setPendingPhotoFiles(e.target.files ? Array.from(e.target.files) : [])
                    }
                    className="hidden"
                    data-testid="import-photo-file-input"
                  />
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#1E4332] type-label text-[#1E4332] hover:bg-[#E8F0EB] cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    Choose image files
                  </button>
                  <p className="type-meta text-[#5A685E]">
                    {pendingPhotoFiles.length > 0
                      ? `${pendingPhotoFiles.length} image file${pendingPhotoFiles.length === 1 ? '' : 's'} selected (${pendingPhotoFiles
                          .slice(0, 3)
                          .map((f) => f.name)
                          .join(', ')})`
                      : 'JPG, PNG, or WebP original specimen photos'}
                  </p>
                </div>
              )}

              {importSourceTab === 'csv' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="type-label text-[#334138]">Paste CSV or JSONL rows</span>
                    <button
                      type="button"
                      onClick={() => csvFileInputRef.current?.click()}
                      className="type-label text-[#1E4332] hover:underline cursor-pointer"
                    >
                      Load from file
                    </button>
                    <input
                      ref={csvFileInputRef}
                      type="file"
                      accept=".csv,.json,.jsonl,.txt"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (f) setCsvText(await f.text());
                      }}
                    />
                  </div>
                  <textarea
                    rows={4}
                    value={csvText}
                    onChange={(e) => setCsvText(e.target.value)}
                    placeholder="sampleId,plantInstanceId,captureContext..."
                    className="w-full rounded-lg border border-[#DCDFD5] bg-white p-2.5 type-data"
                  />
                </div>
              )}

              {importSourceTab === 'lens' && (
                <div className="rounded-lg border border-[#DCDFD5] bg-white p-3.5 type-body text-[#334138]">
                  {detections.length === 0 ? (
                    <p>No Detection Lens scans are recorded in this workspace yet.</p>
                  ) : (
                    <p>
                      Ready to import up to <strong className="type-data">{detections.length}</strong> Detection Lens
                      records (duplicates are automatically skipped; imported predictions remain
                      unapproved until human review).
                    </p>
                  )}
                </div>
              )}

              {/* Provenance, rights & plant grouping defaults */}
              <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[#ECECE5]">
                <label className="space-y-1">
                  <span className="block type-meta font-semibold text-[#334138]">Plant ID prefix</span>
                  <input
                    type="text"
                    value={importPlantPrefix}
                    onChange={(e) => setImportPlantPrefix(e.target.value)}
                    className="w-full rounded-lg border border-[#DCDFD5] bg-white px-2.5 py-1.5 type-data"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block type-meta font-semibold text-[#334138]">Household / site ID (optional)</span>
                  <input
                    type="text"
                    value={importHouseholdId}
                    onChange={(e) => setImportHouseholdId(e.target.value)}
                    placeholder="home-north-window"
                    className="w-full rounded-lg border border-[#DCDFD5] bg-white px-2.5 py-1.5 type-data"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block type-meta font-semibold text-[#334138]">Creator / photographer</span>
                  <input
                    type="text"
                    value={importCreator}
                    onChange={(e) => setImportCreator(e.target.value)}
                    placeholder="Researcher name"
                    className="w-full rounded-lg border border-[#DCDFD5] bg-white px-2.5 py-1.5 type-label font-normal"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block type-meta font-semibold text-[#334138]">Rights review</span>
                  <select
                    value={importRights}
                    onChange={(e) => setImportRights(e.target.value as RightsReviewStatus)}
                    className="w-full rounded-lg border border-[#DCDFD5] bg-white px-2.5 py-1.5 type-label font-normal"
                  >
                    <option value="unreviewed">Unreviewed (review later)</option>
                    <option value="approved">Approved</option>
                    <option value="rejected">Rejected</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="block type-meta font-semibold text-[#334138]">License</span>
                  <input
                    type="text"
                    value={importLicense}
                    onChange={(e) => setImportLicense(e.target.value)}
                    className="w-full rounded-lg border border-[#DCDFD5] bg-white px-2.5 py-1.5 type-label font-normal"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block type-meta font-semibold text-[#334138]">Source URL / URI</span>
                  <input
                    type="text"
                    value={importSourceUrl}
                    onChange={(e) => setImportSourceUrl(e.target.value)}
                    className="w-full rounded-lg border border-[#DCDFD5] bg-white px-2.5 py-1.5 type-label font-normal"
                  />
                </label>
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={importOriginalPhoto}
                  onChange={(e) => setImportOriginalPhoto(e.target.checked)}
                  className="accent-[#1E4332]"
                />
                <span className="type-label font-normal text-[#1A241D]">
                  Mark imported images as original unmodified specimen photographs
                </span>
              </label>
            </div>

            <div className="px-5 py-3 border-t border-[#ECECE5] bg-[#F7F6F1] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="px-3.5 py-2 rounded-lg border border-[#DCDFD5] bg-white type-label text-[#334138] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-import-btn"
                disabled={importBusy}
                onClick={() => void handleRunImport()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1E4332] text-white type-label hover:bg-[#163426] disabled:opacity-50 cursor-pointer"
              >
                {importBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                Import into Tasks
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
