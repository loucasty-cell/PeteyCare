# PeteyCare Lab — Scientific Evidence, Data Quality & Annotation Policies

## 1. Epistemic Classification Standard
Every scientific claim or measurement in PeteyCare Lab carries an explicit `dataOrigin`:
- `measured`: Calibrated instrument reading with recorded physical units and uncertainty.
- `observed`: Direct physical human observation (e.g., unpotted root check, logged irrigation volume).
- `literature_supported`: Supported by peer-reviewed botany, soil physics, or university horticultural extension literature.
- `inferred`: Heuristic hypothesis derived from visual or indirect cues (never ground truth).
- `predicted`: ML model or MCP agent output (must remain a proposal until human adjudication).
- `synthetic`: Fixture or rule-simulation output (hard-blocked from Gold manifests and biological truth).
- `unknown`: Unmeasured value stored as `null` paired with an open Research Task (`RT-01..RT-05`).

## 2. Mandatory Scientific Guardrails
- Do not infer root health from foliage symptoms alone.
- Do not equate leaf yellowing with confirmed overwatering.
- Do not confuse native habitat rainfall with indoor container watering schedules.
- Do not confuse container volume (`L`) with height (`cm`).
- Do not equate uncalibrated capacitive probe percentages with volumetric water content (`VWC %`).
- Do not recommend bottom gravel/stone layers inside drained pots as drainage improvements.

## 3. Data Quality Classification
- **Blocking**: Synthetic contamination, invalid taxonomy, missing usage rights, invalid bounding boxes, cross-split `plant_instance_id` or `cluster_id` leakage.
- **Review-Required**: Pending AI proposals, model-vs-human species disagreement, suspected near-duplicate images awaiting human adjudication.
- **Informational**: Uncalibrated moisture probe indices pending `RT-01` substrate calibration.
