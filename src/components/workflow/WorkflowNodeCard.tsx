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
      return <CheckCircle2 className="w-3.5 h-3.5 text-[#1F6A47] shrink-0" aria-hidden="true" />;
    case 'running':
      return <Loader2 className="w-3.5 h-3.5 text-[#246A5D] animate-spin shrink-0" aria-hidden="true" />;
    case 'ready':
      return <Circle className="w-3.5 h-3.5 text-[#2E7358] shrink-0" aria-hidden="true" />;
    case 'blocked':
      return <AlertTriangle className="w-3.5 h-3.5 text-[#B46311] shrink-0" aria-hidden="true" />;
    case 'unavailable':
      return <Slash className="w-3.5 h-3.5 text-[#66706A] shrink-0" aria-hidden="true" />;
    default:
      return <Circle className="w-3.5 h-3.5 text-[#838C86] shrink-0" aria-hidden="true" />;
  }
}

/**
 * Tactile 2D illustrated ceramic/porcelain workflow node card.
 * Rich white-cream-dove-stone gradients with chunky sculpted 2px borders + 4px bottom lip,
 * Duolingo-style press-down physics, stamped icon tile, and WCAG AA+ dark studio ink.
 */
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

  // Rich non-slop creamy porcelain & soft dove-stone card surface + sculpted chunky cartoon rim
  const surfaceAndRimClass = selected
    ? isHoldout
      ? 'bg-gradient-to-b from-[#FFFFFF] via-[#F7F8FC] to-[#EAEFF8] border-[#4B5E8B] border-b-[#324269] ring-2 ring-[#586A94]/25 shadow-[inset_0_2px_0_rgba(255,255,255,0.95),0_6px_14px_rgba(45,58,88,0.12)]'
      : isBlocked
        ? 'bg-gradient-to-b from-[#FFFFFF] via-[#FFFBF4] to-[#F8EEE0] border-[#BD7922] border-b-[#945B12] ring-2 ring-[#D4913B]/25 shadow-[inset_0_2px_0_rgba(255,255,255,0.95),0_6px_14px_rgba(148,91,18,0.12)]'
        : 'bg-gradient-to-b from-[#FFFFFF] via-[#F9FBF8] to-[#ECF3EE] border-[#24533E] border-b-[#173A2A] ring-2 ring-[#2D6A4F]/22 shadow-[inset_0_2px_0_rgba(255,255,255,0.95),0_6px_14px_rgba(23,58,42,0.13)]'
    : isHoldout
      ? 'bg-gradient-to-b from-[#FFFFFF] via-[#F9FAFC] to-[#EEF1F7] border-[#9AA6BF] border-b-[#7885A3] hover:border-[#68799E] hover:border-b-[#4F5F85] shadow-[inset_0_2px_0_rgba(255,255,255,0.92),0_3px_8px_rgba(52,64,92,0.07)]'
      : isBlocked
        ? 'bg-gradient-to-b from-[#FFFFFF] via-[#FFFCF7] to-[#F8F0E3] border-[#D8A45B] border-b-[#BA8030] hover:border-[#C28430] hover:border-b-[#9E671D] shadow-[inset_0_2px_0_rgba(255,255,255,0.92),0_3px_8px_rgba(148,91,18,0.08)]'
        : isComplete
          ? 'bg-gradient-to-b from-[#FFFFFF] via-[#FAFDFB] to-[#EDF5F0] border-[#78A98E] border-b-[#4F8367] hover:border-[#4E8869] hover:border-b-[#36654C] shadow-[inset_0_2px_0_rgba(255,255,255,0.92),0_3px_8px_rgba(32,74,54,0.08)]'
          : isReady
            ? 'bg-gradient-to-b from-[#FFFFFF] via-[#FAFBF9] to-[#EFF4F1] border-[#8AB0A0] border-b-[#628C7B] hover:border-[#5D8C79] hover:border-b-[#416C5B] shadow-[inset_0_2px_0_rgba(255,255,255,0.92),0_3px_8px_rgba(38,70,58,0.07)]'
            : 'bg-gradient-to-b from-[#FFFFFF] via-[#FAF9F5] to-[#EFEEE8] border-[#CECBBF] border-b-[#B4B1A6] hover:border-[#AAA699] hover:border-b-[#8E8B80] shadow-[inset_0_2px_0_rgba(255,255,255,0.92),0_3px_8px_rgba(48,46,40,0.06)]';

  const statusTextClass =
    node.status === 'complete'
      ? 'text-[#1D5A3D]'
      : node.status === 'running' || node.status === 'ready'
        ? 'text-[#215D4D]'
        : node.status === 'blocked'
          ? 'text-[#9A530A]'
          : node.status === 'unavailable'
            ? 'text-[#5A645E]'
            : 'text-[#66706A]';

  // Tactile stamped ceramic icon badge inside each card
  const iconTileClass = isHoldout
    ? 'bg-gradient-to-b from-[#F4F7FC] to-[#E2E8F4] border-2 border-[#9CA9C4] border-b-[3px] border-b-[#7A89A8] text-[#35466B]'
    : isBlocked
      ? 'bg-gradient-to-b from-[#FFF9ED] to-[#F9E7C6] border-2 border-[#DFB06B] border-b-[3px] border-b-[#C08635] text-[#8E4F0A]'
      : isComplete || isReady
        ? 'bg-gradient-to-b from-[#F2FAF5] to-[#DDF0E5] border-2 border-[#8EC0A5] border-b-[3px] border-b-[#5F9679] text-[#1B5137]'
        : 'bg-gradient-to-b from-[#FAF9F6] to-[#E9E7DF] border-2 border-[#CDCBC1] border-b-[3px] border-b-[#B0AEA3] text-[#4C5650]';

  // Crisp porcelain connector sockets on left/right edges
  const portColor = isHoldout
    ? selected || isComplete
      ? 'bg-[#F4F7FC] border-[#4B5E8B]'
      : 'bg-[#F8F9FC] border-[#8D9AB5]'
    : isBlocked
      ? 'bg-[#FFF8EB] border-[#C47E24]'
      : isComplete || isReady
        ? 'bg-[#F1FAF5] border-[#2D6A4F]'
        : 'bg-[#FAF9F5] border-[#B0AEA3]';

  return (
    <div className="relative" data-workflow-node={node.id}>
      {/* Sculpted input socket peg (left edge) */}
      {!compactMobile && node.id !== 'import' && (
        <span
          data-port-in={node.id}
          aria-hidden="true"
          className={`pointer-events-none absolute -left-[7px] top-1/2 -translate-y-1/2 z-10 w-3.5 h-3.5 rounded-full border-2 shadow-[0_1.5px_0_rgba(30,36,32,0.16)] transition-transform duration-150 ${portColor} ${
            selected && enhancedVisuals ? 'scale-115' : 'scale-100'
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
        className={`wf-cartoon-card w-full text-left rounded-2xl border-2 px-3.5 py-3 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#24533E] ${surfaceAndRimClass}`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${iconTileClass}`}
            >
              <Icon className="w-3.5 h-3.5 stroke-[2.25]" aria-hidden="true" />
            </span>
            <span className="type-data font-semibold text-[#55615A] shrink-0">
              {node.stepCode}
            </span>
          </div>

          {/* Non-hue-only status indicator (icon + explicit text label) */}
          <span className={`inline-flex items-center gap-1 type-meta font-semibold shrink-0 ${statusTextClass}`}>
            {renderStatusGlyph(node.status)}
            <span>{node.statusLabel}</span>
          </span>
        </div>

        <h3 className="mt-2.5 type-label font-semibold text-[#141E18] leading-snug truncate">
          {node.title}
        </h3>

        <p className="mt-1 type-meta font-semibold text-[#2A3730] tabular-nums leading-snug truncate">
          {node.primaryMetric}
        </p>

        {node.blockerMessage ? (
          <p className="mt-1.5 type-meta font-medium text-[#8B4D0A] leading-relaxed line-clamp-2">
            {node.blockerMessage}
          </p>
        ) : (
          <p className="mt-1.5 type-meta text-[#46534C] leading-relaxed truncate">
            {node.secondaryNote}
          </p>
        )}
      </button>

      {/* Sculpted output socket peg (right edge) */}
      {!compactMobile && node.id !== 'release' && (
        <span
          data-port-out={node.id}
          aria-hidden="true"
          className={`pointer-events-none absolute -right-[7px] top-1/2 -translate-y-1/2 z-10 w-3.5 h-3.5 rounded-full border-2 shadow-[0_1.5px_0_rgba(30,36,32,0.16)] transition-transform duration-150 ${portColor} ${
            selected && enhancedVisuals ? 'scale-115' : 'scale-100'
          }`}
        />
      )}
    </div>
  );
};
