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
    return res.json({ success: true, profile });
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

export default trainerScheduleRouter;
