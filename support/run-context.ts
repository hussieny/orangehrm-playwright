import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const API = '/web/index.php/api/v2';
export const RAW_DIR = join(fileURLToPath(new URL('../artifacts/', import.meta.url)), process.env.QA_RUN_ID || 'discovery');

function required(key: string): string {
  const value = process.env[key];
  if (!value) throw new Error('Missing environment variable: ' + key);
  return value;
}
export const adminCredentials = () => ({
  username: required('ORANGEHRM_USERNAME'), password: required('ORANGEHRM_PASSWORD')
});
export const marker = (suffix = '') => 'QA' + (process.env.QA_RUN_ID || 'discovery') + suffix;
export const username = (suffix = '') => marker(suffix).toLowerCase();
export const generated = (name: 'ESS' | 'E2E' | 'WRONG') => required('QA_SECRET_' + name);
