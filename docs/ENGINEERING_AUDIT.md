# PeteyCare — Phase 0 Engineering Reality Audit & 4-Week Roadmap

## 1. Inspected Repository Baselines
- **PeteyCare (`https://github.com/loucasty-cell/PeteyCare`)**
  - Verified remote `refs/heads/main`: `fb6f2e22d1147cf5fcc474e186d294ab023d8ad1` (`fb6f2e2`)
  - Local workspace note: AI Studio container carries evolved PeteyCare source without `.git` metadata.
- **PeteyPlant (`https://github.com/loucasty-cell/PeteyPlant`)**
  - Verified remote `refs/heads/main`: `8ec780c1d7f2e51355b79b8fba6596d1a52f6f52` (`8ec780c`)
  - Inspected directly in read-only checkout (`/tmp/peteyplant-ref`): `AGENTS.md`, `backend/lens_pipeline/manifest.py`, `backend/lens_pipeline/symptoms.py`, `backend/services/lens_taxonomy.py`, `backend/services/care_policy.py`, `backend/data/soil_substrates.py`, `backend/tests/test_soil_substrates.py`, `docs/connect/ENGINEERING_INTEGRITY.md`.

## 2. Feature Reality Classification Matrix

| Capability / Module | Status | Observed Evidence & Gaps |
| --- | --- | --- |
| Deterministic 31-rule Care Simulator (`careEngine.ts`) | **implemented (heuristic)** | Deterministic rule precedence works; dry thresholds (`12%–34%`) and water-volume formulas are unverified legacy heuristics, not measured VWC curves. |
| Engine Service Adapter (`serviceAdapter.ts`) | **implemented** | Correctly blocks silent fallback when `live-petey-service` is selected; no live PeteyPlant HTTP server is wired in preview. |
| Detection Lens & Bulk Confirmation (`DetectionLensView.tsx`) | **implemented** | Supports manual/model detection logging, atomic batch confirm/correct/unresolved, and frozen trial preservation. |
| Label Studio-style Canvas & Virtual Queue (`AnnotationStudioPanel.tsx`, `VirtualTaskList.tsx`) | **partial** | Smooth 5,000-row virtualization, ROI bounding boxes, active-learning sort, and exports work in browser IndexedDB. Missing multi-annotator blind review, adjudication workflow, and durable relational/object storage backend. |
| Substrate & Root Science (`botanicalScience.ts`, `BotanySoilLabView.tsx`) | **remediated in WP1** | Previously rewarded bottom gravel/stone layers (contradicting perched-water-table hydrology), conflated charcoal/activated carbon/biochar, and displayed invented root-depth % and AFP % ranges. Corrected in WP1 with explicit provenance & hydrology physics. |
| Disease Triage (`botanicalScience.ts`) | **simulated / heuristic** | Keyword + moisture heuristic scorer; must be presented strictly as visual differential hypotheses (`confirmedDiagnosis: false`), never confirmed pathogen diagnoses. |
| Hybrid Multimodal Testing (`HybridTestingPanel.tsx`, `datasetDb.ts`) | **remediated in WP1 (simulated)** | Reproduced critical unit bug: passed `potSize` as `'12' / '16' / '24'` (cm) into `CareInput.pot` (Litres!), and parsed Litres back as `potHeightCm`. Fixed in WP1 with explicit `potVolumeL` and `potHeightCm`. Outputs remain heuristic distillation tests, not biological ground truth. |
| Dataset Persistence (`datasetDb.ts`, `server.ts`) | **partial** | Browser IndexedDB + ephemeral in-memory Express mirror (`labStore`). Durable relational SQL + object storage + backups remain **missing** (scheduled for WP2). |
| PeteyPlant Manifest Integration (`manifest.py` contract) | **implemented in WP1 (gate)** | Export + readiness gate aligned to PeteyPlant `8ec780c` (`manifest.py` + `lens_taxonomy.py` + 8-class ternary `SYMPTOMS`). Current preview dataset is **BLOCKED** from release because no rights-reviewed human-annotated indoor photo corpus exists yet. |
| MCP Agent Server (`mcpServerCore.ts`, `server.ts`) | **remediated in WP1** | Previously permitted agents to mark tasks `status: 'labeled'` and `approvePredictions: true`. Hardened in WP1 to proposal-only (`HUMAN_APPROVAL_REQUIRED` gate) + optimistic concurrency (`expectedRevision`). |
| Real Pretrained Model Benchmarking (BioCLIP, ONNX) & Longitudinal Water-Demand Forecasting | **missing** | No Python/PyTorch GPU training runner or real indoor longitudinal dataset in AI Studio Node preview; must reuse PeteyPlant `backend/lens_pipeline/` once real audited data exist. |

