import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { safeFetchJson } from '../../lib/safeJsonFetch';
import {
  buildPeteyPlantN8nContract,
  MIN_HOUSEHOLDS_PER_PARTITION,
  MIN_TOTAL_HOUSEHOLDS,
  PETEYPLANT_MEASURED_CSV_COLUMNS,
  PETEYPLANT_PARTITIONS,
  type PeteyPlantExportReadinessPayload,
  type PeteyPlantN8nOrchestrationContract,
} from '../../lib/peteyPlantMeasuredExport';
import { triggerTextDownload } from '../../store/datasetDb';

interface ExportUnavailableState {
  code: string;
  message: string;
  retryable: boolean;
  readinessSnapshot?: Partial<PeteyPlantExportReadinessPayload> | null;
}

export const PeteyPlantMeasuredExportGatePanel: React.FC = () => {
  const [readiness, setReadiness] = useState<PeteyPlantExportReadinessPayload | null>(null);
  const [readinessIssue, setReadinessIssue] = useState<ExportUnavailableState | null>(null);
  const [contract, setContract] = useState<PeteyPlantN8nOrchestrationContract>(() =>
    buildPeteyPlantN8nContract()
  );
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  const loadGateStatus = useCallback(async () => {
    setLoading(true);
    setReadinessIssue(null);
    try {
      const [readinessRes, contractRes] = await Promise.all([
        safeFetchJson<PeteyPlantExportReadinessPayload>('/api/peteyplant/export-readiness'),
        safeFetchJson<PeteyPlantN8nOrchestrationContract>('/api/peteyplant/n8n-contract'),
      ]);

      if (contractRes.ok && contractRes.data && Array.isArray(contractRes.data.workflows)) {
        setContract(contractRes.data);
      }

      if (readinessRes.ok && readinessRes.data && readinessRes.data.ok) {
        setReadiness(readinessRes.data);
      } else if (!readinessRes.ok) {
        setReadiness(null);
        const partialData =
          readinessRes.data && typeof readinessRes.data === 'object'
            ? (readinessRes.data as Partial<PeteyPlantExportReadinessPayload>)
            : null;
        setReadinessIssue({
          code: readinessRes.code,
          message: readinessRes.error,
          retryable: readinessRes.retryable,
          readinessSnapshot: partialData,
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGateStatus();
  }, [loadGateStatus]);

  const exportableContractManifest = useMemo(() => {
    const manifest = {
      generated_at: new Date().toISOString(),
      release_status: 'research_only',
      evidence_boundary: {
        measured_export_only: true,
        local_simulator_tag: 'simulation',
        synthetic_or_unapproved_export_allowed: false,
      },
      readiness: readiness
        ? {
            durable: readiness.durable,
            readiness_status: readiness.readiness_status,
            ready_for_training: readiness.ready_for_training,
            eligible_row_count: readiness.eligible_row_count,
            rejected_row_count: readiness.rejected_row_count,
            total_independent_households: readiness.total_independent_households,
            min_households_per_partition: readiness.min_households_per_partition,
            min_total_households: readiness.min_total_households,
            total_household_shortfall: readiness.total_household_shortfall,
            partitions: readiness.partitions,
            snapshot: readiness.snapshot,
            blockers: readiness.blockers,
          }
        : {
            durable: false,
            unavailable_code: readinessIssue?.code ?? 'UNAVAILABLE',
            readiness_status: readinessIssue?.readinessSnapshot?.readiness_status ?? 'missing_export',
            ready_for_training: false,
            eligible_row_count: null,
            min_households_per_partition: MIN_HOUSEHOLDS_PER_PARTITION,
            min_total_households: MIN_TOTAL_HOUSEHOLDS,
            partitions: readinessIssue?.readinessSnapshot?.partitions ?? null,
            snapshot: readinessIssue?.readinessSnapshot?.snapshot ?? null,
            blockers: readinessIssue?.readinessSnapshot?.blockers ?? [
              readinessIssue?.message ?? 'Readiness state unavailable.',
            ],
          },
      n8n_orchestration_contract: contract,
    };
    return `${JSON.stringify(manifest, null, 2)}\n`;
  }, [readiness, readinessIssue, contract]);

  const handleCopyContract = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(exportableContractManifest);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted iframe; download button remains available
    }
  }, [exportableContractManifest]);

  const handleDownloadContract = useCallback(() => {
    triggerTextDownload(
      'peteyplant-measured-export-contract.json',
      exportableContractManifest,
      'application/json'
    );
  }, [exportableContractManifest]);

  const statusTone = readiness?.ready_for_training
    ? 'border-[#2D6A4F] bg-[#EAF3EE] text-[#173A2B]'
    : readinessIssue
      ? 'border-[#C97B73] bg-[#FBE4DF] text-[#7D1D18]'
      : 'border-[#D9BE82] bg-[#FAF4E4] text-[#5C3706]';

  const statusLabel = loading
    ? 'Checking measured gate…'
    : readiness?.ready_for_training
      ? 'Ready · Measured Export Verified'
      : readiness
        ? readiness.readiness_status === 'missing_export'
          ? 'Blocked · Missing Measured Export'
          : 'Blocked · Household Shortfall'
        : `Unavailable · ${readinessIssue?.code ?? 'OFFLINE'}`;

  const effectivePartitions = readiness?.partitions ?? readinessIssue?.readinessSnapshot?.partitions ?? null;
  const effectiveSnapshot = readiness?.snapshot ?? readinessIssue?.readinessSnapshot?.snapshot ?? null;
  const effectiveBlockers = readiness?.blockers ?? readinessIssue?.readinessSnapshot?.blockers ?? [];

  return (
    <section
      data-testid="peteyplant-export-gate-panel"
      className="w-full min-w-0 col-span-full wf-cartoon-card rounded-2xl p-4 sm:p-5 space-y-4 bg-[#FCFBF8]"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E5E6DF] pb-4 w-full min-w-0">
        <div className="flex-1 basis-[280px] min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 type-meta font-semibold text-[#1E4332] max-w-full">
              <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>PeteyPlant Measured Contract · 15-Column CSV + Ledger + Snapshot</span>
            </span>
            <span className="rounded-md border border-[#CFCBC0] bg-[#F3F1EA] px-2 py-0.5 type-data text-[11px] font-semibold text-[#334138] whitespace-nowrap">
              release_status: {contract.release_status}
            </span>
            <span className="rounded-md border border-[#DFC28B] bg-[#FBF0D9] px-2 py-0.5 type-data text-[11px] font-semibold text-[#5C3706]">
              local simulator: simulation (blocked from measured export)
            </span>
          </div>
          <h2 className="type-section-title text-[#141E18] break-words">
            PeteyPlant n8n Intake &amp; Measured Export Gate
          </h2>
          <p className="type-body text-[#425048] max-w-3xl">
            Fail-closed gate separating verified indoor calibrated{' '}
            <code className="type-data text-[12px]">evidence=&quot;measured&quot;</code> +{' '}
            <code className="type-data text-[12px]">approved_for_training=&quot;yes&quot;</code>{' '}
            cohorts from local <code className="type-data text-[12px]">simulation</code> trajectories
            and unapproved rows. Minimum {MIN_HOUSEHOLDS_PER_PARTITION} independent households per
            partition ({MIN_TOTAL_HOUSEHOLDS} total).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 max-w-full min-w-0">
          <span
            data-testid="peteyplant-gate-status-badge"
            className={`inline-flex items-center gap-1.5 rounded-xl border-2 px-3 py-1.5 type-meta font-semibold max-w-full ${statusTone}`}
          >
            {readiness?.ready_for_training ? (
              <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span className="break-words">{statusLabel}</span>
          </span>
          <button
            type="button"
            data-testid="peteyplant-gate-retry-btn"
            onClick={() => void loadGateStatus()}
            disabled={loading}
            className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg type-label cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
            <span>Retry</span>
          </button>
          <button
            type="button"
            data-testid="peteyplant-contract-copy-btn"
            onClick={() => void handleCopyContract()}
            className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg type-label cursor-pointer shrink-0 whitespace-nowrap"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 shrink-0 text-[#1E4332]" />
            ) : (
              <Copy className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{copied ? 'Copied' : 'Copy contract'}</span>
          </button>
          <button
            type="button"
            data-testid="peteyplant-contract-download-btn"
            onClick={handleDownloadContract}
            className="mac-button-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg type-label cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Download JSON</span>
          </button>
        </div>
      </div>

      {/* Structured Unavailable Notice (HTTP 503 DATABASE_NOT_CONFIGURED or HTML warming interstitial) */}
      {readinessIssue && (
        <div
          role="status"
          data-testid="peteyplant-gate-unavailable-banner"
          className="rounded-xl border border-[#E4B4AB] bg-[#FBE4DF] px-4 py-3 type-body text-[#7D1D18] flex flex-wrap items-center justify-between gap-3 w-full min-w-0"
        >
          <div className="flex items-start gap-2 flex-1 basis-[240px] min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="min-w-0 break-words">
              <code className="type-data text-[12px] font-semibold mr-1.5">
                {readinessIssue.code}
              </code>
              {readinessIssue.message} Real measured counts remain unavailable (no placeholder CSV
              rows were generated).
            </span>
          </div>
          {readinessIssue.retryable && (
            <button
              type="button"
              onClick={() => void loadGateStatus()}
              disabled={loading}
              className="underline type-label text-[#7D1D18] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Real Measured Counts & Per-Partition Shortfalls (Never Simulated Counts) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-xl border border-[#DCDFD5] bg-white p-3.5">
          <p className="type-meta font-semibold text-[#425048]">Eligible measured rows</p>
          <p className="mt-1 type-kpi text-[22px] text-[#141E18]">
            {readiness ? readiness.eligible_row_count : '—'}
          </p>
          <p className="type-meta mt-0.5 text-[#5A685E]">
            {readiness
              ? `${readiness.rejected_row_count} rejected by gate`
              : 'Unavailable until DB responds'}
          </p>
        </div>

        <div className="rounded-xl border border-[#DCDFD5] bg-white p-3.5">
          <p className="type-meta font-semibold text-[#425048]">Total households</p>
          <p className="mt-1 type-kpi text-[22px] text-[#141E18]">
            {readiness
              ? `${readiness.total_independent_households}/${MIN_TOTAL_HOUSEHOLDS}`
              : `—/${MIN_TOTAL_HOUSEHOLDS}`}
          </p>
          <p className="type-meta mt-0.5 text-[#5A685E]">
            {readiness
              ? `Shortfall: ${readiness.total_household_shortfall}`
              : `Min ${MIN_TOTAL_HOUSEHOLDS} independent`}
          </p>
        </div>

        {PETEYPLANT_PARTITIONS.map((part) => {
          const summary = effectivePartitions?.[part];
          const countDisplay =
            readiness && summary
              ? `${summary.independent_households}/${summary.required_households}`
              : `—/${MIN_HOUSEHOLDS_PER_PARTITION}`;
          const shortfallDisplay =
            readiness && summary
              ? summary.household_shortfall > 0
                ? `Shortfall ${summary.household_shortfall} · ${summary.eligible_rows} rows`
                : `Ready · ${summary.eligible_rows} rows`
              : `Requires ≥${MIN_HOUSEHOLDS_PER_PARTITION} households`;
          return (
            <div key={part} className="rounded-xl border border-[#DCDFD5] bg-white p-3.5">
              <p className="type-meta font-semibold text-[#425048] capitalize">{part} partition</p>
              <p className="mt-1 type-kpi text-[22px] text-[#141E18]">{countDisplay}</p>
              <p className="type-meta mt-0.5 text-[#5A685E]">{shortfallDisplay}</p>
            </div>
          );
        })}
      </div>

      {/* Snapshot & Schema Contract Pairing */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 w-full min-w-0">
        <div className="min-w-0 rounded-xl border border-[#DCDFD5] bg-white p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="type-label text-[#141E18]">CSV / Ledger / Snapshot Contract</p>
            <span className="type-data text-[12px] text-[#425048] shrink-0">
              {PETEYPLANT_MEASURED_CSV_COLUMNS.length} columns
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 type-meta text-[#334138]">
            <div className="min-w-0 break-words">
              <span className="text-[#5A685E]">snapshot_id:</span>{' '}
              <code className="type-data text-[12px] break-all">
                {effectiveSnapshot?.snapshot_id ?? 'peteycare-measured-missing'}
              </code>
            </div>
            <div className="min-w-0">
              <span className="text-[#5A685E]">row_count:</span>{' '}
              <code className="type-data text-[12px]">
                {readiness ? readiness.snapshot.row_count : '—'}
              </code>
            </div>
            <div>
              <span className="text-[#5A685E]">dataset_sha256:</span>{' '}
              <code className="type-data text-[12px]">
                {effectiveSnapshot?.dataset_sha256
                  ? `${effectiveSnapshot.dataset_sha256.slice(0, 12)}…`
                  : 'null (blocked)'}
              </code>
            </div>
            <div>
              <span className="text-[#5A685E]">approval_ledger_sha256:</span>{' '}
              <code className="type-data text-[12px]">
                {effectiveSnapshot?.approval_ledger_sha256
                  ? `${effectiveSnapshot.approval_ledger_sha256.slice(0, 12)}…`
                  : 'null (blocked)'}
              </code>
            </div>
            <div>
              <span className="text-[#5A685E]">protocol_frozen:</span>{' '}
              <code className="type-data text-[12px]">
                {String(Boolean(effectiveSnapshot?.protocol_frozen))}
              </code>
            </div>
            <div>
              <span className="text-[#5A685E]">evaluation_approved:</span>{' '}
              <code className="type-data text-[12px]">
                {String(Boolean(effectiveSnapshot?.evaluation_approved))}
              </code>
            </div>
          </div>
          {effectiveBlockers.length > 0 && (
            <ul className="pt-2 border-t border-[#ECECE5] space-y-1 type-meta text-[#5C3706] list-disc pl-4">
              {effectiveBlockers.map((blocker, idx) => (
                <li key={idx}>{blocker}</li>
              ))}
            </ul>
          )}
        </div>

        {/* 8-Workflow n8n Orchestration Safety Invariants */}
        <div className="rounded-xl border border-[#DCDFD5] bg-white p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="type-label text-[#141E18]">
              n8n Orchestration Safety Contract ({contract.workflow_count} workflows)
            </p>
            <span className="type-data text-[11px] font-semibold text-[#1E4332]">
              active: false · raw_payload_logged: false
            </span>
          </div>
          <p className="type-meta text-[#425048]">
            Ambiguous POST invariant:{' '}
            <code className="type-data text-[12px] font-semibold text-[#141E18]">
              {contract.ambiguous_post_invariant}
            </code>{' '}
            (retry_on_ambiguous_post: <code className="type-data text-[12px]">false</code>).
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
            {contract.workflows.map((wf) => (
              <div
                key={wf.workflow_id}
                className="rounded-lg border border-[#E5E6DF] bg-[#FAF9F5] px-2.5 py-2"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <code className="type-data text-[12px] font-semibold text-[#141E18] truncate">
                    {wf.workflow_id}
                  </code>
                  <span className="type-data text-[10px] text-[#5A685E] shrink-0">
                    active: {String(wf.active)}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-[#4F5D53] line-clamp-2">
                  {wf.role}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
