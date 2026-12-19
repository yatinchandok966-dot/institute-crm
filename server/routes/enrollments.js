import express from 'express';
import { z } from 'zod';
import { withDbContext } from '../db.js';
import { requireAuth, requireCsrf, requireRole } from '../middleware/auth.js';
import { intIdParamSchema, validateBody, validateParams } from '../middleware/validate.js';
import {
  AppError,
  VALID_LIFECYCLE_STATUSES,
  dropEnrollment,
  getStudentActivityTimeline,
  updateEnrollmentLifecycleStatus,
} from '../services/enrollmentService.js';
import { notifyTrainerStudentDropped, checkAndNotifyTrainerBatchFull } from '../notificationHelper.js';

const router = express.Router();

const dropEnrollmentSchema = z.object({
  withdrawalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  withdrawalReason: z.string().trim().min(2).max(120),
  withdrawalRemarks: z.string().trim().max(2000).optional().default(''),
  idempotencyKey: z.string().trim().max(120).optional(),
});

const lifecycleUpdateSchema = z.object({
  lifecycleStatus: z.enum(VALID_LIFECYCLE_STATUSES),
  batchId: z.coerce.number().int().positive().nullable().optional(),
  notes: z.string().trim().max(1000).optional().default(''),
});

function handleRouteError(res, err) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ success: false, code: err.code, error: err.message });
  }
  if (err?.code === '42703' || err?.code === '42P01') {
    return res.status(503).json({
      success: false,
      code: 'MIGRATION_009_REQUIRED',
      error: 'Withdrawal workflow schema (Migration 009) is not yet applied on this database.',
    });
  }
  console.error('Enrollment route error:', err.message);
  return res.status(500).json({ success: false, error: 'Internal server error' });
}

// Direct Course Dropout (Director only; immediately sets Dropped & cancels remaining due to 0)
router.post(
  '/enrollments/:id/withdraw',
  requireAuth,
  requireCsrf,
  requireRole('director'),
  validateParams(intIdParamSchema),
  validateBody(dropEnrollmentSchema),
  async (req, res) => {
    try {
      const result = await withDbContext(req.user, (client) =>
        dropEnrollment(client, {
          enrollmentId: req.validatedParams.id,
          actor: req.user,
          ...req.validatedBody,
          req,
        })
      );
      if (result?.enrollment) {
        await notifyTrainerStudentDropped({
          enrollmentId: result.enrollment.id,
          studentId: result.enrollment.student_id,
          courseId: result.enrollment.course_id,
          batchId: result.enrollment.batch_id,
          batchName: result.batch?.batch_name || '',
          withdrawalReason: result.enrollment.withdrawal_reason || req.validatedBody.withdrawalReason,
          withdrawalDate: result.enrollment.withdrawal_date || req.validatedBody.withdrawalDate,
        });
      }
      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      return handleRouteError(res, err);
    }
  }
);

// Update enrollment lifecycle status (Director only: Active, On Hold, Transferred, Completed)
router.patch(
  '/enrollments/:id/status',
  requireAuth,
  requireCsrf,
  requireRole('director'),
  validateParams(intIdParamSchema),
  validateBody(lifecycleUpdateSchema),
  async (req, res) => {
    try {
      const result = await withDbContext(req.user, (client) =>
        updateEnrollmentLifecycleStatus(client, {
          enrollmentId: req.validatedParams.id,
          actor: req.user,
          lifecycleStatus: req.validatedBody.lifecycleStatus,
          newBatchId: req.validatedBody.batchId ?? null,
          notes: req.validatedBody.notes,
          req,
        })
      );
      if (result?.enrollment?.batch_id) {
        await checkAndNotifyTrainerBatchFull({ batchId: result.enrollment.batch_id });
      }
      return res.json({ success: true, data: result });
    } catch (err) {
      return handleRouteError(res, err);
    }
  }
);

// List immutable financial adjustment audit entries for an enrollment (Director only)
router.get(
  '/enrollments/:id/financial-adjustments',
  requireAuth,
  requireRole('director'),
  validateParams(intIdParamSchema),
  async (req, res) => {
    try {
      const rows = await withDbContext(req.user, async (client) => {
        const r = await client.query(
          `SELECT * FROM enrollment_financial_adjustments WHERE enrollment_id = $1 ORDER BY created_at DESC, id DESC`,
          [req.validatedParams.id]
        );
        return r.rows;
      });
      return res.json({ success: true, data: rows });
    } catch (err) {
      return handleRouteError(res, err);
    }
  }
);

// Unified Student Activity Timeline (Director only)
router.get(
  '/students/:id/timeline',
  requireAuth,
  requireRole('director'),
  validateParams(intIdParamSchema),
  async (req, res) => {
    try {
      const data = await withDbContext(req.user, (client) =>
        getStudentActivityTimeline(client, req.validatedParams.id)
      );
      return res.json({ success: true, data });
    } catch (err) {
      return handleRouteError(res, err);
    }
  }
);

export default router;
