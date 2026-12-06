import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  Cpu,
  FlaskConical,
  Gauge,
  GitBranch,
  HelpCircle,
  Lock,
  Scale,
  ShieldAlert,
  SlidersHorizontal,
  UserCheck,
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

const NODE_ICONS: Record<NutritionResearchNodeId, React.FC<{ className?: string }>> = {
  'reviewed-followups': ClipboardCheck,
  'eligibility-splits': GitBranch,
  'train-val': SlidersHorizontal,
  'baseline-mlp': Cpu,
  calibration: Gauge,
  'locked-test': Lock,
  evaluate: FlaskConical,
  'reviewer-decision': UserCheck,
};

function renderStatusGlyph(status: NutritionNodeStatus) {
  switch (status) {
    case 'done':
      return <CheckCircle2 className="w-3.5 h-3.5 text-[#1F6A47] shrink-0" aria-hidden="true" />;
    case 'active':
      return <Circle className="w-3.5 h-3.5 text-[#226A59] shrink-0" aria-hidden="true" />;
    case 'blocked':
      return <ShieldAlert className="w-3.5 h-3.5 text-[#A5362B] shrink-0" aria-hidden="true" />;
    case 'keep-baseline':
      return <Scale className="w-3.5 h-3.5 text-[#A55D10] shrink-0" aria-hidden="true" />;
    case 'not-enough-evidence':
      return <HelpCircle className="w-3.5 h-3.5 text-[#51607A] shrink-0" aria-hidden="true" />;
    default:
      return <Circle className="w-3.5 h-3.5 text-[#838C86] shrink-0" aria-hidden="true" />;
  }
}

