import express from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireAuth, requireRole, requireCsrf } from '../middleware/auth.js';
import { intIdParamSchema, validateBody, validateParams } from '../middleware/validate.js';
import { recordAudit } from '../utils/audit.js';
import { ensureDemoTables } from '../utils/demoTables.js';
import { createNotification } from '../notificationHelper.js';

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
  demoTime: z.string().trim().max(40).optional().default('11:00 AM'),
  demoMode: z.enum(['Online', 'Offline']).optional().default('Online'),
  meetingLocation: z.string().trim().max(255).optional().default(''),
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
});

const trainerFeedbackSchema = z.object({
  interestLevel: z.enum(['Hot', 'Warm', 'Cold']).optional().default('Warm'),
  trainerFeedback: z.string().trim().min(2, 'Trainer feedback is required').max(2000),
  recommendedCourse: z.string().trim().max(150).optional().default(''),
  nextFollowUpDate: dateStrOrEmpty,
  batchTransferRequest: z.boolean().optional().default(false),
  batchTransferNotes: z.string().trim().max(500).optional().default(''),
  demoStatus: z
    .enum(['Scheduled', 'Completed', 'Rescheduled', 'No Show', 'Cancelled'])
    .optional()
    .default('Completed'),
});

const adminUpdateDemoSchema = z.object({
  leadName: z.string().trim().min(1).max(150).optional(),
  interestedCourse: z.string().trim().max(150).optional(),
  assignedCounsellor: z.string().trim().max(120).optional(),
  trainerId: z.coerce.number().int().positive().optional().nullable(),
  trainerName: z.string().trim().max(120).optional(),
  demoDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  demoTime: z.string().trim().max(40).optional(),
  demoMode: z.enum(['Online', 'Offline']).optional(),
  meetingLocation: z.string().trim().max(255).optional(),
  demoStatus: z.enum(['Scheduled', 'Completed', 'Rescheduled', 'No Show', 'Cancelled']).optional(),
  interestLevel: z.enum(['Hot', 'Warm', 'Cold']).optional(),
  trainerFeedback: z.string().trim().max(2000).optional(),
  recommendedCourse: z.string().trim().max(150).optional(),
  nextFollowUpDate: dateStrOrEmpty,
  batchTransferRequest: z.boolean().optional(),
  batchTransferNotes: z.string().trim().max(500).optional(),
  admissionStatus: z.enum(['Pending', 'Converted', 'Follow-Up Required', 'Lost Lead']).optional(),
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

export function serializeDemoClass(row) {
  return {
    id: row.id,
    leadId: row.lead_id || null,
    leadName: row.lead_name || '',
    leadPhone: row.lead_phone || '',
    leadEmail: row.lead_email || '',
    interestedCourse: row.interested_course || '',
    assignedCounsellor: row.assigned_counsellor || 'Admissions Desk',
    trainerId: row.trainer_id || null,
    trainerName: row.trainer_name || 'Unassigned',
    demoDate: formatDateOnly(row.demo_date),
    demoTime: row.demo_time || '11:00 AM',
    demoMode: row.demo_mode || 'Online',
    meetingLocation: row.meeting_location || '',
    demoStatus: row.demo_status || 'Scheduled',
    interestLevel: row.interest_level || 'Warm',
    trainerFeedback: row.trainer_feedback || '',
    recommendedCourse: row.recommended_course || '',
    nextFollowUpDate: formatDateOnly(row.next_follow_up_date),
    batchTransferRequest: Boolean(row.batch_transfer_request),
    batchTransferNotes: row.batch_transfer_notes || '',
    admissionStatus: row.admission_status || 'Pending',
    feedbackSubmittedAt: row.feedback_submitted_at
      ? new Date(row.feedback_submitted_at).toISOString()
      : null,
    feedbackByName: row.feedback_by_name || '',
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

export function isTrainerAssignedToDemo(user, demoRow) {
  if (!user || user.role !== 'trainer') return true;
  if (user.trainer_id != null && demoRow.trainer_id != null) {
    return Number(user.trainer_id) === Number(demoRow.trainer_id);
  }
  const uName = String(user.name || '').trim().toLowerCase();
  const dTrainer = String(demoRow.trainer_name || '').trim().toLowerCase();
  return Boolean(uName && dTrainer && uName === dTrainer);
}

demoClassesRouter.use(requireAuth, requireRole('director', 'superadmin', 'counselor', 'trainer'), requireCsrf);

// GET all demo classes (trainers strictly see ONLY their assigned demos; admin/counselor see all)
demoClassesRouter.get('/', async (req, res) => {
  try {
    await ensureDemoTables();
    const isTrainer = req.user?.role === 'trainer';

    let sql = `SELECT * FROM demo_classes`;
    const params = [];

    if (isTrainer) {
      if (req.user?.trainer_id != null) {
        sql += ` WHERE (trainer_id = $1 OR ($2::text <> '' AND LOWER(TRIM(trainer_name)) = LOWER(TRIM($2))))`;
        params.push(Number(req.user.trainer_id), String(req.user?.name || ''));
      } else {
        sql += ` WHERE LOWER(TRIM(trainer_name)) = LOWER(TRIM($1))`;
        params.push(String(req.user?.name || ''));
      }
    }

    sql += ` ORDER BY demo_date DESC, id DESC`;
    const result = await pool.query(sql, params);

    return res.json({
      success: true,
      demoClasses: result.rows.map(serializeDemoClass),
    });
  } catch (err) {
    console.error('Load demo classes error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load demo classes' });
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
        if (tRes.rows[0]?.name) {
          resolvedTrainerName = tRes.rows[0].name;
        }
      }

      let resolvedLead = null;
      if (b.leadId) {
        const lRes = await pool.query('SELECT * FROM leads WHERE id = $1 AND deleted_at IS NULL LIMIT 1', [b.leadId]);
        resolvedLead = lRes.rows[0] || null;
      }

      const leadName = (resolvedLead?.full_name || b.leadName).trim();
      const leadPhone = resolvedLead?.phone || b.leadPhone || '';
      const leadEmail = resolvedLead?.email || b.leadEmail || '';
      const interestedCourse = b.interestedCourse || resolvedLead?.interested_course || '';
      const assignedCounsellor = b.assignedCounsellor || resolvedLead?.assigned_counsellor || 'Admissions Desk';

      const insRes = await pool.query(
        `INSERT INTO demo_classes (
           lead_id, lead_name, lead_phone, lead_email, interested_course,
           assigned_counsellor, trainer_id, trainer_name, demo_date, demo_time,
           demo_mode, meeting_location, demo_status, interest_level,
           trainer_feedback, recommended_course, next_follow_up_date,
           batch_transfer_request, batch_transfer_notes, admission_status, created_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10, $11, $12, 'Scheduled', $13, $14, $15, $16::date, $17, $18, $19, $20)
         RETURNING *`,
        [
          resolvedLead?.id || b.leadId || null,
          leadName,
          leadPhone,
          leadEmail,
          interestedCourse,
          assignedCounsellor,
          b.trainerId || null,
          resolvedTrainerName,
          b.demoDate,
          b.demoTime || '11:00 AM',
          b.demoMode,
          b.meetingLocation || '',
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

      const demoClass = serializeDemoClass(insRes.rows[0]);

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

      await createNotification({
        type: 'lead',
        title: `Demo class assigned to ${demoClass.trainerName}: ${demoClass.leadName}`,
        description: `${demoClass.interestedCourse || 'Course Demo'} (${demoClass.demoMode}) on ${demoClass.demoDate} at ${demoClass.demoTime} • Counsellor: ${demoClass.assignedCounsellor}`,
        category: 'Demo & Admissions',
        related_id: demoClass.leadId || demoClass.id,
        entity_type: 'demo_class',
        event_key: `demo_assigned:${demoClass.id}`,
        metadata: {
          demoId: demoClass.id,
          leadId: demoClass.leadId,
          trainerId: demoClass.trainerId,
          trainerName: demoClass.trainerName,
          assignedCounsellor: demoClass.assignedCounsellor,
          demoDate: demoClass.demoDate,
          demoTime: demoClass.demoTime,
          demoMode: demoClass.demoMode,
        },
      }).catch(() => null);

      await recordAudit(pool, {
        actor: req.user,
        action: 'demo_class_scheduled',
        entityType: 'demo_classes',
        entityId: demoClass.id,
        changes: {
          leadId: demoClass.leadId,
          leadName: demoClass.leadName,
          trainerName: demoClass.trainerName,
          demoDate: demoClass.demoDate,
          demoMode: demoClass.demoMode,
        },
        req,
      }).catch(() => null);

      return res.status(201).json({ success: true, demoClass });
    } catch (err) {
      console.error('Create demo class error:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to schedule demo class' });
    }
  }
);

// PUT trainer submits feedback -> immediately notifies Assigned Counsellor + Admin Panel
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

      if (!isTrainerAssignedToDemo(req.user, existing)) {
        return res.status(403).json({
          success: false,
          error: 'You can only submit feedback for demo classes assigned to you.',
        });
      }

      const updRes = await pool.query(
        `UPDATE demo_classes
         SET interest_level = $2,
             trainer_feedback = $3,
             recommended_course = $4,
             next_follow_up_date = $5::date,
             batch_transfer_request = $6,
             batch_transfer_notes = $7,
             demo_status = $8,
             feedback_submitted_at = CURRENT_TIMESTAMP,
             feedback_by_user_id = $9,
             feedback_by_name = $10,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *`,
        [
          id,
          b.interestLevel,
          b.trainerFeedback,
          b.recommendedCourse || existing.recommended_course || existing.interested_course || '',
          b.nextFollowUpDate || null,
          Boolean(b.batchTransferRequest),
          b.batchTransferNotes || '',
          b.demoStatus || 'Completed',
          req.user?.id ?? null,
          req.user?.name || existing.trainer_name || 'Trainer',
        ]
      );

      const demoClass = serializeDemoClass(updRes.rows[0]);

      // Sync priority & follow-up date back to real leads table if linked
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

      // Immediately notify Assigned Counsellor & Admin Panel when trainer submits feedback
      const transferLabel = demoClass.batchTransferRequest ? ' • Batch Transfer Requested' : '';
      const recLabel = demoClass.recommendedCourse ? ` • Recommended: ${demoClass.recommendedCourse}` : '';
      const followLabel = demoClass.nextFollowUpDate ? ` • Next Follow-up: ${demoClass.nextFollowUpDate}` : '';

      await createNotification({
        type: 'lead',
        title: `Demo feedback from ${demoClass.trainerName}: ${demoClass.leadName} (${demoClass.assignedCounsellor})`,
        description: `Counsellor ${demoClass.assignedCounsellor} — Interest: ${demoClass.interestLevel}${recLabel}${followLabel}${transferLabel}. Feedback: "${demoClass.trainerFeedback}"`,
        category: 'Demo & Admissions',
        related_id: demoClass.leadId || demoClass.id,
        entity_type: 'demo_class',
        event_key: `demo_feedback:${demoClass.id}:${Date.now()}`,
        metadata: {
          demoId: demoClass.id,
          leadId: demoClass.leadId,
          leadName: demoClass.leadName,
          assignedCounsellor: demoClass.assignedCounsellor,
          counselor: demoClass.assignedCounsellor,
          trainerId: demoClass.trainerId,
          trainerName: demoClass.trainerName,
          interestLevel: demoClass.interestLevel,
          recommendedCourse: demoClass.recommendedCourse,
          nextFollowUpDate: demoClass.nextFollowUpDate,
          batchTransferRequest: demoClass.batchTransferRequest,
          trainerFeedback: demoClass.trainerFeedback,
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
          recommendedCourse: demoClass.recommendedCourse,
          batchTransferRequest: demoClass.batchTransferRequest,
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

// PUT Admin / Counsellor updates admission status or demo details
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

      const nextAdmissionStatus = b.admissionStatus ?? existing.admission_status;
      const nextFollowUp =
        b.nextFollowUpDate !== undefined ? b.nextFollowUpDate || null : existing.next_follow_up_date;

      const updRes = await pool.query(
        `UPDATE demo_classes
         SET lead_name = COALESCE($2, lead_name),
             interested_course = COALESCE($3, interested_course),
             assigned_counsellor = COALESCE($4, assigned_counsellor),
             trainer_id = $5,
             trainer_name = $6,
             demo_date = COALESCE($7::date, demo_date),
             demo_time = COALESCE($8, demo_time),
             demo_mode = COALESCE($9, demo_mode),
             meeting_location = COALESCE($10, meeting_location),
             demo_status = COALESCE($11, demo_status),
             interest_level = COALESCE($12, interest_level),
             trainer_feedback = COALESCE($13, trainer_feedback),
             recommended_course = COALESCE($14, recommended_course),
             next_follow_up_date = $15::date,
             batch_transfer_request = COALESCE($16, batch_transfer_request),
             batch_transfer_notes = COALESCE($17, batch_transfer_notes),
             admission_status = $18,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *`,
        [
          id,
          b.leadName ?? null,
          b.interestedCourse ?? null,
          b.assignedCounsellor ?? null,
          nextTrainerId,
          resolvedTrainerName,
          b.demoDate ?? null,
          b.demoTime ?? null,
          b.demoMode ?? null,
          b.meetingLocation ?? null,
          b.demoStatus ?? null,
          b.interestLevel ?? null,
          b.trainerFeedback ?? null,
          b.recommendedCourse ?? null,
          nextFollowUp,
          b.batchTransferRequest ?? null,
          b.batchTransferNotes ?? null,
          nextAdmissionStatus,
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
            .query(
              `UPDATE leads
               SET lead_status = $2
               WHERE id = $1 AND deleted_at IS NULL`,
              [demoClass.leadId, mappedLeadStatus]
            )
            .catch(() => null);
        }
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
      const delRes = await pool.query('DELETE FROM demo_classes WHERE id = $1 RETURNING id, lead_name', [id]);
      if (!delRes.rows[0]) {
        return res.status(404).json({ success: false, error: 'Demo class not found' });
      }
      await recordAudit(pool, {
        actor: req.user,
        action: 'demo_class_deleted',
        entityType: 'demo_classes',
        entityId: id,
        changes: { leadName: delRes.rows[0].lead_name },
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
