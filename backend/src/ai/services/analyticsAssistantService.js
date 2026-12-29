const { audit } = require('../../services/auditService');
const ApiError = require('../../utils/apiError');
const { detectLanguage } = require('../config/lexicon');
const { isLlmConfigured } = require('../config/aiConfig');
const provider = require('./providerService');
const { hasActiveConsent } = require('../../services/privacyService');
const convo = require('./conversationService');
const { formatDateLabel } = require('./dateRangeService');
const { planAnalyticsQuery, OPERATIONS } = require('./analyticsQueryService');
const tools = require('../tools/analyticsTools');
const healthcareTools = require('../tools/healthcareTools');

const { DEFINITIONS } = tools;
const round1 = (value) => Math.round((Number(value) || 0) * 10) / 10;

const STATUS_LABELS = {
  booked: 'Booked', checked_in: 'Checked in', in_progress: 'In progress',
  completed: 'Completed', cancelled: 'Cancelled', no_show: 'No show',
};
const statusLabel = (status) => STATUS_LABELS[status] || String(status || '').replace(/_/g, ' ');

const fmtNum = (value) => Number(value || 0).toLocaleString('en-IN');
const fmtInr = (value) => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const fmtPct = (value) => (value == null ? '—' : `${value}%`);
const fmtValue = (value, format) => {
  if (format === 'currency') return fmtInr(value);
  if (format === 'percent') return fmtPct(value);
  if (format === 'text') return value == null ? '—' : String(value);
  return fmtNum(value);
};

function metric(key, label, value, format = 'number', extra = {}) {
  return {
    key, label, value: value ?? (format === 'percent' ? null : 0), format, ...extra,
  };
}

function deltaOf(current, previous) {
  if (!previous) return null;
  return round1(((current - previous) / previous) * 100);
}

function timezoneLabel(offsetMinutes) {
  const sign = offsetMinutes < 0 ? '-' : '+';
  const abs = Math.abs(offsetMinutes);
  return `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

function rangeOut(range, offsetMinutes) {
  return {
    from: range.from, to: range.to, label: range.label, preset: range.preset || 'custom',
    timezone: timezoneLabel(offsetMinutes),
  };
}

function scopePhrase(plan) {
  if (plan.scope.singleOrg) return plan.scope.singleOrg.name;
  const count = plan.scope.clinics.length;
  if (count === 0) return 'all organizations (none approved yet)';
  if (count === 1) return plan.scope.clinics[0].name;
  return `all ${count} organizations`;
}

const rangePhrase = (range) => (range.from === range.to
  ? formatDateLabel(range.from)
  : `${formatDateLabel(range.from)} to ${formatDateLabel(range.to)}`);

function defsFor(keys) {
  return keys.filter((key) => DEFINITIONS[key]).map((key) => ({
    key, text: DEFINITIONS[key],
  }));
}

function table(columns, rows, caption) {
  return {
    columns, rows: rows.slice(0, 25), caption,
    ...(rows.length > 25 && { truncated: rows.length - 25 }),
  };
}

const SUGGESTION_SETS = {
  appointments: [
    'Compare appointments with the previous period',
    'Monthly appointment trend for the last 6 months',
    'Which day had the highest appointments?',
    'Which month had the highest appointments?',
  ],
  doctors: [
    'Which doctor completed the most appointments?',
    'Which doctor has the most cancelled appointments?',
    'How many active doctors do we have?',
    'Appointments by specialization',
  ],
  patients: [
    'How many unique patients visited?',
    'New patient registrations',
    'Which day is busiest for patients?',
    'Patients by department',
  ],
  revenue: [
    'How much revenue did we collect?',
    'Compare revenue with the previous period',
    'UPI collections and pending payments',
    'Revenue by doctor',
  ],
  branch: [
    'Compare all organizations',
    'Which branch has the most appointments?',
    'Which organization has the highest revenue?',
    'Which specialization is in highest demand?',
  ],
  overview: [
    'Appointments summary this month',
    'Revenue summary last 6 months',
    'Patients summary this month',
    'Compare all organizations',
  ],
};
const ALL_SUGGESTIONS = [
  'Appointments summary this month',
  'Compare appointments with the previous period',
  'Monthly revenue trend for the last 6 months',
  'Which doctor completed the most appointments?',
  'How many unique patients visited this month?',
  'Compare all organizations',
];

/* ============================ operation handlers =========================== */

async function appointmentsSummary(ctx) {
  const {
    plan, clinicIds, range,
  } = ctx;
  const [stats, pending] = await Promise.all([
    tools.getAppointmentStatistics({ clinicIds, from: range.from, to: range.to }),
    tools.getPendingAppointments({ clinicIds }),
  ]);
  const by = stats.byStatus;
  const statuses = ['completed', 'booked', 'checked_in', 'in_progress', 'cancelled', 'no_show'];
  const rows = statuses.map((status) => ({
    status: statusLabel(status),
    count: by[status],
    share: stats.total ? round1((by[status] / stats.total) * 100) : 0,
  }));
  const pendingToBeSeen = by.booked + by.checked_in + by.in_progress;
  const reply = `Between ${rangePhrase(range)} (${range.label}) for ${scopePhrase(plan)}, there were ${fmtNum(stats.total)} appointments in total: ${fmtNum(by.completed)} completed, ${fmtNum(by.cancelled)} cancelled, ${fmtNum(by.booked)} currently booked, ${fmtNum(by.checked_in)} checked in, ${fmtNum(by.in_progress)} in progress and ${fmtNum(by.no_show)} marked no-show. The completion rate was ${fmtPct(stats.completionRate)} and the cancellation rate was ${fmtPct(stats.cancellationRate)}. ${fmtNum(pending.total)} upcoming active appointments are still pending to be seen (booked, checked in or in progress with a future end time).`;
  return {
    intent: OPERATIONS.APPOINTMENTS_SUMMARY,
    reply,
    metrics: [
      metric('total', 'All appointments', stats.total),
      metric('completed', 'Completed', by.completed),
      metric('cancelled', 'Cancelled', by.cancelled),
      metric('booked', 'Currently booked', by.booked),
      metric('pending', 'Upcoming pending', pending.total),
      metric('completionRate', 'Completion rate', stats.completionRate, 'percent'),
      metric('cancellationRate', 'Cancellation rate', stats.cancellationRate, 'percent'),
    ],
    table: table(
      [
        { key: 'status', label: 'Status', format: 'text' },
        { key: 'count', label: 'Appointments', format: 'number' },
        { key: 'share', label: 'Share of all', format: 'percent' },
      ],
      rows,
      `Appointment status breakdown · ${rangePhrase(range)} · ${scopePhrase(plan)}`,
    ),
    chart: {
      type: 'bar',
      title: `Appointments by status (${range.label})`,
      labels: statuses.map(statusLabel),
      series: [{ name: 'Appointments', data: statuses.map((status) => by[status]) }],
    },
    definitions: defsFor(['completed', 'cancelled', 'completionRate', 'cancellationRate', 'pendingPayments', 'appointmentsByClinicDate'])
      .filter((item) => item.key !== 'pendingPayments'),
    notes: pendingToBeSeen !== undefined ? ['Scheduled appointments in this period that are still booked and not yet completed are counted under "Booked", not as completed.'] : [],
    suggestions: SUGGESTION_SETS.appointments,
  };
}

async function appointmentsDay(ctx, operation) {
  const { plan, clinicIds, range } = ctx;
  const isToday = operation === OPERATIONS.APPOINTMENTS_TODAY;
  const date = range.from;
  const [day, created] = await Promise.all([
    tools.getDayAppointmentStats({ clinicIds, date }),
    tools.getAppointmentsCreatedOn({ clinicIds, date, offsetMinutes: ctx.offsetMinutes }),
  ]);
  const by = day.byStatus;
  const word = isToday ? 'Today' : 'Tomorrow';
  const statuses = ['booked', 'checked_in', 'in_progress', 'completed', 'cancelled', 'no_show'];
  const reply = `${word} (${formatDateLabel(date)}) for ${scopePhrase(plan)}, ${fmtNum(day.total)} appointments are scheduled: ${fmtNum(by.booked)} booked, ${fmtNum(by.checked_in)} checked in, ${fmtNum(by.in_progress)} in progress, ${fmtNum(by.completed)} completed, ${fmtNum(by.cancelled)} cancelled and ${fmtNum(by.no_show)} no-show. ${fmtNum(created.created)} appointments were created (booked) on ${formatDateLabel(date)}.`;
  return {
    intent: operation,
    reply,
    metrics: [
      metric('total', `${word}'s appointments`, day.total),
      metric('booked', 'Booked', by.booked),
      metric('completed', 'Completed', by.completed),
      metric('cancelled', 'Cancelled', by.cancelled),
      metric('noShow', 'No-show', by.no_show),
      metric('created', 'Created on this day', created.created),
    ],
    table: table(
      [
        { key: 'status', label: 'Status', format: 'text' },
        { key: 'count', label: 'Appointments', format: 'number' },
      ],
      statuses.map((status) => ({ status: statusLabel(status), count: by[status] })),
      `Appointments on ${formatDateLabel(date)} · ${scopePhrase(plan)}`,
    ),
    chart: {
      type: 'bar',
      title: `Appointments on ${formatDateLabel(date)} by status`,
      labels: statuses.map(statusLabel),
      series: [{ name: 'Appointments', data: statuses.map((status) => by[status]) }],
    },
    definitions: defsFor(['completed', 'cancelled', 'appointmentsByClinicDate']),
    notes: [],
    suggestions: SUGGESTION_SETS.appointments,
  };
}

