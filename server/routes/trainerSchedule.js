import express from 'express';
import { z } from 'zod';
import { pool, withDbContext } from '../db.js';
import { validateBody, validateParams, intIdParamSchema } from '../middleware/validate.js';
import {
  ensureDemoTables,
  resolveEffectiveTrainerId,
  formatDemoSessionRow,
  DEMO_SESSION_SELECT_SQL,
} from '../utils/demoTables.js';
import {
  ensureScheduleTables,
  formatDateOnly,
  formatTrainerMeetingRow,
  addDaysToYMD,
  isWorkingDayYMD,
  getWeekBoundsYMD,
  parseTimeSlotMinutes,
} from '../utils/scheduleTables.js';
import { ensureTrainerProfileColumns } from '../utils/trainerProfileSchema.js';
import { createNotification, getTodayISTDateStr } from '../notificationHelper.js';
import { recordAudit } from '../utils/audit.js';

const trainerScheduleRouter = express.Router();

const dbQuery = (req, sql, params = []) =>
  req?.user ? withDbContext(req.user, (client) => client.query(sql, params)) : pool.query(sql, params);

const createMeetingSchema = z.object({
  trainerId: z.coerce.number().int().positive().optional(),
  title: z.string().trim().min(2, 'Meeting title is required').max(180),
  meetingType: z.enum(['Meeting', 'Rescheduled']).optional().default('Meeting'),
  meetingDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Meeting date (YYYY-MM-DD) is required'),
  timeSlot: z.string().trim().min(1).max(80).optional().default('03:00 PM - 04:00 PM'),
  mode: z.enum(['Classroom', 'Hybrid', 'Online']).optional().default('Online'),
  location: z.string().trim().max(180).optional().default('Online'),
  course: z.string().trim().max(150).optional().default(''),
  batchId: z.coerce.number().int().positive().nullable().optional(),
  attendeesCount: z.coerce.number().int().min(1).max(500).optional().default(2),
  rescheduleNote: z.string().trim().max(1000).optional().default(''),
  status: z.enum(['Scheduled', 'Confirmed', 'Rescheduled', 'Completed', 'Cancelled']).optional().default('Scheduled'),
});

const updateMeetingSchema = z.object({
  title: z.string().trim().min(2).max(180).optional(),
  meetingType: z.enum(['Meeting', 'Rescheduled']).optional(),
  meetingDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  timeSlot: z.string().trim().min(1).max(80).optional(),
  mode: z.enum(['Classroom', 'Hybrid', 'Online']).optional(),
  location: z.string().trim().max(180).optional(),
  attendeesCount: z.coerce.number().int().min(1).max(500).optional(),
  rescheduleNote: z.string().trim().max(1000).optional(),
  status: z.enum(['Scheduled', 'Confirmed', 'Rescheduled', 'Completed', 'Cancelled']).optional(),
});

function buildBatchSessionsInRange(batch, rangeStart, rangeEnd) {
  const results = [];
  if (!batch || !rangeStart || !rangeEnd) return results;

  const batchStatus = String(batch.status || 'Ongoing').toLowerCase();
  if (batchStatus === 'completed' || batchStatus === 'cancelled') {
    return results;
  }

  const batchStart = batch.startDate || rangeStart;
  const effectiveStart = batchStart > rangeStart ? batchStart : rangeStart;
  const effectiveEnd = batch.endDate && batch.endDate < rangeEnd ? batch.endDate : rangeEnd;

  const rescheduledList = Array.isArray(batch.rescheduledSessions) ? batch.rescheduledSessions : [];
  const rescheduledByDate = new Map();
  rescheduledList.forEach((entry) => {
    if (entry?.originalDate) {
      rescheduledByDate.set(String(entry.originalDate).slice(0, 10), entry);
    }
  });

  const seenDates = new Set();

  if (effectiveStart <= effectiveEnd) {
    let cursor = effectiveStart;
    let guard = 0;
    while (cursor <= effectiveEnd && guard < 90) {
      const rescheduleData = rescheduledByDate.get(cursor);
      if (isWorkingDayYMD(cursor, batch.workingDays) || rescheduleData) {
        seenDates.add(cursor);
        const isCancelled = Boolean(rescheduleData?.isCancelled);
        const isRescheduled = Boolean(rescheduleData);
        results.push({
          id: `batch-${batch.id}-${cursor}`,
          sourceType: 'batch',
          eventType: isRescheduled ? 'rescheduled' : 'class',
          badgeLabel: isRescheduled ? 'Rescheduled' : 'Class',
          date: cursor,
          timeSlot: rescheduleData?.newTime || batch.timing || '09:00 AM - 11:30 AM',
          title: batch.name,
          course: batch.course || 'General Program',
          mode: batch.mode || 'Classroom',
          location: rescheduleData?.newRoom || batch.room || 'Lab 1',
          batchId: batch.id,
          batchCode: batch.batchCode,
          trainerId: batch.trainerId,
          trainerName: batch.instructor,
          studentCount: Number(batch.enrolled || 0),
          isRescheduled,
          isCancelled,
          rescheduleNote:
            rescheduleData?.rescheduleNote ||
            (isCancelled
              ? 'Session cancelled by faculty/admin'
              : isRescheduled
                ? `Updated to ${rescheduleData.newTime || batch.timing} (${rescheduleData.newRoom || batch.room || 'Lab'})`
                : ''),
          status: isCancelled ? 'Cancelled' : isRescheduled ? 'Rescheduled' : 'Scheduled',
        });
      }
      cursor = addDaysToYMD(cursor, 1);
      guard += 1;
    }
  }

  // Ensure any rescheduled session whose originalDate falls inside [rangeStart, rangeEnd] is included
  rescheduledByDate.forEach((rescheduleData, origDate) => {
    if (origDate >= rangeStart && origDate <= rangeEnd && !seenDates.has(origDate)) {
      const isCancelled = Boolean(rescheduleData?.isCancelled);
      results.push({
        id: `batch-${batch.id}-${origDate}`,
        sourceType: 'batch',
        eventType: 'rescheduled',
        badgeLabel: 'Rescheduled',
        date: origDate,
        timeSlot: rescheduleData?.newTime || batch.timing || '09:00 AM - 11:30 AM',
        title: batch.name,
        course: batch.course || 'General Program',
        mode: batch.mode || 'Classroom',
        location: rescheduleData?.newRoom || batch.room || 'Lab 1',
        batchId: batch.id,
        batchCode: batch.batchCode,
        trainerId: batch.trainerId,
        trainerName: batch.instructor,
        studentCount: Number(batch.enrolled || 0),
        isRescheduled: true,
        isCancelled,
        rescheduleNote:
          rescheduleData?.rescheduleNote ||
          (isCancelled
            ? 'Session cancelled by faculty/admin'
            : `Updated to ${rescheduleData.newTime || batch.timing} (${rescheduleData.newRoom || batch.room || 'Lab'})`),
        status: isCancelled ? 'Cancelled' : 'Rescheduled',
      });
    }
  });

  return results;
}

