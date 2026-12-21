/**
 * Format a Date as local `YYYY-MM-DD`.
 */
export function toLocalDateYMD(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Extract local `YYYY-MM-DD` from a follow-up date/datetime string.
 */
export function extractFollowUpYMD(dateStr) {
  if (!dateStr) return '';
  const raw = String(dateStr).trim();
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  // Naive local datetime from <input type="datetime-local"> (no Z or offset)
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(raw)) {
    return raw.slice(0, 10);
  }
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    return toLocalDateYMD(parsed);
  }
  return raw.slice(0, 10);
}

/**
 * Auto follow-up scheduler: Hot = 2 days, Warm = 4 days, Cold = 14 days.
 * Preserves the time from `existingDate` if valid, otherwise defaults to 11:00 AM.
 * Returns a local `YYYY-MM-DDTHH:MM` string suitable for `<input type="datetime-local">`.
 */
export function getAutoFollowUpDateTime(priority = 'Warm', existingDate = null) {
  const norm = String(priority || 'Warm').trim().toLowerCase();
  const days = norm === 'hot' ? 2 : norm === 'cold' ? 14 : 4;
  const base = new Date();
  base.setDate(base.getDate() + days);

  let hour = 11;
  let minute = 0;
  if (existingDate) {
    const parsed = new Date(existingDate);
    if (!Number.isNaN(parsed.getTime())) {
      hour = parsed.getHours();
      minute = parsed.getMinutes();
    }
  }
  base.setHours(hour, minute, 0, 0);

  const pad = (n) => String(n).padStart(2, '0');
  return `${toLocalDateYMD(base)}T${pad(base.getHours())}:${pad(base.getMinutes())}`;
}

/**
 * Returns true when an active lead's follow-up date is due today or overdue.
 */
export function isFollowUpDue(dateStr, todayYmd = toLocalDateYMD()) {
  const ymd = extractFollowUpYMD(dateStr);
  return Boolean(ymd && ymd <= todayYmd);
}
