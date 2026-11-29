# PeteyCare Lab — Data Contracts (Bronze / Silver / Gold)

## 1. Medallion Architecture
- **Bronze (`research_sources`, `media_assets`)**: Immutable original photographs, SHA-256 file hashes, decoded pixel hashes, perceptual hashes, source URLs, creator attribution, and license strings. Never overwritten during cleaning.
- **Silver (`plant_instances`, `annotation_tasks`, `annotation_revisions`, `scientific_experiments`, `telemetry_measurements`, `data_quality_findings`)**: Normalized taxonomy (`petey-lens-1` + Kew POWO accepted names), explicit physical units (`L`, `cm`, `g`, `mL`, `°C`, `%RH`, `kPa`), duplicate clusters, blind review states, and optimistic-concurrency revision trails.
- **Gold (`dataset_releases`, `ml_experiments`)**: Immutable, human-approved, leakage-audited dataset manifests exported via downstream contracts.

## 2. Downstream PeteyPlant Export Contract (`petey-lens-1`)
Every Gold JSONL row exported for PeteyPlant (`manifest.py`) must provide:
- Non-empty strings: `id`, `path`, `source_url`, `creator`, `license`, `rights_review` (`"approved"`), `source_id`, `plant_instance_id`, `cluster_id`, `split` (`"train" | "val" | "test"`), `species_id` (canonical scientific name or `"__unknown__"`), `domain`.
- Booleans: `original: true`; `human_reviewed: true` required on all `val` and `test` rows (`domain: "indoor"` required on `val` and `test`).
- Exact 8 ternary symptom keys (`-1 | 0 | 1`): `healthy`, `chlorosis_yellowing`, `necrosis_brown_tips_edges`, `spots_lesions_rot`, `wilting_turgor_loss`, `pest_damage_signs`, `etiolation_light_stress`, `mechanical_or_senescence` with zero `healthy == 1` conflicts.
- Zero `plant_instance_id` or `cluster_id` overlap across splits.
- Zero `dataOrigin === 'synthetic'` or `source === 'fixture-batch'` records.
