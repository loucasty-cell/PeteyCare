import React, { useMemo, useState } from 'react';
import { Cpu, Layers, ShieldCheck } from 'lucide-react';
import { AnnotationTask, SubstrateSampleMeta } from '../types/annotation';
import {
  ALL_SPECIES_WITH_UNKNOWN,
  getSpeciesById,
  UNKNOWN_SPECIES_ID,
} from '../engine/careEngine';
import {
  DISEASE_LIBRARY,
  runHybridMultimodalDecision,
} from '../engine/botanicalScience';
import { UrgencyTag } from './UiPrimitives';

interface HybridTestingPanelProps {
  tasks: AnnotationTask[];
}

export const HybridTestingPanel: React.FC<HybridTestingPanelProps> = ({ tasks }) => {
  // Interactive single-specimen hybrid simulator state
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
  const [hasStoneLayer, setHasStoneLayer] = useState(true);
  const [hasCarbonLayer, setHasCarbonLayer] = useState(true);
  const [hasDrainageHole, setHasDrainageHole] = useState(true);

  const liveHybrid = useMemo(
    () =>
      runHybridMultimodalDecision({
        speciesId,
        visionPredictedSpeciesId: visionPredSpecies,
        visionConfidencePct: visionConf,
        detectedDiseaseId,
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
          pot: potSize === 'small' ? '12' : potSize === 'large' ? '24' : '16',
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
          hasCarbonLayer,
          hasDrainageHole,
          soilMixType,
        },
      }),
    [
      speciesId,
      visionPredSpecies,
      visionConf,
      detectedDiseaseId,
      moisture,
      temp,
      humidity,
      potSize,
      light,
      soilMixType,
      hasStoneLayer,
      hasCarbonLayer,
      hasDrainageHole,
    ]
  );

  // Batch Hybrid Benchmark across all tasks in the dataset that carry coupled telemetry + substrate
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
      const res = runHybridMultimodalDecision({
        speciesId: sp,
        visionPredictedSpeciesId: t.preAnnotation?.speciesId ?? null,
        visionConfidencePct: t.preAnnotation?.confidence ?? null,
        detectedDiseaseId: t.diseaseLabel ?? 'healthy',
        sensorInput: {
          speciesId: sp,
          moisture: String(snap.moisture),
          temp: String(snap.temp),
          humidity: String(snap.humidity),
          light: snap.light === 'low' ? 'low' : 'bright',
          mix:
            sub.soilMixType === 'standard-peat'
              ? 'dense'
              : sub.soilMixType === 'chunky-aroid' || sub.soilMixType === 'gritty-succulent'
                ? 'airy'
                : 'standard',
          pot: snap.potSize === 'small' ? '12' : snap.potSize === 'large' ? '24' : '16',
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
          inputSource: 'fixture',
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
      {/* Batch Multimodal Evaluation Summary */}
      <section className="mac-panel grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-[#DBDCD3]">
        <div className="p-4 sm:p-5">
          <p className="text-xs font-semibold text-[#556258]">Hybrid dataset rows</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#1B261E] tabular-nums">
            {batchSummary.totalEligible.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-[#556258]">Vision + telemetry + soil</p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs font-semibold text-[#556258]">Fusion overrides</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#224434] tabular-nums">
            {batchSummary.overrides.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-[#556258]">Hybrid improved on tabular</p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs font-semibold text-[#556258]">Disease water holds</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#8A2B24] tabular-nums">
            {batchSummary.diseaseHolds.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-[#556258]">Rot/blight safety blocks</p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs font-semibold text-[#556258]">Hypoxia throttles</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#6B4A14] tabular-nums">
            {batchSummary.hypoxiaThrottles.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-[#556258]">Missing stone/carbon/drain</p>
        </div>
        <div className="p-4 sm:p-5 col-span-2 lg:col-span-1">
          <p className="text-xs font-semibold text-[#556258]">Vision-profile conflicts</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#1B261E] tabular-nums">
            {batchSummary.speciesConflicts.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] text-[#556258]">Held pending confirmation</p>
        </div>
      </section>

      {/* Interactive Multimodal Hybrid Fusion Sandbox */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="mac-panel p-6 lg:col-span-5 space-y-4">
          <div className="pb-3 border-b border-[#DBDCD3]">
            <h3 className="font-serif text-xl font-medium text-[#1B261E] inline-flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[#224434]" aria-hidden="true" />
              <span>Hybrid model parameter test bench</span>
            </h3>
            <p className="text-xs text-[#556258] mt-0.5">
              Combine Vision predictions, tabular sensor readings, and pot stratigraphy (stone +
              activated carbon layers) to inspect exact fusion behavior.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label htmlFor="hyb-sp" className="block font-semibold text-[#3F4E43] mb-1">
                Confirmed profile species
              </label>
              <select
                id="hyb-sp"
                value={speciesId}
                onChange={(e) => {
                  setSpeciesId(e.target.value);
                  setVisionPredSpecies(e.target.value);
                }}
                className="mac-input w-full px-2.5 py-1.5 text-xs"
              >
                {ALL_SPECIES_WITH_UNKNOWN.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.commonName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="hyb-vis-sp" className="block font-semibold text-[#3F4E43] mb-1">
                Vision predicted species
              </label>
              <select
                id="hyb-vis-sp"
                value={visionPredSpecies}
                onChange={(e) => setVisionPredSpecies(e.target.value)}
                className="mac-input w-full px-2.5 py-1.5 text-xs"
              >
                {ALL_SPECIES_WITH_UNKNOWN.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.commonName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="hyb-disease" className="block font-semibold text-[#3F4E43] mb-1">
                Vision disease detection
              </label>
              <select
                id="hyb-disease"
                value={detectedDiseaseId}
                onChange={(e) => setDetectedDiseaseId(e.target.value)}
                className="mac-input w-full px-2.5 py-1.5 text-xs"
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
              <label htmlFor="hyb-conf" className="block font-semibold text-[#3F4E43] mb-1">
                Vision confidence ({visionConf}%)
              </label>
              <input
                id="hyb-conf"
                type="range"
                min={30}
                max={99}
                value={visionConf}
                onChange={(e) => setVisionConf(Number(e.target.value))}
                className="w-full accent-[#224434] mt-1.5 cursor-pointer"
              />
            </div>

            <div>
              <label htmlFor="hyb-moist" className="block font-semibold text-[#3F4E43] mb-1">
                Soil moisture ({moisture}%)
              </label>
              <input
                id="hyb-moist"
                type="range"
                min={0}
                max={100}
                value={moisture}
                onChange={(e) => setMoisture(Number(e.target.value))}
                className="w-full accent-[#224434] cursor-pointer"
              />
            </div>

            <div>
              <label htmlFor="hyb-temp" className="block font-semibold text-[#3F4E43] mb-1">
                Room temp ({temp}°C) · RH {humidity}%
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  id="hyb-temp"
                  type="number"
                  min={5}
                  max={42}
                  value={temp}
                  onChange={(e) => setTemp(Number(e.target.value))}
                  className="mac-input px-2 py-1 font-mono text-xs"
                />
                <input
                  aria-label="Humidity percent"
                  type="number"
                  min={10}
                  max={95}
                  value={humidity}
                  onChange={(e) => setHumidity(Number(e.target.value))}
                  className="mac-input px-2 py-1 font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label htmlFor="hyb-pot" className="block font-semibold text-[#3F4E43] mb-1">
                Pot size &amp; light
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  id="hyb-pot"
                  value={potSize}
                  onChange={(e) => setPotSize(e.target.value as 'small' | 'medium' | 'large')}
                  className="mac-input px-2 py-1 text-xs"
                >
                  <option value="small">Small</option>
                  <option value="medium">Medium</option>
                  <option value="large">Large</option>
                </select>
                <select
                  aria-label="Light level"
                  value={light}
                  onChange={(e) => setLight(e.target.value as 'low' | 'medium' | 'bright')}
                  className="mac-input px-2 py-1 text-xs"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="bright">Bright</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="hyb-soil" className="block font-semibold text-[#3F4E43] mb-1">
                Soil mix recipe
              </label>
              <select
                id="hyb-soil"
                value={soilMixType}
                onChange={(e) =>
                  setSoilMixType(e.target.value as SubstrateSampleMeta['soilMixType'])
                }
                className="mac-input w-full px-2 py-1 text-xs"
              >
                <option value="chunky-aroid">Chunky Aroid</option>
                <option value="gritty-succulent">Gritty Succulent</option>
                <option value="moisture-aerated">Aerated Rainforest</option>
                <option value="standard-peat">Dense Peat</option>
              </select>
            </div>
          </div>

          <div className="pt-3 border-t border-[#ECECE5] flex flex-wrap gap-4 text-xs text-[#1B261E]">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={hasStoneLayer}
                onChange={(e) => setHasStoneLayer(e.target.checked)}
                className="accent-[#224434]"
              />
              <span>Bottom stone layer</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={hasCarbonLayer}
                onChange={(e) => setHasCarbonLayer(e.target.checked)}
                className="accent-[#224434]"
              />
              <span>Activated carbon (coals)</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={hasDrainageHole}
                onChange={(e) => setHasDrainageHole(e.target.checked)}
                className="accent-[#224434]"
              />
              <span>Drainage hole</span>
            </label>
          </div>
        </section>

        {/* Tabular-Only vs. Hybrid Multimodal Fusion Comparison Output */}
        <section className="mac-panel p-6 lg:col-span-7 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#DBDCD3]">
            <div>
              <h3 className="font-serif text-xl font-medium text-[#1B261E] inline-flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#224434]" aria-hidden="true" />
                <span>Tabular-only vs. Hybrid Multimodal Fusion</span>
              </h3>
              <p className="text-xs text-[#556258] mt-0.5">
                Verifies how Vision pathology &amp; Stone/Carbon substrate physics refine raw tabular rules.
              </p>
            </div>
            <UrgencyTag level={liveHybrid.fusedDecision.urgency} />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-[10px] bg-[#F4F3EE] border border-[#DBDCD3] space-y-1.5">
              <p className="text-xs font-semibold text-[#556258]">Tabular care engine only</p>
              <p className="font-serif text-xl font-medium text-[#1B261E]">
                {liveHybrid.tabularDecision.action}
              </p>
              <p className="font-mono text-xs text-[#3F4E43] tabular-nums">
                Rule {liveHybrid.tabularDecision.ruleId} · Volume:{' '}
                {liveHybrid.tabularDecision.ml === null
                  ? 'Hold'
                  : `${liveHybrid.tabularDecision.ml} mL`}
              </p>
            </div>

            <div className="p-4 rounded-[10px] bg-[#E3ECE0] border border-[#C6D7C2] space-y-1.5">
              <p className="text-xs font-semibold text-[#224434]">
                Hybrid Vision + Telemetry + Soil Fusion
              </p>
              <p className="font-serif text-xl font-medium text-[#1B261E]">
                {liveHybrid.fusedDecision.action}
              </p>
              <p className="font-mono text-xs text-[#173626] tabular-nums">
                Volume:{' '}
                {liveHybrid.fusedDecision.waterMl === null
                  ? 'Hold (0 mL)'
                  : `${liveHybrid.fusedDecision.waterMl} mL`}{' '}
                · {liveHybrid.fusedDecision.overrideApplied ? 'Safety override active' : 'Aligned'}
              </p>
            </div>
          </div>

          <div className="space-y-3 text-xs">
            <div className="p-3.5 rounded-[10px] bg-[#FCFBF8] border border-[#DBDCD3] space-y-1">
              <p className="font-semibold text-[#1B261E]">Optimal root-zone watering placement</p>
              <p className="text-[#3F4E43] leading-relaxed">
                {liveHybrid.fusedDecision.waterPlacement}
              </p>
            </div>

            <div>
              <p className="font-semibold text-[#1B261E] mb-1.5 inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#224434]" aria-hidden="true" />
                <span>Fusion reasoning trace</span>
              </p>
              <ul className="space-y-1.5 text-[#3F4E43] list-disc pl-5 leading-relaxed">
                {liveHybrid.fusedDecision.fusionRationale.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
                {liveHybrid.substrateImpact.notes.map((line, i) => (
                  <li key={`sub-${i}`}>{line}</li>
                ))}
              </ul>
            </div>

            {liveHybrid.fusedDecision.treatmentSteps.length > 0 && (
              <div className="p-3.5 rounded-[10px] bg-[#F7DFDA] border border-[#E5B9B0] text-[#8A2B24] space-y-1.5">
                <p className="font-semibold">
                  Recommended treatment protocol ({liveHybrid.visionSummary.diseaseProfile?.name})
                </p>
                <ol className="list-decimal pl-5 space-y-1 leading-relaxed">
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
