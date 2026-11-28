import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Droplets,
  Eye,
  ServerOff,
  ShieldAlert,
  X,
} from 'lucide-react';
import { EngineMode, UrgencyLevel } from '../types/lab';
import { StorageNotice } from '../store/storage';
import { useLab } from '../store/LabContext';

export const UrgencyTag: React.FC<{ level: UrgencyLevel; compact?: boolean }> = ({
  level,
  compact = false,
}) => {
  const styles: Record<UrgencyLevel, { bg: string; text: string; border: string; icon: React.ReactNode }> = {
    Emergency: {
      bg: 'bg-[#F7DFDA]',
      text: 'text-[#8A2B24]',
      border: 'border-[#E5B9B0]',
      icon: <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
    },
    Today: {
      bg: 'bg-[#F5E9CE]',
      text: 'text-[#6B4A14]',
      border: 'border-[#E2CCA0]',
      icon: <Droplets className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
    },
    Check: {
      bg: 'bg-[#F5E9CE]',
      text: 'text-[#6B4A14]',
      border: 'border-[#E2CCA0]',
      icon: <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
    },
    Monitor: {
      bg: 'bg-[#E3ECE0]',
      text: 'text-[#224434]',
      border: 'border-[#C6D7C2]',
      icon: <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
    },
    Routine: {
      bg: 'bg-[#E3ECE0]',
      text: 'text-[#224434]',
      border: 'border-[#C6D7C2]',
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
            className={`px-3 py-1.5 rounded-[6px] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              active
                ? 'bg-white text-[#1B261E] shadow-[0_1px_2px_rgba(27,38,30,0.09)] border border-[#D8DBD0]'
                : 'text-[#556258] hover:text-[#1B261E] border border-transparent'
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
  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 mb-6 border-b border-[#DBDCD3]">
    <div className="max-w-2xl">
      <p className="text-xs font-semibold tracking-wider text-[#556258] mb-1.5">
        {kicker}
      </p>
      <h1 className="font-serif text-[32px] sm:text-[38px] leading-[1.1] font-medium tracking-[-0.025em] text-[#1B261E]">
        {title}
      </h1>
      <p className="mt-2 text-[15px] text-[#556258] leading-relaxed">{description}</p>
    </div>
    {action && <div className="shrink-0 flex items-center gap-2.5">{action}</div>}
  </div>
);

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
              ? 'bg-[#F7DFDA] border-[#E5B9B0] text-[#8A2B24]'
              : 'bg-[#F5E9CE] border-[#E2CCA0] text-[#6B4A14]'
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
              className="px-2.5 py-1 rounded-md bg-white border border-current/25 text-xs font-semibold whitespace-nowrap cursor-pointer"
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

  if (!engineSheetOpen) return null;

  const modes: SegmentedOption<EngineMode>[] = [
    { value: 'local-simulation', label: 'Local simulation' },
    { value: 'live-petey-service', label: 'Live Petey service' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1B261E]/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="engine-adapter-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) setEngineSheetOpen(false);
      }}
    >
      <div className="mac-panel bg-[#FCFBF8] w-full max-w-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#DBDCD3] bg-[#F4F3EE]">
          <div>
            <p className="text-xs font-semibold text-[#556258]">Care Lab engine adapter</p>
            <h2 id="engine-adapter-title" className="font-serif text-xl font-medium text-[#1B261E]">
              Engine mode & service contract
            </h2>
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
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#DBDCD3]">
            <div>
              <p className="text-sm font-semibold text-[#1B261E]">Active execution mode</p>
              <p className="text-xs text-[#556258] mt-0.5">
                Switch deliberately—Care Lab never silently falls back after a live failure.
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
                  <p className="text-sm font-semibold text-[#1B261E]">Active rule version</p>
                  <p className="text-xs text-[#556258] mt-0.5">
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

              <div className="p-4 rounded-[10px] bg-[#E3ECE0] border border-[#C6D7C2] text-sm text-[#1B261E]">
                <p className="font-semibold">Deterministic local engine active</p>
                <p className="text-xs text-[#3F4E43] mt-1 leading-relaxed">
                  Running the exact 31-rule evaluator ported from the supplied{' '}
                  <span className="font-mono">engine_affb2871.js</span> module. All current results,
                  saved trials, and JSON exports are labeled as{' '}
                  <span className="font-mono">Local simulation · {ruleVersion}</span>.
                </p>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-[10px] bg-[#F7DFDA] border border-[#E5B9B0] text-[#8A2B24] space-y-2">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <ServerOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{adapterStatus.errorTitle}</span>
              </div>
              <p className="text-xs leading-relaxed">{adapterStatus.errorMessage}</p>
              <p className="text-xs leading-relaxed font-medium pt-1 border-t border-[#E5B9B0]">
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

          <div className="pt-2 border-t border-[#DBDCD3]">
            <p className="text-xs font-semibold text-[#556258] mb-2">
              Preserved Petey Plant care-engine contract
            </p>
            <div className="rounded-[10px] bg-[#F4F3EE] border border-[#DBDCD3] p-3.5 text-xs space-y-2.5">
              <p className="font-mono text-[#1B261E]">{adapterStatus.contractSummary.method}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#DBDCD3]">
                <div>
                  <p className="font-semibold text-[#3F4E43] mb-1">Request fields</p>
                  <p className="font-mono text-[11px] text-[#556258] leading-relaxed">
                    {adapterStatus.contractSummary.expectedRequestFields.join(' · ')}
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-[#3F4E43] mb-1">Response fields</p>
                  <p className="font-mono text-[11px] text-[#556258] leading-relaxed">
                    {adapterStatus.contractSummary.expectedResponseFields.join(' · ')}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end px-6 py-3.5 border-t border-[#DBDCD3] bg-[#F4F3EE]">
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
