import { pool } from '../db.js';

let timelineSchemaEnsured = false;
let ensurePromise = null;

export const TIMELINE_TABLES_SQL = `
CREATE TABLE IF NOT EXISTS lead_timeline_profiles (
  lead_id INT PRIMARY KEY REFERENCES leads(id) ON DELETE CASCADE,
  lead_name VARCHAR(120),
  urgency VARCHAR(40) NOT NULL DEFAULT 'Medium',
  category VARCHAR(80) NOT NULL DEFAULT 'Course Inquiry',
  communication_channel VARCHAR(50) NOT NULL DEFAULT 'WhatsApp',
  last_subject VARCHAR(255),
  last_message TEXT,
  mail_sender_key VARCHAR(80),
  mail_from_name VARCHAR(120),
  mail_from_email VARCHAR(150),
  mail_to_name VARCHAR(120),
  mail_to_email VARCHAR(150),
  mail_template_id VARCHAR(40) DEFAULT 'demo',
  updated_by VARCHAR(100),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS lead_timeline_messages (
  id SERIAL PRIMARY KEY,
  lead_id INT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  direction VARCHAR(20) NOT NULL DEFAULT 'sent',
  channel VARCHAR(50) NOT NULL DEFAULT 'WhatsApp',
  subject VARCHAR(255),
  message TEXT NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT 'Course Inquiry',
  urgency VARCHAR(40) NOT NULL DEFAULT 'Medium',
  sender_name VARCHAR(120),
  sender_email VARCHAR(150),
  recipient_name VARCHAR(120),
  recipient_email VARCHAR(150),
  template_id VARCHAR(40),
  email_delivered BOOLEAN NOT NULL DEFAULT FALSE,
  delivery_provider VARCHAR(40),
  delivery_message_id VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_lead_timeline_messages_lead_id
  ON lead_timeline_messages(lead_id, created_at DESC, id DESC);
`;

export function deriveUrgencyFromPriority(priority) {
  const p = String(priority || 'Warm').toLowerCase();
  if (p === 'hot' || p === 'urgent' || p === 'high') return 'High';
  if (p === 'cold' || p === 'low') return 'Low';
  return 'Medium';
}

export function deriveDefaultChannel(leadSource) {
  const s = String(leadSource || '').toLowerCase();
  if (s.includes('instagram')) return 'Instagram';
  if (s.includes('linkedin')) return 'LinkedIn';
  if (s.includes('twitter') || s === 'x') return 'Twitter';
  if (s.includes('mail')) return 'Email';
  if (s.includes('call') || s.includes('phone')) return 'Phone Call';
  return 'WhatsApp';
}

export function inferMailTemplateId(subject) {
  const s = String(subject || '').toLowerCase();
  if (s.includes('syllabus') || s.includes('fee')) return 'syllabus';
  if (s.includes('following up') || s.includes('follow-up') || s.includes('follow up')) return 'followup';
  if (s.includes('admission')) return 'admission';
  if (s.includes('demo')) return 'demo';
  return 'demo';
}

export function deriveDefaultSender(counselor, senderNameOverride, trainers = []) {
  const preferred = String(senderNameOverride || '').trim();
  const c = String(counselor || '').trim();
  const candidate = preferred || (c && c.toLowerCase() !== 'unassigned' ? c : 'Admission Desk');
  const norm = candidate.toLowerCase();

  const matchedTrainer = (trainers || []).find(
    (t) => t && t.name && String(t.name).trim().toLowerCase() === norm
  );
  if (matchedTrainer) {
    return {
      senderKey: `staff_${matchedTrainer.id || matchedTrainer.name}`,
      fromName: String(matchedTrainer.name).trim(),
      fromEmail: matchedTrainer.email ? String(matchedTrainer.email).trim() : 'faculty@edupulse.org',
    };
  }
  if (norm === 'admission counsellor' || norm === 'admission counselor') {
    return {
      senderKey: 'role_admission_counsellor',
      fromName: 'Admission Counsellor',
      fromEmail: 'counselor@edupulse.org',
    };
  }
  if (norm === 'trainer') {
    return {
      senderKey: 'role_trainer',
      fromName: 'Trainer',
      fromEmail: 'trainer@edupulse.org',
    };
  }
  return {
    senderKey: 'role_admission_desk',
    fromName: candidate === 'Admissions Desk' ? 'Admission Desk' : candidate || 'Admission Desk',
    fromEmail: 'admissions@edupulse.org',
  };
}

