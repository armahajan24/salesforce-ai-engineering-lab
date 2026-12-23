// Browser end-to-end tests against a real org. Authentication is NOT automated here:
// create a storage state yourself once (see docs/setup.md, "Browser E2E"), then set
//   TF_E2E_BASE_URL   e.g. https://<your-domain>.lightning.force.com
//   TF_E2E_STORAGE    path to the saved storage state (git-ignored under playwright/.auth/)
import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: './tests',
    timeout: 60000,
    retries: 0,
    reporter: [['list'], ['json', { outputFile: '../experiments/results/e2e/playwright.json' }]],
    use: {
        baseURL: process.env.TF_E2E_BASE_URL,
        storageState: process.env.TF_E2E_STORAGE,
        channel: 'chrome',
        trace: 'retain-on-failure'
    }
});
