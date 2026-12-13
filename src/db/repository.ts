import { count, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { classifySqlError, db, logDatabaseRouteError } from './index.ts';
import {
  agentMemoryEntries,
  annotationRevisions,
  annotationTasks,
  botanicalTaxa,
  dataQualityFindings,
  datasetReleases,
  mediaAssets,
  mlExperiments,
  plantInstances,
  researchSources,
  scientificExperiments,
  telemetryMeasurements,
  users,
} from './schema.ts';
import type {
  PlatformDatasetRelease,
  PlatformExperiment,
  PlatformMemoryEntry,
  PlatformMlRun,
  PlatformOverviewCounts,
  PlatformPlantInstance,
  PlatformRevisionEntry,
  PlatformSource,
  PlatformTaxon,
  PlatformTelemetryRecord,
} from '../lib/platformOverview.ts';
import {
  buildPeteyPlantExportReadinessSummary,
  buildPeteyPlantMeasuredExport,
  type PeteyPlantExportReadinessPayload,
  type PeteyPlantMeasuredCandidateRow,
} from '../lib/peteyPlantMeasuredExport.ts';
import type { AnnotationTask } from '../types/annotation.ts';
import {
  applyReviewIntent,
  approveTaskForEvaluation,
  computeDatasetBucketCounts,
  computeSplitOverlaps,
  computeTaskBlockerReasons,
  taskMatchesBucket,
  type DatasetBucket,
  type ReviewBlockerBucket,
  type ReviewIntent,
} from '../engine/labelingWorkflow.ts';
import {
  evaluatePersistedReleaseAudit,
  PETEYPLANT_TAXONOMY_VERSION,
  serializeCanonicalJsonl,
  verifyDevelopmentBundleExcludesTest,
  type PersistedReleaseAuditReport,
  type ReleaseBlocker,
  type ReleaseView,
  type StorageVerificationAdapter,
} from '../engine/releaseVerification.ts';
import {
  createPrivateStorageVerificationAdapter,
  sha256Hex,
} from '../lib/privateObjectStore.ts';

/**
 * Two-layer error-handled PostgreSQL repository helpers (Drizzle ORM).
 * Never lets raw DB exceptions or schema details leak to API callers.
 */

type TaskRow = typeof annotationTasks.$inferSelect;
type ReleaseRow = typeof datasetReleases.$inferSelect;

function mapRowToAnnotationTask(r: TaskRow): AnnotationTask {
  return {
    id: r.id,
    sampleId: r.sampleId,
    source: r.source as AnnotationTask['source'],
    dataOrigin: r.dataOrigin as AnnotationTask['dataOrigin'],
    plantInstanceId: r.plantInstanceId ?? undefined,
    clusterId: r.clusterId ?? undefined,
    householdId: r.householdId ?? undefined,
    taskType: (r.taskType as AnnotationTask['taskType']) ?? 'species_photo',
    humanReviewed: r.humanReviewed,
    rightsReview: r.rightsReview as AnnotationTask['rightsReview'],
    domain: r.domain as AnnotationTask['domain'],
    originalPhoto: r.originalPhoto,
    sourceUrl: r.sourceUrl || undefined,
    creator: r.creator || undefined,
    license: r.license || undefined,
    proposalStatus: r.proposalStatus as AnnotationTask['proposalStatus'],
    proposedSpeciesId: r.proposedSpeciesId ?? null,
    proposedByAgent: r.proposedByAgent ?? null,
    imageFileName: r.imageFileName ?? undefined,
    captureContext: r.captureContext,
    split: r.split as AnnotationTask['split'],
    status: r.status as AnnotationTask['status'],
    qualityIssue: r.qualityIssue as AnnotationTask['qualityIssue'],
    preAnnotation: (r.preAnnotationJson as AnnotationTask['preAnnotation']) ?? null,
    groundTruthSpeciesId: r.groundTruthSpeciesId ?? null,
    humanChoiceKind: (r.humanChoiceKind as AnnotationTask['humanChoiceKind']) ?? undefined,
    symptomAssessment:
      (r.symptomAssessment as AnnotationTask['symptomAssessment']) ?? undefined,
    flagReason: r.flagReason ?? undefined,
    diseaseLabel: r.diseaseLabel ?? undefined,
    diseaseSeverity: r.diseaseSeverity as AnnotationTask['diseaseSeverity'],
    substrateMeta: (r.substrateMetaJson as AnnotationTask['substrateMeta']) ?? undefined,
    sensorSnapshot: (r.sensorSnapshotJson as AnnotationTask['sensorSnapshot']) ?? undefined,
    symptomTags: Array.isArray(r.symptomTagsJson)
      ? (r.symptomTagsJson as AnnotationTask['symptomTags'])
      : [],
    boxes: Array.isArray(r.boxesJson) ? (r.boxesJson as AnnotationTask['boxes']) : [],
    annotatorNote: r.annotatorNote,
    storageObjectKey: r.storageObjectKey ?? undefined,
    storageObjectVersion: r.storageObjectVersion ?? undefined,
    assetSha256: r.assetSha256 ?? undefined,
    linkedDetectionId: r.linkedDetectionId ?? null,
    createdAt: r.createdAt.toISOString(),
    annotatedAt: r.annotatedAt ? r.annotatedAt.toISOString() : null,
    revisionCount: r.revisionCount,
  };
}

export function mapReleaseRowToView(row: ReleaseRow): ReleaseView {
  const splitCountsRaw = (row.splitCountsJson ?? {}) as {
    train?: number;
    val?: number;
    test?: number;
  };
  if (
    row.releaseState === 'verified' &&
    row.manifestSha256 &&
    row.auditSha256 &&
    row.canonicalManifestJsonl !== null
  ) {
    return {
      status: 'verified',
      releaseId: row.id,
      releaseTag: row.releaseTag,
      taxonomyVersion: row.taxonomyVersion,
      manifestSha256: row.manifestSha256,
      auditSha256: row.auditSha256,
      assetCount: row.eligibleCount,
      plantCount: row.plantCount,
      splitCounts: {
        train: Number(splitCountsRaw.train ?? 0),
        val: Number(splitCountsRaw.val ?? 0),
        test: Number(splitCountsRaw.test ?? 0),
      },
      createdAt: row.createdAt.toISOString(),
    };
  }

  const rawBlockers = Array.isArray(row.blockersJson) ? row.blockersJson : [];
  const blockers: ReleaseBlocker[] = rawBlockers.map((item) => {
    if (typeof item === 'string') {
      return {
        code: 'EMPTY_DATASET',
        bucket: 'other',
        message: item,
        affectedSampleIds: [],
      };
    }
    return item as ReleaseBlocker;
  });

  if (row.releaseState === 'preview') {
    return {
      status: 'preview',
      inspectedCount: row.eligibleCount + row.blockedCount,
      eligibleCount: row.eligibleCount,
      blockers,
    };
  }

  return {
    status: 'blocked',
    blockers,
    inspectedCount: row.eligibleCount + row.blockedCount,
    eligibleCount: row.eligibleCount,
  };
}

export async function upsertUserProfile(uid: string, email: string, displayName?: string) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName || email.split('@')[0] || 'Researcher',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName: displayName || email.split('@')[0] || 'Researcher',
          updatedAt: new Date(),
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('upsertUserProfile failed:', error);
    throw new Error('Could not synchronize researcher profile.', { cause: error });
  }
}