trainerScheduleRouter.get('/schedule', async (req, res) => {
  try {
    await Promise.all([ensureDemoTables(), ensureScheduleTables()]);
    const isTrainerRole = req.user?.role === 'trainer';
    const effectiveTrainerId = isTrainerRole
      ? await resolveEffectiveTrainerId(req.user)
      : (req.query.trainerId ? Number(req.query.trainerId) : null);

    const todayYMD = getTodayISTDateStr();

    if (!effectiveTrainerId) {
      return res.json({
        success: true,
        today: todayYMD,
        trainer: null,
        summary: {
          todaysClasses: 0,
          todaysDemos: 0,
          upcomingMeetingsAndReschedules: 0,
        },
        batches: [],
        items: [],
      });
    }

    const trainerRes = await dbQuery(
      req,
      'SELECT id, employee_id, name, role, department, email, status, assigned_batches, schedule FROM trainers WHERE id = $1 LIMIT 1',
      [effectiveTrainerId]
    );
    const trainerRow = trainerRes.rows[0] || null;
    const assignedBatchNames = Array.isArray(trainerRow?.assigned_batches) ? trainerRow.assigned_batches : [];
    const scheduleSlots = Array.isArray(trainerRow?.schedule) ? trainerRow.schedule : [];
    const combinedBatchNamesLower = Array.from(
      new Set(
        [
          ...assignedBatchNames,
          ...scheduleSlots.map((s) => s?.batch).filter(Boolean),
        ]
          .map((n) => String(n).trim().toLowerCase())
          .filter(Boolean)
      )
    );

    const [batchesRes, demosRes, meetingsRes] = await Promise.all([
      dbQuery(
        req,
        `SELECT
           b.id,
           b.batch_code,
           b.batch_name,
           b.course_id,
           b.trainer_id,
           b.instructor_name,
           TO_CHAR(b.start_date, 'YYYY-MM-DD') AS start_date,
           TO_CHAR(b.end_date, 'YYYY-MM-DD') AS end_date,
           b.schedule_time,
           b.working_days,
           b.mode,
           b.max_capacity,
           b.current_enrolled,
           b.status,
           b.room,
           b.rescheduled_sessions,
           t.name AS trainer_name,
           c.name AS course_name,
           COALESCE((
             SELECT COUNT(*)::int FROM enrollments e
             WHERE e.batch_id = b.id
               AND e.deleted_at IS NULL
               AND COALESCE(e.lifecycle_status, 'Active') IN ('Active', 'On Hold')
           ), b.current_enrolled, 0) AS active_enrolled_count
         FROM batches b
         LEFT JOIN trainers t ON b.trainer_id = t.id
         LEFT JOIN courses c ON b.course_id = c.id
         WHERE b.deleted_at IS NULL
           AND (
             b.trainer_id = $1
             OR (CARDINALITY($2::text[]) > 0 AND LOWER(TRIM(b.batch_name)) = ANY($2::text[]))
           )
         ORDER BY b.id ASC`,
        [effectiveTrainerId, combinedBatchNamesLower]
      ),
      dbQuery(
        req,
        `${DEMO_SESSION_SELECT_SQL} WHERE d.trainer_id = $1 ORDER BY d.demo_date ASC, d.id DESC`,
        [effectiveTrainerId]
      ),
      dbQuery(
        req,
        `SELECT m.*, t.name AS trainer_name, b.batch_name
         FROM trainer_meetings m
         LEFT JOIN trainers t ON m.trainer_id = t.id
         LEFT JOIN batches b ON m.batch_id = b.id
         WHERE m.trainer_id = $1
         ORDER BY m.meeting_date ASC, m.id ASC`,
        [effectiveTrainerId]
      ),
    ]);

    const trainer = trainerRow
      ? {
          id: trainerRow.id,
          employeeId: trainerRow.employee_id,
          name: trainerRow.name,
          role: trainerRow.role,
          department: trainerRow.department,
          status: trainerRow.status,
        }
      : null;

    const batches = batchesRes.rows.map((r) => ({
      id: r.id,
      batchCode: r.batch_code || `BATCH-${String(r.id).padStart(3, '0')}`,
      name: r.batch_name,
      course: r.course_name || 'Not Assigned',
      trainerId: r.trainer_id,
      instructor: r.trainer_name || r.instructor_name || trainer?.name || 'Faculty',
      startDate: formatDateOnly(r.start_date),
      endDate: formatDateOnly(r.end_date),
      timing: r.schedule_time || '09:00 AM - 11:30 AM',
      workingDays: r.working_days || 'Mon-Fri',
      mode: r.mode || 'Classroom',
      room: r.room || 'Lab 1',
      status: r.status || 'Ongoing',
      enrolled: Number(r.active_enrolled_count ?? r.current_enrolled ?? 0),
      rescheduledSessions: Array.isArray(r.rescheduled_sessions) ? r.rescheduled_sessions : [],
    }));

    const demos = demosRes.rows.map(formatDemoSessionRow).filter(Boolean);
    const meetings = meetingsRes.rows.map(formatTrainerMeetingRow).filter(Boolean);

    // Summary card metrics (always computed against todayYMD)
    const todayBatchItems = batches.flatMap((b) => buildBatchSessionsInRange(b, todayYMD, todayYMD));
    const todaysClasses = todayBatchItems.filter((item) => !item.isCancelled).length;
    const todaysDemos = demos.filter(
      (d) => d.demoDate === todayYMD && String(d.status || '').toLowerCase() !== 'cancelled'
    ).length;

    const upcoming30End = addDaysToYMD(todayYMD, 29);
    const upcomingBatchItems = batches.flatMap((b) => buildBatchSessionsInRange(b, todayYMD, upcoming30End));
    const upcomingRescheduledCount = upcomingBatchItems.filter((item) => item.isRescheduled).length;
    const upcomingMeetingsCount = meetings.filter(
      (m) => m.meetingDate >= todayYMD && String(m.status || '').toLowerCase() !== 'cancelled'
    ).length;
    const upcomingMeetingsAndReschedules = upcomingMeetingsCount + upcomingRescheduledCount;

    // Determine query range from view / date params
    const view = String(req.query.view || 'today').toLowerCase();
    const dateParam = req.query.date && /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date))
      ? String(req.query.date)
      : '';
    const monthParam = req.query.month && /^\d{4}-\d{2}$/.test(String(req.query.month))
      ? String(req.query.month)
      : '';

    let rangeStart = todayYMD;
    let rangeEnd = todayYMD;
    if (dateParam) {
      rangeStart = dateParam;
      rangeEnd = dateParam;
    } else if (monthParam) {
      const [my, mm] = monthParam.split('-').map(Number);
      const lastDay = new Date(Date.UTC(my, mm, 0)).getUTCDate();
      rangeStart = `${monthParam}-01`;
      rangeEnd = `${monthParam}-${String(lastDay).padStart(2, '0')}`;
    } else if (view === 'week') {
      const bounds = getWeekBoundsYMD(todayYMD);
      rangeStart = bounds.weekStart;
      rangeEnd = bounds.weekEnd;
    } else if (view === 'upcoming') {
      rangeStart = todayYMD;
      rangeEnd = addDaysToYMD(todayYMD, 29);
    }

    const batchItems = batches.flatMap((b) => buildBatchSessionsInRange(b, rangeStart, rangeEnd));

    // Also include any standalone trainer.schedule weekly slots whose batch isn't already represented in `batches`
    const matchedBatchNamesSet = new Set(batches.map((b) => String(b.name || '').trim().toLowerCase()));
    const standaloneSlots = scheduleSlots.filter((s) => {
      if (!s || !s.day) return false;
      const bName = String(s.batch || '').trim().toLowerCase();
      return !bName || !matchedBatchNamesSet.has(bName);
    });
    const standaloneItems = [];
    if (standaloneSlots.length > 0 && rangeStart <= rangeEnd) {
      const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      let cursor = rangeStart;
      let guard = 0;
      while (cursor <= rangeEnd && guard < 90) {
        const [cy, cm, cd] = cursor.split('-').map(Number);
        const dayName = weekdayNames[new Date(Date.UTC(cy, cm - 1, cd)).getUTCDay()];
        standaloneSlots
          .filter((s) => String(s.day).trim().toLowerCase() === dayName.toLowerCase())
          .forEach((s, idx) => {
            standaloneItems.push({
              id: `slot-${s.id || idx}-${cursor}`,
              sourceType: 'batch',
              eventType: 'class',
              badgeLabel: 'Class',
              date: cursor,
              timeSlot: s.time || '09:00 AM - 11:30 AM',
              title: s.batch || s.course || 'Scheduled Session',
              course: s.course || 'Academic Session',
              mode: s.mode || 'Classroom',
              location: s.room || s.mode || 'Classroom',
              batchId: s.batchId || null,
              batchCode: s.batchCode || 'TIMETABLE',
              trainerId: effectiveTrainerId,
              trainerName: trainer?.name || '',
              studentCount: 0,
              isRescheduled: false,
              isCancelled: false,
              rescheduleNote: '',
              status: 'Scheduled',
            });
          });
        cursor = addDaysToYMD(cursor, 1);
        guard += 1;
      }
    }

    const demoItems = demos
      .filter((d) => d.demoDate >= rangeStart && d.demoDate <= rangeEnd)
      .map((d) => ({
        id: `demo-${d.id}`,
        demoId: d.id,
        sourceType: 'demo',
        eventType: 'demo',
        badgeLabel: 'Demo Class',
        date: d.demoDate,
        timeSlot: d.timeSlot,
        title: `${d.leadName}${d.interestedCourse ? ` — ${d.interestedCourse}` : ''}`,
        leadId: d.leadId,
        leadName: d.leadName,
        interestedCourse: d.interestedCourse,
        course: d.interestedCourse,
        assignedCounsellor: d.assignedCounsellor,
        demoMode: d.demoMode,
        mode: d.demoMode,
        location: d.locationOrLink || d.demoMode,
        interestLevel: d.interestLevel,
        status: d.status,
        rescheduleNote: d.rescheduleNote || '',
        trainerId: d.trainerId,
        trainerName: d.trainerName,
      }));

    const meetingItems = meetings
      .filter((m) => m.meetingDate >= rangeStart && m.meetingDate <= rangeEnd)
      .map((m) => {
        const isResched = m.meetingType === 'Rescheduled' || m.status === 'Rescheduled';
        return {
          id: `meeting-${m.id}`,
          meetingId: m.id,
          sourceType: 'meeting',
          eventType: isResched ? 'rescheduled' : 'meeting',
          badgeLabel: isResched ? 'Rescheduled' : 'Meeting',
          date: m.meetingDate,
          timeSlot: m.timeSlot,
          title: m.title,
          course: m.course || 'Academic',
          mode: m.mode || 'Online',
          location: m.location || m.mode || 'Online',
          batchId: m.batchId,
          batchName: m.batchName,
          attendeesCount: m.attendeesCount,
          rescheduleNote: m.rescheduleNote,
          status: m.status,
          trainerId: m.trainerId,
          trainerName: m.trainerName || trainer?.name || '',
        };
      });

    let items = [...batchItems, ...standaloneItems, ...demoItems, ...meetingItems];

    // Optional filters
    const batchFilter = req.query.batchId ? Number(req.query.batchId) : null;
    if (batchFilter && Number.isFinite(batchFilter)) {
      items = items.filter((item) => Number(item.batchId) === batchFilter);
    }

    const eventTypeFilter = String(req.query.eventType || 'all').toLowerCase();
    if (eventTypeFilter === 'classes' || eventTypeFilter === 'class') {
      items = items.filter((item) => item.sourceType === 'batch');
    } else if (eventTypeFilter === 'demos' || eventTypeFilter === 'demo' || eventTypeFilter === 'demo classes') {
      items = items.filter((item) => item.sourceType === 'demo');
    } else if (eventTypeFilter === 'meetings' || eventTypeFilter === 'meeting') {
      items = items.filter((item) => item.sourceType === 'meeting');
    } else if (eventTypeFilter === 'rescheduled') {
      items = items.filter((item) => item.eventType === 'rescheduled');
    }

    items.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return parseTimeSlotMinutes(a.timeSlot) - parseTimeSlotMinutes(b.timeSlot);
    });

    return res.json({
      success: true,
      today: todayYMD,
      rangeStart,
      rangeEnd,
      trainer,
      summary: {
        todaysClasses,
        todaysDemos,
        upcomingMeetingsAndReschedules,
      },
      batches: batches.map((b) => ({
        id: b.id,
        batchCode: b.batchCode,
        name: b.name,
        course: b.course,
        status: b.status,
      })),
      items,
    });
  } catch (err) {
    console.error('Error fetching trainer schedule:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load trainer schedule' });
  }
});