## 3. Dependency-Ordered Four-Week Roadmap

### Week 1 — Phase 0 & Phase 1: Reality Audit, Scientific Integrity & MCP Governance (Completed This Turn)
- **Scope**: Audit both repos; correct container hydrology (perched water table) & carbon material taxonomy; strip unsupported numeric root/AFP constants from approved guidance; fix `L` vs `cm` unit bugs; separate `measured | observed | literature_supported | inferred | predicted | synthetic | unknown`; enforce MCP proposal-only governance; implement PeteyPlant `manifest.py` contract & blocking release gate; author `AGENTS.md`, `ENGINEERING_AUDIT.md`, and `SCIENTIFIC_EVIDENCE_REGISTRY.md`.
- **Verification**: `npm run lint`, `npm run build`, automated unit + hydrology + unit-integrity + MCP governance rejection + PeteyPlant manifest blocking tests.
- **Release Gate**: **BLOCKED** for production dataset release until real rights-reviewed indoor photos exist.

### Week 2 — Phase 2: Durable Annotation Platform & Blind Adjudication
- **Dependencies**: Week 1 epistemic schema & governance contracts; user approval for provisioning relational PostgreSQL (Cloud SQL) and object storage.
- **Scope**: Migrate ephemeral `labStore` / browser-only IndexedDB to transactional relational tables (`specimens`, `observations`, `annotations`, `reviews`, `adjudications`, `manifest_releases`) with optimistic concurrency, blind double-annotation, adjudication queue, perceptual dHash near-duplicate checks, and backup/restore tooling.
- **Acceptance Criteria**: Zero data loss across server restarts; deterministic dHash collision detection matching PeteyPlant `manifest.py`; blind inter-annotator agreement (Cohen's kappa) computed on real batches.

### Week 3 — Phase 3: Standardized Botanical & Hydrological Experimentation
- **Dependencies**: Week 2 relational storage & specimen instance tracking (`plant_instance_id`).
- **Scope**: Implement protocol templates for gravimetric water-balance trials, sensor calibration curves (raw sensor index -> calibrated VWC by substrate class), container capacity & air-filled porosity measurement (gravimetric drain method), and longitudinal watering response logs. Audit and document licensing for external datasets (TRY, GRooT, RhizoVision Explorer, Kew POWO, GBIF, Pl@ntNet) before any ingestion.
- **Acceptance Criteria**: First real calibrated gravimetric moisture curves and longitudinal dry-down series recorded with instrument uncertainty; zero fabricated measurements.

### Week 4 — Phase 4 & Phase 6: ML Benchmarking, Shadow Testing & Controlled PeteyPlant Integration
- **Dependencies**: Rights-reviewed indoor corpus passing PeteyPlant `manifest.py` audit with zero leakage and sufficient per-species physical-plant support.
- **Scope**: Reuse PeteyPlant `backend/lens_pipeline/` (`manifest.py`, `probe.py`, `symptoms.py`, `train_species.py`, `evaluation.py`) to benchmark BioCLIP frozen probes vs lightweight production baselines; enforce temperature calibration & abstention thresholds; validate deterministic watering policy safeguards (`care_policy.py`); execute shadow evaluation and rollback drills.
- **Acceptance Criteria**: Independently verified improvement on held-out indoor physical plants (`test` split) without regressing deterministic `HOLD_WATER` / `INSUFFICIENT_EVIDENCE` safety invariants.
