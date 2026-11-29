import React, { useState } from 'react';
import {
  AlertTriangle,
  BookmarkCheck,
  ChevronDown,
  ChevronRight,
  Compass,
  RotateCcw,
  ScanSearch,
  ServerOff,
  SlidersHorizontal,
} from 'lucide-react';
import { useLab } from '../store/LabContext';
import {
  getSpeciesById,
  NUMERIC_RANGES,
  validateNumericField,
} from '../engine/careEngine';
import { PlantCanvas } from '../components/PlantCanvas';
import { SpecimenStage3D } from '../components/SpecimenStage3D';
import { WorkspaceErrorBoundary } from '../components/WorkspaceErrorBoundary';
import {
  DisclosureSection,
  MetricTile,
  PageHeader,
  SegmentedControl,
  UrgencyTag,
} from '../components/UiPrimitives';
import {
  DrainageState,
  LightLevel,
  PlantSymptom,
  SoilFeel,
  SoilMix,
} from '../types/lab';

type StageMode = '3d' | '2d';

export const SimulatorView: React.FC = () => {
  const {
    plants,
    activePlant,
    setActivePlantId,
    activeEvaluation,
    adapterStatus,
    engineMode,
    setEngineMode,
    ruleVersion,
    setRuleVersion,
    updateActivePlantInput,
    resetActivePlantInput,
    loadRuleFixtureInSimulator,
    saveTrialForActivePlant,
    detections,
    navigate,
    openTour,
    setCompareTargetTrialId,
  } = useLab();

  const [stageMode, setStageMode] = useState<StageMode>('3d');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [errorsByPlant, setErrorsByPlant] = useState<
    Record<string, Record<string, string | null>>
  >({});
  const [savedNoticeByPlant, setSavedNoticeByPlant] = useState<Record<string, string | null>>({});

  const species = getSpeciesById(activePlant.speciesId);
  const p = activePlant.input;
  const fieldErrors = errorsByPlant[activePlant.id] ?? {};
  const savedNoticeId = savedNoticeByPlant[activePlant.id] ?? null;

  const unresolvedForPlant = detections.filter(
    (d) => d.plantId === activePlant.id && d.resolution === 'unresolved'
  );

  const handleNumericChange = (
    field: keyof typeof NUMERIC_RANGES,
    rawValue: string
  ) => {
    const err = validateNumericField(field, rawValue);
    setErrorsByPlant((prev) => ({
      ...prev,
      [activePlant.id]: {
        ...(prev[activePlant.id] ?? {}),
        [field]: err,
      },
    }));
    if (err) return;
    updateActivePlantInput({ [field]: rawValue }, 'manual');
  };

  const handleSaveTrial = () => {
    const trial = saveTrialForActivePlant();
    if (trial) {
      setSavedNoticeByPlant((prev) => ({ ...prev, [activePlant.id]: trial.id }));
    }
  };

  const formatUpdated = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return 'Just now';
    }
  };

  return (
    <div>
      <PageHeader
        kicker="Care validation sandbox"
        title="Care Simulator"
        description="Adjust soil or environment readings and verify how the care engine, watering estimate, and 3D/2D specimen respond together."
        action={
          <button
            type="button"
            onClick={openTour}
            className="mac-button-secondary inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-semibold whitespace-nowrap cursor-pointer"
          >
            <Compass className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
            <span>Quick walkthrough</span>
          </button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (7 cols): Interactive 3D / 2D Specimen Stage + Telemetry */}
        <div className="lg:col-span-7 space-y-5">
          <section className="mac-panel overflow-hidden bg-[#E8EDE4]">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-[#FCFBF8] border-b border-[#D8DAD0]">
              <div className="flex items-center gap-2.5 min-w-0">
                <label
                  htmlFor="active-plant-select"
                  className="text-xs font-semibold text-[#4B5950] whitespace-nowrap"
                >
                  Specimen
                </label>
                <select
                  id="active-plant-select"
                  aria-label="Active plant"
                  value={activePlant.id}
                  onChange={(e) => setActivePlantId(e.target.value)}
                  className="mac-input px-3 py-1.5 text-sm font-semibold min-w-[165px] cursor-pointer"
                >
                  {plants.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.name}
                      {pl.isDemo ? ' (Demo)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-3">
                <span className="hidden sm:inline text-xs font-medium text-[#4B5950] whitespace-nowrap">
                  {activePlant.speciesConfirmed ? 'Confirmed species' : 'Unconfirmed species'}
                </span>
                <SegmentedControl
                  ariaLabel="Specimen stage visualization mode"
                  options={[
                    { value: '3d', label: '3D Stage' },
                    { value: '2d', label: '2D Character' },
                  ]}
                  value={stageMode}
                  onChange={setStageMode}
                />
              </div>
            </div>

            {stageMode === '3d' ? (
              <div className="p-3 bg-[#E8EDE4]">
                <WorkspaceErrorBoundary
                  sectionLabel="3D Specimen Stage"
                  onFallbackAction={() => setStageMode('2d')}
                  fallbackActionLabel="Switch to 2D Character"
                >
                  <SpecimenStage3D
                    speciesId={activePlant.speciesId}
                    input={p}
                    level={activeEvaluation?.level ?? 'Check'}
                    ruleId={activeEvaluation?.ruleId ?? 'steady'}
                    onSwitchTo2D={() => setStageMode('2d')}
                  />
                </WorkspaceErrorBoundary>
              </div>
            ) : (
              <div className="px-4 pt-2 pb-1 flex justify-center bg-[#E8EDE4]">
                <div className="w-full max-w-[460px]">
                  <PlantCanvas
                    speciesId={activePlant.speciesId}
                    level={activeEvaluation?.level ?? 'Check'}
                    ruleId={activeEvaluation?.ruleId ?? 'steady'}
                    statusLabel={activeEvaluation?.status ?? 'Service unavailable'}
                  />
                </div>
              </div>
            )}

            <div className="px-5 py-4 bg-[#FCFBF8] border-t border-[#D8DAD0] flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="font-serif text-2xl font-medium text-[#162019] leading-tight">
                  {activePlant.name}
                </h2>
                <p className="text-sm text-[#4B5950] mt-0.5">
                  <em className="italic">{species.latinName}</em>
                  <span className="mx-2 text-[#9FA695]" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-semibold text-[#162019]">
                    {activeEvaluation ? activeEvaluation.status : 'Awaiting engine'}
                  </span>
                </p>
              </div>
              <p className="font-mono text-xs font-semibold text-[#4B5950] tabular-nums">
                Dry threshold{' '}
                {activeEvaluation ? `${activeEvaluation.threshold}%` : `${species.dryThreshold}%`}
              </p>
            </div>
          </section>

          {/* Hairline-divided Live Telemetry Strip */}
          <section
            aria-label="Current environmental readings"
            className="mac-panel grid grid-cols-3 divide-x divide-[#D8DAD0]"
          >
            <MetricTile
              label="Raw moisture index"
              value={p.moisture === '' ? 'Unknown' : p.moisture}
              unit={p.moisture === '' ? undefined : '%'}
              subtext={
                p.moisture === '0'
                  ? 'Zero probe reading'
                  : p.age !== '' && +p.age > 24
                    ? `Stale (${p.age}h old)`
                    : p.age !== ''
                      ? `${p.age}h old`
                      : 'Age unknown'
              }
            />
            <MetricTile
              label="Temperature"
              value={p.temp === '' ? 'Unknown' : p.temp}
              unit={p.temp === '' ? undefined : '°C'}
              subtext={
                p.light ? `${p.light[0].toUpperCase()}${p.light.slice(1)} light` : 'Light unknown'
              }
            />
            <MetricTile
              label="Humidity"
              value={p.humidity === '' ? 'Unknown' : p.humidity}
              unit={p.humidity === '' ? undefined : '%'}
              subtext={`Updated ${formatUpdated(p.updatedAt)}`}
            />
          </section>

          {unresolvedForPlant.length > 0 && (
            <section className="mac-panel px-5 py-4 bg-[#FBF0D9] border-[#DFC28B] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#78490B]">
                  Unresolved Detection Lens candidate attached
                </p>
                <p className="text-sm text-[#162019] mt-0.5">
                  {activePlant.name} continues using <strong>{species.commonName}</strong> until you
                  confirm or correct the candidate scan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('lens')}
                className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                <ScanSearch className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Review in Lens</span>
              </button>
            </section>
          )}

          {activePlant.lastSpeciesChange && (
            <section className="mac-panel px-5 py-4 bg-[#FCFBF8]">
              <DisclosureSection
                title="Latest species confirmation impact"
                summary={new Date(activePlant.lastSpeciesChange.changedAt).toLocaleDateString()}
                className="border-t-0 pt-0"
              >
                <ul className="space-y-1 text-sm text-[#334138] list-disc pl-5">
                  {activePlant.lastSpeciesChange.summaryPoints.map((pt, i) => (
                    <li key={i}>{pt}</li>
                  ))}
                </ul>
              </DisclosureSection>
            </section>
          )}
        </div>

        {/* RIGHT COLUMN (5 cols): Care Decision Card + Inspector Controls */}
        <div className="lg:col-span-5 space-y-5">
          <section className="mac-panel overflow-hidden" aria-live="polite">
            {!adapterStatus.available || !activeEvaluation ? (
              <div className="p-6 space-y-4 bg-[#FBE4DF] text-[#8F241E]">
                <div className="flex items-center gap-2 font-semibold text-sm">
                  <ServerOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{adapterStatus.errorTitle}</span>
                </div>
                <p className="text-sm leading-relaxed">{adapterStatus.errorMessage}</p>
                <p className="text-xs leading-relaxed border-t border-[#E4B4AB] pt-3">
                  {adapterStatus.missingDependency}
                </p>
                <button
                  type="button"
                  onClick={() => setEngineMode('local-simulation')}
                  className="mac-button-secondary px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Switch deliberately to Local simulation
                </button>
              </div>
            ) : (
              <>
                {activeEvaluation.level === 'Emergency' && (
                  <div className="px-5 py-3 bg-[#FBE4DF] border-b border-[#E4B4AB] flex items-start gap-2.5 text-[#8F241E]">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="text-[13px] leading-relaxed">
                      <span className="font-bold">Emergency override active: </span>
                      <span>
                        {activeEvaluation.action} Routine watering advice is suppressed until this
                        condition is resolved.
                      </span>
                    </div>
                  </div>
                )}

                <div className="p-6">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-semibold text-[#4B5950]">Care decision</span>
                    <UrgencyTag level={activeEvaluation.level} />
                  </div>

                  <h2 className="mt-2 font-serif text-[28px] leading-[1.15] font-medium text-[#162019]">
                    {activeEvaluation.status}
                  </h2>

                  <div className="mt-3 pb-4 border-b border-[#D8DAD0]">
                    <p className="font-serif text-[32px] leading-none font-medium text-[#1E4332] tabular-nums">
                      {activeEvaluation.ml === null
                        ? 'Hold watering'
                        : `${activeEvaluation.ml} mL`}
                    </p>
                    <p className="mt-1.5 text-[13px] text-[#4B5950]">
                      {activeEvaluation.ml !== null && (
                        <span className="font-semibold text-[#1E4332]">Trial estimate · </span>
                      )}
                      {activeEvaluation.mlExplanation}
                    </p>
                  </div>

                  <div className="mt-4 space-y-2">
                    <p className="text-[15px] font-semibold text-[#162019] leading-snug">
                      {activeEvaluation.action}
                    </p>
                    <p className="text-sm text-[#334138] leading-relaxed">
                      {activeEvaluation.shortReason}
                    </p>
                    <p className="text-xs text-[#4B5950] pt-1">
                      Timing:{' '}
                      <span className="font-semibold text-[#162019]">
                        {activeEvaluation.timingLabel}
                      </span>
                      <span className="mx-1.5" aria-hidden="true">
                        ·
                      </span>
                      Source:{' '}
                      <span className="font-mono text-[#162019]">
                        {activeEvaluation.engineSource}
                      </span>
                    </p>
                  </div>

                  {activeEvaluation.missing.length > 0 && (
                    <div className="mt-4 p-3.5 rounded-[10px] bg-[#F4F3EE] border border-[#D8DAD0] text-[13px] space-y-1">
                      <p className="font-semibold text-[#162019]">
                        Helpful next observation ({activeEvaluation.missing.length} missing)
                      </p>
                      <p className="text-[#334138] leading-relaxed">
                        <strong>{activeEvaluation.missing[0].label}:</strong>{' '}
                        {activeEvaluation.missing[0].whyItHelps}
                      </p>
                    </div>
                  )}

                  <div className="mt-4 pt-3.5 border-t border-[#D8DAD0] text-[13px] text-[#4B5950] space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#162019]">Certainty</span>
                      <span className="font-semibold text-[#334138]">
                        {activeEvaluation.certaintyLabel}
                      </span>
                    </div>
                    <p className="leading-relaxed">{activeEvaluation.certaintyBasis}</p>
                  </div>

                  <DisclosureSection
                    className="mt-4"
                    title="Reasoning & review trace"
                    summary={`Rule #${activeEvaluation.ruleOrder} · ${activeEvaluation.flags.length} flag${activeEvaluation.flags.length === 1 ? '' : 's'}`}
                  >
                    <div className="space-y-3 text-[13px] text-[#334138] bg-[#F4F3EE] rounded-[10px] p-3.5 border border-[#D8DAD0]">
                      <div>
                        <p className="font-semibold text-[#162019]">Threshold &amp; matched rules</p>
                        <p className="mt-1 leading-relaxed">
                          {activeEvaluation.thresholdBasis}. Matched in order:{' '}
                          <span className="font-medium text-[#162019]">
                            {activeEvaluation.trace.join(' -> ')}
                          </span>
                          .
                        </p>
                      </div>

                      <div>
                        <p className="font-semibold text-[#162019]">Traceable review flags</p>
                        {activeEvaluation.flags.length === 0 ? (
                          <p className="mt-1 text-[#4B5950]">None generated.</p>
                        ) : (
                          <ul className="mt-1 space-y-1">
                            {activeEvaluation.flags.map((flag) => (
                              <li key={flag.code} className="leading-relaxed">
                                <span className="font-medium text-[#162019]">{flag.message}</span>
                                <span className="text-[#4B5950]">
                                  {' '}
                                  — raised by{' '}
                                  <span className="font-mono">{flag.sourceRuleOrInput}</span>
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      {activeEvaluation.missing.length > 0 && (
                        <div>
                          <p className="font-semibold text-[#162019]">All missing inputs</p>
                          <p className="mt-1 text-[#4B5950]">
                            {activeEvaluation.missing.map((m) => m.label).join(' · ')}
                          </p>
                        </div>
                      )}
                    </div>
                  </DisclosureSection>

                  <div className="mt-5 pt-4 border-t border-[#D8DAD0] flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={handleSaveTrial}
                      className="mac-button-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold cursor-pointer"
                    >
                      <BookmarkCheck className="w-4 h-4" aria-hidden="true" />
                      <span>Save trial</span>
                    </button>

                    <SegmentedControl
                      ariaLabel="Active rule version"
                      options={[
                        { value: 'Baseline', label: 'Baseline' },
                        { value: 'Candidate', label: 'Candidate' },
                      ]}
                      value={ruleVersion}
                      onChange={setRuleVersion}
                    />
                  </div>

                  {savedNoticeId && (
                    <div
                      role="status"
                      className="mt-3 p-3 rounded-[9px] bg-[#E3ECE0] border border-[#BFD3BA] flex flex-wrap items-center justify-between gap-2 text-xs text-[#162019]"
                    >
                      <span className="font-semibold">
                        Trial frozen ({ruleVersion},{' '}
                        {engineMode === 'local-simulation' ? 'Simulation' : 'Live'}).
                      </span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            setCompareTargetTrialId(savedNoticeId);
                            navigate('models');
                          }}
                          className="underline font-semibold text-[#1E4332] cursor-pointer"
                        >
                          Compare rules
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate('log')}
                          className="underline font-semibold text-[#1E4332] cursor-pointer"
                        >
                          Open Validation Log
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </section>

          {/* Care Inputs Inspector Card */}
          <section className="mac-panel p-6">
            <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-[#D8DAD0]">
              <div>
                <h3 className="text-base font-semibold text-[#162019]">Care inputs</h3>
                <p className="text-xs text-[#4B5950] mt-0.5">
                  Leave blank for Unknown; enter 0 for a zero probe reading.
                </p>
              </div>
              <button
                type="button"
                onClick={resetActivePlantInput}
                className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset</span>
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2 pb-3 border-b border-[#E4E5DC]">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="input-moisture"
                    className="text-[13px] font-semibold text-[#162019]"
                  >
                    Raw soil moisture index (%)
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#4B5950] tabular-nums">
                      {p.moisture === '' ? 'Unknown' : `${p.moisture}%`}
                    </span>
                    {p.moisture !== '' && (
                      <button
                        type="button"
                        onClick={() => handleNumericChange('moisture', '')}
                        className="text-xs font-semibold text-[#4B5950] hover:text-[#162019] underline cursor-pointer"
                      >
                        Set unknown
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    aria-label="Soil moisture slider"
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={p.moisture === '' ? 25 : Number(p.moisture)}
                    onChange={(e) => handleNumericChange('moisture', e.target.value)}
                    className="flex-1 accent-[#1E4332] cursor-pointer"
                  />
                  <input
                    id="input-moisture"
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    placeholder="Unknown"
                    value={p.moisture}
                    onChange={(e) => handleNumericChange('moisture', e.target.value)}
                    className="mac-input w-24 px-2.5 py-1.5 text-sm font-mono tabular-nums text-right"
                  />
                </div>
                {fieldErrors.moisture && (
                  <p className="mt-1 text-xs font-medium text-[#8F241E]">{fieldErrors.moisture}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="input-temp"
                  className="block text-[13px] font-semibold text-[#162019] mb-1.5"
                >
                  Temperature (°C)
                </label>
                <input
                  id="input-temp"
                  type="number"
                  min={-20}
                  max={65}
                  step={1}
                  placeholder="Unknown"
                  value={p.temp}
                  onChange={(e) => handleNumericChange('temp', e.target.value)}
                  className="mac-input w-full px-3 py-2 text-sm font-mono tabular-nums"
                />
                {fieldErrors.temp && (
                  <p className="mt-1 text-xs font-medium text-[#8F241E]">{fieldErrors.temp}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="input-humidity"
                  className="block text-[13px] font-semibold text-[#162019] mb-1.5"
                >
                  Humidity (%)
                </label>
                <input
                  id="input-humidity"
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  placeholder="Unknown"
                  value={p.humidity}
                  onChange={(e) => handleNumericChange('humidity', e.target.value)}
                  className="mac-input w-full px-3 py-2 text-sm font-mono tabular-nums"
                />
                {fieldErrors.humidity && (
                  <p className="mt-1 text-xs font-medium text-[#8F241E]">{fieldErrors.humidity}</p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="input-light"
                  className="block text-[13px] font-semibold text-[#162019] mb-1.5"
                >
                  Light
                </label>
                <select
                  id="input-light"
                  value={p.light}
                  onChange={(e) =>
                    updateActivePlantInput({ light: e.target.value as LightLevel }, 'manual')
                  }
                  className="mac-input w-full px-3 py-2 text-sm"
                >
                  <option value="">Unknown</option>
                  <option value="bright">Bright</option>
                  <option value="low">Low</option>
                  <option value="direct">Direct</option>
                </select>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-[#D8DAD0]">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                aria-expanded={showAdvanced}
                className="flex items-center justify-between w-full text-left py-1 text-sm font-semibold text-[#162019] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
                  <span>Edit conditions</span>
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#4B5950]">
                  <span>{showAdvanced ? 'Hide details' : 'Owner & sensor details'}</span>
                  {showAdvanced ? (
                    <ChevronDown className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  )}
                </span>
              </button>

              {showAdvanced && (
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-3 border-t border-[#E4E5DC]">
                  <div>
                    <label
                      htmlFor="input-mix"
                      className="block text-[13px] font-semibold text-[#162019] mb-1.5"
                    >
                      Soil mix
                    </label>
                    <select
                      id="input-mix"
                      value={p.mix}
                      onChange={(e) =>
                        updateActivePlantInput({ mix: e.target.value as SoilMix }, 'manual')
                      }
                      className="mac-input w-full px-3 py-2 text-sm"
                    >
                      <option value="">Unknown</option>
                      <option value="standard">Standard</option>
                      <option value="airy">Airy (+3% Candidate)</option>
                      <option value="dense">Dense (-3% Candidate)</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="input-pot"
                      className="block text-[13px] font-semibold text-[#162019] mb-1.5"
                    >
                      Pot volume (L)
                    </label>
                    <input
                      id="input-pot"
                      type="number"
                      min={0.1}
                      max={100}
                      step={0.1}
                      placeholder="Unknown"
                      value={p.pot}
                      onChange={(e) => handleNumericChange('pot', e.target.value)}
                      className="mac-input w-full px-3 py-2 text-sm font-mono tabular-nums"
                    />
                    {fieldErrors.pot && (
                      <p className="mt-1 text-xs font-medium text-[#8F241E]">{fieldErrors.pot}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="input-drain"
                      className="block text-[13px] font-semibold text-[#162019] mb-1.5"
                    >
                      Drainage
                    </label>
                    <select
                      id="input-drain"
                      value={p.drain}
                      onChange={(e) =>
                        updateActivePlantInput(
                          { drain: e.target.value as DrainageState },
                          'manual'
                        )
                      }
                      className="mac-input w-full px-3 py-2 text-sm"
                    >
                      <option value="">Unknown</option>
                      <option value="yes">Yes (drainage holes)</option>
                      <option value="no">No / blocked</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="input-soil"
                      className="block text-[13px] font-semibold text-[#162019] mb-1.5"
                    >
                      Soil feels
                    </label>
                    <select
                      id="input-soil"
                      value={p.soil}
                      onChange={(e) =>
                        updateActivePlantInput({ soil: e.target.value as SoilFeel }, 'manual')
                      }
                      className="mac-input w-full px-3 py-2 text-sm"
                    >
                      <option value="">Unknown</option>
                      <option value="dry">Dry</option>
                      <option value="damp">Damp</option>
                      <option value="wet">Wet</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="input-symptom"
                      className="block text-[13px] font-semibold text-[#162019] mb-1.5"
                    >
                      Visible symptom
                    </label>
                    <select
                      id="input-symptom"
                      value={p.symptom}
                      onChange={(e) =>
                        updateActivePlantInput(
                          { symptom: e.target.value as PlantSymptom },
                          'manual'
                        )
                      }
                      className="mac-input w-full px-3 py-2 text-sm"
                    >
                      <option value="">Unknown</option>
                      <option value="none">None</option>
                      <option value="standing">Standing water (Emergency)</option>
                      <option value="rot">Possible root rot (Emergency)</option>
                      <option value="wilt">Wilting</option>
                      <option value="yellow">Yellowing leaves</option>
                      <option value="tips">Brown leaf tips</option>
                      <option value="scorch">Leaf scorch</option>
                      <option value="pests">Possible pests</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="input-age"
                      className="block text-[13px] font-semibold text-[#162019] mb-1.5"
                    >
                      Sensor age (hours)
                    </label>
                    <input
                      id="input-age"
                      type="number"
                      min={0}
                      max={10000}
                      step={1}
                      placeholder="Unknown"
                      value={p.age}
                      onChange={(e) => handleNumericChange('age', e.target.value)}
                      className="mac-input w-full px-3 py-2 text-sm font-mono tabular-nums"
                    />
                    {fieldErrors.age && (
                      <p className="mt-1 text-xs font-medium text-[#8F241E]">{fieldErrors.age}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="input-days"
                      className="block text-[13px] font-semibold text-[#162019] mb-1.5"
                    >
                      Days since watering
                    </label>
                    <input
                      id="input-days"
                      type="number"
                      min={0}
                      max={1000}
                      step={0.1}
                      placeholder="Unknown"
                      value={p.days}
                      onChange={(e) => handleNumericChange('days', e.target.value)}
                      className="mac-input w-full px-3 py-2 text-sm font-mono tabular-nums"
                    />
                    {fieldErrors.days && (
                      <p className="mt-1 text-xs font-medium text-[#8F241E]">{fieldErrors.days}</p>
                    )}
                  </div>

                  <div className="sm:col-span-2 pt-3 mt-1 border-t border-[#E4E5DC]">
                    <p className="text-xs font-semibold text-[#4B5950] mb-2">
                      Load representative fixture on {activePlant.name}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { id: 'dry', label: 'Fresh due' },
                        { id: 'stale', label: 'Stale (>24h)' },
                        { id: 'missing', label: 'Unknown' },
                        { id: 'sensor', label: 'Zero probe' },
                        { id: 'conflict', label: 'Conflicting' },
                        { id: 'standing', label: 'Emergency' },
                      ].map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => loadRuleFixtureInSimulator(preset.id)}
                          className="mac-button-secondary px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
