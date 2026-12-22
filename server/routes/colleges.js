import express from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireAuth, requireRole, requireCsrf } from '../middleware/auth.js';
import { intIdParamSchema, validateBody, validateParams } from '../middleware/validate.js';
import { recordAudit } from '../utils/audit.js';
import { ensureCollegeTables } from '../utils/collegeTables.js';
import { createNotification } from '../notificationHelper.js';

const collegesRouter = express.Router();

const dateStrOrEmpty = z
  .string()
  .trim()
  .refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Expected YYYY-MM-DD date')
  .optional()
  .nullable();

const collegeSchema = z.object({
  name: z.string().trim().min(2, 'College name is required').max(180),
  code: z.string().trim().max(50).optional().default(''),
  collegeType: z.string().trim().min(1).max(60).optional().default('Engineering'),
  city: z.string().trim().max(100).optional().default(''),
  state: z.string().trim().max(100).optional().default(''),
  address: z.string().trim().max(500).optional().default(''),
  contactPerson: z.string().trim().max(120).optional().default(''),
  contactDesignation: z.string().trim().max(100).optional().default(''),
  contactPhone: z.string().trim().max(30).optional().default(''),
  contactEmail: z.string().trim().max(150).optional().default(''),
  website: z.string().trim().max(200).optional().default(''),
  partnershipStatus: z.enum(['Active', 'MoU Signed', 'Prospective', 'Inactive']).optional().default('Active'),
  mouSignedDate: dateStrOrEmpty,
  studentStrength: z.coerce.number().int().min(0).max(500000).optional().default(0),
  assignedCoordinator: z.string().trim().max(120).optional().default('Admissions Desk'),
  notes: z.string().trim().max(2000).optional().default(''),
});

const visitSchema = z.object({
  collegeId: z.coerce.number().int().positive('Partner college is required'),
  visitTitle: z.string().trim().min(2, 'Visit title is required').max(180),
  visitType: z.string().trim().min(1).max(60).optional().default('Seminar / Workshop'),
  visitDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Visit date (YYYY-MM-DD) is required'),
  visitTime: z.string().trim().max(40).optional().default(''),
  visitorName: z.string().trim().max(120).optional().default('Admissions Desk'),
  targetCourse: z.string().trim().max(150).optional().default(''),
  status: z.enum(['Scheduled', 'Completed', 'Rescheduled', 'Cancelled']).optional().default('Scheduled'),
  expectedStudents: z.coerce.number().int().min(0).max(100000).optional().default(0),
  leadsGenerated: z.coerce.number().int().min(0).max(100000).optional().default(0),
  outcomeNotes: z.string().trim().max(2000).optional().default(''),
  nextFollowUpDate: dateStrOrEmpty,
});

