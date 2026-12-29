import { useMemo, useState } from 'react';
import {
  Building2, CalendarClock, CalendarDays, CheckCheck, CreditCard, Filter, Pill, Receipt, RefreshCw,
  ScrollText, ShieldCheck, Stethoscope, UserRound, X,
} from 'lucide-react';
import { useRealtime } from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import {
  ROLE_LABEL, ROLE_TONE, dateStrOf, formatDate, formatTime, timeAgo,
} from '../lib/format';
import {
  Badge, Button, EmptyState, ErrorState, Field, Pagination, Select, SkeletonRows, cx,
} from '../components/ui';

const ACTION_OPTIONS = [
  {
    group: 'Appointments',
    actions: [
      ['appointment.booked', 'Appointment booked'],
      ['appointment.walk_in', 'Walk-in added'],
      ['appointment.rescheduled', 'Appointment rescheduled'],
      ['appointment.cancelled', 'Appointment cancelled'],
      ['appointment.checked_in', 'Patient checked in'],
      ['appointment.started', 'Consultation started'],
      ['appointment.completed', 'Visit completed'],
      ['appointment.no_show', 'Marked no-show'],
      ['appointment.claimed_from_waitlist', 'Waitlist slot claimed'],
    ],
  },
  {
    group: 'Clinical records',
    actions: [
      ['consultation.created', 'Consultation created'],
      ['consultation.updated', 'Consultation updated'],
      ['consultation.viewed', 'Consultation viewed'],
      ['prescription.issued', 'Prescription issued'],
      ['prescription.edited', 'Prescription edited'],
      ['prescription.revoked', 'Prescription revoked'],
      ['prescription.viewed', 'Prescription viewed'],
      ['prescription.pdf_downloaded', 'Prescription PDF downloaded'],
      ['consultation.list_viewed', 'Consultation list viewed'],
      ['prescription.list_viewed', 'Prescription list viewed'],
    ],
  },
  {
    group: 'Billing & payments',
    actions: [
      ['invoice.auto_created', 'Invoice auto-created for appointment'],
      ['invoice.created', 'Invoice created'],
      ['invoice.updated', 'Invoice updated'],
      ['invoice.finalized', 'Invoice finalized'],
      ['invoice.refunded', 'Invoice refunded'],
      ['invoice.pdf_downloaded', 'Invoice PDF downloaded'],
      ['billing.cash_recorded', 'Cash / manual payment recorded'],
      ['billing.payment_received', 'Payment received'],
      ['payment.order_created', 'Razorpay order created'],
      ['payment.verified', 'Razorpay payment verified'],
      ['payment.signature_invalid', 'Razorpay signature invalid'],
      ['payment.webhook_failed', 'Razorpay webhook failed'],
    ],
  },
  {
    group: 'Organizations',
    actions: [
      ['organization.registered', 'Organization registered'],
      ['organization.approved', 'Organization approved'],
      ['organization.rejected', 'Organization rejected'],
      ['organization.profile_updated', 'Organization profile updated'],
    ],
  },
  {
    group: 'Scheduling',
    actions: [
      ['availability.updated', 'Weekly hours updated'],
      ['availability.removed', 'Working hours removed'],
      ['leave.created', 'Time off added'],
    ],
  },
  {
    group: 'People & access',
    actions: [
      ['permission.doctor_created', 'Doctor created'],
      ['permission.staff_created', 'Staff created'],
      ['permission.user_updated', 'Account updated'],
      ['doctor.updated', 'Doctor profile updated'],
      ['patient.registered', 'Patient registered'],
      ['patient.profile_updated', 'Patient profile updated'],
      ['patient.history_viewed', 'Patient history viewed'],
    ],
  },
  {
    group: 'Clinics',
    actions: [
      ['clinic.created', 'Clinic created'],
      ['clinic.updated', 'Clinic updated'],
    ],
  },
];

