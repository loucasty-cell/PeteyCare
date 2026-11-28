import React, { useMemo, useState } from 'react';
import { Download, GitCompareArrows, Plus } from 'lucide-react';
import { useLab } from '../store/LabContext';
import { compareRuleVersions, getSpeciesById } from '../engine/careEngine';
import {
  CleaningDisposition,
  CleaningIssue,
  EvidenceKind,
} from '../types/lab';
import {
  PageHeader,
  SegmentedControl,
  UrgencyTag,
} from '../components/UiPrimitives';

export const ModelLabView: React.FC = () => {
  const {
    activePlant,
    trials,
    evaluations,
    addEvaluation,
    cleaningRecords,
    addCleaningRecord,
    updateCleaningDisposition,
    exportModelRecordsJson,
    compareTargetTrialId,
    setCompareTargetTrialId,
  } = useLab();

  // Rule Comparison Snapshot Selection (Active plant OR any frozen saved trial)
  const selectedTrial = useMemo(
    () => trials.find((t) => t.id === compareTargetTrialId) ?? null,
    [trials, compareTargetTrialId]
  );

  const comparedInput = selectedTrial ? selectedTrial.inputSnapshot : activePlant.input;
  const comparedLabel = selectedTrial
    ? `Frozen trial · ${selectedTrial.plantNameSnapshot} (${selectedTrial.dateLabel})`
    : `Current inputs · ${activePlant.name}`;
  const comparedSpecies = getSpeciesById(comparedInput.speciesId);

  const comparison = useMemo(
    () => compareRuleVersions(comparedInput, 'Local simulation'),
    [comparedInput]
  );

  // ML Evaluation Form State
  const [kind, setKind] = useState<EvidenceKind>('measured');
  const [modelRole, setModelRole] = useState<'baseline' | 'fine-tuned' | 'other'>('baseline');
  const [modelVersion, setModelVersion] = useState('');
  const [checkpointVersion, setCheckpointVersion] = useState('');
  const [datasetVersion, setDatasetVersion] = useState('');
  const [splitName, setSplitName] = useState('val');
  const [classCoverage, setClassCoverage] = useState('');
  const [decisionThreshold, setDecisionThreshold] = useState('70%');
  const [sampleSize, setSampleSize] = useState('');
  const [metric, setMetric] = useState('Top-1 accuracy');
  const [measuredResult, setMeasuredResult] = useState('');
  const [failureExample, setFailureExample] = useState('');
  const [notes, setNotes] = useState('');

  // Cleaning Queue Form State
  const [cleanSample, setCleanSample] = useState('');
  const [cleanIssue, setCleanIssue] = useState<CleaningIssue>('Duplicate');
  const [cleanNote, setCleanNote] = useState('');
  const [evalSavedMsg, setEvalSavedMsg] = useState<string | null>(null);
  const [cleanSavedMsg, setCleanSavedMsg] = useState<string | null>(null);

  const handleSaveEval = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modelVersion.trim() || !datasetVersion.trim() || !notes.trim()) return;
    addEvaluation({
      kind,
      modelRole,
      modelVersion: modelVersion.trim(),
      checkpointVersion: checkpointVersion.trim(),
      datasetVersion: datasetVersion.trim(),
      splitName: splitName.trim() || 'unspecified',
      classCoverage: classCoverage.trim(),
      decisionThreshold: decisionThreshold.trim(),
      sampleSize: sampleSize.trim(),
      metric: metric.trim(),
      measuredResult: measuredResult.trim(),
      failureExample: failureExample.trim(),
      linkedDetectionId: null,
      notes: notes.trim(),
    });
    setEvalSavedMsg(`Saved ${kind} record for ${modelVersion.trim()}.`);
    setModelVersion('');
    setCheckpointVersion('');
    setMeasuredResult('');
    setFailureExample('');
    setNotes('');
  };

  const handleAddClean = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cleanSample.trim()) return;
    addCleaningRecord(cleanSample, cleanIssue, cleanNote);
    setCleanSavedMsg(`Added ${cleanSample.trim()} to cleaning queue.`);
    setCleanSample('');
    setCleanNote('');
  };

  // Comparable Baseline vs Fine-tuned measured evaluation pairs (only shown when backed by real entered data)
  const measuredBaseline = evaluations.filter(
    (e) =>
      e.kind === 'measured' &&
      e.modelRole === 'baseline' &&
      e.measuredResult !== '' &&
      e.sampleSize !== ''
  );
  const measuredFineTuned = evaluations.filter(
    (e) =>
      e.kind === 'measured' &&
      e.modelRole === 'fine-tuned' &&
      e.measuredResult !== '' &&
      e.sampleSize !== ''
  );
  const hasComparableModelPair =
    measuredBaseline.length > 0 && measuredFineTuned.length > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="Experiment tracking"
        title="Model Lab"
        description="Compare deterministic watering rule versions on identical frozen inputs, and track species-classification ML evidence and data cleaning separately."
        action={
          <button
            type="button"
            onClick={exportModelRecordsJson}
            className="mac-button-secondary inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-semibold whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#224434]" aria-hidden="true" />
            <span>Export ML records</span>
          </button>
        }
      />

      {/* SECTION 1: WATERING RULE COMPARISON */}
      <section className="mac-panel overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-[#DBDCD3] bg-[#F4F3EE] flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#556258]">
              Watering rules · Deterministic simulator comparison
            </p>
            <h2 className="mt-0.5 font-serif text-2xl font-medium text-[#1B261E]">
              Rule version comparison (Baseline vs. Candidate)
            </h2>
            <p className="text-xs text-[#556258] mt-1">
              Both versions run on the identical input snapshot below. Source: Local deterministic simulation.
            </p>
          </div>

          <div className="min-w-[260px]">
            <label
              htmlFor="compare-snapshot-select"
              className="block text-xs font-semibold text-[#3F4E43] mb-1"
            >
              Input snapshot
            </label>
            <select
              id="compare-snapshot-select"
              value={selectedTrial ? selectedTrial.id : 'current'}
              onChange={(e) => setCompareTargetTrialId(e.target.value)}
              className="mac-input w-full px-3 py-2 text-sm"
            >
              <option value="current">
                Current active plant ({activePlant.name} — {getSpeciesById(activePlant.speciesId).commonName})
              </option>
              {trials.map((t) => (
                <option key={t.id} value={t.id}>
                  Frozen trial: {t.plantNameSnapshot} · {t.speciesNameSnapshot} ({t.dateLabel})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Frozen input recap strip */}
        <div className="px-6 py-3.5 border-b border-[#DBDCD3] bg-[#FCFBF8] text-xs text-[#3F4E43] flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums">
          <span className="font-sans font-semibold text-[#1B261E]">{comparedLabel}</span>
          <span>Species: {comparedSpecies.commonName} ({comparedSpecies.id})</span>
          <span>Moisture: {comparedInput.moisture === '' ? 'Unknown' : `${comparedInput.moisture}%`}</span>
          <span>Mix: {comparedInput.mix || 'Unknown'}</span>
          <span>Pot: {comparedInput.pot === '' ? 'Unknown' : `${comparedInput.pot} L`}</span>
          <span>Age: {comparedInput.age === '' ? 'Unknown' : `${comparedInput.age} h`}</span>
          <span>Soil feel: {comparedInput.soil || 'Unknown'}</span>
          <span>Symptom: {comparedInput.symptom || 'Unknown'}</span>
        </div>

        {/* Side-by-side comparison table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#DBDCD3] text-xs font-semibold text-[#556258] bg-[#FCFBF8]">
                <th className="py-3 pl-6 pr-3">Rule version</th>
                <th className="py-3 px-3">Dry threshold</th>
                <th className="py-3 px-3">Status & urgency</th>
                <th className="py-3 px-3">Timing & action</th>
                <th className="py-3 px-3">Trial amount (mL)</th>
                <th className="py-3 pl-3 pr-6">Reasoning trace</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECECE5] text-sm">
              {[comparison.baseline, comparison.candidate].map((res) => (
                <tr key={res.ruleVersion} className="align-top">
                  <td className="py-4 pl-6 pr-3 whitespace-nowrap">
                    <p className="font-semibold text-[#1B261E]">{res.ruleVersion}</p>
                    <p className="font-mono text-[11px] text-[#556258] mt-0.5">
                      {res.ruleVersion === 'Baseline' ? 'v1 · 55 mL/L' : 'v2 · 65 mL/L + mix'}
                    </p>
                  </td>
                  <td className="py-4 px-3 font-mono text-sm font-semibold text-[#1B261E] tabular-nums whitespace-nowrap">
                    {res.threshold}%
                  </td>
                  <td className="py-4 px-3">
                    <p className="font-semibold text-[#1B261E]">{res.status}</p>
                    <div className="mt-1">
                      <UrgencyTag level={res.level} compact />
                    </div>
                  </td>
                  <td className="py-4 px-3 max-w-xs">
                    <p className="text-xs font-semibold text-[#1B261E]">{res.action}</p>
                    <p className="text-xs text-[#556258] mt-0.5">{res.timingLabel}</p>
                  </td>
                  <td className="py-4 px-3 font-mono text-sm font-semibold text-[#224434] tabular-nums whitespace-nowrap">
                    {res.ml === null ? 'Hold watering' : `${res.ml} mL`}
                  </td>
                  <td className="py-4 pl-3 pr-6 text-xs text-[#3F4E43] max-w-xs">
                    {res.trace.join(' -> ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Rule divergence explanation */}
        <div className="px-6 py-4 bg-[#F4F3EE] border-t border-[#DBDCD3] text-xs">
          <div className="flex items-center gap-2 font-semibold text-[#1B261E]">
            <GitCompareArrows className="w-4 h-4 text-[#224434]" aria-hidden="true" />
            <span>
              {comparison.hasDifferences
                ? 'Observed divergence between Baseline and Candidate'
                : 'No divergence on this input'}
            </span>
          </div>
          {comparison.hasDifferences ? (
            <ul className="mt-2 space-y-1 text-[#3F4E43] list-disc pl-5 leading-relaxed">
              {comparison.divergences.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1.5 text-[#556258] leading-relaxed">
              Both versions produced identical thresholds, statuses, actions, and water amounts for this snapshot. Try testing an <span className="font-mono">airy</span> or <span className="font-mono">dense</span> soil mix, or a moisture reading that triggers watering, to inspect divergence.
            </p>
          )}
        </div>
      </section>

      {/* SECTION 2: ML SPECIES CLASSIFICATION EVIDENCE (SEPARATE FROM WATERING RULES) */}
      <div className="pt-2">
        <div className="mb-4">
          <p className="text-xs font-semibold text-[#556258]">
            Species classification · Kept separate from watering rules
          </p>
          <h2 className="font-serif text-2xl font-medium text-[#1B261E] mt-0.5">
            ML evaluation evidence & data cleaning
          </h2>
        </div>

        {/* Baseline vs Fine-tuned comparison banner (strictly evidence-backed) */}
        <section className="mac-panel p-5 mb-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#DBDCD3]">
            <h3 className="text-sm font-semibold text-[#1B261E]">
              Baseline vs. fine-tuned model comparison
            </h3>
            <span className="text-xs text-[#556258]">
              Metrics display only when backed by recorded measured evaluations
            </span>
          </div>

          {!hasComparableModelPair ? (
            <p className="mt-3 text-xs text-[#556258] leading-relaxed">
              No comparable measured evaluation pair recorded yet. Log at least one{' '}
              <strong>Measured evaluation</strong> for a <strong>Baseline</strong> model and one
              for a <strong>Fine-tuned</strong> model (with sample size and split) below to compare
              them side by side.
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                { label: 'Latest baseline measured evaluation', item: measuredBaseline[0] },
                { label: 'Latest fine-tuned measured evaluation', item: measuredFineTuned[0] },
              ].map(({ label, item }) => (
                <div
                  key={item.id}
                  className="p-4 rounded-[10px] bg-[#F4F3EE] border border-[#DBDCD3] space-y-1.5"
                >
                  <p className="text-xs font-semibold text-[#556258]">{label}</p>
                  <p className="font-mono text-sm font-semibold text-[#1B261E]">
                    {item.modelVersion}
                    {item.checkpointVersion ? ` (${item.checkpointVersion})` : ''}
                  </p>
                  <p className="font-serif text-2xl font-medium text-[#224434] tabular-nums">
                    {item.metric}: {item.measuredResult}
                  </p>
                  <p className="text-xs text-[#3F4E43] font-mono tabular-nums">
                    Dataset {item.datasetVersion} · Split {item.splitName} · n={item.sampleSize}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* ML Evaluations Form + Log */}
          <section className="mac-panel p-6 lg:col-span-7 space-y-5">
            <form onSubmit={handleSaveEval} className="space-y-4">
              <div className="pb-3 border-b border-[#DBDCD3]">
                <h3 className="text-base font-semibold text-[#1B261E]">
                  Record ML evaluation or annotation
                </h3>
                <p className="text-xs text-[#556258] mt-0.5">
                  Distinguish manual notes, annotated Lens examples, and measured split evaluations.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <SegmentedControl
                  ariaLabel="Evidence kind"
                  options={[
                    { value: 'measured', label: 'Measured evaluation' },
                    { value: 'annotated', label: 'Annotated example' },
                    { value: 'manual', label: 'Manual note' },
                  ]}
                  value={kind}
                  onChange={setKind}
                />

                <SegmentedControl
                  ariaLabel="Model role"
                  options={[
                    { value: 'baseline', label: 'Baseline' },
                    { value: 'fine-tuned', label: 'Fine-tuned' },
                    { value: 'other', label: 'Other' },
                  ]}
                  value={modelRole}
                  onChange={setModelRole}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ml-model" className="block text-xs font-semibold text-[#3F4E43] mb-1">
                    Model version
                  </label>
                  <input
                    id="ml-model"
                    required
                    maxLength={100}
                    placeholder="e.g. mobilenetv3-plant-v1"
                    value={modelVersion}
                    onChange={(e) => setModelVersion(e.target.value)}
                    className="mac-input w-full px-3 py-1.5 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="ml-ckpt" className="block text-xs font-semibold text-[#3F4E43] mb-1">
                    Checkpoint version
                  </label>
                  <input
                    id="ml-ckpt"
                    maxLength={100}
                    placeholder="e.g. epoch-18-ema"
                    value={checkpointVersion}
                    onChange={(e) => setCheckpointVersion(e.target.value)}
                    className="mac-input w-full px-3 py-1.5 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="ml-dataset" className="block text-xs font-semibold text-[#3F4E43] mb-1">
                    Dataset version
                  </label>
                  <input
                    id="ml-dataset"
                    required
                    maxLength={100}
                    placeholder="e.g. petey-indoor-v2.1"
                    value={datasetVersion}
                    onChange={(e) => setDatasetVersion(e.target.value)}
                    className="mac-input w-full px-3 py-1.5 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="ml-split" className="block text-xs font-semibold text-[#3F4E43] mb-1">
                    Split & sample size
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      id="ml-split"
                      maxLength={40}
                      placeholder="val / test"
                      value={splitName}
                      onChange={(e) => setSplitName(e.target.value)}
                      className="mac-input w-full px-2.5 py-1.5 text-sm font-mono"
                    />
                    <input
                      aria-label="Sample size"
                      type="number"
                      min={1}
                      placeholder="n samples"
                      value={sampleSize}
                      onChange={(e) => setSampleSize(e.target.value)}
                      className="mac-input w-full px-2.5 py-1.5 text-sm font-mono tabular-nums"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="ml-coverage" className="block text-xs font-semibold text-[#3F4E43] mb-1">
                    Class coverage
                  </label>
                  <input
                    id="ml-coverage"
                    maxLength={120}
                    placeholder="e.g. 8/8 canonical species"
                    value={classCoverage}
                    onChange={(e) => setClassCoverage(e.target.value)}
                    className="mac-input w-full px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="ml-threshold" className="block text-xs font-semibold text-[#3F4E43] mb-1">
                    Confidence threshold
                  </label>
                  <input
                    id="ml-threshold"
                    maxLength={60}
                    placeholder="e.g. 70% confirmation gate"
                    value={decisionThreshold}
                    onChange={(e) => setDecisionThreshold(e.target.value)}
                    className="mac-input w-full px-3 py-1.5 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="ml-metric" className="block text-xs font-semibold text-[#3F4E43] mb-1">
                    Metric
                  </label>
                  <input
                    id="ml-metric"
                    maxLength={80}
                    value={metric}
                    onChange={(e) => setMetric(e.target.value)}
                    className="mac-input w-full px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="ml-result" className="block text-xs font-semibold text-[#3F4E43] mb-1">
                    Measured result (leave blank if unmeasured)
                  </label>
                  <input
                    id="ml-result"
                    maxLength={80}
                    placeholder="e.g. 88.4%"
                    value={measuredResult}
                    onChange={(e) => setMeasuredResult(e.target.value)}
                    className="mac-input w-full px-3 py-1.5 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="ml-failure" className="block text-xs font-semibold text-[#3F4E43] mb-1">
                  Failure example (optional)
                </label>
                <input
                  id="ml-failure"
                  maxLength={180}
                  placeholder="e.g. Low-light Golden Pothos misclassified as Monstera"
                  value={failureExample}
                  onChange={(e) => setFailureExample(e.target.value)}
                  className="mac-input w-full px-3 py-1.5 text-sm"
                />
              </div>

              <div>
                <label htmlFor="ml-notes" className="block text-xs font-semibold text-[#3F4E43] mb-1">
                  Evaluation notes
                </label>
                <textarea
                  id="ml-notes"
                  required
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Summarize augmentation, class balance, or observed failure modes..."
                  className="mac-input w-full px-3 py-2 text-sm"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  className="mac-button-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Save ML record</span>
                </button>
                {evalSavedMsg && (
                  <span role="status" className="text-xs font-medium text-[#224434]">
                    {evalSavedMsg}
                  </span>
                )}
              </div>
            </form>

            {/* Recorded ML Evidence List */}
            <div className="pt-4 border-t border-[#DBDCD3]">
              <p className="text-xs font-semibold text-[#556258] mb-2">
                Recorded evidence ({evaluations.length})
              </p>
              {evaluations.length === 0 ? (
                <p className="text-xs text-[#556258] py-3">
                  No ML evaluations recorded yet. You can also link reviewed scans directly from Detection Lens.
                </p>
              ) : (
                <div className="divide-y divide-[#ECECE5]">
                  {evaluations.map((ev) => (
                    <article key={ev.id} className="py-3.5 space-y-1 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold text-[#1B261E]">
                          <span className="font-mono">{ev.modelVersion}</span>
                          {ev.checkpointVersion && (
                            <span className="font-mono text-[#556258]"> · {ev.checkpointVersion}</span>
                          )}
                          {ev.measuredResult && (
                            <span className="text-[#224434]">
                              {' · '}
                              {ev.metric}: <span className="font-mono">{ev.measuredResult}</span>
                            </span>
                          )}
                        </p>
                        <span className="font-mono text-[11px] text-[#556258]">
                          {ev.kind === 'measured'
                            ? 'Measured evaluation'
                            : ev.kind === 'annotated'
                              ? 'Annotated example'
                              : 'Manual entry'}
                          {ev.modelRole !== 'other' ? ` · ${ev.modelRole}` : ''}
                        </span>
                      </div>
                      <p className="text-[#556258] font-mono tabular-nums">
                        Dataset {ev.datasetVersion} · Split {ev.splitName}
                        {ev.sampleSize ? ` · n=${ev.sampleSize}` : ''}
                        {ev.classCoverage ? ` · ${ev.classCoverage}` : ''}
                        {ev.decisionThreshold ? ` · Gate ${ev.decisionThreshold}` : ''}
                      </p>
                      <p className="text-[#3F4E43] leading-relaxed">{ev.notes}</p>
                      {ev.failureExample && (
                        <p className="text-[#8A2B24]">Failure case: {ev.failureExample}</p>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Data Cleaning Queue */}
          <section className="mac-panel p-6 lg:col-span-5 space-y-5">
            <form onSubmit={handleAddClean} className="space-y-3.5">
              <div className="pb-3 border-b border-[#DBDCD3]">
                <h3 className="text-base font-semibold text-[#1B261E]">
                  Data cleaning queue
                </h3>
                <p className="text-xs text-[#556258] mt-0.5">
                  Track duplicates, label mismatches, leakage risks, and cleaning dispositions.
                </p>
              </div>

              <div>
                <label htmlFor="clean-sample" className="block text-xs font-semibold text-[#3F4E43] mb-1">
                  Sample ID
                </label>
                <input
                  id="clean-sample"
                  required
                  maxLength={100}
                  placeholder="e.g. img-pothos-112"
                  value={cleanSample}
                  onChange={(e) => setCleanSample(e.target.value)}
                  className="mac-input w-full px-3 py-1.5 text-sm font-mono"
                />
              </div>

              <div>
                <label htmlFor="clean-issue" className="block text-xs font-semibold text-[#3F4E43] mb-1">
                  Issue category
                </label>
                <select
                  id="clean-issue"
                  value={cleanIssue}
                  onChange={(e) => setCleanIssue(e.target.value as CleaningIssue)}
                  className="mac-input w-full px-3 py-1.5 text-sm"
                >
                  <option value="Duplicate">Duplicate</option>
                  <option value="Label mismatch">Label mismatch</option>
                  <option value="Missing reading">Missing reading</option>
                  <option value="Leakage risk">Leakage risk</option>
                  <option value="Outlier">Outlier</option>
                </select>
              </div>

              <div>
                <label htmlFor="clean-note" className="block text-xs font-semibold text-[#3F4E43] mb-1">
                  Cleaning note (optional)
                </label>
                <input
                  id="clean-note"
                  maxLength={140}
                  placeholder="Reason or corrective action"
                  value={cleanNote}
                  onChange={(e) => setCleanNote(e.target.value)}
                  className="mac-input w-full px-3 py-1.5 text-sm"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  className="mac-button-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add sample</span>
                </button>
                {cleanSavedMsg && (
                  <span role="status" className="text-xs font-medium text-[#224434]">
                    {cleanSavedMsg}
                  </span>
                )}
              </div>
            </form>

            <div className="pt-4 border-t border-[#DBDCD3]">
              <p className="text-xs font-semibold text-[#556258] mb-2">
                Queue items ({cleaningRecords.length})
              </p>
              {cleaningRecords.length === 0 ? (
                <p className="text-xs text-[#556258] py-3">
                  Cleaning queue is empty. Corrected Lens scans automatically appear here when sent to ML evidence.
                </p>
              ) : (
                <div className="divide-y divide-[#ECECE5]">
                  {cleaningRecords.map((rec) => (
                    <div key={rec.id} className="py-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-[#1B261E] break-all">
                          {rec.sample}
                        </span>
                        <span className="text-[#556258] shrink-0">{rec.issue}</span>
                      </div>
                      {rec.note && <p className="text-[#3F4E43]">{rec.note}</p>}
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`disp-${rec.id}`}
                          className="text-[11px] font-semibold text-[#556258]"
                        >
                          Disposition
                        </label>
                        <select
                          id={`disp-${rec.id}`}
                          value={rec.status}
                          onChange={(e) =>
                            updateCleaningDisposition(
                              rec.id,
                              e.target.value as CleaningDisposition
                            )
                          }
                          className="mac-input px-2.5 py-1 text-xs font-medium"
                        >
                          <option value="Pending">Pending</option>
                          <option value="Corrected">Corrected</option>
                          <option value="Excluded">Excluded</option>
                          <option value="Verified">Verified</option>
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
