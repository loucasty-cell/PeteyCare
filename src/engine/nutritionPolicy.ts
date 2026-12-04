import type { DataOrigin } from '../types/annotation.ts';

/**
 * PeteyCare Lab — Root-Zone Nutrition Checkup Policy Engine (Slice A)
 *
 * Pure, deterministic, framework-independent decision module:
 * - Zero React, DOM, database, network, wall-clock, random, or LLM dependencies.
 * - Separates Supply, Access, and Demand explicitly.
 * - Fails closed: missing proof cannot produce FEED_PER_LABEL.
 * - Never estimates NPK targets, custom doses, micronutrients, or kitchen remedies.
 * - Never uses soilNutrientModel.ts inferred simulation percentages as input or evidence.
 */

export const NUTRITION_POLICY_VERSION = 'nutrition-policy-1.0.0' as const;
export type SupportedNutritionPolicyVersion = typeof NUTRITION_POLICY_VERSION;

export const SUPPORTED_NUTRITION_POLICY_VERSIONS: ReadonlyArray<SupportedNutritionPolicyVersion> = [
  NUTRITION_POLICY_VERSION,
];

export type NutritionAction =
  | 'HOLD_FEED'
  | 'FIX_CONDITIONS_FIRST'
  | 'CHECK_SALTS'
  | 'CHECK_FEED_HISTORY'
  | 'NEED_MORE_INFO'
  | 'FEED_PER_LABEL';

export type TriState = 'yes' | 'no' | 'unknown';
export type LastFedState = 'known' | 'never_fed' | 'unknown';
export type FertilizerType =
  | 'liquid'
  | 'slow_release'
  | 'pre_fertilized_mix'
  | 'none'
  | 'unknown';
export type DrainageState = 'open_drainage' | 'no_drainage' | 'unknown';
export type MoistureTrend =
  | 'standing_water'
  | 'repeatedly_wet'
  | 'normal_drydown'
  | 'very_dry'
  | 'unknown';
export type RootHistory =
  | 'healthy_observed'
  | 'odor_or_soft_roots'
  | 'potbound_observed'
  | 'uninspected';
export type LightExposure = 'bright_indirect' | 'moderate' | 'low_dim' | 'unknown';
export type SubstrateAgeCategory =
  | 'fresh_mix'
  | 'mature_mix'
  | 'compacted_or_degraded'
  | 'unknown';
export type GrowthStage =
  | 'active_new_growth'
  | 'steady_no_new_growth'
  | 'dormant_or_low_season'
  | 'unknown';
export type FoliarObservation =
  | 'none'
  | 'yellowing_lower'
  | 'yellowing_general'
  | 'brown_tips'
  | 'wilting'
  | 'pale_new_growth'
  | 'stunted'
  | 'unknown';

export type LabMeasurementMatrix = 'inflow' | 'runoff' | 'substrate_extract';

export interface LabRootZoneMeasurement {
  readonly id: string;
  readonly matrix: LabMeasurementMatrix;
  /** Electrical conductivity in mS/cm (null if not measured). */
  readonly ecMsCm: number | null;
  /** pH reading (null if not measured). */
  readonly ph: number | null;
  readonly calibrated: boolean;
  readonly measuredAtIso: string;
  readonly provenance: DataOrigin;
  readonly notes?: string;
}

export interface ProductLabelInfo {
  readonly verifiedIndoorAppropriate: boolean;
  readonly labelRef: string | null;
  /** Verified label-stated minimum interval in days (null if unknown; never defaulted to 30). */
  readonly recommendedIntervalDays: number | null;
}

export interface NutritionSupplyInput {
  readonly lastFedState: LastFedState;
  readonly lastFedAtIso: string | null;
  readonly fertilizerType: FertilizerType;
  readonly activeStarterOrControlledRelease: TriState;
  readonly repottedRecently: TriState;
  readonly repottedAtIso: string | null;
  readonly productLabel: ProductLabelInfo;
}

export interface NutritionAccessInput {
  readonly drainageState: DrainageState;
  readonly moistureTrend: MoistureTrend;
  readonly rootHistory: RootHistory;
  readonly saltCrustOnSurface: TriState;
  readonly leafTipBurn: TriState;
  readonly lightLevel: LightExposure;
  readonly substrateAgeCategory: SubstrateAgeCategory;
  /** Container volume strictly in Litres (L); null when unknown. */
  readonly potVolumeL: number | null;
  /** Observed/recorded root depth strictly in cm; null when unknown (never derived from potVolumeL). */
  readonly rootDepthCm: number | null;
  /** Optional Lab-only pH/EC measurements; never required for standard 45-second checkup. */
  readonly labMeasurements: ReadonlyArray<LabRootZoneMeasurement>;
}

export interface NutritionDemandInput {
  readonly speciesId: string;
  readonly speciesConfirmed: boolean;
  readonly growthStage: GrowthStage;
  readonly foliarSymptoms: ReadonlyArray<FoliarObservation>;
  /** Explicit flag when symptoms come only from a photo without moisture/history verification. */
  readonly photoOnlyYellowing: boolean;
}

export interface NutritionCheckupSnapshot {
  readonly specimenId: string;
  readonly dataOrigin: DataOrigin;
  readonly observedAtIso: string;
  readonly supply: NutritionSupplyInput;
  readonly access: NutritionAccessInput;
  readonly demand: NutritionDemandInput;
  readonly notes?: string;
}

export interface EvidenceReference {
  readonly id: string;
  readonly title: string;
  readonly publisher: string;
  readonly url: string;
  readonly evidenceStatus: DataOrigin;
  readonly evidenceScope: 'general_houseplant_guidance';
  readonly relevance: string;
}

export const NUTRITION_EVIDENCE_REGISTRY: ReadonlyArray<EvidenceReference> = [
  {
    id: 'UMD-FERT-INDOOR',
    title: 'Fertilizing Indoor Plants',
    publisher: 'University of Maryland Extension',
    url: 'https://extension.umd.edu/resource/fertilizing-indoor-plants/',
    evidenceStatus: 'literature_supported',
    evidenceScope: 'general_houseplant_guidance',
    relevance:
      'General houseplant principle: fertilize only during active growth when light and watering are suitable, following product label directions rather than feeding stressed or dormant plants.',
  },
  {
    id: 'UMD-SALT-TOXICITY',
    title: 'Fertilizer Toxicity and Soluble Salts on Houseplants',
    publisher: 'University of Maryland Extension',
    url: 'https://extension.umd.edu/resource/fertilizer-toxicity-houseplants/',
    evidenceStatus: 'literature_supported',
    evidenceScope: 'general_houseplant_guidance',
    relevance:
      'Excess soluble salts injure roots, cause brown leaf tips/margins, and mimic drought stress; leaching requires an open drainage hole and should never be attempted in sealed containers.',
  },
  {
    id: 'UMD-MINERAL-DEPOSITS',
    title: 'Mineral Deposits on Pots and Soil',
    publisher: 'University of Maryland Extension',
    url: 'https://extension.umd.edu/resource/mineral-deposits-pots-and-soil/',
    evidenceStatus: 'literature_supported',
    evidenceScope: 'general_houseplant_guidance',
    relevance:
      'White surface crust can stem from hard tap water minerals alone rather than overfertilizing; crust without corroborating feeding history or root/tip signs is not proof of fertilizer toxicity.',
  },
  {
    id: 'NCBI-PMC7140967',
    title: 'Container Root-Zone Oxygen, Substrate Salinity, and Nutrient Uptake Dynamics',
    publisher: 'NIH / PubMed Central (PMC7140967)',
    url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7140967/',
    evidenceStatus: 'literature_supported',
    evidenceScope: 'general_houseplant_guidance',
    relevance:
      'Root-zone hypoxia, salinity, and substrate aeration constrain nutrient uptake mechanically and physiologically before soil nutrient supply becomes limiting.',
  },
  {
    id: 'WSU-COFFEE-GROUNDS',
    title: 'Using Coffee Grounds in Gardens and Landscapes (Home-Remedy Limits)',
    publisher: 'Washington State University Extension',
    url: 'https://pubs.extension.wsu.edu/using-coffee-grounds-in-gardens-and-landscapes',
    evidenceStatus: 'literature_supported',
    evidenceScope: 'general_houseplant_guidance',
    relevance:
      'Uncomposted household kitchen amendments (such as coffee grounds) are unpredictable in container mixes and can impede drainage or inhibit growth; avoid kitchen fertilizer remedies.',
  },
];

