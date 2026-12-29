const ApiError = require('../../utils/apiError');
const { localDate, zonedToUtc, offsetString } = require('../../utils/time');

const DAY = 86400000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_INDEX = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5,
  june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8, september: 9, sep: 9, sept: 9,
  october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
};
const WEEKDAY_INDEX = {
  sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2, wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4, friday: 5, fri: 5, saturday: 6, sat: 6,
};

/* ------------------------------- pure helpers ------------------------------- */

const toUTC = (dateStr) => Date.parse(`${dateStr}T00:00:00Z`);
const shiftDate = (dateStr, days) => new Date(toUTC(dateStr) + days * DAY).toISOString().slice(0, 10);
const diffDays = (from, to) => Math.round((toUTC(to) - toUTC(from)) / DAY);
const dayOfWeek = (dateStr) => new Date(`${dateStr}T00:00:00Z`).getUTCDay();
const startOfWeek = (dateStr) => shiftDate(dateStr, -((dayOfWeek(dateStr) + 6) % 7)); // Monday
const endOfWeek = (dateStr) => shiftDate(startOfWeek(dateStr), 6);
const startOfMonth = (dateStr) => `${dateStr.slice(0, 7)}-01`;
const endOfMonth = (dateStr) => {
  const [y, m] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
const startOfYear = (dateStr) => `${dateStr.slice(0, 4)}-01-01`;
const endOfYear = (dateStr) => `${dateStr.slice(0, 4)}-12-31`;
const isValidDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(toUTC(value)) && new Date(toUTC(value)).toISOString().slice(0, 10) === value;

const formatDateLabel = (dateStr) => {
  if (!isValidDate(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  return `${d} ${MONTHS_SHORT[m - 1]} ${y}`;
};
const monthKey = (dateStr) => dateStr.slice(0, 7);
const monthLabel = (key) => {
  const [y, m] = key.split('-').map(Number);
  return `${MONTHS_SHORT[m - 1]} ${y}`;
};

/* --------------------------------- presets --------------------------------- */

/**
 * Date presets are computed in the organization's configured timezone (UTC offset in minutes).
 * `from` and `to` are inclusive clinic-local YYYY-MM-DD date strings.
 */
function presetRange(preset, { offsetMinutes = 330, now = new Date() } = {}) {
  const today = localDate(now, offsetMinutes);
  const month = startOfMonth(today);
  const build = (from, to, label) => ({ preset, from, to, label });
  switch (preset) {
    case 'today': return build(today, today, 'Today');
    case 'yesterday': return build(shiftDate(today, -1), shiftDate(today, -1), 'Yesterday');
    case 'tomorrow': return build(shiftDate(today, 1), shiftDate(today, 1), 'Tomorrow');
    case 'this_week': return build(startOfWeek(today), endOfWeek(today), 'This week');
    case 'last_week': return build(shiftDate(startOfWeek(today), -7), shiftDate(startOfWeek(today), -1), 'Last week');
    case 'this_month': return build(month, endOfMonth(today), 'This month');
    case 'last_month': {
      const prev = shiftDate(month, -1);
      return build(startOfMonth(prev), endOfMonth(prev), 'Last month');
    }
    case 'this_year': return build(startOfYear(today), endOfYear(today), 'This year');
    case 'last_year': {
      const year = Number(today.slice(0, 4)) - 1;
      return build(`${year}-01-01`, `${year}-12-31`, 'Last year');
    }
    case 'last_7_days': return build(shiftDate(today, -6), today, 'Last 7 days');
    case 'last_30_days': return build(shiftDate(today, -29), today, 'Last 30 days');
    case 'last_6_months': {
      const first = shiftDate(startOfMonth(today), 0);
      const start = `${shiftMonth(first, -5).slice(0, 7)}-01`;
      return build(start, endOfMonth(today), 'Last 6 months');
    }
    case 'last_12_months': {
      const start = `${shiftMonth(startOfMonth(today), -11).slice(0, 7)}-01`;
      return build(start, endOfMonth(today), 'Last 12 months');
    }
    case 'all_time': return build('2000-01-01', today, 'All time');
    default: return null;
  }
}

function shiftMonth(dateStr, months) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + months, d)).toISOString().slice(0, 10);
}

