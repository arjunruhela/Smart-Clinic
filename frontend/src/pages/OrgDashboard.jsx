import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity, ArrowRight, ArrowUpRight, BadgeCheck, Banknote, Building2, CalendarClock,
  CalendarDays, CheckCircle2, Clock3, FilePlus2, Hourglass, IndianRupee, MapPin, Receipt,
  RefreshCw, ShieldCheck, Sparkles, Stethoscope, TrendingUp, UserPlus, Users, Wallet, XCircle,
} from 'lucide-react';
import { useAuth, useRealtime } from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import {
  ORG_TYPE_LABEL, PAYMENT_METHOD_LABEL, formatDate, formatDateTime,
  formatINR, formatTime, timeAgo, todayStr,
} from '../lib/format';
import { NewInvoiceModal } from '../components/BillingBits';
import { BarChart, TrendChart } from '../components/charts';
import {
  Avatar, Badge, Button, EmptyState, ErrorState, Skeleton, SkeletonRows, StatCard,
  StatusBadge, cx,
} from '../components/ui';

function SectionHead({ title, subtitle, icon: Icon, action }) {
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

function PendingState({ profile, onRefresh, refreshing }) {
  const navigate = useNavigate();
  const rejected = profile.approvalStatus === 'rejected';
  const org = profile;
  return (
    <div className="org-pending stack-lg">
      <section className={cx('card card-pad org-pending-card', rejected ? 'is-rejected' : 'is-pending')}>
        <div className="org-pending-icon" aria-hidden="true">
          {rejected ? <XCircle size={34} /> : <Hourglass size={34} />}
        </div>
        <div className="org-pending-copy">
          <span className="eyebrow">
            <ShieldCheck size={13} aria-hidden="true" /> Organization registration
          </span>
          <h2>{rejected ? 'Your registration was not approved yet' : 'Your organization is awaiting approval'}</h2>
          <p>
            {rejected
              ? 'A platform administrator reviewed your registration and asked for changes. Update your details or contact the platform team, then wait for a re-review.'
              : 'Thanks for registering! A platform administrator will review your organization shortly. You will get a notification as soon as a decision is made.'}
          </p>
          {rejected && org.rejectionReason && (
            <div className="org-rejection-box" role="alert">
              <strong>Reason from the reviewer</strong>
              <span>{org.rejectionReason}</span>
            </div>
          )}
          <div className="org-pending-actions">
            <Button variant="secondary" icon={RefreshCw} loading={refreshing} onClick={onRefresh}>Check status again</Button>
            <Button variant="secondary" icon={Building2} onClick={() => navigate('/org/profile')}>View organization details</Button>
            <Button variant="ghost" onClick={() => navigate('/profile')}>Account settings</Button>
          </div>
        </div>
      </section>

      <section className="card card-pad">
        <SectionHead title="What you submitted" subtitle="These details are shown to patients once approved." icon={Building2} />
        <div className="org-submitted-grid">
          <div><small className="muted">Organization</small><strong>{org.name}</strong></div>
          <div><small className="muted">Type</small><strong>{ORG_TYPE_LABEL[org.type] || org.type}</strong></div>
          <div><small className="muted">Location</small><strong>{[org.city, org.state, org.pincode].filter(Boolean).join(', ')}</strong></div>
          <div><small className="muted">Address</small><strong>{org.address}</strong></div>
          <div><small className="muted">Phone</small><strong>{org.phone}</strong></div>
          <div><small className="muted">Submitted</small><strong>{formatDate(org.createdAt, { weekday: false, year: true })}</strong></div>
        </div>
      </section>

      <section className="card card-pad">
        <SectionHead title="What unlocks after approval" subtitle="Your workspace is ready — these tools activate the moment you are approved." icon={Sparkles} />
        <ul className="org-unlock-list">
          <li><span><Stethoscope size={17} aria-hidden="true" /></span><div><strong>Doctors &amp; public listing</strong><small>Add your doctors so patients nearby can find and book them.</small></div></li>
          <li><span><CalendarDays size={17} aria-hidden="true" /></span><div><strong>Appointments &amp; front desk</strong><small>Manage bookings, the live queue and walk-ins for your team.</small></div></li>
          <li><span><Receipt size={17} aria-hidden="true" /></span><div><strong>Billing &amp; payments</strong><small>Raise invoices, collect cash or online payments and track dues.</small></div></li>
          <li><span><Users size={17} aria-hidden="true" /></span><div><strong>Team management</strong><small>Invite reception staff, register patients and review the audit trail.</small></div></li>
        </ul>
      </section>
    </div>
  );
}

export default function OrgDashboard() {
  const { user } = useAuth();
  const { tick } = useRealtime();
  const navigate = useNavigate();
  const [invoiceOpen, setInvoiceOpen] = useState(false);

  const profileRes = useResource('/org/profile', { tick });
  const profile = profileRes.data;
  const approved = profile?.approvalStatus === 'approved';
  const dashRes = useResource(approved ? '/org/dashboard' : null, { tick });
  const data = dashRes.data;

  const trendData = useMemo(
    () => (data?.trend || []).map((row) => ({ date: row.date, total: row.appointments, completed: row.completed })),
    [data?.trend],
  );
  const revenueData = useMemo(
    () => (data?.trend || []).slice(-7).map((row) => ({
      label: formatDate(row.date, { weekday: false }),
      value: row.revenue,
    })),
    [data?.trend],
  );

  if (profileRes.error && !profile) {
    return (
      <div className="card card-pad">
        <ErrorState message={profileRes.error} onRetry={profileRes.reload} />
      </div>
    );
  }

  if (profileRes.loading && !profile) {
    return (
      <div className="stack-lg">
        <div className="card card-pad"><Skeleton style={{ height: 150, borderRadius: 18 }} /></div>
        <div className="stat-grid stat-grid-4">
          {[0, 1, 2, 3].map((item) => <div className="card card-pad" key={item}><Skeleton style={{ height: 74, borderRadius: 14 }} /></div>)}
        </div>
        <div className="card card-pad"><Skeleton style={{ height: 220, borderRadius: 16 }} /></div>
      </div>
    );
  }

  if (!approved) {
    return (
      <PendingState
        profile={profile}
        refreshing={profileRes.refreshing}
        onRefresh={() => { profileRes.reload(); }}
      />
    );
  }

  const stats = data?.stats || {};
  const org = data?.organization || profile;
  const firstName = (user.name || '').replace(/^Dr\.?\s*/i, '').split(' ')[0];
  const loading = dashRes.loading && !data;
  const today = todayStr();

  return (
    <div className="org-dashboard stack-lg">
      <section className="hero hero-org">
        <div className="hero-copy">
          <span className="hero-eyebrow">
            <Sparkles size={14} aria-hidden="true" /> {formatDate(today, { weekday: true, year: true })} · {ORG_TYPE_LABEL[org.type] || org.type} · {org.city}
          </span>
          <h1>Welcome, {firstName}</h1>
          <p>
            {org.name} — {stats.todayAppointments ?? 0} appointment{(stats.todayAppointments ?? 0) === 1 ? '' : 's'} today,{' '}
            {stats.upcomingAppointments ?? 0} upcoming, {formatINR(stats.pendingPayments ?? 0)} in pending payments.
          </p>
          <div className="hero-actions">
            <Button variant="light" icon={FilePlus2} onClick={() => setInvoiceOpen(true)}>New invoice</Button>
            <Button variant="ghost-light" icon={UserPlus} onClick={() => navigate('/org/doctors')}>Add a doctor</Button>
            <Button variant="ghost-light" icon={CalendarDays} onClick={() => navigate('/appointments')}>Appointments</Button>
            <Button variant="ghost-light" icon={Receipt} onClick={() => navigate('/billing')}>Billing</Button>
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <span className="hero-ring hero-ring-1" />
          <span className="hero-ring hero-ring-2" />
          <span className="hero-pulse"><Building2 size={36} /></span>
          <div className="hero-float">
            <span className="hero-float-icon"><ShieldCheck size={17} /></span>
            <div>
              <small>Organization status</small>
              <strong>Approved &amp; live</strong>
            </div>
          </div>
        </div>
      </section>

      {dashRes.error && !data ? (
        <div className="card card-pad"><ErrorState message={dashRes.error} onRetry={dashRes.reload} /></div>
      ) : (
        <>
          <div className="stat-grid stat-grid-4">
            <StatCard icon={CalendarDays} label="Today's appointments" value={stats.todayAppointments ?? 0} loading={loading} tone="teal" hint={`${stats.totalAppointments ?? 0} all time`} />
            <StatCard icon={CalendarClock} label="Upcoming" value={stats.upcomingAppointments ?? 0} loading={loading} tone="blue" hint="Booked or checked in" />
            <StatCard icon={CheckCircle2} label="Completed" value={stats.completedAppointments ?? 0} loading={loading} tone="green" hint={`${stats.cancelledAppointments ?? 0} cancelled`} />
            <StatCard icon={IndianRupee} label="Total revenue" value={stats.totalRevenue ?? 0} prefix="₹" loading={loading} tone="violet" hint={`${formatINR(stats.todayRevenue ?? 0)} collected today`} />
            <StatCard icon={Stethoscope} label="Doctors" value={stats.totalDoctors ?? 0} loading={loading} tone="teal" hint="Active in your organization" />
            <StatCard icon={Users} label="Patients" value={stats.totalPatients ?? 0} loading={loading} tone="blue" hint="Registered or seen here" />
            <StatCard icon={Hourglass} label="Pending payments" value={stats.pendingPayments ?? 0} prefix="₹" loading={loading} tone="amber" hint={`${stats.pendingInvoices ?? 0} open invoice${(stats.pendingInvoices ?? 0) === 1 ? '' : 's'}`} />
            <StatCard icon={Wallet} label="Collected vs invoiced" value={stats.totalCollected ?? 0} prefix="₹" loading={loading} tone="green" hint={`of ${formatINR(stats.totalInvoiced ?? 0)} invoiced`} />
          </div>

          <div className="admin-chart-grid">
            <section className="card card-pad chart-card chart-card-wide">
              <SectionHead
                title="Appointments trend"
                subtitle="Bookings and completed visits in your organization over the last 14 days."
                icon={TrendingUp}
              />
              {loading ? <Skeleton style={{ height: 236, borderRadius: 16 }} /> : (
                <TrendChart data={trendData} height={226} emptyLabel="No appointments in the last 14 days yet" />
              )}
            </section>
            <section className="card card-pad chart-card">
              <SectionHead title="Revenue (last 7 days)" subtitle="Payments collected each day." icon={Banknote} />
              {loading ? <Skeleton style={{ height: 190, borderRadius: 16 }} /> : (
                <BarChart
                  data={revenueData}
                  tone="green"
                  height={190}
                  formatValue={(value) => formatINR(value)}
                  emptyLabel="No payments collected yet"
                />
              )}
            </section>
          </div>

          <div className="admin-lower-grid">
            <section className="card card-pad">
              <SectionHead
                title="Today's schedule"
                subtitle={`${data?.todayAppointmentsList?.length || 0} appointment${(data?.todayAppointmentsList?.length || 0) === 1 ? '' : 's'} on ${formatDate(today, { year: true })}`}
                icon={CalendarDays}
                action={<button type="button" className="text-btn" onClick={() => navigate('/appointments')}>All appointments <ArrowUpRight size={14} aria-hidden="true" /></button>}
              />
              {loading ? <SkeletonRows rows={4} /> : (data?.todayAppointmentsList || []).length === 0 ? (
                <EmptyState compact icon={CalendarDays} title="Nothing scheduled today" description="Bookings for today will appear here in time order." />
              ) : (
                <ul className="org-appt-list">
                  {data.todayAppointmentsList.map((appointment) => (
                    <li key={appointment._id}>
                      <span className="org-appt-time">{formatTime(appointment.startAt)}</span>
                      <Avatar name={appointment.patient?.name || 'Patient'} size="sm" />
                      <div className="org-appt-copy">
                        <strong>{appointment.patient?.name || 'Patient'}</strong>
                        <small className="muted">{appointment.doctor?.user?.name || 'Doctor'} · {appointment.doctor?.specialization || 'Consultation'}</small>
                      </div>
                      <StatusBadge status={appointment.status} />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="card card-pad">
              <SectionHead
                title="Pending invoices"
                subtitle="Oldest open bills still awaiting payment."
                icon={Receipt}
                action={<button type="button" className="text-btn" onClick={() => navigate('/billing')}>Billing <ArrowUpRight size={14} aria-hidden="true" /></button>}
              />
              {loading ? <SkeletonRows rows={3} /> : (data?.pendingInvoices || []).length === 0 ? (
                <EmptyState compact icon={CheckCircle2} title="No pending invoices" description="Every finalized invoice has been settled." />
              ) : (
                <ul className="org-pending-invoices">
                  {data.pendingInvoices.map((invoice) => (
                    <li key={invoice._id}>
                      <button type="button" className="org-pending-inv-btn" onClick={() => navigate(`/billing/${invoice._id}`)}>
                        <div>
                          <strong className="mono">{invoice.invoiceNo}</strong>
                          <small className="muted">{invoice.patient?.name || 'Patient'} · {formatDate(invoice.issuedAt, { weekday: false })}</small>
                        </div>
                        <div className="org-pending-inv-amount">
                          <strong>{formatINR(invoice.balanceDue, { decimals: true })}</strong>
                          <StatusBadge status={invoice.status} kind="invoice" />
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="card card-pad">
              <SectionHead title="Recent transactions" subtitle="Latest payments collected or refunded." icon={Wallet} />
              {loading ? <SkeletonRows rows={4} /> : (data?.recentTransactions || []).length === 0 ? (
                <EmptyState compact icon={Wallet} title="No transactions yet" description="Cash and online payments will show up here." />
              ) : (
                <ul className="activity-list org-txn-list">
                  {data.recentTransactions.map((payment) => (
                    <li key={payment._id}>
                      <span className={`payment-method-icon method-${payment.method}`}>
                        <Banknote size={15} aria-hidden="true" />
                      </span>
                      <div className="activity-copy">
                        <strong>{formatINR(payment.amount, { decimals: true })} <span className="muted">· {payment.patient?.name || 'Patient'}</span></strong>
                        <small>{payment.invoice?.invoiceNo || 'Invoice'} · {PAYMENT_METHOD_LABEL[payment.method] || payment.method} · {timeAgo(payment.paidAt || payment.createdAt)}</small>
                      </div>
                      <StatusBadge status={payment.status} kind="payment" />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <div className="report-grid">
            <section className="card card-pad">
              <SectionHead
                title="Doctor workload"
                subtitle="Appointments handled by each doctor in your organization."
                icon={Stethoscope}
                action={<button type="button" className="text-btn" onClick={() => navigate('/org/doctors')}>Manage doctors <ArrowUpRight size={14} aria-hidden="true" /></button>}
              />
              {loading ? <SkeletonRows rows={4} /> : (data?.doctors || []).length === 0 ? (
                <EmptyState
                  compact
                  icon={Stethoscope}
                  title="No doctors yet"
                  description="Add your first doctor so patients can book with your organization."
                  action={<Button size="sm" icon={UserPlus} onClick={() => navigate('/org/doctors')}>Add doctor</Button>}
                />
              ) : (
                <ul className="workload-list">
                  {data.doctors.map((doctor) => {
                    const rate = doctor.totalAppointments ? Math.round((doctor.completedAppointments / doctor.totalAppointments) * 100) : 0;
                    return (
                      <li key={doctor.id}>
                        <Avatar name={doctor.name} size="sm" />
                        <div className="workload-copy">
                          <div className="workload-top">
                            <strong>{doctor.name}</strong>
                            <span className="muted small">{formatINR(doctor.consultationFee)} · {doctor.completedAppointments}/{doctor.totalAppointments} done</span>
                          </div>
                          <small className="muted">{doctor.specialization} · {doctor.todayAppointments} today{doctor.isActive ? '' : ' · inactive'}</small>
                          <div className="progress-track" aria-hidden="true">
                            <span className="progress-fill" style={{ width: `${rate}%` }} />
                          </div>
                        </div>
                        <Badge tone={doctor.isActive ? 'green' : 'slate'} dot>{doctor.isActive ? 'Active' : 'Inactive'}</Badge>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="card card-pad">
              <SectionHead
                title="Recent patients"
                subtitle="Newest patient records linked to your organization."
                icon={Users}
                action={<button type="button" className="text-btn" onClick={() => navigate('/org/patients')}>All patients <ArrowUpRight size={14} aria-hidden="true" /></button>}
              />
              {loading ? <SkeletonRows rows={4} /> : (data?.recentPatients || []).length === 0 ? (
                <EmptyState compact icon={Users} title="No patients yet" description="Register a patient or wait for your first online booking." />
              ) : (
                <ul className="org-patient-list">
                  {data.recentPatients.map((patient) => (
                    <li key={patient._id}>
                      <Avatar name={patient.name} size="sm" />
                      <div>
                        <strong>{patient.name}</strong>
                        <small className="muted">{[patient.phone, patient.email].filter(Boolean).join(' · ') || 'No contact details'}</small>
                      </div>
                      <span className="muted small">{timeAgo(patient.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}

      <NewInvoiceModal
        open={invoiceOpen}
        onClose={() => setInvoiceOpen(false)}
        onCreated={(invoice) => {
          setInvoiceOpen(false);
          dashRes.reload();
          if (invoice?._id) navigate(`/billing/${invoice._id}`);
        }}
      />
    </div>
  );
}
