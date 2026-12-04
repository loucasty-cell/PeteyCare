# PeteyCare Lab — 8–12 Week Root-Zone Nutrition Operational Pilot Protocol (Template)

> **Status**: Lab operational template only. Do **not** enroll household participants or deploy to PeteyPlant until institutional/internal consent review and baseline checkup QA are signed off.

## 1. Objective & Scientific Scope
Evaluate whether the **45-second Root-Zone Nutrition Checkup** (`nutrition-policy-1.0.0`) safely prevents unnecessary fertilizing and routes caregivers to lower-cost drainage, moisture, light, and salt checks compared with ordinary household care, without causing root or foliar harm.

- **Pilot species (Phase 1)**:
  - Golden Pothos (`golden-pothos`, *Epipremnum aureum*)
  - Snake Plant (`snake-plant`, *Dracaena trifasciata*)
- **Explicit non-goals**:
  - No photo-to-NPK dose prediction.
  - No custom milliliter fertilizer recipes, micronutrient stacks, or kitchen-remedy recommendations.
  - No destructive root unpotting outside normal scheduled repotting.

## 2. Enrollment, Consent & Privacy
- **Consented specimens only**: Record explicit caregiver consent before logging household specimens into `plant_instances` and `nutrition_checkups`.
- **Group isolation**: Exported review cases (`GET /api/nutrition/export`, `petey-nutrition-review-1.0`) replace raw specimen IDs and owner UIDs with opaque deterministic tokens (`specimenGroupId`, `householdGroupId`) and omit emails, raw notes, and private photo URLs.
- **Synthetic firewall**: Demo fixtures (`dataOrigin: 'synthetic'`) are hard-flagged `eligibleAsFieldEvidence: false` and excluded from pilot scoring.

## 3. Study Design (8–12 Weeks)
- **Comparison arm**: Ordinary household care (caregiver follows their usual routine while logging comparable photos, actual interventions, and follow-ups on the same schedule).
- **Checkup arm**: Caregiver completes the 45-second checkup before any planned feeding or whenever foliar symptoms prompt a feeding question, then logs **what was actually done** (`did_nothing`, `adjusted_conditions`, `fed`, `unknown`) separately from the policy recommendation.
- **Cadence**:
  - Week 0 (Baseline): Confirm species, pot drainage, container volume (`L`), light level, recent feed/starter-mix history, and baseline comparable photo.
  - Weeks 2, 4, 6, 8 (and optional Weeks 10, 12): Record longitudinal follow-up in `nutrition_followups` (growth change, tip burn/decline, comparable photo ref).
  - **Missed follow-ups**: Never drop missing observations silently — log an explicit `unobserved: true` follow-up entry with date so attrition is transparent.

## 4. Comparable Photo & Root Observation Rules
- **Comparable photos**: Capture from a consistent distance, angle, and daytime indoor lighting against the same background whenever feasible; reference the task/sample ID via `comparablePhotoRef` without embedding private URLs in exports.
- **Non-destructive root notes**: Never ask caregivers to unpot a healthy plant merely to inspect roots. Record `rootHistory` only from normal repotting events or clear non-invasive indicators (e.g., sour anaerobic odor or roots emerging from drainage holes).
- **Optional Lab pH/EC**: When Lab researchers log pH/EC, explicitly record `matrix` (`inflow`, `runoff`, or `substrate_extract`), calibration status, and timestamp. Never compare incompatible matrices silently or apply uncalibrated readings.

## 5. Independent Blinded Review & Safety-Weighted Scorecard (Future Calibration)
- **Blinded reviewer**: An independent botanical reviewer who cannot see the arm assignment or policy output scores paired baseline vs Week 8/12 comparable photos for:
  1. **New growth progression** (`improved` / `unchanged` / `declined` / `unratable`)
  2. **Harm signals** (new leaf-tip burn, margin necrosis, wilting, lower-leaf chlorosis, root/stem-base decline)
- **Safety-weighted evaluation rubric (for post-pilot analysis — not active in v1.0 policy)**:
  - Primary safety metric: **Zero increase in preventable salt burn or wet-root decline** relative to ordinary care, especially when drainage is absent/unknown or mix is staying wet.
  - Secondary utility metric: **Reduction in unnecessary feeding events** during low growth, wet conditions, or active starter-mix windows.
  - Policy revision gate: Any proposed `nutrition-policy-1.1.0` change must be replayed deterministically against all saved Phase 1 checkups via `POST /api/nutrition/checkups/:checkupId/replay` (append-only, preserving v1.0 decisions) and reviewed for safety regressions before adoption.
