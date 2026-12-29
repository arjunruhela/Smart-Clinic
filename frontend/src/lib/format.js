// All clinic dates and times are shown in the clinic timezone (Asia/Kolkata, UTC+05:30).
export const TZ = 'Asia/Kolkata';
export const OFFSET_MINUTES = 330;
export const MINUTE = 60000;
export const DAY = 86400000;

export const pad2 = (value) => String(value).padStart(2, '0');
const asDate = (value) => (value instanceof Date ? value : new Date(value));
const dateOnlyUTC = (dateStr) => new Date(`${dateStr}T00:00:00Z`);

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function istParts(value = new Date()) {
  const shifted = new Date(asDate(value).getTime() + OFFSET_MINUTES * MINUTE);
  return {
    y: shifted.getUTCFullYear(),
    m: shifted.getUTCMonth() + 1,
    d: shifted.getUTCDate(),
    hh: shifted.getUTCHours(),
    mm: shifted.getUTCMinutes(),
    dow: shifted.getUTCDay(),
  };
}

export const todayStr = (value = new Date()) => {
  const p = istParts(value);
  return `${p.y}-${pad2(p.m)}-${pad2(p.d)}`;
};

export const nowMinutes = (value = new Date()) => {
  const p = istParts(value);
  return p.hh * 60 + p.mm;
};

