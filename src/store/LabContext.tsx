import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  CareInput,
  CareResult,
  CleaningDisposition,
  CleaningIssue,
  CleaningRecord,
  DetectionCandidate,
  DetectionRecord,
  EngineMode,
  FieldValidation,
  FrozenTrial,
  MlEvaluationRecord,
  PlantRecord,
  RuleVersion,
  ServiceAdapterStatus,
  ViewId,
} from '../types/lab';
import {
  buildFixtureForRule,
  createBlankInput,
  createDefaultInput,
  describeSpeciesChangeImpact,
  evaluateCare,
  getSpeciesById,
  INPUT_UNITS,
  UNKNOWN_SPECIES_ID,
} from '../engine/careEngine';
import {
  getEngineAdapterStatus,
  runThroughEngineAdapter,
} from '../engine/serviceAdapter';
import {
  hydrateLabStorage,
  persistKey,
  StorageNotice,
  triggerJsonDownload,
} from './storage';

const VALID_VIEWS: ViewId[] = [
  'datasets',
  'care-trials',
  'nutrition',
  'model-runs',
  'reference',
  'overview',
  'data-ops',
  'experiments',
  'ml-ops',
  'memory',
  'releases',
  'lab',
  'garden',
  'species',
  'botany',
  'states',
  'lens',
  'models',
  'log',
];

