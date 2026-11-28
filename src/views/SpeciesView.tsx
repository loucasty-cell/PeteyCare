import React from 'react';
import { Plus } from 'lucide-react';
import { ALL_SPECIES_WITH_UNKNOWN } from '../engine/careEngine';
import { useLab } from '../store/LabContext';
import { PlantCanvas } from '../components/PlantCanvas';
import { PageHeader } from '../components/UiPrimitives';

export const SpeciesView: React.FC = () => {
  const { plants, addPlant, navigate } = useLab();

  const handleQuickAdd = (speciesId: string, commonName: string) => {
    const existingCount = plants.filter((p) => p.speciesId === speciesId).length;
    const label =
      existingCount === 0 ? commonName : `${commonName} #${existingCount + 1}`;
    addPlant(label, speciesId, true);
    navigate('lab');
  };

  return (
    <div>
      <PageHeader
        kicker="Canonical registry"
        title="Species Library"
        description="Canonical species IDs, dry thresholds, and botanical character silhouettes from the Petey Plant care engine—plus the conservative fallback fixture for unconfirmed specimens."
      />

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {ALL_SPECIES_WITH_UNKNOWN.map((sp) => {
          const countInGarden = plants.filter((p) => p.speciesId === sp.id).length;
          return (
            <article key={sp.id} className="mac-panel overflow-hidden flex flex-col">
              <div className="bg-[#E8EDE4] border-b border-[#DBDCD3] px-3 pt-2">
                <PlantCanvas
                  speciesId={sp.id}
                  level="Routine"
                  statusLabel={sp.commonName}
                  animated={false}
                  compact
                />
              </div>

              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="font-serif text-2xl font-medium text-[#1B261E]">
                      {sp.commonName}
                    </h2>
                    <span className="font-mono text-xs text-[#556258] tabular-nums">
                      {sp.id}
                    </span>
                  </div>
                  <p className="text-sm italic text-[#556258] mt-0.5">{sp.latinName}</p>

                  {sp.isFallbackFixture && (
                    <p className="mt-2.5 px-3 py-2 rounded-md bg-[#F5E9CE] border border-[#E2CCA0] text-xs font-medium text-[#6B4A14]">
                      Fallback fixture — water volume is held until a canonical species is confirmed.
                    </p>
                  )}

                  <dl className="mt-4 pt-3.5 border-t border-[#DBDCD3] grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <dt className="text-[#556258]">Base dry threshold</dt>
                      <dd className="mt-0.5 font-mono text-base font-semibold text-[#1B261E] tabular-nums">
                        {sp.dryThreshold}%
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#556258]">Light profile</dt>
                      <dd className="mt-0.5 font-medium text-[#1B261E]">
                        {sp.lightPreference}
                      </dd>
                    </div>
                  </dl>

                  <p className="mt-3 text-xs text-[#3F4E43] leading-relaxed">
                    {sp.careNote}
                  </p>
                </div>

                <div className="pt-3.5 border-t border-[#DBDCD3] flex items-center justify-between gap-2">
                  <span className="text-xs text-[#556258] font-mono tabular-nums">
                    {countInGarden} in My Garden
                  </span>
                  <button
                    type="button"
                    onClick={() => handleQuickAdd(sp.id, sp.commonName)}
                    className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add specimen</span>
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};
