const Clinic = require('../../models/Clinic');
const ApiError = require('../../utils/apiError');
const { requireApprovedOrg } = require('../../services/accessService');
const {
  presetRange, previousRange, parseDateExpression, rangeFromRequest, finishRange, formatDateLabel,
} = require('./dateRangeService');

/**
 * Natural-language understanding + validation for the admin analytics assistant.
 *
 * Security model:
 *  - The model (or rule engine) only ever chooses an OPERATION from the allowlist below and a
 *    date range. It never writes a database query. Every operation is a fixed, parameterised
 *    aggregation in tools/analyticsTools.js.
 *  - Organization scope is resolved from the authenticated user on the server. Organization
 *    admins can never select another organization, and super admins are the only role that
 *    can run multi-organization comparisons.
 */

const OPERATIONS = {
  APPOINTMENTS_SUMMARY: 'appointments_summary',
  APPOINTMENTS_TODAY: 'appointments_today',
  APPOINTMENTS_TOMORROW: 'appointments_tomorrow',
  APPOINTMENTS_COMPARISON: 'appointments_comparison',
  APPOINTMENTS_TREND: 'appointments_monthly_trend',
  APPOINTMENTS_PEAK_DAY: 'appointments_peak_day',
  APPOINTMENTS_PEAK_MONTH: 'appointments_peak_month',
  DOCTORS_PERFORMANCE: 'doctors_performance',
  DOCTORS_MOST_CANCELLED: 'doctors_most_cancelled',
  DOCTORS_ACTIVE: 'doctors_active_count',
  APPOINTMENTS_BY_SPECIALIZATION: 'appointments_by_specialization',
  PATIENTS_SUMMARY: 'patients_summary',
  PATIENTS_DEMAND_DAYS: 'patients_demand_days',
  PATIENTS_BY_DEPARTMENT: 'patients_by_department',
  PATIENTS_MONTHLY_GROWTH: 'patients_monthly_growth',
  REVENUE_SUMMARY: 'revenue_summary',
  REVENUE_COMPARISON: 'revenue_comparison',
  REVENUE_BY_DOCTOR: 'revenue_by_doctor',
  REVENUE_TREND: 'revenue_monthly_trend',
  REVENUE_BY_SPECIALIZATION: 'revenue_by_specialization',
  BRANCH_COMPARISON: 'branches_comparison',
  ORGANIZATION_OVERVIEW: 'organization_overview',
};

const ALLOWED_OPERATIONS = new Set(Object.values(OPERATIONS));

// Operations whose natural default reporting window is not "this month".
const DEFAULT_PRESET = {
  [OPERATIONS.APPOINTMENTS_TREND]: 'last_6_months',
  [OPERATIONS.REVENUE_TREND]: 'last_6_months',
  [OPERATIONS.PATIENTS_MONTHLY_GROWTH]: 'last_6_months',
  [OPERATIONS.APPOINTMENTS_PEAK_MONTH]: 'last_12_months',
};

const DEFAULT_PRESET_LABEL = {
  last_6_months: 'the last 6 months',
  last_12_months: 'the last 12 months',
  this_month: 'this month',
};

const RE = {
  appointment: /\b(appointments?|bookings?|booked|opd)\b|अपॉइंटमेंट/i,
  patient: /\b(patients?|registrations?|registered|footfall|visits?)\b|मरीज़|मरीज|रोगी/i,
  doctor: /\b(doctors?|physicians?|dr\.?)\b|डॉक्टर/i,
  revenue: /\b(revenue|income|collections?|collected|earnings?|earn(ed|s|ing)?|money|billing|billings|receipts?|payments?|upi|outstanding|paisa|kamai)\b|राजस्व|आय|कमाई|भुगतान/i,
  department: /\b(departments?|speciali[sz]ations?|specialt(y|ies)|specialities|disciplines?)\b|विभाग|विशेषज्ञता/i,
  branch: /\b(branch(es)?|organi[sz]ations?|hospitals?|clinics?|centres?|centers?)\b|शाखा|संस्थान|अस्पताल|क्लिनिक/i,
  compareStrong: /\b(compare|comparison|compared|versus|vs\.?|higher|lower|more than|less than|increase[ds]?|decrease[ds]?|growth|grew|grow|decline[ds]?|change[ds]?|than (the )?(last|previous|prev))\b|badha|badhi|zyada|kam ho|कम|ज़्यादा|ज्यादा|तुलना|बढ़|घट/i,
  trend: /\b(trends?|over time|monthly|month-wise|month wise|per month|month by month|last \d+ months?|last (six|twelve) months?|\d+ months?|6 months|12 months|history|महीने|मासिक|ट्रेंड)\b/i,
  highest: /\b(highest|most|busiest|peak|top|best|which|who|maximum|max|leading|largest|greatest)\b|सबसे|कौन|अधिकतम/i,
  month: /\b(months?|monthly)\b|महीन|महिन/i,
  day: /\b(days?|weekdays?|day of (the )?week)\b|दिन|दिनों/i,
  demand: /\b(demand|rush|footfall|busiest|busy|peak|crowd)\b|भीड़|मांग/i,
  cancel: /\b(cancel+ed|cancel+ations?|cancel+ing|cancel|no[-\s]?shows?)\b|रद्द|कैंसिल/i,
  completed: /\b(completed|complete|completion|finished|done)\b|पूर्ण|पूरा/i,
  active: /\b(active|how many|total|number of|count|kitne)\b|कितने|सक्रिय/i,
  overview: /\b(overview|summary|snapshot|performance|report|dashboard|health|situation|position|status)\b|सारांश|ओवरव्यू|रिपोर्ट/i,
  departmentRevenue: /\b(revenue|income|collections?|collected|earnings?|earn\w*|money|kamai|paisa)\b|राजस्व|आय|कमाई/i,
  helpOnly: /^(help|what can i ask|what can you do|how (do|can) i use|examples?|questions?|madad|kaise puchu|kya puch sakta)\b|मदद|क्या पूछ/i,
};