trainerScheduleRouter.post('/meetings', validateBody(createMeetingSchema), async (req, res) => {
  try {
    await ensureScheduleTables();
    const payload = req.validatedBody;
    const isTrainerRole = req.user?.role === 'trainer';
    const effectiveTrainerId = isTrainerRole
      ? await resolveEffectiveTrainerId(req.user)
      : payload.trainerId;

    if (!effectiveTrainerId) {
      return res.status(400).json({ success: false, error: 'Target trainer ID is required' });
    }

    const result = await dbQuery(
      req,
      `INSERT INTO trainer_meetings (
         trainer_id, title, meeting_type, meeting_date, time_slot,
         mode, location, course, batch_id, attendees_count,
         reschedule_note, status, created_by
       )
       VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING *`,
      [
        effectiveTrainerId,
        payload.title,
        payload.meetingType,
        payload.meetingDate,
        payload.timeSlot,
        payload.mode,
        payload.location || payload.mode,
        payload.course || '',
        payload.batchId || null,
        payload.attendeesCount,
        payload.rescheduleNote || '',
        payload.status,
        req.user?.id || null,
      ]
    );

    const meeting = formatTrainerMeetingRow(result.rows[0]);

    await createNotification({
      type: 'meeting',
      title: `Academic Meeting Scheduled: ${meeting.title}`,
      description: `${meeting.meetingDate} (${meeting.timeSlot}) • ${meeting.mode}${meeting.location ? ` - ${meeting.location}` : ''}`,
      category: 'Schedule',
      relatedId: meeting.id,
      entityType: 'meeting',
      eventKey: `trainer_meeting:${meeting.id}:${effectiveTrainerId}`,
      metadata: {
        targetRole: 'trainer',
        trainerId: String(effectiveTrainerId),
        meetingId: meeting.id,
        meetingDate: meeting.meetingDate,
      },
    }).catch((err) => console.warn('Meeting notification warning:', err.message));

    return res.status(201).json({ success: true, meeting });
  } catch (err) {
    console.error('Error creating trainer meeting:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to create meeting' });
  }
});

trainerScheduleRouter.patch('/meetings/:id', validateParams(intIdParamSchema), validateBody(updateMeetingSchema), async (req, res) => {
  try {
    await ensureScheduleTables();
    const meetingId = req.validatedParams.id;
    const updates = req.validatedBody;
    const isTrainerRole = req.user?.role === 'trainer';
    const effectiveTrainerId = isTrainerRole ? await resolveEffectiveTrainerId(req.user) : null;

    const existingRes = await dbQuery(req, 'SELECT * FROM trainer_meetings WHERE id = $1 LIMIT 1', [meetingId]);
    const existing = existingRes.rows[0];
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Meeting not found' });
    }

    if (isTrainerRole && (!effectiveTrainerId || Number(existing.trainer_id) !== Number(effectiveTrainerId))) {
      return res.status(403).json({ success: false, error: 'Access denied for this meeting' });
    }

    const updatedRes = await dbQuery(
      req,
      `UPDATE trainer_meetings
       SET title = COALESCE($1, title),
           meeting_type = COALESCE($2, meeting_type),
           meeting_date = COALESCE($3::date, meeting_date),
           time_slot = COALESCE($4, time_slot),
           mode = COALESCE($5, mode),
           location = COALESCE($6, location),
           attendees_count = COALESCE($7, attendees_count),
           reschedule_note = COALESCE($8, reschedule_note),
           status = COALESCE($9, status),
           updated_at = NOW()
       WHERE id = $10
       RETURNING *`,
      [
        updates.title ?? null,
        updates.meetingType ?? null,
        updates.meetingDate ?? null,
        updates.timeSlot ?? null,
        updates.mode ?? null,
        updates.location ?? null,
        updates.attendeesCount ?? null,
        updates.rescheduleNote ?? null,
        updates.status ?? null,
        meetingId,
      ]
    );

    return res.json({ success: true, meeting: formatTrainerMeetingRow(updatedRes.rows[0]) });
  } catch (err) {
    console.error('Error updating trainer meeting:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to update meeting' });
  }
});

const updateTrainerProfileSchema = z.object({
  name: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120).optional(),
  phone: z
    .string()
    .trim()
    .transform((v) => v.replace(/\D/g, ''))
    .refine((v) => v.length === 10, 'Phone number must be exactly 10 digits')
    .optional(),
  alternatePhone: z
    .string()
    .trim()
    .transform((v) => v.replace(/\D/g, ''))
    .refine((v) => v === '' || v.length === 10, 'Alternate phone must be 10 digits or empty')
    .optional(),
  email: z.string().trim().email('Please enter a valid email address').max(150).optional(),
  address: z.string().trim().max(500).optional(),
  bio: z.string().trim().max(1500).optional(),
  skills: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  photoUrl: z
    .string()
    .max(95000, 'Profile photo is too large (max ~70KB encoded)')
    .refine(
      (v) => v === '' || /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(v) || /^https?:\/\//i.test(v),
      'Invalid profile photo format'
    )
    .optional(),
});

let requestsTablesEnsured = false;