export interface PilotSpeciesNutritionPrior {
  readonly speciesId: string;
  readonly commonName: string;
  readonly scientificName: string;
  readonly pilotTier: 'pilot_validated_qualitative' | 'general_houseplant_fallback';
  readonly rootArchitectureNote: string;
  readonly nutritionCaution: string;
  readonly evidenceStatus: DataOrigin;
}

export const PILOT_SPECIES_NUTRITION_PRIORS: Readonly<Record<string, PilotSpeciesNutritionPrior>> = {
  'golden-pothos': {
    speciesId: 'golden-pothos',
    commonName: 'Golden Pothos',
    scientificName: 'Epipremnum aureum',
    pilotTier: 'pilot_validated_qualitative',
    rootArchitectureNote:
      'Adventitious nodal and fibrous roots radiating through aerated media; tolerates brief drydowns better than sustained saturation (botanicalScience.ts).',
    nutritionCaution:
      'Lower-leaf yellowing in Golden Pothos frequently tracks prolonged wetness, dim light, or root hypoxia before nutrient depletion. Verify drainage and drydown before feeding.',
    evidenceStatus: 'literature_supported',
  },
  'snake-plant': {
    speciesId: 'snake-plant',
    commonName: 'Snake Plant',
    scientificName: 'Dracaena trifasciata',
    pilotTier: 'pilot_validated_qualitative',
    rootArchitectureNote:
      'Fleshy creeping rhizomes with wiry succulent anchor roots (CAM xerophyte); very high root oxygen demand and slow baseline growth (botanicalScience.ts).',
    nutritionCaution:
      'Snake Plant grows slowly and is sensitive to cold-wet rhizome rot and soluble salt buildup. Hold fertilizer unless active new shoots are clearly emerging in bright, well-drained conditions.',
    evidenceStatus: 'literature_supported',
  },
};

export function getSpeciesNutritionPrior(speciesId: string): PilotSpeciesNutritionPrior {
  const matched = PILOT_SPECIES_NUTRITION_PRIORS[speciesId];
  if (matched) return matched;
  return {
    speciesId,
    commonName: speciesId === 'unknown-species' ? 'Unconfirmed species' : speciesId,
    scientificName: 'General indoor foliage prior',
    pilotTier: 'general_houseplant_fallback',
    rootArchitectureNote:
      'No species-specific indoor root-zone nutrition calibration is verified for this taxon; conservative general houseplant safeguards apply.',
    nutritionCaution:
      'Treat foliar symptoms as non-specific hypotheses until drainage, moisture drydown, light, and recent fertilizer history are checked.',
    evidenceStatus: 'literature_supported',
  };
}

export interface LabMeasurementAudit {
  readonly usablePairedSalinitySignal: boolean;
  readonly pairedRunoffMinusInflowMsCm: number | null;
  readonly warnings: string[];
  readonly summary: string;
}

/**
 * Audits optional Lab-only pH/EC measurements without silently comparing
 * incompatible matrices (inflow vs runoff vs substrate_extract) and without
 * applying invented universal pH/EC intervention thresholds.
 */
export function auditLabRootZoneMeasurements(
  measurements: ReadonlyArray<LabRootZoneMeasurement>,
  evaluatedAtIso: string
): LabMeasurementAudit {
  if (measurements.length === 0) {
    return {
      usablePairedSalinitySignal: false,
      pairedRunoffMinusInflowMsCm: null,
      warnings: [],
      summary: 'No optional Lab pH/EC measurements attached.',
    };
  }

  const evalMs = Date.parse(evaluatedAtIso);
  const warnings: string[] = [];
  const validCalibratedFresh: LabRootZoneMeasurement[] = [];

  for (const m of measurements) {
    if (!m.calibrated) {
      warnings.push(
        `Measurement ${m.id} (${m.matrix}) is uncalibrated and excluded from salt-check corroboration.`
      );
      continue;
    }
    const measMs = Date.parse(m.measuredAtIso);
    if (!Number.isFinite(measMs)) {
      warnings.push(`Measurement ${m.id} (${m.matrix}) has an invalid timestamp and was ignored.`);
      continue;
    }
    const ageDays = (evalMs - measMs) / 86_400_000;
    if (ageDays < -1) {
      warnings.push(`Measurement ${m.id} (${m.matrix}) is timestamped after evaluation time and was ignored.`);
      continue;
    }
    if (ageDays > 14) {
      warnings.push(
        `Measurement ${m.id} (${m.matrix}) is ${Math.round(ageDays)} days old (>14 days) and treated as stale.`
      );
      continue;
    }
    if (m.ecMsCm !== null && (!Number.isFinite(m.ecMsCm) || m.ecMsCm < 0 || m.ecMsCm > 20)) {
      warnings.push(`Measurement ${m.id} EC (${m.ecMsCm}) is outside physical range 0–20 mS/cm and was ignored.`);
      continue;
    }
    if (m.ph !== null && (!Number.isFinite(m.ph) || m.ph < 2 || m.ph > 12)) {
      warnings.push(`Measurement ${m.id} pH (${m.ph}) is outside physical range 2–12 and was ignored.`);
      continue;
    }
    validCalibratedFresh.push(m);
  }

  const matricesPresent = new Set(validCalibratedFresh.map((m) => m.matrix));
  if (
    matricesPresent.has('substrate_extract') &&
    (matricesPresent.has('inflow') || matricesPresent.has('runoff'))
  ) {
    warnings.push(
      'Substrate extract readings are not directly comparable to inflow or runoff readings; each matrix is kept separate.'
    );
  }

  // Only compare calibrated, fresh inflow vs runoff when BOTH exist with EC values.
  // We never apply a universal absolute EC or pH intervention cutoff across unknown substrates.
  const inflowWithEc = validCalibratedFresh.filter(
    (m) => m.matrix === 'inflow' && m.ecMsCm !== null
  );
  const runoffWithEc = validCalibratedFresh.filter(
    (m) => m.matrix === 'runoff' && m.ecMsCm !== null
  );

  if (inflowWithEc.length > 0 && runoffWithEc.length > 0) {
    const latestInflow = [...inflowWithEc].sort(
      (a, b) => Date.parse(b.measuredAtIso) - Date.parse(a.measuredAtIso)
    )[0];
    const latestRunoff = [...runoffWithEc].sort(
      (a, b) => Date.parse(b.measuredAtIso) - Date.parse(a.measuredAtIso)
    )[0];

    const delta = Number(((latestRunoff.ecMsCm ?? 0) - (latestInflow.ecMsCm ?? 0)).toFixed(2));
    const usablePairedSalinitySignal = delta >= 1.0;

    return {
      usablePairedSalinitySignal,
      pairedRunoffMinusInflowMsCm: delta,
      warnings,
      summary: usablePairedSalinitySignal
        ? `Calibrated paired EC shows runoff ${delta.toFixed(2)} mS/cm above inflow (${latestInflow.ecMsCm} -> ${latestRunoff.ecMsCm} mS/cm), corroborating salt accumulation review.`
        : `Calibrated paired inflow/runoff EC delta is ${delta.toFixed(2)} mS/cm (no sharp runoff salt jump). No universal pH/EC cutoff applied.`,
    };
  }

  if (validCalibratedFresh.length > 0 && warnings.length === 0) {
    return {
      usablePairedSalinitySignal: false,
      pairedRunoffMinusInflowMsCm: null,
      warnings: [
        'Single-matrix pH/EC reading logged for Lab reference only; paired inflow + runoff EC is needed before using EC to corroborate salt buildup.',
      ],
      summary:
        'Calibrated single-matrix Lab measurement logged for observation only (no universal threshold applied).',
    };
  }

  return {
    usablePairedSalinitySignal: false,
    pairedRunoffMinusInflowMsCm: null,
    warnings,
    summary:
      warnings.length > 0
        ? warnings[0]
        : 'Lab measurements logged without actionable paired salinity signal.',
  };
}

