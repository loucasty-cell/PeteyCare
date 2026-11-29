import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Droplets,
  Eye,
  Flower2,
  Maximize2,
  Minimize2,
  Play,
  ScanEye,
  ServerOff,
  ShieldAlert,
  Sprout,
  Trees,
  X,
} from 'lucide-react';
import { EngineMode, UrgencyLevel, ViewId } from '../types/lab';
import { StorageNotice } from '../store/storage';
import { useLab } from '../store/LabContext';
import { PeteyLogo } from './PeteyLogo';

export const UrgencyTag: React.FC<{ level: UrgencyLevel; compact?: boolean }> = ({
  level,
  compact = false,
}) => {
  const styles: Record<
    UrgencyLevel,
    { bg: string; text: string; border: string; icon: React.ReactNode }
  > = {
    Emergency: {
      bg: 'bg-[#FBE4DF]',
      text: 'text-[#8F241E]',
      border: 'border-[#E4B4AB]',
      icon: <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
    },
    Today: {
      bg: 'bg-[#FBF0D9]',
      text: 'text-[#78490B]',
      border: 'border-[#DFC28B]',
      icon: <Droplets className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
    },
    Check: {
      bg: 'bg-[#FBF0D9]',
      text: 'text-[#78490B]',
      border: 'border-[#DFC28B]',
      icon: <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
    },
    Monitor: {
      bg: 'bg-[#E3ECE0]',
      text: 'text-[#1E4332]',
      border: 'border-[#BFD3BA]',
      icon: <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
    },
    Routine: {
      bg: 'bg-[#E3ECE0]',
      text: 'text-[#1E4332]',
      border: 'border-[#BFD3BA]',
      icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
    },
  };

  const s = styles[level];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border font-semibold whitespace-nowrap shrink-0 ${s.bg} ${s.text} ${s.border} ${
        compact ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs'
      }`}
    >
      {s.icon}
      <span>{level}</span>
    </span>
  );
};

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex items-center p-1 rounded-[9px] bg-[#E4E6DE] border border-[#D4D7CC] gap-0.5 overflow-x-auto max-w-full"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            aria-pressed={active}
            className={`px-3 py-1.5 rounded-[6px] text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              active
                ? 'bg-white text-[#162019] shadow-[0_1px_2px_rgba(22,32,25,0.09)] border border-[#D4D7CC]'
                : 'text-[#4B5950] hover:text-[#162019] border border-transparent'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export const PageHeader: React.FC<{
  kicker: string;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ kicker, title, description, action }) => (
  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 mb-6 border-b border-[#D8DAD0]">
    <div className="max-w-3xl">
      <p className="text-xs font-semibold tracking-wide text-[#4B5950] mb-1">
        {kicker}
      </p>
      <h1 className="font-serif text-[30px] sm:text-[34px] leading-[1.12] font-medium tracking-[-0.02em] text-[#162019]">
        {title}
      </h1>
      <p className="mt-2 text-sm text-[#334138] leading-relaxed">{description}</p>
    </div>
    {action && <div className="shrink-0 flex items-center gap-2.5">{action}</div>}
  </div>
);

/**
 * High-contrast scientific KPI display following precision unit hierarchy:
 * large tabular value separated from muted physical unit, zero nested card clutter.
 */
export const MetricTile: React.FC<{
  label: string;
  value: string | number;
  unit?: string;
  subtext?: string;
  tone?: 'default' | 'good' | 'warn' | 'alert';
}> = ({ label, value, unit, subtext, tone = 'default' }) => {
  const toneClass =
    tone === 'good'
      ? 'text-[#1E4332]'
      : tone === 'warn'
        ? 'text-[#78490B]'
        : tone === 'alert'
          ? 'text-[#8F241E]'
          : 'text-[#162019]';

  return (
    <div className="p-4 sm:p-5 min-w-0">
      <p className="text-[13px] font-semibold text-[#4B5950] leading-snug">{label}</p>
      <p className={`mt-1.5 font-mono text-[26px] leading-none font-semibold tabular-nums ${toneClass}`}>
        <span>{value}</span>
        {unit && (
          <span className="ml-1.5 text-xs font-medium text-[#4B5950]">{unit}</span>
        )}
      </p>
      {subtext && (
        <p className="mt-1.5 text-xs text-[#4B5950] leading-snug tabular-nums">{subtext}</p>
      )}
    </div>
  );
};

/**
 * Progressive disclosure wrapper keeping secondary scientific citations,
 * methodology rationale, rule traces, and technical schemas 1 click away
 * without overwhelming daily PeteyPlant lab workflows.
 */
export const DisclosureSection: React.FC<{
  title: string;
  summary?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
  className?: string;
}> = ({ title, summary, defaultOpen = false, children, className = '' }) => {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className={`border-t border-[#D8DAD0] pt-3 ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-3 py-1 text-left cursor-pointer group"
      >
        <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-[#162019] group-hover:text-[#1E4332] transition-colors">
          {open ? (
            <ChevronDown className="w-4 h-4 text-[#1E4332] shrink-0" aria-hidden="true" />
          ) : (
            <ChevronRight className="w-4 h-4 text-[#4B5950] shrink-0" aria-hidden="true" />
          )}
          <span>{title}</span>
        </span>
        {summary && (
          <span className="text-xs font-mono text-[#4B5950] tabular-nums shrink-0">
            {summary}
          </span>
        )}
      </button>
      {open && <div className="mt-3 text-sm text-[#334138] leading-relaxed">{children}</div>}
    </div>
  );
};

export interface WorkflowStepItem {
  stepNumber: number;
  label: string;
  countLabel: string;
  targetView: ViewId;
  active: boolean;
  needsAttention: boolean;
}

const BOTANICAL_NODE_META: Record<
  number,
  {
    icon: React.FC<{ className?: string }>;
    roleLabel: string;
    botanicalTint: string;
  }
> = {
  1: {
    icon: Sprout,
    roleLabel: 'Trigger',
    botanicalTint: 'bg-[#E2EFE0] border-[#B6CCB2] text-[#1E4332]',
  },
  2: {
    icon: ScanEye,
    roleLabel: 'Foliage',
    botanicalTint: 'bg-[#DFEFE9] border-[#B2CFC4] text-[#194A3E]',
  },
  3: {
    icon: Flower2,
    roleLabel: 'Curate',
    botanicalTint: 'bg-[#E7EFE1] border-[#BFD1B2] text-[#285233]',
  },
  4: {
    icon: Trees,
    roleLabel: 'Canopy ML',
    botanicalTint: 'bg-[#E1ECE3] border-[#B5CBB9] text-[#1B4230]',
  },
  5: {
    icon: Droplets,
    roleLabel: 'Hydration',
    botanicalTint: 'bg-[#E0EFEF] border-[#B3CFD0] text-[#1F5050]',
  },
};

const VINE_FORWARD_PATH = 'M 3 20 C 11 20, 12 15, 17 15 C 22 15, 23 20, 30.5 20';
const VINE_REVERSE_PATH = 'M 30.5 20 C 23 20, 22 15, 17 15 C 12 15, 11 20, 3 20';

/**
 * 6 precision radial Duolingo-style botanical spark vectors (4-point star + leaf diamonds)
 * rendered via pure GPU CSS custom properties (--dx, --dy, --rot) with zero JS frame cost.
 */
const DUO_SPARK_VECTORS: ReadonlyArray<{
  readonly dx: string;
  readonly dy: string;
  readonly rot: string;
  readonly delayMs: number;
  readonly shape: 'star' | 'diamond';
  readonly color: string;
}> = [
  { dx: '-20px', dy: '-18px', rot: '-42deg', delayMs: 0, shape: 'star', color: '#28A86E' },
  { dx: '22px', dy: '-16px', rot: '48deg', delayMs: 25, shape: 'diamond', color: '#E09F24' },
  { dx: '25px', dy: '4px', rot: '30deg', delayMs: 40, shape: 'star', color: '#1E4332' },
  { dx: '-23px', dy: '6px', rot: '-35deg', delayMs: 30, shape: 'diamond', color: '#39B87D' },
  { dx: '4px', dy: '-24px', rot: '18deg', delayMs: 15, shape: 'star', color: '#E09F24' },
  { dx: '16px', dy: '18px', rot: '55deg', delayMs: 50, shape: 'diamond', color: '#28A86E' },
];

const DuoSparkBurst: React.FC<{ burstKey: number; tone: 'arrive' | 'complete' }> = ({
  burstKey,
  tone,
}) => (
  <span
    key={burstKey}
    aria-hidden="true"
    className="pointer-events-none absolute inset-0 overflow-visible"
  >
    <span
      className={`duo-anim-ring absolute inset-0 rounded-[9px] border-2 ${
        tone === 'complete' ? 'border-[#28A86E]' : 'border-[#E09F24]'
      }`}
    />
    {DUO_SPARK_VECTORS.map((s, idx) => (
      <svg
        key={idx}
        width="9"
        height="9"
        viewBox="0 0 10 10"
        fill="none"
        style={
          {
            '--dx': s.dx,
            '--dy': s.dy,
            '--rot': s.rot,
            animationDelay: `${s.delayMs}ms`,
          } as React.CSSProperties
        }
        className="duo-anim-spark absolute left-1/2 top-1/2 -ml-[4.5px] -mt-[4.5px]"
      >
        {s.shape === 'star' ? (
          <path
            d="M5 0.5 L6.2 3.8 L9.5 5 L6.2 6.2 L5 9.5 L3.8 6.2 L0.5 5 L3.8 3.8 Z"
            fill={tone === 'complete' && idx % 2 === 1 ? '#28A86E' : s.color}
          />
        ) : (
          <path
            d="M5 1 L8.5 5 L5 9 L1.5 5 Z"
            fill={tone === 'complete' ? '#1F8A5B' : s.color}
          />
        )}
      </svg>
    ))}
  </span>
);

const VineConnector: React.FC<{
  state: 'active' | 'completed' | 'attention' | 'idle';
  pulseNonce?: number;
  pulseDirection?: 1 | -1;
  pulseDelayMs?: number;
  className?: string;
}> = ({
  state,
  pulseNonce = 0,
  pulseDirection = 1,
  pulseDelayMs = 0,
  className = '',
}) => {
  const stroke =
    state === 'active'
      ? '#1E4332'
      : state === 'completed'
        ? '#356B4E'
        : state === 'attention'
          ? '#B06A1A'
          : '#A2B29E';
  const portFill =
    state === 'active' || state === 'completed'
      ? '#1E4332'
      : state === 'attention'
        ? '#C27A22'
        : '#FCFBF8';
  const leafFill =
    state === 'active'
      ? '#1F6B48'
      : state === 'completed'
        ? '#356B4E'
        : state === 'attention'
          ? '#C27A22'
          : '#8EA68A';

  const pulsePath = pulseDirection === 1 ? VINE_FORWARD_PATH : VINE_REVERSE_PATH;

  return (
    <svg
      width="34"
      height="42"
      viewBox="0 0 34 42"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 overflow-visible ${className}`}
    >
      {/* Base curved n8n Bézier botanical stem */}
      <path
        d={VINE_FORWARD_PATH}
        stroke={stroke}
        strokeWidth={state === 'idle' ? 1.65 : 2.1}
        strokeLinecap="round"
        strokeDasharray={state === 'idle' ? '3 3.5' : undefined}
      />

      {/* Pure GPU stroke-dashoffset sap pulse zipping across vine without layout thrash */}
      {pulseNonce > 0 && (
        <path
          key={`vine-pulse-${pulseNonce}`}
          d={pulsePath}
          stroke="#28A86E"
          strokeWidth="3"
          strokeLinecap="round"
          style={{ animationDelay: `${pulseDelayMs}ms` }}
          className="duo-anim-vine"
        />
      )}

      {/* Twin botanical sprout leaves with snappy rubbery bounce on traversal */}
      <g
        key={pulseNonce > 0 ? `leaves-${pulseNonce}` : 'leaves-static'}
        style={pulseNonce > 0 ? { animationDelay: `${pulseDelayMs + 90}ms` } : undefined}
        className={pulseNonce > 0 ? 'duo-anim-leaf' : undefined}
      >
        <path
          d="M 17 15 C 15.2 11.4, 12.1 10.6, 11.4 12.2 C 13.3 13.2, 15.2 14.1, 17 15 Z"
          fill={leafFill}
          opacity={state === 'idle' ? 0.62 : 0.94}
        />
        <path
          d="M 17 15 C 18.8 11.3, 22.0 10.5, 22.6 12.1 C 20.6 13.1, 18.9 14.0, 17 15 Z"
          fill={leafFill}
          opacity={state === 'idle' ? 0.52 : 0.86}
        />
      </g>

      {/* Outgoing n8n node port socket */}
      <circle
        cx="3"
        cy="20"
        r="3"
        fill={portFill}
        stroke={stroke}
        strokeWidth="1.5"
      />
      {/* Incoming node port arrow */}
      <path
        d="M 27.6 17 L 31.1 20 L 27.6 23"
        stroke={stroke}
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

interface WorkflowTransitionEvent {
  fromStep: number;
  toStep: number;
  direction: 1 | -1;
  nonce: number;
}

/**
 * Top step-by-step PeteyPlant training workflow ribbon styled as an n8n-inspired
 * botanical indoor-plant node graph canvas with tactile Duolingo-grade 3D keycap cards,
 * GPU-composited radial spark bursts, self-drawing completion stamps, and zero-lag vine flow.
 */
export const WorkflowBar: React.FC<{
  steps: WorkflowStepItem[];
  nextAction: {
    label: string;
    detail: string;
    targetView: ViewId;
    urgency: 'normal' | 'attention';
  };
  onNavigate: (view: ViewId) => void;
}> = ({ steps, nextAction, onNavigate }) => {
  const [compactMode, setCompactMode] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem('petey_workflow_compact') === '1';
    } catch {
      return false;
    }
  });
  const [visitedSteps, setVisitedSteps] = useState<number[]>(() => {
    try {
      const raw = window.sessionStorage.getItem('petey_workflow_visited');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
        : [];
    } catch {
      return [];
    }
  });
  const [transitionEvent, setTransitionEvent] = useState<WorkflowTransitionEvent | null>(null);
  const [scrollState, setScrollState] = useState<{ canLeft: boolean; canRight: boolean }>({
    canLeft: false,
    canRight: false,
  });

  const railRef = useRef<HTMLOListElement | null>(null);
  const itemRefs = useRef<Record<number, HTMLLIElement | null>>({});
  const prevStepNumberRef = useRef<number | null>(null);

  const activeStep = steps.find((s) => s.active) ?? steps[0];
  const activeStepNumber = activeStep?.stepNumber ?? 1;
  const attentionCount = steps.filter((s) => s.needsAttention).length;

  // Detect workflow card transitions cleanly and scroll the rail ONLY when the active card
  // is actually clipped outside the visible rail bounds (prevents jarring rail jumps)
  useEffect(() => {
    const prev = prevStepNumberRef.current;
    if (prev !== null && prev !== activeStepNumber) {
      setVisitedSteps((curr) => (curr.includes(prev) ? curr : [...curr, prev]));
      setTransitionEvent((prevEvt) => ({
        fromStep: prev,
        toStep: activeStepNumber,
        direction: activeStepNumber > prev ? 1 : -1,
        nonce: (prevEvt?.nonce ?? 0) + 1,
      }));
    }
    prevStepNumberRef.current = activeStepNumber;

    const rail = railRef.current;
    const nodeEl = itemRefs.current[activeStepNumber];
    if (rail && nodeEl && rail.scrollWidth > rail.clientWidth + 4) {
      const nodeLeft = nodeEl.offsetLeft;
      const nodeRight = nodeLeft + nodeEl.offsetWidth;
      const viewLeft = rail.scrollLeft;
      const viewRight = viewLeft + rail.clientWidth;
      if (nodeLeft < viewLeft + 16 || nodeRight > viewRight - 16) {
        const targetLeft = Math.max(
          0,
          nodeLeft - (rail.clientWidth - nodeEl.offsetWidth) / 2
        );
        rail.scrollTo({ left: targetLeft, behavior: 'smooth' });
      }
    }
  }, [activeStepNumber]);

  useEffect(() => {
    try {
      window.sessionStorage.setItem('petey_workflow_compact', compactMode ? '1' : '0');
    } catch {
      // Ignore storage quota or privacy-mode restrictions
    }
  }, [compactMode]);

  useEffect(() => {
    try {
      window.sessionStorage.setItem('petey_workflow_visited', JSON.stringify(visitedSteps));
    } catch {
      // Ignore storage quota or privacy-mode restrictions
    }
  }, [visitedSteps]);

  // Keep left/right rail slide controls synchronized with actual horizontal overflow
  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;

    const updateScrollability = () => {
      const maxScroll = Math.max(0, rail.scrollWidth - rail.clientWidth);
      setScrollState({
        canLeft: rail.scrollLeft > 4,
        canRight: maxScroll - rail.scrollLeft > 4,
      });
    };

    updateScrollability();
    rail.addEventListener('scroll', updateScrollability, { passive: true });
    const ro = new ResizeObserver(updateScrollability);
    ro.observe(rail);

    return () => {
      rail.removeEventListener('scroll', updateScrollability);
      ro.disconnect();
    };
  }, [compactMode, steps.length]);

  const slideRail = (deltaPx: number) => {
    const rail = railRef.current;
    if (!rail) return;
    rail.scrollBy({ left: deltaPx, behavior: 'smooth' });
  };

  return (
    <section
      aria-label="PeteyPlant daily training workflow"
      className="relative mb-6 rounded-[14px] bg-[#EFF3EA] border border-[#C6D1C0] overflow-hidden shadow-[0_1px_3px_rgba(22,32,25,0.06)]"
    >
      {/* n8n-style botanical dot-matrix graph paper backdrop */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full"
      >
        <defs>
          <pattern
            id="petey-botanical-n8n-grid"
            width="20"
            height="20"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="2" cy="2" r="1.15" fill="#BFCBB8" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#petey-botanical-n8n-grid)" />
      </svg>

      {/* Subtle indoor Monstera-vein architectural botanical corner motif */}
      <svg
        aria-hidden="true"
        viewBox="0 0 110 100"
        fill="none"
        className="pointer-events-none absolute right-2 bottom-0 w-28 h-24 opacity-[0.075]"
      >
        <g stroke="#1E4332" strokeWidth="1.3" strokeLinecap="round">
          <path d="M 16 96 C 24 54, 52 24, 98 8" />
          <path d="M 32 62 C 54 58, 72 48, 90 34" />
          <path d="M 46 42 C 64 38, 80 30, 94 18" />
          <path d="M 36 68 C 18 56, 10 40, 8 22" />
          <path d="M 50 46 C 34 34, 26 20, 24 6" />
        </g>
      </svg>

      {/* Top workflow canvas header strip */}
      <div className="relative z-10 px-4 py-2 bg-[#F8FAF5]/95 border-b border-[#D2DBC9] flex flex-wrap items-center justify-between gap-2">
        <div className="group flex items-center gap-2 text-xs text-[#4B5950] min-w-0">
          <PeteyLogo size={20} interactive />
          <span className="font-semibold text-[#162019] whitespace-nowrap">
            Botanical Training Flow
          </span>
          <span aria-hidden="true" className="text-[#9FA695]">
            ·
          </span>
          <span className="font-mono tabular-nums whitespace-nowrap">
            {steps.length} nodes
          </span>
          {activeStep && (
            <>
              <span aria-hidden="true" className="text-[#9FA695] hidden sm:inline">
                ·
              </span>
              <span className="hidden sm:inline truncate">
                Active:{' '}
                <strong className="font-semibold text-[#1E4332]">{activeStep.label}</strong>
              </span>
            </>
          )}
          {visitedSteps.length > 0 && (
            <>
              <span aria-hidden="true" className="text-[#9FA695] hidden lg:inline">
                ·
              </span>
              <span className="hidden lg:inline font-mono tabular-nums text-[#1E4332] whitespace-nowrap">
                {visitedSteps.length} completed
              </span>
            </>
          )}
          {attentionCount > 0 && (
            <>
              <span aria-hidden="true" className="text-[#9FA695] hidden md:inline">
                ·
              </span>
              <span className="hidden md:inline font-mono tabular-nums text-[#78490B] font-medium whitespace-nowrap">
                {attentionCount} {attentionCount === 1 ? 'node' : 'nodes'} awaiting review
              </span>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setCompactMode((prev) => !prev)}
          aria-pressed={compactMode}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] border border-[#CBD5C5] bg-[#FCFBF8] text-xs font-semibold text-[#334138] hover:bg-[#E8EFE4] hover:text-[#162019] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {compactMode ? (
            <>
              <Maximize2 className="w-3.5 h-3.5 text-[#1E4332]" aria-hidden="true" />
              <span>Expand nodes</span>
            </>
          ) : (
            <>
              <Minimize2 className="w-3.5 h-3.5 text-[#4B5950]" aria-hidden="true" />
              <span>Compact view</span>
            </>
          )}
        </button>
      </div>

      {/* Interactive n8n Botanical Node Graph Stage */}
      <div
        className={`relative z-10 px-4 ${
          compactMode ? 'py-2.5' : 'py-3.5'
        } flex flex-col xl:flex-row xl:items-center justify-between gap-3`}
      >
        <div className="relative flex items-center min-w-0 flex-1">
          {/* Tactile Left Slide Control (visible only when rail overflows left) */}
          {scrollState.canLeft && (
            <button
              type="button"
              aria-label="Slide workflow rail left"
              onClick={() => slideRail(-220)}
              className="absolute left-1.5 z-20 w-7 h-7 rounded-[8px] border border-[#B6C8B0] border-b-[3px] border-b-[#94AE8D] bg-[#FCFBF8] text-[#1E4332] hover:bg-[#E3ECE0] active:translate-y-[1.5px] transition-transform grid place-items-center cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
          )}

          {/* Sculpted Horizontal Workflow Rail (<ol>) — Zero Layout Thrash / Locked 120fps GPU */}
          <ol
            ref={railRef}
            className={`petey-workflow-rail relative flex items-center overflow-x-auto rounded-[13px] border border-[#D3DDC9] bg-[#E6ECE0]/75 ${
              compactMode ? 'px-3 py-2.5' : 'px-3.5 py-3'
            } w-full shadow-[inset_0_1px_2px_rgba(22,32,25,0.05)]`}
          >
            {steps.map((step, idx) => {
              const meta = BOTANICAL_NODE_META[step.stepNumber] ?? BOTANICAL_NODE_META[1];
              const NodeIcon = meta.icon;
              const isTriggerNode = idx === 0;
              const isLastNode = idx === steps.length - 1;
              const isVisited = !step.active && visitedSteps.includes(step.stepNumber);
              const isJustDeparted =
                transitionEvent !== null && transitionEvent.fromStep === step.stepNumber;
              const isJustArrived =
                transitionEvent !== null && transitionEvent.toStep === step.stepNumber;

              const nextStep = steps[idx + 1];
              const connectorState: 'active' | 'completed' | 'attention' | 'idle' =
                step.active || nextStep?.active
                  ? 'active'
                  : isVisited &&
                      (visitedSteps.includes(nextStep?.stepNumber ?? -1) || nextStep?.active)
                    ? 'completed'
                    : nextStep?.needsAttention
                      ? 'attention'
                      : 'idle';

              // Fire directional vine pulse only on connectors between fromStep and toStep
              let connectorPulseNonce = 0;
              let connectorPulseDelayMs = 0;
              if (transitionEvent && nextStep) {
                const low = Math.min(transitionEvent.fromStep, transitionEvent.toStep);
                const high = Math.max(transitionEvent.fromStep, transitionEvent.toStep);
                if (step.stepNumber >= low && nextStep.stepNumber <= high) {
                  connectorPulseNonce = transitionEvent.nonce;
                  const hopIndex =
                    transitionEvent.direction === 1
                      ? step.stepNumber - low
                      : high - nextStep.stepNumber;
                  connectorPulseDelayMs = hopIndex * 70;
                }
              }

              const cardRadiusClass = isTriggerNode
                ? 'rounded-l-[22px] rounded-r-[12px]'
                : 'rounded-[12px]';

              // Tactile Duolingo-style extruded 3D keycap surfaces (crisp colored bottom lip)
              const nodeSurfaceClass = step.active
                ? 'bg-[#FFFFFF] border-[#1E4332] border-b-[#132C20] shadow-[0_4px_12px_rgba(30,67,50,0.12)]'
                : isVisited
                  ? 'bg-[#F7FBF5] border-[#7FA685] border-b-[#4B7B57] hover:bg-white'
                  : step.needsAttention
                    ? 'bg-[#FFFDF7] border-[#D0933D] border-b-[#A86B1A] hover:bg-white'
                    : 'bg-[#FCFBF8] border-[#C6D0C0] border-b-[#A5B49E] hover:border-[#6D8B74] hover:border-b-[#4A6B52] hover:bg-white';

              const iconBoxClass = step.active
                ? 'bg-[#1E4332] border-[#132C20] text-[#FCFBF8]'
                : isVisited
                  ? 'bg-[#DCECE0] border-[#8FB598] text-[#1E4332]'
                  : step.needsAttention
                    ? 'bg-[#FBF0D9] border-[#DFC28B] text-[#78490B]'
                    : meta.botanicalTint;

              const statusText = step.active
                ? 'Active'
                : step.needsAttention
                  ? 'Review'
                  : isVisited
                    ? 'Done'
                    : meta.roleLabel;

              // Trigger arrival or handoff CSS animation cleanly without remounting the button
              const cardMotionClass = isJustArrived
                ? 'duo-anim-arrive'
                : isJustDeparted
                  ? 'duo-anim-handoff'
                  : '';

              return (
                <li
                  key={step.stepNumber}
                  ref={(el) => {
                    itemRefs.current[step.stepNumber] = el;
                  }}
                  className="flex items-center shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => onNavigate(step.targetView)}
                    aria-current={step.active ? 'step' : undefined}
                    className={`duo-workflow-card group relative text-left border-[1.5px] cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1E4332] ${cardRadiusClass} ${
                      compactMode
                        ? 'px-3 py-1.5 flex items-center gap-2.5'
                        : 'px-3.5 py-2.5 w-[162px]'
                    } ${nodeSurfaceClass} ${cardMotionClass}`}
                  >
                    {/* Crisp Duolingo Twin-Bar Vector Gloss Glint on newly clicked card (clipped inside inner layer) */}
                    {isJustArrived && transitionEvent && (
                      <span
                        key={`glint-${transitionEvent.nonce}`}
                        aria-hidden="true"
                        className={`pointer-events-none absolute inset-0 overflow-hidden ${cardRadiusClass}`}
                      >
                        <span className="duo-anim-glint absolute inset-y-0 left-0 flex gap-1.5">
                          <span className="block h-full w-6 bg-[#FFFFFF]/70" />
                          <span className="block h-full w-2 bg-[#E3ECE0]/80" />
                        </span>
                      </span>
                    )}

                    {/* Left & Right Sculpted Architectural Node Port Notches */}
                    {!isTriggerNode && (
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute -left-[3px] top-1/2 -translate-y-1/2 w-[5px] h-[10px] rounded-r-[3px] border border-l-0 ${
                          step.active
                            ? 'bg-[#1E4332] border-[#132C20]'
                            : isVisited
                              ? 'bg-[#356B4E] border-[#265039]'
                              : 'bg-[#D7E0D1] border-[#B4C2AE]'
                        }`}
                      />
                    )}
                    {!isLastNode && (
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute -right-[3px] top-1/2 -translate-y-1/2 w-[5px] h-[10px] rounded-l-[3px] border border-r-0 ${
                          step.active
                            ? 'bg-[#1E4332] border-[#132C20]'
                            : isVisited
                              ? 'bg-[#356B4E] border-[#265039]'
                              : 'bg-[#D7E0D1] border-[#B4C2AE]'
                        }`}
                      />
                    )}

                    {compactMode ? (
                      <div className="relative z-10 flex items-center gap-2">
                        <span
                          className={`relative w-6 h-6 rounded-[7px] border grid place-items-center shrink-0 transition-colors ${iconBoxClass} ${
                            isJustArrived ? 'duo-anim-icon-boing' : ''
                          }`}
                        >
                          <NodeIcon className="w-3.5 h-3.5" aria-hidden="true" />
                          {isJustArrived && transitionEvent && (
                            <DuoSparkBurst burstKey={transitionEvent.nonce} tone="arrive" />
                          )}
                          {isJustDeparted && transitionEvent && (
                            <DuoSparkBurst burstKey={transitionEvent.nonce} tone="complete" />
                          )}
                          {isVisited && (
                            <span
                              aria-hidden="true"
                              className={`absolute -right-1 -bottom-1 w-3.5 h-3.5 rounded-[4px] bg-[#1E4332] text-[#FCFBF8] grid place-items-center border border-[#FCFBF8] ${
                                isJustDeparted ? 'duo-anim-stamp' : ''
                              }`}
                            >
                              <svg width="9" height="9" viewBox="0 0 12 12" fill="none">
                                <path
                                  d="M2.2 6.4 L4.9 9.1 L9.8 3.3"
                                  stroke="currentColor"
                                  strokeWidth="2.1"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  className={isJustDeparted ? 'duo-anim-check-stroke' : undefined}
                                />
                              </svg>
                            </span>
                          )}
                        </span>
                        <span className="flex items-center gap-1.5 whitespace-nowrap">
                          <span className="text-[13px] font-semibold text-[#162019]">
                            {step.label}
                          </span>
                          <span
                            className={`font-mono text-xs tabular-nums ${
                              step.needsAttention
                                ? 'text-[#78490B] font-semibold'
                                : 'text-[#4B5950]'
                            }`}
                          >
                            {step.countLabel}
                          </span>
                        </span>
                      </div>
                    ) : (
                      <div className="relative z-10 flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`relative w-8 h-8 rounded-[9px] border grid place-items-center shrink-0 transition-colors ${iconBoxClass} ${
                              isJustArrived ? 'duo-anim-icon-boing' : ''
                            }`}
                          >
                            <NodeIcon className="w-4 h-4" aria-hidden="true" />

                            {/* Radial Duolingo Starburst Micro-Particles on arrival or handoff completion */}
                            {isJustArrived && transitionEvent && (
                              <DuoSparkBurst burstKey={transitionEvent.nonce} tone="arrive" />
                            )}
                            {isJustDeparted && transitionEvent && (
                              <DuoSparkBurst burstKey={transitionEvent.nonce} tone="complete" />
                            )}

                            {/* Self-drawing SVG Checkmark Completion Crest on finished stages */}
                            {isVisited && (
                              <span
                                aria-hidden="true"
                                className={`absolute -right-1.5 -bottom-1.5 w-[18px] h-[18px] rounded-[5px] bg-[#1F7A4D] text-[#FCFBF8] grid place-items-center border-[1.5px] border-[#FCFBF8] shadow-[0_1px_2px_rgba(22,32,25,0.22)] ${
                                  isJustDeparted ? 'duo-anim-stamp' : ''
                                }`}
                              >
                                <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
                                  <path
                                    d="M2.2 6.4 L4.9 9.1 L9.8 3.3"
                                    stroke="currentColor"
                                    strokeWidth="2.1"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    className={isJustDeparted ? 'duo-anim-check-stroke' : undefined}
                                  />
                                </svg>
                              </span>
                            )}
                          </span>

                          <div className="flex flex-col items-end leading-tight">
                            <span className="font-mono text-xs font-semibold text-[#4B5950] tabular-nums">
                              0{step.stepNumber}
                            </span>
                            <span
                              className={`text-xs font-semibold transition-colors ${
                                step.active
                                  ? 'text-[#1E4332]'
                                  : step.needsAttention
                                    ? 'text-[#78490B]'
                                    : isVisited
                                      ? 'text-[#1F7A4D]'
                                      : 'text-[#5A6A5F]'
                              }`}
                            >
                              {statusText}
                            </span>
                          </div>
                        </div>

                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-[#162019] leading-snug truncate">
                            {step.label}
                          </p>
                          <p
                            className={`mt-0.5 font-mono text-xs tabular-nums truncate ${
                              step.needsAttention
                                ? 'text-[#78490B] font-semibold'
                                : 'text-[#4B5950]'
                            }`}
                          >
                            {step.countLabel}
                          </p>
                        </div>

                        {/* Tactile bottom stage mastery bar with crisp GPU snap-fill */}
                        <div className="relative h-[3px] w-full rounded-[2px] bg-[#E2E8DC] overflow-hidden">
                          {step.active ? (
                            <span
                              key={`bar-active-${transitionEvent?.nonce ?? 0}`}
                              className={`block h-full w-full bg-[#1E4332] ${
                                isJustArrived ? 'duo-anim-bar' : ''
                              }`}
                            />
                          ) : isVisited ? (
                            <span
                              className={`block h-full w-full bg-[#28A86E] ${
                                isJustDeparted ? 'duo-anim-bar' : ''
                              }`}
                            />
                          ) : step.needsAttention ? (
                            <span className="block h-full w-2/3 bg-[#D0933D]" />
                          ) : null}
                        </div>
                      </div>
                    )}
                  </button>

                  {!isLastNode && (
                    <VineConnector
                      state={connectorState}
                      pulseNonce={connectorPulseNonce}
                      pulseDirection={transitionEvent?.direction ?? 1}
                      pulseDelayMs={connectorPulseDelayMs}
                    />
                  )}
                </li>
              );
            })}
          </ol>

          {/* Tactile Right Slide Control (visible only when rail overflows right) */}
          {scrollState.canRight && (
            <button
              type="button"
              aria-label="Slide workflow rail right"
              onClick={() => slideRail(220)}
              className="absolute right-1.5 xl:right-9 z-20 w-7 h-7 rounded-[8px] border border-[#B6C8B0] border-b-[3px] border-b-[#94AE8D] bg-[#FCFBF8] text-[#1E4332] hover:bg-[#E3ECE0] active:translate-y-[1.5px] transition-transform grid place-items-center cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          )}

          {/* Terminal botanical stem feeding the Next Action execution node on wide desktop */}
          <VineConnector
            state={nextAction.urgency === 'attention' ? 'attention' : 'active'}
            pulseNonce={
              transitionEvent && transitionEvent.toStep === steps.length
                ? transitionEvent.nonce
                : 0
            }
            pulseDirection={1}
            pulseDelayMs={140}
            className="hidden xl:block"
          />
        </div>

        {/* Rightmost Output / Execution Action Node */}
        <div
          className={`rounded-[11px] border-[1.5px] bg-[#FCFBF8] px-3.5 ${
            compactMode
              ? 'py-2 flex items-center justify-between gap-3'
              : 'py-2.5 flex flex-row xl:flex-col items-center xl:items-stretch justify-between gap-2.5 xl:w-[244px]'
          } shrink-0 shadow-[0_1px_3px_rgba(22,32,25,0.06)] ${
            nextAction.urgency === 'attention'
              ? 'border-[#C98D3C]'
              : 'border-[#B6CCB2]'
          }`}
        >
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#4B5950] flex items-center gap-1.5">
              <span>Next lab action</span>
              {nextAction.urgency === 'attention' && (
                <span className="text-[#78490B] font-mono">· Priority</span>
              )}
            </p>
            <p className="text-[13px] font-medium text-[#162019] truncate mt-0.5">
              {nextAction.detail}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate(nextAction.targetView)}
            className="mac-button-primary inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[8px] text-[13px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            <span>{nextAction.label}</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
};

export const StorageNoticesBar: React.FC<{
  notices: StorageNotice[];
  onDismiss: (id: string) => void;
  onExportBackup: () => void;
}> = ({ notices, onDismiss, onExportBackup }) => {
  if (notices.length === 0) return null;
  return (
    <div className="mb-5 space-y-2" role="alert">
      {notices.map((n) => (
        <div
          key={n.id}
          className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-[10px] border text-sm ${
            n.severity === 'error'
              ? 'bg-[#FBE4DF] border-[#E4B4AB] text-[#8F241E]'
              : 'bg-[#FBF0D9] border-[#DFC28B] text-[#78490B]'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{n.message}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onExportBackup}
              className="px-3 py-1.5 rounded-md bg-white border border-current/25 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              Export JSON backup
            </button>
            <button
              type="button"
              onClick={() => onDismiss(n.id)}
              aria-label="Dismiss notice"
              className="p-1 rounded hover:bg-black/5 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};

export const EngineModeDrawer: React.FC = () => {
  const {
    engineSheetOpen,
    setEngineSheetOpen,
    engineMode,
    setEngineMode,
    adapterStatus,
    ruleVersion,
    setRuleVersion,
  } = useLab();

  useEffect(() => {
    if (!engineSheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEngineSheetOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [engineSheetOpen, setEngineSheetOpen]);

  if (!engineSheetOpen) return null;

  const modes: SegmentedOption<EngineMode>[] = [
    { value: 'local-simulation', label: 'Local simulation' },
    { value: 'live-petey-service', label: 'Live Petey service' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#162019]/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="engine-adapter-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) setEngineSheetOpen(false);
      }}
    >
      <div className="mac-panel bg-[#FCFBF8] w-full max-w-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#D8DAD0] bg-[#F4F3EE]">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-[10px] bg-[#FCFBF8] border border-[#C6D1C0] grid place-items-center shrink-0">
              <PeteyLogo size={30} />
            </span>
            <div>
              <p className="text-xs font-semibold text-[#4B5950]">PeteyCare Lab engine adapter</p>
              <h2 id="engine-adapter-title" className="font-serif text-xl font-medium text-[#162019]">
                Engine mode &amp; service contract
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setEngineSheetOpen(false)}
            aria-label="Close engine mode dialog"
            className="mac-button-secondary p-2 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#D8DAD0]">
            <div>
              <p className="text-sm font-semibold text-[#162019]">Active execution mode</p>
              <p className="text-xs text-[#4B5950] mt-0.5">
                Switch deliberately — Care Lab never silently falls back after a live failure.
              </p>
            </div>
            <SegmentedControl
              ariaLabel="Engine mode"
              options={modes}
              value={engineMode}
              onChange={setEngineMode}
            />
          </div>

          {engineMode === 'local-simulation' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-[#162019]">Active rule version</p>
                  <p className="text-xs text-[#4B5950] mt-0.5">
                    Baseline uses base species thresholds (55 mL/L); Candidate adds soil-mix offsets (65 mL/L).
                  </p>
                </div>
                <SegmentedControl
                  ariaLabel="Rule version"
                  options={[
                    { value: 'Baseline', label: 'Baseline' },
                    { value: 'Candidate', label: 'Candidate' },
                  ]}
                  value={ruleVersion}
                  onChange={setRuleVersion}
                />
              </div>

              <div className="p-4 rounded-[10px] bg-[#E3ECE0] border border-[#BFD3BA] text-sm text-[#162019]">
                <p className="font-semibold">Deterministic local engine active</p>
                <p className="text-[13px] text-[#334138] mt-1 leading-relaxed">
                  Running the exact 31-rule evaluator ported from{' '}
                  <span className="font-mono">engine_affb2871.js</span>. All current results,
                  saved trials, and JSON exports are labeled as{' '}
                  <span className="font-mono">Local simulation · {ruleVersion}</span>.
                </p>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-[10px] bg-[#FBE4DF] border border-[#E4B4AB] text-[#8F241E] space-y-2">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <ServerOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{adapterStatus.errorTitle}</span>
              </div>
              <p className="text-[13px] leading-relaxed">{adapterStatus.errorMessage}</p>
              <p className="text-[13px] leading-relaxed font-medium pt-1 border-t border-[#E4B4AB]">
                {adapterStatus.missingDependency}
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setEngineMode('local-simulation')}
                  className="mac-button-secondary px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Switch back to Local simulation
                </button>
              </div>
            </div>
          )}

          <DisclosureSection
            title="Preserved PeteyPlant care-engine contract"
            summary={adapterStatus.contractSummary.method}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div>
                <p className="text-xs font-semibold text-[#162019] mb-1">Request fields</p>
                <p className="font-mono text-xs text-[#4B5950] leading-relaxed">
                  {adapterStatus.contractSummary.expectedRequestFields.join(' · ')}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-[#162019] mb-1">Response fields</p>
                <p className="font-mono text-xs text-[#4B5950] leading-relaxed">
                  {adapterStatus.contractSummary.expectedResponseFields.join(' · ')}
                </p>
              </div>
            </div>
          </DisclosureSection>
        </div>

        <div className="flex justify-end px-6 py-3.5 border-t border-[#D8DAD0] bg-[#F4F3EE]">
          <button
            type="button"
            onClick={() => setEngineSheetOpen(false)}
            className="mac-button-primary px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