const has = (text, re) => re.test(text);

/** Picks exactly one allowlisted operation from free text. Returns null when nothing matches. */
function detectOperation(text) {
  const raw = String(text || '');
  if (!raw.trim() || RE.helpOnly.test(raw.trim())) return null;

  const appt = has(raw, RE.appointment);
  const patient = has(raw, RE.patient);
  const doctor = has(raw, RE.doctor);
  const revenue = has(raw, RE.revenue);
  const dept = has(raw, RE.department);
  const branch = has(raw, RE.branch);
  const trend = has(raw, RE.trend);
  const highest = has(raw, RE.highest);
  const monthWord = has(raw, RE.month);
  const dayWord = has(raw, RE.day);
  const compare = has(raw, RE.compareStrong);
  const completedAndCancelled = has(raw, RE.completed) && has(raw, RE.cancel);

  /* E. Organization / branch analytics */
  if (branch) {
    const asksOverview = has(raw, RE.overview) && !has(raw, RE.compareStrong) && !highest
      && !(revenue && (trend || compare));
    if (asksOverview) return OPERATIONS.ORGANIZATION_OVERVIEW;
    const branchCompare = highest || compare || has(raw, /\b(revenue|appointments?|collections?|income|performance|workload|patients?|rank|ranking|table|list|all)\b/i);
    if (branchCompare) return OPERATIONS.BRANCH_COMPARISON;
    if (has(raw, RE.overview)) return OPERATIONS.ORGANIZATION_OVERVIEW;
  }

  /* D. Revenue analytics (most specific first) */
  if (revenue) {
    if (dept && !appt && !patient) return OPERATIONS.REVENUE_BY_SPECIALIZATION;
    if (doctor && !patient) return OPERATIONS.REVENUE_BY_DOCTOR;
    if (compare && !has(raw, RE.trend)) return OPERATIONS.REVENUE_COMPARISON;
    if (compare && has(raw, /\b(vs|versus|compared|than)\b|तुलना/i) && !trend) return OPERATIONS.REVENUE_COMPARISON;
    if (trend || (highest && monthWord)) return OPERATIONS.REVENUE_TREND;
    return OPERATIONS.REVENUE_SUMMARY;
  }

  /* C. Patient analytics */
  if (patient) {
    if (dept) return OPERATIONS.PATIENTS_BY_DEPARTMENT;
    if (dayWord && (highest || has(raw, RE.demand) || has(raw, /\b(patients?|visits?|rush|demand)\b[\s\S]*\b(days?|weekdays?)\b/i))) {
      return OPERATIONS.PATIENTS_DEMAND_DAYS;
    }
    if (has(raw, RE.demand) && dayWord) return OPERATIONS.PATIENTS_DEMAND_DAYS;
    if (trend || (highest && monthWord)) return OPERATIONS.PATIENTS_MONTHLY_GROWTH;
    return OPERATIONS.PATIENTS_SUMMARY;
  }

  /* B. Doctor analytics */
  if (doctor) {
    if (has(raw, RE.cancel)) return OPERATIONS.DOCTORS_MOST_CANCELLED;
    const perfWords = /\b(performance|performing|completed|complete|workload|workloads|work\s*load|busy|busiest|load|appointments?|compare|comparison|vs|versus|most|highest|top|which|who|per doctor|by doctor|stats?|statistics|summary|report|see|show|list)\b|प्रदर्शन|काम|तुलना/i;
    if (perfWords.test(raw)) return OPERATIONS.DOCTORS_PERFORMANCE;
    if (has(raw, RE.active)) return OPERATIONS.DOCTORS_ACTIVE;
    // "active doctors" without "how many" is still a count question
    if (/\bactive\b|सक्रिय/i.test(raw)) return OPERATIONS.DOCTORS_ACTIVE;
    return OPERATIONS.DOCTORS_PERFORMANCE;
  }

  /* A/B. Cross-cutting appointment questions that name no explicit doctor */
  if (highest && dept) return OPERATIONS.APPOINTMENTS_BY_SPECIALIZATION;
  if (dept && (appt || has(raw, RE.demand) || highest)) return OPERATIONS.APPOINTMENTS_BY_SPECIALIZATION;
  if ((has(raw, /\b(completed|complete)\b/i) && highest && !compare) || (highest && has(raw, /\b(workloads?|work\s*load|busiest doctor|busy doctor)\b/i))) {
    return OPERATIONS.DOCTORS_PERFORMANCE;
  }
  if (appt) {
    if (has(raw, /\b(today|aaj)\b|आज/i) && !compare && !trend) return OPERATIONS.APPOINTMENTS_TODAY;
    if (/\b(tomorrow|aane\s+wala\s+kal|agle\s+din)\b|अगले\s*दिन/i.test(raw) && !compare && !trend) return OPERATIONS.APPOINTMENTS_TOMORROW;
    if (dayWord && (highest || has(raw, /\b(highest|most|busiest|which day|peak|top)\b/i))) return OPERATIONS.APPOINTMENTS_PEAK_DAY;
    if (compare && !completedAndCancelled) return OPERATIONS.APPOINTMENTS_COMPARISON;
    if (trend) return OPERATIONS.APPOINTMENTS_TREND;
    if (highest && monthWord) return OPERATIONS.APPOINTMENTS_PEAK_MONTH;
    return OPERATIONS.APPOINTMENTS_SUMMARY;
  }

  // Questions with no domain noun: only the comparison / trends / peak forms are safe to map.
  if (compare && !patient && !doctor) return OPERATIONS.APPOINTMENTS_COMPARISON;
  if (trend && !patient && !doctor) return OPERATIONS.APPOINTMENTS_TREND;
  if (dayWord && highest) return OPERATIONS.APPOINTMENTS_PEAK_DAY;
  if (monthWord && highest) return OPERATIONS.APPOINTMENTS_PEAK_MONTH;
  return null;
}

