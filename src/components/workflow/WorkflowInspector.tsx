import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  GitMerge,
  Lock,
  Sprout,
} from 'lucide-react';
import type {
  ComparableEvaluationSummary,
  WorkflowActionTarget,
  WorkflowGraphModel,
  WorkflowNodeModel,
} from '../../engine/workflowGraph';

interface WorkflowInspectorProps {
  node: WorkflowNodeModel;
  graph: WorkflowGraphModel;
  onAction: (target: WorkflowActionTarget) => void;
  enhancedVisuals: boolean;
}

function formatMetricPct(value: number | null): string {
  return value === null ? 'Not measured' : `${value.toFixed(1)}%`;
}

function formatDeltaPct(value: number | null): string {
  if (value === null) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1)} pp`;
}

const EvaluationComparisonTable: React.FC<{
  evaluation: ComparableEvaluationSummary;
}> = ({ evaluation }) => {
  if (evaluation.comparability === 'not-measured' && !evaluation.baseline) {
    return (
      <div className="rounded-lg border border-[#DCDFD5] bg-[#F7F6F1] p-3 text-xs text-[#4F5D53]">
        <p className="font-semibold text-[#1A241D]">Held-out comparison: Not measured</p>
        <p className="mt-1 leading-relaxed">{evaluation.reason}</p>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-[#DCDFD5] bg-[#FCFBF8] p-3 space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold text-[#1A241D]">
          {evaluation.comparability === 'comparable'
            ? 'Matched holdout comparison'
            : evaluation.comparability === 'not-comparable'
              ? 'Not comparable'
              : 'Single run recorded'}
        </p>
        {evaluation.holdoutReleaseId && (
          <span className="font-mono text-[11px] text-[#4F5D53] truncate">
            {evaluation.holdoutReleaseId}
          </span>
        )}
      </div>

      <p
        className={`text-[11px] leading-relaxed ${
          evaluation.comparability === 'not-comparable' ? 'text-[#8F241E]' : 'text-[#4F5D53]'
        }`}
      >
        {evaluation.reason}
      </p>

      {evaluation.tradeoffNote && (
        <p className="text-[11px] font-medium text-[#78490B] bg-[#FAF4E4] border border-[#E6D3A3] rounded px-2.5 py-1.5">
          {evaluation.tradeoffNote}
        </p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-[11px]">
          <thead>
            <tr className="border-b border-[#E5E6DF] text-[#5A685E]">
              <th className="py-1.5 pr-2 font-medium">Metric</th>
              <th className="py-1.5 px-2 font-medium">Baseline</th>
              <th className="py-1.5 px-2 font-medium">Candidate</th>
              <th className="py-1.5 pl-2 font-medium text-right">Delta</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#ECECE5] font-mono tabular-nums text-[#1A241D]">
            <tr>
              <td className="py-1.5 pr-2 font-sans text-[#334138]">Accepted precision</td>
              <td className="py-1.5 px-2">
                {formatMetricPct(evaluation.baseline?.acceptedPrecisionPct ?? null)}
              </td>
              <td className="py-1.5 px-2">
                {formatMetricPct(evaluation.candidate?.acceptedPrecisionPct ?? null)}
              </td>
              <td className="py-1.5 pl-2 text-right">
                {evaluation.comparability === 'comparable'
                  ? formatDeltaPct(evaluation.deltas?.acceptedPrecisionDeltaPct ?? null)
                  : 'Not comparable'}
              </td>
            </tr>
            <tr>
              <td className="py-1.5 pr-2 font-sans text-[#334138]">Known coverage</td>
              <td className="py-1.5 px-2">
                {formatMetricPct(evaluation.baseline?.knownCoveragePct ?? null)}
              </td>
              <td className="py-1.5 px-2">
                {formatMetricPct(evaluation.candidate?.knownCoveragePct ?? null)}
              </td>
              <td className="py-1.5 pl-2 text-right">
                {evaluation.comparability === 'comparable'
                  ? formatDeltaPct(evaluation.deltas?.knownCoverageDeltaPct ?? null)
                  : 'Not comparable'}
              </td>
            </tr>
            <tr>
              <td className="py-1.5 pr-2 font-sans text-[#334138]">Unknown false accept</td>
              <td className="py-1.5 px-2">
                {formatMetricPct(evaluation.baseline?.unknownFalseAcceptancePct ?? null)}
              </td>
              <td className="py-1.5 px-2">
                {formatMetricPct(evaluation.candidate?.unknownFalseAcceptancePct ?? null)}
              </td>
              <td className="py-1.5 pl-2 text-right">
                {evaluation.comparability === 'comparable'
                  ? formatDeltaPct(evaluation.deltas?.unknownFalseAcceptanceDeltaPct ?? null)
                  : 'Not comparable'}
              </td>
            </tr>
            <tr>
              <td className="py-1.5 pr-2 font-sans text-[#334138]">Support (rows / groups)</td>
              <td className="py-1.5 px-2">
                {evaluation.baseline?.sampleSupport ?? '—'} /{' '}
                {evaluation.baseline?.groupSupport ?? '—'}
              </td>
              <td className="py-1.5 px-2">
                {evaluation.candidate?.sampleSupport ?? '—'} /{' '}
                {evaluation.candidate?.groupSupport ?? '—'}
              </td>
              <td className="py-1.5 pl-2 text-right font-sans text-[#5A685E]">
                {evaluation.candidate?.uncertaintyNote ??
                  evaluation.baseline?.uncertaintyNote ??
                  'CI not reported'}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const WorkflowInspector: React.FC<WorkflowInspectorProps> = ({
  node,
  graph,
  onAction,
  enhancedVisuals,
}) => {
  const laneCaption =
    node.lane === 'development'
      ? 'Development lane (train + val)'
      : node.lane === 'holdout'
        ? 'Locked holdout lane (test only)'
        : 'Core pipeline';

  return (
    <aside
      key={node.id}
      aria-label={`Stage details for ${node.title}`}
      data-testid="workflow-inspector"
      className={`rounded-xl border border-[#DCDFD5] bg-[#FCFBF8] p-4 sm:p-5 flex flex-col gap-4 ${
        enhancedVisuals ? 'wf-inspector-enter' : ''
      }`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-[#ECECE5] pb-3">
        <div className="min-w-0">
          <p className="text-xs text-[#5A685E] font-mono">
            Stage {node.stepCode} · {laneCaption}
          </p>
          <h3 className="mt-1 font-serif text-xl font-medium text-[#1A241D] leading-snug">
            {node.title}
          </h3>
          <p className="mt-1 font-mono text-xs text-[#1E4332] tabular-nums">
            {node.primaryMetric}
          </p>
        </div>

        <span
          className={`text-xs font-semibold shrink-0 ${
            node.status === 'complete'
              ? 'text-[#1E4332]'
              : node.status === 'blocked'
                ? 'text-[#8F241E]'
                : node.status === 'unavailable'
                  ? 'text-[#4F5D53]'
                  : 'text-[#78490B]'
          }`}
        >
          {node.statusLabel}
        </span>
      </div>

      {/* Explicit Blocker Callout */}
      {node.blockerMessage && (
        <div className="rounded-lg border border-[#E6C7A8] bg-[#FAF4E4] px-3 py-2.5 text-xs text-[#5C3706] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#8A540E]" aria-hidden="true" />
          <span>{node.blockerMessage}</span>
        </div>
      )}

      {/* Evaluation Join Status when inspecting Evaluate */}
      {node.id === 'evaluate' && (
        <div className="rounded-lg border border-[#DCDFD5] bg-[#F7F6F1] px-3 py-2.5 text-xs space-y-1.5">
          <div className="flex items-center gap-1.5 font-semibold text-[#1A241D]">
            <GitMerge className="w-3.5 h-3.5 text-[#1E4332]" aria-hidden="true" />
            <span>Join prerequisites</span>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px]">
            <span className={graph.join.devReady ? 'text-[#1E4332]' : 'text-[#78490B]'}>
              {graph.join.devReady ? '✓' : '○'} Development (train/val)
            </span>
            <span className={graph.join.holdoutReady ? 'text-[#1E4332]' : 'text-[#8F241E]'}>
              {graph.join.holdoutReady ? '✓' : '○'} Locked holdout
            </span>
          </div>
          <p className="text-[11px] text-[#4F5D53] leading-relaxed">{graph.join.explanation}</p>
        </div>
      )}

      {/* Holdout Isolation Reminder */}
      {node.id === 'locked-holdout' && (
        <div className="rounded-lg border border-[#CBD5E1] bg-[#F1F5F9] px-3 py-2.5 text-xs text-[#1E293B] flex items-start gap-2">
          <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#334155]" aria-hidden="true" />
          <span>
            Locked holdout labels never enter training bundles (`development.jsonl` is strictly
            train/val) and cannot be edited by Next-batch feedback loops.
          </span>
        </div>
      )}

      {/* Plain-language explanation of what this step improves */}
      <div className="space-y-1">
        <p className="text-xs font-semibold text-[#1A241D]">What this step improves</p>
        <p className="text-xs text-[#334138] leading-relaxed">{node.whatItImproves}</p>
      </div>

      {/* Inputs / Outputs / Gate */}
      <dl className="grid grid-cols-1 gap-2.5 text-xs border-t border-[#ECECE5] pt-3">
        <div>
          <dt className="font-semibold text-[#1A241D]">Inputs</dt>
          <dd className="mt-0.5 text-[#4F5D53] leading-relaxed">{node.inputs.join(' · ')}</dd>
        </div>
        <div>
          <dt className="font-semibold text-[#1A241D]">Outputs</dt>
          <dd className="mt-0.5 text-[#4F5D53] leading-relaxed">{node.outputs.join(' · ')}</dd>
        </div>
        <div>
          <dt className="font-semibold text-[#1A241D]">Gate</dt>
          <dd className="mt-0.5 text-[#4F5D53] leading-relaxed">{node.gate}</dd>
        </div>
        <div>
          <dt className="font-semibold text-[#1A241D]">Evidence</dt>
          <dd className="mt-0.5 flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-[#334138] truncate">
              {node.evidenceLabel}
            </span>
            <button
              type="button"
              onClick={() => onAction(node.evidenceTarget)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#1E4332] hover:underline shrink-0 cursor-pointer"
            >
              <span>Inspect</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </button>
          </dd>
        </div>
      </dl>

      {/* Matched Baseline vs Candidate table on Evaluate */}
      {node.id === 'evaluate' && <EvaluationComparisonTable evaluation={graph.evaluation} />}

      {/* Primary Action Button */}
      <div className="pt-2 border-t border-[#ECECE5] flex flex-col gap-2.5">
        <button
          type="button"
          data-testid="workflow-inspector-action"
          onClick={() => onAction(node.action)}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#1E4332] text-white text-xs sm:text-sm font-medium hover:bg-[#163426] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E4332]"
        >
          <span>{node.action.label}</span>
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>

        {/* Secondary link to Care Trials — explicitly separate from Lens species accuracy */}
        <div className="flex items-start justify-between gap-2 pt-1 text-[11px] text-[#5A685E]">
          <span className="inline-flex items-start gap-1.5 leading-snug">
            <Sprout className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#4F5D53]" aria-hidden="true" />
            <span>
              Field watering follow-ups live in Care Trials for care-policy evaluation (separate
              from Lens species accuracy).
            </span>
          </span>
          <button
            type="button"
            onClick={() => onAction({ label: 'Care Trials', destination: 'trials' })}
            className="font-medium text-[#1E4332] hover:underline shrink-0 cursor-pointer"
          >
            Care Trials
          </button>
        </div>

        {graph.feedbackQueueCount > 0 && (
          <div className="flex items-center justify-between gap-2 text-[11px] text-[#78490B] bg-[#FAF4E4] border border-[#E6D3A3] rounded-md px-2.5 py-1.5">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Next batch queue: {graph.feedbackQueueCount} flagged/failed item
              {graph.feedbackQueueCount === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              onClick={() =>
                onAction({ label: 'Next batch review', destination: 'review', blocker: 'pending-review' })
              }
              className="font-semibold underline shrink-0 cursor-pointer"
            >
              Open queue
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};
