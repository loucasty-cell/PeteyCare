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
      <div className={`wf-cartoon-card rounded-2xl px-4 py-3.5 flex flex-wrap items-start justify-between gap-3 ${statusTone}`}>
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="type-label font-semibold">
              {artifact.statusLabel}
            </span>
            <span className="type-data opacity-85">
              status={artifact.status} · backbone={artifact.backbone}
            </span>
          </div>
          <p className="type-body text-[15px]">
            {artifact.failureReason ??
              'Exploratory Lab risk estimate for adverse follow-up after documented feeding. Deterministic nutrition rules remain authoritative.'}
          </p>
        </div>
        {artifact.comparisonVerdict !== 'unavailable' && (
          <span
            data-testid="network-comparison-verdict"
            className={`shrink-0 rounded-xl px-3.5 py-1.5 type-meta font-semibold border-2 ${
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
      <div className="wf-cartoon-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#DFDDD4]">
          <div>
            <h4 className="type-card-title text-[#141E18]">
              Artifact Topology &amp; State Flow (INPUT → HIDDEN → OUTPUT)
            </h4>
            <p className="type-meta text-[#3B4940] mt-0.5 leading-relaxed">
              Rendered directly from persisted run artifacts. Topology only unless a verified single-case trace is attached.
            </p>
          </div>
          {trace && (
            <button
              type="button"
              onClick={() => setShowVerifiedTrace((prev) => !prev)}
              className="wf-cartoon-card mac-button-primary inline-flex items-center justify-center px-4 py-2.5 rounded-xl type-label cursor-pointer whitespace-nowrap"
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
            className="wf-cartoon-card rounded-2xl p-4 flex flex-col justify-between space-y-3"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E7E5DC]">
                <span className="inline-flex items-center gap-1.5 type-label font-semibold text-[#1A3A2B]">
                  <Database className="w-4 h-4" aria-hidden="true" />
                  INPUT
                </span>
                <span className="type-meta font-semibold text-[#425048] tabular-nums">
                  {artifact.architecture.inputDim !== null
                    ? `${artifact.architecture.inputDim} encoded features`
                    : `${NUTRITION_RISK_FEATURE_GROUPS.length} feature groups`}
                </span>
              </div>

              <div className="space-y-2">
                {NUTRITION_RISK_FEATURE_GROUPS.map((group) => (
                  <div
                    key={group.id}
                    className="rounded-xl border border-[#E2E4DC] bg-[#FAF9F5] px-3 py-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="type-label text-[#141E18]">{group.label}</span>
                      <span className="type-meta font-semibold text-[#1D5A3D]">{group.provenanceRequired}</span>
                    </div>
                    <p className="type-data text-[#35433B] mt-1 break-words leading-relaxed">
                      {group.fields.join(', ')}
                    </p>
                    <p className="type-meta text-[#46534C] mt-1 leading-relaxed">{group.unknownHandling}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-[#F0EFE8] px-3 py-2.5 type-meta text-[#35433B] leading-relaxed">
              <strong className="font-semibold text-[#141E18]">Leakage guard:</strong> Decision-time predictors only. Post-feed readings, follow-up fields, IDs, and simulator % are rejected.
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
                  strokeWidth={artifact.hasEvaluatedOutput ? 2.4 : 1.8}
                  strokeDasharray={artifact.hasEvaluatedOutput ? undefined : '4 4'}
                />
              ))}
              <polygon points="42,60 35,56 35,64" fill={connectorColor} />
            </svg>
          </div>

          {/* HIDDEN CARD */}
          <section
            aria-label="Network hidden layers"
            data-testid="network-hidden-card"
            className="wf-cartoon-card rounded-2xl p-4 flex flex-col justify-between space-y-3"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E7E5DC]">
                <span className="inline-flex items-center gap-1.5 type-label font-semibold text-[#1A3A2B]">
                  <Layers className="w-4 h-4" aria-hidden="true" />
                  HIDDEN
                </span>
                <span className="type-data text-[#425048]">
                  {artifact.architecture.modelKind}
                </span>
              </div>

              {artifact.architecture.hiddenLayers.length > 0 ? (
                <div className="space-y-2.5">
                  {artifact.architecture.hiddenLayers.map((layer, idx) => (
                    <div
                      key={`${layer.name}-${idx}`}
                      className="rounded-xl border border-[#D8E2DC] bg-[#F4F8F5] px-3.5 py-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="type-data font-semibold text-[#141E18]">{layer.name}</span>
                        <span className="type-data text-[#1D513A] font-semibold">
                          {layer.width} units · {layer.activation}
                        </span>
                      </div>
                      {/* Static topology node bar (exact declared unit count, never fake animated weights) */}
                      <div
                        className="flex flex-wrap gap-1.5"
                        aria-label={`${layer.width} ${layer.activation} units`}
                      >
                        {Array.from({ length: Math.min(layer.width, 32) }).map((_, unitIdx) => (
                          <span
                            key={unitIdx}
                            className={`w-2 h-2 rounded-[2px] ${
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
                    <p className="type-meta font-semibold text-[#3B4940] tabular-nums">
                      Trainable parameters: <span className="type-data">{artifact.architecture.parameterCount.toLocaleString()}</span>
                    </p>
                  )}
                </div>
              ) : artifact.architecture.modelKind === 'logistic_regression' ? (
                <div className="rounded-xl border border-[#E2E5DC] bg-[#FAF9F5] p-3.5 text-[#29362E] space-y-1.5">
                  <p className="type-label text-[#141E18]">Linear baseline (0 hidden layers)</p>
                  <p className="type-meta leading-relaxed">
                    L2-regularized logistic regression maps standardized decision-time features directly to 1 logit.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-[#E2E5DC] bg-[#FAF9F5] p-3.5 text-[#3B4940] space-y-1.5">
                  <p className="type-label text-[#141E18]">No hidden-layer artifact loaded</p>
                  <p className="type-meta leading-relaxed">
                    Layer widths and activations appear only from a registered architecture spec or verified worker artifact.
                  </p>
                </div>
              )}

              {showVerifiedTrace && trace && (
                <div
                  className="rounded-xl border border-[#C7D7CE] bg-[#F2F7F4] p-3 space-y-2"
                  data-testid="verified-trace-panel"
                >
                  <p className="type-label text-[#183829]">
                    Verified single-case trace · <span className="type-data">{trace.caseRef}</span>
                  </p>
                  <p className="rounded-lg bg-[#FFF8E6] border border-[#E1C88A] px-2.5 py-1.5 type-meta font-semibold text-[#664107] leading-relaxed">
                    {trace.nonExplanationDisclaimer}
                  </p>
                  {trace.hiddenLayers.map((hl) => {
                    const activeCount = hl.values.filter((v) => v > 0).length;
                    const maxVal = hl.values.length > 0 ? Math.max(...hl.values) : 0;
                    return (
                      <div key={hl.layerName} className="type-data text-[#2B3D32]">
                        {hl.layerName} ({hl.width} {hl.activation}): {activeCount}/{hl.values.length} active · max {maxVal.toFixed(3)}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-xl bg-[#F0EFE8] px-3 py-2.5 type-meta text-[#35433B] leading-relaxed">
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
                strokeWidth={artifact.hasEvaluatedOutput ? 2.5 : 1.8}
                strokeDasharray={artifact.hasEvaluatedOutput ? undefined : '4 4'}
              />
              <polygon points="42,60 35,56 35,64" fill={connectorColor} />
            </svg>
          </div>

          {/* OUTPUT CARD */}
          <section
            aria-label="Network output and calibration"
            data-testid="network-output-card"
            className="wf-cartoon-card rounded-2xl p-4 flex flex-col justify-between space-y-3"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E7E5DC]">
                <span className="inline-flex items-center gap-1.5 type-label font-semibold text-[#1A3A2B]">
                  <Cpu className="w-4 h-4" aria-hidden="true" />
                  OUTPUT
                </span>
                <span className="type-data text-[#425048]">
                  {artifact.architecture.outputActivation}
                </span>
              </div>

              {!artifact.hasEvaluatedOutput ? (
                <div
                  data-testid="network-output-unavailable"
                  className="rounded-xl border border-[#E2CFCB] bg-[#FDF6F5] p-3.5 space-y-2"
                >
                  <div className="flex items-center gap-2 type-label text-[#7A201B]">
                    {artifact.status === 'failed' ? (
                      <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>No calibrated risk score available</span>
                  </div>
                  <p className="type-meta text-[#573432] leading-relaxed">
                    Current state: <strong className="type-data">{artifact.status}</strong>. Outputs remain unavailable until a trusted worker submits verified artifact hashes and a locked holdout evaluation report.
                  </p>
                </div>
              ) : (
                <div data-testid="network-output-evaluated" className="space-y-3">
                  <div className="rounded-xl border border-[#C6DDD0] bg-[#EEF6F1] p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="type-label text-[#173A2B] inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        {artifact.outputSummary.displayBadge}
                      </span>
                      <span className="type-data text-[#1D5A3D]">
                        {artifact.outputSummary.inferenceStatus}
                      </span>
                    </div>
                    {artifact.holdoutMetrics && (
                      <p className="type-data text-[#223A2E]">
                        Locked holdout: n={artifact.holdoutMetrics.nSamples} · groups={artifact.holdoutMetrics.nGroups} · adverse={artifact.holdoutMetrics.nAdverse}
                      </p>
                    )}
                  </div>

                  {/* Separate Calibration Section */}
                  <div className="rounded-xl border border-[#E2E5DC] bg-[#FAF9F5] p-3 space-y-1.5">
                    <p className="type-meta font-semibold text-[#3B4940]">
                      Calibration (separate from discrimination)
                    </p>
                    <div className="grid grid-cols-2 gap-1.5 type-data font-semibold text-[#141E18]">
                      <div>Brier: {formatMetric(artifact.holdoutMetrics?.brierScore ?? null)}</div>
                      <div>ECE: {formatMetric(artifact.holdoutMetrics?.ece ?? null)}</div>
                      <div>AUROC: {formatMetric(artifact.holdoutMetrics?.auroc ?? null)}</div>
                      <div>PR-AUC: {formatMetric(artifact.holdoutMetrics?.prAuc ?? null)}</div>
                    </div>
                    {artifact.calibration && (
                      <p className="type-meta text-[#425048] leading-relaxed">
                        {artifact.calibration.method} on {artifact.calibration.fittedOn} (val Brier{' '}
                        <span className="type-data">{formatMetric(artifact.calibration.valBrierBefore)}</span> →{' '}
                        <span className="type-data">{formatMetric(artifact.calibration.valBrierAfter)}</span>)
                      </p>
                    )}
                  </div>

                  {/* Baseline Comparison */}
                  {artifact.baselineMetrics && (
                    <div className="rounded-xl border border-[#E2E5DC] bg-[#FAF9F5] p-3 space-y-1.5">
                      <p className="type-meta font-semibold text-[#3B4940]">
                        Baseline comparison (locked holdout)
                      </p>
                      <p className="type-data font-semibold text-[#141E18]">
                        LogReg Brier {formatMetric(artifact.baselineMetrics.brierScore)} · ECE{' '}
                        {formatMetric(artifact.baselineMetrics.ece)}
                      </p>
                      {artifact.baseRateMetrics && (
                        <p className="type-data text-[#425048]">
                          Base-rate Brier {formatMetric(artifact.baseRateMetrics.brierScore)}
                        </p>
                      )}
                      <p className="type-meta text-[#29362E] leading-relaxed pt-0.5">
                        {artifact.comparisonReason}
                      </p>
                    </div>
                  )}

                  {artifact.rulesReviewScorecard && (
                    <div className="rounded-xl border border-[#E2E5DC] bg-[#FAF9F5] p-3 text-[#35433B] space-y-1">
                      <p className="type-meta font-semibold text-[#3B4940]">
                        Deterministic rules scorecard (non-probabilistic)
                      </p>
                      <p className="type-data">
                        Flagged: {artifact.rulesReviewScorecard.flaggedAdverseCount}/{artifact.rulesReviewScorecard.flaggedCount} adverse · Unflagged:{' '}
                        {artifact.rulesReviewScorecard.unflaggedAdverseCount}/{artifact.rulesReviewScorecard.unflaggedCount} adverse
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            <ul className="rounded-xl bg-[#F0EFE8] px-3 py-2.5 type-meta text-[#35433B] space-y-1.5 list-disc list-inside leading-relaxed">
              {artifact.outputSummary.limitations.map((lim) => (
                <li key={lim}>{lim}</li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      {/* Artifact Provenance & Hash Strip */}
      <div className="wf-cartoon-card rounded-2xl px-4 py-3.5 type-data text-[#29362E] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        <div className="flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-[#1D5A3D] shrink-0" aria-hidden="true" />
          <span className="truncate">Release: {artifact.datasetReleaseId ?? '—'}</span>
        </div>
        <div className="truncate">Feature schema: {artifact.schemaVersion ?? '—'}</div>
        <div className="truncate">Label schema: {artifact.labelSchemaVersion ?? '—'}</div>
        <div className="truncate">Preprocessor: {shortHash(artifact.preprocessingHash)}</div>
        <div className="truncate">Model artifact: {shortHash(artifact.modelArtifactHash)}</div>
        <div className="flex items-center gap-1.5 truncate">
          <ShieldCheck className="w-3.5 h-3.5 text-[#1D5A3D] shrink-0" aria-hidden="true" />
          <span className="truncate">Eval report: {artifact.evaluationReportId ?? '—'}</span>
        </div>
      </div>
    </div>
  );
};
