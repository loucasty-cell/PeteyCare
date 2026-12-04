import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Cpu,
  FlaskConical,
  GitBranch,
  ImagePlus,
  Loader2,
  Lock,
  PackageCheck,
  ShieldCheck,
  Slash,
  Tag,
} from 'lucide-react';
import type {
  WorkflowNodeId,
  WorkflowNodeModel,
  WorkflowNodeStatus,
} from '../../engine/workflowGraph';

export interface WorkflowNodeCardProps {
  node: WorkflowNodeModel;
  selected: boolean;
  enhancedVisuals: boolean;
  onSelect: (id: WorkflowNodeId) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLButtonElement>, id: WorkflowNodeId) => void;
  buttonRef?: (el: HTMLButtonElement | null) => void;
  compactMobile?: boolean;
}

const NODE_ICONS: Record<WorkflowNodeId, React.FC<{ className?: string }>> = {
  import: ImagePlus,
  'rights-dedupe': ShieldCheck,
  'human-label': Tag,
  'review-split': GitBranch,
  'train-calibrate': Cpu,
  'locked-holdout': Lock,
  evaluate: FlaskConical,
  release: PackageCheck,
};

function renderStatusGlyph(status: WorkflowNodeStatus) {
  switch (status) {
    case 'complete':
      return <CheckCircle2 className="w-3.5 h-3.5 text-[#34D399] shrink-0" aria-hidden="true" />;
    case 'running':
      return <Loader2 className="w-3.5 h-3.5 text-[#2DD4BF] animate-spin shrink-0" aria-hidden="true" />;
    case 'ready':
      return <Circle className="w-3.5 h-3.5 text-[#5EEAD4] shrink-0" aria-hidden="true" />;
    case 'blocked':
      return <AlertTriangle className="w-3.5 h-3.5 text-[#FBBF24] shrink-0" aria-hidden="true" />;
    case 'unavailable':
      return <Slash className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" aria-hidden="true" />;
    default:
      return <Circle className="w-3.5 h-3.5 text-[#6E8579] shrink-0" aria-hidden="true" />;
  }
}

