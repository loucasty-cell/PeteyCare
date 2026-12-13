import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp, type CreateAppOptions } from '../server.ts';
import { classifySqlError, getMissingSqlEnvVars } from '../src/db/index.ts';
import { scopeAuthorizedOverviewRecords, type AuthorizedPlatformOverviewData } from '../src/db/repository.ts';
import {
  fetchPlatformOverviewState,
  PUBLIC_OVERVIEW_ALLOWED_KEYS,
  validatePlatformOverviewResponse,
} from '../src/lib/platformOverview.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';

async function withDisposableServer<T>(
  options: CreateAppOptions,
  fn: (baseUrl: string) => Promise<T>
): Promise<T> {
  const { app } = createApp(options);
  const server: http.Server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    return await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const FAKE_SQL_ENV: NodeJS.ProcessEnv = {
  SQL_HOST: '/app/cloudsql/disposable-test:region:instance',
  SQL_USER: 'disposable_user',
  SQL_PASSWORD: 'SUPER_SECRET_PASSWORD_DO_NOT_LOG',
  SQL_DB_NAME: 'disposable_db',
};

function makeEmptyAuthorizedData(actorRole = 'researcher'): AuthorizedPlatformOverviewData {
  return {
    actorRole,
    counts: { taxa: 0, sources: 0, experiments: 0, releases: 0, mlRuns: 0 },
    taxa: [],
    sources: [],
    experiments: [],
    telemetry: [],
    releases: [],
    mlRuns: [],
    memory: [],
    plants: [],
    revisions: [],
  };
}

test('Absent SQL configuration returns HTTP 503 no-store, inspects env names only, and never logs values', async () => {
  const partialEnv: NodeJS.ProcessEnv = {
    SQL_HOST: '127.0.0.1',
    SQL_PASSWORD: 'TOP_SECRET_VALUE_999',
  };
  const missing = getMissingSqlEnvVars(partialEnv);
  assert.deepEqual(missing, ['SQL_USER', 'SQL_DB_NAME']);

  const loggedLines: string[] = [];
  const origError = console.error;
  console.error = (...args: unknown[]) => {
    loggedLines.push(args.map((a) => String(a)).join(' '));
  };

  try {
    await withDisposableServer({ sqlEnvOverride: partialEnv }, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/platform/overview`);
      assert.equal(res.status, 503);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      const body = (await res.json()) as Record<string, unknown>;
      assert.equal(body.ok, false);
      assert.equal(body.durable, false);
      assert.equal(body.status, 'database_unavailable');
      assert.equal(body.code, 'DATABASE_NOT_CONFIGURED');
      assert.equal(body.retryable, true);

      // Must never leak secret values in HTTP response or server logs
      assert.equal(JSON.stringify(body).includes('TOP_SECRET_VALUE_999'), false);
    });
  } finally {
    console.error = origError;
  }

  const combinedLogs = loggedLines.join('\n');
  assert.equal(combinedLogs.includes('missing_sql_config'), true);
  assert.equal(combinedLogs.includes('SQL_USER'), true);
  assert.equal(combinedLogs.includes('SQL_DB_NAME'), true);
  assert.equal(combinedLogs.includes('TOP_SECRET_VALUE_999'), false);
});

test('Failed database connections return HTTP 503 no-store while non-connection SQL faults preserve HTTP 500', async () => {
  const connRefusedErr = new Error('Could not load public platform overview counts.', {
    cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), {
      code: 'ECONNREFUSED',
    }),
  });
  const pgStartupErr = new Error('DrizzleQueryError', {
    cause: Object.assign(new Error('the database system is starting up'), { code: '57P03' }),
  });
  const unixSocketMissingErr = Object.assign(new Error('ENOENT /app/cloudsql/missing/.s.PGSQL.5432'), {
    code: 'ENOENT',
  });
  const schemaFaultErr = new Error('Could not load records', {
    cause: Object.assign(new Error('relation "botanical_taxa" does not exist'), {
      code: '42P01',
    }),
  });

  assert.equal(classifySqlError(connRefusedErr).isUnavailable, true);
  assert.equal(classifySqlError(connRefusedErr).category, 'connection_refused');
  assert.equal(classifySqlError(pgStartupErr).isUnavailable, true);
  assert.equal(classifySqlError(pgStartupErr).category, 'pg_server_unavailable');
  assert.equal(classifySqlError(unixSocketMissingErr).isUnavailable, true);
  assert.equal(classifySqlError(unixSocketMissingErr).category, 'unix_socket_missing');
  assert.equal(classifySqlError(schemaFaultErr).isUnavailable, false);
  assert.equal(classifySqlError(schemaFaultErr).category, 'internal_database_error');

  // Transient ECONNREFUSED -> HTTP 503 with no-store & secret-free logs
  const loggedLines: string[] = [];
  const origError = console.error;
  console.error = (...args: unknown[]) => {
    loggedLines.push(args.map((a) => String(a)).join(' '));
  };

  try {
    await withDisposableServer(
      {
        sqlEnvOverride: FAKE_SQL_ENV,
        platformOverviewProvider: {
          getPublicCounts: async () => {
            throw connRefusedErr;
          },
          getAuthorizedOverview: async () => {
            throw connRefusedErr;
          },
        },
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/platform/overview`);
        assert.equal(res.status, 503);
        assert.equal(res.headers.get('cache-control'), 'no-store');
        const body = (await res.json()) as Record<string, unknown>;
        assert.equal(body.ok, false);
        assert.equal(body.durable, false);
        assert.equal(body.status, 'database_unavailable');
        assert.equal(body.code, 'DATABASE_UNAVAILABLE');
        assert.equal(body.retryable, true);
      }
    );

    // Non-connection fault (42P01) -> preserves HTTP 500
    await withDisposableServer(
      {
        sqlEnvOverride: FAKE_SQL_ENV,
        platformOverviewProvider: {
          getPublicCounts: async () => {
            throw schemaFaultErr;
          },
          getAuthorizedOverview: async () => {
            throw schemaFaultErr;
          },
        },
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/platform/overview`);
        assert.equal(res.status, 500);
        assert.equal(res.headers.get('cache-control'), 'no-store');
        const body = (await res.json()) as Record<string, unknown>;
        assert.equal(body.ok, false);
        assert.equal(body.code, 'SERVER_ERROR');
        assert.equal(body.retryable, false);
      }
    );
  } finally {
    console.error = origError;
  }

  const combinedLogs = loggedLines.join('\n');
  assert.equal(combinedLogs.includes('connection_refused'), true);
  assert.equal(combinedLogs.includes('internal_database_error'), true);
  assert.equal(combinedLogs.includes('SUPER_SECRET_PASSWORD_DO_NOT_LOG'), false);
  assert.equal(combinedLogs.includes('botanical_taxa'), false);
});

test('Public GET /api/platform/overview returns only allowlisted aggregate keys and zero private fields', async () => {
  let authorizedCalled = false;
  await withDisposableServer(
    {
      sqlEnvOverride: FAKE_SQL_ENV,
      platformOverviewProvider: {
        getPublicCounts: async () => ({
          taxa: 8,
          sources: 4,
          experiments: 5,
          releases: 2,
          mlRuns: 3,
        }),
        getAuthorizedOverview: async () => {
          authorizedCalled = true;
          return makeEmptyAuthorizedData();
        },
      },
    },
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/platform/overview`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.equal(authorizedCalled, false);

      const body = (await res.json()) as Record<string, unknown>;
      assert.equal(body.ok, true);
      assert.equal(body.durable, true);
      assert.equal(body.accessScope, 'public_aggregate');
      assert.equal(body.requiresAuthForRecords, true);

      // Every top-level key must be in the deliberate allowlist
      for (const key of Object.keys(body)) {
        assert.equal(
          PUBLIC_OVERVIEW_ALLOWED_KEYS.has(key),
          true,
          `Unexpected key "${key}" in public overview response`
        );
      }

      // Private record collections must never contain items or raw tables like quality/media
      assert.equal('quality' in body, false);
      assert.equal('media' in body, false);
      assert.deepEqual(body.plants, []);
      assert.deepEqual(body.telemetry, []);
      assert.deepEqual(body.memory, []);
      assert.deepEqual(body.experiments, []);
      assert.deepEqual(body.revisions, []);
      assert.deepEqual(body.releases, []);
      assert.deepEqual(body.mlRuns, []);
      assert.deepEqual(body.counts, {
        taxa: 8,
        sources: 4,
        experiments: 5,
        releases: 2,
        mlRuns: 3,
      });

      const rawJson = JSON.stringify(body);
      for (const forbidden of [
        'ownerUid',
        'recordedByUid',
        'createdByUid',
        'storageUri',
        'imageDataUrl',
        'canonicalManifestJsonl',
        'lockedTestManifestJsonl',
      ]) {
        assert.equal(rawJson.includes(forbidden), false, `Public response leaked "${forbidden}"`);
      }
    }
  );
});

