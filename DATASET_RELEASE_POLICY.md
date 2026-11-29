# PeteyCare Lab — Dataset Release Policy & Annotation Handbook

## 1. Mandatory Release Gate
No dataset release or downstream PeteyPlant export is permitted if ANY of the following hold:
1. Synthetic fixture records (`dataOrigin: 'synthetic'` or `source: 'fixture-batch'`) are included.
2. Any eligible row lacks `rights_review === 'approved'`, `original === true`, `source_url`, `creator`, or `license`.
3. Any `val` or `test` row lacks `human_reviewed === true` or `domain === 'indoor'`.
4. Any `plant_instance_id` or `cluster_id` spans more than one split (`train`, `val`, `test`).
5. Any required split (`train`, `val`, `test`) has zero eligible rows.
6. Any pending MCP agent proposal (`proposalStatus === 'pending_human_approval'`) has not been adjudicated by a human reviewer.

## 2. Human Annotation & Adjudication Rules
- Agents may create proposals (`status: 'review'`) only; human sign-off is required for `status: 'labeled'` and `humanReviewed: true`.
- Every task mutation increments `revisionCount` and appends an immutable snapshot to `annotation_revisions`.
- Visually similar photographs of the same physical plant are preserved under one `plant_instance_id` (never auto-deleted as duplicates) and kept inside a single split to prevent data leakage.
- No production model release may occur solely because a dashboard displays a high accuracy figure; leakage-free locked test evaluation, calibration, and model card sign-off are mandatory.