function nodeCartoonStyles(
  status: NutritionNodeStatus,
  isHoldout: boolean,
  isSelected: boolean,
): {
  surfaceAndRim: string;
  statusText: string;
  iconTile: string;
} {
  if (isHoldout) {
    return {
      surfaceAndRim: isSelected
        ? 'bg-gradient-to-b from-[#FFFFFF] via-[#F7F8FC] to-[#EAEFF8] border-[#4B5E8B] border-b-[#324269] ring-2 ring-[#586A94]/25 shadow-[inset_0_2px_0_rgba(255,255,255,0.95),0_6px_14px_rgba(45,58,88,0.12)]'
        : 'bg-gradient-to-b from-[#FFFFFF] via-[#F9FAFC] to-[#EEF1F7] border-[#9AA6BF] border-b-[#7885A3] hover:border-[#68799E] hover:border-b-[#4F5F85] shadow-[inset_0_2px_0_rgba(255,255,255,0.92),0_3px_8px_rgba(52,64,92,0.07)]',
      statusText:
        status === 'done'
          ? 'text-[#1D5A3D]'
          : status === 'blocked'
            ? 'text-[#963128]'
            : 'text-[#41527A]',
      iconTile:
        'bg-gradient-to-b from-[#F4F7FC] to-[#E2E8F4] border-2 border-[#9CA9C4] border-b-[3px] border-b-[#7A89A8] text-[#35466B]',
    };
  }

  switch (status) {
    case 'done':
      return {
        surfaceAndRim: isSelected
          ? 'bg-gradient-to-b from-[#FFFFFF] via-[#F9FBF8] to-[#ECF3EE] border-[#24533E] border-b-[#173A2A] ring-2 ring-[#2D6A4F]/22 shadow-[inset_0_2px_0_rgba(255,255,255,0.95),0_6px_14px_rgba(23,58,42,0.13)]'
          : 'bg-gradient-to-b from-[#FFFFFF] via-[#FAFDFB] to-[#EDF5F0] border-[#78A98E] border-b-[#4F8367] hover:border-[#4E8869] hover:border-b-[#36654C] shadow-[inset_0_2px_0_rgba(255,255,255,0.92),0_3px_8px_rgba(32,74,54,0.08)]',
        statusText: 'text-[#1D5A3D]',
        iconTile:
          'bg-gradient-to-b from-[#F2FAF5] to-[#DDF0E5] border-2 border-[#8EC0A5] border-b-[3px] border-b-[#5F9679] text-[#1B5137]',
      };
    case 'active':
      return {
        surfaceAndRim: isSelected
          ? 'bg-gradient-to-b from-[#FFFFFF] via-[#F8FBF9] to-[#EAF3EE] border-[#24533E] border-b-[#173A2A] ring-2 ring-[#2D6A4F]/22 shadow-[inset_0_2px_0_rgba(255,255,255,0.95),0_6px_14px_rgba(23,58,42,0.13)]'
          : 'bg-gradient-to-b from-[#FFFFFF] via-[#FAFBF9] to-[#EFF4F1] border-[#8AB0A0] border-b-[#628C7B] hover:border-[#5D8C79] hover:border-b-[#416C5B] shadow-[inset_0_2px_0_rgba(255,255,255,0.92),0_3px_8px_rgba(38,70,58,0.07)]',
        statusText: 'text-[#215D4D]',
        iconTile:
          'bg-gradient-to-b from-[#F2FAF7] to-[#DCEFE7] border-2 border-[#88B8A7] border-b-[3px] border-b-[#5C917F] text-[#1D5647]',
      };
    case 'blocked':
      return {
        surfaceAndRim: isSelected
          ? 'bg-gradient-to-b from-[#FFFFFF] via-[#FFF9F8] to-[#F8EAE7] border-[#B2473D] border-b-[#8A2F26] ring-2 ring-[#C55B51]/22 shadow-[inset_0_2px_0_rgba(255,255,255,0.95),0_6px_14px_rgba(138,47,38,0.12)]'
          : 'bg-gradient-to-b from-[#FFFFFF] via-[#FFFBF9] to-[#F8ECE9] border-[#D69289] border-b-[#B3665C] hover:border-[#BE6C62] hover:border-b-[#984A40] shadow-[inset_0_2px_0_rgba(255,255,255,0.92),0_3px_8px_rgba(148,58,48,0.08)]',
        statusText: 'text-[#963128]',
        iconTile:
          'bg-gradient-to-b from-[#FFF6F4] to-[#F7DFDC] border-2 border-[#DDA098] border-b-[3px] border-b-[#BC7167] text-[#8E2D24]',
      };
    case 'keep-baseline':
      return {
        surfaceAndRim: isSelected
          ? 'bg-gradient-to-b from-[#FFFFFF] via-[#FFFBF4] to-[#F8EEE0] border-[#BD7922] border-b-[#945B12] ring-2 ring-[#D4913B]/25 shadow-[inset_0_2px_0_rgba(255,255,255,0.95),0_6px_14px_rgba(148,91,18,0.12)]'
          : 'bg-gradient-to-b from-[#FFFFFF] via-[#FFFCF7] to-[#F8F0E3] border-[#D8A45B] border-b-[#BA8030] hover:border-[#C28430] hover:border-b-[#9E671D] shadow-[inset_0_2px_0_rgba(255,255,255,0.92),0_3px_8px_rgba(148,91,18,0.08)]',
        statusText: 'text-[#9A530A]',
        iconTile:
          'bg-gradient-to-b from-[#FFF9ED] to-[#F9E7C6] border-2 border-[#DFB06B] border-b-[3px] border-b-[#C08635] text-[#8E4F0A]',
      };
    case 'not-enough-evidence':
      return {
        surfaceAndRim: isSelected
          ? 'bg-gradient-to-b from-[#FFFFFF] via-[#F7F8FB] to-[#E9EDF5] border-[#596882] border-b-[#3E4C63] ring-2 ring-[#6C7C99]/22 shadow-[inset_0_2px_0_rgba(255,255,255,0.95),0_6px_14px_rgba(62,76,99,0.12)]'
          : 'bg-gradient-to-b from-[#FFFFFF] via-[#F9FAFC] to-[#ECEFF5] border-[#A7B1C2] border-b-[#8390A6] hover:border-[#7E8BA3] hover:border-b-[#606E87] shadow-[inset_0_2px_0_rgba(255,255,255,0.92),0_3px_8px_rgba(62,76,99,0.07)]',
        statusText: 'text-[#45536B]',
        iconTile:
          'bg-gradient-to-b from-[#F5F7FA] to-[#E4E8F0] border-2 border-[#B3BCCB] border-b-[3px] border-b-[#8E99AD] text-[#45536B]',
      };
    default:
      return {
        surfaceAndRim: isSelected
          ? 'bg-gradient-to-b from-[#FFFFFF] via-[#FAF9F5] to-[#EAE8E0] border-[#4F5D55] border-b-[#36423B] ring-2 ring-[#5E6D64]/20 shadow-[inset_0_2px_0_rgba(255,255,255,0.95),0_6px_14px_rgba(48,46,40,0.10)]'
          : 'bg-gradient-to-b from-[#FFFFFF] via-[#FAF9F5] to-[#EFEEE8] border-[#CECBBF] border-b-[#B4B1A6] hover:border-[#AAA699] hover:border-b-[#8E8B80] shadow-[inset_0_2px_0_rgba(255,255,255,0.92),0_3px_8px_rgba(48,46,40,0.06)]',
        statusText: 'text-[#626C66]',
        iconTile:
          'bg-gradient-to-b from-[#FAF9F6] to-[#E9E7DF] border-2 border-[#CDCBC1] border-b-[3px] border-b-[#B0AEA3] text-[#4C5650]',
      };
  }
}