/** Same-length period immediately before [from, to]. */
function previousRange(from, to) {
  const span = diffDays(from, to) + 1;
  const prevTo = shiftDate(from, -1);
  return { from: shiftDate(prevTo, -(span - 1)), to: prevTo };
}

/** Month buckets joined to a range: [{ key, label, from, to }]. */
function monthsBack(today, count = 6) {
  const list = [];
  const current = startOfMonth(today);
  for (let i = count - 1; i >= 0; i -= 1) {
    const from = shiftMonth(current, -i);
    const key = from.slice(0, 7);
    list.push({
      key, label: monthLabel(key), from, to: endOfMonth(from),
    });
  }
  return list;
}

/** Month buckets overlapping [from, to], capped to the most recent `max` months. */
function monthsInRange(from, to, max = 12) {
  const list = [];
  let cursor = startOfMonth(from);
  const last = startOfMonth(to);
  let guard = 0;
  while (cursor <= last && guard < 120) {
    const key = cursor.slice(0, 7);
    list.push({
      key,
      label: monthLabel(key),
      from: cursor < from ? from : cursor,
      to: endOfMonth(cursor) > to ? to : endOfMonth(cursor),
    });
    cursor = shiftMonth(cursor, 1);
    guard += 1;
  }
  return list.slice(-max);
}

/* --------------------------- natural language dates ------------------------ */

const RANGE_MAX_DAYS = 1100;

function finish(range, label) {
  return { ...range, label: label || range.label || `${formatDateLabel(range.from)} – ${formatDateLabel(range.to)}` };
}

/**
 * Extracts a date range from free text (English + Hindi/Hinglish).
 * Returns null when the text mentions no date expression.
 */