async function appointmentsComparison(ctx) {
  const { plan, clinicIds, range, comparisonRange } = ctx;
  const [current, previous] = await Promise.all([
    tools.getAppointmentStatistics({ clinicIds, from: range.from, to: range.to }),
    tools.getAppointmentStatistics({ clinicIds, from: comparisonRange.from, to: comparisonRange.to }),
  ]);
  const curBy = current.byStatus;
  const prevBy = previous.byStatus;
  const metrics = [
    metric('total', 'All appointments', current.total, 'number', {
      deltaPct: deltaOf(current.total, previous.total), deltaLabel: 'vs previous period',
    }),
    metric('completed', 'Completed', curBy.completed, 'number', {
      deltaPct: deltaOf(curBy.completed, prevBy.completed), deltaLabel: 'vs previous period',
    }),
    metric('cancelled', 'Cancelled', curBy.cancelled, 'number', {
      deltaPct: deltaOf(curBy.cancelled, prevBy.cancelled), deltaLabel: 'vs previous period',
    }),
    metric('completionRate', 'Completion rate', current.completionRate, 'percent', {
      hint: `Previous period: ${fmtPct(previous.completionRate)}`,
    }),
    metric('cancellationRate', 'Cancellation rate', current.cancellationRate, 'percent', {
      hint: `Previous period: ${fmtPct(previous.cancellationRate)}`,
    }),
  ];
  const change = (cur, prev) => (prev ? `${cur >= prev ? '+' : ''}${round1(((cur - prev) / prev) * 100)}%` : '—');
  const rows = [
    {
      metric: 'All appointments', current: current.total, previous: previous.total, change: change(current.total, previous.total),
    },
    {
      metric: 'Completed', current: curBy.completed, previous: prevBy.completed, change: change(curBy.completed, prevBy.completed),
    },
    {
      metric: 'Cancelled', current: curBy.cancelled, previous: prevBy.cancelled, change: change(curBy.cancelled, prevBy.cancelled),
    },
    {
      metric: 'No-show', current: curBy.no_show, previous: prevBy.no_show, change: change(curBy.no_show, prevBy.no_show),
    },
    {
      metric: 'Completion rate', current: current.completionRate, previous: previous.completionRate, change: `${current.completionRate == null || previous.completionRate == null ? '—' : `${round1(current.completionRate - previous.completionRate)} pts`}`,
    },
    {
      metric: 'Cancellation rate', current: current.cancellationRate, previous: previous.cancellationRate, change: `${current.cancellationRate == null || previous.cancellationRate == null ? '—' : `${round1(current.cancellationRate - previous.cancellationRate)} pts`}`,
    },
  ];
  const describe = (label, cur, prev) => {
    const diff = cur - prev;
    if (prev === 0 && cur === 0) return `${label} stayed at 0 in both periods`;
    if (diff === 0) return `${label} was unchanged at ${fmtNum(cur)}`;
    return `${label} ${diff > 0 ? 'increased' : 'decreased'} from ${fmtNum(prev)} to ${fmtNum(cur)}${prev ? ` (${change(cur, prev)})` : ''}`;
  };
  const reply = `Comparing ${rangePhrase(range)} (${range.label}) with the previous period ${rangePhrase(comparisonRange)} for ${scopePhrase(plan)}: ${describe('all appointments', current.total, previous.total)}; ${describe('completed appointments', curBy.completed, prevBy.completed)}; ${describe('cancelled appointments', curBy.cancelled, prevBy.cancelled)}. Completion rate: ${fmtPct(current.completionRate)} now vs ${fmtPct(previous.completionRate)} in the previous period; cancellation rate: ${fmtPct(current.cancellationRate)} vs ${fmtPct(previous.cancellationRate)}.`;
  return {
    intent: OPERATIONS.APPOINTMENTS_COMPARISON,
    reply,
    metrics,
    table: table(
      [
        { key: 'metric', label: 'Metric', format: 'text' },
        { key: 'current', label: range.label, format: 'number' },
        { key: 'previous', label: `Previous (${rangePhrase(comparisonRange)})`, format: 'number' },
        { key: 'change', label: 'Change', format: 'text' },
      ],
      rows,
      `Appointments: ${rangePhrase(range)} vs ${rangePhrase(comparisonRange)}`,
    ),
    chart: {
      type: 'bar',
      title: 'Appointments vs previous period',
      labels: ['All appointments', 'Completed', 'Cancelled', 'No-show'],
      series: [
        { name: range.label, data: [current.total, curBy.completed, curBy.cancelled, curBy.no_show] },
        { name: 'Previous period', data: [previous.total, prevBy.completed, prevBy.cancelled, prevBy.no_show] },
      ],
    },
    definitions: defsFor(['completed', 'cancelled', 'completionRate', 'cancellationRate']),
    notes: ['The comparison period is the same number of days immediately before the selected period.'],
    suggestions: SUGGESTION_SETS.appointments,
  };
}

async function appointmentsTrend(ctx) {
  const { plan, clinicIds, range, offsetMinutes } = ctx;
  const { months } = await tools.getMonthlyTrends({
    clinicIds, from: range.from, to: range.to, offsetMinutes,
    allOrganizations: plan.scope.allOrganizations, maxMonths: 12,
  });
  const totals = months.reduce((acc, m) => ({
    total: acc.total + m.totalAppointments,
    completed: acc.completed + m.completed,
    cancelled: acc.cancelled + m.cancelled,
  }), { total: 0, completed: 0, cancelled: 0 });
  const rate = totals.total ? round1((totals.completed / totals.total) * 100) : null;
  const peak = [...months].sort((a, b) => b.totalAppointments - a.totalAppointments)[0] || null;
  const reply = `Monthly appointment trend for ${scopePhrase(plan)} over ${rangePhrase(range)} (${range.label}): ${fmtNum(totals.total)} appointments in total across ${months.length} month${months.length === 1 ? '' : 's'}, of which ${fmtNum(totals.completed)} were completed (${fmtPct(rate)}) and ${fmtNum(totals.cancelled)} were cancelled. ${peak ? `The highest month was ${peak.label} with ${fmtNum(peak.totalAppointments)} appointments.` : ''} ${months.length ? `Monthly totals: ${months.map((m) => `${m.label}: ${m.totalAppointments}`).join(', ')}.` : ''}`;
  return {
    intent: OPERATIONS.APPOINTMENTS_TREND,
    reply,
    metrics: [
      metric('total', 'Total appointments', totals.total),
      metric('completed', 'Completed', totals.completed),
      metric('completionRate', 'Completion rate', rate, 'percent'),
      metric('peakMonth', 'Busiest month total', peak?.totalAppointments || 0, 'number', { hint: peak ? peak.label : undefined }),
      metric('avgPerMonth', 'Average per month', months.length ? round1(totals.total / months.length) : 0),
    ],
    table: table(
      [
        { key: 'month', label: 'Month', format: 'text' },
        { key: 'totalAppointments', label: 'Appointments', format: 'number' },
        { key: 'completed', label: 'Completed', format: 'number' },
        { key: 'cancelled', label: 'Cancelled', format: 'number' },
        { key: 'completionRate', label: 'Completion rate', format: 'percent' },
      ],
      months.map((m) => ({
        month: m.label, totalAppointments: m.totalAppointments, completed: m.completed, cancelled: m.cancelled, completionRate: m.completionRate,
      })),
      `Monthly appointments · ${rangePhrase(range)}`,
    ),
    chart: {
      type: 'line',
      title: 'Monthly appointments',
      labels: months.map((m) => m.label),
      series: [
        { name: 'Appointments', data: months.map((m) => m.totalAppointments) },
        { name: 'Completed', data: months.map((m) => m.completed) },
        { name: 'Cancelled', data: months.map((m) => m.cancelled) },
      ],
    },
    definitions: defsFor(['completed', 'cancelled', 'completionRate', 'appointmentsByClinicDate']),
    notes: ['Monthly buckets use each appointment\'s clinic-local date.'],
    suggestions: SUGGESTION_SETS.appointments,
  };
}

async function appointmentsPeakDay(ctx) {
  const { plan, clinicIds, range } = ctx;
  const rows = await tools.getDailyDemand({ clinicIds, from: range.from, to: range.to });
  const byWeekday = new Map();
  for (const row of rows) {
    const entry = byWeekday.get(row.weekday) || {
      weekday: row.weekday, total: 0, completed: 0, days: 0,
    };
    entry.total += row.total;
    entry.completed += row.completed;
    entry.days += 1;
    byWeekday.set(row.weekday, entry);
  }
  const weekdayRows = [...byWeekday.values()].sort((a, b) => b.total - a.total || a.weekday.localeCompare(b.weekday));
  const peak = rows[0] || null;
  const busiestWeekday = weekdayRows[0] || null;
  const reply = peak
    ? `For ${scopePhrase(plan)} between ${rangePhrase(range)} (${range.label}), the single busiest day was ${formatDateLabel(peak.date)} (${peak.weekday}) with ${fmtNum(peak.total)} appointments (${fmtNum(peak.completed)} completed, ${fmtNum(peak.cancelled)} cancelled, ${fmtNum(peak.uniquePatients)} unique patients). ${busiestWeekday ? `Across the period, ${busiestWeekday.weekday} had the highest total with ${fmtNum(busiestWeekday.total)} appointments over ${busiestWeekday.days} day${busiestWeekday.days === 1 ? '' : 's'}.` : ''}`
    : `No appointments were recorded for ${scopePhrase(plan)} between ${rangePhrase(range)} (${range.label}), so there is no peak day.`;
  return {
    intent: OPERATIONS.APPOINTMENTS_PEAK_DAY,
    reply,
    metrics: [
      metric('peakDayTotal', 'Busiest day appointments', peak?.total || 0, 'number', { hint: peak ? `${formatDateLabel(peak.date)} (${peak.weekday})` : undefined }),
      metric('peakDayCompleted', 'Completed on busiest day', peak?.completed || 0),
      metric('busiestWeekdayTotal', 'Busiest weekday total', busiestWeekday?.total || 0, 'number', { hint: busiestWeekday?.weekday }),
      metric('daysWithAppointments', 'Days with appointments', rows.length),
    ],
    table: table(
      [
        { key: 'date', label: 'Date', format: 'text' },
        { key: 'weekday', label: 'Day', format: 'text' },
        { key: 'total', label: 'Appointments', format: 'number' },
        { key: 'completed', label: 'Completed', format: 'number' },
        { key: 'cancelled', label: 'Cancelled', format: 'number' },
        { key: 'uniquePatients', label: 'Unique patients', format: 'number' },
      ],
      rows.slice(0, 10).map((row) => ({ ...row, date: formatDateLabel(row.date) })),
      `Busiest days (top 10) · ${rangePhrase(range)}`,
    ),
    chart: {
      type: 'bar',
      title: 'Appointments by day (top 8)',
      labels: rows.slice(0, 8).map((row) => `${row.weekday} ${row.date.slice(8)}-${row.date.slice(5, 7)}`),
      series: [
        { name: 'Appointments', data: rows.slice(0, 8).map((row) => row.total) },
        { name: 'Completed', data: rows.slice(0, 8).map((row) => row.completed) },
      ],
    },
    definitions: defsFor(['completed', 'cancelled', 'appointmentsByClinicDate']),
    notes: ['Ranked by total appointments per clinic-local date.', ...(weekdayRows.length ? [`Weekday totals: ${weekdayRows.map((row) => `${row.weekday} ${row.total}`).join(', ')}.`] : [])],
    suggestions: SUGGESTION_SETS.appointments,
  };
}

