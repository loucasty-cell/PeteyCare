# PeteyCare Lab — Master Engineering Plan & Scaling Roadmap

## Capacity Trajectory (Explicitly Benchmarked Only — Never Claimed Without Evidence)
| Stage | Target Records | Species | Storage & Compute Architecture | Current Verified Status |
| :--- | :--- | :--- | :--- | :--- |
| Foundation | 10,000 | 8–25 | Cloud SQL PostgreSQL (Drizzle ORM) + React Virtualized Queue + IndexedDB offline cache | Schema deployed (13 tables, 9 indexes); live API active |
| Primary Operating | 100,000 | 50–150 | PostgreSQL + S3/GCS object storage + Python FastAPI (`ml_backend/`) + Polars/DuckDB Parquet analytics | Python/FastAPI/Parquet blueprint scaffolded in `ml_backend/` |
| Expanded Operating | 500,000 | 150–350 | Partitioned telemetry + pgvector/FAISS ANN duplicate retrieval + MLflow/DVC training pipelines | Pending object storage + GPU worker deployment |
| Stress-Test Target | 1,000,000 | 500+ | Read replicas + batched Parquet shards + multi-reviewer blind adjudication queues | Pending verified load benchmarks |

## Work Package Status
- **WP0 (Reality & Governance)**: Completed — audited codebase, verified PeteyPlant `8ec780c` contract read-only, established `AGENTS.md`, policies, and `agent_memory/`.
- **WP1 (Scientific Integrity)**: Completed — corrected perched-water-table hydrology, distinguished carbon materials, removed unmeasured numeric root-depth/AFP constants (`RT-01..RT-05`), fixed Litres vs. cm unit bug, separated visual symptom hypotheses from confirmed lab diagnoses.
- **WP2 (Transactional PostgreSQL + Auth + Research Operations Platform)**: Completed — Cloud SQL PostgreSQL (13 tables), Firebase Auth Google Sign-In, transactional REST APIs, Data Quality Center, Research Operations UI, Experiment & Telemetry logging, ML Registry, and Gold Release Gate.
- **WP3 (External Acquisition & Multi-Stage Deduplication Pipeline)**: Python `ml_backend/` contracts scaffolded; live GBIF/iNaturalist/Pl@ntNet ingestion blocked on S3 bucket provisioning and per-source rights approval.
- **WP4 (Gold Model Training — BioCLIP / DINOv2 / MobileNetV3 / Tabular GBM)**: Blocked cleanly (`blocked_no_gold_data`) until real rights-approved, human-reviewed indoor plant instances populate `train`, `val`, and `test`.
