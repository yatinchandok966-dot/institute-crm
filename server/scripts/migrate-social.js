import pkg from 'pg';
const { Pool } = pkg;
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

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
  const sqlPath = path.resolve(__dirname, '../migrations/006_social_integrations.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  console.log('Applying 006_social_integrations.sql...');
  await pool.query(sql);

  const countRes = await pool.query('SELECT COUNT(*)::int AS count FROM social_integrations');
  console.log(`Migration complete! social_integrations seeded with ${countRes.rows[0].count} platform(s).`);
}

run()
  .catch((err) => {
    console.error('Migration failed:', err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
