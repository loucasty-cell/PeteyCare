# PeteyCare Lab — Durable Engineering & Scientific Memory

## Architectural Decisions & Verified Fixes
1. **Session Draft Recovery (`src/store/taskStore.ts`)**:
   - Annotation drafts persist in `localStorage` under `petey-task-drafts-v1` with corruption backup recovery, quota-error resilience, cross-tab `storage` sync, and `sampleId` fallback lookup.
   - Drafts store explicit `HumanSpeciesChoice` and `SymptomAssessment` values without coercing model pre-annotations into human labels, and remain preserved across browser refreshes whenever a server sync fails or hits a 409 revision conflict.
2. **Strict TypeScript & Python Hygiene**:
   - Codebase adheres to `tsc --noEmit --strict --noUnusedLocals --noUnusedParameters --noImplicitReturns --noFallthroughCasesInSwitch`.
   - `ml_backend/app/main.py` validates PeteyPlant's 8 canonical symptom keys, enforces `healthy==1` mutual exclusion, and blocks cross-split `plant_instance_id`, `cluster_id`, and `household_id` leakage between `train` and `val`.
   - `AnnotationStudioPanel.tsx` defaults `hasStoneLayer` and `hasCarbonLayer` to `false` (never fabricating soil layers).
3. **Botanical Workflow Map Restoration (`Datasets → Workflow`)**:
   - Restored as a first-class lazy-loaded tab with a true split/join DAG (`Development (train/val)` + `Locked holdout (test)` → `Evaluate`), contextual inspector, matched-holdout comparison (`Not measured` / `Not comparable` when holdout hashes differ), one-shot SVG pulses, mobile waterfall fallback, and optional `frameloop="demand"` 3D depth canvas.
   - `FocusLabelingView` stays graph-free and loads zero workflow or Three.js chunks.
4. **Root-Zone Nutrition Checkup (`Care Trials → Nutrition`)**:
   - Pure deterministic policy engine (`src/engine/nutritionPolicy.ts`, `nutrition-policy-1.0.0`) with 6 actions (`HOLD_FEED`, `FIX_CONDITIONS_FIRST`, `CHECK_SALTS`, `CHECK_FEED_HISTORY`, `NEED_MORE_INFO`, `FEED_PER_LABEL`) and a branded positive gate (`validateFeedPerLabelGate`).
   - Four additive PostgreSQL tables (`nutrition_checkups`, `nutrition_decisions`, `nutrition_interventions`, `nutrition_followups`) verified in Cloud SQL, with append-only revision/replay, idempotent writes, specimen ownership isolation, and privacy-preserving export (`petey-nutrition-review-1.0`).
   - Five UMD/NCBI/WSU literature references scoped explicitly as `general_houseplant_guidance`; Golden Pothos and Snake Plant qualitative root priors reused from `botanicalScience.ts` without inventing numeric feeding rates.

## Rejected Patterns (Do Not Reintroduce)
- **Do not** recommend bottom gravel/stone layers in drained pots (raises perched water table).
- **Do not** infer nutrient deficiency or NPK doses from leaf photos alone or merge `soilNutrientModel.ts` uptake percentages into care recommendations.
- **Do not** assume a universal 30-day fertilizer interval, repotting countdown, or universal pH/EC threshold.
- **Do not** prescribe flushing water through an undrained or unknown-drainage pot.
- **Do not** mark synthetic demo rows (`dataOrigin: 'synthetic'`, `source: 'fixture-batch'`) as ready in real dataset stages or eligible as household field evidence.
- **Do not** fill missing post-feeding follow-up outcomes with "no harm", train on `nutritionPolicy.ts` answers, or allow browser clients to report ML run completion/metrics.

## Nutrition Risk Research Workbench (Added)
- **Model & Contract**: `ml_backend/app/nutrition_risk_model.py`, `docs/NUTRITION_RISK_MODEL_SPEC.md`, `src/engine/nutritionRiskContract.ts`, `src/db/nutritionRiskRepository.ts`. Exploratory Lab risk estimate for 14–42d adverse follow-up after documented feeding (`Dense(32)→ReLU→Dense(16)→ReLU→1 logit` MLP vs Logistic Regression vs Base-rate + non-probabilistic deterministic rules scorecard).
- **UI & Security**: `NutritionNetworkInspector` (`Model Runs → Network` tab) and `NutritionWorkflowBranch` (`Datasets → Workflow → Nutrition Research` branch) use accessible React + SVG (zero WebGL, reduced-motion static fallback, zero score on failed/waiting runs). Run completion reporting is restricted to trusted workers via `POST /api/ml/runs/:runId/worker-report` (`PETEY_WORKER_REPORT_TOKEN`).