async function ensureRequestsTables() {
  if (requestsTablesEnsured) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS trainer_profile_requests (
      id BIGSERIAL PRIMARY KEY,
      trainer_id INTEGER NOT NULL,
      requested_by_user_id INTEGER,
      payload JSONB NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending',
      reviewed_by INTEGER,
      reviewed_at TIMESTAMPTZ,
      admin_note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS trainer_leave_requests (
      id BIGSERIAL PRIMARY KEY,
      trainer_id INTEGER NOT NULL,
      trainer_name TEXT DEFAULT '',
      leave_type TEXT NOT NULL DEFAULT 'Casual',
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      total_days INTEGER NOT NULL,
      reason TEXT NOT NULL,
      affected_batch_id INTEGER,
      affected_batch_name TEXT DEFAULT '',
      cover_note TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending',
      applied_on DATE NOT NULL DEFAULT CURRENT_DATE,
      reviewed_by INTEGER,
      reviewed_at TIMESTAMPTZ,
      admin_note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
    await pool.query(`
    ALTER TABLE trainer_leave_requests
      ADD COLUMN IF NOT EXISTS affected_scope TEXT NOT NULL DEFAULT 'All',
      ADD COLUMN IF NOT EXISTS affected_batch_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS affected_batch_names JSONB NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS unavailability_details TEXT NOT NULL DEFAULT '';
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS trainer_batch_transfer_requests (
      id BIGSERIAL PRIMARY KEY,
      trainer_id INTEGER NOT NULL,
      trainer_name TEXT DEFAULT '',
      student_id INTEGER NOT NULL,
      student_name TEXT NOT NULL,
      current_batch_id INTEGER,
      current_batch_name TEXT DEFAULT '',
      requested_batch_id INTEGER NOT NULL,
      requested_batch_name TEXT DEFAULT '',
      reason TEXT NOT NULL,
      requested_date DATE NOT NULL DEFAULT CURRENT_DATE,
      approval_status TEXT NOT NULL DEFAULT 'Pending',
      reviewed_by INTEGER,
      reviewed_at TIMESTAMPTZ,
      admin_note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  requestsTablesEnsured = true;
}

function formatLeaveRequestRow(r) {
  if (!r) return null;
  const affectedBatchIds = Array.isArray(r.affected_batch_ids)
    ? r.affected_batch_ids.map(Number).filter((n) => Number.isFinite(n))
    : r.affected_batch_id
    ? [Number(r.affected_batch_id)]
    : [];
  const affectedBatchNames = Array.isArray(r.affected_batch_names)
    ? r.affected_batch_names.filter(Boolean)
    : r.affected_batch_name
    ? [r.affected_batch_name]
    : [];

  return {
    id: r.id,
    trainerId: r.trainer_id,
    trainerName: r.trainer_name || '',
    leaveType: r.leave_type,
    startDate: formatDateOnly(r.start_date),
    endDate: formatDateOnly(r.end_date),
    totalDays: Number(r.total_days || 0),
    reason: r.reason || '',
    affectedScope:
      r.affected_scope || (affectedBatchIds.length > 0 ? 'Specific' : 'All'),
    affectedBatchId: r.affected_batch_id || affectedBatchIds[0] || null,
    affectedBatchIds,
    affectedBatchName:
      r.affected_batch_name || affectedBatchNames.join(', ') || '',
    affectedBatchNames,
    unavailabilityDetails: r.unavailability_details || '',
    coverNote: r.cover_note || '',
    status: r.status || 'Pending',
    appliedOn: formatDateOnly(r.applied_on || r.created_at),
    reviewedBy: r.reviewed_by || null,
    reviewedAt: r.reviewed_at || null,
    adminNote: r.admin_note || '',
    createdAt: r.created_at,
  };
}

function formatTransferRequestRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    trainerId: r.trainer_id,
    trainerName: r.trainer_name || '',
    studentId: r.student_id,
    studentName: r.student_name,
    currentBatchId: r.current_batch_id || null,
    currentBatchName: r.current_batch_name || '',
    requestedBatchId: r.requested_batch_id,
    requestedBatchName: r.requested_batch_name || '',
    reason: r.reason || '',
    requestedDate: formatDateOnly(r.requested_date || r.created_at),
    approvalStatus: r.approval_status || 'Pending',
    reviewedBy: r.reviewed_by || null,
    reviewedAt: r.reviewed_at || null,
    adminNote: r.admin_note || '',
    createdAt: r.created_at,
  };
}

const createLeaveRequestSchema = z.object({
  leaveType: z.enum(['Casual', 'Sick', 'Paid', 'Emergency']),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  totalDays: z.coerce.number().int().min(1).max(90).optional(),
  reason: z.string().trim().min(3, 'Reason is required').max(1000),
  affectedScope: z.enum(['All', 'Specific']).optional().default('All'),
  affectedBatchId: z.coerce.number().int().positive().nullable().optional(),
  affectedBatchIds: z.array(z.coerce.number().int().positive()).max(50).optional().default([]),
  affectedBatchNames: z.array(z.string().trim().max(150)).max(50).optional().default([]),
  unavailabilityDetails: z.string().trim().max(500).optional().default(''),
  coverNote: z.string().trim().max(500).optional().default(''),
});

const createTransferRequestSchema = z.object({
  studentId: z.coerce.number().int().positive(),
  currentBatchId: z.coerce.number().int().positive().nullable().optional(),
  requestedBatchId: z.coerce.number().int().positive(),
  reason: z.string().trim().min(3, 'Reason is required').max(1000),
  requestedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

trainerScheduleRouter.post('/profile-request', validateBody(updateTrainerProfileSchema), async (req, res) => {
  try {
    await ensureTrainerProfileColumns();
    const effectiveTrainerId = await resolveEffectiveTrainerId(req.user);
    if (!effectiveTrainerId) {
      return res.status(404).json({ success: false, error: 'No linked trainer profile found' });
    }

    const updates = req.validatedBody;

    // Ensure table exists
    await pool.query(`
      CREATE TABLE IF NOT EXISTS trainer_profile_requests (
        id BIGSERIAL PRIMARY KEY,
        trainer_id INTEGER NOT NULL,
        requested_by_user_id INTEGER,
        payload JSONB NOT NULL,
        status TEXT NOT NULL DEFAULT 'Pending',
        reviewed_by INTEGER,
        reviewed_at TIMESTAMPTZ,
        admin_note TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // Prevent duplicate pending requests for the same trainer
    const existing = await pool.query(
      `SELECT id FROM trainer_profile_requests
       WHERE trainer_id = $1 AND status = 'Pending'
       ORDER BY created_at DESC LIMIT 1`,
      [effectiveTrainerId]
    );
    if (existing.rows[0]) {
      return res.status(409).json({
        success: false,
        error: 'You already have a profile update request pending Admin approval.',
      });
    }

    const insertRes = await dbQuery(
      req,
      `INSERT INTO trainer_profile_requests (trainer_id, requested_by_user_id, payload, status)
       VALUES ($1, $2, $3::jsonb, 'Pending')
       RETURNING id, created_at, status, payload`,
      [effectiveTrainerId, req.user?.id || null, JSON.stringify(updates)]
    );

    const row = insertRes.rows[0];

    await createNotification({
      type: 'trainer_profile_request',
      title: `Profile update request: ${req.user?.name || 'Trainer'}`,
      description: 'A trainer has requested changes to their profile details. Review and approve in Admin.',
      category: 'Requests',
      related_id: row.id,
      entity_type: 'trainer_profile_request',
      event_key: `trainer_profile_request:${row.id}`,
      metadata: {
        trainerId: effectiveTrainerId,
        requestedByUserId: req.user?.id || null,
        fields: Object.keys(updates),
      },
    }).catch(() => {});

    return res.status(201).json({
      success: true,
      pendingProfileRequest: {
        id: row.id,
        createdAt: row.created_at,
        status: row.status,
        payload: row.payload,
      },
    });
  } catch (err) {
    console.error('Error submitting trainer profile request:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to submit profile update request' });
  }
});


async function fetchFormattedTrainerProfile(req, trainerId) {
  const trainerRes = await dbQuery(
    req,
    `SELECT
       id, employee_id, name, role, department, phone, alternate_phone,
       email, address, qualification, experience, status, bio,
       skills, assigned_courses, assigned_batches, photo_url,
       TO_CHAR(joining_date, 'YYYY-MM-DD') AS joining_date
     FROM trainers
     WHERE id = $1
     LIMIT 1`,
    [trainerId]
  );

  const row = trainerRes.rows[0];
  if (!row) return null;

  const assignedBatchNames = Array.isArray(row.assigned_batches) ? row.assigned_batches : [];
  const lowerNames = Array.from(
    new Set(assignedBatchNames.map((n) => String(n || '').trim().toLowerCase()).filter(Boolean))
  );

  const batchesRes = await dbQuery(
    req,
    `SELECT
       b.id,
       b.batch_code,
       b.batch_name,
       b.schedule_time,
       b.working_days,
       b.mode,
       b.room,
       b.status,
       TO_CHAR(b.start_date, 'YYYY-MM-DD') AS start_date,
       TO_CHAR(b.end_date, 'YYYY-MM-DD') AS end_date,
       c.name AS course_name,
       COALESCE((
         SELECT COUNT(*)::int FROM enrollments e
         WHERE e.batch_id = b.id
           AND e.deleted_at IS NULL
           AND COALESCE(e.lifecycle_status, 'Active') IN ('Active', 'On Hold')
       ), b.current_enrolled, 0) AS active_enrolled_count
     FROM batches b
     LEFT JOIN courses c ON b.course_id = c.id
     WHERE b.deleted_at IS NULL
       AND (
         b.trainer_id = $1
         OR (CARDINALITY($2::text[]) > 0 AND LOWER(TRIM(b.batch_name)) = ANY($2::text[]))
       )
     ORDER BY b.id ASC`,
    [row.id, lowerNames]
  );

  const batches = batchesRes.rows.map((b) => ({
    id: b.id,
    batchCode: b.batch_code || `BATCH-${String(b.id).padStart(3, '0')}`,
    name: b.batch_name,
    course: b.course_name || 'General Program',
    timing: b.schedule_time || 'TBD',
    workingDays: b.working_days || 'Mon-Fri',
    mode: b.mode || 'Classroom',
    room: b.room || 'Lab 1',
    status: b.status || 'Ongoing',
    startDate: formatDateOnly(b.start_date),
    endDate: formatDateOnly(b.end_date),
    studentCount: Number(b.active_enrolled_count || 0),
  }));

  return {
    id: row.id,
    employeeId: row.employee_id || `EMP-${String(row.id).padStart(3, '0')}`,
    name: row.name || req.user?.name || '',
    role: row.role || 'Technical Trainer',
    department: row.department || 'Academic Faculty',
    status: row.status || 'Full Time',
    phone: row.phone || '',
    alternatePhone: row.alternate_phone || '',
    email: row.email || req.user?.email || '',
    address: row.address || '',
    qualification: row.qualification || '',
    experience: row.experience || '',
    bio: row.bio || '',
    skills: Array.isArray(row.skills) ? row.skills : [],
    photoUrl: row.photo_url || '',
    joiningDate: row.joining_date || '',
    assignedCourses: Array.isArray(row.assigned_courses) ? row.assigned_courses : [],
    assignedBatches: batches,
    assignedBatchNames,
  };
}

trainerScheduleRouter.get('/profile', async (req, res) => {
  try {
    await ensureTrainerProfileColumns();
    const isTrainerRole = req.user?.role === 'trainer';
    const effectiveTrainerId = isTrainerRole
      ? await resolveEffectiveTrainerId(req.user)
      : (req.query.trainerId ? Number(req.query.trainerId) : null);

    if (!effectiveTrainerId) {
      return res.json({
        success: true,
        profile: {
          id: null,
          employeeId: 'Not Linked',
          name: req.user?.name || 'Faculty Member',
          role: 'Technical Trainer',
          department: 'Academic Faculty',
          status: 'Full Time',
          phone: '',
          alternatePhone: '',
          email: req.user?.email || '',
          address: '',
          qualification: '',
          experience: '',
          bio: '',
          skills: [],
          photoUrl: '',
          joiningDate: '',
          assignedCourses: [],
          assignedBatches: [],
          assignedBatchNames: [],
        },
      });
    }

        const profile = await fetchFormattedTrainerProfile(req, effectiveTrainerId);
    if (!profile) {
      return res.status(404).json({ success: false, error: 'Trainer profile not found' });
    }

    // Ensure request tables exist before querying
    await ensureRequestsTables().catch(() => {});
    let pendingRow = null;
    try {
      const pendingRes = await dbQuery(
        req,
        `SELECT id, payload, created_at
         FROM trainer_profile_requests
         WHERE trainer_id = $1 AND status = 'Pending'
         ORDER BY created_at DESC
         LIMIT 1`,
        [effectiveTrainerId]
      );
      pendingRow = pendingRes.rows[0] || null;
    } catch {
      pendingRow = null;
    }

    return res.json({
      success: true,
      profile,
      pendingProfileRequest: pendingRow
        ? {
            id: pendingRow.id,
            createdAt: pendingRow.created_at,
            payload: pendingRow.payload,
          }
        : null,
    });
  } catch (err) {
    console.error('Error fetching trainer profile:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load profile' });
  }
});