/**
 * Branded proof object required to emit FEED_PER_LABEL.
 * Missing or unverified inputs cannot construct this object.
 */
export interface ValidatedFeedPerLabelProof {
  readonly __brand: 'ValidatedFeedPerLabelProof';
  readonly speciesId: string;
  readonly productLabelRef: string;
  readonly clearOfRecentFeedReason: string;
}

export interface FeedGateCheckResult {
  readonly passed: boolean;
  readonly proof: ValidatedFeedPerLabelProof | null;
  readonly failedRequirements: string[];
}

export function validateFeedPerLabelGate(
  snapshot: NutritionCheckupSnapshot,
  evaluatedAtIso: string,
  labAudit: LabMeasurementAudit
): FeedGateCheckResult {
  const failed: string[] = [];
  const { supply, access, demand } = snapshot;

  if (access.drainageState !== 'open_drainage') {
    failed.push('Open bottom drainage must be positively confirmed.');
  }
  if (access.moistureTrend !== 'normal_drydown') {
    failed.push('Moisture trend must be normal drydown (not wet, standing water, very dry, or unknown).');
  }
  if (access.rootHistory === 'odor_or_soft_roots') {
    failed.push('Observed root odor or soft roots block feeding.');
  }
  if (access.lightLevel !== 'bright_indirect' && access.lightLevel !== 'moderate') {
    failed.push('Adequate indoor light (bright indirect or moderate) must be confirmed.');
  }
  if (access.substrateAgeCategory === 'compacted_or_degraded') {
    failed.push('Compacted or degraded substrate should be addressed before feeding.');
  }
  if (demand.growthStage !== 'active_new_growth') {
    failed.push('Active new growth must be present before feeding.');
  }
  if (!demand.speciesConfirmed || !demand.speciesId || demand.speciesId === 'unknown-species') {
    failed.push('Species must be confirmed (unconfirmed or unknown species cannot pass the feed gate).');
  }
  if (demand.photoOnlyYellowing) {
    failed.push('Photo-only yellowing cannot trigger a feeding recommendation.');
  }
  if (labAudit.usablePairedSalinitySignal) {
    failed.push('Paired runoff EC elevation blocks feeding until salts are checked.');
  }
  if (access.saltCrustOnSurface === 'yes' && access.leafTipBurn === 'yes') {
    failed.push('Combined surface crust and leaf tip burn require a salt check before feeding.');
  }
  if (
    supply.activeStarterOrControlledRelease !== 'no' ||
    supply.fertilizerType === 'pre_fertilized_mix' ||
    supply.fertilizerType === 'slow_release'
  ) {
    failed.push('Active starter or controlled-release fertilizer must be ruled out (explicitly "no").');
  }

  let clearOfRecentFeedReason = '';
  if (supply.lastFedState === 'never_fed') {
    clearOfRecentFeedReason = 'Caregiver confirmed the plant has not been fed previously.';
  } else if (supply.lastFedState === 'known') {
    const lastFedMs = supply.lastFedAtIso ? Date.parse(supply.lastFedAtIso) : Number.NaN;
    const evalMs = Date.parse(evaluatedAtIso);
    const interval = supply.productLabel.recommendedIntervalDays;
    if (!Number.isFinite(lastFedMs) || lastFedMs > evalMs) {
      failed.push('Last feed date must be a valid timestamp on or before evaluation time.');
    } else if (interval === null || !Number.isFinite(interval) || interval <= 0) {
      failed.push('Verified product label interval is required to confirm the last feed is not still active.');
    } else {
      const daysSince = (evalMs - lastFedMs) / 86_400_000;
      if (daysSince < interval) {
        failed.push(
          `Last feed was ${Math.floor(daysSince)} days ago, inside the product label interval (${interval} days).`
        );
      } else {
        clearOfRecentFeedReason = `Last feed was ${Math.floor(daysSince)} days ago, at or beyond the verified product label interval (${interval} days).`;
      }
    }
  } else {
    failed.push('Recent feeding history is unknown; check history before feeding.');
  }

  if (
    !supply.productLabel.verifiedIndoorAppropriate ||
    !supply.productLabel.labelRef ||
    !supply.productLabel.labelRef.trim()
  ) {
    failed.push('A verified indoor-appropriate fertilizer product label is required.');
  }

  if (failed.length > 0) {
    return { passed: false, proof: null, failedRequirements: failed };
  }

  return {
    passed: true,
    proof: {
      __brand: 'ValidatedFeedPerLabelProof',
      speciesId: demand.speciesId,
      productLabelRef: supply.productLabel.labelRef!.trim(),
      clearOfRecentFeedReason,
    },
    failedRequirements: [],
  };
}

export interface NutritionDecision {
  readonly policyVersion: SupportedNutritionPolicyVersion;
  readonly evaluatedAtIso: string;
  readonly action: NutritionAction;
  readonly headline: string;
  readonly primaryReason: string;
  readonly nextStep: string;
  readonly nextQuestion: string | null;
  readonly whatToObserve: ReadonlyArray<string>;
  readonly reasonCodes: ReadonlyArray<string>;
  readonly axisSummary: {
    readonly supply: string;
    readonly access: string;
    readonly demand: string;
  };
  readonly speciesPrior: PilotSpeciesNutritionPrior;
  readonly labMeasurementAudit: LabMeasurementAudit;
  readonly positiveGatePassed: boolean;
  readonly positiveGateFailedRequirements: ReadonlyArray<string>;
  readonly evidenceIds: ReadonlyArray<string>;
  readonly limitations: ReadonlyArray<string>;
  readonly dataOrigin: DataOrigin;
}

function buildAxisSummary(
  snapshot: NutritionCheckupSnapshot,
  evaluatedAtIso: string
): NutritionDecision['axisSummary'] {
  const { supply, access, demand } = snapshot;

  let supplyText = 'Feeding history unknown.';
  if (supply.activeStarterOrControlledRelease === 'yes' || supply.fertilizerType === 'pre_fertilized_mix') {
    supplyText = 'Starter or controlled-release fertilizer is already present in the mix.';
  } else if (supply.lastFedState === 'never_fed') {
    supplyText = 'No prior fertilizer applied.';
  } else if (supply.lastFedState === 'known' && supply.lastFedAtIso) {
    const evalMs = Date.parse(evaluatedAtIso);
    const fedMs = Date.parse(supply.lastFedAtIso);
    const days = Number.isFinite(fedMs) ? Math.max(0, Math.floor((evalMs - fedMs) / 86_400_000)) : null;
    supplyText =
      days !== null
        ? `Last fed ${days} day(s) ago (${supply.fertilizerType.replace(/_/g, ' ')}).`
        : `Last fed date recorded (${supply.fertilizerType.replace(/_/g, ' ')}).`;
  }

  const accessParts: string[] = [
    `Drainage: ${access.drainageState.replace(/_/g, ' ')}`,
    `Moisture: ${access.moistureTrend.replace(/_/g, ' ')}`,
    `Light: ${access.lightLevel.replace(/_/g, ' ')}`,
  ];
  if (access.potVolumeL !== null) accessParts.push(`Pot: ${access.potVolumeL} L`);
  if (access.rootDepthCm !== null) accessParts.push(`Root depth: ${access.rootDepthCm} cm`);

  const demandText = `Growth: ${demand.growthStage.replace(/_/g, ' ')} · Species ${
    demand.speciesConfirmed ? `confirmed (${demand.speciesId})` : 'unconfirmed'
  }`;

  return {
    supply: supplyText,
    access: accessParts.join(' · '),
    demand: demandText,
  };
}

