import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FlaskConical,
  GitBranch,
  Lock,
  ShieldAlert,
} from 'lucide-react';
import type {
  NutritionActionTarget,
  NutritionNodeStatus,
  NutritionResearchNode,
  NutritionResearchNodeId,
  NutritionResearchWorkflowModel,
} from '../../engine/nutritionRiskContract';

interface NutritionWorkflowBranchProps {
  model: NutritionResearchWorkflowModel;
  onAction: (target: NutritionActionTarget) => void;
}

const NAV_ORDER: NutritionResearchNodeId[] = [
  'reviewed-followups',
  'eligibility-splits',
  'train-val',
  'baseline-mlp',
  'calibration',
  'locked-test',
  'evaluate',
  'reviewer-decision',
];

function nodeStatusStyles(status: NutritionNodeStatus): {
  border: string;
  badgeBg: string;
  badgeText: string;
  dot: string;
} {
  switch (status) {
    case 'done':
      return {
        border: 'border-emerald-500/60',
        badgeBg: 'bg-emerald-500/15',
        badgeText: 'text-emerald-300',
        dot: 'bg-emerald-400',
      };
    case 'active':
      return {
        border: 'border-cyan-400/70',
        badgeBg: 'bg-cyan-500/15',
        badgeText: 'text-cyan-200',
        dot: 'bg-cyan-400',
      };
    case 'blocked':
      return {
        border: 'border-rose-400/70',
        badgeBg: 'bg-rose-500/15',
        badgeText: 'text-rose-200',
        dot: 'bg-rose-400',
      };
    case 'keep-baseline':
      return {
        border: 'border-amber-400/75',
        badgeBg: 'bg-amber-500/15',
        badgeText: 'text-amber-200',
        dot: 'bg-amber-400',
      };
    case 'not-enough-evidence':
      return {
        border: 'border-slate-400/65',
        badgeBg: 'bg-slate-400/15',
        badgeText: 'text-slate-200',
        dot: 'bg-slate-300',
      };
    default:
      return {
        border: 'border-[#2B3D34]',
        badgeBg: 'bg-[#1A2821]',
        badgeText: 'text-[#9BB0A3]',
        dot: 'bg-[#566C60]',
      };
  }
}

/**
 * Nutrition Research split/join workflow DAG (strictly separate from Lens Vision).
 * Uses opaque instrument cards + crisp SVG connectors (zero WebGL), full keyboard navigation,
 * true join enforcement on Evaluate, and direct deep-link actions on blocked nodes.
 */
