import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Droplets,
  Eye,
  ServerOff,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { EngineMode, UrgencyLevel } from '../types/lab';
import type { StorageNotice } from '../store/storage';
import { useLab } from '../store/LabContext';
import { PeteyLogo } from './PeteyLogo';

/**
 * Unboxed, text-first semantic urgency indicator (glyph + explicit label, never hue-only,
 * zero candy-pill clutter).
 */
export const UrgencyTag: React.FC<{ level: UrgencyLevel; compact?: boolean }> = ({
  level,
  compact = false,
}) => {
  const styles: Record<
    UrgencyLevel,
    { text: string; accent: string; icon: React.ReactNode }
  > = {
    Emergency: {
      text: 'text-[#8F241E]',
      accent: 'bg-[#FBE4DF]/75',
      icon: <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    Today: {
      text: 'text-[#78490B]',
      accent: 'bg-[#FBF0D9]/75',
      icon: <Droplets className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    Check: {
      text: 'text-[#78490B]',
      accent: 'bg-[#FBF0D9]/75',
      icon: <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    Monitor: {
      text: 'text-[#1E4332]',
      accent: 'bg-[#E3ECE0]/75',
      icon: <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    Routine: {
      text: 'text-[#1E4332]',
      accent: 'bg-[#E3ECE0]/75',
      icon: <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
  };

  const s = styles[level];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg type-meta font-semibold whitespace-nowrap shrink-0 ${s.text} ${
        compact ? 'px-1.5 py-0.5' : `${s.accent} px-2.5 py-1`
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
      className="inline-flex items-center p-1 rounded-xl bg-[#E7E5DC] border border-[#CECBC0] gap-1 overflow-x-auto max-w-full shadow-[inset_0_1px_2px_rgba(24,34,28,0.06)]"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            aria-pressed={active}
            className={`petey-nav-item px-3.5 py-1.5 rounded-[9px] type-label whitespace-nowrap shrink-0 cursor-pointer ${
              active
                ? 'bg-gradient-to-b from-[#FFFFFF] to-[#F4F1E9] text-[#141E18] border border-[#BFBCB0] border-b-2 border-b-[#9A968A] shadow-[0_2px_5px_rgba(24,34,28,0.08)]'
                : 'text-[#425048] hover:text-[#141E18] hover:bg-[#F3F1EA]/70 border border-transparent'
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
  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 mb-7 border-b border-[#D4D1C7]">
    <div className="max-w-3xl">
      <p className="type-meta font-semibold text-[#425048] mb-1.5">{kicker}</p>
      <h1 className="type-page-title sm:text-[32px]">{title}</h1>
      <p className="mt-2.5 type-body max-w-[68ch]">{description}</p>
    </div>
    {action && <div className="shrink-0 flex flex-wrap items-center gap-2.5">{action}</div>}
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
          : 'text-[#141E18]';

  return (
    <div className="p-4 sm:p-5 min-w-0">
      <p className="type-meta font-semibold text-[#425048] leading-snug">{label}</p>
      <p className={`mt-1.5 type-kpi ${toneClass}`}>
        <span>{value}</span>
        {unit && <span className="ml-1.5 type-meta font-medium text-[#425048]">{unit}</span>}
      </p>
      {subtext && (
        <p className="mt-1.5 type-meta text-[#425048] leading-snug tabular-nums">{subtext}</p>
      )}
    </div>
  );
};

/**
 * Progressive disclosure wrapper keeping secondary scientific citations,
 * methodology rationale, rule traces, and technical schemas 1 click away.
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
    <div className={`border-t border-[#D8DAD0] pt-3.5 ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-3 py-1 text-left cursor-pointer group"
      >
        <span className="inline-flex items-center gap-2 type-label text-[#141E18] group-hover:text-[#1E4332] transition-colors">
          {open ? (
            <ChevronDown className="w-4 h-4 text-[#1E4332] shrink-0" aria-hidden="true" />
          ) : (
            <ChevronRight className="w-4 h-4 text-[#425048] shrink-0" aria-hidden="true" />
          )}
          <span>{title}</span>
        </span>
        {summary && <span className="type-data text-[13px] text-[#425048] shrink-0">{summary}</span>}
      </button>
      {open && <div className="mt-3 type-body">{children}</div>}
    </div>
  );
};

/**
 * Calm alabaster skeleton placeholder for calibrated Decision 1 scoring and async data loads
 * (geometry-matched to prevent layout shift).
 */
export const DecisionSkeletonBlock: React.FC<{ rows?: number; label?: string }> = ({
  rows = 3,
  label = 'Running calibrated Decision 1 evaluation…',
}) => (
  <div
    role="status"
    aria-live="polite"
    className="space-y-3 py-1"
  >
    <p className="type-meta font-semibold text-[#1E4332]">{label}</p>
    <div className="space-y-2.5">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="space-y-1.5">
          <div className="flex items-center justify-between gap-4">
            <span className="petey-skeleton h-4 w-40 block" />
            <span className="petey-skeleton h-4 w-14 block" />
          </div>
          <span className="petey-skeleton h-2 w-full block" />
        </div>
      ))}
    </div>
  </div>
);

/**
 * Architectural empty-state container with calm typography and a single clear primary action.
 */
export const EmptyStatePanel: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
}> = ({ title, description, actionLabel, onAction, icon }) => (
  <div className="wf-cartoon-card rounded-2xl p-8 text-center space-y-3">
    {icon && (
      <div className="mx-auto w-12 h-12 rounded-xl bg-[#EFECE3] border border-[#D4D1C7] grid place-items-center text-[#1E4332]">
        {icon}
      </div>
    )}
    <h3 className="type-card-title text-[#141E18]">{title}</h3>
    <p className="type-body text-[#425048] max-w-lg mx-auto">{description}</p>
    {actionLabel && onAction && (
      <div className="pt-2">
        <button
          type="button"
          onClick={onAction}
          className="wf-cartoon-card mac-button-primary inline-flex items-center gap-2 px-4 py-2 rounded-xl type-label whitespace-nowrap cursor-pointer"
        >
          {actionLabel}
        </button>
      </div>
    )}
  </div>
);

export const StorageNoticesBar: React.FC<{
  notices: StorageNotice[];
  onDismiss: (id: string) => void;
  onExportBackup: () => void;
}> = ({ notices, onDismiss, onExportBackup }) => {
  if (notices.length === 0) return null;
  return (
    <div className="mb-6 space-y-2.5" role="alert">
      {notices.map((n) => (
        <div
          key={n.id}
          className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border type-body ${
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
              className="mac-button-secondary px-3.5 py-1.5 rounded-lg type-label whitespace-nowrap cursor-pointer"
            >
              Export JSON backup
            </button>
            <button
              type="button"
              onClick={() => onDismiss(n.id)}
              aria-label="Dismiss notice"
              className="p-1.5 rounded-lg hover:bg-black/5 cursor-pointer"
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#141E18]/40 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="engine-adapter-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) setEngineSheetOpen(false);
      }}
    >
      <div className="wf-cartoon-card w-full max-w-xl rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#D8DAD0] bg-[#F4F3EE]">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-[#FCFBF8] border border-[#C6D1C0] grid place-items-center shrink-0">
              <PeteyLogo size={30} />
            </span>
            <div>
              <p className="type-meta font-semibold text-[#425048]">PeteyCare Lab engine adapter</p>
              <h2 id="engine-adapter-title" className="type-section-title">
                Engine mode &amp; service contract
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setEngineSheetOpen(false)}
            aria-label="Close engine mode dialog"
            className="mac-button-secondary p-2 rounded-xl cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#D8DAD0]">
            <div>
              <p className="type-label text-[#141E18]">Active execution mode</p>
              <p className="type-meta text-[#425048] mt-0.5">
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
                  <p className="type-label text-[#141E18]">Active rule version</p>
                  <p className="type-meta text-[#425048] mt-0.5">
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

              <div className="p-4 rounded-xl bg-[#E3ECE0] border border-[#BFD3BA] text-[#141E18]">
                <p className="type-label">Deterministic local engine active</p>
                <p className="type-body mt-1">
                  Running the exact 31-rule evaluator ported from{' '}
                  <span className="type-data text-[13px]">engine_affb2871.js</span>. All current
                  results, saved trials, and JSON exports are labeled as{' '}
                  <span className="font-semibold">Local simulation · {ruleVersion}</span>.
                </p>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-[#FBE4DF] border border-[#E4B4AB] text-[#8F241E] space-y-2">
              <div className="flex items-center gap-2 type-label text-[#8F241E]">
                <ServerOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{adapterStatus.errorTitle}</span>
              </div>
              <p className="type-body text-[#8F241E]">{adapterStatus.errorMessage}</p>
              <p className="type-body text-[#8F241E] font-medium pt-1 border-t border-[#E4B4AB]">
                {adapterStatus.missingDependency}
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setEngineMode('local-simulation')}
                  className="mac-button-secondary px-4 py-2 rounded-xl type-label whitespace-nowrap cursor-pointer"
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
                <p className="type-label text-[#141E18] mb-1">Request fields</p>
                <p className="type-data text-[13px] text-[#425048] leading-relaxed">
                  {adapterStatus.contractSummary.expectedRequestFields.join(' · ')}
                </p>
              </div>
              <div>
                <p className="type-label text-[#141E18] mb-1">Response fields</p>
                <p className="type-data text-[13px] text-[#425048] leading-relaxed">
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
            className="wf-cartoon-card mac-button-primary px-4 py-2 rounded-xl type-label whitespace-nowrap cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
