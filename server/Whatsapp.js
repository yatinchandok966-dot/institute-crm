import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import pino from 'pino';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const AUTH_FOLDER = path.join(__dirname, 'baileys_auth_info');

let waState = {
  status: 'INITIALIZING',
  connected: false,
  ready: false,
  qr: null,
  qrCode: null,
  qrDataUrl: null,
  phone: null,
  connectedNumber: null,
  lastError: null
};

let sock = null;

async function connectToWhatsApp() {
  try {
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_FOLDER);
    const { version } = await fetchLatestBaileysVersion();

    sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'silent' }),
      browser: ['EduPulse CRM', 'Chrome', '1.0.0'],
      syncFullHistory: false
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          const dataUrl = await QRCode.toDataURL(qr, { width: 260, margin: 2 });
          waState = {
            status: 'QR_READY',
            connected: false,
            ready: false,
            qr: dataUrl,
            qrCode: dataUrl,
            qrDataUrl: dataUrl,
            phone: null,
            connectedNumber: null,
            lastError: null
          };
          console.log('📱 WhatsApp QR Ready! Scan now in WhatsApp Hub.');
        } catch (err) {
          waState.lastError = err.message;
        }
      }

      if (connection === 'open') {
        const rawId = sock.user?.id || '';
        const cleanNum = rawId.split(':')[0].split('@')[0] || 'Connected';
        waState = {
          status: 'CONNECTED',
          connected: true,
          ready: true,
          qr: null,
          qrCode: null,
          qrDataUrl: null,
          phone: cleanNum,
          connectedNumber: cleanNum,
          lastError: null
        };
        console.log(`✅ WhatsApp Connected (${cleanNum})`);
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
        waState = {
          status: 'DISCONNECTED',
          connected: false,
          ready: false,
          qr: null,
          qrCode: null,
          qrDataUrl: null,
          phone: null,
          connectedNumber: null,
          lastError: null
        };
        if (shouldReconnect) {
          setTimeout(connectToWhatsApp, 2000);
        } else {
          if (fs.existsSync(AUTH_FOLDER)) {
            fs.rmSync(AUTH_FOLDER, { recursive: true, force: true });
          }
          setTimeout(connectToWhatsApp, 1000);
        }
      }
    });
  } catch (err) {
    waState.status = 'ERROR';
    waState.lastError = err.message;
    console.error('⚠️ WhatsApp Error:', err.message);
  }
}

connectToWhatsApp();

export function getWhatsAppState() {
  return waState;
}

function formatJid(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}@s.whatsapp.net`;
  if (digits.length === 12 && digits.startsWith('91')) return `${digits}@s.whatsapp.net`;
  return `${digits}@s.whatsapp.net`;
}

export async function sendWhatsAppMessage(phone, message) {
  try {
    if (!sock || !waState.ready) {
      return { success: false, error: 'WhatsApp is not connected yet. Scan QR first.' };
    }
    const jid = formatJid(phone);
    await sock.sendMessage(jid, { text: message });
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

// 1. Same universal message for all new inquiries
export async function sendInquiryWelcome(phone, name, course) {
  const courseLine = course ? ` for *${course}*` : '';
  const msg =
    `Hello *${name}*! 👋\n\n` +
    `Thank you for your inquiry${courseLine} at *Progressive Careers*.\n` +
    `Our academic counsellor will connect with you shortly to share batch timings, syllabus, and fee details.\n\n` +
    `Feel free to reply here if you have any questions!`;
  return sendWhatsAppMessage(phone, msg);
}

// 2. Same universal message for all confirmed admissions
export async function sendAdmissionWelcome(phone, name, admissionNo, course, batch, dueFee) {
  const balanceLine =
    Number(dueFee) > 0
      ? `• Pending Fee Balance: *₹${Number(dueFee).toLocaleString('en-IN')}*\n`
      : `• Fee Status: *Fully Paid ✅*\n`;

  const msg =
    `Admission Confirmed! 🎉\n\n` +
    `Dear *${name}*,\n` +
    `Welcome to *Progressive Careers*! Your admission is confirmed with the following details:\n` +
    `• Admission ID: *${admissionNo}*\n` +
    `• Course: *${course || 'Selected Program'}*\n` +
    `• Batch: *${batch || 'Regular Batch'}*\n` +
    balanceLine +
    `\nWe wish you a great learning journey ahead!`;
  return sendWhatsAppMessage(phone, msg);
}

// 3. Same universal message for all pending fee reminders
export async function sendPendingFeeReminder(phone, name, course, dueFee) {
  const msg =
    `Fee Reminder 📌\n\n` +
    `Dear *${name}*,\n` +
    `This is a gentle reminder from *Progressive Careers* regarding your pending fee balance of *₹${Number(dueFee).toLocaleString('en-IN')}* for *${course || 'your course'}*.\n\n` +
    `Please clear the remaining balance at your earliest convenience. Ignore if already paid.\n` +
    `Thank you!`;
  return sendWhatsAppMessage(phone, msg);
}

export async function logoutWhatsApp() {
  try {
    if (sock) await sock.logout();
  } catch {
    // ignore
  }
  if (fs.existsSync(AUTH_FOLDER)) {
    fs.rmSync(AUTH_FOLDER, { recursive: true, force: true });
  }
  waState = {
    status: 'INITIALIZING',
    connected: false,
    ready: false,
    qr: null,
    qrCode: null,
    qrDataUrl: null,
    phone: null,
    connectedNumber: null,
    lastError: null
  };
  connectToWhatsApp();
  return { success: true };
}