async function appointmentsPeakMonth(ctx) {
  const { plan, clinicIds, range } = ctx;
  const months = await tools.getAppointmentTotalsByMonth({ clinicIds, from: range.from, to: range.to });
  const sorted = [...months].sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));
  const peak = sorted[0] || null;
  const peakCompleted = [...months].sort((a, b) => b.completed - a.completed)[0] || null;
  const reply = peak
    ? `For ${scopePhrase(plan)} between ${range.from.slice(0, 7)} and ${range.to.slice(0, 7)} (${range.label}), the month with the highest number of appointments was ${peak.label} with ${fmtNum(peak.total)} appointments (${fmtNum(peak.completed)} completed, ${fmtNum(peak.cancelled)} cancelled). ${peakCompleted && peakCompleted.key !== peak.key ? `The month with the most completed appointments was ${peakCompleted.label} (${fmtNum(peakCompleted.completed)}).` : ''} Monthly totals: ${months.map((m) => `${m.label}: ${m.total}`).join(', ')}.`
    : `No appointments were recorded for ${scopePhrase(plan)} between ${range.from.slice(0, 7)} and ${range.to.slice(0, 7)}, so there is no peak month.`;
  return {
    intent: OPERATIONS.APPOINTMENTS_PEAK_MONTH,
    reply,
    metrics: [
      metric('peakMonthTotal', 'Busiest month appointments', peak?.total || 0, 'number', { hint: peak?.label }),
      metric('peakMonthCompleted', 'Completed in busiest month', peak?.completed || 0),
      metric('monthsWithData', 'Months with data', months.length),
      metric('peakCompletedTotal', 'Most completed in a month', peakCompleted?.completed || 0, 'number', { hint: peakCompleted?.label }),
    ],
    table: table(
      [
        { key: 'month', label: 'Month', format: 'text' },
        { key: 'total', label: 'Appointments', format: 'number' },
        { key: 'completed', label: 'Completed', format: 'number' },
        { key: 'cancelled', label: 'Cancelled', format: 'number' },
      ],
      sorted.map((m) => ({
        month: m.label, total: m.total, completed: m.completed, cancelled: m.cancelled,
      })),
      `Appointments by month · ${range.from.slice(0, 7)} to ${range.to.slice(0, 7)}`,
    ),
    chart: {
      type: 'bar',
      title: 'Appointments per month',
      labels: months.map((m) => m.label),
      series: [
        { name: 'Appointments', data: months.map((m) => m.total) },
        { name: 'Completed', data: months.map((m) => m.completed) },
      ],
    },
    definitions: defsFor(['completed', 'cancelled', 'appointmentsByClinicDate']),
    notes: [],
    suggestions: SUGGESTION_SETS.appointments,
  };
}

/* ------------------------------ doctor analytics --------------------------- */

async function doctorsPerformance(ctx) {
  const {
    plan, clinicIds, range, question,
  } = ctx;
  const stats = await tools.getDoctorStatistics({ clinicIds, from: range.from, to: range.to });
  let doctors = stats.doctors;
  // If the question names specific real doctors, focus on them.
  const mentioned = await healthcareTools.findDoctorsMentionedInText(question);
  const mentionedIds = new Set(mentioned.map((item) => String(item.doctor._id)));
  const focused = mentionedIds.size ? doctors.filter((doc) => mentionedIds.has(doc.doctorId)) : [];
  const activeList = focused.length ? focused : doctors;
  const topCompleted = [...activeList].sort((a, b) => b.completed - a.completed || b.total - a.total)[0] || null;
  const topWorkload = [...activeList].sort((a, b) => b.total - a.total || b.completed - a.completed)[0] || null;
  const totals = activeList.reduce((acc, doc) => ({
    total: acc.total + doc.total, completed: acc.completed + doc.completed, cancelled: acc.cancelled + doc.cancelled,
  }), { total: 0, completed: 0, cancelled: 0 });
  const reply = activeList.length
    ? `${focused.length ? `For ${focused.map((doc) => doc.name).join(', ')}` : `Across ${scopePhrase(plan)}`} between ${rangePhrase(range)} (${range.label}), ${topCompleted ? `${topCompleted.name} (${topCompleted.specialization}) completed the most appointments: ${fmtNum(topCompleted.completed)} of ${fmtNum(topCompleted.total)}` : 'no doctor had appointments'}. ${topWorkload && topWorkload.doctorId !== topCompleted?.doctorId ? `The highest total workload was ${topWorkload.name} with ${fmtNum(topWorkload.total)} appointments.` : ''} In total, ${activeList.length} doctor${activeList.length === 1 ? '' : 's'} handled ${fmtNum(totals.total)} appointments, completing ${fmtNum(totals.completed)} and cancelling ${fmtNum(totals.cancelled)}. ${stats.activeDoctors} of ${stats.totalDoctors} doctors are currently active.`
    : `No doctors are set up for ${scopePhrase(plan)} yet.`;
  const rows = [...activeList].slice(0, 15).map((doc) => ({
    doctor: doc.name,
    specialization: doc.specialization,
    organization: doc.clinicName,
    total: doc.total,
    completed: doc.completed,
    cancelled: doc.cancelled,
    completionRate: doc.completionRate,
  }));
  const chartDocs = [...activeList].sort((a, b) => b.completed - a.completed).slice(0, 8);
  return {
    intent: OPERATIONS.DOCTORS_PERFORMANCE,
    reply,
    metrics: [
      metric('totalAppointments', 'Total appointments', totals.total),
      metric('completed', 'Completed', totals.completed),
      metric('mostCompleted', 'Top doctor by completed', topCompleted?.completed || 0, 'number', { hint: topCompleted ? `${topCompleted.name} (${topCompleted.specialization})` : undefined }),
      metric('highestWorkload', 'Highest workload (total)', topWorkload?.total || 0, 'number', { hint: topWorkload?.name }),
      metric('activeDoctors', 'Active doctors', stats.activeDoctors),
      metric('totalDoctors', 'Total doctors', stats.totalDoctors),
    ],
    table: table(
      [
        { key: 'doctor', label: 'Doctor', format: 'text' },
        { key: 'specialization', label: 'Specialization', format: 'text' },
        { key: 'organization', label: 'Organization', format: 'text' },
        { key: 'total', label: 'Total', format: 'number' },
        { key: 'completed', label: 'Completed', format: 'number' },
        { key: 'cancelled', label: 'Cancelled', format: 'number' },
        { key: 'completionRate', label: 'Completion rate', format: 'percent' },
      ],
      rows,
      `Doctor performance · ${rangePhrase(range)} · ${scopePhrase(plan)}`,
    ),
    chart: {
      type: 'bar',
      title: 'Completed appointments by doctor',
      labels: chartDocs.map((doc) => doc.name),
      series: [{ name: 'Completed', data: chartDocs.map((doc) => doc.completed) }],
    },
    definitions: defsFor(['completed', 'cancelled', 'completionRate', 'activeDoctor']),
    notes: ['Workload is the total number of appointments (any status) in the period; performance is ranked by completed appointments.'],
    suggestions: SUGGESTION_SETS.doctors,
  };
}

async function doctorsMostCancelled(ctx) {
  const { plan, clinicIds, range } = ctx;
  const stats = await tools.getDoctorStatistics({ clinicIds, from: range.from, to: range.to });
  const sorted = [...stats.doctors].sort((a, b) => b.cancelled - a.cancelled || b.total - a.total || a.name.localeCompare(b.name));
  const top = sorted[0] || null;
  const totalCancelled = stats.doctors.reduce((sum, doc) => sum + doc.cancelled, 0);
  const reply = top && top.cancelled > 0
    ? `Between ${rangePhrase(range)} (${range.label}) for ${scopePhrase(plan)}, ${top.name} (${top.specialization}) had the most cancelled appointments: ${fmtNum(top.cancelled)} out of ${fmtNum(top.total)} (${fmtPct(top.total ? round1((top.cancelled / top.total) * 100) : null)}). Across all ${stats.totalDoctors} doctors there were ${fmtNum(totalCancelled)} cancelled appointments.${sorted[1] && sorted[1].cancelled > 0 ? ` Next was ${sorted[1].name} with ${fmtNum(sorted[1].cancelled)}.` : ''}`
    : `No cancelled appointments were recorded for any doctor between ${rangePhrase(range)} (${range.label}) in ${scopePhrase(plan)}.`;
  return {
    intent: OPERATIONS.DOCTORS_MOST_CANCELLED,
    reply,
    metrics: [
      metric('mostCancelled', 'Most cancellations by a doctor', top?.cancelled || 0, 'number', { hint: top ? top.name : undefined }),
      metric('totalCancelled', 'Total cancelled appointments', totalCancelled),
      metric('totalAppointments', 'Total appointments', stats.doctors.reduce((sum, doc) => sum + doc.total, 0)),
      metric('doctorsWithCancellations', 'Doctors with cancellations', sorted.filter((doc) => doc.cancelled > 0).length),
    ],
    table: table(
      [
        { key: 'doctor', label: 'Doctor', format: 'text' },
        { key: 'specialization', label: 'Specialization', format: 'text' },
        { key: 'organization', label: 'Organization', format: 'text' },
        { key: 'cancelled', label: 'Cancelled', format: 'number' },
        { key: 'total', label: 'Total', format: 'number' },
        { key: 'cancellationRate', label: 'Cancellation rate', format: 'percent' },
      ],
      sorted.slice(0, 15).map((doc) => ({
        doctor: doc.name,
        specialization: doc.specialization,
        organization: doc.clinicName,
        cancelled: doc.cancelled,
        total: doc.total,
        cancellationRate: doc.total ? round1((doc.cancelled / doc.total) * 100) : null,
      })),
      `Cancelled appointments by doctor · ${rangePhrase(range)}`,
    ),
    chart: {
      type: 'bar',
      title: 'Cancelled appointments by doctor',
      labels: sorted.slice(0, 8).map((doc) => doc.name),
      series: [{ name: 'Cancelled', data: sorted.slice(0, 8).map((doc) => doc.cancelled) }],
    },
    definitions: defsFor(['cancelled', 'cancellationRate']),
    notes: [],
    suggestions: SUGGESTION_SETS.doctors,
  };
}