export function buildLeadTimelineDefaults(leadRow, trainers = [], fallbackAuthor = 'Admission Desk') {
  const leadName = leadRow?.full_name ? String(leadRow.full_name).trim().slice(0, 120) : '';
  const leadEmail = leadRow?.email ? String(leadRow.email).trim().slice(0, 150) : '';
  const sender = deriveDefaultSender(leadRow?.assigned_counsellor, null, trainers);

  return {
    leadName,
    urgency: deriveUrgencyFromPriority(leadRow?.priority),
    category: 'Course Inquiry',
    channel: deriveDefaultChannel(leadRow?.lead_source),
    lastSubject: leadRow?.interested_course ? `${leadRow.interested_course} — Inquiry` : 'Course Inquiry',
    lastMessage: leadRow?.notes ? String(leadRow.notes).trim() : '',
    mailSenderKey: sender.senderKey,
    mailFromName: sender.fromName || fallbackAuthor,
    mailFromEmail: sender.fromEmail,
    mailToName: leadName,
    mailToEmail: leadEmail,
    mailTemplateId: 'demo',
    updatedBy: sender.fromName || fallbackAuthor,
  };
}

export async function ensureProfileForLead(executor, leadRow, trainers = []) {
  if (!leadRow || !leadRow.id) return null;
  const d = buildLeadTimelineDefaults(leadRow, trainers);
  const res = await executor.query(
    `INSERT INTO lead_timeline_profiles (
       lead_id, lead_name, urgency, category, communication_channel,
       last_subject, last_message,
       mail_sender_key, mail_from_name, mail_from_email, mail_to_name, mail_to_email, mail_template_id,
       updated_by, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, CURRENT_TIMESTAMP)
     ON CONFLICT (lead_id) DO UPDATE SET
       lead_name = COALESCE(NULLIF(lead_timeline_profiles.lead_name, ''), EXCLUDED.lead_name),
       urgency = COALESCE(NULLIF(lead_timeline_profiles.urgency, ''), EXCLUDED.urgency),
       category = COALESCE(NULLIF(lead_timeline_profiles.category, ''), EXCLUDED.category),
       communication_channel = COALESCE(NULLIF(lead_timeline_profiles.communication_channel, ''), EXCLUDED.communication_channel),
       last_subject = COALESCE(NULLIF(lead_timeline_profiles.last_subject, ''), EXCLUDED.last_subject),
       last_message = COALESCE(NULLIF(lead_timeline_profiles.last_message, ''), EXCLUDED.last_message),
       mail_sender_key = COALESCE(NULLIF(lead_timeline_profiles.mail_sender_key, ''), EXCLUDED.mail_sender_key),
       mail_from_name = COALESCE(NULLIF(lead_timeline_profiles.mail_from_name, ''), EXCLUDED.mail_from_name),
       mail_from_email = COALESCE(NULLIF(lead_timeline_profiles.mail_from_email, ''), EXCLUDED.mail_from_email),
       mail_to_name = COALESCE(NULLIF(lead_timeline_profiles.mail_to_name, ''), EXCLUDED.mail_to_name),
       mail_to_email = COALESCE(NULLIF(lead_timeline_profiles.mail_to_email, ''), EXCLUDED.mail_to_email),
       mail_template_id = COALESCE(NULLIF(lead_timeline_profiles.mail_template_id, ''), EXCLUDED.mail_template_id),
       updated_by = COALESCE(NULLIF(lead_timeline_profiles.updated_by, ''), EXCLUDED.updated_by)
     RETURNING *`,
    [
      leadRow.id,
      d.leadName,
      d.urgency,
      d.category,
      d.channel,
      d.lastSubject,
      d.lastMessage,
      d.mailSenderKey,
      d.mailFromName,
      d.mailFromEmail,
      d.mailToName,
      d.mailToEmail,
      d.mailTemplateId,
      d.updatedBy,
    ]
  );
  return res.rows[0] || null;
}