const GROUP_META = {
  appointment: { icon: CalendarDays, tone: 'teal' },
  consultation: { icon: Stethoscope, tone: 'blue' },
  prescription: { icon: Pill, tone: 'amber' },
  permission: { icon: ShieldCheck, tone: 'violet' },
  availability: { icon: CalendarClock, tone: 'sky' },
  leave: { icon: CalendarClock, tone: 'sky' },
  doctor: { icon: Stethoscope, tone: 'violet' },
  patient: { icon: UserRound, tone: 'teal' },
  clinic: { icon: Building2, tone: 'green' },
  organization: { icon: Building2, tone: 'green' },
  invoice: { icon: Receipt, tone: 'amber' },
  billing: { icon: Receipt, tone: 'green' },
  payment: { icon: CreditCard, tone: 'blue' },
};

function actionText(action = '') {
  const [group, ...rest] = action.split('.');
  if (!group) return action;
  const prefix = group.charAt(0).toUpperCase() + group.slice(1);
  const remainder = rest.join(' ').replace(/_/g, ' ');
  return remainder ? `${prefix} · ${remainder}` : prefix;
}

function shortId(value) {
  if (!value) return null;
  const text = String(value);
  return text.length > 10 ? `${text.slice(0, 6)}…${text.slice(-3)}` : text;
}

function metadataEntries(metadata) {
  if (!metadata || typeof metadata !== 'object') return [];
  return Object.entries(metadata).filter(([, value]) => value !== null && value !== undefined && value !== '');
}

