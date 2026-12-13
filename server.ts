import 'dotenv/config';
import crypto from 'crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import { pathToFileURL } from 'url';
import {
  handleMcpJsonRpc,
  MCP_PROMPTS,
  MCP_PROTOCOL_VERSION,
  MCP_RESOURCES,
  MCP_SERVER_INFO,
  MCP_TOOLS,
  type McpJsonRpcRequest,
  type McpLabStateStore,
} from './src/mcp/mcpServerCore.ts';
import type { AnnotationTask } from './src/types/annotation.ts';
import { auditPeteyPlantManifest } from './src/store/datasetDb.ts';
import { type AuthRequest, optionalAuth, requireAuth } from './src/middleware/auth.ts';
import {
  classifySqlError,
  getMissingSqlEnvVars,
  hasSqlEnvConfig,
  logDatabaseRouteError,
} from './src/db/index.ts';
import {
  applyPersistedReviewIntent,
  approvePersistedTaskReview,
  createAgentMemoryRecord,
  createDatasetReleaseSnapshot,
  createExperimentRecord,
  createMlExperimentRecord,
  createPlantInstanceRecord,
  createTelemetryRecord,
  freezeVerifiedRelease,
  getAuthorizedPlatformOverviewData,
  getFrozenReleaseById,
  getPeteyPlantMeasuredExportReadiness,
  getPublicPlatformOverviewCounts,
  listFrozenReleases,
  listPersistedTasks,
  listPersistedTasksPaginated,
  mapReleaseRowToView,
  updateSourceRightsStatus,
  upsertPersistedTask,
  upsertUserProfile,
  type AuthorizedPlatformOverviewData,
} from './src/db/repository.ts';
import {
  assertSpecimenAccess,
  createNutritionCheckupAndDecision,
  createNutritionFollowupRecord,
  createNutritionInterventionRecord,
  exportActorNutritionReviewCases,
  listSpecimenNutritionCases,
  replayPersistedNutritionCheckup,
} from './src/db/nutritionRepository.ts';
import {
  buildDatabaseUnavailableErrorPayload,
  buildPublicOverviewAggregateResponse,
  type PlatformOverviewCounts,
} from './src/lib/platformOverview.ts';
import {
  buildPeteyPlantExportReadinessSummary,
  buildPeteyPlantMeasuredExport,
  buildPeteyPlantN8nContract,
  type PeteyPlantExportReadinessPayload,
} from './src/lib/peteyPlantMeasuredExport.ts';
import {
  getNutritionRiskLabSummary,
  recordTrustedWorkerRunReport,
  registerNutritionRiskRun,
} from './src/db/nutritionRiskRepository.ts';
import {
  validateReviewIntent,
  type DatasetBucket,
  type ReviewBlockerBucket,
  type ReviewIntent,
} from './src/engine/labelingWorkflow.ts';
import { verifyDevelopmentBundleExcludesTest } from './src/engine/releaseVerification.ts';
import {
  decodeImageDataUrl,
  getConfiguredPrivateStorageDir,
  putOriginalPhotoBytes,
  sha256Hex,
} from './src/lib/privateObjectStore.ts';
import {
  DecisionsServiceError,
  runBotanySymptomDecisionTriage,
  runDatasetTaskDecisionTriage,
} from './src/lib/decisionsService.ts';

const DECISION_RATE_WINDOW_MS = 60_000;
const DECISION_RATE_MAX_REQUESTS = 40;

function createDecisionsRateLimiter() {
  const hitsByClient = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const forwarded = req.header('x-forwarded-for')?.split(',')[0]?.trim();
    const clientKey = forwarded || req.ip || 'local';
    const now = Date.now();
    const cutoff = now - DECISION_RATE_WINDOW_MS;
    const prev = (hitsByClient.get(clientKey) ?? []).filter((ts) => ts > cutoff);

    if (prev.length >= DECISION_RATE_MAX_REQUESTS) {
      res.status(429).json({
        ok: false,
        code: 'RATE_LIMITED',
        error: 'Too many calibrated decision requests in the last minute. Wait briefly and retry.',
      });
      return;
    }

    prev.push(now);
    hitsByClient.set(clientKey, prev);

    // Opportunistically prune stale entries to keep memory bounded
    if (hitsByClient.size > 500) {
      for (const [key, timestamps] of hitsByClient.entries()) {
        if (timestamps.length === 0 || timestamps[timestamps.length - 1] <= cutoff) {
          hitsByClient.delete(key);
        }
      }
    }

    next();
  };
}

export interface PlatformOverviewDataProvider {
  getPublicCounts: () => Promise<PlatformOverviewCounts>;
  getAuthorizedOverview: (actor: {
    uid: string;
    email?: string;
  }) => Promise<AuthorizedPlatformOverviewData>;
}

export interface CreateAppOptions {
  authMiddleware?: (req: AuthRequest, res: Response, next: NextFunction) => void | Promise<void>;
  optionalAuthMiddleware?: (
    req: AuthRequest,
    res: Response,
    next: NextFunction
  ) => void | Promise<void>;
  privateStorageDirOverride?: string;
  workerReportTokenOverride?: string | null;
  workerUrlOverride?: string | null;
  sqlEnvOverride?: NodeJS.ProcessEnv;
  platformOverviewProvider?: PlatformOverviewDataProvider;
  assertSpecimenAccessOverride?: typeof assertSpecimenAccess;
  peteyPlantExportReadinessProvider?: () => Promise<PeteyPlantExportReadinessPayload>;
}

const PORT = Number(process.env.PORT) || 3000;

function timingSafeBearerMatch(expected: string, provided: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function mcpAuthGuard(req: Request, res: Response, next: NextFunction): void {
  const requiredToken = process.env.MCP_API_TOKEN?.trim();
  if (!requiredToken) {
    next();
    return;
  }
  const authHeader = req.header('authorization') ?? '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !timingSafeBearerMatch(requiredToken, match[1].trim())) {
    res.status(401).json({
      jsonrpc: '2.0',
      id: null,
      error: {
        code: -32001,
        message: 'Unauthorized: valid Authorization: Bearer <MCP_API_TOKEN> header required.',
      },
    });
    return;
  }
  next();
}

