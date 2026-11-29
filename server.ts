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

const PORT = 3000;
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '12mb' }));

// Shared server-side state synced seamlessly with the browser Label Studio UI & external MCP agents
const labStore: McpLabStateStore = {
  tasks: [],
  updatedAt: new Date().toISOString(),
  fixtureSeedCounter: 1,
};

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

// Health & discovery metadata (public read-only capability summary)
app.get('/api/mcp/health', (_req: Request, res: Response) => {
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

// Primary MCP Streamable HTTP JSON-RPC 2.0 endpoint (supports single call or batch array)
app.post('/api/mcp', mcpAuthGuard, (req: Request, res: Response) => {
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
  const response = handleMcpJsonRpc(body as McpJsonRpcRequest, labStore);
  res.json(response);
});

// Browser UI <-> MCP Server live dataset sync endpoints
app.get('/api/lab/state', (_req: Request, res: Response) => {
  res.json({
    taskCount: labStore.tasks.length,
    updatedAt: labStore.updatedAt,
    tasks: labStore.tasks,
  });
});

app.post('/api/lab/sync', (req: Request, res: Response) => {
  const incoming = req.body?.tasks;
  if (!Array.isArray(incoming)) {
    res.status(400).json({ error: 'Expected { tasks: AnnotationTask[] }' });
    return;
  }
  // Cap server mirror safely at 15,000 tasks and strip oversized base64 images from server RAM mirror
  const sanitized: AnnotationTask[] = incoming.slice(0, 15000).map((t: AnnotationTask) => ({
    ...t,
    imageDataUrl:
      typeof t.imageDataUrl === 'string' && t.imageDataUrl.length < 180_000
        ? t.imageDataUrl
        : undefined,
  }));
  labStore.tasks = sanitized;
  labStore.updatedAt = new Date().toISOString();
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
      `[Petey Plant Care Lab] Server + MCP JSON-RPC 2.0 ready on http://0.0.0.0:${PORT} (MCP endpoint: /api/mcp)`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start Petey Plant Care Lab server:', err);
  process.exit(1);
});
