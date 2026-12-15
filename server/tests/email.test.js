import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isBrevoConfigured,
  shouldSuppressRealEmail,
  sendBrevoEmail,
  sendStudentWelcomeEmail,
  sendLeadAcknowledgementEmail,
} from '../services/emailService.js';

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
  } finally {
    process.env.BREVO_API_KEY = prevKey;
    process.env.BREVO_SENDER_EMAIL = prevSender;
  }
});