async function handleUpdateTrainerProfile(req, res) {
  try {
    await ensureTrainerProfileColumns();
    const isTrainerRole = req.user?.role === 'trainer';
    const effectiveTrainerId = isTrainerRole
      ? await resolveEffectiveTrainerId(req.user)
      : (req.body?.trainerId ? Number(req.body.trainerId) : null);

    if (!effectiveTrainerId) {
      return res.status(404).json({ success: false, error: 'No linked trainer profile found for this account' });
    }

    const updates = req.validatedBody;
    const normalizedEmail = updates.email ? updates.email.toLowerCase() : null;

    if (normalizedEmail && req.user?.id) {
      const dupCheck = await pool.query(
        'SELECT id FROM crm_users WHERE LOWER(email) = $1 AND id <> $2 LIMIT 1',
        [normalizedEmail, req.user.id]
      );
      if (dupCheck.rows.length > 0) {
        return res.status(409).json({ success: false, error: 'That email address is already used by another account' });
      }
    }

    await dbQuery(
      req,
      `UPDATE trainers
       SET name = COALESCE($1, name),
           phone = COALESCE($2, phone),
           alternate_phone = CASE WHEN $3::boolean THEN $4 ELSE alternate_phone END,
           email = COALESCE($5, email),
           address = CASE WHEN $6::boolean THEN $7 ELSE address END,
           bio = CASE WHEN $8::boolean THEN $9 ELSE bio END,
           skills = CASE WHEN $10::boolean THEN $11::jsonb ELSE skills END,
           photo_url = CASE WHEN $12::boolean THEN $13 ELSE photo_url END
       WHERE id = $14`,
      [
        updates.name ?? null,
        updates.phone ?? null,
        updates.alternatePhone !== undefined,
        updates.alternatePhone ?? '',
        normalizedEmail,
        updates.address !== undefined,
        updates.address ?? '',
        updates.bio !== undefined,
        updates.bio ?? '',
        updates.skills !== undefined,
        JSON.stringify(updates.skills ?? []),
        updates.photoUrl !== undefined,
        updates.photoUrl ?? '',
        effectiveTrainerId,
      ]
    );

    // Keep crm_users display name & login email in sync for the logged-in trainer
    if (isTrainerRole && req.user?.id && (updates.name !== undefined || normalizedEmail !== null)) {
      await withDbContext(req.user, async (client) => {
        await client.query(
          `UPDATE crm_users
           SET name = COALESCE($1, name),
               email = COALESCE($2, email),
               updated_at = NOW()
           WHERE id = $3`,
          [updates.name ?? null, normalizedEmail, req.user.id]
        );
      });
    }

    await recordAudit(pool, {
      actor: req.user,
      action: 'trainer_profile_updated',
      entityType: 'trainers',
      entityId: effectiveTrainerId,
      changes: {
        fieldsUpdated: Object.keys(updates).filter((k) => k !== 'photoUrl'),
        photoUpdated: updates.photoUrl !== undefined,
      },
      req,
    });

    const profile = await fetchFormattedTrainerProfile(req, effectiveTrainerId);
    return res.json({
      success: true,
      message: 'Profile updated successfully',
      profile,
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ success: false, error: 'That email address is already in use' });
    }
    console.error('Error updating trainer profile:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to update profile' });
  }
}

trainerScheduleRouter.put('/profile', validateBody(updateTrainerProfileSchema), handleUpdateTrainerProfile);
trainerScheduleRouter.patch('/profile', validateBody(updateTrainerProfileSchema), handleUpdateTrainerProfile);

// ================= TRAINER REQUESTS (Leave + Batch Transfer) =================

trainerScheduleRouter.get('/requests', async (req, res) => {
  try {
    await ensureRequestsTables();
    const effectiveTrainerId = await resolveEffectiveTrainerId(req.user);
    const todayYMD = getTodayISTDateStr();

    if (!effectiveTrainerId) {
      return res.json({
        success: true,
        leaveRequests: [],
        transferRequests: [],
        leaveBalance: 12,
        myBatches: [],
        myStudents: [],
        availableBatches: [],
      });
    }

    const trainerRes = await dbQuery(
      req,
      'SELECT id, name, assigned_batches FROM trainers WHERE id = $1 LIMIT 1',
      [effectiveTrainerId]
    );
    const trainerName = trainerRes.rows[0]?.name || req.user?.name || 'Trainer';
    const assignedBatchNames = Array.isArray(trainerRes.rows[0]?.assigned_batches)
      ? trainerRes.rows[0].assigned_batches
      : [];
    const lowerNames = Array.from(
      new Set(assignedBatchNames.map((n) => String(n || '').trim().toLowerCase()).filter(Boolean))
    );

    const [leaveRes, transferRes, myBatchesRes, availableBatchesRes, studentsRes, approvedDaysRes] =
      await Promise.all([
        dbQuery(
          req,
          `SELECT * FROM trainer_leave_requests
           WHERE trainer_id = $1
           ORDER BY created_at DESC, id DESC`,
          [effectiveTrainerId]
        ),
        dbQuery(
          req,
          `SELECT * FROM trainer_batch_transfer_requests
           WHERE trainer_id = $1
           ORDER BY created_at DESC, id DESC`,
          [effectiveTrainerId]
        ),
        dbQuery(
          req,
          `SELECT b.id, b.batch_code, b.batch_name, b.status, c.name AS course_name
           FROM batches b
           LEFT JOIN courses c ON b.course_id = c.id
           WHERE b.deleted_at IS NULL
             AND (
               b.trainer_id = $1
               OR (CARDINALITY($2::text[]) > 0 AND LOWER(TRIM(b.batch_name)) = ANY($2::text[]))
             )
           ORDER BY b.id ASC`,
          [effectiveTrainerId, lowerNames]
        ),
        dbQuery(
          req,
          `SELECT b.id, b.batch_code, b.batch_name, b.status, c.name AS course_name
           FROM batches b
           LEFT JOIN courses c ON b.course_id = c.id
           WHERE b.deleted_at IS NULL
             AND LOWER(COALESCE(b.status, 'ongoing')) NOT IN ('completed', 'cancelled')
           ORDER BY b.id ASC`
        ),
        dbQuery(
          req,
          `SELECT s.id,
                  TRIM(CONCAT_WS(' ', s.first_name, s.last_name)) AS student_name,
                  e.batch_id,
                  b.batch_name,
                  c.name AS course_name
           FROM enrollments e
           JOIN students s ON s.id = e.student_id
           JOIN batches b ON b.id = e.batch_id
           LEFT JOIN courses c ON c.id = e.course_id
           WHERE e.deleted_at IS NULL
             AND s.deleted_at IS NULL
             AND COALESCE(e.lifecycle_status, 'Active') IN ('Active', 'On Hold')
             AND b.deleted_at IS NULL
             AND (
               b.trainer_id = $1
               OR (CARDINALITY($2::text[]) > 0 AND LOWER(TRIM(b.batch_name)) = ANY($2::text[]))
             )
           ORDER BY s.first_name ASC, s.id ASC`,
          [effectiveTrainerId, lowerNames]
        ),
        dbQuery(
          req,
          `SELECT COALESCE(SUM(total_days), 0)::int AS approved_days
           FROM trainer_leave_requests
           WHERE trainer_id = $1
             AND status = 'Approved'
             AND EXTRACT(YEAR FROM start_date) = EXTRACT(YEAR FROM CURRENT_DATE)`,
          [effectiveTrainerId]
        ),
      ]);

    const totalAllocation = 12;
    const usedDays = Number(approvedDaysRes.rows[0]?.approved_days || 0);
    const leaveBalance = Math.max(0, totalAllocation - usedDays);

    const myBatches = myBatchesRes.rows.map((b) => ({
      id: b.id,
      batchCode: b.batch_code || `BATCH-${String(b.id).padStart(3, '0')}`,
      name: b.batch_name,
      course: b.course_name || '',
      status: b.status || 'Ongoing',
    }));

    const availableBatches = availableBatchesRes.rows.map((b) => ({
      id: b.id,
      batchCode: b.batch_code || `BATCH-${String(b.id).padStart(3, '0')}`,
      name: b.batch_name,
      course: b.course_name || '',
      status: b.status || 'Ongoing',
    }));

    const myStudents = studentsRes.rows.map((s) => ({
      id: s.id,
      name: s.student_name || 'Student',
      batchId: s.batch_id,
      batchName: s.batch_name || 'No Batch',
      currentBatch: s.batch_name || 'No Batch',
      course: s.course_name || '',
    }));

    return res.json({
      success: true,
      today: todayYMD,
      trainerName,
      leaveBalance,
      leaveRequests: leaveRes.rows.map(formatLeaveRequestRow),
      transferRequests: transferRes.rows.map(formatTransferRequestRow),
      myBatches,
      myStudents,
      availableBatches,
    });
  } catch (err) {
    console.error('Error fetching trainer requests:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load requests' });
  }
});

