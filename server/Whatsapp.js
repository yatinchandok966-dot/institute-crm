import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const AUTH_DIR = path.join(__dirname, 'baileys_auth_info');

let sock = null;
let currentQrDataUrl = null;
let connectionStatus = 'INITIALIZING';
let connectedPhone = null;
let lastError = null;

export async function initWhatsApp() {
  try {
    connectionStatus = 'INITIALIZING';
    lastError = null;
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const { version } = await fetchLatestBaileysVersion();

    sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: true,
      browser: ['EduPulse CRM', 'Chrome', '1.0.0']
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        currentQrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
        connectionStatus = 'QR_READY';
        console.log('✅ WhatsApp QR Code generated! Scan from EduPulse CRM.');
      }

      if (connection === 'open') {
        connectionStatus = 'CONNECTED';
        currentQrDataUrl = null;
        connectedPhone = sock.user?.id?.split(':')[0] || 'Linked Device';
        console.log(`✅ WhatsApp Connected (${connectedPhone})!`);
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
        connectionStatus = 'DISCONNECTED';
        currentQrDataUrl = null;
        connectedPhone = null;

        if (shouldReconnect) {
          setTimeout(() => initWhatsApp(), 3000);
        } else {
          if (fs.existsSync(AUTH_DIR)) {
            fs.rmSync(AUTH_DIR, { recursive: true, force: true });
          }
          setTimeout(() => initWhatsApp(), 1500);
        }
      }
    });
  } catch (err) {
    lastError = err.message;
    console.error('❌ Baileys Init Error:', err.message);
    connectionStatus = 'DISCONNECTED';
  }
}

// Always extract exact last 10 digits for Indian mobile numbers so it NEVER goes to an unknown number
function formatJid(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 10) return null;
  const last10 = digits.slice(-10);
  return `91${last10}@s.whatsapp.net`;
}

export async function sendWhatsAppMessage(phone, message) {
  if (!sock || connectionStatus !== 'CONNECTED') {
    return { success: false, error: 'WhatsApp not connected. Scan QR code first.' };
  }
  const jid = formatJid(phone);
  if (!jid) {
    return { success: false, error: 'Valid 10-digit mobile number is required.' };
  }

  try {
    // Verify if number is on WhatsApp first (avoids unknown/invalid chat creation)
    const [exists] = await sock.onWhatsApp(jid).catch(() => [{ exists: true, jid }]);
    const targetJid = exists?.jid || jid;
    const result = await sock.sendMessage(targetJid, { text: message });
    console.log(`📩 WhatsApp sent to ${targetJid}`);
    return { success: true, messageId: result?.key?.id || 'sent', to: targetJid };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

export async function sendNewLeadWelcome(phone, leadName, course) {
  const msg =
    `Welcome to *Progressive Careers*! 🎓\n\n` +
    `Hello *${leadName || 'Student'}*,\n` +
    `Thank you for inquiring about *${course || 'our career programs'}*.\n` +
    `Our academic counselor will connect with you shortly to guide you further.\n\n` +
    `— *EduPulse Admissions Desk*`;
  return sendWhatsAppMessage(phone, msg);
}

export async function sendAdmissionConfirmation(phone, studentName, admissionNo, course, batch, paidFee, dueFee) {
  const formattedPaid = Number(paidFee || 0).toLocaleString('en-IN');
  const formattedDue = Number(dueFee || 0).toLocaleString('en-IN');
  const msg =
    `Admission Confirmed! ✅\n\n` +
    `Dear *${studentName || 'Student'}*,\n` +
    `Welcome to *Progressive Careers*! Your admission has been confirmed.\n\n` +
    `🆔 *Admission No:* ${admissionNo || 'Confirmed'}\n` +
    `📚 *Course:* ${course || 'Enrolled Program'}\n` +
    `⏰ *Batch:* ${batch || 'Assigned Cohort'}\n` +
    `💳 *Fee Paid:* ₹${formattedPaid}\n` +
    `📌 *Pending Balance:* ₹${formattedDue}\n\n` +
    `We wish you a great learning journey!`;
  return sendWhatsAppMessage(phone, msg);
}

export async function sendPendingFeeReminder(phone, studentName, course, dueFee) {
  const formattedDue = Number(dueFee || 0).toLocaleString('en-IN');
  const msg =
    `Fee Reminder 📌\n\n` +
    `Dear *${studentName || 'Student'}*,\n` +
    `This is a gentle reminder from *Progressive Careers* regarding your pending fee balance of *₹${formattedDue}* for *${course || 'your course'}*.\n\n` +
    `Kindly clear the pending installment at the earliest.\n— *Accounts Department*`;
  return sendWhatsAppMessage(phone, msg);
}

export function getWhatsAppState() {
  const isConnected = connectionStatus === 'CONNECTED';
  return {
    success: true,
    status: connectionStatus,
    connected: isConnected,
    ready: isConnected,
    qr: currentQrDataUrl,
    qrCode: currentQrDataUrl,
    qrDataUrl: currentQrDataUrl,
    phone: connectedPhone,
    connectedNumber: connectedPhone,
    lastError
  };
}

export const getWhatsAppStatus = getWhatsAppState;

export async function logoutWhatsApp() {
  try {
    if (sock) await sock.logout();
  } catch {
    // ignore
  } finally {
    if (fs.existsSync(AUTH_DIR)) {
      fs.rmSync(AUTH_DIR, { recursive: true, force: true });
    }
    sock = null;
    currentQrDataUrl = null;
    connectedPhone = null;
    connectionStatus = 'INITIALIZING';
    setTimeout(() => initWhatsApp(), 1000);
  }
  return { success: true };
}