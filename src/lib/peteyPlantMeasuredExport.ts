/**
 * PeteyCare Lab — PeteyPlant & n8n Measured Intake Export + Orchestration Contract
 *
 * Pure, deterministic, fail-closed, framework-independent module (zero Node built-ins)
 * compatible with Node.js, Bun, and browser runtimes.
 *
 * Invariants:
 * 1. Exact 15-column PeteyPlant measured CSV contract.
 * 2. Matching `peteycare-approvals.json` ledger entries (`household_id`, `sensor_id`,
 *    `approval_reference`, `calibration_reference`).
 * 3. Matching `peteycare-snapshot.json` manifest with SHA-256 digests pairing the
 *    exact serialized CSV and approval ledger.
 * 4. Hard fail-closed separation: NEVER exports synthetic, simulation, inferred,
 *    predicted, outdoor, uncalibrated, or unapproved rows as `evidence="measured"` /
 *    `approved_for_training="yes"`.
 * 5. Per-partition independence gate: minimum 5 independent households in each of
 *    `train`, `validation`, and `test` (15 total), zero cross-partition household overlap.
 * 6. 8-workflow n8n orchestration contract with `active: false` defaults,
 *    `"Fail Ambiguous Measured POST"` no-retry invariant, `raw_payload_logged: false`,
 *    and `release_status: "research_only"`.
 */

export const PETEYPLANT_MEASURED_CSV_COLUMNS = [
  'observation_id',
  'household_id',
  'plant_id',
  'sensor_id',
  'recorded_at',
  'partition',
  'evidence',
  'environment',
  'approved_for_training',
  'approval_reference',
  'calibration_reference',
  'watering_since_previous',
  'soil_vwc_pct',
  'temperature_c',
  'relative_humidity_pct',
] as const;

export type PeteyPlantMeasuredCsvColumn = (typeof PETEYPLANT_MEASURED_CSV_COLUMNS)[number];

export const PETEYPLANT_PARTITIONS = ['train', 'validation', 'test'] as const;
export type PeteyPlantPartition = (typeof PETEYPLANT_PARTITIONS)[number];

export const MIN_HOUSEHOLDS_PER_PARTITION = 5;
export const MIN_TOTAL_HOUSEHOLDS = 15;

export interface PeteyCareApprovalLedgerEntry {
  household_id: string;
  sensor_id: string;
  approval_reference: string;
  calibration_reference: string;
}

export interface PeteyPlantMeasuredCandidateRow {
  observation_id: string;
  household_id: string | null | undefined;
  plant_id: string | null | undefined;
  sensor_id: string | null | undefined;
  recorded_at: string | null | undefined;
  partition: string | null | undefined;
  evidence: string | null | undefined;
  environment: string | null | undefined;
  approved_for_training: string | boolean | null | undefined;
  approval_reference: string | null | undefined;
  calibration_reference: string | null | undefined;
  calibration_status?: string | null | undefined;
  watering_since_previous: string | boolean | null | undefined;
  soil_vwc_pct: number | null | undefined;
  temperature_c: number | null | undefined;
  relative_humidity_pct: number | null | undefined;
}

export interface PeteyPlantMeasuredExportRow {
  observation_id: string;
  household_id: string;
  plant_id: string;
  sensor_id: string;
  recorded_at: string;
  partition: PeteyPlantPartition;
  evidence: 'measured';
  environment: 'indoor';
  approved_for_training: 'yes';
  approval_reference: string;
  calibration_reference: string;
  watering_since_previous: 'yes' | 'no' | 'unknown';
  soil_vwc_pct: number;
  temperature_c: number;
  relative_humidity_pct: number;
}

