import React, { useMemo, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, TrendingUp } from 'lucide-react';
import { exportBiomassProjectionCsv } from '../engine/labReportExport';
import {
  BiomassProjectionResult,
  computeBiomassAccumulationProjection,
  DailyBiomassPoint,
  GrowthLimitingRegime,
} from '../engine/biomassGrowthModel';
import {
  SpeciesBotanicalProfile,
  SubstrateEvaluationInput,
  SubstrateEvaluationResult,
} from '../engine/botanicalScience';
import {
  MappedSensorArray3DState,
  SoilHydraulicPresetSpec,
} from '../engine/sensorArrayMapper';
import {
  EpistemicOrigin,
  RootDepthTelemetryReading,
} from '../engine/substratePorosityModel';
import { CarbonMaterialType } from '../types/annotation';
import {
  DEFAULT_SOIL_NPK_PROFILE,
  SoilNpkProfile,
} from '../engine/soilNutrientModel';
import { MetricTile, SegmentedControl } from './UiPrimitives';

type ChartDisplayMode = 'combined' | 'rate';

export interface BiomassAccumulationChartProps {
  readonly speciesId: string;
  readonly speciesName: string;
  readonly profile: SpeciesBotanicalProfile;
  readonly hydraulicPreset: SoilHydraulicPresetSpec;
  readonly effectiveMoisturePct: number;
  readonly moistureProvenance: EpistemicOrigin;
  readonly hasDrainageHole: boolean;
  readonly stoneLayerCm: number;
  readonly potHeightCm: number;
  readonly potVolumeL: number | null;
  readonly compactionLevel: SubstrateEvaluationInput['compactionLevel'];
  readonly carbonMaterial: CarbonMaterialType;
  readonly stratEval: SubstrateEvaluationResult;
  readonly rootDepthReading: RootDepthTelemetryReading;
  readonly sensorArrayState: MappedSensorArray3DState;
  readonly npkProfile?: SoilNpkProfile;
  readonly telemetryLabel: string | null;
}

const REGIME_STYLE: Record<
  GrowthLimitingRegime,
  { readonly label: string; readonly toneClass: string }
> = {
  optimal_hydraulic_window: {
    label: 'Optimal hydration & aeration',
    toneClass: 'bg-[#E3ECE0] border-[#BFD3BA] text-[#1E4332]',
  },
  hypoxic_root_suppression: {
    label: 'Hypoxic root suppression',
    toneClass: 'bg-[#FBE4DF] border-[#E4B4AB] text-[#8F241E]',
  },
  moisture_deficit_stress: {
    label: 'Moisture deficit stress',
    toneClass: 'bg-[#FBF0D9] border-[#DFC28B] text-[#78490B]',
  },
  rapid_drainage_drydown: {
    label: 'Rapid drainage dry-down',
    toneClass: 'bg-[#FBF0D9] border-[#DFC28B] text-[#78490B]',
  },
  suboptimal_hydraulic_balance: {
    label: 'Moderate hydraulic drag',
    toneClass: 'bg-[#F4F3EE] border-[#D8DAD0] text-[#334138]',
  },
};

interface CustomTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload: DailyBiomassPoint }>;
  chartMode: ChartDisplayMode;
  showOptimalBaseline: boolean;
}