trainerScheduleRouter.post('/requests/leave', validateBody(createLeaveRequestSchema), async (req, res) => {
  try {
    await ensureRequestsTables();
    const effectiveTrainerId = await resolveEffectiveTrainerId(req.user);
    if (!effectiveTrainerId) {
      return res.status(404).json({ success: false, error: 'No linked trainer profile found' });
    }

    const payload = req.validatedBody;
    const start = new Date(`${payload.startDate}T00:00:00Z`);
    const end = new Date(`${payload.endDate}T00:00:00Z`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
      return res.status(400).json({ success: false, error: 'End date must be on or after start date' });
    }
    const totalDays =
      payload.totalDays ||
      Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;

    const scope = payload.affectedScope === 'Specific' ? 'Specific' : 'All';
    let batchIds = [];
    let batchNames = [];

    if (scope === 'Specific') {
      batchIds = Array.from(
        new Set(
          [
            ...(payload.affectedBatchIds || []),
            ...(payload.affectedBatchId ? [payload.affectedBatchId] : []),
          ]
            .map(Number)
            .filter((n) => Number.isFinite(n) && n > 0)
        )
      );

      if (batchIds.length === 0 && !String(payload.unavailabilityDetails || '').trim()) {
        return res.status(400).json({
          success: false,
          error: 'Select at least one affected batch or enter partial unavailability details',
        });
      }

      if (batchIds.length > 0) {
        const bRes = await dbQuery(
          req,
          `SELECT id, batch_name FROM batches WHERE id = ANY($1::int[]) AND deleted_at IS NULL`,
          [batchIds]
        );
        const nameById = new Map(bRes.rows.map((b) => [Number(b.id), b.batch_name]));
        batchNames = batchIds.map((id) => nameById.get(id)).filter(Boolean);
        if (batchNames.length === 0) {
          batchNames = (payload.affectedBatchNames || []).filter(Boolean);
        }
      }
    }

    const trainerRes = await dbQuery(req, 'SELECT name FROM trainers WHERE id = $1 LIMIT 1', [
      effectiveTrainerId,
    ]);
    const trainerName = trainerRes.rows[0]?.name || req.user?.name || 'Trainer';

    const insertRes = await dbQuery(
      req,
      `INSERT INTO trainer_leave_requests (
         trainer_id, trainer_name, leave_type, start_date, end_date,
         total_days, reason,
         affected_scope, affected_batch_id, affected_batch_name,
         affected_batch_ids, affected_batch_names, unavailability_details,
         cover_note, status
       )
       VALUES ($1, $2, $3, $4::date, $5::date, $6, $7,
               $8, $9, $10, $11::jsonb, $12::jsonb, $13, $14, 'Pending')
       RETURNING *`,
      [
        effectiveTrainerId,
        trainerName,
        payload.leaveType,
        payload.startDate,
        payload.endDate,
        totalDays,
        payload.reason,
        scope,
        batchIds[0] || null,
        batchNames[0] || '',
        JSON.stringify(batchIds),
        JSON.stringify(batchNames),
        payload.unavailabilityDetails || '',
        payload.coverNote || '',
      ]
    );

    const request = formatLeaveRequestRow(insertRes.rows[0]);

    const scopeText =
      scope === 'Specific'
        ? batchNames.length
          ? `Specific batches: ${batchNames.join(', ')}`
          : 'Partial unavailability'
        : 'All batches affected (Full Day)';

    await createNotification({
      type: 'trainer_leave_request',
      title: `Leave Request: ${trainerName} (${payload.leaveType})`,
      description: `${formatDateOnly(payload.startDate)} to ${formatDateOnly(payload.endDate)} • ${totalDays} day(s) • ${scopeText}. Reason: ${payload.reason}`,
      category: 'Requests',
      related_id: request.id,
      entity_type: 'trainer_leave_request',
      event_key: `trainer_leave_request:${request.id}`,
      metadata: {
        targetRoles: ['admin', 'director'],
        trainerId: effectiveTrainerId,
        leaveRequestId: request.id,
        totalDays,
        affectedScope: scope,
        affectedBatchNames: batchNames,
      },
    }).catch(() => {});

    return res.status(201).json({ success: true, request });
  } catch (err) {
    console.error('Error creating leave request:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to submit leave request' });
  }
});

trainerScheduleRouter.post(
  '/requests/leave/:id/cancel',
  validateParams(intIdParamSchema),
  async (req, res) => {
    try {
      await ensureRequestsTables();
      const effectiveTrainerId = await resolveEffectiveTrainerId(req.user);
      const requestId = req.validatedParams.id;

      const existingRes = await dbQuery(req, 'SELECT * FROM trainer_leave_requests WHERE id = $1 LIMIT 1', [
        requestId,
      ]);
      const existing = existingRes.rows[0];
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Leave request not found' });
      }
      if (Number(existing.trainer_id) !== Number(effectiveTrainerId)) {
        return res.status(403).json({ success: false, error: 'Access denied' });
      }
      if (existing.status !== 'Pending') {
        return res.status(400).json({ success: false, error: 'Only pending requests can be cancelled' });
      }

      const updatedRes = await dbQuery(
        req,
        `UPDATE trainer_leave_requests
         SET status = 'Cancelled', updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [requestId]
      );
      return res.json({ success: true, request: formatLeaveRequestRow(updatedRes.rows[0]) });
    } catch (err) {
      console.error('Error cancelling leave request:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to cancel leave request' });
    }
  }
);

trainerScheduleRouter.post(
  '/requests/batch-transfer',
  validateBody(createTransferRequestSchema),
  async (req, res) => {
    try {
      await ensureRequestsTables();
      const effectiveTrainerId = await resolveEffectiveTrainerId(req.user);
      if (!effectiveTrainerId) {
        return res.status(404).json({ success: false, error: 'No linked trainer profile found' });
      }

      const payload = req.validatedBody;

      const stuRes = await dbQuery(
        req,
        `SELECT s.id, TRIM(CONCAT_WS(' ', s.first_name, s.last_name)) AS student_name
         FROM students s
         WHERE s.id = $1 AND s.deleted_at IS NULL
         LIMIT 1`,
        [payload.studentId]
      );
      if (!stuRes.rows[0]) {
        return res.status(404).json({ success: false, error: 'Student not found' });
      }
      const studentName = stuRes.rows[0].student_name || 'Student';

      let currentBatchId = payload.currentBatchId || null;
      if (!currentBatchId) {
        const enrRes = await dbQuery(
          req,
          `SELECT batch_id FROM enrollments
           WHERE student_id = $1 AND deleted_at IS NULL
             AND COALESCE(lifecycle_status, 'Active') IN ('Active', 'On Hold')
           ORDER BY id DESC LIMIT 1`,
          [payload.studentId]
        );
        currentBatchId = enrRes.rows[0]?.batch_id || null;
      }

      const [curBatchRes, reqBatchRes] = await Promise.all([
        currentBatchId
          ? dbQuery(req, 'SELECT batch_name FROM batches WHERE id = $1 LIMIT 1', [currentBatchId])
          : Promise.resolve({ rows: [] }),
        dbQuery(req, 'SELECT batch_name, status FROM batches WHERE id = $1 AND deleted_at IS NULL LIMIT 1', [
          payload.requestedBatchId,
        ]),
      ]);

      if (!reqBatchRes.rows[0]) {
        return res.status(404).json({ success: false, error: 'Requested batch not found' });
      }
      const currentBatchName = curBatchRes.rows[0]?.batch_name || '';
      const requestedBatchName = reqBatchRes.rows[0]?.batch_name || '';

      if (currentBatchId && Number(currentBatchId) === Number(payload.requestedBatchId)) {
        return res.status(400).json({ success: false, error: 'Requested batch must be different from current batch' });
      }

      const trainerRes = await dbQuery(req, 'SELECT name FROM trainers WHERE id = $1 LIMIT 1', [
        effectiveTrainerId,
      ]);
      const trainerName = trainerRes.rows[0]?.name || req.user?.name || 'Trainer';

      const insertRes = await dbQuery(
        req,
        `INSERT INTO trainer_batch_transfer_requests (
           trainer_id, trainer_name, student_id, student_name,
           current_batch_id, current_batch_name,
           requested_batch_id, requested_batch_name,
           reason, requested_date, approval_status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10::date, CURRENT_DATE), 'Pending')
         RETURNING *`,
        [
          effectiveTrainerId,
          trainerName,
          payload.studentId,
          studentName,
          currentBatchId,
          currentBatchName,
          payload.requestedBatchId,
          requestedBatchName,
          payload.reason,
          payload.requestedDate || null,
        ]
      );

      const request = formatTransferRequestRow(insertRes.rows[0]);

      await createNotification({
        type: 'trainer_batch_transfer_request',
        title: `Batch Transfer Request: ${studentName}`,
        description: `${currentBatchName || 'Current Batch'} → ${requestedBatchName}. Requested by ${trainerName}. Reason: ${payload.reason}`,
        category: 'Requests',
        related_id: request.id,
        entity_type: 'trainer_batch_transfer_request',
        event_key: `trainer_batch_transfer_request:${request.id}`,
        metadata: {
          targetRoles: ['admin', 'director', 'coordinator'],
          trainerId: effectiveTrainerId,
          requestId: request.id,
          studentId: payload.studentId,
          requestedBatchId: payload.requestedBatchId,
        },
      }).catch(() => {});

      return res.status(201).json({ success: true, request });
    } catch (err) {
      console.error('Error creating batch transfer request:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to submit batch transfer request' });
    }
  }
);

trainerScheduleRouter.post(
  '/requests/batch-transfer/:id/cancel',
  validateParams(intIdParamSchema),
  async (req, res) => {
    try {
      await ensureRequestsTables();
      const effectiveTrainerId = await resolveEffectiveTrainerId(req.user);
      const requestId = req.validatedParams.id;

      const existingRes = await dbQuery(
        req,
        'SELECT * FROM trainer_batch_transfer_requests WHERE id = $1 LIMIT 1',
        [requestId]
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Transfer request not found' });
      }
      if (Number(existing.trainer_id) !== Number(effectiveTrainerId)) {
        return res.status(403).json({ success: false, error: 'Access denied' });
      }
      if (existing.approval_status !== 'Pending') {
        return res.status(400).json({ success: false, error: 'Only pending requests can be cancelled' });
      }

      const updatedRes = await dbQuery(
        req,
        `UPDATE trainer_batch_transfer_requests
         SET approval_status = 'Cancelled', updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [requestId]
      );
      return res.json({ success: true, request: formatTransferRequestRow(updatedRes.rows[0]) });
    } catch (err) {
      console.error('Error cancelling transfer request:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to cancel transfer request' });
    }
  }
);

