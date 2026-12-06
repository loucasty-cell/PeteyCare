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
                    <h2 className="type-card-title text-[#141E18]">
                      {sp.commonName}
                    </h2>
                    <span className="type-data text-[13px] text-[#425048]">
                      {sp.id}
                    </span>
                  </div>
                  <p className="type-meta italic text-[#425048] mt-0.5">{sp.latinName}</p>

                  {sp.isFallbackFixture && (
                    <p className="mt-2.5 px-3 py-2 rounded-md bg-[#F5E9CE] border border-[#E2CCA0] type-meta font-medium text-[#78490B]">
                      Fallback fixture — water volume is held until a canonical species is confirmed.
                    </p>
                  )}

                  <dl className="mt-4 pt-3.5 border-t border-[#DBDCD3] grid grid-cols-2 gap-3">
                    <div>
                      <dt className="type-meta font-semibold text-[#425048]">Base dry threshold</dt>
                      <dd className="mt-0.5 type-kpi text-[20px] text-[#141E18]">
                        {sp.dryThreshold}%
                      </dd>
                    </div>
                    <div>
                      <dt className="type-meta font-semibold text-[#425048]">Light profile</dt>
                      <dd className="mt-0.5 type-label text-[#141E18]">
                        {sp.lightPreference}
                      </dd>
                    </div>
                  </dl>

                  <p className="mt-3 type-body text-[#334138]">
                    {sp.careNote}
                  </p>
                </div>

                <div className="pt-3.5 border-t border-[#DBDCD3] flex items-center justify-between gap-2">
                  <span className="type-meta font-medium text-[#425048]">
                    <span className="type-data text-[13px] font-semibold text-[#141E18]">{countInGarden}</span>{' '}
                    in My Garden
                  </span>
                  <button
                    type="button"
                    onClick={() => handleQuickAdd(sp.id, sp.commonName)}
                    className="mac-button-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg type-label whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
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