const BiomassTooltip: React.FC<CustomTooltipProps> = ({
  active,
  payload,
  chartMode,
  showOptimalBaseline,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;
  const gapToOptimalG = Number(
    (point.cumulativeBiomassG - point.optimalBiomassG).toFixed(2)
  );

  return (
    <div className="rounded-[9px] border border-[#C4C8BA] bg-[#FCFBF8] px-3.5 py-2.5 shadow-sm text-xs space-y-1.5 min-w-[220px]">
      <div className="flex items-center justify-between gap-3 pb-1 border-b border-[#E4E5DC]">
        <span className="font-mono font-semibold text-[#162019] tabular-nums">
          Day {point.day} / 30
        </span>
        <span className="font-mono text-[#4B5950]">Provenance: {point.provenance}</span>
      </div>
      <div className="space-y-1 font-mono tabular-nums">
        {chartMode === 'combined' && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-[#334138]">Cumulative biomass</span>
            <span className="font-semibold text-[#1E4332]">
              {point.cumulativeBiomassG.toFixed(2)} g (+{point.netGainG.toFixed(2)} g)
            </span>
          </div>
        )}
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#334138]">Predicted growth rate</span>
          <span className="font-semibold text-[#1E6C8E]">
            {point.dailyGrowthRateGPerDay.toFixed(3)} g/day
          </span>
        </div>
        {showOptimalBaseline && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-[#4B5950]">
              {chartMode === 'combined' ? 'Optimal baseline' : 'Optimal rate'}
            </span>
            <span className="text-[#4B5950]">
              {chartMode === 'combined'
                ? `${point.optimalBiomassG.toFixed(2)} g (${gapToOptimalG >= 0 ? '+' : ''}${gapToOptimalG.toFixed(2)} g)`
                : `${point.optimalGrowthRateGPerDay.toFixed(3)} g/day`}
            </span>
          </div>
        )}
      </div>
      <div className="pt-1 border-t border-[#E4E5DC] flex items-center justify-between gap-3 font-mono text-[#4B5950] tabular-nums">
        <span>Water {point.waterAvailabilityPct}%</span>
        <span>O₂ {point.oxygenSufficiencyPct}%</span>
        <span>Eff {point.hydraulicEfficiencyPct}%</span>
      </div>
    </div>
  );
};

export const BiomassAccumulationChart: React.FC<BiomassAccumulationChartProps> = ({
  speciesId,
  speciesName,
  profile,
  hydraulicPreset,
  effectiveMoisturePct,
  moistureProvenance,
  hasDrainageHole,
  stoneLayerCm,
  potHeightCm,
  potVolumeL,
  compactionLevel,
  carbonMaterial,
  stratEval,
  rootDepthReading,
  sensorArrayState,
  npkProfile = DEFAULT_SOIL_NPK_PROFILE,
  telemetryLabel,
}) => {
  const [chartMode, setChartMode] = useState<ChartDisplayMode>('combined');
  const [showOptimalBaseline, setShowOptimalBaseline] = useState<boolean>(true);
  const [csvExported, setCsvExported] = useState<boolean>(false);

  const projection: BiomassProjectionResult = useMemo(
    () =>
      computeBiomassAccumulationProjection({
        speciesId,
        profile,
        hydraulicPreset,
        effectiveMoisturePct,
        moistureProvenance,
        hasDrainageHole,
        stoneLayerCm,
        potHeightCm,
        potVolumeL,
        compactionLevel,
        carbonMaterial,
        stratEval,
        rootDepthReading,
        sensorArrayState,
        npkProfile,
        horizonDays: 30,
      }),
    [
      speciesId,
      profile,
      hydraulicPreset,
      effectiveMoisturePct,
      moistureProvenance,
      hasDrainageHole,
      stoneLayerCm,
      potHeightCm,
      potVolumeL,
      compactionLevel,
      carbonMaterial,
      stratEval,
      rootDepthReading,
      sensorArrayState,
      npkProfile,
    ]
  );

  const regimeMeta = REGIME_STYLE[projection.limitingRegime];
  const efficiencyTone =
    projection.hydraulicEfficiencyPct >= 78
      ? 'good'
      : projection.hydraulicEfficiencyPct >= 52
        ? 'warn'
        : 'alert';

  return (
    <section className="mac-panel p-6 space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-3.5 border-b border-[#D8DAD0]">
        <div className="min-w-0 space-y-1">
          <h2 className="font-serif text-xl font-medium text-[#162019] inline-flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
            <span>Biomass Accumulation · 30-Day Predicted Growth Trajectory</span>
          </h2>
          <p className="text-xs text-[#4B5950]">
            <span>{speciesName}</span>
            {telemetryLabel && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="font-mono text-[#162019]">{telemetryLabel}</span>
              </>
            )}
            <span aria-hidden="true"> · </span>
            <span className="font-mono">
              K_sat {hydraulicPreset.kSatCmH} cm/h ({hydraulicPreset.shortLabel})
            </span>
            <span aria-hidden="true"> · </span>
            <span className="font-mono">
              Moisture {Math.round(effectiveMoisturePct)}% ({moistureProvenance})
            </span>
            <span aria-hidden="true"> · </span>
            <span className="font-mono text-[#1E4332]">Provenance: predicted</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <SegmentedControl
            ariaLabel="Biomass chart metric view"
            options={[
              { value: 'combined', label: 'Biomass + Rate' },
              { value: 'rate', label: 'Growth Rate (g/d)' },
            ]}
            value={chartMode}
            onChange={setChartMode}
          />
          <button
            type="button"
            aria-pressed={showOptimalBaseline}
            onClick={() => setShowOptimalBaseline((prev) => !prev)}
            className={`px-3 py-1.5 rounded-[8px] border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              showOptimalBaseline
                ? 'bg-[#E3ECE0] border-[#BFD3BA] text-[#1E4332]'
                : 'bg-white border-[#D8DAD0] text-[#4B5950] hover:bg-[#F4F3EE]'
            }`}
          >
            Optimal baseline
          </button>
          <button
            type="button"
            onClick={() => {
              exportBiomassProjectionCsv({
                speciesId,
                speciesName,
                kewAcceptedName: profile.kewAcceptedName,
                hydraulicPreset,
                effectiveMoisturePct,
                moistureProvenance,
                npkProfile,
                projection,
                telemetryLabel,
              });
              setCsvExported(true);
              window.setTimeout(() => setCsvExported(false), 2600);
            }}
            className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-[#1E4332]" aria-hidden="true" />
            <span>{csvExported ? 'Saved CSV' : 'Export CSV'}</span>
          </button>
          <span
            className={`px-2.5 py-1.5 rounded-[6px] border font-mono text-xs font-semibold whitespace-nowrap shrink-0 ${regimeMeta.toneClass}`}
          >
            {regimeMeta.label}
          </span>
        </div>
      </div>

      {/* 4-Column Quantitative Summary Strip */}
      <div className="rounded-[10px] border border-[#D8DAD0] bg-[#FCFBF8] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#D8DAD0]">
        <MetricTile
          label="30-day net biomass gain"
          value={`+${projection.totalNetGainG.toFixed(2)}`}
          unit="g"
          subtext={`Start ${projection.baselineDryMassG.toFixed(1)} g → ${projection.finalBiomassG.toFixed(1)} g (predicted)`}
          tone={efficiencyTone}
        />
        <MetricTile
          label="Mean daily growth rate"
          value={projection.meanGrowthRateGPerDay.toFixed(3)}
          unit="g/day"
          subtext={`Day 30 rate: ${projection.day30GrowthRateGPerDay.toFixed(3)} g/day`}
        />
        <MetricTile
          label="Peak predicted rate"
          value={projection.peakGrowthRateGPerDay.toFixed(3)}
          unit="g/day"
          subtext={`Optimal 30d gain: +${projection.optimalTotalNetGainG.toFixed(2)} g`}
        />
        <MetricTile
          label="Hydraulic growth efficiency"
          value={`${projection.hydraulicEfficiencyPct}`}
          unit="%"
          subtext={`Water ${projection.waterFactorPct}% · O₂ ${projection.oxygenFactorPct}% · K_sat ${projection.kSatConductanceFactorPct}%`}
          tone={efficiencyTone}
        />
      </div>

      {/* Recharts 30-Day Scientific Chart Canvas */}
      <div className="rounded-[10px] border border-[#D8DAD0] bg-[#FCFBF8] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#4B5950]">
          <div className="flex flex-wrap items-center gap-4 font-mono">
            {chartMode === 'combined' && (
              <span className="inline-flex items-center gap-1.5 text-[#162019]">
                <span
                  className="inline-block w-3.5 h-0.5 bg-[#1E4332]"
                  aria-hidden="true"
                />
                <span>Cumulative biomass (g)</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 text-[#162019]">
              <span
                className="inline-block w-3.5 h-0.5 bg-[#1E6C8E]"
                aria-hidden="true"
              />
              <span>Predicted growth rate (g/day)</span>
            </span>
            {showOptimalBaseline && (
              <span className="inline-flex items-center gap-1.5 text-[#4B5950]">
                <span
                  className="inline-block w-3.5 h-0 border-t-2 border-dashed border-[#7F8A81]"
                  aria-hidden="true"
                />
                <span>
                  {chartMode === 'combined'
                    ? 'Optimal species baseline (g)'
                    : 'Optimal species rate (g/day)'}
                </span>
              </span>
            )}
          </div>
          <span className="font-mono tabular-nums">
            Target moisture window: {projection.optimalMoistureBandPct[0]}–
            {projection.optimalMoistureBandPct[1]}%
          </span>
        </div>

        <div className="w-full h-[300px]" aria-label="30-day predicted biomass accumulation chart">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={[...projection.points]}
              margin={{ top: 10, right: chartMode === 'combined' ? 18 : 14, left: 4, bottom: 4 }}
            >
              <defs>
                <linearGradient id="peteyBiomassFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#1E4332" stopOpacity={0.18} />
                  <stop offset="95%" stopColor="#1E4332" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="peteyRateFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#1E6C8E" stopOpacity={0.16} />
                  <stop offset="95%" stopColor="#1E6C8E" stopOpacity={0.02} />
                </linearGradient>
              </defs>

              <CartesianGrid stroke="#E4E5DC" strokeDasharray="3 3" vertical={false} />

              <XAxis
                dataKey="dayLabel"
                interval={4}
                tick={{ fill: '#4B5950', fontSize: 12, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
                axisLine={{ stroke: '#C4C8BA' }}
                tickLine={{ stroke: '#C4C8BA' }}
              />

              {chartMode === 'combined' ? (
                <>
                  <YAxis
                    yAxisId="biomass"
                    width={56}
                    domain={['auto', 'auto']}
                    tickFormatter={(v: number) => `${v.toFixed(0)}g`}
                    tick={{ fill: '#1E4332', fontSize: 12, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
                    axisLine={{ stroke: '#C4C8BA' }}
                    tickLine={{ stroke: '#C4C8BA' }}
                  />
                  <YAxis
                    yAxisId="rate"
                    orientation="right"
                    width={62}
                    domain={[0, 'auto']}
                    tickFormatter={(v: number) => `${v.toFixed(2)}`}
                    tick={{ fill: '#1E6C8E', fontSize: 12, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
                    axisLine={{ stroke: '#C4C8BA' }}
                    tickLine={{ stroke: '#C4C8BA' }}
                  />
                </>
              ) : (
                <YAxis
                  yAxisId="rate"
                  width={66}
                  domain={[0, 'auto']}
                  tickFormatter={(v: number) => `${v.toFixed(2)} g/d`}
                  tick={{ fill: '#1E6C8E', fontSize: 12, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
                  axisLine={{ stroke: '#C4C8BA' }}
                  tickLine={{ stroke: '#C4C8BA' }}
                />
              )}

              <Tooltip
                cursor={{ stroke: '#7F8A81', strokeWidth: 1, strokeDasharray: '3 3' }}
                content={
                  <BiomassTooltip
                    chartMode={chartMode}
                    showOptimalBaseline={showOptimalBaseline}
                  />
                }
              />

              <ReferenceLine
                x="D15"
                yAxisId={chartMode === 'combined' ? 'biomass' : 'rate'}
                stroke="#D8DAD0"
                strokeDasharray="4 4"
              />

              {chartMode === 'combined' && showOptimalBaseline && (
                <Line
                  yAxisId="biomass"
                  type="monotone"
                  dataKey="optimalBiomassG"
                  name="Optimal species baseline (g)"
                  stroke="#7F8A81"
                  strokeWidth={1.75}
                  strokeDasharray="5 4"
                  dot={false}
                  isAnimationActive={false}
                />
              )}

              {chartMode === 'combined' && (
                <Area
                  yAxisId="biomass"
                  type="monotone"
                  dataKey="cumulativeBiomassG"
                  name="Cumulative biomass (g)"
                  stroke="#1E4332"
                  strokeWidth={2.25}
                  fill="url(#peteyBiomassFill)"
                  activeDot={{ r: 4, fill: '#1E4332', stroke: '#FCFBF8', strokeWidth: 1.5 }}
                  isAnimationActive={false}
                />
              )}

              {chartMode === 'rate' && showOptimalBaseline && (
                <Line
                  yAxisId="rate"
                  type="monotone"
                  dataKey="optimalGrowthRateGPerDay"
                  name="Optimal growth rate (g/day)"
                  stroke="#7F8A81"
                  strokeWidth={1.75}
                  strokeDasharray="5 4"
                  dot={false}
                  isAnimationActive={false}
                />
              )}

              {chartMode === 'rate' ? (
                <Area
                  yAxisId="rate"
                  type="monotone"
                  dataKey="dailyGrowthRateGPerDay"
                  name="Predicted growth rate (g/day)"
                  stroke="#1E6C8E"
                  strokeWidth={2.25}
                  fill="url(#peteyRateFill)"
                  activeDot={{ r: 4, fill: '#1E6C8E', stroke: '#FCFBF8', strokeWidth: 1.5 }}
                  isAnimationActive={false}
                />
              ) : (
                <Line
                  yAxisId="rate"
                  type="monotone"
                  dataKey="dailyGrowthRateGPerDay"
                  name="Predicted growth rate (g/day)"
                  stroke="#1E6C8E"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4, fill: '#1E6C8E', stroke: '#FCFBF8', strokeWidth: 1.5 }}
                  isAnimationActive={false}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Limiting Factor Attribution & Epistemic Provenance Footer */}
      <div className="rounded-[9px] bg-[#F4F3EE] border border-[#D8DAD0] px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
        <p className="text-[#162019] leading-relaxed">
          <strong className="font-semibold">Hydraulic driver:</strong> {projection.limitingSummary}
        </p>
        <span className="font-mono text-[#4B5950] shrink-0">
          Dry-mass model · predicted
        </span>
      </div>
      <p className="text-xs text-[#4B5950] leading-relaxed">{projection.modelNote}</p>
    </section>
  );
};
