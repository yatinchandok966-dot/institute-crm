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
  return `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(base.getDate())}T${pad(base.getHours())}:${pad(base.getMinutes())}`;
}
