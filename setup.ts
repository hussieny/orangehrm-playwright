import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { adminCredentials, RAW_DIR } from './support/run-context';
import { scanDir, MIN } from './support/secret-scan';

export default function setup() {
  if (process.env.ALLOW_TEST_WRITES !== 'yes' || !process.env.ORANGEHRM_URL)
    throw new Error('Set ORANGEHRM_URL and ALLOW_TEST_WRITES=yes for an authorized disposable test environment.');
  const url = new URL(process.env.ORANGEHRM_URL);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash)
    throw new Error('Use an HTTPS origin or local HTTP origin without credentials or a path.');
  const { password } = adminCredentials();
  if (password.length < MIN) throw new Error('Password too short for artifact scanning.');
  mkdirSync(RAW_DIR, { recursive: true });
  const secrets = [password];
  for (const role of ['ESS', 'E2E', 'WRONG']) {
    const value = 'Qa7!' + randomBytes(8).toString('hex');
    process.env['QA_SECRET_' + role] = value;
    secrets.push(value);
  }
  return () => {
    const scan = scanDir(RAW_DIR, secrets);
    if (scan.hits.length) throw new Error('Possible secret in local artifacts. Keep files private and review them.');
  };
}
