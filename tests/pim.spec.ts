import { test, expect, evidence, progress, setupCleanup, deleteEmployeeVerified, count, list, empSearch, uiSearch } from '../support/fixtures';
import { marker } from '../support/run-context';

const N01 = marker('N01');

test('TC-PIM-003 Block saving an employee without a first name @TC-PIM-003', async ({ admin }, info) => {
  const obs: Record<string, unknown> = { precheck_count: await count(admin.api, empSearch(N01)) };
  progress('TC-PIM-003', obs);
  expect(obs.precheck_count, 'fresh-marker pre-check').toBe(0);
  const page = admin.page;
  await page.goto('/web/index.php/pim/addEmployee');
  await page.locator('input[name=lastName]').fill(N01);
  await page.getByRole('button', { name: 'Save' }).click();
  const firstNameError = page.locator('.oxd-input-group', { has: page.locator('input[name=firstName]') }).locator('.oxd-input-field-error-message');
  await firstNameError.waitFor({ timeout: 15_000 }).catch(() => {});
  obs.entered = { first: '', last: N01 };
  obs.first_name_feedback_shown = (await firstNameError.count()) > 0;
  obs.first_name_feedback_text = (await firstNameError.textContent().catch(() => null))?.trim() ?? null; // recorded, not asserted
  obs.path_after_save = new URL(page.url()).pathname;
  progress('TC-PIM-003', obs);
  // Step 4: UI search by the marker; counted by result rows and the search API response, not by message wording.
  await page.goto('/web/index.php/pim/viewEmployeeList');
  await page.locator('input[placeholder="Type for hints..."]').first().fill(N01);
  obs.ui_search = await uiSearch(page, () => page.getByRole('button', { name: 'Search' }).click(), /\/api\/v2\/pim\/employees$/, N01);
  const apiAfter = (await list(admin.api, empSearch(N01))).data;
  obs.api_check_count = apiAfter.length;
  progress('TC-PIM-003', obs);
  await evidence(info, obs);
  if (apiAfter.length === 1 && apiAfter[0].lastName === N01) {
    const c = await deleteEmployeeVerified(admin.api, { marker: N01, empNumber: apiAfter[0].empNumber });
    await setupCleanup(info, { kind: 'CLEANUP', action: 'Unexpected N01 employee (guarded)', application_actions: 'DELETE /pim/employees', consuming_tests: ['TC-PIM-003'], records: [{ type: 'employee', marker: N01, id: String(apiAfter[0].empNumber) }], ownership_check: 'marker N01, absent before the case, captured empNumber', outcome: c.outcome, observed: c });
  }
  expect(obs.first_name_feedback_shown, 'required-field feedback for First Name (wording not asserted)').toBe(true);
  expect(obs.path_after_save).toBe('/web/index.php/pim/addEmployee');
  expect((obs.ui_search as { rows: unknown[] }).rows.length, 'UI search shows no matching employee').toBe(0);
  expect((obs.ui_search as { api_count: number }).api_count).toBe(0);
  expect(apiAfter.length).toBe(0);
});
