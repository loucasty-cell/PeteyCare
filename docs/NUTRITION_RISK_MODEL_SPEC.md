# PeteyCare Lab — Nutrition Risk Research Model Specification

> **Research Scope**: Exploratory Lab risk estimation only. Does **not** establish causality, tell a caregiver whether to feed, diagnose a nutrient deficiency, or recommend an NPK ratio or dose. The deterministic Root-Zone Nutrition policy (`src/engine/nutritionPolicy.ts`, `nutrition-policy-1.0.0`) remains authoritative for all care guidance. Completely separate from Lens vision species/symptom datasets and metrics.

## 1. Prediction Target
- **Task ID**: `nutrition_risk_adverse_followup`
- **Label Schema Version**: `nutrition-risk-adverse-followup-1.0.0`
- **Feature Schema Version**: `nutrition-risk-features-1.0.0`
- **Target (`y ∈ {0, 1}`)**: Reviewer-defined adverse follow-up after a documented feeding intervention:
  - `1` (**Adverse follow-up**): Independent reviewer confirms new or worsened leaf-tip burn, margin necrosis, wilting/decline, or root/stem deterioration within the observation window following a documented `actionTaken === 'fed'` intervention.
  - `0` (**No reviewer-defined adverse follow-up**): Independent reviewer confirms adequate follow-up documentation within the observation window with no new or worsened adverse foliar/root signs.

## 2. Observation Window
- **Minimum window**: `14` days after `intervention.performedAt` (`observedAt - performedAt >= 14 days`).
- **Maximum window**: `42` days after `intervention.performedAt` (`observedAt - performedAt <= 42 days`).
- Follow-ups earlier than 14 days or later than 42 days are **excluded** from labeled supervision (treated as out-of-window / unknown).

## 3. Inclusion Criteria (All Required for Research Releases)
1. **Documented feeding intervention**: `actionTaken === 'fed'` with pre-outcome declared product category (`liquid_indoor` or `slow_release`).
2. **Valid provenance**: `dataOrigin` in `{'observed', 'measured'}`. Synthetic fixtures (`dataOrigin === 'synthetic'`, `plumbing_only: true`) are hard-blocked from research releases.
3. **Confirmed indoor specimen**: Indoor household or Lab container specimen with `speciesConfirmed === true` in supported pilot population (`golden-pothos`, `snake-plant`) or explicit `other_confirmed` stratum.
4. **Decision-time feature snapshot**: Captured on or before `intervention.performedAt`, with zero follow-up or post-feed values.
5. **Independent reviewer outcome**: Blinded reviewer rating on paired baseline + follow-up documentation (`reviewerVerdict ∈ {'adverse', 'no_adverse'}`).
6. **Compatible measurement units & methods**: `pot_volume_l` strictly in Litres (`L`); optional EC delta computed ONLY from calibrated, fresh (`<= 14d`) paired `inflow` and `runoff` measurements in `mS/cm`. Cross-matrix pairs (e.g., `inflow` vs `substrate_extract`) or uncalibrated probes are rejected.

## 4. Unknown Outcomes & Prohibited Label Sources
- **What counts as `unknown` (excluded from labels)**:
  - `unobserved === true` (missed follow-up)
  - Missing reviewer verdict (`reviewerVerdict === null` or `'unratable'`)
  - `tipBurnOrDecline === 'unknown'` without reviewer confirmation
  - Follow-up outside the 14–42 day observation window
- **Strict prohibitions**:
  - NEVER fill missing or unobserved outcomes with `"no harm"` (`0`).
  - NEVER use `soilNutrientModel.ts` simulated uptake percentages as training labels, features, or confidence scores.
  - NEVER train on `nutritionPolicy.ts` deterministic decisions as pseudo-labels.

## 5. Evaluation, Grouped Splits & Model Selection Policy
- **Grouped Splits**: Connected components over `(household_id, plant_instance_id)`. Zero cross-split overlap between `train`, `val`, and locked `test`.
- **Preprocessing**: Fitted strictly on `train` rows only. Feature order, categorical vocabularies, scaling parameters, random seed, and SHA-256 digests are persisted inside the model artifact.
- **Baselines**:
  1. Training base-rate prevalence reference (`BaseRateModel`)
  2. L2-regularized Logistic Regression over identical permitted features (`LogisticRegressionModel`)
  3. Starter Tabular MLP (`Dense(32) → ReLU → Dense(16) → ReLU → 1 logit`, calibrated via Platt scaling on `val` logits). Widths `32/16` are starter hyperparameters, not proven optima.
- **Separate Rules Scorecard**: Deterministic `nutritionPolicy.ts` review flags are tallied separately against adverse counts (non-probabilistic).
- **Minimum Support & Abstention**:
  - Missing required inputs, incompatible measurement methods, or unsupported populations abstain with `Insufficient evidence` or `Out of supported scope` (probability `null`).
  - Fewer than `6` independent outcome groups or fewer than `2` adverse groups on locked holdout yields **`Not enough evidence`** — no percentage improvement claims permitted.
  - If the MLP does not demonstrably improve held-out safety/calibration over Logistic Regression, surface **`Keep baseline`**.
