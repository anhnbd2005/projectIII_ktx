import fs from 'node:fs';
import { config } from '../src/config.js';
import { connectDatabase } from '../src/db.js';

if (!fs.existsSync(config.dbPath)) {
  console.error('Database not found. Run npm run db:init first.');
  process.exitCode = 1;
} else {
  const db = connectDatabase(config.dbPath, {seedDemo:false});
  try {
    const integrity = db.prepare('PRAGMA integrity_check').all();
    const foreign = db.prepare('PRAGMA foreign_key_check').all();
    const good = integrity.length === 1 && integrity[0].integrity_check === 'ok' && foreign.length === 0;
    console.log('Integrity:', JSON.stringify(integrity));
    console.log('Foreign-key violations:', foreign.length);
    if (!good) process.exitCode = 1;
    else console.log('Database check passed.');
  } finally { db.close(); }
}
