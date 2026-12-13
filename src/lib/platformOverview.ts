/**
 * PeteyCare Lab — Platform Overview Contract, Public Allowlist, & Runtime Response Validator
 *
 * Pure, framework-independent module shared by server route serialization,
 * React PlatformContext, and automated regression tests.
 */

import { parseSafeJsonResponse } from './safeJsonFetch.ts';

export type PlatformOverviewAccessScope = 'public_aggregate' | 'authorized';

export type PlatformOverviewErrorCode =
  | 'SERVER_WARMING_OR_HTML_RESPONSE'
  | 'DATABASE_NOT_CONFIGURED'
  | 'DATABASE_UNAVAILABLE'
  | 'UNAUTHORIZED'
  | 'MALFORMED_RESPONSE'
  | 'SERVER_ERROR'
  | 'NETWORK_ERROR';

export interface PlatformOverviewErrorPayload {
  ok: false;
  durable: false;
  status: 'database_unavailable' | 'unauthorized' | 'error';
  code: 'DATABASE_NOT_CONFIGURED' | 'DATABASE_UNAVAILABLE' | 'UNAUTHORIZED' | 'SERVER_ERROR';
  retryable: boolean;
  error: string;
}

export interface PlatformOverviewCounts {
  taxa: number;
  sources: number;
  experiments: number;
  releases: number;
  mlRuns: number;
}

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
  measurementOrigin?: string;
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
  ok?: true;
  durable: boolean;
  accessScope: PlatformOverviewAccessScope;
  requiresAuthForRecords: boolean;
  counts: PlatformOverviewCounts;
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
  storageConfigured: boolean;
  workerConfigured: boolean;
}

export type PlatformOverviewLoadStatus =
  | 'loading'
  | 'ready'
  | 'public_aggregate'
  | 'database_unavailable'
  | 'unauthorized'
  | 'malformed'
  | 'error';

export const OVERVIEW_COLLECTION_KEYS = [
  'taxa',
  'sources',
  'experiments',
  'telemetry',
  'releases',
  'mlRuns',
  'memory',
  'plants',
  'revisions',
] as const;

export type OverviewCollectionKey = (typeof OVERVIEW_COLLECTION_KEYS)[number];

/**
 * Deliberate allowlist of top-level keys permitted in an unauthenticated
 * public status/aggregate response. Private record arrays are always empty.
 */
export const PUBLIC_OVERVIEW_ALLOWED_KEYS: ReadonlySet<string> = new Set([
  'ok',
  'durable',
  'accessScope',
  'requiresAuthForRecords',
  'counts',
  'taxa',
  'sources',
  'experiments',
  'telemetry',
  'releases',
  'mlRuns',
  'memory',
  'plants',
  'revisions',
  'taskCount',
  'storageConfigured',
  'workerConfigured',
]);

