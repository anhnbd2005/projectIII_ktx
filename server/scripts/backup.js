import fs from 'node:fs';
import path from 'node:path';
import { backup } from 'node:sqlite';
import { config, ROOT } from '../src/config.js';
import { connectDatabase } from '../src/db.js';

if (!fs.existsSync(config.dbPath)) {
  console.error('Database not found. No backup created.');
  process.exitCode = 1;
} else {
  const folder = path.join(ROOT, 'backups');
  fs.mkdirSync(folder, { recursive:true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(folder, `ktx-backup-${stamp}.sqlite`);
  const db = connectDatabase(config.dbPath, {seedDemo:false});
  try {
    await backup(db,target);
    console.log('Consistent SQLite backup saved:', target);
  } finally { db.close(); }
}
