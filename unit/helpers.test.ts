import test from 'node:test';
import assert from 'node:assert/strict';
import { list, deleteUserVerified, type Api } from '../support/api-helpers.ts';
import { searchSettled } from '../support/ui-search.ts';
import { scanText } from '../support/secret-scan.ts';

function stub(status: number, data: unknown) {
  let writes = 0;
  const write = async () => { writes++; return { status: 200, body: {} }; };
  const api: Api = { get: async () => ({ status, body: { data } }), post: write, del: write };
  return { api, writes: () => writes };
}
test('empty lists are valid', async () => {
  assert.deepEqual((await list(stub(200, []).api, '/employees')).data, []);
});
test('malformed lists fail instead of reporting zero records', async () => {
  await assert.rejects(list(stub(200, null).api, '/employees'), /data array/);
});
test('a failed lookup blocks cleanup', async () => {
  const mock = stub(500, []);
  const result = await deleteUserVerified(mock.api, { username: 'fixture', id: 7, empNumber: 12 });
  assert.equal(result.outcome, 'Failed');
  assert.equal(mock.writes(), 0);
});
test('a mismatched account is preserved', async () => {
  const mock = stub(200, [{ userName: 'someone-else', id: 9, empNumber: 15 }]);
  await deleteUserVerified(mock.api, { username: 'fixture', id: 7, empNumber: 12 });
  assert.equal(mock.writes(), 0);
});
test('stale and loading rows do not satisfy search', () => {
  assert.equal(searchSettled({loading:false,rows:[['old']]},1,'new'),false);
  assert.equal(searchSettled({loading:true,rows:[['new']]},1,'new'),false);
  assert.equal(searchSettled({loading:false,rows:[['new']]},1,'new'),true);
});
test('artifact scan detects encoded fixture values', () => {
  const sample = 'example / fixture';
  assert.ok(scanText(encodeURIComponent(sample),[sample]).includes('url'));
  assert.deepEqual(scanText('clean',[sample]),[]);
});
