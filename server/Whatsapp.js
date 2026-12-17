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
    const result = await sock.sendMessage(jid, { text: message });
    console.log(`📩 WhatsApp sent to ${jid}`);
    return { success: true, messageId: result?.key?.id || 'sent', to: jid };
  } catch (err) {
    console.error(`❌ Failed to send WhatsApp to ${jid}:`, err.message);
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

// Disabled so only the frontend (🎉) Admission Confirmation message is sent
export async function sendAdmissionConfirmation() {
  return { success: true, skipped: true };
}

export async function sendPendingFeeReminder(
  phone,
  studentName,
  course,
  dueFee,
  totalFee = 0,
  paidFee = 0,
  paymentPlan = ''
) {
  const total = Number(totalFee || 0);
  const paid = Number(paidFee || 0);
  const due = Number(dueFee || 0);

  const formattedTotal = total.toLocaleString('en-IN');
  const formattedPaid = paid.toLocaleString('en-IN');
  const formattedDue = due.toLocaleString('en-IN');

  const planLower = String(paymentPlan || '').toLowerCase();
  let totalInstallments = 1;
  if (planLower.includes('4') || planLower.includes('monthly emi')) {
    totalInstallments = 4;
  } else if (planLower.includes('3')) {
    totalInstallments = 3;
  } else if (planLower.includes('2')) {
    totalInstallments = 2;
  }

  let installmentLines = '';
  if (total > 0 && totalInstallments > 1) {
    const perInstallment = Math.round(total / totalInstallments);
    const paidCount = Math.min(totalInstallments, Math.floor(paid / perInstallment));
    const remainingCount = Math.max(0, totalInstallments - paidCount);

    installmentLines =
      `📋 *Payment Plan:* ${paymentPlan}\n` +
      `🗓️ *Monthly/Installment Amount:* ₹${perInstallment.toLocaleString('en-IN')}\n` +
      `✅ *Installments Paid:* ${paidCount} of ${totalInstallments}\n` +
      `⏳ *Installments Remaining:* ${remainingCount}\n`;
  } else if (paymentPlan) {
    installmentLines = `📋 *Payment Plan:* ${paymentPlan}\n`;
  }

  const msg =
    `Fee Reminder 📌\n\n` +
    `Dear *${studentName || 'Student'}*,\n` +
    `This is a gentle reminder from *Progressive Careers* regarding your pending fee for *${course || 'your course'}*.\n\n` +
    (total > 0 ? `💰 *Total Fee:* ₹${formattedTotal}\n` : '') +
    (paid > 0 ? `✅ *Fee Paid:* ₹${formattedPaid}\n` : '') +
    `⚠️ *Pending Balance:* ₹${formattedDue}\n` +
    installmentLines +
    `\nKindly clear the pending installment at the earliest.\n— *Accounts Department*`;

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