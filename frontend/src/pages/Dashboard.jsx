import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity, AlarmClock, ArrowRight, ArrowUpRight, BarChart3, BadgeCheck, Banknote, Bell, Building2,
  CalendarCheck2, CalendarClock, CalendarDays, CalendarPlus, CheckCircle2, ChevronRight, Clock3,
  ConciergeBell, CreditCard, FileHeart, FileText, HeartPulse, Hourglass, ListOrdered, MapPinned, Pill,
  Plus, Receipt, ShieldCheck, Sparkles, Stethoscope, Ticket, TrendingUp, UserPlus, UsersRound, Wallet,
  XCircle,
} from 'lucide-react';
import { api, queryString } from '../api';
import {
  useAuth, useRealtime, useToast,
} from '../context/AppProviders';
import { useNow, useResource } from '../hooks/useResource';
import { useSavedLocation } from '../hooks/useGeo';
import {
  MONTHS, ORG_TYPE_LABEL, PAYMENT_METHOD_LABEL, ROLE_LABEL, WEEKDAYS, ageFromDob, countdownLabel, dateStrOf,
  formatDate, formatDateTime, formatDistance, formatDuration, formatINR, formatTime, istParts, relativeDay,
  timeAgo, todayStr,
} from '../lib/format';
import {
  AnimatedNumber, Avatar, Badge, Button, EmptyState, ErrorState, Segmented, Skeleton,
  SkeletonRows, StatCard, StatusBadge, cx,
} from '../components/ui';
import { QueueToken, RescheduleModal, CancelModal } from '../components/AppointmentBits';
import { ConsultationWorkspace } from '../components/ConsultationWorkspace';
import {
  BarChart, DonutChart, Legend, TrendChart,
} from '../components/charts';