async function doctorsActive(ctx) {
  const { plan, clinicIds, range } = ctx;
  const stats = await tools.getDoctorStatistics({ clinicIds, from: range.from, to: range.to });
  const inactive = stats.doctors.filter((doc) => !doc.active);
  const bySpec = new Map();
  for (const doc of stats.doctors) {
    const entry = bySpec.get(doc.specialization) || { specialization: doc.specialization, active: 0, total: 0 };
    entry.total += 1;
    if (doc.active) entry.active += 1;
    bySpec.set(doc.specialization, entry);
  }
  const specRows = [...bySpec.values()].sort((a, b) => b.active - a.active || a.specialization.localeCompare(b.specialization));
  const reply = `${scopePhrase(plan)} has ${stats.activeDoctors} active doctor${stats.activeDoctors === 1 ? '' : 's'} out of ${stats.totalDoctors} doctor profile${stats.totalDoctors === 1 ? '' : 's'} as of ${formatDateLabel(range.to)}. A doctor counts as active when the doctor profile and their login account are both active.${inactive.length ? ` Inactive: ${inactive.slice(0, 8).map((doc) => `${doc.name} (${doc.specialization})`).join(', ')}${inactive.length > 8 ? ` and ${inactive.length - 8} more` : ''}.` : ' There are no inactive doctors in scope.'}`;
  return {
    intent: OPERATIONS.DOCTORS_ACTIVE,
    reply,
    metrics: [
      metric('activeDoctors', 'Active doctors', stats.activeDoctors),
      metric('totalDoctors', 'Total doctor profiles', stats.totalDoctors),
      metric('inactiveDoctors', 'Inactive doctors', inactive.length),
      metric('activeSpecializations', 'Specializations with active doctors', specRows.filter((row) => row.active > 0).length),
    ],
    table: table(
      [
        { key: 'specialization', label: 'Specialization', format: 'text' },
        { key: 'active', label: 'Active doctors', format: 'number' },
        { key: 'total', label: 'Total profiles', format: 'number' },
      ],
      specRows,
      `Active doctors by specialization · ${scopePhrase(plan)}`,
    ),
    chart: {
      type: 'bar',
      title: 'Active doctors by specialization',
      labels: specRows.slice(0, 8).map((row) => row.specialization),
      series: [{ name: 'Active doctors', data: specRows.slice(0, 8).map((row) => row.active) }],
    },
    definitions: defsFor(['activeDoctor']),
    notes: ['This is the current headcount; it does not change with the reporting date range.'],
    suggestions: SUGGESTION_SETS.doctors,
  };
}

async function specializationDemand(ctx) {
  const { plan, clinicIds, range, offsetMinutes } = ctx;
  const { departments } = await tools.getDepartmentStatistics({
    clinicIds, from: range.from, to: range.to, offsetMinutes,
  });
  const sorted = [...departments].sort((a, b) => b.appointments - a.appointments || b.completed - a.completed);
  const top = sorted[0] || null;
  const total = sorted.reduce((sum, dept) => sum + dept.appointments, 0);
  const reply = top
    ? `Between ${rangePhrase(range)} (${range.label}) for ${scopePhrase(plan)}, the specialization in highest demand was ${top.specialization} with ${fmtNum(top.appointments)} appointments (${fmtPct(total ? round1((top.appointments / total) * 100) : null)} of all ${fmtNum(total)} appointments), including ${fmtNum(top.completed)} completed and ${fmtNum(top.uniquePatients)} unique patients.${sorted[1] ? ` Next was ${sorted[1].specialization} with ${fmtNum(sorted[1].appointments)} appointments.` : ''}`
    : `No appointments were recorded for ${scopePhrase(plan)} between ${rangePhrase(range)} (${range.label}), so there is no specialization demand data yet.`;
  return {
    intent: OPERATIONS.APPOINTMENTS_BY_SPECIALIZATION,
    reply,
    metrics: [
      metric('topAppointments', 'Top specialization appointments', top?.appointments || 0, 'number', { hint: top?.specialization }),
      metric('topCompleted', 'Completed in top specialization', top?.completed || 0),
      metric('totalAppointments', 'All appointments', total),
      metric('specializations', 'Specializations with appointments', sorted.length),
    ],
    table: table(
      [
        { key: 'specialization', label: 'Specialization', format: 'text' },
        { key: 'appointments', label: 'Appointments', format: 'number' },
        { key: 'completed', label: 'Completed', format: 'number' },
        { key: 'completionRate', label: 'Completion rate', format: 'percent' },
        { key: 'uniquePatients', label: 'Unique patients', format: 'number' },
        { key: 'revenue', label: 'Net revenue', format: 'currency' },
      ],
      sorted,
      `Appointments by specialization · ${rangePhrase(range)}`,
    ),
    chart: {
      type: 'bar',
      title: 'Appointments by specialization',
      labels: sorted.slice(0, 8).map((dept) => dept.specialization),
      series: [
        { name: 'Appointments', data: sorted.slice(0, 8).map((dept) => dept.appointments) },
        { name: 'Completed', data: sorted.slice(0, 8).map((dept) => dept.completed) },
      ],
    },
    definitions: defsFor(['completed', 'completionRate', 'appointmentsByClinicDate']),
    notes: ['Specializations come from each doctor\'s profile (departments are grouped by doctor specialization).'],
    suggestions: SUGGESTION_SETS.appointments,
  };
}

/* ------------------------------ patient analytics -------------------------- */

async function patientsSummary(ctx) {
  const {
    plan, clinicIds, range, offsetMinutes,
  } = ctx;
  const [stats, created] = await Promise.all([
    tools.getPatientStatistics({
      clinicIds, from: range.from, to: range.to, offsetMinutes, allOrganizations: plan.scope.allOrganizations,
    }),
    tools.getAppointmentsCreatedOn({ clinicIds, date: range.to, offsetMinutes }),
  ]);
  const reply = `For ${scopePhrase(plan)} between ${rangePhrase(range)} (${range.label}), ${fmtNum(stats.uniqueVisited)} unique patients had at least one completed visit, ${fmtNum(stats.bookedPatients)} distinct patients had any appointment booked, and ${fmtNum(stats.registeredNew)} new patient accounts were registered in the period. Of the patients who completed a visit, ${fmtNum(stats.returningPatients)} were returning (their first completed visit in scope was before this period) and ${fmtNum(stats.firstTimePatients)} were first-time visitors. These three counts measure different things and are not expected to match. (${fmtNum(created.created)} appointments were created on ${formatDateLabel(range.to)}.)`;
  return {
    intent: OPERATIONS.PATIENTS_SUMMARY,
    reply,
    metrics: [
      metric('uniqueVisited', 'Unique patients who visited (completed)', stats.uniqueVisited),
      metric('bookedPatients', 'Distinct patients who booked', stats.bookedPatients),
      metric('registeredNew', 'New patient registrations', stats.registeredNew),
      metric('returningPatients', 'Returning patients', stats.returningPatients),
      metric('firstTimePatients', 'First-time visitors', stats.firstTimePatients),
    ],
    table: table(
      [
        { key: 'measure', label: 'Measure', format: 'text' },
        { key: 'definition', label: 'What it counts', format: 'text' },
        { key: 'value', label: 'Patients', format: 'number' },
      ],
      [
        { measure: 'Unique visited', definition: 'Distinct patients with at least one completed appointment in the period', value: stats.uniqueVisited },
        { measure: 'Booked patients', definition: 'Distinct patients with any appointment dated in the period (any status)', value: stats.bookedPatients },
        { measure: 'New registrations', definition: 'Patient accounts created during the period', value: stats.registeredNew },
        { measure: 'Returning patients', definition: 'Completed-visit patients whose first completed visit in scope was before the period', value: stats.returningPatients },
        { measure: 'First-time visitors', definition: 'Completed-visit patients whose first completed visit in scope falls in the period', value: stats.firstTimePatients },
      ],
      `Patient measures · ${rangePhrase(range)} · ${scopePhrase(plan)}`,
    ),
    chart: {
      type: 'bar',
      title: 'Patient measures',
      labels: ['Visited (completed)', 'Booked', 'New registrations', 'Returning'],
      series: [{ name: 'Patients', data: [stats.uniqueVisited, stats.bookedPatients, stats.registeredNew, stats.returningPatients] }],
    },
    definitions: defsFor(['uniqueVisitedPatients', 'bookedPatients', 'registeredNew', 'returningPatients']),
    notes: [
      plan.scope.allOrganizations
        ? 'When looking at all organizations, new registrations count patient accounts created anywhere in the platform; booked and visited patients are distinct patients with appointments in any organization.'
        : 'New registrations count patient accounts linked to this organization.',
    ],
    suggestions: SUGGESTION_SETS.patients,
  };
}

async function patientsDemandDays(ctx) {
  const { plan, clinicIds, range } = ctx;
  const rows = await tools.getDailyDemand({ clinicIds, from: range.from, to: range.to });
  const byWeekday = new Map();
  for (const row of rows) {
    const entry = byWeekday.get(row.weekday) || {
      weekday: row.weekday, days: 0, total: 0, completed: 0, uniquePatients: 0,
    };
    entry.days += 1;
    entry.total += row.total;
    entry.completed += row.completed;
    entry.uniquePatients += row.uniquePatients;
    byWeekday.set(row.weekday, entry);
  }
  const weekdays = [...byWeekday.values()]
    .map((entry) => ({
      ...entry,
      avgTotal: round1(entry.total / entry.days),
      avgPatients: round1(entry.uniquePatients / entry.days),
    }))
    .sort((a, b) => b.avgTotal - a.avgTotal || b.total - a.total);
  const topWeekday = weekdays[0] || null;
  const peakDay = rows[0] || null;
  const reply = topWeekday
    ? `For ${scopePhrase(plan)} between ${rangePhrase(range)} (${range.label}), ${topWeekday.weekday} is the busiest day of the week: ${fmtNum(topWeekday.total)} appointments across ${topWeekday.days} ${topWeekday.weekday}${topWeekday.days === 1 ? '' : 's'} (average ${topWeekday.avgTotal} appointments and ${topWeekday.avgPatients} patient visits per ${topWeekday.weekday}). ${peakDay ? `The single busiest date was ${formatDateLabel(peakDay.date)} (${peakDay.weekday}) with ${fmtNum(peakDay.total)} appointments.` : ''} Weekday ranking by total appointments: ${weekdays.map((row) => `${row.weekday} ${fmtNum(row.total)}`).join(', ')}.`
    : `No appointments were recorded for ${scopePhrase(plan)} between ${rangePhrase(range)} (${range.label}), so there is no demand-day data.`;
  return {
    intent: OPERATIONS.PATIENTS_DEMAND_DAYS,
    reply,
    metrics: [
      metric('topWeekdayTotal', 'Busiest weekday appointments', topWeekday?.total || 0, 'number', { hint: topWeekday?.weekday }),
      metric('topWeekdayAvg', 'Average per busiest weekday', topWeekday?.avgTotal || 0),
      metric('peakDateTotal', 'Busiest single date appointments', peakDay?.total || 0, 'number', { hint: peakDay ? `${formatDateLabel(peakDay.date)} (${peakDay.weekday})` : undefined }),
      metric('daysWithAppointments', 'Days with appointments', rows.length),
    ],
    table: table(
      [
        { key: 'weekday', label: 'Weekday', format: 'text' },
        { key: 'days', label: 'Days in period', format: 'number' },
        { key: 'total', label: 'Appointments', format: 'number' },
        { key: 'avgTotal', label: 'Avg appointments / day', format: 'number' },
        { key: 'completed', label: 'Completed', format: 'number' },
        { key: 'avgPatients', label: 'Avg patients / day', format: 'number' },
      ],
      weekdays,
      `Demand by weekday · ${rangePhrase(range)}`,
    ),
    chart: {
      type: 'bar',
      title: 'Appointments by weekday',
      labels: weekdays.map((row) => row.weekday),
      series: [
        { name: 'Appointments', data: weekdays.map((row) => row.total) },
        { name: 'Completed', data: weekdays.map((row) => row.completed) },
      ],
    },
    definitions: defsFor(['completed', 'appointmentsByClinicDate']),
    notes: ['Weekday totals sum each clinic-local date; averages divide by the number of that weekday inside the selected range.'],
    suggestions: SUGGESTION_SETS.patients,
  };
}

