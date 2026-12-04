# PeteyCare Lab → PeteyPlant: what to build first

**Decision:** Keep every implementation change in PeteyCare Lab. PeteyPlant stays
a read-only contract and baseline for Lab work. A workflow counts only when
it produces a dataset, model artifact, or care-test result the main app can
actually use. A job ID or green dashboard is not that result.

## What works today and what doesn't

| Workstream | What exists | Missing link |
| --- | --- | --- |
| Lens data | Lab annotations, rights/metadata checks, split checks and a manifest preview. PeteyPlant has a downstream audit that opens actual photos and checks content fingerprints. | A frozen Lab export with its exact image bytes, attached to a release ID and verified against the consumer audit. A metadata-only approval is not a trainable release. |
| Lens training | The Lab FastAPI job endpoint validates a request; it does not train a model. PeteyPlant already has development training, ONNX export and a strict release loader. | A Lab-owned worker invoking the pinned consumer baseline read-only, a locked evaluation job, and a versioned artifact bundle. Do not rewrite the baseline before it runs on verified data. |
| Watering | The Lab logs experiments and telemetry; PeteyPlant's current policy makes a constrained check/wait/water decision. | A Lab trial protocol with independently measured outcomes and a comparison to that exact policy. The current consumer output does not ingest a numerical dose or a forecast. Do not market either as shipped. |

Read-only baseline: [PeteyPlant pinned commit](https://github.com/loucasty-cell/PeteyPlant/tree/bc3ef76a75b7f94cbc1bf8de9f32e2590ec62b87),
[photo audit](https://github.com/loucasty-cell/PeteyPlant/blob/bc3ef76a75b7f94cbc1bf8de9f32e2590ec62b87/backend/lens_pipeline/manifest.py),
[training](https://github.com/loucasty-cell/PeteyPlant/blob/bc3ef76a75b7f94cbc1bf8de9f32e2590ec62b87/backend/lens_pipeline/train_species.py),
[loader](https://github.com/loucasty-cell/PeteyPlant/blob/bc3ef76a75b7f94cbc1bf8de9f32e2590ec62b87/backend/services/lens_model.py),
and [care policy](https://github.com/loucasty-cell/PeteyPlant/blob/bc3ef76a75b7f94cbc1bf8de9f32e2590ec62b87/backend/services/care_policy.py).

## Workflow 1: review one Lens batch all the way through

1. **Intake in the Lab.** Store originals in private object storage; put durable IDs, provenance, license/consent, hashes, physical plant, household/source, capture session and review state in Postgres. Don’t put originals or private URLs in n8n execution logs. Quarantine duplicates before allocating splits. Start with a small batch of consented indoor photos, not a bulk public scrape.
2. **Review.** Start with the existing Lab annotation UI unless annotation throughput is the issue. If it is, use one [Label Studio project](https://labelstud.io/guide/tasks.html) for species and visible symptoms. Send opaque Lab IDs and short-lived access to the photos. Model labels remain predictions. Map each returned annotation to an immutable Lab revision plus reviewer identity and adjudication status. Use unknown for unassessed symptoms rather than calling them healthy.
3. **Orchestrate.** Use [n8n](https://docs.n8n.io/) only once there is a repeated handoff to automate. Two small workflows are enough: an import job when an intake batch clears rights review, and an import-back/reconciliation job after a [Label Studio annotation event](https://labelstud.io/guide/webhook_reference). Deduplicate events by project/task/annotation/revision; fetch the authoritative revision; retry transient failures; quarantine rejected payloads with reasons. Upsert tasks by durable ID, never replace the full dataset. Lab endpoints validate and persist; n8n never writes evidence or approvals straight into Postgres.
4. **Freeze and prove compatibility.** Add a Lab release worker to freeze versioned `development.jsonl` (train/val only), a locked evaluation package, the exact referenced image bytes, taxonomy/rights metadata and content digests. Split connected plant/duplicate groups together, reserve independent sources for holdout, and verify the whole package with PeteyPlant’s photo audit. That audit compares near-duplicate fingerprints pairwise across splits; measure it on the pilot before betting 100k imports on it. Stage candidate retrieval in the Lab, confirm exact matching, and keep verifier parity before any larger rollout.
5. **Train and evaluate in Lab.** The worker invokes pinned consumer training code on the development package without editing PeteyPlant. Evaluate on locked test only after choosing parameters on validation. Record accepted precision **and** coverage, unknown false acceptance, calibration, per-species support, group-level confidence bounds and CPU/ONNX checks. A successful worker produces a loader-compatible manifest, ONNX artifact, holdout evidence and hashes, with a prior candidate retained for rollback. Current PeteyPlant loader requirements include ≥98% accepted precision, ≥80% known coverage, <5% unknown false acceptance and additional support/calibration checks. These are gates, not claims.
6. **Acceptance for slice one.** A replayed review event creates no extra revision. Missing bytes and cross-split duplicates fail closed. A valid pilot package opens in the consumer audit with no Lab-side manual edits. Until a legitimate holdout and benchmark exist, mark the model as `not evaluated`, not ready.

## Workflow 2: test whether watering decisions help

Do not mix the Lens dataset with watering ground truth. A correctly identified
species, a heuristic label, and a successful watering outcome are different facts.

- **Capture real checkups:** Start with a small consented pilot with common indoor species and independent plants across households. Sample varied pots, substrates, and drainage. Record the four exact app observations (soil, inspection depth, drainage, standing water), timestamps, substrate and pot metadata, whether/how much people actually watered, before/after pot mass, drained volume when feasible, and follow-up observations. Keep raw moisture probe readings separate from calibrated measurements. Collect missed/unknown outcomes as unknown. Do not have pilot users follow unverified recommendations.
- **Replay the baseline and proposal in shadow:** Pass only decision-time observations into the current PeteyPlant policy; keep follow-up evidence separate and use it for adjudication. Compare against a reviewer protocol written before looking at predictions. Group analysis by plant and household, not individual photos or checkups. Report counts, uncertainty and exclusions.
- **Score safety first:** Measure false “water now” on wet/standing-water cases, missed legitimate watering, unnecessary follow-up questions, and how often evidence is insufficient. Compare to the current policy on the same cases and publish disagreement examples. Evaluate dose in mL only in measured trials and only as a Lab finding until there is a reviewed downstream contract. Synthetic scenarios are for software regressions, not biological evidence.
- **First tangible output:** a versioned care-case pack and baseline-vs-candidate report. A proposed policy change must name the exact behavior it improves and must not worsen the wet/standing-water guardrails. If the gain is unproven, ship the tests and data, not the change.

Run the included synthetic baseline suite without altering PeteyPlant:

```sh
python -B tools/replay_peteyplant_care.py --peteyplant-root /path/to/pinned/PeteyPlant
```

Requires Python with Pydantic 2 and the trusted baseline checkout above. The
command fails on policy mismatches and prints a machine-readable audit report.

## Build order

1. Preserve complete, authenticated Lab writes and stop acknowledging batches before persistence. Establish a frozen image-backed export with a read-only consumer contract test.
2. Run **one** manual Lens batch and **one** watering replay, then add Label Studio or n8n only to reduce a verified manual bottleneck.
3. Start the real consented watering pilot and a rights-cleared Lens dataset. Keep pilots and scorecards separate.
4. Train only after real data and gates exist. No direct push to PeteyPlant production from n8n.