function readHashView(): ViewId {
  const raw = window.location.hash.replace(/^#/, '').split('?')[0] as ViewId;
  return VALID_VIEWS.includes(raw) ? raw : 'datasets';
}

interface LabContextValue {
  view: ViewId;
  navigate: (view: ViewId) => void;
  plants: PlantRecord[];
  activePlant: PlantRecord;
  setActivePlantId: (id: string) => void;
  ruleVersion: RuleVersion;
  setRuleVersion: (v: RuleVersion) => void;
  engineMode: EngineMode;
  setEngineMode: (mode: EngineMode) => void;
  adapterStatus: ServiceAdapterStatus;
  activeEvaluation: CareResult | null;
  updateActivePlantInput: (patch: Partial<CareInput>, source?: CareInput['inputSource']) => void;
  resetActivePlantInput: () => void;
  loadRuleFixtureInSimulator: (ruleId: string) => void;
  addPlant: (name: string, speciesId: string, startWithDefaults?: boolean) => PlantRecord;
  renamePlant: (plantId: string, newName: string) => void;
  deletePlant: (plantId: string) => void;
  updatePlantSpeciesDirect: (plantId: string, speciesId: string, confirmed: boolean) => void;
  trials: FrozenTrial[];
  saveTrialForActivePlant: () => FrozenTrial | null;
  updateTrialFieldValidation: (trialId: string, validation: Omit<FieldValidation, 'updatedAt'>) => void;
  exportTrialsJson: () => void;
  detections: DetectionRecord[];
  recordDetection: (params: {
    plantId: string;
    source: 'manual' | 'model';
    modelVersion: string;
    sampleId: string;
    captureContext: string;
    candidates: DetectionCandidate[];
  }) => DetectionRecord;
  resolveDetection: (
    detectionId: string,
    mode: 'confirmed' | 'corrected' | 'unresolved',
    chosenSpeciesId?: string
  ) => void;
  bulkResolveDetections: (
    detectionIds: string[],
    mode: 'confirmed' | 'corrected' | 'unresolved',
    chosenSpeciesId?: string
  ) => { updatedDetections: number; updatedPlants: number };
  evaluations: MlEvaluationRecord[];
  addEvaluation: (
    record: Omit<MlEvaluationRecord, 'id' | 'createdAt'>
  ) => MlEvaluationRecord;
  linkDetectionToEvaluation: (detectionId: string) => void;
  bulkLinkDetectionsToEvaluation: (detectionIds: string[]) => number;
  cleaningRecords: CleaningRecord[];
  addCleaningRecord: (
    sample: string,
    issue: CleaningIssue,
    note?: string,
    linkedDetectionId?: string | null
  ) => void;
  updateCleaningDisposition: (id: string, status: CleaningDisposition) => void;
  exportModelRecordsJson: () => void;
  notices: StorageNotice[];
  dismissNotice: (id: string) => void;
  tourOpen: boolean;
  openTour: () => void;
  closeTour: () => void;
  engineSheetOpen: boolean;
  setEngineSheetOpen: (open: boolean) => void;
  compareTargetTrialId: string;
  setCompareTargetTrialId: (id: string) => void;
}

const LabContext = createContext<LabContextValue | null>(null);

export const LabProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initial = useMemo(() => hydrateLabStorage(), []);

  const [view, setView] = useState<ViewId>(() => readHashView());
  const [plants, setPlants] = useState<PlantRecord[]>(initial.plants);
  const [activePlantId, setActivePlantIdState] = useState<string>(initial.activePlantId);
  const [trials, setTrials] = useState<FrozenTrial[]>(initial.trials);
  const [detections, setDetections] = useState<DetectionRecord[]>(initial.detections);
  const [evaluations, setEvaluations] = useState<MlEvaluationRecord[]>(initial.evaluations);
  const [cleaningRecords, setCleaningRecords] = useState<CleaningRecord[]>(
    initial.cleaningRecords
  );
  const [ruleVersion, setRuleVersionState] = useState<RuleVersion>(initial.ruleVersion);
  const [engineMode, setEngineMode] = useState<EngineMode>('local-simulation');
  const [notices, setNotices] = useState<StorageNotice[]>(initial.notices);
  const [tourOpen, setTourOpen] = useState(false);
  const [engineSheetOpen, setEngineSheetOpen] = useState(false);
  const [compareTargetTrialId, setCompareTargetTrialId] = useState<string>('current');

  const pushNotice = useCallback((notice: StorageNotice | null) => {
    if (!notice) return;
    setNotices((prev) => [notice, ...prev.slice(0, 4)]);
  }, []);

  const dismissNotice = useCallback((id: string) => {
    setNotices((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const navigate = useCallback((target: ViewId) => {
    setView(target);
    if (window.location.hash !== `#${target}`) {
      window.location.hash = target;
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onHash = () => setView(readHashView());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const activePlant = useMemo(() => {
    return plants.find((p) => p.id === activePlantId) ?? plants[0];
  }, [plants, activePlantId]);

  const setActivePlantId = useCallback(
    (id: string) => {
      setActivePlantIdState(id);
      pushNotice(persistKey('active', id));
    },
    [pushNotice]
  );

  const setRuleVersion = useCallback(
    (v: RuleVersion) => {
      setRuleVersionState(v);
      pushNotice(persistKey('ruleVersion', v));
    },
    [pushNotice]
  );

  const adapterStatus = useMemo(() => getEngineAdapterStatus(engineMode), [engineMode]);

  const activeEvaluation = useMemo(() => {
    const response = runThroughEngineAdapter(engineMode, activePlant.input, ruleVersion);
    return response.ok ? response.result : null;
  }, [engineMode, activePlant.input, ruleVersion]);

  const persistPlants = useCallback(
    (next: PlantRecord[]) => {
      setPlants(next);
      pushNotice(persistKey('garden', next));
    },
    [pushNotice]
  );

  const updateActivePlantInput = useCallback(
    (patch: Partial<CareInput>, source: CareInput['inputSource'] = 'manual') => {
      const now = new Date().toISOString();
      setPlants((prev) => {
        const next = prev.map((plant) =>
          plant.id === activePlant.id
            ? {
                ...plant,
                input: {
                  ...plant.input,
                  ...patch,
                  inputSource: source,
                  updatedAt: now,
                },
              }
            : plant
        );
        pushNotice(persistKey('garden', next));
        return next;
      });
    },
    [activePlant.id, pushNotice]
  );

  const resetActivePlantInput = useCallback(() => {
    const fresh = createDefaultInput(activePlant.speciesId);
    setPlants((prev) => {
      const next = prev.map((plant) =>
        plant.id === activePlant.id
          ? {
              ...plant,
              input: fresh,
            }
          : plant
      );
      pushNotice(persistKey('garden', next));
      return next;
    });
  }, [activePlant.id, activePlant.speciesId, pushNotice]);

  const loadRuleFixtureInSimulator = useCallback(
    (ruleId: string) => {
      const fixture = buildFixtureForRule(ruleId, activePlant.speciesId);
      setPlants((prev) => {
        const next = prev.map((plant) =>
          plant.id === activePlant.id
            ? {
                ...plant,
                input: fixture,
              }
            : plant
        );
        pushNotice(persistKey('garden', next));
        return next;
      });
      navigate('lab');
    },
    [activePlant.id, activePlant.speciesId, navigate, pushNotice]
  );

  const addPlant = useCallback(
    (name: string, speciesId: string, startWithDefaults = false): PlantRecord => {
      const now = new Date().toISOString();
      const confirmed = speciesId !== UNKNOWN_SPECIES_ID;
      const newPlant: PlantRecord = {
        id: `plant-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: name.trim(),
        isDemo: false,
        speciesId,
        speciesConfirmed: confirmed,
        unresolvedDetectionId: null,
        input: startWithDefaults
          ? createDefaultInput(speciesId)
          : createBlankInput(speciesId),
        createdAt: now,
        lastSpeciesChange: null,
      };
      const next = [...plants, newPlant];
      persistPlants(next);
      setActivePlantId(newPlant.id);
      return newPlant;
    },
    [plants, persistPlants, setActivePlantId]
  );

  const renamePlant = useCallback(
    (plantId: string, newName: string) => {
      const trimmed = newName.trim();
      if (!trimmed) return;
      const next = plants.map((p) => (p.id === plantId ? { ...p, name: trimmed } : p));
      persistPlants(next);
    },
    [plants, persistPlants]
  );

  const deletePlant = useCallback(
    (plantId: string) => {
      if (plants.length <= 1) return;
      const next = plants.filter((p) => p.id !== plantId);
      persistPlants(next);
      if (activePlantId === plantId && next[0]) {
        setActivePlantId(next[0].id);
      }
    },
    [plants, activePlantId, persistPlants, setActivePlantId]
  );

  const updatePlantSpeciesDirect = useCallback(
    (plantId: string, speciesId: string, confirmed: boolean) => {
      const target = plants.find((p) => p.id === plantId);
      if (!target) return;
      const impact = describeSpeciesChangeImpact(target.input, speciesId, ruleVersion);
      const next = plants.map((p) =>
        p.id === plantId
          ? {
              ...p,
              speciesId,
              speciesConfirmed: confirmed && speciesId !== UNKNOWN_SPECIES_ID,
              input: {
                ...p.input,
                speciesId,
                updatedAt: new Date().toISOString(),
              },
              lastSpeciesChange: impact,
            }
          : p
      );
      persistPlants(next);
    },
    [plants, ruleVersion, persistPlants]
  );

  const saveTrialForActivePlant = useCallback((): FrozenTrial | null => {
    const evalResp = runThroughEngineAdapter(engineMode, activePlant.input, ruleVersion);
    if (!evalResp.ok || !evalResp.result) return null;

    const now = new Date();
    const sp = getSpeciesById(activePlant.speciesId);
    const frozenInput: CareInput = { ...activePlant.input };
    const frozenResult: CareResult = {
      ...evalResp.result,
      missing: [...evalResp.result.missing],
      flags: [...evalResp.result.flags],
      trace: [...evalResp.result.trace],
      matchedRuleIds: [...evalResp.result.matchedRuleIds],
    };

    const trial: FrozenTrial = {
      id: `trial-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
      plantId: activePlant.id,
      plantNameSnapshot: activePlant.name,
      speciesIdSnapshot: sp.id,
      speciesNameSnapshot: sp.commonName,
      speciesConfirmedSnapshot: activePlant.speciesConfirmed,
      createdAt: now.toISOString(),
      dateLabel: now.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
      ruleVersion,
      engineSource: frozenResult.engineSource,
      units: { ...INPUT_UNITS },
      inputSnapshot: frozenInput,
      resultSnapshot: frozenResult,
      fieldValidation: {
        outcome: 'Pending',
        actualAction: '',
        actualAmountMl: '',
        actionTakenAt: '',
        observedFollowUp: '',
        updatedAt: now.toISOString(),
      },
    };

    const next = [trial, ...trials];
    setTrials(next);
    pushNotice(persistKey('logs', next));
    return trial;
  }, [engineMode, activePlant, ruleVersion, trials, pushNotice]);

  const updateTrialFieldValidation = useCallback(
    (trialId: string, validation: Omit<FieldValidation, 'updatedAt'>) => {
      const now = new Date().toISOString();
      const next = trials.map((t) =>
        t.id === trialId
          ? {
              ...t,
              fieldValidation: {
                ...validation,
                updatedAt: now,
              },
            }
          : t
      );
      setTrials(next);
      pushNotice(persistKey('logs', next));
    },
    [trials, pushNotice]
  );

  const exportTrialsJson = useCallback(() => {
    triggerJsonDownload('petey-care-trials.json', {
      schemaVersion: '2.0',
      exportedAt: new Date().toISOString(),
      app: 'Petey Plant Care Lab',
      trialCount: trials.length,
      trials,
    });
  }, [trials]);

  const recordDetection = useCallback(
    (params: {
      plantId: string;
      source: 'manual' | 'model';
      modelVersion: string;
      sampleId: string;
      captureContext: string;
      candidates: DetectionCandidate[];
    }): DetectionRecord => {
      const targetPlant = plants.find((p) => p.id === params.plantId) ?? activePlant;
      const sortedCandidates = [...params.candidates].sort(
        (a, b) => b.confidence - a.confidence
      );
      const record: DetectionRecord = {
        id: `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        plantId: targetPlant.id,
        plantNameAtCapture: targetPlant.name,
        source: params.source,
        modelVersion: params.modelVersion.trim(),
        sampleId: params.sampleId.trim(),
        captureContext: params.captureContext.trim(),
        candidates: sortedCandidates,
        createdAt: new Date().toISOString(),
        resolution: 'unresolved',
        resolvedSpeciesId: null,
        resolvedAt: null,
        impactSummary: null,
        linkedEvaluationId: null,
      };

      const nextDetections = [record, ...detections];
      setDetections(nextDetections);
      pushNotice(persistKey('scans', nextDetections));

      // Attach as unresolved reference WITHOUT modifying confirmed species or care advice!
      const nextPlants = plants.map((p) =>
        p.id === targetPlant.id
          ? {
              ...p,
              unresolvedDetectionId: record.id,
            }
          : p
      );
      persistPlants(nextPlants);

      return record;
    },
    [plants, activePlant, detections, persistPlants, pushNotice]
  );

  const resolveDetection = useCallback(
    (
      detectionId: string,
      mode: 'confirmed' | 'corrected' | 'unresolved',
      chosenSpeciesId?: string
    ) => {
      const scan = detections.find((d) => d.id === detectionId);
      if (!scan) return;
      const targetPlant = plants.find((p) => p.id === scan.plantId);
      const topCandidate = scan.candidates[0];
      const now = new Date().toISOString();

      if (mode === 'unresolved') {
        const nextDetections = detections.map((d) =>
          d.id === detectionId
            ? {
                ...d,
                resolution: 'unresolved' as const,
                resolvedSpeciesId: null,
                resolvedAt: null,
                impactSummary: [
                  'Left unresolved — the plant’s existing confirmed species and care profile remain untouched.',
                ],
              }
            : d
        );
        setDetections(nextDetections);
        pushNotice(persistKey('scans', nextDetections));
        return;
      }

      const finalSpeciesId =
        mode === 'confirmed'
          ? topCandidate?.speciesId ?? UNKNOWN_SPECIES_ID
          : chosenSpeciesId ?? topCandidate?.speciesId ?? UNKNOWN_SPECIES_ID;

      let impactSummary: string[] = [];
      if (targetPlant) {
        const matchedCand = scan.candidates.find((c) => c.speciesId === finalSpeciesId);
        const lensConfString =
          mode === 'confirmed' && matchedCand
            ? String(matchedCand.confidence)
            : mode === 'corrected'
              ? '100'
              : '';

        const impact = describeSpeciesChangeImpact(
          targetPlant.input,
          finalSpeciesId,
          ruleVersion
        );
        impactSummary = [
          ...impact.summaryPoints,
          'Previously saved trials retained their original frozen species and inputs.',
        ];

        const nextPlants = plants.map((p) =>
          p.id === targetPlant.id
            ? {
                ...p,
                speciesId: finalSpeciesId,
                speciesConfirmed: finalSpeciesId !== UNKNOWN_SPECIES_ID,
                unresolvedDetectionId:
                  p.unresolvedDetectionId === detectionId ? null : p.unresolvedDetectionId,
                input: {
                  ...p.input,
                  speciesId: finalSpeciesId,
                  lens: lensConfString,
                  updatedAt: now,
                },
                lastSpeciesChange: {
                  ...impact,
                  summaryPoints: impactSummary,
                },
              }
            : p
        );
        persistPlants(nextPlants);
      }

      const nextDetections = detections.map((d) =>
        d.id === detectionId
          ? {
              ...d,
              resolution: mode,
              resolvedSpeciesId: finalSpeciesId,
              resolvedAt: now,
              impactSummary,
            }
          : d
      );
      setDetections(nextDetections);
      pushNotice(persistKey('scans', nextDetections));
    },
    [detections, plants, ruleVersion, persistPlants, pushNotice]
  );

  const bulkResolveDetections = useCallback(
    (
      detectionIds: string[],
      mode: 'confirmed' | 'corrected' | 'unresolved',
      chosenSpeciesId?: string
    ): { updatedDetections: number; updatedPlants: number } => {
      const idSet = new Set(detectionIds);
      if (idSet.size === 0) return { updatedDetections: 0, updatedPlants: 0 };

      const matchedScans = detections.filter((d) => idSet.has(d.id));
      if (matchedScans.length === 0) return { updatedDetections: 0, updatedPlants: 0 };

      const now = new Date().toISOString();

      if (mode === 'unresolved') {
        const nextDetections = detections.map((d) =>
          idSet.has(d.id)
            ? {
                ...d,
                resolution: 'unresolved' as const,
                resolvedSpeciesId: null,
                resolvedAt: null,
                impactSummary: [
                  'Left unresolved in batch review — the plant’s existing confirmed species and care profile remain untouched.',
                ],
              }
            : d
        );
        setDetections(nextDetections);
        pushNotice(persistKey('scans', nextDetections));
        return { updatedDetections: matchedScans.length, updatedPlants: 0 };
      }

      // Process oldest-to-newest so if multiple selected observations target the same plant,
      // the newest observation determines the final confirmed plant profile while every scan records accurate impact.
      const plantMap = new Map<string, PlantRecord>(plants.map((p) => [p.id, p]));
      const touchedPlantIds = new Set<string>();
      const detectionUpdates = new Map<
        string,
        {
          resolution: 'confirmed' | 'corrected';
          resolvedSpeciesId: string;
          resolvedAt: string;
          impactSummary: string[];
        }
      >();

      const orderedScans = [...matchedScans].reverse();
      for (const scan of orderedScans) {
        const topCandidate = scan.candidates[0];
        const finalSpeciesId =
          mode === 'confirmed'
            ? topCandidate?.speciesId ?? UNKNOWN_SPECIES_ID
            : chosenSpeciesId ?? topCandidate?.speciesId ?? UNKNOWN_SPECIES_ID;

        const targetPlant = plantMap.get(scan.plantId);
        let impactSummary: string[] = [];

        if (targetPlant) {
          const matchedCand = scan.candidates.find((c) => c.speciesId === finalSpeciesId);
          const lensConfString =
            mode === 'confirmed' && matchedCand
              ? String(matchedCand.confidence)
              : mode === 'corrected'
                ? '100'
                : '';

          const impact = describeSpeciesChangeImpact(
            targetPlant.input,
            finalSpeciesId,
            ruleVersion
          );
          impactSummary = [
            ...impact.summaryPoints,
            'Previously saved trials retained their original frozen species and inputs.',
          ];

          plantMap.set(targetPlant.id, {
            ...targetPlant,
            speciesId: finalSpeciesId,
            speciesConfirmed: finalSpeciesId !== UNKNOWN_SPECIES_ID,
            unresolvedDetectionId:
              targetPlant.unresolvedDetectionId === scan.id
                ? null
                : targetPlant.unresolvedDetectionId,
            input: {
              ...targetPlant.input,
              speciesId: finalSpeciesId,
              lens: lensConfString,
              updatedAt: now,
            },
            lastSpeciesChange: {
              ...impact,
              summaryPoints: impactSummary,
            },
          });
          touchedPlantIds.add(targetPlant.id);
        }

        detectionUpdates.set(scan.id, {
          resolution: mode,
          resolvedSpeciesId: finalSpeciesId,
          resolvedAt: now,
          impactSummary,
        });
      }

      if (touchedPlantIds.size > 0) {
        const nextPlants = plants.map((p) => plantMap.get(p.id) ?? p);
        persistPlants(nextPlants);
      }

      const nextDetections = detections.map((d) => {
        const upd = detectionUpdates.get(d.id);
        return upd ? { ...d, ...upd } : d;
      });
      setDetections(nextDetections);
      pushNotice(persistKey('scans', nextDetections));

      return {
        updatedDetections: detectionUpdates.size,
        updatedPlants: touchedPlantIds.size,
      };
    },
    [detections, plants, ruleVersion, persistPlants, pushNotice]
  );

  const addEvaluation = useCallback(
    (record: Omit<MlEvaluationRecord, 'id' | 'createdAt'>): MlEvaluationRecord => {
      const nextItem: MlEvaluationRecord = {
        ...record,
        id: `eval-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
      };
      const next = [nextItem, ...evaluations];
      setEvaluations(next);
      pushNotice(persistKey('notes', next));
      return nextItem;
    },
    [evaluations, pushNotice]
  );

  const linkDetectionToEvaluation = useCallback(
    (detectionId: string) => {
      const scan = detections.find((d) => d.id === detectionId);
      if (!scan) return;
      const predicted = getSpeciesById(scan.candidates[0]?.speciesId ?? UNKNOWN_SPECIES_ID);
      const resolved = scan.resolvedSpeciesId ? getSpeciesById(scan.resolvedSpeciesId) : null;

      const evalRecord = addEvaluation({
        kind: 'annotated',
        modelRole: 'other',
        modelVersion: scan.modelVersion || 'manual-lens',
        checkpointVersion: '',
        datasetVersion: 'Field Lens capture',
        splitName: 'field-review',
        classCoverage: resolved
          ? `${predicted.commonName} -> ${resolved.commonName}`
          : predicted.commonName,
        decisionThreshold: '70% confirmation gate',
        sampleSize: '1',
        metric: scan.resolution === 'corrected' ? 'Label correction' : 'Detection verification',
        measuredResult:
          scan.resolution === 'corrected'
            ? `Predicted ${predicted.commonName} (${scan.candidates[0]?.confidence ?? 0}%), corrected to ${resolved?.commonName ?? 'Unresolved'}`
            : `Confirmed ${predicted.commonName} (${scan.candidates[0]?.confidence ?? 0}%)`,
        failureExample:
          scan.resolution === 'corrected'
            ? `${scan.sampleId}: predicted ${predicted.commonName} instead of ${resolved?.commonName}`
            : '',
        linkedDetectionId: scan.id,
        notes: `Linked from Detection Lens (${scan.sampleId}) for ${scan.plantNameAtCapture}. ${
          scan.captureContext || 'No capture notes.'
        }`,
      });

      const nextDetections = detections.map((d) =>
        d.id === detectionId ? { ...d, linkedEvaluationId: evalRecord.id } : d
      );
      setDetections(nextDetections);
      pushNotice(persistKey('scans', nextDetections));

      // If corrected, also queue a label-mismatch record in data cleaning
      if (scan.resolution === 'corrected') {
        const cleanItem: CleaningRecord = {
          id: `clean-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          sample: scan.sampleId,
          issue: 'Label mismatch',
          status: 'Corrected',
          linkedDetectionId: scan.id,
          note: `Lens predicted ${predicted.commonName}; corrected to ${resolved?.commonName}`,
          updatedAt: new Date().toISOString(),
        };
        const nextClean = [cleanItem, ...cleaningRecords];
        setCleaningRecords(nextClean);
        pushNotice(persistKey('records', nextClean));
      }

      navigate('models');
    },
    [detections, addEvaluation, cleaningRecords, navigate, pushNotice]
  );

  const bulkLinkDetectionsToEvaluation = useCallback(
    (detectionIds: string[]): number => {
      const idSet = new Set(detectionIds);
      const targets = detections.filter((d) => idSet.has(d.id) && !d.linkedEvaluationId);
      if (targets.length === 0) return 0;

      const now = new Date().toISOString();
      const newEvals: MlEvaluationRecord[] = [];
      const newCleanItems: CleaningRecord[] = [];
      const linkedEvalByDetectionId = new Map<string, string>();

      targets.forEach((scan, idx) => {
        const predicted = getSpeciesById(scan.candidates[0]?.speciesId ?? UNKNOWN_SPECIES_ID);
        const resolved = scan.resolvedSpeciesId ? getSpeciesById(scan.resolvedSpeciesId) : null;
        const evalId = `eval-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;

        newEvals.push({
          id: evalId,
          kind: 'annotated',
          modelRole: 'other',
          modelVersion: scan.modelVersion || 'manual-lens',
          checkpointVersion: '',
          datasetVersion: 'Field Lens batch capture',
          splitName: 'field-review',
          classCoverage: resolved
            ? `${predicted.commonName} -> ${resolved.commonName}`
            : predicted.commonName,
          decisionThreshold: '70% confirmation gate',
          sampleSize: '1',
          metric: scan.resolution === 'corrected' ? 'Label correction' : 'Detection verification',
          measuredResult:
            scan.resolution === 'corrected'
              ? `Predicted ${predicted.commonName} (${scan.candidates[0]?.confidence ?? 0}%), corrected to ${resolved?.commonName ?? 'Unresolved'}`
              : scan.resolution === 'confirmed'
                ? `Confirmed ${predicted.commonName} (${scan.candidates[0]?.confidence ?? 0}%)`
                : `Unresolved candidate ${predicted.commonName} (${scan.candidates[0]?.confidence ?? 0}%)`,
          failureExample:
            scan.resolution === 'corrected'
              ? `${scan.sampleId}: predicted ${predicted.commonName} instead of ${resolved?.commonName}`
              : '',
          linkedDetectionId: scan.id,
          notes: `Batch-linked from Detection Lens (${scan.sampleId}) for ${scan.plantNameAtCapture}. ${
            scan.captureContext || 'No capture notes.'
          }`,
          createdAt: now,
        });
        linkedEvalByDetectionId.set(scan.id, evalId);

        if (scan.resolution === 'corrected') {
          newCleanItems.push({
            id: `clean-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
            sample: scan.sampleId,
            issue: 'Label mismatch',
            status: 'Corrected',
            linkedDetectionId: scan.id,
            note: `Lens predicted ${predicted.commonName}; batch-corrected to ${resolved?.commonName}`,
            updatedAt: now,
          });
        }
      });

      const nextEvals = [...newEvals, ...evaluations];
      setEvaluations(nextEvals);
      pushNotice(persistKey('notes', nextEvals));

      if (newCleanItems.length > 0) {
        const nextClean = [...newCleanItems, ...cleaningRecords];
        setCleaningRecords(nextClean);
        pushNotice(persistKey('records', nextClean));
      }

      const nextDetections = detections.map((d) => {
        const linkedId = linkedEvalByDetectionId.get(d.id);
        return linkedId ? { ...d, linkedEvaluationId: linkedId } : d;
      });
      setDetections(nextDetections);
      pushNotice(persistKey('scans', nextDetections));

      return targets.length;
    },
    [detections, evaluations, cleaningRecords, pushNotice]
  );

  const addCleaningRecord = useCallback(
    (
      sample: string,
      issue: CleaningIssue,
      note = '',
      linkedDetectionId: string | null = null
    ) => {
      const trimmed = sample.trim();
      if (!trimmed) return;
      const now = new Date().toISOString();
      const existing = cleaningRecords.find((r) => r.sample === trimmed);
      const next = existing
        ? cleaningRecords.map((r) =>
            r.sample === trimmed
              ? { ...r, issue, note: note || r.note, status: 'Pending' as const, updatedAt: now }
              : r
          )
        : [
            {
              id: `clean-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              sample: trimmed,
              issue,
              status: 'Pending' as const,
              linkedDetectionId,
              note,
              updatedAt: now,
            },
            ...cleaningRecords,
          ];
      setCleaningRecords(next);
      pushNotice(persistKey('records', next));
    },
    [cleaningRecords, pushNotice]
  );

  const updateCleaningDisposition = useCallback(
    (id: string, status: CleaningDisposition) => {
      const now = new Date().toISOString();
      const next = cleaningRecords.map((r) =>
        r.id === id ? { ...r, status, updatedAt: now } : r
      );
      setCleaningRecords(next);
      pushNotice(persistKey('records', next));
    },
    [cleaningRecords, pushNotice]
  );

  const exportModelRecordsJson = useCallback(() => {
    triggerJsonDownload('petey-model-records.json', {
      schemaVersion: '2.0',
      exportedAt: new Date().toISOString(),
      app: 'Petey Plant Care Lab',
      evaluations,
      cleaningRecords,
    });
  }, [evaluations, cleaningRecords]);

  // Keep local helper available for quick evaluation tests
  void evaluateCare;

  const value: LabContextValue = {
    view,
    navigate,
    plants,
    activePlant,
    setActivePlantId,
    ruleVersion,
    setRuleVersion,
    engineMode,
    setEngineMode,
    adapterStatus,
    activeEvaluation,
    updateActivePlantInput,
    resetActivePlantInput,
    loadRuleFixtureInSimulator,
    addPlant,
    renamePlant,
    deletePlant,
    updatePlantSpeciesDirect,
    trials,
    saveTrialForActivePlant,
    updateTrialFieldValidation,
    exportTrialsJson,
    detections,
    recordDetection,
    resolveDetection,
    bulkResolveDetections,
    evaluations,
    addEvaluation,
    linkDetectionToEvaluation,
    bulkLinkDetectionsToEvaluation,
    cleaningRecords,
    addCleaningRecord,
    updateCleaningDisposition,
    exportModelRecordsJson,
    notices,
    dismissNotice,
    tourOpen,
    openTour: () => setTourOpen(true),
    closeTour: () => setTourOpen(false),
    engineSheetOpen,
    setEngineSheetOpen,
    compareTargetTrialId,
    setCompareTargetTrialId,
  };

  return <LabContext.Provider value={value}>{children}</LabContext.Provider>;
};

export function useLab(): LabContextValue {
  const ctx = useContext(LabContext);
  if (!ctx) throw new Error('useLab must be used inside LabProvider');
  return ctx;
}
