import { config } from '../src/config.js';
import { connectDatabase, getMigrationStatus } from '../src/db.js';

const db = connectDatabase(config.dbPath, {seedDemo:false});
try {
  const versions = getMigrationStatus(db).map(row => row.version);
  console.log('SQLite initialized/migrated at:', config.dbPath);
  console.log('Migrations:', versions.join(', '));
} finally { db.close(); }