function greeting() {
  const hour = istParts().hh;
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function elapsedClock(startedAt, now) {
  if (!startedAt) return '00:00';
  const seconds = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

function PanelHeader({ title, subtitle, icon: Icon, action }) {
  return (
    <div className="card-head">
      <div className="card-head-title">
        {Icon && <span className="card-head-icon"><Icon size={17} aria-hidden="true" /></span>}
        <div>
          <h3>{title}</h3>
          {subtitle && <p className="card-sub">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

/* ========================================================================== */
/*                             PATIENT OVERVIEW                               */
/* ========================================================================== */

export function PatientOverview() {
  const {
    user,
  } = useAuth();
  const {
    tick,
  } = useRealtime();
  const toast = useToast();
  const navigate = useNavigate();

  const appointments = useResource('/appointments?scope=upcoming&limit=5', { tick });
  const history = useResource('/patients/me/history', { tick });
  const waitlist = useResource('/waitlist?limit=20', { tick });
  const doctorsRes = useResource('/doctors?limit=100', { tick });
  const pendingInvoices = useResource('/invoices?scope=pending&limit=4', { tick });
  const paymentsRes = useResource('/payments?limit=4', { tick });
  const [savedLocation] = useSavedLocation();
  const nearbyRes = useResource(
    savedLocation
      ? `/discover/organizations${queryString({ lat: savedLocation.lat, lng: savedLocation.lng, radiusKm: 25, limit: 3, page: 1 })}`
      : '/discover/organizations?limit=3&page=1',
    { tick },
  );

  const [rescheduleTarget, setRescheduleTarget] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [busyId, setBusyId] = useState('');

  const refreshAll = () => {
    appointments.reload();
    history.reload();
    waitlist.reload();
  };

  const doctorMap = useMemo(
    () => new Map((doctorsRes.data || []).map((doctor) => [doctor._id, doctor])),
    [doctorsRes.data],
  );

  const upcoming = appointments.data || [];
  const next = upcoming[0];
  const doctorInfo = next ? doctorMap.get(next.doctor?._id || next.doctor) : null;
  const visits = history.data?.visits || [];
  const prescriptions = history.data?.prescriptions || [];
  const profile = history.data?.patient?.patientProfile || {};
  const waitlistEntries = waitlist.data || [];
  const activeWaitlist = waitlistEntries.filter((entry) => ['waiting', 'notified'].includes(entry.status));
  const offers = waitlistEntries.filter((entry) => entry.status === 'notified');
  const pendingBills = pendingInvoices.data || [];
  const recentPayments = paymentsRes.data || [];
  const nearbyOrgs = nearbyRes.data || [];

  const claim = async (entry, startAt) => {
    setBusyId(`${entry._id}:${startAt}`);
    try {
      await api(`/waitlist/${entry._id}/claim`, { method: 'POST', body: { startAt } });
      toast.success('Slot claimed', `You are booked for ${formatDateTime(startAt)}.`);
      refreshAll();
    } catch (error) {
      toast.error('Could not claim the slot', error.message);
      waitlist.reload();
    } finally {
      setBusyId('');
    }
  };

  const leaveWaitlist = async (entry) => {
    setBusyId(entry._id);
    try {
      await api(`/waitlist/${entry._id}`, { method: 'DELETE' });
      toast.success('Removed from waitlist', 'You will no longer receive slot offers for this day.');
      waitlist.reload();
    } catch (error) {
      toast.error('Could not leave the waitlist', error.message);
    } finally {
      setBusyId('');
    }
  };

  const latestPrescription = prescriptions[0];
  const firstName = user.name.split(' ')[0];

  return (
    <div className="dashboard stack-lg">
      <section className="hero hero-patient">
        <div className="hero-copy">
          <span className="hero-eyebrow"><Sparkles size={14} aria-hidden="true" /> {relativeDay(todayStr()) === 'Today' ? formatDate(todayStr(), { weekday: true, year: true }) : formatDate(todayStr(), { weekday: true, year: true })}</span>
          <h1>{greeting()}, {firstName} <span className="wave" aria-hidden="true">👋</span></h1>
          <p>Here is a calm overview of your health, upcoming visits and live queue.</p>
          <div className="hero-actions">
            <Button variant="light" icon={CalendarPlus} onClick={() => navigate('/book')}>Book a visit</Button>
            <Button variant="ghost-light" icon={MapPinned} onClick={() => navigate('/nearby')}>Find care nearby</Button>
            <Button variant="ghost-light" icon={Stethoscope} onClick={() => navigate('/doctors')}>Find doctors</Button>
            <Button variant="ghost-light" icon={FileHeart} onClick={() => navigate('/records')}>Health records</Button>
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <span className="hero-ring hero-ring-1" />
          <span className="hero-ring hero-ring-2" />
          <span className="hero-pulse"><HeartPulse size={36} /></span>
          {next && (
            <div className="hero-float">
              <span className="hero-float-icon"><CalendarCheck2 size={17} /></span>
              <div>
                <small>Next visit</small>
                <strong>{relativeDay(dateStrOf(next.startAt))} · {formatTime(next.startAt)}</strong>
              </div>
            </div>
          )}
        </div>
      </section>

      <div className="stat-grid stat-grid-4">
        <StatCard icon={CalendarDays} label="Upcoming visits" value={appointments.meta?.total ?? (appointments.loading ? undefined : upcoming.length)} loading={appointments.loading} tone="teal" hint={next ? `Next ${relativeDay(dateStrOf(next.startAt)).toLowerCase()}` : 'Nothing scheduled yet'} />
        <StatCard icon={CheckCircle2} label="Completed visits" value={history.loading && !history.data ? undefined : visits.length} loading={history.loading && !history.data} tone="green" hint="Your visit history" />
        <StatCard icon={Pill} label="Prescriptions" value={history.loading && !history.data ? undefined : prescriptions.length} loading={history.loading && !history.data} tone="amber" hint="Issued by your doctors" />
        <StatCard icon={Hourglass} label="Waitlist entries" value={waitlist.loading && !waitlist.data ? undefined : activeWaitlist.length} loading={waitlist.loading && !waitlist.data} tone="violet" hint={offers.length ? `${offers.length} slot offer${offers.length === 1 ? '' : 's'} waiting` : 'For fully booked days'} />
      </div>

      {appointments.loading && !appointments.data ? (
        <div className="card card-pad"><SkeletonRows rows={2} /></div>
      ) : next ? (
        <section className="card next-visit">
          <div className="next-date">
            <span>{WEEKDAYS[istParts(next.startAt).dow]}</span>
            <strong>{istParts(next.startAt).d}</strong>
            <small>{MONTHS[istParts(next.startAt).m - 1]}</small>
          </div>
          <div className="next-main">
            <div className="next-tags">
              <StatusBadge status={next.status} />
              <span className="next-countdown"><Clock3 size={14} aria-hidden="true" /> {countdownLabel(next.startAt)}</span>
              {next.type === 'walk_in' && <Badge tone="amber">Walk-in</Badge>}
            </div>
            <h2>{next.doctor?.user?.name || 'Doctor'}</h2>
            <p className="next-meta">
              {next.doctor?.specialization || 'Consultation'}
              {doctorInfo?.room ? ` · Room ${doctorInfo.room}` : ''}
              {doctorInfo?.clinic?.name ? ` · ${doctorInfo.clinic.name}` : ''}
            </p>
            <div className="next-facts">
              <span><CalendarDays size={15} aria-hidden="true" /> {formatDate(next.startAt, { year: true })}</span>
              <span><Clock3 size={15} aria-hidden="true" /> {formatTime(next.startAt)}</span>
              {next.reason && <span><FileText size={15} aria-hidden="true" /> {next.reason}</span>}
            </div>
          </div>
          <div className="next-actions">
            {next.status === 'booked' && (
              <>
                <Button variant="secondary" icon={CalendarClock} onClick={() => setRescheduleTarget(next)}>Reschedule</Button>
                <Button variant="ghost" icon={XCircle} onClick={() => setCancelTarget(next)}>Cancel</Button>
              </>
            )}
            {next.status === 'in_progress' && (
              <Badge tone="violet" dot>Consultation in progress</Badge>
            )}
            {next.status === 'completed' && (
              <Button variant="secondary" icon={FileHeart} onClick={() => navigate('/records')}>View record</Button>
            )}
          </div>
          {next.status === 'checked_in' && (
            <div className="next-queue">
              <QueueToken appointmentId={next._id} />
            </div>
          )}
        </section>
      ) : (
        <section className="card card-pad">
          <EmptyState
            icon={CalendarPlus}
            title="No upcoming visits"
            description="When you are ready, pick a doctor and a time that suits you — it takes less than a minute."
            action={<Button icon={CalendarPlus} onClick={() => navigate('/book')}>Book a visit</Button>}
          />
        </section>
      )}

      <div className="dash-grid">
        <div className="stack-lg">
          {offers.length > 0 && (
            <section className="card card-pad offer-card">
              <PanelHeader
                title="A slot opened up!"
                subtitle="Claim it before someone else does — slots go to whoever claims first."
                icon={Ticket}
                action={<Badge tone="amber" dot>{offers.length} offer{offers.length === 1 ? '' : 's'}</Badge>}
              />
              <div className="offer-list">
                {offers.map((entry) => (
                  <div className="offer-item" key={entry._id}>
                    <div className="offer-doctor">
                      <Avatar name={entry.doctor?.user?.name || 'Doctor'} size="sm" />
                      <div>
                        <strong>{entry.doctor?.user?.name || 'Doctor'}</strong>
                        <small>{entry.doctor?.specialization} · {formatDate(entry.date)}</small>
                      </div>
                    </div>
                    <div className="offer-slots">
                      {entry.offeredSlots.map((slot) => (
                        <Button
                          key={slot}
                          size="sm"
                          icon={Ticket}
                          loading={busyId === `${entry._id}:${slot}`}
                          onClick={() => claim(entry, slot)}
                        >
                          Claim {formatTime(slot)}
                        </Button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="card card-pad">
            <PanelHeader
              title="Upcoming visits"
              icon={CalendarDays}
              action={(
                <button type="button" className="text-btn" onClick={() => navigate('/appointments')}>
                  View all <ArrowRight size={14} aria-hidden="true" />
                </button>
              )}
            />
            {appointments.loading && !appointments.data ? (
              <SkeletonRows rows={3} />
            ) : upcoming.length === 0 ? (
              <p className="muted small">No upcoming visits yet. Book one from the button above.</p>
            ) : (
              <ul className="visit-list">
                {upcoming.slice(0, 4).map((appointment) => {
                  const parts = istParts(appointment.startAt);
                  return (
                    <li key={appointment._id}>
                      <button type="button" className="visit-row" onClick={() => navigate('/appointments')}>
                        <span className="visit-date">
                          <small>{MONTHS[parts.m - 1]}</small>
                          <strong>{parts.d}</strong>
                        </span>
                        <span className="visit-main">
                          <strong>{appointment.doctor?.user?.name}</strong>
                          <small>{appointment.doctor?.specialization} · {formatTime(appointment.startAt)}</small>
                        </span>
                        <StatusBadge status={appointment.status} />
                        <ChevronRight size={16} className="visit-chevron" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="card card-pad">
            <PanelHeader
              title="Care near you"
              subtitle={savedLocation ? 'Approved hospitals and clinics around your saved location.' : 'Approved hospitals and clinics on SmartClinic.'}
              icon={MapPinned}
              action={(
                <button type="button" className="text-btn" onClick={() => navigate('/nearby')}>
                  Open map <ArrowRight size={14} aria-hidden="true" />
                </button>
              )}
            />
            {nearbyRes.loading && !nearbyRes.data ? (
              <SkeletonRows rows={3} />
            ) : nearbyOrgs.length === 0 ? (
              <EmptyState
                compact
                icon={MapPinned}
                title="No organizations to show yet"
                description="Explore the map to discover hospitals and clinics near you."
                action={<Button size="sm" variant="secondary" icon={MapPinned} onClick={() => navigate('/nearby')}>Find care nearby</Button>}
              />
            ) : (
              <ul className="dash-list">
                {nearbyOrgs.map((org) => (
                  <li key={org.id}>
                    <button type="button" className="dash-row" onClick={() => navigate('/nearby')}>
                      <span className="org-logo org-logo-sm is-fallback" aria-hidden="true">
                        {org.type === 'hospital' ? <Building2 size={16} /> : <Stethoscope size={16} />}
                      </span>
                      <span className="dash-row-copy">
                        <strong>{org.name}</strong>
                        <small>
                          {ORG_TYPE_LABEL[org.type] || org.type} · {org.city}
                          {org.distanceKm != null ? ` · ${formatDistance(org.distanceKm)} away` : ''}
                        </small>
                      </span>
                      {org.minConsultationFee != null && (
                        <span className="dash-row-side">
                          <strong>{formatINR(org.minConsultationFee)}</strong>
                          <small className="muted">from</small>
                        </span>
                      )}
                      <ChevronRight size={16} className="dash-row-chevron" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="dash-quick-links">
              <Button size="sm" variant="secondary" icon={Stethoscope} onClick={() => navigate('/doctors')}>Find doctors</Button>
              <Button size="sm" variant="ghost" icon={Receipt} onClick={() => navigate('/billing')}>Billing &amp; payments</Button>
            </div>
          </section>

          {activeWaitlist.filter((entry) => entry.status === 'waiting').length > 0 && (
            <section className="card card-pad">
              <PanelHeader title="Your waitlist" subtitle="We will notify you as soon as a slot opens." icon={Hourglass} />
              <ul className="waitlist-list">
                {activeWaitlist.filter((entry) => entry.status === 'waiting').map((entry) => (
                  <li key={entry._id}>
                    <div>
                      <strong>{entry.doctor?.user?.name || 'Doctor'}</strong>
                      <small>{entry.doctor?.specialization} · {formatDate(entry.date)}</small>
                    </div>
                    <div className="waitlist-actions">
                      <Badge tone="blue" dot>Waiting</Badge>
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={busyId === entry._id}
                        onClick={() => leaveWaitlist(entry)}
                      >
                        Leave
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="stack-lg">
          <section className="card card-pad">
            <PanelHeader
              title="Health snapshot"
              icon={Activity}
              action={<button type="button" className="text-btn" onClick={() => navigate('/profile')}>Edit</button>}
            />
            {history.loading && !history.data ? (
              <SkeletonRows rows={3} />
            ) : (
              <>
                <div className="snapshot-hero">
                  <div className="blood-tile">
                    <small>Blood group</small>
                    <strong>{profile.bloodGroup || '—'}</strong>
                  </div>
                  <div className="snapshot-hero-copy">
                    <strong>{user.name}</strong>
                    <span className="muted small">
                      {[
                        ageFromDob(profile.dateOfBirth) != null ? `${ageFromDob(profile.dateOfBirth)} years` : null,
                        profile.gender ? profile.gender[0].toUpperCase() + profile.gender.slice(1) : null,
                      ].filter(Boolean).join(' · ') || 'Profile details incomplete'}
                    </span>
                    <button type="button" className="text-btn" onClick={() => navigate('/profile')}>Complete profile</button>
                  </div>
                </div>
                <div className="snapshot-block">
                  <span className="muted small">Allergies</span>
                  {profile.allergies?.length ? (
                    <div className="chip-row">{profile.allergies.map((allergy) => <Badge key={allergy} tone="rose">{allergy}</Badge>)}</div>
                  ) : (
                    <span className="small">None recorded</span>
                  )}
                </div>
                {profile.emergencyContact?.name && (
                  <div className="snapshot-block">
                    <span className="muted small">Emergency contact</span>
                    <strong className="small">{profile.emergencyContact.name}</strong>
                    <span className="muted small">{profile.emergencyContact.phone}</span>
                  </div>
                )}
              </>
            )}
          </section>

          <section className="card card-pad">
            <PanelHeader
              title="Latest prescription"
              icon={Pill}
              action={<button type="button" className="text-btn" onClick={() => navigate('/records')}>All records <ArrowRight size={14} aria-hidden="true" /></button>}
            />
            {history.loading && !history.data ? (
              <SkeletonRows rows={2} />
            ) : latestPrescription ? (
              <div className="latest-rx">
                <div className="latest-rx-head">
                  <strong>{formatDate(latestPrescription.createdAt, { weekday: false, year: true })}</strong>
                  <Badge tone={latestPrescription.status === 'revoked' ? 'rose' : 'green'} dot>
                    {latestPrescription.status === 'revoked' ? 'Revoked' : 'Active'}
                  </Badge>
                </div>
                <ul>
                  {latestPrescription.medicines.slice(0, 3).map((medicine, index) => (
                    <li key={`${medicine.name}-${index}`}>
                      <span className="med-dot" aria-hidden="true" />
                      <div>
                        <strong>{medicine.name}</strong>
                        <small>{medicine.dosage} · {medicine.frequency} · {medicine.durationDays} days</small>
                      </div>
                    </li>
                  ))}
                </ul>
                {latestPrescription.medicines.length > 3 && (
                  <span className="muted small">+{latestPrescription.medicines.length - 3} more medicine{latestPrescription.medicines.length - 3 === 1 ? '' : 's'}</span>
                )}
              </div>
            ) : (
              <EmptyState
                compact
                icon={Pill}
                title="No prescriptions yet"
                description="Prescriptions from your consultations will appear here."
              />
            )}
          </section>

          <section className="card card-pad">
            <PanelHeader
              title="Pending bills"
              icon={Receipt}
              action={<button type="button" className="text-btn" onClick={() => navigate('/billing')}>Billing <ArrowRight size={14} aria-hidden="true" /></button>}
            />
            {pendingInvoices.loading && !pendingInvoices.data ? (
              <SkeletonRows rows={2} />
            ) : pendingBills.length === 0 ? (
              <p className="muted small">No pending bills — every invoice is settled.</p>
            ) : (
              <>
                <ul className="dash-list">
                  {pendingBills.map((invoice) => (
                    <li key={invoice._id}>
                      <button type="button" className="dash-row" onClick={() => navigate(`/billing/${invoice._id}`)}>
                        <span className="dash-row-icon"><Receipt size={16} aria-hidden="true" /></span>
                        <span className="dash-row-copy">
                          <strong className="mono">{invoice.invoiceNo}</strong>
                          <small>{invoice.doctor?.user?.name || 'Consultation'} · {formatDate(invoice.issuedAt, { weekday: false, year: true })}</small>
                        </span>
                        <span className="dash-row-side">
                          <strong>{formatINR(invoice.balanceDue ?? invoice.total)}</strong>
                          <StatusBadge status={invoice.status} kind="invoice" />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {(pendingInvoices.meta?.total ?? pendingBills.length) > pendingBills.length && (
                  <p className="muted small dash-more">
                    +{(pendingInvoices.meta?.total ?? 0) - pendingBills.length} more pending bill{(pendingInvoices.meta?.total ?? 0) - pendingBills.length === 1 ? '' : 's'}
                  </p>
                )}
              </>
            )}
          </section>

          <section className="card card-pad">
            <PanelHeader
              title="Payment history"
              icon={Wallet}
              action={<button type="button" className="text-btn" onClick={() => navigate('/billing')}>View all <ArrowRight size={14} aria-hidden="true" /></button>}
            />
            {paymentsRes.loading && !paymentsRes.data ? (
              <SkeletonRows rows={2} />
            ) : recentPayments.length === 0 ? (
              <p className="muted small">No payments recorded yet. Pay an invoice online or at the facility.</p>
            ) : (
              <ul className="dash-list">
                {recentPayments.map((payment) => (
                  <li key={payment._id}>
                    <button
                      type="button"
                      className="dash-row"
                      onClick={() => navigate(payment.invoice?._id ? `/billing/${payment.invoice._id}` : '/billing')}
                    >
                      <span className={`payment-method-icon method-${payment.method}`}>
                        {payment.method === 'cash' ? <Banknote size={16} aria-hidden="true" /> : <CreditCard size={16} aria-hidden="true" />}
                      </span>
                      <span className="dash-row-copy">
                        <strong>{formatINR(payment.amount, { decimals: true })}</strong>
                        <small>
                          {PAYMENT_METHOD_LABEL[payment.method] || payment.method}
                          {payment.invoice?.invoiceNo ? ` · ${payment.invoice.invoiceNo}` : ''}
                          {' · '}{formatDate(payment.paidAt || payment.createdAt, { weekday: false, year: true })}
                        </small>
                      </span>
                      <StatusBadge status={payment.status} kind="payment" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      <RescheduleModal
        open={Boolean(rescheduleTarget)}
        appointment={rescheduleTarget}
        onClose={() => setRescheduleTarget(null)}
        onDone={refreshAll}
      />
      <CancelModal
        open={Boolean(cancelTarget)}
        appointment={cancelTarget}
        onClose={() => setCancelTarget(null)}
        onDone={refreshAll}
      />
    </div>
  );
}

/* ========================================================================== */
/*                              DOCTOR OVERVIEW                               */
/* ========================================================================== */

export function DoctorOverview() {
  const {
    user,
  } = useAuth();
  const {
    tick,
  } = useRealtime();
  const toast = useToast();
  const navigate = useNavigate();
  const today = todayStr();
  const now = useNow(1000);

  const doctorsRes = useResource('/doctors?limit=100', { tick });
  const myDoctor = (doctorsRes.data || []).find((doctor) => (doctor.user?._id || doctor.user) === (user._id || user.id));
  const doctorId = myDoctor?._id;

  const appointments = useResource(`/appointments?date=${today}&limit=100`, { tick });
  const queue = useResource(doctorId ? `/doctors/${doctorId}/queue` : null, { tick });
  const upcomingRes = useResource('/appointments?scope=upcoming&limit=5', { tick });
  const upcomingList = upcomingRes.data || [];
  const [workspace, setWorkspace] = useState(null);
  const [startingId, setStartingId] = useState('');

  const list = useMemo(
    () => [...(appointments.data || [])].sort((a, b) => a.startAt.localeCompare(b.startAt)),
    [appointments.data],
  );
  const queueData = queue.data;
  const completedCount = list.filter((item) => item.status === 'completed').length;

  const refreshAll = () => {
    appointments.reload();
    queue.reload();
  };

  const startConsultation = async (appointment) => {
    setStartingId(appointment._id);
    try {
      await api(`/appointments/${appointment._id}/start`, { method: 'POST' });
      toast.success('Consultation started', `${appointment.patient?.name || 'Patient'} is now with you.`);
      refreshAll();
      setWorkspace(appointment._id);
    } catch (error) {
      toast.error('Could not start consultation', error.message);
    } finally {
      setStartingId('');
    }
  };

  const displayName = user.name.startsWith('Dr') ? user.name : `Dr. ${user.name.split(' ')[0]}`;
  const firstName = user.name.replace(/^Dr\.?\s*/i, '').split(' ')[0];
  const waiting = queueData?.waiting || [];
  const current = queueData?.current;
  const nextWaiting = waiting[0];
  const schedulePreview = list.filter((item) => item.status !== 'cancelled').slice(0, 6);

  return (
    <div className="dashboard stack-lg">
      <section className="hero hero-doctor">
        <div className="hero-copy">
          <span className="hero-eyebrow"><Sparkles size={14} aria-hidden="true" /> {formatDate(today, { weekday: true, year: true })}</span>
          <h1>{greeting()}, {firstName}</h1>
          <p>
            {list.length
              ? `You have ${list.length} appointment${list.length === 1 ? '' : 's'} today, ${waiting.length} patient${waiting.length === 1 ? '' : 's'} waiting${current ? ' and one consultation in progress' : ''}.`
              : 'No appointments are scheduled for today yet. Your live queue is ready when patients arrive.'}
          </p>
          <div className="hero-actions">
            <Button variant="light" icon={ListOrdered} onClick={() => navigate('/queue')}>Open live queue</Button>
            <Button variant="ghost-light" icon={CalendarDays} onClick={() => navigate('/appointments')}>Full schedule</Button>
            <Button variant="ghost-light" icon={Receipt} onClick={() => navigate('/billing')}>Billing</Button>
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <span className="hero-ring hero-ring-1" />
          <span className="hero-ring hero-ring-2" />
          <span className="hero-pulse"><Stethoscope size={36} /></span>
          <div className="hero-float">
            <span className="hero-float-icon"><UsersRound size={17} /></span>
            <div>
              <small>In the queue now</small>
              <strong>{waiting.length} waiting{current ? ' · 1 in room' : ''}</strong>
            </div>
          </div>
        </div>
      </section>

      <div className="stat-grid stat-grid-4">
        <StatCard icon={CalendarDays} label="Today's appointments" value={appointments.loading && !appointments.data ? undefined : list.length} loading={appointments.loading && !appointments.data} tone="teal" hint="Scheduled for today" />
        <StatCard icon={Hourglass} label="Waiting now" value={queue.loading && !queueData ? undefined : waiting.length} loading={queue.loading && !queueData} tone="amber" hint={nextWaiting ? `${nextWaiting.patient.name} is next` : 'Queue is clear'} />
        <StatCard icon={Stethoscope} label="In consultation" value={current ? 1 : 0} loading={queue.loading && !queueData} tone="violet" hint={current ? current.patient.name : 'Room is free'} />
        <StatCard icon={CheckCircle2} label="Completed today" value={appointments.loading && !appointments.data ? undefined : completedCount} loading={appointments.loading && !appointments.data} tone="green" hint="Visits closed today" />
      </div>

      <div className="dash-grid">
        <div className="stack-lg">
        <section className="card card-pad queue-preview">
          <PanelHeader
            title="Live queue"
            subtitle="Updates automatically as the front desk checks patients in."
            icon={ListOrdered}
            action={(
              <button type="button" className="text-btn" onClick={() => navigate('/queue')}>
                Open queue <ArrowRight size={14} aria-hidden="true" />
              </button>
            )}
          />
          {!doctorId && doctorsRes.loading ? (
            <SkeletonRows rows={3} />
          ) : !doctorId ? (
            <EmptyState compact icon={Stethoscope} title="Doctor profile not linked" description="Ask an administrator to link your doctor profile to this account." />
          ) : queue.loading && !queueData ? (
            <SkeletonRows rows={3} />
          ) : queue.error ? (
            <ErrorState message={queue.error} onRetry={queue.reload} compact />
          ) : !current && waiting.length === 0 ? (
            <EmptyState compact icon={CheckCircle2} tone="green" title="Queue is clear" description="Nobody is waiting right now. New check-ins will appear here instantly." />
          ) : (
            <div className="queue-preview-body">
              {current && (
                <div className="queue-current">
                  <span className="queue-current-avatar"><Avatar name={current.patient.name} size="md" /></span>
                  <div className="queue-current-copy">
                    <span className="queue-live"><span className="live-dot" /> In consultation</span>
                    <strong>{current.patient.name}</strong>
                    <small>{current.type === 'walk_in' ? 'Walk-in' : 'Scheduled'} · started {formatTime(current.startedAt)} · <span className="mono">{elapsedClock(current.startedAt, now)}</span></small>
                  </div>
                  <Button variant="secondary" icon={FileText} onClick={() => setWorkspace(current.appointmentId)}>Open consult</Button>
                </div>
              )}
              {waiting.length > 0 && (
                <div className="queue-next-list">
                  {waiting.slice(0, 3).map((entry) => (
                    <div className="queue-next" key={entry.appointmentId}>
                      <span className="token-chip">{String(entry.position).padStart(2, '0')}</span>
                      <div className="queue-next-copy">
                        <strong>{entry.patient.name}</strong>
                        <small>Est. {entry.estimatedWait.label}</small>
                      </div>
                      {entry.position === 1 && !current && (
                        <Button
                          size="sm"
                          icon={Stethoscope}
                          loading={startingId === entry.appointmentId}
                          onClick={() => startConsultation({ _id: entry.appointmentId, patient: entry.patient })}
                        >
                          Start consultation
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        <section className="card card-pad">
          <PanelHeader
            title="Upcoming appointments"
            subtitle="Your next scheduled visits."
            icon={CalendarClock}
            action={(
              <button type="button" className="text-btn" onClick={() => navigate('/appointments')}>
                View all <ArrowRight size={14} aria-hidden="true" />
              </button>
            )}
          />
          {upcomingRes.loading && !upcomingRes.data ? (
            <SkeletonRows rows={3} />
          ) : upcomingList.length === 0 ? (
            <EmptyState compact icon={CalendarDays} title="No upcoming appointments" description="New bookings will appear here as patients schedule visits with you." />
          ) : (
            <ul className="visit-list">
              {upcomingList.map((appointment) => {
                const parts = istParts(appointment.startAt);
                return (
                  <li key={appointment._id}>
                    <button type="button" className="visit-row" onClick={() => navigate('/appointments')}>
                      <span className="visit-date">
                        <small>{MONTHS[parts.m - 1]}</small>
                        <strong>{parts.d}</strong>
                      </span>
                      <span className="visit-main">
                        <strong>{appointment.patient?.name || 'Patient'}</strong>
                        <small>{formatTime(appointment.startAt)} · {appointment.reason || 'Consultation'}</small>
                      </span>
                      <StatusBadge status={appointment.status} />
                      <ChevronRight size={16} className="visit-chevron" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        </div>

        <section className="card card-pad">
          <PanelHeader
            title="Today's schedule"
            subtitle={formatDate(today, { weekday: true, year: true })}
            icon={CalendarClock}
            action={(
              <button type="button" className="text-btn" onClick={() => navigate('/appointments')}>
                View all <ArrowRight size={14} aria-hidden="true" />
              </button>
            )}
          />
          {appointments.loading && !appointments.data ? (
            <SkeletonRows rows={4} />
          ) : schedulePreview.length === 0 ? (
            <EmptyState compact icon={CalendarDays} title="Nothing scheduled today" description="Enjoy the quieter day — walk-ins will appear in your live queue." />
          ) : (
            <ul className="schedule-list">
              {schedulePreview.map((appointment) => (
                <li key={appointment._id}>
                  <span className="schedule-time">{formatTime(appointment.startAt)}</span>
                  <Avatar name={appointment.patient?.name || 'Patient'} size="sm" />
                  <div className="schedule-copy">
                    <strong>{appointment.patient?.name || 'Patient'}</strong>
                    <small>{appointment.reason || (appointment.type === 'walk_in' ? 'Walk-in visit' : 'Consultation')}</small>
                  </div>
                  <StatusBadge status={appointment.status} />
                  {appointment.status === 'checked_in' && (
                    <Button
                      size="sm"
                      icon={Stethoscope}
                      disabled={Boolean(current) || Boolean(startingId)}
                      loading={startingId === appointment._id}
                      title={current ? 'Complete the current consultation first' : undefined}
                      onClick={() => startConsultation(appointment)}
                    >
                      Start
                    </Button>
                  )}
                  {appointment.status === 'in_progress' && (
                    <Button size="sm" variant="secondary" onClick={() => setWorkspace(appointment._id)}>Open</Button>
                  )}
                  {appointment.status === 'completed' && (
                    <Button size="sm" variant="ghost" onClick={() => setWorkspace(appointment._id)}>Record</Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {workspace && (
        <ConsultationWorkspace
          appointmentId={workspace}
          open
          onClose={() => setWorkspace(null)}
          onChanged={refreshAll}
        />
      )}
    </div>
  );
}

/* ========================================================================== */
/*                            RECEPTION OVERVIEW                              */
/* ========================================================================== */

export function ReceptionOverview() {
  const {
    user,
  } = useAuth();
  const {
    tick,
  } = useRealtime();
  const toast = useToast();
  const navigate = useNavigate();
  const today = todayStr();

  const appointments = useResource(`/appointments?date=${today}&limit=100`, { tick });
  const doctorsRes = useResource('/doctors?limit=100', { tick });
  const pendingInvoices = useResource('/invoices?scope=pending&limit=5', { tick });
  const pendingBills = pendingInvoices.data || [];
  const pendingTotal = pendingBills.reduce((sum, invoice) => sum + (Number(invoice.balanceDue) || 0), 0);
  const [checkingId, setCheckingId] = useState('');

  const list = useMemo(
    () => [...(appointments.data || [])].sort((a, b) => a.startAt.localeCompare(b.startAt)),
    [appointments.data],
  );
  const counts = useMemo(() => list.reduce((acc, item) => {
    acc[item.status] = (acc[item.status] || 0) + 1;
    return acc;
  }, {}), [list]);
  const waiting = list.filter((item) => item.status === 'checked_in');
  const inProgress = list.filter((item) => item.status === 'in_progress');
  const doctors = doctorsRes.data || [];
  const upcomingToday = list.filter((item) => ['booked', 'checked_in', 'in_progress'].includes(item.status));

  const checkIn = async (appointment) => {
    setCheckingId(appointment._id);
    try {
      await api(`/appointments/${appointment._id}/check-in`, { method: 'POST' });
      toast.success('Patient checked in', `${appointment.patient?.name || 'Patient'} joined the queue for ${appointment.doctor?.user?.name || 'the doctor'}.`);
      appointments.reload();
    } catch (error) {
      toast.error('Could not check in patient', error.message);
    } finally {
      setCheckingId('');
    }
  };

  const queueByDoctor = doctors.map((doctor) => {
    const mine = list.filter((item) => (item.doctor?._id || item.doctor) === doctor._id);
    const doctorWaiting = mine.filter((item) => item.status === 'checked_in');
    const current = mine.find((item) => item.status === 'in_progress');
    return {
      doctor, waiting: doctorWaiting.length, current: current?.patient?.name || null,
    };
  });

  const firstName = user.name.split(' ')[0];

  return (
    <div className="dashboard stack-lg">
      <section className="hero hero-reception">
        <div className="hero-copy">
          <span className="hero-eyebrow"><Sparkles size={14} aria-hidden="true" /> {formatDate(today, { weekday: true, year: true })}</span>
          <h1>{greeting()}, {firstName}</h1>
          <p>Here is today&apos;s front desk snapshot. Check patients in, add walk-ins and keep every queue moving.</p>
          <div className="hero-actions">
            <Button variant="light" icon={UserPlus} onClick={() => navigate('/front-desk')}>New walk-in</Button>
            <Button variant="ghost-light" icon={CalendarPlus} onClick={() => navigate('/front-desk')}>Book appointment</Button>
            <Button variant="ghost-light" icon={ListOrdered} onClick={() => navigate('/queue')}>Live queues</Button>
            <Button variant="ghost-light" icon={Receipt} onClick={() => navigate('/billing')}>Billing</Button>
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <span className="hero-ring hero-ring-1" />
          <span className="hero-ring hero-ring-2" />
          <span className="hero-pulse"><ConciergeBell size={36} /></span>
          <div className="hero-float">
            <span className="hero-float-icon"><Hourglass size={17} /></span>
            <div>
              <small>Waiting right now</small>
              <strong>{waiting.length} patient{waiting.length === 1 ? '' : 's'} · {inProgress.length} in consult</strong>
            </div>
          </div>
        </div>
      </section>

      <div className="stat-grid stat-grid-4">
        <StatCard icon={CalendarDays} label="Today's appointments" value={appointments.loading && !appointments.data ? undefined : list.length} loading={appointments.loading && !appointments.data} tone="teal" hint="Scheduled and walk-ins" />
        <StatCard icon={Hourglass} label="Waiting now" value={appointments.loading && !appointments.data ? undefined : waiting.length} loading={appointments.loading && !appointments.data} tone="amber" hint="Checked in, ready to be seen" />
        <StatCard icon={Stethoscope} label="In consultation" value={appointments.loading && !appointments.data ? undefined : inProgress.length} loading={appointments.loading && !appointments.data} tone="violet" hint={inProgress[0] ? `${inProgress[0].patient?.name || 'Patient'} · ${inProgress[0].doctor?.user?.name || ''}` : 'No active consultation'} />
        <StatCard icon={CheckCircle2} label="Completed today" value={appointments.loading && !appointments.data ? undefined : (counts.completed || 0)} loading={appointments.loading && !appointments.data} tone="green" hint={`${(counts.cancelled || 0) + (counts.no_show || 0)} cancelled / no-show`} />
      </div>

      <div className="dash-grid">
        <section className="card card-pad">
          <PanelHeader
            title="Queues by doctor"
            subtitle="Live view of who is consulting and who is waiting."
            icon={ListOrdered}
            action={<button type="button" className="text-btn" onClick={() => navigate('/queue')}>Open live queue <ArrowRight size={14} aria-hidden="true" /></button>}
          />
          {appointments.loading && !appointments.data ? (
            <SkeletonRows rows={3} />
          ) : queueByDoctor.length === 0 ? (
            <EmptyState compact icon={Stethoscope} title="No active doctors yet" description="Ask an admin to add a doctor and their availability." />
          ) : (
            <div className="doctor-queue-grid">
              {queueByDoctor.map(({ doctor, waiting: waitingCount, current }) => (
                <button
                  type="button"
                  key={doctor._id}
                  className="doctor-queue-tile"
                  onClick={() => navigate(`/queue?doctor=${doctor._id}`)}
                >
                  <div className="doctor-queue-top">
                    <Avatar name={doctor.user?.name || 'Doctor'} size="md" />
                    <div>
                      <strong>{doctor.user?.name}</strong>
                      <small>{doctor.specialization}{doctor.room ? ` · Room ${doctor.room}` : ''}</small>
                    </div>
                    <ChevronRight size={17} className="muted" aria-hidden="true" />
                  </div>
                  <div className="doctor-queue-stats">
                    <span className={cx('queue-stat', waitingCount > 0 && 'is-warn')}>
                      <strong>{waitingCount}</strong> waiting
                    </span>
                    <span className={cx('queue-stat', current && 'is-active')}>
                      <strong>{current ? '1' : '0'}</strong> {current ? `in room · ${current}` : 'in consultation'}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="card card-pad">
          <PanelHeader
            title="Today's schedule"
            subtitle="Check patients in as they arrive."
            icon={CalendarClock}
            action={<button type="button" className="text-btn" onClick={() => navigate('/appointments')}>Manage all <ArrowRight size={14} aria-hidden="true" /></button>}
          />
          {appointments.loading && !appointments.data ? (
            <SkeletonRows rows={4} />
          ) : upcomingToday.length === 0 ? (
            <EmptyState
              compact
              icon={CalendarPlus}
              title="No one in the schedule"
              description="Book an appointment or add a walk-in from the front desk."
              action={<Button size="sm" icon={ConciergeBell} onClick={() => navigate('/front-desk')}>Open front desk</Button>}
            />
          ) : (
            <ul className="schedule-list schedule-list-desk">
              {upcomingToday.slice(0, 6).map((appointment) => (
                <li key={appointment._id}>
                  <span className="schedule-time">{formatTime(appointment.startAt)}</span>
                  <Avatar name={appointment.patient?.name || 'Patient'} size="sm" />
                  <div className="schedule-copy">
                    <strong>{appointment.patient?.name || 'Patient'}</strong>
                    <small>{appointment.doctor?.user?.name}{appointment.reason ? ` · ${appointment.reason}` : ''}</small>
                  </div>
                  <StatusBadge status={appointment.status} />
                  {appointment.status === 'booked' && (
                    <Button
                      size="sm"
                      icon={Ticket}
                      loading={checkingId === appointment._id}
                      onClick={() => checkIn(appointment)}
                    >
                      Check in
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="card card-pad">
        <PanelHeader
          title="Pending payments"
          subtitle={pendingBills.length
            ? `${pendingInvoices.meta?.total ?? pendingBills.length} invoice${(pendingInvoices.meta?.total ?? pendingBills.length) === 1 ? '' : 's'} awaiting payment · ${formatINR(pendingTotal)} due on the latest ones`
            : 'Invoices with a balance due will show up here.'}
          icon={Receipt}
          action={(
            <div className="dash-quick-links dash-quick-links-tight">
              <Button size="sm" variant="secondary" icon={Receipt} onClick={() => navigate('/billing')}>Open billing</Button>
            </div>
          )}
        />
        {pendingInvoices.loading && !pendingInvoices.data ? (
          <SkeletonRows rows={3} />
        ) : pendingInvoices.error ? (
          <ErrorState message={pendingInvoices.error} onRetry={pendingInvoices.reload} compact />
        ) : pendingBills.length === 0 ? (
          <EmptyState compact icon={CheckCircle2} tone="green" title="Nothing pending" description="Every finalized invoice has been collected." />
        ) : (
          <ul className="dash-list">
            {pendingBills.map((invoice) => (
              <li key={invoice._id}>
                <button type="button" className="dash-row" onClick={() => navigate(`/billing/${invoice._id}`)}>
                  <span className="dash-row-icon"><Receipt size={16} aria-hidden="true" /></span>
                  <span className="dash-row-copy">
                    <strong className="mono">{invoice.invoiceNo}</strong>
                    <small>
                      {invoice.patient?.name || 'Patient'} · {invoice.doctor?.user?.name || 'Doctor'}
                      {' · '}{formatDate(invoice.issuedAt, { weekday: false, year: true })}
                    </small>
                  </span>
                  <span className="dash-row-side">
                    <strong>{formatINR(invoice.balanceDue ?? invoice.total)}</strong>
                    <StatusBadge status={invoice.status} kind="invoice" />
                  </span>
                  <ChevronRight size={16} className="dash-row-chevron" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/* ========================================================================== */
/*                               ADMIN OVERVIEW                               */
/* ========================================================================== */

const STATUS_CHART = [
  { key: 'completed', label: 'Completed', color: 'var(--chart-teal)' },
  { key: 'booked', label: 'Booked', color: 'var(--chart-blue)' },
  { key: 'checked_in', label: 'Checked in', color: 'var(--chart-amber)' },
  { key: 'in_progress', label: 'In consultation', color: 'var(--chart-violet)' },
  { key: 'cancelled', label: 'Cancelled', color: 'var(--chart-rose)' },
  { key: 'no_show', label: 'No-show', color: 'var(--chart-slate)' },
];

const ACTION_TONES = {
  appointment: 'teal',
  permission: 'violet',
  consultation: 'blue',
  prescription: 'amber',
  availability: 'sky',
  leave: 'sky',
  clinic: 'green',
  doctor: 'violet',
  patient: 'teal',
};

function actionText(action = '') {
  const [group, ...rest] = action.split('.');
  if (!group) return action;
  const prefix = group.charAt(0).toUpperCase() + group.slice(1);
  const remainder = rest.join(' ').replace(/_/g, ' ');
  return remainder ? `${prefix} · ${remainder}` : prefix;
}

function hourLabel(hour) {
  if (hour === 0) return '12a';
  if (hour < 12) return `${hour}a`;
  if (hour === 12) return '12p';
  return `${hour - 12}p`;
}

export function AdminOverview() {
  const {
    user,
  } = useAuth();
  const {
    tick,
  } = useRealtime();
  const navigate = useNavigate();

  const analytics = useResource('/admin/analytics', { tick });
  const audit = useResource('/admin/audit-logs?limit=7', { tick });
  const users = useResource('/admin/users?limit=100', { tick });
  const clinics = useResource('/clinics?limit=100', { tick });
  const pendingOrgs = useResource('/organizations?status=pending&limit=5', { tick });
  const pendingList = pendingOrgs.data || [];
  const [trendRange, setTrendRange] = useState('14');

  const s = analytics.data;
  const total = s?.totalAppointments ?? 0;
  const byStatus = s?.byStatus || {};
  const completed = byStatus.completed ?? 0;
  const cancellationRate = total ? Math.round((((byStatus.cancelled ?? 0) + (byStatus.no_show ?? 0)) / total) * 100) : 0;
  const completionRate = total ? Math.round((completed / total) * 100) : 0;
  const loadingAnalytics = analytics.loading && !s;

  const donutData = STATUS_CHART.map((item) => ({
    ...item, value: byStatus[item.key] ?? 0,
  }));
  const peakData = (s?.peakHours || []).map((item) => ({ label: hourLabel(item.hour), value: item.appointments }));
  const trendFull = s?.dailyTrend || [];
  const trendData = trendRange === '7' ? trendFull.slice(-7) : trendFull;

  const activeUsers = (users.data || []).filter((item) => item.isActive);
  const doctorCount = activeUsers.filter((item) => item.role === 'doctor').length;
  const patientCount = activeUsers.filter((item) => item.role === 'patient').length;
  const activeClinics = (clinics.data || []).filter((item) => item.isActive).length;
  const firstName = user.name.split(' ')[0];

  return (
    <div className="dashboard stack-lg">
      <section className="hero hero-admin">
        <div className="hero-copy">
          <span className="hero-eyebrow"><Sparkles size={14} aria-hidden="true" /> {formatDate(todayStr(), { weekday: true, year: true })}</span>
          <h1>{greeting()}, {firstName}</h1>
          <p>A clear view of clinic performance, patient flow and what your team has been up to.</p>
          <div className="hero-actions">
            <Button variant="light" icon={BadgeCheck} onClick={() => navigate('/admin/organizations')}>Organization approvals</Button>
            <Button variant="ghost-light" icon={UserPlus} onClick={() => navigate('/users')}>Manage people</Button>
            <Button variant="ghost-light" icon={Receipt} onClick={() => navigate('/billing')}>Billing</Button>
            <Button variant="ghost-light" icon={BarChart3} onClick={() => navigate('/audit')}>Audit trail</Button>
            <Button variant="ghost-light" icon={ConciergeBell} onClick={() => navigate('/clinics')}>Clinics</Button>
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <span className="hero-ring hero-ring-1" />
          <span className="hero-ring hero-ring-2" />
          <span className="hero-pulse"><ShieldCheck size={36} /></span>
          <div className="hero-float">
            <span className="hero-float-icon"><UsersRound size={17} /></span>
            <div>
              <small>Care team & patients</small>
              <strong>{doctorCount} doctors · {patientCount} patients</strong>
            </div>
          </div>
        </div>
      </section>

      {analytics.error && !s ? (
        <ErrorState message={analytics.error} onRetry={analytics.reload} />
      ) : (
        <>
          {pendingList.length > 0 && (
            <section className="card card-pad">
              <PanelHeader
                title="Organizations awaiting approval"
                subtitle={`${pendingOrgs.meta?.total ?? pendingList.length} new registration${(pendingOrgs.meta?.total ?? pendingList.length) === 1 ? '' : 's'} waiting for review before going live.`}
                icon={BadgeCheck}
                action={<Button size="sm" icon={BadgeCheck} onClick={() => navigate('/admin/organizations')}>Review approvals</Button>}
              />
              <ul className="dash-list">
                {pendingList.map((org) => (
                  <li key={org._id}>
                    <button type="button" className="dash-row" onClick={() => navigate('/admin/organizations')}>
                      <span className="org-logo org-logo-sm is-fallback" aria-hidden="true"><Building2 size={16} /></span>
                      <span className="dash-row-copy">
                        <strong>{org.name}</strong>
                        <small>
                          {ORG_TYPE_LABEL[org.type] || org.type} · {[org.city, org.state].filter(Boolean).join(', ')}
                          {org.owner?.name ? ` · ${org.owner.name}` : ''} · submitted {timeAgo(org.createdAt)}
                        </small>
                      </span>
                      <Badge tone="amber" dot>Pending</Badge>
                      <ChevronRight size={16} className="dash-row-chevron" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="stat-grid stat-grid-6">
            <StatCard icon={CalendarDays} label="Appointments" value={loadingAnalytics ? undefined : total} loading={loadingAnalytics} tone="teal" hint="All recorded visits" />
            <StatCard icon={CheckCircle2} label="Completed" value={loadingAnalytics ? undefined : completed} loading={loadingAnalytics} tone="green" hint={`${completionRate}% completion rate`} />
            <StatCard icon={Clock3} label="Avg wait" value={s?.averageWaitingMinutes ?? null} loading={loadingAnalytics} decimals={1} suffix={s?.averageWaitingMinutes != null ? ' min' : ''} tone="amber" hint="Check-in to start" />
            <StatCard icon={Stethoscope} label="Avg consult" value={s?.averageConsultationMinutes ?? null} loading={loadingAnalytics} decimals={1} suffix={s?.averageConsultationMinutes != null ? ' min' : ''} tone="violet" hint="Start to complete" />
            <StatCard icon={XCircle} label="Cancellations" value={loadingAnalytics ? undefined : cancellationRate} loading={loadingAnalytics} suffix="%" tone="rose" hint="Cancelled + no-shows" />
            <StatCard icon={UsersRound} label="Unique patients" value={loadingAnalytics ? undefined : (s?.uniquePatients ?? 0)} loading={loadingAnalytics} tone="blue" hint={`${activeClinics} active clinic${activeClinics === 1 ? '' : 's'}`} />
          </div>

          <div className="admin-chart-grid">
            <section className="card card-pad chart-card chart-card-wide">
              <PanelHeader
                title="Appointment trend"
                subtitle="Daily bookings and completed visits across the clinic."
                icon={TrendingUp}
                action={(
                  <Segmented
                    size="sm"
                    ariaLabel="Trend range"
                    value={trendRange}
                    onChange={setTrendRange}
                    options={[{ value: '7', label: '7 days' }, { value: '14', label: '14 days' }]}
                  />
                )}
              />
              {loadingAnalytics ? <Skeleton style={{ height: 236, borderRadius: 16 }} /> : <TrendChart data={trendData} />}
            </section>

            <section className="card card-pad chart-card">
              <PanelHeader title="Status mix" subtitle="Every appointment by current state." icon={Activity} />
              {loadingAnalytics ? (
                <div className="donut-loading"><Skeleton style={{ width: 188, height: 188, borderRadius: '50%' }} /></div>
              ) : (
                <div className="status-mix">
                  <DonutChart data={donutData} centerLabel="Appointments" />
                  <Legend items={donutData.map((item) => ({ label: item.label, color: item.color, value: item.value }))} />
                </div>
              )}
            </section>
          </div>

          <div className="admin-lower-grid">
            <section className="card card-pad chart-card">
              <PanelHeader title="Peak hours" subtitle="When patients book most often." icon={AlarmClock} />
              {loadingAnalytics ? <Skeleton style={{ height: 190, borderRadius: 16 }} /> : (
                <BarChart data={peakData} tone="amber" formatValue={(value) => `${value}`} emptyLabel="No visits recorded yet" />
              )}
            </section>

            <section className="card card-pad">
              <PanelHeader title="Doctor workload" subtitle="Appointments handled, all time." icon={Stethoscope} />
              {loadingAnalytics ? <SkeletonRows rows={4} /> : (s?.doctorWorkload || []).length === 0 ? (
                <EmptyState compact icon={Stethoscope} title="No doctor activity yet" description="Workload appears after the first appointment." />
              ) : (
                <ul className="workload-list">
                  {s.doctorWorkload.map((doctor) => {
                    const rate = doctor.total ? Math.round((doctor.completed / doctor.total) * 100) : 0;
                    return (
                      <li key={doctor.doctorId}>
                        <Avatar name={doctor.name} size="sm" />
                        <div className="workload-copy">
                          <div className="workload-top">
                            <strong>{doctor.name}</strong>
                            <span className="muted small">{doctor.completed}/{doctor.total} completed</span>
                          </div>
                          <small className="muted">{doctor.specialization}</small>
                          <div className="progress-track" aria-hidden="true">
                            <span className="progress-fill" style={{ width: `${rate}%` }} />
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="card card-pad">
              <PanelHeader
                title="Recent activity"
                subtitle="Latest actions in the audit trail."
                icon={Bell}
                action={<button type="button" className="text-btn" onClick={() => navigate('/audit')}>View trail <ArrowUpRight size={14} aria-hidden="true" /></button>}
              />
              {audit.loading && !audit.data ? <SkeletonRows rows={5} /> : (audit.data || []).length === 0 ? (
                <EmptyState compact icon={Bell} title="No activity yet" description="Actions will be recorded in the audit trail." />
              ) : (
                <ul className="activity-list">
                  {audit.data.map((entry) => {
                    const tone = ACTION_TONES[entry.action?.split('.')[0]] || 'slate';
                    return (
                      <li key={entry._id}>
                        <span className={`activity-dot badge-${tone}`} aria-hidden="true" />
                        <div className="activity-copy">
                          <strong>{actionText(entry.action)}</strong>
                          <small>{ROLE_LABEL[entry.actorRole] || entry.actorRole || 'System'} · {entry.entityType}</small>
                        </div>
                        <span className="activity-time">{timeAgo(entry.createdAt)}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
