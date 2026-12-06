import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react';
import { AnnotationTask } from '../types/annotation';
import { ALL_SPECIES_WITH_UNKNOWN, SPECIES_REGISTRY } from '../engine/careEngine';
import { DISEASE_LIBRARY } from '../engine/botanicalScience';
import { computeDatasetAnalytics } from '../store/datasetDb';

interface DatasetAnalyticsPanelProps {
  tasks: AnnotationTask[];
  onDrillDownConfusion: (predictedSpeciesId: string, actualSpeciesId: string) => void;
  onDrillDownDisease?: (diseaseId: string) => void;
}

export const DatasetAnalyticsPanel: React.FC<DatasetAnalyticsPanelProps> = ({
  tasks,
  onDrillDownConfusion,
  onDrillDownDisease,
}) => {
  const [gateThreshold, setGateThreshold] = useState(70);

  const analytics = useMemo(
    () => computeDatasetAnalytics(tasks, gateThreshold),
    [tasks, gateThreshold]
  );

  if (tasks.length === 0) {
    return (
      <section className="mac-panel p-10 text-center space-y-2">
        <h3 className="type-section-title">No dataset records to analyze yet</h3>
        <p className="type-body text-[#556258] max-w-md mx-auto">
          Upload plant photos, import Detection Lens scans, or load a synthetic multimodal fixture
          batch in Training &amp; Exports to inspect species balance, per-class F1, disease coverage,
          stone/carbon stratigraphy prevalence, and confusion matrices.
        </p>
      </section>
    );
  }

  const maxDiseaseCount = Math.max(
    1,
    ...Object.values(analytics.diseaseCounts)
  );

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip — Provenance Separated */}
      <section className="mac-panel grid grid-cols-2 lg:grid-cols-6 divide-y lg:divide-y-0 lg:divide-x divide-[#D8DAD0]">
        <div className="p-4 sm:p-5">
          <p className="type-meta font-semibold text-[#4B5950]">Dataset volume</p>
          <p className="mt-1 type-kpi text-[#162019]">
            {analytics.total.toLocaleString()}
          </p>
          <p className="mt-0.5 type-meta text-[#4B5950] tabular-nums">
            {analytics.independentPlantInstanceCount} plants · {analytics.withPhotosCount} photos
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="type-meta font-semibold text-[#4B5950]">Human-verified</p>
          <p className="mt-1 type-kpi text-[#1E4332]">
            {analytics.humanVerifiedCount.toLocaleString()}
          </p>
          <p className="mt-0.5 type-meta text-[#4B5950] tabular-nums">
            {analytics.pendingProposalCount} proposals · {analytics.syntheticCount.toLocaleString()} synthetic
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="type-meta font-semibold text-[#4B5950]">Gold release-eligible</p>
          <p
            className={`mt-1 type-kpi ${
              analytics.peteyPlantReleaseEligibleCount > 0 ? 'text-[#1E4332]' : 'text-[#8F241E]'
            }`}
          >
            {analytics.peteyPlantReleaseEligibleCount.toLocaleString()}
          </p>
          <p className="mt-0.5 type-meta text-[#4B5950]">
            PeteyPlant <span className="type-data text-[13px]">manifest.py</span>
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="type-meta font-semibold text-[#4B5950]">Species agreement</p>
          <p className="mt-1 type-kpi text-[#162019]">
            {analytics.agreementPct === null ? '—' : `${analytics.agreementPct}%`}
          </p>
          <p className="mt-0.5 type-meta text-[#4B5950] tabular-nums">
            {analytics.comparable > 0
              ? `${analytics.agreements.toLocaleString()} / ${analytics.comparable.toLocaleString()}`
              : 'Needs labeled + pred'}
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="type-meta font-semibold text-[#4B5950]">Drained uniform mix</p>
          <p className="mt-1 type-kpi text-[#1E4332]">
            {Math.round((analytics.withDrainedUniformMixCount / analytics.total) * 100)}%
          </p>
          <p className="mt-0.5 type-meta text-[#4B5950] tabular-nums">
            {analytics.totalBoxes.toLocaleString()} ROI boxes
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="type-meta font-semibold text-[#4B5950]">Split leakage</p>
          <p
            className={`mt-1 type-kpi ${
              analytics.leakageSamples.length > 0 ? 'text-[#8F241E]' : 'text-[#1E4332]'
            }`}
          >
            {analytics.leakageSamples.length}
          </p>
          <p className="mt-0.5 type-meta text-[#4B5950]">
            {analytics.leakageSamples.length === 0
              ? 'Zero cross-split IDs'
              : 'Duplicate instance IDs'}
          </p>
        </div>
      </section>

      {/* Proportional Provenance & Gold Readiness Funnel */}
      <section className="mac-panel p-6 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-[#D8DAD0]">
          <div>
            <h3 className="type-section-title">
              Bronze → Silver → Gold Provenance &amp; Readiness Funnel
            </h3>
            <p className="type-body text-[#4B5950] mt-1">
              Tracks how raw intake progresses to human-verified indoor records while hard-quarantining synthetic fixtures from Gold releases.
            </p>
          </div>
          <span className="type-label text-[#1E4332]">
            <span className="type-data">
              {Math.round((analytics.peteyPlantReleaseEligibleCount / Math.max(1, analytics.total)) * 100)}%
            </span>{' '}
            Gold-eligible
          </span>
        </div>

        <div className="space-y-3">
          {[
            {
              label: '1. Total Bronze intake (all tasks)',
              count: analytics.total,
              color: '#5C7C68',
              note: `${analytics.withPhotosCount.toLocaleString()} with original photos`,
            },
            {
              label: '2. Real biological observations (non-synthetic)',
              count: Math.max(0, analytics.total - analytics.syntheticCount),
              color: '#3A634C',
              note: `${analytics.syntheticCount.toLocaleString()} synthetic quarantined`,
            },
            {
              label: '3. Human-verified Silver labels',
              count: analytics.humanVerifiedCount,
              color: '#1E4332',
              note: `${analytics.pendingProposalCount.toLocaleString()} agent proposals pending`,
            },
            {
              label: '4. PeteyPlant Gold manifest-eligible',
              count: analytics.peteyPlantReleaseEligibleCount,
              color: analytics.peteyPlantReleaseEligibleCount > 0 ? '#165336' : '#8F241E',
              note: 'Rights approved + zero leakage + indoor domain',
            },
          ].map((stage) => {
            const pct = Math.max(
              stage.count > 0 ? 2 : 0,
              Math.round((stage.count / Math.max(1, analytics.total)) * 100)
            );
            return (
              <div key={stage.label} className="space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="type-label text-[#162019]">{stage.label}</span>
                  <span className="type-meta text-[#4B5950] tabular-nums">
                    <strong className="type-data text-[#162019]">
                      {stage.count.toLocaleString()}
                    </strong>{' '}
                    · {stage.note}
                  </span>
                </div>
                <div className="h-3 rounded-[4px] bg-[#E8EBE2] overflow-hidden">
                  <div
                    style={{ width: `${pct}%`, backgroundColor: stage.color }}
                    className="h-full transition-all"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Class Balance + Disease Pathology Training Distribution */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="mac-panel p-6 xl:col-span-7 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3.5 border-b border-[#DBDCD3]">
            <div>
              <h3 className="type-section-title">
                Species class balance &amp; split breakdown
              </h3>
              <p className="type-body text-[#556258] mt-1">
                Ground-truth distribution across Train, Validation, and Test splits.
              </p>
            </div>
            {analytics.imbalanceRatio !== null && (
              <div
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border type-meta font-semibold ${
                  analytics.imbalanceRatio >= 2.2
                    ? 'bg-[#F5E9CE] border-[#E2CCA0] text-[#6B4A14]'
                    : 'bg-[#E3ECE0] border-[#C6D7C2] text-[#224434]'
                }`}
              >
                {analytics.imbalanceRatio >= 2.2 ? (
                  <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                )}
                <span>
                  Max/Min ratio:{' '}
                  <span className="type-data">{analytics.imbalanceRatio}x</span>
                </span>
              </div>
            )}
          </div>

          <div className="space-y-3">
            {ALL_SPECIES_WITH_UNKNOWN.map((sp) => {
              const stat = analytics.classDistribution[sp.id] ?? {
                total: 0,
                train: 0,
                val: 0,
                test: 0,
                unassigned: 0,
              };
              const widthPct =
                analytics.maxClassCount > 0 ? (stat.total / analytics.maxClassCount) * 100 : 0;
              const sharePct =
                analytics.totalWithGroundTruth > 0
                  ? Math.round((stat.total / analytics.totalWithGroundTruth) * 1000) / 10
                  : 0;

              return (
                <div
                  key={sp.id}
                  className="grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-4 items-center"
                >
                  <div className="md:col-span-4 flex items-baseline justify-between md:block">
                    <span className="type-label text-[#162019]">{sp.commonName}</span>
                    <span className="md:block type-data text-[13px] text-[#4B5950]">
                      {stat.total.toLocaleString()} ({sharePct}%)
                    </span>
                  </div>

                  <div className="md:col-span-5">
                    <div className="h-3 rounded-[4px] bg-[#E8EBE2] overflow-hidden flex">
                      {stat.total > 0 && (
                        <>
                          <div
                            style={{ width: `${(stat.train / analytics.maxClassCount) * 100}%` }}
                            className="bg-[#1E4332] h-full"
                            title={`Train: ${stat.train}`}
                          />
                          <div
                            style={{ width: `${(stat.val / analytics.maxClassCount) * 100}%` }}
                            className="bg-[#5C7C68] h-full"
                            title={`Val: ${stat.val}`}
                          />
                          <div
                            style={{ width: `${(stat.test / analytics.maxClassCount) * 100}%` }}
                            className="bg-[#9CB19E] h-full"
                            title={`Test: ${stat.test}`}
                          />
                          <div
                            style={{
                              width: `${Math.max(
                                0,
                                widthPct -
                                  ((stat.train + stat.val + stat.test) / analytics.maxClassCount) *
                                    100
                              )}%`,
                            }}
                            className="bg-[#C8CEC2] h-full"
                            title={`Unassigned: ${stat.unassigned}`}
                          />
                        </>
                      )}
                    </div>
                  </div>

                  <div className="md:col-span-3 type-data text-[13px] text-[#4B5950] md:text-right">
                    T:{stat.train} · V:{stat.val} · Te:{stat.test}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-[#E4E5DC] flex flex-wrap items-center gap-4 type-meta text-[#4B5950]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[2px] bg-[#224434]" /> Train
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[2px] bg-[#5C7C68]" /> Val
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[2px] bg-[#9CB19E]" /> Test
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[2px] bg-[#C8CEC2]" /> Unassigned
            </span>
          </div>
        </section>

        {/* Disease Pathology Training Coverage */}
        <section className="mac-panel p-6 xl:col-span-5 space-y-4">
          <div className="pb-3.5 border-b border-[#DBDCD3]">
            <h3 className="type-section-title">
              Disease detection class distribution
            </h3>
            <p className="type-body text-[#556258] mt-1">
              Click any pathology bar to filter those samples directly in Annotation Studio.
            </p>
          </div>

          <div className="space-y-3">
            {[
              { id: 'healthy', name: 'Healthy (No Pathology)' },
              ...DISEASE_LIBRARY.map((d) => ({ id: d.id, name: d.name })),
            ].map((item) => {
              const count = analytics.diseaseCounts[item.id] ?? 0;
              const pct = Math.round((count / maxDiseaseCount) * 100);
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!onDrillDownDisease || count === 0}
                  onClick={() => onDrillDownDisease?.(item.id)}
                  className="w-full text-left space-y-1 group disabled:cursor-default cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="type-label font-medium text-[#1B261E] group-hover:underline truncate">
                      {item.name}
                    </span>
                    <span className="type-data text-[13px] text-[#4B5950] shrink-0">
                      {count.toLocaleString()}
                    </span>
                  </div>
                  <div className="h-2 rounded-[3px] bg-[#E8EBE2] overflow-hidden">
                    <div
                      style={{ width: `${pct}%` }}
                      className={`h-full ${
                        item.id === 'healthy' ? 'bg-[#224434]' : 'bg-[#8A2B24]'
                      }`}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Per-Class Precision / Recall / F1 Table */}
      {analytics.comparable > 0 && (
        <section className="mac-panel p-6 space-y-4">
          <div className="pb-3 border-b border-[#DBDCD3]">
            <h3 className="type-section-title">
              Per-species Precision, Recall &amp; F1 score
            </h3>
            <p className="type-body text-[#556258] mt-1">
              Computed directly from annotated human ground-truth vs. model pre-annotations (no synthetic averages).
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-[#DBDCD3] text-[#556258]">
                  <th className="py-2.5 pr-3 text-left type-meta font-semibold">Species</th>
                  <th className="py-2.5 px-3 text-right type-meta font-semibold">Support</th>
                  <th className="py-2.5 px-3 text-right type-meta font-semibold">Precision</th>
                  <th className="py-2.5 px-3 text-right type-meta font-semibold">Recall</th>
                  <th className="py-2.5 pl-3 text-right type-meta font-semibold">F1 Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECECE5]">
                {analytics.perClassMetrics.map((row) => (
                  <tr key={row.speciesId}>
                    <td className="py-2.5 pr-3 type-label text-[#1B261E]">
                      {row.commonName}
                    </td>
                    <td className="py-2.5 px-3 text-right type-data text-[#556258]">
                      {row.support.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right type-data text-[#1B261E]">
                      {row.precisionPct === null ? '—' : `${row.precisionPct}%`}
                    </td>
                    <td className="py-2.5 px-3 text-right type-data text-[#1B261E]">
                      {row.recallPct === null ? '—' : `${row.recallPct}%`}
                    </td>
                    <td
                      className={`py-2.5 pl-3 text-right type-data font-semibold ${
                        row.f1Pct !== null && row.f1Pct < 80
                          ? 'text-[#8A2B24]'
                          : 'text-[#224434]'
                      }`}
                    >
                      {row.f1Pct === null ? '—' : `${row.f1Pct}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Interactive Confusion Matrix + Confidence Calibration Gate */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Clickable Confusion Matrix */}
        <section className="mac-panel p-6 xl:col-span-8 space-y-4">
          <div className="pb-3 border-b border-[#DBDCD3]">
            <h3 className="type-section-title">
              Model vs. human confusion matrix
            </h3>
            <p className="type-body text-[#556258] mt-1">
              Rows are human ground-truth labels; columns are model pre-annotations. Click any
              off-diagonal error cell to open those exact misclassified tasks in Annotation Studio.
            </p>
          </div>

          {analytics.comparable === 0 ? (
            <p className="type-body text-[#556258] py-4">
              No samples have both a model pre-annotation and a human ground-truth label yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-[#DBDCD3] text-[#556258]">
                    <th className="py-2.5 pr-2 text-left type-meta font-semibold">Actual \ Pred</th>
                    {SPECIES_REGISTRY.map((s) => (
                      <th
                        key={s.id}
                        className="py-2.5 px-1.5 text-center type-meta font-semibold"
                        title={s.commonName}
                      >
                        {s.commonName.split(' ')[0].slice(0, 6)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECECE5]">
                  {SPECIES_REGISTRY.map((actual) => {
                    const row = analytics.confusion[actual.id];
                    return (
                      <tr key={actual.id}>
                        <td className="py-2 pr-2 type-label text-[#1B261E] whitespace-nowrap">
                          {actual.commonName}
                        </td>
                        {SPECIES_REGISTRY.map((pred) => {
                          const count = row?.[pred.id] ?? 0;
                          const isDiag = actual.id === pred.id;
                          const isError = !isDiag && count > 0;
                          return (
                            <td key={pred.id} className="p-1 text-center">
                              {isError ? (
                                <button
                                  type="button"
                                  onClick={() => onDrillDownConfusion(pred.id, actual.id)}
                                  title={`Inspect ${count} samples where model predicted ${pred.commonName} instead of ${actual.commonName}`}
                                  className="w-full min-w-[38px] py-1.5 rounded-[5px] bg-[#F7DFDA] border border-[#E5B9B0] text-[#8A2B24] type-data font-semibold hover:bg-[#F1CFC7] cursor-pointer"
                                >
                                  {count}
                                </button>
                              ) : (
                                <span
                                  className={`inline-block w-full min-w-[38px] py-1.5 rounded-[5px] type-data ${
                                    isDiag && count > 0
                                      ? 'bg-[#E3ECE0] text-[#224434] font-semibold'
                                      : 'text-[#B2B8AB]'
                                  }`}
                                >
                                  {count}
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Confidence Calibration & Gate Simulator */}
        <section className="mac-panel p-6 xl:col-span-4 space-y-4">
          <div className="pb-3 border-b border-[#DBDCD3]">
            <h3 className="type-section-title">
              Confidence calibration
            </h3>
            <p className="type-body text-[#556258] mt-1">
              Tune Petey’s confirmation gate threshold against observed label accuracy.
            </p>
          </div>

          <div className="space-y-2.5">
            {analytics.buckets.map((bk) => {
              const acc = bk.total > 0 ? Math.round((bk.correct / bk.total) * 100) : null;
              return (
                <div key={bk.label} className="space-y-1">
                  <div className="flex items-center justify-between type-meta tabular-nums">
                    <span className="type-data text-[13px] text-[#3F4E43] font-medium">
                      {bk.label}
                    </span>
                    <span className="text-[#1B261E] font-semibold">
                      <span className="type-data text-[13px]">
                        {acc === null ? '—' : `${acc}%`}
                      </span>{' '}
                      {acc !== null ? 'accurate ' : ''}
                      <span className="type-data text-[13px]">({bk.total})</span>
                    </span>
                  </div>
                  <div className="h-2 rounded-[3px] bg-[#E8EBE2] overflow-hidden">
                    <div
                      style={{ width: `${acc ?? 0}%` }}
                      className={`h-full ${
                        acc !== null && acc < 70 ? 'bg-[#B04B3E]' : 'bg-[#224434]'
                      }`}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-4 border-t border-[#DBDCD3] space-y-2.5">
            <div className="flex items-center justify-between">
              <label htmlFor="gate-slider" className="type-label text-[#1B261E]">
                Simulated confirmation gate
              </label>
              <span className="type-data font-semibold text-[#224434]">
                &gt;= {gateThreshold}%
              </span>
            </div>
            <input
              id="gate-slider"
              type="range"
              min={50}
              max={95}
              step={1}
              value={gateThreshold}
              onChange={(e) => setGateThreshold(Number(e.target.value))}
              className="w-full accent-[#224434] cursor-pointer"
            />
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div className="p-3 rounded-[9px] bg-[#F4F3EE] border border-[#DBDCD3]">
                <p className="type-meta text-[#556258]">Auto-pass coverage</p>
                <p className="mt-1 type-kpi text-[20px] text-[#1B261E]">
                  {analytics.gateStats.coveragePct === null
                    ? '—'
                    : `${analytics.gateStats.coveragePct}%`}
                </p>
              </div>
              <div className="p-3 rounded-[9px] bg-[#F4F3EE] border border-[#DBDCD3]">
                <p className="type-meta text-[#556258]">Gate precision</p>
                <p className="mt-1 type-kpi text-[20px] text-[#224434]">
                  {analytics.gateStats.precisionPct === null
                    ? '—'
                    : `${analytics.gateStats.precisionPct}%`}
                </p>
              </div>
            </div>
            {analytics.gateStats.acceptedErrors > 0 && (
              <p className="type-meta font-medium text-[#78490B] flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  <span className="type-data text-[13px]">{analytics.gateStats.acceptedErrors}</span>{' '}
                  misclassified sample
                  {analytics.gateStats.acceptedErrors === 1 ? '' : 's'} would still pass at{' '}
                  <span className="type-data text-[13px]">{gateThreshold}%</span>.
                </span>
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