export type PeteyPlantRowRejectionCode =
  | 'NON_MEASURED_EVIDENCE'
  | 'NON_INDOOR_ENVIRONMENT'
  | 'NOT_APPROVED_FOR_TRAINING'
  | 'UNCALIBRATED_SENSOR'
  | 'MISSING_REQUIRED_IDENTIFIER'
  | 'INVALID_TIMESTAMP'
  | 'INVALID_PARTITION'
  | 'MISSING_APPROVAL_OR_CALIBRATION_REFERENCE'
  | 'MISSING_APPROVAL_LEDGER_MATCH'
  | 'INVALID_MEASUREMENT_VALUE'
  | 'DUPLICATE_OBSERVATION_ID';

export interface PeteyPlantRejectedRow {
  observation_id: string;
  reasons: PeteyPlantRowRejectionCode[];
}

export interface PartitionReadinessSummary {
  partition: PeteyPlantPartition;
  eligible_rows: number;
  independent_households: number;
  required_households: number;
  household_shortfall: number;
  ready: boolean;
}

export interface PeteyCareSnapshotManifest {
  snapshot_id: string;
  dataset_sha256: string | null;
  approval_ledger_sha256: string | null;
  row_count: number;
  protocol_frozen: boolean;
  reserved_cohort_id: string | null;
  evaluation_approved: boolean;
}

export type PeteyPlantExportStatus = 'missing_export' | 'blocked_shortfall' | 'ready';

export interface PeteyPlantExportBuildOptions {
  snapshotId?: string;
  reservedCohortId?: string | null;
  protocolFrozen?: boolean;
  evaluationApproved?: boolean;
}

export interface PeteyPlantMeasuredExportBundle {
  status: PeteyPlantExportStatus;
  release_status: 'research_only';
  ready_for_training: boolean;
  columns: readonly PeteyPlantMeasuredCsvColumn[];
  eligible_rows: PeteyPlantMeasuredExportRow[];
  rejected_rows: PeteyPlantRejectedRow[];
  rejection_counts: Record<string, number>;
  cross_partition_household_overlap: string[];
  partitions: Record<PeteyPlantPartition, PartitionReadinessSummary>;
  total_independent_households: number;
  min_households_per_partition: number;
  min_total_households: number;
  total_household_shortfall: number;
  blockers: string[];
  csv_text: string;
  approvals: PeteyCareApprovalLedgerEntry[];
  approvals_json_text: string;
  snapshot: PeteyCareSnapshotManifest;
  snapshot_json_text: string;
}

