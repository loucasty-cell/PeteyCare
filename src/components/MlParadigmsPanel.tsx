import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Brain,
  CheckCircle2,
  Cpu,
  ShieldAlert,
  TrendingDown,
} from 'lucide-react';
import { usePlatform } from '../store/PlatformContext';
import { useLab } from '../store/LabContext';
import { getSpeciesById } from '../engine/careEngine';
import { computeDatasetAnalytics } from '../store/datasetDb';
import {
  DisclosureSection,
  MetricTile,
  SegmentedControl,
} from './UiPrimitives';

type ParadigmSubTab = 'timeseries' | 'regression' | 'neural';
type ArchitectureFilter =
  | 'all'
  | 'vision'
  | 'timeseries'
  | 'regression'
  | 'multimodal'
  | 'tabular';

function classifyArchitecture(taskType: string, backbone: string): ArchitectureFilter {
  const hay = `${taskType} ${backbone}`.toLowerCase();
  if (/multimodal|fusion|hybrid/.test(hay)) return 'multimodal';
  if (/time|forecast|dry|tcn|gru|lstm|temporal/.test(hay)) return 'timeseries';
  if (/regress|calibrat|vwc|volume|water/.test(hay)) return 'regression';
  if (/bioclip|vit|convnext|resnet|eva|efficientnet|vision|species|organ|symptom|cls|seg/.test(hay)) {
    return 'vision';
  }
  return 'tabular';
}

function computeVpdKpa(tempC: number | null, humidityPct: number | null): number | null {
  if (tempC === null || humidityPct === null) return null;
  const svp = 0.6108 * Math.exp((17.27 * tempC) / (tempC + 237.3));
  return Number((svp * (1 - humidityPct / 100)).toFixed(2));
}

