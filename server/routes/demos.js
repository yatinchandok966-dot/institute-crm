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
import { createNotification } from '../notificationHelper.js';
import {
  sendTrainerDemoScheduledEmail,
  sendLeadDemoScheduledEmail,
  isDeliverableEmail,
} from '../services/emailService.js';

const demosRouter = express.Router();

const createDemoSchema = z.object({
  leadId: z.coerce.number().int().positive().nullable().optional(),
  leadName: z.string().trim().min(1, 'Lead name is required').max(150),
  leadPhone: z.string().trim().max(30).optional().default(''),
  leadEmail: z.string().trim().max(150).optional().default(''),
  interestedCourse: z.string().trim().max(150).optional().default(''),
  assignedCounsellor: z.string().trim().max(120).optional().default('Admissions Desk'),
  trainerId: z.coerce.number().int().positive('Assigned trainer is required'),
  demoDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Demo date (YYYY-MM-DD) is required'),
  timeSlot: z.string().trim().min(1).max(80).optional().default('11:00 AM - 12:00 PM'),
  demoMode: z.enum(['Online', 'Offline', 'Hybrid']).optional().default('Online'),
  locationOrLink: z.string().trim().max(255).optional().default(''),
  interestLevel: z.enum(['Hot', 'Warm', 'Cold']).optional().default('Warm'),
  notes: z.string().trim().max(2000).optional().default(''),
});

const updateDemoSchema = z.object({
  demoDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  timeSlot: z.string().trim().min(1).max(80).optional(),
  demoMode: z.enum(['Online', 'Offline', 'Hybrid']).optional(),
  locationOrLink: z.string().trim().max(255).optional(),
  interestLevel: z.enum(['Hot', 'Warm', 'Cold']).optional(),
  status: z.enum(['Scheduled', 'Completed', 'Rescheduled', 'Cancelled', 'No Show']).optional(),
  rescheduleNote: z.string().trim().max(1000).optional(),
  notes: z.string().trim().max(2000).optional(),
});

const dbQuery = (req, sql, params = []) =>
  req?.user ? withDbContext(req.user, (client) => client.query(sql, params)) : pool.query(sql, params);

demosRouter.get('/', async (req, res) => {
  try {
    await ensureDemoTables();
    const isTrainerRole = req.user?.role === 'trainer';
    const effectiveTrainerId = isTrainerRole ? await resolveEffectiveTrainerId(req.user) : null;

    if (isTrainerRole && !effectiveTrainerId) {
      return res.json({ success: true, data: [] });
    }

    const sql = isTrainerRole
      ? `${DEMO_SESSION_SELECT_SQL} WHERE d.trainer_id = $1 ORDER BY d.demo_date ASC, d.id DESC`
      : `${DEMO_SESSION_SELECT_SQL} ORDER BY d.demo_date ASC, d.id DESC`;
    const params = isTrainerRole ? [effectiveTrainerId] : [];

    const result = await dbQuery(req, sql, params);
    const demos = result.rows.map(formatDemoSessionRow).filter(Boolean);
    return res.json({ success: true, data: demos });
  } catch (err) {
    console.error('Error fetching demos:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load demo sessions' });
  }
});

