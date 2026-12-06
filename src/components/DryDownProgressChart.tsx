import React, { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, AlertTriangle, CheckCircle2, Droplets, Eye, Sliders } from 'lucide-react';
import {
  evaluateCare,
  getSpeciesById,
  UNKNOWN_SPECIES_ID,
} from '../engine/careEngine';
import type { NutritionCheckupSnapshot } from '../engine/nutritionPolicy';
import type { PlatformPlantInstance, PlatformTelemetryRecord } from '../store/PlatformContext';
import type { CareInput, CareResult, RuleVersion, UrgencyLevel } from '../types/lab';

export interface DryDownProgressPoint {
  day: number;
  dayLabel: string;
  moisturePct: number;
  referenceMoisturePct: number;
  observedTelemetryPct: number | null;
  dryThresholdPct: number;
  approachingDryPct: number;
  wetCeilingPct: number;
  ruleId: string;
  ruleOrder: number;
  status: string;
  level: UrgencyLevel;
  action: string;
  shortReason: string;
  trialWaterMl: number | null;
  mlExplanation: string;
  isTransitionDay: boolean;
  provenance: 'predicted' | 'synthetic' | 'measured';
}

export interface DryDownProgressChartProps {
  snapshot: NutritionCheckupSnapshot;
  selectedMode: 'specimen' | 'demo';
  activeSpecimen: PlatformPlantInstance | null;
  specimenTelemetry: PlatformTelemetryRecord[];
}

function mapSnapshotMixToCareMix(
  substrateMix: string | undefined,
  substrateAge: NutritionCheckupSnapshot['access']['substrateAgeCategory']
): CareInput['mix'] {
  if (substrateAge === 'compacted_or_degraded') return 'dense';
  if (substrateMix && (substrateMix.includes('chunky') || substrateMix.includes('gritty'))) {
    return 'airy';
  }
  if (substrateAge === 'fresh_mix') return 'airy';
  return 'standard';
}

function levelBadgeClasses(level: UrgencyLevel): string {
  switch (level) {
    case 'Emergency':
      return 'bg-[#FBE4DF] border-[#E4B4AB] text-[#8F241E]';
    case 'Today':
      return 'bg-[#FAF0D7] border-[#E0C88F] text-[#7A520B]';
    case 'Check':
      return 'bg-[#EEF3FA] border-[#C4D4EB] text-[#1F4B7A]';
    case 'Monitor':
      return 'bg-[#EAECE5] border-[#C9CEC0] text-[#2D3D33]';
    case 'Routine':
      return 'bg-[#E3ECE0] border-[#B4C8AE] text-[#1E4332]';
  }
}

interface CustomDryDownTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload: DryDownProgressPoint }>;
  ruleVersion: RuleVersion;
  showReferenceCurve: boolean;
}

