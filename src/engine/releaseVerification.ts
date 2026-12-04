import {
  PETEYPLANT_SYMPTOM_KEYS,
  type AnnotationTask,
  type PeteyPlantSymptomMap,
} from '../types/annotation.ts';
import { getBotanicalProfile } from './botanicalScience.ts';
import { UNKNOWN_SPECIES_ID } from './careEngine.ts';
import { extractSymptomAssessment } from './labelingWorkflow.ts';

export const PETEYPLANT_TAXONOMY_VERSION = 'petey-lens-1';

export type ReleaseBlockerCode =
  | 'AUTH_REQUIRED'
  | 'STORAGE_UNCONFIGURED'
  | 'SYNTHETIC_CONTAMINATION'
  | 'PENDING_PROPOSAL'
  | 'MISSING_RIGHTS'
  | 'MISSING_ATTRIBUTION'
  | 'MISSING_ORIGINAL'
  | 'MISSING_ASSET_BYTES'
  | 'ASSET_HASH_MISMATCH'
  | 'MISSING_GROUPING_ID'
  | 'UNREVIEWED_EVAL_ROW'
  | 'NON_INDOOR_EVAL_ROW'
  | 'PLANT_SPLIT_OVERLAP'
  | 'CLUSTER_SPLIT_OVERLAP'
  | 'HOUSEHOLD_SPLIT_OVERLAP'
  | 'DUPLICATE_CONFLICT'
  | 'MISSING_REQUIRED_SPLIT'
  | 'SYMPTOM_SCHEMA_CONFLICT'
  | 'UNASSIGNED_OR_UNLABELED'
  | 'EMPTY_DATASET';

export type ReleaseBlockerBucket =
  | 'missing-rights'
  | 'missing-original'
  | 'pending-review'
  | 'duplicate'
  | 'split-overlap'
  | 'synthetic'
  | 'storage-integrity'
  | 'other';

export interface ReleaseBlocker {
  code: ReleaseBlockerCode;
  bucket: ReleaseBlockerBucket;
  message: string;
  affectedSampleIds: string[];
}

export type ReleaseView =
  | {
      status: 'blocked';
      blockers: readonly ReleaseBlocker[];
      inspectedCount?: number;
      eligibleCount?: number;
    }
  | {
      status: 'preview';
      inspectedCount: number;
      eligibleCount?: number;
      blockers?: readonly ReleaseBlocker[];
    }
  | {
      status: 'verified';
      releaseId: string;
      releaseTag: string;
      taxonomyVersion: string;
      manifestSha256: string;
      auditSha256: string;
      assetCount: number;
      plantCount: number;
      splitCounts: { train: number; val: number; test: number };
      createdAt: string;
    };

export interface VerifiedAssetEvidence {
  sampleId: string;
  objectKey: string;
  objectVersion: string;
  sha256: string;
  byteLength: number;
  verified: boolean;
  reason?: string;
}

export interface CanonicalManifestRow {
  id: string;
  path: string;
  source_url: string;
  creator: string;
  license: string;
  rights_review: 'approved';
  source_id: string;
  plant_instance_id: string;
  cluster_id: string;
  household_id?: string;
  split: 'train' | 'val' | 'test';
  species_id: string;
  domain: 'indoor' | 'outdoor' | 'unknown';
  original: true;
  human_reviewed: boolean;
  annotation_revision: number;
  asset_sha256?: string;
  asset_object_version?: string;
  symptoms: PeteyPlantSymptomMap;
}

export interface PersistedReleaseAuditReport {
  ok: boolean;
  releaseBlocked: boolean;
  taxonomyVersion: string;
  inspectedCount: number;
  eligibleCount: number;
  blockedCount: number;
  syntheticExcludedCount: number;
  plantCount: number;
  splitCounts: { train: number; val: number; test: number };
  blockers: ReleaseBlocker[];
  canonicalRows: CanonicalManifestRow[];
  developmentRows: CanonicalManifestRow[];
  lockedTestRows: CanonicalManifestRow[];
  pinnedRevisions: Array<{ taskId: string; sampleId: string; revisionCount: number }>;
  assetDigests: VerifiedAssetEvidence[];
}

