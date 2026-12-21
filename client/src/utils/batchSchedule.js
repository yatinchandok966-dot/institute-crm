const DAY_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const DAY_ALIASES = {
  mon: 'Monday',
  monday: 'Monday',
  tue: 'Tuesday',
  tues: 'Tuesday',
  tuesday: 'Tuesday',
  wed: 'Wednesday',
  wednesday: 'Wednesday',
  thu: 'Thursday',
  thur: 'Thursday',
  thurs: 'Thursday',
  thursday: 'Thursday',
  fri: 'Friday',
  friday: 'Friday',
  sat: 'Saturday',
  saturday: 'Saturday',
  sun: 'Sunday',
  sunday: 'Sunday',
};

/**
 * Expands a working-days string (e.g. "Mon-Fri", "Mon, Wed, Fri", "Sat-Sun")
 * into an ordered array of full weekday names.
 */
export function parseWorkingDays(workingDaysStr = '', fallbackTimingStr = '') {
  const raw = String(workingDaysStr || fallbackTimingStr || 'Mon-Fri').trim().toLowerCase();
  if (!raw) return ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

  if (raw.includes('mon-fri') || raw.includes('mon - fri') || raw.includes('weekday')) {
    return ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  }
  if (raw.includes('mon-sat') || raw.includes('mon - sat')) {
    return ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  }
  if (raw.includes('sat-sun') || raw.includes('sat - sun') || raw.includes('weekend')) {
    return ['Saturday', 'Sunday'];
  }
  if (raw.includes('daily') || raw.includes('all days') || raw.includes('mon-sun') || raw.includes('mon - sun')) {
    return [...DAY_ORDER];
  }

  const matched = new Set();
  const tokens = raw.split(/[\s,/|&]+/).filter(Boolean);
  for (const tok of tokens) {
    if (tok.includes('-')) {
      const [startTok, endTok] = tok.split('-').map((t) => DAY_ALIASES[t.trim()]);
      if (startTok && endTok) {
        const sIdx = DAY_ORDER.indexOf(startTok);
        const eIdx = DAY_ORDER.indexOf(endTok);
        if (sIdx !== -1 && eIdx !== -1) {
          if (sIdx <= eIdx) {
            for (let i = sIdx; i <= eIdx; i++) matched.add(DAY_ORDER[i]);
          } else {
            for (let i = sIdx; i < DAY_ORDER.length; i++) matched.add(DAY_ORDER[i]);
            for (let i = 0; i <= eIdx; i++) matched.add(DAY_ORDER[i]);
          }
          continue;
        }
      }
    }
    const clean = tok.replace(/[^a-z]/g, '');
    if (DAY_ALIASES[clean]) {
      matched.add(DAY_ALIASES[clean]);
    }
  }

  if (matched.size === 0) {
    return ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  }
  return DAY_ORDER.filter((d) => matched.has(d));
}

function parseSingleTimeMinutes(timeStr) {
  const match = String(timeStr || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!match) return null;
  let hour = parseInt(match[1], 10);
  const minute = parseInt(match[2], 10);
  if (Number.isNaN(hour) || Number.isNaN(minute) || minute < 0 || minute > 59) return null;
  const ampm = match[3] ? match[3].toUpperCase() : null;
  if (ampm) {
    if (hour < 1 || hour > 12) return null;
    if (ampm === 'PM' && hour < 12) hour += 12;
    if (ampm === 'AM' && hour === 12) hour = 0;
  } else if (hour < 0 || hour > 23) {
    return null;
  }
  return hour * 60 + minute;
}

/**
 * Extracts `{ startMin, endMin, displayTime }` from a batch timing string
 * such as "09:00 AM - 11:30 AM" or "Mon-Fri 10:00 AM - 12:30 PM".
 */
export function parseTimeRangeMinutes(timingStr = '') {
  const str = String(timingStr || '').trim();
  const rangeMatch = str.match(/(\d{1,2}:\d{2}\s*(?:AM|PM)?)\s*-\s*(\d{1,2}:\d{2}\s*(?:AM|PM)?)/i);
  if (!rangeMatch) return null;

  const startMin = parseSingleTimeMinutes(rangeMatch[1]);
  const endMin = parseSingleTimeMinutes(rangeMatch[2]);
  if (startMin === null || endMin === null || endMin <= startMin) return null;

  return {
    startMin,
    endMin,
    displayTime: `${rangeMatch[1].trim()} - ${rangeMatch[2].trim()}`,
  };
}

