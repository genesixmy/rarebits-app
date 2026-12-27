// RareBits records business days in Malaysia, including on devices set to UTC.
export const BUSINESS_ZONE = 'Asia/Kuala_Lumpur';
const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: BUSINESS_ZONE });

export function businessDate(instant = new Date()) {
  return calendar.format(instant);
}

// A PostgreSQL DATE is already a calendar day. Shift it without a local timezone conversion.
export function shiftDay(day, offset) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function businessRange(days = 30, endDate = businessDate()) {
  return { startDate: shiftDay(endDate, 1 - days), endDate };
}

export function inDateRange(day, { startDate, endDate }) {
  return Boolean(day) && (!startDate || day >= startDate) && (!endDate || day <= endDate);
}

// Timestamp columns require a half-open interval to include the last microsecond.
export function malaysiaBounds({ startDate, endDate }) {
  return {
    from: startDate + 'T00:00:00+08:00',
    until: shiftDay(endDate, 1) + 'T00:00:00+08:00',
  };
}
