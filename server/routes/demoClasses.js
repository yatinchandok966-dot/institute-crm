import express from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireAuth, requireRole, requireCsrf } from '../middleware/auth.js';
import { intIdParamSchema, validateBody, validateParams } from '../middleware/validate.js';
import { recordAudit } from '../utils/audit.js';
import { ensureDemoTables, resolveEffectiveTrainerId } from '../utils/demoTables.js';
import { createNotification, notifyStudent } from '../notificationHelper.js';
import { sendDemoLifecycleEmail, sendTrainerDemoScheduledEmail, isDeliverableEmail } from '../services/emailService.js';

async function notifyTrainerAboutDemo({ demoClass, eventType = 'assigned', endTime12h = '' }) {
  try {
    let trainerRow = null;
    if (demoClass.trainerId) {
      const tr = await pool.query('SELECT id, name, email FROM trainers WHERE id = $1 LIMIT 1', [
        demoClass.trainerId,
      ]);
      trainerRow = tr.rows[0] || null;
    } else if (demoClass.trainerName && demoClass.trainerName !== 'Unassigned') {
      const tr = await pool.query(
        'SELECT id, name, email FROM trainers WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) LIMIT 1',
        [demoClass.trainerName]
      );
      trainerRow = tr.rows[0] || null;
    }
    const resolvedTrainerId = trainerRow?.id || demoClass.trainerId || null;
    if (!resolvedTrainerId) return;

    const titleMap = {
      assigned: `New Demo Assigned: ${demoClass.leadName} (${demoClass.demoCode})`,
      reassigned: `Demo Assigned to You: ${demoClass.leadName} (${demoClass.demoCode})`,
      rescheduled: `Demo Rescheduled: ${demoClass.leadName} (${demoClass.demoCode})`,
      cancelled: `Demo Cancelled: ${demoClass.leadName} (${demoClass.demoCode})`,
    };

    await createNotification({
      type: 'demo_assigned',
      title: titleMap[eventType] || titleMap.assigned,
      description: `${demoClass.interestedCourse || 'Course Demo'} on ${demoClass.demoDate} at ${demoClass.demoTime} • Counsellor: ${demoClass.assignedCounsellor}`,
      category: 'Demo Classes',
      related_id: demoClass.id,
      entity_type: 'demo_class',
      event_key: `trainer_demo_${eventType}:${demoClass.id}:${resolvedTrainerId}:${demoClass.demoDate}:${demoClass.startTime}`,
      metadata: {
        targetRole: 'trainer',
        trainerId: String(resolvedTrainerId),
        trainerName: trainerRow?.name || demoClass.trainerName,
        demoId: demoClass.id,
        demoCode: demoClass.demoCode,
        leadId: demoClass.leadId,
        assignedCounsellor: demoClass.assignedCounsellor,
      },
    }).catch(() => null);

    if (eventType !== 'cancelled' && isDeliverableEmail(trainerRow?.email)) {
      await sendTrainerDemoScheduledEmail({
        toEmail: trainerRow.email,
        trainerName: trainerRow.name || demoClass.trainerName,
        leadName: demoClass.leadName,
        interestedCourse: demoClass.interestedCourse,
        counselorName: demoClass.assignedCounsellor,
        demoDate: demoClass.demoDate,
        timeSlot: endTime12h ? `${demoClass.demoTime} - ${endTime12h}` : demoClass.demoTime,
        demoMode: demoClass.demoMode,
        locationOrLink: demoClass.meetingLocation || [demoClass.classroom, demoClass.branch].filter(Boolean).join(', '),
        interestLevel: demoClass.interestLevel,
        demoId: demoClass.id,
      }).catch(() => null);
    }
  } catch {
    // non-fatal
  }
}

const demoClassesRouter = express.Router();

const dateStrOrEmpty = z
  .string()
  .trim()
  .refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Expected YYYY-MM-DD date')
  .optional()
  .nullable();

const createDemoSchema = z.object({
  leadId: z.coerce.number().int().positive().optional().nullable(),
  leadName: z.string().trim().min(1, 'Lead name is required').max(150),
  leadPhone: z.string().trim().max(30).optional().default(''),
  leadEmail: z.string().trim().max(150).optional().default(''),
  interestedCourse: z.string().trim().max(150).optional().default(''),
  assignedCounsellor: z.string().trim().max(120).optional().default('Admissions Desk'),
  trainerId: z.coerce.number().int().positive().optional().nullable(),
  trainerName: z.string().trim().max(120).optional().default('Unassigned'),
  demoDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Demo date (YYYY-MM-DD) is required'),
  startTime: z.string().trim().max(20).optional().default('11:00'),
  endTime: z.string().trim().max(20).optional().default(''),
  durationMinutes: z.coerce.number().int().min(15).max(480).optional().default(60),
  demoMode: z.enum(['Online', 'Offline']).optional().default('Online'),
  sessionType: z.enum(['Individual', 'Group']).optional().default('Individual'),
  meetingLocation: z.string().trim().max(255).optional().default(''),
  classroom: z.string().trim().max(100).optional().default(''),
  branch: z.string().trim().max(100).optional().default(''),
  capacity: z.coerce.number().int().min(1).max(500).optional().default(1),
  demoTopic: z.string().trim().max(200).optional().default(''),
  instructions: z.string().trim().max(2000).optional().default(''),
  remarks: z.string().trim().max(2000).optional().default(''),
  interestLevel: z.enum(['Hot', 'Warm', 'Cold']).optional().default('Warm'),
  recommendedCourse: z.string().trim().max(150).optional().default(''),
  nextFollowUpDate: dateStrOrEmpty,
  batchTransferRequest: z.boolean().optional().default(false),
  batchTransferNotes: z.string().trim().max(500).optional().default(''),
  trainerFeedback: z.string().trim().max(2000).optional().default(''),
  admissionStatus: z
    .enum(['Pending', 'Converted', 'Follow-Up Required', 'Lost Lead'])
    .optional()
    .default('Pending'),
  students: z
    .array(
      z.object({
        leadId: z.coerce.number().int().positive().optional().nullable(),
        leadName: z.string().trim().min(1).max(150),
        leadPhone: z.string().trim().max(30).optional().default(''),
        leadEmail: z.string().trim().max(150).optional().default(''),
      })
    )
    .optional(),
});

const trainerFeedbackSchema = z.object({
  interestLevel: z.enum(['Hot', 'Warm', 'Cold']).optional().default('Warm'),
  knowledgeLevel: z.enum(['Beginner', 'Intermediate', 'Advanced']).optional().default('Beginner'),
  trainerFeedback: z.string().trim().min(2, 'Trainer feedback is required').max(2000),
  recommendedCourse: z.string().trim().max(150).optional().default(''),
  nextFollowUpDate: dateStrOrEmpty,
  batchTransferRequest: z.boolean().optional().default(false),
  batchTransferNotes: z.string().trim().max(500).optional().default(''),
  demoStatus: z
    .enum(['Scheduled', 'Completed', 'Rescheduled', 'No Show', 'Cancelled'])
    .optional()
    .default('Completed'),
  attendanceStatus: z.enum(['Pending', 'Present', 'Absent', 'Late']).optional(),
});

const attendanceSchema = z.object({
  attendanceStatus: z.enum(['Pending', 'Present', 'Absent', 'Late']),
});

