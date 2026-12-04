import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AnnotationTask } from '../types/annotation';

export interface PlatformTaxon {
  speciesId: string;
  commonName: string;
  peteyplantTaxonKey: string;
  kewAcceptedName: string;
  kewUrl: string | null;
  familyName: string;
  evidenceStatus: string;
}

export interface PlatformSource {
  id: string;
  sourceCode: string;
  sourceName: string;
  sourceType: string;
  licenseSummary: string;
  rightsStatus: string;
  notes: string;
}

export interface PlatformExperiment {
  id: string;
  code: string;
  protocolType: string;
  title: string;
  hypothesis: string;
  status: string;
  controlsDescription: string;
  plantInstanceId?: string | null;
  uncertaintyNote: string;
  limitations: string;
  evidenceClass?: string;
  metricsJson?: Record<string, unknown> | null;
  createdAt: string;
}

export interface PlatformTelemetryRecord {
  id: string;
  plantInstanceId: string;
  experimentId: string | null;
  deviceModel: string;
  calibrationStatus: string;
  rawMoistureIndexPct: number | null;
  calibratedVwcPct: number | null;
  potMassBeforeG: number | null;
  potMassAfterG: number | null;
  waterAppliedMl: number | null;
  runoffMl: number | null;
  tempC: number | null;
  humidityPct: number | null;
  vpdKpa: number | null;
  lightPpfd: number | null;
  notes: string;
  observedAt: string;
}

export interface PlatformDatasetRelease {
  id: string;
  releaseTag: string;
  taxonomyVersion: string;
  status?: string;
  releaseState?: 'blocked' | 'preview' | 'verified' | string;
  releaseBlocked?: boolean;
  eligibleCount: number;
  blockedCount: number;
  plantCount?: number;
  manifestSha256?: string | null;
  auditSha256?: string | null;
  splitCountsJson: { train: number; val: number; test: number } | null;
  blockersJson: unknown[] | null;
  createdAt: string;
}

export interface PlatformMlRun {
  id: string;
  runName: string;
  researchDomain?: string | null;
  taskType: string;
  backbone: string;
  datasetReleaseId?: string | null;
  manifestSha256?: string | null;
  schemaVersion?: string | null;
  labelSchemaVersion?: string | null;
  preprocessingHash?: string | null;
  modelArtifactHash?: string | null;
  evaluationReportId?: string | null;
  workerStatus?: string;
  status: string;
  leakageAuditPassed: boolean;
  metricsJson?: Record<string, unknown> | null;
  modelCardJson: Record<string, unknown> | null;
  createdAt: string;
}

export interface PlatformMemoryEntry {
  id: string;
  category: string;
  title: string;
  status: string;
  body: string;
  evidenceRef: string;
  author: string;
  createdAt: string;
}

export interface PlatformPlantInstance {
  id: string;
  instanceCode: string;
  speciesId: string;
  domain: string;
  potVolumeL: number | null;
  potHeightCm: number | null;
  hasDrainageHole: boolean;
  substrateMix: string;
  carbonMaterial: string;
  hasBottomStoneLayer: boolean;
  notes: string;
  createdAt: string;
}

export interface PlatformRevisionEntry {
  id: string;
  taskId: string;
  revisionNumber: number;
  actorType: string;
  actorId: string;
  action: string;
  diffSummary: string;
  createdAt: string;
}

export interface PlatformOverviewPayload {
  taxa: PlatformTaxon[];
  sources: PlatformSource[];
  experiments: PlatformExperiment[];
  telemetry: PlatformTelemetryRecord[];
  releases: PlatformDatasetRelease[];
  mlRuns: PlatformMlRun[];
  memory: PlatformMemoryEntry[];
  plants: PlatformPlantInstance[];
  revisions: PlatformRevisionEntry[];
  taskCount: number;
  storageConfigured?: boolean;
  workerConfigured?: boolean;
}

interface PlatformContextValue {
  overview: PlatformOverviewPayload | null;
  labTasks: AnnotationTask[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  lastSyncedAt: string | null;
  refreshPlatform: () => Promise<void>;
  setLabTasksCached: (tasks: AnnotationTask[]) => void;
}

const PlatformContext = createContext<PlatformContextValue | null>(null);

/**
 * Shell-level shared cache for Cloud SQL platform overview & server annotation tasks.
 * Prevents unmount/re-fetch waterfalls when switching hubs and feeds live counts
 * directly to the top Step-by-Step Workflow Bar, Operations Hub, and Models & Releases Hub.
 */
export const PlatformProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [overview, setOverview] = useState<PlatformOverviewPayload | null>(null);
  const [labTasks, setLabTasks] = useState<AnnotationTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const hasLoadedRef = useRef(false);

  const refreshPlatform = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    if (hasLoadedRef.current) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const [ovRes, labRes] = await Promise.all([
        fetch('/api/platform/overview', { signal: controller.signal }),
        fetch('/api/lab/state', { signal: controller.signal }),
      ]);

      if (!ovRes.ok) {
        const body = (await ovRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Platform overview failed (HTTP ${ovRes.status})`);
      }

      const ovData = (await ovRes.json()) as PlatformOverviewPayload;
      setOverview(ovData);

      if (labRes.ok) {
        const labData = (await labRes.json()) as { tasks?: AnnotationTask[] };
        setLabTasks(Array.isArray(labData.tasks) ? labData.tasks : []);
      }

      hasLoadedRef.current = true;
      setLastSyncedAt(new Date().toISOString());
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to reach PeteyCare Cloud SQL API.');
    } finally {
      if (abortRef.current === controller) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void refreshPlatform();
    return () => {
      abortRef.current?.abort();
    };
  }, [refreshPlatform]);

  const setLabTasksCached = useCallback((nextTasks: AnnotationTask[]) => {
    setLabTasks(nextTasks);
  }, []);

  const value = useMemo<PlatformContextValue>(
    () => ({
      overview,
      labTasks,
      loading,
      refreshing,
      error,
      lastSyncedAt,
      refreshPlatform,
      setLabTasksCached,
    }),
    [overview, labTasks, loading, refreshing, error, lastSyncedAt, refreshPlatform, setLabTasksCached]
  );

  return <PlatformContext.Provider value={value}>{children}</PlatformContext.Provider>;
};

export function usePlatform(): PlatformContextValue {
  const ctx = useContext(PlatformContext);
  if (!ctx) {
    throw new Error('usePlatform must be used within a PlatformProvider');
  }
  return ctx;
}