test('Invalid Authorization header fails closed with HTTP 401 and cross-owner telemetry write is rejected with 403', async () => {
  await withDisposableServer(
    {
      sqlEnvOverride: FAKE_SQL_ENV,
      platformOverviewProvider: {
        getPublicCounts: async () => ({
          taxa: 1,
          sources: 1,
          experiments: 1,
          releases: 0,
          mlRuns: 0,
        }),
        getAuthorizedOverview: async () => makeEmptyAuthorizedData(),
      },
      authMiddleware: (req: AuthRequest, _res, next) => {
        req.user = {
          uid: 'uid-researcher-a',
          email: 'a@peteycare.lab',
          name: 'Researcher A',
        } as unknown as AuthRequest['user'];
        next();
      },
      assertSpecimenAccessOverride: async (_plantId, actorUid) => ({
        ok: false,
        status: 403,
        code: 'FORBIDDEN_SPECIMEN_WRITE',
        error: `Access denied for ${actorUid}`,
      }),
    },
    async (baseUrl) => {
      // Malformed non-Bearer auth header on GET /api/platform/overview -> 401
      const badSchemeRes = await fetch(`${baseUrl}/api/platform/overview`, {
        headers: { Authorization: 'Basic dXNlcjpwYXNz' },
      });
      assert.equal(badSchemeRes.status, 401);
      assert.equal(badSchemeRes.headers.get('cache-control'), 'no-store');

      // Forged/invalid Bearer token on GET /api/platform/overview -> 401
      const invalidTokenRes = await fetch(`${baseUrl}/api/platform/overview`, {
        headers: { Authorization: 'Bearer not-a-real-firebase-jwt' },
      });
      assert.equal(invalidTokenRes.status, 401);
      assert.equal(invalidTokenRes.headers.get('cache-control'), 'no-store');

      // Cross-owner write attempt on POST /api/platform/telemetry -> 403
      const crossOwnerRes = await fetch(`${baseUrl}/api/platform/telemetry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plantInstanceId: 'pi-owned-by-someone-else',
          rawMoistureIndexPct: 45,
        }),
      });
      assert.equal(crossOwnerRes.status, 403);
      assert.equal(crossOwnerRes.headers.get('cache-control'), 'no-store');
      const crossBody = (await crossOwnerRes.json()) as { code?: string };
      assert.equal(crossBody.code, 'FORBIDDEN_SPECIMEN_WRITE');
    }
  );
});

test('Cross-owner isolation scopes researcher overview strictly to own records while reviewer sees lab scope', () => {
  const fixture = {
    plants: [
      { id: 'pi-a1', ownerUid: 'uid-a', instanceCode: 'PLT-A-1', notes: 'Private note A' },
      { id: 'pi-b1', ownerUid: 'uid-b', instanceCode: 'PLT-B-1', notes: 'Private note B' },
    ],
    telemetry: [
      { id: '1', plantInstanceId: 'pi-a1', recordedByUid: 'uid-a', notes: 'Tel A' },
      { id: '2', plantInstanceId: 'pi-b1', recordedByUid: 'uid-b', notes: 'Tel B' },
      // Even if recordedByUid matched uid-a, telemetry attached to uid-b's plant is blocked
      { id: '3', plantInstanceId: 'pi-b1', recordedByUid: 'uid-a', notes: 'Cross-plant leak' },
    ],
    experiments: [
      { id: 'exp-shared', createdByUid: null, plantInstanceId: null, code: 'RT-01' },
      { id: 'exp-a', createdByUid: 'uid-a', plantInstanceId: 'pi-a1', code: 'EXP-A' },
      { id: 'exp-b', createdByUid: 'uid-b', plantInstanceId: 'pi-b1', code: 'EXP-B' },
    ],
    mlRuns: [
      { id: 'ml-shared', createdByUid: null, runName: 'baseline' },
      { id: 'ml-a', createdByUid: 'uid-a', runName: 'run-a' },
      { id: 'ml-b', createdByUid: 'uid-b', runName: 'run-b' },
    ],
    memory: [
      { id: 'mem-a', author: 'a@peteycare.lab', title: 'Alpha finding' },
      { id: 'mem-b', author: 'b@peteycare.lab', title: 'Beta private note' },
    ],
    revisions: [
      { id: 'rev-a', actorId: 'uid-a', taskId: 't-1' },
      { id: 'rev-b', actorId: 'uid-b', taskId: 't-2' },
    ],
  };

  const scopedA = scopeAuthorizedOverviewRecords({
    actorUid: 'uid-a',
    actorEmail: 'a@peteycare.lab',
    actorRole: 'researcher',
    ...fixture,
  });

  assert.deepEqual(
    scopedA.plants.map((p) => p.id),
    ['pi-a1']
  );
  assert.deepEqual(
    scopedA.telemetry.map((t) => t.id),
    ['1']
  );
  assert.deepEqual(
    scopedA.experiments.map((e) => e.id),
    ['exp-shared', 'exp-a']
  );
  assert.deepEqual(
    scopedA.mlRuns.map((r) => r.id),
    ['ml-shared', 'ml-a']
  );
  assert.deepEqual(
    scopedA.memory.map((m) => m.id),
    ['mem-a']
  );
  assert.deepEqual(
    scopedA.revisions.map((r) => r.id),
    ['rev-a']
  );

  // Reviewer role sees full lab scope
  const scopedReviewer = scopeAuthorizedOverviewRecords({
    actorUid: 'uid-reviewer',
    actorEmail: 'reviewer@peteycare.lab',
    actorRole: 'reviewer',
    ...fixture,
  });
  assert.equal(scopedReviewer.plants.length, 2);
  assert.equal(scopedReviewer.telemetry.length, 3);
  assert.equal(scopedReviewer.memory.length, 2);
});

test('Genuinely empty authorized overview returns HTTP 200 and is cleanly distinguished from 503 unavailability', async () => {
  await withDisposableServer(
    {
      sqlEnvOverride: FAKE_SQL_ENV,
      optionalAuthMiddleware: (req: AuthRequest, _res, next) => {
        req.user = {
          uid: 'uid-empty-researcher',
          email: 'empty@peteycare.lab',
        } as unknown as AuthRequest['user'];
        next();
      },
      platformOverviewProvider: {
        getPublicCounts: async () => ({
          taxa: 0,
          sources: 0,
          experiments: 0,
          releases: 0,
          mlRuns: 0,
        }),
        getAuthorizedOverview: async () => makeEmptyAuthorizedData('researcher'),
      },
    },
    async (baseUrl) => {
      const outcome = await fetchPlatformOverviewState(fetch, {
        url: `${baseUrl}/api/platform/overview`,
        token: 'disposable-test-token',
      });
      assert.equal(outcome.status, 'ready');
      assert.equal(outcome.isEmptyAuthorized, true);
      assert.equal(outcome.error, null);
      assert.equal(outcome.partialWarning, null);
      assert.ok(outcome.overview);
      assert.equal(outcome.overview.accessScope, 'authorized');
      assert.equal(outcome.overview.durable, true);
      assert.deepEqual(outcome.overview.telemetry, []);
      assert.deepEqual(outcome.overview.plants, []);
    }
  );
});

test('Client validator rejects malformed HTTP 200 payloads and handles partial HTTP 200 without crashing or inventing records', async () => {
  // 1. Malformed payloads
  for (const bad of [
    null,
    'not-an-object',
    [],
    {},
    { ok: false, error: 'disguised failure' },
    { status: 'database_unavailable' },
    { plants: 'not-an-array' },
    { accessScope: 'unknown_scope', plants: [] },
  ]) {
    const res = validatePlatformOverviewResponse(bad);
    assert.equal(res.ok, false, `Expected malformed rejection for ${JSON.stringify(bad)}`);
  }

  // 2a. Cloud Run / proxy HTML interstitial on HTTP 200 -> SERVER_WARMING_OR_HTML_RESPONSE (no SyntaxError)
  const htmlOutcome = await fetchPlatformOverviewState(async () => {
    return new Response('<!doctype html><html><body>Starting Server...</body></html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  });
  assert.equal(htmlOutcome.status, 'database_unavailable');
  assert.equal(htmlOutcome.overview, null);
  assert.equal(htmlOutcome.errorCode, 'SERVER_WARMING_OR_HTML_RESPONSE');
  assert.equal(htmlOutcome.retryable, true);

  // 2b. Non-HTML invalid JSON on HTTP 200 -> MALFORMED_RESPONSE
  const invalidJsonOutcome = await fetchPlatformOverviewState(async () => {
    return new Response('not valid json payload', {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  assert.equal(invalidJsonOutcome.status, 'malformed');
  assert.equal(invalidJsonOutcome.overview, null);
  assert.equal(invalidJsonOutcome.errorCode, 'MALFORMED_RESPONSE');
  assert.equal(invalidJsonOutcome.retryable, true);

  // 3. Partial HTTP 200 (some sections omitted + one malformed item inside mlRuns)
  const partialOutcome = await fetchPlatformOverviewState(async () => {
    return new Response(
      JSON.stringify({
        ok: true,
        durable: true,
        accessScope: 'authorized',
        experiments: [
          {
            id: 'exp-1',
            code: 'RT-01',
            protocolType: 'watering_trial',
            title: 'Gravimetric drydown',
            hypothesis: 'Verify mass loss rate',
            status: 'active',
            controlsDescription: '',
            uncertaintyNote: '',
            limitations: '',
            createdAt: '2026-12-10T00:00:00.000Z',
          },
        ],
        mlRuns: [
          { brokenItem: true },
          {
            id: 'run-1',
            runName: 'queued-run',
            taskType: 'species_classification',
            backbone: 'BioCLIP',
            status: 'queued',
            leakageAuditPassed: true,
            modelCardJson: null,
            createdAt: '2026-12-10T00:00:00.000Z',
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  });

  assert.equal(partialOutcome.status, 'ready');
  assert.equal(partialOutcome.isEmptyAuthorized, false);
  assert.ok(partialOutcome.overview);
  assert.equal(partialOutcome.overview.experiments.length, 1);
  assert.equal(partialOutcome.overview.mlRuns.length, 1);
  // Omitted sections remain empty (zero invented records) and are explicitly surfaced in warning
  assert.deepEqual(partialOutcome.overview.telemetry, []);
  assert.deepEqual(partialOutcome.overview.plants, []);
  assert.equal(partialOutcome.missingSections.includes('telemetry'), true);
  assert.equal(partialOutcome.missingSections.includes('plants'), true);
  assert.ok(partialOutcome.partialWarning?.includes('Partial overview response'));
  assert.ok(partialOutcome.partialWarning?.includes('Skipped 1 malformed record'));
});

test('Retry recovery transitions cleanly from HTTP 503 database_unavailable to authorized HTTP 200', async () => {
  let attempt = 0;
  await withDisposableServer(
    {
      sqlEnvOverride: FAKE_SQL_ENV,
      optionalAuthMiddleware: (req: AuthRequest, _res, next) => {
        req.user = {
          uid: 'uid-retry-user',
          email: 'retry@peteycare.lab',
        } as unknown as AuthRequest['user'];
        next();
      },
      platformOverviewProvider: {
        getPublicCounts: async () => ({
          taxa: 0,
          sources: 0,
          experiments: 0,
          releases: 0,
          mlRuns: 0,
        }),
        getAuthorizedOverview: async () => {
          attempt += 1;
          if (attempt === 1) {
            throw new Error('Could not load authorized research platform records.', {
              cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), {
                code: 'ECONNREFUSED',
              }),
            });
          }
          const data = makeEmptyAuthorizedData('researcher');
          data.experiments = [
            {
              id: 'exp-recovered',
              code: 'RT-02',
              protocolType: 'moisture_calibration',
              title: 'Substrate probe calibration',
              hypothesis: 'Compare raw probe index to gravimetric VWC',
              status: 'active',
              controlsDescription: '3 replicates',
              uncertaintyNote: '±2% scale error',
              limitations: '',
              evidenceClass: 'measured',
              createdAt: '2026-12-10T00:00:00.000Z',
            },
          ];
          data.counts.experiments = 1;
          return data;
        },
      },
    },
    async (baseUrl) => {
      // Attempt 1: 503 database unavailable
      const first = await fetchPlatformOverviewState(fetch, {
        url: `${baseUrl}/api/platform/overview`,
        token: 'disposable-test-token',
      });
      assert.equal(first.status, 'database_unavailable');
      assert.equal(first.overview, null);
      assert.equal(first.errorCode, 'DATABASE_UNAVAILABLE');
      assert.equal(first.retryable, true);

      // Attempt 2: retry succeeds and clears unavailability state
      const second = await fetchPlatformOverviewState(fetch, {
        url: `${baseUrl}/api/platform/overview`,
        token: 'disposable-test-token',
      });
      assert.equal(second.status, 'ready');
      assert.equal(second.error, null);
      assert.equal(second.errorCode, null);
      assert.equal(second.retryable, false);
      assert.ok(second.overview);
      assert.equal(second.overview.experiments.length, 1);
      assert.equal(second.overview.experiments[0].code, 'RT-02');
    }
  );
});
