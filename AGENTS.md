# PeteyCare Lab — Independent Botanical Data Engineering & ML Platform Governance

## Scope & Independence
PeteyCare Lab (`https://github.com/loucasty-cell/PeteyCare`) is an **independent, research-grade botanical data engineering, human annotation, scientific experimentation, and machine learning platform**.

**PeteyPlant** (`https://github.com/loucasty-cell/PeteyPlant`) is strictly a **downstream consumer** of approved datasets, audited image manifests, trained model artifacts, and validated botanical knowledge. Do not modify PeteyPlant from PeteyCare workflows; inspect its contracts read-only solely to preserve export compatibility (`manifest.py` / `petey-lens-1`).

## Non-Negotiable Scientific & Engineering Invariants
1. **Epistemic Provenance Separation**: Every measurement, annotation, claim, and model output must explicitly declare one of:
   `measured` | `observed` | `literature_supported` | `inferred` | `predicted` | `synthetic` | `unknown`.
   Unknown values remain `null` — never replaced with invented estimates.
2. **Physical Unit Integrity**:
   - Container volume is strictly in **Litres (`L`)** (`potVolumeL`, `CareInput.pot`).
   - Container height is strictly in **centimetres (`cm`)** (`potHeightCm`).
   - Raw moisture probe output (`rawMoistureIndexPct`) is never presented as calibrated volumetric water content (`volumetricWaterContentPct`).
   - Visible foliar symptoms are inferred differential hypotheses (`confirmedDiagnosis: false`), never confirmed lab diagnoses.
3. **Corrected Container Soil Hydrology & Carbon Materials**:
   - Never recommend bottom gravel/stone/LECA layers inside drained pots as drainage improvements — coarse bottom layers create a textural discontinuity that raises the perched water table into the root zone (WSU Extension / Spomer).
   - Explicitly separate `none`, `horticultural_charcoal`, `activated_carbon`, and uniformly blended pre-charged `biochar_amended`. Explicitly forbid BBQ charcoal briquettes.
4. **Bronze / Silver / Gold Data Separation & Zero Leakage**:
   - Synthetic fixtures (`source: 'fixture-batch'`, `dataOrigin: 'synthetic'`) are hard-blocked from Gold dataset releases and biological ground truth.
   - Splits are strictly grouped by `plant_instance_id` and `cluster_id`. Zero cross-split overlap permitted.
5. **Proposal-Only MCP Governance**:
   - MCP endpoint: `POST /api/mcp` (`16` tools, `8` resources, `3` prompts).
   - Agents may query registries, run hydrology/quality/manifest audits, and create **proposals** (`proposalStatus: 'pending_human_approval'`, `status: 'review'`).
   - Agents are **hard-blocked** (`HUMAN_APPROVAL_REQUIRED`) from setting `status: 'labeled'`, `humanReviewed: true`, or `approvePredictions: true`.
   - Optimistic concurrency (`expectedRevision`) is enforced on record updates.
6. **No Silent Fallback**:
   - `serviceAdapter.ts` preserves explicit unavailability errors in `live-petey-service` mode.
7. **Session Draft Integrity (`TaskStore`)**:
   - Unsynced annotation edits, failed sync errors, and revision conflicts persist in `localStorage` (`src/store/taskStore.ts`) across browser refreshes and are cleared ONLY after a confirmed durable server save or explicit user discard. Never coerce model guesses into human species choices.
8. **Neon Botanical Workflow Map (Performance Edition)**:
   - The directed split/join workflow graph lives exclusively in `Datasets → Workflow` (lazy-loaded) with a 1-line summary on `Tasks` and ZERO graph/3D code in Focus labeling mode.
   - `Evaluate` is a true join of `Development (train/val)` and `Locked holdout (test)`. Never compare metrics across different holdout manifest hashes (`Not comparable`) or fabricate metrics (`Not measured`).
   - Optional WebGL depth uses a single `frameloop="demand"` canvas (`dpr={[1, 1.5]}`), disabled on mobile, `prefers-reduced-motion`, or WebGL loss.
   - Care Trials remain field evidence for care policy; never imply watering/nutrition trials directly improve Lens vision accuracy.
9. **Root-Zone Nutrition Checkup Governance (`Care Trials → Nutrition`)**:
   - Policy engine (`src/engine/nutritionPolicy.ts`) is pure, deterministic, framework-independent, and separates Supply, Access, and Demand.
   - Never estimate NPK targets, custom mL doses, micronutrient mixes, or kitchen remedies from a photo. Never merge `soilNutrientModel.ts` simulation percentages into nutrition decisions.
   - `FEED_PER_LABEL` requires passing `validateFeedPerLabelGate` (all positive checks proven); missing or unknown inputs fail closed. Never prescribe flushing into an undrained or unknown-drainage pot.
   - Optional Lab pH/EC measurements must keep `inflow`, `runoff`, and `substrate_extract` separate and never apply invented universal thresholds.
   - Checkups and policy replays are append-only in PostgreSQL; all nutrition API routes enforce authentication and specimen ownership/reviewer scope.

## Durable Research Memory
All recurring failures, rejected scientific claims, open research questions, and ADRs live in:
- `SKILLS.md`, `MEMORY.md`, `docs/FEATURE_MAP.md`, `docs/NUTRITION_PILOT_PROTOCOL.md`
- `PLANS.md`, `DATA_CONTRACTS.md`, `ANNOTATION_HANDBOOK.md`, `SCIENTIFIC_EVIDENCE_POLICY.md`, `DATA_QUALITY_POLICY.md`, `DATASET_RELEASE_POLICY.md`
- `agent_memory/*.jsonl`, `agent_memory/decisions/`, `agent_memory/handoffs/`
- PostgreSQL table `agent_memory_entries`