export async function syncAllLeadTimelineData(executor = pool) {
  const [leadsRes, trainersRes, notesRes, msgsRes] = await Promise.all([
    executor.query('SELECT * FROM leads ORDER BY id ASC'),
    executor.query('SELECT id, name, role, email FROM trainers ORDER BY id ASC').catch(() => ({ rows: [] })),
    executor.query('SELECT * FROM lead_notes ORDER BY created_at ASC, id ASC').catch(() => ({ rows: [] })),
    executor.query('SELECT * FROM lead_timeline_messages ORDER BY created_at DESC, id DESC').catch(() => ({ rows: [] })),
  ]);

  const trainers = trainersRes.rows || [];
  const leadById = new Map((leadsRes.rows || []).map((l) => [Number(l.id), l]));

  let backfilledMsgs = 0;
  let updatedMsgs = 0;

  // 1. Ensure any legacy __TIMELINE__: notes exist in lead_timeline_messages
  for (const row of notesRes.rows || []) {
    const raw = String(row.note_text || '');
    if (!raw.startsWith('__TIMELINE__:')) continue;
    try {
      const c = JSON.parse(raw.slice('__TIMELINE__:'.length));
      const leadRow = leadById.get(Number(row.lead_id));
      const sender = deriveDefaultSender(leadRow?.assigned_counsellor, c.fromName || c.author || row.author, trainers);
      const exists = await executor.query(
        `SELECT id FROM lead_timeline_messages
         WHERE lead_id = $1 AND message = $2 AND COALESCE(subject, '') = $3 AND created_at = $4
         LIMIT 1`,
        [row.lead_id, c.message || c.subject || '', c.subject || '', row.created_at]
      );
      if (exists.rows.length === 0 && (c.message || c.subject)) {
        await executor.query(
          `INSERT INTO lead_timeline_messages (
             lead_id, direction, channel, subject, message, category, urgency,
             sender_name, sender_email, recipient_name, recipient_email, template_id,
             email_delivered, delivery_provider, created_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
          [
            row.lead_id,
            c.direction === 'received' ? 'received' : 'sent',
            c.channel || 'WhatsApp',
            c.subject || '',
            c.message || c.subject || '',
            c.category || 'Course Inquiry',
            c.urgency || 'Medium',
            c.fromName || c.author || sender.fromName,
            c.fromEmail || sender.fromEmail,
            c.toName || leadRow?.full_name || '',
            c.toEmail || leadRow?.email || '',
            c.templateId || inferMailTemplateId(c.subject),
            Boolean(c.emailDelivered),
            c.emailDelivered ? 'smtp' : 'none',
            row.created_at || new Date(),
          ]
        );
        backfilledMsgs++;
      }
    } catch {}
  }

  // 2. Backfill blank/null fields on existing lead_timeline_messages rows
  const latestMsgsRes = await executor.query('SELECT * FROM lead_timeline_messages ORDER BY created_at DESC, id DESC');
  const latestMsgByLead = new Map();
  for (const m of latestMsgsRes.rows || []) {
    if (!latestMsgByLead.has(Number(m.lead_id))) {
      latestMsgByLead.set(Number(m.lead_id), m);
    }
    const leadRow = leadById.get(Number(m.lead_id));
    if (!leadRow) continue;
    const sender = deriveDefaultSender(leadRow.assigned_counsellor, m.sender_name, trainers);
    const needsFill =
      !String(m.sender_email || '').trim() ||
      !String(m.recipient_name || '').trim() ||
      !String(m.recipient_email || '').trim() ||
      !String(m.template_id || '').trim() ||
      !String(m.delivery_provider || '').trim();
    if (needsFill) {
      await executor.query(
        `UPDATE lead_timeline_messages
         SET sender_name = COALESCE(NULLIF(sender_name, ''), $2),
             sender_email = COALESCE(NULLIF(sender_email, ''), $3),
             recipient_name = COALESCE(NULLIF(recipient_name, ''), $4),
             recipient_email = COALESCE(NULLIF(recipient_email, ''), $5),
             template_id = COALESCE(NULLIF(template_id, ''), $6),
             delivery_provider = COALESCE(NULLIF(delivery_provider, ''), $7)
         WHERE id = $1`,
        [
          m.id,
          sender.fromName,
          sender.fromEmail,
          leadRow.full_name || '',
          leadRow.email || '',
          inferMailTemplateId(m.subject),
          m.email_delivered ? 'smtp' : 'none',
        ]
      );
      updatedMsgs++;
    }
  }

  // 3. Index latest __TIMELINE_META__: per lead
  const latestMetaByLead = new Map();
  for (const row of notesRes.rows || []) {
    const raw = String(row.note_text || '');
    if (!raw.startsWith('__TIMELINE_META__:')) continue;
    try {
      const meta = JSON.parse(raw.slice('__TIMELINE_META__:'.length));
      latestMetaByLead.set(Number(row.lead_id), { meta, row });
    } catch {}
  }

  // 4. Upsert complete lead_timeline_profiles for EVERY lead in leads
  let syncedProfiles = 0;
  for (const leadRow of leadsRes.rows || []) {
    const d = buildLeadTimelineDefaults(leadRow, trainers);
    const metaEntry = latestMetaByLead.get(Number(leadRow.id));
    const latestMsg = latestMsgByLead.get(Number(leadRow.id)) || msgsRes.rows.find((m) => Number(m.lead_id) === Number(leadRow.id));
    const msgSender = latestMsg
      ? deriveDefaultSender(leadRow.assigned_counsellor, latestMsg.sender_name, trainers)
      : { senderKey: d.mailSenderKey, fromName: d.mailFromName, fromEmail: d.mailFromEmail };

    const urgency = metaEntry?.meta?.urgency || latestMsg?.urgency || d.urgency;
    const category = metaEntry?.meta?.category || latestMsg?.category || d.category;
    const channel = metaEntry?.meta?.channel || d.channel;
    const lastSubject = latestMsg?.subject || d.lastSubject;
    const lastMessage = latestMsg?.message || d.lastMessage;
    const templateId = latestMsg?.template_id || inferMailTemplateId(lastSubject) || d.mailTemplateId;
    const updatedBy = metaEntry?.row?.author || msgSender.fromName || d.updatedBy;

    await executor.query(
      `INSERT INTO lead_timeline_profiles (
         lead_id, lead_name, urgency, category, communication_channel,
         last_subject, last_message,
         mail_sender_key, mail_from_name, mail_from_email, mail_to_name, mail_to_email, mail_template_id,
         updated_by, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, CURRENT_TIMESTAMP)
       ON CONFLICT (lead_id) DO UPDATE SET
         lead_name = COALESCE(NULLIF(lead_timeline_profiles.lead_name, ''), EXCLUDED.lead_name),
         urgency = COALESCE(NULLIF(lead_timeline_profiles.urgency, ''), EXCLUDED.urgency),
         category = COALESCE(NULLIF(lead_timeline_profiles.category, ''), EXCLUDED.category),
         communication_channel = COALESCE(NULLIF(lead_timeline_profiles.communication_channel, ''), EXCLUDED.communication_channel),
         last_subject = COALESCE(NULLIF(lead_timeline_profiles.last_subject, ''), EXCLUDED.last_subject),
         last_message = COALESCE(NULLIF(lead_timeline_profiles.last_message, ''), EXCLUDED.last_message),
         mail_sender_key = COALESCE(NULLIF(lead_timeline_profiles.mail_sender_key, ''), EXCLUDED.mail_sender_key),
         mail_from_name = COALESCE(NULLIF(lead_timeline_profiles.mail_from_name, ''), EXCLUDED.mail_from_name),
         mail_from_email = COALESCE(NULLIF(lead_timeline_profiles.mail_from_email, ''), EXCLUDED.mail_from_email),
         mail_to_name = COALESCE(NULLIF(lead_timeline_profiles.mail_to_name, ''), EXCLUDED.mail_to_name),
         mail_to_email = COALESCE(NULLIF(lead_timeline_profiles.mail_to_email, ''), EXCLUDED.mail_to_email),
         mail_template_id = COALESCE(NULLIF(lead_timeline_profiles.mail_template_id, ''), EXCLUDED.mail_template_id),
         updated_by = COALESCE(NULLIF(lead_timeline_profiles.updated_by, ''), EXCLUDED.updated_by)`,
      [
        leadRow.id,
        d.leadName,
        urgency,
        category,
        channel,
        lastSubject,
        lastMessage,
        msgSender.senderKey,
        msgSender.fromName,
        msgSender.fromEmail,
        d.mailToName,
        d.mailToEmail,
        templateId,
        updatedBy,
      ]
    );
    syncedProfiles++;
  }

  return { syncedProfiles, backfilledMsgs, updatedMsgs };
}

export async function ensureTimelineTables() {
  if (timelineSchemaEnsured) return true;
  if (ensurePromise) return ensurePromise;

  ensurePromise = (async () => {
    try {
      await pool.query(TIMELINE_TABLES_SQL);
      await pool.query(`
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app_user') THEN
            GRANT SELECT, INSERT, UPDATE, DELETE ON lead_timeline_profiles, lead_timeline_messages TO crm_app_user;
            GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO crm_app_user;
          END IF;
        END
        $$;
      `).catch(() => null);
      timelineSchemaEnsured = true;
      return true;
    } catch (err) {
      // Check if tables already exist (e.g., running as crm_app_user without DDL privileges)
      try {
        await pool.query('SELECT 1 FROM lead_timeline_profiles LIMIT 1');
        await pool.query('SELECT 1 FROM lead_timeline_messages LIMIT 1');
        timelineSchemaEnsured = true;
        return true;
      } catch {
        console.warn('Timeline tables check warning:', err.message);
        return false;
      }
    } finally {
      ensurePromise = null;
    }
  })();

  return ensurePromise;
}
