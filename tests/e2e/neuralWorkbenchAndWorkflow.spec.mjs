/**
 * Playwright E2E spec for PeteyCare Lab Neural Network Workbench + Nutrition Research Workflow Upgrade.
 *
 * Run with:
 *   npx playwright test tests/e2e/neuralWorkbenchAndWorkflow.spec.mjs
 */

import { test, expect } from '@playwright/test';

const BASE_URL = process.env.PETEY_BASE_URL || 'http://127.0.0.1:3000';

test.describe('PeteyCare Lab — Neural Network Workbench & Nutrition Research Workflow', () => {
  test('Workflow Nutrition Research branch: select blocked node, keyboard navigate, and open next action', async ({
    page,
  }) => {
    await page.goto(`${BASE_URL}/#datasets?tab=workflow&branch=nutrition`, { waitUntil: 'networkidle' });

    const branchBtn = page.getByTestId('workflow-branch-nutrition');
    await expect(branchBtn).toBeVisible();
    await branchBtn.click();

    await expect(page.getByTestId('nutrition-workflow-branch')).toBeVisible();

    const firstNode = page.getByTestId('nutrition-wf-node-reviewed-followups');
    await expect(firstNode).toBeVisible();
    await firstNode.focus();

    // Keyboard navigation moves focus & selection across split/join DAG nodes
    await page.keyboard.press('ArrowRight');
    const secondNode = page.getByTestId('nutrition-wf-node-eligibility-splits');
    await expect(secondNode).toHaveAttribute('aria-selected', 'true');

    // Return to blocked first node and inspect blocker + next action
    await page.keyboard.press('Home');
    await expect(page.getByTestId('nutrition-wf-inspector')).toBeVisible();
    await expect(page.getByTestId('nutrition-wf-blocker')).toBeVisible();

    await page.getByTestId('nutrition-workflow-next-action').click();
    await expect(page).toHaveURL(/#nutrition|#datasets/);
  });

  test('Model Runs → Network tab displays INPUT / HIDDEN / OUTPUT cards and hides score on failed run', async ({
    page,
  }) => {
    // Intercept overview with a failed Nutrition Risk run so test deterministically verifies no-score behavior
    await page.route('**/api/platform/overview', async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      data.mlRuns = [
        {
          id: 'e2e-failed-nr-run',
          runName: 'e2e-nutrition-risk-failed',
          researchDomain: 'nutrition_risk',
          taskType: 'nutrition_adverse_followup_risk',
          backbone: 'TabularMLP_32_16',
          status: 'failed',
          leakageAuditPassed: false,
          schemaVersion: 'nutrition-risk-features-1.0.0',
          labelSchemaVersion: 'nutrition-risk-adverse-followup-1.0.0',
          metricsJson: { failureReason: 'Simulated worker failure in E2E test.' },
          modelCardJson: {
            failureReason: 'Simulated worker failure in E2E test.',
            architecture: {
              modelKind: 'tabular_mlp',
              hiddenLayers: [
                { name: 'Dense_1', width: 32, activation: 'ReLU' },
                { name: 'Dense_2', width: 16, activation: 'ReLU' },
              ],
            },
          },
          createdAt: new Date().toISOString(),
        },
        ...(Array.isArray(data.mlRuns) ? data.mlRuns : []),
      ];
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });

    await page.goto(`${BASE_URL}/#ml-ops`, { waitUntil: 'networkidle' });

    await expect(page.getByTestId('nutrition-risk-model-card')).toBeVisible();
    await page.getByTestId('model-run-item-e2e-failed-nr-run').click();
    await page.getByTestId('run-tab-network').click();

    await expect(page.getByTestId('network-inspector')).toBeVisible();
    await expect(page.getByTestId('network-input-card')).toBeVisible();
    await expect(page.getByTestId('network-hidden-card')).toBeVisible();
    await expect(page.getByTestId('network-output-card')).toBeVisible();

    // Failed run must show explicit unavailable block and ZERO evaluated risk score
    await expect(page.getByTestId('network-output-unavailable')).toBeVisible();
    await expect(page.getByTestId('network-output-evaluated')).toHaveCount(0);
  });

  test('Reduced motion preference disables decorative motion cleanly', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${BASE_URL}/#ml-ops`, { waitUntil: 'networkidle' });
    await page.getByTestId('run-tab-network').click();
    await expect(page.getByTestId('network-inspector')).toHaveAttribute('data-reduced-motion', 'true');

    await page.goto(`${BASE_URL}/#datasets?tab=workflow&branch=nutrition`, { waitUntil: 'networkidle' });
    await page.getByTestId('workflow-branch-nutrition').click();
    await expect(page.getByTestId('nutrition-workflow-branch')).toHaveAttribute(
      'data-reduced-motion',
      'true'
    );
  });
});
