import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
process.env.NODE_ENV = 'test';
process.env.VERCEL = '1';
import {
  AppError,
  dropEnrollment,
  getStudentActivityTimeline,
  insertFinancialAdjustment,
  updateEnrollmentLifecycleStatus,
} from '../services/enrollmentService.js';

function createMockClient({
  enrollments = [],
  failOnAudit = false,
} = {}) {
  const state = {
    enrollments: enrollments.map((e) => ({ ...e })),
    adjustments: [],
    audits: [],
    batchSynced: false,
    batchCurrentEnrolled: 1,
    idempotencyKeys: new Set(),
  };

  const client = {
    state,
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();

      if (s.startsWith('SELECT * FROM enrollments WHERE id = $1')) {
        const hit = state.enrollments.find((e) => e.id === params[0]);
        return { rows: hit ? [{ ...hit }] : [] };
      }
      if (s.startsWith('UPDATE enrollments SET lifecycle_status = \'Dropped\'')) {
        const hit = state.enrollments.find((e) => e.id === params[0]);
        Object.assign(hit, {
          lifecycle_status: 'Dropped',
          withdrawal_date: params[1],
          withdrawal_reason: params[2],
          withdrawal_remarks: params[3],
          withdrawal_approval_status: null,
          withdrawal_requested_by: params[4],
          withdrawal_approved_by: params[4],
          policy_adjusted_due: 0,
          due_fee: 0,
        });
        return { rows: [{ ...hit }] };
      }
      if (s.startsWith('UPDATE enrollments SET lifecycle_status = $2, batch_id = $3')) {
        const hit = state.enrollments.find((e) => e.id === params[0]);
        hit.lifecycle_status = params[1];
        hit.batch_id = params[2];
        return { rows: [{ ...hit }] };
      }
      if (s.startsWith('SELECT * FROM enrollment_financial_adjustments WHERE idempotency_key = $1')) {
        const hit = state.adjustments.find((a) => a.idempotency_key === params[0]);
        return { rows: hit ? [hit] : [] };
      }
      if (s.startsWith('INSERT INTO enrollment_financial_adjustments')) {
        const key = params[7];
        if (key && state.idempotencyKeys.has(key)) {
          const err = new Error('duplicate key value violates unique constraint');
          err.code = '23505';
          throw err;
        }
        if (key) state.idempotencyKeys.add(key);
        const row = {
          id: state.adjustments.length + 1,
          enrollment_id: params[0],
          student_id: params[1],
          entry_type: params[2],
          amount: params[3],
          previous_due: params[4],
          adjusted_due: params[5],
          reference_no: params[6],
          idempotency_key: key,
          reason: params[8],
          notes: params[9],
          created_by: params[10],
          created_by_name: params[11],
          created_at: new Date().toISOString(),
        };
        state.adjustments.push(row);
        return { rows: [row] };
      }
      if (s.startsWith('UPDATE batches b SET current_enrolled =')) {
        state.batchSynced = true;
        const activeCount = state.enrollments.filter(
          (e) => e.batch_id === params[0] && ['Active', 'On Hold'].includes(e.lifecycle_status)
        ).length;
        state.batchCurrentEnrolled = activeCount;
        return { rows: [{ id: params[0], batch_name: 'Morning Batch', current_enrolled: activeCount, max_capacity: 30 }] };
      }
      if (s.startsWith('INSERT INTO audit_logs')) {
        if (failOnAudit) throw new Error('Simulated DB error during audit log write');
        state.audits.push({
          actor_user_id: params[0],
          actor_email: params[1],
          actor_role: params[2],
          action: params[3],
          entity_type: params[4],
          entity_id: params[5],
          changes: params[6] ? JSON.parse(params[6]) : null,
        });
        return { rows: [{ id: state.audits.length }] };
      }
      if (s.startsWith('SELECT id, student_id_code, first_name')) {
        return {
          rows: [{
            id: 10,
            student_id_code: 'STU-2026-0008',
            first_name: 'Aayush',
            last_name: '',
            admission_no: 'ADM-2026-0006',
            created_at: '2026-12-01T10:00:00Z',
          }],
        };
      }
      if (s.startsWith('SELECT e.*, c.name AS course_name')) {
        return {
          rows: state.enrollments.map((e) => ({ ...e, course_name: 'MERN Stack', batch_name: 'Morning Batch' })),
        };
      }
      if (s.startsWith('SELECT id, admission_no, course')) {
        return { rows: [{ id: 21, admission_no: 'ADM-2026-0006', course: 'MERN Stack', batch: 'Morning Batch', admission_date: '2026-12-01', counselor: 'Director', created_at: '2026-12-01T10:05:00Z' }] };
      }
      if (s.includes('FROM fee_payments')) {
        return { rows: [{ id: 1, enrollment_id: 8, receipt_no: 'RCP-001', fees_paid: 9000, payment_mode: 'UPI', payment_date: '2026-12-01T10:10:00Z', received_by: 'Director', entry_type: 'PAYMENT' }] };
      }
      if (s.startsWith('SELECT * FROM enrollment_financial_adjustments WHERE enrollment_id = ANY')) {
        return { rows: state.adjustments };
      }
      if (s.startsWith('SELECT id, actor_email, actor_role, action')) {
        return { rows: state.audits.map((a, idx) => ({ ...a, id: idx + 1, created_at: '2026-12-17T10:00:00Z' })) };
      }

      throw new Error(`Unexpected SQL in mock client: ${s}`);
    },
  };

  return client;
}