const rescheduleRequestSchema = z.object({
  requestedDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Requested date (YYYY-MM-DD) is required'),
  requestedTime: z.string().trim().min(1, 'Requested time is required').max(40),
  reason: z.string().trim().min(2, 'Reason is required').max(500),
});

const adminUpdateDemoSchema = z.object({
  leadId: z.coerce.number().int().positive().optional().nullable(),
  leadName: z.string().trim().min(1).max(150).optional(),
  leadPhone: z.string().trim().max(30).optional(),
  leadEmail: z.string().trim().max(150).optional(),
  interestedCourse: z.string().trim().max(150).optional(),
  assignedCounsellor: z.string().trim().max(120).optional(),
  trainerId: z.coerce.number().int().positive().optional().nullable(),
  trainerName: z.string().trim().max(120).optional(),
  demoDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  startTime: z.string().trim().max(20).optional(),
  endTime: z.string().trim().max(20).optional(),
  durationMinutes: z.coerce.number().int().min(15).max(480).optional(),
  demoMode: z.enum(['Online', 'Offline']).optional(),
  sessionType: z.enum(['Individual', 'Group']).optional(),
  meetingLocation: z.string().trim().max(255).optional(),
  classroom: z.string().trim().max(100).optional(),
  branch: z.string().trim().max(100).optional(),
  capacity: z.coerce.number().int().min(1).max(500).optional(),
  demoTopic: z.string().trim().max(200).optional(),
  instructions: z.string().trim().max(2000).optional(),
  remarks: z.string().trim().max(2000).optional(),
  demoStatus: z.enum(['Scheduled', 'Completed', 'Rescheduled', 'No Show', 'Cancelled']).optional(),
  attendanceStatus: z.enum(['Pending', 'Present', 'Absent', 'Late']).optional(),
  interestLevel: z.enum(['Hot', 'Warm', 'Cold']).optional(),
  knowledgeLevel: z.enum(['Beginner', 'Intermediate', 'Advanced']).optional(),
  trainerFeedback: z.string().trim().max(2000).optional(),
  recommendedCourse: z.string().trim().max(150).optional(),
  nextFollowUpDate: dateStrOrEmpty,
  batchTransferRequest: z.boolean().optional(),
  batchTransferNotes: z.string().trim().max(500).optional(),
  admissionStatus: z.enum(['Pending', 'Converted', 'Follow-Up Required', 'Lost Lead']).optional(),
  cancellationReason: z.string().trim().max(500).optional(),
  rescheduleRequested: z.boolean().optional(),
});

function formatDateOnly(val) {
  if (!val) return '';
  if (typeof val === 'string') return val.slice(0, 10);
  try {
    return new Date(val).toISOString().slice(0, 10);
  } catch {
    return '';
  }
}

export function parseTimeToMinutes(timeStr) {
  const raw = String(timeStr || '').trim();
  if (!raw) return null;
  const m12 = raw.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (m12) {
    let hh = Number(m12[1]);
    const mm = Number(m12[2]);
    const ap = m12[3].toUpperCase();
    if (hh < 1 || hh > 12 || mm < 0 || mm > 59) return null;
    if (ap === 'PM' && hh < 12) hh += 12;
    if (ap === 'AM' && hh === 12) hh = 0;
    return hh * 60 + mm;
  }
  const m24 = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (m24) {
    const hh = Number(m24[1]);
    const mm = Number(m24[2]);
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
    return hh * 60 + mm;
  }
  return null;
}

export function minutesToHHMM(min) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(min)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function formatMinutes12h(min) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(min)));
  const hh24 = Math.floor(clamped / 60);
  const mm = clamped % 60;
  const ap = hh24 >= 12 ? 'PM' : 'AM';
  const hh12 = hh24 % 12 === 0 ? 12 : hh24 % 12;
  return `${String(hh12).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${ap}`;
}

export function computeTimeWindow(startTime, endTime = '', durationMinutes = 60) {
  const startMin = parseTimeToMinutes(startTime) ?? 11 * 60;
  let endMin = parseTimeToMinutes(endTime);
  let duration = Number(durationMinutes) || 60;

  if (endMin !== null && endMin > startMin) {
    duration = endMin - startMin;
  } else {
    duration = Math.max(15, Math.min(480, duration));
    endMin = Math.min(23 * 60 + 59, startMin + duration);
  }

  return {
    startMin,
    endMin,
    startTime: minutesToHHMM(startMin),
    endTime: minutesToHHMM(endMin),
    displayTime: formatMinutes12h(startMin),
    durationMinutes: duration,
  };
}

export function findDemoSchedulingConflicts(existingDemosOnDate = [], candidate) {
  if (!candidate || candidate.demoStatus === 'Cancelled') return null;

  const candWin = computeTimeWindow(candidate.startTime, candidate.endTime, candidate.durationMinutes);
  const candPhone10 = String(candidate.leadPhone || '').replace(/\D/g, '').slice(-10);
  const candEmail = String(candidate.leadEmail || '').trim().toLowerCase();
  const candTrainerName = String(candidate.trainerName || '').trim().toLowerCase();
  const candRoom = String(candidate.classroom || '').trim().toLowerCase();
  const candBranch = String(candidate.branch || '').trim().toLowerCase();

  for (const row of existingDemosOnDate) {
    if (!row) continue;
    if (candidate.id && Number(row.id) === Number(candidate.id)) continue;
    if (row.demo_status === 'Cancelled') continue;

    const rowWin = computeTimeWindow(
      row.start_time || row.demo_time,
      row.end_time,
      row.duration_minutes || 60
    );

    const overlaps = candWin.startMin < rowWin.endMin && rowWin.startMin < candWin.endMin;
    if (!overlaps) continue;

    const slotLabel = `${formatMinutes12h(rowWin.startMin)} - ${formatMinutes12h(rowWin.endMin)}`;
    const codeLabel = row.demo_code || `#${row.id}`;

    // 1. Trainer Conflict
    const sameTrainerById =
      candidate.trainerId && row.trainer_id && Number(candidate.trainerId) === Number(row.trainer_id);
    const sameTrainerByName =
      candTrainerName &&
      candTrainerName !== 'unassigned' &&
      String(row.trainer_name || '').trim().toLowerCase() === candTrainerName;

    if (sameTrainerById || sameTrainerByName) {
      return {
        conflictType: 'trainer',
        error: `Trainer conflict: ${row.trainer_name} already has ${codeLabel} (${row.lead_name}) from ${slotLabel}.`,
      };
    }

    // 2. Student / Lead Conflict
    const sameLeadById =
      candidate.leadId && row.lead_id && Number(candidate.leadId) === Number(row.lead_id);
    const rowEmail = String(row.lead_email || '').trim().toLowerCase();
    const sameLeadByEmail = Boolean(candEmail && rowEmail && candEmail === rowEmail);
    const rowPhone10 = String(row.lead_phone || '').replace(/\D/g, '').slice(-10);
    const sameLeadByPhone = Boolean(candPhone10.length >= 10 && rowPhone10 === candPhone10);

    if (sameLeadById || sameLeadByEmail || sameLeadByPhone) {
      return {
        conflictType: 'student',
        error: `Student conflict: ${row.lead_name} already has ${codeLabel} scheduled from ${slotLabel}.`,
      };
    }

    // 3. Classroom Conflict (Offline demos)
    if (candidate.demoMode === 'Offline' && row.demo_mode === 'Offline' && candRoom) {
      const rowRoom = String(row.classroom || '').trim().toLowerCase();
      const rowBranch = String(row.branch || '').trim().toLowerCase();
      const sameBranch = !candBranch || !rowBranch || candBranch === rowBranch;
      if (rowRoom && rowRoom === candRoom && sameBranch) {
        return {
          conflictType: 'classroom',
          error: `Classroom conflict: "${row.classroom}" is already booked for ${codeLabel} from ${slotLabel}.`,
        };
      }
    }
  }

  return null;
}

