// Fail-closed API helpers (no Playwright import, so they are unit-tested directly).
// A lookup is trusted only when the response is 200 with a `data` array; anything else throws an ApiError whose kind
// keeps authentication problems (401/403, or a redirect to sign-in) apart from malformed or unexpected responses.
// Missing data is therefore never mistaken for zero records, an absent fixture or a successful cleanup.
export type ApiResponse = { status: number; body: any; location?: string | null };
export type Api = {
  get: (path: string) => Promise<ApiResponse>;
  post: (path: string, data: unknown) => Promise<ApiResponse>;
  del: (path: string, data: unknown) => Promise<ApiResponse>;
};
export type ApiErrorKind = 'auth' | 'malformed' | 'http';
export class ApiError extends Error {
  kind: ApiErrorKind; status: number; path: string;
  constructor(kind: ApiErrorKind, status: number, path: string, detail: string) { super(`API ${kind} error on ${path}: ${detail}`); this.kind = kind; this.status = status; this.path = path; }
}
export function classify(r: ApiResponse, path: string): ApiError | null {
  if (r.status === 401 || r.status === 403 || (r.status >= 300 && r.status < 400 && /auth\/login/.test(r.location ?? ''))) return new ApiError('auth', r.status, path, `status ${r.status} (session missing, expired or not permitted)`);
  if (r.status !== 200) return new ApiError('http', r.status, path, `unexpected status ${r.status}`);
  return null;
}
export async function list(api: Api, path: string): Promise<{ data: any[]; total: number | null }> {
  const r = await api.get(path);
  const err = classify(r, path); if (err) throw err;
  if (!r.body || !Array.isArray(r.body.data)) throw new ApiError('malformed', r.status, path, 'response has no data array');
  return { data: r.body.data, total: typeof r.body.meta?.total === 'number' ? r.body.meta.total : null };
}
export const count = async (api: Api, path: string) => (await list(api, path)).data.length;

const empSearch = (marker: string) => `/pim/employees?nameOrId=${encodeURIComponent(marker)}&includeEmployees=currentAndPast`;
const userSearch = (username: string) => `/admin/users?username=${encodeURIComponent(username)}`;

// Presence by marker search (not by ID lookup, whose "not found" status is ambiguous).
export async function recordPresent(api: Api, what: { type: 'employee' | 'user'; id: number; marker: string }) {
  const { data } = await list(api, what.type === 'employee' ? empSearch(what.marker) : userSearch(what.marker));
  return data.some(x => (what.type === 'employee' ? x.empNumber : x.id) === what.id);
}

export type CleanupResult = { outcome: 'Done' | 'Failed' | 'Absent on verification' | 'Left in place and reported'; verify: Record<string, unknown>; delete_status?: number; deleted_ids?: unknown; after?: number; error?: string; error_kind?: string; error_status?: number; possibly_remaining?: boolean };
// Sanitized error evidence: ApiError kind, status and path only (never response bodies); other errors trimmed.
export function cleanupError(e: unknown): Pick<CleanupResult, 'error' | 'error_kind' | 'error_status'> {
  if (e instanceof ApiError) return { error: e.message, error_kind: e.kind, error_status: e.status };
  return { error: String((e as Error)?.message ?? e).replace(/\u001b\[[0-9;]*m/g, '').split('\n')[0].slice(0, 300), error_kind: 'exception' };
}
// Never throws: a failed lookup is a recorded Failed attempt with nothing deleted and the record possibly remaining, so
// callers always record it and go on to record their other cleanup attempts. A failed lookup is never "absent".
async function verifiedDelete(api: Api, search: string, endpoint: string, match: (x: any) => boolean, id: number, describe: (x: any) => Record<string, unknown>): Promise<CleanupResult> {
  let data: any[];
  try { data = (await list(api, search)).data; }
  catch (e) { return { outcome: 'Failed', verify: { lookup: 'failed' }, ...cleanupError(e), possibly_remaining: true }; }
  const verify = { count: data.length, ...(data[0] ? describe(data[0]) : {}) };
  if (data.length === 0) return { outcome: 'Absent on verification', verify };
  if (!(data.length === 1 && match(data[0]))) return { outcome: 'Left in place and reported', verify };
  let r: ApiResponse;
  try { r = await api.del(endpoint, { ids: [id] }); }
  catch (e) { return { outcome: 'Failed', verify, ...cleanupError(e), possibly_remaining: true }; }
  const err = classify(r, endpoint);
  const deletedIds = Array.isArray(r.body?.data) ? r.body.data.map(String) : null;
  if (err) return { outcome: 'Failed', verify, delete_status: r.status, error: err.message, error_kind: err.kind, error_status: err.status, possibly_remaining: true };
  if (!deletedIds?.includes(String(id))) return { outcome: 'Failed', verify, delete_status: r.status, deleted_ids: deletedIds, error: 'delete response does not confirm the ID', possibly_remaining: true };
  let after: number;
  try { after = (await list(api, search)).data.length; }
  catch (e) { return { outcome: 'Failed', verify, delete_status: r.status, deleted_ids: deletedIds, ...cleanupError(e), possibly_remaining: true }; }
  return { outcome: after === 0 ? 'Done' : 'Failed', verify, delete_status: r.status, deleted_ids: deletedIds, after, ...(after === 0 ? {} : { possibly_remaining: true }) };
}
// Recorded for an employee whose user could not be cleaned up (users first): nothing sent, record possibly remaining.
export const keptForUser: CleanupResult = { outcome: 'Left in place and reported', verify: {}, error: 'user not cleaned up; employee kept (users first)', possibly_remaining: true };
export const deleteUserVerified = (api: Api, t: { username: string; id: number; empNumber: number }) =>
  verifiedDelete(api, userSearch(t.username), '/admin/users', x => x.id === t.id && x.userName === t.username && x.employee?.empNumber === t.empNumber, t.id, x => ({ id: x.id, userName: x.userName, empNumber: x.employee?.empNumber ?? null }));
export const deleteEmployeeVerified = (api: Api, t: { marker: string; empNumber: number }) =>
  verifiedDelete(api, empSearch(t.marker), '/pim/employees', x => x.empNumber === t.empNumber && x.lastName === t.marker, t.empNumber, x => ({ empNumber: x.empNumber, lastName: x.lastName }));
// Users first: the employee is deleted only after its user is Done or absent; otherwise it is kept and still returned
// (possibly remaining), so every captured record gets a recorded cleanup attempt whatever happened to the other.
export async function cleanupUserThenEmployee(api: Api, t: { user?: { username: string; id: number; empNumber: number }; employee?: { marker: string; empNumber: number } }) {
  const user = t.user ? await deleteUserVerified(api, t.user) : undefined;
  const userBlocks = !!user && user.outcome !== 'Done' && user.outcome !== 'Absent on verification';
  const employee = t.employee ? (userBlocks ? keptForUser : await deleteEmployeeVerified(api, t.employee)) : undefined;
  return { user, employee, userBlocks };
}
export { empSearch, userSearch };
