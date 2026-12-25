import { test, expect, evidence, progress, setupCleanup, signIn, signOut, fillSecret, requireRecord, deleteUserVerified, deleteEmployeeVerified, cleanupUserThenEmployee, count, list, empSearch, userSearch, apiOf, uiSearch } from '../support/fixtures';
import type { Page } from '@playwright/test';
import { marker, username, generated, adminCredentials } from '../support/run-context';

// Evidence is persisted after every step (raw/evidence-progress/TC-E2E-001.json), the browser context is always
// closed, and captured IDs stay available to afterAll for verified cleanup after a partial run.
const ID = 'TC-E2E-001';
const E2E = marker('E2E');
const E2E_USER = username('e2e');
const rec = { empNumber: 0, userId: 0, employeeId: '' };
const obs: Record<string, unknown> = {};
const save = (step: string, data: unknown) => { obs[step] = data; obs.last_completed_step = step; progress(ID, obs); };

const employeeIdInput = (page: Page) => page.locator('.oxd-input-group', { has: page.getByText('Employee Id', { exact: true }) }).locator('input');
async function searchEmployees(page: Page, by: { name?: string; id?: string }) {
  await page.goto('/web/index.php/pim/viewEmployeeList');
  if (by.name) await page.locator('input[placeholder="Type for hints..."]').first().fill(by.name);
  if (by.id) await employeeIdInput(page).fill(by.id);
  return uiSearch(page, () => page.getByRole('button', { name: 'Search' }).click(), /\/api\/v2\/pim\/employees$/, (by.name ?? by.id)!);
}