async function patientsByDepartment(ctx) {
  const { plan, clinicIds, range, offsetMinutes } = ctx;
  const { departments } = await tools.getDepartmentStatistics({
    clinicIds, from: range.from, to: range.to, offsetMinutes,
  });
  const sorted = [...departments].sort((a, b) => b.uniquePatients - a.uniquePatients || b.appointments - a.appointments);
  const top = sorted[0] || null;
  const totalAppointments = sorted.reduce((sum, dept) => sum + dept.appointments, 0);
  const reply = top
    ? `Between ${rangePhrase(range)} (${range.label}) for ${scopePhrase(plan)}, ${top.specialization} saw the most patients: ${fmtNum(top.uniquePatients)} unique patients across ${fmtNum(top.appointments)} appointments (${fmtNum(top.completed)} completed). The department ranking by unique patients is: ${sorted.slice(0, 6).map((dept) => `${dept.specialization} ${fmtNum(dept.uniquePatients)}`).join(', ')}. Note that a patient seen in two departments is counted once in each department.`
    : `No department activity was recorded for ${scopePhrase(plan)} between ${rangePhrase(range)} (${range.label}).`;
  return {
    intent: OPERATIONS.PATIENTS_BY_DEPARTMENT,
    reply,
    metrics: [
      metric('topDepartmentPatients', 'Top department unique patients', top?.uniquePatients || 0, 'number', { hint: top?.specialization }),
      metric('topDepartmentAppointments', 'Top department appointments', top?.appointments || 0),
      metric('departments', 'Departments with activity', sorted.length),
      metric('totalAppointments', 'All appointments', totalAppointments),
    ],
    table: table(
      [
        { key: 'specialization', label: 'Department / specialization', format: 'text' },
        { key: 'uniquePatients', label: 'Unique patients', format: 'number' },
        { key: 'appointments', label: 'Appointments', format: 'number' },
        { key: 'completed', label: 'Completed', format: 'number' },
        { key: 'completionRate', label: 'Completion rate', format: 'percent' },
      ],
      sorted,
      `Patients by department · ${rangePhrase(range)}`,
    ),
    chart: {
      type: 'bar',
      title: 'Unique patients by department',
      labels: sorted.slice(0, 8).map((dept) => dept.specialization),
      series: [
        { name: 'Unique patients', data: sorted.slice(0, 8).map((dept) => dept.uniquePatients) },
        { name: 'Appointments', data: sorted.slice(0, 8).map((dept) => dept.appointments) },
      ],
    },
    definitions: defsFor(['uniqueVisitedPatients', 'bookedPatients']),
    notes: ['A patient with appointments in more than one department is counted once per department, so department patient counts may sum to more than the overall distinct patient count.'],
    suggestions: SUGGESTION_SETS.patients,
  };
}

async function patientsMonthlyGrowth(ctx) {
  const {
    plan, clinicIds, range, offsetMinutes,
  } = ctx;
  const [{ months }, stats] = await Promise.all([
    tools.getMonthlyTrends({
      clinicIds, from: range.from, to: range.to, offsetMinutes, allOrganizations: plan.scope.allOrganizations, maxMonths: 12,
    }),
    tools.getPatientStatistics({
      clinicIds, from: range.from, to: range.to, offsetMinutes, allOrganizations: plan.scope.allOrganizations,
    }),
  ]);
  const totalNew = months.reduce((sum, m) => sum + m.newPatients, 0);
  const latest = months[months.length - 1] || null;
  const previous = months[months.length - 2] || null;
  const growth = latest && previous ? deltaOf(latest.newPatients, previous.newPatients) : null;
  const best = [...months].sort((a, b) => b.newPatients - a.newPatients)[0] || null;
  const reply = `Monthly new patient registrations for ${scopePhrase(plan)} between ${range.from.slice(0, 7)} and ${range.to.slice(0, 7)} (${range.label}): ${fmtNum(totalNew)} new patient accounts registered across ${months.length} month${months.length === 1 ? '' : 's'}, with ${fmtNum(stats.uniqueVisited)} unique patients completing a visit and ${fmtNum(stats.returningPatients)} returning patients. ${latest ? `In ${latest.label}, ${fmtNum(latest.newPatients)} patients registered${previous ? `, compared with ${fmtNum(previous.newPatients)} in ${previous.label} (${growth == null ? 'no percentage change' : `${growth >= 0 ? '+' : ''}${growth}%`})` : ''}.` : ''}${best ? ` The strongest month was ${best.label} with ${fmtNum(best.newPatients)} registrations.` : ''} Monthly registrations: ${months.map((m) => `${m.label}: ${m.newPatients}`).join(', ')}.`;
  return {
    intent: OPERATIONS.PATIENTS_MONTHLY_GROWTH,
    reply,
    metrics: [
      metric('newRegistrations', 'New patient registrations', totalNew),
      metric('latestMonthNew', `New registrations (${latest ? latest.label : 'latest month'})`, latest?.newPatients || 0, 'number', {
        ...(growth != null && { deltaPct: growth, deltaLabel: previous ? `vs ${previous.label}` : 'vs previous month' }),
      }),
      metric('bestMonthNew', 'Best month registrations', best?.newPatients || 0, 'number', { hint: best?.label }),
      metric('uniqueVisited', 'Unique patients who visited', stats.uniqueVisited),
      metric('returningPatients', 'Returning patients', stats.returningPatients),
    ],
    table: table(
      [
        { key: 'month', label: 'Month', format: 'text' },
        { key: 'newPatients', label: 'New registrations', format: 'number' },
        { key: 'totalAppointments', label: 'Appointments', format: 'number' },
        { key: 'completed', label: 'Completed', format: 'number' },
      ],
      months.map((m) => ({
        month: m.label, newPatients: m.newPatients, totalAppointments: m.totalAppointments, completed: m.completed,
      })),
      `Monthly new patient registrations · ${range.from.slice(0, 7)} to ${range.to.slice(0, 7)}`,
    ),
    chart: {
      type: 'line',
      title: 'New patient registrations per month',
      labels: months.map((m) => m.label),
      series: [
        { name: 'New registrations', data: months.map((m) => m.newPatients) },
        { name: 'Completed appointments', data: months.map((m) => m.completed) },
      ],
    },
    definitions: defsFor(['registeredNew', 'uniqueVisitedPatients', 'returningPatients']),
    notes: ['Registrations count patient accounts by creation date; completed visits count appointments with status "completed".'],
    suggestions: SUGGESTION_SETS.patients,
  };
}

/* ------------------------------ revenue analytics -------------------------- */

const methodLabel = (method) => ({
  upi: 'UPI', cash: 'Cash', card: 'Card', netbanking: 'Net banking', wallet: 'Wallet', razorpay: 'Razorpay', other: 'Other',
}[method] || String(method || 'other'));

async function revenueSummary(ctx) {
  const {
    plan, clinicIds, range, offsetMinutes,
  } = ctx;
  const rev = await tools.getRevenueStatistics({
    clinicIds, from: range.from, to: range.to, offsetMinutes,
  });
  const methodRows = rev.byMethod.map((row) => ({
    method: methodLabel(row.method),
    collected: row.collected,
    refunded: row.refunded,
    net: row.net,
    payments: row.payments,
    refunds: row.refunds,
    share: rev.collected ? round1((row.collected / rev.collected) * 100) : 0,
  }));
  const reply = `Between ${rangePhrase(range)} (${range.label}) for ${scopePhrase(plan)}, net revenue received was ${fmtInr(rev.netReceived)}: ${fmtInr(rev.collected)} collected across ${fmtNum(rev.paymentsCount)} successful payment${rev.paymentsCount === 1 ? '' : 's'} minus ${fmtInr(rev.refunded)} refunded across ${fmtNum(rev.refundsCount)} refund${rev.refundsCount === 1 ? '' : 's'}. UPI contributed ${fmtInr(rev.upiNet)} net (${fmtInr(rev.upiCollected)} collected, ${fmtPct(rev.upiShare)} of all collections)${rev.byMethod.some((row) => row.method === 'cash') ? `; cash net was ${fmtInr(rev.byMethod.find((row) => row.method === 'cash').net)}` : ''}. Pending invoice balance is ${fmtInr(rev.pending.amount)} across ${fmtNum(rev.pending.invoices)} unpaid or partially paid invoice${rev.pending.invoices === 1 ? '' : 's'} — this is not counted as received revenue.`;
  return {
    intent: OPERATIONS.REVENUE_SUMMARY,
    reply,
    metrics: [
      metric('netReceived', 'Net revenue received', rev.netReceived, 'currency'),
      metric('collected', 'Payments collected', rev.collected, 'currency'),
      metric('refunded', 'Refunds issued', rev.refunded, 'currency'),
      metric('upiNet', 'UPI net received', rev.upiNet, 'currency', { hint: `UPI share of collections: ${fmtPct(rev.upiShare)}` }),
      metric('upiShare', 'UPI share of collections', rev.upiShare, 'percent'),
      metric('pending', 'Pending invoice balance', rev.pending.amount, 'currency', { hint: `${rev.pending.invoices} invoice(s) — not counted as received` }),
    ],
    table: table(
      [
        { key: 'method', label: 'Payment method', format: 'text' },
        { key: 'collected', label: 'Collected', format: 'currency' },
        { key: 'refunded', label: 'Refunded', format: 'currency' },
        { key: 'net', label: 'Net', format: 'currency' },
        { key: 'share', label: 'Share of collections', format: 'percent' },
      ],
      methodRows,
      `Revenue by payment method · ${rangePhrase(range)}`,
    ),
    chart: {
      type: 'bar',
      title: 'Net revenue by payment method',
      labels: methodRows.map((row) => row.method),
      series: [{ name: 'Net (₹)', data: methodRows.map((row) => row.net) }],
      format: 'currency',
    },
    definitions: defsFor(['revenueNet', 'revenueCollected', 'revenueRefunded', 'pendingPayments']),
    notes: [
      'Revenue is recognised on payment timestamps: collections use paidAt and refunds use refundedAt inside the period.',
      'Only successful payments are counted as collected; pending, failed and refunded payments are never counted as received.',
    ],
    suggestions: SUGGESTION_SETS.revenue,
  };
}

