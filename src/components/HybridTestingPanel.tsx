import React, { useMemo, useState } from 'react';
import { AlertTriangle, Cpu, Layers, ShieldCheck } from 'lucide-react';
import {
  AnnotationTask,
  CarbonMaterialType,
  SubstrateSampleMeta,
} from '../types/annotation';
import {
  ALL_SPECIES_WITH_UNKNOWN,
  UNKNOWN_SPECIES_ID,
} from '../engine/careEngine';
import {
  CARBON_MATERIAL_OPTIONS,
  DISEASE_LIBRARY,
  potSizeToHeightCm,
  potSizeToVolumeL,
  runHybridMultimodalDecision,
} from '../engine/botanicalScience';
import { UrgencyTag } from './UiPrimitives';

interface HybridTestingPanelProps {
  tasks: AnnotationTask[];
}

export const HybridTestingPanel: React.FC<HybridTestingPanelProps> = ({ tasks }) => {
  // Interactive single-specimen hybrid heuristic simulator state (explicit physical units)
  const [speciesId, setSpeciesId] = useState('monstera');
  const [visionPredSpecies, setVisionPredSpecies] = useState('monstera');
  const [visionConf, setVisionConf] = useState(89);
  const [detectedDiseaseId, setDetectedDiseaseId] = useState('healthy');
  const [moisture, setMoisture] = useState(28);
  const [temp, setTemp] = useState(22);
  const [humidity, setHumidity] = useState(48);
  const [potSize, setPotSize] = useState<'small' | 'medium' | 'large'>('medium');
  const [light, setLight] = useState<'low' | 'medium' | 'bright'>('medium');
  const [soilMixType, setSoilMixType] =
    useState<SubstrateSampleMeta['soilMixType']>('chunky-aroid');
  const [hasStoneLayer, setHasStoneLayer] = useState(false);
  const [carbonMaterial, setCarbonMaterial] = useState<CarbonMaterialType>('none');
  const [hasDrainageHole, setHasDrainageHole] = useState(true);

  const potVolumeL = potSizeToVolumeL(potSize);
  const potHeightCm = potSizeToHeightCm(potSize);

  const liveHybrid = useMemo(
    () =>
      runHybridMultimodalDecision({
        speciesId,
        visionPredictedSpeciesId: visionPredSpecies,
        visionConfidencePct: visionConf,
        detectedDiseaseId,
        potVolumeL,
        potHeightCm,
        sensorInput: {
          speciesId,
          moisture: String(moisture),
          temp: String(temp),
          humidity: String(humidity),
          light: light === 'low' ? 'low' : 'bright',
          mix:
            soilMixType === 'standard-peat'
              ? 'dense'
              : soilMixType === 'chunky-aroid' || soilMixType === 'gritty-succulent'
                ? 'airy'
                : 'standard',
          pot: String(potVolumeL),
          drain: hasDrainageHole ? 'yes' : 'no',
          soil: moisture <= 25 ? 'dry' : moisture >= 70 ? 'wet' : 'damp',
          symptom:
            detectedDiseaseId === 'root-rot-pythium'
              ? 'rot'
              : detectedDiseaseId === 'spider-mites' ||
                  detectedDiseaseId === 'mealybugs-scale'
                ? 'pests'
                : detectedDiseaseId === 'fluoride-salt-burn'
                  ? 'tips'
                  : 'none',
          age: '18',
          days: '4',
          lens: '',
          inputSource: 'manual',
          updatedAt: new Date().toISOString(),
        },
        substrate: {
          hasStoneLayer,
          hasCarbonLayer: carbonMaterial !== 'none',
          carbonMaterial,
          hasDrainageHole,
          soilMixType,
        },
      }),
    [
      speciesId,
      visionPredSpecies,
      visionConf,
      detectedDiseaseId,
      potVolumeL,
      potHeightCm,
      moisture,
      temp,
      humidity,
      light,
      soilMixType,
      hasStoneLayer,
      carbonMaterial,
      hasDrainageHole,
    ]
  );

  // Batch Hybrid Benchmark across tasks with coupled telemetry + substrate
  const batchSummary = useMemo(() => {
    const eligible = tasks.filter((t) => Boolean(t.sensorSnapshot && t.substrateMeta));
    let overrides = 0;
    let diseaseHolds = 0;
    let hypoxiaThrottles = 0;
    let speciesConflicts = 0;

    for (const t of eligible) {
      const sp = t.groundTruthSpeciesId ?? t.preAnnotation?.speciesId ?? UNKNOWN_SPECIES_ID;
      const snap = t.sensorSnapshot!;
      const sub = t.substrateMeta!;
      const rowVolL = snap.potVolumeL ?? potSizeToVolumeL(snap.potSize);
      const rowHeightCm = snap.potHeightCm ?? potSizeToHeightCm(snap.potSize);
      const res = runHybridMultimodalDecision({
        speciesId: sp,
        visionPredictedSpeciesId: t.preAnnotation?.speciesId ?? null,
        visionConfidencePct: t.preAnnotation?.confidence ?? null,
        detectedDiseaseId: t.diseaseLabel ?? 'healthy',
        potVolumeL: rowVolL,
        potHeightCm: rowHeightCm,
        sensorInput: {
          speciesId: sp,
          moisture: String(snap.rawMoistureIndexPct ?? snap.moisture),
          temp: String(snap.temp),
          humidity: String(snap.humidity),
          light: snap.light === 'low' ? 'low' : 'bright',
          mix:
            sub.soilMixType === 'standard-peat'
              ? 'dense'
              : sub.soilMixType === 'chunky-aroid' || sub.soilMixType === 'gritty-succulent'
                ? 'airy'
                : 'standard',
          pot: String(rowVolL),
          drain: sub.hasDrainageHole ? 'yes' : 'no',
          soil: snap.moisture <= 25 ? 'dry' : snap.moisture >= 70 ? 'wet' : 'damp',
          symptom: t.symptomTags.includes('Standing water')
            ? 'standing'
            : t.symptomTags.includes('Root rot cue')
              ? 'rot'
              : t.symptomTags.includes('Wilting')
                ? 'wilt'
                : t.symptomTags.includes('Yellowing')
                  ? 'yellow'
                  : t.symptomTags.includes('Pests')
                    ? 'pests'
                    : 'none',
          age: '18',
          days: String(Math.max(0, Math.round(snap.hoursSinceWatered / 24))),
          lens: '',
          inputSource: t.source === 'fixture-batch' ? 'fixture' : 'manual',
          updatedAt: t.createdAt,
        },
        substrate: sub,
      });

      if (res.fusedDecision.overrideApplied) overrides++;
      if (res.visionSummary.speciesAgreedWithProfile === false) speciesConflicts++;
      if (res.visionSummary.diseaseProfile?.waterActionModifier === 'hold') diseaseHolds++;
      if (res.substrateImpact.aerationModifier === 'hypoxia-risk') hypoxiaThrottles++;
    }

    return {
      totalEligible: eligible.length,
      overrides,
      diseaseHolds,
      hypoxiaThrottles,
      speciesConflicts,
    };
  }, [tasks]);

  return (
    <div className="space-y-6">
      {/* Explicit Epistemic Boundary Notice */}
      <div className="px-4 py-3.5 rounded-[10px] bg-[#F5E9CE] border border-[#E2CCA0] type-body text-[#613C08] flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-1" aria-hidden="true" />
        <p>
          <strong>Heuristic Simulation &amp; Distillation Testbench (Not Biological Ground Truth):</strong>{' '}
          Outputs here fuse deterministic care rules with container hydrology heuristics using explicit
          physical units (<span className="type-data text-[13px]">L</span> volume vs.{' '}
          <span className="type-data text-[13px]">cm</span> height). Moisture values are uncalibrated probe
          indices (%) until gravimetric calibration curves (<span className="type-data text-[13px]">RT-01</span>) are logged.
        </p>
      </div>

      {/* Batch Multimodal Evaluation Summary */}
      <section className="mac-panel grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-[#DBDCD3]">
        <div className="p-4 sm:p-5">
          <p className="type-meta font-semibold text-[#425048]">Hybrid dataset rows</p>
          <p className="mt-1 type-kpi text-[#141E18]">
            {batchSummary.totalEligible.toLocaleString()}
          </p>
          <p className="mt-1 type-meta">Vision + telemetry + soil</p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="type-meta font-semibold text-[#425048]">Fusion overrides</p>
          <p className="mt-1 type-kpi text-[#1E4332]">
            {batchSummary.overrides.toLocaleString()}
          </p>
          <p className="mt-1 type-meta">Modified tabular rule</p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="type-meta font-semibold text-[#425048]">Symptom water holds</p>
          <p className="mt-1 type-kpi text-[#8F241E]">
            {batchSummary.diseaseHolds.toLocaleString()}
          </p>
          <p className="mt-1 type-meta">Rot/blight safety blocks</p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="type-meta font-semibold text-[#425048]">Hypoxia throttles</p>
          <p className="mt-1 type-kpi text-[#78490B]">
            {batchSummary.hypoxiaThrottles.toLocaleString()}
          </p>
          <p className="mt-1 type-meta">Sealed / stone / dense peat</p>
        </div>
        <div className="p-4 sm:p-5 col-span-2 lg:col-span-1">
          <p className="type-meta font-semibold text-[#425048]">Vision-profile conflicts</p>
          <p className="mt-1 type-kpi text-[#141E18]">
            {batchSummary.speciesConflicts.toLocaleString()}
          </p>
          <p className="mt-1 type-meta">Held pending confirmation</p>
        </div>
      </section>

      {/* Interactive Multimodal Hybrid Fusion Sandbox */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="mac-panel p-6 lg:col-span-5 space-y-4">
          <div className="pb-3 border-b border-[#DBDCD3]">
            <h2 className="type-section-title inline-flex items-center gap-2">
              <Cpu className="w-5 h-5 text-[#1E4332]" aria-hidden="true" />
              <span>Hybrid model parameter test bench</span>
            </h2>
            <p className="type-meta mt-1">
              Combine vision hypotheses, raw probe readings, explicit pot volume (
              <span className="type-data text-[13px]">{potVolumeL} L / {potHeightCm} cm</span>), and container hydrology.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="hyb-sp" className="block type-label mb-1.5">
                Confirmed profile species
              </label>
              <select
                id="hyb-sp"
                value={speciesId}
                onChange={(e) => {
                  setSpeciesId(e.target.value);
                  setVisionPredSpecies(e.target.value);
                }}
                className="mac-input w-full px-3 py-2 type-label font-normal"
              >
                {ALL_SPECIES_WITH_UNKNOWN.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.commonName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="hyb-vis-sp" className="block type-label mb-1.5">
                Vision predicted species
              </label>
              <select
                id="hyb-vis-sp"
                value={visionPredSpecies}
                onChange={(e) => setVisionPredSpecies(e.target.value)}
                className="mac-input w-full px-3 py-2 type-label font-normal"
              >
                {ALL_SPECIES_WITH_UNKNOWN.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.commonName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="hyb-disease" className="block type-label mb-1.5">
                Visual symptom hypothesis
              </label>
              <select
                id="hyb-disease"
                value={detectedDiseaseId}
                onChange={(e) => setDetectedDiseaseId(e.target.value)}
                className="mac-input w-full px-3 py-2 type-label font-normal"
              >
                <option value="healthy">Healthy (No lesion)</option>
                {DISEASE_LIBRARY.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="hyb-conf" className="block type-label mb-1.5">
                Vision confidence (<span className="type-data">{visionConf}%</span>)
              </label>
              <input
                id="hyb-conf"
                type="range"
                min={30}
                max={99}
                value={visionConf}
                onChange={(e) => setVisionConf(Number(e.target.value))}
                className="w-full accent-[#1E4332] mt-2 cursor-pointer"
              />
            </div>

            <div>
              <label htmlFor="hyb-moist" className="block type-label mb-1.5">
                Raw moisture index (<span className="type-data">{moisture}%</span> · uncal.)
              </label>
              <input
                id="hyb-moist"
                type="range"
                min={0}
                max={100}
                value={moisture}
                onChange={(e) => setMoisture(Number(e.target.value))}
                className="w-full accent-[#1E4332] cursor-pointer"
              />
            </div>

            <div>
              <label htmlFor="hyb-temp" className="block type-label mb-1.5">
                Room temp (<span className="type-data">{temp}°C</span>) · RH <span className="type-data">{humidity}%</span>
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  id="hyb-temp"
                  type="number"
                  min={5}
                  max={42}
                  value={temp}
                  onChange={(e) => setTemp(Number(e.target.value))}
                  className="mac-input px-2.5 py-2 type-data font-normal"
                />
                <input
                  aria-label="Humidity percent"
                  type="number"
                  min={10}
                  max={95}
                  value={humidity}
                  onChange={(e) => setHumidity(Number(e.target.value))}
                  className="mac-input px-2.5 py-2 type-data font-normal"
                />
              </div>
            </div>

            <div>
              <label htmlFor="hyb-pot" className="block type-label mb-1.5">
                Pot size &amp; light
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  id="hyb-pot"
                  value={potSize}
                  onChange={(e) => setPotSize(e.target.value as 'small' | 'medium' | 'large')}
                  className="mac-input px-2.5 py-2 type-label font-normal"
                >
                  <option value="small">Small (1.2 L / 12 cm)</option>
                  <option value="medium">Medium (2.8 L / 16 cm)</option>
                  <option value="large">Large (5.5 L / 24 cm)</option>
                </select>
                <select
                  aria-label="Light level"
                  value={light}
                  onChange={(e) => setLight(e.target.value as 'low' | 'medium' | 'bright')}
                  className="mac-input px-2.5 py-2 type-label font-normal"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="bright">Bright</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="hyb-soil" className="block type-label mb-1.5">
                Soil mix recipe
              </label>
              <select
                id="hyb-soil"
                value={soilMixType}
                onChange={(e) =>
                  setSoilMixType(e.target.value as SubstrateSampleMeta['soilMixType'])
                }
                className="mac-input w-full px-3 py-2 type-label font-normal"
              >
                <option value="chunky-aroid">Chunky Aroid</option>
                <option value="gritty-succulent">Gritty Succulent</option>
                <option value="moisture-aerated">Aerated Rainforest</option>
                <option value="standard-peat">Dense Peat</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="hyb-carbon" className="block type-label mb-1.5">
                Carbon material
              </label>
              <select
                id="hyb-carbon"
                value={carbonMaterial}
                onChange={(e) => setCarbonMaterial(e.target.value as CarbonMaterialType)}
                className="mac-input w-full px-3 py-2 type-label font-normal"
              >
                {CARBON_MATERIAL_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="pt-3 border-t border-[#ECECE5] flex flex-wrap gap-4">
            <label className="inline-flex items-center gap-2 cursor-pointer type-label font-normal">
              <input
                type="checkbox"
                checked={hasDrainageHole}
                onChange={(e) => setHasDrainageHole(e.target.checked)}
                className="accent-[#1E4332]"
              />
              <span>Open drainage hole</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer type-label font-normal">
              <input
                type="checkbox"
                checked={hasStoneLayer}
                onChange={(e) => setHasStoneLayer(e.target.checked)}
                className="accent-[#1E4332]"
              />
              <span>Bottom stone layer (raises perched water table)</span>
            </label>
          </div>
        </section>

        {/* Tabular-Only vs. Hybrid Multimodal Fusion Comparison Output */}
        <section className="mac-panel p-6 lg:col-span-7 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#DBDCD3]">
            <div>
              <h2 className="type-section-title inline-flex items-center gap-2">
                <Layers className="w-5 h-5 text-[#1E4332]" aria-hidden="true" />
                <span>Tabular-only vs. Hybrid Multimodal Fusion</span>
              </h2>
              <p className="type-meta mt-1">
                Explicit units: <span className="type-data text-[13px]">{liveHybrid.epistemicMetadata.potVolumeL} L</span>{' '}
                volume · <span className="type-data text-[13px]">{liveHybrid.epistemicMetadata.potHeightCm} cm</span>{' '}
                height · Origin: <span className="type-data text-[13px]">{liveHybrid.epistemicMetadata.evidenceClass}</span>
              </p>
            </div>
            <UrgencyTag level={liveHybrid.fusedDecision.urgency} />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-[10px] bg-[#F4F3EE] border border-[#DBDCD3] space-y-1.5">
              <p className="type-meta font-semibold text-[#425048]">Tabular care engine only</p>
              <p className="type-card-title text-[#141E18]">
                {liveHybrid.tabularDecision.action}
              </p>
              <p className="type-data text-[13px] text-[#29362E]">
                Rule {liveHybrid.tabularDecision.ruleId} · Volume:{' '}
                {liveHybrid.tabularDecision.ml === null
                  ? 'Hold'
                  : `${liveHybrid.tabularDecision.ml} mL`}
              </p>
            </div>

            <div className="p-4 rounded-[10px] bg-[#E3ECE0] border border-[#C6D7C2] space-y-1.5">
              <p className="type-meta font-semibold text-[#1E4332]">
                Hybrid Vision + Telemetry + Hydrology Fusion
              </p>
              <p className="type-card-title text-[#141E18]">
                {liveHybrid.fusedDecision.action}
              </p>
              <p className="type-data text-[13px] text-[#173626]">
                Volume:{' '}
                {liveHybrid.fusedDecision.waterMl === null
                  ? 'Hold (0 mL)'
                  : `${liveHybrid.fusedDecision.waterMl} mL`}{' '}
                · {liveHybrid.fusedDecision.overrideApplied ? 'Safety override active' : 'Aligned'}
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <div className="p-4 rounded-[10px] bg-[#FCFBF8] border border-[#DBDCD3] space-y-1">
              <p className="type-label text-[#141E18]">Optimal root-zone watering placement</p>
              <p className="type-body">
                {liveHybrid.fusedDecision.waterPlacement}
              </p>
            </div>

            <div>
              <p className="type-label text-[#141E18] mb-2 inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
                <span>Fusion reasoning trace</span>
              </p>
              <ul className="space-y-1.5 type-body list-disc pl-5">
                {liveHybrid.fusedDecision.fusionRationale.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
                {liveHybrid.substrateImpact.notes.map((line, i) => (
                  <li key={`sub-${i}`}>{line}</li>
                ))}
              </ul>
            </div>

            {liveHybrid.fusedDecision.treatmentSteps.length > 0 && (
              <div className="p-4 rounded-[10px] bg-[#FBE4DF] border border-[#E4B4AB] text-[#8F241E] space-y-1.5">
                <p className="type-label text-[#8F241E]">
                  Candidate remediation steps ({liveHybrid.visionSummary.diseaseProfile?.name} — verify before treating)
                </p>
                <ol className="list-decimal pl-5 space-y-1 type-body text-[#8F241E]">
                  {liveHybrid.fusedDecision.treatmentSteps.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