const DryDownTooltip: React.FC<CustomDryDownTooltipProps> = ({
  active,
  payload,
  ruleVersion,
  showReferenceCurve,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;

  return (
    <div className="wf-cartoon-card rounded-xl p-3.5 shadow-md space-y-2 min-w-[260px] max-w-[320px]">
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#DCE2D7]">
        <span className="type-data font-semibold text-[#141E18]">
          Day {pt.day} ({pt.dayLabel})
        </span>
        <span className="type-meta text-[#3B4940]">
          Provenance: <strong className="type-data text-[#141E18]">{pt.provenance}</strong>
        </span>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          <span className="type-meta text-[#3B4940]">Active specimen moisture</span>
          <span className="type-data font-semibold text-[#1E4332]">{pt.moisturePct}%</span>
        </div>
        {showReferenceCurve && (
          <div className="flex items-center justify-between gap-3">
            <span className="type-meta text-[#425048]">Ideal aerated dry-down</span>
            <span className="type-data text-[#425048]">{pt.referenceMoisturePct}%</span>
          </div>
        )}
        {pt.observedTelemetryPct !== null && (
          <div className="flex items-center justify-between gap-3">
            <span className="type-meta text-[#1F4B7A]">Recorded probe reading</span>
            <span className="type-data font-semibold text-[#1F4B7A]">
              {pt.observedTelemetryPct}% (raw index)
            </span>
          </div>
        )}
        <div className="flex items-center justify-between gap-3">
          <span className="type-meta text-[#425048]">{ruleVersion} dry threshold</span>
          <span className="type-data text-[#7A520B]">{pt.dryThresholdPct}%</span>
        </div>
      </div>

      <div className="pt-2 border-t border-[#DCE2D7] space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="type-data font-semibold text-[#141E18]">
            Rule #{pt.ruleOrder} · {pt.status}
          </span>
          <span
            className={`px-2 py-0.5 rounded-md border type-meta font-semibold ${levelBadgeClasses(
              pt.level
            )}`}
          >
            {pt.level}
          </span>
        </div>
        <p className="type-meta text-[#29362E] leading-snug">{pt.action}</p>
        <p className="type-data text-[#3B4940]">
          Trial water:{' '}
          {pt.trialWaterMl !== null ? `${pt.trialWaterMl} mL` : 'Hold watering'}
        </p>
      </div>
    </div>
  );
};

export const DryDownProgressChart: React.FC<DryDownProgressChartProps> = ({
  snapshot,
  selectedMode,
  activeSpecimen,
  specimenTelemetry,
}) => {
  const [ruleVersion, setRuleVersion] = useState<RuleVersion>('Candidate');
  const [showReferenceCurve, setShowReferenceCurve] = useState<boolean>(true);
  const [inspectedDay, setInspectedDay] = useState<number>(0);

  const normalizedSpeciesId =
    snapshot.demand.speciesId === 'unknown-species' || !snapshot.demand.speciesConfirmed
      ? UNKNOWN_SPECIES_ID
      : snapshot.demand.speciesId;

  const speciesProfile = useMemo(
    () => getSpeciesById(normalizedSpeciesId),
    [normalizedSpeciesId]
  );

  const effectivePotVolumeL =
    snapshot.access.potVolumeL ?? activeSpecimen?.potVolumeL ?? 2.0;

  const effectiveCareMix = useMemo(
    () =>
      mapSnapshotMixToCareMix(
        activeSpecimen?.substrateMix,
        snapshot.access.substrateAgeCategory
      ),
    [activeSpecimen?.substrateMix, snapshot.access.substrateAgeCategory]
  );

  const { points, summary } = useMemo(() => {
    const horizonDays = 14;
    const baseProvenance: 'predicted' | 'synthetic' =
      selectedMode === 'demo' || snapshot.dataOrigin === 'synthetic'
        ? 'synthetic'
        : 'predicted';

    // Map recorded telemetry readings by relative day index (0..14) when available
    const telemetryByDay = new Map<number, number>();
    if (selectedMode === 'specimen' && specimenTelemetry.length > 0) {
      const sorted = [...specimenTelemetry]
        .filter((t) => t.rawMoistureIndexPct !== null || t.calibratedVwcPct !== null)
        .sort((a, b) => new Date(a.observedAt).getTime() - new Date(b.observedAt).getTime());

      if (sorted.length > 0) {
        const firstTs = new Date(sorted[0].observedAt).getTime();
        for (const rec of sorted) {
          const val = rec.rawMoistureIndexPct ?? rec.calibratedVwcPct;
          if (val === null) continue;
          const elapsedDays = Math.min(
            horizonDays,
            Math.max(0, Math.round((new Date(rec.observedAt).getTime() - firstTs) / 86_400_000))
          );
          telemetryByDay.set(elapsedDays, Math.round(val));
        }
      }
    }

    // Initial moisture & daily drying kinetics determined from checkup access & demand state
    const trend = snapshot.access.moistureTrend;
    const drainage = snapshot.access.drainageState;
    const light = snapshot.access.lightLevel;

    let startMoisture = 72;
    let baseDailyLoss = 3.9;

    if (trend === 'standing_water') {
      startMoisture = 93;
      baseDailyLoss = 1.1;
    } else if (trend === 'repeatedly_wet') {
      startMoisture = 84;
      baseDailyLoss = 1.65;
    } else if (trend === 'very_dry') {
      startMoisture = Math.max(8, speciesProfile.dryThreshold - 4);
      baseDailyLoss = 1.1;
    } else if (trend === 'normal_drydown') {
      startMoisture = 72;
      baseDailyLoss = 4.1;
    } else {
      // unknown moisture trend: conservative reference start
      startMoisture = 68;
      baseDailyLoss = 3.5;
    }

    // Modulate daily evapotranspiration by light, drainage, and container volume (L)
    const lightMultiplier =
      light === 'bright_indirect' ? 1.12 : light === 'low_dim' ? 0.72 : 0.95;
    const drainageMultiplier =
      drainage === 'no_drainage' ? 0.58 : drainage === 'unknown' ? 0.85 : 1.0;
    const volumeDamping = Math.max(0.75, Math.min(1.25, 2.2 / Math.max(0.5, effectivePotVolumeL)));

    const effectiveDailyLoss = baseDailyLoss * lightMultiplier * drainageMultiplier * volumeDamping;

    // Healthy aerated reference curve for this species
    const refStartMoisture = 70;
    const refDailyLoss = Math.max(2.6, (70 - speciesProfile.dryThreshold) / 10.5);

    const series: DryDownProgressPoint[] = [];
    let prevRuleId = '';
    let firstDryDay: number | null = null;
    let firstApproachingDay: number | null = null;

    for (let day = 0; day <= horizonDays; day += 1) {
      const modeledRaw =
         startMoisture -
        effectiveDailyLoss * day * (1 - day * 0.012);
      const moisturePct = Math.round(Math.max(4, Math.min(98, modeledRaw)));

      const refRaw = refStartMoisture - refDailyLoss * day * (1 - day * 0.01);
      const referenceMoisturePct = Math.round(
        Math.max(speciesProfile.dryThreshold - 6, Math.min(95, refRaw))
      );

      const observedTelemetryPct = telemetryByDay.get(day) ?? null;
      const evaluationMoisture = observedTelemetryPct ?? moisturePct;

      const drainField: CareInput['drain'] =
        drainage === 'open_drainage'
          ? 'yes'
          : drainage === 'no_drainage'
            ? 'no'
            : '';

      const symptomField: CareInput['symptom'] =
        trend === 'standing_water' && day <= 3
          ? 'standing'
          : snapshot.access.rootHistory === 'odor_or_soft_roots'
            ? 'rot'
            : snapshot.demand.foliarSymptoms.includes('yellowing_lower')
              ? 'yellow'
              : snapshot.access.leafTipBurn === 'yes'
                ? 'tips'
                : 'none';

      const soilFeelField: CareInput['soil'] =
        evaluationMoisture >= 68
          ? 'wet'
          : evaluationMoisture <= speciesProfile.dryThreshold
            ? 'dry'
            : 'damp';

      const careInput: CareInput = {
        speciesId: normalizedSpeciesId,
        moisture: String(evaluationMoisture),
        temp: '22',
        humidity: '50',
        light:
          light === 'bright_indirect' || light === 'moderate'
            ? 'bright'
            : light === 'low_dim'
              ? 'low'
              : '',
        mix: effectiveCareMix,
        pot: String(effectivePotVolumeL),
        drain: drainField,
        soil: soilFeelField,
        symptom: symptomField,
        age: '1',
        days: String(Math.max(1, day)),
        lens: '',
        inputSource: selectedMode === 'demo' ? 'fixture' : 'manual',
        updatedAt: snapshot.observedAtIso,
      };

      const evalResult: CareResult = evaluateCare(
        careInput,
        ruleVersion,
        `31-Rule Dry-down Model · ${ruleVersion}`
      );

      const isTransitionDay = day === 0 || evalResult.ruleId !== prevRuleId;
      prevRuleId = evalResult.ruleId;

      if (firstApproachingDay === null && evaluationMoisture <= evalResult.threshold + 6) {
        firstApproachingDay = day;
      }
      if (firstDryDay === null && evaluationMoisture <= evalResult.threshold) {
        firstDryDay = day;
      }

      series.push({
        day,
        dayLabel: `D${day}`,
        moisturePct: evaluationMoisture,
        referenceMoisturePct,
        observedTelemetryPct,
        dryThresholdPct: evalResult.threshold,
        approachingDryPct: evalResult.threshold + 6,
        wetCeilingPct: 75,
        ruleId: evalResult.ruleId,
        ruleOrder: evalResult.ruleOrder,
        status: evalResult.status,
        level: evalResult.level,
        action: evalResult.action,
        shortReason: evalResult.shortReason,
        trialWaterMl: evalResult.ml,
        mlExplanation: evalResult.mlExplanation,
        isTransitionDay,
        provenance: observedTelemetryPct !== null ? 'measured' : baseProvenance,
      });
    }

    const uniqueRulesTriggered = Array.from(
      new Map(series.map((p) => [p.ruleId, { ruleId: p.ruleId, order: p.ruleOrder, status: p.status, level: p.level }])).values()
    );

    return {
      points: series,
      summary: {
        startMoisturePct: series[0].moisturePct,
        day14MoisturePct: series[series.length - 1].moisturePct,
        dryThresholdPct: series[0].dryThresholdPct,
        firstApproachingDay,
        firstDryDay,
        uniqueRulesTriggered,
        telemetryCount: telemetryByDay.size,
        baseProvenance,
      },
    };
  }, [
    selectedMode,
    snapshot,
    specimenTelemetry,
    speciesProfile.dryThreshold,
    effectivePotVolumeL,
     normalizedSpeciesId,
    effectiveCareMix,
    ruleVersion,
  ]);

  const activePoint = points[Math.min(points.length - 1, Math.max(0, inspectedDay))] ?? points[0];

  return (
    <section
      data-testid="drydown-progress-chart-panel"
      className="wf-cartoon-card rounded-2xl p-5 sm:p-6 space-y-5"
    >
      {/* Top Header & Rule Engine Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#DCE2D7]">
        <div className="space-y-1 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <Droplets className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
            <h3 className="type-card-title text-[#141E18]">
              Dry-down Progress · 31-Rule Moisture &amp; Outcome Trajectory
            </h3>
          </div>
          <p className="type-meta text-[#3B4940] leading-relaxed">
            Plots root-zone moisture (<span className="type-data">%</span> raw probe index / modeled dry-down, never conflated with calibrated VWC) across a 14-day cycle for{' '}
            <strong className="text-[#141E18]">
              {activeSpecimen ? `${activeSpecimen.instanceCode} (${speciesProfile.commonName})` : speciesProfile.commonName}
            </strong>{' '}
            (<span className="type-data">{effectivePotVolumeL.toFixed(1)} L</span> container) to visualize exact 31-rule engine transitions before fertilizing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={ruleVersion === 'Candidate'}
            onClick={() => setRuleVersion('Candidate')}
            className="wf-cartoon-card mac-button-primary px-3.5 py-2 rounded-xl type-label cursor-pointer whitespace-nowrap"
          >
            Candidate rules (mix-adjusted)
          </button>
          <button
            type="button"
            aria-pressed={ruleVersion === 'Baseline'}
            onClick={() => setRuleVersion('Baseline')}
            className="wf-cartoon-card mac-button-primary px-3.5 py-2 rounded-xl type-label cursor-pointer whitespace-nowrap"
          >
            Baseline rules
          </button>
          <button
            type="button"
            aria-pressed={showReferenceCurve}
            onClick={() => setShowReferenceCurve((prev) => !prev)}
            className="wf-cartoon-card mac-button-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl type-label cursor-pointer whitespace-nowrap"
          >
            <Eye className="w-4 h-4" aria-hidden="true" />
            <span>{showReferenceCurve ? 'Hide ideal curve' : 'Show ideal curve'}</span>
          </button>
        </div>
      </div>

      {/* 4-Card Summary Telemetry Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="wf-cartoon-card rounded-xl p-3.5 space-y-1">
          <div className="type-meta text-[#425048]">14-day moisture span</div>
          <div className="type-data text-[20px] font-semibold text-[#141E18]">
            {summary.startMoisturePct}% → {summary.day14MoisturePct}%
          </div>
          <div className="type-meta text-[#3B4940]">
            Provenance: <span className="type-data font-semibold">{summary.baseProvenance}</span>
            {summary.telemetryCount > 0 ? ` · ${summary.telemetryCount} measured pts` : ''}
          </div>
        </div>

        <div className="wf-cartoon-card rounded-xl p-3.5 space-y-1">
          <div className="type-meta text-[#425048]">{ruleVersion} dry threshold</div>
          <div className="type-data text-[20px] font-semibold text-[#7A520B]">
            {summary.dryThresholdPct}%
          </div>
          <div className="type-meta text-[#3B4940]">
            Rule #29 buffer: <span className="type-data">{summary.dryThresholdPct + 6}%</span> · Mix:{' '}
            <span className="type-data">{effectiveCareMix}</span>
          </div>
        </div>

        <div className="wf-cartoon-card rounded-xl p-3.5 space-y-1">
          <div className="type-meta text-[#425048]">Dry-down crossing day</div>
          <div className="type-data text-[20px] font-semibold text-[#1E4332]">
            {summary.firstDryDay !== null ? `Day ${summary.firstDryDay}` : 'Does not cross (14d)'}
          </div>
          <div className="type-meta text-[#3B4940]">
            {summary.firstApproachingDay !== null
              ? `Approaching dry (Rule #29) on Day ${summary.firstApproachingDay}`
              : 'Remains above buffer'}
          </div>
        </div>

        <div className="wf-cartoon-card rounded-xl p-3.5 space-y-1">
          <div className="type-meta text-[#425048]">31-rule states traversed</div>
          <div className="type-data text-[20px] font-semibold text-[#141E18]">
            {summary.uniqueRulesTriggered.length} {summary.uniqueRulesTriggered.length === 1 ? 'rule' : 'rules'}
          </div>
          <div className="type-meta text-[#3B4940] truncate">
            {summary.uniqueRulesTriggered.map((r) => `#${r.order} ${r.ruleId}`).join(' → ')}
          </div>
        </div>
      </div>

      {/* Recharts Line Chart Container */}
      <div className="wf-cartoon-card rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 type-meta">
            <span className="inline-flex items-center gap-1.5 text-[#141E18] font-semibold">
              <span className="inline-block w-4 h-0.5 bg-[#1E4332]" aria-hidden="true" />
              <span>Active specimen moisture (%)</span>
            </span>
            {showReferenceCurve && (
              <span className="inline-flex items-center gap-1.5 text-[#425048]">
                <span
                  className="inline-block w-4 h-0 border-t-2 border-dashed border-[#6E7A71]"
                  aria-hidden="true"
                />
                <span>Ideal aerated dry-down (%)</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 text-[#7A520B]">
              <span
                className="inline-block w-4 h-0 border-t-2 border-dashed border-[#B7791F]"
                aria-hidden="true"
              />
              <span>Dry threshold ({summary.dryThresholdPct}%)</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#8F241E]">
              <span
                className="inline-block w-4 h-0 border-t-2 border-dotted border-[#C53030]"
                aria-hidden="true"
              />
              <span>Wet ceiling (75% · Rule #18)</span>
            </span>
          </div>
          <span className="type-meta text-[#425048]">
            Click or scrub days below to inspect each rule outcome
          </span>
        </div>

        <div
          className="w-full h-[310px]"
          data-testid="drydown-recharts-container"
          aria-label="14-day dry-down progress line chart"
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={points}
              margin={{ top: 12, right: 20, left: 4, bottom: 8 }}
              onClick={(state) => {
                if (state && typeof state.activeTooltipIndex === 'number') {
                  setInspectedDay(state.activeTooltipIndex);
                }
              }}
            >
              <CartesianGrid stroke="#E2E5DC" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="dayLabel"
                tick={{
                  fill: '#3B4940',
                  fontSize: 13,
                  fontFamily: "'IBM Plex Mono', ui-monospace, monospace",
                }}
                axisLine={{ stroke: '#C4C8BA' }}
                tickLine={{ stroke: '#C4C8BA' }}
              />
              <YAxis
                domain={[0, 100]}
                width={52}
                tickFormatter={(val: number) => `${val}%`}
                tick={{
                  fill: '#1E4332',
                  fontSize: 13,
                  fontFamily: "'IBM Plex Mono', ui-monospace, monospace",
                }}
                axisLine={{ stroke: '#C4C8BA' }}
                tickLine={{ stroke: '#C4C8BA' }}
              />
              <Tooltip
                cursor={{ stroke: '#7F8A81', strokeWidth: 1, strokeDasharray: '3 3' }}
                content={
                  <DryDownTooltip
                    ruleVersion={ruleVersion}
                    showReferenceCurve={showReferenceCurve}
                  />
                }
              />

              {/* Rule #18 Wet Ceiling Reference Line (75%) */}
              <ReferenceLine
                y={75}
                stroke="#C53030"
                strokeDasharray="3 3"
                strokeWidth={1.25}
              />

              {/* Rule #29 Approaching Dry Reference Line (Threshold + 6%) */}
              <ReferenceLine
                y={summary.dryThresholdPct + 6}
                stroke="#2B6CB0"
                strokeDasharray="2 4"
                strokeWidth={1.25}
              />

              {/* Rule #17 Species Dry Threshold Reference Line */}
              <ReferenceLine
                y={summary.dryThresholdPct}
                stroke="#B7791F"
                strokeDasharray="5 4"
                strokeWidth={1.75}
              />

              {/* Ideal Aerated Reference Dry-down Curve */}
              {showReferenceCurve && (
                <Line
                  type="monotone"
                  dataKey="referenceMoisturePct"
                  name="Ideal aerated dry-down (%)"
                  stroke="#6E7A71"
                  strokeWidth={1.75}
                  strokeDasharray="5 4"
                  dot={false}
                  isAnimationActive={false}
                />
              )}

              {/* Active Specimen Dry-down Progress Curve */}
              <Line
                type="monotone"
                dataKey="moisturePct"
                name="Active specimen moisture (%)"
                stroke="#1E4332"
                strokeWidth={2.75}
                dot={{
                  r: 3.5,
                  fill: '#1E4332',
                  stroke: '#FAF9F5',
                  strokeWidth: 1.5,
                }}
                activeDot={{
                  r: 6,
                  fill: '#1E4332',
                  stroke: '#FAF9F5',
                  strokeWidth: 2,
                }}
                isAnimationActive={false}
              />

              {/* Recorded Telemetry Overlay Points (when present) */}
              {summary.telemetryCount > 0 && (
                <Line
                  type="monotone"
                  dataKey="observedTelemetryPct"
                  name="Recorded probe telemetry (%)"
                  stroke="#1F4B7A"
                  strokeWidth={2}
                  connectNulls
                  dot={{
                    r: 5,
                    fill: '#1F4B7A',
                    stroke: '#FFFFFF',
                    strokeWidth: 1.5,
                  }}
                  isAnimationActive={false}
                />
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* Day Inspector Scrubber & Rule Outcome Detail Card */}
        <div className="pt-3 border-t border-[#DCE2D7] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 type-label text-[#141E18]">
              <Sliders className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
              <span>Inspect day along dry-down curve:</span>
            </span>
            <div className="flex flex-wrap gap-1.5">
              {points.map((pt) => (
                <button
                  key={pt.day}
                  type="button"
                  aria-pressed={inspectedDay === pt.day}
                  onClick={() => setInspectedDay(pt.day)}
                  className="wf-cartoon-card mac-button-primary px-2.5 py-1 rounded-lg type-data cursor-pointer"
                >
                  {pt.dayLabel}
                </button>
              ))}
            </div>
          </div>

          <div
            data-testid="drydown-inspected-day-card"
            className="wf-cartoon-card rounded-xl p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center"
          >
            <div className="lg:col-span-4 space-y-1">
              <div className="flex items-center gap-2">
                <span className="type-data font-semibold text-[#141E18]">
                  Day {activePoint.day} ({activePoint.dayLabel}) · {activePoint.moisturePct}% moisture
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-lg border type-meta font-semibold ${levelBadgeClasses(
                    activePoint.level
                  )}`}
                >
                  {activePoint.level}
                </span>
              </div>
              <div className="type-label text-[#1E4332]">
                Rule #{activePoint.ruleOrder} ({activePoint.ruleId}) · {activePoint.status}
              </div>
            </div>

            <div className="lg:col-span-5 space-y-1">
              <p className="type-body text-[#141E18] font-medium">{activePoint.action}</p>
              <p className="type-meta text-[#3B4940]">{activePoint.shortReason}</p>
            </div>

            <div className="lg:col-span-3 rounded-xl bg-[#F4F3EE] border border-[#DCE2D7] p-3 space-y-1">
              <div className="type-meta font-semibold text-[#29362E]">
                Trial watering outcome ({ruleVersion})
              </div>
              <div className="type-data font-semibold text-[#141E18]">
                {activePoint.trialWaterMl !== null
                  ? `${activePoint.trialWaterMl} mL`
                  : 'Hold watering'}
              </div>
              <p className="type-meta text-[#425048] leading-snug">
                {activePoint.mlExplanation}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Sequence of Triggered Rules Along the 14-Day Dry-down Curve */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 type-meta font-semibold text-[#29362E]">
            <Activity className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
            <span>31-rule trajectory sequence:</span>
          </span>
          {summary.uniqueRulesTriggered.map((r, idx) => (
            <React.Fragment key={r.ruleId}>
              {idx > 0 && <span className="text-[#9FA695] type-data">→</span>}
              <span
                className={`px-2.5 py-1 rounded-lg border type-meta font-semibold ${levelBadgeClasses(
                  r.level
                )}`}
              >
                Rule #{r.order} · {r.status}
              </span>
            </React.Fragment>
          ))}
        </div>
        <span className="type-meta text-[#425048] flex items-center gap-1.5">
          {snapshot.access.moistureTrend === 'repeatedly_wet' ||
          snapshot.access.moistureTrend === 'standing_water' ||
          snapshot.access.drainageState === 'no_drainage' ? (
            <>
              <AlertTriangle className="w-4 h-4 text-[#8F241E] shrink-0" aria-hidden="true" />
              <span>Stalled dry-down detected — hold fertilizer until drainage &amp; aeration recover.</span>
            </>
          ) : (
            <>
              <CheckCircle2 className="w-4 h-4 text-[#1E4332] shrink-0" aria-hidden="true" />
              <span>Dry-down curve separated from nutrition decision gate (simulation/model view).</span>
            </>
          )}
        </span>
      </div>
    </section>
  );
};