async function revenueComparison(ctx) {
  const {
    plan, clinicIds, range, comparisonRange, offsetMinutes,
  } = ctx;
  const [current, previous] = await Promise.all([
    tools.getRevenueStatistics({
      clinicIds, from: range.from, to: range.to, offsetMinutes,
    }),
    tools.getRevenueStatistics({
      clinicIds, from: comparisonRange.from, to: comparisonRange.to, offsetMinutes,
    }),
  ]);
  const netDelta = deltaOf(current.netReceived, previous.netReceived);
  const pctChange = (cur, prev) => (prev ? `${cur >= prev ? '+' : ''}${round1(((cur - prev) / prev) * 100)}%` : '—');
  const rows = [
    {
      metric: 'Net revenue received', current: current.netReceived, previous: previous.netReceived, change: pctChange(current.netReceived, previous.netReceived),
    },
    {
      metric: 'Payments collected', current: current.collected, previous: previous.collected, change: pctChange(current.collected, previous.collected),
    },
    {
      metric: 'Refunds issued', current: current.refunded, previous: previous.refunded, change: pctChange(current.refunded, previous.refunded),
    },
    {
      metric: 'UPI net', current: current.upiNet, previous: previous.upiNet, change: pctChange(current.upiNet, previous.upiNet),
    },
    {
      metric: 'Pending invoice balance (current)', current: current.pending.amount, previous: previous.pending.amount, change: '—',
    },
  ];
  const direction = current.netReceived === previous.netReceived ? 'was unchanged at'
    : current.netReceived > previous.netReceived ? 'increased to' : 'decreased to';
  const reply = `Net revenue received for ${scopePhrase(plan)} ${direction} ${fmtInr(current.netReceived)} in ${rangePhrase(range)} (${range.label}) from ${fmtInr(previous.netReceived)} in the previous period ${rangePhrase(comparisonRange)}${netDelta != null ? ` (${netDelta >= 0 ? '+' : ''}${netDelta}%)` : ''}. Payments collected were ${fmtInr(current.collected)} vs ${fmtInr(previous.collected)}, refunds ${fmtInr(current.refunded)} vs ${fmtInr(previous.refunded)}, and UPI net ${fmtInr(current.upiNet)} vs ${fmtInr(previous.upiNet)}. Pending invoice balance is ${fmtInr(current.pending.amount)} across ${fmtNum(current.pending.invoices)} invoice${current.pending.invoices === 1 ? '' : 's'} — pending amounts are never counted as received.`;
  return {
    intent: OPERATIONS.REVENUE_COMPARISON,
    reply,
    metrics: [
      metric('netReceived', 'Net revenue received', current.netReceived, 'currency', {
        deltaPct: netDelta, deltaLabel: 'vs previous period',
      }),
      metric('collected', 'Payments collected', current.collected, 'currency', {
        deltaPct: deltaOf(current.collected, previous.collected), deltaLabel: 'vs previous period',
      }),
      metric('refunded', 'Refunds issued', current.refunded, 'currency', {
        deltaPct: deltaOf(current.refunded, previous.refunded), deltaLabel: 'vs previous period',
      }),
      metric('previousNet', 'Previous period net', previous.netReceived, 'currency', { hint: rangePhrase(comparisonRange) }),
      metric('pending', 'Pending invoice balance', current.pending.amount, 'currency', { hint: `${current.pending.invoices} invoice(s)` }),
    ],
    table: table(
      [
        { key: 'metric', label: 'Metric', format: 'text' },
        { key: 'current', label: range.label, format: 'currency' },
        { key: 'previous', label: `Previous (${rangePhrase(comparisonRange)})`, format: 'currency' },
        { key: 'change', label: 'Change', format: 'text' },
      ],
      rows,
      `Revenue: ${rangePhrase(range)} vs ${rangePhrase(comparisonRange)}`,
    ),
    chart: {
      type: 'bar',
      title: 'Revenue vs previous period',
      labels: ['Net received', 'Collected', 'Refunded', 'UPI net'],
      series: [
        { name: range.label, data: [current.netReceived, current.collected, current.refunded, current.upiNet] },
        { name: 'Previous period', data: [previous.netReceived, previous.collected, previous.refunded, previous.upiNet] },
      ],
      format: 'currency',
    },
    definitions: defsFor(['revenueNet', 'revenueCollected', 'revenueRefunded', 'pendingPayments']),
    notes: ['The comparison period is the same number of days immediately before the selected period.'],
    suggestions: SUGGESTION_SETS.revenue,
  };
}

async function revenueByDoctor(ctx) {
  const {
    plan, clinicIds, range, offsetMinutes,
  } = ctx;
  const rev = await tools.getRevenueStatistics({
    clinicIds, from: range.from, to: range.to, offsetMinutes,
  });
  const doctors = rev.byDoctor;
  const top = doctors[0] || null;
  const topCollected = [...doctors].sort((a, b) => b.collected - a.collected)[0] || null;
  const reply = top
    ? `Between ${rangePhrase(range)} (${range.label}) for ${scopePhrase(plan)}, ${top.name} (${top.specialization}) brought in the highest net revenue: ${fmtInr(top.net)} (${fmtInr(top.collected)} collected minus ${fmtInr(top.refunded)} refunded across ${fmtNum(top.payments)} payment${top.payments === 1 ? '' : 's'}). Total net revenue across all doctors was ${fmtInr(rev.netReceived)}.${topCollected && topCollected.doctorId !== top.doctorId ? ` The most collected by any doctor was ${topCollected.name} with ${fmtInr(topCollected.collected)}.` : ''} Ranking by net: ${doctors.slice(0, 5).map((doc) => `${doc.name} ${fmtInr(doc.net)}`).join(', ')}.`
    : `No payments were recorded against doctors for ${scopePhrase(plan)} between ${rangePhrase(range)} (${range.label}).`;
  return {
    intent: OPERATIONS.REVENUE_BY_DOCTOR,
    reply,
    metrics: [
      metric('topDoctorNet', 'Top doctor net revenue', top?.net || 0, 'currency', { hint: top?.name }),
      metric('netReceived', 'Total net revenue', rev.netReceived, 'currency'),
      metric('collected', 'Total collected', rev.collected, 'currency'),
      metric('topDoctorCollected', 'Top doctor collected', topCollected?.collected || 0, 'currency', { hint: topCollected?.name }),
      metric('doctorsWithRevenue', 'Doctors with revenue', doctors.length),
    ],
    table: table(
      [
        { key: 'doctor', label: 'Doctor', format: 'text' },
        { key: 'specialization', label: 'Specialization', format: 'text' },
        { key: 'collected', label: 'Collected', format: 'currency' },
        { key: 'refunded', label: 'Refunded', format: 'currency' },
        { key: 'net', label: 'Net revenue', format: 'currency' },
        { key: 'payments', label: 'Payments', format: 'number' },
      ],
      doctors.slice(0, 15).map((doc) => ({
        doctor: doc.name,
        specialization: doc.specialization,
        collected: doc.collected,
        refunded: doc.refunded,
        net: doc.net,
        payments: doc.payments,
      })),
      `Net revenue by doctor · ${rangePhrase(range)}`,
    ),
    chart: {
      type: 'bar',
      title: 'Net revenue by doctor',
      labels: doctors.slice(0, 8).map((doc) => doc.name),
      series: [{ name: 'Net revenue (₹)', data: doctors.slice(0, 8).map((doc) => doc.net) }],
      format: 'currency',
    },
    definitions: defsFor(['revenueNet', 'revenueCollected', 'revenueRefunded']),
    notes: ['A payment is attributed to the doctor on the invoice it pays; refunds issued in the period are subtracted.'],
    suggestions: SUGGESTION_SETS.revenue,
  };
}

async function revenueTrend(ctx) {
  const {
    plan, clinicIds, range, offsetMinutes,
  } = ctx;
  const { months } = await tools.getMonthlyTrends({
    clinicIds, from: range.from, to: range.to, offsetMinutes,
    allOrganizations: plan.scope.allOrganizations, maxMonths: 12,
  });
  const totalCollected = months.reduce((sum, m) => sum + m.revenueCollected, 0);
  const totalRefunded = months.reduce((sum, m) => sum + m.revenueRefunded, 0);
  const totalNet = months.reduce((sum, m) => sum + m.revenue, 0);
  const best = [...months].sort((a, b) => b.revenue - a.revenue)[0] || null;
  const latest = months[months.length - 1] || null;
  const reply = `Monthly revenue trend for ${scopePhrase(plan)} over ${rangePhrase(range)} (${range.label}): ${months.length} month${months.length === 1 ? '' : 's'}, ${fmtInr(totalCollected)} collected, ${fmtInr(totalRefunded)} refunded and ${fmtInr(totalNet)} net received in total. ${best ? `The strongest month was ${best.label} with ${fmtInr(best.revenue)} net.` : ''}${latest ? ` The latest month, ${latest.label}, had ${fmtInr(latest.revenue)} net (${fmtInr(latest.revenueCollected)} collected minus ${fmtInr(latest.revenueRefunded)} refunded).` : ''} Monthly net: ${months.map((m) => `${m.label}: ${fmtInr(m.revenue)}`).join(', ')}.`;
  return {
    intent: OPERATIONS.REVENUE_TREND,
    reply,
    metrics: [
      metric('netReceived', 'Total net revenue', totalNet, 'currency'),
      metric('collected', 'Total collected', totalCollected, 'currency'),
      metric('refunded', 'Total refunded', totalRefunded, 'currency'),
      metric('bestMonthNet', 'Best month net revenue', best?.revenue || 0, 'currency', { hint: best?.label }),
      metric('latestMonthNet', 'Latest month net revenue', latest?.revenue || 0, 'currency', { hint: latest?.label }),
    ],
    table: table(
      [
        { key: 'month', label: 'Month', format: 'text' },
        { key: 'collected', label: 'Collected', format: 'currency' },
        { key: 'refunded', label: 'Refunded', format: 'currency' },
        { key: 'net', label: 'Net received', format: 'currency' },
      ],
      months.map((m) => ({
        month: m.label, collected: m.revenueCollected, refunded: m.revenueRefunded, net: m.revenue,
      })),
      `Monthly net revenue · ${range.from.slice(0, 7)} to ${range.to.slice(0, 7)}`,
    ),
    chart: {
      type: 'line',
      title: 'Monthly revenue',
      labels: months.map((m) => m.label),
      series: [
        { name: 'Net received (₹)', data: months.map((m) => m.revenue) },
        { name: 'Collected (₹)', data: months.map((m) => m.revenueCollected) },
      ],
      format: 'currency',
    },
    definitions: defsFor(['revenueNet', 'revenueCollected', 'revenueRefunded']),
    notes: ['Monthly revenue buckets use the organization timezone for payment paidAt and refund refundedAt timestamps.'],
    suggestions: SUGGESTION_SETS.revenue,
  };
}