/* ------------------------------ scope resolution --------------------------- */

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function mentionedOrganizations(text, { excludeId = null } = {}) {
  const raw = String(text || '').toLowerCase();
  if (raw.trim().length < 4) return [];
  const filter = { approvalStatus: 'approved', isActive: true };
  if (excludeId) filter._id = { $ne: excludeId };
  const clinics = await Clinic.find(filter).select('name city utcOffsetMinutes').lean();
  const matched = clinics.filter((clinic) => {
    const name = String(clinic.name || '').toLowerCase().trim();
    if (!name || name.length < 3) return false;
    return new RegExp(`(^|[^a-z0-9])${escapeRegex(name)}([^a-z0-9]|$)`, 'i').test(raw);
  });
  return matched.sort((a, b) => b.name.length - a.name.length);
}

async function resolveScope({ user, text, requestedClinicId }) {
  if (user.role === 'org_admin') {
    const org = await requireApprovedOrg(user);
    if (requestedClinicId && String(requestedClinicId) !== String(org._id)) {
      throw ApiError.forbidden('Organization admins can only view analytics for their own organization');
    }
    const others = await mentionedOrganizations(text, { excludeId: org._id });
    return {
      clinics: [org],
      clinicIds: [org._id],
      offsetMinutes: org.utcOffsetMinutes ?? 330,
      allOrganizations: false,
      singleOrg: org,
      otherOrgMentioned: others[0] || null,
    };
  }

  // Platform (super) admin: optional single-organization filter, otherwise all approved orgs.
  let org = null;
  if (requestedClinicId) {
    org = await Clinic.findById(requestedClinicId);
    if (!org) throw ApiError.notFound('Organization');
  } else {
    const mentioned = await mentionedOrganizations(text);
    org = mentioned[0] || null;
  }
  if (org) {
    return {
      clinics: [org],
      clinicIds: [org._id],
      offsetMinutes: org.utcOffsetMinutes ?? 330,
      allOrganizations: false,
      singleOrg: org,
      otherOrgMentioned: null,
    };
  }
  const clinics = await Clinic.find({ approvalStatus: 'approved', isActive: true })
    .select('_id name city utcOffsetMinutes').lean();
  return {
    clinics,
    clinicIds: clinics.map((clinic) => clinic._id),
    offsetMinutes: 330,
    allOrganizations: true,
    singleOrg: null,
    otherOrgMentioned: null,
  };
}

