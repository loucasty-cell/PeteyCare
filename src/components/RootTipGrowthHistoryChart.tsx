import React, { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, GitBranch } from 'lucide-react';
import { exportRootTipHistoryCsv } from '../engine/labReportExport';
import {
  SpeciesBotanicalProfile,
  SubstrateEvaluationResult,
} from '../engine/botanicalScience';
import {
  deriveRootTipGrowthHistory,
  HistoricalRootTipPoint,
  RootTipHistoryResult,
} from '../engine/rootTipGrowthHistory';
import {
  MappedSensorArray3DState,
  SoilHydraulicPresetSpec,
} from '../engine/sensorArrayMapper';
import {
  SoilNpkProfile,
  SoilNutrientUptakeEvaluation,
} from '../engine/soilNutrientModel';
import { RootDepthTelemetryReading } from '../engine/substratePorosityModel';
import { PlatformTelemetryRecord } from '../store/PlatformContext';
import { MetricTile, SegmentedControl } from './UiPrimitives';

type HistoryViewMode = 'timeline' | 'correlation';

export interface RootTipGrowthHistoryChartProps {
  readonly speciesId: string;
  readonly speciesName: string;
  readonly profile: SpeciesBotanicalProfile;
  readonly hydraulicPreset: SoilHydraulicPresetSpec;
  readonly effectiveMoisturePct: number;
  readonly hasDrainageHole: boolean;
  readonly stoneLayerCm: number;
  readonly potHeightCm: number;
  readonly stratEval: SubstrateEvaluationResult;
  readonly rootDepthReading: RootDepthTelemetryReading;
  readonly sensorArrayState: MappedSensorArray3DState | null;
  readonly npkProfile: SoilNpkProfile;
  readonly nutrientEvaluation: SoilNutrientUptakeEvaluation;
  readonly plantTimeline: readonly PlatformTelemetryRecord[];
  readonly activeTimelineIndex: number;
  readonly sourceMode: 'telemetry' | 'sandbox';
  readonly telemetryLabel: string | null;
}

interface RootTipTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload: HistoricalRootTipPoint }>;
  npkSummaryCode: string;
}

