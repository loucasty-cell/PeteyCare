import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Droplets,
  Layers,
  Microscope,
  ShieldAlert,
  Sprout,
} from 'lucide-react';
import {
  ALL_SPECIES_WITH_UNKNOWN,
  getSpeciesById,
} from '../engine/careEngine';
import {
  DISEASE_LIBRARY,
  diagnosePlantDisease,
  evaluateSubstrateStratigraphy,
  getBotanicalProfile,
  PathogenClass,
  SubstrateEvaluationInput,
} from '../engine/botanicalScience';
import { PageHeader, SegmentedControl } from '../components/UiPrimitives';

type BotanyTab = 'stratigraphy' | 'pathology';

export const BotanySoilLabView: React.FC = () => {
  const [activeTab, setActiveTab] = useState<BotanyTab>('stratigraphy');
  const [speciesId, setSpeciesId] = useState('monstera');

  // Interactive Pot Stratigraphy Builder State
  const [potHeightCm, setPotHeightCm] = useState(18);
  const [stoneLayerCm, setStoneLayerCm] = useState(2.2);
  const [carbonLayerCm, setCarbonLayerCm] = useState(1.2);
  const [hasDrainageHole, setHasDrainageHole] = useState(true);
  const [soilMixType, setSoilMixType] =
    useState<SubstrateEvaluationInput['soilMixType']>('chunky-aroid');
  const [compactionLevel, setCompactionLevel] =
    useState<SubstrateEvaluationInput['compactionLevel']>('loose');

  // Interactive Disease Triage Matcher State
  const [pathogenFilter, setPathogenFilter] = useState<'all' | PathogenClass>('all');
  const [triageSymptoms, setTriageSymptoms] = useState(
    'yellow lower leaves, wilting, mushy roots'
  );
  const [triageMoisture, setTriageMoisture] = useState(78);
  const [triageStanding, setTriageStanding] = useState(false);

  const species = getSpeciesById(speciesId);
  const profile = getBotanicalProfile(speciesId);

  const handleSelectSpecies = (nextId: string) => {
    setSpeciesId(nextId);
    const nextProf = getBotanicalProfile(nextId);
    if (nextProf.substratePractice.drainageClass === 'Gritty mineral-fast') {
      setSoilMixType('gritty-succulent');
    } else if (nextProf.substratePractice.drainageClass === 'Fast-draining chunky') {
      setSoilMixType('chunky-aroid');
    } else {
      setSoilMixType('moisture-aerated');
    }
  };

  const stratEval = useMemo(
    () =>
      evaluateSubstrateStratigraphy({
        speciesId,
        potHeightCm,
        hasDrainageHole,
        stoneLayerCm,
        carbonLayerCm,
        soilMixType,
        compactionLevel,
      }),
    [
      speciesId,
      potHeightCm,
      hasDrainageHole,
      stoneLayerCm,
      carbonLayerCm,
      soilMixType,
      compactionLevel,
    ]
  );

  const differentialMatches = useMemo(() => {
    const tokens = triageSymptoms
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return diagnosePlantDisease({
      speciesId,
      symptoms: tokens,
      moisturePct: triageMoisture,
      hasStandingWater: triageStanding,
    });
  }, [speciesId, triageSymptoms, triageMoisture, triageStanding]);

  const filteredDiseases = useMemo(
    () =>
      DISEASE_LIBRARY.filter(
        (d) => pathogenFilter === 'all' || d.pathogenClass === pathogenFilter
      ),
    [pathogenFilter]
  );

  // Proportional cross-section heights for flat SVG pot diagram (interior Y from 48 to 248 -> 200px)
  const potInteriorH = 196;
  const stoneH = Math.round((stratEval.stoneLayerPct / 100) * potInteriorH);
  const carbonH = Math.round((stratEval.carbonLayerPct / 100) * potInteriorH);
  const soilH = Math.max(40, potInteriorH - stoneH - carbonH);
  const soilTopY = 52;
  const carbonTopY = soilTopY + soilH;
  const stoneTopY = carbonTopY + carbonH;

  // Root absorption band inside primary soil
  const [rootStartPct, rootEndPct] = profile.rootArchitecture.primaryUptakeDepthPct;
  const rootBandTopY = soilTopY + Math.round((rootStartPct / 100) * soilH);
  const rootBandH = Math.max(
    18,
    Math.round(((rootEndPct - rootStartPct) / 100) * soilH)
  );

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="Plant bioscience, rhizosphere physics & pathology training"
        title="Botany & Soil Lab"
        description="Study species-specific indoor root architecture, water absorption placement techniques, multi-layer pot stratigraphy (soil mix, activated carbon/charcoal barrier, and bottom stone breathing base), and evidence-based disease remediation."
        action={
          <SegmentedControl
            ariaLabel="Botany Lab view"
            options={[
              { value: 'stratigraphy', label: 'Roots, Watering & Soil Layers' },
              { value: 'pathology', label: 'Disease Library & Triage (10)' },
            ]}
            value={activeTab}
            onChange={setActiveTab}
          />
        }
      />

      {/* Species Selector Strip */}
      <section className="mac-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {ALL_SPECIES_WITH_UNKNOWN.map((sp) => {
            const active = sp.id === speciesId;
            return (
              <button
                key={sp.id}
                type="button"
                onClick={() => handleSelectSpecies(sp.id)}
                className={`px-3 py-1.5 rounded-[7px] text-xs font-semibold border cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#224434] border-[#183226] text-white'
                    : 'bg-white border-[#DBDCD3] text-[#3F4E43] hover:bg-[#F4F3EE]'
                }`}
              >
                {sp.commonName}
              </button>
            );
          })}
        </div>
        <span className="font-mono text-xs text-[#556258] italic">{species.latinName}</span>
      </section>

      {activeTab === 'stratigraphy' && (
        <div className="space-y-6">
          {/* Interactive Cross-Section + Stratigraphy Physics Simulator */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* LEFT (5 cols): Flat Architectural Pot Stratigraphy SVG Diagram + Interactive Controls */}
            <section className="mac-panel p-6 lg:col-span-5 space-y-5">
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#DBDCD3]">
                <div>
                  <h2 className="font-serif text-xl font-medium text-[#1B261E] inline-flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#224434]" aria-hidden="true" />
                    <span>Pot stratigraphy &amp; root breathing</span>
                  </h2>
                  <p className="text-xs text-[#556258] mt-0.5">
                    Models bottom stone plenum, activated carbon (coals) layer, and perched water
                    table physics.
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-[6px] border font-mono text-xs font-semibold tabular-nums shrink-0 ${
                    stratEval.breathingRating === 'Optimal'
                      ? 'bg-[#E3ECE0] border-[#C6D7C2] text-[#224434]'
                      : stratEval.breathingRating === 'Acceptable'
                        ? 'bg-[#F5E9CE] border-[#E2CCA0] text-[#6B4A14]'
                        : 'bg-[#F7DFDA] border-[#E5B9B0] text-[#8A2B24]'
                  }`}
                >
                  {stratEval.aerationScore}/100 · {stratEval.breathingRating}
                </span>
              </div>

              {/* Clean Flat Architectural Cross-Section SVG */}
              <div className="rounded-[12px] border border-[#DBDCD3] bg-[#E8EDE4] p-4">
                <svg
                  viewBox="0 0 380 280"
                  className="w-full h-auto"
                  role="img"
                  aria-label={`${species.commonName} pot cross-section showing soil mix, activated carbon layer, bottom stone breathing base, and root uptake depth`}
                >
                  {/* Watering Placement Arrows (Perimeter Ring) */}
                  <line x1="78" y1="16" x2="78" y2="44" stroke="#224434" strokeWidth="2" />
                  <polygon points="73,39 83,39 78,48" fill="#224434" />
                  <line x1="202" y1="16" x2="202" y2="44" stroke="#224434" strokeWidth="2" />
                  <polygon points="197,39 207,39 202,48" fill="#224434" />
                  <text x="140" y="22" textAnchor="middle" fill="#1B261E" fontSize="10" fontWeight="600">
                    Perimeter water zone
                  </text>
                  <text x="140" y="36" textAnchor="middle" fill="#8A2B24" fontSize="9">
                    Keep central crown dry
                  </text>

                  {/* Plant Stem Crown */}
                  <rect x="134" y="38" width="12" height="16" rx="2" fill="#2F5943" />

                  {/* Pot Outer Shell */}
                  <rect
                    x="56"
                    y="50"
                    width="168"
                    height="202"
                    rx="10"
                    fill="#FCFBF8"
                    stroke="#6B5A48"
                    strokeWidth="3"
                  />

                  {/* Layer 1: Primary Species Soil Mix */}
                  <rect x="59" y={soilTopY} width="162" height={soilH} fill="#C6B49B" />
                  {/* Root Absorption Zone Highlight Band */}
                  <rect
                    x="63"
                    y={rootBandTopY}
                    width="154"
                    height={rootBandH}
                    fill="#9C8467"
                    fillOpacity="0.45"
                    stroke="#224434"
                    strokeDasharray="4 3"
                    strokeWidth="1.2"
                  />
                  {/* Procedural Root Strands */}
                  <path
                    d={`M 140 ${soilTopY + 2} C 122 ${rootBandTopY + 14}, 96 ${rootBandTopY + 26}, 86 ${rootBandTopY + rootBandH - 6}`}
                    stroke="#F4EFE6"
                    strokeWidth="2.2"
                    fill="none"
                  />
                  <path
                    d={`M 140 ${soilTopY + 2} C 158 ${rootBandTopY + 14}, 182 ${rootBandTopY + 28}, 194 ${rootBandTopY + rootBandH - 6}`}
                    stroke="#F4EFE6"
                    strokeWidth="2.2"
                    fill="none"
                  />
                  <path
                    d={`M 140 ${soilTopY + 4} C 136 ${rootBandTopY + 22}, 130 ${rootBandTopY + 34}, 126 ${rootBandTopY + rootBandH - 4}`}
                    stroke="#F4EFE6"
                    strokeWidth="1.8"
                    fill="none"
                  />
                  <path
                    d={`M 140 ${soilTopY + 4} C 148 ${rootBandTopY + 20}, 156 ${rootBandTopY + 36}, 162 ${rootBandTopY + rootBandH - 4}`}
                    stroke="#F4EFE6"
                    strokeWidth="1.8"
                    fill="none"
                  />

                  {/* Layer 2: Activated Carbon / Charcoal (Coals) Layer */}
                  {carbonH > 0 && (
                    <g>
                      <rect x="59" y={carbonTopY} width="162" height={carbonH} fill="#2A2F2C" />
                      {[72, 95, 118, 144, 168, 194].map((cx) => (
                        <circle
                          key={cx}
                          cx={cx}
                          cy={carbonTopY + carbonH / 2}
                          r={Math.min(3.5, Math.max(1.5, carbonH / 4))}
                          fill="#474F4A"
                        />
                      ))}
                    </g>
                  )}

                  {/* Layer 3: Bottom Mineral Stone / LECA Breathing Layer */}
                  {stoneH > 0 && (
                    <g>
                      <rect x="59" y={stoneTopY} width="162" height={stoneH} fill="#A3A79E" />
                      {[74, 96, 120, 142, 166, 190, 206].map((sx, idx) => (
                        <ellipse
                          key={sx}
                          cx={sx}
                          cy={stoneTopY + stoneH / 2 + (idx % 2 === 0 ? -2 : 2)}
                          rx="8"
                          ry={Math.min(5, Math.max(2.5, stoneH / 3.2))}
                          fill={idx % 2 === 0 ? '#7E847A' : '#BFC3BA'}
                          stroke="#5E635B"
                          strokeWidth="0.7"
                        />
                      ))}
                    </g>
                  )}

                  {/* Drainage Hole Indicator */}
                  {hasDrainageHole ? (
                    <g>
                      <rect x="128" y="249" width="24" height="6" fill="#E8EDE4" />
                      <text x="140" y="269" textAnchor="middle" fill="#224434" fontSize="10" fontWeight="600">
                        Open drainage hole · O₂ inflow
                      </text>
                    </g>
                  ) : (
                    <text x="140" y="269" textAnchor="middle" fill="#8A2B24" fontSize="10" fontWeight="600">
                      Sealed pot bottom · High perched-water risk
                    </text>
                  )}

                  {/* Architectural Callout Labels (Right Column) */}
                  <line x1="224" y1={soilTopY + soilH * 0.45} x2="244" y2={soilTopY + soilH * 0.45} stroke="#556258" strokeWidth="1" />
                  <text x="248" y={soilTopY + soilH * 0.45 - 3} fill="#1B261E" fontSize="10.5" fontWeight="600">
                    Active Soil ({stratEval.activeSoilPct}%)
                  </text>
                  <text x="248" y={soilTopY + soilH * 0.45 + 10} fill="#556258" fontSize="9.5">
                    Root uptake: {rootStartPct}–{rootEndPct}%
                  </text>

                  <line
                    x1="224"
                    y1={carbonH > 0 ? carbonTopY + carbonH / 2 : carbonTopY}
                    x2="244"
                    y2={carbonH > 0 ? carbonTopY + carbonH / 2 : carbonTopY}
                    stroke="#556258"
                    strokeWidth="1"
                  />
                  <text
                    x="248"
                    y={(carbonH > 0 ? carbonTopY + carbonH / 2 : carbonTopY) - 2}
                    fill="#1B261E"
                    fontSize="10.5"
                    fontWeight="600"
                  >
                    Carbon / Coals ({stratEval.carbonLayerPct}%)
                  </text>
                  <text
                    x="248"
                    y={(carbonH > 0 ? carbonTopY + carbonH / 2 : carbonTopY) + 10}
                    fill="#556258"
                    fontSize="9.5"
                  >
                    Toxin filter + O₂ buffer
                  </text>

                  <line
                    x1="224"
                    y1={stoneH > 0 ? stoneTopY + stoneH / 2 : 244}
                    x2="244"
                    y2={stoneH > 0 ? stoneTopY + stoneH / 2 : 244}
                    stroke="#556258"
                    strokeWidth="1"
                  />
                  <text
                    x="248"
                    y={(stoneH > 0 ? stoneTopY + stoneH / 2 : 244) - 2}
                    fill="#1B261E"
                    fontSize="10.5"
                    fontWeight="600"
                  >
                    Stone Base ({stratEval.stoneLayerPct}%)
                  </text>
                  <text
                    x="248"
                    y={(stoneH > 0 ? stoneTopY + stoneH / 2 : 244) + 10}
                    fill="#556258"
                    fontSize="9.5"
                  >
                    Breathing &amp; drain plenum
                  </text>
                </svg>
              </div>

              {/* Interactive Stratigraphy Controls */}
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label htmlFor="pot-h" className="block font-semibold text-[#3F4E43] mb-1">
                    Pot height: <span className="font-mono">{potHeightCm} cm</span>
                  </label>
                  <input
                    id="pot-h"
                    type="range"
                    min={10}
                    max={40}
                    step={1}
                    value={potHeightCm}
                    onChange={(e) => setPotHeightCm(Number(e.target.value))}
                    className="w-full accent-[#224434] cursor-pointer"
                  />
                </div>
                <div>
                  <label htmlFor="stone-h" className="block font-semibold text-[#3F4E43] mb-1">
                    Stone layer: <span className="font-mono">{stoneLayerCm.toFixed(1)} cm</span>
                  </label>
                  <input
                    id="stone-h"
                    type="range"
                    min={0}
                    max={8}
                    step={0.2}
                    value={stoneLayerCm}
                    onChange={(e) => setStoneLayerCm(Number(e.target.value))}
                    className="w-full accent-[#224434] cursor-pointer"
                  />
                </div>
                <div>
                  <label htmlFor="carbon-h" className="block font-semibold text-[#3F4E43] mb-1">
                    Carbon / coals: <span className="font-mono">{carbonLayerCm.toFixed(1)} cm</span>
                  </label>
                  <input
                    id="carbon-h"
                    type="range"
                    min={0}
                    max={5}
                    step={0.2}
                    value={carbonLayerCm}
                    onChange={(e) => setCarbonLayerCm(Number(e.target.value))}
                    className="w-full accent-[#224434] cursor-pointer"
                  />
                </div>
                <div>
                  <label htmlFor="strat-mix" className="block font-semibold text-[#3F4E43] mb-1">
                    Primary soil mix
                  </label>
                  <select
                    id="strat-mix"
                    value={soilMixType}
                    onChange={(e) =>
                      setSoilMixType(
                        e.target.value as SubstrateEvaluationInput['soilMixType']
                      )
                    }
                    className="mac-input w-full px-2 py-1 text-xs"
                  >
                    <option value="chunky-aroid">Chunky Aroid Mix</option>
                    <option value="gritty-succulent">Gritty Mineral Succulent</option>
                    <option value="moisture-aerated">Aerated Rainforest Mix</option>
                    <option value="standard-peat">Standard Dense Peat</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="strat-compact" className="block font-semibold text-[#3F4E43] mb-1">
                    Soil compaction
                  </label>
                  <select
                    id="strat-compact"
                    value={compactionLevel}
                    onChange={(e) =>
                      setCompactionLevel(
                        e.target.value as SubstrateEvaluationInput['compactionLevel']
                      )
                    }
                    className="mac-input w-full px-2 py-1 text-xs"
                  >
                    <option value="loose">Loose / Fresh</option>
                    <option value="moderate">Moderate</option>
                    <option value="compacted">Compacted / Old</option>
                  </select>
                </div>
                <div className="flex items-end pb-1">
                  <label className="inline-flex items-center gap-2 font-semibold text-[#1B261E] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasDrainageHole}
                      onChange={(e) => setHasDrainageHole(e.target.checked)}
                      className="accent-[#224434]"
                    />
                    <span>Bottom drainage hole</span>
                  </label>
                </div>
              </div>

              {/* Stratigraphy Physics Findings */}
              <div className="pt-3 border-t border-[#ECECE5] space-y-2 text-xs">
                <p className="font-semibold text-[#1B261E]">
                  Perched water table risk:{' '}
                  <span
                    className={
                      stratEval.perchedWaterRisk === 'High'
                        ? 'text-[#8A2B24]'
                        : stratEval.perchedWaterRisk === 'Moderate'
                          ? 'text-[#6B4A14]'
                          : 'text-[#224434]'
                    }
                  >
                    {stratEval.perchedWaterRisk}
                  </span>
                </p>
                <ul className="list-disc pl-4 space-y-1 text-[#3F4E43] leading-relaxed">
                  {stratEval.findings.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
                <div className="p-3 rounded-[9px] bg-[#E3ECE0] border border-[#C6D7C2] text-[#173626] space-y-1">
                  <p className="font-semibold">Engineering recommendation</p>
                  {stratEval.recommendations.map((r, i) => (
                    <p key={i} className="leading-relaxed">
                      {r}
                    </p>
                  ))}
                </div>
              </div>
            </section>

            {/* RIGHT (7 cols): Species Root Structure, Water Absorption Placement & Soil Recipe */}
            <div className="lg:col-span-7 space-y-6">
              {/* Root Architecture & Watering Placement Card */}
              <section className="mac-panel p-6 space-y-5">
                <div className="pb-3.5 border-b border-[#DBDCD3] flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#556258]">
                      Root anatomy &amp; water uptake mechanics
                    </p>
                    <h2 className="mt-0.5 font-serif text-2xl font-medium text-[#1B261E]">
                      {species.commonName}
                    </h2>
                  </div>
                  <span className="font-mono text-xs text-[#224434] font-semibold">
                    O₂ Demand: {profile.rootArchitecture.oxygenDemand} · AFP{' '}
                    {profile.waterAbsorptionAndPlacement.targetAirFilledPorosityPct[0]}–
                    {profile.waterAbsorptionAndPlacement.targetAirFilledPorosityPct[1]}%
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
                  <div className="space-y-2">
                    <p className="font-semibold text-[#1B261E] inline-flex items-center gap-1.5">
                      <Sprout className="w-3.5 h-3.5 text-[#224434]" aria-hidden="true" />
                      <span>Root structure</span>
                    </p>
                    <p className="font-medium text-[#224434]">
                      {profile.rootArchitecture.classification}
                    </p>
                    <p className="text-[#3F4E43] leading-relaxed">
                      {profile.rootArchitecture.morphology}
                    </p>
                    <p className="text-[#556258] leading-relaxed">
                      <strong className="text-[#1B261E]">Rhizosphere risk:</strong>{' '}
                      {profile.rootArchitecture.rhizosphereSensitivity}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <p className="font-semibold text-[#1B261E] inline-flex items-center gap-1.5">
                      <Droplets className="w-3.5 h-3.5 text-[#224434]" aria-hidden="true" />
                      <span>Water absorption placement</span>
                    </p>
                    <p className="font-medium text-[#224434]">
                      {profile.waterAbsorptionAndPlacement.optimalPlacement}
                    </p>
                    <ol className="list-decimal pl-4 space-y-1 text-[#3F4E43] leading-relaxed">
                      {profile.waterAbsorptionAndPlacement.techniqueSteps.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-[#ECECE5] text-xs">
                  <div className="p-3 rounded-[9px] bg-[#F7DFDA] border border-[#E5B9B0] text-[#8A2B24]">
                    <p className="font-semibold inline-flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Crown avoidance rule</span>
                    </p>
                    <p className="mt-1 leading-relaxed">
                      {profile.waterAbsorptionAndPlacement.crownAvoidanceWarning}
                    </p>
                  </div>
                  <div className="p-3 rounded-[9px] bg-[#F4F3EE] border border-[#DBDCD3] text-[#1B261E]">
                    <p className="font-semibold">Water chemistry &amp; cadence</p>
                    <p className="mt-1 text-[#3F4E43] leading-relaxed">
                      {profile.waterAbsorptionAndPlacement.waterQualityNote}
                    </p>
                  </div>
                </div>
              </section>

              {/* Soil Recipe + Stone Layer + Activated Carbon (Coals) Specification */}
              <section className="mac-panel p-6 space-y-4">
                <div className="pb-3 border-b border-[#DBDCD3] flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h3 className="font-serif text-xl font-medium text-[#1B261E]">
                      {profile.substratePractice.mixName}
                    </h3>
                    <p className="text-xs text-[#556258] mt-0.5">
                      {profile.substratePractice.drainageClass} · Target pH{' '}
                      <span className="font-mono">
                        {profile.substratePractice.targetPh[0]}–{profile.substratePractice.targetPh[1]}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {profile.substratePractice.components.map((comp) => (
                    <div key={comp.material} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#1B261E]">{comp.material}</span>
                        <span className="font-mono text-[#224434] font-semibold tabular-nums">
                          {comp.percent}%
                        </span>
                      </div>
                      <div className="h-2 rounded-[3px] bg-[#E8EBE2] overflow-hidden">
                        <div
                          style={{ width: `${comp.percent}%` }}
                          className="h-full bg-[#224434]"
                        />
                      </div>
                      <p className="text-[11px] text-[#556258]">{comp.role}</p>
                    </div>
                  ))}
                </div>

                {/* Mandatory Sub-Soil Stone + Activated Carbon (Coals) Layer Practices */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#ECECE5] text-xs">
                  <div className="p-4 rounded-[10px] bg-[#F4F3EE] border border-[#DBDCD3] space-y-1.5">
                    <p className="font-semibold text-[#1B261E]">
                      1. {profile.substratePractice.stoneBaseLayer.layerName} (
                      <span className="font-mono">
                        {profile.substratePractice.stoneBaseLayer.depthPercent[0]}–
                        {profile.substratePractice.stoneBaseLayer.depthPercent[1]}%
                      </span>
                      )
                    </p>
                    <p className="font-mono text-[11px] text-[#224434]">
                      {profile.substratePractice.stoneBaseLayer.material} ·{' '}
                      {profile.substratePractice.stoneBaseLayer.particleSizeMm}
                    </p>
                    <p className="text-[#3F4E43] leading-relaxed">
                      {profile.substratePractice.stoneBaseLayer.physiologicalRole}
                    </p>
                  </div>

                  <div className="p-4 rounded-[10px] bg-[#F4F3EE] border border-[#DBDCD3] space-y-1.5">
                    <p className="font-semibold text-[#1B261E]">
                      2. {profile.substratePractice.activatedCarbonLayer.layerName} (
                      <span className="font-mono">
                        {profile.substratePractice.activatedCarbonLayer.depthPercent[0]}–
                        {profile.substratePractice.activatedCarbonLayer.depthPercent[1]}%
                      </span>
                      )
                    </p>
                    <p className="font-mono text-[11px] text-[#224434]">
                      {profile.substratePractice.activatedCarbonLayer.material} ·{' '}
                      {profile.substratePractice.activatedCarbonLayer.particleSizeMm}
                    </p>
                    <p className="text-[#3F4E43] leading-relaxed">
                      {profile.substratePractice.activatedCarbonLayer.physiologicalRole}
                    </p>
                  </div>
                </div>

                <p className="text-xs text-[#556258] leading-relaxed pt-1">
                  <strong className="text-[#1B261E]">Perched water table physics:</strong>{' '}
                  {profile.substratePractice.perchedWaterTableNote}
                </p>
              </section>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'pathology' && (
        <div className="space-y-6">
          {/* Interactive Disease Differential Triage Sandbox */}
          <section className="mac-panel p-6 space-y-4">
            <div className="pb-3 border-b border-[#DBDCD3]">
              <h2 className="font-serif text-xl font-medium text-[#1B261E] inline-flex items-center gap-2">
                <Microscope className="w-4 h-4 text-[#224434]" aria-hidden="true" />
                <span>Differential disease &amp; disorder matcher</span>
              </h2>
              <p className="text-xs text-[#556258] mt-0.5">
                Enter visual lesion/pest cues and current moisture for {species.commonName} to test
                pathology triage and best solution practices (also exposed via MCP tool{' '}
                <span className="font-mono">diagnose_plant_disease</span>).
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs items-end">
              <div className="md:col-span-6">
                <label htmlFor="tri-sym" className="block font-semibold text-[#3F4E43] mb-1">
                  Observed visual symptoms (comma-separated)
                </label>
                <input
                  id="tri-sym"
                  value={triageSymptoms}
                  onChange={(e) => setTriageSymptoms(e.target.value)}
                  placeholder="e.g. yellow halo, brown spots, webbing, white powder, mushy roots"
                  className="mac-input w-full px-3 py-1.5 text-xs"
                />
              </div>
              <div className="md:col-span-3">
                <label htmlFor="tri-moist" className="block font-semibold text-[#3F4E43] mb-1">
                  Soil moisture ({triageMoisture}%)
                </label>
                <input
                  id="tri-moist"
                  type="range"
                  min={0}
                  max={100}
                  value={triageMoisture}
                  onChange={(e) => setTriageMoisture(Number(e.target.value))}
                  className="w-full accent-[#224434] cursor-pointer"
                />
              </div>
              <div className="md:col-span-3 pb-1">
                <label className="inline-flex items-center gap-2 font-semibold text-[#1B261E] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={triageStanding}
                    onChange={(e) => setTriageStanding(e.target.checked)}
                    className="accent-[#224434]"
                  />
                  <span>Standing saucer water</span>
                </label>
              </div>
            </div>

            {differentialMatches.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
                {differentialMatches.slice(0, 3).map((m) => (
                  <div
                    key={m.disease.id}
                    className="p-4 rounded-[10px] bg-[#F4F3EE] border border-[#DBDCD3] space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#1B261E]">{m.disease.name}</span>
                      <span className="font-mono text-[11px] font-semibold text-[#8A2B24] tabular-nums">
                        Score {m.matchScore}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#556258]">{m.disease.pathogenClass}</p>
                    <p className="text-[#3F4E43] leading-relaxed">
                      <strong>Care override:</strong> {m.disease.careEngineOverride}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Complete 10-Pathology Training & Best Solution Practices Catalog */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-serif text-xl font-medium text-[#1B261E]">
                Disease detection training catalog &amp; remediation protocols
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    'all',
                    'Fungal / Oomycete',
                    'Bacterial',
                    'Physiological',
                    'Arthropod Pest',
                    'Abiotic Mineral',
                  ] as const
                ).map((cls) => (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => setPathogenFilter(cls)}
                    className={`px-2.5 py-1 rounded-[6px] border text-xs font-semibold cursor-pointer ${
                      pathogenFilter === cls
                        ? 'bg-[#224434] border-[#183226] text-white'
                        : 'bg-white border-[#DBDCD3] text-[#3F4E43]'
                    }`}
                  >
                    {cls === 'all' ? 'All classes' : cls}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {filteredDiseases.map((d) => (
                <article key={d.id} className="mac-panel p-5 space-y-3.5 text-xs">
                  <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#ECECE5]">
                    <div>
                      <h4 className="font-serif text-lg font-medium text-[#1B261E]">{d.name}</h4>
                      <p className="font-mono text-[11px] text-[#556258] mt-0.5">
                        {d.scientificAgent}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-[#F4F3EE] border border-[#DBDCD3] font-mono text-[10px] font-semibold text-[#3F4E43] shrink-0">
                      ROI: {d.targetBboxLabel}
                    </span>
                  </div>

                  <div>
                    <p className="font-semibold text-[#1B261E] mb-1">
                      Vision model labeling cues
                    </p>
                    <ul className="list-disc pl-4 space-y-0.5 text-[#3F4E43] leading-relaxed">
                      {d.visualDiagnosticCues.map((cue, i) => (
                        <li key={i}>{cue}</li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <p className="font-semibold text-[#224434] mb-1 inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Best solution practices</span>
                    </p>
                    <ol className="list-decimal pl-4 space-y-0.5 text-[#3F4E43] leading-relaxed">
                      {d.bestSolutionPractices.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                  </div>

                  <div className="p-3 rounded-[9px] bg-[#F4F3EE] border border-[#DBDCD3] space-y-1">
                    <p className="font-semibold text-[#1B261E]">
                      Soil, stone &amp; carbon layer remediation
                    </p>
                    <p className="text-[#3F4E43] leading-relaxed">{d.soilAndLayerRemediation}</p>
                  </div>

                  <p className="text-[11px] text-[#8A2B24] inline-flex items-start gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      <strong>Petey engine override:</strong> {d.careEngineOverride}
                    </span>
                  </p>
                </article>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
