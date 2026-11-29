import 'dotenv/config';
import crypto from 'crypto';
import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import {
  handleMcpJsonRpc,
  MCP_PROMPTS,
  MCP_PROTOCOL_VERSION,
  MCP_RESOURCES,
  MCP_SERVER_INFO,
  MCP_TOOLS,
  McpJsonRpcRequest,
  McpLabStateStore,
} from './src/mcp/mcpServerCore';
import { AnnotationTask } from './src/types/annotation';
import { auditPeteyPlantManifest } from './src/store/datasetDb';
import { AuthRequest, requireAuth } from './src/middleware/auth.ts';
import { hasSqlEnvConfig } from './src/db/index.ts';
import {
  createAgentMemoryRecord,
  createDatasetReleaseSnapshot,
  createExperimentRecord,
  createMlExperimentRecord,
  createPlantInstanceRecord,
  createTelemetryRecord,
  getPlatformOverviewData,
  listPersistedTasks,
  listRecentRevisions,
  updateSourceRightsStatus,
  upsertPersistedTask,
  upsertUserProfile,
} from './src/db/repository.ts';

const PORT = 3000;
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '12mb' }));

// Working cache hydrated lazily from PostgreSQL on first API/MCP read (never runs eager startup probes)
const labStore: McpLabStateStore = {
  tasks: [],
  updatedAt: new Date().toISOString(),
  fixtureSeedCounter: 1,
};
let dbHydrated = false;

async function ensureHydratedFromDb(): Promise<void> {
  if (dbHydrated || !hasSqlEnvConfig()) return;
  dbHydrated = true;
  try {
    const persisted = await listPersistedTasks(1000);
    if (persisted.length > 0 && labStore.tasks.length === 0) {
      labStore.tasks = persisted;
      labStore.updatedAt = new Date().toISOString();
    }
  } catch (err) {
    console.error('Lazy task hydration warning:', err);
  }
}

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

// --- Auth Profile Sync ---
app.post('/api/auth/sync', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = req.user!.uid;
    const email = req.user!.email || 'researcher@peteycare.lab';
    const displayName = req.user!.name || email.split('@')[0];
    const profile = await upsertUserProfile(uid, email, displayName);
    res.json({ ok: true, user: profile });
  } catch (err) {
    console.error('Auth sync error:', err);
    res.status(500).json({ error: 'Could not sync authenticated researcher profile.' });
  }
});

// --- Research Platform Transactional API (PostgreSQL-backed) ---
app.get('/api/platform/overview', async (_req: Request, res: Response) => {
  try {
    await ensureHydratedFromDb();
    const data = await getPlatformOverviewData();
    const revisions = await listRecentRevisions(30);
    res.json({
      ...data,
      revisions,
      taskCount: labStore.tasks.length,
    });
  } catch (err) {
    console.error('Platform overview error:', err);
    res.status(500).json({ error: 'Could not load research platform overview.' });
  }
});

app.post('/api/platform/plants', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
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
    console.error('Create plant instance error:', err);
    res.status(500).json({ error: 'Could not register physical plant instance.' });
  }
});

app.post('/api/platform/experiments', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = req.user!.uid;
    await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);
    const body = req.body ?? {};
    const code = String(body.code ?? '').trim().slice(0, 40);
    const title = String(body.title ?? '').trim().slice(0, 180);
    const hypothesis = String(body.hypothesis ?? '').trim().slice(0, 800);
    if (!code || !title || !hypothesis) {
      res.status(400).json({ error: 'code, title, and hypothesis are required.' });
      return;
    }
    const record = await createExperimentRecord({
      code,
      protocolType: String(body.protocolType ?? 'watering_trial').slice(0, 48),
      title,
      hypothesis,
      controlsDescription: String(body.controlsDescription ?? '').slice(0, 600),
      plantInstanceId: body.plantInstanceId ? String(body.plantInstanceId).slice(0, 80) : null,
      uncertaintyNote: String(body.uncertaintyNote ?? '').slice(0, 400),
      limitations: String(body.limitations ?? '').slice(0, 400),
      createdByUid: uid,
    });
    res.status(201).json({ ok: true, experiment: record });
  } catch (err) {
    console.error('Create experiment error:', err);
    res.status(500).json({ error: 'Could not create experiment protocol.' });
  }
});