/**
 * Pure TypeScript FIPS 180-4 SHA-256 (UTF-8 -> lowercase hex).
 * Deterministic across Node.js, Bun, and browser runtimes with zero Node built-ins.
 */
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256HexUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 =
        ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^
        ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^
        (w[i - 15] >>> 3);
      const s1 =
        ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^
        ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^
        (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatNumeric(value: number): string {
  return Number(value.toFixed(4)).toString();
}

function normalizeNonEmpty(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeWateringFlag(value: string | boolean | null | undefined): 'yes' | 'no' | 'unknown' {
  if (value === true) return 'yes';
  if (value === false) return 'no';
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (normalized === 'yes' || normalized === 'true' || normalized === '1') return 'yes';
  if (normalized === 'no' || normalized === 'false' || normalized === '0') return 'no';
  return 'unknown';
}

function ledgerKey(entry: PeteyCareApprovalLedgerEntry): string {
  return [
    entry.household_id.trim(),
    entry.sensor_id.trim(),
    entry.approval_reference.trim(),
    entry.calibration_reference.trim(),
  ].join('\u001f');
}

function isValidIsoTimestamp(value: string): boolean {
  if (!value) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && /^\d{4}-\d{2}-\d{2}T/.test(value);
}

/**
 * Deterministically validates candidate measured rows against the PeteyPlant
 * 15-column CSV schema, `peteycare-approvals.json` ledger, and fail-closed
 * evidence/environment/calibration/household-split invariants.
 */
export function buildPeteyPlantMeasuredExport(
  candidates: readonly PeteyPlantMeasuredCandidateRow[],
  approvalLedger: readonly PeteyCareApprovalLedgerEntry[],
  options: PeteyPlantExportBuildOptions = {}
): PeteyPlantMeasuredExportBundle {
  const validLedgerByKey = new Map<string, PeteyCareApprovalLedgerEntry>();
  for (const rawEntry of approvalLedger) {
    const entry: PeteyCareApprovalLedgerEntry = {
      household_id: normalizeNonEmpty(rawEntry.household_id),
      sensor_id: normalizeNonEmpty(rawEntry.sensor_id),
      approval_reference: normalizeNonEmpty(rawEntry.approval_reference),
      calibration_reference: normalizeNonEmpty(rawEntry.calibration_reference),
    };
    if (
      entry.household_id &&
      entry.sensor_id &&
      entry.approval_reference &&
      entry.calibration_reference
    ) {
      validLedgerByKey.set(ledgerKey(entry), entry);
    }
  }

  const eligibleRows: PeteyPlantMeasuredExportRow[] = [];
  const rejectedRows: PeteyPlantRejectedRow[] = [];
  const rejectionCounts: Record<string, number> = {};
  const seenObservationIds = new Set<string>();
  const matchedLedgerKeys = new Set<string>();

  for (const raw of candidates) {
    const reasons: PeteyPlantRowRejectionCode[] = [];
    const observationId = normalizeNonEmpty(raw.observation_id);
    const householdId = normalizeNonEmpty(raw.household_id);
    const plantId = normalizeNonEmpty(raw.plant_id);
    const sensorId = normalizeNonEmpty(raw.sensor_id);
    const recordedAt = normalizeNonEmpty(raw.recorded_at);
    const partitionRaw = normalizeNonEmpty(raw.partition).toLowerCase();
    const evidenceRaw = normalizeNonEmpty(raw.evidence).toLowerCase();
    const environmentRaw = normalizeNonEmpty(raw.environment).toLowerCase();
    const approvedRaw =
      raw.approved_for_training === true
        ? 'yes'
        : typeof raw.approved_for_training === 'string'
          ? raw.approved_for_training.trim().toLowerCase()
          : 'no';
    const approvalReference = normalizeNonEmpty(raw.approval_reference);
    const calibrationReference = normalizeNonEmpty(raw.calibration_reference);
    const calibrationStatus = normalizeNonEmpty(raw.calibration_status).toLowerCase();

    // Hard fail-closed evidence separation: ONLY `evidence === 'measured'`
    if (evidenceRaw !== 'measured') {
      reasons.push('NON_MEASURED_EVIDENCE');
    }

    // Hard fail-closed indoor-only gate
    if (environmentRaw !== 'indoor') {
      reasons.push('NON_INDOOR_ENVIRONMENT');
    }

    // Hard fail-closed training approval gate
    if (approvedRaw !== 'yes') {
      reasons.push('NOT_APPROVED_FOR_TRAINING');
    }

    // Reject explicitly uncalibrated sensors
    if (calibrationStatus === 'uncalibrated') {
      reasons.push('UNCALIBRATED_SENSOR');
    }

    if (!observationId || !householdId || !plantId || !sensorId) {
      reasons.push('MISSING_REQUIRED_IDENTIFIER');
    } else if (seenObservationIds.has(observationId)) {
      reasons.push('DUPLICATE_OBSERVATION_ID');
    }

    if (!isValidIsoTimestamp(recordedAt)) {
      reasons.push('INVALID_TIMESTAMP');
    }

    const validPartition =
      partitionRaw === 'train' || partitionRaw === 'validation' || partitionRaw === 'test'
        ? (partitionRaw as PeteyPlantPartition)
        : null;
    if (!validPartition) {
      reasons.push('INVALID_PARTITION');
    }

    if (!approvalReference || !calibrationReference) {
      reasons.push('MISSING_APPROVAL_OR_CALIBRATION_REFERENCE');
    } else if (householdId && sensorId) {
      const key = ledgerKey({
        household_id: householdId,
        sensor_id: sensorId,
        approval_reference: approvalReference,
        calibration_reference: calibrationReference,
      });
      if (!validLedgerByKey.has(key)) {
        reasons.push('MISSING_APPROVAL_LEDGER_MATCH');
      }
    }

    const vwcValid =
      typeof raw.soil_vwc_pct === 'number' &&
      Number.isFinite(raw.soil_vwc_pct) &&
      raw.soil_vwc_pct >= 0 &&
      raw.soil_vwc_pct <= 100;
    const tempValid =
      typeof raw.temperature_c === 'number' &&
      Number.isFinite(raw.temperature_c) &&
      raw.temperature_c >= -20 &&
      raw.temperature_c <= 65;
    const rhValid =
      typeof raw.relative_humidity_pct === 'number' &&
      Number.isFinite(raw.relative_humidity_pct) &&
      raw.relative_humidity_pct >= 0 &&
      raw.relative_humidity_pct <= 100;

    if (!vwcValid || !tempValid || !rhValid) {
      reasons.push('INVALID_MEASUREMENT_VALUE');
    }

    if (reasons.length > 0 || !validPartition) {
      rejectedRows.push({
        observation_id: observationId || '(missing_observation_id)',
        reasons,
      });
      for (const reason of reasons) {
        rejectionCounts[reason] = (rejectionCounts[reason] ?? 0) + 1;
      }
      continue;
    }

    seenObservationIds.add(observationId);
    const matchedKey = ledgerKey({
      household_id: householdId,
      sensor_id: sensorId,
      approval_reference: approvalReference,
      calibration_reference: calibrationReference,
    });
    matchedLedgerKeys.add(matchedKey);

    eligibleRows.push({
      observation_id: observationId,
      household_id: householdId,
      plant_id: plantId,
      sensor_id: sensorId,
      recorded_at: new Date(recordedAt).toISOString(),
      partition: validPartition,
      evidence: 'measured',
      environment: 'indoor',
      approved_for_training: 'yes',
      approval_reference: approvalReference,
      calibration_reference: calibrationReference,
      watering_since_previous: normalizeWateringFlag(raw.watering_since_previous),
      soil_vwc_pct: raw.soil_vwc_pct as number,
      temperature_c: raw.temperature_c as number,
      relative_humidity_pct: raw.relative_humidity_pct as number,
    });
  }

  // Canonical deterministic ordering
  eligibleRows.sort((a, b) => {
    return (
      a.partition.localeCompare(b.partition) ||
      a.household_id.localeCompare(b.household_id) ||
      a.plant_id.localeCompare(b.plant_id) ||
      a.recorded_at.localeCompare(b.recorded_at) ||
      a.observation_id.localeCompare(b.observation_id)
    );
  });

  // Per-partition independent household tracking + cross-partition leakage check
  const partitionHouseholds: Record<PeteyPlantPartition, Set<string>> = {
    train: new Set<string>(),
    validation: new Set<string>(),
    test: new Set<string>(),
  };
  const partitionRowCounts: Record<PeteyPlantPartition, number> = {
    train: 0,
    validation: 0,
    test: 0,
  };
  const householdPartitions = new Map<string, Set<PeteyPlantPartition>>();

  for (const row of eligibleRows) {
    partitionRowCounts[row.partition] += 1;
    partitionHouseholds[row.partition].add(row.household_id);
    const set = householdPartitions.get(row.household_id) ?? new Set<PeteyPlantPartition>();
    set.add(row.partition);
    householdPartitions.set(row.household_id, set);
  }

  const crossPartitionOverlap = Array.from(householdPartitions.entries())
    .filter(([, parts]) => parts.size > 1)
    .map(([hh]) => hh)
    .sort();

  const partitions: Record<PeteyPlantPartition, PartitionReadinessSummary> = {
    train: {
      partition: 'train',
      eligible_rows: partitionRowCounts.train,
      independent_households: partitionHouseholds.train.size,
      required_households: MIN_HOUSEHOLDS_PER_PARTITION,
      household_shortfall: Math.max(0, MIN_HOUSEHOLDS_PER_PARTITION - partitionHouseholds.train.size),
      ready: partitionHouseholds.train.size >= MIN_HOUSEHOLDS_PER_PARTITION,
    },
    validation: {
      partition: 'validation',
      eligible_rows: partitionRowCounts.validation,
      independent_households: partitionHouseholds.validation.size,
      required_households: MIN_HOUSEHOLDS_PER_PARTITION,
      household_shortfall: Math.max(
        0,
        MIN_HOUSEHOLDS_PER_PARTITION - partitionHouseholds.validation.size
      ),
      ready: partitionHouseholds.validation.size >= MIN_HOUSEHOLDS_PER_PARTITION,
    },
    test: {
      partition: 'test',
      eligible_rows: partitionRowCounts.test,
      independent_households: partitionHouseholds.test.size,
      required_households: MIN_HOUSEHOLDS_PER_PARTITION,
      household_shortfall: Math.max(0, MIN_HOUSEHOLDS_PER_PARTITION - partitionHouseholds.test.size),
      ready: partitionHouseholds.test.size >= MIN_HOUSEHOLDS_PER_PARTITION,
    },
  };

  const totalIndependentHouseholds = householdPartitions.size;
  const totalHouseholdShortfall = Math.max(0, MIN_TOTAL_HOUSEHOLDS - totalIndependentHouseholds);

  const blockers: string[] = [];
  if (eligibleRows.length === 0) {
    blockers.push(
      'No eligible measured, indoor, calibrated, and ledger-approved rows exist. Zero CSV rows were fabricated.'
    );
  }
  if (crossPartitionOverlap.length > 0) {
    blockers.push(
      `Cross-partition household leakage detected across ${crossPartitionOverlap.length} household(s).`
    );
  }
  for (const part of PETEYPLANT_PARTITIONS) {
    const summary = partitions[part];
    if (summary.household_shortfall > 0) {
      blockers.push(
        `Partition "${part}" needs ${summary.household_shortfall} more independent household(s) (${summary.independent_households}/${summary.required_households}).`
      );
    }
  }
  if (totalHouseholdShortfall > 0) {
    blockers.push(
      `Total independent households below minimum (${totalIndependentHouseholds}/${MIN_TOTAL_HOUSEHOLDS}; shortfall ${totalHouseholdShortfall}).`
    );
  }

  const readyForTraining =
    eligibleRows.length > 0 &&
    crossPartitionOverlap.length === 0 &&
    partitions.train.ready &&
    partitions.validation.ready &&
    partitions.test.ready &&
    totalIndependentHouseholds >= MIN_TOTAL_HOUSEHOLDS;

  const status: PeteyPlantExportStatus =
    eligibleRows.length === 0
      ? 'missing_export'
      : readyForTraining
        ? 'ready'
        : 'blocked_shortfall';

  // Build exact 15-column CSV and matched approval ledger ONLY when eligible rows > 0
  let csvText = '';
  let matchedApprovals: PeteyCareApprovalLedgerEntry[] = [];
  let approvalsJsonText = '[]\n';
  let datasetSha256: string | null = null;
  let approvalLedgerSha256: string | null = null;

  if (eligibleRows.length > 0) {
    const headerLine = PETEYPLANT_MEASURED_CSV_COLUMNS.join(',');
    const dataLines = eligibleRows.map((row) =>
      [
        escapeCsvCell(row.observation_id),
        escapeCsvCell(row.household_id),
        escapeCsvCell(row.plant_id),
        escapeCsvCell(row.sensor_id),
        escapeCsvCell(row.recorded_at),
        escapeCsvCell(row.partition),
        escapeCsvCell(row.evidence),
        escapeCsvCell(row.environment),
        escapeCsvCell(row.approved_for_training),
        escapeCsvCell(row.approval_reference),
        escapeCsvCell(row.calibration_reference),
        escapeCsvCell(row.watering_since_previous),
        formatNumeric(row.soil_vwc_pct),
        formatNumeric(row.temperature_c),
        formatNumeric(row.relative_humidity_pct),
      ].join(',')
    );
    csvText = `${headerLine}\n${dataLines.join('\n')}\n`;
    datasetSha256 = sha256HexUtf8(csvText);

    matchedApprovals = Array.from(matchedLedgerKeys)
      .map((k) => validLedgerByKey.get(k)!)
      .sort(
        (a, b) =>
          a.household_id.localeCompare(b.household_id) ||
          a.sensor_id.localeCompare(b.sensor_id) ||
          a.approval_reference.localeCompare(b.approval_reference) ||
          a.calibration_reference.localeCompare(b.calibration_reference)
      );
    approvalsJsonText = `${JSON.stringify(matchedApprovals, null, 2)}\n`;
    approvalLedgerSha256 = sha256HexUtf8(approvalsJsonText);
  }

  const snapshotId =
    normalizeNonEmpty(options.snapshotId) ||
    (datasetSha256 ? `peteycare-measured-${datasetSha256.slice(0, 12)}` : 'peteycare-measured-missing');

  const snapshot: PeteyCareSnapshotManifest = {
    snapshot_id: snapshotId,
    dataset_sha256: datasetSha256,
    approval_ledger_sha256: approvalLedgerSha256,
    row_count: eligibleRows.length,
    protocol_frozen: readyForTraining ? Boolean(options.protocolFrozen) : false,
    reserved_cohort_id:
      eligibleRows.length > 0
        ? options.reservedCohortId !== undefined
          ? options.reservedCohortId
          : 'test-holdout-cohort'
        : null,
    evaluation_approved: readyForTraining ? Boolean(options.evaluationApproved) : false,
  };

  const snapshotJsonText = `${JSON.stringify(snapshot, null, 2)}\n`;

  return {
    status,
    release_status: 'research_only',
    ready_for_training: readyForTraining,
    columns: PETEYPLANT_MEASURED_CSV_COLUMNS,
    eligible_rows: eligibleRows,
    rejected_rows: rejectedRows,
    rejection_counts: rejectionCounts,
    cross_partition_household_overlap: crossPartitionOverlap,
    partitions,
    total_independent_households: totalIndependentHouseholds,
    min_households_per_partition: MIN_HOUSEHOLDS_PER_PARTITION,
    min_total_households: MIN_TOTAL_HOUSEHOLDS,
    total_household_shortfall: totalHouseholdShortfall,
    blockers,
    csv_text: csvText,
    approvals: matchedApprovals,
    approvals_json_text: approvalsJsonText,
    snapshot,
    snapshot_json_text: snapshotJsonText,
  };
}

/**
 * Privacy-safe aggregate readiness summary returned by GET /api/peteyplant/export-readiness.
 * Contains ZERO private household/plant/sensor IDs, notes, or raw row payloads.
 */
export interface PeteyPlantExportReadinessPayload {
  ok: true;
  durable: boolean;
  readiness_status: PeteyPlantExportStatus;
  release_status: 'research_only';
  ready_for_training: boolean;
  csv_column_count: number;
  csv_columns: readonly PeteyPlantMeasuredCsvColumn[];
  eligible_row_count: number;
  rejected_row_count: number;
  rejection_counts: Record<string, number>;
  cross_partition_overlap_count: number;
  total_independent_households: number;
  min_households_per_partition: number;
  min_total_households: number;
  total_household_shortfall: number;
  partitions: Record<PeteyPlantPartition, PartitionReadinessSummary>;
  snapshot: PeteyCareSnapshotManifest;
  blockers: string[];
  evidence_separation_note: string;
}

export function buildPeteyPlantExportReadinessSummary(
  bundle: PeteyPlantMeasuredExportBundle,
  durable: boolean
): PeteyPlantExportReadinessPayload {
  return {
    ok: true,
    durable,
    readiness_status: bundle.status,
    release_status: 'research_only',
    ready_for_training: bundle.ready_for_training,
    csv_column_count: bundle.columns.length,
    csv_columns: bundle.columns,
    eligible_row_count: bundle.eligible_rows.length,
    rejected_row_count: bundle.rejected_rows.length,
    rejection_counts: bundle.rejection_counts,
    cross_partition_overlap_count: bundle.cross_partition_household_overlap.length,
    total_independent_households: bundle.total_independent_households,
    min_households_per_partition: bundle.min_households_per_partition,
    min_total_households: bundle.min_total_households,
    total_household_shortfall: bundle.total_household_shortfall,
    partitions: bundle.partitions,
    snapshot: bundle.snapshot,
    blockers: bundle.blockers,
    evidence_separation_note:
      'Local simulator trajectories remain tagged "simulation" and are hard-blocked from measured PeteyPlant exports.',
  };
}

// ============================================================================
// PeteyPlant 8-Workflow n8n Orchestration Contract (Fail-Closed, Research-Only)
// ============================================================================

export interface PeteyPlantN8nWorkflowSpec {
  workflow_id: string;
  role: string;
  direction: 'intake' | 'audit' | 'reference' | 'digest' | 'triage' | 'error_handling';
  active: false;
  ambiguous_post_policy: 'Fail Ambiguous Measured POST';
  retry_on_ambiguous_post: false;
  raw_payload_logged: false;
  release_status: 'research_only';
  evidence_scope: 'measured_only' | 'metadata_only' | 'open_reference' | 'triage_proposal_only';
}

export interface PeteyPlantN8nOrchestrationContract {
  ok: true;
  contract_version: string;
  release_status: 'research_only';
  default_active: false;
  ambiguous_post_invariant: 'Fail Ambiguous Measured POST';
  retry_on_ambiguous_post: false;
  raw_payload_logged: false;
  credentials_embedded: false;
  workflow_count: number;
  csv_schema: {
    column_count: number;
    columns: readonly PeteyPlantMeasuredCsvColumn[];
    approvals_file: 'peteycare-approvals.json';
    approvals_fields: readonly [
      'household_id',
      'sensor_id',
      'approval_reference',
      'calibration_reference',
    ];
    snapshot_file: 'peteycare-snapshot.json';
    snapshot_fields: readonly [
      'snapshot_id',
      'dataset_sha256',
      'approval_ledger_sha256',
      'row_count',
      'protocol_frozen',
      'reserved_cohort_id',
      'evaluation_approved',
    ];
    min_households_per_partition: number;
    min_total_households: number;
  };
  workflows: readonly PeteyPlantN8nWorkflowSpec[];
}

export const PETEYPLANT_N8N_WORKFLOWS: readonly PeteyPlantN8nWorkflowSpec[] = [
  {
    workflow_id: 'PeteyFieldForecast01',
    role: 'Scheduled dry-down forecast readiness check against approved measured indoor cohorts only.',
    direction: 'audit',
    active: false,
    ambiguous_post_policy: 'Fail Ambiguous Measured POST',
    retry_on_ambiguous_post: false,
    raw_payload_logged: false,
    release_status: 'research_only',
    evidence_scope: 'measured_only',
  },
  {
    workflow_id: 'PeteyEvidenceSub01',
    role: 'Measured sensor & gravimetric evidence submission gate; aborts on ambiguous POST without blind retry.',
    direction: 'intake',
    active: false,
    ambiguous_post_policy: 'Fail Ambiguous Measured POST',
    retry_on_ambiguous_post: false,
    raw_payload_logged: false,
    release_status: 'research_only',
    evidence_scope: 'measured_only',
  },
  {
    workflow_id: 'PeteyAutomationError01',
    role: 'Sanitized automation error router logging structured failure codes without raw payloads or secrets.',
    direction: 'error_handling',
    active: false,
    ambiguous_post_policy: 'Fail Ambiguous Measured POST',
    retry_on_ambiguous_post: false,
    raw_payload_logged: false,
    release_status: 'research_only',
    evidence_scope: 'metadata_only',
  },
  {
    workflow_id: 'PeteyLabDryDown01',
    role: 'Controlled lab dry-down telemetry ingestion strictly separated from browser simulation trajectories.',
    direction: 'intake',
    active: false,
    ambiguous_post_policy: 'Fail Ambiguous Measured POST',
    retry_on_ambiguous_post: false,
    raw_payload_logged: false,
    release_status: 'research_only',
    evidence_scope: 'measured_only',
  },
  {
    workflow_id: 'PeteyOpenDataCatalog01',
    role: 'Read-only rights & license status synchronization for GBIF, iNaturalist, Pl@ntNet, TRY, and GRooT.',
    direction: 'reference',
    active: false,
    ambiguous_post_policy: 'Fail Ambiguous Measured POST',
    retry_on_ambiguous_post: false,
    raw_payload_logged: false,
    release_status: 'research_only',
    evidence_scope: 'open_reference',
  },
  {
    workflow_id: 'PeteyTaxonContext01',
    role: 'Kew POWO accepted-name and petey-lens-1 taxonomy lookup without mutating human ground truth.',
    direction: 'reference',
    active: false,
    ambiguous_post_policy: 'Fail Ambiguous Measured POST',
    retry_on_ambiguous_post: false,
    raw_payload_logged: false,
    release_status: 'research_only',
    evidence_scope: 'open_reference',
  },
  {
    workflow_id: 'PeteyReadinessDigest01',
    role: 'Aggregate household-partition shortfall digest (train/validation/test >= 5 each, 15 total) without PII.',
    direction: 'digest',
    active: false,
    ambiguous_post_policy: 'Fail Ambiguous Measured POST',
    retry_on_ambiguous_post: false,
    raw_payload_logged: false,
    release_status: 'research_only',
    evidence_scope: 'metadata_only',
  },
  {
    workflow_id: 'PeteyCareTriageAI01',
    role: 'Proposal-only symptom & care triage helper; hard-blocked from approving training labels or diagnoses.',
    direction: 'triage',
    active: false,
    ambiguous_post_policy: 'Fail Ambiguous Measured POST',
    retry_on_ambiguous_post: false,
    raw_payload_logged: false,
    release_status: 'research_only',
    evidence_scope: 'triage_proposal_only',
  },
] as const;

export function buildPeteyPlantN8nContract(): PeteyPlantN8nOrchestrationContract {
  return {
    ok: true,
    contract_version: 'peteyplant-n8n-v1',
    release_status: 'research_only',
    default_active: false,
    ambiguous_post_invariant: 'Fail Ambiguous Measured POST',
    retry_on_ambiguous_post: false,
    raw_payload_logged: false,
    credentials_embedded: false,
    workflow_count: PETEYPLANT_N8N_WORKFLOWS.length,
    csv_schema: {
      column_count: PETEYPLANT_MEASURED_CSV_COLUMNS.length,
      columns: PETEYPLANT_MEASURED_CSV_COLUMNS,
      approvals_file: 'peteycare-approvals.json',
      approvals_fields: [
        'household_id',
        'sensor_id',
        'approval_reference',
        'calibration_reference',
      ],
      snapshot_file: 'peteycare-snapshot.json',
      snapshot_fields: [
        'snapshot_id',
        'dataset_sha256',
        'approval_ledger_sha256',
        'row_count',
        'protocol_frozen',
        'reserved_cohort_id',
        'evaluation_approved',
      ],
      min_households_per_partition: MIN_HOUSEHOLDS_PER_PARTITION,
      min_total_households: MIN_TOTAL_HOUSEHOLDS,
    },
    workflows: PETEYPLANT_N8N_WORKFLOWS,
  };
}
