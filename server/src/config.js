import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!match || Object.hasOwn(process.env, match[1])) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    process.env[match[1]] = value;
  }
}
loadEnvFile(path.join(ROOT, '.env'));

export const config = {
  port: Number.parseInt(process.env.KTX_PORT ?? '3001', 10),
  dbPath: path.resolve(ROOT, process.env.KTX_DATABASE || './server/data/ktx.sqlite'),
  seedDemo: process.env.SEED_DEMO === 'true',
  secureCookie: process.env.COOKIE_SECURE === 'true',
  appOrigin: process.env.APP_ORIGIN || '',
  demoAdminPassword: process.env.DEMO_ADMIN_PASSWORD || '',
  demoManagerPassword: process.env.DEMO_MANAGER_PASSWORD || '',
  demoOperationsPassword: process.env.DEMO_OPERATIONS_PASSWORD || '',
  demoStudentPassword: process.env.DEMO_STUDENT_PASSWORD || ''
};