app.post('/api/platform/telemetry', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = req.user!.uid;
    await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);
    const body = req.body ?? {};
    const plantInstanceId = String(body.plantInstanceId ?? '').trim().slice(0, 80);
    if (!plantInstanceId) {
      res.status(400).json({ error: 'plantInstanceId is required.' });
      return;
    }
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
    console.error('Create telemetry error:', err);
    res.status(500).json({ error: 'Could not log telemetry observation.' });
  }
});

app.post('/api/platform/ml-experiments', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = req.user!.uid;
    await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);
    const body = req.body ?? {};
    const runName = String(body.runName ?? '').trim().slice(0, 120);
    if (!runName) {
      res.status(400).json({ error: 'runName is required.' });
      return;
    }
    const audit = auditPeteyPlantManifest(labStore.tasks);
    const record = await createMlExperimentRecord({
      runName,
      taskType: String(body.taskType ?? 'species_classification').slice(0, 64),
      backbone: String(body.backbone ?? 'BioCLIP').slice(0, 64),
      datasetReleaseId: body.datasetReleaseId ? String(body.datasetReleaseId).slice(0, 80) : null,
      leakageAuditPassed:
        audit.leakagePlantInstances.length === 0 && audit.leakageClusters.length === 0 && !audit.releaseBlocked,
      hyperparamsJson:
        body.hyperparams && typeof body.hyperparams === 'object'
          ? (body.hyperparams as Record<string, unknown>)
          : { epochs: 20, batchSize: 32, seed: 42 },
      modelCardJson: {
        intendedUse: 'PeteyCare independent evaluation & downstream PeteyPlant export candidate',
        goldDatasetReady: !audit.releaseBlocked,
        blockersAtCreation: audit.blockers.slice(0, 5),
      },
      createdByUid: uid,
    });
    res.status(201).json({ ok: true, run: record });
  } catch (err) {
    console.error('Create ML experiment error:', err);
    res.status(500).json({ error: 'Could not register ML experiment.' });
  }
});

app.post('/api/platform/releases/audit-snapshot', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = req.user!.uid;
    await upsertUserProfile(uid, req.user!.email || 'researcher@peteycare.lab', req.user!.name);
    const releaseTag = String(
      req.body?.releaseTag ?? `peteycare-gold-${new Date().toISOString().slice(0, 10)}-${Date.now().toString().slice(-4)}`
    )
      .trim()
      .slice(0, 80);
    const audit = auditPeteyPlantManifest(labStore.tasks);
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
    res.status(500).json({ error: 'Could not save Gold release audit snapshot.' });
  }
});

app.post('/api/platform/memory', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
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

app.patch('/api/platform/sources/:id/rights', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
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

  // Persist non-synthetic MCP proposals transactionally into PostgreSQL when upsert_annotation_task succeeds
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

// --- Browser UI <-> Server Dataset Sync (keeps real tasks durable in PostgreSQL) ---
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

  // Persist non-synthetic tasks transactionally into PostgreSQL (bounded batch)
  if (hasSqlEnvConfig()) {
    const realTasks = sanitized
      .filter((t) => t.source !== 'fixture-batch' && t.dataOrigin !== 'synthetic')
      .slice(0, 50);
    for (const rt of realTasks) {
      upsertPersistedTask(rt, {
        type: 'human',
        id: 'lab-ui',
        action: rt.humanReviewed ? 'human_approved' : 'updated',
        diffSummary: `Synced real specimen ${rt.sampleId} (${rt.status})`,
      }).catch((err) => console.error('Task persistence warning:', err));
    }
  }

  res.json({
    ok: true,
    syncedTaskCount: labStore.tasks.length,
    updatedAt: labStore.updatedAt,
  });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[PeteyCare Lab] Server + PostgreSQL + MCP JSON-RPC 2.0 ready on http://0.0.0.0:${PORT}`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start PeteyCare Lab server:', err);
  process.exit(1);
});
