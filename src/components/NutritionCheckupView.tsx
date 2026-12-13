import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Droplets,
  FlaskConical,
  HelpCircle,
  History,
  Info,
  RefreshCw,
  Save,
  ShieldCheck,
  Sprout,
} from 'lucide-react';
import { useAuth } from '../store/AuthContext';
import { useLab } from '../store/LabContext';
import { usePlatform } from '../store/PlatformContext';
import { parseSafeJsonResponse } from '../lib/safeJsonFetch';
import { getBotanicalProfile } from '../engine/botanicalScience';
import { SPECIES_REGISTRY } from '../engine/careEngine';
import {
  evaluateNutritionCheckup,
  NUTRITION_DEMO_FIXTURES,
  NUTRITION_EVIDENCE_REGISTRY,
  NUTRITION_POLICY_VERSION,
  replayNutritionCases,
  type DrainageState,
  type FertilizerType,
  type FoliarObservation,
  type GrowthStage,
  type LabMeasurementMatrix,
  type LabRootZoneMeasurement,
  type LastFedState,
  type LightExposure,
  type MoistureTrend,
  type NutritionAction,
  type NutritionCheckupSnapshot,
  type NutritionDecision,
  type RootHistory,
  type SubstrateAgeCategory,
  type TriState,
} from '../engine/nutritionPolicy';
import { PageHeader } from './UiPrimitives';
import { DryDownProgressChart } from './DryDownProgressChart';

const Panel: React.FC<{
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}> = ({ title, subtitle, children }) => (
  <section className="wf-cartoon-card rounded-2xl p-5 sm:p-6 space-y-4">
    <div>
      <h3 className="type-card-title text-[#141E18]">{title}</h3>
      {subtitle && <p className="type-meta text-[#3B4940] mt-1 leading-relaxed">{subtitle}</p>}
    </div>
    {children}
  </section>
);

