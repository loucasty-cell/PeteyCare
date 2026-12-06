import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Download,
  GitCompareArrows,
} from 'lucide-react';
import { useLab } from '../store/LabContext';
import { FrozenTrial, ValidationOutcome } from '../types/lab';
import {
  PageHeader,
  SegmentedControl,
  SegmentedOption,
  UrgencyTag,
} from '../components/UiPrimitives';

type QueueFilter = 'all' | 'emergencies' | 'stale' | 'mismatches' | 'uncertain';

const TrialValidationCard: React.FC<{
  trial: FrozenTrial;
  onCompare: (trialId: string) => void;
}> = ({ trial, onCompare }) => {
  const { updateTrialFieldValidation } = useLab();
  const fv = trial.fieldValidation;

  const [outcome, setOutcome] = useState<ValidationOutcome>(fv.outcome);
  const [actualAction, setActualAction] = useState(fv.actualAction);
  const [actualAmountMl, setActualAmountMl] = useState(fv.actualAmountMl);
  const [actionTakenAt, setActionTakenAt] = useState(fv.actionTakenAt);
  const [observedFollowUp, setObservedFollowUp] = useState(fv.observedFollowUp);
  const [savedStamp, setSavedStamp] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateTrialFieldValidation(trial.id, {
      outcome,
      actualAction: actualAction.trim(),
      actualAmountMl: actualAmountMl.trim(),
      actionTakenAt: actionTakenAt.trim(),
      observedFollowUp: observedFollowUp.trim(),
    });
    setSavedStamp(
      new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    );
  };

  const inp = trial.inputSnapshot;
  const res = trial.resultSnapshot;

  return (
    <article className="mac-panel overflow-hidden">
      {/* Frozen Snapshot Header */}
      <div className="px-6 py-4 bg-[#F4F3EE] border-b border-[#DBDCD3] flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="type-meta text-[#425048]">
            <span className="type-data text-[13px]">
              {trial.dateLabel} · {trial.engineSource} · Rule #{res.ruleOrder} ({res.ruleId})
            </span>
          </p>
          <h2 className="mt-1 type-section-title text-[#141E18]">
            {trial.plantNameSnapshot} · {res.status}
          </h2>
          <p className="type-meta text-[#334138] mt-0.5">
            Frozen species: <strong className="font-semibold text-[#141E18]">{trial.speciesNameSnapshot}</strong> (
            <span className="type-data text-[13px]">{trial.speciesIdSnapshot}</span>)
            {!trial.speciesConfirmedSnapshot && ' · Unconfirmed fallback'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <UrgencyTag level={res.level} />
          <button
            type="button"
            onClick={() => onCompare(trial.id)}
            className="mac-button-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg type-label whitespace-nowrap cursor-pointer"
          >
            <GitCompareArrows className="w-4 h-4 text-[#224434]" aria-hidden="true" />
            <span>Compare rules</span>
          </button>
        </div>
      </div>

      <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Frozen Recommendation & Inputs (Immutable) */}
        <div className="lg:col-span-5 space-y-4">
          <div>
            <p className="type-meta font-semibold text-[#425048]">Recommended at trial time</p>
            <p className="mt-1 type-kpi text-[#224434]">
              {res.ml === null ? 'Hold watering' : `${res.ml} mL trial estimate`}
            </p>
            <p className="mt-1 type-label text-[#141E18]">{res.action}</p>
            <p className="mt-1 type-body text-[#425048]">{res.shortReason}</p>
          </div>

          <div className="pt-3.5 border-t border-[#DBDCD3]">
            <p className="type-meta font-semibold text-[#425048] mb-2">
              Frozen input snapshot (units preserved)
            </p>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
              <div>
                <dt className="type-meta text-[#425048]">Moisture</dt>
                <dd className="type-data text-[13px] font-semibold text-[#141E18]">
                  {inp.moisture === '' ? 'Unknown' : `${inp.moisture}${trial.units.moisture}`}
                </dd>
              </div>
              <div>
                <dt className="type-meta text-[#425048]">Dry threshold</dt>
                <dd className="type-data text-[13px] font-semibold text-[#141E18]">{res.threshold}%</dd>
              </div>
              <div>
                <dt className="type-meta text-[#425048]">Temp / Humidity</dt>
                <dd className="type-data text-[13px] font-semibold text-[#141E18]">
                  {inp.temp === '' ? '—' : `${inp.temp} ${trial.units.temp}`} /{' '}
                  {inp.humidity === '' ? '—' : `${inp.humidity}${trial.units.humidity}`}
                </dd>
              </div>
              <div>
                <dt className="type-meta text-[#425048]">Pot / Mix</dt>
                <dd className="type-data text-[13px] font-semibold text-[#141E18]">
                  {inp.pot === '' ? '—' : `${inp.pot} ${trial.units.pot}`} / {inp.mix || '—'}
                </dd>
              </div>
              <div>
                <dt className="type-meta text-[#425048]">Sensor age / Watered</dt>
                <dd className="type-data text-[13px] font-semibold text-[#141E18]">
                  {inp.age === '' ? '—' : `${inp.age}h`} / {inp.days === '' ? '—' : `${inp.days}d`}
                </dd>
              </div>
              <div>
                <dt className="type-meta text-[#425048]">Soil feel / Symptom</dt>
                <dd className="type-data text-[13px] font-semibold text-[#141E18]">
                  {inp.soil || '—'} / {inp.symptom || '—'}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        {/* Real-World Field Observation Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 lg:pl-6 lg:border-l lg:border-[#DBDCD3] space-y-3.5"
        >
          <p className="type-meta font-semibold text-[#425048]">
            Field observation (does not alter frozen trial snapshot)
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor={`outcome-${trial.id}`}
                className="block type-label text-[#141E18] mb-1"
              >
                Outcome vs. recommendation
              </label>
              <select
                id={`outcome-${trial.id}`}
                value={outcome}
                onChange={(e) => setOutcome(e.target.value as ValidationOutcome)}
                className="mac-input w-full px-3 py-2 type-label font-normal"
              >
                <option value="Pending">Pending</option>
                <option value="Matched">Matched</option>
                <option value="Mismatch">Mismatch / disagreement</option>
                <option value="Inconclusive">Inconclusive</option>
              </select>
            </div>

            <div>
              <label
                htmlFor={`when-${trial.id}`}
                className="block type-label text-[#141E18] mb-1"
              >
                When action was taken
              </label>
              <input
                id={`when-${trial.id}`}
                maxLength={80}
                placeholder="e.g. Same evening, 18:30"
                value={actionTakenAt}
                onChange={(e) => setActionTakenAt(e.target.value)}
                className="mac-input w-full px-3 py-2 type-label font-normal"
              />
            </div>

            <div>
              <label
                htmlFor={`action-${trial.id}`}
                className="block type-label text-[#141E18] mb-1"
              >
                What the person actually did
              </label>
              <input
                id={`action-${trial.id}`}
                maxLength={140}
                placeholder="e.g. Checked soil by finger and watered gently"
                value={actualAction}
                onChange={(e) => setActualAction(e.target.value)}
                className="mac-input w-full px-3 py-2 type-label font-normal"
              />
            </div>

            <div>
              <label
                htmlFor={`amt-${trial.id}`}
                className="block type-label text-[#141E18] mb-1"
              >
                Actual amount watered (mL)
              </label>
              <input
                id={`amt-${trial.id}`}
                type="number"
                min={0}
                max={10000}
                placeholder="0 if held"
                value={actualAmountMl}
                onChange={(e) => setActualAmountMl(e.target.value)}
                className="mac-input w-full px-3 py-2 type-data font-normal"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor={`follow-${trial.id}`}
              className="block type-label text-[#141E18] mb-1"
            >
              What followed (plant response &amp; follow-up notes)
            </label>
            <textarea
              id={`follow-${trial.id}`}
              rows={2}
              maxLength={400}
              placeholder="e.g. Leaves perked up within 12 hours; saucer stayed dry."
              value={observedFollowUp}
              onChange={(e) => setObservedFollowUp(e.target.value)}
              className="mac-input w-full px-3 py-2 type-label font-normal"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="submit"
              className="mac-button-primary px-4 py-2 rounded-lg type-label whitespace-nowrap cursor-pointer"
            >
              Save observation
            </button>
            {savedStamp && (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 type-meta font-semibold text-[#1E4332]"
              >
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>
                  Observation saved (<span className="type-data text-[13px]">{savedStamp}</span>)
                </span>
              </span>
            )}
          </div>
        </form>
      </div>
    </article>
  );
};

export const ValidationLogView: React.FC = () => {
  const {
    trials,
    exportTrialsJson,
    navigate,
    setCompareTargetTrialId,
  } = useLab();
  const [queue, setQueue] = useState<QueueFilter>('all');

  const counts = useMemo(() => {
    const isEmergency = (t: FrozenTrial) => t.resultSnapshot.level === 'Emergency';
    const isStale = (t: FrozenTrial) =>
      t.resultSnapshot.ruleId === 'stale' ||
      (t.inputSnapshot.age !== '' && +t.inputSnapshot.age > 24);
    const isMismatch = (t: FrozenTrial) => t.fieldValidation.outcome === 'Mismatch';
    const isUncertain = (t: FrozenTrial) =>
      !t.speciesConfirmedSnapshot ||
      (t.inputSnapshot.lens !== '' && +t.inputSnapshot.lens < 70);

    return {
      all: trials.length,
      emergencies: trials.filter(isEmergency).length,
      stale: trials.filter(isStale).length,
      mismatches: trials.filter(isMismatch).length,
      uncertain: trials.filter(isUncertain).length,
    };
  }, [trials]);

  const filteredTrials = useMemo(() => {
    return trials.filter((t) => {
      if (queue === 'all') return true;
      if (queue === 'emergencies') return t.resultSnapshot.level === 'Emergency';
      if (queue === 'stale') {
        return (
          t.resultSnapshot.ruleId === 'stale' ||
          (t.inputSnapshot.age !== '' && +t.inputSnapshot.age > 24)
        );
      }
      if (queue === 'mismatches') return t.fieldValidation.outcome === 'Mismatch';
      if (queue === 'uncertain') {
        return (
          !t.speciesConfirmedSnapshot ||
          (t.inputSnapshot.lens !== '' && +t.inputSnapshot.lens < 70)
        );
      }
      return true;
    });
  }, [trials, queue]);

  const queueOptions: SegmentedOption<QueueFilter>[] = [
    { value: 'all', label: `All (${counts.all})` },
    { value: 'emergencies', label: `Emergencies (${counts.emergencies})` },
    { value: 'stale', label: `Stale readings (${counts.stale})` },
    { value: 'mismatches', label: `Mismatches (${counts.mismatches})` },
    { value: 'uncertain', label: `Uncertain detections (${counts.uncertain})` },
  ];

  const handleCompare = (trialId: string) => {
    setCompareTargetTrialId(trialId);
    navigate('models');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        kicker="Field testing"
        title="Validation Log"
        description="Attach real-world actions and plant follow-ups to frozen care trials. Historical trials keep their exact original inputs, species, rule version, and engine source."
        action={
          <button
            type="button"
            onClick={exportTrialsJson}
            className="mac-button-secondary inline-flex items-center gap-2 px-4 py-2 rounded-lg type-label whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#224434]" aria-hidden="true" />
            <span>Export trials JSON</span>
          </button>
        }
      />

      {trials.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedControl
            ariaLabel="Filter validation trials"
            options={queueOptions}
            value={queue}
            onChange={setQueue}
          />
        </div>
      )}

      {trials.length === 0 ? (
        <section className="mac-panel p-10 text-center space-y-3">
          <ClipboardList className="w-8 h-8 text-[#425048] mx-auto" aria-hidden="true" />
          <h2 className="type-section-title text-[#141E18]">
            No trials saved yet
          </h2>
          <p className="type-body text-[#425048] max-w-md mx-auto">
            Save a trial from the Care Simulator to freeze the plant’s exact inputs, units, rule
            version, and care cue for later real-world comparison.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => navigate('lab')}
              className="mac-button-primary px-4 py-2.5 rounded-lg type-label whitespace-nowrap cursor-pointer"
            >
              Open Care Simulator
            </button>
          </div>
        </section>
      ) : filteredTrials.length === 0 ? (
        <section className="mac-panel p-8 text-center">
          <p className="type-body text-[#425048]">
            No saved trials match this review queue filter.
          </p>
        </section>
      ) : (
        <div className="space-y-5">
          {filteredTrials.map((trial) => (
            <TrialValidationCard
              key={trial.id}
              trial={trial}
              onCompare={handleCompare}
            />
          ))}
        </div>
      )}
    </div>
  );
};