function normalizeDateYMD(val) {
  if (!val) return '';
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}/.test(val.trim())) {
    return val.trim().slice(0, 10);
  }
  try {
    const dt = new Date(val);
    if (!isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
  } catch {
    // ignore
  }
  return '';
}

function doDateRangesOverlap(batchA, batchB) {
  const startA = normalizeDateYMD(batchA?.startDate);
  const endA = normalizeDateYMD(batchA?.endDate);
  const startB = normalizeDateYMD(batchB?.startDate);
  const endB = normalizeDateYMD(batchB?.endDate);

  if (endA && startB && endA < startB) return false;
  if (endB && startA && endB < startA) return false;
  return true;
}

/**
 * Checks whether two batches overlap in status, calendar dates, working days, and class timing.
 */
export function doBatchesOverlap(batchA, batchB) {
  if (!batchA || !batchB) return { overlaps: false, reason: '' };
  if (batchA.id != null && batchB.id != null && String(batchA.id) === String(batchB.id)) {
    return { overlaps: false, reason: '' };
  }

  const statusA = String(batchA.status || 'Ongoing').trim().toLowerCase();
  const statusB = String(batchB.status || 'Ongoing').trim().toLowerCase();
  if (['completed', 'cancelled'].includes(statusA) || ['completed', 'cancelled'].includes(statusB)) {
    return { overlaps: false, reason: '' };
  }

  if (!doDateRangesOverlap(batchA, batchB)) {
    return { overlaps: false, reason: '' };
  }

  const daysA = parseWorkingDays(batchA.workingDays, batchA.timing);
  const daysBSet = new Set(parseWorkingDays(batchB.workingDays, batchB.timing));
  const sharedDays = daysA.filter((d) => daysBSet.has(d));
  if (sharedDays.length === 0) {
    return { overlaps: false, reason: '' };
  }

  const rangeA = parseTimeRangeMinutes(batchA.timing);
  const rangeB = parseTimeRangeMinutes(batchB.timing);
  if (!rangeA || !rangeB) {
    return { overlaps: false, reason: '' };
  }

  const overlaps = rangeA.startMin < rangeB.endMin && rangeB.startMin < rangeA.endMin;
  if (!overlaps) {
    return { overlaps: false, reason: '' };
  }

  const shortDays = sharedDays.map((d) => d.slice(0, 3)).join(', ');
  return {
    overlaps: true,
    sharedDays,
    reason: `Time overlap with ${batchB.name} (${shortDays} • ${rangeB.displayTime})`,
  };
}

/**
 * Finds the first conflicting batch from `selectedBatches` for `candidateBatch`.
 */
export function findBatchOverlapConflict(candidateBatch, selectedBatches = []) {
  for (const existing of selectedBatches) {
    const check = doBatchesOverlap(candidateBatch, existing);
    if (check.overlaps) {
      return { conflictingBatch: existing, ...check };
    }
  }
  return null;
}

/**
 * Automatically derives structured trainer schedule slots from a list of selected batch objects.
 */
export function deriveScheduleSlotsFromBatches(selectedBatches = []) {
  const slots = [];
  for (const batch of selectedBatches) {
    if (!batch) continue;
    const days = parseWorkingDays(batch.workingDays, batch.timing);
    const parsedTime = parseTimeRangeMinutes(batch.timing);
    const timeLabel = parsedTime?.displayTime || batch.timing || '09:00 AM - 11:30 AM';

    days.forEach((day, idx) => {
      slots.push({
        id: `${batch.id || batch.name}-${day}-${idx}`,
        batchId: batch.id || null,
        batchCode: batch.batchCode || '',
        day,
        time: timeLabel,
        batch: batch.name || '',
        course: batch.course || '',
        room: batch.room || 'Lab 1',
        mode: batch.mode || 'Classroom',
        workingDays: batch.workingDays || 'Mon-Fri',
      });
    });
  }
  return slots;
}
