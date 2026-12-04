import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

/**
 * PeteyCare Lab — Botanical Data Operating System Schema (PostgreSQL / Drizzle)
 * Covers Bronze (immutable sources & media fingerprints), Silver (normalized tasks,
 * plant instances, experiments, telemetry, quality queue), and Gold (immutable releases,
 * ML experiment tracking, and durable agent memory).
 */

export const users = pgTable('users', {
  uid: text('uid').primaryKey(), // Firebase Auth UID
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default('Researcher'),
  role: text('role').notNull().default('researcher'), // researcher | reviewer | lead
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const botanicalTaxa = pgTable('botanical_taxa', {
  speciesId: text('species_id').primaryKey(),
  peteyPlantTaxonKey: text('peteyplant_taxon_key').notNull(),
  scientificName: text('scientific_name').notNull(),
  kewAcceptedName: text('kew_accepted_name').notNull(),
  kewUrl: text('kew_url'),
  commonName: text('common_name').notNull(),
  family: text('family').notNull(),
  evidenceStatus: text('evidence_status').notNull().default('literature_supported'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const plantInstances = pgTable(
  'plant_instances',
  {
    id: text('id').primaryKey(),
    instanceCode: text('instance_code').notNull().unique(),
    speciesId: text('species_id').notNull(),
    ownerUid: text('owner_uid').references(() => users.uid),
    domain: text('domain').notNull().default('indoor'), // indoor | outdoor | unknown
    potVolumeL: doublePrecision('pot_volume_l'),
    potHeightCm: doublePrecision('pot_height_cm'),
    hasDrainageHole: boolean('has_drainage_hole').notNull().default(true),
    substrateMix: text('substrate_mix').notNull().default('chunky-aroid'),
    carbonMaterial: text('carbon_material').notNull().default('none'),
    hasBottomStoneLayer: boolean('has_bottom_stone_layer').notNull().default(false),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_plant_instances_species').on(table.speciesId)]
);

/**
 * Bronze Layer — External & Internal Acquisition Source Registry
 * Tracks GBIF, iNaturalist, Pl@ntNet, Kew, TRY, GRooT, Literature, Uploads, and Original Trials.
 */
export const researchSources = pgTable('research_sources', {
  id: text('id').primaryKey(),
  sourceName: text('source_name').notNull(),
  sourceType: text('source_type').notNull(), // gbif | inaturalist | plantnet | kew | try | groot | literature | upload | experiment | telemetry
  baseUrl: text('base_url').notNull().default(''),
  licensePolicy: text('license_policy').notNull(),
  rightsStatus: text('rights_status').notNull().default('unreviewed'), // unreviewed | approved | restricted | rejected
  rateLimitPolicy: text('rate_limit_policy').notNull().default('1 req/sec bounded'),
  checkpointCursor: text('checkpoint_cursor'),
  status: text('status').notNull().default('registered'), // registered | ingesting | paused | completed | failed
  recordsIngested: integer('records_ingested').notNull().default(0),
  failedCount: integer('failed_count').notNull().default(0),
  notes: text('notes').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

/**
 * Bronze Layer — Media Assets & Multi-Stage Duplicate Fingerprinting
 */
export const mediaAssets = pgTable(
  'media_assets',
  {
    id: text('id').primaryKey(),
    plantInstanceId: text('plant_instance_id').references(() => plantInstances.id),
    sourceId: text('source_id').references(() => researchSources.id),
    sourceUrl: text('source_url').notNull().default(''),
    creator: text('creator').notNull().default(''),
    license: text('license').notNull().default(''),
    rightsReview: text('rights_review').notNull().default('unreviewed'),
    originalPhoto: boolean('original_photo').notNull().default(false),
    sha256File: text('sha256_file'),
    decodedHash: text('decoded_hash'),
    perceptualHash: text('perceptual_hash'),
    embeddingModel: text('embedding_model'),
    clusterId: text('cluster_id'),
    duplicateStatus: text('duplicate_status').notNull().default('unreviewed'), // unreviewed | unique | suspected_duplicate | confirmed_duplicate | same_plant_distinct_view
    adjudicatedByUid: text('adjudicated_by_uid').references(() => users.uid),
    storageUri: text('storage_uri').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_media_sha256').on(table.sha256File),
    index('idx_media_cluster').on(table.clusterId),
  ]
);

/**
 * Silver Layer — Transactional, Revision-Aware Annotation Tasks
 * Replaces volatile server-memory arrays and enforces proposal-only agent governance.
 */
export const annotationTasks = pgTable(
  'annotation_tasks',
  {
    id: text('id').primaryKey(),
    sampleId: text('sample_id').notNull().unique(),
    source: text('source').notNull().default('manual'),
    dataOrigin: text('data_origin').notNull().default('observed'),
    plantInstanceId: text('plant_instance_id'),
    clusterId: text('cluster_id'),
    humanReviewed: boolean('human_reviewed').notNull().default(false),
    rightsReview: text('rights_review').notNull().default('unreviewed'),
    domain: text('domain').notNull().default('indoor'),
    originalPhoto: boolean('original_photo').notNull().default(false),
    sourceUrl: text('source_url').notNull().default(''),
    creator: text('creator').notNull().default(''),
    license: text('license').notNull().default(''),
    proposalStatus: text('proposal_status').notNull().default('none'),
    proposedSpeciesId: text('proposed_species_id'),
    proposedByAgent: text('proposed_by_agent'),
    imageFileName: text('image_file_name'),
    captureContext: text('capture_context').notNull().default(''),
    split: text('split').notNull().default('unassigned'),
    status: text('status').notNull().default('unlabeled'),
    qualityIssue: text('quality_issue').notNull().default('none'),
    groundTruthSpeciesId: text('ground_truth_species_id'),
    diseaseLabel: text('disease_label'),
    diseaseSeverity: text('disease_severity').notNull().default('none'),
    symptomTagsJson: jsonb('symptom_tags_json').notNull().default(['Healthy']),
    boxesJson: jsonb('boxes_json').notNull().default([]),
    preAnnotationJson: jsonb('pre_annotation_json'),
    substrateMetaJson: jsonb('substrate_meta_json'),
    sensorSnapshotJson: jsonb('sensor_snapshot_json'),
    annotatorNote: text('annotator_note').notNull().default(''),
    humanChoiceKind: text('human_choice_kind'),
    symptomAssessment: text('symptom_assessment'),
    flagReason: text('flag_reason'),
    householdId: text('household_id'),
    taskType: text('task_type').notNull().default('species_photo'),
    storageObjectKey: text('storage_object_key'),
    storageObjectVersion: text('storage_object_version'),
    assetSha256: text('asset_sha256'),
    linkedDetectionId: text('linked_detection_id'),
    revisionCount: integer('revision_count').notNull().default(0),
    createdByUid: text('created_by_uid').references(() => users.uid),
    annotatedByUid: text('annotated_by_uid').references(() => users.uid),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    annotatedAt: timestamp('annotated_at'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_tasks_status_split').on(table.status, table.split),
    index('idx_tasks_origin').on(table.dataOrigin),
    index('idx_tasks_plant_instance').on(table.plantInstanceId),
  ]
);

/**
 * Immutable Revision & Adjudication Audit Log
 */
export const annotationRevisions = pgTable(
  'annotation_revisions',
  {
    id: serial('id').primaryKey(),
    taskId: text('task_id')
      .references(() => annotationTasks.id, { onDelete: 'cascade' })
      .notNull(),
    revisionNumber: integer('revision_number').notNull(),
    actorType: text('actor_type').notNull(), // human | mcp_agent | system
    actorId: text('actor_id').notNull(),
    action: text('action').notNull(), // created | proposed | human_approved | human_corrected | blind_review | quality_flagged
    diffSummary: text('diff_summary').notNull().default(''),
    snapshotJson: jsonb('snapshot_json').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_revisions_task').on(table.taskId)]
);

/**
 * Scientific Experiment Protocols (Watering Trials, Sensor Calibration, Soil Hydrology, Root Morphology, Field Observations)
 */
export const scientificExperiments = pgTable('scientific_experiments', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(), // e.g., RT-01, EXP-2026-001
  protocolType: text('protocol_type').notNull(), // watering_trial | sensor_calibration | soil_hydrology | root_morphology | field_observation
  title: text('title').notNull(),
  hypothesis: text('hypothesis').notNull(),
  controlsDescription: text('controls_description').notNull().default(''),
  plantInstanceId: text('plant_instance_id'),
  status: text('status').notNull().default('planned'), // planned | active | paused | completed | blocked
  uncertaintyNote: text('uncertainty_note').notNull().default(''),
  limitations: text('limitations').notNull().default(''),
  evidenceClass: text('evidence_class').notNull().default('unknown'),
  metricsJson: jsonb('metrics_json').notNull().default({}),
  createdByUid: text('created_by_uid').references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

/**
 * Longitudinal Telemetry & Gravimetric Watering Observations
 */
export const telemetryMeasurements = pgTable(
  'telemetry_measurements',
  {
    id: serial('id').primaryKey(),
    plantInstanceId: text('plant_instance_id').notNull(),
    experimentId: text('experiment_id').references(() => scientificExperiments.id),
    deviceModel: text('device_model').notNull().default('uncalibrated_probe'),
    calibrationStatus: text('calibration_status').notNull().default('uncalibrated'), // uncalibrated | substrate_calibrated | gravimetric_reference
    rawMoistureIndexPct: doublePrecision('raw_moisture_index_pct'),
    calibratedVwcPct: doublePrecision('calibrated_vwc_pct'),
    potMassBeforeG: doublePrecision('pot_mass_before_g'),
    potMassAfterG: doublePrecision('pot_mass_after_g'),
    waterAppliedMl: doublePrecision('water_applied_ml'),
    runoffMl: doublePrecision('runoff_ml'),
    tempC: doublePrecision('temp_c'),
    humidityPct: doublePrecision('humidity_pct'),
    vpdKpa: doublePrecision('vpd_kpa'),
    lightPpfd: doublePrecision('light_ppfd'),
    measurementOrigin: text('measurement_origin').notNull().default('measured'),
    notes: text('notes').notNull().default(''),
    recordedByUid: text('recorded_by_uid').references(() => users.uid),
    observedAt: timestamp('observed_at').defaultNow().notNull(),
  },
  (table) => [index('idx_telemetry_plant').on(table.plantInstanceId)]
);

/**
 * Data Quality Intelligence Queue
 */
export const dataQualityFindings = pgTable(
  'data_quality_findings',
  {
    id: text('id').primaryKey(),
    entityType: text('entity_type').notNull(), // annotation_task | media_asset | telemetry | scientific_claim
    entityId: text('entity_id').notNull(),
    ruleCode: text('rule_code').notNull(),
    severity: text('severity').notNull(), // blocking | review_required | informational
    summary: text('summary').notNull(),
    status: text('status').notNull().default('open'), // open | resolved | waived
    resolvedByUid: text('resolved_by_uid').references(() => users.uid),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_dq_severity_status').on(table.severity, table.status)]
);

/**
 * Gold Layer — Immutable Dataset Releases (PeteyPlant Manifest Export Contract)
 */
export const datasetReleases = pgTable('dataset_releases', {
  id: text('id').primaryKey(),
  releaseTag: text('release_tag').notNull().unique(),
  taxonomyVersion: text('taxonomy_version').notNull().default('petey-lens-1'),
  status: text('status').notNull().default('blocked'), // blocked | approved | released | verified
  releaseState: text('release_state').notNull().default('blocked'), // blocked | preview | verified
  idempotencyKey: text('idempotency_key'),
  eligibleCount: integer('eligible_count').notNull().default(0),
  blockedCount: integer('blocked_count').notNull().default(0),
  plantCount: integer('plant_count').notNull().default(0),
  manifestSha256: text('manifest_sha256'),
  auditSha256: text('audit_sha256'),
  canonicalManifestJsonl: text('canonical_manifest_jsonl'),
  devManifestJsonl: text('dev_manifest_jsonl'),
  lockedTestManifestJsonl: text('locked_test_manifest_jsonl'),
  auditReportJson: jsonb('audit_report_json'),
  pinnedRevisionsJson: jsonb('pinned_revisions_json'),
  assetDigestsJson: jsonb('asset_digests_json'),
  splitCountsJson: jsonb('split_counts_json').notNull().default({}),
  blockersJson: jsonb('blockers_json').notNull().default([]),
  approvedByUid: text('approved_by_uid').references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

/**
 * Independent ML Experiment & Model Registry (BioCLIP, DINOv2, MobileNetV3, SAM 2, Tabular GBM, Forecasting)
 */
export const mlExperiments = pgTable('ml_experiments', {
  id: text('id').primaryKey(),
  runName: text('run_name').notNull(),
  researchDomain: text('research_domain').notNull().default('lens'), // lens | nutrition_risk
  taskType: text('task_type').notNull(), // species_classification | symptom_detection | root_segmentation | water_demand_forecast | duplicate_embedding | nutrition_adverse_followup_risk
  backbone: text('backbone').notNull(), // BioCLIP | DINOv2 | MobileNetV3 | SAM2 | LightGBM | RidgeBaseline | TabularMLP_32_16 | LogisticRegressionBaseline
  datasetReleaseId: text('dataset_release_id').references(() => datasetReleases.id),
  manifestSha256: text('manifest_sha256'),
  schemaVersion: text('schema_version'),
  labelSchemaVersion: text('label_schema_version'),
  preprocessingHash: text('preprocessing_hash'),
  modelArtifactHash: text('model_artifact_hash'),
  evaluationReportId: text('evaluation_report_id'),
  workerStatus: text('worker_status').notNull().default('worker_not_configured'),
  status: text('status').notNull().default('worker_not_configured'), // worker_not_configured | waiting_for_data | worker_unavailable | queued | running | evaluated | completed | blocked | blocked_no_gold_data | failed
  leakageAuditPassed: boolean('leakage_audit_passed').notNull().default(false),
  hyperparamsJson: jsonb('hyperparams_json').notNull().default({}),
  metricsJson: jsonb('metrics_json').notNull().default({}),
  modelCardJson: jsonb('model_card_json').notNull().default({}),
  onnxExportReady: boolean('onnx_export_ready').notNull().default(false),
  createdByUid: text('created_by_uid').references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

/**
 * Durable Queryable Agent Research Memory (paired with git-tracked agent_memory/*.jsonl)
 */
export const agentMemoryEntries = pgTable('agent_memory_entries', {
  id: text('id').primaryKey(),
  category: text('category').notNull(), // research_question | known_failure | rejected_claim | decision | data_quality_incident | handoff
  title: text('title').notNull(),
  status: text('status').notNull().default('open'), // open | verified | rejected | resolved
  body: text('body').notNull(),
  evidenceRef: text('evidence_ref').notNull().default(''),
  author: text('author').notNull().default('PeteyCare Engineering'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

/**
 * Root-Zone Nutrition Checkups (Additive Silver Layer)
 * Immutable per-revision checkup snapshots tied to physical plant_instances.
 */
export const nutritionCheckups = pgTable(
  'nutrition_checkups',
  {
    id: text('id').primaryKey(),
    plantInstanceId: text('plant_instance_id')
      .references(() => plantInstances.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid')
      .references(() => users.uid)
      .notNull(),
    speciesId: text('species_id').notNull(),
    revisionNumber: integer('revision_number').notNull().default(1),
    idempotencyKey: text('idempotency_key'),
    dataOrigin: text('data_origin').notNull().default('observed'),
    observedAt: timestamp('observed_at').notNull(),
    snapshotJson: jsonb('snapshot_json').notNull(),
    snapshotSha256: text('snapshot_sha256').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_nutrition_checkups_plant').on(table.plantInstanceId, table.observedAt),
    index('idx_nutrition_checkups_owner_idem').on(table.ownerUid, table.idempotencyKey),
  ]
);

/**
 * Append-only versioned nutrition policy decisions (supports deterministic replay without mutating history).
 */
export const nutritionDecisions = pgTable(
  'nutrition_decisions',
  {
    id: text('id').primaryKey(),
    checkupId: text('checkup_id')
      .references(() => nutritionCheckups.id, { onDelete: 'cascade' })
      .notNull(),
    checkupRevision: integer('checkup_revision').notNull(),
    checkupSha256: text('checkup_sha256').notNull(),
    policyVersion: text('policy_version').notNull(),
    evaluatedAt: timestamp('evaluated_at').notNull(),
    action: text('action').notNull(),
    reasonCodesJson: jsonb('reason_codes_json').notNull().default([]),
    decisionJson: jsonb('decision_json').notNull(),
    isReplay: boolean('is_replay').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_nutrition_decisions_checkup').on(table.checkupId, table.createdAt)]
);

/**
 * Separate caregiver intervention records (what was ACTUALLY done, with explicit physical liquid units).
 */
export const nutritionInterventions = pgTable(
  'nutrition_interventions',
  {
    id: text('id').primaryKey(),
    checkupId: text('checkup_id')
      .references(() => nutritionCheckups.id, { onDelete: 'cascade' })
      .notNull(),
    decisionId: text('decision_id').references(() => nutritionDecisions.id),
    plantInstanceId: text('plant_instance_id')
      .references(() => plantInstances.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUid: text('owner_uid')
      .references(() => users.uid)
      .notNull(),
    idempotencyKey: text('idempotency_key'),
    actionTaken: text('action_taken').notNull(), // did_nothing | adjusted_conditions | fed | unknown
    performedAt: timestamp('performed_at').notNull(),
    productLabelRef: text('product_label_ref'),
    concentrateMl: doublePrecision('concentrate_ml'),
    mixedVolumeMl: doublePrecision('mixed_volume_ml'),
    appliedSolutionMl: doublePrecision('applied_solution_ml'),
    runoffMl: doublePrecision('runoff_ml'),
    otherChanges: text('other_changes').notNull().default(''),
    dataOrigin: text('data_origin').notNull().default('observed'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_nutrition_interventions_checkup').on(table.checkupId, table.performedAt),
    index('idx_nutrition_interventions_owner_idem').on(table.ownerUid, table.idempotencyKey),
  ]
);

/**
 * Longitudinal follow-up observations (including explicit unobserved/missed follow-ups).
 */
export const nutritionFollowups = pgTable(
  'nutrition_followups',
  {
    id: text('id').primaryKey(),
    checkupId: text('checkup_id')
      .references(() => nutritionCheckups.id, { onDelete: 'cascade' })
      .notNull(),
    interventionId: text('intervention_id').references(() => nutritionInterventions.id),
    plantInstanceId: text('plant_instance_id')
      .references(() => plantInstances.id, { onDelete: 'cascade' })
      .notNull(),
    experimentId: text('experiment_id').references(() => scientificExperiments.id),
    ownerUid: text('owner_uid')
      .references(() => users.uid)
      .notNull(),
    idempotencyKey: text('idempotency_key'),
    observedAt: timestamp('observed_at').notNull(),
    unobserved: boolean('unobserved').notNull().default(false),
    newGrowthChange: text('new_growth_change').notNull().default('unknown'), // improved | unchanged | declined | unknown
    tipBurnOrDecline: text('tip_burn_or_decline').notNull().default('unknown'), // none | mild | worsened | unknown
    comparablePhotoRef: text('comparable_photo_ref'),
    notes: text('notes').notNull().default(''),
    dataOrigin: text('data_origin').notNull().default('observed'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_nutrition_followups_checkup').on(table.checkupId, table.observedAt),
    index('idx_nutrition_followups_owner_idem').on(table.ownerUid, table.idempotencyKey),
  ]
);