const directorActor = { id: 1, email: 'director@edupulse.org', role: 'director', name: 'Director' };
const counselorActor = { id: 2, email: 'counselor@edupulse.org', role: 'counselor', name: 'Counselor' };
const trainerActor = { id: 3, email: 'trainer@edupulse.org', role: 'trainer', name: 'Trainer' };

test('Direct dropout with partial payment retains paid_fee, cancels due_fee to 0, records audit adjustment, and releases seat', async () => {
  const client = createMockClient({
    enrollments: [{
      id: 8,
      student_id: 10,
      course_id: 10,
      batch_id: 1,
      total_fee: '30000.00',
      paid_fee: '9000.00',
      due_fee: '21000.00',
      status: 'Fee Pending',
      lifecycle_status: 'Active',
    }],
  });

  const res = await dropEnrollment(client, {
    enrollmentId: 8,
    actor: directorActor,
    withdrawalDate: '2026-12-17',
    withdrawalReason: 'Financial Constraints',
    withdrawalRemarks: 'Could not continue',
  });

  assert.equal(res.enrollment.lifecycle_status, 'Dropped');
  assert.equal(res.enrollment.total_fee, '30000.00');
  assert.equal(res.enrollment.paid_fee, '9000.00');
  assert.equal(res.enrollment.due_fee, 0);
  assert.equal(res.summary.cancelledDue, 21000);
  assert.equal(res.ledgerEntries.length, 1);
  assert.equal(res.ledgerEntries[0].entry_type, 'ADJUSTMENT');
  assert.equal(res.ledgerEntries[0].amount, 21000);
  assert.equal(res.ledgerEntries[0].adjusted_due, 0);
  assert.equal(res.batch.current_enrolled, 0);
  assert.equal(client.state.audits[0].action, 'enrollment_dropped');
});

test('Direct dropout on fully unpaid enrollment cancels full course fee to 0', async () => {
  const client = createMockClient({
    enrollments: [{
      id: 9,
      student_id: 11,
      course_id: 10,
      batch_id: 1,
      total_fee: '30000.00',
      paid_fee: '0.00',
      due_fee: '30000.00',
      lifecycle_status: 'Active',
    }],
  });

  const res = await dropEnrollment(client, {
    enrollmentId: 9,
    actor: directorActor,
    withdrawalReason: 'Relocation / Personal Reasons',
  });

  assert.equal(res.enrollment.lifecycle_status, 'Dropped');
  assert.equal(res.enrollment.paid_fee, '0.00');
  assert.equal(res.enrollment.due_fee, 0);
  assert.equal(res.ledgerEntries.length, 1);
  assert.equal(res.ledgerEntries[0].amount, 30000);
});

test('Direct dropout on fully paid enrollment keeps paid_fee intact with 0 due and no extra adjustment entry', async () => {
  const client = createMockClient({
    enrollments: [{
      id: 10,
      student_id: 12,
      course_id: 10,
      batch_id: 1,
      total_fee: '30000.00',
      paid_fee: '30000.00',
      due_fee: '0.00',
      lifecycle_status: 'Active',
    }],
  });

  const res = await dropEnrollment(client, {
    enrollmentId: 10,
    actor: directorActor,
    withdrawalReason: 'Job / Placement Secured',
  });

  assert.equal(res.enrollment.lifecycle_status, 'Dropped');
  assert.equal(res.enrollment.paid_fee, '30000.00');
  assert.equal(res.enrollment.due_fee, 0);
  assert.equal(res.ledgerEntries.length, 0);
});

