import { config } from '../src/config.js';
import { connectDatabase, seedAllocationDemoData } from '../src/db.js';

const db = connectDatabase(config.dbPath, {...config, seedDemo:true});
try {
  seedAllocationDemoData(db);
  console.log('Demo seed checked. Accounts:', db.prepare('SELECT COUNT(*) n FROM accounts').get().n);
  console.log('Existing accounts/data are not overwritten.');
} finally { db.close(); }
