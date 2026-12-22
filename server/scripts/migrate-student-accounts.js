import pkg from 'pg';
const { Pool } = pkg;
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env.local') });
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
  const sqlPath = path.resolve(__dirname, '../migrations/010_student_accounts.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  console.log('Applying 010_student_accounts.sql...');
  await pool.query(sql);

  const res = await pool.query('SELECT COUNT(*)::int AS count FROM student_activation_tokens');
  console.log(`Migration complete! student_activation_tokens ready (${res.rows[0].count} row(s)).`);
}

run()
  .catch((err) => {
    console.error('Migration failed:', err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