const RootTipHistoryTooltip: React.FC<RootTipTooltipProps> = ({
  active,
  payload,
  npkSummaryCode,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;

  return (
    <div className="rounded-[9px] border border-[#C4C8BA] bg-[#FCFBF8] px-3.5 py-2.5 shadow-sm space-y-1.5 min-w-[245px]">
      <div className="flex items-center justify-between gap-3 pb-1 border-b border-[#E4E5DC]">
        <span className="type-data text-[13px] font-semibold text-[#141E18]">
          {pt.fullTimestampLabel}
        </span>
        <span className="type-meta text-[#425048]">
          Provenance: <span className="type-data text-[13px]">{pt.provenance}</span>
        </span>
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="type-meta text-[#334138]">Root-tip elongation</span>
          <span className="type-data text-[13px] font-semibold text-[#1E4332]">
            {pt.rootTipGrowthRateMmDay.toFixed(2)} mm/day
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="type-meta text-[#334138]">NPK uptake efficiency</span>
          <span className="type-data text-[13px] font-semibold text-[#1E6C8E]">
            {pt.npkUptakeEfficiencyPct}%
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="type-meta text-[#334138]">Structural dev index</span>
          <span className="type-data text-[13px] font-semibold text-[#8C5B16]">
            {pt.structuralDevelopmentIndex.toFixed(1)} / 100
          </span>
        </div>
      </div>
      <div className="pt-1 border-t border-[#E4E5DC] flex items-center justify-between gap-3 type-data text-[13px] text-[#425048]">
        <span>~{pt.activeTipCountEstimate} active tips</span>
        <span>
          {pt.moisturePct !== null ? `Moisture ${pt.moisturePct}%` : 'Moisture —'}
        </span>
      </div>
      <div className="type-meta text-[#425048]">
        Active profile: <span className="type-data text-[13px]">{npkSummaryCode}</span>
      </div>
    </div>
  );
};

export const RootTipGrowthHistoryChart: React.FC<RootTipGrowthHistoryChartProps> = ({
  speciesId,
  speciesName,
  profile,
  hydraulicPreset,
  effectiveMoisturePct,
  hasDrainageHole,
  stoneLayerCm,
  potHeightCm,
  stratEval,
  rootDepthReading,
  sensorArrayState,
  npkProfile,
  nutrientEvaluation,
  plantTimeline,
  activeTimelineIndex,
  sourceMode,
  telemetryLabel,
}) => {
  const [viewMode, setViewMode] = useState<HistoryViewMode>('timeline');
  const [csvExported, setCsvExported] = useState<boolean>(false);

  const history: RootTipHistoryResult = useMemo(
    () =>
      deriveRootTipGrowthHistory({
        speciesId,
        profile,
        hydraulicPreset,
        effectiveMoisturePct,
        hasDrainageHole,
        stoneLayerCm,
        potHeightCm,
        stratEval,
        rootDepthReading,
        sensorArrayState,
        npkProfile,
        nutrientEvaluation,
        plantTimeline,
        activeTimelineIndex,
        sourceMode,
      }),
    [
      speciesId,
      profile,
      hydraulicPreset,
      effectiveMoisturePct,
      hasDrainageHole,
      stoneLayerCm,
      potHeightCm,
      stratEval,
      rootDepthReading,
      sensorArrayState,
      npkProfile,
      nutrientEvaluation,
      plantTimeline,
      activeTimelineIndex,
      sourceMode,
    ]
  );

  const activeCursorLabel = useMemo(
    () => history.points.find((p) => p.isActiveTimelineCursor)?.dateLabel ?? null,
    [history.points]
  );

  const uptakeTone =
    nutrientEvaluation.uptakeEfficiencyPct >= 74
      ? 'good'
      : nutrientEvaluation.uptakeEfficiencyPct >= 48
        ? 'warn'
        : 'alert';

  const corrLabel =
    history.pearsonR !== null
      ? `${history.pearsonR >= 0 ? '+' : ''}${history.pearsonR.toFixed(2)}`
      : '—';

  return (
    <section className="mac-panel p-6 space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-3.5 border-b border-[#D8DAD0]">
        <div className="min-w-0 space-y-1">
          <h2 className="type-section-title text-[#141E18] inline-flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
            <span>Historical Root-Tip Growth &amp; NPK Structural Correlation</span>
          </h2>
          <p className="type-meta text-[#425048]">
            <span>{speciesName}</span>
            {telemetryLabel && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="type-data text-[13px] text-[#141E18]">{telemetryLabel}</span>
              </>
            )}
            <span aria-hidden="true"> · </span>
            <span>{history.basisLabel}</span>
            <span aria-hidden="true"> · </span>
            <span className="type-meta font-semibold text-[#1E4332]">
              Provenance: <span className="type-data text-[13px]">{history.provenance}</span>
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <SegmentedControl
            ariaLabel="Root-tip history chart view"
            options={[
              { value: 'timeline', label: 'Tip Rate × NPK' },
              { value: 'correlation', label: 'Structural Development' },
            ]}
            value={viewMode}
            onChange={setViewMode}
          />
          <button
            type="button"
            onClick={() => {
              exportRootTipHistoryCsv({
                speciesId,
                kewAcceptedName: profile.kewAcceptedName,
                hydraulicPreset,
                npkProfile,
                nutrientEvaluation,
                history,
                telemetryLabel,
              });
              setCsvExported(true);
              window.setTimeout(() => setCsvExported(false), 2600);
            }}
            className="mac-button-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[8px] type-label cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
            <span>{csvExported ? 'Saved CSV' : 'Export CSV'}</span>
          </button>
          <span
            className={`px-3 py-1.5 rounded-[6px] border type-data text-[13px] font-semibold whitespace-nowrap shrink-0 ${
              nutrientEvaluation.regime === 'high_efficiency'
                ? 'bg-[#E3ECE0] border-[#BFD3BA] text-[#1E4332]'
                : nutrientEvaluation.regime === 'moderate_efficiency'
                  ? 'bg-[#FBF0D9] border-[#DFC28B] text-[#78490B]'
                  : 'bg-[#FBE4DF] border-[#E4B4AB] text-[#8F241E]'
            }`}
          >
            {nutrientEvaluation.summaryCode} · {nutrientEvaluation.uptakeEfficiencyPct}%
          </span>
        </div>
      </div>

      {/* 4-Column Quantitative Correlation Readout Strip */}
      <div className="rounded-[10px] border border-[#D8DAD0] bg-[#FCFBF8] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#D8DAD0]">
        <MetricTile
          label="Mean root-tip growth rate"
          value={history.meanTipGrowthRateMmDay.toFixed(2)}
          unit="mm/day"
          subtext={`Latest checkpoint: ${history.latestTipGrowthRateMmDay.toFixed(2)} mm/day (inferred)`}
          tone={uptakeTone}
        />
        <MetricTile
          label="NPK → tip rate correlation"
          value={`r = ${corrLabel}`}
          subtext={`+${history.sensitivityMmPer10PctNpk.toFixed(2)} mm/d per +10% NPK eff`}
        />
        <MetricTile
          label="Structural development index"
          value={history.structuralIndexLatest.toFixed(1)}
          unit="/ 100"
          subtext={`Window gain: +${history.structuralGainPts.toFixed(1)} pts · branching density`}
          tone={history.structuralIndexLatest >= 62 ? 'good' : 'default'}
        />
        <MetricTile
          label="Active NPK uptake efficiency"
          value={`${nutrientEvaluation.uptakeEfficiencyPct}`}
          unit="%"
          subtext={`N ${nutrientEvaluation.nitrogenUptakePct}% · P ${nutrientEvaluation.phosphorusUptakePct}% · K ${nutrientEvaluation.potassiumUptakePct}%`}
          tone={uptakeTone}
        />
      </div>

      {/* Secondary Recharts Chart Canvas with Hover Overlay */}
      <div className="rounded-[10px] border border-[#D8DAD0] bg-[#FCFBF8] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[#425048]">
          <div className="flex flex-wrap items-center gap-4 type-meta font-medium">
            {viewMode === 'timeline' ? (
              <>
                <span className="inline-flex items-center gap-1.5 text-[#141E18]">
                  <span className="inline-block w-3.5 h-0.5 bg-[#1E4332]" aria-hidden="true" />
                  <span>Root-tip growth rate (mm/day)</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#141E18]">
                  <span
                    className="inline-block w-3.5 h-0 border-t-2 border-dashed border-[#1E6C8E]"
                    aria-hidden="true"
                  />
                  <span>NPK uptake efficiency (%)</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#141E18]">
                  <span className="inline-block w-3.5 h-0.5 bg-[#9C6B21]" aria-hidden="true" />
                  <span>Structural dev (0–100)</span>
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5 text-[#141E18]">
                  <span className="inline-block w-3 h-2.5 rounded-xs bg-[#C8DEC5] border border-[#1E4332]" aria-hidden="true" />
                  <span>Structural dev index (0–100)</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#141E18]">
                  <span className="inline-block w-3.5 h-0.5 bg-[#1E6C8E]" aria-hidden="true" />
                  <span>NPK uptake efficiency (%)</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#141E18]">
                  <span className="inline-block w-3.5 h-0.5 bg-[#1E4332]" aria-hidden="true" />
                  <span>Tip elongation (mm/day)</span>
                </span>
              </>
            )}
          </div>
          <span className="type-meta text-[#425048]">
            Hover chart for checkpoint breakdown
          </span>
        </div>

        <div
          className="w-full h-[270px]"
          aria-label="Historical root-tip growth rate correlated with NPK nutrient uptake efficiency and structural development"
        >
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={[...history.points]}
              margin={{ top: 10, right: 16, left: 4, bottom: 4 }}
            >
              <defs>
                <linearGradient id="peteyRootTipRateFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#1E4332" stopOpacity={0.18} />
                  <stop offset="95%" stopColor="#1E4332" stopOpacity={0.02} />
                </linearGradient>
              </defs>

              <CartesianGrid stroke="#E4E5DC" strokeDasharray="3 3" vertical={false} />

              <XAxis
                dataKey="dateLabel"
                tick={{
                  fill: '#425048',
                  fontSize: 12,
                  fontFamily: "'IBM Plex Mono', ui-monospace, monospace",
                }}
                axisLine={{ stroke: '#C4C8BA' }}
                tickLine={{ stroke: '#C4C8BA' }}
              />

              <YAxis
                yAxisId="rate"
                width={62}
                domain={[0, 'auto']}
                tickFormatter={(v: number) => `${v.toFixed(1)}mm`}
                tick={{
                  fill: '#1E4332',
                  fontSize: 12,
                  fontFamily: "'IBM Plex Mono', ui-monospace, monospace",
                }}
                axisLine={{ stroke: '#C4C8BA' }}
                tickLine={{ stroke: '#C4C8BA' }}
              />

              <YAxis
                yAxisId="pct"
                orientation="right"
                width={54}
                domain={[0, 100]}
                tickFormatter={(v: number) => `${Math.round(v)}%`}
                tick={{
                  fill: '#1E6C8E',
                  fontSize: 12,
                  fontFamily: "'IBM Plex Mono', ui-monospace, monospace",
                }}
                axisLine={{ stroke: '#C4C8BA' }}
                tickLine={{ stroke: '#C4C8BA' }}
              />

              <Tooltip
                cursor={{ stroke: '#7F8A81', strokeWidth: 1, strokeDasharray: '3 3' }}
                content={
                  <RootTipHistoryTooltip npkSummaryCode={nutrientEvaluation.summaryCode} />
                }
              />

              {activeCursorLabel && (
                <ReferenceLine
                  x={activeCursorLabel}
                  yAxisId="rate"
                  stroke="#1E4332"
                  strokeDasharray="4 3"
                  strokeOpacity={0.55}
                />
              )}

              {viewMode === 'timeline' ? (
                <>
                  <Area
                    yAxisId="rate"
                    type="monotone"
                    dataKey="rootTipGrowthRateMmDay"
                    name="Root-tip growth rate (mm/day)"
                    stroke="#1E4332"
                    strokeWidth={2.25}
                    fill="url(#peteyRootTipRateFill)"
                    activeDot={{ r: 4, fill: '#1E4332', stroke: '#FCFBF8', strokeWidth: 1.5 }}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="pct"
                    type="monotone"
                    dataKey="npkUptakeEfficiencyPct"
                    name="NPK uptake efficiency (%)"
                    stroke="#1E6C8E"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    dot={false}
                    activeDot={{ r: 4, fill: '#1E6C8E', stroke: '#FCFBF8', strokeWidth: 1.5 }}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="pct"
                    type="monotone"
                    dataKey="structuralDevelopmentIndex"
                    name="Structural dev index (0–100)"
                    stroke="#9C6B21"
                    strokeWidth={1.85}
                    dot={false}
                    activeDot={{ r: 3.5, fill: '#9C6B21', stroke: '#FCFBF8', strokeWidth: 1.5 }}
                    isAnimationActive={false}
                  />
                </>
              ) : (
                <>
                  <Bar
                    yAxisId="pct"
                    dataKey="structuralDevelopmentIndex"
                    name="Structural dev index (0–100)"
                    fill="#C8DEC5"
                    stroke="#4F7D5D"
                    strokeWidth={1}
                    barSize={24}
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="pct"
                    type="monotone"
                    dataKey="npkUptakeEfficiencyPct"
                    name="NPK uptake efficiency (%)"
                    stroke="#1E6C8E"
                    strokeWidth={2.1}
                    dot={{ r: 2.5, fill: '#1E6C8E' }}
                    activeDot={{ r: 4.5, fill: '#1E6C8E', stroke: '#FCFBF8', strokeWidth: 1.5 }}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="rate"
                    type="monotone"
                    dataKey="rootTipGrowthRateMmDay"
                    name="Root-tip elongation (mm/day)"
                    stroke="#1E4332"
                    strokeWidth={2.25}
                    dot={false}
                    activeDot={{ r: 4, fill: '#1E4332', stroke: '#FCFBF8', strokeWidth: 1.5 }}
                    isAnimationActive={false}
                  />
                </>
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Structural Attribution & Epistemic Note */}
      <div className="rounded-[9px] bg-[#F4F3EE] border border-[#D8DAD0] px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <p className="type-body text-[#141E18]">
          <strong className="font-semibold">Structural coupling:</strong>{' '}
          {history.structuralDriverSummary}
        </p>
        <span className="type-meta font-semibold text-[#425048] shrink-0">
          RT-02 correlation · <span className="type-data text-[13px]">inferred</span>
        </span>
      </div>
      <p className="type-meta text-[#425048]">{history.modelNote}</p>
    </section>
  );
};