function parseDateExpression(text, { offsetMinutes = 330, now = new Date() } = {}) {
  const raw = String(text || '').toLowerCase();
  if (!raw.trim()) return null;
  const today = localDate(now, offsetMinutes);
  const preset = (name) => presetRange(name, { offsetMinutes, now });

  // Explicit ISO range first: "from 2026-01-01 to 2026-03-31", "between ... and ..."
  const isoRange = raw.match(/(\d{4}-\d{2}-\d{2})\s*(?:to|till|until|through|-|–|and|se)\s*(\d{4}-\d{2}-\d{2})/);
  if (isoRange && isValidDate(isoRange[1]) && isValidDate(isoRange[2])) {
    return finishRange(isoRange[1], isoRange[2]);
  }
  // Numeric dd/mm/yyyy range
  const numRange = raw.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})\s*(?:to|till|until|through|-|–|and|se)\s*(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (numRange) {
    const from = `${numRange[3]}-${String(numRange[2]).padStart(2, '0')}-${String(numRange[1]).padStart(2, '0')}`;
    const to = `${numRange[6]}-${String(numRange[5]).padStart(2, '0')}-${String(numRange[4]).padStart(2, '0')}`;
    if (isValidDate(from) && isValidDate(to)) return finishRange(from, to);
  }

  // "last N days / weeks / months"
  const lastN = raw.match(/\b(?:last|past|previous|pichh?le|pichle|aathe)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(days?|weeks?|months?|din|hafte|hafto?n?|mahine|mahino?n?)\b/);
  if (lastN) {
    const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
    const n = Math.min(60, Math.max(1, Number(lastN[1]) || words[lastN[1]] || 1));
    const unit = lastN[2];
    if (/^day|din/.test(unit)) return { ...preset('last_7_days'), from: shiftDate(today, -(n - 1)), to: today, preset: `last_${n}_days`, label: `Last ${n} days` };
    if (/^week|hafte|haft/.test(unit)) {
      const from = shiftDate(startOfWeek(today), -(n - 1) * 7);
      return { ...preset('last_7_days'), from, to: today, preset: `last_${n}_weeks`, label: `Last ${n} week${n === 1 ? '' : 's'}` };
    }
    const from = `${shiftMonth(startOfMonth(today), -(n - 1)).slice(0, 7)}-01`;
    return { ...preset('last_6_months'), from, to: endOfMonth(today), preset: `last_${n}_months`, label: `Last ${n} month${n === 1 ? '' : 's'}` };
  }
  if (/\b(last|past|previous)\s+(six|half[\s-]?year)\b/.test(raw) || /\b6\s*months?\b/.test(raw) || /\bsix\s+months?\b/.test(raw) || /(pichh?le\s+chh?e?\s+mahine|chhe mahine)/.test(raw)) {
    return preset('last_6_months');
  }
  if (/\b(last|past|previous)\s+(twelve|12)\s*months?\b/.test(raw)) return preset('last_12_months');
  if (/\b(last|past)\s+(seven|7)\s*days?\b/.test(raw) || /\b(past|last)\s+week\b/.test(raw) || /\b(beete|pichh?le)\s+hafte\b/.test(raw)) return preset('last_7_days');
  if (/\b(last|past)\s+(thirty|30)\s*days?\b/.test(raw)) return preset('last_30_days');

  // Relative day presets (analytics wording; "kal" defaults to yesterday in analytics).
  if (/\b(tomorrow|aane\s+wala\s+kal|agle\s+din)\b/.test(raw)) return preset('tomorrow');
  if (/\b(yesterday|beeta\s+kal|beete\s+kal|guzra\s+kal|guzre\s+kal)\b/.test(raw) || /\bkal\b/.test(raw)) return preset('yesterday');
  if (/\b(today|aaj|aaj\s+ka|aaj\s+ki)\b/.test(raw)) return preset('today');

  // Devanagari relative periods ("इस महीने", "पिछले हफ्ते" ...).
  if (/(इस|चालू)\s*(महीने?|माह|मास)/.test(raw)) return preset('this_month');
  if (/(पिछल[ेी]|गत|बीते)\s*(महीने?|माह|मास)/.test(raw)) return preset('last_month');
  if (/(इस|चालू)\s*(सप्ताह|हफ्त[ेा]|हफ़्त[ेा])/.test(raw)) return preset('this_week');
  if (/(पिछल[ेी]|गत|बीते)\s*(सप्ताह|हफ्त[ेा]|हफ़्त[ेा])/.test(raw)) return preset('last_week');
  if (/(इस|चालू)\s*(साल|वर्ष)/.test(raw)) return preset('this_year');
  if (/(पिछल[ेी]|गत|बीते)\s*(साल|वर्ष)/.test(raw)) return preset('last_year');

  // Named weeks / months / years (check "last" before "this").
  if (/\b(last|previous|pichh?le|pichle)\s+(week|hafte|hafta)\b/.test(raw)) return preset('last_week');
  if (/\b(this|current|is|chalu)\s+(week|hafte|hafta)\b/.test(raw)) return preset('this_week');
  if (/\b(last|previous|pichh?le|pichle)\s+(month|mahine|mahina)\b/.test(raw)) return preset('last_month');
  if (/\b(this|current|is|chalu)\s+(month|mahine|mahina)\b/.test(raw)) return preset('this_month');
  if (/\b(last|previous|pichh?le|pichle)\s+(year|saal|varsh)\b/.test(raw)) return preset('last_year');
  if (/\b(this|current|is|chalu)\s+(year|saal|varsh)\b/.test(raw)) return preset('this_year');
  if (/\b(all[\s-]?time|since\s+beginning|ab\s+tak|poora\s+data)\b/.test(raw)) return preset('all_time');

  // Month name with optional year: "in December", "December 2025", "Dec 2025"
  const monthName = raw.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b(?:\s*,?\s*(\d{4}))?/);
  if (monthName) {
    const m = MONTH_INDEX[monthName[1]];
    let y = monthName[2] ? Number(monthName[2]) : Number(today.slice(0, 4));
    if (!monthName[2]) {
      const currentMonth = Number(today.slice(5, 7));
      if (m > currentMonth) y -= 1;
    }
    if (y >= 2000 && y <= 2100) {
      const first = `${y}-${String(m).padStart(2, '0')}-01`;
      return { preset: 'month', from: first, to: endOfMonth(first), label: `${MONTHS[m - 1]} ${y}` };
    }
  }
  // Year alone: "in 2025"
  const yearOnly = raw.match(/\b(?:in|of|for|saal)\s+(20\d{2})\b/);
  if (yearOnly) {
    const y = Number(yearOnly[1]);
    return { preset: 'year', from: `${y}-01-01`, to: `${y}-12-31`, label: String(y) };
  }
  // Single explicit ISO date
  const isoDate = raw.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoDate && isValidDate(isoDate[1])) {
    return { preset: 'day', from: isoDate[1], to: isoDate[1], label: formatDateLabel(isoDate[1]) };
  }
  // "26 Dec 2026" / "Dec 26, 2026" / "26/12/2026"
  const dmy = raw.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b\.?(?:\s+(\d{4}))?/);
  const mdy = raw.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?/);
  const numeric = raw.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/);
  let singleDate = null;
  if (dmy) {
    const y = dmy[3] ? Number(dmy[3]) : Number(today.slice(0, 4));
    singleDate = `${y}-${String(MONTH_INDEX[dmy[2]]).padStart(2, '0')}-${String(dmy[1]).padStart(2, '0')}`;
  } else if (mdy) {
    const y = mdy[3] ? Number(mdy[3]) : Number(today.slice(0, 4));
    singleDate = `${y}-${String(MONTH_INDEX[mdy[1]]).padStart(2, '0')}-${String(mdy[2]).padStart(2, '0')}`;
  } else if (numeric) {
    singleDate = `${numeric[3]}-${String(numeric[2]).padStart(2, '0')}-${String(numeric[1]).padStart(2, '0')}`;
  }
  if (singleDate && isValidDate(singleDate)) {
    return { preset: 'day', from: singleDate, to: singleDate, label: formatDateLabel(singleDate) };
  }
  return null;
}

