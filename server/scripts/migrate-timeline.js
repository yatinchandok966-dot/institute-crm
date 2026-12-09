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
  const sqlPath = path.resolve(__dirname, '../migrations/005_lead_timeline_tables.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  console.log('Applying 005_lead_timeline_tables.sql...');
  await pool.query(sql);

  // Backfill any existing __TIMELINE__: and __TIMELINE_META__: entries from lead_notes into the new tables
  const notesRes = await pool.query('SELECT * FROM lead_notes ORDER BY created_at ASC, id ASC').catch(() => ({ rows: [] }));
  let migratedMsgs = 0;
  let migratedProfiles = 0;

  for (const row of notesRes.rows) {
    const raw = String(row.note_text || '');
    if (raw.startsWith('__TIMELINE_META__:')) {
      try {
        const meta = JSON.parse(raw.slice('__TIMELINE_META__:'.length));
        await pool.query(
          `INSERT INTO lead_timeline_profiles (lead_id, urgency, category, communication_channel, updated_by, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (lead_id) DO UPDATE SET
             urgency = EXCLUDED.urgency,
             category = EXCLUDED.category,
             communication_channel = EXCLUDED.communication_channel,
             updated_by = EXCLUDED.updated_by,
             updated_at = EXCLUDED.updated_at`,
          [
            row.lead_id,
            meta.urgency || 'Medium',
            meta.category || 'Course Inquiry',
            meta.channel || 'WhatsApp',
            row.author || 'Admissions Desk',
            row.created_at || new Date(),
          ]
        );
        migratedProfiles++;
      } catch {}
    } else if (raw.startsWith('__TIMELINE__:')) {
      try {
        const c = JSON.parse(raw.slice('__TIMELINE__:'.length));
        const existingCheck = await pool.query(
          `SELECT id FROM lead_timeline_messages
           WHERE lead_id = $1 AND message = $2 AND COALESCE(subject, '') = $3 AND created_at = $4
           LIMIT 1`,
          [row.lead_id, c.message || '', c.subject || '', row.created_at]
        );
        if (existingCheck.rows.length === 0 && (c.message || c.subject)) {
          await pool.query(
            `INSERT INTO lead_timeline_messages (
               lead_id, direction, channel, subject, message, category, urgency,
               sender_name, sender_email, recipient_name, recipient_email, email_delivered, created_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
            [
              row.lead_id,
              c.direction === 'received' ? 'received' : 'sent',
              c.channel || 'WhatsApp',
              c.subject || '',
              c.message || c.subject || '',
              c.category || 'Course Inquiry',
              c.urgency || 'Medium',
              c.fromName || c.author || row.author || 'Admission Desk',
              c.fromEmail || '',
              c.toName || '',
              c.toEmail || '',
              Boolean(c.emailDelivered),
              row.created_at || new Date(),
            ]
          );
          migratedMsgs++;
        }
      } catch {}
    }
  }

  console.log(`Migration complete! Backfilled ${migratedProfiles} profile(s) and ${migratedMsgs} message(s).`);
  await pool.end();
}

run().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