test(`${ID} Onboard an employee with login and verify the first ESS sign-in @${ID}`, async ({ browser, admin }, info) => {
  save('precheck', { employees: await count(admin.api, empSearch(E2E)), users: await count(admin.api, userSearch(E2E_USER)) });
  expect(obs.precheck).toEqual({ employees: 0, users: 0 });
  const context = await browser.newContext();
  const page = await context.newPage();
  const { username: adminUser, password: adminPassword } = adminCredentials();
  try {
    await signIn(page, adminUser, adminPassword);
    await page.waitForURL(/\/dashboard\/index/);

    await test.step('1 Add Employee with login', async () => {
      await page.goto('/web/index.php/pim/addEmployee');
      await page.locator('input[name=firstName]').fill('QAUI');
      await page.locator('input[name=lastName]').fill(E2E);
      rec.employeeId = await employeeIdInput(page).inputValue();
      await page.locator('.oxd-switch-input').click();
      await page.locator('.oxd-input-group', { has: page.getByText('Username', { exact: false }) }).locator('input').first().fill(E2E_USER);
      await fillSecret(page.locator('input[type=password]').nth(0), generated('E2E'));
      await fillSecret(page.locator('input[type=password]').nth(1), generated('E2E'));
      await page.getByRole('button', { name: 'Save' }).click();
      await page.waitForURL(/viewPersonalDetails\/empNumber\/\d+/, { timeout: 45_000 });
      rec.empNumber = Number(/empNumber\/(\d+)/.exec(page.url())?.[1] ?? 0);
      const users = (await list(admin.api, userSearch(E2E_USER))).data;
      rec.userId = users.length === 1 && users[0].employee?.empNumber === rec.empNumber ? users[0].id : 0;
      save('step1', { empNumber: rec.empNumber, employeeId: rec.employeeId, userId: rec.userId, role: users[0]?.userRole?.name ?? null });
    });
    await setupCleanup(info, { kind: 'SETUP', action: 'E2E employee + user created by TC-E2E-001 step 1', application_actions: 'PIM Add Employee with Create Login Details (UI)', consuming_tests: [ID], records: [...(rec.empNumber ? [{ type: 'employee', marker: E2E, id: String(rec.empNumber) }] : []), ...(rec.userId ? [{ type: 'user', marker: E2E_USER, id: String(rec.userId) }] : [])], outcome: rec.empNumber && rec.userId ? 'Done' : 'Failed', notes: 'Deleted by step 8 (user first), or by afterAll cleanup if the test stops earlier.', observed: { empNumber: rec.empNumber, userId: rec.userId } });
    expect(rec.empNumber, 'employee created').toBeGreaterThan(0);
    expect(rec.userId, 'user created and linked to the employee').toBeGreaterThan(0);

    await test.step('2 Search by name and Employee Id; capture user ID read-only', async () => {
      const byName = await searchEmployees(page, { name: E2E });
      const byId = await searchEmployees(page, { id: rec.employeeId });
      await page.goto('/web/index.php/admin/viewSystemUsers');
      await page.locator('.oxd-input-group', { has: page.getByText('Username', { exact: true }) }).locator('input').fill(E2E_USER);
      const users = await uiSearch(page, () => page.getByRole('button', { name: 'Search' }).click(), /\/api\/v2\/admin\/users$/, E2E_USER);
      await page.locator('.oxd-table-body .oxd-table-card .oxd-table-cell-actions button').nth(1).click();
      await page.waitForURL(/saveSystemUser\/\d+/);
      save('step2', { by_name: byName, by_employee_id: byId, user_rows: users.rows, user_id_from_edit_page: Number(/saveSystemUser\/(\d+)/.exec(page.url())?.[1] ?? 0) });
    });
    const s2 = obs.step2 as { by_name: { rows: string[][] }; by_employee_id: { rows: string[][] }; user_rows: string[][]; user_id_from_edit_page: number };
    for (const r of [s2.by_name, s2.by_employee_id]) {
      expect(r.rows.length, 'exactly one employee row').toBe(1);
      expect(r.rows[0], 'row shows the captured Employee Id and marker names').toEqual(expect.arrayContaining([rec.employeeId, 'QAUI', E2E]));
    }
    expect(s2.user_rows.length, 'exactly one user row').toBe(1);
    expect(s2.user_id_from_edit_page).toBe(rec.userId);

    await test.step('3 Verify ESS role', async () => { save('step3', { role_in_user_row: s2.user_rows[0], role_from_api: (obs.step1 as { role: string | null }).role }); });
    expect(s2.user_rows[0]).toContain('ESS');
    expect((obs.step1 as { role: string | null }).role).toBe('ESS');

    await test.step('4 Sign out', async () => { await page.goto('/web/index.php/dashboard/index'); await signOut(page); save('step4', { path: new URL(page.url()).pathname }); });
    await requireRecord(info, admin.api, { type: 'user', id: rec.userId, marker: E2E_USER });

    await test.step('5 Sign in as the new user', async () => {
      await signIn(page, E2E_USER, generated('E2E'));
      const signedIn = await page.waitForURL(/\/dashboard\/index/, { timeout: 30_000 }).then(() => true, () => false);
      save('step5', { signed_in: signedIn, feedback_text: signedIn ? null : (await page.locator('.oxd-alert-content-text').textContent().catch(() => null))?.trim() ?? null });
    });
    expect((obs.step5 as { signed_in: boolean }).signed_in, 'new ESS user signs in').toBe(true);

    await test.step('6 Check ESS navigation', async () => {
      save('step6', { menu: (await page.locator('.oxd-main-menu-item--name').allInnerTexts()).map(s => s.trim()), user_menu: (await page.locator('.oxd-userdropdown-name').textContent())?.trim() ?? null });
    });
    for (const m of ['Admin', 'PIM', 'Recruitment', 'Maintenance']) expect((obs.step6 as { menu: string[] }).menu, `no ${m} menu`).not.toContain(m);

    await test.step('7 Sign out', async () => { await signOut(page); save('step7', { path: new URL(page.url()).pathname }); });

    await test.step('8 As admin, verified delete: user first, then employee', async () => {
      await signIn(page, adminUser, adminPassword);
      await page.waitForURL(/\/dashboard\/index/);
      const api = apiOf(context.request);
      const user = await deleteUserVerified(api, { username: E2E_USER, id: rec.userId, empNumber: rec.empNumber });
      if (user.outcome === 'Done') rec.userId = 0;
      const employee = user.outcome === 'Done' ? await deleteEmployeeVerified(api, { marker: E2E, empNumber: rec.empNumber }) : { outcome: 'Left in place and reported', verify: {}, error: 'user not deleted; employee kept (user first)' };
      if (employee.outcome === 'Done') rec.empNumber = 0;
      save('step8', { user, employee });
      await setupCleanup(info, { kind: 'CLEANUP', action: 'E2E records deleted by TC-E2E-001 step 8', application_actions: 'DELETE /admin/users then DELETE /pim/employees (in-case cleanup; same user-deletion action as manual-only TC-ADM-007, not counted)', consuming_tests: [ID], records: [{ type: 'user', marker: E2E_USER, id: String((obs.step1 as { userId: number }).userId) }, { type: 'employee', marker: E2E, id: String((obs.step1 as { empNumber: number }).empNumber) }], ownership_check: 'user: username + captured user ID + linked employee; employee: marker + captured empNumber', outcome: user.outcome === 'Done' && employee.outcome === 'Done' ? 'Done' : 'Failed', notes: user.outcome === 'Done' && employee.outcome === 'Done' ? '' : 'See evidence; afterAll retries verified cleanup.', observed: { user, employee } });
    });

    await test.step('9 Search both: 0 records', async () => { save('step9', { employees: await count(admin.api, empSearch(E2E)), users: await count(admin.api, userSearch(E2E_USER)) }); });
    expect(obs.step9).toEqual({ employees: 0, users: 0 });
  } finally {
    progress(ID, obs);
    await context.close();
  }
  await evidence(info, obs);
});

test.afterAll(async ({ admin }, info) => {
  // Only when the test stopped before step 8 completed: verified cleanup, user first.
  const { user, employee, userBlocks } = await cleanupUserThenEmployee(admin.api, { user: rec.userId ? { username: E2E_USER, id: rec.userId, empNumber: rec.empNumber } : undefined, employee: rec.empNumber ? { marker: E2E, empNumber: rec.empNumber } : undefined });
  if (user) {
    const c = user;
    await setupCleanup(info, { kind: 'CLEANUP', action: 'E2E user cleanup after an incomplete test', application_actions: 'DELETE /admin/users', consuming_tests: [ID], records: [{ type: 'user', marker: E2E_USER, id: String(rec.userId) }], ownership_check: 'username + captured user ID + linked employee', outcome: c.outcome, notes: c.possibly_remaining ? `Possibly remaining: user ${rec.userId}; see evidence.` : '', observed: c });
  }
  if (employee) {
    const c = employee; // kept (not deleted) when its user was not cleaned up
    await setupCleanup(info, { kind: 'CLEANUP', action: 'E2E employee cleanup after an incomplete test', application_actions: userBlocks ? 'none (user not cleaned up; employee kept)' : 'DELETE /pim/employees', consuming_tests: [ID], records: [{ type: 'employee', marker: E2E, id: String(rec.empNumber) }], ownership_check: 'marker + captured empNumber', outcome: c.outcome, notes: c.possibly_remaining ? `Possibly remaining: employee ${rec.empNumber}; see evidence.` : '', observed: c });
  }
});