export const WorkflowNodeCard: React.FC<WorkflowNodeCardProps> = ({
  node,
  selected,
  enhancedVisuals,
  onSelect,
  onKeyDown,
  buttonRef,
  compactMobile = false,
}) => {
  const Icon = NODE_ICONS[node.id];
  const isHoldout = node.lane === 'holdout';
  const isBlocked = node.status === 'blocked';
  const isComplete = node.status === 'complete';
  const isReady = node.status === 'ready' || node.status === 'running';

  // Crisp opaque instrument card border & status text (WCAG AA+ on #111C17 dark graphite-green)
  const borderClass = selected
    ? isHoldout
      ? 'border-[#818CF8] ring-1 ring-[#38BDF8]/60'
      : isBlocked
        ? 'border-[#F59E0B] ring-1 ring-[#F59E0B]/50'
        : 'border-[#34D399] ring-1 ring-[#2DD4BF]/55'
    : isHoldout
      ? 'border-[#3B4C73] hover:border-[#60A5FA]'
      : isBlocked
        ? 'border-[#78531A] hover:border-[#F59E0B]'
        : isComplete
          ? 'border-[#255C45] hover:border-[#34D399]'
          : isReady
            ? 'border-[#1F544C] hover:border-[#2DD4BF]'
            : 'border-[#25362E] hover:border-[#436153]';

  const statusTextClass =
    node.status === 'complete'
      ? 'text-[#6EE7B7]'
      : node.status === 'running' || node.status === 'ready'
        ? 'text-[#5EEAD4]'
        : node.status === 'blocked'
          ? 'text-[#FCD34D]'
          : node.status === 'unavailable'
            ? 'text-[#CBD5E1]'
            : 'text-[#9BB0A4]';

  const portColor = isHoldout
    ? selected || isComplete
      ? 'bg-[#60A5FA] border-[#A78BFA]'
      : 'bg-[#283655] border-[#4B618F]'
    : isBlocked
      ? 'bg-[#F59E0B] border-[#FDE68A]'
      : isComplete || isReady
        ? 'bg-[#34D399] border-[#2DD4BF]'
        : 'bg-[#1F3128] border-[#3F594C]';

  const radialWashStyle: React.CSSProperties | undefined =
    selected && enhancedVisuals
      ? {
          backgroundImage: isHoldout
            ? 'radial-gradient(circle at 50% 45%, rgba(56,189,248,0.16), rgba(139,92,246,0.06) 52%, transparent 74%)'
            : isBlocked
              ? 'radial-gradient(circle at 50% 45%, rgba(245,158,11,0.16), rgba(245,158,11,0.04) 55%, transparent 75%)'
              : 'radial-gradient(circle at 50% 45%, rgba(52,211,153,0.16), rgba(20,184,166,0.05) 55%, transparent 75%)',
        }
      : undefined;

  return (
    <div
      className="relative"
      data-workflow-node={node.id}
      style={radialWashStyle}
    >
      {/* Compact input port (left edge) */}
      {!compactMobile && node.id !== 'import' && (
        <span
          data-port-in={node.id}
          aria-hidden="true"
          className={`pointer-events-none absolute -left-[6px] top-1/2 -translate-y-1/2 z-10 w-3 h-3 rounded-full border-2 transition-transform duration-150 ${portColor} ${
            selected && enhancedVisuals ? 'scale-125' : 'scale-100'
          }`}
        />
      )}

      <button
        ref={buttonRef}
        type="button"
        data-testid={`workflow-node-${node.id}`}
        aria-pressed={selected}
        aria-label={`${node.stepCode} ${node.title}, status ${node.statusLabel}: ${node.primaryMetric}`}
        onClick={() => onSelect(node.id)}
        onKeyDown={(e) => onKeyDown?.(e, node.id)}
        className={`w-full text-left rounded-lg border bg-[#111C17] px-3.5 py-3 cursor-pointer transition-[border-color,opacity,transform] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34D399] ${borderClass}`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 ${
                isHoldout
                  ? 'bg-[#172136] border-[#3B4C73] text-[#93C5FD]'
                  : isBlocked
                    ? 'bg-[#261D10] border-[#78531A] text-[#FCD34D]'
                    : 'bg-[#172820] border-[#2A4236] text-[#6EE7B7]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
            <span className="font-mono text-[11px] text-[#9BB0A4] tabular-nums shrink-0">
              {node.stepCode}
            </span>
          </div>

          {/* Non-hue-only status indicator (icon + explicit text label) */}
          <span className={`inline-flex items-center gap-1 text-[11px] font-medium shrink-0 ${statusTextClass}`}>
            {renderStatusGlyph(node.status)}
            <span>{node.statusLabel}</span>
          </span>
        </div>

        <h3 className="mt-2 text-[13px] font-semibold text-[#EFF5F0] leading-snug tracking-[0.01em] truncate">
          {node.title}
        </h3>

        <p className="mt-1 font-mono text-[11px] text-[#D1E0D6] tabular-nums leading-snug truncate">
          {node.primaryMetric}
        </p>

        {node.blockerMessage ? (
          <p className="mt-1.5 text-[11px] text-[#FDE68A] leading-snug line-clamp-2">
            {node.blockerMessage}
          </p>
        ) : (
          <p className="mt-1.5 text-[11px] text-[#9BB0A4] leading-snug truncate">
            {node.secondaryNote}
          </p>
        )}
      </button>

      {/* Compact output port (right edge) */}
      {!compactMobile && node.id !== 'release' && (
        <span
          data-port-out={node.id}
          aria-hidden="true"
          className={`pointer-events-none absolute -right-[6px] top-1/2 -translate-y-1/2 z-10 w-3 h-3 rounded-full border-2 transition-transform duration-150 ${portColor} ${
            selected && enhancedVisuals ? 'scale-125' : 'scale-100'
          }`}
        />
      )}
    </div>
  );
};