async function syncStudentBatchEverywhere(req, { studentId, batchId, batchName, trainerName }) {
  const result = { enrollmentsUpdated: 0, studentsUpdated: 0, admissionsUpdated: 0 };
  if (!studentId || !batchId) return result;

  // 1. Inspect actual columns in DB so we never silently fail on schema differences
  const colRes = await dbQuery(
    req,
    `SELECT table_name, column_name
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name IN ('enrollments', 'students', 'admissions', 'admission')`
  );
  const colsByTable = {};
  for (const r of colRes.rows) {
    if (!colsByTable[r.table_name]) colsByTable[r.table_name] = new Set();
    colsByTable[r.table_name].add(r.column_name);
  }
  const eCols = colsByTable.enrollments || new Set();
  const sCols = colsByTable.students || new Set();
  const aCols = colsByTable.admissions || colsByTable.admission || new Set();
  const admissionsTable = colsByTable.admissions
    ? 'admissions'
    : colsByTable.admission
    ? 'admission'
    : null;

  // 2. Load student row (SELECT * so optional columns like admission_id don't break)
  const stuRes = await dbQuery(req, 'SELECT * FROM students WHERE id = $1 LIMIT 1', [studentId]);
  const stu = stuRes.rows[0];
  if (!stu) return result;

  const fullName =
    stu.full_name ||
    stu.name ||
    [stu.first_name, stu.last_name].filter(Boolean).join(' ').trim();

  // Resolve trainer name from requested batch if not provided
  let resolvedTrainerName = trainerName || '';
  if (!resolvedTrainerName) {
    const bRes = await dbQuery(
      req,
      `SELECT b.batch_name, COALESCE(t.name, b.instructor_name, '') AS trainer_name
       FROM batches b
       LEFT JOIN trainers t ON b.trainer_id = t.id
       WHERE b.id = $1 LIMIT 1`,
      [batchId]
    );
    resolvedTrainerName = bRes.rows[0]?.trainer_name || '';
  }

  // Optional linked admission_id from students or enrollments
  let linkedAdmissionId = stu.admission_id || null;
  if (!linkedAdmissionId && eCols.has('admission_id')) {
    const enrLink = await dbQuery(
      req,
      `SELECT admission_id FROM enrollments
       WHERE student_id = $1 AND admission_id IS NOT NULL
       ORDER BY id DESC LIMIT 1`,
      [studentId]
    ).catch(() => ({ rows: [] }));
    linkedAdmissionId = enrLink.rows[0]?.admission_id || null;
  }

  // 3. Update enrollments
  if (eCols.has('batch_id')) {
    const where = ['student_id = $2'];
    if (eCols.has('deleted_at')) where.push('deleted_at IS NULL');
    if (eCols.has('lifecycle_status')) {
      where.push("COALESCE(lifecycle_status, 'Active') IN ('Active', 'On Hold')");
    }
    let upd = await dbQuery(
      req,
      `UPDATE enrollments SET batch_id = $1 WHERE ${where.join(' AND ')}`,
      [batchId, studentId]
    );
    result.enrollmentsUpdated = upd.rowCount || 0;

    if (result.enrollmentsUpdated === 0) {
      upd = await dbQuery(
        req,
        `UPDATE enrollments SET batch_id = $1 WHERE student_id = $2`,
        [batchId, studentId]
      );
      result.enrollmentsUpdated = upd.rowCount || 0;
    }
  }

  // 4. Update students (denormalized batch columns)
  if (sCols.size > 0) {
    const sets = [];
    const params = [];
    const p = (v) => {
      params.push(v);
      return `$${params.length}`;
    };
    const pName = p(batchName || '');
    if (sCols.has('batch')) sets.push(`batch = ${pName}`);
    if (sCols.has('batch_name')) sets.push(`batch_name = ${pName}`);
    if (sCols.has('current_batch')) sets.push(`current_batch = ${pName}`);
    if (sCols.has('allotted_batch')) sets.push(`allotted_batch = ${pName}`);
    if (sCols.has('batch_id')) {
      const pId = p(batchId);
      sets.push(`batch_id = ${pId}`);
    }
    if (sCols.has('updated_at')) sets.push('updated_at = NOW()');

    if (sets.length > 0) {
      const pStuId = p(studentId);
      const upd = await dbQuery(
        req,
        `UPDATE students SET ${sets.join(', ')} WHERE id = ${pStuId}`,
        params
      );
      result.studentsUpdated = upd.rowCount || 0;
    }
  }

  // 5. Update admissions table (this is what AdmissionsModule.jsx displays)
  if (admissionsTable && aCols.size > 0) {
    const sets = [];
    const params = [];
    const p = (v) => {
      params.push(v);
      return `$${params.length}`;
    };

    const pBatchName = p(batchName || '');
    if (aCols.has('batch')) sets.push(`batch = ${pBatchName}`);
    if (aCols.has('batch_name')) sets.push(`batch_name = ${pBatchName}`);
    if (aCols.has('allotted_batch')) sets.push(`allotted_batch = ${pBatchName}`);
    if (aCols.has('current_batch')) sets.push(`current_batch = ${pBatchName}`);
    if (aCols.has('batch_id')) {
      const pBatchId = p(batchId);
      sets.push(`batch_id = ${pBatchId}`);
    }
    if (resolvedTrainerName) {
      const pTrainer = p(resolvedTrainerName);
      if (aCols.has('trainer')) sets.push(`trainer = ${pTrainer}`);
      if (aCols.has('trainer_name')) sets.push(`trainer_name = ${pTrainer}`);
      if (aCols.has('instructor_name')) sets.push(`instructor_name = ${pTrainer}`);
    }
    if (aCols.has('updated_at')) sets.push('updated_at = NOW()');

    if (sets.length > 0) {
      const whereParts = [];

      if (linkedAdmissionId && aCols.has('id')) {
        const pLinked = p(linkedAdmissionId);
        whereParts.push(`id = ${pLinked}`);
      }
      if (aCols.has('student_id')) {
        const pStuId = p(studentId);
        whereParts.push(`student_id = ${pStuId}`);
      }
      if (aCols.has('admission_no') && stu.admission_no) {
        const pAdmNo = p(String(stu.admission_no));
        whereParts.push(`LOWER(TRIM(COALESCE(admission_no, ''))) = LOWER(TRIM(${pAdmNo}))`);
      }
      if (aCols.has('phone') && stu.phone) {
        const cleanPhone = String(stu.phone).replace(/\D/g, '').slice(-10);
        if (cleanPhone.length === 10) {
          const pPhone = p(cleanPhone);
          whereParts.push(`RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', '', 'g'), 10) = ${pPhone}`);
        }
      }
      if (aCols.has('email') && stu.email) {
        const pEmail = p(String(stu.email).trim().toLowerCase());
        whereParts.push(`LOWER(TRIM(COALESCE(email, ''))) = ${pEmail}`);
      }
      if (aCols.has('student_name') && fullName) {
        const pName = p(String(fullName).trim());
        whereParts.push(`LOWER(TRIM(COALESCE(student_name, ''))) = LOWER(TRIM(${pName}))`);
      }

      const deletedFilters = [];
      if (aCols.has('deleted_at')) deletedFilters.push('deleted_at IS NULL');
      if (aCols.has('student_deleted')) deletedFilters.push('COALESCE(student_deleted, FALSE) = FALSE');

      if (whereParts.length > 0) {
        const sqlWhere = `(${whereParts.join(' OR ')})${
          deletedFilters.length ? ` AND ${deletedFilters.join(' AND ')}` : ''
        }`;
        const upd = await dbQuery(
          req,
          `UPDATE ${admissionsTable} SET ${sets.join(', ')} WHERE ${sqlWhere}`,
          params
        );
        result.admissionsUpdated = upd.rowCount || 0;
      }
    }
  }

  return result;
}

// ================= ADMIN REQUEST APPROVALS =================

function requireAdminRole(req, res) {
  const role = String(req.user?.role || '').toLowerCase();
  if (!['admin', 'director', 'coordinator', 'superadmin'].includes(role)) {
    res.status(403).json({ success: false, error: 'Admin access required' });
    return false;
  }
  return true;
}

async function sendTrainerEmailSafe({ toEmail, subject, text, html }) {
  if (!toEmail) return;
  try {
    const mailer = await import('../utils/mailer.js').catch(() => null);
    if (!mailer) return;

    if (typeof mailer.sendMail === 'function') {
      await mailer.sendMail({ to: toEmail, subject, text, html });
    } else if (typeof mailer.sendEmail === 'function') {
      await mailer.sendEmail({ to: toEmail, subject, text, html });
    } else if (typeof mailer.default === 'function') {
      await mailer.default({ to: toEmail, subject, text, html });
    } else if (mailer.default?.sendMail) {
      await mailer.default.sendMail({ to: toEmail, subject, text, html });
    } else if (mailer.transporter?.sendMail) {
      await mailer.transporter.sendMail({
        from: process.env.MAIL_FROM_EMAIL || process.env.BREVO_SENDER_EMAIL || 'no-reply@edupulse.local',
        to: toEmail,
        subject,
        text,
        html,
      });
    }
  } catch (err) {
    console.warn('Leave approval email warning:', err.message);
  }
}

trainerScheduleRouter.get('/admin/requests', async (req, res) => {
  try {
    if (!requireAdminRole(req, res)) return;
    await ensureRequestsTables();

    const [leaveRes, transferRes, profileRes] = await Promise.all([
      dbQuery(req, 'SELECT * FROM trainer_leave_requests ORDER BY created_at DESC, id DESC'),
      dbQuery(req, 'SELECT * FROM trainer_batch_transfer_requests ORDER BY created_at DESC, id DESC'),
      dbQuery(
        req,
        `SELECT r.*, t.name AS trainer_name, t.email AS trainer_email, t.employee_id
         FROM trainer_profile_requests r
         LEFT JOIN trainers t ON t.id = r.trainer_id
         ORDER BY r.created_at DESC, r.id DESC`
      ),
    ]);

    return res.json({
      success: true,
      leaveRequests: leaveRes.rows.map(formatLeaveRequestRow),
      transferRequests: transferRes.rows.map(formatTransferRequestRow),
      profileRequests: profileRes.rows.map((r) => ({
        id: r.id,
        trainerId: r.trainer_id,
        trainerName: r.trainer_name || 'Trainer',
        trainerEmail: r.trainer_email || '',
        employeeId: r.employee_id || '',
        payload: r.payload || {},
        status: r.status || 'Pending',
        adminNote: r.admin_note || '',
        createdAt: r.created_at,
        reviewedAt: r.reviewed_at,
      })),
    });
  } catch (err) {
    console.error('Error loading admin requests:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load admin requests' });
  }
});