/* --------------------------------- planning -------------------------------- */

function defaultPresetFor(operation) {
  return DEFAULT_PRESET[operation] || 'this_month';
}

/**
 * Builds the validated analytics plan for one question.
 * Throws ApiError(403) when an org admin asks about another organization and 400 on bad input.
 */
async function planAnalyticsQuery({
  text, user, requestedRange, requestedClinicId, now = new Date(),
}) {
  const question = String(text || '').trim();
  const operation = detectOperation(question);
  const scope = await resolveScope({ user, text: question, requestedClinicId });
  const offsetMinutes = scope.offsetMinutes;

  const basePlan = {
    question,
    operation,
    allowed: ALLOWED_OPERATIONS.has(operation),
    scope,
    offsetMinutes,
    now,
    range: null,
    comparisonRange: null,
    defaultedRange: false,
    restricted: false,
    note: null,
  };

  // Organization admins may never see another organization's data — refuse before touching data.
  if (scope.otherOrgMentioned) {
    return {
      ...basePlan,
      denied: {
        code: 'CROSS_ORG_FORBIDDEN',
        otherOrgName: scope.otherOrgMentioned.name,
        message: `${user.role === 'org_admin' ? 'Organization admins' : 'This account'} can only view analytics for ${scope.singleOrg?.name || 'their own organization'}. Cross-organization analytics are available only to a platform administrator.`,
      },
    };
  }

  if (!ALLOWED_OPERATIONS.has(operation)) return basePlan;

  // Date range: explicit request > date phrase in the question > operation default.
  let range = null;
  let defaulted = false;
  if (requestedRange && (requestedRange.preset || requestedRange.from || requestedRange.to)) {
    range = rangeFromRequest(requestedRange, { offsetMinutes, now });
  }
  if (!range) {
    const parsed = parseDateExpression(question, { offsetMinutes, now });
    if (parsed) {
      // Guard explicit two-date phrasing against reversed / oversized ranges.
      if (parsed.from && parsed.to) {
        if (parsed.from > parsed.to) throw ApiError.badRequest('The start date must be on or before the end date');
        range = parsed;
      }
    }
  }
  if (!range) {
    defaulted = true;
    range = presetRange(defaultPresetFor(operation), { offsetMinutes, now });
  }

  // "today" and "tomorrow" appointment questions always mean those single clinic-local days.
  if (operation === OPERATIONS.APPOINTMENTS_TODAY) {
    range = presetRange('today', { offsetMinutes, now });
    defaulted = false;
  }
  if (operation === OPERATIONS.APPOINTMENTS_TOMORROW) {
    range = presetRange('tomorrow', { offsetMinutes, now });
    defaulted = false;
  }
  // Comparisons always compare against the immediately preceding period of equal length.
  let comparisonRange = null;
  if (operation === OPERATIONS.APPOINTMENTS_COMPARISON || operation === OPERATIONS.REVENUE_COMPARISON) {
    const previous = previousRange(range.from, range.to);
    comparisonRange = {
      from: previous.from,
      to: previous.to,
      label: previous.from === previous.to
        ? formatDateLabel(previous.from)
        : `${formatDateLabel(previous.from)} – ${formatDateLabel(previous.to)}`,
    };
  }

  // Organization admins asking for a multi-organization comparison get their own organization
  // with an explicit explanation instead of other organizations' numbers.
  let restricted = false;
  let note = null;
  if (operation === OPERATIONS.BRANCH_COMPARISON && !scope.allOrganizations) {
    if (user.role === 'org_admin') {
      restricted = true;
      note = `As an organization admin you can only see ${scope.singleOrg?.name || 'your own organization'}. Comparing multiple organizations is available only to a platform administrator, so the table below shows your organization only.`;
    } else {
      note = `Only one organization (${scope.singleOrg?.name}) is in scope, so the table below shows just that organization. Ask without an organization name (or as a platform admin) to compare all organizations.`;
    }
  }
  if (defaulted) {
    note = [note, `No date range was mentioned, so I used ${DEFAULT_PRESET_LABEL[defaultPresetFor(operation)] || defaultPresetFor(operation)}.`].filter(Boolean).join(' ');
  }

  return {
    ...basePlan,
    denied: null,
    range: {
      from: range.from, to: range.to, label: range.label, preset: range.preset,
    },
    comparisonRange: comparisonRange
      ? { from: comparisonRange.from, to: comparisonRange.to, label: comparisonRange.label, preset: 'previous_period' }
      : null,
    defaultedRange: defaulted,
    restricted,
    note,
  };
}

module.exports = {
  OPERATIONS,
  ALLOWED_OPERATIONS,
  detectOperation,
  planAnalyticsQuery,
  resolveScope,
  _internal: { finishRange, mentionedOrganizations },
};
