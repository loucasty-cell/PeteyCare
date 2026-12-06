import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ImagePlus,
  ListChecks,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {
  BotanyDifferentialCategory,
  BotanySymptomDecisionResult,
  CalibratedNoulCheck,
} from '../types/decisions';
import { requestBotanySymptomDecisionTriage } from '../services/decisionsClient';
import { compressImageFileToDataUrl } from './AnnotationCanvas';
import { DecisionSkeletonBlock } from './UiPrimitives';

const DIFFERENTIAL_CATEGORY_LABELS: Record<BotanyDifferentialCategory | 'human_review', string> = {
  abiotic_hydrology_stress: 'Abiotic container hydrology / hypoxia stress',
  fungal_or_oomycete_hypothesis: 'Fungal or oomycete lesion / rot hypothesis',
  bacterial_lesion_hypothesis: 'Bacterial foliar lesion hypothesis',
  arthropod_pest_hypothesis: 'Arthropod pest feeding hypothesis',
  abiotic_mineral_or_light: 'Abiotic mineral salt or light stress',
  other: 'Ambiguous / general inspection',
  human_review: 'Human botanical review required (low confidence)',
};

export interface BotanySymptomDecisionScorerProps {
  speciesId: string;
  speciesCommonName: string;
  speciesScientificName?: string;
  observedSymptoms: string;
  rawMoistureIndexPct: number;
  standingSaucerWater: boolean;
  hydrologyContext: {
    potHeightCm: number;
    hasDrainageHole: boolean;
    stoneLayerCm: number;
    soilMixType: string;
    compactionLevel: string;
    perchedWaterRisk: string;
    carbonMaterial: string;
  };
}

