import { test, expect, evidence, progress, setupCleanup, requireRecord, deleteEmployeeVerified, deleteUserVerified, count, list, empSearch, userSearch } from '../support/fixtures';
import { marker, username } from '../support/run-context';

// API cases (TD-005): TC-API-003 creates the employee used by 004, 009 and 013; TC-API-013 deletes it.
// Exact status codes only where the approved expected result states them (200: 003, 004, 013; 422: 006, 009).
// All lookups are fail-closed (a 401 or malformed response is an error, never "0 records").
const EMP = marker('X');          // API employee last name
const A01 = marker('A01');        // TC-API-006 negative marker
const A03 = username('a03');      // TC-API-009 negative username
let empNumber = 0;
let deletedBy013 = false;

test.describe.serial('API', () => {
  test.beforeAll(async ({ admin }) => {
    const pre = { employees: await count(admin.api, empSearch(EMP)), a01: await count(admin.api, empSearch(A01)), a03: await count(admin.api, userSearch(A03)) };
    if (pre.employees || pre.a01 || pre.a03) throw new Error(`Fresh-marker pre-check found existing records: ${JSON.stringify(pre)}`);
  });

  test('TC-API-003 POST create employee @TC-API-003', async ({ admin }, info) => {
    const r = await admin.api.post('/pim/employees', { firstName: 'QAAPI', lastName: EMP });
    empNumber = r.body?.data?.empNumber ?? 0;
    const obs = { request: { method: 'POST', path: '/pim/employees', body: { firstName: 'QAAPI', lastName: EMP } }, response: { status: r.status, empNumber, lastName: r.body?.data?.lastName ?? null } };
    progress('TC-API-003', obs);
    if (empNumber) await setupCleanup(info, { kind: 'SETUP', action: 'API employee created by TC-API-003', application_actions: 'POST /pim/employees', consuming_tests: ['TC-API-003', 'TC-API-004', 'TC-API-009', 'TC-API-013'], records: [{ type: 'employee', marker: EMP, id: String(empNumber) }], outcome: 'Done', notes: 'Deleted by TC-API-013 (or by afterAll cleanup if 013 does not delete it).', observed: { status: r.status, empNumber } });
    await evidence(info, obs);
    expect(r.status).toBe(200);
    expect(r.body?.data?.lastName).toBe(EMP);
    expect(empNumber).toBeGreaterThan(0);
  });

  test('TC-API-004 GET employee by empNumber @TC-API-004', async ({ admin }, info) => {
    const r = await admin.api.get(`/pim/employees/${empNumber}`);
    const d = r.body?.data ?? {};
    const obs = { request: { method: 'GET', path: `/pim/employees/${empNumber}` }, response: { status: r.status, empNumber: d.empNumber ?? null, firstName: d.firstName ?? null, lastName: d.lastName ?? null } };
    progress('TC-API-004', obs); await evidence(info, obs);
    expect(r.status).toBe(200);
    expect(d.empNumber).toBe(empNumber);
    expect(d.firstName).toBe('QAAPI');
    expect(d.lastName).toBe(EMP);
  });

  test('TC-API-006 POST employee without firstName @TC-API-006', async ({ admin }, info) => {
    const r = await admin.api.post('/pim/employees', { lastName: A01 });
    const after = (await list(admin.api, empSearch(A01))).data;
    const obs = { request: { method: 'POST', path: '/pim/employees', body: { lastName: A01 } }, response: { status: r.status, created_empNumber: r.body?.data?.empNumber ?? null, invalid_params: r.body?.error?.data?.invalidParamKeys ?? null }, verification: { search: A01, count: after.length } };
    progress('TC-API-006', obs); await evidence(info, obs);
    if (after.length === 1 && after[0].lastName === A01) {
      const c = await deleteEmployeeVerified(admin.api, { marker: A01, empNumber: after[0].empNumber });
      await setupCleanup(info, { kind: 'CLEANUP', action: 'Unexpected A01 employee (guarded)', application_actions: 'DELETE /pim/employees', consuming_tests: ['TC-API-006'], records: [{ type: 'employee', marker: A01, id: String(after[0].empNumber) }], ownership_check: 'marker A01, absent before the case (pre-check), captured empNumber', outcome: c.outcome, observed: c });
    }
    expect(r.status).toBe(422);
    expect(after.length).toBe(0);
  });

  test('TC-API-009 POST user with short placeholder password @TC-API-009', async ({ admin }, info) => {
    await requireRecord(info, admin.api, { type: 'employee', id: empNumber, marker: EMP });
    const role = (await list(admin.api, '/admin/users?userRoleId=2&limit=1')).data[0]?.userRole ?? null;
    expect(role?.name, 'ESS role id 2 confirmed').toBe('ESS');
    // "abc" is the approved 3-character placeholder (not a credential).
    const r = await admin.api.post('/admin/users', { username: A03, password: 'abc', status: true, userRoleId: 2, empNumber });
    const after = (await list(admin.api, userSearch(A03))).data;
    const obs = { request: { method: 'POST', path: '/admin/users', body: { username: A03, password_note: 'abc (approved placeholder, not a credential)', userRoleId: 2, empNumber } }, response: { status: r.status, created_user_id: r.body?.data?.id ?? null, invalid_params: r.body?.error?.data?.invalidParamKeys ?? null }, verification: { search: A03, count: after.length } };
    progress('TC-API-009', obs); await evidence(info, obs);
    if (after.length === 1 && after[0].userName === A03) {
      const c = await deleteUserVerified(admin.api, { username: A03, id: after[0].id, empNumber });
      await setupCleanup(info, { kind: 'CLEANUP', action: 'Unexpected a03 user (guarded)', application_actions: 'DELETE /admin/users', consuming_tests: ['TC-API-009'], records: [{ type: 'user', marker: A03, id: String(after[0].id) }], ownership_check: 'username a03, absent before the case (pre-check), captured user ID, linked employee', outcome: c.outcome, observed: c });
    }
    expect(r.status).toBe(422);
    expect(after.length).toBe(0);
  });

  test('TC-API-013 DELETE employee after verification @TC-API-013', async ({ admin }, info) => {
    await requireRecord(info, admin.api, { type: 'employee', id: empNumber, marker: EMP });
    const v = (await list(admin.api, empSearch(EMP))).data;
    const verified = v.length === 1 && v[0].empNumber === empNumber && v[0].lastName === EMP;
    progress('TC-API-013', { verify: { count: v.length, empNumber: v[0]?.empNumber ?? null, verified } });
    expect(verified, 'exactly one employee with the marker and the captured empNumber').toBe(true);
    const r = await admin.api.del('/pim/employees', { ids: [empNumber] });
    const after = await count(admin.api, empSearch(EMP));
    const obs = { verify: { count: v.length, empNumber: v[0]?.empNumber ?? null }, request: { method: 'DELETE', path: '/pim/employees', body: { ids: [empNumber] } }, response: { status: r.status, deleted_ids: r.body?.data ?? null }, after: { search: EMP, count: after } };
    progress('TC-API-013', obs); await evidence(info, obs);
    await setupCleanup(info, { kind: 'CLEANUP', action: 'API employee deleted by TC-API-013', application_actions: 'DELETE /pim/employees', consuming_tests: ['TC-API-013'], records: [{ type: 'employee', marker: EMP, id: String(empNumber) }], ownership_check: 'exactly one employee with the marker and the captured empNumber', outcome: r.status === 200 && after === 0 ? 'Done' : 'Failed', observed: { status: r.status, after } });
    deletedBy013 = r.status === 200 && after === 0;
    expect(r.status).toBe(200);
    expect(after).toBe(0);
  });

  test.afterAll(async ({ admin }, info) => {
    if (!empNumber || deletedBy013) return;
    const c = await deleteEmployeeVerified(admin.api, { marker: EMP, empNumber });
    await setupCleanup(info, { kind: 'CLEANUP', action: 'API employee cleanup after an incomplete TC-API-013', application_actions: 'DELETE /pim/employees', consuming_tests: ['TC-API-013'], records: [{ type: 'employee', marker: EMP, id: String(empNumber) }], ownership_check: 'marker + captured empNumber', outcome: c.outcome, notes: c.possibly_remaining ? `Possibly remaining: employee ${empNumber}; see evidence.` : '', observed: c });
  });
});
