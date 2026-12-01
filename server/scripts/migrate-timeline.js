import pkg from 'pg';
const { Pool } = pkg;
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { syncAllLeadTimelineData } from '../utils/timelineTables.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const connUrl = process.env.DATABASE_URL_ADMIN || process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED;
if (!connUrl) {
  console.error('Missing DATABASE_URL_ADMIN / DATABASE_URL');
  process.exit(1);
}

const pool = new Pool({
  connectionString: connUrl,
  ssl: connUrl.includes('neon.tech') ? { rejectUnauthorized: true } : false,
});

async function run() {
  const sqlPath = path.resolve(__dirname, '../migrations/005_lead_timeline_tables.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  console.log('Applying 005_lead_timeline_tables.sql...');
  await pool.query(sql);

  const { syncedProfiles, backfilledMsgs, updatedMsgs } = await syncAllLeadTimelineData(pool);

  console.log(
    `Migration complete! Synced ${syncedProfiles} lead profile(s), inserted ${backfilledMsgs} legacy message(s), and enriched ${updatedMsgs} message row(s).`
  );
  await pool.end();
}

run().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