const BotanyNoulRow: React.FC<{ gate: CalibratedNoulCheck }> = ({ gate }) => {
  const pct = Math.round(gate.probability * 100);
  const confPct = Math.round(gate.confidence * 100);

  return (
    <div className="py-2 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="type-label text-[#141E18] flex items-center gap-1.5">
          {gate.passed ? (
            <AlertTriangle className="w-4 h-4 text-[#8F241E] shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-[#1E4332] shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">{gate.label}</span>
        </p>
        <p className="type-meta text-[#425048] mt-0.5">
          {gate.passed ? 'Elevated signal' : 'Low signal'} · conf{' '}
          <span className="type-data text-[13px]">{confPct}%</span>
        </p>
      </div>
      <span
        className={`type-data text-[13px] font-semibold shrink-0 ${
          gate.passed ? 'text-[#8F241E]' : 'text-[#1E4332]'
        }`}
      >
        P(yes) {pct}%
      </span>
    </div>
  );
};

export const BotanySymptomDecisionScorer: React.FC<BotanySymptomDecisionScorerProps> = ({
  speciesId,
  speciesCommonName,
  speciesScientificName,
  observedSymptoms,
  rawMoistureIndexPct,
  standingSaucerWater,
  hydrologyContext,
}) => {
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [imageFileName, setImageFileName] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<BotanySymptomDecisionResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMessage(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setErrorMessage('Please upload a JPEG, PNG, or WebP leaf/root photograph.');
      return;
    }
    try {
      const compressed = await compressImageFileToDataUrl(file);
      setImageDataUrl(compressed);
      setImageFileName(file.name);
    } catch {
      setErrorMessage('Could not read the selected photo. Try another image file.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRunCalibratedCheck = async () => {
    setErrorMessage(null);
    setLoading(true);
    try {
      const decision = await requestBotanySymptomDecisionTriage({
        speciesId,
        speciesCommonName,
        speciesScientificName,
        observedSymptoms,
        rawMoistureIndexPct,
        standingSaucerWater,
        hydrologyContext,
        imageDataUrl: imageDataUrl ?? undefined,
      });
      setResult(decision);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Could not run calibrated Gemini Decision 1 symptom check.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setResult(null);
    setErrorMessage(null);
    setImageDataUrl(null);
    setImageFileName(null);
  };

  return (
    <div
      data-testid="botany-decision-scorer"
      className="pt-4 border-t border-[#D8DAD0] space-y-4"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <p className="type-meta font-semibold text-[#425048]">
            Multimodal calibrated rubric &amp; yes/no gates ·{' '}
            <span className="type-data text-[13px] text-[#1E4332]">gemini-decision-1</span> ·
            Provenance: <span className="type-data text-[13px]">predicted</span> (unconfirmed
            hypothesis)
          </p>
          <h3 className="type-card-title text-[#141E18] mt-0.5">
            Calibrated Symptom &amp; Container Hydrology Rubric Check
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handlePhotoUpload}
            className="hidden"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => fileInputRef.current?.click()}
            className="mac-button-secondary inline-flex items-center gap-2 px-3.5 py-2 rounded-xl type-label whitespace-nowrap cursor-pointer"
          >
            <ImagePlus className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
            <span>{imageFileName ? 'Replace photo' : 'Attach leaf / root photo'}</span>
          </button>

          {imageDataUrl && (
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                setImageDataUrl(null);
                setImageFileName(null);
              }}
              className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl type-label text-[#8F241E] whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Remove photo</span>
            </button>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={handleRunCalibratedCheck}
            data-testid="run-botany-decision-btn"
            className="wf-cartoon-card mac-button-primary inline-flex items-center gap-2 px-4 py-2 rounded-xl type-label whitespace-nowrap cursor-pointer"
          >
            <ListChecks className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
            <span>{loading ? 'Evaluating rubric…' : 'Run calibrated check'}</span>
          </button>

          {result && (
            <button
              type="button"
              disabled={loading}
              onClick={handleReset}
              className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl type-label text-[#425048] whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Active Hydrology & Multimodal Context Summary Line */}
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 type-meta text-[#425048]">
        <span>
          Container context:{' '}
          <strong className="type-data text-[13px] text-[#141E18]">
            {hydrologyContext.potHeightCm} cm
          </strong>{' '}
          pot
        </span>
        <span aria-hidden="true">·</span>
        <span>
          Drainage:{' '}
          <strong className="text-[#141E18]">
            {hydrologyContext.hasDrainageHole ? 'Drained' : 'No drainage hole'}
          </strong>
        </span>
        <span aria-hidden="true">·</span>
        <span>
          Bottom stone:{' '}
          <strong className="type-data text-[13px] text-[#141E18]">
            {hydrologyContext.stoneLayerCm.toFixed(1)} cm
          </strong>
        </span>
        <span aria-hidden="true">·</span>
        <span>
          Perched water risk:{' '}
          <strong className="text-[#141E18]">{hydrologyContext.perchedWaterRisk}</strong>
        </span>
        {imageFileName && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-[#1E4332] font-semibold">Photo attached: {imageFileName}</span>
          </>
        )}
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-[#FBE4DF] border border-[#E4B4AB] flex items-start justify-between gap-3 type-body text-[#8F241E]"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-1" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="type-label text-[#8F241E] hover:underline shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <DecisionSkeletonBlock
          rows={3}
          label={`Evaluating ${speciesCommonName} symptoms & container hydrology with gemini-decision-1…`}
        />
      ) : result ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2 border-t border-[#E2E0D6]">
          {/* Column 1: Ordered Inspection Urgency Rubric (0–3) */}
          <div className="lg:col-span-4 space-y-2.5 lg:pr-4 lg:border-r lg:border-[#E2E0D6]">
            <div className="flex items-baseline justify-between gap-2">
              <p className="type-meta font-semibold text-[#425048]">Inspection urgency rubric</p>
              <span className="type-meta text-[#425048]">
                conf{' '}
                <span className="type-data text-[13px]">
                  {Math.round(result.inspectionUrgency.confidence * 100)}%
                </span>
              </span>
            </div>

            <div className="flex items-baseline gap-2">
              <span
                className={`type-kpi ${
                  result.inspectionUrgency.score >= 2
                    ? 'text-[#8F241E]'
                    : result.inspectionUrgency.score >= 1
                      ? 'text-[#78490B]'
                      : 'text-[#1E4332]'
                }`}
              >
                {result.inspectionUrgency.score.toFixed(2)}
              </span>
              <span className="type-meta text-[#425048]">
                / {result.inspectionUrgency.maxLevel}.00 urgency index
              </span>
            </div>

            <div className="h-2.5 w-full rounded-md bg-[#E4E2D8] overflow-hidden border border-[#CECBC0]">
              <div
                className={`h-full transition-transform duration-150 origin-left ${
                  result.inspectionUrgency.score >= 2
                    ? 'bg-[#8F241E]'
                    : result.inspectionUrgency.score >= 1
                      ? 'bg-[#C27A22]'
                      : 'bg-[#1E4332]'
                }`}
                style={{
                  transform: `scaleX(${Math.max(0.04, result.inspectionUrgency.normalized)})`,
                }}
              />
            </div>

            <p className="type-body text-[#29362E]">
              <strong className="text-[#141E18]">
                Level {result.inspectionUrgency.topLevelIndex}:
              </strong>{' '}
              {result.inspectionUrgency.topLevelLabel}
            </p>
          </div>

          {/* Column 2: Primary Differential Hypothesis Probabilities */}
          <div className="lg:col-span-4 space-y-2.5 lg:pr-4 lg:border-r lg:border-[#E2E0D6]">
            <div className="flex items-baseline justify-between gap-2">
              <p className="type-meta font-semibold text-[#425048]">
                Candidate differential class
              </p>
              <span className="type-meta text-[#425048]">
                conf{' '}
                <span className="type-data text-[13px]">
                  {Math.round(result.primaryDifferential.confidence * 100)}%
                </span>
              </span>
            </div>

            <p className="type-card-title text-[#141E18]">
              {DIFFERENTIAL_CATEGORY_LABELS[result.primaryDifferential.effectiveChoice]}
            </p>

            <div className="space-y-1.5 pt-1">
              {Object.entries(result.primaryDifferential.probabilities)
                .sort(([, a], [, b]) => b - a)
                .slice(0, 4)
                .map(([catKey, prob]) => {
                  const pct = Math.round(prob * 100);
                  const label =
                    DIFFERENTIAL_CATEGORY_LABELS[catKey as BotanyDifferentialCategory] ?? catKey;
                  return (
                    <div key={catKey} className="space-y-0.5">
                      <div className="flex items-center justify-between type-meta">
                        <span className="text-[#29362E] truncate">{label}</span>
                        <span className="type-data text-[13px] text-[#141E18]">{pct}%</span>
                      </div>
                      <div className="h-1.5 w-full rounded bg-[#E4E2D8] overflow-hidden">
                        <div
                          className="h-full bg-[#35634C] origin-left"
                          style={{ transform: `scaleX(${Math.max(0.02, prob)})` }}
                        />
                      </div>
                    </div>
                  );
                })}
            </div>

            <p className="type-meta text-[#78490B] font-semibold pt-1">
              Unconfirmed differential hypothesis (confirmedDiagnosis: false)
            </p>
          </div>

          {/* Column 3: 4 Calibrated Yes/No Risk Gates */}
          <div className="lg:col-span-4 divide-y divide-[#E4E2D8]">
            <BotanyNoulRow gate={result.gates.suggestsRootHypoxiaRisk} />
            <BotanyNoulRow gate={result.gates.suggestsFoliarPathogenLesion} />
            <BotanyNoulRow gate={result.gates.suggestsPestInfestation} />
            <BotanyNoulRow gate={result.gates.requiresPhysicalRootInspection} />
          </div>
        </div>
      ) : null}
    </div>
  );
};
