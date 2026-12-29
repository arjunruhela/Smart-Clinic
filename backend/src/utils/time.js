// Timezone-aware helpers. Clinics store an IANA timezone (DST-aware, e.g. Asia/Kolkata,
// America/New_York) plus a legacy fixed UTC offset kept for backwards compatibility and as a
// fallback when an invalid/missing timezone is supplied.
const MINUTE = 60 * 1000;
const BUCKET_MINUTES = 5;

const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

function validTimeZone(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date(0));
    return value;
  } catch {
    return null;
  }
}

function partsInZone(instant, timeZone) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = Object.fromEntries(dtf.formatToParts(new Date(instant)).map((p) => [p.type, p.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

// Offset of the zone at a specific instant, in minutes east of UTC (IST = +330).
function zoneOffsetAt(instant, timeZone) {
  const tz = validTimeZone(timeZone);
  if (!tz) return null;
  const p = partsInZone(instant, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - new Date(instant).getTime()) / MINUTE);
}

// Converts a local wall-clock date/time in a zone (or a fixed offset in minutes) to a UTC Date.
// During a DST spring-forward gap the result resolves deterministically to the post-transition
// offset; during a fall-back overlap the earlier (pre-transition) offset is used.
function zonedToUtc(date, minutesOfDay, offsetOrZone = 330) {
  const timeZone = validTimeZone(offsetOrZone);
  if (timeZone) {
    const [y, m, d] = String(date).split('-').map(Number);
    const naive = Date.UTC(y, m - 1, d) + minutesOfDay * MINUTE;
    const firstOffset = zoneOffsetAt(new Date(naive), timeZone);
    let utc = naive - firstOffset * MINUTE;
    const secondOffset = zoneOffsetAt(new Date(utc), timeZone);
    if (secondOffset !== firstOffset) utc = naive - secondOffset * MINUTE;
    return new Date(utc);
  }
  return new Date(Date.parse(`${date}T00:00:00Z`) + (minutesOfDay - Number(offsetOrZone)) * MINUTE);
}

// Local calendar date (YYYY-MM-DD) for an instant in a zone or fixed offset.
function localDate(instant, offsetOrZone = 330) {
  const at = instant instanceof Date ? instant : new Date(instant);
  const timeZone = validTimeZone(offsetOrZone);
  if (timeZone) {
    const p = partsInZone(at, timeZone);
    return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
  }
  return new Date(at.getTime() + Number(offsetOrZone) * MINUTE).toISOString().slice(0, 10);
}

// Organization helpers: prefer the clinic's IANA timezone, fall back to its fixed offset.
function clinicZone(clinic) {
  return validTimeZone(clinic?.timezone);
}

function localDateFor(instant, clinic) {
  const tz = clinicZone(clinic);
  if (tz) return localDate(instant, tz);
  return localDate(instant, Number.isFinite(clinic?.utcOffsetMinutes) ? clinic.utcOffsetMinutes : 330);
}

function zonedToUtcFor(date, minutesOfDay, clinic) {
  const tz = clinicZone(clinic);
  if (tz) return zonedToUtc(date, minutesOfDay, tz);
  return zonedToUtc(date, minutesOfDay, Number.isFinite(clinic?.utcOffsetMinutes) ? clinic.utcOffsetMinutes : 330);
}

function offsetMinutesFor(instant, clinic) {
  const tz = clinicZone(clinic);
  if (tz) return zoneOffsetAt(instant, tz) ?? (clinic?.utcOffsetMinutes ?? 330);
  return clinic?.utcOffsetMinutes ?? 330;
}

const dayOfWeek = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();

const offsetString = (offset) => {
  const abs = Math.abs(offset);
  const pad = (n) => String(n).padStart(2, '0');
  return `${offset < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
};

// Mongo `$dateToString` timezone: an IANA zone when available, else ±HH:MM offset.
const mongoTimeZone = (clinic) => clinicZone(clinic) || offsetString(Number.isFinite(clinic?.utcOffsetMinutes) ? clinic.utcOffsetMinutes : 330);

// Every 5-minute block covered by [start, end). A unique index on these blocks makes overlaps impossible.
function bucketKeys(prefix, start, end) {
  const size = BUCKET_MINUTES * MINUTE;
  const keys = [];
  for (let t = Math.floor(start.getTime() / size) * size; t < end.getTime(); t += size) {
    keys.push(`${prefix}:${t}`);
  }
  return keys;
}

module.exports = {
  MINUTE,
  BUCKET_MINUTES,
  toMinutes,
  validTimeZone,
  zoneOffsetAt,
  zonedToUtc,
  localDate,
  localDateFor,
  zonedToUtcFor,
  offsetMinutesFor,
  offsetString,
  mongoTimeZone,
  dayOfWeek,
  bucketKeys,
};
