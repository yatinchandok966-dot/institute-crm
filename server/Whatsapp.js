import pkg from 'whatsapp-web.js';
const { Client, LocalAuth } = pkg;
import QRCode from 'qrcode';

let waStatus = 'INITIALIZING'; // INITIALIZING | QR_READY | CONNECTED | DISCONNECTED
let latestQrDataUrl = null;
let connectedNumber = null;

const waClient = new Client({
  authStrategy: new LocalAuth({ clientId: 'progressive-careers-crm' }),
  puppeteer: {
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  }
});

waClient.on('qr', async (qr) => {
  waStatus = 'QR_READY';
  latestQrDataUrl = await QRCode.toDataURL(qr);
  console.log('📲 WhatsApp QR generated — open WhatsApp Hub in CRM to scan');
});

waClient.on('ready', () => {
  waStatus = 'CONNECTED';
  latestQrDataUrl = null;
  connectedNumber = waClient.info?.wid?.user || 'Connected';
  console.log('✅ WhatsApp Gateway Connected:', connectedNumber);
});

waClient.on('disconnected', (reason) => {
  waStatus = 'DISCONNECTED';
  latestQrDataUrl = null;
  connectedNumber = null;
  console.log('⚠️ WhatsApp Disconnected:', reason);
});

waClient.initialize().catch((err) => {
  waStatus = 'DISCONNECTED';
  console.error('WhatsApp init error:', err.message);
});

function formatChatId(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 10) return null;
  const normalized =
    digits.startsWith('91') && digits.length === 12
      ? digits
      : `91${digits.slice(-10)}`;
  return `${normalized}@c.us`;
}

export async function sendWhatsAppMessage(phone, text) {
  if (waStatus !== 'CONNECTED') {
    return { success: false, error: 'WhatsApp is not connected yet. Scan the QR code first.' };
  }
  const chatId = formatChatId(phone);
  if (!chatId) {
    return { success: false, error: 'Invalid 10-digit phone number' };
  }
  try {
    await waClient.sendMessage(chatId, text);
    return { success: true };
  } catch (err) {
    console.error('WhatsApp send error:', err.message);
    return { success: false, error: err.message };
  }
}

export async function sendInquiryWelcome(phone, studentName, courseName) {
  const text =
    `Hello ${studentName}! 👋\n\n` +
    `Thank you for inquiring about *${courseName || 'our courses'}* at *Progressive Careers*.\n` +
    `Our academic counselor has received your details and will contact you shortly with batch timings and fee details.\n\n` +
    `Reply to this message anytime if you have questions!`;

  return sendWhatsAppMessage(phone, text);
}

export function getWhatsAppState() {
  return {
    status: waStatus,
    qrCode: latestQrDataUrl,
    connectedNumber
  };
}

export async function logoutWhatsApp() {
  try {
    await waClient.logout();
    waStatus = 'DISCONNECTED';
    latestQrDataUrl = null;
    connectedNumber = null;
    waClient.initialize();
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}