export const addDays = (dateStr, days) =>
  new Date(Date.parse(`${dateStr}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

export const dayOfWeek = (dateStr) => dateOnlyUTC(dateStr).getUTCDay();

export function dateParts(input) {
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
    const d = dateOnlyUTC(input);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), dow: d.getUTCDay() };
  }
  return istParts(input);
}

export const formatDate = (input, { weekday = true, year = false } = {}) => {
  const p = dateParts(input);
  return `${weekday ? `${WEEKDAYS[p.dow]}, ` : ''}${p.d} ${MONTHS[p.m - 1]}${year ? ` ${p.y}` : ''}`;
};

export const formatLongDate = (input) => {
  const p = dateParts(input);
  return `${WEEKDAYS_LONG[p.dow]}, ${p.d} ${MONTHS_LONG[p.m - 1]}${input instanceof Date || !String(input).match(/^\d{4}-\d{2}-\d{2}$/) ? ` ${p.y}` : ''}`;
};

export const formatTime = (input) => {
  const p = istParts(input);
  const hour = p.hh % 12 || 12;
  return `${hour}:${pad2(p.mm)} ${p.hh >= 12 ? 'PM' : 'AM'}`;
};

export const formatDateTime = (input) => `${formatDate(input)}, ${formatTime(input)}`;

export const dateStrOf = (input) => {
  const p = istParts(input);
  return `${p.y}-${pad2(p.m)}-${pad2(p.d)}`;
};

export function relativeDay(dateStr) {
  const diff = Math.round((dateOnlyUTC(dateStr) - dateOnlyUTC(todayStr())) / DAY);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  if (diff > 1 && diff < 7) return WEEKDAYS[dayOfWeek(dateStr)];
  return formatDate(dateStr);
}

export function timeAgo(input) {
  const diff = Date.now() - asDate(input).getTime();
  const future = diff < 0;
  const seconds = Math.abs(diff) / 1000;
  let text;
  if (seconds < 45) return future ? 'in a moment' : 'just now';
  if (seconds < 3600) text = `${Math.round(seconds / 60)} min`;
  else if (seconds < 86400) text = `${Math.round(seconds / 3600)} hr`;
  else if (seconds < 86400 * 7) text = `${Math.round(seconds / 86400)} d`;
  else return formatDate(asDate(input));
  return future ? `in ${text}` : `${text} ago`;
}

export function countdownLabel(iso) {
  const diff = asDate(iso).getTime() - Date.now();
  if (diff <= 0) return 'Starting soon';
  // Compare calendar dates in clinic time so "Tomorrow" is accurate.
  const dayDiff = Math.round((dateOnlyUTC(dateStrOf(iso)) - dateOnlyUTC(todayStr())) / DAY);
  if (dayDiff === 0) {
    const mins = Math.round(diff / 60000);
    if (mins < 60) return `In ${Math.max(1, mins)} min`;
    const hours = Math.floor(mins / 60);
    return `In ${hours}h ${mins % 60 ? `${mins % 60}m` : ''}`.trim();
  }
  if (dayDiff === 1) return 'Tomorrow';
  if (dayDiff > 1) return `In ${dayDiff} days`;
  return formatDate(iso);
}

export function ageFromDob(dob) {
  if (!dob) return null;
  const p = dateParts(dob);
  const now = istParts();
  let age = now.y - p.y;
  if (now.m < p.m || (now.m === p.m && now.d < p.d)) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

export function formatDuration(minutes) {
  if (minutes == null) return '—';
  const total = Math.round(Number(minutes));
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

export function initials(name = '') {
  const parts = String(name).replace(/^Dr\.?\s+/i, '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts[1]?.[0] || '')).toUpperCase();
}

export function avatarTone(name = '') {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) % 7;
  return hash;
}

export const statusMeta = {
  booked: { label: 'Booked', tone: 'blue' },
  checked_in: { label: 'Checked in', tone: 'amber' },
  in_progress: { label: 'In consultation', tone: 'violet' },
  completed: { label: 'Completed', tone: 'green' },
  cancelled: { label: 'Cancelled', tone: 'rose' },
  no_show: { label: 'No-show', tone: 'slate' },
};

export const waitlistMeta = {
  waiting: { label: 'Waiting', tone: 'blue' },
  notified: { label: 'Slot offered', tone: 'amber' },
  claiming: { label: 'Claiming', tone: 'violet' },
  fulfilled: { label: 'Booked', tone: 'green' },
  cancelled: { label: 'Left waitlist', tone: 'slate' },
  expired: { label: 'Expired', tone: 'slate' },
};

export const ROLE_LABEL = {
  patient: 'Patient',
  doctor: 'Doctor',
  receptionist: 'Receptionist',
  org_admin: 'Organization admin',
  admin: 'Platform administrator',
};

export const ROLE_TONE = {
  patient: 'teal',
  doctor: 'violet',
  receptionist: 'amber',
  org_admin: 'sky',
  admin: 'blue',
};

/* ------------------------------ Multi-org helpers ------------------------------ */

export const formatINR = (value, { decimals = false } = {}) => {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return '—';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: decimals ? 2 : 0,
    maximumFractionDigits: decimals ? 2 : 0,
  }).format(amount);
};

export const formatDistance = (km) => {
  if (km == null || Number.isNaN(Number(km))) return '';
  const value = Number(km);
  if (value < 1) return `${Math.round(value * 1000)} m`;
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} km`;
};

export const ORG_TYPE_LABEL = {
  hospital: 'Hospital',
  clinic: 'Clinic',
  diagnostic_center: 'Diagnostic centre',
  specialty_center: 'Specialty centre',
};

export const ORG_TYPE_OPTIONS = Object.entries(ORG_TYPE_LABEL).map(([value, label]) => ({ value, label }));

export const orgStatusMeta = {
  pending: { label: 'Pending approval', tone: 'amber' },
  approved: { label: 'Approved', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'rose' },
};

export const invoiceStatusMeta = {
  pending: { label: 'Pending', tone: 'amber' },
  partially_paid: { label: 'Partially paid', tone: 'blue' },
  paid: { label: 'Paid', tone: 'green' },
  failed: { label: 'Failed', tone: 'rose' },
  refunded: { label: 'Refunded', tone: 'violet' },
};

export const paymentStatusMeta = {
  pending: { label: 'Pending', tone: 'amber' },
  success: { label: 'Success', tone: 'green' },
  failed: { label: 'Failed', tone: 'rose' },
  refunded: { label: 'Refunded', tone: 'violet' },
};

export const PAYMENT_METHOD_LABEL = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  netbanking: 'Net banking',
  wallet: 'Wallet',
  razorpay: 'Razorpay',
  other: 'Other',
};

export const MANUAL_METHODS = ['cash', 'card', 'upi', 'netbanking', 'wallet', 'other'];

export const ITEM_KIND_LABEL = {
  consultation: 'Consultation',
  service: 'Service',
  medicine: 'Medicine',
  diagnostic: 'Diagnostic',
  other: 'Other',
};

export const ITEM_KIND_OPTIONS = Object.entries(ITEM_KIND_LABEL).map(([value, label]) => ({ value, label }));

export const formatGender = (value) => {
  if (!value) return '';
  return value === 'undisclosed' ? 'Not disclosed' : value[0].toUpperCase() + value.slice(1);
};

export function formatBytes(chars) {
  if (!chars) return '';
  return chars > 1024 * 1024 ? `${(chars / (1024 * 1024)).toFixed(1)} MB` : `${Math.round(chars / 1024)} KB`;
}

export const slotDurationOptions = [10, 15, 20, 30, 45, 60];

export const SPECIALIZATION_TONES = ['teal', 'violet', 'blue', 'amber', 'rose'];