const SHARED_LIMITATIONS: ReadonlyArray<string> = [
  'Visible leaf yellowing or brown tips are non-specific hypotheses, never a confirmed nutrient deficiency diagnosis.',
  'This checkup does not calculate custom NPK ratios, milliliter doses, micronutrient supplements, or kitchen remedies.',
  'Evidence references reflect general houseplant extension guidance; species-level indoor dose thresholds remain uncalibrated.',
];

/**
 * Pure deterministic evaluator for the Root-Zone Nutrition Checkup.
 */
export function evaluateNutritionCheckup(
  snapshot: NutritionCheckupSnapshot,
  evaluatedAtIso: string,
  policyVersion: SupportedNutritionPolicyVersion = NUTRITION_POLICY_VERSION
): NutritionDecision {
  if (!SUPPORTED_NUTRITION_POLICY_VERSIONS.includes(policyVersion)) {
    throw new Error(`Unsupported nutrition policy version: ${String(policyVersion)}`);
  }
  const evalMs = Date.parse(evaluatedAtIso);
  if (!Number.isFinite(evalMs)) {
    throw new Error(`Invalid evaluatedAtIso timestamp: ${evaluatedAtIso}`);
  }

  const { supply, access, demand } = snapshot;
  const speciesPrior = getSpeciesNutritionPrior(demand.speciesId);
  const labAudit = auditLabRootZoneMeasurements(access.labMeasurements, evaluatedAtIso);
  const axisSummary = buildAxisSummary(snapshot, evaluatedAtIso);
  const gate = validateFeedPerLabelGate(snapshot, evaluatedAtIso, labAudit);

  const hasYellowing =
    demand.foliarSymptoms.includes('yellowing_lower') ||
    demand.foliarSymptoms.includes('yellowing_general');

  // --- Precedence 1: Wet root zone / no drainage / observed root odor/rot ---
  if (
    access.moistureTrend === 'standing_water' ||
    access.moistureTrend === 'repeatedly_wet' ||
    access.drainageState === 'no_drainage' ||
    access.rootHistory === 'odor_or_soft_roots'
  ) {
    const reasonCodes: string[] = [];
    if (access.drainageState === 'no_drainage') reasonCodes.push('NO_DRAINAGE');
    if (access.moistureTrend === 'standing_water') reasonCodes.push('STANDING_WATER');
    if (access.moistureTrend === 'repeatedly_wet') reasonCodes.push('REPEATEDLY_WET');
    if (access.rootHistory === 'odor_or_soft_roots') reasonCodes.push('ROOT_ROT_HISTORY');
    if (hasYellowing) reasonCodes.push('YELLOWING_UNDER_WET_CONDITIONS');

    const noDrainage = access.drainageState === 'no_drainage';
    const primaryReason = noDrainage
      ? 'This pot has no open drainage hole. Adding fertilizer or flushing water into a sealed container traps moisture and soluble salts around the roots.'
      : access.rootHistory === 'odor_or_soft_roots'
        ? 'Reported root odor or soft roots point to low-oxygen root stress. Feeding injured roots increases osmotic stress instead of helping recovery.'
        : 'The potting mix is staying wet or sitting in standing water. Wet, low-oxygen roots cannot absorb nutrients normally even if leaves are yellowing.';

    const nextStep = noDrainage
      ? 'Hold all fertilizer, empty any pooled water, and plan a move to a pot with an unobstructed bottom drainage hole (do not flush water through an undrained pot or add bottom gravel).'
      : 'Hold all fertilizer, empty the catch saucer immediately, and let the mix dry down through a normal cycle with bright indirect light and airflow before re-checking.';

    return {
      policyVersion,
      evaluatedAtIso,
      action: 'FIX_CONDITIONS_FIRST',
      headline: 'Hold fertilizer and fix moisture or drainage first',
      primaryReason,
      nextStep,
      nextQuestion: null,
      whatToObserve: [
        'Check whether the pot feels noticeably lighter over the next 5–10 days.',
        'Watch whether new leaves emerge cleanly without worsening lower-leaf yellowing.',
        'Do not disturb or unpot healthy roots just to inspect; only check roots if decline worsens during normal repotting.',
      ],
      reasonCodes,
      axisSummary,
      speciesPrior,
      labMeasurementAudit: labAudit,
      positiveGatePassed: false,
      positiveGateFailedRequirements: gate.failedRequirements,
      evidenceIds: ['UMD-FERT-INDOOR', 'NCBI-PMC7140967'],
      limitations: SHARED_LIMITATIONS,
      dataOrigin: snapshot.dataOrigin,
    };
  }

  // --- Precedence 2: Corroborated salt buildup ---
  const corroboratedSaltSuspect =
    labAudit.usablePairedSalinitySignal ||
    (access.saltCrustOnSurface === 'yes' && access.leafTipBurn === 'yes') ||
    (access.saltCrustOnSurface === 'yes' &&
      (supply.lastFedState === 'known' || supply.activeStarterOrControlledRelease === 'yes')) ||
    (access.leafTipBurn === 'yes' && supply.activeStarterOrControlledRelease === 'yes');

  if (corroboratedSaltSuspect) {
    const reasonCodes: string[] = ['SALT_BUILDUP_SUSPECTED'];
    if (labAudit.usablePairedSalinitySignal) reasonCodes.push('PAIRED_RUNOFF_EC_ELEVATED');
    if (access.saltCrustOnSurface === 'yes') reasonCodes.push('SURFACE_CRUST_PRESENT');
    if (access.leafTipBurn === 'yes') reasonCodes.push('LEAF_TIP_BURN_PRESENT');

    // Never prescribe flushing when drainage is unknown!
    if (access.drainageState !== 'open_drainage') {
      reasonCodes.push('DRAINAGE_UNVERIFIED_BLOCKS_FLUSH');
      return {
        policyVersion,
        evaluatedAtIso,
        action: 'HOLD_FEED',
        headline: 'Hold fertilizer and verify pot drainage before checking salts',
        primaryReason:
          'Combined signs suggest possible soluble salt buildup, but pot drainage is not confirmed open. Flushing without an open drain risks waterlogging the root zone.',
        nextStep:
          'Hold all fertilizer and confirm whether the pot has an unobstructed bottom drainage hole before doing any plain-water rinse.',
        nextQuestion: 'Does the pot have an open drainage hole at the bottom?',
        whatToObserve: [
          'Check the base of the pot or cachepot for an unobstructed drainage hole.',
          'Note whether white crust returns rapidly after plain-water top watering (which can also come from hard tap water).',
        ],
        reasonCodes,
        axisSummary,
        speciesPrior,
        labMeasurementAudit: labAudit,
        positiveGatePassed: false,
        positiveGateFailedRequirements: gate.failedRequirements,
        evidenceIds: ['UMD-SALT-TOXICITY', 'UMD-MINERAL-DEPOSITS'],
        limitations: SHARED_LIMITATIONS,
        dataOrigin: snapshot.dataOrigin,
      };
    }

    return {
      policyVersion,
      evaluatedAtIso,
      action: 'CHECK_SALTS',
      headline: 'Hold fertilizer and check for soluble salt buildup',
      primaryReason: labAudit.usablePairedSalinitySignal
        ? `${labAudit.summary} Adding more fertilizer risks worsening root tip burn.`
        : 'Surface crust paired with leaf tip burn or recent/active fertilizer points toward possible soluble salt accumulation (though hard tap water can also leave white mineral deposits).',
      nextStep:
        'Hold fertilizer. At the next normal watering, water slowly with plain water until it drains freely from the bottom drainage hole, discard all saucer runoff, and gently scrape loose surface crust if present.',
      nextQuestion: null,
      whatToObserve: [
        'Watch new leaf tips over the next 2–4 weeks for fresh browning (existing brown tips will not turn green again).',
        'Note whether your tap water is hard, which can leave harmless mineral deposits on pot rims.',
      ],
      reasonCodes,
      axisSummary,
      speciesPrior,
      labMeasurementAudit: labAudit,
      positiveGatePassed: false,
      positiveGateFailedRequirements: gate.failedRequirements,
      evidenceIds: ['UMD-SALT-TOXICITY', 'UMD-MINERAL-DEPOSITS', 'NCBI-PMC7140967'],
      limitations: SHARED_LIMITATIONS,
      dataOrigin: snapshot.dataOrigin,
    };
  }

  // --- Precedence 3: Active starter/slow-release supply, recent verified feed, or poor conditions / low demand ---
  if (
    supply.activeStarterOrControlledRelease === 'yes' ||
    supply.fertilizerType === 'pre_fertilized_mix' ||
    supply.fertilizerType === 'slow_release'
  ) {
    return {
      policyVersion,
      evaluatedAtIso,
      action: 'HOLD_FEED',
      headline: 'Hold fertilizer — active nutrients are already in the pot',
      primaryReason:
        'A pre-fertilized potting mix or slow-release/starter fertilizer is reported as active. Layering liquid fertilizer on top risks soluble salt injury.',
      nextStep:
        'Skip feeding for now, follow normal plain-water drydowns, and check the original mix or pellet packaging for its stated release window.',
      nextQuestion: null,
      whatToObserve: [
        'Track whether new growth continues steadily under plain watering.',
        'Watch for white crust or fresh brown leaf tips that could signal excess salts.',
      ],
      reasonCodes: ['ACTIVE_STARTER_OR_CONTROLLED_RELEASE'],
      axisSummary,
      speciesPrior,
      labMeasurementAudit: labAudit,
      positiveGatePassed: false,
      positiveGateFailedRequirements: gate.failedRequirements,
      evidenceIds: ['UMD-FERT-INDOOR', 'UMD-SALT-TOXICITY'],
      limitations: SHARED_LIMITATIONS,
      dataOrigin: snapshot.dataOrigin,
    };
  }

  if (
    supply.lastFedState === 'known' &&
    supply.lastFedAtIso &&
    supply.productLabel.recommendedIntervalDays !== null &&
    Number.isFinite(supply.productLabel.recommendedIntervalDays) &&
    supply.productLabel.recommendedIntervalDays > 0
  ) {
    const fedMs = Date.parse(supply.lastFedAtIso);
    if (Number.isFinite(fedMs) && fedMs <= evalMs) {
      const daysSince = (evalMs - fedMs) / 86_400_000;
      if (daysSince < supply.productLabel.recommendedIntervalDays) {
        return {
          policyVersion,
          evaluatedAtIso,
          action: 'HOLD_FEED',
          headline: 'Hold fertilizer — still within your product label interval',
          primaryReason: `This specimen was fed ${Math.floor(daysSince)} day(s) ago, which is inside the verified product label interval (${supply.productLabel.recommendedIntervalDays} days).`,
          nextStep:
            'Use plain water until the product label interval has elapsed and active growth continues.',
          nextQuestion: null,
          whatToObserve: [
            'Observe new growth emergence and moisture drydown before the next scheduled checkup.',
          ],
          reasonCodes: ['WITHIN_VERIFIED_LABEL_INTERVAL'],
          axisSummary,
          speciesPrior,
          labMeasurementAudit: labAudit,
          positiveGatePassed: false,
          positiveGateFailedRequirements: gate.failedRequirements,
          evidenceIds: ['UMD-FERT-INDOOR'],
          limitations: SHARED_LIMITATIONS,
          dataOrigin: snapshot.dataOrigin,
        };
      }
    }
  }

  if (
    access.lightLevel === 'low_dim' ||
    access.moistureTrend === 'very_dry' ||
    access.substrateAgeCategory === 'compacted_or_degraded'
  ) {
    const reasonCodes: string[] = [];
    if (access.lightLevel === 'low_dim') reasonCodes.push('LOW_LIGHT_LIMITING');
    if (access.moistureTrend === 'very_dry') reasonCodes.push('VERY_DRY_SUBSTRATE');
    if (access.substrateAgeCategory === 'compacted_or_degraded') {
      reasonCodes.push('COMPACTED_OR_DEGRADED_SUBSTRATE');
    }

    const primaryReason =
      access.moistureTrend === 'very_dry'
        ? 'The substrate is very dry. Applying fertilizer to dry roots can burn fine feeder roots.'
        : access.lightLevel === 'low_dim'
          ? 'In dim light, plants photosynthesize slowly and cannot use extra fertilizer; unused nutrients accumulate as salts.'
          : 'Compacted or degraded potting mix restricts root oxygen and uneven wetting, limiting uptake more than fertilizer supply.';

    const nextStep =
      access.moistureTrend === 'very_dry'
        ? 'Hold fertilizer and rehydrate the potting mix evenly with plain water first, letting excess water drain out.'
        : access.lightLevel === 'low_dim'
          ? 'Hold fertilizer and move the plant closer to a brighter indirect window before reconsidering feeding.'
          : 'Hold fertilizer and check watering uniformity; plan a fresh aerated potting mix at the next normal repotting.';

    return {
      policyVersion,
      evaluatedAtIso,
      action: 'FIX_CONDITIONS_FIRST',
      headline: 'Hold fertilizer and improve basic growing conditions first',
      primaryReason,
      nextStep,
      nextQuestion: null,
      whatToObserve: [
        'Re-check after light or hydration is steady for 2–3 weeks to see if active new growth starts.',
      ],
      reasonCodes,
      axisSummary,
      speciesPrior,
      labMeasurementAudit: labAudit,
      positiveGatePassed: false,
      positiveGateFailedRequirements: gate.failedRequirements,
      evidenceIds: ['UMD-FERT-INDOOR', 'NCBI-PMC7140967'],
      limitations: SHARED_LIMITATIONS,
      dataOrigin: snapshot.dataOrigin,
    };
  }

  if (
    demand.growthStage === 'dormant_or_low_season' ||
    demand.growthStage === 'steady_no_new_growth'
  ) {
    const isIsolatedCrust =
      access.saltCrustOnSurface === 'yes' &&
      access.leafTipBurn !== 'yes' &&
      supply.lastFedState !== 'known';
    const reasonCodes = [
      demand.growthStage === 'dormant_or_low_season' ? 'DORMANT_OR_LOW_SEASON' : 'NO_ACTIVE_NEW_GROWTH',
    ];
    if (isIsolatedCrust) reasonCodes.push('ISOLATED_SURFACE_CRUST_NOTE');

    return {
      policyVersion,
      evaluatedAtIso,
      action: 'HOLD_FEED',
      headline: 'Hold fertilizer while the plant is not actively growing',
      primaryReason: isIsolatedCrust
        ? 'There is no active new growth right now, so nutrient demand is low. Note: isolated white crust without tip burn or feeding history is often tap-water mineral deposit rather than confirmed overfertilizing.'
        : 'Houseplants use little fertilizer when growth has paused or during low-light seasons. Feeding without active growth raises salt buildup risk.',
      nextStep:
        'Keep watering normally with plain water and check back once you see fresh unfurling leaves or new shoots.',
      nextQuestion: null,
      whatToObserve: [
        'Watch the stem tips or crown for fresh new growth before running another nutrition checkup.',
      ],
      reasonCodes,
      axisSummary,
      speciesPrior,
      labMeasurementAudit: labAudit,
      positiveGatePassed: false,
      positiveGateFailedRequirements: gate.failedRequirements,
      evidenceIds: isIsolatedCrust
        ? ['UMD-FERT-INDOOR', 'UMD-MINERAL-DEPOSITS']
        : ['UMD-FERT-INDOOR'],
      limitations: SHARED_LIMITATIONS,
      dataOrigin: snapshot.dataOrigin,
    };
  }

  // --- Precedence 4: Missing critical access / demand / history context ---
  if (demand.photoOnlyYellowing) {
    return {
      policyVersion,
      evaluatedAtIso,
      action: 'NEED_MORE_INFO',
      headline: 'Do not feed from a photo alone — check drainage and drydown first',
      primaryReason:
        'Leaf yellowing in a photo cannot distinguish watering, light, drainage, or root issues from low nutrient supply.',
      nextStep:
        'Check pot drainage and how fast the potting mix dries between waterings before deciding whether fertilizer is relevant.',
      nextQuestion: 'Does the pot have an open bottom drainage hole, and does the mix dry down normally between waterings?',
      whatToObserve: [
        'Feel the potting mix 2–3 cm down before the next watering instead of relying on leaf color alone.',
      ],
      reasonCodes: ['PHOTO_ONLY_YELLOWING_INSUFFICIENT'],
      axisSummary,
      speciesPrior,
      labMeasurementAudit: labAudit,
      positiveGatePassed: false,
      positiveGateFailedRequirements: gate.failedRequirements,
      evidenceIds: ['UMD-FERT-INDOOR', 'NCBI-PMC7140967'],
      limitations: SHARED_LIMITATIONS,
      dataOrigin: snapshot.dataOrigin,
    };
  }

  if (access.drainageState === 'unknown') {
    return {
      policyVersion,
      evaluatedAtIso,
      action: 'NEED_MORE_INFO',
      headline: 'Confirm pot drainage before considering fertilizer',
      primaryReason:
        'Unknown drainage is never treated as safe for feeding because sealed pots accumulate moisture and soluble salts.',
      nextStep:
        'Lift the pot or check inside the decorative cachepot to confirm there is an open bottom drainage hole.',
      nextQuestion: 'Does the inner growing pot have an unobstructed bottom drainage hole?',
      whatToObserve: ['Confirm excess water can exit freely into a removable saucer.'],
      reasonCodes: ['UNKNOWN_DRAINAGE'],
      axisSummary,
      speciesPrior,
      labMeasurementAudit: labAudit,
      positiveGatePassed: false,
      positiveGateFailedRequirements: gate.failedRequirements,
      evidenceIds: ['UMD-SALT-TOXICITY', 'NCBI-PMC7140967'],
      limitations: SHARED_LIMITATIONS,
      dataOrigin: snapshot.dataOrigin,
    };
  }

  if (access.moistureTrend === 'unknown' || access.lightLevel === 'unknown' || demand.growthStage === 'unknown') {
    const missingLabel =
      access.moistureTrend === 'unknown'
        ? 'how quickly the mix dries between waterings'
        : access.lightLevel === 'unknown'
          ? 'the indoor light level at this spot'
          : 'whether the plant is pushing active new growth';
    return {
      policyVersion,
      evaluatedAtIso,
      action: 'NEED_MORE_INFO',
      headline: `Check ${missingLabel} before feeding`,
      primaryReason: `We cannot safely recommend fertilizer without knowing ${missingLabel}.`,
      nextStep: `Observe ${missingLabel} over your next watering cycle, then re-run this 45-second checkup.`,
      nextQuestion:
        access.moistureTrend === 'unknown'
          ? 'Does the potting mix dry down normally between waterings, or stay wet?'
          : access.lightLevel === 'unknown'
            ? 'Is the plant in bright indirect, moderate, or dim indoor light?'
            : 'Has the plant put out new leaves or shoots recently?',
      whatToObserve: ['Record moisture drydown, light level, and visible new growth without unpotting the plant.'],
      reasonCodes: ['MISSING_CRITICAL_ACCESS_OR_DEMAND'],
      axisSummary,
      speciesPrior,
      labMeasurementAudit: labAudit,
      positiveGatePassed: false,
      positiveGateFailedRequirements: gate.failedRequirements,
      evidenceIds: ['UMD-FERT-INDOOR'],
      limitations: SHARED_LIMITATIONS,
      dataOrigin: snapshot.dataOrigin,
    };
  }

  if (!demand.speciesConfirmed || !demand.speciesId || demand.speciesId === 'unknown-species') {
    return {
      policyVersion,
      evaluatedAtIso,
      action: 'NEED_MORE_INFO',
      headline: 'Confirm the plant species before feeding',
      primaryReason:
        'Growth demand and salt sensitivity differ widely across indoor plants (for example, trailing aroids vs slow-growing succulent rhizomes).',
      nextStep:
        'Confirm the specimen species in PeteyCare Lab or keep watering with plain water until the species is verified.',
      nextQuestion: 'Which indoor plant species is this specimen?',
      whatToObserve: ['Keep plain-water care steady while species identity is confirmed.'],
      reasonCodes: ['UNCONFIRMED_SPECIES'],
      axisSummary,
      speciesPrior,
      labMeasurementAudit: labAudit,
      positiveGatePassed: false,
      positiveGateFailedRequirements: gate.failedRequirements,
      evidenceIds: ['UMD-FERT-INDOOR'],
      limitations: SHARED_LIMITATIONS,
      dataOrigin: snapshot.dataOrigin,
    };
  }

  if (
    supply.lastFedState === 'unknown' ||
    supply.activeStarterOrControlledRelease === 'unknown' ||
    (supply.lastFedState === 'known' && supply.productLabel.recommendedIntervalDays === null) ||
    !supply.productLabel.verifiedIndoorAppropriate ||
    !supply.productLabel.labelRef?.trim()
  ) {
    const reasonCodes: string[] = [];
    if (supply.lastFedState === 'unknown') reasonCodes.push('UNKNOWN_LAST_FEED');
    if (supply.activeStarterOrControlledRelease === 'unknown') {
      reasonCodes.push('UNKNOWN_STARTER_OR_SLOW_RELEASE');
    }
    if (supply.lastFedState === 'known' && supply.productLabel.recommendedIntervalDays === null) {
      reasonCodes.push('MISSING_PRODUCT_LABEL_INTERVAL');
    }
    if (!supply.productLabel.verifiedIndoorAppropriate || !supply.productLabel.labelRef?.trim()) {
      reasonCodes.push('UNVERIFIED_INDOOR_PRODUCT_LABEL');
    }

    const nextQuestion =
      supply.lastFedState === 'unknown'
        ? 'When was this plant last fertilized, or was it never fed?'
        : supply.activeStarterOrControlledRelease === 'unknown'
          ? 'Does the potting mix contain slow-release pellets or starter fertilizer?'
          : 'What indoor houseplant fertilizer label (and stated feeding interval) will you follow?';

    return {
      policyVersion,
      evaluatedAtIso,
      action: 'CHECK_FEED_HISTORY',
      headline: 'Check recent fertilizer history and product label first',
      primaryReason:
        'Conditions and active growth look reasonable, but recent feeding history, active mix fertilizer, or an indoor-appropriate product label has not been verified yet.',
      nextStep:
        'Check your care notes and the fertilizer bottle/potting-mix bag to verify there is no active starter fertilizer and confirm the product label interval (never use kitchen scraps or unverified home mixes).',
      nextQuestion,
      whatToObserve: [
        'Look on the potting-mix bag for “feeds up to X months” or visible slow-release prills on the soil surface.',
        'Check the fertilizer label for indoor houseplant directions and stated interval.',
      ],
      reasonCodes,
      axisSummary,
      speciesPrior,
      labMeasurementAudit: labAudit,
      positiveGatePassed: false,
      positiveGateFailedRequirements: gate.failedRequirements,
      evidenceIds: ['UMD-FERT-INDOOR', 'WSU-COFFEE-GROUNDS'],
      limitations: SHARED_LIMITATIONS,
      dataOrigin: snapshot.dataOrigin,
    };
  }

  // --- Precedence 5: Typed positive gate for FEED_PER_LABEL ---
  if (gate.passed && gate.proof) {
    const reasonCodes = ['POSITIVE_FEED_GATE_VERIFIED', 'ACTIVE_GROWTH_IN_OPEN_DRAINAGE'];
    if (access.saltCrustOnSurface === 'yes') {
      reasonCodes.push('ISOLATED_SURFACE_CRUST_NOTE');
    }

    return {
      policyVersion,
      evaluatedAtIso,
      action: 'FEED_PER_LABEL',
      headline: 'OK to feed — follow the product label directions',
      primaryReason: `Open drainage, normal drydown, adequate light, and active new growth are confirmed for ${speciesPrior.commonName}, with no overlapping starter fertilizer or salt-buildup signs (${gate.proof.clearOfRecentFeedReason}).`,
      nextStep: `Use the product's directions (${gate.proof.productLabelRef}) on already-moist potting mix and discard saucer runoff. Do not exceed the label rate or mix kitchen remedies.`,
      nextQuestion: null,
      whatToObserve: [
        'Log what you actually applied (product label reference and volumes) in the intervention log.',
        'Over the next 2–4 weeks, record whether new growth continues and whether any leaf-tip browning or decline appears.',
      ],
      reasonCodes,
      axisSummary,
      speciesPrior,
      labMeasurementAudit: labAudit,
      positiveGatePassed: true,
      positiveGateFailedRequirements: [],
      evidenceIds: ['UMD-FERT-INDOOR', 'UMD-SALT-TOXICITY', 'WSU-COFFEE-GROUNDS'],
      limitations: SHARED_LIMITATIONS,
      dataOrigin: snapshot.dataOrigin,
    };
  }

  // Defensive fail-closed fallback (should be unreachable if gate checks cover all branches)
  return {
    policyVersion,
    evaluatedAtIso,
    action: 'NEED_MORE_INFO',
    headline: 'Hold fertilizer until remaining details are confirmed',
    primaryReason:
      gate.failedRequirements[0] ?? 'Not all safety checks for label-directed feeding were satisfied.',
    nextStep: 'Review the missing checkup fields and keep watering with plain water in the meantime.',
    nextQuestion: 'Can you confirm the remaining drainage, growth, and fertilizer label details?',
    whatToObserve: ['Keep plain-water care steady until the checkup is complete.'],
    reasonCodes: ['FAIL_CLOSED_GATE_INCOMPLETE'],
    axisSummary,
    speciesPrior,
    labMeasurementAudit: labAudit,
    positiveGatePassed: false,
    positiveGateFailedRequirements: gate.failedRequirements,
    evidenceIds: ['UMD-FERT-INDOOR'],
    limitations: SHARED_LIMITATIONS,
    dataOrigin: snapshot.dataOrigin,
  };
}

