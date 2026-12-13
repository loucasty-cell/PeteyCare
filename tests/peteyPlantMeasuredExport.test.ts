import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createApp, type CreateAppOptions } from '../server.ts';
import {
  looksLikeHtmlInterstitial,
  parseSafeJsonResponse,
  safeFetchJson,
} from '../src/lib/safeJsonFetch.ts';
import { fetchPlatformOverviewState } from '../src/lib/platformOverview.ts';
import {
  buildPeteyPlantExportReadinessSummary,
  buildPeteyPlantMeasuredExport,
  MIN_HOUSEHOLDS_PER_PARTITION,
  MIN_TOTAL_HOUSEHOLDS,
  PETEYPLANT_MEASURED_CSV_COLUMNS,
  sha256HexUtf8,
  type PeteyCareApprovalLedgerEntry,
  type PeteyPlantMeasuredCandidateRow,
} from '../src/lib/peteyPlantMeasuredExport.ts';

const FAKE_SQL_ENV: NodeJS.ProcessEnv = {
  SQL_HOST: '127.0.0.1',
  SQL_USER: 'petey_test',
  SQL_PASSWORD: 'fake_password_never_logged',
  SQL_DB_NAME: 'peteycare_test',
};

async function withDisposableServer(
  options: CreateAppOptions,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const { app } = createApp(options);
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function makeValidMeasuredRow(
  idx: number,
  partition: 'train' | 'validation' | 'test'
): { row: PeteyPlantMeasuredCandidateRow; ledger: PeteyCareApprovalLedgerEntry } {
  const householdId = `HH-${partition.toUpperCase()}-${String(idx).padStart(2, '0')}`;
  const sensorId = `SENS-${partition.toUpperCase()}-${String(idx).padStart(2, '0')}`;
  const approvalRef = `APR-2026-${partition.toUpperCase()}-${String(idx).padStart(2, '0')}`;
  const calibrationRef = `CAL-2026-${partition.toUpperCase()}-${String(idx).padStart(2, '0')}`;
  return {
    row: {
      observation_id: `OBS-${partition.toUpperCase()}-${String(idx).padStart(3, '0')}`,
      household_id: householdId,
      plant_id: `PLT-${partition.toUpperCase()}-${String(idx).padStart(2, '0')}`,
      sensor_id: sensorId,
      recorded_at: `2026-12-01T12:${String(idx % 60).padStart(2, '0')}:00.000Z`,
      partition,
      evidence: 'measured',
      environment: 'indoor',
      approved_for_training: 'yes',
      approval_reference: approvalRef,
      calibration_reference: calibrationRef,
      calibration_status: 'substrate_calibrated',
      watering_since_previous: idx % 2 === 0 ? 'yes' : 'no',
      soil_vwc_pct: 31.5,
      temperature_c: 22.4,
      relative_humidity_pct: 49.2,
    },
    ledger: {
      household_id: householdId,
      sensor_id: sensorId,
      approval_reference: approvalRef,
      calibration_reference: calibrationRef,
    },
  };
}

test('Non-JSON HTML (<!doctype html>) interstitials are caught before JSON.parse without throwing SyntaxError', async () => {
  const coldStartHtml =
    '<!doctype html><html lang="en"><head><title>Starting Server...</title></head><body><h1>Starting Server...</h1></body></html>';

  assert.equal(looksLikeHtmlInterstitial(coldStartHtml, 'text/html; charset=utf-8'), true);
  // Even if a proxy mislabels content-type as application/json, leading <!doctype / < is caught
  assert.equal(looksLikeHtmlInterstitial(coldStartHtml, 'application/json'), true);
  assert.equal(looksLikeHtmlInterstitial('{"ok":true}', 'application/json'), false);

  // 1. parseSafeJsonResponse directly on 503 HTML interstitial
  const directRes = new Response(coldStartHtml, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
  const parsedDirect = await parseSafeJsonResponse(directRes);
  assert.equal(parsedDirect.ok, false);
  if (!parsedDirect.ok) {
    assert.equal(parsedDirect.kind, 'html_interstitial');
    assert.equal(parsedDirect.code, 'SERVER_WARMING_OR_HTML_RESPONSE');
    assert.equal(parsedDirect.retryable, true);
  }

  // 2. safeFetchJson on HTTP 200 Cloud Run warming HTML (must never throw SyntaxError)
  const safeResult = await safeFetchJson('/api/tasks', {}, async () => {
    return new Response(coldStartHtml, {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
    });
  });
  assert.equal(safeResult.ok, false);
  if (!safeResult.ok) {
    assert.equal(safeResult.code, 'SERVER_WARMING_OR_HTML_RESPONSE');
    assert.equal(safeResult.retryable, true);
    assert.equal(safeResult.data, null);
  }

  // 3. safeFetchJson on HTTP 503 JSON DATABASE_NOT_CONFIGURED preserves server error code
  const dbMissingResult = await safeFetchJson('/api/ml/nutrition-risk/summary', {}, async () => {
    return new Response(
      JSON.stringify({
        ok: false,
        durable: false,
        status: 'database_unavailable',
        code: 'DATABASE_NOT_CONFIGURED',
        retryable: true,
        error: 'Database persistence is not configured on this server.',
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  });
  assert.equal(dbMissingResult.ok, false);
  if (!dbMissingResult.ok) {
    assert.equal(dbMissingResult.status, 503);
    assert.equal(dbMissingResult.code, 'DATABASE_NOT_CONFIGURED');
    assert.equal(dbMissingResult.retryable, true);
  }

  // 4. fetchPlatformOverviewState handles mislabeled HTML response cleanly with null overview
  const overviewOutcome = await fetchPlatformOverviewState(async () => {
    return new Response(coldStartHtml, {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  assert.equal(overviewOutcome.overview, null);
  assert.equal(overviewOutcome.errorCode, 'SERVER_WARMING_OR_HTML_RESPONSE');
  assert.equal(overviewOutcome.retryable, true);
});

test('peteyPlantMeasuredExport fails closed on synthetic, simulation, unapproved, outdoor, uncalibrated, and unmatched-ledger rows', () => {
  const validFixture = makeValidMeasuredRow(1, 'train');
  const badCandidates: PeteyPlantMeasuredCandidateRow[] = [
    // Synthetic row trying to masquerade as approved
    { ...validFixture.row, observation_id: 'OBS-SYN-1', evidence: 'synthetic' },
    // Local simulator trajectory
    { ...validFixture.row, observation_id: 'OBS-SIM-1', evidence: 'simulation' },
    // Unapproved measured row
    { ...validFixture.row, observation_id: 'OBS-UNAPP-1', approved_for_training: 'no' },
    // Outdoor environment
    { ...validFixture.row, observation_id: 'OBS-OUT-1', environment: 'outdoor' },
    // Explicitly uncalibrated sensor
    { ...validFixture.row, observation_id: 'OBS-UNCAL-1', calibration_status: 'uncalibrated' },
    // Missing approval ledger match
    {
      ...validFixture.row,
      observation_id: 'OBS-NOLEDGER-1',
      approval_reference: 'APR-UNREGISTERED',
    },
  ];

  const bundle = buildPeteyPlantMeasuredExport(badCandidates, [validFixture.ledger]);

  assert.equal(bundle.status, 'missing_export');
  assert.equal(bundle.release_status, 'research_only');
  assert.equal(bundle.ready_for_training, false);
  assert.equal(bundle.eligible_rows.length, 0);
  assert.equal(bundle.rejected_rows.length, badCandidates.length);
  assert.equal(bundle.csv_text, '');
  assert.deepEqual(bundle.approvals, []);
  assert.equal(bundle.snapshot.row_count, 0);
  assert.equal(bundle.snapshot.dataset_sha256, null);
  assert.equal(bundle.snapshot.approval_ledger_sha256, null);
  assert.equal(bundle.snapshot.protocol_frozen, false);
  assert.equal(bundle.snapshot.evaluation_approved, false);

  // Per-partition shortfalls: 5 each, 15 total
  assert.equal(bundle.min_households_per_partition, MIN_HOUSEHOLDS_PER_PARTITION);
  assert.equal(bundle.min_total_households, MIN_TOTAL_HOUSEHOLDS);
  assert.equal(bundle.partitions.train.household_shortfall, 5);
  assert.equal(bundle.partitions.validation.household_shortfall, 5);
  assert.equal(bundle.partitions.test.household_shortfall, 5);
  assert.equal(bundle.total_household_shortfall, 15);
});

test('peteyPlantMeasuredExport emits exact 15-column CSV + matching ledger + verified SHA-256 snapshot digests', () => {
  // 1. Small valid cohort (3 rows across 3 partitions) -> real 15-col CSV + SHA-256 digests, but blocked_shortfall
  const smallFixtures = [
    makeValidMeasuredRow(1, 'train'),
    makeValidMeasuredRow(2, 'validation'),
    makeValidMeasuredRow(3, 'test'),
  ];
  const partialBundle = buildPeteyPlantMeasuredExport(
    smallFixtures.map((f) => f.row),
    smallFixtures.map((f) => f.ledger)
  );

  assert.equal(partialBundle.status, 'blocked_shortfall');
  assert.equal(partialBundle.ready_for_training, false);
  assert.equal(partialBundle.eligible_rows.length, 3);
  assert.equal(partialBundle.partitions.train.household_shortfall, 4);
  assert.equal(partialBundle.partitions.validation.household_shortfall, 4);
  assert.equal(partialBundle.partitions.test.household_shortfall, 4);
  assert.equal(partialBundle.total_household_shortfall, 12);
  assert.equal(partialBundle.snapshot.protocol_frozen, false);
  assert.equal(partialBundle.snapshot.evaluation_approved, false);

  // Exact 15-column header check
  const csvLines = partialBundle.csv_text.trim().split('\n');
  assert.equal(csvLines.length, 4); // 1 header + 3 rows
  const headerCols = csvLines[0].split(',');
  assert.equal(headerCols.length, 15);
  assert.deepEqual(headerCols, [...PETEYPLANT_MEASURED_CSV_COLUMNS]);
  for (const dataLine of csvLines.slice(1)) {
    assert.equal(dataLine.split(',').length, 15);
  }

  // SHA-256 cross-check against Node.js crypto
  const expectedDatasetSha = crypto
    .createHash('sha256')
    .update(partialBundle.csv_text, 'utf8')
    .digest('hex');
  const expectedLedgerSha = crypto
    .createHash('sha256')
    .update(partialBundle.approvals_json_text, 'utf8')
    .digest('hex');

  assert.equal(sha256HexUtf8(partialBundle.csv_text), expectedDatasetSha);
  assert.equal(partialBundle.snapshot.dataset_sha256, expectedDatasetSha);
  assert.equal(partialBundle.snapshot.approval_ledger_sha256, expectedLedgerSha);
  assert.equal(partialBundle.snapshot.row_count, 3);

  // Approval ledger fields match exact 4-field contract
  assert.equal(partialBundle.approvals.length, 3);
  for (const entry of partialBundle.approvals) {
    assert.deepEqual(Object.keys(entry).sort(), [
      'approval_reference',
      'calibration_reference',
      'household_id',
      'sensor_id',
    ]);
  }

  // 2. Full 15-household independent cohort (5 train, 5 validation, 5 test) -> ready
  const fullFixtures = [
    ...Array.from({ length: 5 }, (_, i) => makeValidMeasuredRow(i + 1, 'train')),
    ...Array.from({ length: 5 }, (_, i) => makeValidMeasuredRow(i + 1, 'validation')),
    ...Array.from({ length: 5 }, (_, i) => makeValidMeasuredRow(i + 1, 'test')),
  ];
  const readyBundle = buildPeteyPlantMeasuredExport(
    fullFixtures.map((f) => f.row),
    fullFixtures.map((f) => f.ledger),
    { protocolFrozen: true, reservedCohortId: 'cohort-holdout-v1', evaluationApproved: false }
  );

  assert.equal(readyBundle.status, 'ready');
  assert.equal(readyBundle.ready_for_training, true);
  assert.equal(readyBundle.total_independent_households, 15);
  assert.equal(readyBundle.total_household_shortfall, 0);
  assert.equal(readyBundle.cross_partition_household_overlap.length, 0);
  assert.equal(readyBundle.snapshot.row_count, 15);
  assert.equal(readyBundle.snapshot.protocol_frozen, true);
  assert.equal(readyBundle.snapshot.reserved_cohort_id, 'cohort-holdout-v1');
  assert.equal(readyBundle.snapshot.evaluation_approved, false);

  // 3. Cross-partition household leakage blocks readiness even with >=15 households
  const leakedRow: PeteyPlantMeasuredCandidateRow = {
    ...fullFixtures[0].row,
    observation_id: 'OBS-LEAK-999',
    partition: 'test',
  };
  const leakedBundle = buildPeteyPlantMeasuredExport(
    [...fullFixtures.map((f) => f.row), leakedRow],
    fullFixtures.map((f) => f.ledger)
  );
  assert.equal(leakedBundle.status, 'blocked_shortfall');
  assert.equal(leakedBundle.ready_for_training, false);
  assert.deepEqual(leakedBundle.cross_partition_household_overlap, ['HH-TRAIN-01']);
});

test('GET /api/peteyplant/n8n-contract returns exact 8 research_only workflows with fail-closed defaults', async () => {
  await withDisposableServer({ sqlEnvOverride: {} }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/peteyplant/n8n-contract`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');

    const body = (await res.json()) as {
      ok: boolean;
      release_status: string;
      default_active: boolean;
      ambiguous_post_invariant: string;
      retry_on_ambiguous_post: boolean;
      raw_payload_logged: boolean;
      credentials_embedded: boolean;
      workflow_count: number;
      csv_schema: { column_count: number; columns: string[] };
      workflows: Array<{
        workflow_id: string;
        active: boolean;
        ambiguous_post_policy: string;
        retry_on_ambiguous_post: boolean;
        raw_payload_logged: boolean;
        release_status: string;
      }>;
    };

    assert.equal(body.ok, true);
    assert.equal(body.release_status, 'research_only');
    assert.equal(body.default_active, false);
    assert.equal(body.ambiguous_post_invariant, 'Fail Ambiguous Measured POST');
    assert.equal(body.retry_on_ambiguous_post, false);
    assert.equal(body.raw_payload_logged, false);
    assert.equal(body.credentials_embedded, false);
    assert.equal(body.workflow_count, 8);
    assert.equal(body.csv_schema.column_count, 15);
    assert.deepEqual(body.csv_schema.columns, [...PETEYPLANT_MEASURED_CSV_COLUMNS]);

    const expectedIds = [
      'PeteyFieldForecast01',
      'PeteyEvidenceSub01',
      'PeteyAutomationError01',
      'PeteyLabDryDown01',
      'PeteyOpenDataCatalog01',
      'PeteyTaxonContext01',
      'PeteyReadinessDigest01',
      'PeteyCareTriageAI01',
    ];
    assert.deepEqual(
      body.workflows.map((w) => w.workflow_id),
      expectedIds
    );
    for (const wf of body.workflows) {
      assert.equal(wf.active, false);
      assert.equal(wf.ambiguous_post_policy, 'Fail Ambiguous Measured POST');
      assert.equal(wf.retry_on_ambiguous_post, false);
      assert.equal(wf.raw_payload_logged, false);
      assert.equal(wf.release_status, 'research_only');
    }
  });
});

test('GET /api/peteyplant/export-readiness fails closed with HTTP 503 when SQL unconfigured and returns aggregate readiness when configured', async () => {
  // 1. Unconfigured SQL -> HTTP 503 DATABASE_NOT_CONFIGURED + no-store + zero fabricated rows
  await withDisposableServer({ sqlEnvOverride: {} }, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/peteyplant/export-readiness`);
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = (await res.json()) as {
      ok: boolean;
      code: string;
      readiness_status: string;
      release_status: string;
      ready_for_training: boolean;
      eligible_row_count: number;
      total_household_shortfall: number;
      partitions: Record<string, { household_shortfall: number }>;
      snapshot: { row_count: number; dataset_sha256: string | null };
    };
    assert.equal(body.ok, false);
    assert.equal(body.code, 'DATABASE_NOT_CONFIGURED');
    assert.equal(body.readiness_status, 'missing_export');
    assert.equal(body.release_status, 'research_only');
    assert.equal(body.ready_for_training, false);
    assert.equal(body.eligible_row_count, 0);
    assert.equal(body.total_household_shortfall, 15);
    assert.equal(body.partitions.train.household_shortfall, 5);
    assert.equal(body.partitions.validation.household_shortfall, 5);
    assert.equal(body.partitions.test.household_shortfall, 5);
    assert.equal(body.snapshot.row_count, 0);
    assert.equal(body.snapshot.dataset_sha256, null);
  });

  // 2. Configured SQL provider returning missing_export aggregate readiness (zero private IDs exposed)
  await withDisposableServer(
    {
      sqlEnvOverride: FAKE_SQL_ENV,
      peteyPlantExportReadinessProvider: async () => {
        const emptyBundle = buildPeteyPlantMeasuredExport([], []);
        return buildPeteyPlantExportReadinessSummary(emptyBundle, true);
      },
    },
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/peteyplant/export-readiness`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      const body = (await res.json()) as Record<string, unknown>;
      assert.equal(body.ok, true);
      assert.equal(body.durable, true);
      assert.equal(body.readiness_status, 'missing_export');
      assert.equal(body.release_status, 'research_only');
      assert.equal(body.ready_for_training, false);
      assert.equal(body.eligible_row_count, 0);
      assert.equal('eligible_rows' in body, false);
      assert.equal('rejected_rows' in body, false);
      assert.equal('csv_text' in body, false);
    }
  );
});
