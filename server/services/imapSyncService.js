import { pool } from '../db.js';
import { ensureEmailTables } from '../utils/emailTables.js';
import { processBrevoInboundPayload } from '../routes/emailCampaigns.js';

function getImapConfig() {
  const host = String(process.env.IMAP_HOST || 'imap.gmail.com').trim();
  const port = Number(process.env.IMAP_PORT || 993);
  const user = String(process.env.IMAP_USER || process.env.BREVO_SENDER_EMAIL || '').trim();
  const pass = String(process.env.IMAP_PASS || '').trim();
  return { host, port: Number.isFinite(port) && port > 0 ? port : 993, user, pass };
}

export function isImapConfigured() {
  const { user, pass } = getImapConfig();
  return Boolean(user && pass);
}

/**
 * Fetches recent messages from the configured IMAP INBOX (e.g. Gmail via App Password),
 * deduplicates by Message-ID, and stores replies in `inbound_emails`.
 */
export async function syncImapInbox({ limit = 30 } = {}) {
  const { host, port, user, pass } = getImapConfig();
  if (!user || !pass) {
    return {
      success: false,
      configured: false,
      syncedCount: 0,
      skippedCount: 0,
      error: 'IMAP is not configured on this server. Add IMAP_HOST, IMAP_USER, and IMAP_PASS to Vercel Environment Variables (or server/.env locally) and redeploy.',
    };
  }

  await ensureEmailTables();

  const [{ ImapFlow }, { simpleParser }] = await Promise.all([
    import('imapflow'),
    import('mailparser'),
  ]);

  const client = new ImapFlow({
    host,
    port,
    secure: true,
    auth: { user, pass },
    logger: false,
  });

  let syncedCount = 0;
  let skippedCount = 0;

  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const total = Number(client.mailbox?.exists || 0);
      if (total === 0) {
        return { success: true, configured: true, syncedCount: 0, skippedCount: 0 };
      }
      const startSeq = Math.max(1, total - Math.max(1, limit) + 1);
      const range = `${startSeq}:${total}`;

      const itemsToSave = [];
      for await (const msg of client.fetch(range, { source: true, envelope: true })) {
        try {
          const parsed = await simpleParser(msg.source);
          const fromAddr = parsed.from?.value?.[0];
          const senderEmail = String(fromAddr?.address || '').trim().toLowerCase();
          if (!senderEmail || senderEmail === user.toLowerCase()) {
            skippedCount += 1;
            continue;
          }

          const messageId = String(parsed.messageId || msg.envelope?.messageId || '').trim().slice(0, 255);
          if (messageId) {
            const dup = await pool
              .query('SELECT 1 FROM inbound_emails WHERE message_id = $1 LIMIT 1', [messageId])
              .catch(() => ({ rows: [] }));
            if (dup.rows.length > 0) {
              skippedCount += 1;
              continue;
            }
          }

          const toAddr = parsed.to?.value?.[0]?.address || user;
          itemsToSave.push({
            From: {
              Address: senderEmail,
              Name: String(fromAddr?.name || '').trim(),
            },
            To: [{ Address: String(toAddr).trim().toLowerCase() }],
            Subject: String(parsed.subject || '(No Subject)').trim(),
            RawTextBody: String(parsed.text || '').trim(),
            RawHtmlBody: String(parsed.html || '').trim(),
            MessageId: messageId || null,
            InReplyTo: parsed.inReplyTo ? String(parsed.inReplyTo).trim() : null,
          });
        } catch {
          skippedCount += 1;
        }
      }

      if (itemsToSave.length > 0) {
        const saved = await processBrevoInboundPayload({ items: itemsToSave });
        syncedCount = saved.length;
      }
    } finally {
      lock.release();
    }

    return { success: true, configured: true, syncedCount, skippedCount };
  } catch (err) {
    console.warn('IMAP inbox sync warning:', err.message);
    return {
      success: false,
      configured: true,
      syncedCount,
      skippedCount,
      error: err.message || 'Failed to connect to IMAP inbox',
    };
  } finally {
    try {
      await client.logout();
    } catch {
      // ignore logout error
    }
  }
}