export interface AuthorizedPlatformOverviewData {
  actorRole: string;
  counts: PlatformOverviewCounts;
  taxa: PlatformTaxon[];
  sources: PlatformSource[];
  experiments: PlatformExperiment[];
  telemetry: PlatformTelemetryRecord[];
  releases: PlatformDatasetRelease[];
  mlRuns: PlatformMlRun[];
  memory: PlatformMemoryEntry[];
  plants: PlatformPlantInstance[];
  revisions: PlatformRevisionEntry[];
}

/**
 * Returns ONLY aggregate counts for the unauthenticated public status response.
 * Never reads or returns row contents, identifiers, notes, images, memory, or telemetry.
 */
export async function getPublicPlatformOverviewCounts(): Promise<PlatformOverviewCounts> {
  try {
    const [taxaRows, sourceRows, expRows, releaseRows, mlRows] = await Promise.all([
      db.select({ value: count() }).from(botanicalTaxa),
      db.select({ value: count() }).from(researchSources),
      db.select({ value: count() }).from(scientificExperiments),
      db.select({ value: count() }).from(datasetReleases),
      db.select({ value: count() }).from(mlExperiments),
    ]);

    return {
      taxa: Number(taxaRows[0]?.value ?? 0),
      sources: Number(sourceRows[0]?.value ?? 0),
      experiments: Number(expRows[0]?.value ?? 0),
      releases: Number(releaseRows[0]?.value ?? 0),
      mlRuns: Number(mlRows[0]?.value ?? 0),
    };
  } catch (error) {
    const classified = classifySqlError(error);
    logDatabaseRouteError('repository.getPublicPlatformOverviewCounts', {
      category: classified.category,
      code: classified.code,
    });
    throw new Error('Could not load public platform overview counts.', { cause: error });
  }
}

/**
 * Pure ownership & role scoping filter reused for server-side isolation and regression tests.
 * - `reviewer` and `lead` roles see lab-wide authorized records.
 * - Standard `researcher` role sees ONLY their own plants, telemetry, experiments, ML runs,
 *   memory entries, and revisions — never another researcher's private rows.
 */
export function scopeAuthorizedOverviewRecords<
  TPlant extends { id: string; ownerUid?: string | null },
  TTelemetry extends { plantInstanceId: string; recordedByUid?: string | null },
  TExperiment extends { createdByUid?: string | null; plantInstanceId?: string | null },
  TMlRun extends { createdByUid?: string | null },
  TMemory extends { author: string },
  TRevision extends { actorId: string },
>(input: {
  actorUid: string;
  actorEmail?: string;
  actorRole: string;
  plants: TPlant[];
  telemetry: TTelemetry[];
  experiments: TExperiment[];
  mlRuns: TMlRun[];
  memory: TMemory[];
  revisions: TRevision[];
}) {
  const isReviewerOrLead = input.actorRole === 'reviewer' || input.actorRole === 'lead';
  if (isReviewerOrLead) {
    return {
      plants: input.plants,
      telemetry: input.telemetry,
      experiments: input.experiments,
      mlRuns: input.mlRuns,
      memory: input.memory,
      revisions: input.revisions,
    };
  }

  const ownedPlantIds = new Set<string>();
  const otherOwnedPlantIds = new Set<string>();
  for (const p of input.plants) {
    if (p.ownerUid === input.actorUid) {
      ownedPlantIds.add(p.id);
    } else if (p.ownerUid && p.ownerUid !== input.actorUid) {
      otherOwnedPlantIds.add(p.id);
    }
  }

  const normalizedEmail = input.actorEmail?.trim().toLowerCase() ?? '';

  return {
    plants: input.plants.filter((p) => p.ownerUid === input.actorUid),
    telemetry: input.telemetry.filter((t) => ownedPlantIds.has(t.plantInstanceId)),
    experiments: input.experiments.filter((exp) => {
      if (exp.plantInstanceId) {
        if (!ownedPlantIds.has(exp.plantInstanceId) || otherOwnedPlantIds.has(exp.plantInstanceId)) {
          return false;
        }
      }
      if (exp.createdByUid === input.actorUid) return true;
      return exp.createdByUid == null;
    }),
    mlRuns: input.mlRuns.filter(
      (r) => r.createdByUid === input.actorUid || r.createdByUid == null
    ),
    memory: input.memory.filter((m) => {
      const author = m.author.trim();
      return (
        author === input.actorUid ||
        (normalizedEmail.length > 0 && author.toLowerCase() === normalizedEmail)
      );
    }),
    revisions: input.revisions.filter((rev) => rev.actorId === input.actorUid),
  };
}

/**
 * Loads ownership- and role-scoped overview records for an authenticated caller.
 * Explicitly projects safe metadata fields (never returns raw release manifests,
 * media assets, data quality findings, or user credentials/owner UIDs).
 */