trainerScheduleRouter.post(
  '/admin/requests/leave/:id/:action(approve|reject)',
  validateParams(intIdParamSchema),
  async (req, res) => {
    try {
      if (!requireAdminRole(req, res)) return;
      await ensureRequestsTables();
      const requestId = req.validatedParams.id;
      const action = String(req.params.action || '').toLowerCase();
      const nextStatus = action === 'approve' ? 'Approved' : 'Rejected';
      const adminNote = String(req.body?.adminNote || '').trim();

      const existingRes = await dbQuery(req, 'SELECT * FROM trainer_leave_requests WHERE id = $1 LIMIT 1', [
        requestId,
      ]);
      const existing = existingRes.rows[0];
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Leave request not found' });
      }
      if (existing.status !== 'Pending') {
        return res.status(409).json({ success: false, error: 'Request already processed' });
      }

      const updatedRes = await dbQuery(
        req,
        `UPDATE trainer_leave_requests
         SET status = $1,
             reviewed_by = $2,
             reviewed_at = NOW(),
             admin_note = $3,
             updated_at = NOW()
         WHERE id = $4
         RETURNING *`,
        [nextStatus, req.user?.id || null, adminNote, requestId]
      );

      const trainerRes = await dbQuery(req, 'SELECT name, email FROM trainers WHERE id = $1 LIMIT 1', [
        existing.trainer_id,
      ]);
      const trainerName = trainerRes.rows[0]?.name || existing.trainer_name || 'Trainer';
      const trainerEmail = trainerRes.rows[0]?.email || '';

      await createNotification({
        type: 'leave_request_status',
        title: `Leave ${nextStatus}: ${formatDateOnly(existing.start_date)} – ${formatDateOnly(existing.end_date)}`,
        description:
          nextStatus === 'Approved'
            ? 'Your leave request was approved by Admin.'
            : `Your leave request was rejected.${adminNote ? ` Note: ${adminNote}` : ''}`,
        category: 'Requests',
        related_id: requestId,
        entity_type: 'trainer_leave_request',
        event_key: `trainer_leave_${nextStatus.toLowerCase()}:${requestId}`,
        metadata: {
          targetRole: 'trainer',
          trainerId: String(existing.trainer_id),
          leaveRequestId: requestId,
          status: nextStatus,
        },
      }).catch(() => {});

      if (nextStatus === 'Approved') {
        await sendTrainerEmailSafe({
          toEmail: trainerEmail,
          subject: `Leave Request Approved — ${formatDateOnly(existing.start_date)} to ${formatDateOnly(existing.end_date)}`,
          text: `Hello ${trainerName}, your ${existing.leave_type} leave request (${existing.total_days} day(s)) has been approved.`,
          html: `<p>Hello <strong>${trainerName}</strong>,</p><p>Your <strong>${existing.leave_type}</strong> leave request from <strong>${formatDateOnly(
            existing.start_date
          )}</strong> to <strong>${formatDateOnly(existing.end_date)}</strong> (${existing.total_days} day(s)) has been <strong>approved</strong>.</p>${
            adminNote ? `<p>Admin note: ${adminNote}</p>` : ''
          }`,
        });
      }

      return res.json({ success: true, request: formatLeaveRequestRow(updatedRes.rows[0]) });
    } catch (err) {
      console.error('Error updating leave request:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to update leave request' });
    }
  }
);

trainerScheduleRouter.post(
  '/admin/requests/batch-transfer/:id/:action(approve|reject)',
  validateParams(intIdParamSchema),
  async (req, res) => {
    try {
      if (!requireAdminRole(req, res)) return;
      await ensureRequestsTables();
      const requestId = req.validatedParams.id;
      const action = String(req.params.action || '').toLowerCase();
      const nextStatus = action === 'approve' ? 'Approved' : 'Rejected';
      const adminNote = String(req.body?.adminNote || '').trim();

      const existingRes = await dbQuery(
        req,
        'SELECT * FROM trainer_batch_transfer_requests WHERE id = $1 LIMIT 1',
        [requestId]
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Batch transfer request not found' });
      }
      if (existing.approval_status !== 'Pending') {
        return res.status(409).json({ success: false, error: 'Request already processed' });
      }

      const updatedRes = await dbQuery(
        req,
        `UPDATE trainer_batch_transfer_requests
         SET approval_status = $1,
             reviewed_by = $2,
             reviewed_at = NOW(),
             admin_note = $3,
             updated_at = NOW()
         WHERE id = $4
         RETURNING *`,
        [nextStatus, req.user?.id || null, adminNote, requestId]
      );

      let batchUpdateResult = { enrollmentsUpdated: 0, studentsUpdated: 0, admissionsUpdated: 0 };

      if (nextStatus === 'Approved') {
        batchUpdateResult = await syncStudentBatchEverywhere(req, {
          studentId: existing.student_id,
          batchId: existing.requested_batch_id,
          batchName: existing.requested_batch_name,
        });
      }

      await createNotification({
        type: 'batch_transfer_status',
        title: `Batch Transfer ${nextStatus}: ${existing.student_name}`,
        description:
          nextStatus === 'Approved'
            ? `${existing.student_name} was transferred from ${existing.current_batch_name} to ${existing.requested_batch_name}.`
            : `Transfer request for ${existing.student_name} was rejected.${adminNote ? ` Note: ${adminNote}` : ''}`,
        category: 'Requests',
        related_id: requestId,
        entity_type: 'trainer_batch_transfer_request',
        event_key: `trainer_transfer_${nextStatus.toLowerCase()}:${requestId}`,
        metadata: {
          targetRole: 'trainer',
          trainerId: String(existing.trainer_id),
          requestId,
          studentId: existing.student_id,
          status: nextStatus,
        },
      }).catch(() => {});

      return res.json({
        success: true,
        request: formatTransferRequestRow(updatedRes.rows[0]),
        batchUpdate: batchUpdateResult,
      });
    } catch (err) {
      console.error('Error updating batch transfer request:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to update batch transfer request' });
    }
  }
);

trainerScheduleRouter.post(
  '/admin/requests/profile/:id/:action(approve|reject)',
  validateParams(intIdParamSchema),
  async (req, res) => {
    try {
      if (!requireAdminRole(req, res)) return;
      await ensureRequestsTables();
      const requestId = req.validatedParams.id;
      const action = String(req.params.action || '').toLowerCase();
      const nextStatus = action === 'approve' ? 'Approved' : 'Rejected';
      const adminNote = String(req.body?.adminNote || '').trim();

      const existingRes = await dbQuery(
        req,
        'SELECT * FROM trainer_profile_requests WHERE id = $1 LIMIT 1',
        [requestId]
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Profile request not found' });
      }
      if (existing.status !== 'Pending') {
        return res.status(409).json({ success: false, error: 'Request already processed' });
      }

      if (nextStatus === 'Approved') {
        const payload = existing.payload || {};
        const normalizedEmail = payload.email ? String(payload.email).toLowerCase() : null;

        if (normalizedEmail) {
          const dup = await pool.query(
            'SELECT id FROM crm_users WHERE LOWER(email) = $1 AND trainer_id <> $2 LIMIT 1',
            [normalizedEmail, existing.trainer_id]
          );
          if (dup.rows.length > 0) {
            return res.status(409).json({ success: false, error: 'Email already used by another account' });
          }
        }

        await dbQuery(
          req,
          `UPDATE trainers
           SET name = COALESCE($1, name),
               phone = COALESCE($2, phone),
               alternate_phone = CASE WHEN $3::boolean THEN $4 ELSE alternate_phone END,
               email = COALESCE($5, email),
               address = CASE WHEN $6::boolean THEN $7 ELSE address END,
               bio = CASE WHEN $8::boolean THEN $9 ELSE bio END,
               skills = CASE WHEN $10::boolean THEN $11::jsonb ELSE skills END,
               photo_url = CASE WHEN $12::boolean THEN $13 ELSE photo_url END
           WHERE id = $14`,
          [
            payload.name ?? null,
            payload.phone ?? null,
            payload.alternatePhone !== undefined,
            payload.alternatePhone ?? '',
            normalizedEmail,
            payload.address !== undefined,
            payload.address ?? '',
            payload.bio !== undefined,
            payload.bio ?? '',
            payload.skills !== undefined,
            JSON.stringify(payload.skills ?? []),
            payload.photoUrl !== undefined,
            payload.photoUrl ?? '',
            existing.trainer_id,
          ]
        );

        if (payload.name !== undefined || normalizedEmail) {
          await pool
            .query(
              `UPDATE crm_users
               SET name = COALESCE($1, name),
                   email = COALESCE($2, email),
                   updated_at = NOW()
               WHERE trainer_id = $3`,
              [payload.name ?? null, normalizedEmail, existing.trainer_id]
            )
            .catch(() => {});
        }
      }

      const updatedRes = await dbQuery(
        req,
        `UPDATE trainer_profile_requests
         SET status = $1,
             reviewed_by = $2,
             reviewed_at = NOW(),
             admin_note = $3
         WHERE id = $4
         RETURNING *`,
        [nextStatus, req.user?.id || null, adminNote, requestId]
      );

      await createNotification({
        type: 'trainer_profile_request_status',
        title: `Profile Update ${nextStatus}`,
        description:
          nextStatus === 'Approved'
            ? 'Your profile update request was approved and applied.'
            : `Your profile update request was rejected.${adminNote ? ` Note: ${adminNote}` : ''}`,
        category: 'Requests',
        related_id: requestId,
        entity_type: 'trainer_profile_request',
        event_key: `trainer_profile_${nextStatus.toLowerCase()}:${requestId}`,
        metadata: {
          targetRole: 'trainer',
          trainerId: String(existing.trainer_id),
          requestId,
          status: nextStatus,
        },
      }).catch(() => {});

      return res.json({
        success: true,
        request: {
          id: updatedRes.rows[0].id,
          status: updatedRes.rows[0].status,
          adminNote: updatedRes.rows[0].admin_note || '',
        },
      });
    } catch (err) {
      console.error('Error updating profile request:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to update profile request' });
    }
  }
);

export default trainerScheduleRouter;
