# PeteyCare Lab: make it a workbench, not five dashboards

Scope: [PeteyCare Lab GitHub main, afe982a](https://github.com/loucasty-cell/PeteyCare/tree/afe982ae1d114c66bd9f924296b4805b028d15ea). The recommendations are Lab-only. PeteyPlant remains the downstream consumer. This is a UX audit and implementation brief, not a claim that the redesign has been shipped.

## What I saw in Playwright

I built and ran the GitHub version locally in Chromium. I walked the guest/demo flow, loaded the built-in synthetic annotation batch, opened the release gate, and checked the mobile layout. This did not use your account or real photos.

- **Desktop, 1440 × 960:** the empty task queue began around y=670 px. With the demo batch loaded, the image began around y=880 px. **Submit & next** was at y=1,582 px, roughly 620 px below the initial viewport.
- **Empty state:** the workflow called intake **Done** at **0 sources** and suggested checking Gold Release before collecting photos. Both **Upload photos** and the 500-row demo appear twice.
- **Mobile, 390 × 844:** the hub tabs, sub-tabs, and workflow graphic came before the first import actions. The page did fit the viewport width; the problem was vertical priority.
- I did not test signed-in persistence or a deployed AI Studio build. If that build has changes not on GitHub, this audit does not cover those changes.

The numbered PNGs inside the audit ZIP are current-state screenshots, not redesign mockups.

## The part to keep

Keep the current botanical palette, quiet typography, virtualized task queue, image canvas, shortcuts, and human-vs-model disagreement indicator. The application already has the beginnings of a strong annotation workbench. The update made the chrome more consistent; what's still difficult is deciding **where to go and what to do next**.

Label Studio's pattern worth borrowing is **Project → Data Manager → saved task view → focused labeling stream**, not its colors. The table is where you decide what to work on. The stream is where you do it. PeteyCare currently asks people to make those decisions in the same busy screen. [Data Manager](https://labelstud.io/guide/manage_data) · [Labeling stream](https://labelstud.io/guide/labeling/)

## What's getting in the way

| Priority | Finding | Change |
| --- | --- | --- |
| P0 | The sidebar has five hubs and 19 sub-tabs across them. A sticky breadcrumb, sub-tabs, global workflow strip, and page header repeat the hierarchy. **Detection & Labeling** opens the Lens, not the label queue. | Start on **Datasets** or resume the last dataset. Use one dataset header and one set of local tabs. Remove the global workflow strip from the editor. |
| P0 | The studio shows queue filters, the canvas, model predictions, disease, substrate, split assignment and QA together. Actions live below the inspector. | Separate the table and focus mode. Keep only the current task's fields and pin the submit bar. |
| P0 | **Submit & next** falls back to the model candidate if there is no human species choice. The disease selector displays *Healthy* for an unset value; bulk approval can also supply that default. | Make the annotator explicitly choose a label or **Unsure**. Keep **Not assessed** separate from **No visible symptoms**. Show model suggestions as suggestions. No bulk model approval for held-out evaluation data. |
| P0 | **Record audit snapshot** and **Export Gold Manifest JSONL** do different things. The second rebuilds from current browser tasks, although the page says “ready for PeteyPlant.” | Call the current output **Preview manifest**. Later, **Download verified release** must refer to one immutable release ID that passed the server and image checks. Missing rights or files should link to the exact affected rows. |
| P1 | Field work spans Experiments & Telemetry, Test Specimens, Watering Rules, and Validation Log. The 3D simulator is the default under Care Sandbox. | Give actual field work one home and put the simulator in a separate tab, visibly marked as simulated. |

Code references: [Navigation and workflow](https://github.com/loucasty-cell/PeteyCare/blob/afe982ae1d114c66bd9f924296b4805b028d15ea/src/App.tsx#L60-L275), [Submit logic](https://github.com/loucasty-cell/PeteyCare/blob/afe982ae1d114c66bd9f924296b4805b028d15ea/src/components/AnnotationStudioPanel.tsx#L205-L234), [Release export](https://github.com/loucasty-cell/PeteyCare/blob/afe982ae1d114c66bd9f924296b4805b028d15ea/src/views/ResearchPlatformView.tsx#L753-L766)

## New placement

- **Datasets** (default): Datasets list → a dataset's **Tasks / Review / Releases**. Put Data Intake here as the Import action. Put Detection Lens output here as a source/filter, and batch analytics behind **Insights**. Annotation Studio becomes a mode, not a sibling destination.
- **Care Trials:** **Follow-ups / Trials / Specimens / Simulator**. Default to follow-ups or active trials, not the simulator. Put log reading/comparison inside each trial. Data entry path: **Select specimen → Record checkup → Log watering or hold → Record follow-up → Compare with current PeteyPlant policy.**
- **Model Runs:** baseline and candidate comparison, linked dataset release, metrics, evaluation artifacts. Move tutorial material (“ML Paradigms”) out of the default path. Put hybrid model experiments here only if they represent actual runs; retain hypothetical simulation in Care Trials.
- **Reference & Settings** (secondary): species, botany, status catalog, research notes, integrations/MCP, engine information and label schema settings. Surface a link to the relevant reference entry beside a task when appropriate. Don't add n8n as a primary destination.

## Screen-by-screen layout

**Dataset / Tasks**
- One header: dataset name, a quiet progress line, and **Import photos** on empty or **Label next** on a populated queue. Keep the other action secondary.
- Below: saved views **To label · Needs review · Blocked · Approved · All**, with counts for the current dataset. A compact toolbar contains search and Filters. Use a filter drawer for model score, species, source, duplicate cluster, and split.
- Table: thumbnail, sample ID, plant, human label, status, and blocker. Show model label and provenance in optional columns. Clicking a row opens quick preview; **Label next** opens a continuous queue and remembers the current filter.
- Import as one sheet: **Photos / CSV / Lens → source & rights → match plant IDs → preview/dedupe → import**. Save incomplete submissions as drafts; don't imply they're fit for training. Keep explicitly synthetic/demo batches in a separate workspace.

**Focus mode**
- Desktop: compact top bar with back link, task ID, progress, and save state; optional 220–240 px filmstrip; image gets the remaining center; 320–360 px inspector on the right. Canvas toolbar by the image, no global hub nav. Mobile: image first, task fields below, persistent bottom actions.
- Inspector varies by task type. *Species photo*: searchable species picker (common name with botanical name), **Unsure**, and visible symptom chips only if this is a symptom task. *Root/soil photo*: show the relevant structures and units, not a disease form. *Field observation*: show actual measurements and follow-up, not bounding boxes.
- Hide prediction/confidence by default during independent review; reveal on demand. Add secondary drawers for evidence, provenance, notes and history. Rights, duplicate grouping and split strategy live with review, not on every task.
- Bottom: **Save & next**, **Flag for review**, **Skip**. Draft changes do not count as labeled or approved. Advance only after a successful save, keep the draft on error and offer retry. Retain keyboard navigation but don't intercept shortcuts while typing.

**Review / Release**
- Bucket issues by reason: **Missing rights**, **Possible duplicate**, **Model disagreement**, **Missing original photo**, **Split overlap**. Clicking a bucket filters to affected records. Show original image, chosen label, suggestion, and prior revisions side by side.
- Group train/val/test assignment by physical plant and duplicate group, never by a casual per-row selection.
- Release checklist → **Run checks** → clear blockers → **Freeze release** → **Download verified release**. Display the frozen release ID, audit time, image/plant counts, and exact blocked reasons. A training job must show the same release ID. Don't enable download/publish as “verified” until that backend contract exists.

## First implementation pass and acceptance

1. In `src/App.tsx`, make Datasets the entry point and remove global workflow chrome in focus mode. Preserve the existing routes as deep links during transition.
2. In `src/components/AnnotationStudioPanel.tsx`, split data manager and annotation mode; reuse the queue and canvas. Make explicit label selection and durable save behavior part of the same change.
3. In `src/views/ResearchPlatformView.tsx`, rehome field workflows and give release blockers row-level links. Distinguish a local preview from an independently verified release.
4. Only then revisit visual polish or connect Label Studio/n8n. Don't replace the component library or rewrite the care engine for this pass.

Test with a new user and a small consented photo batch. Suggested targets: start labeling within two clicks of opening a populated dataset, save ten labels without returning to the table, jump from a blocker directly to the affected sample, and log a field follow-up without entering the simulator. Also test keyboard-only, a small laptop, mobile layout, a failed save, and a missing model suggestion. Count time, navigation switches, unintended approvals, and unrecoverable drafts before and after.