/**
 * Deterministic stable hash for opaque export group IDs & snapshot integrity
 * (pure JS FNV-1a 64-bit hex pair — works identically in browser and Node).
 */
export function stableCanonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableCanonicalJson(v)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b)
  );
  return `{${entries
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${JSON.stringify(k)}:${stableCanonicalJson(v)}`)
    .join(',')}}`;
}

export function deterministicOpaqueToken(prefix: string, rawId: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < rawId.length; i++) {
    const c = rawId.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + ((i + 1) * 31);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${prefix}_${hex1}${hex2}`;
}

export interface NutritionInterventionExport {
  readonly id: string;
  readonly actionTaken: 'did_nothing' | 'adjusted_conditions' | 'fed' | 'unknown';
  readonly performedAtIso: string;
  readonly productLabelRef: string | null;
  readonly concentrateMl: number | null;
  readonly mixedVolumeMl: number | null;
  readonly appliedSolutionMl: number | null;
  readonly runoffMl: number | null;
  readonly otherChanges: string;
}

export interface NutritionFollowupExport {
  readonly id: string;
  readonly observedAtIso: string;
  readonly unobserved: boolean;
  readonly newGrowthChange: 'improved' | 'unchanged' | 'declined' | 'unknown';
  readonly tipBurnOrDecline: 'none' | 'mild' | 'worsened' | 'unknown';
  readonly hasComparablePhotoRef: boolean;
}