function finishRange(from, to) {
  if (!isValidDate(from) || !isValidDate(to)) throw ApiError.badRequest('Enter valid dates in YYYY-MM-DD format');
  if (from > to) throw ApiError.badRequest('The start date must be on or before the end date');
  if (diffDays(from, to) + 1 > RANGE_MAX_DAYS) throw ApiError.badRequest('Please choose a date range of up to 3 years');
  return {
    preset: 'custom', from, to, label: `${formatDateLabel(from)} – ${formatDateLabel(to)}`,
  };
}

/** Validates the optional date selector sent by the client. */
function rangeFromRequest(range, { offsetMinutes = 330, now = new Date() } = {}) {
  if (!range) return null;
  if (range.preset) {
    const preset = String(range.preset).toLowerCase();
    if (preset === 'custom') {
      if (!range.from || !range.to) throw ApiError.badRequest('Choose both a start and an end date');
      return finishRange(range.from, range.to);
    }
    const built = presetRange(preset, { offsetMinutes, now });
    if (!built) throw ApiError.badRequest('Unknown date range');
    return built;
  }
  if (range.from || range.to) {
    const today = localDate(now, offsetMinutes);
    const from = range.from || range.to || today;
    const to = range.to || range.from || today;
    return finishRange(from, to);
  }
  return null;
}

/**
 * Parses a single calendar date for appointment booking.
 * "kal" means tomorrow here (booking context), unlike analytics where it means yesterday.
 */
