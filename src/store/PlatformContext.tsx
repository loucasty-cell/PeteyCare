import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AnnotationTask } from '../types/annotation';
import { useAuth } from './AuthContext';
import { parseSafeJsonResponse } from '../lib/safeJsonFetch';
import {
  fetchPlatformOverviewState,
  type OverviewCollectionKey,
  type PlatformDatasetRelease,
  type PlatformExperiment,
  type PlatformMemoryEntry,
  type PlatformMlRun,
  type PlatformOverviewAccessScope,
  type PlatformOverviewCounts,
  type PlatformOverviewErrorCode,
  type PlatformOverviewLoadStatus,
  type PlatformOverviewPayload,
  type PlatformPlantInstance,
  type PlatformRevisionEntry,
  type PlatformSource,
  type PlatformTaxon,
  type PlatformTelemetryRecord,
} from '../lib/platformOverview';

export type {
  OverviewCollectionKey,
  PlatformDatasetRelease,
  PlatformExperiment,
  PlatformMemoryEntry,
  PlatformMlRun,
  PlatformOverviewAccessScope,
  PlatformOverviewCounts,
  PlatformOverviewErrorCode,
  PlatformOverviewLoadStatus,
  PlatformOverviewPayload,
  PlatformPlantInstance,
  PlatformRevisionEntry,
  PlatformSource,
  PlatformTaxon,
  PlatformTelemetryRecord,
};

interface PlatformContextValue {
  overview: PlatformOverviewPayload | null;
  overviewStatus: PlatformOverviewLoadStatus;
  errorCode: PlatformOverviewErrorCode | null;
  retryable: boolean;
  partialWarning: string | null;
  missingSections: OverviewCollectionKey[];
  isEmptyAuthorized: boolean;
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
 * Shell-level shared cache for platform overview & server annotation tasks.
 * Validates overview payloads strictly so 503 unavailability, partial HTTP 200,
 * malformed HTTP 200, public aggregate mode, genuinely empty authorized results,
 * and retry recovery are handled without crashing or inventing records.
 */
export const PlatformProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading: authLoading, getIdToken } = useAuth();
  const [overview, setOverview] = useState<PlatformOverviewPayload | null>(null);
  const [overviewStatus, setOverviewStatus] = useState<PlatformOverviewLoadStatus>('loading');
  const [errorCode, setErrorCode] = useState<PlatformOverviewErrorCode | null>(null);
  const [retryable, setRetryable] = useState(false);
  const [partialWarning, setPartialWarning] = useState<string | null>(null);
  const [missingSections, setMissingSections] = useState<OverviewCollectionKey[]>([]);
  const [isEmptyAuthorized, setIsEmptyAuthorized] = useState(false);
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
    setErrorCode(null);
    setPartialWarning(null);
    setMissingSections([]);

    try {
      const token = user ? await getIdToken() : null;
      const [outcome, labRes] = await Promise.all([
        fetchPlatformOverviewState(fetch, {
          url: '/api/platform/overview',
          token,
          signal: controller.signal,
        }),
        fetch('/api/lab/state', { signal: controller.signal }).catch(() => null),
      ]);

      if (controller.signal.aborted) return;

      setOverviewStatus(outcome.status);
      setOverview(outcome.overview);
      setError(outcome.error);
      setErrorCode(outcome.errorCode);
      setRetryable(outcome.retryable);
      setPartialWarning(outcome.partialWarning);
      setMissingSections(outcome.missingSections);
      setIsEmptyAuthorized(outcome.isEmptyAuthorized);

      if (labRes && labRes.ok) {
        const parsedLab = await parseSafeJsonResponse<{ tasks?: AnnotationTask[] }>(labRes);
        if (parsedLab.ok && parsedLab.data && typeof parsedLab.data === 'object') {
          setLabTasks(Array.isArray(parsedLab.data.tasks) ? parsedLab.data.tasks : []);
        }
      }

      hasLoadedRef.current = true;
      if (outcome.overview) {
        setLastSyncedAt(new Date().toISOString());
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setOverviewStatus('error');
      setOverview(null);
      setError(err instanceof Error ? err.message : 'Unable to reach PeteyCare API.');
      setErrorCode('NETWORK_ERROR');
      setRetryable(true);
      setPartialWarning(null);
      setMissingSections([]);
      setIsEmptyAuthorized(false);
    } finally {
      if (abortRef.current === controller) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [user, getIdToken]);

  useEffect(() => {
    if (authLoading) return;
    void refreshPlatform();
    return () => {
      abortRef.current?.abort();
    };
  }, [authLoading, refreshPlatform]);

  const setLabTasksCached = useCallback((nextTasks: AnnotationTask[]) => {
    setLabTasks(nextTasks);
  }, []);

  const value = useMemo<PlatformContextValue>(
    () => ({
      overview,
      overviewStatus,
      errorCode,
      retryable,
      partialWarning,
      missingSections,
      isEmptyAuthorized,
      labTasks,
      loading,
      refreshing,
      error,
      lastSyncedAt,
      refreshPlatform,
      setLabTasksCached,
    }),
    [
      overview,
      overviewStatus,
      errorCode,
      retryable,
      partialWarning,
      missingSections,
      isEmptyAuthorized,
      labTasks,
      loading,
      refreshing,
      error,
      lastSyncedAt,
      refreshPlatform,
      setLabTasksCached,
    ]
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
