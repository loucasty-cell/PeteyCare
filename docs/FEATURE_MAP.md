# PeteyCare Lab — Feature Map & Architecture Entry Points

## Primary Entry Points

| Section | Default Route | Entry Component | Notes |
| --- | --- | --- | --- |
| **Datasets** *(default)* | `#datasets` | `src/components/DatasetsWorkbench.tsx` | Exposes `Tasks`, `Review`, `Workflow`, `Releases`, `Insights`, and an isolated `Demo workspace` for synthetic fixtures. URL-backed query filters (`#datasets?tab=...&bucket=...&blocker=...&task=...`). Includes a compact 1-line `Next` action + blocker count + `Open workflow` summary on `Tasks`. |
| **Workflow Map** | `#datasets?tab=workflow` | `src/components/workflow/WorkflowGraphView.tsx`, `src/components/workflow/NutritionWorkflowBranch.tsx` | Lazy-loaded n8n-inspired directed split/join graph with a strict branch switcher separating **Lens Vision Pipeline** and **Nutrition Research** (`Reviewed follow-ups → Eligibility + group splits → [Train/validation → Baseline + neural net → Calibration \| Locked test] → Evaluate (true join) → Reviewer decision`), contextual inspector, `Keep baseline` / `Not enough evidence` verdicts, keyboard navigation, and zero WebGL in Nutrition Research. Excluded from Focus mode. |
| **Focus Mode** | `#datasets?tab=focus&task=<id>` | `src/components/FocusLabelingView.tsx` | Full-viewport distraction-free labeling view (zero sidebar, zero workflow graph, zero Three.js chunk). Backed by `TaskStore` (`src/store/taskStore.ts`) in `localStorage` so drafts and failed/conflicted sync states survive browser refreshes. Pinned `Save & next` / `Flag` / `Skip` bar always visible without page scroll. |
| **Review** | `#datasets?tab=review` | `src/components/DatasetsWorkbench.tsx` | Clickable blocker buckets (`Missing rights`, `Missing original`, `Pending review`, `Possible duplicate`, `Split overlap`, `Model disagreement`), connected-component split grouping over `plant_instance_id`, `cluster_id`, and `household_id`, and explicit human `Approve for evaluation`. |
| **Releases** | `#datasets?tab=releases` | `src/components/DatasetsWorkbench.tsx` | Discriminated `ReleaseView` (`blocked` \| `preview` \| `verified`). Separates local `Preview manifest (unverified)` from server-frozen immutable releases (`POST /api/releases/freeze`, `GET /api/releases/:releaseId/download`). |
| **Care Trials** | `#care-trials` *(defaults to `#log`)* | `src/views/ValidationLogView.tsx`, `src/components/NutritionCheckupView.tsx`, `ResearchPlatformView.tsx` (`experiments`), `GardenView.tsx`, `SimulatorView.tsx` | Keeps watering follow-ups (`#log`), **Root-Zone Nutrition Checkup (`#nutrition`)**, trials/telemetry (`#experiments`), physical specimens (`#garden`), and the educational 3D simulator (`#lab`) cleanly separated from Lens photo datasets. |
| **Root-Zone Nutrition** | `#nutrition` | `src/components/NutritionCheckupView.tsx` | 45-second plain-language checkup separating Supply, Access, and Demand; fail-closed positive gate for `FEED_PER_LABEL`; separate actual-intervention & longitudinal follow-up logs; append-only policy replay (`nutrition-policy-1.0.0`); collapsible Advanced Lab drawer for optional matrix-separated pH/EC and clearly labeled `"Simulation: not a measurement"` link to Botany Soil Lab. |
| **Model Runs** | `#model-runs` *(aliases `#ml-ops`)* | `src/views/ResearchPlatformView.tsx` (`ml-ops`), `src/components/NutritionNetworkInspector.tsx`, `MlParadigmsPanel.tsx`, `ModelLabView.tsx` (`training`) | Houses the separate **Nutrition Risk Research** model card (`Awaiting reviewed outcomes` when 0 eligible real 14–42d post-feeding follow-ups exist), clickable Registered Runs, and a tabbed Run Inspector (**Overview & Artifacts** \| **Network**) rendering accessible React + SVG `INPUT → HIDDEN → OUTPUT` cards with zero WebGL and zero fabricated scores on failed/waiting runs. |
| **Reference & Settings** | `#reference` *(defaults to `#species`)* | `SpeciesView.tsx`, `BotanySoilLabView.tsx`, `StatusCatalogView.tsx`, `ResearchPlatformView.tsx` (`memory`, `data-ops`), `ModelLabView.tsx` (`rules`, `mcp`) | Taxonomy reference, 3D hydrology lab, watering rules, research memory, source rights intake, and MCP server tools. |