function computeLinearOls(points: Array<{ x: number; y: number }>): {
  slope: number;
  intercept: number;
  r2: number;
  rmse: number;
  mae: number;
} | null {
  if (points.length < 2) return null;
  const n = points.length;
  let sumX = 0;
  let sumY = 0;
  for (const pt of points) {
    sumX += pt.x;
    sumY += pt.y;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let num = 0;
  let den = 0;
  for (const pt of points) {
    const dx = pt.x - meanX;
    num += dx * (pt.y - meanY);
    den += dx * dx;
  }
  if (den < 1e-9) return null;
  const slope = num / den;
  const intercept = meanY - slope * meanX;

  let ssRes = 0;
  let ssTot = 0;
  let sumAbs = 0;
  for (const pt of points) {
    const pred = intercept + slope * pt.x;
    const err = pt.y - pred;
    ssRes += err * err;
    ssTot += (pt.y - meanY) * (pt.y - meanY);
    sumAbs += Math.abs(err);
  }
  const r2 = ssTot > 1e-9 ? Math.max(0, 1 - ssRes / ssTot) : 1;
  return {
    slope,
    intercept,
    r2,
    rmse: Math.sqrt(ssRes / n),
    mae: sumAbs / n,
  };
}

interface MlParadigmsPanelProps {
  onOpenReleases?: () => void;
  onOpenRegistry?: () => void;
}

/**
 * Advanced ML Paradigms & Diagnostics Workbench for Hub 3 (Models & Releases).
 * Strictly derives every time-series curve, regression residual, and neural run
 * card from real Cloud SQL telemetry, ML registry runs, and verified annotations.
 */
export const MlParadigmsPanel: React.FC<MlParadigmsPanelProps> = ({
  onOpenReleases,
  onOpenRegistry,
}) => {
  const { overview, labTasks } = usePlatform();
  const { navigate } = useLab();
  const [subTab, setSubTab] = useState<ParadigmSubTab>('timeseries');
  const [selectedPlantId, setSelectedPlantId] = useState<string>('all');
  const [archFilter, setArchFilter] = useState<ArchitectureFilter>('all');

  const plants = overview?.plants ?? [];
  const telemetry = overview?.telemetry ?? [];
  const mlRuns = overview?.mlRuns ?? [];
  const releases = overview?.releases ?? [];

  const analytics = useMemo(() => computeDatasetAnalytics(labTasks, 70), [labTasks]);

  // 1. Time-Series Dry-Down & VPD series
  const filteredSeries = useMemo(() => {
    const rows = telemetry
      .filter((t) => selectedPlantId === 'all' || t.plantInstanceId === selectedPlantId)
      .slice()
      .sort(
        (a, b) => new Date(a.observedAt).getTime() - new Date(b.observedAt).getTime()
      );

    return rows.map((row) => {
      const hasCalibrated = row.calibratedVwcPct !== null;
      const value = hasCalibrated ? row.calibratedVwcPct : row.rawMoistureIndexPct;
      const vpd = row.vpdKpa ?? computeVpdKpa(row.tempC, row.humidityPct);
      return {
        ...row,
        metricValue: value,
        metricKind: hasCalibrated ? ('calibrated_vwc' as const) : ('raw_probe' as const),
        computedVpd: vpd,
        timestampMs: new Date(row.observedAt).getTime(),
      };
    });
  }, [telemetry, selectedPlantId]);

  const dryDownStats = useMemo(() => {
    const valid = filteredSeries.filter((pt) => pt.metricValue !== null);
    if (valid.length < 2) return null;
    const t0 = valid[0].timestampMs;
    const ols = computeLinearOls(
      valid.map((pt) => ({
        x: (pt.timestampMs - t0) / 3_600_000, // elapsed hours
        y: pt.metricValue as number,
      }))
    );
    const vpdVals = valid
      .map((pt) => pt.computedVpd)
      .filter((v): v is number => v !== null);
    const avgVpd =
      vpdVals.length > 0
        ? vpdVals.reduce((acc, v) => acc + v, 0) / vpdVals.length
        : null;
    return {
      count: valid.length,
      slopePerHr: ols?.slope ?? null,
      r2: ols?.r2 ?? null,
      avgVpd,
      latest: valid[valid.length - 1],
      usesCalibrated: valid.some((v) => v.metricKind === 'calibrated_vwc'),
      usesRaw: valid.some((v) => v.metricKind === 'raw_probe'),
    };
  }, [filteredSeries]);

  // 2. Continuous Regression: Paired raw probe -> gravimetric calibrated VWC
  const calibrationPairs = useMemo(
    () =>
      telemetry
        .filter(
          (t): t is typeof t & { rawMoistureIndexPct: number; calibratedVwcPct: number } =>
            t.rawMoistureIndexPct !== null && t.calibratedVwcPct !== null
        )
        .map((t) => ({
          id: t.id,
          x: t.rawMoistureIndexPct,
          y: t.calibratedVwcPct,
          device: t.deviceModel,
        })),
    [telemetry]
  );

  const calibrationFit = useMemo(
    () => computeLinearOls(calibrationPairs),
    [calibrationPairs]
  );

  // 3. Neural / Supervised Architecture filter
  const filteredRuns = useMemo(
    () =>
      mlRuns.filter(
        (r) =>
          archFilter === 'all' ||
          classifyArchitecture(r.taskType, r.backbone) === archFilter
      ),
    [mlRuns, archFilter]
  );

  const latestRelease = releases[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Paradigm Switcher & Quick KPI Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          ariaLabel="ML paradigm diagnostic view"
          options={[
            { value: 'timeseries', label: `Time-Series Dry-Down (${telemetry.length})` },
            { value: 'regression', label: `Agronomic Regression (${calibrationPairs.length})` },
            { value: 'neural', label: `Vision & Neural Runs (${mlRuns.length})` },
          ]}
          value={subTab}
          onChange={setSubTab}
        />

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('experiments')}
            className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Log telemetry</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => navigate('ml-ops')}
            className="mac-button-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Register ML run</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* KPI Summary Bar */}
      <section className="mac-panel grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#D8DAD0]">
        <MetricTile
          label="Telemetry timepoints"
          value={telemetry.length.toLocaleString()}
          unit="obs"
          subtext={`${calibrationPairs.length} paired probe-to-VWC`}
        />
        <MetricTile
          label="Registered ML runs"
          value={mlRuns.length.toLocaleString()}
          subtext={`${mlRuns.filter((r) => r.leakageAuditPassed).length} passed leakage gate`}
          tone={mlRuns.length > 0 ? 'good' : 'default'}
        />
        <MetricTile
          label="Gold-eligible records"
          value={analytics.peteyPlantReleaseEligibleCount.toLocaleString()}
          unit="rows"
          subtext={`${analytics.syntheticCount} synthetic excluded`}
          tone={analytics.peteyPlantReleaseEligibleCount > 0 ? 'good' : 'warn'}
        />
        <MetricTile
          label="Grouped split leakage"
          value={analytics.leakageSamples.length}
          unit="overlaps"
          subtext={
            analytics.leakageSamples.length === 0
              ? 'Zero cross-split plant IDs'
              : 'Resolve before release'
          }
          tone={analytics.leakageSamples.length === 0 ? 'good' : 'alert'}
        />
      </section>

      {/* SUB-TAB 1: TIME-SERIES FORECASTING & DRY-DOWN CURVES */}
      {subTab === 'timeseries' && (
        <section className="mac-panel p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#D8DAD0]">
            <div>
              <h2 className="font-serif text-xl font-medium text-[#162019] inline-flex items-center gap-2">
                <TrendingDown className="w-4.5 h-4.5 text-[#1E4332]" aria-hidden="true" />
                <span>Longitudinal dry-down &amp; VPD time-series</span>
              </h2>
              <p className="text-sm text-[#334138] mt-1">
                Plots real sensor timestamps for temporal forecasting models (TCN / GRU / Temporal Fusion).
                Raw probe indices are never relabeled as calibrated volumetric water content (VWC).
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <label
                htmlFor="ts-plant-select"
                className="text-xs font-semibold text-[#4B5950] whitespace-nowrap"
              >
                Plant instance
              </label>
              <select
                id="ts-plant-select"
                value={selectedPlantId}
                onChange={(e) => setSelectedPlantId(e.target.value)}
                className="mac-input px-3 py-1.5 text-[13px] font-medium"
              >
                <option value="all">All instances ({plants.length})</option>
                {plants.map((pl) => (
                  <option key={pl.id} value={pl.id}>
                    {pl.instanceCode} · {getSpeciesById(pl.speciesId).commonName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filteredSeries.filter((p) => p.metricValue !== null).length < 2 ? (
            <div className="py-10 px-6 rounded-[10px] bg-[#F4F3EE] border border-[#D8DAD0] text-center space-y-3">
              <Activity className="w-7 h-7 text-[#4B5950] mx-auto" aria-hidden="true" />
              <p className="text-base font-semibold text-[#162019]">
                At least 2 timestamped moisture readings are needed to fit a dry-down curve
              </p>
              <p className="text-sm text-[#334138] max-w-lg mx-auto">
                Log repeated readings under protocol RT-01 or RT-02 in Operations → Experiments &amp; Telemetry
                to visualize real dry-down slope (dθ/dt), watering spikes, and VPD coupling.
              </p>
              <button
                type="button"
                onClick={() => navigate('experiments')}
                className="mac-button-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer"
              >
                <span>Open Experiments &amp; Telemetry</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            (() => {
              const pts = filteredSeries.filter((p) => p.metricValue !== null);
              const tMin = pts[0].timestampMs;
              const tMax = Math.max(tMin + 1, pts[pts.length - 1].timestampMs);
              const w = 720;
              const h = 230;
              const padL = 48;
              const padR = 24;
              const padT = 20;
              const padB = 34;
              const plotW = w - padL - padR;
              const plotH = h - padT - padB;

              const toX = (ms: number) => padL + ((ms - tMin) / (tMax - tMin)) * plotW;
              const toY = (val: number) =>
                padT + (1 - Math.max(0, Math.min(100, val)) / 100) * plotH;

              const pathD = pts
                .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.timestampMs).toFixed(1)} ${toY(p.metricValue as number).toFixed(1)}`)
                .join(' ');

              return (
                <div className="space-y-4">
                  <div className="rounded-[10px] border border-[#D8DAD0] bg-white p-4 overflow-x-auto">
                    <svg
                      viewBox={`0 0 ${w} ${h}`}
                      className="w-full min-w-[520px] h-auto"
                      role="img"
                      aria-label="Longitudinal moisture and watering event time-series chart"
                    >
                      {[0, 25, 50, 75, 100].map((tick) => {
                        const y = toY(tick);
                        return (
                          <g key={tick}>
                            <line
                              x1={padL}
                              y1={y}
                              x2={w - padR}
                              y2={y}
                              stroke="#E4E6DE"
                              strokeWidth="1"
                            />
                            <text
                              x={padL - 8}
                              y={y + 4}
                              textAnchor="end"
                              fill="#4B5950"
                              fontSize="11"
                              fontFamily="IBM Plex Mono, monospace"
                            >
                              {tick}%
                            </text>
                          </g>
                        );
                      })}

                      {/* Watering event vertical markers */}
                      {pts
                        .filter((p) => (p.waterAppliedMl ?? 0) > 0)
                        .map((p) => {
                          const x = toX(p.timestampMs);
                          return (
                            <g key={`water-${p.id}`}>
                              <line
                                x1={x}
                                y1={padT}
                                x2={x}
                                y2={h - padB}
                                stroke="#2E86AB"
                                strokeWidth="1.5"
                                strokeDasharray="4 3"
                              />
                              <text
                                x={x + 4}
                                y={padT + 12}
                                fill="#1E6C8E"
                                fontSize="10"
                                fontFamily="IBM Plex Mono, monospace"
                              >
                                +{p.waterAppliedMl} mL
                              </text>
                            </g>
                          );
                        })}

                      <path d={pathD} fill="none" stroke="#1E4332" strokeWidth="2.5" />

                      {pts.map((p) => (
                        <circle
                          key={p.id}
                          cx={toX(p.timestampMs)}
                          cy={toY(p.metricValue as number)}
                          r="4.5"
                          fill={p.metricKind === 'calibrated_vwc' ? '#1E4332' : '#78490B'}
                          stroke="#FFFFFF"
                          strokeWidth="1.5"
                        >
                          <title>
                            {`${new Date(p.observedAt).toLocaleString()} · ${p.metricValue}% (${
                              p.metricKind === 'calibrated_vwc' ? 'Calibrated VWC' : 'Raw probe index'
                            })`}
                          </title>
                        </circle>
                      ))}

                      <text
                        x={padL}
                        y={h - 8}
                        fill="#4B5950"
                        fontSize="11"
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        {new Date(tMin).toLocaleDateString()}
                      </text>
                      <text
                        x={w - padR}
                        y={h - 8}
                        textAnchor="end"
                        fill="#4B5950"
                        fontSize="11"
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        {new Date(tMax).toLocaleDateString()}
                      </text>
                    </svg>
                  </div>

                  {dryDownStats && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
                      <div className="p-3.5 rounded-[10px] bg-[#F4F3EE] border border-[#D8DAD0]">
                        <p className="text-xs font-semibold text-[#4B5950]">Observed dry-down slope</p>
                        <p className="mt-1 font-mono text-xl font-semibold text-[#162019] tabular-nums">
                          {dryDownStats.slopePerHr === null
                            ? '—'
                            : `${dryDownStats.slopePerHr >= 0 ? '+' : ''}${dryDownStats.slopePerHr.toFixed(3)}`}
                          <span className="ml-1 text-xs text-[#4B5950]">%/hr</span>
                        </p>
                      </div>
                      <div className="p-3.5 rounded-[10px] bg-[#F4F3EE] border border-[#D8DAD0]">
                        <p className="text-xs font-semibold text-[#4B5950]">Mean ambient VPD</p>
                        <p className="mt-1 font-mono text-xl font-semibold text-[#162019] tabular-nums">
                          {dryDownStats.avgVpd === null ? '—' : dryDownStats.avgVpd.toFixed(2)}
                          <span className="ml-1 text-xs text-[#4B5950]">kPa</span>
                        </p>
                      </div>
                      <div className="p-3.5 rounded-[10px] bg-[#F4F3EE] border border-[#D8DAD0]">
                        <p className="text-xs font-semibold text-[#4B5950]">Signal provenance</p>
                        <p className="mt-1 text-[13px] font-semibold text-[#162019]">
                          {dryDownStats.usesCalibrated && dryDownStats.usesRaw
                            ? 'Mixed (Calibrated VWC + Raw probe)'
                            : dryDownStats.usesCalibrated
                              ? 'Calibrated VWC (%)'
                              : 'Raw probe index (uncalibrated)'}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()
          )}
        </section>
      )}

      {/* SUB-TAB 2: CONTINUOUS AGRONOMIC REGRESSION */}
      {subTab === 'regression' && (
        <section className="mac-panel p-6 space-y-5">
          <div className="pb-4 border-b border-[#D8DAD0]">
            <h2 className="font-serif text-xl font-medium text-[#162019]">
              Sensor calibration &amp; continuous agronomic regression
            </h2>
            <p className="text-sm text-[#334138] mt-1">
              Fits ordinary least-squares regression mapping raw capacitive probe output (
              <span className="font-mono text-xs">rawMoistureIndexPct</span>) to gravimetric volumetric water content (
              <span className="font-mono text-xs">calibratedVwcPct</span>) for substrate-specific PeteyPlant models.
            </p>
          </div>

          {calibrationPairs.length < 2 || !calibrationFit ? (
            <div className="py-10 px-6 rounded-[10px] bg-[#F4F3EE] border border-[#D8DAD0] text-center space-y-3">
              <p className="text-base font-semibold text-[#162019]">
                Need at least 2 paired probe + gravimetric VWC measurements
              </p>
              <p className="text-sm text-[#334138] max-w-lg mx-auto">
                Currently {calibrationPairs.length} paired measurement{calibrationPairs.length === 1 ? '' : 's'} logged.
                Record both raw moisture probe index and gravimetric calibrated VWC in protocol RT-01 to compute real R², RMSE, and residual plots.
              </p>
              <button
                type="button"
                onClick={() => navigate('experiments')}
                className="mac-button-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer"
              >
                <span>Log RT-01 calibration reading</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-8 rounded-[10px] border border-[#D8DAD0] bg-white p-4">
                <svg
                  viewBox="0 0 560 280"
                  className="w-full h-auto"
                  role="img"
                  aria-label="Raw probe index vs calibrated volumetric water content regression scatter plot"
                >
                  {[0, 25, 50, 75, 100].map((v) => {
                    const y = 240 - (v / 100) * 210;
                    const x = 52 + (v / 100) * 480;
                    return (
                      <g key={v}>
                        <line x1={52} y1={y} x2={532} y2={y} stroke="#ECEEE7" />
                        <line x1={x} y1={30} x2={x} y2={240} stroke="#ECEEE7" />
                        <text x={44} y={y + 4} textAnchor="end" fill="#4B5950" fontSize="11" fontFamily="IBM Plex Mono, monospace">
                          {v}%
                        </text>
                        <text x={x} y={258} textAnchor="middle" fill="#4B5950" fontSize="11" fontFamily="IBM Plex Mono, monospace">
                          {v}%
                        </text>
                      </g>
                    );
                  })}

                  {/* OLS Regression Fit Line */}
                  <line
                    x1={52}
                    y1={240 - (Math.max(0, Math.min(100, calibrationFit.intercept)) / 100) * 210}
                    x2={532}
                    y2={240 - (Math.max(0, Math.min(100, calibrationFit.intercept + calibrationFit.slope * 100)) / 100) * 210}
                    stroke="#1E4332"
                    strokeWidth="2.5"
                  />

                  {calibrationPairs.map((pt) => (
                    <circle
                      key={pt.id}
                      cx={52 + (Math.max(0, Math.min(100, pt.x)) / 100) * 480}
                      cy={240 - (Math.max(0, Math.min(100, pt.y)) / 100) * 210}
                      r="5"
                      fill="#78490B"
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                    >
                      <title>{`Probe ${pt.x}% -> Calibrated VWC ${pt.y}% (${pt.device})`}</title>
                    </circle>
                  ))}

                  <text x={292} y={275} textAnchor="middle" fill="#334138" fontSize="11" fontWeight="600">
                    Raw Probe Index (%)
                  </text>
                </svg>
              </div>

              <div className="lg:col-span-4 space-y-3">
                <div className="p-4 rounded-[10px] bg-[#F4F3EE] border border-[#D8DAD0]">
                  <p className="text-xs font-semibold text-[#4B5950]">Coefficient of determination</p>
                  <p className="mt-1 font-mono text-2xl font-semibold text-[#1E4332] tabular-nums">
                    R² = {calibrationFit.r2.toFixed(3)}
                  </p>
                  <p className="mt-1 font-mono text-xs text-[#4B5950] tabular-nums">
                    VWC = {calibrationFit.slope.toFixed(2)}·probe {calibrationFit.intercept >= 0 ? '+' : ''}
                    {calibrationFit.intercept.toFixed(2)}
                  </p>
                </div>
                <div className="p-4 rounded-[10px] bg-[#F4F3EE] border border-[#D8DAD0] grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#4B5950]">RMSE</p>
                    <p className="mt-1 font-mono text-lg font-semibold text-[#162019] tabular-nums">
                      {calibrationFit.rmse.toFixed(2)}%
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[#4B5950]">MAE</p>
                    <p className="mt-1 font-mono text-lg font-semibold text-[#162019] tabular-nums">
                      {calibrationFit.mae.toFixed(2)}%
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* SUB-TAB 3: SUPERVISED VISION, DEEP LEARNING & MULTIMODAL FUSION */}
      {subTab === 'neural' && (
        <section className="mac-panel p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#D8DAD0]">
            <div>
              <h2 className="font-serif text-xl font-medium text-[#162019] inline-flex items-center gap-2">
                <Brain className="w-4.5 h-4.5 text-[#1E4332]" aria-hidden="true" />
                <span>Supervised vision, deep neural &amp; multimodal runs</span>
              </h2>
              <p className="text-sm text-[#334138] mt-1">
                Compare BioCLIP, ViT/ConvNeXt vision fine-tunes, TCN/GRU temporal models, and multimodal fusion checkpoints under zero-leakage split governance.
              </p>
            </div>

            <SegmentedControl
              ariaLabel="Filter ML runs by architecture family"
              options={[
                { value: 'all', label: `All (${mlRuns.length})` },
                { value: 'vision', label: 'Vision / BioCLIP' },
                { value: 'timeseries', label: 'Time-Series' },
                { value: 'regression', label: 'Regression' },
                { value: 'multimodal', label: 'Multimodal' },
              ]}
              value={archFilter}
              onChange={setArchFilter}
            />
          </div>

          {/* Visual Release Readiness Gate Strip */}
          {latestRelease && (
            <div
              className={`p-4 rounded-[10px] border flex flex-wrap items-center justify-between gap-3 ${
                latestRelease.releaseBlocked
                  ? 'bg-[#FBE4DF] border-[#E4B4AB] text-[#8F241E]'
                  : 'bg-[#E3ECE0] border-[#BFD3BA] text-[#1E4332]'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                {latestRelease.releaseBlocked ? (
                  <ShieldAlert className="w-4.5 h-4.5 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-4.5 h-4.5 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <div className="text-sm">
                  <p className="font-semibold">
                    Latest release audit: <span className="font-mono">{latestRelease.releaseTag}</span> —{' '}
                    {latestRelease.releaseBlocked ? 'Blocked from Gold promotion' : 'Gold gate passed'}
                  </p>
                  <p className="text-xs mt-0.5 opacity-90 font-mono tabular-nums">
                    {latestRelease.eligibleCount} eligible · {latestRelease.blockedCount} blocked
                    {latestRelease.splitCountsJson
                      ? ` · train ${latestRelease.splitCountsJson.train} / val ${latestRelease.splitCountsJson.val} / test ${latestRelease.splitCountsJson.test}`
                      : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate('releases')}
                className="mac-button-secondary px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                Inspect Gold Release Gate
              </button>
            </div>
          )}

          {filteredRuns.length === 0 ? (
            <div className="py-10 px-6 rounded-[10px] bg-[#F4F3EE] border border-[#D8DAD0] text-center space-y-3">
              <Cpu className="w-7 h-7 text-[#4B5950] mx-auto" aria-hidden="true" />
              <p className="text-base font-semibold text-[#162019]">
                No registered runs match this architecture filter
              </p>
              <p className="text-sm text-[#334138] max-w-md mx-auto">
                Register BioCLIP, ConvNeXt, TCN/GRU, or multimodal runs in ML Registry to track validation metrics and grouped-split leakage checks.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {onOpenRegistry && (
                  <button
                    type="button"
                    onClick={onOpenRegistry}
                    className="mac-button-primary px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    Open ML Registry
                  </button>
                )}
                {onOpenReleases && (
                  <button
                    type="button"
                    onClick={onOpenReleases}
                    className="mac-button-secondary px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    View Gold Releases
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="divide-y divide-[#D8DAD0]">
              {filteredRuns.map((run) => {
                const family = classifyArchitecture(run.taskType, run.backbone);
                return (
                  <article key={run.id} className="py-4 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-mono text-[#4B5950]">
                          <span>{family.toUpperCase()}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>{run.backbone}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>{run.taskType}</span>
                        </p>
                        <h3 className="mt-1 text-base font-semibold text-[#162019]">
                          {run.runName}
                        </h3>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 text-xs font-semibold">
                        <span
                          className={`px-2.5 py-1 rounded-md border whitespace-nowrap ${
                            run.leakageAuditPassed
                              ? 'bg-[#E3ECE0] border-[#BFD3BA] text-[#1E4332]'
                              : 'bg-[#FBE4DF] border-[#E4B4AB] text-[#8F241E]'
                          }`}
                        >
                          {run.leakageAuditPassed ? 'Zero-leakage passed' : 'Leakage audit pending'}
                        </span>
                        <span className="font-mono text-[#4B5950]">{run.status}</span>
                      </div>
                    </div>

                    {run.modelCardJson && (
                      <DisclosureSection
                        title="Model card & evaluation provenance"
                        summary={new Date(run.createdAt).toLocaleDateString()}
                      >
                        <pre className="p-3 rounded-lg bg-[#F4F3EE] border border-[#D8DAD0] font-mono text-xs text-[#334138] overflow-x-auto">
                          {JSON.stringify(run.modelCardJson, null, 2)}
                        </pre>
                      </DisclosureSection>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
