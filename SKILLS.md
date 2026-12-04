# PeteyCare Lab — Engineering & Domain Skills Guide

Reusable implementation patterns and verification checklists for work inside `loucasty-cell/PeteyCare`.

## 1. Pure Engine + Native Node ESM Pattern
- Keep domain decision modules (`src/engine/labelingWorkflow.ts`, `src/engine/releaseVerification.ts`, `src/engine/workflowGraph.ts`, `src/engine/nutritionPolicy.ts`) **100% free of React, DOM, DB, network, `Date.now()`, and `Math.random()`**.
- Use explicit `.ts` extensions on relative imports and `import type` for type-only imports in any file imported by `server.ts`, `src/db/*`, or `node --test` suites.
- Pass explicit timestamps (`evaluatedAtIso`) into deterministic evaluators so replay across policy versions is bit-for-bit reproducible.

## 2. Neon Botanical Workflow UI (Performance Edition)
- Keep the workflow graph on `Datasets → Workflow` inside a lazy-loaded chunk; Focus labeling mode must never import workflow graph or Three.js modules.
- Use opaque dark instrument cards (`#111C17`) inside the `#0B1410` graph panel only; keep the rest of the Lab in its light paper theme (`#F4F3EE`).
- Never communicate status by hue alone — always pair color with distinct icons and explicit status text.
- Use one-shot SVG `stroke-dashoffset` transition pulses (`prefers-reduced-motion` aware); avoid permanent CSS `blur()`/`drop-shadow()` over animated layers.
- If a 3D depth layer is enabled, use ONE `frameloop="demand"` canvas with `dpr={[1, 1.5]}`, batched `ResizeObserver` anchor sync, `webglcontextlost` recovery to Static SVG, and explicit geometry/material disposal.

## 3. Root-Zone Nutrition Safety & Fail-Closed Design
- Separate **Supply** (last feed, active starter/slow-release, verified product label), **Access** (drainage, moisture trend, root history, salt crust/tip burn, light, units), and **Demand** (confirmed species, growth stage, foliar signs).
- Enforce `FEED_PER_LABEL` through a typed branded proof validator (`validateFeedPerLabelGate`) so missing or unknown fields structurally fail closed.
- Separate **Checkup snapshot**, **Versioned decision (append-only)**, **Actual caregiver intervention**, and **Longitudinal follow-up (with explicit `unobserved` logging)** into distinct tables and forms.
- Keep educational simulations (`soilNutrientModel.ts`, `BotanySoilLabView.tsx`) strictly labeled `"Simulation: not a measurement"` and never feed simulation outputs into recommendations or DB evidence.

## 4. Transactional Cloud SQL & Auth Hardening
- Make Postgres migrations strictly additive (`src/db/schema.ts`), apply via Drizzle push, and verify live columns against `information_schema.columns`.
- Enforce `requireAuth` + specimen ownership/reviewer checks on every private Lab route.
- Support `Idempotency-Key` deduplication on POST create endpoints so network retries never create duplicate records.
- Validate all dates (`performedAt >= checkup.observedAt`, `followup.observedAt >= checkup.observedAt`) and physical unit ranges (`potVolumeL`, `rootDepthCm`, `concentrateMl`, `mixedVolumeMl`, `appliedSolutionMl`, `runoffMl`) server-side.
