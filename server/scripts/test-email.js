import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool } from '../db.js';
import { sendBrevoEmail, isBrevoConfigured } from '../services/emailService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const args = process.argv.slice(2);
const toArg = args.find((a) => !a.startsWith('--')) || '';
const recipient = (toArg || process.env.TEST_EMAIL_TO || '').trim();

if (!recipient) {
  console.error('Usage: node scripts/test-email.js <recipient@example.com>');
  process.exit(1);
}

if (!isBrevoConfigured()) {
  console.error('Brevo is not configured. Ensure BREVO_API_KEY and BREVO_SENDER_EMAIL are set in server/.env');
  process.exit(1);
}

async function run() {
  console.log(`Sending manual Brevo test email to ${recipient}...`);
  const result = await sendBrevoEmail({
    toEmail: recipient,
    toName: recipient,
    subject: 'EduPulse CRM — Brevo Test Email',
    textContent: `Hello!\n\nThis is a manual test email sent from EduPulse CRM using the Brevo Transactional Email API.\nTimestamp: ${new Date().toISOString()}`,
    emailType: 'test',
    allowInTest: true,
  });

  if (result.sent) {
    console.log('✅ Test email sent successfully:', {
      provider: result.provider,
      messageId: result.messageId,
      recipient,
    });
  } else {
    console.error('❌ Test email failed:', {
      provider: result.provider,
      error: result.error,
    });
    process.exitCode = 1;
  }
}

run()
  .catch((err) => {
    console.error('Test email script error:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end().catch(() => null));
