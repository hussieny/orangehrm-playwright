import { test, expect, evidence, progress, setupCleanup, signIn, signOut, requireRecord, cleanupUserThenEmployee, count, list, empSearch, userSearch } from '../support/fixtures';
import type { Page } from '@playwright/test';
import { marker, username, generated } from '../support/run-context';

// ESS cases on one automated fixture: an employee + ESS user created through the API with a generated password.
// The fixture repeats application actions that manual-only cases test (API-008 POSTs a user, ADM-007 deletes a user)
// and the UI flow of ADM-001; those cases are not counted here.
const F2 = marker('F2');
const F2_USER = username('f2');
const fx = { empNumber: 0, userId: 0 };
let gateUsable: boolean | null = null;

// Opens a restricted URL and observes status, final path and whether protected data tables render. Access denial is
// judged semantically (4xx refusal, or redirected away from the restricted path), not by message wording.
async function openDirect(page: Page, path: string) {
  const resp = page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().resourceType() === 'document', { timeout: 45_000 });
  let navError: string | null = null;
  try { await page.goto(path); } catch (e) { navError = String(e).split('\n')[0].slice(0, 160); }
  const r = await resp.catch(() => null);
  const status = r?.status() ?? null;
  const finalPath = new URL(page.url()).pathname;
  const dataTables = await page.locator('.oxd-table').count().catch(() => 0);
  const denied = status !== null && ((status >= 400 && status < 500) || (status < 400 && finalPath !== path));
  return { status, navError, finalPath, dataTables, denied };
}