export const NutritionWorkflowBranch: React.FC<NutritionWorkflowBranchProps> = ({
  model,
  onAction,
}) => {
  const [selectedId, setSelectedId] = useState<NutritionResearchNodeId>('reviewed-followups');
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const buttonRefs = useRef<Partial<Record<NutritionResearchNodeId, HTMLButtonElement | null>>>({});

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const nodeById = useMemo(() => {
    const map = new Map<NutritionResearchNodeId, NutritionResearchNode>();
    for (const n of model.nodes) map.set(n.id, n);
    return map;
  }, [model.nodes]);

  const selectedNode = nodeById.get(selectedId) ?? model.nodes[0];

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentId: NutritionResearchNodeId) => {
    const idx = NAV_ORDER.indexOf(currentId);
    if (idx < 0) return;
    let nextIdx = idx;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      nextIdx = (idx + 1) % NAV_ORDER.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      nextIdx = (idx - 1 + NAV_ORDER.length) % NAV_ORDER.length;
    } else if (e.key === 'Home') {
      e.preventDefault();
      nextIdx = 0;
    } else if (e.key === 'End') {
      e.preventDefault();
      nextIdx = NAV_ORDER.length - 1;
    } else {
      return;
    }
    const nextId = NAV_ORDER[nextIdx];
    setSelectedId(nextId);
    buttonRefs.current[nextId]?.focus();
  };

  const renderNodeCard = (id: NutritionResearchNodeId) => {
    const node = nodeById.get(id);
    if (!node) return null;
    const styles = nodeStatusStyles(node.status);
    const isSelected = selectedId === id;

    return (
      <button
        key={id}
        ref={(el) => {
          buttonRefs.current[id] = el;
        }}
        type="button"
        role="option"
        aria-selected={isSelected}
        data-testid={`nutrition-wf-node-${id}`}
        data-node-status={node.status}
        onClick={() => setSelectedId(id)}
        onKeyDown={(e) => handleKeyDown(e, id)}
        className={`w-full text-left rounded-xl border bg-[#111C17] px-3.5 py-3 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
          styles.border
        } ${isSelected ? 'ring-2 ring-emerald-400/90 bg-[#16251E]' : 'hover:bg-[#15221C]'}`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-semibold text-[#8CA697]">{node.code}</span>
          <span
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${styles.badgeBg} ${styles.badgeText}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${styles.dot}`} />
            {node.statusLabel}
          </span>
        </div>
        <p className="mt-1.5 text-sm font-semibold text-[#F1F6F2] leading-snug">{node.title}</p>
        <p className="mt-1 font-mono text-[11px] text-[#A9BEB1] truncate">{node.shortMetric}</p>
      </button>
    );
  };

  const devEdgeColor = model.hasDevArtifact ? '#34D399' : '#4C6458';
  const holdoutEdgeColor = model.hasLockedHoldoutReport ? '#38BDF8' : '#4C6458';
  const joinEdgeColor = model.joinReady ? '#34D399' : '#F43F5E';

  return (
    <div
      className="space-y-4"
      data-testid="nutrition-workflow-branch"
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
    >
      {/* Top Status Strip */}
      <div className="rounded-xl border border-[#24362D] bg-[#0B1410] px-4 py-3 text-[#EAF2EC] flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <FlaskConical className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            <h3 className="font-serif text-base font-medium text-[#F4F8F5]">{model.branchTitle}</h3>
            <span className="rounded bg-[#192A22] border border-[#2D473B] px-2 py-0.5 font-mono text-[10px] text-emerald-300">
              Separate from Lens Vision
            </span>
          </div>
          <p className="text-xs text-[#A9BEB1]">
            {model.overallBlocker ?? 'Development and locked holdout reports joined for human reviewer decision.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="nutrition-wf-verdict"
            className={`rounded-md px-2.5 py-1 font-mono text-xs font-semibold border ${
              model.comparisonVerdict === 'keep_baseline'
                ? 'border-amber-400/60 bg-amber-500/15 text-amber-200'
                : model.comparisonVerdict === 'not_enough_evidence'
                  ? 'border-slate-400/60 bg-slate-500/15 text-slate-200'
                  : model.joinReady
                    ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
                    : 'border-rose-400/60 bg-rose-500/15 text-rose-200'
            }`}
          >
            {model.verdictBadge}
          </span>
        </div>
      </div>

      {/* Main Split/Join Graph Stage + Contextual Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div
          role="listbox"
          aria-label="Nutrition Research pipeline nodes"
          className="xl:col-span-8 rounded-xl border border-[#24362D] bg-[#0B1410] p-4 sm:p-5 space-y-5 overflow-x-auto"
        >
          {/* Trunk Row: Reviewed follow-ups → Eligibility + group splits */}
          <div className="space-y-2">
            <p className="font-mono text-[10px] uppercase tracking-wider text-[#7C9688]">
              1. Cohort &amp; Leak-Free Split Gate
            </p>
            <div className="grid grid-cols-1 md:grid-cols-[1fr_40px_1fr] gap-2 items-center">
              {renderNodeCard('reviewed-followups')}
              <div className="hidden md:flex justify-center" aria-hidden="true">
                <svg width="40" height="24" viewBox="0 0 40 24">
                  <line
                    x1="2"
                    y1="12"
                    x2="34"
                    y2="12"
                    stroke={nodeById.get('reviewed-followups')?.status === 'done' ? '#34D399' : '#4C6458'}
                    strokeWidth="2"
                  />
                  <polygon
                    points="38,12 31,8 31,16"
                    fill={nodeById.get('reviewed-followups')?.status === 'done' ? '#34D399' : '#4C6458'}
                  />
                </svg>
              </div>
              {renderNodeCard('eligibility-splits')}
            </div>
          </div>

          {/* Split Indicator */}
          <div className="flex items-center gap-2 text-[11px] font-mono text-[#8CA697]">
            <GitBranch className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>True Split: Development branch vs. Sealed Locked Test holdout (zero group overlap)</span>
          </div>

          {/* Parallel Branches */}
          <div className="space-y-3">
            {/* Branch A: Development (Train/val → Baseline + MLP → Calibration) */}
            <div className="rounded-lg border border-[#1E3128] bg-[#0F1B15] p-3 space-y-2">
              <p className="font-mono text-[10px] uppercase tracking-wider text-emerald-300/80">
                2A. Development Branch (Train / Validation Only)
              </p>
              <div className="grid grid-cols-1 md:grid-cols-[1fr_28px_1fr_28px_1fr] gap-2 items-center">
                {renderNodeCard('train-val')}
                <div className="hidden md:flex justify-center" aria-hidden="true">
                  <svg width="28" height="24" viewBox="0 0 28 24">
                    <line x1="2" y1="12" x2="22" y2="12" stroke={devEdgeColor} strokeWidth="2" />
                    <polygon points="26,12 20,8 20,16" fill={devEdgeColor} />
                  </svg>
                </div>
                {renderNodeCard('baseline-mlp')}
                <div className="hidden md:flex justify-center" aria-hidden="true">
                  <svg width="28" height="24" viewBox="0 0 28 24">
                    <line x1="2" y1="12" x2="22" y2="12" stroke={devEdgeColor} strokeWidth="2" />
                    <polygon points="26,12 20,8 20,16" fill={devEdgeColor} />
                  </svg>
                </div>
                {renderNodeCard('calibration')}
              </div>
            </div>

            {/* Branch B: Locked Test Holdout */}
            <div className="rounded-lg border border-[#1D303A] bg-[#0E191E] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono text-[10px] uppercase tracking-wider text-sky-300/85 inline-flex items-center gap-1.5">
                  <Lock className="w-3 h-3" aria-hidden="true" />
                  2B. Locked Test Holdout Branch (Never Seen During Fit or Calibration)
                </p>
                <span className="font-mono text-[10px] text-sky-200/75">
                  {model.hasLockedHoldoutReport ? 'Holdout report present' : 'Sealed'}
                </span>
              </div>
              <div className="max-w-md">{renderNodeCard('locked-test')}</div>
            </div>
          </div>

          {/* True Join Connector SVG */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
              <span className={model.joinReady ? 'text-emerald-300' : 'text-rose-300'}>
                3. True Join Gate — requires BOTH Calibrated Dev Artifact ({model.hasDevArtifact ? '✓' : 'missing'}) AND Locked Test Report ({model.hasLockedHoldoutReport ? '✓' : 'missing'})
              </span>
            </div>

            <div className="hidden md:block" aria-hidden="true">
              <svg width="100%" height="26" viewBox="0 0 600 26" preserveAspectRatio="none">
                <path
                  d="M 160 2 C 160 16, 260 12, 300 24"
                  fill="none"
                  stroke={devEdgeColor}
                  strokeWidth="2"
                  strokeDasharray={model.hasDevArtifact ? undefined : '5 4'}
                />
                <path
                  d="M 440 2 C 440 16, 340 12, 300 24"
                  fill="none"
                  stroke={holdoutEdgeColor}
                  strokeWidth="2"
                  strokeDasharray={model.hasLockedHoldoutReport ? undefined : '5 4'}
                />
                <circle
                  cx="300"
                  cy="22"
                  r="4"
                  fill={joinEdgeColor}
                  className={!reducedMotion && model.joinReady ? 'motion-safe:animate-pulse' : undefined}
                />
              </svg>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[1fr_40px_1fr] gap-2 items-center">
              {renderNodeCard('evaluate')}
              <div className="hidden md:flex justify-center" aria-hidden="true">
                <svg width="40" height="24" viewBox="0 0 40 24">
                  <line x1="2" y1="12" x2="34" y2="12" stroke={joinEdgeColor} strokeWidth="2" />
                  <polygon points="38,12 31,8 31,16" fill={joinEdgeColor} />
                </svg>
              </div>
              {renderNodeCard('reviewer-decision')}
            </div>
          </div>

          <p className="text-[11px] font-mono text-[#7C9688]">
            Keyboard: Arrow keys move across nodes · Home/End jump · Zero automatic promotion · PeteyPlant remains read-only.
          </p>
        </div>

        {/* Contextual Node Inspector */}
        {selectedNode && (
          <aside
            aria-label="Nutrition Research node inspector"
            data-testid="nutrition-wf-inspector"
            className="xl:col-span-4 rounded-xl border border-[#D4D8CE] bg-white p-5 space-y-4"
          >
            <div className="pb-3 border-b border-[#E5E8DF] space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-[#224434]">
                  {selectedNode.code}
                </span>
                <span className="font-mono text-xs font-semibold text-[#3C4B40]">
                  {selectedNode.statusLabel}
                </span>
              </div>
              <h4 className="font-serif text-lg font-medium text-[#162019]">
                {selectedNode.title}
              </h4>
              <p className="text-xs text-[#4C5B50] leading-relaxed">{selectedNode.detailNote}</p>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-wide text-[#556359] mb-1">
                  Inputs
                </p>
                <ul className="space-y-1 text-[#26342B]">
                  {selectedNode.inputs.map((item) => (
                    <li key={item} className="flex items-start gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#225840] shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-lg border border-[#E2E5DC] bg-[#F7F8F4] px-3 py-2">
                <p className="font-mono text-[10px] font-bold uppercase tracking-wide text-[#556359]">
                  Output artifact
                </p>
                <p className="font-mono text-xs text-[#19261E] mt-0.5">{selectedNode.outputArtifact}</p>
              </div>

              {selectedNode.blocker && (
                <div
                  data-testid="nutrition-wf-blocker"
                  className="rounded-lg border border-[#E2C5C1] bg-[#FDF4F3] px-3 py-2.5 space-y-1"
                >
                  <p className="font-mono text-[10px] font-bold uppercase tracking-wide text-[#8A231D] inline-flex items-center gap-1">
                    {selectedNode.status === 'blocked' ? (
                      <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    Active blocker
                  </p>
                  <p className="text-xs text-[#5E201C] leading-relaxed">{selectedNode.blocker}</p>
                </div>
              )}

              <button
                type="button"
                data-testid="nutrition-workflow-next-action"
                onClick={() => onAction(selectedNode.nextActionTarget)}
                className="mac-button-primary w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold cursor-pointer"
              >
                <span>{selectedNode.nextActionLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
