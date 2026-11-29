import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCheck,
  Edit3,
  FlaskConical,
  HelpCircle,
  Plus,
  ScanSearch,
  Search,
  X,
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
import { DetectionCandidate, DetectionResolution } from '../types/lab';

type QueueFilter = 'all' | DetectionResolution;

export const DetectionLensView: React.FC = () => {
  const {
    plants,
    activePlant,
    detections,
    recordDetection,
    resolveDetection,
    bulkResolveDetections,
    linkDetectionToEvaluation,
    bulkLinkDetectionsToEvaluation,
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

  // High-speed labeling queue filters & multi-select batch state
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [batchSpeciesId, setBatchSpeciesId] = useState<string>(SPECIES_REGISTRY[0].id);
  const [batchFeedback, setBatchFeedback] = useState<{
    message: string;
    showModelLabLink?: boolean;
  } | null>(null);

  const lastClickedIdRef = useRef<string | null>(null);
  const shiftPressedRef = useRef<boolean>(false);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  // Prune any selected IDs that no longer exist in detections
  useEffect(() => {
    const existing = new Set(detections.map((d) => d.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (existing.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [detections]);

  // Escape key clears selection or inline correction picker when not typing in a field
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape') {
        if (selectedIds.size > 0) setSelectedIds(new Set());
        if (correctingId) setCorrectingId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedIds.size, correctingId]);

  const queueCounts = useMemo(() => {
    let unresolved = 0;
    let confirmed = 0;
    let corrected = 0;
    for (const d of detections) {
      if (d.resolution === 'unresolved') unresolved++;
      else if (d.resolution === 'confirmed') confirmed++;
      else corrected++;
    }
    return { all: detections.length, unresolved, confirmed, corrected };
  }, [detections]);

  const filteredDetections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return detections.filter((scan) => {
      if (queueFilter !== 'all' && scan.resolution !== queueFilter) return false;
      if (!q) return true;
      const linkedPlant = plants.find((pl) => pl.id === scan.plantId);
      const topSpecies = getSpeciesById(scan.candidates[0]?.speciesId ?? UNKNOWN_SPECIES_ID);
      const resolvedSpecies = scan.resolvedSpeciesId
        ? getSpeciesById(scan.resolvedSpeciesId)
        : null;
      const haystack = [
        linkedPlant?.name ?? scan.plantNameAtCapture,
        scan.sampleId,
        scan.modelVersion,
        scan.captureContext,
        topSpecies.commonName,
        resolvedSpecies?.commonName ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [detections, queueFilter, searchQuery, plants]);

  const visibleIds = useMemo(
    () => filteredDetections.map((d) => d.id),
    [filteredDetections]
  );

  const visibleSelectedIds = useMemo(
    () => visibleIds.filter((id) => selectedIds.has(id)),
    [visibleIds, selectedIds]
  );

  const allVisibleSelected =
    visibleIds.length > 0 && visibleSelectedIds.length === visibleIds.length;
  const someVisibleSelected =
    visibleSelectedIds.length > 0 && visibleSelectedIds.length < visibleIds.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  const unresolvedVisibleIds = useMemo(
    () =>
      filteredDetections
        .filter((d) => d.resolution === 'unresolved')
        .map((d) => d.id),
    [filteredDetections]
  );

  const highConfUnresolvedVisibleIds = useMemo(
    () =>
      filteredDetections
        .filter(
          (d) =>
            d.resolution === 'unresolved' &&
            (d.candidates[0]?.confidence ?? 0) >= 70
        )
        .map((d) => d.id),
    [filteredDetections]
  );

  const selectedList = useMemo(() => Array.from(selectedIds), [selectedIds]);
  const selectedUnlinkedCount = useMemo(
    () =>
      detections.filter((d) => selectedIds.has(d.id) && !d.linkedEvaluationId)
        .length,
    [detections, selectedIds]
  );

  const handleToggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const handleToggleRow = (scanId: string, shiftKey: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastClickedIdRef.current) {
        const startIdx = visibleIds.indexOf(lastClickedIdRef.current);
        const endIdx = visibleIds.indexOf(scanId);
        if (startIdx !== -1 && endIdx !== -1) {
          const [from, to] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
          const shouldSelect = !prev.has(scanId);
          for (let i = from; i <= to; i++) {
            if (shouldSelect) next.add(visibleIds[i]);
            else next.delete(visibleIds[i]);
          }
          lastClickedIdRef.current = scanId;
          return next;
        }
      }
      if (next.has(scanId)) next.delete(scanId);
      else next.add(scanId);
      lastClickedIdRef.current = scanId;
      return next;
    });
  };

  const handleBatchConfirm = () => {
    if (selectedList.length === 0) return;
    const { updatedDetections, updatedPlants } = bulkResolveDetections(
      selectedList,
      'confirmed'
    );
    setSelectedIds(new Set());
    setBatchFeedback({
      message: `Confirmed top candidate on ${updatedDetections} observation${updatedDetections === 1 ? '' : 's'} across ${updatedPlants} plant${updatedPlants === 1 ? '' : 's'}. Saved trials remain frozen.`,
    });
  };

  const handleBatchCorrect = () => {
    if (selectedList.length === 0) return;
    const targetName = getSpeciesById(batchSpeciesId).commonName;
    const { updatedDetections, updatedPlants } = bulkResolveDetections(
      selectedList,
      'corrected',
      batchSpeciesId
    );
    setSelectedIds(new Set());
    setBatchFeedback({
      message: `Corrected ${updatedDetections} observation${updatedDetections === 1 ? '' : 's'} to ${targetName} (${updatedPlants} plant${updatedPlants === 1 ? '' : 's'} updated). Original predictions preserved.`,
    });
  };

  const handleBatchMarkUnresolved = () => {
    if (selectedList.length === 0) return;
    const { updatedDetections } = bulkResolveDetections(selectedList, 'unresolved');
    setSelectedIds(new Set());
    setBatchFeedback({
      message: `Marked ${updatedDetections} observation${updatedDetections === 1 ? '' : 's'} as unresolved without changing confirmed plant profiles.`,
    });
  };

  const handleBatchLinkToModelLab = () => {
    if (selectedList.length === 0) return;
    const linked = bulkLinkDetectionsToEvaluation(selectedList);
    setSelectedIds(new Set());
    setBatchFeedback({
      message:
        linked > 0
          ? `Sent ${linked} observation${linked === 1 ? '' : 's'} to Model Lab evidence log.`
          : 'All selected observations were already linked in Model Lab.',
      showModelLabLink: true,
    });
  };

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

        {/* RIGHT: Detection Review Queue + High-Speed Bulk-Action Header */}
        <section className="mac-panel p-6 lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#DBDCD3]">
            <div>
              <h2 className="font-serif text-2xl font-medium text-[#1B261E]">
                Detection history
              </h2>
              <p className="text-xs text-[#556258] mt-0.5">
                Confirm, correct, or leave unresolved individually or in batch. Original predictions remain preserved for ML evaluation.
              </p>
            </div>
            <div className="text-xs text-[#556258] font-mono tabular-nums whitespace-nowrap">
              <span>{detections.length} total</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>{queueCounts.unresolved} unresolved</span>
            </div>
          </div>

          {detections.length > 0 && (
            <div className="pt-4 space-y-3">
              {/* Filter & Search Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <SegmentedControl
                  ariaLabel="Filter detections by resolution"
                  options={[
                    { value: 'all', label: `All (${queueCounts.all})` },
                    { value: 'unresolved', label: `Unresolved (${queueCounts.unresolved})` },
                    { value: 'confirmed', label: `Confirmed (${queueCounts.confirmed})` },
                    { value: 'corrected', label: `Corrected (${queueCounts.corrected})` },
                  ]}
                  value={queueFilter}
                  onChange={setQueueFilter}
                />

                <div className="relative flex-1 min-w-[180px] max-w-[260px]">
                  <Search
                    className="w-3.5 h-3.5 text-[#556258] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter plant, sample, species..."
                    aria-label="Filter plant observations"
                    className="mac-input w-full pl-8 pr-7 py-1.5 text-xs"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear filter"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[#556258] hover:text-[#1B261E] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              {/* High-Speed Bulk-Action Header */}
              <div
                role="region"
                aria-label="Bulk observation actions"
                className={`rounded-[10px] border px-3.5 py-3 space-y-2.5 transition-colors duration-150 ${
                  selectedList.length > 0
                    ? 'bg-[#EAF0E6] border-[#B8CBB4]'
                    : 'bg-[#F4F3EE] border-[#DBDCD3]'
                }`}
              >
                {/* Row 1: Selection controls & quick presets */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#1B261E] cursor-pointer select-none whitespace-nowrap">
                      <input
                        ref={selectAllRef}
                        type="checkbox"
                        checked={allVisibleSelected}
                        disabled={visibleIds.length === 0}
                        onChange={handleToggleSelectAllVisible}
                        aria-label="Select all visible observations"
                        className="w-4 h-4 accent-[#224434] cursor-pointer"
                      />
                      <span>Select all visible</span>
                    </label>

                    <span className="text-xs font-mono tabular-nums text-[#3F4E43] whitespace-nowrap">
                      {selectedList.length > 0 ? (
                        <strong className="text-[#1B261E]">
                          {selectedList.length} selected
                        </strong>
                      ) : (
                        '0 selected · Shift-click for range'
                      )}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={unresolvedVisibleIds.length === 0}
                      onClick={() => setSelectedIds(new Set(unresolvedVisibleIds))}
                      className="mac-button-secondary px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Select unresolved ({unresolvedVisibleIds.length})
                    </button>
                    <button
                      type="button"
                      disabled={highConfUnresolvedVisibleIds.length === 0}
                      onClick={() =>
                        setSelectedIds(new Set(highConfUnresolvedVisibleIds))
                      }
                      className="mac-button-secondary px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Select ≥70% ({highConfUnresolvedVisibleIds.length})
                    </button>
                    {selectedList.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedIds(new Set())}
                        className="px-2 py-1 rounded-md text-[11px] font-semibold text-[#556258] hover:text-[#1B261E] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                {/* Row 2: Batch confirmation, correction, and evidence actions */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#DBDCD3]">
                  <button
                    type="button"
                    disabled={selectedList.length === 0}
                    onClick={handleBatchConfirm}
                    className="mac-button-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      Confirm top{selectedList.length > 0 ? ` (${selectedList.length})` : ''}
                    </span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Batch species correction target"
                      value={batchSpeciesId}
                      onChange={(e) => setBatchSpeciesId(e.target.value)}
                      disabled={selectedList.length === 0}
                      className="mac-input px-2.5 py-1.5 text-xs font-medium min-w-[145px] disabled:opacity-50"
                    >
                      {SPECIES_REGISTRY.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.commonName}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={selectedList.length === 0}
                      onClick={handleBatchCorrect}
                      className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Apply correction</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={selectedList.length === 0}
                    onClick={handleBatchMarkUnresolved}
                    className="mac-button-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Mark unresolved</span>
                  </button>

                  <button
                    type="button"
                    disabled={selectedList.length === 0}
                    onClick={handleBatchLinkToModelLab}
                    className="mac-button-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <FlaskConical className="w-3.5 h-3.5 text-[#224434]" aria-hidden="true" />
                    <span>
                      Send to ML{selectedUnlinkedCount > 0 ? ` (${selectedUnlinkedCount})` : ''}
                    </span>
                  </button>
                </div>
              </div>

              {/* Last Batch Action Confirmation Strip */}
              {batchFeedback && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-[9px] bg-[#FCFBF8] border border-[#C6D7C2] text-xs text-[#224434]">
                  <p className="font-medium">{batchFeedback.message}</p>
                  <div className="flex items-center gap-3 shrink-0">
                    {batchFeedback.showModelLabLink && (
                      <button
                        type="button"
                        onClick={() => navigate('models')}
                        className="inline-flex items-center gap-1 font-semibold underline cursor-pointer whitespace-nowrap"
                      >
                        <span>Open Model Lab</span>
                        <ArrowRight className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setBatchFeedback(null)}
                      aria-label="Dismiss batch notice"
                      className="text-[#556258] hover:text-[#1B261E] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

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
          ) : filteredDetections.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm font-semibold text-[#1B261E]">
                No observations match this filter
              </p>
              <button
                type="button"
                onClick={() => {
                  setQueueFilter('all');
                  setSearchQuery('');
                }}
                className="mac-button-secondary px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#DBDCD3] mt-3">
              {filteredDetections.map((scan) => {
                const top = scan.candidates[0];
                const topSpecies = getSpeciesById(top?.speciesId ?? UNKNOWN_SPECIES_ID);
                const resolvedSp = scan.resolvedSpeciesId
                  ? getSpeciesById(scan.resolvedSpeciesId)
                  : null;
                const linkedPlant = plants.find((pl) => pl.id === scan.plantId);
                const lowConfidence = (top?.confidence ?? 0) < 70;
                const isSelected = selectedIds.has(scan.id);

                return (
                  <article
                    key={scan.id}
                    className={`py-4 px-2.5 -mx-2.5 rounded-[10px] transition-colors duration-150 ${
                      isSelected ? 'bg-[#EFF2EA]' : ''
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="pt-1 shrink-0">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onMouseDown={(e) => {
                            shiftPressedRef.current = e.shiftKey;
                          }}
                          onChange={() => {
                            const useShift = shiftPressedRef.current;
                            shiftPressedRef.current = false;
                            handleToggleRow(scan.id, useShift);
                          }}
                          aria-label={`Select observation ${scan.sampleId} for ${linkedPlant?.name ?? scan.plantNameAtCapture}`}
                          className="w-4 h-4 accent-[#224434] cursor-pointer"
                        />
                      </div>

                      <div className="flex-1 min-w-0 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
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
                              className="mac-button-primary px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                            >
                              Save correction & update plant
                            </button>
                            <button
                              type="button"
                              onClick={() => setCorrectingId(null)}
                              className="mac-button-secondary px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                            >
                              Cancel
                            </button>
                          </div>
                        )}

                        {/* Single-row action buttons */}
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => resolveDetection(scan.id, 'confirmed')}
                            className="mac-button-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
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
                            className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Correct species</span>
                          </button>

                          {scan.resolution !== 'unresolved' && (
                            <button
                              type="button"
                              onClick={() => resolveDetection(scan.id, 'unresolved')}
                              className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Mark unresolved</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => linkDetectionToEvaluation(scan.id)}
                            className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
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
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#224434] underline ml-auto cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <span>Open {linkedPlant.name} in Simulator</span>
                              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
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