export interface StorageVerificationAdapter {
  configured: boolean;
  verifyAsset: (task: AnnotationTask) => VerifiedAssetEvidence;
}

export function mapSpeciesToPeteyPlantKey(speciesId: string | null | undefined): string {
  if (!speciesId || speciesId === UNKNOWN_SPECIES_ID) return '__unknown__';
  const profile = getBotanicalProfile(speciesId);
  return profile.peteyPlantTaxonKey || '__unknown__';
}

/**
 * Maps explicit symptom assessment to the exact 8 PeteyPlant ternary keys.
 * Crucially: 'not_assessed' emits -1 (unknown) across all 8 keys — NEVER healthy: 1!
 */
export function mapTaskSymptomsToTernary(task: AnnotationTask): PeteyPlantSymptomMap {
  const assessment = extractSymptomAssessment(task);
  if (assessment.kind === 'not_assessed') {
    return {
      healthy: -1,
      chlorosis_yellowing: -1,
      necrosis_brown_tips_edges: -1,
      spots_lesions_rot: -1,
      wilting_turgor_loss: -1,
      pest_damage_signs: -1,
      etiolation_light_stress: -1,
      mechanical_or_senescence: -1,
    };
  }
  if (assessment.kind === 'no_visible_symptoms') {
    return {
      healthy: 1,
      chlorosis_yellowing: 0,
      necrosis_brown_tips_edges: 0,
      spots_lesions_rot: 0,
      wilting_turgor_loss: 0,
      pest_damage_signs: 0,
      etiolation_light_stress: 0,
      mechanical_or_senescence: 0,
    };
  }

  const tags = assessment.symptoms;
  const chlorosis = tags.includes('Yellowing');
  const necrosis = tags.includes('Brown tips') || tags.includes('Leaf scorch');
  const spotsRot = tags.includes('Root rot cue');
  const wilting = tags.includes('Wilting');
  const pests = tags.includes('Pests');

  return {
    healthy: 0,
    chlorosis_yellowing: chlorosis ? 1 : -1,
    necrosis_brown_tips_edges: necrosis ? 1 : -1,
    spots_lesions_rot: spotsRot ? 1 : -1,
    wilting_turgor_loss: wilting ? 1 : -1,
    pest_damage_signs: pests ? 1 : -1,
    etiolation_light_stress: -1,
    mechanical_or_senescence: -1,
  };
}

/**
 * Pure, deterministic persisted-row release audit.
 * Evaluates a consistent snapshot of tasks + optional private storage verification adapter.
 * When requireVerifiedStorage is true (server freeze path), missing storage or missing/mismatched
 * original asset bytes strictly block publication.
 */
