import { test as base, expect, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { API, RAW_DIR, adminCredentials } from './run-context';
import { type Api, list, recordPresent } from './api-helpers';
import { type RenderedSearch, searchSettled } from './ui-search';

// Shared fixtures and helpers for OrangeHRM tests.
// - `admin`: one signed-in admin browser context per worker (no session file is written).
// - Lookups and deletions are fail-closed (api-helpers.ts).
// - Secrets are entered with fillSecret(), which sets the value inside the page so no runner step title carries it.
// - Evidence is written incrementally to raw/evidence-progress/ (survives failures) and attached when complete.
export * from './api-helpers';

export function apiOf(request: APIRequestContext): Api {
  const call = async (method: 'get' | 'post' | 'delete', path: string, data?: unknown) => {
    const r = await request[method](API + path, { maxRedirects: 0, headers: { Accept: 'application/json' }, ...(data === undefined ? {} : { data }) });
    let body: any = null; try { body = await r.json(); } catch { /* non-JSON */ }
    return { status: r.status(), body, location: r.headers()['location'] ?? null };
  };
  return { get: p => call('get', p), post: (p, d) => call('post', p, d), del: (p, d) => call('delete', p, d) };
}

// Sets a secret input's value in the page and fires the input event the app listens to. Not fill()/type(): their
// step titles can include the typed text in reports.
export async function fillSecret(locator: Locator, value: string) {
  await locator.evaluate((el, v) => { (el as HTMLInputElement).value = v as string; el.dispatchEvent(new Event('input', { bubbles: true })); }, value);
}
export async function signIn(page: Page, user: string, password: string) {
  await page.goto('/web/index.php/auth/login');
  await page.locator('input[name=username]').fill(user);
  await fillSecret(page.locator('input[name=password]'), password);
  await page.getByRole('button', { name: 'Login' }).click();
}
export async function signOut(page: Page) {
  await page.locator('.oxd-userdropdown-tab').click();
  await page.locator('a.oxd-userdropdown-link', { hasText: 'Logout' }).click();
  await page.waitForURL(/\/auth\/login/);
}
export async function newSignedInContext(browser: Browser, user: string, password: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, user, password);
  return { context, page };
}

export const evidence = (info: TestInfo, data: Record<string, unknown>) => info.attach('evidence', { body: JSON.stringify(data, null, 2), contentType: 'application/json' });
// Overwrites raw/evidence-progress/<case>.json after each meaningful step; use it when no final
// evidence attachment exists (e.g. the test failed part-way).
export function progress(caseId: string, data: Record<string, unknown>) {
  mkdirSync(join(RAW_DIR, 'evidence-progress'), { recursive: true });
  writeFileSync(join(RAW_DIR, 'evidence-progress', `${caseId}.json`), JSON.stringify({ ...data, saved_at: new Date().toISOString() }, null, 2));
}

export type ScEntry = { kind: 'SETUP' | 'CLEANUP' | 'VERIFY'; action: string; application_actions: string; consuming_tests: string[]; records: { type: string; marker: string; id: string }[]; ownership_check?: string; outcome: string; leftovers?: unknown[]; notes?: string; observed: unknown };
// Written to raw/sc/ (works in tests and in beforeAll/afterAll hooks).
export async function setupCleanup(info: TestInfo, entry: ScEntry) {
  mkdirSync(join(RAW_DIR, 'sc'), { recursive: true });
  const at = new Date().toISOString();
  writeFileSync(join(RAW_DIR, 'sc', `${at.replace(/\D/g, '')}-${process.hrtime.bigint()}.json`), JSON.stringify({ ...entry, at, recorded_in: info.title }, null, 2));
}

// Evidence-backed fixture check. A lookup that fails (auth, malformed) throws an ApiError and is reported as such; a
// genuinely missing fixture is recorded with evidence and the test stops as Investigating. It is never classified as
// shared-demo interference automatically (AD-001 item 7).
export async function requireRecord(info: TestInfo, api: Api, what: { type: 'employee' | 'user'; id: number; marker: string }) {
  if (await recordPresent(api, what)) return;
  const total = async (p: string) => { try { return (await list(api, p)).total; } catch (e) { return `lookup failed: ${(e as Error).message}`; } };
  const totals = { employees: await total('/pim/employees?limit=1&includeEmployees=currentAndPast'), users: await total('/admin/users?limit=1') };
  info.annotations.push({ type: 'fixture-missing', description: `${what.type} ${what.id} (${what.marker}) not found` });
  await info.attach('fixture-missing', { body: JSON.stringify({ at: new Date().toISOString(), record: what, demo_totals: totals }, null, 2), contentType: 'application/json' });
  throw new Error(`Fixture missing: ${what.type} ${what.id} (${what.marker}); investigation required before classification.`);
}

// Waits for the employee or user list API response that a UI search triggers, then counts the rendered rows.
// Only the response whose query carries the search term counts (the page also loads an unfiltered list). The rows are
// read once the rendered table has settled to that response (searchSettled), for empty and populated results alike;
// a table that never settles is an error with the last rendered state, not a count.
export async function uiSearch(page: Page, submit: () => Promise<void>, apiPath: RegExp, term: string) {
  const resp = page.waitForResponse(r => { const u = new URL(r.url()); return apiPath.test(u.pathname) && r.request().method() === 'GET' && [...u.searchParams.values()].includes(term); });
  await submit();
  const r = await resp;
  if (r.status() !== 200) throw new Error(`UI search API returned ${r.status()}`);
  const body = await r.json().catch(() => null);
  if (!Array.isArray(body?.data)) throw new Error('UI search API response has no data array');
  await page.locator('.oxd-table-body').waitFor({ state: 'attached' });
  const read = (): Promise<RenderedSearch> => page.evaluate(() => ({
    loading: !!document.querySelector('.oxd-table .oxd-loading-spinner'),
    rows: [...document.querySelectorAll('.oxd-table-body .oxd-table-card')].map(c => [...c.querySelectorAll('.oxd-table-cell')].map(x => (x.textContent ?? '').trim())),
  }));
  const deadline = Date.now() + 15_000;
  let rendered = await read();
  while (!searchSettled(rendered, body.data.length, term)) {
    if (Date.now() > deadline) throw new Error(`UI search table did not settle to the filtered response (api_count ${body.data.length}, rendered rows ${rendered.rows.length}, loading ${rendered.loading})`);
    await page.waitForTimeout(250);
    rendered = await read();
  }
  return { api_count: body.data.length, rows: rendered.rows };
}

type WorkerFixtures = { admin: { context: BrowserContext; page: Page; api: Api } };
export const test = base.extend<{}, WorkerFixtures>({
  admin: [async ({ browser }, use) => {
    const { username, password } = adminCredentials();
    const { context, page } = await newSignedInContext(browser, username, password);
    try {
      await page.waitForURL(/\/dashboard\/index/);
      await use({ context, page, api: apiOf(context.request) });
    } finally { await context.close(); }
  }, { scope: 'worker' }],
});
export { expect };