demosRouter.post('/', validateBody(createDemoSchema), async (req, res) => {
  try {
    await ensureDemoTables();
    const payload = req.validatedBody;

    let resolvedLeadName = payload.leadName;
    let resolvedLeadPhone = payload.leadPhone;
    let resolvedLeadEmail = payload.leadEmail;
    let resolvedCourse = payload.interestedCourse;
    let resolvedCounsellor = payload.assignedCounsellor || req.user?.name || 'Admissions Desk';
    let resolvedInterest = payload.interestLevel || 'Warm';

    if (payload.leadId) {
      const leadRes = await dbQuery(
        req,
        'SELECT id, full_name, phone, email, interested_course, assigned_counsellor, priority FROM leads WHERE id = $1 LIMIT 1',
        [payload.leadId]
      );
      const lead = leadRes.rows[0];
      if (lead) {
        resolvedLeadName = resolvedLeadName || lead.full_name;
        resolvedLeadPhone = resolvedLeadPhone || lead.phone || '';
        resolvedLeadEmail = resolvedLeadEmail || lead.email || '';
        resolvedCourse = resolvedCourse || lead.interested_course || '';
        resolvedCounsellor = payload.assignedCounsellor || lead.assigned_counsellor || resolvedCounsellor;
        if (['Hot', 'Warm', 'Cold'].includes(lead.priority) && !req.body.interestLevel) {
          resolvedInterest = lead.priority;
        }
      }
    }

    const trainerRes = await dbQuery(
      req,
      'SELECT id, name, email FROM trainers WHERE id = $1 LIMIT 1',
      [payload.trainerId]
    );
    const trainer = trainerRes.rows[0];
    if (!trainer) {
      return res.status(404).json({ success: false, error: 'Assigned trainer not found' });
    }

    const insertRes = await dbQuery(
      req,
      `INSERT INTO demo_sessions (
         lead_id, lead_name, lead_phone, lead_email, interested_course,
         assigned_counsellor, trainer_id, demo_date, time_slot, demo_mode,
         location_or_link, interest_level, status, notes, created_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9, $10, $11, $12, 'Scheduled', $13, $14)
       RETURNING id`,
      [
        payload.leadId || null,
        resolvedLeadName,
        resolvedLeadPhone,
        resolvedLeadEmail,
        resolvedCourse,
        resolvedCounsellor,
        trainer.id,
        payload.demoDate,
        payload.timeSlot,
        payload.demoMode,
        payload.locationOrLink || (payload.demoMode === 'Offline' ? 'Campus Counseling Room' : 'Online'),
        resolvedInterest,
        payload.notes || '',
        req.user?.id || null,
      ]
    );

    const createdId = insertRes.rows[0].id;
    const fullRes = await dbQuery(req, `${DEMO_SESSION_SELECT_SQL} WHERE d.id = $1 LIMIT 1`, [createdId]);
    const demo = formatDemoSessionRow(fullRes.rows[0]);

    // Notify trainer (in-app + email) and lead (email)
    await createNotification({
      type: 'demo',
      title: `Demo Class Scheduled: ${demo.leadName}`,
      description: `${demo.interestedCourse || 'Course Demo'} on ${demo.demoDate} (${demo.timeSlot}) • ${demo.demoMode} • Counsellor: ${demo.assignedCounsellor}`,
      category: 'Demo Class',
      relatedId: demo.id,
      entityType: 'demo',
      eventKey: `trainer_demo_scheduled:${demo.id}:${trainer.id}`,
      metadata: {
        targetRole: 'trainer',
        trainerId: String(trainer.id),
        demoId: demo.id,
        leadId: demo.leadId,
        leadName: demo.leadName,
        demoDate: demo.demoDate,
        timeSlot: demo.timeSlot,
        demoMode: demo.demoMode,
      },
    }).catch((err) => console.warn('Demo trainer notification warning:', err.message));

    if (isDeliverableEmail(trainer.email)) {
      sendTrainerDemoScheduledEmail({
        toEmail: trainer.email,
        trainerName: trainer.name,
        leadName: demo.leadName,
        interestedCourse: demo.interestedCourse,
        counselorName: demo.assignedCounsellor,
        demoDate: demo.demoDate,
        timeSlot: demo.timeSlot,
        demoMode: demo.demoMode,
        locationOrLink: demo.locationOrLink,
        interestLevel: demo.interestLevel,
        demoId: demo.id,
      }).catch((err) => console.warn('Demo trainer email warning:', err.message));
    }

    if (isDeliverableEmail(demo.leadEmail)) {
      sendLeadDemoScheduledEmail({
        toEmail: demo.leadEmail,
        leadName: demo.leadName,
        interestedCourse: demo.interestedCourse,
        trainerName: trainer.name,
        counselorName: demo.assignedCounsellor,
        demoDate: demo.demoDate,
        timeSlot: demo.timeSlot,
        demoMode: demo.demoMode,
        locationOrLink: demo.locationOrLink,
        demoId: demo.id,
      }).catch((err) => console.warn('Demo lead email warning:', err.message));
    }

    return res.status(201).json({ success: true, demo });
  } catch (err) {
    console.error('Error scheduling demo:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to schedule demo class' });
  }
});

async function handleUpdateDemo(req, res) {
  try {
    await ensureDemoTables();
    const demoId = req.validatedParams.id;
    const updates = req.validatedBody;
    const isTrainerRole = req.user?.role === 'trainer';
    const effectiveTrainerId = isTrainerRole ? await resolveEffectiveTrainerId(req.user) : null;

    const existingRes = await dbQuery(req, 'SELECT * FROM demo_sessions WHERE id = $1 LIMIT 1', [demoId]);
    const existing = existingRes.rows[0];
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Demo session not found' });
    }

    if (isTrainerRole && (!effectiveTrainerId || Number(existing.trainer_id) !== Number(effectiveTrainerId))) {
      return res.status(403).json({ success: false, error: 'Access denied for this demo session' });
    }

    await dbQuery(
      req,
      `UPDATE demo_sessions
       SET demo_date = COALESCE($1::date, demo_date),
           time_slot = COALESCE($2, time_slot),
           demo_mode = COALESCE($3, demo_mode),
           location_or_link = COALESCE($4, location_or_link),
           interest_level = COALESCE($5, interest_level),
           status = COALESCE($6, status),
           reschedule_note = COALESCE($7, reschedule_note),
           notes = COALESCE($8, notes),
           updated_at = NOW()
       WHERE id = $9`,
      [
        updates.demoDate ?? null,
        updates.timeSlot ?? null,
        updates.demoMode ?? null,
        updates.locationOrLink ?? null,
        updates.interestLevel ?? null,
        updates.status ?? null,
        updates.rescheduleNote ?? null,
        updates.notes ?? null,
        demoId,
      ]
    );

    const fullRes = await dbQuery(req, `${DEMO_SESSION_SELECT_SQL} WHERE d.id = $1 LIMIT 1`, [demoId]);
    return res.json({ success: true, demo: formatDemoSessionRow(fullRes.rows[0]) });
  } catch (err) {
    console.error('Error updating demo:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to update demo session' });
  }
}

demosRouter.patch('/:id', validateParams(intIdParamSchema), validateBody(updateDemoSchema), handleUpdateDemo);
demosRouter.put('/:id', validateParams(intIdParamSchema), validateBody(updateDemoSchema), handleUpdateDemo);

demosRouter.delete('/:id', validateParams(intIdParamSchema), async (req, res) => {
  try {
    await ensureDemoTables();
    const demoId = req.validatedParams.id;
    const delRes = await dbQuery(req, 'DELETE FROM demo_sessions WHERE id = $1 RETURNING id', [demoId]);
    if (delRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Demo session not found' });
    }
    return res.json({ success: true });
  } catch (err) {
    console.error('Error deleting demo:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to delete demo session' });
  }
});

export default demosRouter;