async function revenueBySpecialization(ctx) {
  const {
    plan, clinicIds, range, offsetMinutes,
  } = ctx;
  const rev = await tools.getRevenueStatistics({
    clinicIds, from: range.from, to: range.to, offsetMinutes,
  });
  const specs = rev.bySpecialization;
  const top = specs[0] || null;
  const share = top && rev.netReceived ? round1((top.net / rev.netReceived) * 100) : null;
  const reply = top
    ? `Between ${rangePhrase(range)} (${range.label}) for ${scopePhrase(plan)}, ${top.specialization} generated the highest net revenue: ${fmtInr(top.net)} (${fmtInr(top.collected)} collected, ${fmtInr(top.refunded)} refunded)${share != null ? `, ${fmtPct(share)} of total net revenue of ${fmtInr(rev.netReceived)}` : ''}. Department ranking by net revenue: ${specs.slice(0, 6).map((spec) => `${spec.specialization} ${fmtInr(spec.net)}`).join(', ')}.`
    : `No revenue was recorded by specialization for ${scopePhrase(plan)} between ${rangePhrase(range)} (${range.label}).`;
  return {
    intent: OPERATIONS.REVENUE_BY_SPECIALIZATION,
    reply,
    metrics: [
      metric('topSpecializationNet', 'Top department net revenue', top?.net || 0, 'currency', { hint: top?.specialization }),
      metric('topShare', 'Top department share of net revenue', share, 'percent'),
      metric('netReceived', 'Total net revenue', rev.netReceived, 'currency'),
      metric('departmentsWithRevenue', 'Departments with revenue', specs.length),
    ],
    table: table(
      [
        { key: 'specialization', label: 'Department / specialization', format: 'text' },
        { key: 'collected', label: 'Collected', format: 'currency' },
        { key: 'refunded', label: 'Refunded', format: 'currency' },
        { key: 'net', label: 'Net revenue', format: 'currency' },
      ],
      specs,
      `Net revenue by department · ${rangePhrase(range)}`,
    ),
    chart: {
      type: 'bar',
      title: 'Net revenue by department',
      labels: specs.slice(0, 8).map((spec) => spec.specialization),
      series: [{ name: 'Net revenue (₹)', data: specs.slice(0, 8).map((spec) => spec.net) }],
      format: 'currency',
    },
    definitions: defsFor(['revenueNet', 'revenueCollected', 'revenueRefunded']),
    notes: ['Departments are the specialization on the doctor attached to each paid invoice.'],
    suggestions: SUGGESTION_SETS.revenue,
  };
}

/* -------------------------- organization / branch analytics ---------------- */

function branchTable(branches, range) {
  return table(
    [
      { key: 'name', label: 'Organization', format: 'text' },
      { key: 'city', label: 'City', format: 'text' },
      { key: 'totalAppointments', label: 'Appointments', format: 'number' },
      { key: 'completed', label: 'Completed', format: 'number' },
      { key: 'completionRate', label: 'Completion rate', format: 'percent' },
      { key: 'uniquePatients', label: 'Unique patients', format: 'number' },
      { key: 'activeDoctors', label: 'Active doctors', format: 'number' },
      { key: 'revenue', label: 'Net revenue', format: 'currency' },
    ],
    branches,
    `Organizations in scope · ${rangePhrase(range)}`,
  );
}

function branchChart(branches, title) {
  const top = branches.slice(0, 10);
  return {
    type: 'bar',
    title,
    labels: top.map((branch) => branch.name),
    series: [
      { name: 'Appointments', data: top.map((branch) => branch.totalAppointments) },
      { name: 'Completed', data: top.map((branch) => branch.completed) },
    ],
  };
}

async function branchComparison(ctx) {
  const {
    plan, clinicIds, range, offsetMinutes,
  } = ctx;
  const { branches, totalNetRevenue } = await tools.getBranchStatistics({
    clinicIds, from: range.from, to: range.to, offsetMinutes,
  });
  const byAppointments = [...branches].sort((a, b) => b.totalAppointments - a.totalAppointments || b.revenue - a.revenue)[0] || null;
  const byRevenue = [...branches].sort((a, b) => b.revenue - a.revenue || b.totalAppointments - a.totalAppointments)[0] || null;
  const singleOrg = Boolean(plan.scope.singleOrg);
  let reply;
  if (singleOrg) {
    reply = branches.length
      ? `Organization scope for ${scopePhrase(plan)} between ${rangePhrase(range)} (${range.label}): ${branches[0].name} recorded ${fmtNum(branches[0].totalAppointments)} appointments (${fmtNum(branches[0].completed)} completed, ${fmtPct(branches[0].completionRate)} completion rate), ${fmtNum(branches[0].uniquePatients)} unique patients, ${fmtNum(branches[0].activeDoctors)} active doctors and ${fmtInr(branches[0].revenue)} net revenue.`
      : `No organizations are in scope for ${rangePhrase(range)}.`;
    if (plan.restricted && plan.note) reply = `${plan.note} ${reply}`;
  } else if (byAppointments) {
    reply = `Across ${branches.length} organization${branches.length === 1 ? '' : 's'} between ${rangePhrase(range)} (${range.label}), ${byAppointments.name} had the most appointments: ${fmtNum(byAppointments.totalAppointments)} (${fmtNum(byAppointments.completed)} completed, ${fmtPct(byAppointments.completionRate)} completion rate). ${byRevenue ? `${byRevenue.name} had the highest net revenue: ${fmtInr(byRevenue.revenue)}` : ''}${byAppointments.name === byRevenue?.name ? ' (leading both appointments and revenue)' : ''}. Total net revenue across all organizations in scope was ${fmtInr(totalNetRevenue)}.`;
  } else {
    reply = 'No approved organizations are available for comparison yet.';
  }
  const restricted = Boolean(ctx.restricted);
  return {
    intent: OPERATIONS.BRANCH_COMPARISON,
    reply,
    metrics: [
      metric('organizations', 'Organizations in scope', branches.length),
      metric('topAppointments', 'Most appointments', byAppointments?.totalAppointments || 0, 'number', { hint: byAppointments?.name }),
      metric('topRevenue', 'Highest net revenue', byRevenue?.revenue || 0, 'currency', { hint: byRevenue?.name }),
      metric('totalNetRevenue', 'Total net revenue', totalNetRevenue, 'currency'),
      metric('totalAppointments', 'Total appointments', branches.reduce((sum, b) => sum + b.totalAppointments, 0)),
    ],
    table: branchTable(branches, range),
    chart: branchChart(branches, 'Appointments by organization'),
    definitions: defsFor(['completed', 'cancellationRate', 'uniqueVisitedPatients', 'activeDoctor', 'revenueNet']),
    notes: [
      ...(plan.note ? [plan.note] : []),
      'Organization ranking uses gross counts by organization; patients and revenue are scoped to each organization separately.',
    ],
    restricted,
    suggestions: SUGGESTION_SETS.branch,
  };
}

async function organizationOverview(ctx) {
  const {
    plan, clinicIds, range, offsetMinutes,
  } = ctx;
  const [branchData, appts, patients, rev] = await Promise.all([
    tools.getBranchStatistics({
      clinicIds, from: range.from, to: range.to, offsetMinutes,
    }),
    tools.getAppointmentStatistics({ clinicIds, from: range.from, to: range.to }),
    tools.getPatientStatistics({
      clinicIds, from: range.from, to: range.to, offsetMinutes, allOrganizations: plan.scope.allOrganizations,
    }),
    tools.getRevenueStatistics({
      clinicIds, from: range.from, to: range.to, offsetMinutes,
    }),
  ]);
  const { branches } = branchData;
  const byAppointments = [...branches].sort((a, b) => b.totalAppointments - a.totalAppointments)[0] || null;
  const byRevenue = [...branches].sort((a, b) => b.revenue - a.revenue)[0] || null;
  const reply = `Organization overview for ${scopePhrase(plan)} between ${rangePhrase(range)} (${range.label}): ${branches.length} organization${branches.length === 1 ? '' : 's'} in scope, ${fmtNum(appts.total)} appointments (${fmtNum(appts.byStatus.completed)} completed, ${fmtPct(appts.completionRate)} completion rate), ${fmtNum(patients.uniqueVisited)} unique patients who completed a visit, ${fmtNum(patients.registeredNew)} new patient registrations and ${fmtInr(rev.netReceived)} net revenue received (${fmtInr(rev.pending.amount)} pending on invoices, not counted as received).${branches.length > 1 && byAppointments ? ` ${byAppointments.name} leads by appointments (${fmtNum(byAppointments.totalAppointments)})${byRevenue && byRevenue.clinicId !== byAppointments.clinicId ? ` and ${byRevenue.name} leads by net revenue (${fmtInr(byRevenue.revenue)})` : byRevenue ? ' and also by net revenue' : ''}.` : ''}`;
  return {
    intent: OPERATIONS.ORGANIZATION_OVERVIEW,
    reply,
    metrics: [
      metric('organizations', 'Organizations in scope', branches.length),
      metric('totalAppointments', 'Total appointments', appts.total),
      metric('completed', 'Completed', appts.byStatus.completed),
      metric('completionRate', 'Completion rate', appts.completionRate, 'percent'),
      metric('uniqueVisited', 'Unique patients who visited', patients.uniqueVisited),
      metric('netReceived', 'Net revenue received', rev.netReceived, 'currency'),
      metric('pending', 'Pending invoice balance', rev.pending.amount, 'currency', { hint: 'Not counted as received' }),
    ],
    table: branchTable(branches, range),
    chart: branchChart(branches, 'Appointments by organization'),
    definitions: defsFor(['completed', 'completionRate', 'uniqueVisitedPatients', 'registeredNew', 'revenueNet', 'pendingPayments']),
    notes: ['Only approved, active organizations are included in platform-wide totals.', ...(plan.note ? [plan.note] : [])],
    restricted: Boolean(ctx.restricted),
    suggestions: SUGGESTION_SETS.overview,
  };
}

