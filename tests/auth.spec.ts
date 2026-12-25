import { test, expect, evidence, progress, signIn, signOut } from '../support/fixtures';
import { adminCredentials } from '../support/run-context';

// Session cases with their own browser contexts (never the shared admin context); contexts close even on failure.
test('TC-AUTH-001 Redirect unauthenticated visitor from root to sign-in @TC-AUTH-001', async ({ browser }, info) => {
  const context = await browser.newContext();
  const obs: Record<string, unknown> = { precondition: 'fresh browser context, signed out', step: 'open application root' };
  try {
    const page = await context.newPage();
    await page.goto('/');
    obs.final_path = new URL(page.url()).pathname;
  } finally { progress('TC-AUTH-001', obs); await context.close(); }
  await evidence(info, obs);
  expect(obs.final_path).toBe('/web/index.php/auth/login');
});

test('TC-AUTH-005 Sign out ends the session @TC-AUTH-005', async ({ browser }, info) => {
  const context = await browser.newContext();
  const obs: Record<string, unknown> = { precondition: 'signed in as admin (credentials from the runner environment)' };
  try {
    const page = await context.newPage();
    const { username, password } = adminCredentials();
    await signIn(page, username, password);
    await page.waitForURL(/\/dashboard\/index/);
    await signOut(page);
    obs.step2_path = new URL(page.url()).pathname;
    progress('TC-AUTH-005', obs);
    await page.goto('/web/index.php/dashboard/index');
    obs.step3_final_path = new URL(page.url()).pathname;
    obs.step3_sidepanel_elements = await page.locator('.oxd-sidepanel').count();
  } finally { progress('TC-AUTH-005', obs); await context.close(); }
  await evidence(info, obs);
  expect(obs.step2_path).toBe('/web/index.php/auth/login');
  expect(obs.step3_final_path).toBe('/web/index.php/auth/login');
  expect(obs.step3_sidepanel_elements).toBe(0);
});
