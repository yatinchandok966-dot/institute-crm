import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isBrevoConfigured,
  isPlaceholderEmail,
  isDeliverableEmail,
  shouldSuppressRealEmail,
  sendBrevoEmail,
  sendStudentWelcomeEmail,
  sendLeadAcknowledgementEmail,
  sendFeeInstallmentAlertEmail,
  sendStudentFeePaymentEmail,
  sendStudentFeeReversalEmail,
  sendStudentUpdateEmail,
  sendLeadCourseReminderEmail,
} from '../services/emailService.js';
import {
  getLeadPriorityCourseDelayDays,
  evaluateLeadPriorityCourseEligibility,
  getAutoFollowUpDateTime,
  isConvertedLeadStatus,
  isTerminalLeadStatus,
} from '../notificationHelper.js';
import {
  DEFAULT_CRM_EMAIL_TEMPLATES,
  interpolatePlaceholders,
} from '../routes/emailCampaigns.js';

test('Test mode suppresses outbound real emails automatically', () => {
  assert.equal(shouldSuppressRealEmail(), true);
});

test('sendBrevoEmail posts expected Brevo v3 payload via Axios-compatible client without hitting live network', async () => {
  const prevKey = process.env.BREVO_API_KEY;
  const prevSender = process.env.BREVO_SENDER_EMAIL;
  const prevName = process.env.BREVO_SENDER_NAME;

  process.env.BREVO_API_KEY = 'xkeysib-test-placeholder-only';
  process.env.BREVO_SENDER_EMAIL = 'admissions@edupulse.example';
  process.env.BREVO_SENDER_NAME = 'EduPulse Academy';

  try {
    assert.equal(isBrevoConfigured(), true);

    let capturedUrl = null;
    let capturedBody = null;
    let capturedConfig = null;
    const mockHttp = {
      async post(url, body, config) {
        capturedUrl = url;
        capturedBody = body;
        capturedConfig = config;
        return { data: { messageId: '<mock-msg-id@brevo.example>' } };
      },
    };

    const res = await sendBrevoEmail({
      toEmail: 'student@example.com',
      toName: 'Riya Kapoor',
      subject: 'Welcome Email Test',
      textContent: 'Welcome to EduPulse!',
      replyToEmail: 'admissions@edupulse.org',
      emailType: 'test',
      allowInTest: true,
      httpClient: mockHttp,
    });

    assert.equal(res.sent, true);
    assert.equal(res.provider, 'brevo');
    assert.equal(res.messageId, '<mock-msg-id@brevo.example>');
    assert.equal(capturedUrl, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(capturedBody.sender.email, 'admissions@edupulse.example');
    assert.equal(capturedBody.replyTo.email, 'admissions@edupulse.example');
    assert.equal(capturedBody.sender.name, 'EduPulse Academy');
    assert.equal(capturedBody.to[0].email, 'student@example.com');
    assert.ok(capturedBody.htmlContent.includes('<!DOCTYPE html>'));
    assert.equal(capturedConfig.headers['api-key'], 'xkeysib-test-placeholder-only');
  } finally {
    process.env.BREVO_API_KEY = prevKey;
    process.env.BREVO_SENDER_EMAIL = prevSender;
    process.env.BREVO_SENDER_NAME = prevName;
  }
});

test('sendBrevoEmail handles provider failures gracefully without throwing', async () => {
  const prevKey = process.env.BREVO_API_KEY;
  const prevSender = process.env.BREVO_SENDER_EMAIL;
  process.env.BREVO_API_KEY = 'xkeysib-test-placeholder-only';
  process.env.BREVO_SENDER_EMAIL = 'admissions@edupulse.example';

  try {
    const failingHttp = {
      async post() {
        const err = new Error('Request failed');
        err.response = { status: 401, data: { message: 'Mock Unauthorized' } };
        throw err;
      },
    };

    const res = await sendBrevoEmail({
      toEmail: 'student@example.com',
      subject: 'Failure Handling Test',
      textContent: 'Body',
      allowInTest: true,
      httpClient: failingHttp,
    });

    assert.equal(res.sent, false);
    assert.equal(res.provider, 'brevo');
    assert.equal(res.error, 'Mock Unauthorized');
  } finally {
    process.env.BREVO_API_KEY = prevKey;
    process.env.BREVO_SENDER_EMAIL = prevSender;
  }
});

test('Welcome and acknowledgement helpers suppress real network calls under test runner', async () => {
  const prevKey = process.env.BREVO_API_KEY;
  const prevSender = process.env.BREVO_SENDER_EMAIL;
  process.env.BREVO_API_KEY = 'xkeysib-test-placeholder-only';
  process.env.BREVO_SENDER_EMAIL = 'admissions@edupulse.example';

  try {
    const welcomeRes = await sendStudentWelcomeEmail({
      toEmail: 'newstudent@example.com',
      studentName: 'Aarav',
      studentIdCode: 'STU-2026-0001',
      course: 'MERN Stack',
    });
    assert.equal(welcomeRes.sent, false);
    assert.equal(welcomeRes.skipped, true);

    const leadRes = await sendLeadAcknowledgementEmail({
      toEmail: 'newlead@example.com',
      leadName: 'Neha',
      course: 'Data Science',
      source: 'Website',
    });
    assert.equal(leadRes.sent, false);
    assert.equal(leadRes.skipped, true);

    assert.equal(isPlaceholderEmail('stu-2026-0001@institute.local'), true);
    assert.equal(isDeliverableEmail('stu-2026-0001@institute.local'), false);
    assert.equal(isDeliverableEmail('student@example.com'), true);

    const dueAlertRes = await sendFeeInstallmentAlertEmail({
      eventKey: 'fee_due_today:1:2026-12-16',
      alertKind: 'due_today',
      toEmail: 'student@example.com',
      studentName: 'Aarav',
      course: 'MERN Stack',
      installmentNumber: '2 of 3',
      installmentAmount: 15000,
      remainingDue: 30000,
      dueDate: '2026-12-16',
    });
    assert.equal(dueAlertRes.sent, false);
    assert.equal(dueAlertRes.skipped, true);

    const paymentRes = await sendStudentFeePaymentEmail({
      toEmail: 'student@example.com',
      studentName: 'Aarav',
      receiptNo: 'RCP-2026-0099',
      amountPaid: 15000,
      remainingDue: 15000,
      course: 'MERN Stack',
    });
    assert.equal(paymentRes.sent, false);
    assert.equal(paymentRes.skipped, true);

    const reversalRes = await sendStudentFeeReversalEmail({
      toEmail: 'student@example.com',
      studentName: 'Aarav',
      receiptNo: 'RCP-2026-0099',
      reversedAmount: 15000,
      remainingDue: 30000,
      reason: 'Cheque bounced',
    });
    assert.equal(reversalRes.sent, false);
    assert.equal(reversalRes.skipped, true);

    const updateRes = await sendStudentUpdateEmail({
      toEmail: 'student@example.com',
      studentName: 'Aarav',
      subject: 'Batch Assigned',
      introText: 'Assigned to Morning Cohort',
    });
    assert.equal(updateRes.sent, false);
    assert.equal(updateRes.skipped, true);

    const courseReminderRes = await sendLeadCourseReminderEmail({
      eventKey: 'lead_priority_course_mail:1:hot:2026-12-14',
      toEmail: 'lead@example.com',
      leadName: 'Riya Kapoor',
      priority: 'Hot',
      course: 'MERN Stack',
      durationWeeks: 16,
      feeAmount: 35000,
    });
    assert.equal(courseReminderRes.sent, false);
    assert.equal(courseReminderRes.skipped, true);
  } finally {
    process.env.BREVO_API_KEY = prevKey;
    process.env.BREVO_SENDER_EMAIL = prevSender;
  }
});

test('Lead priority course follow-up timing: Hot=2d, Warm=4d, Cold=14d', () => {
  assert.equal(getLeadPriorityCourseDelayDays('Hot'), 2);
  assert.equal(getLeadPriorityCourseDelayDays('warm'), 4);
  assert.equal(getLeadPriorityCourseDelayDays('COLD'), 14);
  assert.equal(getLeadPriorityCourseDelayDays('Unknown'), null);

  const DAY_MS = 24 * 60 * 60 * 1000;
  const baseCreatedAt = Date.UTC(2026, 11, 1, 9, 0, 0);

  // Hot lead -> after 2 days
  const hotLead = {
    id: 101,
    full_name: 'Aarav Mehta',
    email: 'aarav.mehta@gmail.com',
    priority: 'Hot',
    lead_status: 'New',
    interested_course: 'MERN Stack',
    created_at: new Date(baseCreatedAt).toISOString(),
  };
  assert.equal(evaluateLeadPriorityCourseEligibility(hotLead, baseCreatedAt + 1.9 * DAY_MS).eligible, false);
  const hotOk = evaluateLeadPriorityCourseEligibility(hotLead, baseCreatedAt + 2 * DAY_MS);
  assert.equal(hotOk.eligible, true);
  assert.equal(hotOk.delayDays, 2);
  assert.equal(hotOk.normPriority, 'hot');
  assert.ok(hotOk.eventKey.startsWith('lead_priority_course_mail:101:hot:'));

  // Warm lead -> after 4 days
  const warmLead = {
    ...hotLead,
    id: 102,
    priority: 'Warm',
  };
  assert.equal(evaluateLeadPriorityCourseEligibility(warmLead, baseCreatedAt + 3.9 * DAY_MS).eligible, false);
  const warmOk = evaluateLeadPriorityCourseEligibility(warmLead, baseCreatedAt + 4 * DAY_MS);
  assert.equal(warmOk.eligible, true);
  assert.equal(warmOk.delayDays, 4);
  assert.equal(warmOk.normPriority, 'warm');

  // Cold lead -> after 2 weeks (14 days)
  const coldLead = {
    ...hotLead,
    id: 103,
    priority: 'Cold',
  };
  assert.equal(evaluateLeadPriorityCourseEligibility(coldLead, baseCreatedAt + 13 * DAY_MS).eligible, false);
  const coldOk = evaluateLeadPriorityCourseEligibility(coldLead, baseCreatedAt + 14 * DAY_MS);
  assert.equal(coldOk.eligible, true);
  assert.equal(coldOk.delayDays, 14);
  assert.equal(coldOk.normPriority, 'cold');

  // Changing priority resets timer using priority_updated_at
  const priorityChangedAt = baseCreatedAt + 10 * DAY_MS;
  const switchedLead = {
    ...coldLead,
    priority: 'Hot',
    priority_updated_at: new Date(priorityChangedAt).toISOString(),
  };
  assert.equal(evaluateLeadPriorityCourseEligibility(switchedLead, priorityChangedAt + 1 * DAY_MS).eligible, false);
  const switchedOk = evaluateLeadPriorityCourseEligibility(switchedLead, priorityChangedAt + 2 * DAY_MS);
  assert.equal(switchedOk.eligible, true);
  assert.equal(switchedOk.delayDays, 2);

  // Terminal or converted leads or placeholder emails do not qualify
  assert.equal(
    evaluateLeadPriorityCourseEligibility({ ...hotLead, lead_status: 'Admitted' }, baseCreatedAt + 5 * DAY_MS).eligible,
    false
  );
  assert.equal(
    evaluateLeadPriorityCourseEligibility({ ...hotLead, converted_at: new Date().toISOString() }, baseCreatedAt + 5 * DAY_MS).eligible,
    false
  );
  assert.equal(
    evaluateLeadPriorityCourseEligibility({ ...hotLead, email: 'no-email-123@student.local' }, baseCreatedAt + 5 * DAY_MS).eligible,
    false
  );
});

test('Bulk email CRM templates and placeholder interpolation work cleanly', () => {
  const names = DEFAULT_CRM_EMAIL_TEMPLATES.map((t) => t.name);
  assert.deepEqual(names, [
    'Demo Invitation',
    'Syllabus & Fee',
    'Quick Follow-up',
    'Admission Steps',
  ]);

  const demoTpl = DEFAULT_CRM_EMAIL_TEMPLATES[0];
  const renderedSubject = interpolatePlaceholders(demoTpl.subject, {
    name: 'Arshika',
    course: 'MERN Stack',
    counselor: 'Admission Desk',
    priority: 'Hot',
  });
  const renderedBody = interpolatePlaceholders(demoTpl.body, {
    name: 'Arshika',
    course: 'MERN Stack',
    counselor: 'Admission Desk',
    priority: 'Hot',
  });
  assert.equal(renderedSubject, 'Free Live Demo Class Invitation — MERN Stack');
  assert.ok(renderedBody.includes('Hi Arshika,'));
  assert.ok(renderedBody.includes('MERN Stack'));
  assert.ok(renderedBody.includes('Admission Desk'));
});

test('getAutoFollowUpDateTime schedules Hot=+2d, Warm=+4d, Cold=+14d at 11:00 IST', () => {
  // 2026-12-17T10:00:00+05:30 -> IST date is 2026-12-17
  const now = new Date('2026-12-17T04:30:00.000Z');
  assert.equal(getAutoFollowUpDateTime('Hot', now), '2026-12-19T11:00');
  assert.equal(getAutoFollowUpDateTime('Warm', now), '2026-12-21T11:00');
  assert.equal(getAutoFollowUpDateTime('Cold', now), '2026-12-31T11:00');
  assert.equal(getAutoFollowUpDateTime(undefined, now), '2026-12-21T11:00');
});

test('Converted vs Converted / Lost status helpers behave accurately', () => {
  assert.equal(isConvertedLeadStatus('Lead Confirmed (Admitted)'), true);
  assert.equal(isConvertedLeadStatus('Converted / Lost'), false);
  assert.equal(isTerminalLeadStatus('Lead Confirmed (Admitted)'), true);
  assert.equal(isTerminalLeadStatus('Converted / Lost'), true);
  assert.equal(isTerminalLeadStatus('Follow-up Required'), false);
});