export interface NutritionReviewCaseExport {
  readonly contractVersion: 'petey-nutrition-review-1.0';
  readonly caseId: string;
  readonly specimenGroupId: string;
  readonly householdGroupId: string;
  readonly dataOrigin: DataOrigin;
  readonly eligibleAsFieldEvidence: boolean;
  readonly policyVersion: SupportedNutritionPolicyVersion;
  readonly evaluatedAtIso: string;
  readonly snapshotDigest: string;
  readonly snapshot: Omit<NutritionCheckupSnapshot, 'notes' | 'specimenId'>;
  readonly decision: {
    readonly action: NutritionAction;
    readonly reasonCodes: ReadonlyArray<string>;
    readonly positiveGatePassed: boolean;
    readonly evidenceIds: ReadonlyArray<string>;
  };
  readonly interventions: ReadonlyArray<NutritionInterventionExport>;
  readonly followups: ReadonlyArray<NutritionFollowupExport>;
}

/**
 * Produces a privacy-preserving, contract-versioned review case for downstream
 * offline evaluation (never exposes email, owner UID, raw specimen name, free-text
 * notes, or private photo URLs). Synthetic fixtures are hard-marked
 * `eligibleAsFieldEvidence: false`.
 */
export function exportNutritionReviewCase(params: {
  caseId: string;
  specimenId: string;
  ownerGroupSeed: string;
  snapshot: NutritionCheckupSnapshot;
  decision: NutritionDecision;
  interventions?: ReadonlyArray<NutritionInterventionExport>;
  followups?: ReadonlyArray<NutritionFollowupExport>;
}): NutritionReviewCaseExport {
  const { specimenId: _dropSpecimen, notes: _dropNotes, ...sanitizedSnapshot } = params.snapshot;
  const snapshotDigest = deterministicOpaqueToken(
    'snap',
    stableCanonicalJson(sanitizedSnapshot)
  );
  return {
    contractVersion: 'petey-nutrition-review-1.0',
    caseId: params.caseId,
    specimenGroupId: deterministicOpaqueToken('spec', params.specimenId),
    householdGroupId: deterministicOpaqueToken('hh', params.ownerGroupSeed),
    dataOrigin: params.snapshot.dataOrigin,
    eligibleAsFieldEvidence: params.snapshot.dataOrigin !== 'synthetic',
    policyVersion: params.decision.policyVersion,
    evaluatedAtIso: params.decision.evaluatedAtIso,
    snapshotDigest,
    snapshot: sanitizedSnapshot,
    decision: {
      action: params.decision.action,
      reasonCodes: [...params.decision.reasonCodes],
      positiveGatePassed: params.decision.positiveGatePassed,
      evidenceIds: [...params.decision.evidenceIds],
    },
    interventions: params.interventions ?? [],
    followups: params.followups ?? [],
  };
}

