import { defineConfig } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

process.env.QA_RUN_ID ||= randomBytes(7).toString('hex');
if (!/^[a-f0-9]{14}$/.test(process.env.QA_RUN_ID)) throw new Error('Invalid internal run ID');
export default defineConfig({
  testDir: './tests',
  globalSetup: './setup.ts',
  workers: 1, retries: 0, forbidOnly: true,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  outputDir: fileURLToPath(new URL('./artifacts/' + process.env.QA_RUN_ID + '/results', import.meta.url)),
  reporter: 'list',
  use: {
    baseURL: process.env.ORANGEHRM_URL,
    headless: true, channel: process.env.QA_BROWSER_CHANNEL || undefined,
    trace: 'off', video: 'off', screenshot: 'off',
    actionTimeout: 20_000, navigationTimeout: 45_000
  }
});