const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
}> = ({ icon, title, description }) => (
  <div className="wf-cartoon-card rounded-xl border-dashed border-[#C9CEC0] p-6 text-center space-y-2.5">
    <div className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-[#EAECE5]">
      {icon}
    </div>
    <h4 className="type-label text-[#141E18]">{title}</h4>
    <p className="type-body text-[#3B4940] max-w-md mx-auto">{description}</p>
  </div>
);

interface PersistedCheckupRow {
  id: string;
  plantInstanceId: string;
  speciesId: string;
  revisionNumber: number;
  dataOrigin: string;
  observedAt: string;
  snapshotJson: NutritionCheckupSnapshot;
  snapshotSha256: string;
  createdAt: string;
}

interface PersistedDecisionRow {
  id: string;
  checkupId: string;
  checkupRevision: number;
  policyVersion: string;
  evaluatedAt: string;
  action: NutritionAction;
  reasonCodesJson: string[];
  decisionJson: NutritionDecision;
  isReplay: boolean;
  createdAt: string;
}

interface PersistedInterventionRow {
  id: string;
  checkupId: string;
  decisionId: string | null;
  actionTaken: 'did_nothing' | 'adjusted_conditions' | 'fed' | 'unknown';
  performedAt: string;
  productLabelRef: string | null;
  concentrateMl: number | null;
  mixedVolumeMl: number | null;
  appliedSolutionMl: number | null;
  runoffMl: number | null;
  otherChanges: string;
  createdAt: string;
}

interface PersistedFollowupRow {
  id: string;
  checkupId: string;
  interventionId: string | null;
  observedAt: string;
  unobserved: boolean;
  newGrowthChange: 'improved' | 'unchanged' | 'declined' | 'unknown';
  tipBurnOrDecline: 'none' | 'mild' | 'worsened' | 'unknown';
  comparablePhotoRef: string | null;
  notes: string;
  createdAt: string;
}

type PersistenceStatus =
  | { kind: 'idle'; text: string }
  | { kind: 'unsaved'; text: string }
  | { kind: 'saving'; text: string }
  | { kind: 'saved'; text: string; receiptId: string }
  | { kind: 'error'; text: string };

function actionBadgeMeta(action: NutritionAction): {
  label: string;
  classes: string;
  icon: React.FC<{ className?: string }>;
} {
  switch (action) {
    case 'FIX_CONDITIONS_FIRST':
      return {
        label: 'Fix conditions first',
        classes: 'bg-[#FBE4DF] border-[#E4B4AB] text-[#8F241E]',
        icon: AlertTriangle,
      };
    case 'CHECK_SALTS':
      return {
        label: 'Check soluble salts',
        classes: 'bg-[#FAF0D7] border-[#E0C88F] text-[#7A520B]',
        icon: AlertTriangle,
      };
    case 'HOLD_FEED':
      return {
        label: 'Hold fertilizer',
        classes: 'bg-[#EAECE5] border-[#C9CEC0] text-[#2D3D33]',
        icon: ShieldCheck,
      };
    case 'CHECK_FEED_HISTORY':
      return {
        label: 'Check feed history',
        classes: 'bg-[#EEF3FA] border-[#C4D4EB] text-[#1F4B7A]',
        icon: History,
      };
    case 'NEED_MORE_INFO':
      return {
        label: 'Need one more check',
        classes: 'bg-[#EEF3FA] border-[#C4D4EB] text-[#1F4B7A]',
        icon: HelpCircle,
      };
    case 'FEED_PER_LABEL':
      return {
        label: 'Feed per product label',
        classes: 'bg-[#E3ECE0] border-[#B4C8AE] text-[#1E4332]',
        icon: CheckCircle2,
      };
  }
}

function createBlankSnapshot(specimenId: string, speciesId: string, speciesConfirmed: boolean): NutritionCheckupSnapshot {
  const nowIso = new Date().toISOString();
  return {
    specimenId,
    dataOrigin: 'observed',
    observedAtIso: nowIso,
    supply: {
      lastFedState: 'unknown',
      lastFedAtIso: null,
      fertilizerType: 'unknown',
      activeStarterOrControlledRelease: 'unknown',
      repottedRecently: 'unknown',
      repottedAtIso: null,
      productLabel: {
        verifiedIndoorAppropriate: false,
        labelRef: null,
        recommendedIntervalDays: null,
      },
    },
    access: {
      drainageState: 'unknown',
      moistureTrend: 'unknown',
      rootHistory: 'uninspected',
      saltCrustOnSurface: 'unknown',
      leafTipBurn: 'unknown',
      lightLevel: 'unknown',
      substrateAgeCategory: 'unknown',
      potVolumeL: null,
      rootDepthCm: null,
      labMeasurements: [],
    },
    demand: {
      speciesId: speciesId || 'golden-pothos',
      speciesConfirmed,
      growthStage: 'unknown',
      foliarSymptoms: ['none'],
      photoOnlyYellowing: false,
    },
    notes: '',
  };
}

function toLocalDateInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

export const NutritionCheckupView: React.FC = () => {
  const { user, getIdToken, signInWithGoogle } = useAuth();
  const { navigate } = useLab();
  const { overview, refreshPlatform } = usePlatform();

  const serverSpecimens = overview?.plants ?? [];

  // Selected target: either a real server plantInstanceId or a demo fixture id
  const [selectedMode, setSelectedMode] = useState<'specimen' | 'demo'>(() =>
    serverSpecimens.length > 0 ? 'specimen' : 'demo'
  );
  const [selectedSpecimenId, setSelectedSpecimenId] = useState<string>(
    () => serverSpecimens[0]?.id ?? ''
  );
  const [selectedDemoId, setSelectedDemoId] = useState<string>(NUTRITION_DEMO_FIXTURES[0].id);

  // Checkup form state
  const [snapshot, setSnapshot] = useState<NutritionCheckupSnapshot>(() =>
    NUTRITION_DEMO_FIXTURES[0].snapshot
  );
  const [evaluatedAtIso, setEvaluatedAtIso] = useState<string>(
    () => NUTRITION_DEMO_FIXTURES[0].evaluatedAtIso
  );

  // Persistence & server case history
  const [saveStatus, setSaveStatus] = useState<PersistenceStatus>({
    kind: 'idle',
    text: 'Demo preview only — sign in and choose a registered specimen for durable Lab saves.',
  });
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [checkups, setCheckups] = useState<PersistedCheckupRow[]>([]);
  const [decisions, setDecisions] = useState<PersistedDecisionRow[]>([]);
  const [interventions, setInterventions] = useState<PersistedInterventionRow[]>([]);
  const [followups, setFollowups] = useState<PersistedFollowupRow[]>([]);

  // Active checkup ID for logging interventions / follow-ups / replay
  const [activeCheckupId, setActiveCheckupId] = useState<string | null>(null);
  const [activeDecisionId, setActiveDecisionId] = useState<string | null>(null);

  // Disclosure toggles
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // Intervention form state
  const [actionTaken, setActionTaken] = useState<'did_nothing' | 'adjusted_conditions' | 'fed' | 'unknown'>('did_nothing');
  const [interventionDate, setInterventionDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [interventionLabelRef, setInterventionLabelRef] = useState('');
  const [concentrateMl, setConcentrateMl] = useState('');
  const [mixedVolumeMl, setMixedVolumeMl] = useState('');
  const [appliedSolutionMl, setAppliedSolutionMl] = useState('');
  const [runoffMl, setRunoffMl] = useState('');
  const [otherChanges, setOtherChanges] = useState('');
  const [interventionStatus, setInterventionStatus] = useState<PersistenceStatus | null>(null);

  // Follow-up form state
  const [followupDate, setFollowupDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [followupUnobserved, setFollowupUnobserved] = useState(false);
  const [followupGrowth, setFollowupGrowth] = useState<'improved' | 'unchanged' | 'declined' | 'unknown'>('unknown');
  const [followupTipBurn, setFollowupTipBurn] = useState<'none' | 'mild' | 'worsened' | 'unknown'>('none');
  const [followupPhotoRef, setFollowupPhotoRef] = useState('');
  const [followupNotes, setFollowupNotes] = useState('');
  const [followupStatus, setFollowupStatus] = useState<PersistenceStatus | null>(null);

  // Lab measurement entry state (Advanced drawer)
  const [labMatrix, setLabMatrix] = useState<LabMeasurementMatrix>('runoff');
  const [labEc, setLabEc] = useState('');
  const [labPh, setLabPh] = useState('');
  const [labCalibrated, setLabCalibrated] = useState(true);

  // Replay output summary
  const [replayNotice, setReplayNotice] = useState<string | null>(null);

  // Quick register pilot specimen helper
  const [registeringSpecimen, setRegisteringSpecimen] = useState(false);

  // Sync default specimen selection when overview loads
  useEffect(() => {
    if (selectedMode === 'specimen' && !selectedSpecimenId && serverSpecimens.length > 0) {
      const first = serverSpecimens[0];
      setSelectedSpecimenId(first.id);
      setSnapshot(createBlankSnapshot(first.id, first.speciesId, first.speciesId !== 'unknown-species'));
      setEvaluatedAtIso(new Date().toISOString());
    }
  }, [selectedMode, selectedSpecimenId, serverSpecimens]);

  // Pure live preview evaluation (always deterministic, never mutates stored history)
  const liveDecision: NutritionDecision = useMemo(() => {
    try {
      return evaluateNutritionCheckup(snapshot, evaluatedAtIso, NUTRITION_POLICY_VERSION);
    } catch {
      return evaluateNutritionCheckup(
        snapshot,
        new Date().toISOString(),
        NUTRITION_POLICY_VERSION
      );
    }
  }, [snapshot, evaluatedAtIso]);

  const botanicalProfile = useMemo(
    () => getBotanicalProfile(snapshot.demand.speciesId),
    [snapshot.demand.speciesId]
  );

  const activeSpecimen = useMemo(
    () =>
      selectedMode === 'specimen'
        ? serverSpecimens.find((p) => p.id === selectedSpecimenId) ?? null
        : null,
    [selectedMode, serverSpecimens, selectedSpecimenId]
  );

  const specimenTelemetry = useMemo(
    () =>
      selectedMode === 'specimen' && selectedSpecimenId
        ? (overview?.telemetry ?? []).filter((t) => t.plantInstanceId === selectedSpecimenId)
        : [],
    [selectedMode, selectedSpecimenId, overview?.telemetry]
  );

  const loadSpecimenCases = useCallback(
    async (plantInstanceId: string) => {
      if (!user || !plantInstanceId) return;
      setLoadingHistory(true);
      setHistoryError(null);
      try {
        const token = await getIdToken();
        const res = await fetch(
          `/api/nutrition/specimens/${encodeURIComponent(plantInstanceId)}/cases`,
          {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          }
        );
        const parsed = await parseSafeJsonResponse<{
          ok?: boolean;
          error?: string;
          checkups?: PersistedCheckupRow[];
          decisions?: PersistedDecisionRow[];
          interventions?: PersistedInterventionRow[];
          followups?: PersistedFollowupRow[];
        }>(res);
        if (!parsed.ok) {
          setHistoryError(`${parsed.code}: ${parsed.error}`);
          return;
        }
        const body = parsed.data;
        if (!res.ok || !body.ok) {
          setHistoryError(body.error ?? `Failed to load cases (HTTP ${res.status}).`);
          return;
        }
        const loadedCheckups = body.checkups ?? [];
        const loadedDecisions = body.decisions ?? [];
        setCheckups(loadedCheckups);
        setDecisions(loadedDecisions);
        setInterventions(body.interventions ?? []);
        setFollowups(body.followups ?? []);
        if (loadedCheckups[0]) {
          setActiveCheckupId(loadedCheckups[0].id);
          const matchingDec = loadedDecisions.find((d) => d.checkupId === loadedCheckups[0].id);
          setActiveDecisionId(matchingDec?.id ?? null);
        } else {
          setActiveCheckupId(null);
          setActiveDecisionId(null);
        }
      } catch (err) {
        setHistoryError(err instanceof Error ? err.message : 'Network error loading nutrition history.');
      } finally {
        setLoadingHistory(false);
      }
    },
    [user, getIdToken]
  );

  useEffect(() => {
    if (selectedMode === 'specimen' && selectedSpecimenId && user) {
      void loadSpecimenCases(selectedSpecimenId);
    }
  }, [selectedMode, selectedSpecimenId, user, loadSpecimenCases]);

  const handleSelectDemo = (demoId: string) => {
    const fixture = NUTRITION_DEMO_FIXTURES.find((f) => f.id === demoId) ?? NUTRITION_DEMO_FIXTURES[0];
    setSelectedMode('demo');
    setSelectedDemoId(fixture.id);
    setSnapshot(fixture.snapshot);
    setEvaluatedAtIso(fixture.evaluatedAtIso);
    setActiveCheckupId(null);
    setActiveDecisionId(null);
    setReplayNotice(null);
    setSaveStatus({
      kind: 'idle',
      text: 'Demo fixture loaded (synthetic · preview only — excluded from field evidence).',
    });
  };

  const handleSelectSpecimen = (plantInstanceId: string) => {
    const spec = serverSpecimens.find((p) => p.id === plantInstanceId);
    if (!spec) return;
    setSelectedMode('specimen');
    setSelectedSpecimenId(spec.id);
    const nowIso = new Date().toISOString();
    const blank = createBlankSnapshot(spec.id, spec.speciesId, spec.speciesId !== 'unknown-species');
    setSnapshot({
      ...blank,
      access: {
        ...blank.access,
        drainageState: spec.hasDrainageHole ? 'open_drainage' : 'no_drainage',
        potVolumeL: spec.potVolumeL ?? null,
      },
    });
    setEvaluatedAtIso(nowIso);
    setReplayNotice(null);
    setSaveStatus({
      kind: 'unsaved',
      text: user
        ? 'Unsaved checkup — save to Lab to create an immutable snapshot and server receipt.'
        : 'Sign in with Google to save checkups to PostgreSQL.',
    });
  };

  const handleQuickRegisterPilotSpecimen = async (speciesId: 'golden-pothos' | 'snake-plant') => {
    if (!user) return;
    setRegisteringSpecimen(true);
    setHistoryError(null);
    try {
      const token = await getIdToken();
      const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
      const code = speciesId === 'golden-pothos' ? `POTHOS-${suffix}` : `SNAKE-${suffix}`;
      const res = await fetch('/api/platform/plants', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          instanceCode: code,
          speciesId,
          domain: 'indoor',
          potVolumeL: speciesId === 'golden-pothos' ? 2.5 : 1.8,
          potHeightCm: 15,
          hasDrainageHole: true,
          substrateMix: speciesId === 'golden-pothos' ? 'chunky-aroid' : 'gritty-succulent',
          carbonMaterial: 'none',
          hasBottomStoneLayer: false,
          notes: 'Registered from Care Trials → Nutrition checkup.',
        }),
      });
      const parsed = await parseSafeJsonResponse<{
        ok?: boolean;
        plant?: { id: string; speciesId: string };
        error?: string;
      }>(res);
      if (!parsed.ok) {
        setHistoryError(`${parsed.code}: ${parsed.error}`);
        return;
      }
      const body = parsed.data;
      if (!res.ok || !body.ok || !body.plant) {
        setHistoryError(body.error ?? 'Could not register specimen.');
        return;
      }
      await refreshPlatform();
      setSelectedMode('specimen');
      setSelectedSpecimenId(body.plant.id);
      setSnapshot(createBlankSnapshot(body.plant.id, body.plant.speciesId, true));
      setEvaluatedAtIso(new Date().toISOString());
      setSaveStatus({
        kind: 'unsaved',
        text: `Registered specimen ${code}. Complete the 45-second checkup and save to Lab.`,
      });
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Network error registering specimen.');
    } finally {
      setRegisteringSpecimen(false);
    }
  };

  const updateSnapshot = (updater: (prev: NutritionCheckupSnapshot) => NutritionCheckupSnapshot) => {
    setSnapshot((prev) => updater(prev));
    if (selectedMode === 'specimen') {
      setSaveStatus({
        kind: 'unsaved',
        text: 'Unsaved edits — click "Save checkup to Lab" for a durable PostgreSQL receipt.',
      });
    }
  };

  const handleSaveCheckup = async () => {
    if (selectedMode !== 'specimen' || !selectedSpecimenId) {
      setSaveStatus({
        kind: 'error',
        text: 'Demo fixtures are preview-only. Choose or register a real Lab specimen to save.',
      });
      return;
    }
    if (!user) {
      setSaveStatus({
        kind: 'error',
        text: 'Sign in with Google before saving durable checkup records.',
      });
      return;
    }

    setSaveStatus({ kind: 'saving', text: 'Saving checkup snapshot and evaluating policy on server…' });
    const nowIso = new Date().toISOString();
    const idempotencyKey = `chk-${selectedSpecimenId}-${Date.now()}`;
    try {
      const token = await getIdToken();
      const res = await fetch('/api/nutrition/checkups', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          plantInstanceId: selectedSpecimenId,
          snapshot: { ...snapshot, specimenId: selectedSpecimenId, observedAtIso: nowIso },
          evaluatedAtIso: nowIso,
          policyVersion: NUTRITION_POLICY_VERSION,
        }),
      });
      const parsed = await parseSafeJsonResponse<{
        ok?: boolean;
        error?: string;
        receiptId?: string;
        checkup?: PersistedCheckupRow;
        decision?: PersistedDecisionRow;
      }>(res);
      if (!parsed.ok) {
        setSaveStatus({
          kind: 'error',
          text: `${parsed.code}: ${parsed.error} Checkup was NOT persisted.`,
        });
        return;
      }
      const body = parsed.data;
      if (!res.ok || !body.ok || !body.checkup || !body.decision) {
        setSaveStatus({
          kind: 'error',
          text: body.error ?? `Save failed (HTTP ${res.status}). Checkup was NOT persisted.`,
        });
        return;
      }
      setEvaluatedAtIso(nowIso);
      setActiveCheckupId(body.checkup.id);
      setActiveDecisionId(body.decision.id);
      setSaveStatus({
        kind: 'saved',
        receiptId: body.receiptId ?? body.checkup.id,
        text: `Saved to Lab · receipt ${body.receiptId ?? body.checkup.id} (rev ${body.checkup.revisionNumber})`,
      });
      await loadSpecimenCases(selectedSpecimenId);
    } catch (err) {
      setSaveStatus({
        kind: 'error',
        text: `Network failure: ${err instanceof Error ? err.message : 'could not reach server'}. Draft kept on screen.`,
      });
    }
  };

  const handleSaveIntervention = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedMode === 'demo' || !activeCheckupId || !user) {
      setInterventionStatus({
        kind: 'error',
        text: 'Save a checkup for a registered specimen while signed in before logging durable interventions.',
      });
      return;
    }
    setInterventionStatus({ kind: 'saving', text: 'Saving intervention record…' });
    try {
      const token = await getIdToken();
      const performedAtIso = new Date(`${interventionDate}T12:00:00.000Z`).toISOString();
      const res = await fetch('/api/nutrition/interventions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': `int-${activeCheckupId}-${Date.now()}`,
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          checkupId: activeCheckupId,
          decisionId: activeDecisionId,
          actionTaken,
          performedAtIso,
          productLabelRef: interventionLabelRef.trim() || null,
          concentrateMl: concentrateMl === '' ? null : Number(concentrateMl),
          mixedVolumeMl: mixedVolumeMl === '' ? null : Number(mixedVolumeMl),
          appliedSolutionMl: appliedSolutionMl === '' ? null : Number(appliedSolutionMl),
          runoffMl: runoffMl === '' ? null : Number(runoffMl),
          otherChanges,
        }),
      });
      const parsed = await parseSafeJsonResponse<{
        ok?: boolean;
        error?: string;
        receiptId?: string;
      }>(res);
      if (!parsed.ok) {
        setInterventionStatus({
          kind: 'error',
          text: `${parsed.code}: ${parsed.error}`,
        });
        return;
      }
      const body = parsed.data;
      if (!res.ok || !body.ok) {
        setInterventionStatus({
          kind: 'error',
          text: body.error ?? `Intervention save failed (HTTP ${res.status}).`,
        });
        return;
      }
      setInterventionStatus({
        kind: 'saved',
        receiptId: body.receiptId ?? '',
        text: `Saved intervention · receipt ${body.receiptId ?? 'ok'}`,
      });
      setOtherChanges('');
      await loadSpecimenCases(selectedSpecimenId);
    } catch (err) {
      setInterventionStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Network error saving intervention.',
      });
    }
  };

  const handleSaveFollowup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedMode === 'demo' || !activeCheckupId || !user) {
      setFollowupStatus({
        kind: 'error',
        text: 'Save a checkup for a registered specimen while signed in before logging durable follow-ups.',
      });
      return;
    }
    setFollowupStatus({ kind: 'saving', text: 'Saving follow-up observation…' });
    try {
      const token = await getIdToken();
      const observedAtIso = new Date(`${followupDate}T12:00:00.000Z`).toISOString();
      const latestInter = interventions.find((i) => i.checkupId === activeCheckupId);
      const res = await fetch('/api/nutrition/followups', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': `fup-${activeCheckupId}-${Date.now()}`,
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          checkupId: activeCheckupId,
          interventionId: latestInter?.id ?? null,
          observedAtIso,
          unobserved: followupUnobserved,
          newGrowthChange: followupUnobserved ? 'unknown' : followupGrowth,
          tipBurnOrDecline: followupUnobserved ? 'unknown' : followupTipBurn,
          comparablePhotoRef: followupPhotoRef.trim() || null,
          notes: followupNotes,
        }),
      });
      const parsed = await parseSafeJsonResponse<{
        ok?: boolean;
        error?: string;
        receiptId?: string;
      }>(res);
      if (!parsed.ok) {
        setFollowupStatus({
          kind: 'error',
          text: `${parsed.code}: ${parsed.error}`,
        });
        return;
      }
      const body = parsed.data;
      if (!res.ok || !body.ok) {
        setFollowupStatus({
          kind: 'error',
          text: body.error ?? `Follow-up save failed (HTTP ${res.status}).`,
        });
        return;
      }
      setFollowupStatus({
        kind: 'saved',
        receiptId: body.receiptId ?? '',
        text: `Saved follow-up · receipt ${body.receiptId ?? 'ok'}`,
      });
      setFollowupNotes('');
      await loadSpecimenCases(selectedSpecimenId);
    } catch (err) {
      setFollowupStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Network error saving follow-up.',
      });
    }
  };

  const handleReplay = async (checkupId?: string) => {
    setReplayNotice(null);
    if (selectedMode === 'demo' || !checkupId || !user) {
      const summary = replayNutritionCases(
        [
          {
            caseId: selectedDemoId,
            snapshot,
            evaluatedAtIso,
            previousPolicyVersion: liveDecision.policyVersion,
            previousAction: liveDecision.action,
          },
        ],
        NUTRITION_POLICY_VERSION
      );
      setReplayNotice(
        `Deterministic local replay (${NUTRITION_POLICY_VERSION}): ${summary.unchangedCount}/${summary.totalCases} unchanged · action = ${summary.results[0]?.replayedAction}.`
      );
      return;
    }

    try {
      const token = await getIdToken();
      const res = await fetch(`/api/nutrition/checkups/${encodeURIComponent(checkupId)}/replay`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ policyVersion: NUTRITION_POLICY_VERSION }),
      });
      const parsed = await parseSafeJsonResponse<{
        ok?: boolean;
        error?: string;
        changed?: boolean;
        replayedDecision?: PersistedDecisionRow;
      }>(res);
      if (!parsed.ok) {
        setReplayNotice(`${parsed.code}: ${parsed.error}`);
        return;
      }
      const body = parsed.data;
      if (!res.ok || !body.ok || !body.replayedDecision) {
        setReplayNotice(body.error ?? `Replay failed (HTTP ${res.status}).`);
        return;
      }
      setReplayNotice(
        `Appended replay decision ${body.replayedDecision.id} (${body.replayedDecision.policyVersion}): ${body.replayedDecision.action} (${body.changed ? 'changed from prior' : 'matched prior decision'}; original decision preserved).`
      );
      await loadSpecimenCases(selectedSpecimenId);
    } catch (err) {
      setReplayNotice(err instanceof Error ? err.message : 'Network error during replay.');
    }
  };

  const handleAddLabMeasurement = () => {
    const ecNum = labEc.trim() === '' ? null : Number(labEc);
    const phNum = labPh.trim() === '' ? null : Number(labPh);
    if (ecNum === null && phNum === null) return;
    const item: LabRootZoneMeasurement = {
      id: `m-${snapshot.access.labMeasurements.length + 1}`,
      matrix: labMatrix,
      ecMsCm: ecNum !== null && Number.isFinite(ecNum) ? ecNum : null,
      ph: phNum !== null && Number.isFinite(phNum) ? phNum : null,
      calibrated: labCalibrated,
      measuredAtIso: evaluatedAtIso,
      provenance: 'measured',
    };
    updateSnapshot((prev) => ({
      ...prev,
      access: {
        ...prev.access,
        labMeasurements: [...prev.access.labMeasurements, item],
      },
    }));
    setLabEc('');
    setLabPh('');
  };

  const badge = actionBadgeMeta(liveDecision.action);
  const BadgeIcon = badge.icon;

  const citedReferences = NUTRITION_EVIDENCE_REGISTRY.filter((ref) =>
    liveDecision.evidenceIds.includes(ref.id)
  );

  return (
    <div className="space-y-6" data-testid="nutrition-checkup-view">
      <PageHeader
        kicker="Care Trials · Root-Zone Nutrition"
        title="45-Second Root-Zone Nutrition Checkup"
        description="Prevent unnecessary feeding by checking drainage, moisture, light, growth, and fertilizer history first. Never guesses NPK doses from a photo."
        action={
          <div className="flex flex-wrap items-center gap-2.5">
            {!user && (
              <button
                type="button"
                onClick={signInWithGoogle}
                className="wf-cartoon-card mac-button-primary inline-flex items-center justify-center px-4 py-2.5 rounded-xl type-label cursor-pointer whitespace-nowrap"
              >
                Sign in for durable Lab saves
              </button>
            )}
            <button
              type="button"
              onClick={() => handleReplay(activeCheckupId ?? undefined)}
              className="wf-cartoon-card mac-button-primary inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl type-label cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Replay ({NUTRITION_POLICY_VERSION})</span>
            </button>
          </div>
        }
      />

      {/* Specimen & Demo Fixture Selector */}
      <Panel
        title="1. Choose a specimen or synthetic demo case"
        subtitle="Real specimens save durably to PostgreSQL when signed in. Synthetic demo fixtures stay strictly isolated from field evidence."
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label
              htmlFor="nutrition-specimen-select"
              className="block type-label text-[#29362E]"
            >
              Registered Lab specimen (PostgreSQL)
            </label>
            {serverSpecimens.length > 0 ? (
              <select
                id="nutrition-specimen-select"
                value={selectedMode === 'specimen' ? selectedSpecimenId : ''}
                onChange={(e) => {
                  if (e.target.value) handleSelectSpecimen(e.target.value);
                }}
                className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3.5 py-2.5 type-label font-normal text-[#141E18]"
              >
                <option value="">Select a registered specimen…</option>
                {serverSpecimens.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.instanceCode} · {p.speciesId} ({p.hasDrainageHole ? 'drained' : 'no drain'})
                  </option>
                ))}
              </select>
            ) : (
              <div className="rounded-xl border-2 border-dashed border-[#C9CEC0] bg-[#FAF9F5] p-3.5 type-body text-[#3B4940] space-y-2.5">
                <p>No registered physical specimens in PostgreSQL yet.</p>
                {user ? (
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      disabled={registeringSpecimen}
                      onClick={() => handleQuickRegisterPilotSpecimen('golden-pothos')}
                      className="wf-cartoon-card mac-button-primary inline-flex items-center justify-center px-4 py-2 rounded-xl type-label cursor-pointer whitespace-nowrap"
                    >
                      + Register Golden Pothos
                    </button>
                    <button
                      type="button"
                      disabled={registeringSpecimen}
                      onClick={() => handleQuickRegisterPilotSpecimen('snake-plant')}
                      className="wf-cartoon-card mac-button-primary inline-flex items-center justify-center px-4 py-2 rounded-xl type-label cursor-pointer whitespace-nowrap"
                    >
                      + Register Snake Plant
                    </button>
                  </div>
                ) : (
                  <p>Sign in with Google to register physical specimens, or test with the demo fixtures on the right.</p>
                )}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <label
              htmlFor="nutrition-demo-select"
              className="block type-label text-[#29362E]"
            >
              Isolated demo fixtures (synthetic · preview only)
            </label>
            <select
              id="nutrition-demo-select"
              value={selectedMode === 'demo' ? selectedDemoId : ''}
              onChange={(e) => {
                if (e.target.value) handleSelectDemo(e.target.value);
              }}
              className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3.5 py-2.5 type-label font-normal text-[#141E18]"
            >
              <option value="">Load a synthetic demo case…</option>
              {NUTRITION_DEMO_FIXTURES.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
            <p className="type-meta text-[#3B4940] leading-relaxed">
              Demo cases are tagged <code className="type-data font-semibold">dataOrigin: synthetic</code> and never count as household field evidence.
            </p>
          </div>
        </div>
      </Panel>

      {/* Main Two-Column Checkup + Decision Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: 6 Plain-Language Questions */}
        <div className="lg:col-span-7 space-y-4">
          <Panel
            title="2. 45-second checkup (6 plain-language questions)"
            subtitle="Pick 'Not sure' whenever you haven't verified an item — missing answers fail safely rather than guessing."
          >
            <div className="space-y-6">
              {/* Q1: Species confirmation */}
              <fieldset className="space-y-2.5">
                <legend className="type-label text-[#141E18]">
                  1. Which plant is this, and is the species confirmed?
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <select
                    aria-label="Species"
                    value={snapshot.demand.speciesId}
                    onChange={(e) =>
                      updateSnapshot((prev) => ({
                        ...prev,
                        demand: {
                          ...prev.demand,
                          speciesId: e.target.value,
                          speciesConfirmed:
                            e.target.value !== 'unknown-species' ? prev.demand.speciesConfirmed : false,
                        },
                      }))
                    }
                    className="rounded-xl border-2 border-[#D4D7CC] bg-white px-3.5 py-2.5 type-label font-normal text-[#141E18]"
                  >
                    <option value="golden-pothos">Golden Pothos (Pilot prior)</option>
                    <option value="snake-plant">Snake Plant (Pilot prior)</option>
                    {SPECIES_REGISTRY.filter(
                      (s) => s.id !== 'golden-pothos' && s.id !== 'snake-plant'
                    ).map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.commonName} (General fallback)
                      </option>
                    ))}
                    <option value="unknown-species">Not sure / Unconfirmed species</option>
                  </select>
                  <label className="inline-flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border-2 border-[#D4D7CC] bg-[#FAF9F5] type-label font-medium text-[#141E18] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={snapshot.demand.speciesConfirmed}
                      disabled={snapshot.demand.speciesId === 'unknown-species'}
                      onChange={(e) =>
                        updateSnapshot((prev) => ({
                          ...prev,
                          demand: { ...prev.demand, speciesConfirmed: e.target.checked },
                        }))
                      }
                    />
                    <span>Species confirmed</span>
                  </label>
                </div>
              </fieldset>

              {/* Q2: Pot drainage */}
              <fieldset className="space-y-2.5">
                <legend className="type-label text-[#141E18]">
                  2. Does the growing pot have an open bottom drainage hole?
                </legend>
                <div className="grid grid-cols-3 gap-2.5">
                  {(
                    [
                      ['open_drainage', 'Open drainage'],
                      ['no_drainage', 'No drainage hole'],
                      ['unknown', 'Not sure'],
                    ] as Array<[DrainageState, string]>
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() =>
                        updateSnapshot((prev) => ({
                          ...prev,
                          access: { ...prev.access, drainageState: val },
                        }))
                      }
                      aria-pressed={snapshot.access.drainageState === val}
                      className="wf-cartoon-card mac-button-primary px-3.5 py-2.5 rounded-xl type-label cursor-pointer"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </fieldset>

              {/* Q3: Moisture trend */}
              <fieldset className="space-y-2.5">
                <legend className="type-label text-[#141E18]">
                  3. How has the potting mix behaved between recent waterings?
                </legend>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {(
                    [
                      ['normal_drydown', 'Dries down normally'],
                      ['repeatedly_wet', 'Stays wet / soggy'],
                      ['standing_water', 'Standing water'],
                      ['very_dry', 'Bone dry / shrunken'],
                      ['unknown', 'Not sure'],
                    ] as Array<[MoistureTrend, string]>
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() =>
                        updateSnapshot((prev) => ({
                          ...prev,
                          access: { ...prev.access, moistureTrend: val },
                        }))
                      }
                      aria-pressed={snapshot.access.moistureTrend === val}
                      className="wf-cartoon-card mac-button-primary px-3.5 py-2.5 rounded-xl type-label cursor-pointer"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </fieldset>

              {/* Q4: Light & Active Growth */}
              <fieldset className="space-y-3">
                <legend className="type-label text-[#141E18]">
                  4. Light at this spot &amp; visible new growth
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="nutrition-light" className="block type-label font-medium text-[#2F3D35] mb-1.5">
                      Indoor light
                    </label>
                    <select
                      id="nutrition-light"
                      value={snapshot.access.lightLevel}
                      onChange={(e) =>
                        updateSnapshot((prev) => ({
                          ...prev,
                          access: { ...prev.access, lightLevel: e.target.value as LightExposure },
                        }))
                      }
                      className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3.5 py-2.5 type-label font-normal text-[#141E18]"
                    >
                      <option value="bright_indirect">Bright indirect</option>
                      <option value="moderate">Moderate indoor light</option>
                      <option value="low_dim">Low / dim corner</option>
                      <option value="unknown">Not sure</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="nutrition-growth" className="block type-label font-medium text-[#2F3D35] mb-1.5">
                      Recent growth
                    </label>
                    <select
                      id="nutrition-growth"
                      value={snapshot.demand.growthStage}
                      onChange={(e) =>
                        updateSnapshot((prev) => ({
                          ...prev,
                          demand: { ...prev.demand, growthStage: e.target.value as GrowthStage },
                        }))
                      }
                      className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3.5 py-2.5 type-label font-normal text-[#141E18]"
                    >
                      <option value="active_new_growth">Active new leaves / shoots</option>
                      <option value="steady_no_new_growth">Steady, no new growth</option>
                      <option value="dormant_or_low_season">Dormant / low-light season</option>
                      <option value="unknown">Not sure</option>
                    </select>
                  </div>
                </div>
              </fieldset>

              {/* Q5: Surface crust, tip burn & foliar signs */}
              <fieldset className="space-y-3">
                <legend className="type-label text-[#141E18]">
                  5. Surface crust, leaf-tip burn, or yellowing
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="nutrition-crust" className="block type-label font-medium text-[#2F3D35] mb-1.5">
                      White crust on soil/rim
                    </label>
                    <select
                      id="nutrition-crust"
                      value={snapshot.access.saltCrustOnSurface}
                      onChange={(e) =>
                        updateSnapshot((prev) => ({
                          ...prev,
                          access: { ...prev.access, saltCrustOnSurface: e.target.value as TriState },
                        }))
                      }
                      className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3 py-2 type-label font-normal text-[#141E18]"
                    >
                      <option value="no">No</option>
                      <option value="yes">Yes</option>
                      <option value="unknown">Not sure</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="nutrition-tips" className="block type-label font-medium text-[#2F3D35] mb-1.5">
                      Brown leaf tips/margins
                    </label>
                    <select
                      id="nutrition-tips"
                      value={snapshot.access.leafTipBurn}
                      onChange={(e) =>
                        updateSnapshot((prev) => ({
                          ...prev,
                          access: { ...prev.access, leafTipBurn: e.target.value as TriState },
                        }))
                      }
                      className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3 py-2 type-label font-normal text-[#141E18]"
                    >
                      <option value="no">No</option>
                      <option value="yes">Yes</option>
                      <option value="unknown">Not sure</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="nutrition-root-history" className="block type-label font-medium text-[#2F3D35] mb-1.5">
                      Root history (no unpotting)
                    </label>
                    <select
                      id="nutrition-root-history"
                      value={snapshot.access.rootHistory}
                      onChange={(e) =>
                        updateSnapshot((prev) => ({
                          ...prev,
                          access: { ...prev.access, rootHistory: e.target.value as RootHistory },
                        }))
                      }
                      className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3 py-2 type-label font-normal text-[#141E18]"
                    >
                      <option value="uninspected">Not inspected (normal)</option>
                      <option value="healthy_observed">Healthy at last repot</option>
                      <option value="potbound_observed">Potbound at last repot</option>
                      <option value="odor_or_soft_roots">Sour odor / soft roots</option>
                    </select>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-4 pt-1">
                  <label className="inline-flex items-center gap-2 type-label font-medium text-[#29362E] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={snapshot.demand.foliarSymptoms.includes('yellowing_lower')}
                      onChange={(e) =>
                        updateSnapshot((prev) => {
                          const next: FoliarObservation[] = e.target.checked
                            ? [
                                ...prev.demand.foliarSymptoms.filter((s) => s !== 'none'),
                                'yellowing_lower',
                              ]
                            : prev.demand.foliarSymptoms.filter((s) => s !== 'yellowing_lower');
                          return {
                            ...prev,
                            demand: {
                              ...prev.demand,
                              foliarSymptoms: next.length > 0 ? next : ['none'],
                            },
                          };
                        })
                      }
                    />
                    <span>Lower leaves yellowing</span>
                  </label>
                  <label className="inline-flex items-center gap-2 type-label font-medium text-[#29362E] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={snapshot.demand.photoOnlyYellowing}
                      onChange={(e) =>
                        updateSnapshot((prev) => ({
                          ...prev,
                          demand: { ...prev.demand, photoOnlyYellowing: e.target.checked },
                        }))
                      }
                    />
                    <span>Yellowing observed from photo only (no physical moisture check)</span>
                  </label>
                </div>
              </fieldset>

              {/* Q6: Fertilizer history & adaptive label follow-up */}
              <fieldset className="space-y-3">
                <legend className="type-label text-[#141E18]">
                  6. Recent fertilizer &amp; potting-mix starter nutrients
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="nutrition-last-fed" className="block type-label font-medium text-[#2F3D35] mb-1.5">
                      Last fertilized
                    </label>
                    <select
                      id="nutrition-last-fed"
                      value={snapshot.supply.lastFedState}
                      onChange={(e) =>
                        updateSnapshot((prev) => ({
                          ...prev,
                          supply: {
                            ...prev.supply,
                            lastFedState: e.target.value as LastFedState,
                            lastFedAtIso:
                              e.target.value === 'known' ? prev.supply.lastFedAtIso : null,
                          },
                        }))
                      }
                      className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3.5 py-2.5 type-label font-normal text-[#141E18]"
                    >
                      <option value="never_fed">Never fed</option>
                      <option value="known">Fed on a known date</option>
                      <option value="unknown">Not sure</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="nutrition-starter" className="block type-label font-medium text-[#2F3D35] mb-1.5">
                      Active starter / slow-release pellets in mix?
                    </label>
                    <select
                      id="nutrition-starter"
                      value={snapshot.supply.activeStarterOrControlledRelease}
                      onChange={(e) =>
                        updateSnapshot((prev) => ({
                          ...prev,
                          supply: {
                            ...prev.supply,
                            activeStarterOrControlledRelease: e.target.value as TriState,
                          },
                        }))
                      }
                      className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3.5 py-2.5 type-label font-normal text-[#141E18]"
                    >
                      <option value="no">No active starter or slow-release</option>
                      <option value="yes">Yes (pre-fertilized mix or pellets)</option>
                      <option value="unknown">Not sure</option>
                    </select>
                  </div>
                </div>

                {/* Adaptive follow-up fields */}
                {snapshot.supply.lastFedState === 'known' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-[#DCE2D7] bg-[#FAF9F5] p-3.5">
                    <div>
                      <label htmlFor="nutrition-fed-date" className="block type-label font-medium text-[#2F3D35] mb-1.5">
                        Date last fed
                      </label>
                      <input
                        id="nutrition-fed-date"
                        type="date"
                        value={toLocalDateInput(snapshot.supply.lastFedAtIso)}
                        onChange={(e) =>
                          updateSnapshot((prev) => ({
                            ...prev,
                            supply: {
                              ...prev.supply,
                              lastFedAtIso: e.target.value
                                ? new Date(`${e.target.value}T12:00:00.000Z`).toISOString()
                                : null,
                            },
                          }))
                        }
                        className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3 py-2 type-label font-normal text-[#141E18]"
                      />
                    </div>
                    <div>
                      <label htmlFor="nutrition-fert-type" className="block type-label font-medium text-[#2F3D35] mb-1.5">
                        Fertilizer format
                      </label>
                      <select
                        id="nutrition-fert-type"
                        value={snapshot.supply.fertilizerType}
                        onChange={(e) =>
                          updateSnapshot((prev) => ({
                            ...prev,
                            supply: {
                              ...prev.supply,
                              fertilizerType: e.target.value as FertilizerType,
                            },
                          }))
                        }
                        className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3 py-2 type-label font-normal text-[#141E18]"
                      >
                        <option value="liquid">Liquid indoor fertilizer</option>
                        <option value="slow_release">Slow-release granules</option>
                        <option value="pre_fertilized_mix">Pre-fertilized potting mix</option>
                        <option value="none">None</option>
                        <option value="unknown">Not sure</option>
                      </select>
                    </div>
                  </div>
                )}

                {/* Product label reference (required for FEED_PER_LABEL positive gate) */}
                <div className="rounded-xl border border-[#DCE2D7] bg-[#FAF9F5] p-3.5 space-y-2.5">
                  <div className="type-label text-[#141E18]">
                    Indoor houseplant product label (only needed if conditions &amp; growth are clear)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      aria-label="Product label reference"
                      placeholder="Label reference (e.g., Indoor Liquid Label)"
                      value={snapshot.supply.productLabel.labelRef ?? ''}
                      onChange={(e) =>
                        updateSnapshot((prev) => ({
                          ...prev,
                          supply: {
                            ...prev.supply,
                            productLabel: {
                              ...prev.supply.productLabel,
                              labelRef: e.target.value.trim() ? e.target.value : null,
                            },
                          },
                        }))
                      }
                      className="rounded-xl border-2 border-[#D4D7CC] bg-white px-3 py-2 type-label font-normal text-[#141E18]"
                    />
                    <input
                      type="number"
                      min={1}
                      max={365}
                      aria-label="Label stated interval in days"
                      placeholder="Label interval (days, optional)"
                      value={snapshot.supply.productLabel.recommendedIntervalDays ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        const parsed = raw === '' ? null : Number(raw);
                        updateSnapshot((prev) => ({
                          ...prev,
                          supply: {
                            ...prev.supply,
                            productLabel: {
                              ...prev.supply.productLabel,
                              recommendedIntervalDays:
                                parsed !== null && Number.isFinite(parsed) && parsed > 0 ? parsed : null,
                            },
                          },
                        }));
                      }}
                      className="rounded-xl border-2 border-[#D4D7CC] bg-white px-3 py-2 type-label font-normal text-[#141E18]"
                    />
                  </div>
                  <label className="inline-flex items-center gap-2 type-label font-medium text-[#29362E] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={snapshot.supply.productLabel.verifiedIndoorAppropriate}
                      onChange={(e) =>
                        updateSnapshot((prev) => ({
                          ...prev,
                          supply: {
                            ...prev.supply,
                            productLabel: {
                              ...prev.supply.productLabel,
                              verifiedIndoorAppropriate: e.target.checked,
                            },
                          },
                        }))
                      }
                    />
                    <span>I have checked that this product label is formulated for indoor houseplants</span>
                  </label>
                </div>
              </fieldset>

              {/* Save Checkup Row */}
              <div className="pt-4 border-t border-[#E1E4DA] flex flex-wrap items-center justify-between gap-3">
                <p
                  data-testid="nutrition-save-status"
                  className={`type-meta font-semibold leading-relaxed ${
                    saveStatus.kind === 'error'
                      ? 'text-[#8F241E]'
                      : saveStatus.kind === 'saved'
                        ? 'text-[#1D5A3D]'
                        : 'text-[#3B4940]'
                  }`}
                >
                  {saveStatus.text}
                </p>
                <button
                  type="button"
                  data-testid="save-nutrition-checkup-btn"
                  onClick={handleSaveCheckup}
                  disabled={saveStatus.kind === 'saving'}
                  className="wf-cartoon-card mac-button-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl type-label cursor-pointer whitespace-nowrap"
                >
                  <Save className="w-4 h-4" aria-hidden="true" />
                  <span>{saveStatus.kind === 'saving' ? 'Saving…' : 'Save checkup to Lab'}</span>
                </button>
              </div>
            </div>
          </Panel>

          {/* Collapsible Advanced Lab Drawer */}
          <div className="wf-cartoon-card rounded-2xl p-2 space-y-2">
            <button
              type="button"
              onClick={() => setAdvancedOpen((v) => !v)}
              aria-expanded={advancedOpen}
              className="wf-cartoon-card mac-button-primary w-full px-4 py-2.5 rounded-xl flex items-center justify-between text-left cursor-pointer"
            >
              <span className="flex items-center gap-2.5 type-label text-[#141E18]">
                <FlaskConical className="w-4 h-4 text-[#1E4332] shrink-0" aria-hidden="true" />
                <span>Advanced Lab drawer (optional pH/EC, container units &amp; qualitative root reference)</span>
              </span>
              {advancedOpen ? (
                <ChevronUp className="w-4 h-4 text-[#3B4940] shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#3B4940] shrink-0" />
              )}
            </button>

            {advancedOpen && (
              <div className="px-5 pb-5 pt-3 border-t border-[#E5E7DE] space-y-5">
                {/* Explicit Container Units & Substrate Age */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="adv-pot-l" className="block type-label font-medium text-[#2F3D35] mb-1.5">
                      Pot volume (L)
                    </label>
                    <input
                      id="adv-pot-l"
                      type="number"
                      step="0.1"
                      min="0.1"
                      max="500"
                      value={snapshot.access.potVolumeL ?? ''}
                      onChange={(e) => {
                        const v = e.target.value.trim();
                        updateSnapshot((prev) => ({
                          ...prev,
                          access: { ...prev.access, potVolumeL: v === '' ? null : Number(v) },
                        }));
                      }}
                      className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3 py-2 type-label font-normal text-[#141E18]"
                    />
                  </div>
                  <div>
                    <label htmlFor="adv-root-cm" className="block type-label font-medium text-[#2F3D35] mb-1.5">
                      Observed root depth (cm)
                    </label>
                    <input
                      id="adv-root-cm"
                      type="number"
                      step="0.5"
                      min="0.5"
                      max="200"
                      value={snapshot.access.rootDepthCm ?? ''}
                      onChange={(e) => {
                        const v = e.target.value.trim();
                        updateSnapshot((prev) => ({
                          ...prev,
                          access: { ...prev.access, rootDepthCm: v === '' ? null : Number(v) },
                        }));
                      }}
                      className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3 py-2 type-label font-normal text-[#141E18]"
                    />
                  </div>
                  <div>
                    <label htmlFor="adv-sub-age" className="block type-label font-medium text-[#2F3D35] mb-1.5">
                      Substrate condition
                    </label>
                    <select
                      id="adv-sub-age"
                      value={snapshot.access.substrateAgeCategory}
                      onChange={(e) =>
                        updateSnapshot((prev) => ({
                          ...prev,
                          access: {
                            ...prev.access,
                            substrateAgeCategory: e.target.value as SubstrateAgeCategory,
                          },
                        }))
                      }
                      className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3 py-2 type-label font-normal text-[#141E18]"
                    >
                      <option value="unknown">Not sure</option>
                      <option value="fresh_mix">Fresh aerated mix</option>
                      <option value="mature_mix">Mature mix, still drains well</option>
                      <option value="compacted_or_degraded">Compacted / hydrophobic / degraded</option>
                    </select>
                  </div>
                </div>

                {/* Optional Lab-only pH/EC */}
                <div className="wf-cartoon-card rounded-xl p-4 space-y-3">
                  <div>
                    <h4 className="type-label text-[#141E18]">
                      Optional Lab pH / EC readings (matrix-separated)
                    </h4>
                    <p className="type-meta text-[#3B4940] mt-0.5 leading-relaxed">
                      Never silently compares inflow vs runoff vs substrate extract, and applies no invented universal pH/EC cutoff.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-end">
                    <select
                      aria-label="Measurement matrix"
                      value={labMatrix}
                      onChange={(e) => setLabMatrix(e.target.value as LabMeasurementMatrix)}
                      className="rounded-xl border-2 border-[#D4D7CC] bg-white px-2.5 py-2 type-label font-normal text-[#141E18]"
                    >
                      <option value="inflow">Inflow water</option>
                      <option value="runoff">Runoff water</option>
                      <option value="substrate_extract">Substrate extract</option>
                    </select>
                    <input
                      type="number"
                      step="0.05"
                      placeholder="EC (mS/cm)"
                      value={labEc}
                      onChange={(e) => setLabEc(e.target.value)}
                      className="rounded-xl border-2 border-[#D4D7CC] bg-white px-2.5 py-2 type-label font-normal text-[#141E18]"
                    />
                    <input
                      type="number"
                      step="0.1"
                      placeholder="pH"
                      value={labPh}
                      onChange={(e) => setLabPh(e.target.value)}
                      className="rounded-xl border-2 border-[#D4D7CC] bg-white px-2.5 py-2 type-label font-normal text-[#141E18]"
                    />
                    <label className="inline-flex items-center gap-1.5 type-label font-medium text-[#29362E] py-2">
                      <input
                        type="checkbox"
                        checked={labCalibrated}
                        onChange={(e) => setLabCalibrated(e.target.checked)}
                      />
                      <span>Calibrated</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleAddLabMeasurement}
                      className="wf-cartoon-card mac-button-primary inline-flex items-center justify-center px-3.5 py-2 rounded-xl type-label cursor-pointer whitespace-nowrap"
                    >
                      + Attach
                    </button>
                  </div>
                  {snapshot.access.labMeasurements.length > 0 && (
                    <ul className="space-y-1.5 text-[#29362E]">
                      {snapshot.access.labMeasurements.map((m) => (
                        <li
                          key={m.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-[#FAF9F5] px-3 py-2 border border-[#E5E7DE]"
                        >
                          <span className="type-data">
                            {m.matrix} · EC: {m.ecMsCm ?? '—'} mS/cm · pH: {m.ph ?? '—'} ·{' '}
                            {m.calibrated ? 'calibrated' : 'uncalibrated'}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateSnapshot((prev) => ({
                                ...prev,
                                access: {
                                  ...prev.access,
                                  labMeasurements: prev.access.labMeasurements.filter((x) => x.id !== m.id),
                                },
                              }))
                            }
                            className="wf-cartoon-card mac-button-primary inline-flex items-center justify-center px-3.5 py-2 rounded-xl type-label text-[#8F241E] cursor-pointer whitespace-nowrap"
                          >
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="type-meta text-[#3B4940] leading-relaxed">{liveDecision.labMeasurementAudit.summary}</p>
                </div>

                {/* Qualitative Root Reference + Separated Simulation Link */}
                <div className="wf-cartoon-card rounded-xl p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="type-label text-[#141E18]">
                      Qualitative root reference · {botanicalProfile.kewAcceptedName}
                    </span>
                    <span className="type-data text-[#3B4940]">
                      Evidence: {botanicalProfile.evidenceSummary} · Measured root depth:{' '}
                      {botanicalProfile.rootArchitecture.measuredRootDepthCm ? 'measured' : 'unknown (RT-02)'}
                    </span>
                  </div>
                  <p className="type-body text-[#29362E]">
                    {botanicalProfile.rootArchitecture.classification} — {botanicalProfile.rootArchitecture.morphology}
                  </p>
                  <div className="pt-2.5 border-t border-[#DCE2D7] flex flex-wrap items-center justify-between gap-2.5">
                    <span className="type-meta text-[#3B4940] leading-relaxed">
                      <strong>Simulation: not a measurement</strong> — 3D rhizosphere visualization is strictly educational and never feeds into this decision.
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate('botany')}
                      className="wf-cartoon-card mac-button-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl type-label cursor-pointer whitespace-nowrap"
                    >
                      <span>Open 3D Botany Soil Lab (Simulation)</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Single Clear Decision Card + Secondary Evidence Disclosure */}
        <div className="lg:col-span-5 space-y-4">
          <div
            data-testid="nutrition-decision-card"
            className="wf-cartoon-card rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                data-testid="nutrition-action-badge"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border-2 type-meta font-semibold ${badge.classes}`}
              >
                <BadgeIcon className="w-4 h-4" aria-hidden="true" />
                <span>{badge.label}</span>
              </span>
              <span className="type-data text-[#425048]">
                {liveDecision.policyVersion} · {liveDecision.dataOrigin}
              </span>
            </div>

            <div className="space-y-2">
              <h2 className="type-section-title text-[#141E18]">
                {liveDecision.headline}
              </h2>
              <p className="type-body text-[#29362E]">{liveDecision.primaryReason}</p>
            </div>

            <div className="rounded-xl border-2 border-[#BFD3BA] bg-[#EBF2E8] p-4 space-y-1.5">
              <div className="type-meta font-semibold tracking-wide text-[#1D5A3D]">
                Next low-cost action
              </div>
              <p className="type-body font-medium text-[#141E18]">
                {liveDecision.nextStep}
              </p>
            </div>

            {liveDecision.nextQuestion && (
              <div className="rounded-xl border border-[#C4D4EB] bg-[#F2F6FC] p-3.5 type-body text-[15px] text-[#1F4B7A]">
                <strong className="font-semibold">Single clarifying check: </strong>
                {liveDecision.nextQuestion}
              </div>
            )}

            {/* Supply / Access / Demand compact breakdown */}
            <dl className="grid grid-cols-1 gap-2.5 type-body text-[15px] border-t border-[#E3E1D8] pt-3.5">
              <div className="flex gap-2.5">
                <dt className="type-label text-[#425048] w-20 shrink-0">Supply</dt>
                <dd className="text-[#141E18]">{liveDecision.axisSummary.supply}</dd>
              </div>
              <div className="flex gap-2.5">
                <dt className="type-label text-[#425048] w-20 shrink-0">Access</dt>
                <dd className="text-[#141E18]">{liveDecision.axisSummary.access}</dd>
              </div>
              <div className="flex gap-2.5">
                <dt className="type-label text-[#425048] w-20 shrink-0">Demand</dt>
                <dd className="text-[#141E18]">{liveDecision.axisSummary.demand}</dd>
              </div>
            </dl>

            {/* Secondary Evidence & Limitations Disclosure */}
            <div className="border-t border-[#E3E1D8] pt-3.5">
              <button
                type="button"
                onClick={() => setEvidenceOpen((v) => !v)}
                aria-expanded={evidenceOpen}
                className="wf-cartoon-card mac-button-primary w-full flex items-center justify-between px-4 py-2.5 rounded-xl type-label cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
                  <span>Why &amp; evidence limits ({citedReferences.length} general references)</span>
                </span>
                {evidenceOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>

              {evidenceOpen && (
                <div className="mt-3.5 space-y-3.5 type-body text-[15px] text-[#29362E]">
                  <div>
                    <div className="type-label text-[#141E18] mb-1">Species prior ({liveDecision.speciesPrior.pilotTier})</div>
                    <p>{liveDecision.speciesPrior.nutritionCaution}</p>
                  </div>

                  <div>
                    <div className="type-label text-[#141E18] mb-1">What to observe next</div>
                    <ul className="list-disc pl-4 space-y-1">
                      {liveDecision.whatToObserve.map((obs) => (
                        <li key={obs}>{obs}</li>
                      ))}
                    </ul>
                  </div>

                  {!liveDecision.positiveGatePassed && liveDecision.positiveGateFailedRequirements.length > 0 && (
                    <div>
                      <div className="type-label text-[#141E18] mb-1">
                        Why label-directed feeding is held (positive gate)
                      </div>
                      <ul className="list-disc pl-4 space-y-1 text-[#3B4940]">
                        {liveDecision.positiveGateFailedRequirements.map((req) => (
                          <li key={req}>{req}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div>
                    <div className="type-label text-[#141E18] mb-1.5">References (general houseplant guidance)</div>
                    <ul className="space-y-2">
                      {citedReferences.map((ref) => (
                        <li key={ref.id} className="rounded-xl bg-[#F4F3EE] p-3">
                          <a
                            href={ref.url}
                            target="_blank"
                            rel="noreferrer"
                            className="font-semibold text-[#1E4332] hover:underline"
                          >
                            {ref.title} ({ref.publisher})
                          </a>
                          <p className="type-meta text-[#3B4940] mt-1">{ref.relevance}</p>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl bg-[#FAF9F5] border border-[#E5E7DE] p-3 type-meta text-[#3B4940] space-y-1.5">
                    {liveDecision.limitations.map((lim) => (
                      <p key={lim} className="flex items-start gap-2">
                        <Info className="w-3.5 h-3.5 mt-1 shrink-0" aria-hidden="true" />
                        <span>{lim}</span>
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {replayNotice && (
            <div
              data-testid="nutrition-replay-notice"
              className="rounded-xl border-2 border-[#BFD3BA] bg-[#EBF2E8] px-4 py-3 type-body text-[15px] font-medium text-[#1D5A3D]"
            >
              {replayNotice}
            </div>
          )}
        </div>
      </div>

      {/* 31-Rule Dry-down Progress Line Chart */}
      <DryDownProgressChart
        snapshot={snapshot}
        selectedMode={selectedMode}
        activeSpecimen={activeSpecimen}
        specimenTelemetry={specimenTelemetry}
      />

      {/* Step 3 & 4: Separate Intervention Log & Longitudinal Follow-up */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Panel
          title="3. Log what was actually done"
          subtitle="Record real caregiver behavior separately from the recommendation — including when you did nothing."
        >
          <form onSubmit={handleSaveIntervention} className="space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="int-action" className="block type-label font-medium text-[#2F3D35] mb-1.5">
                  Actual action taken
                </label>
                <select
                  id="int-action"
                  value={actionTaken}
                  onChange={(e) =>
                    setActionTaken(
                      e.target.value as 'did_nothing' | 'adjusted_conditions' | 'fed' | 'unknown'
                    )
                  }
                  className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3 py-2 type-label font-normal text-[#141E18]"
                >
                  <option value="did_nothing">Did nothing / plain water only</option>
                  <option value="adjusted_conditions">Adjusted drainage, watering, or light</option>
                  <option value="fed">Applied fertilizer</option>
                  <option value="unknown">Unknown</option>
                </select>
              </div>
              <div>
                <label htmlFor="int-date" className="block type-label font-medium text-[#2F3D35] mb-1.5">
                  Date performed
                </label>
                <input
                  id="int-date"
                  type="date"
                  value={interventionDate}
                  onChange={(e) => setInterventionDate(e.target.value)}
                  className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3 py-2 type-label font-normal text-[#141E18]"
                />
              </div>
            </div>

            {actionTaken === 'fed' && (
              <div className="space-y-2.5 rounded-xl border border-[#DCE2D7] bg-[#FAF9F5] p-3.5">
                <input
                  type="text"
                  placeholder="Product label reference"
                  value={interventionLabelRef}
                  onChange={(e) => setInterventionLabelRef(e.target.value)}
                  className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3 py-2 type-label font-normal text-[#141E18]"
                />
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    placeholder="Concentrate (mL)"
                    value={concentrateMl}
                    onChange={(e) => setConcentrateMl(e.target.value)}
                    className="rounded-xl border-2 border-[#D4D7CC] bg-white px-2.5 py-2 type-label font-normal text-[#141E18]"
                  />
                  <input
                    type="number"
                    step="10"
                    min="0"
                    placeholder="Mixed vol (mL)"
                    value={mixedVolumeMl}
                    onChange={(e) => setMixedVolumeMl(e.target.value)}
                    className="rounded-xl border-2 border-[#D4D7CC] bg-white px-2.5 py-2 type-label font-normal text-[#141E18]"
                  />
                  <input
                    type="number"
                    step="10"
                    min="0"
                    placeholder="Applied (mL)"
                    value={appliedSolutionMl}
                    onChange={(e) => setAppliedSolutionMl(e.target.value)}
                    className="rounded-xl border-2 border-[#D4D7CC] bg-white px-2.5 py-2 type-label font-normal text-[#141E18]"
                  />
                  <input
                    type="number"
                    step="5"
                    min="0"
                    placeholder="Runoff (mL)"
                    value={runoffMl}
                    onChange={(e) => setRunoffMl(e.target.value)}
                    className="rounded-xl border-2 border-[#D4D7CC] bg-white px-2.5 py-2 type-label font-normal text-[#141E18]"
                  />
                </div>
              </div>
            )}

            <input
              type="text"
              placeholder="Other changes made at the same time (light moved, saucer emptied, repotted…)"
              value={otherChanges}
              onChange={(e) => setOtherChanges(e.target.value)}
              className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3.5 py-2.5 type-label font-normal text-[#141E18]"
            />

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <span
                className={`type-meta leading-relaxed ${
                  interventionStatus?.kind === 'error'
                    ? 'text-[#8F241E]'
                    : interventionStatus?.kind === 'saved'
                      ? 'text-[#1D5A3D]'
                      : 'text-[#3B4940]'
                }`}
              >
                {interventionStatus?.text ??
                  (activeCheckupId
                    ? `Linked to checkup ${activeCheckupId}`
                    : 'Save a checkup first to link an intervention.')}
              </span>
              <button
                type="submit"
                className="wf-cartoon-card mac-button-primary inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl type-label cursor-pointer whitespace-nowrap"
              >
                <ClipboardList className="w-4 h-4" aria-hidden="true" />
                <span>Log actual action</span>
              </button>
            </div>
          </form>
        </Panel>

        <Panel
          title="4. Record longitudinal follow-up"
          subtitle="Track both new growth and any tip burn or decline. Missed follow-ups can be logged explicitly as unobserved."
        >
          <form onSubmit={handleSaveFollowup} className="space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="fup-date" className="block type-label font-medium text-[#2F3D35] mb-1.5">
                  Observation date
                </label>
                <input
                  id="fup-date"
                  type="date"
                  value={followupDate}
                  onChange={(e) => setFollowupDate(e.target.value)}
                  className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3 py-2 type-label font-normal text-[#141E18]"
                />
              </div>
              <label className="inline-flex items-center gap-2 type-label font-medium text-[#29362E] self-end pb-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={followupUnobserved}
                  onChange={(e) => setFollowupUnobserved(e.target.checked)}
                />
                <span>Missed / unobserved follow-up</span>
              </label>
            </div>

            {!followupUnobserved && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="fup-growth" className="block type-label font-medium text-[#2F3D35] mb-1.5">
                    New growth change
                  </label>
                  <select
                    id="fup-growth"
                    value={followupGrowth}
                    onChange={(e) =>
                      setFollowupGrowth(
                        e.target.value as 'improved' | 'unchanged' | 'declined' | 'unknown'
                      )
                    }
                    className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3 py-2 type-label font-normal text-[#141E18]"
                  >
                    <option value="improved">Improved / new growth</option>
                    <option value="unchanged">Unchanged</option>
                    <option value="declined">Declined</option>
                    <option value="unknown">Not sure</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="fup-harm" className="block type-label font-medium text-[#2F3D35] mb-1.5">
                    Tip burn or harm signal
                  </label>
                  <select
                    id="fup-harm"
                    value={followupTipBurn}
                    onChange={(e) =>
                      setFollowupTipBurn(e.target.value as 'none' | 'mild' | 'worsened' | 'unknown')
                    }
                    className="w-full rounded-xl border-2 border-[#D4D7CC] bg-white px-3 py-2 type-label font-normal text-[#141E18]"
                  >
                    <option value="none">None</option>
                    <option value="mild">Mild tip browning</option>
                    <option value="worsened">Worsened burn / decline</option>
                    <option value="unknown">Not sure</option>
                  </select>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                placeholder="Comparable photo ref (e.g., sampleId or date tag)"
                value={followupPhotoRef}
                onChange={(e) => setFollowupPhotoRef(e.target.value)}
                className="rounded-xl border-2 border-[#D4D7CC] bg-white px-3.5 py-2.5 type-label font-normal text-[#141E18]"
              />
              <input
                type="text"
                placeholder="Follow-up observation notes"
                value={followupNotes}
                onChange={(e) => setFollowupNotes(e.target.value)}
                className="rounded-xl border-2 border-[#D4D7CC] bg-white px-3.5 py-2.5 type-label font-normal text-[#141E18]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <span
                className={`type-meta leading-relaxed ${
                  followupStatus?.kind === 'error'
                    ? 'text-[#8F241E]'
                    : followupStatus?.kind === 'saved'
                      ? 'text-[#1D5A3D]'
                      : 'text-[#3B4940]'
                }`}
              >
                {followupStatus?.text ??
                  (activeCheckupId
                    ? `Linked to checkup ${activeCheckupId}`
                    : 'Save a checkup first to link a follow-up.')}
              </span>
              <button
                type="submit"
                className="wf-cartoon-card mac-button-primary inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl type-label cursor-pointer whitespace-nowrap"
              >
                <Sprout className="w-4 h-4" aria-hidden="true" />
                <span>Save follow-up</span>
              </button>
            </div>
          </form>
        </Panel>
      </div>

      {/* Saved Specimen History & Append-Only Decision Replay */}
      <Panel
        title="5. Saved checkups, decisions & replay audit trail"
        subtitle="Decisions are append-only: replaying a checkup against a policy version appends a new decision row without overwriting earlier results."
      >
        {historyError && (
          <div className="mb-3 rounded-xl border border-[#E4B4AB] bg-[#FBE4DF] px-3.5 py-2.5 type-body text-[15px] text-[#8F241E]">
            {historyError}
          </div>
        )}
        {selectedMode === 'demo' ? (
          <EmptyState
            icon={<Droplets className="w-6 h-6 text-[#425048]" />}
            title="Viewing synthetic demo fixture"
            description="Select or register a real Lab specimen while signed in to view persistent checkups, interventions, follow-ups, and replay history."
          />
        ) : loadingHistory ? (
          <p className="type-body text-[#3B4940]">Loading saved checkups from PostgreSQL…</p>
        ) : checkups.length === 0 ? (
          <EmptyState
            icon={<History className="w-6 h-6 text-[#425048]" />}
            title="No checkups saved for this specimen yet"
            description="Complete the 45-second checkup above and click Save checkup to Lab to create Revision 1."
          />
        ) : (
          <div className="space-y-3.5">
            {checkups.map((chk) => {
              const chkDecisions = decisions.filter((d) => d.checkupId === chk.id);
              const chkInterventions = interventions.filter((i) => i.checkupId === chk.id);
              const chkFollowups = followups.filter((f) => f.checkupId === chk.id);
              return (
                <div
                  key={chk.id}
                  className="wf-cartoon-card rounded-xl p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="type-meta">
                      <strong className="type-data font-semibold text-[#141E18]">{chk.id}</strong>
                      <span className="mx-1.5 text-[#9FA695]">·</span>
                      <span className="font-semibold text-[#1D5A3D]">Rev {chk.revisionNumber}</span>
                      <span className="mx-1.5 text-[#9FA695]">·</span>
                      <span className="text-[#3B4940]">
                        Observed {new Date(chk.observedAt).toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-pressed={activeCheckupId === chk.id}
                        onClick={() => {
                          setActiveCheckupId(chk.id);
                          setActiveDecisionId(chkDecisions[0]?.id ?? null);
                        }}
                        className="wf-cartoon-card mac-button-primary inline-flex items-center justify-center px-3.5 py-2 rounded-xl type-label cursor-pointer whitespace-nowrap"
                      >
                        {activeCheckupId === chk.id ? 'Selected for logging' : 'Select for logging'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReplay(chk.id)}
                        className="wf-cartoon-card mac-button-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl type-label cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className="w-4 h-4" aria-hidden="true" />
                        <span>Replay</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    <div className="rounded-xl bg-white border border-[#E5E7DE] p-3 space-y-1">
                      <div className="type-meta font-semibold text-[#3B4940]">
                        Decisions ({chkDecisions.length})
                      </div>
                      {chkDecisions.map((d) => (
                        <div key={d.id} className="type-data text-[#141E18]">
                          {d.action} · {d.policyVersion}
                          {d.isReplay ? ' (replay)' : ''}
                        </div>
                      ))}
                    </div>
                    <div className="rounded-xl bg-white border border-[#E5E7DE] p-3 space-y-1">
                      <div className="type-meta font-semibold text-[#3B4940]">
                        Interventions ({chkInterventions.length})
                      </div>
                      {chkInterventions.length === 0 ? (
                        <span className="type-meta text-[#59665E]">None logged yet</span>
                      ) : (
                        chkInterventions.map((i) => (
                          <div key={i.id} className="type-meta text-[#141E18]">
                            {i.actionTaken.replace(/_/g, ' ')} ({new Date(i.performedAt).toLocaleDateString()})
                          </div>
                        ))
                      )}
                    </div>
                    <div className="rounded-xl bg-white border border-[#E5E7DE] p-3 space-y-1">
                      <div className="type-meta font-semibold text-[#3B4940]">
                        Follow-ups ({chkFollowups.length})
                      </div>
                      {chkFollowups.length === 0 ? (
                        <span className="type-meta text-[#59665E]">None logged yet</span>
                      ) : (
                        chkFollowups.map((f) => (
                          <div key={f.id} className="type-meta text-[#141E18]">
                            {f.unobserved
                              ? 'Unobserved / missed'
                              : `Growth: ${f.newGrowthChange} · Tip burn: ${f.tipBurnOrDecline}`}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>
    </div>
  );
};