export interface NutritionReplayItem {
  readonly caseId: string;
  readonly previousPolicyVersion: string;
  readonly previousAction: NutritionAction;
  readonly replayedPolicyVersion: SupportedNutritionPolicyVersion;
  readonly replayedAction: NutritionAction;
  readonly changed: boolean;
  readonly replayedDecision: NutritionDecision;
}

export interface NutritionReplaySummary {
  readonly totalCases: number;
  readonly unchangedCount: number;
  readonly changedCount: number;
  readonly results: ReadonlyArray<NutritionReplayItem>;
}

/**
 * Pure deterministic replay runner: re-evaluates saved checkup snapshots against
 * a target versioned policy without mutating stored decisions.
 */
export function replayNutritionCases(
  cases: ReadonlyArray<{
    readonly caseId: string;
    readonly snapshot: NutritionCheckupSnapshot;
    readonly evaluatedAtIso: string;
    readonly previousPolicyVersion: string;
    readonly previousAction: NutritionAction;
  }>,
  targetPolicyVersion: SupportedNutritionPolicyVersion = NUTRITION_POLICY_VERSION
): NutritionReplaySummary {
  const results: NutritionReplayItem[] = cases.map((item) => {
    const replayedDecision = evaluateNutritionCheckup(
      item.snapshot,
      item.evaluatedAtIso,
      targetPolicyVersion
    );
    return {
      caseId: item.caseId,
      previousPolicyVersion: item.previousPolicyVersion,
      previousAction: item.previousAction,
      replayedPolicyVersion: targetPolicyVersion,
      replayedAction: replayedDecision.action,
      changed: replayedDecision.action !== item.previousAction,
      replayedDecision,
    };
  });

  const changedCount = results.filter((r) => r.changed).length;
  return {
    totalCases: results.length,
    unchangedCount: results.length - changedCount,
    changedCount,
    results,
  };
}