export function createApp(options: CreateAppOptions = {}) {
  const auth = options.authMiddleware ?? requireAuth;
  const optAuth = options.optionalAuthMiddleware ?? optionalAuth;
  const sqlEnv = options.sqlEnvOverride ?? process.env;
  const isSqlConfigured = () => hasSqlEnvConfig(sqlEnv);
  const overviewProvider: PlatformOverviewDataProvider = options.platformOverviewProvider ?? {
    getPublicCounts: getPublicPlatformOverviewCounts,
    getAuthorizedOverview: getAuthorizedPlatformOverviewData,
  };
  const checkSpecimenAccess = options.assertSpecimenAccessOverride ?? assertSpecimenAccess;
  const peteyPlantReadinessProvider =
    options.peteyPlantExportReadinessProvider ?? getPeteyPlantMeasuredExportReadiness;

  const sendMissingSqlConfig = (res: Response, route: string): void => {
    const missingEnv = getMissingSqlEnvVars(sqlEnv);
    logDatabaseRouteError(route, {
      category: 'missing_sql_config',
      code: 'DATABASE_NOT_CONFIGURED',
      missingEnv,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(503).json(buildDatabaseUnavailableErrorPayload('DATABASE_NOT_CONFIGURED'));
  };

  const handleDatabaseRouteError = (
    res: Response,
    route: string,
    err: unknown,
    fallbackMessage: string
  ): void => {
    const classified = classifySqlError(err);
    logDatabaseRouteError(route, {
      category: classified.category,
      code: classified.code,
    });
    res.setHeader('Cache-Control', 'no-store');
    if (classified.isUnavailable) {
      res.status(503).json(buildDatabaseUnavailableErrorPayload('DATABASE_UNAVAILABLE'));
      return;
    }
    res.status(500).json({
      ok: false,
      durable: false,
      status: 'error',
      code: 'SERVER_ERROR',
      retryable: false,
      error: fallbackMessage,
    });
  };

  const app = express();
  app.disable('x-powered-by');
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  app.use(express.json({ limit: '16mb' }));
  const decisionsRateLimiter = createDecisionsRateLimiter();

  // Working cache hydrated lazily from PostgreSQL on first API/MCP read
  const labStore: McpLabStateStore = {
    tasks: [],
    updatedAt: new Date().toISOString(),
    fixtureSeedCounter: 1,
  };
  let dbHydrated = false;

  async function ensureHydratedFromDb(): Promise<void> {
    if (dbHydrated || !isSqlConfigured()) return;
    dbHydrated = true;
    try {
      const persisted = await listPersistedTasks(1000);
      if (persisted.length > 0 && labStore.tasks.length === 0) {
        labStore.tasks = persisted;
        labStore.updatedAt = new Date().toISOString();
      }
    } catch (err) {
      const classified = classifySqlError(err);
      logDatabaseRouteError('lazy_task_hydration', {
        category: classified.category,
        code: classified.code,
      });
    }
  }

  function syncTaskIntoCache(task: AnnotationTask): void {
    const idx = labStore.tasks.findIndex((t) => t.sampleId === task.sampleId);
    if (idx >= 0) {
      labStore.tasks[idx] = task;
    } else {
      labStore.tasks.unshift(task);
    }
    labStore.updatedAt = new Date().toISOString();
  }

  // --- Auth Profile Sync ---
  app.post('/api/auth/sync', auth, async (req: AuthRequest, res: Response) => {
    try {
      if (!isSqlConfigured()) {
        sendMissingSqlConfig(res, '/api/auth/sync');
        return;
      }
      const uid = req.user!.uid;
      const email = req.user!.email || 'researcher@peteycare.lab';
      const displayName = req.user!.name || email.split('@')[0];
      const profile = await upsertUserProfile(uid, email, displayName);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, user: profile });
    } catch (err) {
      handleDatabaseRouteError(
        res,
        '/api/auth/sync',
        err,
        'Could not sync authenticated researcher profile.'
      );
    }
  });

  // --- Authoritative Task Queue, Import, Review Intent & Adjudication API ---
  app.get('/api/tasks', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!isSqlConfigured()) {
        sendMissingSqlConfig(res, '/api/tasks');
        return;
      }
      const bucket = String(req.query.bucket ?? 'all') as DatasetBucket;
      const blocker = String(req.query.blocker ?? 'all') as ReviewBlockerBucket | 'all';
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const speciesId = typeof req.query.speciesId === 'string' ? req.query.speciesId : 'all';
      const split = typeof req.query.split === 'string' ? req.query.split : 'all';
      const includeSynthetic = req.query.includeSynthetic === 'true';
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      const offset = req.query.offset ? Number(req.query.offset) : 0;

      const page = await listPersistedTasksPaginated({
        bucket,
        blocker,
        search,
        speciesId,
        split,
        includeSynthetic,
        limit: Number.isFinite(limit) ? limit : 50,
        offset: Number.isFinite(offset) ? offset : 0,
      });

      res.json({
        ok: true,
        durable: true,
        storageConfigured: Boolean(getConfiguredPrivateStorageDir(options.privateStorageDirOverride)),
        ...page,
      });
    } catch (err) {
      handleDatabaseRouteError(
        res,
        '/api/tasks',
        err,
        'Could not query persisted annotation tasks.'
      );
    }
  });

  app.post('/api/tasks/import', auth, async (req: AuthRequest, res: Response) => {
    try {
      if (!hasSqlEnvConfig()) {
        res.status(503).json({
          ok: false,
          durable: false,
          error: 'PostgreSQL persistence is not configured; cannot import durable tasks.',
        });
        return;
      }
      const uid = req.user!.uid;
      await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);

      const incoming = req.body?.tasks;
      if (!Array.isArray(incoming) || incoming.length === 0) {
        res.status(400).json({ ok: false, error: 'Expected non-empty { tasks: AnnotationTask[] }.' });
        return;
      }

      const storageDir = getConfiguredPrivateStorageDir(options.privateStorageDirOverride);
      const bounded = (incoming as AnnotationTask[]).slice(0, 200);
      const savedTasks: AnnotationTask[] = [];
      let rejectedSynthetic = 0;

      for (const rawTask of bounded) {
        if (rawTask.source === 'fixture-batch' || rawTask.dataOrigin === 'synthetic') {
          rejectedSynthetic++;
          continue;
        }
        const taskCopy: AnnotationTask = {
          ...rawTask,
          dataOrigin: rawTask.dataOrigin ?? 'observed',
          humanReviewed: false, // Never trust browser-supplied evaluation approval on import
          revisionCount: Number.isInteger(rawTask.revisionCount) ? rawTask.revisionCount : 0,
        };

        if (storageDir && typeof rawTask.imageDataUrl === 'string' && rawTask.imageDataUrl.startsWith('data:image/')) {
          const decoded = decodeImageDataUrl(rawTask.imageDataUrl);
          if (decoded) {
            const stored = await putOriginalPhotoBytes(
              taskCopy.sampleId,
              decoded.buffer,
              decoded.ext,
              storageDir
            );
            taskCopy.storageObjectKey = stored.objectKey;
            taskCopy.storageObjectVersion = stored.objectVersion;
            taskCopy.assetSha256 = stored.sha256;
          }
        }

        const persisted = await upsertPersistedTask(taskCopy, {
          type: 'human',
          id: uid,
          action: 'imported',
          diffSummary: `Imported specimen ${taskCopy.sampleId}`,
        });
        savedTasks.push(persisted);
        syncTaskIntoCache(persisted);
      }

      res.status(201).json({
        ok: true,
        durable: true,
        importedCount: savedTasks.length,
        rejectedSynthetic,
        storageConfigured: Boolean(storageDir),
        tasks: savedTasks,
      });
    } catch (err) {
      console.error('Task import error:', err);
      res.status(500).json({ ok: false, error: 'Could not import tasks into PostgreSQL.' });
    }
  });

  app.post('/api/tasks/:sampleId/intent', auth, async (req: AuthRequest, res: Response) => {
    try {
      if (!hasSqlEnvConfig()) {
        res.status(503).json({
          ok: false,
          durable: false,
          code: 'DB_UNCONFIGURED',
          error: 'Durable server storage is unavailable; local draft preserved.',
        });
        return;
      }

      const sampleId = String(req.params.sampleId ?? '').trim().slice(0, 120);
      if (!sampleId) {
        res.status(400).json({ ok: false, code: 'INVALID_SAMPLE_ID', error: 'sampleId is required.' });
        return;
      }

      const validation = validateReviewIntent(req.body);
      if (!validation.valid) {
        res.status(400).json({
          ok: false,
          code: validation.code ?? 'INVALID_INTENT',
          error: validation.error ?? 'Invalid review intent.',
        });
        return;
      }

      const uid = req.user!.uid;
      await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);

      const result = await applyPersistedReviewIntent(sampleId, req.body as ReviewIntent, uid);
      if (!result.ok) {
        res.status(result.statusCode).json({
          ok: false,
          durable: false,
          code: result.code,
          error: result.error,
          ...(result.actualRevision !== undefined ? { actualRevision: result.actualRevision } : {}),
        });
        return;
      }

      syncTaskIntoCache(result.task);
      res.json({
        ok: true,
        durable: true,
        task: result.task,
        revisionCount: result.task.revisionCount,
      });
    } catch (err) {
      console.error('Task review intent error:', err);
      res.status(500).json({ ok: false, durable: false, error: 'Failed to save review intent.' });
    }
  });

  app.post('/api/tasks/:sampleId/approve-review', auth, async (req: AuthRequest, res: Response) => {
    try {
      if (!hasSqlEnvConfig()) {
        res.status(503).json({ ok: false, error: 'PostgreSQL persistence is not configured.' });
        return;
      }
      const sampleId = String(req.params.sampleId ?? '').trim().slice(0, 120);
      const expectedRevision = Number(req.body?.expectedRevision);
      if (!sampleId || !Number.isInteger(expectedRevision) || expectedRevision < 0) {
        res.status(400).json({
          ok: false,
          code: 'INVALID_REQUEST',
          error: 'sampleId and non-negative integer expectedRevision are required.',
        });
        return;
      }

      const uid = req.user!.uid;
      await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);

      const body = req.body ?? {};
      const result = await approvePersistedTaskReview(
        sampleId,
        expectedRevision,
        {
          rightsReview:
            body.rightsReview === 'approved' ||
            body.rightsReview === 'rejected' ||
            body.rightsReview === 'unreviewed'
              ? body.rightsReview
              : undefined,
          originalPhoto:
            typeof body.originalPhoto === 'boolean' ? body.originalPhoto : undefined,
          sourceUrl: typeof body.sourceUrl === 'string' ? body.sourceUrl.slice(0, 400) : undefined,
          creator: typeof body.creator === 'string' ? body.creator.slice(0, 160) : undefined,
          license: typeof body.license === 'string' ? body.license.slice(0, 120) : undefined,
          plantInstanceId:
            typeof body.plantInstanceId === 'string'
              ? body.plantInstanceId.slice(0, 120)
              : undefined,
          clusterId: typeof body.clusterId === 'string' ? body.clusterId.slice(0, 120) : undefined,
          householdId:
            typeof body.householdId === 'string' ? body.householdId.slice(0, 120) : undefined,
          split:
            body.split === 'train' ||
            body.split === 'val' ||
            body.split === 'test' ||
            body.split === 'unassigned'
              ? body.split
              : undefined,
        },
        uid
      );

      if (!result.ok) {
        res.status(result.statusCode).json({
          ok: false,
          code: result.code,
          error: result.error,
          ...(result.actualRevision !== undefined ? { actualRevision: result.actualRevision } : {}),
        });
        return;
      }

      syncTaskIntoCache(result.task);
      res.json({ ok: true, durable: true, task: result.task });
    } catch (err) {
      console.error('Approve review error:', err);
      res.status(500).json({ ok: false, error: 'Could not approve task for evaluation.' });
    }
  });

  // --- Immutable Verified Dataset Releases API ---
  app.get('/api/releases', auth, async (_req: AuthRequest, res: Response) => {
    try {
      if (!hasSqlEnvConfig()) {
        res.status(503).json({ ok: false, error: 'PostgreSQL persistence is not configured.' });
        return;
      }
      const releases = await listFrozenReleases(30);
      res.json({
        ok: true,
        storageConfigured: Boolean(getConfiguredPrivateStorageDir(options.privateStorageDirOverride)),
        releases,
      });
    } catch (err) {
      console.error('List releases error:', err);
      res.status(500).json({ ok: false, error: 'Could not list dataset releases.' });
    }
  });

  app.post('/api/releases/freeze', auth, async (req: AuthRequest, res: Response) => {
    try {
      if (!hasSqlEnvConfig()) {
        res.status(503).json({ ok: false, error: 'PostgreSQL persistence is not configured.' });
        return;
      }
      const uid = req.user!.uid;
      await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);

      const releaseTag =
        typeof req.body?.releaseTag === 'string' ? req.body.releaseTag.trim().slice(0, 80) : undefined;
      const idempotencyKey =
        typeof req.body?.idempotencyKey === 'string'
          ? req.body.idempotencyKey.trim().slice(0, 120)
          : undefined;
      const sampleIdFilter = Array.isArray(req.body?.sampleIdFilter)
        ? (req.body.sampleIdFilter as unknown[]).map((s) => String(s)).slice(0, 2000)
        : undefined;

      const { releaseView, auditReport } = await freezeVerifiedRelease({
        releaseTag,
        idempotencyKey,
        approvedByUid: uid,
        storageDirOverride: options.privateStorageDirOverride,
        sampleIdFilter,
      });

      if (releaseView.status !== 'verified') {
        res.status(409).json({
          ok: false,
          release: releaseView,
          audit: {
            inspectedCount: auditReport.inspectedCount,
            eligibleCount: auditReport.eligibleCount,
            blockedCount: auditReport.blockedCount,
            syntheticExcludedCount: auditReport.syntheticExcludedCount,
            splitCounts: auditReport.splitCounts,
            blockers: auditReport.blockers,
          },
        });
        return;
      }

      res.status(201).json({
        ok: true,
        release: releaseView,
        audit: {
          inspectedCount: auditReport.inspectedCount,
          eligibleCount: auditReport.eligibleCount,
          blockedCount: auditReport.blockedCount,
          syntheticExcludedCount: auditReport.syntheticExcludedCount,
          plantCount: auditReport.plantCount,
          splitCounts: auditReport.splitCounts,
          blockers: auditReport.blockers,
        },
      });
    } catch (err) {
      console.error('Freeze verified release error:', err);
      res.status(500).json({ ok: false, error: 'Could not freeze verified dataset release.' });
    }
  });

  app.get('/api/releases/:releaseId', auth, async (req: AuthRequest, res: Response) => {
    try {
      if (!hasSqlEnvConfig()) {
        res.status(503).json({ ok: false, durable: false, error: 'PostgreSQL persistence is not configured.' });
        return;
      }
      const releaseId = String(req.params.releaseId ?? '').trim().slice(0, 120);
      if (!releaseId) {
        res.status(400).json({ ok: false, error: 'releaseId is required.' });
        return;
      }
      const row = await getFrozenReleaseById(releaseId);
      if (!row) {
        res.status(404).json({ ok: false, error: `Dataset release "${releaseId}" not found.` });
        return;
      }
      res.json({
        ok: true,
        release: mapReleaseRowToView(row),
        auditReport: row.auditReportJson ?? null,
        pinnedRevisions: row.pinnedRevisionsJson ?? null,
        assetDigests: row.assetDigestsJson ?? null,
      });
    } catch (err) {
      console.error('Get release by ID error:', err);
      res.status(500).json({ ok: false, error: 'Could not read dataset release.' });
    }
  });

  app.get('/api/releases/:releaseId/download', auth, async (req: AuthRequest, res: Response) => {
    try {
      if (!hasSqlEnvConfig()) {
        res.status(503).json({ ok: false, durable: false, error: 'PostgreSQL persistence is not configured.' });
        return;
      }
      const releaseId = String(req.params.releaseId ?? '').trim().slice(0, 120);
      const bundle = String(req.query.bundle ?? 'canonical').trim();
      if (!['canonical', 'development', 'locked-test', 'audit'].includes(bundle)) {
        res.status(400).json({
          ok: false,
          error: 'bundle must be one of: canonical, development, locked-test, audit.',
        });
        return;
      }

      const row = await getFrozenReleaseById(releaseId);
      if (!row) {
        res.status(404).json({ ok: false, error: `Dataset release "${releaseId}" not found.` });
        return;
      }
      if (
        row.releaseState !== 'verified' ||
        !row.manifestSha256 ||
        !row.auditSha256 ||
        row.canonicalManifestJsonl === null
      ) {
        res.status(409).json({
          ok: false,
          error: 'Release is not verified. Only frozen verified releases can be downloaded.',
        });
        return;
      }

      // Verify stored immutable manifest digest before serving
      const computedCanonicalSha = sha256Hex(row.canonicalManifestJsonl);
      if (computedCanonicalSha !== row.manifestSha256) {
        res.status(500).json({
          ok: false,
          error: 'Stored release digest mismatch; download aborted to protect release integrity.',
        });
        return;
      }

      const safeTag = row.releaseTag.replace(/[^a-zA-Z0-9._-]/g, '_');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Release-Id', row.id);
      res.setHeader('X-Manifest-Sha256', row.manifestSha256);
      res.setHeader('X-Audit-Sha256', row.auditSha256);

      if (bundle === 'audit') {
        const body = JSON.stringify(
          {
            releaseId: row.id,
            releaseTag: row.releaseTag,
            taxonomyVersion: row.taxonomyVersion,
            manifestSha256: row.manifestSha256,
            auditSha256: row.auditSha256,
            auditReport: row.auditReportJson,
            pinnedRevisions: row.pinnedRevisionsJson,
            assetDigests: row.assetDigestsJson,
          },
          null,
          2
        );
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${safeTag}-audit.json"`);
        res.send(body);
        return;
      }

      if (bundle === 'development') {
        const devPayload = row.devManifestJsonl ?? '';
        const devCheck = verifyDevelopmentBundleExcludesTest(devPayload);
        if (!devCheck.ok) {
          res.status(500).json({
            ok: false,
            error: `Development bundle leaked test rows: ${devCheck.leakedTestIds.join(', ')}`,
          });
          return;
        }
        res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${safeTag}-development.jsonl"`);
        res.setHeader('X-Bundle-Sha256', sha256Hex(devPayload));
        res.send(devPayload);
        return;
      }

      if (bundle === 'locked-test') {
        const testPayload = row.lockedTestManifestJsonl ?? '';
        res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${safeTag}-evaluation_test.jsonl"`
        );
        res.setHeader('X-Bundle-Sha256', sha256Hex(testPayload));
        res.send(testPayload);
        return;
      }

      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeTag}-manifest.jsonl"`);
      res.setHeader('X-Bundle-Sha256', row.manifestSha256);
      res.send(row.canonicalManifestJsonl);
    } catch (err) {
      console.error('Download release error:', err);
      res.status(500).json({ ok: false, error: 'Could not download frozen dataset release.' });
    }
  });

  // --- Research Platform Transactional API (PostgreSQL-backed) ---
  app.get('/api/platform/overview', optAuth, async (req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!isSqlConfigured()) {
        sendMissingSqlConfig(res, '/api/platform/overview');
        return;
      }

      const storageConfigured = Boolean(
        getConfiguredPrivateStorageDir(options.privateStorageDirOverride)
      );
      const workerConfigured = Boolean(
        (options.workerUrlOverride !== undefined
          ? options.workerUrlOverride
          : process.env.PETEY_TRAINING_WORKER_URL ?? ''
        )?.trim()
      );

      // Unauthenticated callers receive ONLY a deliberately allowlisted public
      // status/aggregate payload — never private identifiers, notes, images,
      // memory, telemetry, plant instances, quality findings, or media records.
      if (!req.user) {
        const counts = await overviewProvider.getPublicCounts();
        res.json(
          buildPublicOverviewAggregateResponse({
            counts,
            storageConfigured,
            workerConfigured,
          })
        );
        return;
      }

      const data = await overviewProvider.getAuthorizedOverview({
        uid: req.user.uid,
        email: req.user.email,
      });

      res.json({
        ok: true,
        durable: true,
        accessScope: 'authorized' as const,
        requiresAuthForRecords: false,
        counts: data.counts,
        taxa: data.taxa,
        sources: data.sources,
        experiments: data.experiments,
        telemetry: data.telemetry,
        releases: data.releases,
        mlRuns: data.mlRuns,
        memory: data.memory,
        plants: data.plants,
        revisions: data.revisions,
        taskCount: labStore.tasks.length,
        storageConfigured,
        workerConfigured,
      });
    } catch (err) {
      handleDatabaseRouteError(
        res,
        '/api/platform/overview',
        err,
        'Could not load research platform overview.'
      );
    }
  });

  app.post('/api/platform/plants', auth, async (req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!isSqlConfigured()) {
        sendMissingSqlConfig(res, '/api/platform/plants');
        return;
      }
      const uid = req.user!.uid;
      await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);
      const body = req.body ?? {};
      const instanceCode = String(body.instanceCode ?? '').trim().slice(0, 64);
      const speciesId = String(body.speciesId ?? 'monstera').trim().slice(0, 64);
      if (!instanceCode) {
        res.status(400).json({ error: 'instanceCode is required (e.g. PLT-MON-001).' });
        return;
      }
      const potVolumeL =
        body.potVolumeL !== undefined && body.potVolumeL !== '' ? Number(body.potVolumeL) : null;
      const potHeightCm =
        body.potHeightCm !== undefined && body.potHeightCm !== '' ? Number(body.potHeightCm) : null;
      const record = await createPlantInstanceRecord({
        instanceCode,
        speciesId,
        ownerUid: uid,
        domain: body.domain === 'outdoor' || body.domain === 'unknown' ? body.domain : 'indoor',
        potVolumeL: potVolumeL !== null && !Number.isNaN(potVolumeL) ? potVolumeL : null,
        potHeightCm: potHeightCm !== null && !Number.isNaN(potHeightCm) ? potHeightCm : null,
        hasDrainageHole: body.hasDrainageHole !== false,
        substrateMix: String(body.substrateMix ?? 'chunky-aroid').slice(0, 64),
        carbonMaterial: String(body.carbonMaterial ?? 'none').slice(0, 64),
        hasBottomStoneLayer: Boolean(body.hasBottomStoneLayer),
        notes: String(body.notes ?? '').slice(0, 500),
      });
      res.status(201).json({ ok: true, plant: record });
    } catch (err) {
      handleDatabaseRouteError(
        res,
        '/api/platform/plants',
        err,
        'Could not register physical plant instance.'
      );
    }
  });

  app.post('/api/platform/experiments', auth, async (req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!isSqlConfigured()) {
        sendMissingSqlConfig(res, '/api/platform/experiments');
        return;
      }
      const uid = req.user!.uid;
      const body = req.body ?? {};
      const code = String(body.code ?? '').trim().slice(0, 40);
      const title = String(body.title ?? '').trim().slice(0, 180);
      const hypothesis = String(body.hypothesis ?? '').trim().slice(0, 800);
      if (!code || !title || !hypothesis) {
        res.status(400).json({ error: 'code, title, and hypothesis are required.' });
        return;
      }
      const plantInstanceId = body.plantInstanceId
        ? String(body.plantInstanceId).trim().slice(0, 80)
        : null;
      if (plantInstanceId) {
        const access = await checkSpecimenAccess(plantInstanceId, uid, 'write');
        if (!access.ok) {
          res.status(access.status).json({ ok: false, code: access.code, error: access.error });
          return;
        }
      }
      await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);
      const record = await createExperimentRecord({
        code,
        protocolType: String(body.protocolType ?? 'watering_trial').slice(0, 48),
        title,
        hypothesis,
        controlsDescription: String(body.controlsDescription ?? '').slice(0, 600),
        plantInstanceId,
        uncertaintyNote: String(body.uncertaintyNote ?? '').slice(0, 400),
        limitations: String(body.limitations ?? '').slice(0, 400),
        createdByUid: uid,
      });
      res.status(201).json({ ok: true, experiment: record });
    } catch (err) {
      handleDatabaseRouteError(
        res,
        '/api/platform/experiments',
        err,
        'Could not create experiment protocol.'
      );
    }
  });

  app.post('/api/platform/telemetry', auth, async (req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!isSqlConfigured()) {
        sendMissingSqlConfig(res, '/api/platform/telemetry');
        return;
      }
      const uid = req.user!.uid;
      const body = req.body ?? {};
      const plantInstanceId = String(body.plantInstanceId ?? '').trim().slice(0, 80);
      if (!plantInstanceId) {
        res.status(400).json({ error: 'plantInstanceId is required.' });
        return;
      }
      const access = await checkSpecimenAccess(plantInstanceId, uid, 'write');
      if (!access.ok) {
        res.status(access.status).json({ ok: false, code: access.code, error: access.error });
        return;
      }
      await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);
      const toNum = (v: unknown): number | null => {
        if (v === '' || v === null || v === undefined) return null;
        const n = Number(v);
        return Number.isNaN(n) ? null : n;
      };
      const record = await createTelemetryRecord({
        plantInstanceId,
        experimentId: body.experimentId ? String(body.experimentId).slice(0, 80) : null,
        deviceModel: String(body.deviceModel ?? 'capacitive_probe_v1').slice(0, 80),
        calibrationStatus:
          body.calibrationStatus === 'substrate_calibrated' ||
          body.calibrationStatus === 'gravimetric_reference'
            ? body.calibrationStatus
            : 'uncalibrated',
        rawMoistureIndexPct: toNum(body.rawMoistureIndexPct),
        calibratedVwcPct: toNum(body.calibratedVwcPct),
        potMassBeforeG: toNum(body.potMassBeforeG),
        potMassAfterG: toNum(body.potMassAfterG),
        waterAppliedMl: toNum(body.waterAppliedMl),
        runoffMl: toNum(body.runoffMl),
        tempC: toNum(body.tempC),
        humidityPct: toNum(body.humidityPct),
        lightPpfd: toNum(body.lightPpfd),
        notes: String(body.notes ?? '').slice(0, 500),
        recordedByUid: uid,
      });
      res.status(201).json({ ok: true, telemetry: record });
    } catch (err) {
      handleDatabaseRouteError(
        res,
        '/api/platform/telemetry',
        err,
        'Could not log telemetry observation.'
      );
    }
  });

  app.post('/api/platform/ml-experiments', auth, async (req: AuthRequest, res: Response) => {
    try {
      if (!hasSqlEnvConfig()) {
        res.status(503).json({ ok: false, durable: false, error: 'PostgreSQL persistence is not configured on this server.' });
        return;
      }
      const uid = req.user!.uid;
      await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);
      const body = req.body ?? {};
      const runName = String(body.runName ?? '').trim().slice(0, 120);
      if (!runName) {
        res.status(400).json({ error: 'runName is required.' });
        return;
      }

      const datasetReleaseId = body.datasetReleaseId
        ? String(body.datasetReleaseId).trim().slice(0, 80)
        : null;

      // Always verify against immutable dataset_releases row in Postgres (never labStore or caller flags)
      if (!datasetReleaseId) {
        res.status(400).json({
          error: 'A verified datasetReleaseId is required to register a training run.',
        });
        return;
      }

      const releaseRow = await getFrozenReleaseById(datasetReleaseId);
      if (!releaseRow || releaseRow.releaseState !== 'verified' || !releaseRow.manifestSha256) {
        res.status(409).json({
          error:
            'Training run blocked: datasetReleaseId must reference a frozen, verified dataset release.',
        });
        return;
      }

      const record = await createMlExperimentRecord({
        runName,
        taskType: String(body.taskType ?? 'species_classification').slice(0, 64),
        backbone: String(body.backbone ?? 'BioCLIP').slice(0, 64),
        datasetReleaseId: releaseRow.id,
        hyperparamsJson:
          body.hyperparams && typeof body.hyperparams === 'object'
            ? (body.hyperparams as Record<string, unknown>)
            : { epochs: 20, batchSize: 32, seed: 42 },
        modelCardJson: {
          intendedUse: 'PeteyCare independent evaluation & downstream PeteyPlant export candidate',
          verifiedReleaseId: releaseRow.id,
          verifiedReleaseTag: releaseRow.releaseTag,
          manifestSha256: releaseRow.manifestSha256,
          developmentBundleOnly: true,
        },
        createdByUid: uid,
      });
      res.status(201).json({ ok: true, run: record });
    } catch (err) {
      console.error('Create ML experiment error:', err);
      res.status(500).json({ error: 'Could not register ML experiment.' });
    }
  });

  // --- Nutrition Risk Research Workbench & Trusted-Worker Reporting API ---
  const workerReportAuthGuard = (req: Request, res: Response, next: NextFunction): void => {
    const configuredToken =
      options.workerReportTokenOverride !== undefined
        ? options.workerReportTokenOverride?.trim()
        : process.env.PETEY_WORKER_REPORT_TOKEN?.trim();
    if (!configuredToken) {
      res.status(503).json({
        ok: false,
        code: 'WORKER_REPORT_AUTH_NOT_CONFIGURED',
        error:
          'Trusted worker reporting is disabled until PETEY_WORKER_REPORT_TOKEN is configured on the server.',
      });
      return;
    }
    const authHeader = req.header('authorization') ?? '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match || !timingSafeBearerMatch(configuredToken, match[1].trim())) {
      res.status(401).json({
        ok: false,
        code: 'TRUSTED_WORKER_REQUIRED',
        error:
          'Unauthorized: only trusted ML workers presenting Authorization: Bearer <PETEY_WORKER_REPORT_TOKEN> may report run status or metrics.',
      });
      return;
    }
    next();
  };

  app.get('/api/ml/nutrition-risk/summary', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!isSqlConfigured()) {
        sendMissingSqlConfig(res, '/api/ml/nutrition-risk/summary');
        return;
      }
      const workerReportTokenConfigured =
        options.workerReportTokenOverride !== undefined
          ? Boolean(options.workerReportTokenOverride?.trim())
          : Boolean(process.env.PETEY_WORKER_REPORT_TOKEN?.trim());
      const summary = await getNutritionRiskLabSummary({
        workerUrlOverride: options.workerUrlOverride,
        workerReportTokenConfigured,
      });
      res.json({ ok: true, durable: true, summary });
    } catch (err) {
      handleDatabaseRouteError(
        res,
        '/api/ml/nutrition-risk/summary',
        err,
        'Could not compute Nutrition Risk Research summary.'
      );
    }
  });

  // --- PeteyPlant & n8n Measured Intake Export + Orchestration Contract (Read-Only, Fail-Closed) ---
  app.get('/api/peteyplant/n8n-contract', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(buildPeteyPlantN8nContract());
  });

  app.get('/api/peteyplant/export-readiness', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!isSqlConfigured()) {
        const missingEnv = getMissingSqlEnvVars(sqlEnv);
        logDatabaseRouteError('/api/peteyplant/export-readiness', {
          category: 'missing_sql_config',
          code: 'DATABASE_NOT_CONFIGURED',
          missingEnv,
        });
        const emptyBundle = buildPeteyPlantMeasuredExport([], []);
        const emptyReadiness = buildPeteyPlantExportReadinessSummary(emptyBundle, false);
        res.status(503).json({
          ...buildDatabaseUnavailableErrorPayload('DATABASE_NOT_CONFIGURED'),
          readiness_status: emptyReadiness.readiness_status,
          release_status: emptyReadiness.release_status,
          ready_for_training: false,
          csv_column_count: emptyReadiness.csv_column_count,
          csv_columns: emptyReadiness.csv_columns,
          eligible_row_count: 0,
          rejected_row_count: 0,
          total_independent_households: 0,
          min_households_per_partition: emptyReadiness.min_households_per_partition,
          min_total_households: emptyReadiness.min_total_households,
          total_household_shortfall: emptyReadiness.total_household_shortfall,
          partitions: emptyReadiness.partitions,
          snapshot: emptyReadiness.snapshot,
          blockers: [
            'PostgreSQL persistence is not configured on this server (DATABASE_NOT_CONFIGURED).',
            ...emptyReadiness.blockers,
          ],
          evidence_separation_note: emptyReadiness.evidence_separation_note,
        });
        return;
      }

      const readiness = await peteyPlantReadinessProvider();
      res.json(readiness);
    } catch (err) {
      handleDatabaseRouteError(
        res,
        '/api/peteyplant/export-readiness',
        err,
        'Could not evaluate PeteyPlant measured export readiness.'
      );
    }
  });

  app.post('/api/ml/nutrition-risk/runs', auth, async (req: AuthRequest, res: Response) => {
    try {
      if (!hasSqlEnvConfig()) {
        res.status(503).json({
          ok: false,
          durable: false,
          error: 'PostgreSQL persistence is not configured on this server.',
        });
        return;
      }
      const uid = req.user!.uid;
      await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = await registerNutritionRiskRun({
        runName: String(body.runName ?? `Nutrition Risk MLP · ${new Date().toISOString().slice(0, 10)}`),
        backbone: String(body.backbone ?? 'TabularMLP_32_16'),
        datasetReleaseId:
          typeof body.datasetReleaseId === 'string' && body.datasetReleaseId.trim()
            ? body.datasetReleaseId.trim()
            : null,
        createdByUid: uid,
        workerUrlOverride: options.workerUrlOverride,
      });
      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.error });
        return;
      }
      res.status(201).json({ ok: true, durable: true, run: result.data });
    } catch (err) {
      console.error('Register nutrition risk run error:', err);
      res.status(500).json({ ok: false, error: 'Could not register Nutrition Risk Research run.' });
    }
  });

  app.post('/api/ml/runs/:runId/worker-report', workerReportAuthGuard, async (req: Request, res: Response) => {
    try {
      if (!hasSqlEnvConfig()) {
        res.status(503).json({
          ok: false,
          durable: false,
          error: 'PostgreSQL persistence is not configured on this server.',
        });
        return;
      }
      const runId = String(req.params.runId ?? '').trim();
      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : {};
      const result = await recordTrustedWorkerRunReport(runId, body);
      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.error });
        return;
      }
      res.json({ ok: true, durable: true, run: result.data });
    } catch (err) {
      console.error('Trusted worker run report error:', err);
      res.status(500).json({ ok: false, error: 'Could not persist trusted worker run report.' });
    }
  });

  app.post(
    '/api/platform/releases/audit-snapshot',
    auth,
    async (req: AuthRequest, res: Response) => {
      try {
        if (!hasSqlEnvConfig()) {
          res.status(503).json({ ok: false, durable: false, error: 'PostgreSQL persistence is not configured on this server.' });
          return;
        }
        const uid = req.user!.uid;
        await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);
        const releaseTag = String(
          req.body?.releaseTag ??
            `peteycare-preview-${new Date().toISOString().slice(0, 10)}-${Date.now().toString().slice(-4)}`
        )
          .trim()
          .slice(0, 80);
        const persistedTasks = hasSqlEnvConfig() ? await listPersistedTasks(5000) : labStore.tasks;
        const audit = auditPeteyPlantManifest(persistedTasks);
        const snapshot = await createDatasetReleaseSnapshot({
          releaseTag,
          taxonomyVersion: audit.taxonomyVersion,
          releaseBlocked: audit.releaseBlocked,
          eligibleCount: audit.eligibleCount,
          blockedCount: audit.blockedCount,
          splitCounts: audit.splitCounts,
          blockers: audit.blockers,
          approvedByUid: uid,
        });
        res.status(201).json({ ok: true, release: snapshot, audit });
      } catch (err) {
        console.error('Create release snapshot error:', err);
        res.status(500).json({ error: 'Could not save release audit snapshot.' });
      }
    }
  );

  app.post('/api/platform/memory', auth, async (req: AuthRequest, res: Response) => {
    try {
      if (!hasSqlEnvConfig()) {
        res.status(503).json({ ok: false, durable: false, error: 'PostgreSQL persistence is not configured on this server.' });
        return;
      }
      const uid = req.user!.uid;
      await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);
      const body = req.body ?? {};
      const title = String(body.title ?? '').trim().slice(0, 180);
      const textBody = String(body.body ?? '').trim().slice(0, 1200);
      if (!title || !textBody) {
        res.status(400).json({ error: 'title and body are required.' });
        return;
      }
      const entry = await createAgentMemoryRecord({
        category: String(body.category ?? 'research_question').slice(0, 48),
        title,
        status: String(body.status ?? 'open').slice(0, 32),
        body: textBody,
        evidenceRef: String(body.evidenceRef ?? '').slice(0, 240),
        author: req.user!.email || uid,
      });
      res.status(201).json({ ok: true, entry });
    } catch (err) {
      console.error('Create memory entry error:', err);
      res.status(500).json({ error: 'Could not save research memory entry.' });
    }
  });

  app.patch('/api/platform/sources/:id/rights', auth, async (req: AuthRequest, res: Response) => {
    try {
      if (!hasSqlEnvConfig()) {
        res.status(503).json({ ok: false, durable: false, error: 'PostgreSQL persistence is not configured on this server.' });
        return;
      }
      const sourceId = String(req.params.id ?? '').trim().slice(0, 80);
      const rightsStatus = String(req.body?.rightsStatus ?? '').trim();
      if (!['unreviewed', 'approved', 'restricted', 'rejected'].includes(rightsStatus)) {
        res.status(400).json({ error: 'Invalid rightsStatus.' });
        return;
      }
      const updated = await updateSourceRightsStatus(
        sourceId,
        rightsStatus,
        typeof req.body?.notes === 'string' ? req.body.notes.slice(0, 500) : undefined
      );
      if (!updated) {
        res.status(404).json({ error: 'Source not found.' });
        return;
      }
      res.json({ ok: true, source: updated });
    } catch (err) {
      console.error('Update source rights error:', err);
      res.status(500).json({ error: 'Could not update source rights review.' });
    }
  });

  // --- Root-Zone Nutrition Checkup API (Authenticated, Append-Only, Specimen-Scoped) ---
  app.get('/api/nutrition/specimens/:plantInstanceId/cases', auth, async (req: AuthRequest, res: Response) => {
    try {
      if (!hasSqlEnvConfig()) {
        res.status(503).json({
          ok: false,
          durable: false,
          error: 'PostgreSQL persistence is not configured on this server.',
        });
        return;
      }
      const uid = req.user!.uid;
      await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);
      const result = await listSpecimenNutritionCases({
        plantInstanceId: String(req.params.plantInstanceId ?? '').trim(),
        actorUid: uid,
      });
      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.error });
        return;
      }
      res.json({ ok: true, durable: true, ...result.data });
    } catch (err) {
      console.error('List nutrition cases error:', err);
      res.status(500).json({ ok: false, error: 'Could not load nutrition checkup cases.' });
    }
  });

  app.post('/api/nutrition/checkups', auth, async (req: AuthRequest, res: Response) => {
    try {
      if (!hasSqlEnvConfig()) {
        res.status(503).json({
          ok: false,
          durable: false,
          error: 'PostgreSQL persistence is not configured; checkup was not saved.',
        });
        return;
      }
      const uid = req.user!.uid;
      await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);
      const plantInstanceId = String(req.body?.plantInstanceId ?? '').trim();
      if (!plantInstanceId) {
        res.status(400).json({ ok: false, code: 'MISSING_SPECIMEN', error: 'plantInstanceId is required.' });
        return;
      }
      const idempotencyKey =
        (typeof req.header('idempotency-key') === 'string' && req.header('idempotency-key')) ||
        (typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined);

      const result = await createNutritionCheckupAndDecision({
        plantInstanceId,
        actorUid: uid,
        snapshotPayload: req.body?.snapshot,
        idempotencyKey,
        evaluatedAtIso: typeof req.body?.evaluatedAtIso === 'string' ? req.body.evaluatedAtIso : undefined,
        policyVersion: typeof req.body?.policyVersion === 'string' ? req.body.policyVersion : undefined,
      });

      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.error });
        return;
      }
      res.status(result.data.deduplicated ? 200 : 201).json({
        ok: true,
        durable: true,
        ...result.data,
      });
    } catch (err) {
      console.error('Create nutrition checkup error:', err);
      res.status(500).json({ ok: false, error: 'Could not persist nutrition checkup.' });
    }
  });

  app.post('/api/nutrition/checkups/:checkupId/replay', auth, async (req: AuthRequest, res: Response) => {
    try {
      if (!hasSqlEnvConfig()) {
        res.status(503).json({
          ok: false,
          durable: false,
          error: 'PostgreSQL persistence is not configured; replay cannot be persisted.',
        });
        return;
      }
      const uid = req.user!.uid;
      await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);
      const result = await replayPersistedNutritionCheckup({
        checkupId: String(req.params.checkupId ?? '').trim(),
        actorUid: uid,
        policyVersion: typeof req.body?.policyVersion === 'string' ? req.body.policyVersion : undefined,
        evaluatedAtIso: typeof req.body?.evaluatedAtIso === 'string' ? req.body.evaluatedAtIso : undefined,
      });
      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.error });
        return;
      }
      res.status(201).json({ ok: true, durable: true, ...result.data });
    } catch (err) {
      console.error('Replay nutrition checkup error:', err);
      res.status(500).json({ ok: false, error: 'Could not replay nutrition checkup.' });
    }
  });

  app.post('/api/nutrition/interventions', auth, async (req: AuthRequest, res: Response) => {
    try {
      if (!hasSqlEnvConfig()) {
        res.status(503).json({
          ok: false,
          durable: false,
          error: 'PostgreSQL persistence is not configured; intervention was not saved.',
        });
        return;
      }
      const uid = req.user!.uid;
      await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);
      const idempotencyKey =
        (typeof req.header('idempotency-key') === 'string' && req.header('idempotency-key')) ||
        (typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined);

      const result = await createNutritionInterventionRecord({
        checkupId: String(req.body?.checkupId ?? '').trim(),
        decisionId: typeof req.body?.decisionId === 'string' ? req.body.decisionId : null,
        actorUid: uid,
        idempotencyKey,
        actionTaken: String(req.body?.actionTaken ?? ''),
        performedAtIso: String(req.body?.performedAtIso ?? ''),
        productLabelRef: typeof req.body?.productLabelRef === 'string' ? req.body.productLabelRef : null,
        concentrateMl: req.body?.concentrateMl,
        mixedVolumeMl: req.body?.mixedVolumeMl,
        appliedSolutionMl: req.body?.appliedSolutionMl,
        runoffMl: req.body?.runoffMl,
        otherChanges: typeof req.body?.otherChanges === 'string' ? req.body.otherChanges : '',
      });

      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.error });
        return;
      }
      res.status(result.data.deduplicated ? 200 : 201).json({
        ok: true,
        durable: true,
        ...result.data,
      });
    } catch (err) {
      console.error('Create nutrition intervention error:', err);
      res.status(500).json({ ok: false, error: 'Could not persist nutrition intervention.' });
    }
  });

  app.post('/api/nutrition/followups', auth, async (req: AuthRequest, res: Response) => {
    try {
      if (!hasSqlEnvConfig()) {
        res.status(503).json({
          ok: false,
          durable: false,
          error: 'PostgreSQL persistence is not configured; follow-up was not saved.',
        });
        return;
      }
      const uid = req.user!.uid;
      await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);
      const idempotencyKey =
        (typeof req.header('idempotency-key') === 'string' && req.header('idempotency-key')) ||
        (typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined);

      const result = await createNutritionFollowupRecord({
        checkupId: String(req.body?.checkupId ?? '').trim(),
        interventionId: typeof req.body?.interventionId === 'string' ? req.body.interventionId : null,
        experimentId: typeof req.body?.experimentId === 'string' ? req.body.experimentId : null,
        actorUid: uid,
        idempotencyKey,
        observedAtIso: String(req.body?.observedAtIso ?? ''),
        unobserved: Boolean(req.body?.unobserved),
        newGrowthChange: typeof req.body?.newGrowthChange === 'string' ? req.body.newGrowthChange : 'unknown',
        tipBurnOrDecline: typeof req.body?.tipBurnOrDecline === 'string' ? req.body.tipBurnOrDecline : 'unknown',
        comparablePhotoRef: typeof req.body?.comparablePhotoRef === 'string' ? req.body.comparablePhotoRef : null,
        notes: typeof req.body?.notes === 'string' ? req.body.notes : '',
      });

      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.error });
        return;
      }
      res.status(result.data.deduplicated ? 200 : 201).json({
        ok: true,
        durable: true,
        ...result.data,
      });
    } catch (err) {
      console.error('Create nutrition followup error:', err);
      res.status(500).json({ ok: false, error: 'Could not persist nutrition follow-up.' });
    }
  });

  app.get('/api/nutrition/export', auth, async (req: AuthRequest, res: Response) => {
    try {
      if (!hasSqlEnvConfig()) {
        res.status(503).json({ ok: false, error: 'PostgreSQL persistence is not configured.' });
        return;
      }
      const uid = req.user!.uid;
      await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);
      const plantInstanceId =
        typeof req.query.plantInstanceId === 'string' && req.query.plantInstanceId.trim()
          ? req.query.plantInstanceId.trim()
          : undefined;
      const result = await exportActorNutritionReviewCases({
        actorUid: uid,
        plantInstanceId,
      });
      if (!result.ok) {
        res.status(result.status).json({ ok: false, code: result.code, error: result.error });
        return;
      }
      res.json({
        ok: true,
        contractVersion: 'petey-nutrition-review-1.0',
        caseCount: result.data.length,
        cases: result.data,
      });
    } catch (err) {
      console.error('Export nutrition review cases error:', err);
      res.status(500).json({ ok: false, error: 'Could not export nutrition review cases.' });
    }
  });

  // --- MCP Streamable HTTP JSON-RPC 2.0 Endpoints ---
  app.get('/api/mcp/health', async (_req: Request, res: Response) => {
    await ensureHydratedFromDb();
    res.json({
      ok: true,
      server: MCP_SERVER_INFO,
      protocolVersion: MCP_PROTOCOL_VERSION,
      authProtected: Boolean(process.env.MCP_API_TOKEN?.trim()),
      toolCount: MCP_TOOLS.length,
      resourceCount: MCP_RESOURCES.length,
      promptCount: MCP_PROMPTS.length,
      syncedTaskCount: labStore.tasks.length,
      updatedAt: labStore.updatedAt,
    });
  });

  app.get('/api/mcp/manifest', mcpAuthGuard, (_req: Request, res: Response) => {
    res.json({
      protocolVersion: MCP_PROTOCOL_VERSION,
      serverInfo: MCP_SERVER_INFO,
      transport: 'streamable-http-jsonrpc',
      endpoint: '/api/mcp',
      tools: MCP_TOOLS,
      resources: MCP_RESOURCES,
      prompts: MCP_PROMPTS,
    });
  });

  app.post('/api/mcp', mcpAuthGuard, async (req: Request, res: Response) => {
    await ensureHydratedFromDb();
    const body = req.body;
    if (Array.isArray(body)) {
      const bounded = body.slice(0, 25) as McpJsonRpcRequest[];
      const responses = bounded.map((item) => handleMcpJsonRpc(item, labStore));
      res.json(responses);
      return;
    }
    if (!body || typeof body !== 'object') {
      res.status(400).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: expected JSON-RPC 2.0 object.' },
      });
      return;
    }
    const rpcReq = body as McpJsonRpcRequest;
    const response = handleMcpJsonRpc(rpcReq, labStore);

    if (
      hasSqlEnvConfig() &&
      rpcReq.method === 'tools/call' &&
      rpcReq.params?.name === 'upsert_annotation_task' &&
      response.result &&
      typeof response.result === 'object' &&
      !(response.result as { isError?: boolean }).isError
    ) {
      const sampleId = String(
        ((rpcReq.params?.arguments as Record<string, unknown> | undefined)?.sampleId) ?? ''
      ).trim();
      const matched = labStore.tasks.find((t) => t.sampleId === sampleId);
      if (matched) {
        upsertPersistedTask(matched, {
          type: 'mcp_agent',
          id: matched.proposedByAgent || 'mcp-agent',
          action: 'proposed',
          diffSummary: `Agent proposal submitted via MCP for ${matched.sampleId}`,
        }).catch((e) => console.error('MCP proposal DB persist error:', e));
      }
    }

    res.json(response);
  });

  // --- Working-Cache State Sync (explicitly non-durable for unauthenticated browser sessions) ---
  app.get('/api/lab/state', async (_req: Request, res: Response) => {
    await ensureHydratedFromDb();
    res.json({
      taskCount: labStore.tasks.length,
      updatedAt: labStore.updatedAt,
      tasks: labStore.tasks,
    });
  });

  app.post('/api/lab/sync', async (req: Request, res: Response) => {
    const incoming = req.body?.tasks;
    if (!Array.isArray(incoming)) {
      res.status(400).json({ error: 'Expected { tasks: AnnotationTask[] }' });
      return;
    }
    const sanitized: AnnotationTask[] = incoming.slice(0, 15000).map((t: AnnotationTask) => ({
      ...t,
      imageDataUrl:
        typeof t.imageDataUrl === 'string' && t.imageDataUrl.length < 180_000
          ? t.imageDataUrl
          : undefined,
    }));
    labStore.tasks = sanitized;
    labStore.updatedAt = new Date().toISOString();

    // Never falsely claim durable production sync from unauthenticated cache sync.
    // Durable single-task writes go through POST /api/tasks/:sampleId/intent with auth.
    res.json({
      ok: true,
      durable: false,
      mode: 'working_cache_only',
      syncedTaskCount: labStore.tasks.length,
      updatedAt: labStore.updatedAt,
    });
  });

  // --- Calibrated Gemini Decision 1 Endpoints (Server-only v1beta, Proposal-only) ---
  app.post(
    '/api/decisions/dataset-triage',
    decisionsRateLimiter,
    async (req: Request, res: Response) => {
      try {
        const result = await runDatasetTaskDecisionTriage(req.body);
        res.json({ ok: true, result });
      } catch (err) {
        if (err instanceof DecisionsServiceError) {
          res.status(err.status).json({
            ok: false,
            code: err.code,
            error: err.message,
          });
          return;
        }
        console.error('Unexpected dataset decision triage error:', err);
        res.status(500).json({
          ok: false,
          code: 'UPSTREAM_ERROR',
          error: 'Could not complete calibrated dataset triage.',
        });
      }
    }
  );

  app.post(
    '/api/decisions/botany-triage',
    decisionsRateLimiter,
    async (req: Request, res: Response) => {
      try {
        const result = await runBotanySymptomDecisionTriage(req.body);
        res.json({ ok: true, result });
      } catch (err) {
        if (err instanceof DecisionsServiceError) {
          res.status(err.status).json({
            ok: false,
            code: err.code,
            error: err.message,
          });
          return;
        }
        console.error('Unexpected botany symptom decision error:', err);
        res.status(500).json({
          ok: false,
          code: 'UPSTREAM_ERROR',
          error: 'Could not complete calibrated botany symptom scoring.',
        });
      }
    }
  );

  return { app, labStore };
}

async function startServer() {
  const { app } = createApp();
  const distDir = path.resolve(process.cwd(), 'dist');
  const hasDistBuild = fs.existsSync(path.join(distDir, 'index.html'));
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.NODE_ENV !== 'development' && Boolean(process.env.K_SERVICE));

  if (isProd && hasDistBuild) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[PeteyCare Lab] Server + PostgreSQL + MCP JSON-RPC 2.0 ready on http://0.0.0.0:${PORT}`
    );
  });
}

const isMainModule =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule) {
  startServer().catch((err) => {
    console.error('Failed to start PeteyCare Lab server:', err);
    process.exit(1);
  });
}
