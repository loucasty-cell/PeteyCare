import { desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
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
import { AnnotationTask } from '../types/annotation';

/**
 * Two-layer error-handled PostgreSQL repository helpers (Drizzle ORM).
 * Never lets raw DB exceptions or schema details leak to API callers.
 */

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
    console.error('getPlatformOverviewData failed:', error);
    throw new Error('Could not load research platform records.', { cause: error });
  }
}

export async function listPersistedTasks(limit = 500): Promise<AnnotationTask[]> {
  try {
    const rows = await db
      .select()
      .from(annotationTasks)
      .orderBy(desc(annotationTasks.updatedAt))
      .limit(Math.min(2000, Math.max(1, limit)));

    return rows.map((r) => ({
      id: r.id,
      sampleId: r.sampleId,
      source: r.source as AnnotationTask['source'],
      dataOrigin: r.dataOrigin as AnnotationTask['dataOrigin'],
      plantInstanceId: r.plantInstanceId ?? undefined,
      clusterId: r.clusterId ?? undefined,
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
      diseaseLabel: r.diseaseLabel ?? undefined,
      diseaseSeverity: r.diseaseSeverity as AnnotationTask['diseaseSeverity'],
      substrateMeta: (r.substrateMetaJson as AnnotationTask['substrateMeta']) ?? undefined,
      sensorSnapshot: (r.sensorSnapshotJson as AnnotationTask['sensorSnapshot']) ?? undefined,
      symptomTags: Array.isArray(r.symptomTagsJson)
        ? (r.symptomTagsJson as AnnotationTask['symptomTags'])
        : ['Healthy'],
      boxes: Array.isArray(r.boxesJson) ? (r.boxesJson as AnnotationTask['boxes']) : [],
      annotatorNote: r.annotatorNote,
      linkedDetectionId: r.linkedDetectionId ?? null,
      createdAt: r.createdAt.toISOString(),
      annotatedAt: r.annotatedAt ? r.annotatedAt.toISOString() : null,
      revisionCount: r.revisionCount,
    }));
  } catch (error) {
    console.error('listPersistedTasks failed:', error);
    throw new Error('Could not load annotation tasks.', { cause: error });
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
      diseaseLabel: task.diseaseLabel ?? null,
      diseaseSeverity: task.diseaseSeverity ?? 'none',
      symptomTagsJson: task.symptomTags,
      boxesJson: task.boxes,
      preAnnotationJson: task.preAnnotation,
      substrateMetaJson: task.substrateMeta ?? null,
      sensorSnapshotJson: task.sensorSnapshot ?? null,
      annotatorNote: task.annotatorNote,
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
        proposalStatus: saved.proposalStatus,
        humanReviewed: saved.humanReviewed,
        rightsReview: saved.rightsReview,
      },
    });

    return saved;
  } catch (error) {
    console.error('upsertPersistedTask failed:', error);
    throw new Error('Could not persist annotation task transactionally.', { cause: error });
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
    // Compute vapor pressure deficit (VPD, kPa) from temperature & RH using Tetens equation if both measured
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
  leakageAuditPassed: boolean;
  hyperparamsJson: Record<string, unknown>;
  modelCardJson: Record<string, unknown>;
  createdByUid: string;
}) {
  try {
    const id = `ml-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const status = input.datasetReleaseId && input.leakageAuditPassed ? 'queued' : 'blocked_no_gold_data';
    const [row] = await db
      .insert(mlExperiments)
      .values({
        id,
        ...input,
        status,
        metricsJson: {
          note: 'No training metrics recorded yet — metrics are populated only from verified evaluation runs.',
        },
        onnxExportReady: false,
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
        status: input.releaseBlocked ? 'blocked' : 'approved',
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