/* --------------------------------- dispatch -------------------------------- */

const HANDLERS = {
  [OPERATIONS.APPOINTMENTS_SUMMARY]: appointmentsSummary,
  [OPERATIONS.APPOINTMENTS_TODAY]: (ctx) => appointmentsDay(ctx, OPERATIONS.APPOINTMENTS_TODAY),
  [OPERATIONS.APPOINTMENTS_TOMORROW]: (ctx) => appointmentsDay(ctx, OPERATIONS.APPOINTMENTS_TOMORROW),
  [OPERATIONS.APPOINTMENTS_COMPARISON]: appointmentsComparison,
  [OPERATIONS.APPOINTMENTS_TREND]: appointmentsTrend,
  [OPERATIONS.APPOINTMENTS_PEAK_DAY]: appointmentsPeakDay,
  [OPERATIONS.APPOINTMENTS_PEAK_MONTH]: appointmentsPeakMonth,
  [OPERATIONS.DOCTORS_PERFORMANCE]: doctorsPerformance,
  [OPERATIONS.DOCTORS_MOST_CANCELLED]: doctorsMostCancelled,
  [OPERATIONS.DOCTORS_ACTIVE]: doctorsActive,
  [OPERATIONS.APPOINTMENTS_BY_SPECIALIZATION]: specializationDemand,
  [OPERATIONS.PATIENTS_SUMMARY]: patientsSummary,
  [OPERATIONS.PATIENTS_DEMAND_DAYS]: patientsDemandDays,
  [OPERATIONS.PATIENTS_BY_DEPARTMENT]: patientsByDepartment,
  [OPERATIONS.PATIENTS_MONTHLY_GROWTH]: patientsMonthlyGrowth,
  [OPERATIONS.REVENUE_SUMMARY]: revenueSummary,
  [OPERATIONS.REVENUE_COMPARISON]: revenueComparison,
  [OPERATIONS.REVENUE_BY_DOCTOR]: revenueByDoctor,
  [OPERATIONS.REVENUE_TREND]: revenueTrend,
  [OPERATIONS.REVENUE_BY_SPECIALIZATION]: revenueBySpecialization,
  [OPERATIONS.BRANCH_COMPARISON]: branchComparison,
  [OPERATIONS.ORGANIZATION_OVERVIEW]: organizationOverview,
};

/* ------------------------- optional LLM phrasing polish -------------------- */

const NUMBER_RE = /\d[\d,]*(?:\.\d+)?/g;
function numberTokens(text) {
  return new Set((String(text || '').match(NUMBER_RE) || []).map((value) => value.replace(/,/g, '')));
}

/**
 * Optionally asks the configured LLM to phrase the deterministic answer more naturally.
 * The candidate is rejected unless every number it mentions already appears in the
 * deterministic findings, so the model can never introduce an invented figure.
 */
async function polishReply({ result, question, user }) {
  if (!isLlmConfigured()) return { reply: result.reply, llm: null, accepted: false };
  // Organization analytics data only leaves the server when the caller has expressly consented
  // to external AI processing under the current privacy notice (and the operator opted in).
  if (!hasActiveConsent(user, 'external_ai')) return { reply: result.reply, llm: null, accepted: false };
  const factsText = [
    result.reply,
    JSON.stringify(result.metrics || []),
    JSON.stringify(result.table?.rows?.slice(0, 10) || []),
    JSON.stringify(result.definitions || []),
  ].join('\n');
  const allowed = numberTokens(factsText);
  const completion = await provider.completeOrNull({
    system: 'You rewrite a hospital analytics summary in clear, warm English. Use ONLY the facts and numbers given. Never add, compute, round or remove any number. Never mention patients by name. Keep it under 120 words and keep the same meaning.',
    messages: [{
      role: 'user',
      content: `Question: ${question}\n\nVerified findings (use only these):\n${result.reply}`,
    }],
    maxTokens: 350,
    temperature: 0.2,
  });
  if (!completion || completion.error) {
    return { reply: result.reply, llm: completion || null, accepted: false };
  }
  const candidate = String(completion.text || '').replace(/\s+/g, ' ').trim();
  const candidateNumbers = [...numberTokens(candidate)];
  const valid = candidate.length >= 20 && candidate.length <= 1500
    && candidateNumbers.every((value) => allowed.has(value));
  if (!valid) return { reply: result.reply, llm: completion, accepted: false };
  return { reply: candidate, llm: completion, accepted: true };
}

/* --------------------------- fallback responses ---------------------------- */

function unsupportedResponse(question) {
  return {
    intent: 'unsupported',
    reply: `I could not map that question to a supported analytics report yet, and I will not guess numbers. I can answer questions about appointments (summary, today, tomorrow, monthly trend, comparisons, peak day or month), doctors (performance, most cancelled, active count), patients (unique visited, booked, new registrations, returning, demand days, by department, monthly growth), revenue (net received, UPI, pending, refunds, comparisons, by doctor or department, monthly trend) and organizations (only platform admins can compare organizations). Try rephrasing with one of the suggested questions.`,
    metrics: [],
    table: null,
    chart: null,
    definitions: [],
    notes: [],
    suggestions: ALL_SUGGESTIONS,
  };
}

function deniedResponse(plan) {
  return {
    intent: 'scope_denied',
    reply: plan.denied.message,
    metrics: [],
    table: null,
    chart: null,
    definitions: [],
    notes: ['No organization data was queried for this request.'],
    restricted: true,
    suggestions: ['Appointments summary this month', 'Revenue summary this month', 'Patients summary this month'],
  };
}

/* ---------------------------------- entry ---------------------------------- */

async function handle({
  user, question, conversationId, language, range, clinicId, req,
}) {
  const text = String(question || '').trim();
  if (!text) throw ApiError.badRequest('Ask a question');
  const conversation = await convo.loadOwnedConversation({ user, scope: 'analytics', conversationId });
  const plan = await planAnalyticsQuery({
    text, user, requestedRange: range, requestedClinicId: clinicId,
  });
  const lang = detectLanguage(text, language);
  conversation.language = lang;
  convo.appendMessage(conversation, { role: 'user', text });

  let result;
  let operation = plan.operation;
  let rangeOutValue = plan.range ? rangeOut(plan.range, plan.offsetMinutes) : null;
  let comparisonOut;
  if (plan.denied) {
    result = deniedResponse(plan);
    operation = null;
  } else if (!plan.allowed || !HANDLERS[operation]) {
    result = unsupportedResponse(text);
    operation = null;
  } else {
    const offsetMinutes = plan.offsetMinutes;
    const ctx = {
      plan,
      user,
      question: text,
      lang,
      clinicIds: plan.scope.clinicIds,
      range: plan.range,
      comparisonRange: plan.comparisonRange,
      offsetMinutes,
      restricted: plan.restricted,
      req,
    };
    const built = await HANDLERS[operation](ctx);
    result = {
      ...built,
      range: rangeOutValue,
      ...(plan.comparisonRange && { comparisonRange: rangeOut(plan.comparisonRange, offsetMinutes) }),
      restricted: Boolean(plan.restricted || built.restricted),
    };
    comparisonOut = result.comparisonRange;
    if (plan.note) {
      const notes = result.notes || [];
      if (!notes.includes(plan.note)) result.notes = [plan.note, ...notes];
    }
  }

  const polished = await polishReply({ result, question: text, user });
  const llmAccepted = Boolean(polished.accepted && polished.llm && !polished.llm.error);
  const reply = polished.reply || result.reply;
  const suggestions = result.suggestions?.length ? result.suggestions : ALL_SUGGESTIONS;
  const response = {
    conversationId: String(conversation._id),
    scope: 'analytics',
    intent: result.intent,
    operation: operation || null,
    language: lang,
    reply,
    range: rangeOutValue,
    ...(comparisonOut && { rangeComparison: comparisonOut, comparisonRange: comparisonOut }),
    metrics: result.metrics || [],
    ...(result.table && { table: result.table }),
    ...(result.chart && { chart: result.chart }),
    definitions: result.definitions || [],
    notes: result.notes || [],
    restricted: Boolean(result.restricted),
    defaultedRange: Boolean(plan.defaultedRange),
    suggestions,
    provider: llmAccepted ? polished.llm.provider : 'rules',
    llmUsed: llmAccepted,
  };

  convo.appendMessage(conversation, {
    role: 'assistant',
    text: reply,
    intent: result.intent,
    data: {
      metrics: response.metrics,
      definitions: response.definitions,
      notes: response.notes,
      restricted: response.restricted,
      range: response.range,
      ...(response.comparisonRange && { comparisonRange: response.comparisonRange }),
      ...(response.table && { table: response.table }),
      ...(response.chart && { chart: response.chart }),
      suggestions,
    },
  });
  convo.recordUsage(conversation, {
    llm: polished.llm
      ? (llmAccepted ? polished.llm : (polished.llm.error ? polished.llm : undefined))
      : undefined,
  });
  await convo.saveConversation(conversation);

  await audit(req, 'ai.analytics_query', 'AiConversation', conversation._id, {
    metadata: {
      operation: operation || null,
      intent: result.intent,
      dateFrom: plan.range?.from || null,
      dateTo: plan.range?.to || null,
      scope: plan.scope.singleOrg ? 'single_organization' : 'all_organizations',
      clinicId: plan.scope.singleOrg ? String(plan.scope.singleOrg._id) : null,
      clinicCount: plan.scope.clinics.length,
      restricted: response.restricted,
      denied: plan.denied ? plan.denied.code : null,
      language: lang,
    },
  });

  return response;
}

module.exports = {
  handle,
  ALL_SUGGESTIONS,
  _internal: {
    HANDLERS, polishReply, numberTokens, fmtNum, fmtInr, fmtPct,
  },
};