export function evaluatePersistedReleaseAudit(
  tasks: readonly AnnotationTask[],
  options?: {
    requireVerifiedStorage?: boolean;
    storageAdapter?: StorageVerificationAdapter;
  }
): PersistedReleaseAuditReport {
  const requireVerifiedStorage = options?.requireVerifiedStorage ?? false;
  const storageAdapter = options?.storageAdapter;

  const blockers: ReleaseBlocker[] = [];
  const syntheticIds: string[] = [];
  const pendingProposalIds: string[] = [];
  const unassignedOrUnlabeledIds: string[] = [];
  const missingRightsIds: string[] = [];
  const missingAttributionIds: string[] = [];
  const missingOriginalIds: string[] = [];
  const missingGroupingIds: string[] = [];
  const unreviewedEvalIds: string[] = [];
  const nonIndoorEvalIds: string[] = [];
  const duplicateConflictIds: string[] = [];
  const missingBytesIds: string[] = [];
  const hashMismatchIds: string[] = [];
  const symptomConflictIds: string[] = [];

  const plantSplits = new Map<string, { splits: Set<string>; sampleIds: string[] }>();
  const clusterSplits = new Map<string, { splits: Set<string>; sampleIds: string[] }>();
  const householdSplits = new Map<string, { splits: Set<string>; sampleIds: string[] }>();
  const uniquePlants = new Set<string>();

  const splitCounts = { train: 0, val: 0, test: 0 };
  const canonicalRows: CanonicalManifestRow[] = [];
  const pinnedRevisions: Array<{ taskId: string; sampleId: string; revisionCount: number }> = [];
  const assetDigests: VerifiedAssetEvidence[] = [];

  let blockedCount = 0;

  if (requireVerifiedStorage && (!storageAdapter || !storageAdapter.configured)) {
    blockers.push({
      code: 'STORAGE_UNCONFIGURED',
      bucket: 'storage-integrity',
      message:
        'Private original-image object storage is not configured on the server (set PETEY_PRIVATE_STORAGE_DIR). Cannot freeze a verified release without original byte verification.',
      affectedSampleIds: [],
    });
  }

  for (const t of tasks) {
    if (t.source === 'fixture-batch' || t.dataOrigin === 'synthetic') {
      syntheticIds.push(t.sampleId);
      blockedCount++;
      continue;
    }

    if (t.proposalStatus === 'pending_human_approval') {
      pendingProposalIds.push(t.sampleId);
      blockedCount++;
      continue;
    }

    if (t.qualityIssue === 'Duplicate') {
      duplicateConflictIds.push(t.sampleId);
      blockedCount++;
      continue;
    }

    if (t.status !== 'labeled' || !t.groundTruthSpeciesId || t.split === 'unassigned') {
      unassignedOrUnlabeledIds.push(t.sampleId);
      blockedCount++;
      continue;
    }

    let rowFailed = false;
    if (t.rightsReview !== 'approved') {
      missingRightsIds.push(t.sampleId);
      rowFailed = true;
    }
    if (!t.sourceUrl?.trim() || !t.creator?.trim() || !t.license?.trim()) {
      missingAttributionIds.push(t.sampleId);
      rowFailed = true;
    }
    if (!t.originalPhoto) {
      missingOriginalIds.push(t.sampleId);
      rowFailed = true;
    }
    if (!t.plantInstanceId?.trim() || !t.clusterId?.trim()) {
      missingGroupingIds.push(t.sampleId);
      rowFailed = true;
    }
    if ((t.split === 'val' || t.split === 'test') && !t.humanReviewed) {
      unreviewedEvalIds.push(t.sampleId);
      rowFailed = true;
    }
    if ((t.split === 'val' || t.split === 'test') && t.domain !== 'indoor') {
      nonIndoorEvalIds.push(t.sampleId);
      rowFailed = true;
    }

    const symptoms = mapTaskSymptomsToTernary(t);
    const symptomKeysOk = PETEYPLANT_SYMPTOM_KEYS.every((k) => k in symptoms);
    const symptomConflict =
      symptoms.healthy === 1 &&
      PETEYPLANT_SYMPTOM_KEYS.some((k) => k !== 'healthy' && symptoms[k] === 1);
    if (!symptomKeysOk || symptomConflict) {
      symptomConflictIds.push(t.sampleId);
      rowFailed = true;
    }

    let verifiedAsset: VerifiedAssetEvidence | null = null;
    if (requireVerifiedStorage && storageAdapter && storageAdapter.configured) {
      verifiedAsset = storageAdapter.verifyAsset(t);
      if (!verifiedAsset.verified) {
        const reasonLower = (verifiedAsset.reason ?? '').toLowerCase();
        const digestDiffers =
          Boolean(t.assetSha256?.trim()) &&
          Boolean(verifiedAsset.sha256?.trim()) &&
          t.assetSha256!.trim().toLowerCase() !== verifiedAsset.sha256.trim().toLowerCase();
        if (
          verifiedAsset.reason === 'HASH_MISMATCH' ||
          reasonLower.includes('mismatch') ||
          digestDiffers
        ) {
          hashMismatchIds.push(t.sampleId);
        } else {
          missingBytesIds.push(t.sampleId);
        }
        rowFailed = true;
      }
    }

    if (rowFailed) {
      blockedCount++;
      continue;
    }

    const plantId = t.plantInstanceId!.trim();
    const clusterId = t.clusterId!.trim();
    const householdId = t.householdId?.trim() || undefined;
    uniquePlants.add(plantId);

    const pEntry = plantSplits.get(plantId) ?? { splits: new Set<string>(), sampleIds: [] };
    pEntry.splits.add(t.split);
    pEntry.sampleIds.push(t.sampleId);
    plantSplits.set(plantId, pEntry);

    const cEntry = clusterSplits.get(clusterId) ?? { splits: new Set<string>(), sampleIds: [] };
    cEntry.splits.add(t.split);
    cEntry.sampleIds.push(t.sampleId);
    clusterSplits.set(clusterId, cEntry);

    if (householdId) {
      const hEntry = householdSplits.get(householdId) ?? { splits: new Set<string>(), sampleIds: [] };
      hEntry.splits.add(t.split);
      hEntry.sampleIds.push(t.sampleId);
      householdSplits.set(householdId, hEntry);
    }

    splitCounts[t.split]++;
    pinnedRevisions.push({
      taskId: t.id,
      sampleId: t.sampleId,
      revisionCount: t.revisionCount,
    });
    if (verifiedAsset) {
      assetDigests.push(verifiedAsset);
    }

    canonicalRows.push({
      id: t.sampleId,
      path: t.imageFileName?.trim() || `${t.sampleId}.jpg`,
      source_url: t.sourceUrl!.trim(),
      creator: t.creator!.trim(),
      license: t.license!.trim(),
      rights_review: 'approved',
      source_id: t.source,
      plant_instance_id: plantId,
      cluster_id: clusterId,
      ...(householdId ? { household_id: householdId } : {}),
      split: t.split,
      species_id: mapSpeciesToPeteyPlantKey(t.groundTruthSpeciesId),
      domain: t.domain ?? 'unknown',
      original: true,
      human_reviewed: Boolean(t.humanReviewed),
      annotation_revision: t.revisionCount,
      ...(verifiedAsset
        ? {
            asset_sha256: verifiedAsset.sha256,
            asset_object_version: verifiedAsset.objectVersion,
          }
        : {}),
      symptoms,
    });
  }

  // Deterministic canonical ordering: split (train, val, test), then id lexicographically
  const splitOrder: Record<'train' | 'val' | 'test', number> = { train: 0, val: 1, test: 2 };
  canonicalRows.sort((a, b) => {
    const s = splitOrder[a.split] - splitOrder[b.split];
    if (s !== 0) return s;
    return a.id.localeCompare(b.id);
  });
  pinnedRevisions.sort((a, b) => a.sampleId.localeCompare(b.sampleId));
  assetDigests.sort((a, b) => a.sampleId.localeCompare(b.sampleId));

  // Cross-split overlap checks
  const plantOverlapSamples: string[] = [];
  const plantOverlapIds: string[] = [];
  for (const [pid, entry] of plantSplits.entries()) {
    if (entry.splits.size > 1) {
      plantOverlapIds.push(pid);
      plantOverlapSamples.push(...entry.sampleIds);
    }
  }
  const clusterOverlapSamples: string[] = [];
  const clusterOverlapIds: string[] = [];
  for (const [cid, entry] of clusterSplits.entries()) {
    if (entry.splits.size > 1) {
      clusterOverlapIds.push(cid);
      clusterOverlapSamples.push(...entry.sampleIds);
    }
  }
  const householdOverlapSamples: string[] = [];
  const householdOverlapIds: string[] = [];
  for (const [hid, entry] of householdSplits.entries()) {
    if (entry.splits.size > 1) {
      householdOverlapIds.push(hid);
      householdOverlapSamples.push(...entry.sampleIds);
    }
  }

  if (syntheticIds.length > 0) {
    blockers.push({
      code: 'SYNTHETIC_CONTAMINATION',
      bucket: 'synthetic',
      message: `${syntheticIds.length} synthetic/demo row${syntheticIds.length === 1 ? '' : 's'} cannot enter a verified release.`,
      affectedSampleIds: syntheticIds,
    });
  }
  if (pendingProposalIds.length > 0) {
    blockers.push({
      code: 'PENDING_PROPOSAL',
      bucket: 'pending-review',
      message: `${pendingProposalIds.length} agent-proposed row${pendingProposalIds.length === 1 ? '' : 's'} require human adjudication.`,
      affectedSampleIds: pendingProposalIds,
    });
  }
  if (duplicateConflictIds.length > 0) {
    blockers.push({
      code: 'DUPLICATE_CONFLICT',
      bucket: 'duplicate',
      message: `${duplicateConflictIds.length} suspected duplicate row${duplicateConflictIds.length === 1 ? '' : 's'} must be resolved before release.`,
      affectedSampleIds: duplicateConflictIds,
    });
  }
  if (missingRightsIds.length > 0) {
    blockers.push({
      code: 'MISSING_RIGHTS',
      bucket: 'missing-rights',
      message: `${missingRightsIds.length} row${missingRightsIds.length === 1 ? '' : 's'} lack rights_review="approved".`,
      affectedSampleIds: missingRightsIds,
    });
  }
  if (missingAttributionIds.length > 0) {
    blockers.push({
      code: 'MISSING_ATTRIBUTION',
      bucket: 'missing-rights',
      message: `${missingAttributionIds.length} row${missingAttributionIds.length === 1 ? '' : 's'} lack required source_url, creator, or license attribution.`,
      affectedSampleIds: missingAttributionIds,
    });
  }
  if (missingOriginalIds.length > 0) {
    blockers.push({
      code: 'MISSING_ORIGINAL',
      bucket: 'missing-original',
      message: `${missingOriginalIds.length} row${missingOriginalIds.length === 1 ? '' : 's'} are not verified original photographs.`,
      affectedSampleIds: missingOriginalIds,
    });
  }
  if (missingBytesIds.length > 0) {
    blockers.push({
      code: 'MISSING_ASSET_BYTES',
      bucket: 'missing-original',
      message: `${missingBytesIds.length} row${missingBytesIds.length === 1 ? '' : 's'} are missing original image bytes in private storage.`,
      affectedSampleIds: missingBytesIds,
    });
  }
  if (hashMismatchIds.length > 0) {
    blockers.push({
      code: 'ASSET_HASH_MISMATCH',
      bucket: 'storage-integrity',
      message: `${hashMismatchIds.length} row${hashMismatchIds.length === 1 ? '' : 's'} failed original image SHA-256 integrity verification.`,
      affectedSampleIds: hashMismatchIds,
    });
  }
  if (missingGroupingIds.length > 0) {
    blockers.push({
      code: 'MISSING_GROUPING_ID',
      bucket: 'split-overlap',
      message: `${missingGroupingIds.length} row${missingGroupingIds.length === 1 ? '' : 's'} lack plant_instance_id or cluster_id.`,
      affectedSampleIds: missingGroupingIds,
    });
  }
  if (unreviewedEvalIds.length > 0) {
    blockers.push({
      code: 'UNREVIEWED_EVAL_ROW',
      bucket: 'pending-review',
      message: `${unreviewedEvalIds.length} val/test evaluation row${unreviewedEvalIds.length === 1 ? '' : 's'} lack human_reviewed=true.`,
      affectedSampleIds: unreviewedEvalIds,
    });
  }
  if (nonIndoorEvalIds.length > 0) {
    blockers.push({
      code: 'NON_INDOOR_EVAL_ROW',
      bucket: 'pending-review',
      message: `${nonIndoorEvalIds.length} val/test row${nonIndoorEvalIds.length === 1 ? '' : 's'} do not have domain="indoor".`,
      affectedSampleIds: nonIndoorEvalIds,
    });
  }
  if (plantOverlapIds.length > 0) {
    blockers.push({
      code: 'PLANT_SPLIT_OVERLAP',
      bucket: 'split-overlap',
      message: `Cross-split plant_instance_id leakage on ${plantOverlapIds.join(', ')}.`,
      affectedSampleIds: plantOverlapSamples,
    });
  }
  if (clusterOverlapIds.length > 0) {
    blockers.push({
      code: 'CLUSTER_SPLIT_OVERLAP',
      bucket: 'split-overlap',
      message: `Cross-split cluster_id duplicate leakage on ${clusterOverlapIds.join(', ')}.`,
      affectedSampleIds: clusterOverlapSamples,
    });
  }
  if (householdOverlapIds.length > 0) {
    blockers.push({
      code: 'HOUSEHOLD_SPLIT_OVERLAP',
      bucket: 'split-overlap',
      message: `Cross-split household boundary overlap on ${householdOverlapIds.join(', ')}.`,
      affectedSampleIds: householdOverlapSamples,
    });
  }
  if (symptomConflictIds.length > 0) {
    blockers.push({
      code: 'SYMPTOM_SCHEMA_CONFLICT',
      bucket: 'other',
      message: `Symptom schema conflict on ${symptomConflictIds.length} row(s).`,
      affectedSampleIds: symptomConflictIds,
    });
  }
  if (unassignedOrUnlabeledIds.length > 0 && canonicalRows.length === 0) {
    blockers.push({
      code: 'UNASSIGNED_OR_UNLABELED',
      bucket: 'pending-review',
      message: `${unassignedOrUnlabeledIds.length} row${unassignedOrUnlabeledIds.length === 1 ? '' : 's'} are unlabeled or lack a grouped split.`,
      affectedSampleIds: unassignedOrUnlabeledIds,
    });
  }

  if (canonicalRows.length === 0) {
    blockers.push({
      code: 'EMPTY_DATASET',
      bucket: 'other',
      message: 'Zero release-eligible real indoor rows exist across train, val, and test.',
      affectedSampleIds: [],
    });
  } else {
    const missingSplits: string[] = [];
    if (splitCounts.train === 0) missingSplits.push('train');
    if (splitCounts.val === 0) missingSplits.push('val');
    if (splitCounts.test === 0) missingSplits.push('test');
    if (missingSplits.length > 0) {
      blockers.push({
        code: 'MISSING_REQUIRED_SPLIT',
        bucket: 'split-overlap',
        message: `Missing eligible rows in required split(s): ${missingSplits.join(', ')}.`,
        affectedSampleIds: [],
      });
    }
  }

  const ok = blockers.length === 0 && canonicalRows.length > 0;
  const developmentRows = canonicalRows.filter((r) => r.split === 'train' || r.split === 'val');
  const lockedTestRows = canonicalRows.filter((r) => r.split === 'test');

  return {
    ok,
    releaseBlocked: !ok,
    taxonomyVersion: PETEYPLANT_TAXONOMY_VERSION,
    inspectedCount: tasks.length,
    eligibleCount: canonicalRows.length,
    blockedCount,
    syntheticExcludedCount: syntheticIds.length,
    plantCount: uniquePlants.size,
    splitCounts,
    blockers,
    canonicalRows,
    developmentRows,
    lockedTestRows,
    pinnedRevisions,
    assetDigests,
  };
}

export function serializeCanonicalJsonl(rows: readonly CanonicalManifestRow[]): string {
  return rows.map((row) => JSON.stringify(row)).join('\n');
}

/**
 * Pure runner-bundle verification helper: guarantees development bundles NEVER contain test split rows.
 */
export function verifyDevelopmentBundleExcludesTest(devJsonl: string): {
  ok: boolean;
  rowCount: number;
  leakedTestIds: string[];
} {
  const lines = devJsonl
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const leakedTestIds: string[] = [];
  for (const line of lines) {
    const parsed = JSON.parse(line) as { id?: string; split?: string };
    if (parsed.split === 'test') {
      leakedTestIds.push(String(parsed.id ?? 'unknown'));
    }
  }
  return {
    ok: leakedTestIds.length === 0,
    rowCount: lines.length,
    leakedTestIds,
  };
}