export async function getAuthorizedPlatformOverviewData(actor: {
  uid: string;
  email?: string;
}): Promise<AuthorizedPlatformOverviewData> {
  try {
    const [userRow] = await db
      .select({ role: users.role })
      .from(users)
      .where(eq(users.uid, actor.uid))
      .limit(1);
    const actorRole = userRow?.role ?? 'researcher';
    const isReviewerOrLead = actorRole === 'reviewer' || actorRole === 'lead';

    const ownedPlantsQuery = isReviewerOrLead
      ? db
          .select({
            id: plantInstances.id,
            instanceCode: plantInstances.instanceCode,
            speciesId: plantInstances.speciesId,
            ownerUid: plantInstances.ownerUid,
            domain: plantInstances.domain,
            potVolumeL: plantInstances.potVolumeL,
            potHeightCm: plantInstances.potHeightCm,
            hasDrainageHole: plantInstances.hasDrainageHole,
            substrateMix: plantInstances.substrateMix,
            carbonMaterial: plantInstances.carbonMaterial,
            hasBottomStoneLayer: plantInstances.hasBottomStoneLayer,
            notes: plantInstances.notes,
            createdAt: plantInstances.createdAt,
          })
          .from(plantInstances)
          .orderBy(desc(plantInstances.createdAt))
          .limit(100)
      : db
          .select({
            id: plantInstances.id,
            instanceCode: plantInstances.instanceCode,
            speciesId: plantInstances.speciesId,
            ownerUid: plantInstances.ownerUid,
            domain: plantInstances.domain,
            potVolumeL: plantInstances.potVolumeL,
            potHeightCm: plantInstances.potHeightCm,
            hasDrainageHole: plantInstances.hasDrainageHole,
            substrateMix: plantInstances.substrateMix,
            carbonMaterial: plantInstances.carbonMaterial,
            hasBottomStoneLayer: plantInstances.hasBottomStoneLayer,
            notes: plantInstances.notes,
            createdAt: plantInstances.createdAt,
          })
          .from(plantInstances)
          .where(eq(plantInstances.ownerUid, actor.uid))
          .orderBy(desc(plantInstances.createdAt))
          .limit(100);

    const [taxaRows, sourceRows, plantRows, releaseRows] = await Promise.all([
      db.select().from(botanicalTaxa).orderBy(botanicalTaxa.commonName),
      db.select().from(researchSources).orderBy(researchSources.sourceName),
      ownedPlantsQuery,
      db
        .select({
          id: datasetReleases.id,
          releaseTag: datasetReleases.releaseTag,
          taxonomyVersion: datasetReleases.taxonomyVersion,
          status: datasetReleases.status,
          releaseState: datasetReleases.releaseState,
          eligibleCount: datasetReleases.eligibleCount,
          blockedCount: datasetReleases.blockedCount,
          plantCount: datasetReleases.plantCount,
          manifestSha256: datasetReleases.manifestSha256,
          auditSha256: datasetReleases.auditSha256,
          splitCountsJson: datasetReleases.splitCountsJson,
          blockersJson: datasetReleases.blockersJson,
          createdAt: datasetReleases.createdAt,
        })
        .from(datasetReleases)
        .orderBy(desc(datasetReleases.createdAt))
        .limit(25),
    ]);

    const ownedPlantIds = plantRows.map((p) => p.id);

    const telemetryQuery = isReviewerOrLead
      ? db
          .select()
          .from(telemetryMeasurements)
          .orderBy(desc(telemetryMeasurements.observedAt))
          .limit(50)
      : ownedPlantIds.length > 0
        ? db
            .select()
            .from(telemetryMeasurements)
            .where(inArray(telemetryMeasurements.plantInstanceId, ownedPlantIds))
            .orderBy(desc(telemetryMeasurements.observedAt))
            .limit(50)
        : Promise.resolve([]);

    const experimentsQuery = isReviewerOrLead
      ? db.select().from(scientificExperiments).orderBy(scientificExperiments.code)
      : db
          .select()
          .from(scientificExperiments)
          .where(
            or(
              eq(scientificExperiments.createdByUid, actor.uid),
              isNull(scientificExperiments.createdByUid)
            )
          )
          .orderBy(scientificExperiments.code);

    const mlRunsQuery = isReviewerOrLead
      ? db.select().from(mlExperiments).orderBy(desc(mlExperiments.createdAt)).limit(30)
      : db
          .select()
          .from(mlExperiments)
          .where(
            or(eq(mlExperiments.createdByUid, actor.uid), isNull(mlExperiments.createdByUid))
          )
          .orderBy(desc(mlExperiments.createdAt))
          .limit(30);

    const memoryQuery = isReviewerOrLead
      ? db.select().from(agentMemoryEntries).orderBy(desc(agentMemoryEntries.createdAt)).limit(50)
      : actor.email
        ? db
            .select()
            .from(agentMemoryEntries)
            .where(
              or(
                eq(agentMemoryEntries.author, actor.uid),
                eq(agentMemoryEntries.author, actor.email)
              )
            )
            .orderBy(desc(agentMemoryEntries.createdAt))
            .limit(50)
        : db
            .select()
            .from(agentMemoryEntries)
            .where(eq(agentMemoryEntries.author, actor.uid))
            .orderBy(desc(agentMemoryEntries.createdAt))
            .limit(50);

    const revisionsQuery = isReviewerOrLead
      ? db.select().from(annotationRevisions).orderBy(desc(annotationRevisions.createdAt)).limit(30)
      : db
          .select()
          .from(annotationRevisions)
          .where(eq(annotationRevisions.actorId, actor.uid))
          .orderBy(desc(annotationRevisions.createdAt))
          .limit(30);

    const [telemetryRows, experimentRows, mlRunRows, memoryRows, revisionRows] = await Promise.all([
      telemetryQuery,
      experimentsQuery,
      mlRunsQuery,
      memoryQuery,
      revisionsQuery,
    ]);

    const scoped = scopeAuthorizedOverviewRecords({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole,
      plants: plantRows,
      telemetry: telemetryRows,
      experiments: experimentRows,
      mlRuns: mlRunRows,
      memory: memoryRows,
      revisions: revisionRows,
    });

    const taxa: PlatformTaxon[] = taxaRows.map((t) => ({
      speciesId: t.speciesId,
      commonName: t.commonName,
      peteyplantTaxonKey: t.peteyPlantTaxonKey,
      kewAcceptedName: t.kewAcceptedName,
      kewUrl: t.kewUrl ?? null,
      familyName: t.family,
      evidenceStatus: t.evidenceStatus,
    }));

    const sources: PlatformSource[] = sourceRows.map((s) => ({
      id: s.id,
      sourceCode: s.id,
      sourceName: s.sourceName,
      sourceType: s.sourceType,
      licenseSummary: s.licensePolicy,
      rightsStatus: s.rightsStatus,
      notes: s.notes,
    }));

    const experiments: PlatformExperiment[] = scoped.experiments.map((e) => ({
      id: e.id,
      code: e.code,
      protocolType: e.protocolType,
      title: e.title,
      hypothesis: e.hypothesis,
      status: e.status,
      controlsDescription: e.controlsDescription,
      plantInstanceId: e.plantInstanceId ?? null,
      uncertaintyNote: e.uncertaintyNote,
      limitations: e.limitations,
      evidenceClass: e.evidenceClass,
      metricsJson: (e.metricsJson as Record<string, unknown> | null) ?? null,
      createdAt: e.createdAt.toISOString(),
    }));

    const telemetry: PlatformTelemetryRecord[] = scoped.telemetry.map((t) => ({
      id: String(t.id),
      plantInstanceId: t.plantInstanceId,
      experimentId: t.experimentId ?? null,
      deviceModel: t.deviceModel,
      calibrationStatus: t.calibrationStatus,
      rawMoistureIndexPct: t.rawMoistureIndexPct ?? null,
      calibratedVwcPct: t.calibratedVwcPct ?? null,
      potMassBeforeG: t.potMassBeforeG ?? null,
      potMassAfterG: t.potMassAfterG ?? null,
      waterAppliedMl: t.waterAppliedMl ?? null,
      runoffMl: t.runoffMl ?? null,
      tempC: t.tempC ?? null,
      humidityPct: t.humidityPct ?? null,
      vpdKpa: t.vpdKpa ?? null,
      lightPpfd: t.lightPpfd ?? null,
      measurementOrigin: t.measurementOrigin,
      notes: t.notes,
      observedAt: t.observedAt.toISOString(),
    }));

    const releases: PlatformDatasetRelease[] = releaseRows.map((r) => ({
      id: r.id,
      releaseTag: r.releaseTag,
      taxonomyVersion: r.taxonomyVersion,
      status: r.status,
      releaseState: r.releaseState,
      eligibleCount: r.eligibleCount,
      blockedCount: r.blockedCount,
      plantCount: r.plantCount,
      manifestSha256: r.manifestSha256 ?? null,
      auditSha256: r.auditSha256 ?? null,
      splitCountsJson:
        (r.splitCountsJson as { train: number; val: number; test: number } | null) ?? null,
      blockersJson: Array.isArray(r.blockersJson) ? r.blockersJson : null,
      createdAt: r.createdAt.toISOString(),
    }));

    const mlRuns: PlatformMlRun[] = scoped.mlRuns.map((r) => ({
      id: r.id,
      runName: r.runName,
      researchDomain: r.researchDomain,
      taskType: r.taskType,
      backbone: r.backbone,
      datasetReleaseId: r.datasetReleaseId ?? null,
      manifestSha256: r.manifestSha256 ?? null,
      schemaVersion: r.schemaVersion ?? null,
      labelSchemaVersion: r.labelSchemaVersion ?? null,
      preprocessingHash: r.preprocessingHash ?? null,
      modelArtifactHash: r.modelArtifactHash ?? null,
      evaluationReportId: r.evaluationReportId ?? null,
      workerStatus: r.workerStatus,
      status: r.status,
      leakageAuditPassed: r.leakageAuditPassed,
      metricsJson: (r.metricsJson as Record<string, unknown> | null) ?? null,
      modelCardJson: (r.modelCardJson as Record<string, unknown> | null) ?? null,
      createdAt: r.createdAt.toISOString(),
    }));

    const memory: PlatformMemoryEntry[] = scoped.memory.map((m) => ({
      id: m.id,
      category: m.category,
      title: m.title,
      status: m.status,
      body: m.body,
      evidenceRef: m.evidenceRef,
      author: m.author,
      createdAt: m.createdAt.toISOString(),
    }));

    const plants: PlatformPlantInstance[] = scoped.plants.map((p) => ({
      id: p.id,
      instanceCode: p.instanceCode,
      speciesId: p.speciesId,
      domain: p.domain,
      potVolumeL: p.potVolumeL ?? null,
      potHeightCm: p.potHeightCm ?? null,
      hasDrainageHole: p.hasDrainageHole,
      substrateMix: p.substrateMix,
      carbonMaterial: p.carbonMaterial,
      hasBottomStoneLayer: p.hasBottomStoneLayer,
      notes: p.notes,
      createdAt: p.createdAt.toISOString(),
    }));

    const revisions: PlatformRevisionEntry[] = scoped.revisions.map((rev) => ({
      id: String(rev.id),
      taskId: rev.taskId,
      revisionNumber: rev.revisionNumber,
      actorType: rev.actorType,
      actorId: rev.actorId,
      action: rev.action,
      diffSummary: rev.diffSummary,
      createdAt: rev.createdAt.toISOString(),
    }));

    return {
      actorRole,
      counts: {
        taxa: taxa.length,
        sources: sources.length,
        experiments: experiments.length,
        releases: releases.length,
        mlRuns: mlRuns.length,
      },
      taxa,
      sources,
      experiments,
      telemetry,
      releases,
      mlRuns,
      memory,
      plants,
      revisions,
    };
  } catch (error) {
    const classified = classifySqlError(error);
    logDatabaseRouteError('repository.getAuthorizedPlatformOverviewData', {
      category: classified.category,
      code: classified.code,
    });
    throw new Error('Could not load authorized research platform records.', { cause: error });
  }
}