function metadataValue(value) {
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export default function AdminAudit() {
  const { tick, connected } = useRealtime();
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);

  const path = useMemo(() => {
    const params = new URLSearchParams();
    params.set('limit', '20');
    params.set('page', String(page));
    if (action) params.set('action', action);
    return `/admin/audit-logs?${params.toString()}`;
  }, [action, page]);

  const logsRes = useResource(path, { tick });
  const logs = logsRes.data || [];

  const grouped = useMemo(() => {
    const sections = [];
    for (const entry of logs) {
      const day = dateStrOf(entry.createdAt);
      const last = sections[sections.length - 1];
      if (last && last.day === day) last.items.push(entry);
      else sections.push({ day, items: [entry] });
    }
    return sections;
  }, [logs]);

  const changeAction = (value) => {
    setAction(value);
    setPage(1);
  };

  return (
    <div className="audit-page stack-lg">
      <section className="card card-pad audit-hero">
        <div className="audit-hero-main">
          <span className="audit-hero-icon"><ScrollText size={26} aria-hidden="true" /></span>
          <div>
            <span className="eyebrow"><ShieldCheck size={13} aria-hidden="true" /> Accountability</span>
            <h2>Every sensitive action is recorded</h2>
            <p>
              Bookings, clinical record access, prescriptions, schedule changes and permission updates are logged
              with who did what and when. Entries only hold identifiers and field names — never clinical content.
            </p>
          </div>
        </div>
        <Badge tone={connected ? 'green' : 'amber'} dot>{connected ? 'Live feed' : 'Reconnecting…'}</Badge>
      </section>

      <section className="card toolbar-card">
        <div className="toolbar-row">
          <div className="audit-filter">
            <span className="audit-filter-icon"><Filter size={16} aria-hidden="true" /></span>
            <Field label="Action type" className="filter-field filter-field-wide">
              <Select
                value={action}
                aria-label="Filter by action"
                onChange={(event) => changeAction(event.target.value)}
              >
                <option value="">All actions</option>
                {ACTION_OPTIONS.map((group) => (
                  <optgroup key={group.group} label={group.group}>
                    {group.actions.map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </Field>
            {action && (
              <Button variant="ghost" size="sm" icon={X} onClick={() => changeAction('')}>Clear</Button>
            )}
          </div>
          <Button
            variant="secondary"
            size="sm"
            icon={RefreshCw}
            className={cx(logsRes.refreshing && 'is-spinning')}
            onClick={logsRes.reload}
          >
            Refresh
          </Button>
        </div>
      </section>

      {logsRes.error && !logsRes.data ? (
        <div className="card card-pad">
          <ErrorState message={logsRes.error} onRetry={logsRes.reload} />
        </div>
      ) : logsRes.loading && !logsRes.data ? (
        <div className="card card-pad"><SkeletonRows rows={7} /></div>
      ) : logs.length === 0 ? (
        <div className="card card-pad">
          <EmptyState
            icon={ScrollText}
            title={action ? 'No entries for this action yet' : 'No activity recorded yet'}
            description={action
              ? 'Try a different action type or clear the filter to see the full trail.'
              : 'As soon as people start booking, consulting and managing the clinic, their actions will show up here.'}
            action={action ? <Button variant="secondary" icon={X} onClick={() => changeAction('')}>Clear filter</Button> : null}
          />
        </div>
      ) : (
        <div className={cx('audit-stream', logsRes.refreshing && 'is-refreshing')}>
          {grouped.map((section) => (
            <section className="audit-day" key={section.day}>
              <div className="audit-day-head">
                <span className="audit-day-label">{formatDate(section.day, { weekday: true, year: true })}</span>
                <span className="audit-day-count">{section.items.length} {section.items.length === 1 ? 'event' : 'events'}</span>
              </div>
              <ol className="audit-list">
                {section.items.map((entry) => {
                  const group = entry.action?.split('.')[0] || '';
                  const meta = GROUP_META[group] || { icon: ScrollText, tone: 'slate' };
                  const Icon = meta.icon;
                  const metadata = metadataEntries(entry.metadata);
                  return (
                    <li className={cx('card audit-item', `audit-${meta.tone}`)} key={entry._id}>
                      <div className="audit-time">
                        <strong>{formatTime(entry.createdAt)}</strong>
                        <small>{timeAgo(entry.createdAt)}</small>
                      </div>
                      <span className={cx('audit-icon', `badge-${meta.tone}`)}>
                        <Icon size={18} aria-hidden="true" />
                      </span>
                      <div className="audit-copy">
                        <div className="audit-title-row">
                          <strong>{actionText(entry.action)}</strong>
                          <span className="audit-action-code">{entry.action}</span>
                        </div>
                        <div className="audit-meta-row">
                          <Badge tone={ROLE_TONE[entry.actorRole] || 'slate'}>
                            {ROLE_LABEL[entry.actorRole] || entry.actorRole || 'System'}
                          </Badge>
                          <span className="audit-entity">
                            {entry.entityType}
                            {entry.entityId && <code title={entry.entityId}>{shortId(entry.entityId)}</code>}
                          </span>
                          {entry.patient && (
                            <span className="audit-entity">
                              Patient <code title={entry.patient}>{shortId(entry.patient)}</code>
                            </span>
                          )}
                          {entry.actor && (
                            <span className="audit-entity">
                              Actor <code title={entry.actor}>{shortId(entry.actor)}</code>
                            </span>
                          )}
                        </div>
                        {metadata.length > 0 && (
                          <div className="audit-chips">
                            {metadata.map(([key, value]) => (
                              <span className="audit-chip" key={key}>
                                <small>{key}</small>
                                {metadataValue(value)}
                              </span>
                            ))}
                          </div>
                        )}
                        {entry.ip && <span className="audit-ip">IP {entry.ip}</span>}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      )}

      {logsRes.meta && logsRes.data && logsRes.meta.total > 0 && (
        <div className="card pagination-card">
          <div className="audit-total">
            <CheckCheck size={15} aria-hidden="true" />
            <span>{logsRes.meta.total} audit {logsRes.meta.total === 1 ? 'entry' : 'entries'}{action ? ` for ${action}` : ''}</span>
          </div>
          <Pagination meta={logsRes.meta} onPage={setPage} loading={logsRes.refreshing} />
        </div>
      )}
    </div>
  );
}