## Preserved Legacy Route Aliases
All previous hashes remain valid:
- `#overview` → `Datasets (Tasks)`
- `#releases` → `Datasets (Releases)`
- `#lens` → `DetectionLensView` (with link back to `Specimen Dataset`)
- `#log` / `#nutrition` / `#experiments` / `#garden` / `#lab` → `Care Trials`
- `#ml-ops` / `#models` → `Model Runs` / `Reference & Settings`
- `#species` / `#botany` / `#states` / `#memory` / `#data-ops` → `Reference & Settings`

## Authoritative Engines, Storage & Server API
- **Labeling & Release Verification**: `src/engine/labelingWorkflow.ts`, `src/engine/releaseVerification.ts`, `src/store/taskStore.ts`
- **Workflow Map Derivation**: `src/engine/workflowGraph.ts`, `src/engine/nutritionRiskContract.ts`
- **Root-Zone Nutrition Policy**: `src/engine/nutritionPolicy.ts` (`NUTRITION_POLICY_VERSION = 'nutrition-policy-1.0.0'`)
- **Nutrition Risk Research Python Trainer**: `ml_backend/app/nutrition_risk_model.py`, spec `docs/NUTRITION_RISK_MODEL_SPEC.md` (pure-stdlib deterministic `Dense(32)→ReLU→Dense(16)→ReLU→1 logit` MLP + Logistic Regression + Base-rate + Platt validation calibration + non-probabilistic deterministic rules scorecard)
- **Transactional Postgres Repositories**: `src/db/repository.ts`, `src/db/nutritionRepository.ts`, `src/db/nutritionRiskRepository.ts`, additive schema `src/db/schema.ts`
- **Server HTTP API (`server.ts`)**:
  - Tasks & Releases: `GET /api/tasks`, `POST /api/tasks/import`, `POST /api/tasks/:sampleId/intent`, `POST /api/tasks/:sampleId/approve-review`, `POST /api/releases/freeze`, `GET /api/releases`, `GET /api/releases/:releaseId`, `GET /api/releases/:releaseId/download`
  - Root-Zone Nutrition (all authenticated & specimen-scoped): `GET /api/nutrition/specimens/:plantInstanceId/cases`, `POST /api/nutrition/checkups`, `POST /api/nutrition/checkups/:checkupId/replay`, `POST /api/nutrition/interventions`, `POST /api/nutrition/followups`, `GET /api/nutrition/export`
  - Nutrition Risk Research & Trusted-Worker Reporting:
    - `GET /api/ml/nutrition-risk/summary` (PII-free aggregate readiness summary)
    - `POST /api/ml/nutrition-risk/runs` (authenticated run registration with honest status)
    - `POST /api/ml/runs/:runId/worker-report` (trusted-worker-only `Authorization: Bearer <PETEY_WORKER_REPORT_TOKEN>`, timing-safe check, requires SHA-256 artifact hashes + evaluationReportId for `evaluated` status)
- **Python runner contract validator**: `ml_backend/app/main.py` (`/v1/training/validate-job` and `/v1/nutrition-risk/evaluate`)

## Remaining Environment Requirements for Full Production Workflows
1. **`PETEY_PRIVATE_STORAGE_DIR`** is unset in default environments — configure a durable private volume/bucket mount before freezing production verified releases.
2. **`PETEY_TRAINING_WORKER_URL`** is unset — ML runs honestly report `Worker unavailable` / `Worker not configured` until an external worker is deployed.
3. **`PETEY_WORKER_REPORT_TOKEN`** is unset — `/api/ml/runs/:runId/worker-report` returns `503` until a server-side Bearer token is configured for trusted worker callbacks.

## Migration & Rollback
- **Database migration**: Purely additive (`nutrition_checkups`, `nutrition_decisions`, `nutrition_interventions`, `nutrition_followups`, plus 6 nullable/defaulted columns on `ml_experiments`: `research_domain`, `schema_version`, `label_schema_version`, `preprocessing_hash`, `model_artifact_hash`, `evaluation_report_id`). Zero destructive drops or mutations to existing tables.
- **Rollback**: Reverting application code to an earlier commit remains fully schema-compatible because all newly added tables and columns are independent/nullable/defaulted; existing rows are untouched.