export function serializeDemoClass(row) {
  const startHHMM = row.start_time || minutesToHHMM(parseTimeToMinutes(row.demo_time) ?? 11 * 60);
  const endHHMM =
    row.end_time ||
    computeTimeWindow(startHHMM, '', row.duration_minutes || 60).endTime;

  return {
    id: row.id,
    demoCode: row.demo_code || `DEMO-${new Date().getFullYear()}-${String(row.id).padStart(4, '0')}`,
    leadId: row.lead_id || null,
    leadName: row.lead_name || '',
    leadPhone: row.lead_phone || '',
    leadEmail: row.lead_email || '',
    interestedCourse: row.interested_course || '',
    assignedCounsellor: row.assigned_counsellor || 'Admissions Desk',
    trainerId: row.trainer_id || null,
    trainerName: row.trainer_name || 'Unassigned',
    demoDate: formatDateOnly(row.demo_date),
    demoTime: row.demo_time || formatMinutes12h(parseTimeToMinutes(startHHMM) ?? 11 * 60),
    startTime: startHHMM,
    endTime: endHHMM,
    durationMinutes: Number(row.duration_minutes || 60),
    demoMode: row.demo_mode || 'Online',
    sessionType: row.session_type || 'Individual',
    meetingLocation: row.meeting_location || '',
    classroom: row.classroom || '',
    branch: row.branch || '',
    capacity: Number(row.capacity || 1),
    demoTopic: row.demo_topic || '',
    instructions: row.instructions || '',
    remarks: row.remarks || '',
    demoStatus: row.demo_status || 'Scheduled',
    attendanceStatus: row.attendance_status || 'Pending',
    attendanceMarkedAt: row.attendance_marked_at ? new Date(row.attendance_marked_at).toISOString() : null,
    attendanceMarkedBy: row.attendance_marked_by || '',
    interestLevel: row.interest_level || 'Warm',
    knowledgeLevel: row.knowledge_level || 'Beginner',
    trainerFeedback: row.trainer_feedback || '',
    recommendedCourse: row.recommended_course || '',
    nextFollowUpDate: formatDateOnly(row.next_follow_up_date),
    batchTransferRequest: Boolean(row.batch_transfer_request),
    batchTransferNotes: row.batch_transfer_notes || '',
    rescheduleRequested: Boolean(row.reschedule_requested),
    rescheduleRequestedDate: formatDateOnly(row.reschedule_requested_date),
    rescheduleRequestedTime: row.reschedule_requested_time || '',
    rescheduleReason: row.reschedule_reason || '',
    admissionStatus: row.admission_status || 'Pending',
    cancellationReason: row.cancellation_reason || '',
    feedbackSubmittedAt: row.feedback_submitted_at ? new Date(row.feedback_submitted_at).toISOString() : null,
    feedbackByName: row.feedback_by_name || '',
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

export function isTrainerAssignedToDemo(user, demoRow, resolvedTrainerId = null) {
  if (!user || user.role !== 'trainer') return true;
  const effectiveTrainerId = resolvedTrainerId ?? user.trainer_id ?? null;
  if (effectiveTrainerId != null && demoRow.trainer_id != null) {
    return Number(effectiveTrainerId) === Number(demoRow.trainer_id);
  }
  const uName = String(user.name || '').trim().toLowerCase();
  const dTrainer = String(demoRow.trainer_name || '').trim().toLowerCase();
  return Boolean(uName && dTrainer && uName === dTrainer);
}

async function logDemoActivity(demoId, actionType, user, details, metadata = {}) {
  try {
    await pool.query(
      `INSERT INTO demo_activity_logs (demo_id, action_type, actor_name, actor_role, details, metadata)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        demoId,
        actionType,
        user?.name || 'System',
        user?.role || 'system',
        details,
        JSON.stringify(metadata || {}),
      ]
    );
  } catch (err) {
    console.warn('Demo activity log warning:', err.message);
  }
}

demoClassesRouter.use(requireAuth, requireRole('director', 'superadmin', 'counselor', 'trainer'), requireCsrf);

// GET all demo classes + recent activity logs
demoClassesRouter.get('/', async (req, res) => {
  try {
    await ensureDemoTables();
    const isTrainer = req.user?.role === 'trainer';

    let sql = `SELECT * FROM demo_classes`;
    const params = [];

    if (isTrainer) {
      const effectiveTrainerId = await resolveEffectiveTrainerId(req.user);
      if (effectiveTrainerId != null) {
        sql += ` WHERE (trainer_id = $1 OR ($2::text <> '' AND LOWER(TRIM(trainer_name)) = LOWER(TRIM($2))))`;
        params.push(Number(effectiveTrainerId), String(req.user?.name || ''));
      } else {
        sql += ` WHERE LOWER(TRIM(trainer_name)) = LOWER(TRIM($1))`;
        params.push(String(req.user?.name || ''));
      }
    }

    sql += ` ORDER BY demo_date DESC, start_time DESC, id DESC`;
    const result = await pool.query(sql, params);
    const demoClasses = result.rows.map(serializeDemoClass);

    const demoIds = demoClasses.map((d) => d.id);
    let activityLogs = [];
    if (demoIds.length > 0) {
      const actRes = await pool
        .query(
          `SELECT a.*, d.demo_code, d.lead_name
           FROM demo_activity_logs a
           JOIN demo_classes d ON a.demo_id = d.id
           WHERE a.demo_id = ANY($1::int[])
           ORDER BY a.created_at DESC, a.id DESC
           LIMIT 100`,
          [demoIds]
        )
        .catch(() => ({ rows: [] }));
      activityLogs = actRes.rows.map((r) => ({
        id: r.id,
        demoId: r.demo_id,
        demoCode: r.demo_code,
        leadName: r.lead_name,
        actionType: r.action_type,
        actorName: r.actor_name,
        actorRole: r.actor_role,
        details: r.details,
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
      }));
    }

    let counsellorNotifications = [];
    if (!isTrainer) {
      const notifRes = await pool
        .query(
          `SELECT id, type, title, description, category, related_id, read_at, metadata, created_at
           FROM notifications
           WHERE entity_type = 'demo_class'
             AND COALESCE(deleted, FALSE) = FALSE
           ORDER BY created_at DESC, id DESC
           LIMIT 50`
        )
        .catch(() => ({ rows: [] }));
      counsellorNotifications = notifRes.rows.map((n) => ({
        id: n.id,
        title: n.title,
        description: n.description,
        readAt: n.read_at ? new Date(n.read_at).toISOString() : null,
        metadata: n.metadata || {},
        createdAt: n.created_at ? new Date(n.created_at).toISOString() : null,
      }));
    }

    return res.json({
      success: true,
      demoClasses,
      activityLogs,
      counsellorNotifications,
    });
  } catch (err) {
    console.error('Load demo classes error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load demo classes' });
  }
});

// GET trainer availability for a specific date (YYYY-MM-DD)
demoClassesRouter.get('/availability', async (req, res) => {
  try {
    await ensureDemoTables();
    const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || ''))
      ? String(req.query.date)
      : new Date().toISOString().slice(0, 10);

    const isTrainer = req.user?.role === 'trainer';
    const effectiveTrainerId = isTrainer ? await resolveEffectiveTrainerId(req.user) : null;
    const trainerNameNorm = String(req.user?.name || '').trim().toLowerCase();

    const [trainersRes, demosRes] = await Promise.all([
      pool.query('SELECT id, name, department, status FROM trainers ORDER BY name ASC'),
      pool.query(
        `SELECT id, demo_code, lead_name, interested_course, trainer_id, trainer_name,
                demo_date, demo_time, start_time, end_time, duration_minutes, demo_mode, classroom, branch, demo_status
         FROM demo_classes
         WHERE demo_date = $1::date AND demo_status <> 'Cancelled'
         ORDER BY start_time ASC`,
        [dateStr]
      ),
    ]);

    const visibleTrainerRows = isTrainer
      ? trainersRes.rows.filter(
          (t) =>
            (effectiveTrainerId && Number(t.id) === Number(effectiveTrainerId)) ||
            (trainerNameNorm && String(t.name || '').trim().toLowerCase() === trainerNameNorm)
        )
      : trainersRes.rows;

    const trainers = visibleTrainerRows.map((t) => {
      const bookedSlots = demosRes.rows
        .filter(
          (d) =>
            (d.trainer_id && Number(d.trainer_id) === Number(t.id)) ||
            String(d.trainer_name || '').trim().toLowerCase() === String(t.name || '').trim().toLowerCase()
        )
        .map((d) => ({
          id: d.id,
          demoCode: d.demo_code || `DEMO-${d.id}`,
          leadName: d.lead_name,
          course: d.interested_course,
          startTime: d.start_time || '11:00',
          endTime: d.end_time || '12:00',
          demoMode: d.demo_mode,
          demoStatus: d.demo_status,
        }));
      return {
        id: t.id,
        name: t.name,
        department: t.department || 'Faculty',
        status: t.status || 'Active',
        bookedSlots,
      };
    });

    return res.json({ success: true, date: dateStr, trainers });
  } catch (err) {
    console.error('Demo availability error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load trainer availability' });
  }
});

// GET activity history for a single demo
demoClassesRouter.get('/:id/activity', validateParams(intIdParamSchema), async (req, res) => {
  const { id } = req.validatedParams;
  try {
    await ensureDemoTables();
    const dRes = await pool.query('SELECT * FROM demo_classes WHERE id = $1 LIMIT 1', [id]);
    const demoRow = dRes.rows[0];
    if (!demoRow) return res.status(404).json({ success: false, error: 'Demo class not found' });
    if (!isTrainerAssignedToDemo(req.user, demoRow)) {
      return res.status(403).json({ success: false, error: 'Forbidden' });
    }
    const actRes = await pool.query(
      'SELECT * FROM demo_activity_logs WHERE demo_id = $1 ORDER BY created_at DESC, id DESC',
      [id]
    );
    return res.json({
      success: true,
      activities: actRes.rows.map((r) => ({
        id: r.id,
        actionType: r.action_type,
        actorName: r.actor_name,
        actorRole: r.actor_role,
        details: r.details,
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
      })),
    });
  } catch (err) {
    console.error('Demo activity fetch error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to fetch demo activity' });
  }
});

// POST schedule / assign a new demo class (Counsellor / Admin only)
demoClassesRouter.post(
  '/',
  requireRole('director', 'superadmin', 'counselor'),
  validateBody(createDemoSchema),
  async (req, res) => {
    const b = req.validatedBody;
    try {
      await ensureDemoTables();

      let resolvedTrainerName = b.trainerName || 'Unassigned';
      if (b.trainerId) {
        const tRes = await pool.query('SELECT name FROM trainers WHERE id = $1 LIMIT 1', [b.trainerId]);
        if (tRes.rows[0]?.name) resolvedTrainerName = tRes.rows[0].name;
      }

      const rawEntries =
        Array.isArray(b.students) && b.students.length > 0
          ? b.students
          : [{ leadId: b.leadId, leadName: b.leadName, leadPhone: b.leadPhone, leadEmail: b.leadEmail }];

      const studentEntries = [];
      for (const entry of rawEntries) {
        let resolvedLead = null;
        if (entry.leadId) {
          const lRes = await pool.query('SELECT * FROM leads WHERE id = $1 AND deleted_at IS NULL LIMIT 1', [entry.leadId]);
          resolvedLead = lRes.rows[0] || null;
        }
        const sName = (resolvedLead?.full_name || entry.leadName || '').trim();
        if (!sName) continue;
        studentEntries.push({
          leadId: resolvedLead?.id || entry.leadId || null,
          leadName: sName,
          leadPhone: resolvedLead?.phone || entry.leadPhone || '',
          leadEmail: resolvedLead?.email || entry.leadEmail || '',
          leadCourse: resolvedLead?.interested_course || '',
          leadCounsellor: resolvedLead?.assigned_counsellor || '',
        });
      }

      if (studentEntries.length === 0) {
        return res.status(400).json({ success: false, error: 'At least one student / lead is required.' });
      }

      const firstEntry = studentEntries[0];
      const interestedCourse = b.interestedCourse || firstEntry.leadCourse || '';
      const assignedCounsellor = b.assignedCounsellor || firstEntry.leadCounsellor || 'Admissions Desk';
      const effectiveSessionType = studentEntries.length > 1 ? 'Group' : b.sessionType;
      const effectiveCapacity = Math.max(Number(b.capacity) || 1, studentEntries.length);

      const win = computeTimeWindow(b.startTime, b.endTime, b.durationMinutes);

      // Conflict detection across Trainer, Student, and Offline Classroom (checked against existing demos before inserting)
      const sameDateRes = await pool.query(
        `SELECT * FROM demo_classes WHERE demo_date = $1::date AND demo_status <> 'Cancelled'`,
        [b.demoDate]
      );
      for (const entry of studentEntries) {
        const conflict = findDemoSchedulingConflicts(sameDateRes.rows, {
          leadId: entry.leadId,
          leadPhone: entry.leadPhone,
          leadEmail: entry.leadEmail,
          trainerId: b.trainerId || null,
          trainerName: resolvedTrainerName,
          startTime: win.startTime,
          endTime: win.endTime,
          durationMinutes: win.durationMinutes,
          demoMode: b.demoMode,
          classroom: b.classroom,
          branch: b.branch,
          demoStatus: 'Scheduled',
        });
        if (conflict) {
          return res.status(409).json({ success: false, conflictType: conflict.conflictType, error: conflict.error });
        }
      }

      const createdDemos = [];
      for (const entry of studentEntries) {
        const insRes = await pool.query(
          `INSERT INTO demo_classes (
             lead_id, lead_name, lead_phone, lead_email, interested_course,
             assigned_counsellor, trainer_id, trainer_name, demo_date, demo_time,
             start_time, end_time, duration_minutes, demo_mode, session_type,
             meeting_location, classroom, branch, capacity, demo_topic, instructions, remarks,
             demo_status, interest_level, trainer_feedback, recommended_course, next_follow_up_date,
             batch_transfer_request, batch_transfer_notes, admission_status, created_by
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, 'Scheduled', $23, $24, $25, $26::date, $27, $28, $29, $30)
           RETURNING *`,
          [
            entry.leadId,
            entry.leadName,
            entry.leadPhone,
            entry.leadEmail,
            interestedCourse,
            assignedCounsellor,
            b.trainerId || null,
            resolvedTrainerName,
            b.demoDate,
            win.displayTime,
            win.startTime,
            win.endTime,
            win.durationMinutes,
            b.demoMode,
            effectiveSessionType,
            b.meetingLocation || '',
            b.classroom || '',
            b.branch || '',
            effectiveCapacity,
            b.demoTopic || '',
            b.instructions || '',
            b.remarks || '',
            b.interestLevel,
            b.trainerFeedback || '',
            b.recommendedCourse || '',
            b.nextFollowUpDate || null,
            Boolean(b.batchTransferRequest),
            b.batchTransferNotes || '',
            b.admissionStatus || 'Pending',
            req.user?.id ?? null,
          ]
        );

        const inserted = insRes.rows[0];
        const generatedCode = `DEMO-${new Date().getFullYear()}-${String(inserted.id).padStart(4, '0')}`;
        const codeUpd = await pool.query(
          'UPDATE demo_classes SET demo_code = $1 WHERE id = $2 RETURNING *',
          [generatedCode, inserted.id]
        );
        const demoClass = serializeDemoClass(codeUpd.rows[0] || inserted);
        createdDemos.push(demoClass);

        if (demoClass.leadId) {
          await pool
            .query(
              `UPDATE leads
               SET lead_status = CASE
                     WHEN LOWER(COALESCE(lead_status, '')) IN ('converted', 'admitted', 'lead confirmed (admitted)', 'lost')
                     THEN lead_status
                     ELSE 'Demo Scheduled'
                   END,
                   next_follow_up_date = COALESCE($2, next_follow_up_date)
               WHERE id = $1 AND deleted_at IS NULL`,
              [demoClass.leadId, b.nextFollowUpDate ? `${b.nextFollowUpDate}T11:00` : null]
            )
            .catch(() => null);
        }

        await logDemoActivity(
          demoClass.id,
          'scheduled',
          req.user,
          `Scheduled ${demoClass.demoMode} (${demoClass.sessionType}) demo ${demoClass.demoCode} with ${demoClass.trainerName} on ${demoClass.demoDate} (${demoClass.startTime}-${demoClass.endTime}).`
        );

        await createNotification({
          type: 'lead',
          title: `Demo ${demoClass.demoCode} assigned to ${demoClass.trainerName}: ${demoClass.leadName}`,
          description: `${demoClass.interestedCourse || 'Course Demo'} (${demoClass.demoMode}) on ${demoClass.demoDate} at ${demoClass.demoTime} • Counsellor: ${demoClass.assignedCounsellor}`,
          category: 'Demo & Admissions',
          related_id: demoClass.leadId || demoClass.id,
          entity_type: 'demo_class',
          event_key: `demo_assigned:${demoClass.id}`,
          metadata: {
            demoId: demoClass.id,
            demoCode: demoClass.demoCode,
            leadId: demoClass.leadId,
            trainerId: demoClass.trainerId,
            trainerName: demoClass.trainerName,
            assignedCounsellor: demoClass.assignedCounsellor,
          },
        }).catch(() => null);

        await notifyTrainerAboutDemo({
          demoClass,
          eventType: 'assigned',
          endTime12h: formatMinutes12h(win.endMin),
        });

        // Brevo Confirmation Email
        if (isDeliverableEmail(demoClass.leadEmail)) {
          await sendDemoLifecycleEmail({
            kind: 'confirmation',
            toEmail: demoClass.leadEmail,
            studentName: demoClass.leadName,
            demoCode: demoClass.demoCode,
            course: demoClass.interestedCourse,
            demoTopic: demoClass.demoTopic,
            trainerName: demoClass.trainerName,
            demoDate: demoClass.demoDate,
            startTime: demoClass.demoTime,
            endTime: formatMinutes12h(win.endMin),
            demoMode: demoClass.demoMode,
            meetingLocation: demoClass.meetingLocation,
            classroom: demoClass.classroom,
            branch: demoClass.branch,
            instructions: demoClass.instructions,
            demoId: demoClass.id,
          }).catch(() => null);
        }

        await recordAudit(pool, {
          actor: req.user,
          action: 'demo_class_scheduled',
          entityType: 'demo_classes',
          entityId: demoClass.id,
          changes: { demoCode: demoClass.demoCode, leadName: demoClass.leadName, trainerName: demoClass.trainerName },
          req,
        }).catch(() => null);
      }

      return res.status(201).json({ success: true, demoClass: createdDemos[0], demoClasses: createdDemos });
    } catch (err) {
      console.error('Create demo class error:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to schedule demo class' });
    }
  }
);

// PUT Trainer / Admin marks demo class as Completed (Done)
demoClassesRouter.put(
  '/:id/complete',
  validateParams(intIdParamSchema),
  async (req, res) => {
    const { id } = req.validatedParams;
    try {
      await ensureDemoTables();
      const existingRes = await pool.query('SELECT * FROM demo_classes WHERE id = $1 LIMIT 1', [id]);
      const existing = existingRes.rows[0];
      if (!existing) return res.status(404).json({ success: false, error: 'Demo class not found' });

      const effectiveTrainerId = await resolveEffectiveTrainerId(req.user);
      if (!isTrainerAssignedToDemo(req.user, existing, effectiveTrainerId)) {
        return res.status(403).json({ success: false, error: 'You can only mark your assigned demos as done.' });
      }

      const updRes = await pool.query(
        `UPDATE demo_classes
         SET demo_status = 'Completed',
             attendance_status = CASE WHEN attendance_status = 'Pending' THEN 'Present' ELSE attendance_status END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *`,
        [id]
      );
      const demoClass = serializeDemoClass(updRes.rows[0]);

      if (demoClass.leadId) {
        await pool
          .query(
            `UPDATE leads
             SET lead_status = CASE
                   WHEN LOWER(COALESCE(lead_status, '')) IN ('converted', 'admitted', 'lead confirmed (admitted)', 'lost')
                   THEN lead_status
                   ELSE 'Demo Completed'
                 END
             WHERE id = $1 AND deleted_at IS NULL`,
            [demoClass.leadId]
          )
          .catch(() => null);
      }

      await logDemoActivity(
        id,
        'completed',
        req.user,
        `Demo ${demoClass.demoCode} marked as Completed by ${req.user?.name || demoClass.trainerName}.`
      );

      await createNotification({
        type: 'lead',
        title: `Demo completed by ${demoClass.trainerName}: ${demoClass.leadName}`,
        description: `${demoClass.demoCode} (${demoClass.interestedCourse || 'Demo'}) is marked Done. Assigned counsellor: ${demoClass.assignedCounsellor}.`,
        category: 'Demo & Admissions',
        related_id: demoClass.leadId || demoClass.id,
        entity_type: 'demo_class',
        event_key: `demo_completed:${demoClass.id}`,
        metadata: {
          demoId: demoClass.id,
          demoCode: demoClass.demoCode,
          assignedCounsellor: demoClass.assignedCounsellor,
          trainerName: demoClass.trainerName,
        },
      }).catch(() => null);

      return res.json({ success: true, demoClass });
    } catch (err) {
      console.error('Mark demo complete error:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to mark demo as done' });
    }
  }
);

// PUT Trainer / Admin marks student attendance
demoClassesRouter.put(
  '/:id/attendance',
  validateParams(intIdParamSchema),
  validateBody(attendanceSchema),
  async (req, res) => {
    const { id } = req.validatedParams;
    const { attendanceStatus } = req.validatedBody;
    try {
      await ensureDemoTables();
      const existingRes = await pool.query('SELECT * FROM demo_classes WHERE id = $1 LIMIT 1', [id]);
      const existing = existingRes.rows[0];
      if (!existing) return res.status(404).json({ success: false, error: 'Demo class not found' });
      const effectiveTrainerId = await resolveEffectiveTrainerId(req.user);
      if (!isTrainerAssignedToDemo(req.user, existing, effectiveTrainerId)) {
        return res.status(403).json({ success: false, error: 'You can only mark attendance for your assigned demos.' });
      }

      const updRes = await pool.query(
        `UPDATE demo_classes
         SET attendance_status = $2,
             attendance_marked_at = CURRENT_TIMESTAMP,
             attendance_marked_by = $3,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *`,
        [id, attendanceStatus, req.user?.name || 'Trainer']
      );
      const demoClass = serializeDemoClass(updRes.rows[0]);

      await logDemoActivity(
        id,
        'attendance_marked',
        req.user,
        `Student attendance marked as "${attendanceStatus}".`
      );

      // Notify matching student record if enrolled/registered
      try {
        const stuEmail = String(existing.student_email || '').trim().toLowerCase();
        const stuPhone = String(existing.student_phone || '').replace(/\D/g, '').slice(-10);
        if (stuEmail || stuPhone) {
          const stuMatch = await pool.query(
            `SELECT id FROM students
             WHERE ($1 <> '' AND LOWER(email) = $1)
                OR ($2 <> '' AND RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '\\D', '', 'g'), 10) = $2)
             ORDER BY id DESC LIMIT 1`,
            [stuEmail, stuPhone]
          );
          if (stuMatch.rows[0]?.id) {
            const isAbsent = String(attendanceStatus).toLowerCase() === 'absent';
            await notifyStudent({
              studentId: stuMatch.rows[0].id,
              type: isAbsent ? 'attendance_warning' : 'attendance',
              title: isAbsent
                ? `Attendance Alert: Marked Absent`
                : `Attendance Updated: ${attendanceStatus}`,
              description: `Your attendance for ${existing.course_name || 'class'} (${existing.topic || 'Session'}) was marked as ${attendanceStatus} by ${req.user?.name || 'Trainer'}.`,
              category: 'Attendance',
              related_id: id,
              entity_type: 'attendance',
              event_key: `stu_attendance:${id}:${attendanceStatus}:${Date.now()}`,
              metadata: { attendanceStatus, courseName: existing.course_name || '' },
            });
          }
        }
      } catch (attNotifErr) {
        console.warn('Student attendance notification warning:', attNotifErr.message);
      }

      return res.json({ success: true, demoClass });
    } catch (err) {
      console.error('Mark demo attendance error:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to mark attendance' });
    }
  }
);

// PUT Trainer requests demo reschedule
demoClassesRouter.put(
  '/:id/reschedule-request',
  validateParams(intIdParamSchema),
  validateBody(rescheduleRequestSchema),
  async (req, res) => {
    const { id } = req.validatedParams;
    const { requestedDate, requestedTime, reason } = req.validatedBody;
    try {
      await ensureDemoTables();
      const existingRes = await pool.query('SELECT * FROM demo_classes WHERE id = $1 LIMIT 1', [id]);
      const existing = existingRes.rows[0];
      if (!existing) return res.status(404).json({ success: false, error: 'Demo class not found' });
      const effectiveTrainerId = await resolveEffectiveTrainerId(req.user);
      if (!isTrainerAssignedToDemo(req.user, existing, effectiveTrainerId)) {
        return res.status(403).json({ success: false, error: 'You can only request reschedule for your assigned demos.' });
      }

      const updRes = await pool.query(
        `UPDATE demo_classes
         SET reschedule_requested = TRUE,
             reschedule_requested_date = $2::date,
             reschedule_requested_time = $3,
             reschedule_reason = $4,
             reschedule_requested_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *`,
        [id, requestedDate, requestedTime, reason]
      );
      const demoClass = serializeDemoClass(updRes.rows[0]);

      await logDemoActivity(
        id,
        'reschedule_requested',
        req.user,
        `Reschedule requested for ${requestedDate} at ${requestedTime}. Reason: ${reason}`
      );

      await createNotification({
        type: 'lead',
        title: `Reschedule requested by ${demoClass.trainerName} (${demoClass.demoCode})`,
        description: `Demo for ${demoClass.leadName} requested for ${requestedDate} at ${requestedTime}. Reason: ${reason}`,
        category: 'Demo & Admissions',
        related_id: demoClass.leadId || demoClass.id,
        entity_type: 'demo_class',
        event_key: `demo_resched_req:${demoClass.id}:${Date.now()}`,
        metadata: { demoId: demoClass.id, demoCode: demoClass.demoCode, assignedCounsellor: demoClass.assignedCounsellor },
      }).catch(() => null);

      return res.json({ success: true, demoClass });
    } catch (err) {
      console.error('Reschedule request error:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to submit reschedule request' });
    }
  }
);

// PUT trainer submits feedback -> notifies Assigned Counsellor + Admin Panel
demoClassesRouter.put(
  '/:id/feedback',
  validateParams(intIdParamSchema),
  validateBody(trainerFeedbackSchema),
  async (req, res) => {
    const { id } = req.validatedParams;
    const b = req.validatedBody;
    try {
      await ensureDemoTables();
      const existingRes = await pool.query('SELECT * FROM demo_classes WHERE id = $1 LIMIT 1', [id]);
      const existing = existingRes.rows[0];
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Demo class not found' });
      }

      const effectiveTrainerId = await resolveEffectiveTrainerId(req.user);
      if (!isTrainerAssignedToDemo(req.user, existing, effectiveTrainerId)) {
        return res.status(403).json({
          success: false,
          error: 'You can only submit feedback for demo classes assigned to you.',
        });
      }

      const nextAttendance = b.attendanceStatus || existing.attendance_status || 'Present';
      const updRes = await pool.query(
        `UPDATE demo_classes
         SET interest_level = $2,
             knowledge_level = $3,
             trainer_feedback = $4,
             recommended_course = $5,
             next_follow_up_date = $6::date,
             batch_transfer_request = $7,
             batch_transfer_notes = $8,
             demo_status = $9,
             attendance_status = $10,
             feedback_submitted_at = CURRENT_TIMESTAMP,
             feedback_by_user_id = $11,
             feedback_by_name = $12,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *`,
        [
          id,
          b.interestLevel,
          b.knowledgeLevel,
          b.trainerFeedback,
          b.recommendedCourse || existing.recommended_course || existing.interested_course || '',
          b.nextFollowUpDate || null,
          Boolean(b.batchTransferRequest),
          b.batchTransferNotes || '',
          b.demoStatus || 'Completed',
          nextAttendance,
          req.user?.id ?? null,
          req.user?.name || existing.trainer_name || 'Trainer',
        ]
      );

      const demoClass = serializeDemoClass(updRes.rows[0]);

      if (demoClass.leadId) {
        await pool
          .query(
            `UPDATE leads
             SET priority_updated_at = CASE
                   WHEN LOWER(TRIM(COALESCE(priority, ''))) <> LOWER(TRIM($2)) THEN NOW()
                   ELSE priority_updated_at
                 END,
                 priority = $2,
                 next_follow_up_date = COALESCE($3, next_follow_up_date),
                 lead_status = CASE
                   WHEN LOWER(COALESCE(lead_status, '')) IN ('converted', 'admitted', 'lead confirmed (admitted)', 'lost')
                   THEN lead_status
                   ELSE 'Demo Completed'
                 END
             WHERE id = $1 AND deleted_at IS NULL`,
            [
              demoClass.leadId,
              demoClass.interestLevel,
              demoClass.nextFollowUpDate ? `${demoClass.nextFollowUpDate}T11:00` : null,
            ]
          )
          .catch(() => null);
      }

      await logDemoActivity(
        demoClass.id,
        'feedback_submitted',
        req.user,
        `Feedback submitted: Interest=${demoClass.interestLevel}, Knowledge=${demoClass.knowledgeLevel}, Recommended=${demoClass.recommendedCourse || 'Same'}.`
      );

      const transferLabel = demoClass.batchTransferRequest ? ' • Batch Transfer Requested' : '';
      const recLabel = demoClass.recommendedCourse ? ` • Recommended: ${demoClass.recommendedCourse}` : '';
      const followLabel = demoClass.nextFollowUpDate ? ` • Next Follow-up: ${demoClass.nextFollowUpDate}` : '';

      await createNotification({
        type: 'lead',
        title: `Demo feedback from ${demoClass.trainerName}: ${demoClass.leadName} (${demoClass.assignedCounsellor})`,
        description: `Counsellor ${demoClass.assignedCounsellor} — Interest: ${demoClass.interestLevel}, Knowledge: ${demoClass.knowledgeLevel}${recLabel}${followLabel}${transferLabel}. Feedback: "${demoClass.trainerFeedback}"`,
        category: 'Demo & Admissions',
        related_id: demoClass.leadId || demoClass.id,
        entity_type: 'demo_class',
        event_key: `demo_feedback:${demoClass.id}:${Date.now()}`,
        metadata: {
          demoId: demoClass.id,
          demoCode: demoClass.demoCode,
          leadId: demoClass.leadId,
          leadName: demoClass.leadName,
          assignedCounsellor: demoClass.assignedCounsellor,
          trainerId: demoClass.trainerId,
          trainerName: demoClass.trainerName,
          interestLevel: demoClass.interestLevel,
          knowledgeLevel: demoClass.knowledgeLevel,
          recommendedCourse: demoClass.recommendedCourse,
          nextFollowUpDate: demoClass.nextFollowUpDate,
          batchTransferRequest: demoClass.batchTransferRequest,
        },
      }).catch(() => null);

      await recordAudit(pool, {
        actor: req.user,
        action: 'demo_feedback_submitted',
        entityType: 'demo_classes',
        entityId: demoClass.id,
        changes: {
          leadName: demoClass.leadName,
          assignedCounsellor: demoClass.assignedCounsellor,
          interestLevel: demoClass.interestLevel,
          knowledgeLevel: demoClass.knowledgeLevel,
        },
        req,
      }).catch(() => null);

      return res.json({ success: true, demoClass });
    } catch (err) {
      console.error('Submit demo feedback error:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to submit trainer feedback' });
    }
  }
);

// PUT Admin / Counsellor edits, reschedules, cancels, reassigns, or updates admission status
demoClassesRouter.put(
  '/:id',
  requireRole('director', 'superadmin', 'counselor'),
  validateParams(intIdParamSchema),
  validateBody(adminUpdateDemoSchema),
  async (req, res) => {
    const { id } = req.validatedParams;
    const b = req.validatedBody;
    try {
      await ensureDemoTables();
      const existingRes = await pool.query('SELECT * FROM demo_classes WHERE id = $1 LIMIT 1', [id]);
      const existing = existingRes.rows[0];
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Demo class not found' });
      }

      let resolvedTrainerName = b.trainerName ?? existing.trainer_name;
      const nextTrainerId = b.trainerId !== undefined ? b.trainerId : existing.trainer_id;
      if (b.trainerId) {
        const tRes = await pool.query('SELECT name FROM trainers WHERE id = $1 LIMIT 1', [b.trainerId]);
        if (tRes.rows[0]?.name) resolvedTrainerName = tRes.rows[0].name;
      }

      const nextDate = b.demoDate ?? formatDateOnly(existing.demo_date);
      const nextMode = b.demoMode ?? existing.demo_mode;
      const nextClassroom = b.classroom ?? existing.classroom;
      const nextBranch = b.branch ?? existing.branch;
      const nextStatus = b.demoStatus ?? existing.demo_status;
      const win = computeTimeWindow(
        b.startTime ?? existing.start_time ?? existing.demo_time,
        b.endTime ?? (b.startTime || b.durationMinutes ? '' : existing.end_time),
        b.durationMinutes ?? existing.duration_minutes ?? 60
      );

      const dateOrScheduleChanged =
        nextDate !== formatDateOnly(existing.demo_date) ||
        win.startTime !== (existing.start_time || '') ||
        win.endTime !== (existing.end_time || '') ||
        Number(nextTrainerId || 0) !== Number(existing.trainer_id || 0) ||
        String(nextClassroom || '') !== String(existing.classroom || '');

      if (dateOrScheduleChanged && nextStatus !== 'Cancelled') {
        const sameDateRes = await pool.query(
          `SELECT * FROM demo_classes WHERE demo_date = $1::date AND demo_status <> 'Cancelled'`,
          [nextDate]
        );
        const conflict = findDemoSchedulingConflicts(sameDateRes.rows, {
          id,
          leadId: b.leadId !== undefined ? b.leadId : existing.lead_id,
          leadPhone: b.leadPhone ?? existing.lead_phone,
          leadEmail: b.leadEmail ?? existing.lead_email,
          trainerId: nextTrainerId,
          trainerName: resolvedTrainerName,
          startTime: win.startTime,
          endTime: win.endTime,
          durationMinutes: win.durationMinutes,
          demoMode: nextMode,
          classroom: nextClassroom,
          branch: nextBranch,
          demoStatus: nextStatus,
        });
        if (conflict) {
          return res.status(409).json({ success: false, conflictType: conflict.conflictType, error: conflict.error });
        }
      }

      const nextAdmissionStatus = b.admissionStatus ?? existing.admission_status;
      const nextFollowUp =
        b.nextFollowUpDate !== undefined ? b.nextFollowUpDate || null : existing.next_follow_up_date;
      const isCancelledNow = nextStatus === 'Cancelled' && existing.demo_status !== 'Cancelled';
      const isRescheduledNow =
        !isCancelledNow &&
        (nextStatus === 'Rescheduled' ||
          (dateOrScheduleChanged && (b.demoDate !== undefined || b.startTime !== undefined)));

      const updRes = await pool.query(
        `UPDATE demo_classes
         SET lead_id = COALESCE($2, lead_id),
             lead_name = COALESCE($3, lead_name),
             lead_phone = COALESCE($4, lead_phone),
             lead_email = COALESCE($5, lead_email),
             interested_course = COALESCE($6, interested_course),
             assigned_counsellor = COALESCE($7, assigned_counsellor),
             trainer_id = $8,
             trainer_name = $9,
             demo_date = $10::date,
             demo_time = $11,
             start_time = $12,
             end_time = $13,
             duration_minutes = $14,
             demo_mode = $15,
             session_type = COALESCE($16, session_type),
             meeting_location = COALESCE($17, meeting_location),
             classroom = COALESCE($18, classroom),
             branch = COALESCE($19, branch),
             capacity = COALESCE($20, capacity),
             demo_topic = COALESCE($21, demo_topic),
             instructions = COALESCE($22, instructions),
             remarks = COALESCE($23, remarks),
             demo_status = $24,
             attendance_status = COALESCE($25, attendance_status),
             interest_level = COALESCE($26, interest_level),
             knowledge_level = COALESCE($27, knowledge_level),
             trainer_feedback = COALESCE($28, trainer_feedback),
             recommended_course = COALESCE($29, recommended_course),
             next_follow_up_date = $30::date,
             batch_transfer_request = COALESCE($31, batch_transfer_request),
             batch_transfer_notes = COALESCE($32, batch_transfer_notes),
             admission_status = $33,
             cancellation_reason = COALESCE($34, cancellation_reason),
             cancelled_at = CASE WHEN $35::boolean THEN CURRENT_TIMESTAMP ELSE cancelled_at END,
             reschedule_requested = CASE WHEN $36::boolean THEN FALSE ELSE COALESCE($37, reschedule_requested) END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *`,
        [
          id,
          b.leadId ?? null,
          b.leadName ?? null,
          b.leadPhone ?? null,
          b.leadEmail ?? null,
          b.interestedCourse ?? null,
          b.assignedCounsellor ?? null,
          nextTrainerId,
          resolvedTrainerName,
          nextDate,
          win.displayTime,
          win.startTime,
          win.endTime,
          win.durationMinutes,
          nextMode,
          b.sessionType ?? null,
          b.meetingLocation ?? null,
          b.classroom ?? null,
          b.branch ?? null,
          b.capacity ?? null,
          b.demoTopic ?? null,
          b.instructions ?? null,
          b.remarks ?? null,
          nextStatus,
          b.attendanceStatus ?? null,
          b.interestLevel ?? null,
          b.knowledgeLevel ?? null,
          b.trainerFeedback ?? null,
          b.recommendedCourse ?? null,
          nextFollowUp,
          b.batchTransferRequest ?? null,
          b.batchTransferNotes ?? null,
          nextAdmissionStatus,
          b.cancellationReason ?? null,
          isCancelledNow,
          isRescheduledNow,
          b.rescheduleRequested ?? null,
        ]
      );

      const demoClass = serializeDemoClass(updRes.rows[0]);

      if (demoClass.leadId && b.admissionStatus) {
        const mappedLeadStatus =
          b.admissionStatus === 'Converted'
            ? 'Converted'
            : b.admissionStatus === 'Lost Lead'
              ? 'Lost'
              : b.admissionStatus === 'Follow-Up Required'
                ? 'Follow-Up Required'
                : null;
        if (mappedLeadStatus) {
          await pool
            .query(`UPDATE leads SET lead_status = $2 WHERE id = $1 AND deleted_at IS NULL`, [
              demoClass.leadId,
              mappedLeadStatus,
            ])
            .catch(() => null);
        }
      }

      const actionType = isCancelledNow
        ? 'cancelled'
        : isRescheduledNow
          ? 'rescheduled'
          : Number(nextTrainerId || 0) !== Number(existing.trainer_id || 0)
            ? 'reassigned'
            : 'updated';

      const detailSummary = isCancelledNow
        ? `Demo cancelled.${b.cancellationReason ? ` Reason: ${b.cancellationReason}` : ''}`
        : isRescheduledNow
          ? `Demo rescheduled to ${demoClass.demoDate} (${demoClass.startTime}-${demoClass.endTime}) with ${demoClass.trainerName}.`
          : actionType === 'reassigned'
            ? `Demo reassigned to trainer ${demoClass.trainerName}.`
            : `Demo updated (Status: ${demoClass.demoStatus}, Admission: ${demoClass.admissionStatus}).`;

      await logDemoActivity(id, actionType, req.user, detailSummary);

      if (actionType === 'reassigned' || actionType === 'rescheduled' || actionType === 'cancelled') {
        await notifyTrainerAboutDemo({
          demoClass,
          eventType: actionType,
          endTime12h: formatMinutes12h(win.endMin),
        });
      }

      if ((isCancelledNow || isRescheduledNow) && isDeliverableEmail(demoClass.leadEmail)) {
        await sendDemoLifecycleEmail({
          kind: isCancelledNow ? 'cancelled' : 'rescheduled',
          toEmail: demoClass.leadEmail,
          studentName: demoClass.leadName,
          demoCode: demoClass.demoCode,
          course: demoClass.interestedCourse,
          demoTopic: demoClass.demoTopic,
          trainerName: demoClass.trainerName,
          demoDate: demoClass.demoDate,
          startTime: demoClass.demoTime,
          endTime: formatMinutes12h(win.endMin),
          demoMode: demoClass.demoMode,
          meetingLocation: demoClass.meetingLocation,
          classroom: demoClass.classroom,
          branch: demoClass.branch,
          instructions: demoClass.instructions,
          reason: b.cancellationReason || '',
          demoId: demoClass.id,
        }).catch(() => null);
      }

      return res.json({ success: true, demoClass });
    } catch (err) {
      console.error('Update demo class error:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to update demo class' });
    }
  }
);

// DELETE demo class (Director only)
demoClassesRouter.delete(
  '/:id',
  requireRole('director'),
  validateParams(intIdParamSchema),
  async (req, res) => {
    const { id } = req.validatedParams;
    try {
      await ensureDemoTables();
      const delRes = await pool.query('DELETE FROM demo_classes WHERE id = $1 RETURNING id, lead_name, demo_code', [id]);
      if (!delRes.rows[0]) {
        return res.status(404).json({ success: false, error: 'Demo class not found' });
      }
      await recordAudit(pool, {
        actor: req.user,
        action: 'demo_class_deleted',
        entityType: 'demo_classes',
        entityId: id,
        changes: { demoCode: delRes.rows[0].demo_code, leadName: delRes.rows[0].lead_name },
        req,
      }).catch(() => null);
      return res.json({ success: true });
    } catch (err) {
      console.error('Delete demo class error:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to delete demo class' });
    }
  }
);

export default demoClassesRouter;
