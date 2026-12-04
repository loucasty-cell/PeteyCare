import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BookMarked,
  CheckCircle2,
  Cpu,
  Download,
  FileCheck2,
  FlaskConical,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sprout,
  Thermometer,
  X,
} from 'lucide-react';
import { useAuth } from '../store/AuthContext';
import { useLab } from '../store/LabContext';
import { usePlatform } from '../store/PlatformContext';
import { getSpeciesById, SPECIES_REGISTRY } from '../engine/careEngine';
import { CARBON_MATERIAL_OPTIONS, SCIENTIFIC_EVIDENCE_REGISTRY } from '../engine/botanicalScience';
import { CarbonMaterialType } from '../types/annotation';
import {
  auditPeteyPlantManifest,
  buildPeteyPlantManifestJsonl,
  runDataQualityAudit,
  triggerTextDownload,
} from '../store/datasetDb';
import { DisclosureSection, PageHeader } from '../components/UiPrimitives';
import { NutritionNetworkInspector } from '../components/NutritionNetworkInspector';
import {
  extractNutritionNetworkArtifact,
  formatNutritionStatusLabel,
  normalizeNutritionRunStatus,
  NUTRITION_RISK_FEATURE_SCHEMA_VERSION,
  NUTRITION_RISK_LABEL_SCHEMA_VERSION,
  NUTRITION_RISK_RESEARCH_DOMAIN,
  NUTRITION_RISK_TASK_TYPE,
  type NutritionRiskLabSummary,
} from '../engine/nutritionRiskContract';

export type PlatformSection =
  | 'overview'
  | 'data-ops'
  | 'experiments'
  | 'ml-ops'
  | 'memory'
  | 'releases';

const DUPLICATE_PIPELINE_STAGES = [
  { stage: '1. Exact SHA-256', role: 'Byte-identical file & URL deduplication across Bronze intake' },
  { stage: '2. Perceptual pHash / dHash', role: 'Resized, cropped, and JPEG-recompressed duplicate clusters' },
  { stage: '3. Embedding Cosine', role: 'DINOv2 / BioCLIP visual similarity clustering' },
  { stage: '4. Cross-Source Collapse', role: 'Detects GBIF <-> iNaturalist <-> Pl@ntNet mirrored observations' },
  { stage: '5. Same-Plant Grouping', role: 'Binds multi-angle and longitudinal photos to one plant_instance_id' },
  { stage: '6. Cross-Split Guard', role: 'Hard-blocks any plant_instance_id or cluster_id overlap across train/val/test' },
  { stage: '7. Derivative Detection', role: 'Excludes screenshots, watermarks, collages, and synthetic renders from Gold' },
  { stage: '8. Human Adjudication', role: 'Human researcher resolves borderline cluster merges with immutable audit trail' },
];

const MODEL_FAMILIES = [
  {
    name: 'BioCLIP',
    role: 'Primary biological vision benchmark',
    notes: 'TreeOfLife-pretrained Vision-Language baseline for fine-grained botanical taxa & open-set abstention.',
  },
  {
    name: 'DINOv2',
    role: 'Self-supervised visual embeddings & duplicate clustering',
    notes: 'Strong leaf-morphology representations for Stage-3 similarity clustering and symptom linear probing.',
  },
  {
    name: 'MobileNetV3',
    role: 'Edge-deployable PeteyPlant baseline',
    notes: 'Matches PeteyPlant petey-lens-1 latency budget; calibrated with temperature scaling + abstention threshold.',
  },
  {
    name: 'SAM 2 / Grounded Masking',
    role: 'Organ, leaf lesion & RhizoVision root segmentation',
    notes: 'Interactive mask pre-annotation for foliar pathology ROI and root architecture measurements.',
  },
  {
    name: 'LightGBM / RidgeBaseline',
    role: 'Calibrated tabular hydrology & VWC drydown modeling',
    notes: 'Trained strictly on measured gravimetric drydown & calibrated microclimate series (never synthetic heuristics).',
  },
];

function boundedLevenshtein(a: string, b: string, maxDist: number): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > maxDist) return maxDist + 1;
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > maxDist) return maxDist + 1;
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

function fuzzyTokenScore(token: string, rawText: string): number {
  const text = rawText.toLowerCase();
  if (!text) return 0;

  // 1. Exact substring match (bonus for prefix / word boundary)
  const idx = text.indexOf(token);
  if (idx !== -1) {
    const boundaryBonus = idx === 0 || /[\s\-_./]/.test(text[idx - 1]) ? 18 : 0;
    return 100 + boundaryBonus - Math.min(20, idx * 0.25);
  }

  // 2. Typo-tolerant word edit distance (1 typo for len 4-6, up to 2 typos for len >= 7)
  if (token.length >= 4) {
    const maxDist = token.length >= 7 ? 2 : 1;
    const words = text.split(/[\s\-_./,;:()]+/).filter(Boolean);
    let bestWordScore = 0;
    for (const word of words) {
      // Also check prefix of longer words so partial typed words with a typo still match
      const cmp = word.length > token.length + maxDist ? word.slice(0, token.length + 1) : word;
      const dist = boundedLevenshtein(token, cmp, maxDist);
      if (dist <= maxDist) {
        const s = 78 - dist * 16;
        if (s > bestWordScore) bestWordScore = s;
      }
    }
    if (bestWordScore > 0) return bestWordScore;
  }

  // 3. Ordered character subsequence match (e.g. "rt1" -> "RT-01", "mnst" -> "Monstera")
  let ti = 0;
  let firstHit = -1;
  let lastHit = -1;
  for (let i = 0; i < text.length && ti < token.length; i++) {
    if (text[i] === token[ti]) {
      if (firstHit === -1) firstHit = i;
      lastHit = i;
      ti++;
    }
  }
  if (ti === token.length && firstHit !== -1) {
    const span = lastHit - firstHit + 1;
    const density = token.length / span;
    if (density >= 0.42 || token.length <= 3) {
      return Math.round(45 + density * 22);
    }
  }

  return 0;
}

function fuzzyScoreFields(
  query: string,
  fields: Array<string | null | undefined>
): number {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return 1;

  const validFields = fields.filter((f): f is string => Boolean(f && f.trim()));
  if (validFields.length === 0) return 0;

  let totalScore = 0;
  for (const tok of tokens) {
    let bestFieldScore = 0;
    for (const f of validFields) {
      const s = fuzzyTokenScore(tok, f);
      if (s > bestFieldScore) bestFieldScore = s;
    }
    if (bestFieldScore === 0) return 0;
    totalScore += bestFieldScore;
  }
  return totalScore / tokens.length;
}

interface ResearchPlatformViewProps {
  section: PlatformSection;
}