export async function getPlatformOverviewData() {
  try {
    const [taxa, sources, experiments, telemetry, releases, mlRuns, memory, plants, quality, media] =
      await Promise.all([
        db.select().from(botanicalTaxa).orderBy(botanicalTaxa.commonName),
        db.select().from(researchSources).orderBy(researchSources.sourceName),
        db.select().from(scientificExperiments).orderBy(scientificExperiments.code),
        db
          .select()
          .from(telemetryMeasurements)
          .orderBy(desc(telemetryMeasurements.observedAt))
          .limit(50),
        db.select().from(datasetReleases).orderBy(desc(datasetReleases.createdAt)).limit(25),
        db.select().from(mlExperiments).orderBy(desc(mlExperiments.createdAt)).limit(30),
        db.select().from(agentMemoryEntries).orderBy(desc(agentMemoryEntries.createdAt)).limit(50),
        db.select().from(plantInstances).orderBy(desc(plantInstances.createdAt)).limit(100),
        db.select().from(dataQualityFindings).orderBy(desc(dataQualityFindings.createdAt)).limit(100),
        db.select().from(mediaAssets).orderBy(desc(mediaAssets.createdAt)).limit(100),
      ]);

    return {
      taxa,
      sources,
      experiments,
      telemetry,
      releases,
      mlRuns,
      memory,
      plants,
      quality,
      media,
    };
  } catch (error) {
    const classified = classifySqlError(error);
    logDatabaseRouteError('repository.getPlatformOverviewData', {
      category: classified.category,
      code: classified.code,
    });
    throw new Error('Could not load research platform records.', { cause: error });
  }
}

export async function listPersistedTasks(limit = 500): Promise<AnnotationTask[]> {
  try {
    const rows = await db
      .select()
      .from(annotationTasks)
      .orderBy(desc(annotationTasks.updatedAt))
      .limit(Math.min(5000, Math.max(1, limit)));

    return rows.map(mapRowToAnnotationTask);
  } catch (error) {
    console.error('listPersistedTasks failed:', error);
    throw new Error('Could not load annotation tasks.', { cause: error });
  }
}

export async function getPersistedTaskBySampleId(sampleId: string): Promise<AnnotationTask | null> {
  try {
    const [row] = await db
      .select()
      .from(annotationTasks)
      .where(eq(annotationTasks.sampleId, sampleId))
      .limit(1);
    return row ? mapRowToAnnotationTask(row) : null;
  } catch (error) {
    console.error('getPersistedTaskBySampleId failed:', error);
    throw new Error('Could not look up annotation task.', { cause: error });
  }
}