const visitIdParamSchema = z.object({
  visitId: z.string().regex(/^\d+$/, 'Invalid visit ID').transform(Number).refine(
    (n) => Number.isInteger(n) && n > 0 && n <= 2147483647,
    'Visit ID out of range'
  ),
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

export function normalizeCollegeName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[.,'"`&()\-_/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function doesLeadMatchCollege(leadCollege, partnerCollege, partnerCity = '') {
  const normLead = normalizeCollegeName(leadCollege);
  const normPartner = normalizeCollegeName(partnerCollege);
  if (!normLead || !normPartner) return false;
  if (normLead === normPartner) return true;
  if (partnerCity) {
    const withCity = normalizeCollegeName(`${partnerCollege} ${partnerCity}`);
    if (normLead === withCity) return true;
  }
  if (normPartner.length >= 5 && normLead.includes(normPartner)) return true;
  if (normLead.length >= 5 && normPartner.includes(normLead)) return true;
  return false;
}

function isQrOrLinkLeadSource(source) {
  const s = String(source || '').toLowerCase();
  return s.includes('qr') || s.includes('link') || s.includes('reception') || s.includes('form');
}

export function computeCollegeAndVisitLeadStats(collegesRows = [], visitsRows = [], leadsRows = []) {
  const visitAutoCounts = new Map();
  const visitQrCounts = new Map();
  const collegeMatchedCounts = new Map();
  const collegeQrCounts = new Map();

  const visitsByCollege = new Map();
  for (const v of visitsRows) {
    const cid = Number(v.college_id);
    if (!visitsByCollege.has(cid)) visitsByCollege.set(cid, []);
    visitsByCollege.get(cid).push(v);
  }
  for (const list of visitsByCollege.values()) {
    list.sort((a, b) => {
      const da = formatDateOnly(a.visit_date);
      const db = formatDateOnly(b.visit_date);
      if (da !== db) return da.localeCompare(db);
      return Number(a.id) - Number(b.id);
    });
  }

  for (const lead of leadsRows) {
    const matchedCollege = collegesRows.find((c) =>
      doesLeadMatchCollege(lead.college_university, c.name, c.city)
    );
    if (!matchedCollege) continue;

    const cid = Number(matchedCollege.id);
    const isQr = isQrOrLinkLeadSource(lead.lead_source);
    collegeMatchedCounts.set(cid, (collegeMatchedCounts.get(cid) || 0) + 1);
    if (isQr) {
      collegeQrCounts.set(cid, (collegeQrCounts.get(cid) || 0) + 1);
    }

    const cVisits = visitsByCollege.get(cid) || [];
    if (cVisits.length === 0) continue;

    const leadDate = formatDateOnly(lead.created_at || lead.created_date);
    let targetVisit = null;
    if (leadDate) {
      for (const v of cVisits) {
        const vDate = formatDateOnly(v.visit_date);
        if (vDate && vDate <= leadDate) {
          targetVisit = v;
        }
      }
    }
    if (!targetVisit) {
      targetVisit = cVisits[cVisits.length - 1];
    }

    const vid = Number(targetVisit.id);
    visitAutoCounts.set(vid, (visitAutoCounts.get(vid) || 0) + 1);
    if (isQr) {
      visitQrCounts.set(vid, (visitQrCounts.get(vid) || 0) + 1);
    }
  }

  return {
    visitAutoCounts,
    visitQrCounts,
    collegeMatchedCounts,
    collegeQrCounts,
  };
}

function serializeCollege(row, visitList = [], stats = null) {
  const collegeVisits = visitList.filter((v) => Number(v.collegeId) === Number(row.id));
  const upcomingVisits = collegeVisits
    .filter((v) => v.status === 'Scheduled' || v.status === 'Rescheduled')
    .sort((a, b) => String(a.visitDate).localeCompare(String(b.visitDate)));
  const completedVisits = collegeVisits.filter((v) => v.status === 'Completed');
  const visitsLeadsSum = collegeVisits.reduce((sum, v) => sum + Number(v.leadsGenerated || 0), 0);
  const autoLeadsCount = stats?.collegeMatchedCounts?.get(Number(row.id)) || 0;
  const qrLeadsCount = stats?.collegeQrCounts?.get(Number(row.id)) || 0;
  const totalLeadsGenerated = Math.max(visitsLeadsSum, autoLeadsCount);

  return {
    id: row.id,
    name: row.name,
    code: row.code || '',
    collegeType: row.college_type || 'Engineering',
    city: row.city || '',
    state: row.state || '',
    address: row.address || '',
    contactPerson: row.contact_person || '',
    contactDesignation: row.contact_designation || '',
    contactPhone: row.contact_phone || '',
    contactEmail: row.contact_email || '',
    website: row.website || '',
    partnershipStatus: row.partnership_status || 'Active',
    mouSignedDate: formatDateOnly(row.mou_signed_date),
    studentStrength: Number(row.student_strength || 0),
    assignedCoordinator: row.assigned_coordinator || 'Admissions Desk',
    notes: row.notes || '',
    totalVisits: collegeVisits.length,
    upcomingVisitsCount: upcomingVisits.length,
    completedVisitsCount: completedVisits.length,
    nextVisitDate: upcomingVisits[0]?.visitDate || '',
    autoLeadsCount,
    qrLeadsCount,
    totalLeadsGenerated,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

function serializeVisit(row, stats = null) {
  const autoLeadsCount = stats?.visitAutoCounts?.get(Number(row.id)) || 0;
  const qrLeadsCount = stats?.visitQrCounts?.get(Number(row.id)) || 0;
  const storedLeads = Number(row.leads_generated || 0);
  const leadsGenerated = Math.max(storedLeads, autoLeadsCount);

  return {
    id: row.id,
    collegeId: row.college_id,
    collegeName: row.college_name || '',
    collegeCity: row.college_city || '',
    visitTitle: row.visit_title,
    visitType: row.visit_type || 'Seminar / Workshop',
    visitDate: formatDateOnly(row.visit_date),
    visitTime: row.visit_time || '',
    visitorName: row.visitor_name || 'Admissions Desk',
    targetCourse: row.target_course || '',
    status: row.status || 'Scheduled',
    expectedStudents: Number(row.expected_students || 0),
    leadsGenerated,
    autoLeadsCount,
    qrLeadsCount,
    outcomeNotes: row.outcome_notes || '',
    nextFollowUpDate: formatDateOnly(row.next_follow_up_date),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

collegesRouter.use(requireAuth, requireRole('director', 'superadmin', 'counselor'), requireCsrf);

collegesRouter.get('/', async (_req, res) => {
  try {
    await ensureCollegeTables();
    const [collegesRes, visitsRes, leadsRes] = await Promise.all([
      pool.query('SELECT * FROM partner_colleges ORDER BY id DESC'),
      pool.query(`
        SELECT v.*, c.name AS college_name, c.city AS college_city
        FROM college_visits v
        JOIN partner_colleges c ON v.college_id = c.id
        ORDER BY v.visit_date DESC, v.id DESC
      `),
      pool
        .query(
          `SELECT id, college_university, lead_source, created_date, created_at
           FROM leads
           WHERE deleted_at IS NULL
             AND college_university IS NOT NULL
             AND TRIM(college_university) <> ''`
        )
        .catch(() => ({ rows: [] })),
    ]);

    const stats = computeCollegeAndVisitLeadStats(collegesRes.rows, visitsRes.rows, leadsRes.rows);
    const visits = visitsRes.rows.map((row) => serializeVisit(row, stats));
    const colleges = collegesRes.rows.map((row) => serializeCollege(row, visits, stats));

    return res.json({
      success: true,
      colleges,
      visits,
    });
  } catch (err) {
    console.error('Load colleges & visits error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load colleges and visits' });
  }
});

collegesRouter.get('/visits', async (_req, res) => {
  try {
    await ensureCollegeTables();
    const [collegesRes, visitsRes, leadsRes] = await Promise.all([
      pool.query('SELECT id, name, city FROM partner_colleges'),
      pool.query(`
        SELECT v.*, c.name AS college_name, c.city AS college_city
        FROM college_visits v
        JOIN partner_colleges c ON v.college_id = c.id
        ORDER BY v.visit_date DESC, v.id DESC
      `),
      pool
        .query(
          `SELECT id, college_university, lead_source, created_date, created_at
           FROM leads
           WHERE deleted_at IS NULL
             AND college_university IS NOT NULL
             AND TRIM(college_university) <> ''`
        )
        .catch(() => ({ rows: [] })),
    ]);
    const stats = computeCollegeAndVisitLeadStats(collegesRes.rows, visitsRes.rows, leadsRes.rows);
    return res.json({
      success: true,
      visits: visitsRes.rows.map((row) => serializeVisit(row, stats)),
    });
  } catch (err) {
    console.error('Load college visits error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load college visits' });
  }
});

collegesRouter.post('/visits', validateBody(visitSchema), async (req, res) => {
  const b = req.validatedBody;
  try {
    await ensureCollegeTables();
    const collegeRes = await pool.query('SELECT id, name, city FROM partner_colleges WHERE id = $1 LIMIT 1', [b.collegeId]);
    const college = collegeRes.rows[0];
    if (!college) {
      return res.status(404).json({ success: false, error: 'Selected partner college does not exist' });
    }

    const insRes = await pool.query(
      `INSERT INTO college_visits (
         college_id, visit_title, visit_type, visit_date, visit_time,
         visitor_name, target_course, status, expected_students, leads_generated,
         outcome_notes, next_follow_up_date, created_by
       )
       VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8, $9, $10, $11, $12::date, $13)
       RETURNING *`,
      [
        b.collegeId,
        b.visitTitle,
        b.visitType,
        b.visitDate,
        b.visitTime || '',
        b.visitorName || 'Admissions Desk',
        b.targetCourse || '',
        b.status,
        b.expectedStudents,
        b.leadsGenerated,
        b.outcomeNotes || '',
        b.nextFollowUpDate || null,
        req.user?.id ?? null,
      ]
    );

    const row = { ...insRes.rows[0], college_name: college.name, college_city: college.city };
    const visit = serializeVisit(row);

    await createNotification({
      type: 'college_visit',
      title: `College visit scheduled: ${college.name}`,
      description: `${visit.visitTitle} on ${visit.visitDate}${visit.visitTime ? ` at ${visit.visitTime}` : ''} • Visitor: ${visit.visitorName}`,
      category: 'Education & Admissions',
      related_id: visit.id,
      entity_type: 'college_visit',
      event_key: `college_visit:${visit.id}`,
      metadata: { collegeId: college.id, collegeName: college.name, visitDate: visit.visitDate },
    }).catch(() => null);

    await recordAudit(pool, {
      actor: req.user,
      action: 'college_visit_created',
      entityType: 'college_visits',
      entityId: visit.id,
      changes: { collegeId: b.collegeId, visitTitle: b.visitTitle, visitDate: b.visitDate, status: b.status },
      req,
    }).catch(() => null);

    return res.status(201).json({ success: true, visit });
  } catch (err) {
    console.error('Create college visit error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to schedule college visit' });
  }
});

collegesRouter.put(
  '/visits/:visitId',
  validateParams(visitIdParamSchema),
  validateBody(visitSchema),
  async (req, res) => {
    const { visitId } = req.validatedParams;
    const b = req.validatedBody;
    try {
      await ensureCollegeTables();
      const collegeRes = await pool.query('SELECT id, name, city FROM partner_colleges WHERE id = $1 LIMIT 1', [b.collegeId]);
      const college = collegeRes.rows[0];
      if (!college) {
        return res.status(404).json({ success: false, error: 'Selected partner college does not exist' });
      }

      const updRes = await pool.query(
        `UPDATE college_visits
         SET college_id = $2,
             visit_title = $3,
             visit_type = $4,
             visit_date = $5::date,
             visit_time = $6,
             visitor_name = $7,
             target_course = $8,
             status = $9,
             expected_students = $10,
             leads_generated = $11,
             outcome_notes = $12,
             next_follow_up_date = $13::date,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *`,
        [
          visitId,
          b.collegeId,
          b.visitTitle,
          b.visitType,
          b.visitDate,
          b.visitTime || '',
          b.visitorName || 'Admissions Desk',
          b.targetCourse || '',
          b.status,
          b.expectedStudents,
          b.leadsGenerated,
          b.outcomeNotes || '',
          b.nextFollowUpDate || null,
        ]
      );

      if (!updRes.rows[0]) {
        return res.status(404).json({ success: false, error: 'College visit not found' });
      }

      const row = { ...updRes.rows[0], college_name: college.name, college_city: college.city };
      const visit = serializeVisit(row);

      await recordAudit(pool, {
        actor: req.user,
        action: 'college_visit_updated',
        entityType: 'college_visits',
        entityId: visitId,
        changes: { status: b.status, leadsGenerated: b.leadsGenerated, visitDate: b.visitDate },
        req,
      }).catch(() => null);

      return res.json({ success: true, visit });
    } catch (err) {
      console.error('Update college visit error:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to update college visit' });
    }
  }
);

collegesRouter.delete('/visits/:visitId', validateParams(visitIdParamSchema), async (req, res) => {
  const { visitId } = req.validatedParams;
  try {
    await ensureCollegeTables();
    const delRes = await pool.query('DELETE FROM college_visits WHERE id = $1 RETURNING id, visit_title', [visitId]);
    if (!delRes.rows[0]) {
      return res.status(404).json({ success: false, error: 'College visit not found' });
    }
    await recordAudit(pool, {
      actor: req.user,
      action: 'college_visit_deleted',
      entityType: 'college_visits',
      entityId: visitId,
      changes: { visitTitle: delRes.rows[0].visit_title },
      req,
    }).catch(() => null);
    return res.json({ success: true });
  } catch (err) {
    console.error('Delete college visit error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to delete college visit' });
  }
});

collegesRouter.post('/', validateBody(collegeSchema), async (req, res) => {
  const b = req.validatedBody;
  try {
    await ensureCollegeTables();
    const insRes = await pool.query(
      `INSERT INTO partner_colleges (
         name, code, college_type, city, state, address,
         contact_person, contact_designation, contact_phone, contact_email, website,
         partnership_status, mou_signed_date, student_strength, assigned_coordinator, notes, created_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::date, $14, $15, $16, $17)
       RETURNING *`,
      [
        b.name,
        b.code,
        b.collegeType,
        b.city,
        b.state,
        b.address,
        b.contactPerson,
        b.contactDesignation,
        b.contactPhone,
        b.contactEmail,
        b.website,
        b.partnershipStatus,
        b.mouSignedDate || null,
        b.studentStrength,
        b.assignedCoordinator || 'Admissions Desk',
        b.notes,
        req.user?.id ?? null,
      ]
    );
    const college = serializeCollege(insRes.rows[0], []);

    await recordAudit(pool, {
      actor: req.user,
      action: 'partner_college_created',
      entityType: 'partner_colleges',
      entityId: college.id,
      changes: { name: college.name, city: college.city, partnershipStatus: college.partnershipStatus },
      req,
    }).catch(() => null);

    return res.status(201).json({ success: true, college });
  } catch (err) {
    console.error('Create partner college error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to create partner college' });
  }
});