function toNonNegativeInt(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

/**
 * Constructs a strictly allowlisted public status/aggregate overview payload.
 * Never includes private identifiers, notes, images, memory, telemetry,
 * plant instances, quality findings, or media asset records.
 */
export function buildPublicOverviewAggregateResponse(input: {
  counts: Partial<PlatformOverviewCounts>;
  storageConfigured: boolean;
  workerConfigured: boolean;
}): PlatformOverviewPayload {
  return {
    ok: true,
    durable: true,
    accessScope: 'public_aggregate',
    requiresAuthForRecords: true,
    counts: {
      taxa: toNonNegativeInt(input.counts.taxa),
      sources: toNonNegativeInt(input.counts.sources),
      experiments: toNonNegativeInt(input.counts.experiments),
      releases: toNonNegativeInt(input.counts.releases),
      mlRuns: toNonNegativeInt(input.counts.mlRuns),
    },
    taxa: [],
    sources: [],
    experiments: [],
    telemetry: [],
    releases: [],
    mlRuns: [],
    memory: [],
    plants: [],
    revisions: [],
    taskCount: 0,
    storageConfigured: Boolean(input.storageConfigured),
    workerConfigured: Boolean(input.workerConfigured),
  };
}

export function buildDatabaseUnavailableErrorPayload(
  code: 'DATABASE_NOT_CONFIGURED' | 'DATABASE_UNAVAILABLE',
  message?: string
): PlatformOverviewErrorPayload {
  return {
    ok: false,
    durable: false,
    status: 'database_unavailable',
    code,
    retryable: true,
    error:
      message ??
      (code === 'DATABASE_NOT_CONFIGURED'
        ? 'Database persistence is not configured on this server. Records could not be loaded.'
        : 'Database is temporarily unavailable. Records could not be loaded; retry shortly.'),
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface ValidatedOverviewResult {
  ok: true;
  payload: PlatformOverviewPayload;
  partial: boolean;
  missingSections: OverviewCollectionKey[];
  droppedInvalidItems: number;
  isEmptyAuthorized: boolean;
}

export interface InvalidOverviewResult {
  ok: false;
  code: 'MALFORMED_RESPONSE';
  error: string;
}

export type PlatformOverviewValidationResult = ValidatedOverviewResult | InvalidOverviewResult;

function filterRecordItems<T>(
  items: unknown[],
  predicate: (item: Record<string, unknown>) => boolean
): { valid: T[]; dropped: number } {
  const valid: T[] = [];
  let dropped = 0;
  for (const item of items) {
    if (isPlainRecord(item) && predicate(item)) {
      valid.push(item as unknown as T);
    } else {
      dropped += 1;
    }
  }
  return { valid, dropped };
}

/**
 * Validates an HTTP 200 overview JSON payload without crashing or inventing records.
 * - Rejects non-objects, error payloads disguised as 200 (`ok: false`),
 *   completely unrecognized shapes, and non-array collection fields.
 * - Accepts partial HTTP 200 payloads that provide a valid subset of collections,
 *   explicitly flagging `partial: true` and `missingSections` while keeping
 *   missing collections empty rather than fabricating rows.
 * - Distinguishes genuinely empty authorized responses (`isEmptyAuthorized: true`)
 *   from public aggregate responses (`accessScope: 'public_aggregate'`).
 */
export function validatePlatformOverviewResponse(raw: unknown): PlatformOverviewValidationResult {
  if (!isPlainRecord(raw)) {
    return {
      ok: false,
      code: 'MALFORMED_RESPONSE',
      error: 'Overview response was not a valid JSON object.',
    };
  }

  if (raw.ok === false || raw.status === 'database_unavailable') {
    return {
      ok: false,
      code: 'MALFORMED_RESPONSE',
      error: 'Overview returned an error payload with an unexpected HTTP 200 status.',
    };
  }

  if (
    raw.accessScope !== undefined &&
    raw.accessScope !== 'public_aggregate' &&
    raw.accessScope !== 'authorized'
  ) {
    return {
      ok: false,
      code: 'MALFORMED_RESPONSE',
      error: 'Overview response declared an unknown accessScope.',
    };
  }

  let presentCollectionCount = 0;
  const missingSections: OverviewCollectionKey[] = [];

  for (const key of OVERVIEW_COLLECTION_KEYS) {
    if (raw[key] === undefined) {
      missingSections.push(key);
    } else if (!Array.isArray(raw[key])) {
      return {
        ok: false,
        code: 'MALFORMED_RESPONSE',
        error: `Overview response field "${key}" must be an array.`,
      };
    } else {
      presentCollectionCount += 1;
    }
  }

  const hasValidCountsObject = isPlainRecord(raw.counts);
  if (raw.counts !== undefined && !hasValidCountsObject) {
    return {
      ok: false,
      code: 'MALFORMED_RESPONSE',
      error: 'Overview response field "counts" must be an object.',
    };
  }

  if (presentCollectionCount === 0 && !hasValidCountsObject) {
    return {
      ok: false,
      code: 'MALFORMED_RESPONSE',
      error: 'Overview response did not include any recognized platform overview fields.',
    };
  }

  let droppedInvalidItems = 0;

  const taxaRes = filterRecordItems<PlatformTaxon>(
    Array.isArray(raw.taxa) ? raw.taxa : [],
    (r) => typeof r.speciesId === 'string' && typeof r.commonName === 'string'
  );
  const sourcesRes = filterRecordItems<PlatformSource>(
    Array.isArray(raw.sources) ? raw.sources : [],
    (r) => typeof r.id === 'string' && typeof r.sourceName === 'string'
  );
  const experimentsRes = filterRecordItems<PlatformExperiment>(
    Array.isArray(raw.experiments) ? raw.experiments : [],
    (r) => typeof r.id === 'string' && typeof r.code === 'string' && typeof r.title === 'string'
  );
  const telemetryRes = filterRecordItems<PlatformTelemetryRecord>(
    Array.isArray(raw.telemetry) ? raw.telemetry : [],
    (r) =>
      (typeof r.id === 'string' || typeof r.id === 'number') &&
      typeof r.plantInstanceId === 'string'
  );
  const releasesRes = filterRecordItems<PlatformDatasetRelease>(
    Array.isArray(raw.releases) ? raw.releases : [],
    (r) => typeof r.id === 'string' && typeof r.releaseTag === 'string'
  );
  const mlRunsRes = filterRecordItems<PlatformMlRun>(
    Array.isArray(raw.mlRuns) ? raw.mlRuns : [],
    (r) => typeof r.id === 'string' && typeof r.runName === 'string'
  );
  const memoryRes = filterRecordItems<PlatformMemoryEntry>(
    Array.isArray(raw.memory) ? raw.memory : [],
    (r) => typeof r.id === 'string' && typeof r.title === 'string'
  );
  const plantsRes = filterRecordItems<PlatformPlantInstance>(
    Array.isArray(raw.plants) ? raw.plants : [],
    (r) => typeof r.id === 'string' && typeof r.instanceCode === 'string'
  );
  const revisionsRes = filterRecordItems<PlatformRevisionEntry>(
    Array.isArray(raw.revisions) ? raw.revisions : [],
    (r) => (typeof r.id === 'string' || typeof r.id === 'number') && typeof r.taskId === 'string'
  );

  droppedInvalidItems =
    taxaRes.dropped +
    sourcesRes.dropped +
    experimentsRes.dropped +
    telemetryRes.dropped +
    releasesRes.dropped +
    mlRunsRes.dropped +
    memoryRes.dropped +
    plantsRes.dropped +
    revisionsRes.dropped;

  const accessScope: PlatformOverviewAccessScope =
    raw.accessScope === 'public_aggregate' ? 'public_aggregate' : 'authorized';

  const rawCounts = hasValidCountsObject ? (raw.counts as Record<string, unknown>) : {};
  const counts: PlatformOverviewCounts = {
    taxa:
      rawCounts.taxa !== undefined ? toNonNegativeInt(rawCounts.taxa) : taxaRes.valid.length,
    sources:
      rawCounts.sources !== undefined
        ? toNonNegativeInt(rawCounts.sources)
        : sourcesRes.valid.length,
    experiments:
      rawCounts.experiments !== undefined
        ? toNonNegativeInt(rawCounts.experiments)
        : experimentsRes.valid.length,
    releases:
      rawCounts.releases !== undefined
        ? toNonNegativeInt(rawCounts.releases)
        : releasesRes.valid.length,
    mlRuns:
      rawCounts.mlRuns !== undefined ? toNonNegativeInt(rawCounts.mlRuns) : mlRunsRes.valid.length,
  };

  const payload: PlatformOverviewPayload = {
    ok: true,
    durable: raw.durable !== false,
    accessScope,
    requiresAuthForRecords:
      typeof raw.requiresAuthForRecords === 'boolean'
        ? raw.requiresAuthForRecords
        : accessScope === 'public_aggregate',
    counts,
    taxa: taxaRes.valid,
    sources: sourcesRes.valid,
    experiments: experimentsRes.valid,
    telemetry: telemetryRes.valid.map((t) => ({
      ...t,
      id: String(t.id),
      rawMoistureIndexPct:
        typeof t.rawMoistureIndexPct === 'number' ? t.rawMoistureIndexPct : null,
      calibratedVwcPct: typeof t.calibratedVwcPct === 'number' ? t.calibratedVwcPct : null,
      potMassBeforeG: typeof t.potMassBeforeG === 'number' ? t.potMassBeforeG : null,
      potMassAfterG: typeof t.potMassAfterG === 'number' ? t.potMassAfterG : null,
      waterAppliedMl: typeof t.waterAppliedMl === 'number' ? t.waterAppliedMl : null,
      runoffMl: typeof t.runoffMl === 'number' ? t.runoffMl : null,
      tempC: typeof t.tempC === 'number' ? t.tempC : null,
      humidityPct: typeof t.humidityPct === 'number' ? t.humidityPct : null,
      vpdKpa: typeof t.vpdKpa === 'number' ? t.vpdKpa : null,
      lightPpfd: typeof t.lightPpfd === 'number' ? t.lightPpfd : null,
      notes: typeof t.notes === 'string' ? t.notes : '',
    })),
    releases: releasesRes.valid,
    mlRuns: mlRunsRes.valid,
    memory: memoryRes.valid,
    plants: plantsRes.valid,
    revisions: revisionsRes.valid.map((r) => ({ ...r, id: String(r.id) })),
    taskCount: toNonNegativeInt(raw.taskCount),
    storageConfigured: Boolean(raw.storageConfigured),
    workerConfigured: Boolean(raw.workerConfigured),
  };

  const partial = missingSections.length > 0 || droppedInvalidItems > 0;
  const totalRecords =
    payload.taxa.length +
    payload.sources.length +
    payload.experiments.length +
    payload.telemetry.length +
    payload.releases.length +
    payload.mlRuns.length +
    payload.memory.length +
    payload.plants.length +
    payload.revisions.length;

  return {
    ok: true,
    payload,
    partial,
    missingSections,
    droppedInvalidItems,
    isEmptyAuthorized: accessScope === 'authorized' && !partial && totalRecords === 0,
  };
}

export interface OverviewFetchOutcome {
  status: PlatformOverviewLoadStatus;
  overview: PlatformOverviewPayload | null;
  error: string | null;
  errorCode: PlatformOverviewErrorCode | null;
  retryable: boolean;
  partialWarning: string | null;
  missingSections: OverviewCollectionKey[];
  isEmptyAuthorized: boolean;
}

/**
 * Pure HTTP response interpreter for GET /api/platform/overview.
 * Used by PlatformProvider and covered directly by regression tests for
 * 503 unavailability, 401 unauthorized, malformed 200, partial 200,
 * genuinely empty authorized 200, public aggregate 200, and retry recovery.
 */
export async function fetchPlatformOverviewState(
  fetchImpl: typeof fetch,
  options: {
    url?: string;
    token?: string | null;
    signal?: AbortSignal;
  } = {}
): Promise<OverviewFetchOutcome> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  let res: Response;
  try {
    res = await fetchImpl(options.url ?? '/api/platform/overview', {
      headers,
      signal: options.signal,
      cache: 'no-store',
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      status: 'error',
      overview: null,
      error: 'Unable to reach the PeteyCare server. Check your connection and retry.',
      errorCode: 'NETWORK_ERROR',
      retryable: true,
      partialWarning: null,
      missingSections: [],
      isEmptyAuthorized: false,
    };
  }

  const parsed = await parseSafeJsonResponse(res);

  if (!parsed.ok && parsed.kind === 'html_interstitial') {
    return {
      status: 'database_unavailable',
      overview: null,
      error: parsed.error,
      errorCode: 'SERVER_WARMING_OR_HTML_RESPONSE',
      retryable: true,
      partialWarning: null,
      missingSections: [],
      isEmptyAuthorized: false,
    };
  }

  const body: unknown = parsed.ok ? parsed.data : null;
  const parseFailed = !parsed.ok;

  if (res.status === 503) {
    const obj = isPlainRecord(body) ? body : {};
    const code =
      obj.code === 'DATABASE_NOT_CONFIGURED' ? 'DATABASE_NOT_CONFIGURED' : 'DATABASE_UNAVAILABLE';
    const message =
      typeof obj.error === 'string' && obj.error.trim()
        ? obj.error
        : 'Database persistence is currently unavailable (HTTP 503).';
    return {
      status: 'database_unavailable',
      overview: null,
      error: message,
      errorCode: code,
      retryable: true,
      partialWarning: null,
      missingSections: [],
      isEmptyAuthorized: false,
    };
  }

  if (res.status === 401 || res.status === 403) {
    const obj = isPlainRecord(body) ? body : {};
    const message =
      typeof obj.error === 'string' && obj.error.trim()
        ? obj.error
        : 'Authentication expired or unauthorized. Sign in again to access private lab records.';
    return {
      status: 'unauthorized',
      overview: null,
      error: message,
      errorCode: 'UNAUTHORIZED',
      retryable: false,
      partialWarning: null,
      missingSections: [],
      isEmptyAuthorized: false,
    };
  }

  if (!res.ok) {
    const obj = isPlainRecord(body) ? body : {};
    const message =
      typeof obj.error === 'string' && obj.error.trim()
        ? obj.error
        : `Platform overview failed (HTTP ${res.status}).`;
    return {
      status: 'error',
      overview: null,
      error: message,
      errorCode: 'SERVER_ERROR',
      retryable: res.status >= 500,
      partialWarning: null,
      missingSections: [],
      isEmptyAuthorized: false,
    };
  }

  if (parseFailed) {
    return {
      status: 'malformed',
      overview: null,
      error: 'Received a non-JSON overview response from the server. No placeholder data was invented.',
      errorCode: 'MALFORMED_RESPONSE',
      retryable: true,
      partialWarning: null,
      missingSections: [],
      isEmptyAuthorized: false,
    };
  }

  const validated = validatePlatformOverviewResponse(body);
  if (!validated.ok) {
    return {
      status: 'malformed',
      overview: null,
      error: validated.error,
      errorCode: 'MALFORMED_RESPONSE',
      retryable: true,
      partialWarning: null,
      missingSections: [],
      isEmptyAuthorized: false,
    };
  }

  const warningParts: string[] = [];
  if (validated.missingSections.length > 0) {
    warningParts.push(
      `Partial overview response: server omitted ${validated.missingSections.join(', ')}. Omitted sections are shown empty without inventing records.`
    );
  }
  if (validated.droppedInvalidItems > 0) {
    warningParts.push(
      `Skipped ${validated.droppedInvalidItems} malformed record${validated.droppedInvalidItems === 1 ? '' : 's'} in the overview response.`
    );
  }

  return {
    status:
      validated.payload.accessScope === 'public_aggregate' ? 'public_aggregate' : 'ready',
    overview: validated.payload,
    error: null,
    errorCode: null,
    retryable: false,
    partialWarning: warningParts.length > 0 ? warningParts.join(' ') : null,
    missingSections: validated.missingSections,
    isEmptyAuthorized: validated.isEmptyAuthorized,
  };
}
