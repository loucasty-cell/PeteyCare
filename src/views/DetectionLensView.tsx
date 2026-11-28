import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Edit3,
  FlaskConical,
  HelpCircle,
  Plus,
  ScanSearch,
} from 'lucide-react';
import { useLab } from '../store/LabContext';
import {
  getSpeciesById,
  SPECIES_REGISTRY,
  UNKNOWN_SPECIES_ID,
} from '../engine/careEngine';
import {
  PageHeader,
  SegmentedControl,
} from '../components/UiPrimitives';
import { DetectionCandidate } from '../types/lab';

export const DetectionLensView: React.FC = () => {
  const {
    plants,
    activePlant,
    detections,
    recordDetection,
    resolveDetection,
    linkDetectionToEvaluation,
    setActivePlantId,
    navigate,
  } = useLab();

  const [targetPlantId, setTargetPlantId] = useState(activePlant.id);

  useEffect(() => {
    setTargetPlantId(activePlant.id);
  }, [activePlant.id]);
  const [source, setSource] = useState<'manual' | 'model'>('manual');
  const [primarySpeciesId, setPrimarySpeciesId] = useState(SPECIES_REGISTRY[0].id);
  const [primaryConfidence, setPrimaryConfidence] = useState('84');
  const [includeSecond, setIncludeSecond] = useState(false);
  const [secondSpeciesId, setSecondSpeciesId] = useState(SPECIES_REGISTRY[1].id);
  const [secondConfidence, setSecondConfidence] = useState('12');
  const [modelVersion, setModelVersion] = useState('manual-review-v1');
  const [sampleId, setSampleId] = useState('');
  const [captureContext, setCaptureContext] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [correctingId, setCorrectingId] = useState<string | null>(null);
  const [correctionSpeciesId, setCorrectionSpeciesId] = useState(SPECIES_REGISTRY[0].id);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const c1 = Number(primaryConfidence);
    if (Number.isNaN(c1) || c1 < 0 || c1 > 100) {
      setFormError('Top candidate confidence must be between 0 and 100%.');
      return;
    }
    if (!sampleId.trim() || !modelVersion.trim()) {
      setFormError('Model version and sample ID are required.');
      return;
    }

    const candidates: DetectionCandidate[] = [
      { speciesId: primarySpeciesId, confidence: c1 },
    ];
    if (includeSecond && secondSpeciesId !== primarySpeciesId) {
      const c2 = Number(secondConfidence);
      if (!Number.isNaN(c2) && c2 >= 0 && c2 <= 100) {
        candidates.push({ speciesId: secondSpeciesId, confidence: c2 });
      }
    }

    setFormError(null);
    recordDetection({
      plantId: targetPlantId,
      source,
      modelVersion,
      sampleId,
      captureContext,
      candidates,
    });
    setSampleId('');
    setCaptureContext('');
  };

  return (
    <div>
      <PageHeader
        kicker="Species identification"
        title="Detection Lens"
        description="Attach a manual or recorded model detection to a plant. Unresolved detections never drive species-specific advice or overwrite a confirmed species until you confirm or correct them."
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT: Record Detection Form */}
        <form onSubmit={handleSubmit} className="mac-panel p-6 lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#DBDCD3]">
            <div>
              <h2 className="font-serif text-2xl font-medium text-[#1B261E]">
                Record detection
              </h2>
              <p className="text-xs text-[#556258] mt-0.5">
                No inference model is bundled in Preview—log manual or exported model predictions here.
              </p>
            </div>
          </div>

          <div>
            <p className="block text-xs font-semibold text-[#3F4E43] mb-1.5">
              Result source
            </p>
            <SegmentedControl
              ariaLabel="Detection source"
              options={[
                { value: 'manual', label: 'Manual entry' },
                { value: 'model', label: 'Model output' },
              ]}
              value={source}
              onChange={(next) => {
                setSource(next);
                if (next === 'manual' && modelVersion === 'petey-cls-v0') {
                  setModelVersion('manual-review-v1');
                } else if (next === 'model' && modelVersion === 'manual-review-v1') {
                  setModelVersion('petey-cls-v0');
                }
              }}
            />
          </div>

          <div>
            <label
              htmlFor="lens-plant"
              className="block text-xs font-semibold text-[#3F4E43] mb-1.5"
            >
              Attach to plant
            </label>
            <select
              id="lens-plant"
              value={targetPlantId}
              onChange={(e) => setTargetPlantId(e.target.value)}
              className="mac-input w-full px-3 py-2 text-sm"
            >
              {plants.map((pl) => (
                <option key={pl.id} value={pl.id}>
                  {pl.name} ({getSpeciesById(pl.speciesId).commonName})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="lens-species-1"
                className="block text-xs font-semibold text-[#3F4E43] mb-1.5"
              >
                Top candidate species
              </label>
              <select
                id="lens-species-1"
                value={primarySpeciesId}
                onChange={(e) => setPrimarySpeciesId(e.target.value)}
                className="mac-input w-full px-3 py-2 text-sm"
              >
                {SPECIES_REGISTRY.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.commonName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="lens-conf-1"
                className="block text-xs font-semibold text-[#3F4E43] mb-1.5"
              >
                Score (%)
              </label>
              <input
                id="lens-conf-1"
                type="number"
                required
                min={0}
                max={100}
                step={0.1}
                value={primaryConfidence}
                onChange={(e) => setPrimaryConfidence(e.target.value)}
                className="mac-input w-full px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-[#3F4E43] cursor-pointer">
            <input
              type="checkbox"
              checked={includeSecond}
              onChange={(e) => setIncludeSecond(e.target.checked)}
              className="accent-[#224434]"
            />
            <span>Add runner-up candidate</span>
          </label>

          {includeSecond && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <div className="sm:col-span-2">
                <label
                  htmlFor="lens-species-2"
                  className="block text-xs font-semibold text-[#3F4E43] mb-1.5"
                >
                  Runner-up species
                </label>
                <select
                  id="lens-species-2"
                  value={secondSpeciesId}
                  onChange={(e) => setSecondSpeciesId(e.target.value)}
                  className="mac-input w-full px-3 py-2 text-sm"
                >
                  {SPECIES_REGISTRY.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.commonName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="lens-conf-2"
                  className="block text-xs font-semibold text-[#3F4E43] mb-1.5"
                >
                  Score (%)
                </label>
                <input
                  id="lens-conf-2"
                  type="number"
                  min={0}
                  max={100}
                  step={0.1}
                  value={secondConfidence}
                  onChange={(e) => setSecondConfidence(e.target.value)}
                  className="mac-input w-full px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="lens-version"
                className="block text-xs font-semibold text-[#3F4E43] mb-1.5"
              >
                Model / source version
              </label>
              <input
                id="lens-version"
                required
                maxLength={100}
                value={modelVersion}
                onChange={(e) => setModelVersion(e.target.value)}
                className="mac-input w-full px-3 py-2 text-sm font-mono"
              />
            </div>

            <div>
              <label
                htmlFor="lens-sample"
                className="block text-xs font-semibold text-[#3F4E43] mb-1.5"
              >
                Image or sample ID
              </label>
              <input
                id="lens-sample"
                required
                maxLength={100}
                placeholder="e.g. img-monstera-04"
                value={sampleId}
                onChange={(e) => setSampleId(e.target.value)}
                className="mac-input w-full px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="lens-context"
              className="block text-xs font-semibold text-[#3F4E43] mb-1.5"
            >
              Capture context (lighting, angle, distance)
            </label>
            <input
              id="lens-context"
              maxLength={160}
              placeholder="e.g. North window overcast, top-down foliage frame"
              value={captureContext}
              onChange={(e) => setCaptureContext(e.target.value)}
              className="mac-input w-full px-3 py-2 text-sm"
            />
          </div>

          {formError && (
            <p className="text-xs text-[#8A2B24] font-medium">{formError}</p>
          )}

          <button
            type="submit"
            className="mac-button-primary w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Save as unresolved candidate</span>
          </button>
        </form>

        {/* RIGHT: Detection Review History */}
        <section className="mac-panel p-6 lg:col-span-7">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#DBDCD3]">
            <div>
              <h2 className="font-serif text-2xl font-medium text-[#1B261E]">
                Detection history
              </h2>
              <p className="text-xs text-[#556258] mt-0.5">
                Confirm, correct, or leave unresolved. Original predictions remain preserved for ML evaluation.
              </p>
            </div>
            <span className="font-mono text-xs text-[#556258] tabular-nums">
              {detections.length} record{detections.length === 1 ? '' : 's'}
            </span>
          </div>

          {detections.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <ScanSearch className="w-7 h-7 text-[#556258] mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-[#1B261E]">
                No detections recorded yet
              </p>
              <p className="text-xs text-[#556258] max-w-sm mx-auto leading-relaxed">
                Record a candidate result on the left. It will stay unresolved until you explicitly confirm or correct it.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#DBDCD3]">
              {detections.map((scan) => {
                const top = scan.candidates[0];
                const topSpecies = getSpeciesById(top?.speciesId ?? UNKNOWN_SPECIES_ID);
                const resolvedSp = scan.resolvedSpeciesId
                  ? getSpeciesById(scan.resolvedSpeciesId)
                  : null;
                const linkedPlant = plants.find((pl) => pl.id === scan.plantId);
                const lowConfidence = (top?.confidence ?? 0) < 70;

                return (
                  <article key={scan.id} className="py-5 first:pt-4 last:pb-1 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-xs text-[#556258]">
                          <span>{scan.source === 'manual' ? 'Manual entry' : 'Model output'}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="font-mono">{scan.modelVersion}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="font-mono">{scan.sampleId}</span>
                        </p>
                        <h3 className="mt-1 text-base font-semibold text-[#1B261E]">
                          {linkedPlant?.name ?? scan.plantNameAtCapture}
                          <span className="mx-2 font-normal text-[#556258]">—</span>
                          <span>
                            Top candidate: {topSpecies.commonName} (
                            <span className="font-mono tabular-nums">{top?.confidence ?? 0}%</span>)
                          </span>
                        </h3>
                      </div>

                      <span
                        className={`text-xs font-semibold px-2.5 py-1 rounded-md border whitespace-nowrap ${
                          scan.resolution === 'unresolved'
                            ? 'bg-[#F5E9CE] text-[#6B4A14] border-[#E2CCA0]'
                            : 'bg-[#E3ECE0] text-[#224434] border-[#C6D7C2]'
                        }`}
                      >
                        {scan.resolution === 'unresolved'
                          ? 'Unresolved'
                          : scan.resolution === 'confirmed'
                            ? `Confirmed: ${resolvedSp?.commonName}`
                            : `Corrected: ${resolvedSp?.commonName}`}
                      </span>
                    </div>

                    {/* Ranked candidates */}
                    <div className="text-xs text-[#3F4E43] space-y-1">
                      <p>
                        <span className="font-semibold text-[#1B261E]">Ranked candidates: </span>
                        {scan.candidates
                          .map(
                            (c, i) =>
                              `#${i + 1} ${getSpeciesById(c.speciesId).commonName} (${c.confidence}%)`
                          )
                          .join(' · ')}
                      </p>
                      {scan.captureContext && (
                        <p className="text-[#556258]">Capture context: {scan.captureContext}</p>
                      )}
                      {lowConfidence && scan.resolution === 'unresolved' && (
                        <p className="text-[#6B4A14] font-medium">
                          Below 70% confirmation threshold — human verification required before applying.
                        </p>
                      )}
                    </div>

                    {/* Impact explanation after resolution */}
                    {scan.impactSummary && scan.impactSummary.length > 0 && (
                      <div className="p-3 rounded-[9px] bg-[#F4F3EE] border border-[#DBDCD3] text-xs text-[#3F4E43] space-y-1">
                        <p className="font-semibold text-[#1B261E]">
                          {scan.resolution === 'unresolved'
                            ? 'Resolution status'
                            : 'What changed after confirmation'}
                        </p>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {scan.impactSummary.map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Correction picker */}
                    {correctingId === scan.id && (
                      <div className="p-3.5 rounded-[9px] bg-[#F4F3EE] border border-[#DBDCD3] flex flex-wrap items-end gap-3">
                        <div className="flex-1 min-w-[180px]">
                          <label
                            htmlFor={`correct-select-${scan.id}`}
                            className="block text-xs font-semibold text-[#3F4E43] mb-1"
                          >
                            Select true species (original prediction is preserved)
                          </label>
                          <select
                            id={`correct-select-${scan.id}`}
                            value={correctionSpeciesId}
                            onChange={(e) => setCorrectionSpeciesId(e.target.value)}
                            className="mac-input w-full px-3 py-1.5 text-sm"
                          >
                            {SPECIES_REGISTRY.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.commonName}
                              </option>
                            ))}
                          </select>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            resolveDetection(scan.id, 'corrected', correctionSpeciesId);
                            setCorrectingId(null);
                          }}
                          className="mac-button-primary px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer"
                        >
                          Save correction & update plant
                        </button>
                        <button
                          type="button"
                          onClick={() => setCorrectingId(null)}
                          className="mac-button-secondary px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}

                    {/* Action buttons */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => resolveDetection(scan.id, 'confirmed')}
                        className="mac-button-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Confirm {topSpecies.commonName}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setCorrectingId(scan.id);
                          setCorrectionSpeciesId(
                            SPECIES_REGISTRY.find((s) => s.id !== topSpecies.id)?.id ??
                              SPECIES_REGISTRY[0].id
                          );
                        }}
                        className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Correct species</span>
                      </button>

                      {scan.resolution !== 'unresolved' && (
                        <button
                          type="button"
                          onClick={() => resolveDetection(scan.id, 'unresolved')}
                          className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                        >
                          <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Mark unresolved</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => linkDetectionToEvaluation(scan.id)}
                        className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                      >
                        <FlaskConical className="w-3.5 h-3.5 text-[#224434]" aria-hidden="true" />
                        <span>
                          {scan.linkedEvaluationId
                            ? 'Linked in Model Lab'
                            : 'Send to ML evidence'}
                        </span>
                      </button>

                      {linkedPlant && scan.resolution !== 'unresolved' && (
                        <button
                          type="button"
                          onClick={() => {
                            setActivePlantId(linkedPlant.id);
                            navigate('lab');
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#224434] underline ml-auto cursor-pointer"
                        >
                          <span>Open {linkedPlant.name} in Simulator</span>
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