test('Dropping one enrollment leaves other active enrollments of the same student completely unaffected', async () => {
  const client = createMockClient({
    enrollments: [
      {
        id: 16,
        student_id: 143,
        course_id: 11,
        batch_id: 1,
        total_fee: '30000.00',
        paid_fee: '9000.00',
        due_fee: '21000.00',
        lifecycle_status: 'Active',
      },
      {
        id: 17,
        student_id: 143,
        course_id: 9,
        batch_id: 1,
        total_fee: '50000.00',
        paid_fee: '15000.00',
        due_fee: '35000.00',
        lifecycle_status: 'Active',
      },
    ],
  });

  await dropEnrollment(client, {
    enrollmentId: 16,
    actor: directorActor,
    withdrawalReason: 'Schedule / Timing Conflict',
  });

  const dropped = client.state.enrollments.find((e) => e.id === 16);
  const activeOther = client.state.enrollments.find((e) => e.id === 17);

  assert.equal(dropped.lifecycle_status, 'Dropped');
  assert.equal(dropped.due_fee, 0);
  assert.equal(activeOther.lifecycle_status, 'Active');
  assert.equal(activeOther.due_fee, '35000.00');
  assert.equal(activeOther.paid_fee, '15000.00');
  assert.equal(client.state.batchCurrentEnrolled, 1);
});

test('Duplicate dropout on already Dropped enrollment is rejected with 409', async () => {
  const client = createMockClient({
    enrollments: [{ id: 8, student_id: 10, lifecycle_status: 'Dropped', due_fee: '0.00' }],
  });

  await assert.rejects(
    () => dropEnrollment(client, { enrollmentId: 8, actor: directorActor, withdrawalReason: 'Other' }),
    (err) => err instanceof AppError && err.status === 409 && err.code === 'DUPLICATE_WITHDRAWAL'
  );
});

test('Non-Director roles (counselor, trainer) cannot drop courses or update lifecycle status', async () => {
  const client = createMockClient({
    enrollments: [{ id: 8, student_id: 10, lifecycle_status: 'Active', due_fee: '21000.00' }],
  });

  for (const actor of [counselorActor, trainerActor]) {
    await assert.rejects(
      () => dropEnrollment(client, { enrollmentId: 8, actor, withdrawalReason: 'Other' }),
      (err) => err instanceof AppError && err.status === 403
    );
    await assert.rejects(
      () => updateEnrollmentLifecycleStatus(client, { enrollmentId: 8, actor, lifecycleStatus: 'Completed' }),
      (err) => err instanceof AppError && err.status === 403
    );
  }
});

test('Lifecycle status cannot bypass dropEnrollment to set Dropped directly', async () => {
  const client = createMockClient({
    enrollments: [{ id: 8, student_id: 10, batch_id: 1, lifecycle_status: 'Active' }],
  });

  await assert.rejects(
    () => updateEnrollmentLifecycleStatus(client, { enrollmentId: 8, actor: directorActor, lifecycleStatus: 'Dropped' }),
    (err) => err instanceof AppError && err.status === 400
  );

  const completed = await updateEnrollmentLifecycleStatus(client, {
    enrollmentId: 8,
    actor: directorActor,
    lifecycleStatus: 'Completed',
  });
  assert.equal(completed.enrollment.lifecycle_status, 'Completed');
  assert.equal(completed.batches[0].current_enrolled, 0);
});

test('Simulated transaction failure propagates cleanly without audit commit', async () => {
  const client = createMockClient({
    enrollments: [{ id: 8, student_id: 10, total_fee: '30000', paid_fee: '9000', due_fee: '21000', lifecycle_status: 'Active' }],
    failOnAudit: true,
  });

  await assert.rejects(
    () => dropEnrollment(client, { enrollmentId: 8, actor: directorActor, withdrawalReason: 'Other' }),
    /Simulated DB error during audit log write/
  );
  assert.equal(client.state.audits.length, 0);
});

test('Student Activity Timeline aggregates admission, enrollment, payment, cancelled due, and audits', async () => {
  const client = createMockClient({
    enrollments: [{ id: 8, student_id: 10, total_fee: '30000', paid_fee: '9000', due_fee: '21000', lifecycle_status: 'Active' }],
  });
  await insertFinancialAdjustment(client, {
    enrollmentId: 8,
    studentId: 10,
    entryType: 'ADJUSTMENT',
    amount: 21000,
    previousDue: 21000,
    adjustedDue: 0,
    reason: 'Cancelled Outstanding Balance on Course Dropout',
    actor: directorActor,
  });

  const timelineData = await getStudentActivityTimeline(client, 10);
  assert.equal(timelineData.student.id, 10);
  const types = timelineData.timeline.map((e) => e.type);
  assert.ok(types.includes('ADMISSION_CREATED'));
  assert.ok(types.includes('COURSE_ENROLLED'));
  assert.ok(types.includes('PAYMENT_RECEIVED'));
  assert.ok(types.includes('DUE_CANCELLED_ON_DROPOUT'));
});