test.describe.serial('ESS', () => {
  test.beforeAll(async ({ admin }, info) => {
    const pre = { employees: await count(admin.api, empSearch(F2)), users: await count(admin.api, userSearch(F2_USER)) };
    if (pre.employees || pre.users) throw new Error(`Fresh-marker pre-check found existing records: ${JSON.stringify(pre)}`);
    const role = (await list(admin.api, '/admin/users?userRoleId=2&limit=1')).data[0]?.userRole ?? null;
    if (role?.name !== 'ESS') throw new Error('ESS role id 2 not confirmed');
    const e = await admin.api.post('/pim/employees', { firstName: 'QAUI', lastName: F2 });
    fx.empNumber = e.status === 200 ? e.body?.data?.empNumber ?? 0 : 0;
    const u = fx.empNumber ? await admin.api.post('/admin/users', { username: F2_USER, password: generated('ESS'), status: true, userRoleId: 2, empNumber: fx.empNumber }) : { status: 0, body: null };
    fx.userId = u.status === 200 ? u.body?.data?.id ?? 0 : 0;
    await setupCleanup(info, { kind: 'SETUP', action: 'ESS fixture (employee + ESS user, generated password)', application_actions: 'POST /pim/employees; POST /admin/users (same application action as manual-only TC-API-008 and the UI flow of TC-ADM-001; not counted as those cases)', consuming_tests: ['TC-AUTH-003', 'TC-ADM-009', 'TC-ADM-011'], records: [...(fx.empNumber ? [{ type: 'employee', marker: F2, id: String(fx.empNumber) }] : []), ...(fx.userId ? [{ type: 'user', marker: F2_USER, id: String(fx.userId) }] : [])], outcome: fx.empNumber && fx.userId ? 'Done' : 'Failed', notes: 'Pre-check 0; role ESS confirmed. Deleted in afterAll (user first).', observed: { employee_status: e.status, empNumber: fx.empNumber, user_status: u.status, userId: fx.userId } });
    if (!fx.empNumber || !fx.userId) throw new Error('ESS fixture setup failed');
  });

  test('TC-AUTH-003 Reject sign-in with a wrong password @TC-AUTH-003', async ({ browser, admin }, info) => {
    await requireRecord(info, admin.api, { type: 'user', id: fx.userId, marker: F2_USER });
    const obs: Record<string, unknown> = {};
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await signIn(page, F2_USER, generated('WRONG'));
      const alert = page.locator('.oxd-alert-content-text');
      await alert.waitFor({ timeout: 20_000 }).catch(() => {});
      obs.step1_2 = { username: F2_USER, password_note: 'generated wrong value (not recorded)', path_after_submit: new URL(page.url()).pathname, error_feedback_shown: (await alert.count()) > 0, error_feedback_text: (await alert.textContent().catch(() => null))?.trim() ?? null };
      progress('TC-AUTH-003', obs);
      await page.goto('/web/index.php/dashboard/index');
      obs.step3_final_path = new URL(page.url()).pathname;
      progress('TC-AUTH-003', obs);
      // Gate (not a pass/fail criterion): the account must still be usable for the remaining ESS cases.
      await signIn(page, F2_USER, generated('ESS'));
      gateUsable = await page.waitForURL(/\/dashboard\/index/, { timeout: 30_000 }).then(() => true, () => false);
      if (gateUsable) await signOut(page);
      obs.gate_account_usable = gateUsable;
      info.annotations.push({ type: 'gate', description: gateUsable ? 'account usable after the wrong attempt' : 'account NOT usable after the wrong attempt (dependent ESS cases blocked)' });
    } finally { progress('TC-AUTH-003', obs); await context.close(); }
    await evidence(info, obs);
    const s = obs.step1_2 as { path_after_submit: string; error_feedback_shown: boolean };
    expect(s.error_feedback_shown, 'error feedback shown (wording not asserted)').toBe(true);
    expect(s.path_after_submit).toBe('/web/index.php/auth/login');
    expect(obs.step3_final_path).toBe('/web/index.php/auth/login');
  });

  for (const c of [
    { id: 'TC-ADM-009', title: 'Deny an ESS user the System Users page by direct URL', path: '/web/index.php/admin/viewSystemUsers' },
    { id: 'TC-ADM-011', title: 'Deny an ESS user the Admin module URL without a server error', path: '/web/index.php/admin/viewAdminModule' },
  ]) {
    test(`${c.id} ${c.title} @${c.id}`, async ({ browser, admin }, info) => {
      if (gateUsable === false) { info.annotations.push({ type: 'prerequisite-blocked', description: 'ESS account not usable after TC-AUTH-003 (gate)' }); throw new Error('Prerequisite blocked: ESS account not usable'); }
      await requireRecord(info, admin.api, { type: 'user', id: fx.userId, marker: F2_USER });
      const context = await browser.newContext();
      let o: Awaited<ReturnType<typeof openDirect>>;
      try {
        const page = await context.newPage();
        await signIn(page, F2_USER, generated('ESS'));
        await page.waitForURL(/\/dashboard\/index/);
        o = await openDirect(page, c.path);
      } finally { await context.close(); }
      const obs = { session: `ESS ${F2_USER} (generated password, not recorded)`, request: `navigate ${c.path}`, observed: o };
      progress(c.id, obs); await evidence(info, obs);
      // Approved expectation: access denied; no protected data shown; no server error (exact status not asserted).
      expect.soft(o.status, 'response observed').not.toBeNull();
      expect.soft(o.status ?? 500, 'no server error').toBeLessThan(500);
      expect.soft(o.denied, 'access denied (4xx refusal or redirected away from the restricted path)').toBe(true);
      expect.soft(o.dataTables, 'no protected data table shown').toBe(0);
    });
  }

  test.afterAll(async ({ admin }, info) => {
    const { user, employee, userBlocks } = await cleanupUserThenEmployee(admin.api, { user: fx.userId ? { username: F2_USER, id: fx.userId, empNumber: fx.empNumber } : undefined, employee: fx.empNumber ? { marker: F2, empNumber: fx.empNumber } : undefined });
    if (user) {
      const c = user;
      await setupCleanup(info, { kind: 'CLEANUP', action: 'ESS fixture user deleted', application_actions: 'DELETE /admin/users (same action as manual-only TC-ADM-007; not counted)', consuming_tests: ['TC-AUTH-003', 'TC-ADM-009', 'TC-ADM-011'], records: [{ type: 'user', marker: F2_USER, id: String(fx.userId) }], ownership_check: 'exactly one user with the run username, captured user ID and linked employee', outcome: c.outcome, notes: c.possibly_remaining ? `Possibly remaining: user ${fx.userId}; see evidence.` : '', observed: c });
    }
    if (employee) {
      const c = employee; // kept (not deleted) when its user was not cleaned up
      await setupCleanup(info, { kind: 'CLEANUP', action: 'ESS fixture employee deleted', application_actions: userBlocks ? 'none (user not cleaned up; employee kept)' : 'DELETE /pim/employees', consuming_tests: ['TC-AUTH-003', 'TC-ADM-009', 'TC-ADM-011'], records: [{ type: 'employee', marker: F2, id: String(fx.empNumber) }], ownership_check: 'exactly one employee with the run marker and captured empNumber', outcome: c.outcome, notes: c.possibly_remaining ? `Possibly remaining: employee ${fx.empNumber}; see evidence.` : '', observed: c });
    }
  });
});
