import { pool } from '../db.js';

let scheduleSchemaEnsured = false;
let ensurePromise = null;

export const SCHEDULE_TABLES_SQL = `
CREATE TABLE IF NOT EXISTS trainer_meetings (
  id SERIAL PRIMARY KEY,
  trainer_id INT NOT NULL REFERENCES trainers(id) ON DELETE CASCADE,
  title VARCHAR(180) NOT NULL,
  meeting_type VARCHAR(40) NOT NULL DEFAULT 'Meeting',
  meeting_date DATE NOT NULL,
  time_slot VARCHAR(80) NOT NULL DEFAULT '03:00 PM - 04:00 PM',
  mode VARCHAR(30) NOT NULL DEFAULT 'Online',
  location VARCHAR(180) NOT NULL DEFAULT 'Online',
  course VARCHAR(150) DEFAULT '',
  batch_id INT REFERENCES batches(id) ON DELETE SET NULL,
  attendees_count INT NOT NULL DEFAULT 1,
  reschedule_note TEXT DEFAULT '',
  status VARCHAR(30) NOT NULL DEFAULT 'Scheduled',
  created_by INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_trainer_meetings_trainer_date
  ON trainer_meetings(trainer_id, meeting_date ASC, id DESC);
`;

export async function ensureScheduleTables() {
  if (scheduleSchemaEnsured) return true;
  if (ensurePromise) return ensurePromise;

  ensurePromise = (async () => {
    try {
      await pool.query(SCHEDULE_TABLES_SQL);
      await pool.query(`
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app_user') THEN
            GRANT SELECT, INSERT, UPDATE, DELETE ON trainer_meetings TO crm_app_user;
            GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO crm_app_user;
          END IF;
        END
        $$;
      `).catch(() => null);
      scheduleSchemaEnsured = true;
      return true;
    } catch (err) {
      try {
        await pool.query('SELECT 1 FROM trainer_meetings LIMIT 1');
        scheduleSchemaEnsured = true;
        return true;
      } catch {
        console.warn('Schedule tables check warning:', err.message);
        return false;
      }
    } finally {
      ensurePromise = null;
    }
  })();

  return ensurePromise;
}

export function formatDateOnly(val) {
  if (!val) return '';
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  }
  try {
    const dt = new Date(val);
    if (!isNaN(dt.getTime())) {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(dt);
    }
  } catch {
    // ignore
  }
  return '';
}

export function formatTrainerMeetingRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    trainerId: row.trainer_id,
    trainerName: row.trainer_name || '',
    title: row.title,
    meetingType: row.meeting_type || 'Meeting',
    meetingDate: formatDateOnly(row.meeting_date),
    timeSlot: row.time_slot || '03:00 PM - 04:00 PM',
    mode: row.mode || 'Online',
    location: row.location || 'Online',
    course: row.course || '',
    batchId: row.batch_id || null,
    batchName: row.batch_name || '',
    attendeesCount: Number(row.attendees_count ?? 1),
    rescheduleNote: row.reschedule_note || '',
    status: row.status || 'Scheduled',
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

export function addDaysToYMD(ymd, days) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function getWeekdayIndexFromYMD(ymd) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return 0;
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
}

export function isWorkingDayYMD(ymd, workingDaysStr) {
  if (!workingDaysStr) return true;
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const currentDay = dayNames[getWeekdayIndexFromYMD(ymd)];
  const str = String(workingDaysStr).toLowerCase();

  if (str.includes('mon-fri') || str.includes('mon - fri') || str.includes('weekdays')) {
    return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].includes(currentDay);
  }
  if (str.includes('mon-sat') || str.includes('mon - sat')) {
    return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].includes(currentDay);
  }
  if (str.includes('sat-sun') || str.includes('weekend')) {
    return ['Sat', 'Sun'].includes(currentDay);
  }
  if (str.includes('daily') || str.includes('all')) {
    return true;
  }
  return str.includes(currentDay.toLowerCase());
}

export function getWeekBoundsYMD(anchorYMD) {
  const dow = getWeekdayIndexFromYMD(anchorYMD); // 0=Sun..6=Sat
  const offsetToMonday = dow === 0 ? -6 : 1 - dow;
  const weekStart = addDaysToYMD(anchorYMD, offsetToMonday);
  const weekEnd = addDaysToYMD(weekStart, 6);
  return { weekStart, weekEnd };
}

export function parseTimeSlotMinutes(timeSlot = '') {
  const match = String(timeSlot).match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!match) return 9999;
  let hr = parseInt(match[1], 10);
  const min = parseInt(match[2], 10);
  const ampm = match[3] ? match[3].toUpperCase() : '';
  if (ampm === 'PM' && hr < 12) hr += 12;
  if (ampm === 'AM' && hr === 12) hr = 0;
  return hr * 60 + min;
}
