import React, { useState } from 'react';
import { ArrowUpRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { useLab } from '../store/LabContext';
import {
  ALL_SPECIES_WITH_UNKNOWN,
  evaluateCare,
  getSpeciesById,
} from '../engine/careEngine';
import { PlantCanvas } from '../components/PlantCanvas';
import { PageHeader, UrgencyTag } from '../components/UiPrimitives';

export const GardenView: React.FC = () => {
  const {
    plants,
    activePlant,
    setActivePlantId,
    addPlant,
    renamePlant,
    deletePlant,
    trials,
    detections,
    ruleVersion,
    navigate,
  } = useLab();

  const [newName, setNewName] = useState('');
  const [newSpeciesId, setNewSpeciesId] = useState('monstera');
  const [startWithDefaults, setStartWithDefaults] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    addPlant(newName, newSpeciesId, startWithDefaults);
    setNewName('');
    navigate('lab');
  };

  return (
    <div>
      <PageHeader
        kicker="Plant collection"
        title="My Garden"
        description="Each plant owns an independent ID, confirmed or unknown species profile, growing conditions, and trial history—even when two plants share the same species."
      />

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {plants.map((plant) => {
          const sp = getSpeciesById(plant.speciesId);
          const result = evaluateCare(plant.input, ruleVersion);
          const plantTrialCount = trials.filter((t) => t.plantId === plant.id).length;
          const hasUnresolvedScan = detections.some(
            (d) => d.plantId === plant.id && d.resolution === 'unresolved'
          );
          const isCurrent = plant.id === activePlant.id;

          return (
            <article
              key={plant.id}
              className={`mac-panel overflow-hidden flex flex-col ${
                isCurrent ? 'border-[#224434]' : ''
              }`}
            >
              <div className="bg-[#E8EDE4] border-b border-[#DBDCD3] px-3 pt-2">
                <PlantCanvas
                  speciesId={plant.speciesId}
                  level={result.level}
                  ruleId={result.ruleId}
                  statusLabel={result.status}
                  animated={false}
                  compact
                />
              </div>

              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    {editingId === plant.id ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          renamePlant(plant.id, editDraft);
                          setEditingId(null);
                        }}
                        className="flex items-center gap-1.5 flex-1"
                      >
                        <input
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          maxLength={60}
                          autoFocus
                          aria-label="Edit plant name"
                          className="mac-input px-3 py-1.5 type-label font-normal w-full"
                        />
                        <button
                          type="submit"
                          className="mac-button-primary px-3 py-1.5 rounded-md type-label whitespace-nowrap cursor-pointer"
                        >
                          Save
                        </button>
                      </form>
                    ) : (
                      <div className="min-w-0">
                        <h2 className="type-section-title text-[#141E18] truncate">
                          {plant.name}
                        </h2>
                        <p className="type-meta text-[#425048] mt-0.5">
                          {sp.commonName}
                          {!plant.speciesConfirmed && ' · Unconfirmed'}
                          {plant.isDemo && ' · Demo'}
                        </p>
                      </div>
                    )}
                    <UrgencyTag level={result.level} compact />
                  </div>

                  <p className="mt-3 type-label text-[#334138]">
                    {result.status}
                  </p>
                  <p className="mt-1 type-meta text-[#425048]">
                    Moisture{' '}
                    <span className="type-data text-[13px] text-[#141E18]">
                      {plant.input.moisture === '' ? 'Unknown' : `${plant.input.moisture}%`}
                    </span>
                    {' · '}
                    Pot{' '}
                    <span className="type-data text-[13px] text-[#141E18]">
                      {plant.input.pot === '' ? 'Unknown' : `${plant.input.pot} L`}
                    </span>
                    {' · '}
                    <span className="type-data text-[13px] text-[#141E18]">{plantTrialCount}</span>{' '}
                    trial{plantTrialCount === 1 ? '' : 's'}
                  </p>

                  {hasUnresolvedScan && (
                    <p className="mt-2 type-meta font-semibold text-[#78490B]">
                      Unresolved Lens candidate pending review
                    </p>
                  )}
                </div>

                <div className="pt-3.5 border-t border-[#DBDCD3] flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActivePlantId(plant.id);
                      navigate('lab');
                    }}
                    className="mac-button-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-lg type-label whitespace-nowrap cursor-pointer"
                  >
                    <span>Open simulator</span>
                    <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(plant.id);
                        setEditDraft(plant.name);
                      }}
                      aria-label={`Rename ${plant.name}`}
                      className="mac-button-secondary p-2 rounded-lg cursor-pointer"
                    >
                      <Pencil className="w-4 h-4 text-[#3F4E43]" />
                    </button>
                    {plants.length > 1 && (
                      <button
                        type="button"
                        onClick={() => deletePlant(plant.id)}
                        aria-label={`Remove ${plant.name}`}
                        className="mac-button-secondary p-2 rounded-lg cursor-pointer hover:text-[#8A2B24]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </article>
          );
        })}

        {/* Add a Plant Panel */}
        <form onSubmit={handleAdd} className="mac-panel p-6 flex flex-col justify-between gap-5">
          <div>
            <p className="type-meta font-semibold text-[#425048]">New specimen</p>
            <h2 className="mt-1 type-section-title text-[#141E18]">
              Add a plant
            </h2>
            <p className="mt-1.5 type-body text-[#425048]">
              Add another plant of an existing species or start with an unconfirmed specimen.
            </p>

            <div className="mt-4 space-y-3.5">
              <div>
                <label
                  htmlFor="new-plant-name"
                  className="block type-label text-[#141E18] mb-1.5"
                >
                  Plant name
                </label>
                <input
                  id="new-plant-name"
                  required
                  maxLength={80}
                  placeholder="e.g. Sunroom Monstera"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="mac-input w-full px-3 py-2 type-label font-normal"
                />
              </div>

              <div>
                <label
                  htmlFor="new-plant-species"
                  className="block type-label text-[#141E18] mb-1.5"
                >
                  Species profile
                </label>
                <select
                  id="new-plant-species"
                  value={newSpeciesId}
                  onChange={(e) => setNewSpeciesId(e.target.value)}
                  className="mac-input w-full px-3 py-2 type-label font-normal"
                >
                  {ALL_SPECIES_WITH_UNKNOWN.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.commonName} ({s.dryThreshold}% dry threshold)
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-start gap-2.5 pt-1 type-meta text-[#334138] cursor-pointer">
                <input
                  type="checkbox"
                  checked={startWithDefaults}
                  onChange={(e) => setStartWithDefaults(e.target.checked)}
                  className="mt-1 accent-[#224434]"
                />
                <span>
                  Pre-fill starter readings (leave unchecked to start with blank/unknown inputs)
                </span>
              </label>
            </div>
          </div>

          <button
            type="submit"
            className="mac-button-primary inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg type-label whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add to garden</span>
          </button>
        </form>
      </div>
    </div>
  );
};