export const ResearchPlatformView: React.FC<ResearchPlatformViewProps> = ({ section }) => {
  const { user, signInWithGoogle, getIdToken } = useAuth();
  const { navigate, detections } = useLab();
  const {
    overview,
    labTasks,
    loading,
    error: platformError,
    refreshPlatform,
  } = usePlatform();

  const [localErrorMsg, setErrorMsg] = useState<string | null>(null);
  const errorMsg = localErrorMsg ?? platformError;
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Plant registration form
  const [plantCode, setPlantCode] = useState('');
  const [plantSpecies, setPlantSpecies] = useState('monstera');
  const [plantPotVolL, setPlantPotVolL] = useState('2.8');
  const [plantPotHeightCm, setPlantPotHeightCm] = useState('16');
  const [plantDrainage, setPlantDrainage] = useState(true);
  const [plantBottomStone, setPlantBottomStone] = useState(false);
  const [plantCarbon, setPlantCarbon] = useState<CarbonMaterialType>('none');
  const [plantSubstrate, setPlantSubstrate] = useState('chunky-aroid');
  const [plantNotes, setPlantNotes] = useState('');

  // Experiment protocol form
  const [expCode, setExpCode] = useState('');
  const [expProtocolType, setExpProtocolType] = useState('moisture_calibration');
  const [expTitle, setExpTitle] = useState('');
  const [expHypothesis, setExpHypothesis] = useState('');
  const [expControls, setExpControls] = useState('');
  const [expUncertainty, setExpUncertainty] = useState('');

  // Telemetry measurement form
  const [chosenTelPlantId, setChosenTelPlantId] = useState('');
  const telPlantId = useMemo(() => {
    if (chosenTelPlantId && (overview?.plants ?? []).some((p) => p.id === chosenTelPlantId)) {
      return chosenTelPlantId;
    }
    return overview?.plants[0]?.id ?? '';
  }, [chosenTelPlantId, overview?.plants]);
  const [telExperimentId, setTelExperimentId] = useState('');
  const [telDevice, setTelDevice] = useState('capacitive_probe_v1');
  const [telCalStatus, setTelCalStatus] = useState<
    'uncalibrated' | 'substrate_calibrated' | 'gravimetric_reference'
  >('uncalibrated');
  const [telRawMoisture, setTelRawMoisture] = useState('');
  const [telCalVwc, setTelCalVwc] = useState('');
  const [telMassBefore, setTelMassBefore] = useState('');
  const [telMassAfter, setTelMassAfter] = useState('');
  const [telWaterMl, setTelWaterMl] = useState('');
  const [telRunoffMl, setTelRunoffMl] = useState('');
  const [telTempC, setTelTempC] = useState('22.0');
  const [telRhPct, setTelRhPct] = useState('48');
  const [telPpfd, setTelPpfd] = useState('');
  const [telNotes, setTelNotes] = useState('');

  // ML Experiment registration form
  const [mlRunName, setMlRunName] = useState('');
  const [mlTaskType, setMlTaskType] = useState('species_classification');
  const [mlBackbone, setMlBackbone] = useState('BioCLIP');
  const [mlReleaseId, setMlReleaseId] = useState('');

  // Nutrition Risk Research workbench state (strictly separate from Lens vision)
  const [nutritionSummary, setNutritionSummary] = useState<NutritionRiskLabSummary | null>(null);
  const [nutritionSummaryLoading, setNutritionSummaryLoading] = useState(false);
  const [nrRunName, setNrRunName] = useState('');
  const [nrBackbone, setNrBackbone] = useState('TabularMLP_32_16');
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [runInspectorTab, setRunInspectorTab] = useState<'overview' | 'network'>('overview');

  const verifiedReleases = useMemo(
    () =>
      (overview?.releases ?? []).filter(
        (r) => r.releaseState === 'verified' && Boolean(r.manifestSha256)
      ),
    [overview?.releases]
  );

  const loadNutritionSummary = useCallback(async () => {
    setNutritionSummaryLoading(true);
    try {
      const res = await fetch('/api/ml/nutrition-risk/summary');
      if (res.ok) {
        const data = (await res.json()) as { summary?: NutritionRiskLabSummary };
        if (data.summary) setNutritionSummary(data.summary);
      }
    } catch {
      // Non-fatal: summary stays null and UI reports awaiting/unavailable honestly
    } finally {
      setNutritionSummaryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (section === 'ml-ops') {
      void loadNutritionSummary();
    }
  }, [section, loadNutritionSummary]);

  const selectedRun = useMemo(() => {
    const runs = overview?.mlRuns ?? [];
    if (runs.length === 0) return null;
    if (selectedRunId) {
      const match = runs.find((r) => r.id === selectedRunId);
      if (match) return match;
    }
    const nutritionFirst = runs.find(
      (r) =>
        r.researchDomain === NUTRITION_RISK_RESEARCH_DOMAIN ||
        r.taskType === NUTRITION_RISK_TASK_TYPE
    );
    return nutritionFirst ?? runs[0];
  }, [overview?.mlRuns, selectedRunId]);

  const selectedRunArtifact = useMemo(() => {
    if (selectedRun) {
      return extractNutritionNetworkArtifact(selectedRun);
    }
    return extractNutritionNetworkArtifact({
      id: 'nutrition-risk-spec-preview',
      runName: 'Nutrition Risk Research · Starter Tabular MLP Spec',
      researchDomain: NUTRITION_RISK_RESEARCH_DOMAIN,
      taskType: NUTRITION_RISK_TASK_TYPE,
      backbone: 'TabularMLP_32_16',
      schemaVersion: NUTRITION_RISK_FEATURE_SCHEMA_VERSION,
      labelSchemaVersion: NUTRITION_RISK_LABEL_SCHEMA_VERSION,
      status: 'waiting_for_data',
      modelCardJson: {
        architecture: {
          modelKind: 'tabular_mlp',
          hiddenLayers: [
            { name: 'Dense_1', width: 32, activation: 'ReLU' },
            { name: 'Dense_2', width: 16, activation: 'ReLU' },
          ],
          outputActivation: '1 logit → Platt sigmoid (val-fitted)',
        },
      },
    });
  }, [selectedRun]);

  // Agent Memory form
  const [memCategory, setMemCategory] = useState('research_question');
  const [memTitle, setMemTitle] = useState('');
  const [memBody, setMemBody] = useState('');
  const [memRef, setMemRef] = useState('');

  // Release snapshot tag
  const [releaseTag, setReleaseTag] = useState('');

  // Overview Global Search & Scope Filter
  type OverviewSearchScope = 'all' | 'projects' | 'tasks' | 'ml' | 'specimens' | 'knowledge';
  const [overviewSearch, setOverviewSearch] = useState('');
  const deferredOverviewSearch = useDeferredValue(overviewSearch);
  const [overviewScope, setOverviewScope] = useState<OverviewSearchScope>('all');

  const loadData = refreshPlatform;

  const manifestAudit = useMemo(() => auditPeteyPlantManifest(labTasks), [labTasks]);
  const qualityAudit = useMemo(() => runDataQualityAudit(labTasks), [labTasks]);

  const normalizedOverviewQuery = deferredOverviewSearch.trim().toLowerCase();

  const overviewSearchResults = useMemo(() => {
    const q = normalizedOverviewQuery;

    const scoreList = <T,>(
      items: T[],
      getFields: (item: T) => Array<string | null | undefined>
    ): Array<{ item: T; score: number }> => {
      if (!q) return items.map((item) => ({ item, score: 1 }));
      const matched: Array<{ item: T; score: number }> = [];
      for (const item of items) {
        const score = fuzzyScoreFields(q, getFields(item));
        if (score > 0) matched.push({ item, score });
      }
      matched.sort((a, b) => b.score - a.score);
      return matched;
    };

    const speciesNamesFor = (speciesId?: string | null): string[] => {
      if (!speciesId) return [];
      const sp = getSpeciesById(speciesId);
      return [speciesId, sp.commonName, sp.latinName];
    };

    const scoredProjects = scoreList(overview?.experiments ?? [], (exp) => [
      exp.code,
      exp.title,
      exp.protocolType,
      exp.hypothesis,
      exp.status,
      exp.controlsDescription,
    ]);

    const scoredObservations = scoreList(detections, (det) => {
      const topId = det.resolvedSpeciesId ?? det.candidates[0]?.speciesId;
      return [
        det.sampleId,
        det.plantNameAtCapture,
        det.captureContext,
        det.modelVersion,
        det.resolution,
        ...speciesNamesFor(topId),
      ];
    });

    const scoredTasks = scoreList(labTasks, (t) => [
      t.sampleId,
      ...speciesNamesFor(t.groundTruthSpeciesId),
      ...speciesNamesFor(t.preAnnotation?.speciesId),
      t.diseaseLabel,
      t.status,
      t.split,
      t.captureContext,
      t.plantInstanceId,
      t.annotatorNote,
      t.source,
    ]);

    const scoredMlRuns = scoreList(overview?.mlRuns ?? [], (r) => [
      r.runName,
      r.taskType,
      r.backbone,
      r.status,
    ]);

    const scoredTaxa = scoreList(overview?.taxa ?? [], (t) => [
      t.commonName,
      t.speciesId,
      t.peteyplantTaxonKey,
      t.kewAcceptedName,
      t.familyName,
    ]);

    const scoredPlants = scoreList(overview?.plants ?? [], (p) => [
      p.instanceCode,
      ...speciesNamesFor(p.speciesId),
      p.substrateMix,
      p.carbonMaterial,
      p.domain,
      p.notes,
    ]);

    const scoredSources = scoreList(overview?.sources ?? [], (s) => [
      s.sourceName,
      s.sourceCode,
      s.sourceType,
      s.licenseSummary,
      s.rightsStatus,
      s.notes,
    ]);

    const scoredMemory = scoreList(overview?.memory ?? [], (m) => [
      m.title,
      m.category,
      m.status,
      m.body,
      m.evidenceRef,
      m.author,
    ]);

    type UnifiedItem = {
      id: string;
      scope: Exclude<OverviewSearchScope, 'all'>;
      kindLabel: string;
      code: string;
      title: string;
      subtitle: string;
      statusLabel: string;
      statusTone: 'green' | 'amber' | 'red' | 'neutral';
      targetView: 'experiments' | 'models' | 'ml-ops' | 'data-ops' | 'memory' | 'lens' | 'botany';
      score: number;
    };

    const unified: UnifiedItem[] = [
      ...scoredProjects.map(({ item: exp, score }): UnifiedItem => ({
        id: `proj-${exp.id}`,
        scope: 'projects',
        kindLabel: 'Experiment',
        code: exp.code,
        title: exp.title,
        subtitle: exp.hypothesis,
        statusLabel: `${exp.status} · ${exp.protocolType}`,
        statusTone: exp.status === 'active' ? 'green' : 'amber',
        targetView: 'experiments',
        score,
      })),
      ...scoredObservations.map(({ item: det, score }): UnifiedItem => {
        const sp = getSpeciesById(det.resolvedSpeciesId ?? det.candidates[0]?.speciesId ?? '');
        return {
          id: `obs-${det.id}`,
          scope: 'tasks',
          kindLabel: 'Observation',
          code: det.sampleId,
          title: `${det.plantNameAtCapture} · ${sp.commonName}`,
          subtitle: det.captureContext || `Model: ${det.modelVersion || 'manual'}`,
          statusLabel: det.resolution,
          statusTone:
            det.resolution === 'confirmed'
              ? 'green'
              : det.resolution === 'corrected'
                ? 'amber'
                : 'neutral',
          targetView: 'lens',
          score,
        };
      }),
      ...scoredTasks.slice(0, 60).map(({ item: t, score }): UnifiedItem => {
        const spId = t.groundTruthSpeciesId ?? t.preAnnotation?.speciesId;
        const spName = spId ? getSpeciesById(spId).commonName : 'Unassigned species';
        return {
          id: `task-${t.id}`,
          scope: 'tasks',
          kindLabel: 'Annotation Task',
          code: t.sampleId,
          title: `${spName} · ${t.diseaseLabel ?? 'healthy'}`,
          subtitle: t.captureContext || `Split: ${t.split} · Source: ${t.source}`,
          statusLabel:
            t.proposalStatus === 'pending_human_approval'
              ? 'proposal pending'
              : `${t.status} · ${t.split}`,
          statusTone:
            t.status === 'labeled'
              ? 'green'
              : t.proposalStatus === 'pending_human_approval' || t.status === 'review'
                ? 'amber'
                : 'neutral',
          targetView: 'models',
          score,
        };
      }),
      ...scoredMlRuns.map(({ item: r, score }): UnifiedItem => ({
        id: `ml-${r.id}`,
        scope: 'ml',
        kindLabel: 'ML Run',
        code: r.backbone,
        title: r.runName,
        subtitle: `Task: ${r.taskType} · Leakage audit: ${r.leakageAuditPassed ? 'passed' : 'blocked'}`,
        statusLabel: r.status,
        statusTone: r.leakageAuditPassed ? 'green' : 'red',
        targetView: 'ml-ops',
        score,
      })),
      ...scoredPlants.map(({ item: p, score }): UnifiedItem => ({
        id: `plt-${p.id}`,
        scope: 'specimens',
        kindLabel: 'Plant Instance',
        code: p.instanceCode,
        title: `${getSpeciesById(p.speciesId).commonName} · ${p.substrateMix}`,
        subtitle:
          p.notes ||
          `${p.potVolumeL ?? '—'} L · ${p.potHeightCm ?? '—'} cm · ${p.hasDrainageHole ? 'Drained' : 'Sealed'}`,
        statusLabel: p.domain,
        statusTone: 'green',
        targetView: 'experiments',
        score,
      })),
      ...scoredTaxa.map(({ item: t, score }): UnifiedItem => ({
        id: `tax-${t.speciesId}`,
        scope: 'specimens',
        kindLabel: 'Species',
        code: t.familyName,
        title: t.commonName,
        subtitle: `Kew POWO: ${t.kewAcceptedName} · PeteyPlant: ${t.peteyplantTaxonKey}`,
        statusLabel: t.evidenceStatus,
        statusTone: 'green',
        targetView: 'botany',
        score,
      })),
      ...scoredSources.map(({ item: s, score }): UnifiedItem => ({
        id: `src-${s.id}`,
        scope: 'knowledge',
        kindLabel: 'Data Source',
        code: s.sourceCode,
        title: s.sourceName,
        subtitle: `${s.licenseSummary} — ${s.notes}`,
        statusLabel: `rights: ${s.rightsStatus}`,
        statusTone:
          s.rightsStatus === 'approved'
            ? 'green'
            : s.rightsStatus === 'rejected'
              ? 'red'
              : 'amber',
        targetView: 'data-ops',
        score,
      })),
      ...scoredMemory.map(({ item: m, score }): UnifiedItem => ({
        id: `mem-${m.id}`,
        scope: 'knowledge',
        kindLabel: 'Research Memory',
        code: m.category,
        title: m.title,
        subtitle: m.body,
        statusLabel: m.status,
        statusTone: m.status === 'resolved' ? 'green' : 'neutral',
        targetView: 'memory',
        score,
      })),
    ];

    if (q) {
      unified.sort((a, b) => b.score - a.score);
    }

    const scopedItems =
      overviewScope === 'all'
        ? unified
        : unified.filter((item) => item.scope === overviewScope);

    return {
      projects: scoredProjects.map((s) => s.item),
      observations: scoredObservations.map((s) => s.item),
      tasks: scoredTasks.map((s) => s.item),
      mlRuns: scoredMlRuns.map((s) => s.item),
      taxa: scoredTaxa.map((s) => s.item),
      plants: scoredPlants.map((s) => s.item),
      sources: scoredSources.map((s) => s.item),
      memory: scoredMemory.map((s) => s.item),
      counts: {
        all: unified.length,
        projects: scoredProjects.length,
        tasks: scoredObservations.length + scoredTasks.length,
        ml: scoredMlRuns.length,
        specimens: scoredPlants.length + scoredTaxa.length,
        knowledge: scoredSources.length + scoredMemory.length,
      },
      scopedItems,
    };
  }, [normalizedOverviewQuery, overview, labTasks, detections, overviewScope]);

  const authedFetch = async (
    url: string,
    method: 'POST' | 'PATCH',
    body: Record<string, unknown>
  ) => {
    const token = await getIdToken();
    if (!token) {
      setErrorMsg('Please sign in with Google in the top bar to save research records.');
      return null;
    }
    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  };

  const handleRegisterPlant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plantCode.trim()) return;
    setSubmitting(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      await authedFetch('/api/platform/plants', 'POST', {
        instanceCode: plantCode.trim(),
        speciesId: plantSpecies,
        domain: 'indoor',
        potVolumeL: plantPotVolL,
        potHeightCm: plantPotHeightCm,
        hasDrainageHole: plantDrainage,
        hasBottomStoneLayer: plantBottomStone,
        carbonMaterial: plantCarbon,
        substrateMix: plantSubstrate,
        notes: plantNotes,
      });
      setPlantCode('');
      setPlantNotes('');
      setActionMsg('Physical plant instance registered.');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to register plant instance.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateExperiment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expCode.trim() || !expTitle.trim() || !expHypothesis.trim()) return;
    setSubmitting(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      await authedFetch('/api/platform/experiments', 'POST', {
        code: expCode.trim(),
        protocolType: expProtocolType,
        title: expTitle.trim(),
        hypothesis: expHypothesis.trim(),
        controlsDescription: expControls.trim(),
        uncertaintyNote: expUncertainty.trim(),
      });
      setExpCode('');
      setExpTitle('');
      setExpHypothesis('');
      setExpControls('');
      setExpUncertainty('');
      setActionMsg('Research protocol registered.');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create experiment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogTelemetry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!telPlantId) {
      setErrorMsg('Register at least one physical plant instance first.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      await authedFetch('/api/platform/telemetry', 'POST', {
        plantInstanceId: telPlantId,
        experimentId: telExperimentId || null,
        deviceModel: telDevice,
        calibrationStatus: telCalStatus,
        rawMoistureIndexPct: telRawMoisture,
        calibratedVwcPct: telCalVwc,
        potMassBeforeG: telMassBefore,
        potMassAfterG: telMassAfter,
        waterAppliedMl: telWaterMl,
        runoffMl: telRunoffMl,
        tempC: telTempC,
        humidityPct: telRhPct,
        lightPpfd: telPpfd,
        notes: telNotes,
      });
      setTelRawMoisture('');
      setTelCalVwc('');
      setTelMassBefore('');
      setTelMassAfter('');
      setTelWaterMl('');
      setTelRunoffMl('');
      setTelNotes('');
      setActionMsg('Measurement logged with automatic VPD calculation.');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to log measurement.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterMlRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mlRunName.trim()) return;
    const chosenReleaseId = mlReleaseId || verifiedReleases[0]?.id || '';
    if (!chosenReleaseId) {
      setErrorMsg(
        'Freeze a verified dataset release in Datasets → Releases before registering a training run.'
      );
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      await authedFetch('/api/platform/ml-experiments', 'POST', {
        runName: mlRunName.trim(),
        taskType: mlTaskType,
        backbone: mlBackbone,
        datasetReleaseId: chosenReleaseId,
      });
      setMlRunName('');
      setActionMsg(
        overview?.workerConfigured
          ? 'Training run queued against verified development bundle (train/val only).'
          : 'Training run registered against verified release — Worker not configured (no run started, no fake metrics).'
      );
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to register ML run.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterNutritionRun = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nrRunName.trim() || `nutrition-risk-${nrBackbone.toLowerCase()}-${new Date().toISOString().slice(0, 10)}`;
    setSubmitting(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const resp = (await authedFetch('/api/ml/nutrition-risk/runs', 'POST', {
        runName: trimmed,
        backbone: nrBackbone,
      })) as { run?: { id: string; status: string } };
      setNrRunName('');
      if (resp.run?.id) {
        setSelectedRunId(resp.run.id);
        setRunInspectorTab('network');
      }
      const st = normalizeNutritionRunStatus(resp.run?.status);
      setActionMsg(
        `Nutrition Risk run registered with server status "${formatNutritionStatusLabel(st)}" — no live training started and no scores fabricated.`
      );
      await Promise.all([loadData(), loadNutritionSummary()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to register Nutrition Risk run.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memTitle.trim() || !memBody.trim()) return;
    setSubmitting(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      await authedFetch('/api/platform/memory', 'POST', {
        category: memCategory,
        title: memTitle.trim(),
        body: memBody.trim(),
        evidenceRef: memRef.trim(),
      });
      setMemTitle('');
      setMemBody('');
      setMemRef('');
      setActionMsg('Durable research memory entry recorded.');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save memory entry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordReleaseAudit = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const data = await authedFetch('/api/platform/releases/audit-snapshot', 'POST', {
        releaseTag: releaseTag.trim() || undefined,
      });
      if (data) {
        setReleaseTag('');
        setActionMsg(
          data.audit?.releaseBlocked
            ? 'Audit snapshot saved: Release remains BLOCKED until all PeteyPlant manifest gates pass.'
            : 'Audit snapshot saved: Release candidate passed all PeteyPlant manifest gates.'
        );
        await loadData();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to record release audit.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateSourceRights = async (sourceId: string, rightsStatus: string) => {
    setSubmitting(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      await authedFetch(`/api/platform/sources/${encodeURIComponent(sourceId)}/rights`, 'PATCH', {
        rightsStatus,
      });
      setActionMsg(`Updated rights review status to "${rightsStatus}".`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update source rights.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportGatedManifest = () => {
    const { audit, jsonl } = buildPeteyPlantManifestJsonl(labTasks);
    if (audit.releaseBlocked) {
      setErrorMsg(
        `Export blocked: ${audit.blockers[0] || 'Dataset does not satisfy PeteyPlant manifest contract.'}`
      );
      return;
    }
    triggerTextDownload(
      `peteyplant-gold-manifest-${new Date().toISOString().slice(0, 10)}.jsonl`,
      jsonl,
      'application/x-ndjson'
    );
    setActionMsg(`Exported ${audit.eligibleCount} verified Gold rows for PeteyPlant.`);
  };

  const sectionHeaders: Record<
    PlatformSection,
    { kicker: string; title: string; description: string }
  > = {
    overview: {
      kicker: 'Independent botanical data engineering & ML platform',
      title: 'Research Operations Overview',
      description:
        'Normalized botanical taxa, physical plant instances, scientific protocols, Bronze-to-Gold curation, and downstream PeteyPlant release readiness.',
    },
    'data-ops': {
      kicker: 'Bronze intake, rights review & quality intelligence',
      title: 'Data Operations & Quality Center',
      description:
        'Manage external botanical sources (GBIF, iNaturalist, Pl@ntNet, Kew, TRY, GRooT), review usage rights, enforce 8-stage deduplication, and audit data quality queues.',
    },
    experiments: {
      kicker: 'Standardized indoor botany protocols & gravimetric telemetry',
      title: 'Scientific Experiments & Telemetry',
      description:
        'Register controlled experiments (RT-01 through RT-05), log gravimetric watering mass balances, and keep raw probe indices strictly separated from calibrated VWC.',
    },
    'ml-ops': {
      kicker: 'Independent ML workbench, backbones & training gates',
      title: 'ML Experiments & Model Registry',
      description:
        'Track BioCLIP, DINOv2, MobileNetV3, SAM 2, and tabular hydrology runs. Training promotion is blocked until leakage-free Gold datasets exist.',
    },
    memory: {
      kicker: 'Durable scientific provenance & adjudication log',
      title: 'Research Memory & Revision History',
      description:
        'Persistent ledger of open research questions, rejected unverified claims, known model failures, and human-reviewed annotation revisions.',
    },
    releases: {
      kicker: 'Downstream PeteyPlant contract (petey-lens-1)',
      title: 'Gold Dataset Releases & Export Gate',
      description:
        'Enforces PeteyPlant manifest.py invariants: rights approval, original indoor photographs, human review on val/test, zero instance/cluster leakage, and zero synthetic contamination.',
    },
  };

  const headerMeta = sectionHeaders[section];

  return (
    <div className="space-y-6">
      {section === 'overview' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 lg:items-end gap-5 pb-6 border-b border-[#DBDCD3]">
          <div className="lg:col-span-7 min-w-0">
            <p className="text-xs font-semibold tracking-wider text-[#556258] mb-1.5">
              {headerMeta.kicker}
            </p>
            <h1 className="font-serif text-[30px] sm:text-[36px] leading-[1.12] font-medium tracking-[-0.025em] text-[#1B261E]">
              {headerMeta.title}
            </h1>
            <p className="mt-2 text-[14.5px] text-[#556258] leading-relaxed max-w-2xl">
              {headerMeta.description}
            </p>
          </div>

          <div className="lg:col-span-5 flex flex-col gap-1.5">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="relative flex-1 min-w-0">
                <Search
                  className="w-4 h-4 text-[#556258] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  aria-label="Fuzzy search observations, experiments, and species"
                  value={overviewSearch}
                  onChange={(e) => setOverviewSearch(e.target.value)}
                  placeholder="Fuzzy search observations, experiments, species…"
                  className="mac-input w-full h-[38px] pl-9 pr-8 text-xs text-[#1B261E] placeholder:text-[#728075]"
                />
                {overviewSearch && (
                  <button
                    type="button"
                    onClick={() => setOverviewSearch('')}
                    aria-label="Clear fuzzy search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-[#556258] hover:text-[#1B261E] hover:bg-[#EAECE5] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={loadData}
                disabled={loading}
                className="mac-button-secondary h-[38px] shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
            {normalizedOverviewQuery && (
              <div className="flex items-center justify-between text-xs text-[#4B5950] px-0.5">
                <span className="font-mono tabular-nums">
                  {overviewSearchResults.counts.all} fuzzy match
                  {overviewSearchResults.counts.all === 1 ? '' : 'es'} across view
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setOverviewSearch('');
                    setOverviewScope('all');
                  }}
                  className="font-semibold text-[#1E4332] hover:underline cursor-pointer"
                >
                  Clear filter
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <PageHeader
          kicker={headerMeta.kicker}
          title={headerMeta.title}
          description={headerMeta.description}
          action={
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          }
        />
      )}

      {!user && (
        <div className="mac-panel px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-[#FCFBF8]">
          <p className="text-xs text-[#3F4E43] inline-flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-[#224434] shrink-0" aria-hidden="true" />
            <span>
              Viewing in read-only mode. Sign in with Google to register physical plants, log
              gravimetric measurements, update source rights, or record release audits.
            </span>
          </p>
          <button
            type="button"
            onClick={signInWithGoogle}
            className="mac-button-primary px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
          >
            Sign in with Google
          </button>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="px-4 py-3 rounded-[10px] bg-[#F7DFDA] border border-[#E5B9B0] text-xs text-[#8A2B24] flex items-center justify-between gap-3"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="underline font-semibold cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {actionMsg && (
        <div
          role="status"
          className="px-4 py-3 rounded-[10px] bg-[#E3ECE0] border border-[#C6D7C2] text-xs text-[#173626] flex items-center justify-between gap-3"
        >
          <span>{actionMsg}</span>
          <button
            type="button"
            onClick={() => setActionMsg(null)}
            className="underline font-semibold cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* SECTION 1: RESEARCH OPERATIONS OVERVIEW */}
      {section === 'overview' && (
        <div className="space-y-6">
          <section className="mac-panel grid grid-cols-2 lg:grid-cols-6 divide-y lg:divide-y-0 lg:divide-x divide-[#D8DAD0]">
            <div className="p-4 sm:p-5">
              <p className="text-[13px] font-semibold text-[#4B5950]">Canonical taxa</p>
              <p className="mt-1.5 font-mono text-[26px] leading-none font-semibold text-[#162019] tabular-nums">
                {overview?.taxa.length ?? 0}
              </p>
              <p className="mt-1 text-xs text-[#4B5950]">Kew POWO aligned</p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-[13px] font-semibold text-[#4B5950]">Physical plants</p>
              <p className="mt-1.5 font-mono text-[26px] leading-none font-semibold text-[#1E4332] tabular-nums">
                {overview?.plants.length ?? 0}
              </p>
              <p className="mt-1 text-xs text-[#4B5950]">Tracked instances</p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-[13px] font-semibold text-[#4B5950]">Research protocols</p>
              <p className="mt-1.5 font-mono text-[26px] leading-none font-semibold text-[#162019] tabular-nums">
                {overview?.experiments.length ?? 0}
              </p>
              <p className="mt-1 text-xs text-[#4B5950]">RT-01 through RT-05</p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-[13px] font-semibold text-[#4B5950]">Telemetry logs</p>
              <p className="mt-1.5 font-mono text-[26px] leading-none font-semibold text-[#162019] tabular-nums">
                {overview?.telemetry.length ?? 0}
              </p>
              <p className="mt-1 text-xs text-[#4B5950]">Measured points</p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-[13px] font-semibold text-[#4B5950]">Gold eligible</p>
              <p
                className={`mt-1.5 font-mono text-[26px] leading-none font-semibold tabular-nums ${
                  manifestAudit.releaseBlocked ? 'text-[#8F241E]' : 'text-[#1E4332]'
                }`}
              >
                {manifestAudit.eligibleCount}
              </p>
              <p className="mt-1 text-xs text-[#4B5950]">
                {manifestAudit.releaseBlocked ? 'Release blocked' : 'Gate ready'}
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-[13px] font-semibold text-[#4B5950]">Memory entries</p>
              <p className="mt-1.5 font-mono text-[26px] leading-none font-semibold text-[#162019] tabular-nums">
                {overview?.memory.length ?? 0}
              </p>
              <p className="mt-1 text-xs text-[#4B5950]">Durable findings</p>
            </div>
          </section>

          {/* Active Observations, Experiments, Species & Projects Filter Feed */}
          <section className="mac-panel p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter scope">
                {(
                  [
                    { id: 'all', label: 'All', count: overviewSearchResults.counts.all },
                    { id: 'projects', label: 'Experiments', count: overviewSearchResults.counts.projects },
                    { id: 'tasks', label: 'Observations & Tasks', count: overviewSearchResults.counts.tasks },
                    { id: 'specimens', label: 'Species & Plants', count: overviewSearchResults.counts.specimens },
                    { id: 'ml', label: 'ML Runs', count: overviewSearchResults.counts.ml },
                    { id: 'knowledge', label: 'Sources & Memory', count: overviewSearchResults.counts.knowledge },
                  ] as const
                ).map((tab) => {
                  const active = overviewScope === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setOverviewScope(tab.id)}
                      className={`px-3 py-1.5 rounded-[7px] border text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#1E4332] border-[#153124] text-white'
                          : 'bg-[#FCFBF8] border-[#D8DAD0] text-[#334138] hover:bg-[#F4F3EE]'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`font-mono text-xs tabular-nums ${
                          active ? 'text-[#CFE0D4]' : 'text-[#4B5950]'
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-3 text-xs">
                <span className="text-[#556258] font-mono tabular-nums">
                  {normalizedOverviewQuery
                    ? `${overviewSearchResults.scopedItems.length} fuzzy matches`
                    : `${overviewSearchResults.scopedItems.length} active records`}
                </span>
                {normalizedOverviewQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setOverviewSearch('');
                      setOverviewScope('all');
                    }}
                    className="text-[#224434] font-semibold hover:underline cursor-pointer"
                  >
                    Reset filter
                  </button>
                )}
              </div>
            </div>

            {/* Active Tasks & Projects Filtered Feed */}
            <div className="pt-3 border-t border-[#ECECE5] space-y-2.5">

              {overviewSearchResults.scopedItems.length === 0 ? (
                <div className="p-4 rounded-[9px] bg-[#F4F3EE] border border-[#DBDCD3] text-xs text-[#556258] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    No active tasks, projects, or records match &ldquo;{overviewSearch}&rdquo; in this scope.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setOverviewSearch('');
                      setOverviewScope('all');
                    }}
                    className="mac-button-secondary px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer"
                  >
                    Clear search
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[340px] overflow-y-auto pr-0.5">
                  {overviewSearchResults.scopedItems
                    .slice(0, normalizedOverviewQuery ? 30 : 8)
                    .map((item) => (
                      <div
                        key={item.id}
                        className="p-3.5 rounded-[9px] bg-[#F4F3EE] border border-[#D8DAD0] flex items-start justify-between gap-3 text-sm"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-semibold text-[#4B5950]">
                              {item.kindLabel}
                            </span>
                            <span className="text-[#9FA695]" aria-hidden="true">·</span>
                            <span className="font-mono text-xs font-semibold text-[#1E4332]">
                              {item.code}
                            </span>
                          </div>
                          <p className="font-semibold text-[#162019] truncate">{item.title}</p>
                          <p className="text-xs text-[#4B5950] line-clamp-1">
                            {item.subtitle}
                          </p>
                          <p
                            className={`font-mono text-xs font-semibold pt-0.5 ${
                              item.statusTone === 'green'
                                ? 'text-[#1E4332]'
                                : item.statusTone === 'red'
                                  ? 'text-[#8F241E]'
                                  : item.statusTone === 'amber'
                                    ? 'text-[#78490B]'
                                    : 'text-[#4B5950]'
                            }`}
                          >
                            {item.statusLabel}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => navigate(item.targetView)}
                          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] bg-white border border-[#D8DAD0] text-xs font-semibold text-[#1E4332] hover:bg-[#E3ECE0] cursor-pointer"
                        >
                          <span>Open</span>
                          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                </div>
              )}

              {!normalizedOverviewQuery && overviewSearchResults.scopedItems.length > 8 && (
                <p className="text-xs text-[#4B5950]">
                  Showing 8 of {overviewSearchResults.scopedItems.length} items — type in the global search bar or choose a category tab above to narrow results.
                </p>
              )}
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Register Physical Plant Instance */}
            <section className="mac-panel p-6 lg:col-span-5 space-y-4">
              <div className="pb-3 border-b border-[#DBDCD3]">
                <h2 className="font-serif text-xl font-medium text-[#1B261E] inline-flex items-center gap-2">
                  <Sprout className="w-4 h-4 text-[#224434]" aria-hidden="true" />
                  <span>Register physical plant instance</span>
                </h2>
                <p className="text-xs text-[#556258] mt-0.5">
                  Every real indoor specimen requires a stable <span className="font-mono">plant_instance_id</span>{' '}
                  so multi-angle photos and longitudinal telemetry never leak across ML splits.
                </p>
              </div>

              <form onSubmit={handleRegisterPlant} className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="plt-code" className="block font-semibold text-[#3F4E43] mb-1">
                      Instance code
                    </label>
                    <input
                      id="plt-code"
                      required
                      placeholder="e.g. PLT-MON-001"
                      value={plantCode}
                      onChange={(e) => setPlantCode(e.target.value)}
                      className="mac-input w-full px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="plt-sp" className="block font-semibold text-[#3F4E43] mb-1">
                      Species
                    </label>
                    <select
                      id="plt-sp"
                      value={plantSpecies}
                      onChange={(e) => setPlantSpecies(e.target.value)}
                      className="mac-input w-full px-2.5 py-1.5 text-xs"
                    >
                      {SPECIES_REGISTRY.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.commonName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="plt-vol" className="block font-semibold text-[#3F4E43] mb-1">
                      Pot volume (Litres)
                    </label>
                    <input
                      id="plt-vol"
                      type="number"
                      step="0.1"
                      min="0.2"
                      max="40"
                      value={plantPotVolL}
                      onChange={(e) => setPlantPotVolL(e.target.value)}
                      className="mac-input w-full px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="plt-h" className="block font-semibold text-[#3F4E43] mb-1">
                      Interior height (cm)
                    </label>
                    <input
                      id="plt-h"
                      type="number"
                      step="0.5"
                      min="6"
                      max="60"
                      value={plantPotHeightCm}
                      onChange={(e) => setPlantPotHeightCm(e.target.value)}
                      className="mac-input w-full px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="plt-mix" className="block font-semibold text-[#3F4E43] mb-1">
                      Substrate mix
                    </label>
                    <select
                      id="plt-mix"
                      value={plantSubstrate}
                      onChange={(e) => setPlantSubstrate(e.target.value)}
                      className="mac-input w-full px-2.5 py-1.5 text-xs"
                    >
                      <option value="chunky-aroid">Chunky Aroid Mix</option>
                      <option value="gritty-succulent">Gritty Mineral Succulent</option>
                      <option value="moisture-aerated">Aerated Rainforest Mix</option>
                      <option value="standard-peat">Standard Peat Mix</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="plt-carb" className="block font-semibold text-[#3F4E43] mb-1">
                      Carbon amendment
                    </label>
                    <select
                      id="plt-carb"
                      value={plantCarbon}
                      onChange={(e) => setPlantCarbon(e.target.value as CarbonMaterialType)}
                      className="mac-input w-full px-2.5 py-1.5 text-xs"
                    >
                      {CARBON_MATERIAL_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap gap-4 pt-1">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-[#1B261E]">
                    <input
                      type="checkbox"
                      checked={plantDrainage}
                      onChange={(e) => setPlantDrainage(e.target.checked)}
                      className="accent-[#224434]"
                    />
                    <span>Open drainage hole</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-[#1B261E]">
                    <input
                      type="checkbox"
                      checked={plantBottomStone}
                      onChange={(e) => setPlantBottomStone(e.target.checked)}
                      className="accent-[#224434]"
                    />
                    <span>Has bottom gravel/stone layer (control test)</span>
                  </label>
                </div>

                <div>
                  <label htmlFor="plt-notes" className="block font-semibold text-[#3F4E43] mb-1">
                    Specimen notes (location, light exposure, repot date)
                  </label>
                  <input
                    id="plt-notes"
                    value={plantNotes}
                    onChange={(e) => setPlantNotes(e.target.value)}
                    placeholder="e.g. East window bench, repotted 2026-10-12"
                    className="mac-input w-full px-2.5 py-1.5 text-xs"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting || !user}
                  className="mac-button-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Register plant instance</span>
                </button>
              </form>
            </section>

            {/* Canonical Taxa & Physical Plant Registry */}
            <div className="lg:col-span-7 space-y-6">
              <section className="mac-panel p-6 space-y-4">
                <div className="pb-3 border-b border-[#DBDCD3] flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-serif text-xl font-medium text-[#1B261E]">
                      Canonical Botanical Taxonomy (Kew POWO &amp; PeteyPlant Parity)
                    </h3>
                    <p className="text-xs text-[#556258] mt-0.5">
                      Maps every PeteyCare taxon to PeteyPlant&apos;s <span className="font-mono">petey-lens-1</span> key and Kew accepted nomenclature.
                    </p>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[#DBDCD3] text-[#556258]">
                        <th className="py-2 pr-3 text-left font-semibold">Common Name</th>
                        <th className="py-2 px-3 text-left font-semibold">PeteyPlant Key</th>
                        <th className="py-2 px-3 text-left font-semibold">Kew POWO Accepted Name</th>
                        <th className="py-2 pl-3 text-right font-semibold">Family</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECECE5]">
                      {(overviewSearchResults.taxa).map((t) => (
                        <tr key={t.speciesId}>
                          <td className="py-2.5 pr-3 font-semibold text-[#162019]">{t.commonName}</td>
                          <td className="py-2.5 px-3 font-mono text-xs text-[#334138]">
                            {t.peteyplantTaxonKey}
                          </td>
                          <td className="py-2.5 px-3 italic text-[#1E4332]">
                            {t.kewAcceptedName}
                            {t.kewAcceptedName !== t.peteyplantTaxonKey && (
                              <span className="not-italic ml-1.5 font-mono text-xs text-[#78490B]">
                                (synonym mapped)
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pl-3 text-right text-[#4B5950]">{t.familyName}</td>
                        </tr>
                      ))}
                      {overviewSearchResults.taxa.length === 0 && (
                        <tr>
                          <td colSpan={4} className="py-4 text-center text-[#4B5950]">
                            No canonical taxa match &ldquo;{overviewSearch}&rdquo;.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="mac-panel p-6 space-y-3">
                <div className="pb-3 border-b border-[#D8DAD0] flex items-center justify-between">
                  <h3 className="font-serif text-xl font-medium text-[#162019]">
                    Registered Physical Plant Instances (
                    {normalizedOverviewQuery
                      ? `${overviewSearchResults.plants.length} / ${overview?.plants.length ?? 0}`
                      : overview?.plants.length ?? 0}
                    )
                  </h3>
                  <button
                    type="button"
                    onClick={() => navigate('experiments')}
                    className="text-xs font-semibold text-[#1E4332] hover:underline cursor-pointer"
                  >
                    Log telemetry →
                  </button>
                </div>
                {!overview?.plants.length ? (
                  <p className="text-sm text-[#4B5950] py-2">
                    No physical indoor plants registered yet. Register your first container plant on
                    the left to attach real photographs and gravimetric measurements.
                  </p>
                ) : overviewSearchResults.plants.length === 0 ? (
                  <p className="text-sm text-[#4B5950] py-2">
                    No registered physical plants match &ldquo;{overviewSearch}&rdquo;.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E4E5DC]">
                    {overviewSearchResults.plants.map((p) => (
                      <div key={p.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-[13px]">
                        <div>
                          <span className="font-mono font-semibold text-[#162019]">
                            {p.instanceCode}
                          </span>
                          <span className="text-[#4B5950]"> · {p.speciesId} · {p.substrateMix}</span>
                          {p.notes && <p className="text-xs text-[#4B5950] mt-0.5">{p.notes}</p>}
                        </div>
                        <div className="font-mono text-xs text-[#334138] tabular-nums">
                          {p.potVolumeL ? `${p.potVolumeL} L` : '— L'} ·{' '}
                          {p.potHeightCm ? `${p.potHeightCm} cm` : '— cm'} ·{' '}
                          {p.hasDrainageHole ? 'Drained' : 'Sealed'} · {p.carbonMaterial}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: DATA OPERATIONS & QUALITY CENTER */}
      {section === 'data-ops' && (
        <div className="space-y-6">
          {/* Bronze Source Registry with Rights Review Controls */}
          <section className="mac-panel p-6 space-y-4">
            <div className="pb-3 border-b border-[#DBDCD3] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-serif text-xl font-medium text-[#1B261E]">
                  Bronze Source Registry &amp; Usage-Rights Governance
                </h2>
                <p className="text-xs text-[#556258] mt-0.5">
                  Every external biodiversity source must complete license &amp; usage-rights review before ingestion into Silver/Gold datasets.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('models')}
                className="mac-button-secondary px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Open Annotation Studio
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#DBDCD3] text-[#556258]">
                    <th className="py-2 pr-3 text-left font-semibold">Source</th>
                    <th className="py-2 px-3 text-left font-semibold">Type</th>
                    <th className="py-2 px-3 text-left font-semibold">License &amp; Provenance Policy</th>
                    <th className="py-2 pl-3 text-right font-semibold">Rights Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECECE5]">
                  {(overview?.sources ?? []).map((src) => (
                    <tr key={src.id}>
                      <td className="py-2.5 pr-3">
                        <p className="font-semibold text-[#162019]">{src.sourceName}</p>
                        <p className="font-mono text-xs text-[#4B5950]">{src.sourceCode}</p>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-[#334138]">
                        {src.sourceType}
                      </td>
                      <td className="py-2.5 px-3 text-[#334138] max-w-md">
                        <p className="font-semibold text-[#162019]">{src.licenseSummary}</p>
                        <p className="text-xs text-[#4B5950] mt-0.5">{src.notes}</p>
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <select
                          aria-label={`Rights status for ${src.sourceName}`}
                          value={src.rightsStatus}
                          disabled={!user || submitting}
                          onChange={(e) => handleUpdateSourceRights(src.id, e.target.value)}
                          className={`mac-input px-2 py-1 text-xs font-semibold ${
                            src.rightsStatus === 'approved'
                              ? 'text-[#224434]'
                              : src.rightsStatus === 'rejected'
                                ? 'text-[#8A2B24]'
                                : 'text-[#6B4A14]'
                          }`}
                        >
                          <option value="unreviewed">Unreviewed</option>
                          <option value="approved">Approved</option>
                          <option value="restricted">Restricted</option>
                          <option value="rejected">Rejected</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Multi-Stage Duplicate & Leakage Center */}
            <section className="mac-panel p-6 lg:col-span-6 space-y-4">
              <div className="pb-3 border-b border-[#DBDCD3]">
                <h3 className="font-serif text-xl font-medium text-[#1B261E] inline-flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#224434]" aria-hidden="true" />
                  <span>8-Stage Duplicate &amp; Leakage Pipeline</span>
                </h3>
                <p className="text-xs text-[#556258] mt-0.5">
                  Multi-stage deduplication architecture preventing identical, near-duplicate, and same-plant images from crossing train/val/test boundaries.
                </p>
              </div>
              <ol className="space-y-2 text-xs">
                {DUPLICATE_PIPELINE_STAGES.map((st) => (
                  <li
                    key={st.stage}
                    className="p-3 rounded-[9px] bg-[#F4F3EE] border border-[#DBDCD3]"
                  >
                    <p className="font-semibold text-[#1B261E]">{st.stage}</p>
                    <p className="text-[#556258] mt-0.5">{st.role}</p>
                  </li>
                ))}
              </ol>
            </section>

            {/* Live Data Quality Intelligence Center */}
            <section className="mac-panel p-6 lg:col-span-6 space-y-4">
              <div className="pb-3 border-b border-[#DBDCD3]">
                <h3 className="font-serif text-xl font-medium text-[#1B261E] inline-flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-[#224434]" aria-hidden="true" />
                  <span>Data Quality Intelligence Scanner</span>
                </h3>
                <p className="text-xs text-[#556258] mt-0.5">
                  Audits synced Annotation Studio tasks ({labTasks.length.toLocaleString()} scanned) into blocking, review-required, and informational queues.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-[9px] bg-[#F7DFDA] border border-[#E5B9B0]">
                  <p className="font-semibold text-[#8A2B24]">Blocking</p>
                  <p className="mt-1 font-mono text-xl font-semibold text-[#8A2B24] tabular-nums">
                    {qualityAudit.blockingCount}
                  </p>
                </div>
                <div className="p-3 rounded-[9px] bg-[#F5E9CE] border border-[#E2CCA0]">
                  <p className="font-semibold text-[#6B4A14]">Review required</p>
                  <p className="mt-1 font-mono text-xl font-semibold text-[#6B4A14] tabular-nums">
                    {qualityAudit.reviewRequiredCount}
                  </p>
                </div>
                <div className="p-3 rounded-[9px] bg-[#F4F3EE] border border-[#DBDCD3]">
                  <p className="font-semibold text-[#3F4E43]">Informational</p>
                  <p className="mt-1 font-mono text-xl font-semibold text-[#1B261E] tabular-nums">
                    {qualityAudit.informationalCount}
                  </p>
                </div>
              </div>

              {qualityAudit.findings.length === 0 ? (
                <p className="text-xs text-[#556258] py-3">
                  No active tasks loaded in Annotation Studio yet, or zero quality issues detected.
                </p>
              ) : (
                <div className="divide-y divide-[#ECECE5] max-h-[420px] overflow-y-auto">
                  {qualityAudit.findings.slice(0, 40).map((f) => (
                    <div key={f.id} className="py-2.5 text-[13px] space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-[#162019]">
                          {f.ruleCode}
                        </span>
                        <span
                          className={`font-mono text-xs font-semibold ${
                            f.severity === 'blocking'
                              ? 'text-[#8F241E]'
                              : f.severity === 'review_required'
                                ? 'text-[#78490B]'
                                : 'text-[#4B5950]'
                          }`}
                        >
                          {f.severity.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="text-[#334138]">{f.summary}</p>
                      <p className="font-mono text-xs text-[#4B5950]">Sample: {f.sampleId}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* SECTION 3: SCIENTIFIC EXPERIMENTS & GRAVIMETRIC TELEMETRY */}
      {section === 'experiments' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Active & Planned Research Protocols */}
            <section className="mac-panel p-6 lg:col-span-7 space-y-4">
              <div className="pb-3 border-b border-[#D8DAD0]">
                <h2 className="font-serif text-xl font-medium text-[#162019] inline-flex items-center gap-2">
                  <FlaskConical className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
                  <span>Standardized Research Protocols ({overview?.experiments.length ?? 0})</span>
                </h2>
                <p className="text-sm text-[#4B5950] mt-0.5">
                  Open tasks replace unverified assumptions with gravimetric, RhizoVision, and replicated container measurements.
                </p>
              </div>

              <div className="space-y-3">
                {(overview?.experiments ?? []).map((exp) => (
                  <article
                    key={exp.id}
                    className="p-4 rounded-[10px] bg-[#F4F3EE] border border-[#D8DAD0] space-y-2 text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#162019]">
                        <span className="font-mono text-[#1E4332]">{exp.code}</span> · {exp.title}
                      </span>
                      <span className="font-mono text-xs text-[#78490B] font-semibold">
                        {exp.status} · {exp.protocolType}
                      </span>
                    </div>
                    <p className="text-[#334138] leading-relaxed">
                      <strong>Hypothesis:</strong> {exp.hypothesis}
                    </p>
                    {(exp.controlsDescription || exp.uncertaintyNote) && (
                      <DisclosureSection title="Controls & uncertainty notes">
                        <div className="space-y-1.5 text-[13px] text-[#334138]">
                          {exp.controlsDescription && (
                            <p>
                              <strong>Controls:</strong> {exp.controlsDescription}
                            </p>
                          )}
                          {exp.uncertaintyNote && (
                            <p>
                              <strong>Uncertainty:</strong> {exp.uncertaintyNote}
                            </p>
                          )}
                        </div>
                      </DisclosureSection>
                    )}
                  </article>
                ))}
              </div>
            </section>

            {/* Create New Protocol + Log Telemetry */}
            <div className="lg:col-span-5 space-y-6">
              {/* Gravimetric & Microclimate Telemetry Logger */}
              <section className="mac-panel p-6 space-y-4">
                <div className="pb-3 border-b border-[#DBDCD3]">
                  <h3 className="font-serif text-xl font-medium text-[#1B261E] inline-flex items-center gap-2">
                    <Thermometer className="w-4 h-4 text-[#224434]" aria-hidden="true" />
                    <span>Log gravimetric &amp; sensor telemetry</span>
                  </h3>
                  <p className="text-xs text-[#556258] mt-0.5">
                    Strictly separates raw probe index (%) from calibrated VWC (%) and automatically computes Vapor Pressure Deficit (VPD kPa).
                  </p>
                </div>

                <form onSubmit={handleLogTelemetry} className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="tel-plt" className="block font-semibold text-[#3F4E43] mb-1">
                        Physical plant
                      </label>
                      <select
                        id="tel-plt"
                        value={telPlantId}
                        onChange={(e) => setChosenTelPlantId(e.target.value)}
                        className="mac-input w-full px-2.5 py-1.5 text-xs"
                      >
                        <option value="">Select plant…</option>
                        {(overview?.plants ?? []).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.instanceCode} ({p.speciesId})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="tel-exp" className="block font-semibold text-[#3F4E43] mb-1">
                        Protocol (optional)
                      </label>
                      <select
                        id="tel-exp"
                        value={telExperimentId}
                        onChange={(e) => setTelExperimentId(e.target.value)}
                        className="mac-input w-full px-2 py-1.5 text-xs"
                      >
                        <option value="">None</option>
                        {(overview?.experiments ?? []).map((ex) => (
                          <option key={ex.id} value={ex.id}>
                            {ex.code}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="tel-dev" className="block font-semibold text-[#3F4E43] mb-1">
                        Sensor device
                      </label>
                      <input
                        id="tel-dev"
                        value={telDevice}
                        onChange={(e) => setTelDevice(e.target.value)}
                        className="mac-input w-full px-2 py-1.5 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="tel-cal" className="block font-semibold text-[#3F4E43] mb-1">
                        Calibration status
                      </label>
                      <select
                        id="tel-cal"
                        value={telCalStatus}
                        onChange={(e) =>
                          setTelCalStatus(
                            e.target.value as
                              | 'uncalibrated'
                              | 'substrate_calibrated'
                              | 'gravimetric_reference'
                          )
                        }
                        className="mac-input w-full px-2 py-1.5 text-xs"
                      >
                        <option value="uncalibrated">Uncalibrated probe</option>
                        <option value="substrate_calibrated">Substrate calibrated</option>
                        <option value="gravimetric_reference">Gravimetric reference</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="tel-raw" className="block font-semibold text-[#3F4E43] mb-1">
                        Raw probe index (%)
                      </label>
                      <input
                        id="tel-raw"
                        type="number"
                        step="0.1"
                        placeholder="e.g. 42.0"
                        value={telRawMoisture}
                        onChange={(e) => setTelRawMoisture(e.target.value)}
                        className="mac-input w-full px-2 py-1.5 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="tel-vwc" className="block font-semibold text-[#3F4E43] mb-1">
                        Calibrated VWC (%)
                      </label>
                      <input
                        id="tel-vwc"
                        type="number"
                        step="0.1"
                        placeholder="Blank if uncalibrated"
                        value={telCalVwc}
                        onChange={(e) => setTelCalVwc(e.target.value)}
                        className="mac-input w-full px-2 py-1.5 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="tel-mb" className="block font-semibold text-[#3F4E43] mb-1">
                        Pot mass before (g)
                      </label>
                      <input
                        id="tel-mb"
                        type="number"
                        step="0.5"
                        placeholder="e.g. 1420"
                        value={telMassBefore}
                        onChange={(e) => setTelMassBefore(e.target.value)}
                        className="mac-input w-full px-2 py-1.5 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="tel-ma" className="block font-semibold text-[#3F4E43] mb-1">
                        Pot mass after (g)
                      </label>
                      <input
                        id="tel-ma"
                        type="number"
                        step="0.5"
                        placeholder="e.g. 1680"
                        value={telMassAfter}
                        onChange={(e) => setTelMassAfter(e.target.value)}
                        className="mac-input w-full px-2 py-1.5 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="tel-wml" className="block font-semibold text-[#3F4E43] mb-1">
                        Water applied (mL)
                      </label>
                      <input
                        id="tel-wml"
                        type="number"
                        step="1"
                        value={telWaterMl}
                        onChange={(e) => setTelWaterMl(e.target.value)}
                        className="mac-input w-full px-2 py-1.5 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="tel-run" className="block font-semibold text-[#3F4E43] mb-1">
                        Saucer runoff (mL)
                      </label>
                      <input
                        id="tel-run"
                        type="number"
                        step="1"
                        value={telRunoffMl}
                        onChange={(e) => setTelRunoffMl(e.target.value)}
                        className="mac-input w-full px-2 py-1.5 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="tel-t" className="block font-semibold text-[#3F4E43] mb-1">
                        Temp (°C) · RH (%)
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          id="tel-t"
                          type="number"
                          step="0.1"
                          value={telTempC}
                          onChange={(e) => setTelTempC(e.target.value)}
                          className="mac-input px-2 py-1.5 font-mono text-xs"
                        />
                        <input
                          aria-label="Relative humidity percent"
                          type="number"
                          step="1"
                          value={telRhPct}
                          onChange={(e) => setTelRhPct(e.target.value)}
                          className="mac-input px-2 py-1.5 font-mono text-xs"
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="tel-ppfd" className="block font-semibold text-[#3F4E43] mb-1">
                        Light PPFD (µmol/m²/s)
                      </label>
                      <input
                        id="tel-ppfd"
                        type="number"
                        step="1"
                        placeholder="Optional"
                        value={telPpfd}
                        onChange={(e) => setTelPpfd(e.target.value)}
                        className="mac-input w-full px-2 py-1.5 font-mono text-xs"
                      />
                    </div>
                  </div>
                  <input
                    aria-label="Telemetry notes"
                    placeholder="Measurement notes or calibration reference..."
                    value={telNotes}
                    onChange={(e) => setTelNotes(e.target.value)}
                    className="mac-input w-full px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={submitting || !user || !telPlantId}
                    className="mac-button-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Save telemetry observation</span>
                  </button>
                </form>
              </section>

              {/* Register New Research Protocol */}
              <section className="mac-panel p-6 space-y-3">
                <h3 className="font-serif text-lg font-medium text-[#1B261E]">
                  Register new research protocol
                </h3>
                <form onSubmit={handleCreateExperiment} className="space-y-2.5 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      placeholder="Code (e.g. RT-06)"
                      value={expCode}
                      onChange={(e) => setExpCode(e.target.value)}
                      className="mac-input px-2.5 py-1.5 font-mono text-xs"
                    />
                    <select
                      value={expProtocolType}
                      onChange={(e) => setExpProtocolType(e.target.value)}
                      className="mac-input px-2.5 py-1.5 text-xs"
                    >
                      <option value="moisture_calibration">Moisture calibration</option>
                      <option value="root_morphology">Root morphology</option>
                      <option value="container_hydrology">Container hydrology</option>
                      <option value="carbon_amendment">Carbon amendment</option>
                      <option value="watering_trial">Watering trial</option>
                    </select>
                  </div>
                  <input
                    required
                    placeholder="Protocol title"
                    value={expTitle}
                    onChange={(e) => setExpTitle(e.target.value)}
                    className="mac-input w-full px-2.5 py-1.5 text-xs"
                  />
                  <textarea
                    required
                    rows={2}
                    placeholder="Testable scientific hypothesis..."
                    value={expHypothesis}
                    onChange={(e) => setExpHypothesis(e.target.value)}
                    className="mac-input w-full px-2.5 py-1.5 text-xs"
                  />
                  <input
                    placeholder="Experimental controls (replicates, control group)"
                    value={expControls}
                    onChange={(e) => setExpControls(e.target.value)}
                    className="mac-input w-full px-2.5 py-1.5 text-xs"
                  />
                  <input
                    placeholder="Measurement uncertainty & limitations"
                    value={expUncertainty}
                    onChange={(e) => setExpUncertainty(e.target.value)}
                    className="mac-input w-full px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={submitting || !user}
                    className="mac-button-secondary px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Register protocol
                  </button>
                </form>
              </section>
            </div>
          </div>

          {/* Recorded Telemetry Measurements Table */}
          <section className="mac-panel p-6 space-y-3">
            <h3 className="font-serif text-xl font-medium text-[#1B261E]">
              Recorded Gravimetric &amp; Microclimate Observations ({overview?.telemetry.length ?? 0})
            </h3>
            {!overview?.telemetry.length ? (
              <p className="text-xs text-[#556258] py-2">
                No gravimetric or sensor observations logged yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-[#DBDCD3] text-[#556258] font-sans">
                      <th className="py-2 pr-3 text-left font-semibold">Timestamp</th>
                      <th className="py-2 px-3 text-left font-semibold">Calibration</th>
                      <th className="py-2 px-3 text-right font-semibold">Raw %</th>
                      <th className="py-2 px-3 text-right font-semibold">Cal VWC %</th>
                      <th className="py-2 px-3 text-right font-semibold">Mass Δ (g)</th>
                      <th className="py-2 px-3 text-right font-semibold">Water / Runoff</th>
                      <th className="py-2 pl-3 text-right font-semibold">VPD (kPa)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECECE5]">
                    {overview.telemetry.map((t) => (
                      <tr key={t.id}>
                        <td className="py-2 pr-3 text-[#1B261E]">
                          {new Date(t.observedAt).toLocaleString()}
                        </td>
                        <td className="py-2 px-3 font-sans text-[#3F4E43]">
                          {t.calibrationStatus}
                        </td>
                        <td className="py-2 px-3 text-right">
                          {t.rawMoistureIndexPct ?? '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-[#224434]">
                          {t.calibratedVwcPct ?? 'null'}
                        </td>
                        <td className="py-2 px-3 text-right">
                          {t.potMassBeforeG !== null && t.potMassAfterG !== null
                            ? `${(t.potMassAfterG - t.potMassBeforeG).toFixed(1)}`
                            : '—'}
                        </td>
                        <td className="py-2 px-3 text-right">
                          {t.waterAppliedMl ?? '—'} / {t.runoffMl ?? '—'} mL
                        </td>
                        <td className="py-2 pl-3 text-right text-[#224434]">
                          {t.vpdKpa !== null ? t.vpdKpa.toFixed(3) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* SECTION 4: INDEPENDENT ML REGISTRY & MODEL FAMILIES */}
      {section === 'ml-ops' && (
        <div className="space-y-6">
          {/* NUTRITION RISK RESEARCH MODEL CARD (Strictly Separate from Lens Vision) */}
          <section
            data-testid="nutrition-risk-model-card"
            className="mac-panel p-6 space-y-4 border-l-4 border-l-[#224434]"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#DBDCD3]">
              <div className="space-y-1 max-w-3xl">
                <div className="flex flex-wrap items-center gap-2">
                  <FlaskConical className="w-4 h-4 text-[#224434]" aria-hidden="true" />
                  <h2 className="font-serif text-xl font-medium text-[#1B261E]">
                    Nutrition Risk Research
                  </h2>
                  <span className="rounded bg-[#EAF2ED] border border-[#C6D9CE] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#1B4230]">
                    Separate from Lens Vision
                  </span>
                </div>
                <p className="text-xs text-[#3F4E43] leading-relaxed">
                  Estimates the risk of a <strong>reviewer-defined adverse follow-up after feeding</strong>{' '}
                  (14–42 day window) for records with documented feeding and valid{' '}
                  <code className="font-mono">observed</code>/<code className="font-mono">measured</code>{' '}
                  provenance. Exploratory Lab risk estimate only — does not establish causality, tell users
                  whether to feed, diagnose a deficiency, or output an NPK dose. Deterministic nutrition rules
                  stay authoritative.
                </p>
              </div>
              <span
                data-testid="nutrition-risk-readiness"
                className={`shrink-0 rounded-md border px-3 py-1 font-mono text-xs font-semibold ${
                  nutritionSummary?.readinessStatus === 'ready_for_worker'
                    ? 'border-[#2D6A4F] bg-[#EAF3EE] text-[#173A2B]'
                    : 'border-[#D9BE82] bg-[#FAF4E4] text-[#613C08]'
                }`}
              >
                {nutritionSummaryLoading && !nutritionSummary
                  ? 'Checking reviewed outcomes…'
                  : nutritionSummary?.readinessLabel ?? 'Awaiting reviewed outcomes'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-lg border border-[#E0E2D9] bg-[#F7F7F3] p-3">
                <p className="font-mono text-[10px] uppercase text-[#56645A]">Eligible outcomes</p>
                <p className="mt-1 font-mono text-lg font-semibold text-[#162019]">
                  {nutritionSummary?.eligibleReviewedOutcomes ?? 0}
                </p>
                <p className="text-[11px] text-[#556258]">14–42d after fed</p>
              </div>
              <div className="rounded-lg border border-[#E0E2D9] bg-[#F7F7F3] p-3">
                <p className="font-mono text-[10px] uppercase text-[#56645A]">Specimen groups</p>
                <p className="mt-1 font-mono text-lg font-semibold text-[#162019]">
                  {nutritionSummary?.distinctSpecimenGroups ?? 0}
                </p>
                <p className="text-[11px] text-[#556258]">Zero-overlap splits</p>
              </div>
              <div className="rounded-lg border border-[#E0E2D9] bg-[#F7F7F3] p-3">
                <p className="font-mono text-[10px] uppercase text-[#56645A]">Unknown / unobserved</p>
                <p className="mt-1 font-mono text-lg font-semibold text-[#162019]">
                  {nutritionSummary?.unknownOrUnobservedOutcomes ?? 0}
                </p>
                <p className="text-[11px] text-[#556258]">Never filled as no harm</p>
              </div>
              <div className="rounded-lg border border-[#E0E2D9] bg-[#F7F7F3] p-3">
                <p className="font-mono text-[10px] uppercase text-[#56645A]">Starter models</p>
                <p className="mt-1 font-mono text-xs font-semibold text-[#162019]">
                  MLP (32→16) + LogReg
                </p>
                <p className="text-[11px] text-[#556258]">+ Base-rate + Rules audit</p>
              </div>
            </div>

            <form
              onSubmit={handleRegisterNutritionRun}
              className="flex flex-col md:flex-row md:items-end gap-3 pt-2 border-t border-[#ECECE5] text-xs"
            >
              <div className="flex-1">
                <label htmlFor="nr-run-name" className="block font-semibold text-[#3F4E43] mb-1">
                  Nutrition Risk run label
                </label>
                <input
                  id="nr-run-name"
                  placeholder="e.g. nutrition-risk-mlp-pilot-v1"
                  value={nrRunName}
                  onChange={(e) => setNrRunName(e.target.value)}
                  className="mac-input w-full px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
              <div className="w-full md:w-64">
                <label htmlFor="nr-backbone" className="block font-semibold text-[#3F4E43] mb-1">
                  Candidate / baseline architecture
                </label>
                <select
                  id="nr-backbone"
                  value={nrBackbone}
                  onChange={(e) => setNrBackbone(e.target.value)}
                  className="mac-input w-full px-2.5 py-1.5 font-mono text-xs"
                >
                  <option value="TabularMLP_32_16">TabularMLP (Dense 32 → 16 → 1)</option>
                  <option value="LogisticRegressionBaseline">LogisticRegressionBaseline (Linear)</option>
                  <option value="BaseRateReference">BaseRateReference (Prevalence)</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={submitting || !user}
                className="mac-button-primary inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Register Nutrition Risk run</span>
              </button>
            </form>
          </section>

          {/* SELECTED RUN INSPECTOR WITH OVERVIEW & NETWORK TABS */}
          <section
            data-testid="selected-run-inspector"
            className="mac-panel p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#DBDCD3]">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-wide text-[#556258]">
                  Selected Run Inspector
                </p>
                <h3 className="font-serif text-lg font-medium text-[#1B261E]">
                  {selectedRun ? selectedRun.runName : selectedRunArtifact.runName}
                </h3>
              </div>
              <div
                role="tablist"
                aria-label="Run inspector tabs"
                className="inline-flex rounded-lg border border-[#D4D8CE] bg-[#F2F3EE] p-1 text-xs"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={runInspectorTab === 'overview'}
                  data-testid="run-tab-overview"
                  onClick={() => setRunInspectorTab('overview')}
                  className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer transition-colors ${
                    runInspectorTab === 'overview'
                      ? 'bg-[#224434] text-white'
                      : 'text-[#3F4E43] hover:text-[#162019]'
                  }`}
                >
                  Overview &amp; Artifacts
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={runInspectorTab === 'network'}
                  data-testid="run-tab-network"
                  onClick={() => setRunInspectorTab('network')}
                  className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer transition-colors ${
                    runInspectorTab === 'network'
                      ? 'bg-[#224434] text-white'
                      : 'text-[#3F4E43] hover:text-[#162019]'
                  }`}
                >
                  Network
                </button>
              </div>
            </div>

            {runInspectorTab === 'network' ? (
              <NutritionNetworkInspector artifact={selectedRunArtifact} />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="rounded-lg border border-[#E0E2D9] bg-[#F7F7F3] p-3.5 space-y-1">
                  <p className="font-mono text-[10px] uppercase text-[#56645A]">Status &amp; Domain</p>
                  <p className="font-mono font-semibold text-[#162019]">
                    {selectedRunArtifact.statusLabel} ({selectedRunArtifact.status})
                  </p>
                  <p className="text-[#4B5950]">
                    Domain: {selectedRunArtifact.isNutritionRisk ? 'Nutrition Risk Research' : 'Lens Vision'}
                  </p>
                </div>
                <div className="rounded-lg border border-[#E0E2D9] bg-[#F7F7F3] p-3.5 space-y-1">
                  <p className="font-mono text-[10px] uppercase text-[#56645A]">Schema &amp; Provenance</p>
                  <p className="font-mono text-[11px] text-[#162019] truncate">
                    Feature: {selectedRunArtifact.schemaVersion ?? '—'}
                  </p>
                  <p className="font-mono text-[11px] text-[#4B5950] truncate">
                    Label: {selectedRunArtifact.labelSchemaVersion ?? '—'}
                  </p>
                </div>
                <div className="rounded-lg border border-[#E0E2D9] bg-[#F7F7F3] p-3.5 space-y-1">
                  <p className="font-mono text-[10px] uppercase text-[#56645A]">Trusted Worker Artifacts</p>
                  <p className="font-mono text-[11px] text-[#162019] truncate">
                    Eval report: {selectedRunArtifact.evaluationReportId ?? 'Not reported'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setRunInspectorTab('network')}
                    className="mt-1 inline-flex items-center gap-1 font-semibold text-[#224434] hover:underline cursor-pointer"
                  >
                    <span>Open Network topology &amp; output card</span>
                    <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Supported Model Families (Lens Vision & Hydrology) */}
            <section className="mac-panel p-6 lg:col-span-7 space-y-4">
              <div className="pb-3 border-b border-[#DBDCD3]">
                <h2 className="font-serif text-xl font-medium text-[#1B261E] inline-flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-[#224434]" aria-hidden="true" />
                  <span>Supported Lens &amp; Multimodal Model Families</span>
                </h2>
                <p className="text-xs text-[#556258] mt-0.5">
                  Backed by PeteyCare&apos;s Python ML backend (<span className="font-mono">ml_backend/</span>) — zero fabricated benchmark scores are ever displayed.
                </p>
              </div>
              <div className="space-y-3">
                {MODEL_FAMILIES.map((m) => (
                  <div
                    key={m.name}
                    className="p-4 rounded-[10px] bg-[#F4F3EE] border border-[#DBDCD3] text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#1B261E]">{m.name}</span>
                      <span className="text-[#224434] font-semibold">{m.role}</span>
                    </div>
                    <p className="text-[#3F4E43] leading-relaxed">{m.notes}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* Register Lens Training Experiment + Clickable Registered Runs */}
            <section className="mac-panel p-6 lg:col-span-5 space-y-4">
              <div className="pb-3 border-b border-[#DBDCD3]">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-serif text-xl font-medium text-[#1B261E]">
                    Register Lens model run
                  </h3>
                  <span
                    className={`font-mono text-[11px] font-semibold ${
                      overview?.workerConfigured ? 'text-[#1E4332]' : 'text-[#78490B]'
                    }`}
                  >
                    {overview?.workerConfigured ? 'Worker attached' : 'Worker not configured'}
                  </span>
                </div>
                <p className="text-xs text-[#556258] mt-0.5">
                  Binds to an immutable verified dataset release ID and passes only{' '}
                  <code className="font-mono">development.jsonl</code> (train/val) to training;
                  locked test labels stay excluded.
                </p>
              </div>
              {!overview?.workerConfigured && (
                <div className="rounded-lg border border-[#E2D9C5] bg-[#FAF6EC] px-3 py-2 text-xs text-[#5C3706]">
                  Worker not configured — runs can be registered, but no training job executes and no
                  metrics are fabricated until{' '}
                  <code className="font-mono">PETEY_TRAINING_WORKER_URL</code> is configured.
                </div>
              )}
              <form onSubmit={handleRegisterMlRun} className="space-y-3 text-xs">
                <div>
                  <label htmlFor="ml-release-id" className="block font-semibold text-[#3F4E43] mb-1">
                    Verified dataset release
                  </label>
                  <select
                    id="ml-release-id"
                    value={mlReleaseId || verifiedReleases[0]?.id || ''}
                    onChange={(e) => setMlReleaseId(e.target.value)}
                    disabled={verifiedReleases.length === 0}
                    className="mac-input w-full px-2.5 py-1.5 font-mono text-xs disabled:opacity-60"
                  >
                    {verifiedReleases.length === 0 ? (
                      <option value="">No verified releases frozen yet</option>
                    ) : (
                      verifiedReleases.map((rel) => (
                        <option key={rel.id} value={rel.id}>
                          {rel.releaseTag} ({rel.eligibleCount} assets · {rel.manifestSha256?.slice(0, 8)}…)
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <div>
                  <label htmlFor="ml-run-name" className="block font-semibold text-[#3F4E43] mb-1">
                    Run identifier
                  </label>
                  <input
                    id="ml-run-name"
                    required
                    placeholder="e.g. bioclip-indoor-8sp-v1"
                    value={mlRunName}
                    onChange={(e) => setMlRunName(e.target.value)}
                    className="mac-input w-full px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="ml-task" className="block font-semibold text-[#3F4E43] mb-1">
                    Task family
                  </label>
                  <select
                    id="ml-task"
                    value={mlTaskType}
                    onChange={(e) => setMlTaskType(e.target.value)}
                    className="mac-input w-full px-2.5 py-1.5 text-xs"
                  >
                    <option value="species_classification">Species classification (8-way + unknown)</option>
                    <option value="symptom_multilabel">Visual symptom multi-label (8 ternary)</option>
                    <option value="root_segmentation">Root architecture segmentation (RhizoVision)</option>
                    <option value="drydown_hydrology">Gravimetric VWC drydown forecasting</option>
                    <option value="multimodal_fusion">Multimodal vision + calibrated telemetry</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="ml-backbone" className="block font-semibold text-[#3F4E43] mb-1">
                    Model backbone
                  </label>
                  <select
                    id="ml-backbone"
                    value={mlBackbone}
                    onChange={(e) => setMlBackbone(e.target.value)}
                    className="mac-input w-full px-2.5 py-1.5 font-mono text-xs"
                  >
                    <option value="BioCLIP">BioCLIP (ViT-B/16)</option>
                    <option value="DINOv2">DINOv2 (ViT-S/14)</option>
                    <option value="MobileNetV3">MobileNetV3-Large (ONNX edge)</option>
                    <option value="SAM2">SAM 2 (Organ/Lesion masks)</option>
                    <option value="LightGBM">LightGBM (Tabular drydown)</option>
                    <option value="RidgeBaseline">RidgeBaseline (Calibration curve)</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={submitting || !user || verifiedReleases.length === 0}
                  className="mac-button-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Register Lens run</span>
                </button>
              </form>

              <div className="pt-3 border-t border-[#ECECE5] space-y-2">
                <p className="text-xs font-semibold text-[#556258]">
                  Registered runs ({overview?.mlRuns.length ?? 0}) — click any run to inspect Network &amp; Artifacts
                </p>
                {!overview?.mlRuns.length ? (
                  <p className="text-xs text-[#556258]">
                    No training runs registered yet. Metrics appear only after a trusted worker
                    completes evaluation.
                  </p>
                ) : (
                  <div className="space-y-1.5" data-testid="registered-runs-list">
                    {overview.mlRuns.map((r) => {
                      const isSelected = selectedRun?.id === r.id;
                      const normalized = normalizeNutritionRunStatus(r.status);
                      const isNr =
                        r.researchDomain === NUTRITION_RISK_RESEARCH_DOMAIN ||
                        r.taskType === NUTRITION_RISK_TASK_TYPE;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          data-testid={`model-run-item-${r.id}`}
                          data-run-status={normalized}
                          onClick={() => setSelectedRunId(r.id)}
                          className={`w-full text-left rounded-lg border px-3 py-2.5 text-[13px] space-y-0.5 transition-colors cursor-pointer ${
                            isSelected
                              ? 'border-[#224434] bg-[#EEF5F1]'
                              : 'border-[#E4E6DD] bg-white hover:bg-[#F7F8F4]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-[#162019] truncate">
                              {r.runName}
                            </span>
                            <span
                              className={`shrink-0 font-mono text-[11px] font-semibold ${
                                normalized === 'evaluated'
                                  ? 'text-[#1E4332]'
                                  : normalized === 'failed' || normalized === 'blocked'
                                    ? 'text-[#8F241E]'
                                    : 'text-[#78490B]'
                              }`}
                            >
                              {formatNutritionStatusLabel(normalized)}
                            </span>
                          </div>
                          <p className="font-mono text-[11px] text-[#4B5950]">
                            [{isNr ? 'Nutrition Risk' : 'Lens'}] {r.backbone} · {r.taskType}
                            {r.datasetReleaseId ? ` · release ${r.datasetReleaseId}` : ''}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* SECTION 5: DURABLE RESEARCH MEMORY & REVISION LOG */}
      {section === 'memory' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="mac-panel p-6 lg:col-span-7 space-y-4">
              <div className="pb-3 border-b border-[#D8DAD0]">
                <h2 className="font-serif text-xl font-medium text-[#162019] inline-flex items-center gap-2">
                  <BookMarked className="w-4 h-4 text-[#1E4332]" aria-hidden="true" />
                  <span>Durable Agent &amp; Researcher Memory ({overview?.memory.length ?? 0})</span>
                </h2>
                <p className="text-sm text-[#4B5950] mt-0.5">
                  Captures rejected unverified claims, known failure modes, and architectural decisions so future sessions never repeat overturned myths.
                </p>
              </div>
              <div className="space-y-3">
                {(overview?.memory ?? []).map((m) => (
                  <article
                    key={m.id}
                    className="p-4 rounded-[10px] bg-[#F4F3EE] border border-[#D8DAD0] space-y-1.5 text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#162019]">{m.title}</span>
                      <span className="font-mono text-xs font-semibold text-[#1E4332]">
                        {m.category} · {m.status}
                      </span>
                    </div>
                    <DisclosureSection title="Read rationale & evidence" summary={m.evidenceRef || 'Recorded note'}>
                      <p className="text-sm text-[#334138] leading-relaxed">{m.body}</p>
                      {m.evidenceRef && (
                        <p className="mt-2 font-mono text-xs text-[#4B5950]">Ref: {m.evidenceRef}</p>
                      )}
                    </DisclosureSection>
                  </article>
                ))}
              </div>
            </section>

            <div className="lg:col-span-5 space-y-6">
              <section className="mac-panel p-6 space-y-3">
                <h3 className="font-serif text-xl font-medium text-[#1B261E]">
                  Append memory entry
                </h3>
                <form onSubmit={handleSaveMemory} className="space-y-2.5 text-xs">
                  <select
                    value={memCategory}
                    onChange={(e) => setMemCategory(e.target.value)}
                    className="mac-input w-full px-2.5 py-1.5 text-xs"
                  >
                    <option value="research_question">Research question</option>
                    <option value="known_failure">Known failure mode</option>
                    <option value="rejected_claim">Rejected claim</option>
                    <option value="decision">Architectural decision (ADR)</option>
                  </select>
                  <input
                    required
                    placeholder="Concise title"
                    value={memTitle}
                    onChange={(e) => setMemTitle(e.target.value)}
                    className="mac-input w-full px-2.5 py-1.5 text-xs"
                  />
                  <textarea
                    required
                    rows={3}
                    placeholder="Scientific observation, root cause, or governing policy..."
                    value={memBody}
                    onChange={(e) => setMemBody(e.target.value)}
                    className="mac-input w-full px-2.5 py-1.5 text-xs"
                  />
                  <input
                    placeholder="Evidence citation / file reference (optional)"
                    value={memRef}
                    onChange={(e) => setMemRef(e.target.value)}
                    className="mac-input w-full px-2.5 py-1.5 font-mono text-xs"
                  />
                  <button
                    type="submit"
                    disabled={submitting || !user}
                    className="mac-button-primary px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Record memory entry
                  </button>
                </form>
              </section>

              <section className="mac-panel p-6 space-y-3">
                <h3 className="font-serif text-lg font-medium text-[#1B261E]">
                  Scientific Evidence Registry ({SCIENTIFIC_EVIDENCE_REGISTRY.length})
                </h3>
                <div className="space-y-2.5 text-xs max-h-[300px] overflow-y-auto">
                  {SCIENTIFIC_EVIDENCE_REGISTRY.map((ev) => (
                    <div
                      key={ev.claimId}
                      className="p-3 rounded-[9px] bg-[#F4F3EE] border border-[#D8DAD0] space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold text-[#1E4332]">{ev.claimId}</span>
                        <span className="font-mono text-xs text-[#4B5950]">{ev.status}</span>
                      </div>
                      <p className="text-[13px] text-[#162019] leading-relaxed">{ev.statement}</p>
                      <p className="text-xs text-[#4B5950]">{ev.reference}</p>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </div>

          {/* Immutable Annotation Revision History */}
          <section className="mac-panel p-6 space-y-3">
            <h3 className="font-serif text-xl font-medium text-[#162019]">
              Annotation Revision &amp; Adjudication Audit Log ({overview?.revisions.length ?? 0})
            </h3>
            {!overview?.revisions.length ? (
              <p className="text-sm text-[#4B5950]">
                No persisted annotation revisions recorded yet. Real specimen edits and MCP proposals appear here automatically.
              </p>
            ) : (
              <div className="divide-y divide-[#E4E5DC] text-[13px]">
                {overview.revisions.map((rev) => (
                  <div key={rev.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-semibold text-[#162019]">
                        rev #{rev.revisionNumber} · {rev.action}
                      </span>
                      <span className="text-[#4B5950]"> ({rev.actorType}: {rev.actorId})</span>
                      <p className="text-[#334138] mt-0.5">{rev.diffSummary}</p>
                    </div>
                    <span className="font-mono text-xs text-[#4B5950]">
                      {new Date(rev.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* SECTION 6: GOLD DATASET RELEASES & PETEYPLANT CONTRACT GATE */}
      {section === 'releases' && (
        <div className="space-y-6">
          <section className="mac-panel p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#DBDCD3]">
              <div>
                <p className="text-xs font-semibold text-[#556258]">
                  Live PeteyPlant manifest.py gate · Taxonomy {manifestAudit.taxonomyVersion}
                </p>
                <h2 className="mt-0.5 font-serif text-2xl font-medium text-[#1B261E] inline-flex items-center gap-2">
                  {manifestAudit.releaseBlocked ? (
                    <AlertTriangle className="w-5 h-5 text-[#8A2B24]" aria-hidden="true" />
                  ) : (
                    <ShieldCheck className="w-5 h-5 text-[#224434]" aria-hidden="true" />
                  )}
                  <span>
                    {manifestAudit.releaseBlocked
                      ? 'Gold Release Gate: BLOCKED'
                      : 'Gold Release Gate: READY FOR PETEYPLANT'}
                  </span>
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  aria-label="Optional release tag"
                  placeholder="Optional release tag"
                  value={releaseTag}
                  onChange={(e) => setReleaseTag(e.target.value)}
                  className="mac-input px-2.5 py-1.5 font-mono text-xs w-44"
                />
                <button
                  type="button"
                  disabled={submitting || !user}
                  onClick={handleRecordReleaseAudit}
                  className="mac-button-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Record audit snapshot</span>
                </button>
                <button
                  type="button"
                  disabled={manifestAudit.releaseBlocked}
                  onClick={handleExportGatedManifest}
                  className="mac-button-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Export Gold Manifest JSONL</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              <div className="p-3.5 rounded-[10px] bg-[#F4F3EE] border border-[#DBDCD3]">
                <p className="text-[#556258]">Inspected records</p>
                <p className="mt-1 font-mono text-xl font-semibold text-[#1B261E] tabular-nums">
                  {manifestAudit.totalInspected.toLocaleString()}
                </p>
              </div>
              <div className="p-3.5 rounded-[10px] bg-[#F4F3EE] border border-[#DBDCD3]">
                <p className="text-[#556258]">Gold eligible</p>
                <p className="mt-1 font-mono text-xl font-semibold text-[#224434] tabular-nums">
                  {manifestAudit.eligibleCount.toLocaleString()}
                </p>
              </div>
              <div className="p-3.5 rounded-[10px] bg-[#F4F3EE] border border-[#DBDCD3]">
                <p className="text-[#556258]">Synthetic blocked</p>
                <p className="mt-1 font-mono text-xl font-semibold text-[#8A2B24] tabular-nums">
                  {manifestAudit.syntheticExcludedCount.toLocaleString()}
                </p>
              </div>
              <div className="p-3.5 rounded-[10px] bg-[#F4F3EE] border border-[#DBDCD3]">
                <p className="text-[#556258]">Eligible split counts</p>
                <p className="mt-1 font-mono text-sm font-semibold text-[#1B261E] tabular-nums">
                  T:{manifestAudit.splitCounts.train} · V:{manifestAudit.splitCounts.val} · Te:
                  {manifestAudit.splitCounts.test}
                </p>
              </div>
              <div className="p-3.5 rounded-[10px] bg-[#F4F3EE] border border-[#DBDCD3]">
                <p className="text-[#556258]">Leakage overlaps</p>
                <p className="mt-1 font-mono text-xl font-semibold text-[#1B261E] tabular-nums">
                  {manifestAudit.leakagePlantInstances.length +
                    manifestAudit.leakageClusters.length}
                </p>
              </div>
            </div>

            {manifestAudit.blockers.length > 0 ? (
              <div className="p-4 rounded-[10px] bg-[#F7DFDA] border border-[#E5B9B0] text-xs text-[#8A2B24] space-y-1.5">
                <p className="font-semibold">Blocking release gate findings</p>
                <ul className="list-disc pl-5 space-y-1">
                  {manifestAudit.blockers.map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="p-4 rounded-[10px] bg-[#E3ECE0] border border-[#C6D7C2] text-xs text-[#173626] inline-flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  All PeteyPlant manifest.py checks passed (rights approved, original indoor val/test,
                  human reviewed, zero split leakage, exact 8 ternary symptoms).
                </span>
              </div>
            )}
          </section>

          {/* Historical Release Audit Snapshots */}
          <section className="mac-panel p-6 space-y-3">
            <h3 className="font-serif text-xl font-medium text-[#1B261E]">
              Recorded Release Audit Snapshots ({overview?.releases.length ?? 0})
            </h3>
            {!overview?.releases.length ? (
              <p className="text-xs text-[#556258]">
                No release audit snapshots saved yet. Click &ldquo;Record audit snapshot&rdquo; above to preserve an immutable audit trail.
              </p>
            ) : (
              <div className="divide-y divide-[#ECECE5] text-xs">
                {overview.releases.map((rel) => (
                  <div key={rel.id} className="py-3 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#162019]">{rel.releaseTag}</span>
                      <span
                        className={`font-mono text-xs font-semibold ${
                          rel.releaseBlocked ? 'text-[#8F241E]' : 'text-[#1E4332]'
                        }`}
                      >
                        {rel.releaseBlocked ? 'BLOCKED' : 'APPROVED'} · Eligible {rel.eligibleCount} · Blocked {rel.blockedCount}
                      </span>
                    </div>
                    <p className="font-mono text-xs text-[#4B5950]">
                      Taxonomy {rel.taxonomyVersion} · {new Date(rel.createdAt).toLocaleString()}
                    </p>
                    {Array.isArray(rel.blockersJson) && rel.blockersJson.length > 0 && (
                      <p className="text-[#8A2B24]">
                        {typeof rel.blockersJson[0] === 'string'
                          ? rel.blockersJson[0]
                          : (rel.blockersJson[0] as { message?: string } | null)?.message ?? 'Release blocked'}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