test('Express enrollment endpoints reject unauthenticated requests with 401 and block non-Directors with 403', async () => {
  const { app } = await import('../server.js');
  const req = new EventEmitter();
  req.method = 'POST';
  req.url = '/api/enrollments/8/withdraw';
  req.originalUrl = req.url;
  req.headers = { host: 'localhost:5000', 'content-type': 'application/json' };
  req.body = { withdrawalReason: 'Other' };
  req.cookies = {};
  req.socket = { remoteAddress: '127.0.0.1' };

  let statusCode = 200;
  const res = {
    statusCode: 200,
    headers: {},
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    getHeader(k) { return this.headers[k.toLowerCase()]; },
    removeHeader(k) { delete this.headers[k.toLowerCase()]; },
    status(code) { statusCode = code; this.statusCode = code; return this; },
    json(payload) { this.end(JSON.stringify(payload)); },
    send(payload) { this.end(typeof payload === 'string' ? payload : JSON.stringify(payload)); },
    end() {},
  };

  await new Promise((resolve) => {
    const origEnd = res.end.bind(res);
    res.end = (chunk) => { origEnd(chunk); resolve(); };
    app(req, res, () => resolve());
  });
  assert.equal(statusCode, 401);

  const { default: enrollmentsRouter } = await import('../routes/enrollments.js');
  const routeLayers = enrollmentsRouter.stack.filter((l) => l.route);
  assert.equal(routeLayers.length, 4);

  for (const layer of routeLayers) {
    const handlers = layer.route.stack.map((s) => s.handle);
    for (const role of ['counselor', 'trainer']) {
      let rejected403 = false;
      for (const fn of handlers) {
        if (fn.length === 3) {
          const mockReq = {
            user: { id: 99, role, email: `${role}@edupulse.org` },
            method: Object.keys(layer.route.methods)[0].toUpperCase(),
            cookies: {},
            headers: {},
            get() { return ''; },
          };
          let nextCalled = false;
          let statusOut = 200;
          const mockRes = { status(c) { statusOut = c; return this; }, json() { return this; } };
          await new Promise((resolve) => {
            fn(mockReq, mockRes, () => { nextCalled = true; resolve(); });
            setImmediate(resolve);
          });
          if (!nextCalled && statusOut === 403) { rejected403 = true; break; }
        }
      }
      assert.equal(rejected403, true);
    }
  }
});

test('Regression: admissions-to-enrollment matching handles legacy null admission_no and multiple same-course enrollments safely', () => {
  const norm10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);
  const matchEnrollmentForAdmission = (admission, enrollments) => {
    const candidates = enrollments.filter((enr) => {
      if (enr.deleted_at) return false;
      if (enr.admission_id === admission.id) return true;
      if (admission.admission_no && enr.student_admission_no === admission.admission_no) return true;
      return (
        enr.admission_id == null &&
        (!enr.student_admission_no || enr.student_admission_no === admission.admission_no) &&
        norm10(admission.phone) &&
        norm10(enr.student_phone) === norm10(admission.phone) &&
        (!enr.course_name || enr.course_name.trim().toLowerCase() === admission.course.trim().toLowerCase())
      );
    });
    candidates.sort((x, y) => {
      const exactAdmDiff = Number(y.admission_id === admission.id) - Number(x.admission_id === admission.id);
      if (exactAdmDiff !== 0) return exactAdmDiff;
      const admNoDiff = Number(y.student_admission_no === admission.admission_no) - Number(x.student_admission_no === admission.admission_no);
      if (admNoDiff !== 0) return admNoDiff;
      return y.id - x.id;
    });
    return candidates[0] || null;
  };

  const amitOldAdmission = { id: 34, admission_no: 'ADM-2026-0005', phone: '+91 6597584849', course: 'Power BI' };
  const amitNewAdmission = { id: 50, admission_no: 'ADM-2026-0050', phone: '+91 6597584849', course: 'Power BI' };
  const enrollments = [
    { id: 16, admission_id: null, student_admission_no: null, student_phone: '+91 6597584849', course_name: 'Power BI', lifecycle_status: 'Dropped' },
    { id: 29, admission_id: 50, student_admission_no: null, student_phone: '+91 6597584849', course_name: 'Power BI', lifecycle_status: 'Active' },
  ];

  const matchedOld = matchEnrollmentForAdmission(amitOldAdmission, enrollments);
  const matchedNew = matchEnrollmentForAdmission(amitNewAdmission, enrollments);

  assert.equal(matchedOld?.id, 16);
  assert.equal(matchedOld?.lifecycle_status, 'Dropped');
  assert.equal(matchedNew?.id, 29);
  assert.equal(matchedNew?.lifecycle_status, 'Active');
});