collegesRouter.put(
  '/:id',
  validateParams(intIdParamSchema),
  validateBody(collegeSchema),
  async (req, res) => {
    const { id } = req.validatedParams;
    const b = req.validatedBody;
    try {
      await ensureCollegeTables();
      const updRes = await pool.query(
        `UPDATE partner_colleges
         SET name = $2,
             code = $3,
             college_type = $4,
             city = $5,
             state = $6,
             address = $7,
             contact_person = $8,
             contact_designation = $9,
             contact_phone = $10,
             contact_email = $11,
             website = $12,
             partnership_status = $13,
             mou_signed_date = $14::date,
             student_strength = $15,
             assigned_coordinator = $16,
             notes = $17,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *`,
        [
          id,
          b.name,
          b.code,
          b.collegeType,
          b.city,
          b.state,
          b.address,
          b.contactPerson,
          b.contactDesignation,
          b.contactPhone,
          b.contactEmail,
          b.website,
          b.partnershipStatus,
          b.mouSignedDate || null,
          b.studentStrength,
          b.assignedCoordinator || 'Admissions Desk',
          b.notes,
        ]
      );
      if (!updRes.rows[0]) {
        return res.status(404).json({ success: false, error: 'Partner college not found' });
      }

      const visitsRes = await pool.query(
        `SELECT v.*, c.name AS college_name, c.city AS college_city
         FROM college_visits v
         JOIN partner_colleges c ON v.college_id = c.id
         WHERE v.college_id = $1`,
        [id]
      );
      const college = serializeCollege(updRes.rows[0], visitsRes.rows.map(serializeVisit));

      await recordAudit(pool, {
        actor: req.user,
        action: 'partner_college_updated',
        entityType: 'partner_colleges',
        entityId: id,
        changes: { name: college.name, partnershipStatus: college.partnershipStatus },
        req,
      }).catch(() => null);

      return res.json({ success: true, college });
    } catch (err) {
      console.error('Update partner college error:', err.message);
      return res.status(500).json({ success: false, error: 'Failed to update partner college' });
    }
  }
);

collegesRouter.delete('/:id', validateParams(intIdParamSchema), async (req, res) => {
  const { id } = req.validatedParams;
  try {
    await ensureCollegeTables();
    const delRes = await pool.query('DELETE FROM partner_colleges WHERE id = $1 RETURNING id, name', [id]);
    if (!delRes.rows[0]) {
      return res.status(404).json({ success: false, error: 'Partner college not found' });
    }
    await recordAudit(pool, {
      actor: req.user,
      action: 'partner_college_deleted',
      entityType: 'partner_colleges',
      entityId: id,
      changes: { name: delRes.rows[0].name },
      req,
    }).catch(() => null);
    return res.json({ success: true });
  } catch (err) {
    console.error('Delete partner college error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to delete partner college' });
  }
});

export { collegesRouter };