export async function listPersistedTasksPaginated(params: {
  bucket?: DatasetBucket;
  blocker?: ReviewBlockerBucket | 'all';
  search?: string;
  speciesId?: string;
  split?: string;
  includeSynthetic?: boolean;
  limit?: number;
  offset?: number;
}) {
  try {
    const allRows = await db
      .select()
      .from(annotationTasks)
      .orderBy(desc(annotationTasks.updatedAt));
    const allTasks = allRows.map(mapRowToAnnotationTask);
    const scopeTasks = params.includeSynthetic
      ? allTasks
      : allTasks.filter((t) => t.source !== 'fixture-batch' && t.dataOrigin !== 'synthetic');

    const overlaps = computeSplitOverlaps(scopeTasks);
    const counts = computeDatasetBucketCounts(scopeTasks);

    const search = (params.search ?? '').trim().toLowerCase();
    const bucket = params.bucket ?? 'all';
    const blocker = params.blocker ?? 'all';

    const filtered = scopeTasks.filter((t) => {
      if (!taskMatchesBucket(t, bucket, overlaps)) return false;
      if (blocker !== 'all') {
        const reasons = computeTaskBlockerReasons(
          t,
          overlaps.overlappingPlantIds,
          overlaps.overlappingClusterIds
        );
        if (!reasons.includes(blocker)) return false;
      }
      if (params.speciesId && params.speciesId !== 'all') {
        const sp = t.groundTruthSpeciesId ?? t.preAnnotation?.speciesId ?? '';
        if (sp !== params.speciesId) return false;
      }
      if (params.split && params.split !== 'all' && t.split !== params.split) return false;
      if (search) {
        const haystack = [
          t.sampleId,
          t.plantInstanceId ?? '',
          t.clusterId ?? '',
          t.householdId ?? '',
          t.captureContext,
          t.annotatorNote,
          t.groundTruthSpeciesId ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

    const limit = Math.min(200, Math.max(1, params.limit ?? 50));
    const offset = Math.max(0, params.offset ?? 0);
    const items = filtered.slice(offset, offset + limit);

    return {
      items,
      total: filtered.length,
      limit,
      offset,
      bucketCounts: counts,
    };
  } catch (error) {
    console.error('listPersistedTasksPaginated failed:', error);
    throw new Error('Could not paginate annotation tasks.', { cause: error });
  }
}

export async function upsertPersistedTask(
  task: AnnotationTask,
  actor: { type: 'human' | 'mcp_agent' | 'system'; id: string; action: string; diffSummary?: string }
) {
  try {
    const now = new Date();
    const values = {
      id: task.id,
      sampleId: task.sampleId,
      source: task.source,
      dataOrigin: task.dataOrigin ?? (task.source === 'fixture-batch' ? 'synthetic' : 'observed'),
      plantInstanceId: task.plantInstanceId ?? null,
      clusterId: task.clusterId ?? null,
      householdId: task.householdId ?? null,
      taskType: task.taskType ?? 'species_photo',
      humanReviewed: Boolean(task.humanReviewed),
      rightsReview: task.rightsReview ?? 'unreviewed',
      domain: task.domain ?? 'indoor',
      originalPhoto: Boolean(task.originalPhoto),
      sourceUrl: task.sourceUrl ?? '',
      creator: task.creator ?? '',
      license: task.license ?? '',
      proposalStatus: task.proposalStatus ?? 'none',
      proposedSpeciesId: task.proposedSpeciesId ?? null,
      proposedByAgent: task.proposedByAgent ?? null,
      imageFileName: task.imageFileName ?? null,
      captureContext: task.captureContext,
      split: task.split,
      status: task.status,
      qualityIssue: task.qualityIssue,
      groundTruthSpeciesId: task.groundTruthSpeciesId,
      humanChoiceKind: task.humanChoiceKind ?? null,
      symptomAssessment: task.symptomAssessment ?? null,
      flagReason: task.flagReason ?? null,
      diseaseLabel: task.diseaseLabel ?? null,
      diseaseSeverity: task.diseaseSeverity ?? 'none',
      symptomTagsJson: task.symptomTags,
      boxesJson: task.boxes,
      preAnnotationJson: task.preAnnotation,
      substrateMetaJson: task.substrateMeta ?? null,
      sensorSnapshotJson: task.sensorSnapshot ?? null,
      annotatorNote: task.annotatorNote,
      storageObjectKey: task.storageObjectKey ?? null,
      storageObjectVersion: task.storageObjectVersion ?? null,
      assetSha256: task.assetSha256 ?? null,
      linkedDetectionId: task.linkedDetectionId ?? null,
      revisionCount: task.revisionCount,
      annotatedAt: task.annotatedAt ? new Date(task.annotatedAt) : null,
      updatedAt: now,
    };

    const [saved] = await db
      .insert(annotationTasks)
      .values(values)
      .onConflictDoUpdate({
        target: annotationTasks.sampleId,
        set: {
          ...values,
          id: undefined,
        },
      })
      .returning();

    await db.insert(annotationRevisions).values({
      taskId: saved.id,
      revisionNumber: saved.revisionCount,
      actorType: actor.type,
      actorId: actor.id,
      action: actor.action,
      diffSummary: actor.diffSummary ?? `${actor.action} by ${actor.id}`,
      snapshotJson: {
        status: saved.status,
        split: saved.split,
        groundTruthSpeciesId: saved.groundTruthSpeciesId,
        humanChoiceKind: saved.humanChoiceKind,
        symptomAssessment: saved.symptomAssessment,
        proposalStatus: saved.proposalStatus,
        humanReviewed: saved.humanReviewed,
        rightsReview: saved.rightsReview,
      },
    });

    return mapRowToAnnotationTask(saved);
  } catch (error) {
    console.error('upsertPersistedTask failed:', error);
    throw new Error('Could not persist annotation task transactionally.', { cause: error });
  }
}

/**
 * Authoritative single-task revision-checked write path for Focus Mode.
 * Enforces discriminated ReviewIntent + optimistic concurrency against Postgres.
 */
export async function applyPersistedReviewIntent(
  sampleId: string,
  intent: ReviewIntent,
  actorUid: string
): Promise<
  | { ok: true; task: AnnotationTask }
  | { ok: false; statusCode: number; code: string; error: string; actualRevision?: number }
> {
  try {
    const existing = await getPersistedTaskBySampleId(sampleId);
    if (!existing) {
      return {
        ok: false,
        statusCode: 404,
        code: 'TASK_NOT_FOUND',
        error: `Annotation task "${sampleId}" was not found.`,
      };
    }

    const applied = applyReviewIntent(existing, intent);
    if (!applied.ok || !applied.task) {
      return {
        ok: false,
        statusCode: applied.code === 'CONFLICT_REVISION_MISMATCH' ? 409 : 400,
        code: applied.code ?? 'INVALID_INTENT',
        error: applied.error ?? 'Could not apply review intent.',
        actualRevision: applied.actualRevision,
      };
    }

    const saved = await upsertPersistedTask(applied.task, {
      type: 'human',
      id: actorUid,
      action:
        intent.action === 'save-label'
          ? 'human_label_saved'
          : intent.action === 'flag'
            ? 'quality_flagged'
            : 'human_skipped',
      diffSummary:
        intent.action === 'save-label'
          ? `Saved label (${intent.choice.kind === 'known' ? intent.choice.speciesId : 'unsure'})`
          : intent.action === 'flag'
            ? `Flagged: ${intent.reason}`
            : 'Skipped task',
    });

    return { ok: true, task: saved };
  } catch (error) {
    console.error('applyPersistedReviewIntent failed:', error);
    return {
      ok: false,
      statusCode: 500,
      code: 'PERSISTENCE_FAILED',
      error: 'Could not save review intent to PostgreSQL.',
    };
  }
}

/**
 * Explicit Review-stage adjudication that approves a saved human label for evaluation/release.
 * Separate from Focus-mode labeling so saved labels never silently become approved ground truth.
 */
export async function approvePersistedTaskReview(
  sampleId: string,
  expectedRevision: number,
  overrides: {
    rightsReview?: AnnotationTask['rightsReview'];
    originalPhoto?: boolean;
    sourceUrl?: string;
    creator?: string;
    license?: string;
    plantInstanceId?: string;
    clusterId?: string;
    householdId?: string;
    split?: AnnotationTask['split'];
  },
  actorUid: string
): Promise<
  | { ok: true; task: AnnotationTask }
  | { ok: false; statusCode: number; code: string; error: string; actualRevision?: number }
> {
  try {
    const existing = await getPersistedTaskBySampleId(sampleId);
    if (!existing) {
      return {
        ok: false,
        statusCode: 404,
        code: 'TASK_NOT_FOUND',
        error: `Annotation task "${sampleId}" was not found.`,
      };
    }

    const merged: AnnotationTask = {
      ...existing,
      ...(overrides.rightsReview !== undefined ? { rightsReview: overrides.rightsReview } : {}),
      ...(overrides.originalPhoto !== undefined ? { originalPhoto: overrides.originalPhoto } : {}),
      ...(overrides.sourceUrl !== undefined ? { sourceUrl: overrides.sourceUrl } : {}),
      ...(overrides.creator !== undefined ? { creator: overrides.creator } : {}),
      ...(overrides.license !== undefined ? { license: overrides.license } : {}),
      ...(overrides.plantInstanceId !== undefined
        ? { plantInstanceId: overrides.plantInstanceId }
        : {}),
      ...(overrides.clusterId !== undefined ? { clusterId: overrides.clusterId } : {}),
      ...(overrides.householdId !== undefined ? { householdId: overrides.householdId } : {}),
      ...(overrides.split !== undefined ? { split: overrides.split } : {}),
    };

    const approved = approveTaskForEvaluation(merged, expectedRevision);
    if (!approved.ok || !approved.task) {
      return {
        ok: false,
        statusCode: approved.code === 'CONFLICT_REVISION_MISMATCH' ? 409 : 400,
        code: approved.code ?? 'APPROVAL_BLOCKED',
        error: approved.error ?? 'Task could not be approved for evaluation.',
        actualRevision: approved.actualRevision,
      };
    }

    const saved = await upsertPersistedTask(approved.task, {
      type: 'human',
      id: actorUid,
      action: 'human_approved',
      diffSummary: `Evaluation review approved by ${actorUid}`,
    });

    return { ok: true, task: saved };
  } catch (error) {
    console.error('approvePersistedTaskReview failed:', error);
    return {
      ok: false,
      statusCode: 500,
      code: 'PERSISTENCE_FAILED',
      error: 'Could not approve task review in PostgreSQL.',
    };
  }
}

/**
 * Server-side immutable release freeze.
 * Reads persisted annotation_tasks from PostgreSQL, verifies original photo bytes + SHA-256 in private storage,
 * runs persisted audit checks, writes immutable manifest/dev/test/audit payloads + digests to dataset_releases.
 * Idempotent by idempotencyKey.
 */
export async function freezeVerifiedRelease(params: {
  releaseTag?: string;
  idempotencyKey?: string;
  approvedByUid: string;
  storageDirOverride?: string;
  storageAdapterOverride?: StorageVerificationAdapter;
  sampleIdFilter?: string[];
}): Promise<{
  releaseView: ReleaseView;
  auditReport: PersistedReleaseAuditReport;
  persistedRow?: ReleaseRow;
}> {
  try {
    if (params.idempotencyKey) {
      const [existing] = await db
        .select()
        .from(datasetReleases)
        .where(eq(datasetReleases.idempotencyKey, params.idempotencyKey))
        .limit(1);
      if (existing) {
        const storedAudit = (existing.auditReportJson ?? null) as PersistedReleaseAuditReport | null;
        return {
          releaseView: mapReleaseRowToView(existing),
          auditReport:
            storedAudit ??
            ({
              ok: existing.releaseState === 'verified',
              releaseBlocked: existing.releaseState !== 'verified',
              taxonomyVersion: existing.taxonomyVersion,
              inspectedCount: existing.eligibleCount + existing.blockedCount,
              eligibleCount: existing.eligibleCount,
              blockedCount: existing.blockedCount,
              syntheticExcludedCount: 0,
              plantCount: existing.plantCount,
              splitCounts: (existing.splitCountsJson as {
                train: number;
                val: number;
                test: number;
              }) ?? { train: 0, val: 0, test: 0 },
              blockers: Array.isArray(existing.blockersJson)
                ? (existing.blockersJson as ReleaseBlocker[])
                : [],
              canonicalRows: [],
              developmentRows: [],
              lockedTestRows: [],
              pinnedRevisions: [],
              assetDigests: [],
            } satisfies PersistedReleaseAuditReport),
          persistedRow: existing,
        };
      }
    }

    const allTasks = await listPersistedTasks(5000);
    const scopedTasks =
      params.sampleIdFilter && params.sampleIdFilter.length > 0
        ? allTasks.filter((t) => params.sampleIdFilter!.includes(t.sampleId))
        : allTasks;

    const storageAdapter =
      params.storageAdapterOverride ??
      createPrivateStorageVerificationAdapter(params.storageDirOverride);

    const auditReport = evaluatePersistedReleaseAudit(scopedTasks, {
      requireVerifiedStorage: true,
      storageAdapter,
    });

    const releaseTag =
      params.releaseTag?.trim() ||
      `${PETEYPLANT_TAXONOMY_VERSION}-${new Date().toISOString().slice(0, 10)}-${Math.random()
        .toString(36)
        .slice(2, 6)}`;

    if (auditReport.releaseBlocked || !auditReport.ok) {
      return {
        releaseView: {
          status: 'blocked',
          blockers: auditReport.blockers,
          inspectedCount: auditReport.inspectedCount,
          eligibleCount: auditReport.eligibleCount,
        },
        auditReport,
      };
    }

    const canonicalManifestJsonl = serializeCanonicalJsonl(auditReport.canonicalRows);
    const devManifestJsonl = serializeCanonicalJsonl(auditReport.developmentRows);
    const lockedTestManifestJsonl = serializeCanonicalJsonl(auditReport.lockedTestRows);

    const devCheck = verifyDevelopmentBundleExcludesTest(devManifestJsonl);
    if (!devCheck.ok) {
      throw new Error(
        `Development bundle leaked test split rows: ${devCheck.leakedTestIds.join(', ')}`
      );
    }

    const auditSummaryPayload = {
      taxonomyVersion: auditReport.taxonomyVersion,
      releaseTag,
      inspectedCount: auditReport.inspectedCount,
      eligibleCount: auditReport.eligibleCount,
      blockedCount: auditReport.blockedCount,
      syntheticExcludedCount: auditReport.syntheticExcludedCount,
      plantCount: auditReport.plantCount,
      splitCounts: auditReport.splitCounts,
      pinnedRevisions: auditReport.pinnedRevisions,
      assetDigests: auditReport.assetDigests,
      blockers: auditReport.blockers,
    };

    const manifestSha256 = sha256Hex(canonicalManifestJsonl);
    const auditSha256 = sha256Hex(JSON.stringify(auditSummaryPayload));
    const id = `rel-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const [saved] = await db
      .insert(datasetReleases)
      .values({
        id,
        releaseTag,
        taxonomyVersion: auditReport.taxonomyVersion,
        status: 'verified',
        releaseState: 'verified',
        idempotencyKey: params.idempotencyKey ?? null,
        eligibleCount: auditReport.eligibleCount,
        blockedCount: auditReport.blockedCount,
        plantCount: auditReport.plantCount,
        manifestSha256,
        auditSha256,
        canonicalManifestJsonl,
        devManifestJsonl,
        lockedTestManifestJsonl,
        auditReportJson: auditSummaryPayload,
        pinnedRevisionsJson: auditReport.pinnedRevisions,
        assetDigestsJson: auditReport.assetDigests,
        splitCountsJson: auditReport.splitCounts,
        blockersJson: [],
        approvedByUid: params.approvedByUid,
      })
      .returning();

    return {
      releaseView: mapReleaseRowToView(saved),
      auditReport,
      persistedRow: saved,
    };
  } catch (error) {
    console.error('freezeVerifiedRelease failed:', error);
    throw new Error('Could not freeze verified dataset release.', { cause: error });
  }
}

export async function listFrozenReleases(limit = 30) {
  try {
    const rows = await db
      .select()
      .from(datasetReleases)
      .orderBy(desc(datasetReleases.createdAt))
      .limit(Math.min(100, Math.max(1, limit)));
    return rows.map((row) => ({
      id: row.id,
      releaseTag: row.releaseTag,
      view: mapReleaseRowToView(row),
    }));
  } catch (error) {
    console.error('listFrozenReleases failed:', error);
    throw new Error('Could not load frozen dataset releases.', { cause: error });
  }
}

/**
 * Reads an immutable frozen release strictly by release ID from dataset_releases.
 * Never re-reads mutable annotation_tasks.
 */
export async function getFrozenReleaseById(releaseId: string): Promise<ReleaseRow | null> {
  try {
    const [row] = await db
      .select()
      .from(datasetReleases)
      .where(eq(datasetReleases.id, releaseId))
      .limit(1);
    return row ?? null;
  } catch (error) {
    console.error('getFrozenReleaseById failed:', error);
    throw new Error('Could not read dataset release record.', { cause: error });
  }
}

export async function createPlantInstanceRecord(input: {
  instanceCode: string;
  speciesId: string;
  ownerUid: string;
  domain: string;
  potVolumeL: number | null;
  potHeightCm: number | null;
  hasDrainageHole: boolean;
  substrateMix: string;
  carbonMaterial: string;
  hasBottomStoneLayer: boolean;
  notes: string;
}) {
  try {
    const id = `pi-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const [row] = await db
      .insert(plantInstances)
      .values({
        id,
        ...input,
      })
      .returning();
    return row;
  } catch (error) {
    console.error('createPlantInstanceRecord failed:', error);
    throw new Error('Could not register physical plant instance.', { cause: error });
  }
}

export async function createExperimentRecord(input: {
  code: string;
  protocolType: string;
  title: string;
  hypothesis: string;
  controlsDescription: string;
  plantInstanceId: string | null;
  uncertaintyNote: string;
  limitations: string;
  createdByUid: string;
}) {
  try {
    const id = `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const [row] = await db
      .insert(scientificExperiments)
      .values({
        id,
        ...input,
        status: 'active',
        evidenceClass: 'measured',
      })
      .returning();
    return row;
  } catch (error) {
    console.error('createExperimentRecord failed:', error);
    throw new Error('Could not create scientific experiment protocol.', { cause: error });
  }
}

export async function createTelemetryRecord(input: {
  plantInstanceId: string;
  experimentId: string | null;
  deviceModel: string;
  calibrationStatus: string;
  rawMoistureIndexPct: number | null;
  calibratedVwcPct: number | null;
  potMassBeforeG: number | null;
  potMassAfterG: number | null;
  waterAppliedMl: number | null;
  runoffMl: number | null;
  tempC: number | null;
  humidityPct: number | null;
  lightPpfd: number | null;
  notes: string;
  recordedByUid: string;
}) {
  try {
    let vpdKpa: number | null = null;
    if (
      typeof input.tempC === 'number' &&
      !Number.isNaN(input.tempC) &&
      typeof input.humidityPct === 'number' &&
      !Number.isNaN(input.humidityPct)
    ) {
      const svp = 0.6108 * Math.exp((17.27 * input.tempC) / (input.tempC + 237.3));
      vpdKpa = +(svp * (1 - input.humidityPct / 100)).toFixed(3);
    }

    const [row] = await db
      .insert(telemetryMeasurements)
      .values({
        ...input,
        vpdKpa,
        measurementOrigin: 'measured',
      })
      .returning();
    return row;
  } catch (error) {
    console.error('createTelemetryRecord failed:', error);
    throw new Error('Could not record telemetry measurement.', { cause: error });
  }
}

export async function createMlExperimentRecord(input: {
  runName: string;
  taskType: string;
  backbone: string;
  datasetReleaseId: string | null;
  hyperparamsJson: Record<string, unknown>;
  modelCardJson: Record<string, unknown>;
  createdByUid: string;
}) {
  try {
    let verifiedRelease: ReleaseRow | null = null;
    if (input.datasetReleaseId) {
      const candidate = await getFrozenReleaseById(input.datasetReleaseId);
      if (
        candidate &&
        candidate.releaseState === 'verified' &&
        candidate.manifestSha256 &&
        candidate.devManifestJsonl
      ) {
        const devCheck = verifyDevelopmentBundleExcludesTest(candidate.devManifestJsonl);
        if (devCheck.ok) {
          verifiedRelease = candidate;
        }
      }
    }

    const workerConfigured = Boolean((process.env.PETEY_TRAINING_WORKER_URL ?? '').trim());
    const leakageAuditPassed = Boolean(verifiedRelease);
    const workerStatus = !verifiedRelease
      ? 'blocked_no_verified_release'
      : workerConfigured
        ? 'queued'
        : 'worker_not_configured';
    const status = !verifiedRelease
      ? 'blocked_no_gold_data'
      : workerConfigured
        ? 'queued'
        : 'worker_not_configured';

    const id = `ml-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const [row] = await db
      .insert(mlExperiments)
      .values({
        id,
        runName: input.runName,
        taskType: input.taskType,
        backbone: input.backbone,
        datasetReleaseId: verifiedRelease ? verifiedRelease.id : null,
        manifestSha256: verifiedRelease?.manifestSha256 ?? null,
        workerStatus,
        status,
        leakageAuditPassed,
        hyperparamsJson: input.hyperparamsJson,
        metricsJson: {
          note: workerConfigured
            ? 'Run queued against verified development bundle (train/val only). Metrics populate only after evaluation.'
            : 'Worker not configured — set PETEY_TRAINING_WORKER_URL to dispatch runs. No fabricated metrics.',
          devBundleOnly: true,
          lockedTestExcludedFromTraining: true,
        },
        modelCardJson: input.modelCardJson,
        onnxExportReady: false,
        createdByUid: input.createdByUid,
      })
      .returning();
    return row;
  } catch (error) {
    console.error('createMlExperimentRecord failed:', error);
    throw new Error('Could not register ML experiment run.', { cause: error });
  }
}

export async function createDatasetReleaseSnapshot(input: {
  releaseTag: string;
  taxonomyVersion: string;
  releaseBlocked: boolean;
  eligibleCount: number;
  blockedCount: number;
  splitCounts: Record<string, number>;
  blockers: string[];
  approvedByUid: string;
}) {
  try {
    const id = `rel-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const [row] = await db
      .insert(datasetReleases)
      .values({
        id,
        releaseTag: input.releaseTag,
        taxonomyVersion: input.taxonomyVersion,
        status: input.releaseBlocked ? 'blocked' : 'preview',
        releaseState: input.releaseBlocked ? 'blocked' : 'preview',
        eligibleCount: input.eligibleCount,
        blockedCount: input.blockedCount,
        splitCountsJson: input.splitCounts,
        blockersJson: input.blockers,
        approvedByUid: input.releaseBlocked ? null : input.approvedByUid,
      })
      .returning();
    return row;
  } catch (error) {
    console.error('createDatasetReleaseSnapshot failed:', error);
    throw new Error('Could not save dataset release audit snapshot.', { cause: error });
  }
}

export async function createAgentMemoryRecord(input: {
  category: string;
  title: string;
  status: string;
  body: string;
  evidenceRef: string;
  author: string;
}) {
  try {
    const id = `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const [row] = await db
      .insert(agentMemoryEntries)
      .values({
        id,
        ...input,
      })
      .returning();
    return row;
  } catch (error) {
    console.error('createAgentMemoryRecord failed:', error);
    throw new Error('Could not append research memory entry.', { cause: error });
  }
}

export async function listRecentRevisions(limit = 40) {
  try {
    return await db
      .select()
      .from(annotationRevisions)
      .orderBy(desc(annotationRevisions.createdAt))
      .limit(Math.min(200, Math.max(1, limit)));
  } catch (error) {
    console.error('listRecentRevisions failed:', error);
    throw new Error('Could not load annotation revision history.', { cause: error });
  }
}

export async function updateSourceRightsStatus(sourceId: string, rightsStatus: string, notes?: string) {
  try {
    const [row] = await db
      .update(researchSources)
      .set({
        rightsStatus,
        ...(notes !== undefined ? { notes } : {}),
        updatedAt: new Date(),
      })
      .where(eq(researchSources.id, sourceId))
      .returning();
    return row ?? null;
  } catch (error) {
    console.error('updateSourceRightsStatus failed:', error);
    throw new Error('Could not update research source rights status.', { cause: error });
  }
}

/**
 * Computes fail-closed PeteyPlant measured export readiness from persisted SQL
 * telemetry without ever fabricating approval references, calibration ledger
 * matches, partitions, or exposing private household/plant/sensor identifiers.
 */
export async function getPeteyPlantMeasuredExportReadiness(): Promise<PeteyPlantExportReadinessPayload> {
  try {
    const [telemetryRows, plantRows] = await Promise.all([
      db
        .select({
          id: telemetryMeasurements.id,
          plantInstanceId: telemetryMeasurements.plantInstanceId,
          deviceModel: telemetryMeasurements.deviceModel,
          calibrationStatus: telemetryMeasurements.calibrationStatus,
          calibratedVwcPct: telemetryMeasurements.calibratedVwcPct,
          waterAppliedMl: telemetryMeasurements.waterAppliedMl,
          tempC: telemetryMeasurements.tempC,
          humidityPct: telemetryMeasurements.humidityPct,
          measurementOrigin: telemetryMeasurements.measurementOrigin,
          observedAt: telemetryMeasurements.observedAt,
        })
        .from(telemetryMeasurements)
        .orderBy(desc(telemetryMeasurements.observedAt))
        .limit(2000),
      db
        .select({
          id: plantInstances.id,
          domain: plantInstances.domain,
        })
        .from(plantInstances),
    ]);

    const domainByPlantId = new Map(plantRows.map((p) => [p.id, p.domain]));

    // Current SQL telemetry schema has no verified training-approval ledger or
    // household partition assignment yet — map honestly with explicit nulls so
    // the deterministic gate fails closed rather than inventing approvals.
    const candidates: PeteyPlantMeasuredCandidateRow[] = telemetryRows.map((row) => ({
      observation_id: `tel-${row.id}`,
      household_id: null,
      plant_id: row.plantInstanceId,
      sensor_id: row.deviceModel,
      recorded_at: row.observedAt.toISOString(),
      partition: null,
      evidence: row.measurementOrigin,
      environment: domainByPlantId.get(row.plantInstanceId) ?? 'unknown',
      approved_for_training: 'no',
      approval_reference: null,
      calibration_reference: null,
      calibration_status: row.calibrationStatus,
      watering_since_previous:
        row.waterAppliedMl === null ? 'unknown' : row.waterAppliedMl > 0 ? 'yes' : 'no',
      soil_vwc_pct: row.calibratedVwcPct,
      temperature_c: row.tempC,
      relative_humidity_pct: row.humidityPct,
    }));

    const bundle = buildPeteyPlantMeasuredExport(candidates, []);
    return buildPeteyPlantExportReadinessSummary(bundle, true);
  } catch (error) {
    const classified = classifySqlError(error);
    logDatabaseRouteError('repository.getPeteyPlantMeasuredExportReadiness', {
      category: classified.category,
      code: classified.code,
    });
    throw new Error('Could not evaluate PeteyPlant measured export readiness.', { cause: error });
  }
}