/**
 * Nutrition Research split/join workflow DAG (strictly separate from Lens Vision).
 * Uses tactile porcelain 2D illustrated cards + crisp SVG connectors (zero WebGL),
 * full keyboard navigation, true join enforcement on Evaluate, and direct deep-link actions.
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
    const isHoldout = id === 'locked-test';
    const isSelected = selectedId === id;
    const styles = nodeCartoonStyles(node.status, isHoldout, isSelected);
    const Icon = NODE_ICONS[id];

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
        className={`wf-cartoon-card w-full text-left rounded-2xl border-2 px-3.5 py-3 cursor-pointer focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#24533E] ${styles.surfaceAndRim}`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${styles.iconTile}`}
            >
              <Icon className="w-3.5 h-3.5 stroke-[2.25]" aria-hidden="true" />
            </span>
            <span className="type-data font-semibold text-[#55615A] shrink-0">
              {node.code}
            </span>
          </div>
          <span className={`inline-flex items-center gap-1 type-meta font-semibold shrink-0 ${styles.statusText}`}>
            {renderStatusGlyph(node.status)}
            <span>{node.statusLabel}</span>
          </span>
        </div>
        <p className="mt-2 type-label font-semibold text-[#141E18] leading-snug">
          {node.title}
        </p>
        <p className="mt-1 type-meta font-semibold text-[#2A3730] tabular-nums truncate">
          {node.shortMetric}
        </p>
      </button>
    );
  };

  const trunkEdgeColor = nodeById.get('reviewed-followups')?.status === 'done' ? '#2D6A4F' : '#AEACA3';
  const devEdgeColor = model.hasDevArtifact ? '#2D6A4F' : '#AEACA3';
  const holdoutEdgeColor = model.hasLockedHoldoutReport ? '#4B5E8B' : '#9AA6BF';
  const joinEdgeColor = model.joinReady ? '#2D6A4F' : '#B84B41';

  return (
    <div
      className="space-y-4"
      data-testid="nutrition-workflow-branch"
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
    >
      {/* Top Status Strip */}
      <div className="wf-cartoon-card rounded-2xl px-5 py-4 text-[#141E18] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-gradient-to-b from-[#F2FAF5] to-[#DDF0E5] border-2 border-[#8EC0A5] border-b-[3px] border-b-[#5F9679] text-[#1B5137] flex items-center justify-center shrink-0 mt-0.5">
            <FlaskConical className="w-4 h-4 stroke-[2.25]" aria-hidden="true" />
          </span>
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <h3 className="type-card-title text-[#141E18]">
                {model.branchTitle}
              </h3>
              <span className="type-meta font-medium text-[#46534C]">
                · Separate from Lens Vision
              </span>
            </div>
            <p className="type-body text-[15px] text-[#35433B]">
              {model.overallBlocker ?? 'Development and locked holdout reports joined for human reviewer decision.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span
            data-testid="nutrition-wf-verdict"
            className={`rounded-xl px-3.5 py-1.5 type-meta font-semibold border-2 border-b-[3px] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] ${
              model.comparisonVerdict === 'keep_baseline'
                ? 'bg-gradient-to-b from-[#FFFDF7] to-[#F8EBCE] border-[#D6A052] border-b-[#B57B28] text-[#864B08]'
                : model.comparisonVerdict === 'not_enough_evidence'
                  ? 'bg-gradient-to-b from-[#FFFFFF] to-[#ECEFF5] border-[#AAB4C5] border-b-[#8390A6] text-[#414D63]'
                  : model.joinReady
                    ? 'bg-gradient-to-b from-[#F6FCF8] to-[#E2F2E8] border-[#78A98E] border-b-[#4F8367] text-[#1A5438]'
                    : 'bg-gradient-to-b from-[#FFFBF9] to-[#F8E7E4] border-[#D69289] border-b-[#B3665C] text-[#8B2B22]'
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
          className="xl:col-span-8 wf-cartoon-card wf-instrument-grid rounded-2xl p-4 sm:p-5 space-y-5 overflow-x-auto"
        >
          {/* Trunk Row: Reviewed follow-ups → Eligibility + group splits */}
          <div className="space-y-2.5">
            <p className="type-meta font-semibold tracking-wide text-[#3C4941]">
              1. Cohort &amp; Leak-Free Split Gate
            </p>
            <div className="grid grid-cols-1 md:grid-cols-[1fr_40px_1fr] gap-2 items-center">
              {renderNodeCard('reviewed-followups')}
              <div className="hidden md:flex justify-center" aria-hidden="true">
                <svg width="40" height="24" viewBox="0 0 40 24">
                  <line
                    x1="2"
                    y1="12"
                    x2="33"
                    y2="12"
                    stroke="#FAF8F3"
                    strokeWidth="5"
                    strokeLinecap="round"
                  />
                  <line
                    x1="2"
                    y1="12"
                    x2="33"
                    y2="12"
                    stroke={trunkEdgeColor}
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                  <polygon
                    points="38,12 30,7.5 30,16.5"
                    fill={trunkEdgeColor}
                  />
                </svg>
              </div>
              {renderNodeCard('eligibility-splits')}
            </div>
          </div>

          {/* Split Indicator */}
          <div className="flex items-center gap-2 type-meta font-semibold text-[#35433B]">
            <GitBranch className="w-4 h-4 text-[#2D6A4F] shrink-0" aria-hidden="true" />
            <span>True Split: Development branch vs. Sealed Locked Test holdout (zero group overlap)</span>
          </div>

          {/* Parallel Branches */}
          <div className="space-y-3.5">
            {/* Branch A: Development (Train/val → Baseline + MLP → Calibration) */}
            <div className="wf-cartoon-card rounded-2xl border-2 border-[#C7D6CC] bg-gradient-to-b from-[#FAFDFB]/95 via-[#F4F8F5]/95 to-[#EBF2ED]/95 p-4 space-y-2.5">
              <p className="type-meta font-semibold tracking-wide text-[#1D4E38]">
                2A. Development Branch (Train / Validation Only)
              </p>
              <div className="grid grid-cols-1 md:grid-cols-[1fr_28px_1fr_28px_1fr] gap-2 items-center">
                {renderNodeCard('train-val')}
                <div className="hidden md:flex justify-center" aria-hidden="true">
                  <svg width="28" height="24" viewBox="0 0 28 24">
                    <line x1="2" y1="12" x2="21" y2="12" stroke="#F4F8F5" strokeWidth="5" strokeLinecap="round" />
                    <line x1="2" y1="12" x2="21" y2="12" stroke={devEdgeColor} strokeWidth="2.4" strokeLinecap="round" />
                    <polygon points="26,12 19,7.5 19,16.5" fill={devEdgeColor} />
                  </svg>
                </div>
                {renderNodeCard('baseline-mlp')}
                <div className="hidden md:flex justify-center" aria-hidden="true">
                  <svg width="28" height="24" viewBox="0 0 28 24">
                    <line x1="2" y1="12" x2="21" y2="12" stroke="#F4F8F5" strokeWidth="5" strokeLinecap="round" />
                    <line x1="2" y1="12" x2="21" y2="12" stroke={devEdgeColor} strokeWidth="2.4" strokeLinecap="round" />
                    <polygon points="26,12 19,7.5 19,16.5" fill={devEdgeColor} />
                  </svg>
                </div>
                {renderNodeCard('calibration')}
              </div>
            </div>

            {/* Branch B: Locked Test Holdout */}
            <div className="wf-cartoon-card rounded-2xl border-2 border-[#C6CEDE] bg-gradient-to-b from-[#FAFBFE]/95 via-[#F3F5FA]/95 to-[#E9EDF6]/95 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="type-meta font-semibold tracking-wide text-[#35466B] inline-flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  2B. Locked Test Holdout Branch (Never Seen During Fit or Calibration)
                </p>
                <span className="type-meta font-semibold text-[#42527A]">
                  {model.hasLockedHoldoutReport ? 'Holdout report present' : 'Sealed'}
                </span>
              </div>
              <div className="max-w-md">{renderNodeCard('locked-test')}</div>
            </div>
          </div>

          {/* True Join Connector SVG */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 type-meta font-semibold">
              <span className={model.joinReady ? 'text-[#1D5A3D]' : 'text-[#8F2D24]'}>
                3. True Join Gate — requires BOTH Calibrated Dev Artifact ({model.hasDevArtifact ? '✓' : 'missing'}) AND Locked Test Report ({model.hasLockedHoldoutReport ? '✓' : 'missing'})
              </span>
            </div>

            <div className="hidden md:block" aria-hidden="true">
              <svg width="100%" height="28" viewBox="0 0 600 28" preserveAspectRatio="none">
                <path
                  d="M 160 2 C 160 16, 260 12, 300 24"
                  fill="none"
                  stroke="#FAF8F3"
                  strokeWidth="5"
                  strokeLinecap="round"
                />
                <path
                  d="M 160 2 C 160 16, 260 12, 300 24"
                  fill="none"
                  stroke={devEdgeColor}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeDasharray={model.hasDevArtifact ? undefined : '6 4'}
                />
                <path
                  d="M 440 2 C 440 16, 340 12, 300 24"
                  fill="none"
                  stroke="#FAF8F3"
                  strokeWidth="5"
                  strokeLinecap="round"
                />
                <path
                  d="M 440 2 C 440 16, 340 12, 300 24"
                  fill="none"
                  stroke={holdoutEdgeColor}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeDasharray={model.hasLockedHoldoutReport ? undefined : '6 4'}
                />
                <circle
                  cx="300"
                  cy="22"
                  r="4.5"
                  fill={joinEdgeColor}
                  stroke="#FAF8F3"
                  strokeWidth="2"
                />
              </svg>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[1fr_40px_1fr] gap-2 items-center">
              {renderNodeCard('evaluate')}
              <div className="hidden md:flex justify-center" aria-hidden="true">
                <svg width="40" height="24" viewBox="0 0 40 24">
                  <line x1="2" y1="12" x2="33" y2="12" stroke="#FAF8F3" strokeWidth="5" strokeLinecap="round" />
                  <line x1="2" y1="12" x2="33" y2="12" stroke={joinEdgeColor} strokeWidth="2.4" strokeLinecap="round" />
                  <polygon points="38,12 30,7.5 30,16.5" fill={joinEdgeColor} />
                </svg>
              </div>
              {renderNodeCard('reviewer-decision')}
            </div>
          </div>

          <p className="type-meta text-[#4A5750]">
            Keyboard: Arrow keys move across nodes · Home/End jump · Zero automatic promotion · PeteyPlant remains read-only.
          </p>
        </div>

        {/* Contextual Node Inspector */}
        {selectedNode && (
          <aside
            aria-label="Nutrition Research node inspector"
            data-testid="nutrition-wf-inspector"
            className="xl:col-span-4 wf-cartoon-card rounded-2xl p-5 space-y-4"
          >
            <div className="pb-3.5 border-b border-[#E3E1D8] space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="type-data font-semibold text-[#1D5A3D]">
                  {selectedNode.code}
                </span>
                <span className="type-meta font-semibold text-[#29362E]">
                  {selectedNode.statusLabel}
                </span>
              </div>
              <h4 className="type-card-title text-[20px]">
                {selectedNode.title}
              </h4>
              <p className="type-body text-[15px] text-[#35433B]">{selectedNode.detailNote}</p>
            </div>

            <div className="space-y-3.5">
              <div>
                <p className="type-label text-[#141E18] mb-1.5">
                  Inputs
                </p>
                <ul className="space-y-1.5 type-body text-[15px] text-[#1F2C24]">
                  {selectedNode.inputs.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[#1D5A3D] shrink-0 mt-1" aria-hidden="true" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-xl border border-[#D8D6CC] bg-[#F6F4EE] px-3.5 py-2.5">
                <p className="type-label text-[#141E18]">
                  Output artifact
                </p>
                <p className="type-data text-[#141E18] mt-0.5 break-words">
                  {selectedNode.outputArtifact}
                </p>
              </div>

              {selectedNode.blocker && (
                <div
                  data-testid="nutrition-wf-blocker"
                  className="rounded-xl border border-[#E2C5C1] bg-[#FDF4F3] px-3.5 py-3 space-y-1"
                >
                  <p className="type-label text-[#8A231D] inline-flex items-center gap-1.5">
                    {selectedNode.status === 'blocked' ? (
                      <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                    )}
                    Active blocker
                  </p>
                  <p className="type-body text-[15px] text-[#5E201C]">{selectedNode.blocker}</p>
                </div>
              )}

              <button
                type="button"
                data-testid="nutrition-workflow-next-action"
                onClick={() => onAction(selectedNode.nextActionTarget)}
                className="wf-cartoon-card mac-button-primary w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl type-label cursor-pointer"
              >
                <span>{selectedNode.nextActionLabel}</span>
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
