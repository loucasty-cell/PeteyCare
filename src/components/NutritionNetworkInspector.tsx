import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  Layers,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  NUTRITION_RISK_FEATURE_GROUPS,
  type NutritionNetworkArtifactView,
} from '../engine/nutritionRiskContract';

interface NutritionNetworkInspectorProps {
  artifact: NutritionNetworkArtifactView;
}

function shortHash(hash: string | null): string {
  if (!hash) return '—';
  return `sha256:${hash.slice(0, 12)}…`;
}

function formatMetric(value: number | null, digits = 3): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return value.toFixed(digits);
}

/**
 * Accessible React + SVG Network Inspector for Model Runs → Network tab.
 * Zero WebGL dependency. Never invents weights, activations, feature importance, or scores on failed/waiting runs.
 */
export const NutritionNetworkInspector: React.FC<NutritionNetworkInspectorProps> = ({
  artifact,
}) => {
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [showVerifiedTrace, setShowVerifiedTrace] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handler = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  // Decorative flow highlight ONLY when a real running/evaluated artifact exists and reduced motion is off
  const allowMotion =
    !reducedMotion && (artifact.status === 'running' || artifact.hasEvaluatedOutput);

  const statusTone =
    artifact.status === 'evaluated'
      ? 'border-[#2D6A4F] bg-[#EAF3EE] text-[#173A2B]'
      : artifact.status === 'failed' || artifact.status === 'blocked'
        ? 'border-[#C96B63] bg-[#FDF1F0] text-[#7E1F1A]'
        : 'border-[#D9BE82] bg-[#FAF4E4] text-[#613C08]';

  const connectorColor = artifact.hasEvaluatedOutput
    ? '#1E6B4B'
    : artifact.status === 'running'
      ? '#B4690E'
      : '#9DA79F';

  const trace = artifact.verifiedTrace;

  return (
    <div
      className="space-y-4"
      data-testid="network-inspector"
      data-run-status={artifact.status}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
    >
      {/* Top Status & Scope Guard Banner */}
      <div className={`rounded-xl border px-4 py-3 text-xs flex flex-wrap items-start justify-between gap-3 ${statusTone}`}>
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono font-semibold uppercase tracking-wide">
              {artifact.statusLabel}
            </span>
            <span className="font-mono text-[11px] opacity-80">
              status={artifact.status} · backbone={artifact.backbone}
            </span>
          </div>
          <p className="leading-relaxed">
            {artifact.failureReason ??
              'Exploratory Lab risk estimate for adverse follow-up after documented feeding. Deterministic nutrition rules remain authoritative.'}
          </p>
        </div>
        {artifact.comparisonVerdict !== 'unavailable' && (
          <span
            data-testid="network-comparison-verdict"
            className={`shrink-0 rounded-md px-2.5 py-1 font-mono text-[11px] font-semibold border ${
              artifact.comparisonVerdict === 'keep_baseline'
                ? 'border-[#C48B28] bg-[#FFF8E6] text-[#6E4406]'
                : artifact.comparisonVerdict === 'not_enough_evidence'
                  ? 'border-[#9AA49C] bg-[#F4F5F2] text-[#324036]'
                  : 'border-[#2D6A4F] bg-[#E3F3EA] text-[#163D2C]'
            }`}
          >
            {artifact.comparisonVerdict === 'keep_baseline'
              ? 'Keep baseline'
              : artifact.comparisonVerdict === 'not_enough_evidence'
                ? 'Not enough evidence'
                : 'Candidate supported (awaiting review)'}
          </span>
        )}
      </div>

      {/* 3-Column Accessible React + SVG Architecture Flow: INPUT → HIDDEN → OUTPUT */}
      <div className="rounded-xl border border-[#D4D8CE] bg-[#F7F7F3] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E2E4DC]">
          <div>
            <h4 className="font-serif text-base font-medium text-[#162019]">
              Artifact Topology &amp; State Flow (INPUT → HIDDEN → OUTPUT)
            </h4>
            <p className="text-[11px] text-[#4E5C52]">
              Rendered directly from persisted run artifacts. Topology only unless a verified single-case trace is attached.
            </p>
          </div>
          {trace && (
            <button
              type="button"
              onClick={() => setShowVerifiedTrace((prev) => !prev)}
              className="mac-button px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer"
              data-testid="toggle-verified-trace"
            >
              {showVerifiedTrace ? 'Hide verified trace' : `Inspect verified trace (${trace.caseRef})`}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_44px_1fr_44px_1fr] gap-3 items-stretch">
          {/* INPUT CARD */}
          <section
            aria-label="Network input layer"
            data-testid="network-input-card"
            className="rounded-lg border border-[#CFD5C9] bg-white p-3.5 flex flex-col justify-between space-y-3"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#ECEEE7]">
                <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold tracking-wide text-[#1A3A2B]">
                  <Database className="w-3.5 h-3.5" aria-hidden="true" />
                  INPUT
                </span>
                <span className="font-mono text-[11px] text-[#556359]">
                  {artifact.architecture.inputDim !== null
                    ? `${artifact.architecture.inputDim} encoded features`
                    : `${NUTRITION_RISK_FEATURE_GROUPS.length} feature groups`}
                </span>
              </div>

              <div className="space-y-2">
                {NUTRITION_RISK_FEATURE_GROUPS.map((group) => (
                  <div
                    key={group.id}
                    className="rounded-md border border-[#E5E8E0] bg-[#FAFBF8] px-2.5 py-2 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#1C2820]">{group.label}</span>
                      <span className="font-mono text-[10px] text-[#28533E]">{group.provenanceRequired}</span>
                    </div>
                    <p className="font-mono text-[10px] text-[#4C5B50] mt-0.5 break-words">
                      {group.fields.join(', ')}
                    </p>
                    <p className="text-[10px] text-[#5B695F] mt-0.5">{group.unknownHandling}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-md bg-[#F2F4EE] px-2.5 py-2 text-[10px] text-[#435247] leading-relaxed">
              <strong className="font-semibold text-[#1C2820]">Leakage guard:</strong> Decision-time predictors only. Post-feed readings, follow-up fields, IDs, and simulator % are rejected.
            </div>
          </section>

          {/* SVG CONNECTOR 1 (INPUT → HIDDEN) */}
          <div className="hidden lg:flex items-center justify-center" aria-hidden="true">
            <svg width="44" height="120" viewBox="0 0 44 120" className="overflow-visible">
              {[24, 60, 96].map((y) => (
                <path
                  key={y}
                  d={`M 2 ${y} C 18 ${y}, 26 60, 42 60`}
                  fill="none"
                  stroke={connectorColor}
                  strokeWidth={artifact.hasEvaluatedOutput ? 2 : 1.5}
                  strokeDasharray={artifact.hasEvaluatedOutput ? undefined : '4 4'}
                  className={allowMotion ? 'motion-safe:animate-pulse' : undefined}
                />
              ))}
              <polygon points="42,60 35,56 35,64" fill={connectorColor} />
            </svg>
          </div>

          {/* HIDDEN CARD */}
          <section
            aria-label="Network hidden layers"
            data-testid="network-hidden-card"
            className="rounded-lg border border-[#CFD5C9] bg-white p-3.5 flex flex-col justify-between space-y-3"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#ECEEE7]">
                <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold tracking-wide text-[#1A3A2B]">
                  <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                  HIDDEN
                </span>
                <span className="font-mono text-[11px] text-[#556359]">
                  {artifact.architecture.modelKind}
                </span>
              </div>

              {artifact.architecture.hiddenLayers.length > 0 ? (
                <div className="space-y-2">
                  {artifact.architecture.hiddenLayers.map((layer, idx) => (
                    <div
                      key={`${layer.name}-${idx}`}
                      className="rounded-md border border-[#D8E2DC] bg-[#F4F8F5] px-3 py-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-semibold text-[#17281E]">{layer.name}</span>
                        <span className="font-mono text-[11px] text-[#1D513A] font-semibold">
                          {layer.width} units · {layer.activation}
                        </span>
                      </div>
                      {/* Static topology node bar (exact declared unit count, never fake animated weights) */}
                      <div
                        className="flex flex-wrap gap-1"
                        aria-label={`${layer.width} ${layer.activation} units`}
                      >
                        {Array.from({ length: Math.min(layer.width, 32) }).map((_, unitIdx) => (
                          <span
                            key={unitIdx}
                            className={`w-2 h-2 rounded-full ${
                              artifact.hasEvaluatedOutput
                                ? 'bg-[#216447]'
                                : artifact.status === 'failed'
                                  ? 'bg-[#C47C76]'
                                  : 'bg-[#A6B2A9]'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                  {artifact.architecture.parameterCount !== null && (
                    <p className="font-mono text-[11px] text-[#4C5B50]">
                      Trainable parameters: {artifact.architecture.parameterCount.toLocaleString()}
                    </p>
                  )}
                </div>
              ) : artifact.architecture.modelKind === 'logistic_regression' ? (
                <div className="rounded-md border border-[#E2E5DC] bg-[#FAFBF8] p-3 text-xs text-[#3C4B40] space-y-1">
                  <p className="font-semibold text-[#1B261E]">Linear baseline (0 hidden layers)</p>
                  <p className="text-[11px] leading-relaxed">
                    L2-regularized logistic regression maps standardized decision-time features directly to 1 logit.
                  </p>
                </div>
              ) : (
                <div className="rounded-md border border-[#E2E5DC] bg-[#FAFBF8] p-3 text-xs text-[#4C5B50] space-y-1">
                  <p className="font-semibold text-[#1B261E]">No hidden-layer artifact loaded</p>
                  <p className="text-[11px] leading-relaxed">
                    Layer widths and activations appear only from a registered architecture spec or verified worker artifact.
                  </p>
                </div>
              )}

              {showVerifiedTrace && trace && (
                <div
                  className="rounded-md border border-[#C7D7CE] bg-[#F2F7F4] p-2.5 space-y-2 text-[11px]"
                  data-testid="verified-trace-panel"
                >
                  <p className="font-semibold text-[#183829]">
                    Verified single-case trace · {trace.caseRef}
                  </p>
                  <p className="rounded bg-[#FFF8E6] border border-[#E1C88A] px-2 py-1 text-[10px] font-semibold text-[#664107]">
                    {trace.nonExplanationDisclaimer}
                  </p>
                  {trace.hiddenLayers.map((hl) => {
                    const activeCount = hl.values.filter((v) => v > 0).length;
                    const maxVal = hl.values.length > 0 ? Math.max(...hl.values) : 0;
                    return (
                      <div key={hl.layerName} className="font-mono text-[10px] text-[#2B3D32]">
                        {hl.layerName} ({hl.width} {hl.activation}): {activeCount}/{hl.values.length} active · max {maxVal.toFixed(3)}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-md bg-[#F2F4EE] px-2.5 py-2 text-[10px] text-[#435247] leading-relaxed">
              {trace
                ? 'Hidden activations are not explanations and are not nutrient measurements.'
                : 'Topology view only — no fabricated weights, moving values, or invented feature importance.'}
            </div>
          </section>

          {/* SVG CONNECTOR 2 (HIDDEN → OUTPUT) */}
          <div className="hidden lg:flex items-center justify-center" aria-hidden="true">
            <svg width="44" height="120" viewBox="0 0 44 120" className="overflow-visible">
              <path
                d="M 2 60 C 18 60, 26 60, 42 60"
                fill="none"
                stroke={connectorColor}
                strokeWidth={artifact.hasEvaluatedOutput ? 2.5 : 1.5}
                strokeDasharray={artifact.hasEvaluatedOutput ? undefined : '4 4'}
                className={allowMotion ? 'motion-safe:animate-pulse' : undefined}
              />
              <polygon points="42,60 35,56 35,64" fill={connectorColor} />
            </svg>
          </div>

          {/* OUTPUT CARD */}
          <section
            aria-label="Network output and calibration"
            data-testid="network-output-card"
            className="rounded-lg border border-[#CFD5C9] bg-white p-3.5 flex flex-col justify-between space-y-3"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#ECEEE7]">
                <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold tracking-wide text-[#1A3A2B]">
                  <Cpu className="w-3.5 h-3.5" aria-hidden="true" />
                  OUTPUT
                </span>
                <span className="font-mono text-[11px] text-[#556359]">
                  {artifact.architecture.outputActivation}
                </span>
              </div>

              {!artifact.hasEvaluatedOutput ? (
                <div
                  data-testid="network-output-unavailable"
                  className="rounded-md border border-[#E2CFCB] bg-[#FDF6F5] p-3 space-y-1.5 text-xs"
                >
                  <div className="flex items-center gap-1.5 font-semibold text-[#7A201B]">
                    {artifact.status === 'failed' ? (
                      <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>No calibrated risk score available</span>
                  </div>
                  <p className="text-[11px] text-[#573432] leading-relaxed">
                    Current state: <strong className="font-mono">{artifact.status}</strong>. Outputs remain unavailable until a trusted worker submits verified artifact hashes and a locked holdout evaluation report.
                  </p>
                </div>
              ) : (
                <div data-testid="network-output-evaluated" className="space-y-2.5 text-xs">
                  <div className="rounded-md border border-[#C6DDD0] bg-[#EEF6F1] p-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#173A2B] inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        {artifact.outputSummary.displayBadge}
                      </span>
                      <span className="font-mono text-[10px] text-[#28533E]">
                        {artifact.outputSummary.inferenceStatus}
                      </span>
                    </div>
                    {artifact.holdoutMetrics && (
                      <p className="font-mono text-[11px] text-[#223A2E]">
                        Locked holdout: n={artifact.holdoutMetrics.nSamples} · groups={artifact.holdoutMetrics.nGroups} · adverse={artifact.holdoutMetrics.nAdverse}
                      </p>
                    )}
                  </div>

                  {/* Separate Calibration Section */}
                  <div className="rounded-md border border-[#E2E5DC] bg-[#FAFBF8] p-2.5 space-y-1">
                    <p className="font-mono text-[10px] font-bold uppercase tracking-wide text-[#46564B]">
                      Calibration (separate from discrimination)
                    </p>
                    <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px] text-[#1D2A22]">
                      <div>Brier: {formatMetric(artifact.holdoutMetrics?.brierScore ?? null)}</div>
                      <div>ECE: {formatMetric(artifact.holdoutMetrics?.ece ?? null)}</div>
                      <div>AUROC: {formatMetric(artifact.holdoutMetrics?.auroc ?? null)}</div>
                      <div>PR-AUC: {formatMetric(artifact.holdoutMetrics?.prAuc ?? null)}</div>
                    </div>
                    {artifact.calibration && (
                      <p className="text-[10px] text-[#526056]">
                        {artifact.calibration.method} on {artifact.calibration.fittedOn} (val Brier{' '}
                        {formatMetric(artifact.calibration.valBrierBefore)} →{' '}
                        {formatMetric(artifact.calibration.valBrierAfter)})
                      </p>
                    )}
                  </div>

                  {/* Baseline Comparison */}
                  {artifact.baselineMetrics && (
                    <div className="rounded-md border border-[#E2E5DC] bg-[#FAFBF8] p-2.5 space-y-1">
                      <p className="font-mono text-[10px] font-bold uppercase tracking-wide text-[#46564B]">
                        Baseline comparison (locked holdout)
                      </p>
                      <p className="font-mono text-[11px] text-[#1D2A22]">
                        LogReg Brier {formatMetric(artifact.baselineMetrics.brierScore)} · ECE{' '}
                        {formatMetric(artifact.baselineMetrics.ece)}
                      </p>
                      {artifact.baseRateMetrics && (
                        <p className="font-mono text-[10px] text-[#526056]">
                          Base-rate Brier {formatMetric(artifact.baseRateMetrics.brierScore)}
                        </p>
                      )}
                      <p className="text-[11px] text-[#35443A] leading-snug pt-0.5">
                        {artifact.comparisonReason}
                      </p>
                    </div>
                  )}

                  {artifact.rulesReviewScorecard && (
                    <div className="rounded-md border border-[#E2E5DC] bg-[#FAFBF8] p-2.5 text-[10px] text-[#45544A] space-y-0.5">
                      <p className="font-mono font-bold uppercase tracking-wide text-[#46564B]">
                        Deterministic rules scorecard (non-probabilistic)
                      </p>
                      <p className="font-mono">
                        Flagged: {artifact.rulesReviewScorecard.flaggedAdverseCount}/{artifact.rulesReviewScorecard.flaggedCount} adverse · Unflagged:{' '}
                        {artifact.rulesReviewScorecard.unflaggedAdverseCount}/{artifact.rulesReviewScorecard.unflaggedCount} adverse
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            <ul className="rounded-md bg-[#F2F4EE] px-2.5 py-2 text-[10px] text-[#435247] space-y-1 list-disc list-inside">
              {artifact.outputSummary.limitations.map((lim) => (
                <li key={lim}>{lim}</li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      {/* Artifact Provenance & Hash Strip */}
      <div className="rounded-xl border border-[#D8DCD2] bg-white px-4 py-3 text-[11px] font-mono text-[#3E4C42] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        <div className="flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-[#224434] shrink-0" aria-hidden="true" />
          <span className="truncate">Release: {artifact.datasetReleaseId ?? '—'}</span>
        </div>
        <div className="truncate">Feature schema: {artifact.schemaVersion ?? '—'}</div>
        <div className="truncate">Label schema: {artifact.labelSchemaVersion ?? '—'}</div>
        <div className="truncate">Preprocessor: {shortHash(artifact.preprocessingHash)}</div>
        <div className="truncate">Model artifact: {shortHash(artifact.modelArtifactHash)}</div>
        <div className="flex items-center gap-1.5 truncate">
          <ShieldCheck className="w-3.5 h-3.5 text-[#224434] shrink-0" aria-hidden="true" />
          <span className="truncate">Eval report: {artifact.evaluationReportId ?? '—'}</span>
        </div>
      </div>
    </div>
  );
};