/**
 * Isolated synthetic demo fixtures for Lab walkthroughs & deterministic policy tests.
 * Hard-tagged `dataOrigin: 'synthetic'` so they can NEVER enter real field evidence.
 */
export interface NutritionDemoFixture {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly evaluatedAtIso: string;
  readonly expectedAction: NutritionAction;
  readonly snapshot: NutritionCheckupSnapshot;
}

export const NUTRITION_DEMO_FIXTURES: ReadonlyArray<NutritionDemoFixture> = [
  {
    id: 'demo-pothos-wet-yellow',
    label: 'Golden Pothos · Wet soil + yellowing leaves (Demo)',
    description: 'Repeatedly wet pot with lower-leaf yellowing despite active growth claim.',
    evaluatedAtIso: '2026-06-15T12:00:00.000Z',
    expectedAction: 'FIX_CONDITIONS_FIRST',
    snapshot: {
      specimenId: 'demo-spec-pothos-01',
      dataOrigin: 'synthetic',
      observedAtIso: '2026-06-15T11:30:00.000Z',
      supply: {
        lastFedState: 'never_fed',
        lastFedAtIso: null,
        fertilizerType: 'none',
        activeStarterOrControlledRelease: 'no',
        repottedRecently: 'no',
        repottedAtIso: null,
        productLabel: {
          verifiedIndoorAppropriate: true,
          labelRef: 'General Indoor Liquid 10-10-10 (every 4 weeks)',
          recommendedIntervalDays: 28,
        },
      },
      access: {
        drainageState: 'open_drainage',
        moistureTrend: 'repeatedly_wet',
        rootHistory: 'uninspected',
        saltCrustOnSurface: 'no',
        leafTipBurn: 'no',
        lightLevel: 'bright_indirect',
        substrateAgeCategory: 'mature_mix',
        potVolumeL: 2.5,
        rootDepthCm: null,
        labMeasurements: [],
      },
      demand: {
        speciesId: 'golden-pothos',
        speciesConfirmed: true,
        growthStage: 'active_new_growth',
        foliarSymptoms: ['yellowing_lower'],
        photoOnlyYellowing: false,
      },
    },
  },
  {
    id: 'demo-snake-salt-suspect',
    label: 'Snake Plant · White crust + tip burn + recent feed (Demo)',
    description: 'Drained pot showing surface crust and tip burn after feeding.',
    evaluatedAtIso: '2026-06-15T12:00:00.000Z',
    expectedAction: 'CHECK_SALTS',
    snapshot: {
      specimenId: 'demo-spec-snake-01',
      dataOrigin: 'synthetic',
      observedAtIso: '2026-06-15T11:45:00.000Z',
      supply: {
        lastFedState: 'known',
        lastFedAtIso: '2026-05-01T12:00:00.000Z',
        fertilizerType: 'liquid',
        activeStarterOrControlledRelease: 'no',
        repottedRecently: 'no',
        repottedAtIso: null,
        productLabel: {
          verifiedIndoorAppropriate: true,
          labelRef: 'Houseplant Liquid Label (every 30 days)',
          recommendedIntervalDays: 30,
        },
      },
      access: {
        drainageState: 'open_drainage',
        moistureTrend: 'normal_drydown',
        rootHistory: 'uninspected',
        saltCrustOnSurface: 'yes',
        leafTipBurn: 'yes',
        lightLevel: 'bright_indirect',
        substrateAgeCategory: 'mature_mix',
        potVolumeL: 1.8,
        rootDepthCm: null,
        labMeasurements: [],
      },
      demand: {
        speciesId: 'snake-plant',
        speciesConfirmed: true,
        growthStage: 'active_new_growth',
        foliarSymptoms: ['brown_tips'],
        photoOnlyYellowing: false,
      },
    },
  },
  {
    id: 'demo-pothos-unknown-history',
    label: 'Golden Pothos · Unknown feed history (Demo)',
    description: 'Healthy drydown and active growth, but caregiver is unsure when it was last fed.',
    evaluatedAtIso: '2026-06-15T12:00:00.000Z',
    expectedAction: 'CHECK_FEED_HISTORY',
    snapshot: {
      specimenId: 'demo-spec-pothos-02',
      dataOrigin: 'synthetic',
      observedAtIso: '2026-06-15T11:50:00.000Z',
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
        drainageState: 'open_drainage',
        moistureTrend: 'normal_drydown',
        rootHistory: 'uninspected',
        saltCrustOnSurface: 'no',
        leafTipBurn: 'no',
        lightLevel: 'bright_indirect',
        substrateAgeCategory: 'mature_mix',
        potVolumeL: 2.2,
        rootDepthCm: null,
        labMeasurements: [],
      },
      demand: {
        speciesId: 'golden-pothos',
        speciesConfirmed: true,
        growthStage: 'active_new_growth',
        foliarSymptoms: ['none'],
        photoOnlyYellowing: false,
      },
    },
  },
  {
    id: 'demo-pothos-feed-per-label',
    label: 'Golden Pothos · Verified label-directed candidate (Demo)',
    description: 'Open drainage, normal drydown, bright light, active growth, clear history, verified label.',
    evaluatedAtIso: '2026-06-15T12:00:00.000Z',
    expectedAction: 'FEED_PER_LABEL',
    snapshot: {
      specimenId: 'demo-spec-pothos-03',
      dataOrigin: 'synthetic',
      observedAtIso: '2026-06-15T11:55:00.000Z',
      supply: {
        lastFedState: 'never_fed',
        lastFedAtIso: null,
        fertilizerType: 'none',
        activeStarterOrControlledRelease: 'no',
        repottedRecently: 'no',
        repottedAtIso: null,
        productLabel: {
          verifiedIndoorAppropriate: true,
          labelRef: 'Balanced Indoor Liquid Label (every 28 days)',
          recommendedIntervalDays: 28,
        },
      },
      access: {
        drainageState: 'open_drainage',
        moistureTrend: 'normal_drydown',
        rootHistory: 'uninspected',
        saltCrustOnSurface: 'no',
        leafTipBurn: 'no',
        lightLevel: 'bright_indirect',
        substrateAgeCategory: 'mature_mix',
        potVolumeL: 2.8,
        rootDepthCm: null,
        labMeasurements: [],
      },
      demand: {
        speciesId: 'golden-pothos',
        speciesConfirmed: true,
        growthStage: 'active_new_growth',
        foliarSymptoms: ['none'],
        photoOnlyYellowing: false,
      },
    },
  },
];