function parseBookingDate(text, { offsetMinutes = 330, now = new Date() } = {}) {
  const raw = String(text || '').toLowerCase();
  if (!raw.trim()) return null;
  const today = localDate(now, offsetMinutes);
  const make = (date, label) => (isValidDate(date) ? { date, label: label || formatDateLabel(date), explicit: true } : null);
  const todayDow = dayOfWeek(today);

  const iso = raw.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso && isValidDate(iso[1])) return make(iso[1]);

  const numeric = raw.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/);
  if (numeric) {
    const date = `${numeric[3]}-${String(numeric[2]).padStart(2, '0')}-${String(numeric[1]).padStart(2, '0')}`;
    if (isValidDate(date)) return make(date);
  }

  // Devanagari relative days ("कल" after today, "परसों" the day after) and weekdays.
  if (/परसों/.test(raw)) return make(shiftDate(today, 2), 'Day after tomorrow');
  if (/कल/.test(raw) && !/(बीता|बीते|गुज़रा|गुजरा|पिछला)\s*कल/.test(raw)) return make(shiftDate(today, 1), 'Tomorrow');
  if (/आज/.test(raw)) return make(today, 'Today');
  const hindiWeekday = raw.match(/(रविवार|सोमवार|मंगलवार|बुधवार|गुरुवार|शुक्रवार|शनिवार)/);
  if (hindiWeekday) {
    const map = {
      रविवार: 0, सोमवार: 1, मंगलवार: 2, बुधवार: 3, गुरुवार: 4, शुक्रवार: 5, शनिवार: 6,
    };
    const diff = (map[hindiWeekday[1]] - todayDow + 7) % 7;
    return make(shiftDate(today, diff), undefined);
  }

  if (/\b(day\s+after\s+tomorrow|parso|parson|parson\s+ko)\b/.test(raw)) return make(shiftDate(today, 2), 'Day after tomorrow');
  if (/\b(tomorrow|tomorow|aane\s+wala\s+kal|agle\s+din|kal)\b/.test(raw)) return make(shiftDate(today, 1), 'Tomorrow');
  if (/\b(today|aaj|aaj\s+hi)\b/.test(raw)) return make(today, 'Today');

  const inDays = raw.match(/\b(?:in|after)\s+(\d{1,2})\s+days?\b/);
  if (inDays) return make(shiftDate(today, Math.min(90, Number(inDays[1]))));

  // "26 Dec", "26th December 2026", "Dec 26"
  const dmy = raw.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b\.?(?:\s+(\d{4}))?/);
  const mdy = raw.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?/);
  if (dmy || mdy) {
    const day = Number(dmy ? dmy[1] : mdy[2]);
    const month = MONTH_INDEX[dmy ? dmy[2] : mdy[1]];
    const yearGiven = (dmy ? dmy[3] : mdy[3]) ? Number(dmy ? dmy[3] : mdy[3]) : null;
    let year = yearGiven || Number(today.slice(0, 4));
    let date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (!isValidDate(date)) return null;
    if (!yearGiven && date < today) {
      year += 1;
      date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return make(date);
  }

  // Weekdays: "Monday", "next Monday", "this Friday"
  const weekday = raw.match(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues?|wed|thur?s?|fri|sat)\b/);
  if (weekday) {
    const target = WEEKDAY_INDEX[weekday[1]];
    const diff = (target - todayDow + 7) % 7;
    const isNext = /\bnext\b/.test(raw);
    const offset = diff === 0 && (isNext || !/\b(today|this)\b/.test(raw)) ? 7 : diff;
    if (offset <= 90) return make(shiftDate(today, offset));
  }
  return null;
}

/** Converts an inclusive clinic-local date range into [startUTC, endUTC) instants. */
function rangeBounds(range, offsetMinutes = 330) {
  return {
    start: zonedToUtc(range.from, 0, offsetMinutes),
    end: zonedToUtc(shiftDate(range.to, 1), 0, offsetMinutes),
    timezone: offsetString(offsetMinutes),
  };
}

module.exports = {
  DAY,
  MONTHS,
  MONTHS_SHORT,
  shiftDate,
  diffDays,
  dayOfWeek,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  startOfYear,
  endOfYear,
  isValidDate,
  formatDateLabel,
  monthKey,
  monthLabel,
  shiftMonth,
  presetRange,
  previousRange,
  monthsBack,
  monthsInRange,
  parseDateExpression,
  rangeFromRequest,
  parseBookingDate,
  rangeBounds,
  finishRange,
  _internal: { isValidDate },
};
