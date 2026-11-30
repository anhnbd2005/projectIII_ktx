import fs from 'node:fs';
import { config } from '../src/config.js';
import { connectDatabase, getMigrationStatus } from '../src/db.js';

if (!fs.existsSync(config.dbPath)) {
  console.error('Database not found. Run npm run db:init first.');
  process.exitCode = 1;
} else {
  const db = connectDatabase(config.dbPath, {seedDemo:false});
  try {
    const tableCount = db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get().n;
    console.log('SQLite:', config.dbPath);
    console.log('Tables:', tableCount);
    console.table(getMigrationStatus(db));
    for (const table of ['students','registration_rounds','applications','rooms','beds']) {
      console.log(`${table}:`, db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n);
    }
  } finally { db.close(); }
}
