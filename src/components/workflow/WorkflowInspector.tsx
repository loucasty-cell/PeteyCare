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
      <div className="wf-cartoon-card rounded-xl p-3.5 type-body">
        <p className="type-label text-[#141E18]">Held-out comparison: Not measured</p>
        <p className="mt-1 type-meta text-[#35433B]">{evaluation.reason}</p>
      </div>
    );
  }

  return (
    <div className="wf-cartoon-card rounded-xl p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="type-label text-[#141E18]">
          {evaluation.comparability === 'comparable'
            ? 'Matched holdout comparison'
            : evaluation.comparability === 'not-comparable'
              ? 'Not comparable'
              : 'Single run recorded'}
        </p>
        {evaluation.holdoutReleaseId && (
          <span className="type-data text-[#425048] truncate">
            {evaluation.holdoutReleaseId}
          </span>
        )}
      </div>

      <p
        className={`type-meta leading-relaxed ${
          evaluation.comparability === 'not-comparable' ? 'text-[#8F241E]' : 'text-[#35433B]'
        }`}
      >
        {evaluation.reason}
      </p>

      {evaluation.tradeoffNote && (
        <p className="type-meta font-medium text-[#78490B] bg-[#FAF4E4] border border-[#E6D3A3] rounded-lg px-3 py-2 leading-relaxed">
          {evaluation.tradeoffNote}
        </p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse type-meta">
          <thead>
            <tr className="border-b border-[#E5E6DF] text-[#425048]">
              <th className="py-2 pr-2 font-semibold">Metric</th>
              <th className="py-2 px-2 font-semibold">Baseline</th>
              <th className="py-2 px-2 font-semibold">Candidate</th>
              <th className="py-2 pl-2 font-semibold text-right">Delta</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#ECECE5] type-data text-[#141E18]">
            <tr>
              <td className="py-2 pr-2 font-sans text-[#29362E]">Accepted precision</td>
              <td className="py-2 px-2">
                {formatMetricPct(evaluation.baseline?.acceptedPrecisionPct ?? null)}
              </td>
              <td className="py-2 px-2">
                {formatMetricPct(evaluation.candidate?.acceptedPrecisionPct ?? null)}
              </td>
              <td className="py-2 pl-2 text-right">
                {evaluation.comparability === 'comparable'
                  ? formatDeltaPct(evaluation.deltas?.acceptedPrecisionDeltaPct ?? null)
                  : 'Not comparable'}
              </td>
            </tr>
            <tr>
              <td className="py-2 pr-2 font-sans text-[#29362E]">Known coverage</td>
              <td className="py-2 px-2">
                {formatMetricPct(evaluation.baseline?.knownCoveragePct ?? null)}
              </td>
              <td className="py-2 px-2">
                {formatMetricPct(evaluation.candidate?.knownCoveragePct ?? null)}
              </td>
              <td className="py-2 pl-2 text-right">
                {evaluation.comparability === 'comparable'
                  ? formatDeltaPct(evaluation.deltas?.knownCoverageDeltaPct ?? null)
                  : 'Not comparable'}
              </td>
            </tr>
            <tr>
              <td className="py-2 pr-2 font-sans text-[#29362E]">Unknown false accept</td>
              <td className="py-2 px-2">
                {formatMetricPct(evaluation.baseline?.unknownFalseAcceptancePct ?? null)}
              </td>
              <td className="py-2 px-2">
                {formatMetricPct(evaluation.candidate?.unknownFalseAcceptancePct ?? null)}
              </td>
              <td className="py-2 pl-2 text-right">
                {evaluation.comparability === 'comparable'
                  ? formatDeltaPct(evaluation.deltas?.unknownFalseAcceptanceDeltaPct ?? null)
                  : 'Not comparable'}
              </td>
            </tr>
            <tr>
              <td className="py-2 pr-2 font-sans text-[#29362E]">Support (rows / groups)</td>
              <td className="py-2 px-2">
                {evaluation.baseline?.sampleSupport ?? '—'} /{' '}
                {evaluation.baseline?.groupSupport ?? '—'}
              </td>
              <td className="py-2 px-2">
                {evaluation.candidate?.sampleSupport ?? '—'} /{' '}
                {evaluation.candidate?.groupSupport ?? '—'}
              </td>
              <td className="py-2 pl-2 text-right font-sans text-[#425048]">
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
      className={`wf-cartoon-card rounded-2xl p-5 flex flex-col gap-4 ${
        enhancedVisuals ? 'wf-inspector-enter' : ''
      }`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-[#E3E1D8] pb-3.5">
        <div className="min-w-0">
          <p className="type-meta font-semibold text-[#4C5951]">
            <span className="type-data">Stage {node.stepCode}</span> · {laneCaption}
          </p>
          <h3 className="mt-1 type-card-title text-[20px]">
            {node.title}
          </h3>
          <p className="mt-1 type-data text-[#1D5A3D]">
            {node.primaryMetric}
          </p>
        </div>

        <span
          className={`type-meta font-semibold shrink-0 ${
            node.status === 'complete'
              ? 'text-[#1D5A3D]'
              : node.status === 'blocked'
                ? 'text-[#8F241E]'
                : node.status === 'unavailable'
                  ? 'text-[#425048]'
                  : 'text-[#864B08]'
          }`}
        >
          {node.statusLabel}
        </span>
      </div>

      {/* Explicit Blocker Callout */}
      {node.blockerMessage && (
        <div className="rounded-xl border border-[#E6C7A8] bg-[#FAF4E4] px-3.5 py-3 type-meta text-[#5C3706] flex items-start gap-2.5 leading-relaxed">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#8A540E]" aria-hidden="true" />
          <span>{node.blockerMessage}</span>
        </div>
      )}

      {/* Evaluation Join Status when inspecting Evaluate */}
      {node.id === 'evaluate' && (
        <div className="wf-cartoon-card rounded-xl px-3.5 py-3 space-y-2">
          <div className="flex items-center gap-1.5 type-label text-[#141E18]">
            <GitMerge className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
            <span>Join prerequisites</span>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 type-meta font-semibold">
            <span className={graph.join.devReady ? 'text-[#1D5A3D]' : 'text-[#864B08]'}>
              {graph.join.devReady ? '✓' : '○'} Development (train/val)
            </span>
            <span className={graph.join.holdoutReady ? 'text-[#1D5A3D]' : 'text-[#8F241E]'}>
              {graph.join.holdoutReady ? '✓' : '○'} Locked holdout
            </span>
          </div>
          <p className="type-meta text-[#3B4940] leading-relaxed">{graph.join.explanation}</p>
        </div>
      )}

      {/* Holdout Isolation Reminder */}
      {node.id === 'locked-holdout' && (
        <div className="rounded-xl border border-[#C6CEDE] bg-[#F2F4F9] px-3.5 py-3 type-meta text-[#1E293B] flex items-start gap-2.5 leading-relaxed">
          <Lock className="w-4 h-4 shrink-0 mt-0.5 text-[#3B4C73]" aria-hidden="true" />
          <span>
            Locked holdout labels never enter training bundles (<span className="type-data">development.jsonl</span> is strictly
            train/val) and cannot be edited by Next-batch feedback loops.
          </span>
        </div>
      )}

      {/* Plain-language explanation of what this step improves */}
      <div className="space-y-1">
        <p className="type-label text-[#141E18]">What this step improves</p>
        <p className="type-body">{node.whatItImproves}</p>
      </div>

      {/* Inputs / Outputs / Gate */}
      <dl className="grid grid-cols-1 gap-3 border-t border-[#E3E1D8] pt-3.5">
        <div>
          <dt className="type-label text-[#141E18]">Inputs</dt>
          <dd className="mt-0.5 type-body">{node.inputs.join(' · ')}</dd>
        </div>
        <div>
          <dt className="type-label text-[#141E18]">Outputs</dt>
          <dd className="mt-0.5 type-body">{node.outputs.join(' · ')}</dd>
        </div>
        <div>
          <dt className="type-label text-[#141E18]">Gate</dt>
          <dd className="mt-0.5 type-body">{node.gate}</dd>
        </div>
        <div>
          <dt className="type-label text-[#141E18]">Evidence</dt>
          <dd className="mt-1 flex items-center justify-between gap-2">
            <span className="type-data text-[#29362E] truncate">
              {node.evidenceLabel}
            </span>
            <button
              type="button"
              onClick={() => onAction(node.evidenceTarget)}
              className="wf-cartoon-card mac-button-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl type-label shrink-0 cursor-pointer whitespace-nowrap"
            >
              <span>Inspect</span>
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
            </button>
          </dd>
        </div>
      </dl>

      {/* Matched Baseline vs Candidate table on Evaluate */}
      {node.id === 'evaluate' && <EvaluationComparisonTable evaluation={graph.evaluation} />}

      {/* Primary Action Button */}
      <div className="pt-3 border-t border-[#E3E1D8] flex flex-col gap-3">
        <button
          type="button"
          data-testid="workflow-inspector-action"
          onClick={() => onAction(node.action)}
          className="wf-cartoon-card mac-button-primary w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl type-label cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E4332]"
        >
          <span>{node.action.label}</span>
          <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
        </button>

        {/* Secondary link to Care Trials — explicitly separate from Lens species accuracy */}
        <div className="flex items-start justify-between gap-3 pt-1 type-meta text-[#425048]">
          <span className="inline-flex items-start gap-2 leading-relaxed">
            <Sprout className="w-4 h-4 shrink-0 mt-0.5 text-[#3B4940]" aria-hidden="true" />
            <span>
              Field watering follow-ups live in Care Trials for care-policy evaluation (separate
              from Lens species accuracy).
            </span>
          </span>
          <button
            type="button"
            onClick={() => onAction({ label: 'Care Trials', destination: 'trials' })}
            className="wf-cartoon-card mac-button-primary inline-flex items-center justify-center px-3.5 py-2 rounded-xl type-label shrink-0 cursor-pointer whitespace-nowrap"
          >
            Care Trials
          </button>
        </div>

        {graph.feedbackQueueCount > 0 && (
          <div className="flex items-center justify-between gap-2 type-meta text-[#6B4008] bg-[#FAF4E4] border border-[#E6D3A3] rounded-xl px-3 py-2.5">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              Next batch queue: {graph.feedbackQueueCount} flagged/failed item
              {graph.feedbackQueueCount === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              onClick={() =>
                onAction({ label: 'Next batch review', destination: 'review', blocker: 'pending-review' })
              }
              className="wf-cartoon-card mac-button-primary inline-flex items-center justify-center px-3.5 py-2 rounded-xl type-label shrink-0 cursor-pointer whitespace-nowrap"
            >
              Open queue
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};
