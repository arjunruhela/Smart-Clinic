import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarClock, CalendarDays, CalendarX2, CheckCheck, Clock3, FileHeart, FileText,
  ListFilter, RefreshCw, Stethoscope, Ticket, UserX, X, XCircle,
} from 'lucide-react';
import { api } from '../api';
import { useAuth, useRealtime, useToast } from '../context/AppProviders';
import { useNow, useResource } from '../hooks/useResource';
import {
  formatDate, formatDateTime, formatTime, istParts, relativeDay, statusMeta, todayStr,
} from '../lib/format';
import {
  Avatar, Badge, Button, ConfirmDialog, EmptyState, ErrorState, Field, Pagination,
  Segmented, Select, SkeletonRows, StatusBadge, cx,
} from '../components/ui';
import {
  CancelModal, DoctorSelect, QueueToken, RescheduleModal,
} from '../components/AppointmentBits';
import { ConsultationWorkspace } from '../components/ConsultationWorkspace';

const STATUS_OPTIONS = {
  upcoming: [
    { value: 'booked', label: 'Booked' },
    { value: 'checked_in', label: 'Checked in' },
    { value: 'in_progress', label: 'In consultation' },
  ],
  past: [
    { value: 'completed', label: 'Completed' },
    { value: 'cancelled', label: 'Cancelled' },
    { value: 'no_show', label: 'No-show' },
  ],
};

export default function Appointments() {
  const { user } = useAuth();
  const { tick } = useRealtime();
  const toast = useToast();
  const navigate = useNavigate();
  const today = todayStr();
  const now = useNow(30000);
  const role = user.role;
  const isPatient = role === 'patient';

  const [scope, setScope] = useState('upcoming');
  const [status, setStatus] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [date, setDate] = useState('');
  const [page, setPage] = useState(1);

  const [rescheduleTarget, setRescheduleTarget] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [noShowTarget, setNoShowTarget] = useState(null);
  const [actionBusy, setActionBusy] = useState('');
  const [workspace, setWorkspace] = useState(null);

  const doctorsRes = useResource(!isPatient && role !== 'doctor' ? '/doctors?limit=100' : null, { tick });
  const doctors = doctorsRes.data || [];

  const query = useMemo(() => {
    const params = new URLSearchParams();
    params.set('scope', scope);
    params.set('limit', '8');
    params.set('page', String(page));
    if (status) params.set('status', status);
    if (doctorId && !isPatient && role !== 'doctor') params.set('doctorId', doctorId);
    if (date && !isPatient) params.set('date', date);
    return `/appointments?${params.toString()}`;
  }, [scope, page, status, doctorId, date, isPatient, role]);

  const list = useResource(query, { tick });
  const appointments = list.data || [];

  const changeScope = (next) => {
    setScope(next);
    setStatus('');
    setPage(1);
  };

  const resetFilters = () => {
    setStatus('');
    setDoctorId('');
    setDate('');
    setPage(1);
  };

  const hasFilters = Boolean(status || doctorId || date);

  const refresh = () => list.reload();

  const act = async (appointment, path, { successTitle, successMessage } = {}) => {
    setActionBusy(appointment._id);
    try {
      await api(path, { method: 'POST' });
      toast.success(successTitle || 'Updated', successMessage);
      list.reload();
    } catch (error) {
      toast.error('Action could not be completed', error.message);
    } finally {
      setActionBusy('');
    }
  };

  const checkIn = (appointment) => act(
    appointment,
    `/appointments/${appointment._id}/check-in`,
    {
      successTitle: 'Patient checked in',
      successMessage: `${appointment.patient?.name || 'Patient'} joined ${appointment.doctor?.user?.name || 'the doctor'}'s live queue.`,
    },
  );

  const confirmNoShow = async () => {
    if (!noShowTarget) return;
    setActionBusy(noShowTarget._id);
    try {
      await api(`/appointments/${noShowTarget._id}/no-show`, { method: 'POST' });
      toast.success('Marked as no-show', 'The time slot has been released for other patients.');
      setNoShowTarget(null);
      list.reload();
    } catch (error) {
      toast.error('Could not mark as no-show', error.message);
    } finally {
      setActionBusy('');
    }
  };

  const startConsultation = async (appointment) => {
    setActionBusy(appointment._id);
    try {
      await api(`/appointments/${appointment._id}/start`, { method: 'POST' });
      toast.success('Consultation started', `${appointment.patient?.name || 'Patient'} is now with you.`);
      list.reload();
      setWorkspace(appointment._id);
    } catch (error) {
      toast.error('Could not start consultation', error.message);
    } finally {
      setActionBusy('');
    }
  };

  const viewRecordFor = (appointment) => {
    if (isPatient) navigate(`/records?visit=${appointment._id}`);
    else setWorkspace(appointment._id);
  };

  const nowMs = new Date(now).getTime();

  return (
    <div className="stack-lg">
      <section className="card toolbar-card">
        <div className="toolbar-row">
          <Segmented
            ariaLabel="Appointment period"
            value={scope}
            onChange={changeScope}
            options={[
              { value: 'upcoming', label: 'Upcoming' },
              { value: 'past', label: 'Past' },
            ]}
          />
          <div className="toolbar-filters">
            {!isPatient && (
              <label className="filter-field">
                <span>Date</span>
                <div className="filter-date">
                  <input
                    type="date"
                    value={date}
                    aria-label="Filter by date"
                    onChange={(event) => { setDate(event.target.value); setPage(1); }}
                  />
                  {date && (
                    <button type="button" className="filter-clear" onClick={() => { setDate(''); setPage(1); }} aria-label="Clear date filter">
                      <X size={13} />
                    </button>
                  )}
                </div>
              </label>
            )}
            <Field label="Status" className="filter-field">
              <Select
                value={status}
                aria-label="Filter by status"
                onChange={(event) => { setStatus(event.target.value); setPage(1); }}
              >
                <option value="">All statuses</option>
                {STATUS_OPTIONS[scope].map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </Select>
            </Field>
            {!isPatient && role !== 'doctor' && (
              <Field label="Doctor" className="filter-field filter-field-wide">
                <DoctorSelect
                  doctors={doctors}
                  value={doctorId}
                  onChange={(value) => { setDoctorId(value); setPage(1); }}
                  placeholder="All doctors"
                />
              </Field>
            )}
            {hasFilters && (
              <Button variant="ghost" size="sm" icon={X} onClick={resetFilters}>Clear</Button>
            )}
          </div>
          <Button
            variant="secondary"
            size="sm"
            icon={RefreshCw}
            className={cx('toolbar-refresh', list.refreshing && 'is-spinning')}
            onClick={refresh}
            aria-label="Refresh appointments"
          >
            Refresh
          </Button>
        </div>
        {date && (
          <div className="toolbar-sub">
            <CalendarDays size={15} aria-hidden="true" />
            <span>Showing visits on <strong>{formatDate(date, { weekday: true, year: true })}</strong></span>
          </div>
        )}
      </section>

      {list.error && !list.data ? (
        <div className="card card-pad">
          <ErrorState message={list.error} onRetry={list.reload} />
        </div>
      ) : list.loading && !list.data ? (
        <div className="card card-pad"><SkeletonRows rows={5} /></div>
      ) : appointments.length === 0 ? (
        <div className="card card-pad">
          {hasFilters ? (
            <EmptyState
              icon={ListFilter}
              title="No appointments match these filters"
              description="Try a different status, doctor or date — or clear the filters to see everything."
              action={<Button variant="secondary" icon={X} onClick={resetFilters}>Clear filters</Button>}
            />
          ) : scope === 'upcoming' ? (
            <EmptyState
              icon={CalendarDays}
              title="Nothing coming up"
              description={isPatient
                ? 'When you book a visit it will show up here with live queue updates on the day.'
                : 'There are no upcoming appointments in this view right now.'}
              action={isPatient ? <Button icon={CalendarClock} onClick={() => navigate('/book')}>Book a visit</Button> : null}
            />
          ) : (
            <EmptyState
              icon={FileHeart}
              title="No past appointments"
              description={isPatient
                ? 'Completed, cancelled and missed visits will be listed here once they happen.'
                : 'Once visits wrap up they will appear here for reference.'}
            />
          )}
        </div>
      ) : (
        <div className={cx('appt-list', list.refreshing && 'is-refreshing')}>
          {appointments.map((appointment) => {
            const parts = istParts(appointment.startAt);
            const patientName = appointment.patient?.name || 'Patient';
            const doctorName = appointment.doctor?.user?.name || 'Doctor';
            const isToday = appointment.date === today;
            const isPastScope = scope === 'past';
            const statusTone = statusMeta[appointment.status]?.tone || 'slate';

            const isOrgStaff = role === 'receptionist' || role === 'org_admin';
            const canReschedule = appointment.status === 'booked'
              && (isPatient || isOrgStaff || role === 'admin')
              && (!isPatient || new Date(appointment.startAt).getTime() > nowMs);
            const canCancel = isPatient
              ? appointment.status === 'booked' && new Date(appointment.startAt).getTime() > nowMs
              : ['booked', 'checked_in'].includes(appointment.status);
            const canCheckIn = (isOrgStaff || role === 'admin')
              && appointment.status === 'booked' && isToday;
            const canNoShow = (isOrgStaff || role === 'admin' || role === 'doctor')
              && ['booked', 'checked_in'].includes(appointment.status)
              && new Date(appointment.startAt).getTime() <= nowMs;
            const canStart = role === 'doctor' && appointment.status === 'checked_in' && isToday;
            const busy = actionBusy === appointment._id;

            return (
              <article className={cx('card appt-card', `appt-${statusTone}`, isToday && 'is-today')} key={appointment._id}>
                <div className="appt-date">
                  <span>{isToday ? 'Today' : relativeDay(appointment.date)}</span>
                  <strong>{parts.d}</strong>
                  <small>{formatDate(appointment.date, { weekday: true }).split(',')[0]} · {parts.m < 10 ? '0' : ''}{parts.m}/{parts.y}</small>
                </div>

                <div className="appt-main">
                  <div className="appt-top">
                    <div className="appt-who">
                      {isPatient ? (
                        <>
                          <Avatar name={doctorName} size="md" />
                          <div>
                            <strong>{doctorName}</strong>
                            <small>{appointment.doctor?.specialization || 'Consultation'}</small>
                          </div>
                        </>
                      ) : (
                        <>
                          <Avatar name={patientName} size="md" />
                          <div>
                            <strong>{patientName}</strong>
                            <small>{doctorName} · {appointment.doctor?.specialization || 'Consultation'}</small>
                          </div>
                        </>
                      )}
                    </div>
                    <div className="appt-badges">
                      <StatusBadge status={appointment.status} />
                      {appointment.type === 'walk_in' && <Badge tone="amber">Walk-in</Badge>}
                      {isToday && !isPastScope && <Badge tone="teal" dot>Today</Badge>}
                    </div>
                  </div>

                  <div className="appt-meta">
                    <span><Clock3 size={15} aria-hidden="true" /> {formatTime(appointment.startAt)} – {formatTime(appointment.endAt)}</span>
                    <span><CalendarDays size={15} aria-hidden="true" /> {formatDate(appointment.startAt, { weekday: true, year: true })}</span>
                    {appointment.reason && <span><FileText size={15} aria-hidden="true" /> {appointment.reason}</span>}
                  </div>

                  {appointment.status === 'cancelled' && appointment.cancelReason && (
                    <p className="appt-note appt-note-rose">
                      <XCircle size={14} aria-hidden="true" /> Cancelled: {appointment.cancelReason}
                    </p>
                  )}
                  {appointment.status === 'completed' && appointment.completedAt && (
                    <p className="appt-note appt-note-green">
                      <CheckCheck size={14} aria-hidden="true" /> Completed at {formatTime(appointment.completedAt)}
                    </p>
                  )}
                </div>

                <div className="appt-actions">
                  {appointment.status === 'in_progress' && (
                    <Badge tone="violet" dot>In consultation</Badge>
                  )}

                  {canCheckIn && (
                    <Button size="sm" icon={Ticket} loading={busy} onClick={() => checkIn(appointment)}>
                      Check in
                    </Button>
                  )}
                  {canStart && (
                    <Button size="sm" icon={Stethoscope} loading={busy} onClick={() => startConsultation(appointment)}>
                      Start consultation
                    </Button>
                  )}
                  {role === 'doctor' && appointment.status === 'in_progress' && (
                    <Button size="sm" icon={Stethoscope} onClick={() => viewRecordFor(appointment)}>
                      Open consultation
                    </Button>
                  )}
                  {role === 'doctor' && appointment.status === 'completed' && (
                    <Button size="sm" variant="secondary" icon={FileHeart} onClick={() => viewRecordFor(appointment)}>
                      View record
                    </Button>
                  )}
                  {isPatient && appointment.status === 'completed' && (
                    <Button size="sm" variant="secondary" icon={FileHeart} onClick={() => viewRecordFor(appointment)}>
                      View records
                    </Button>
                  )}
                  {isPatient && appointment.status === 'checked_in' && (
                    <Badge tone="amber" dot>Checked in</Badge>
                  )}
                  {canReschedule && (
                    <Button size="sm" variant="secondary" icon={CalendarClock} onClick={() => setRescheduleTarget(appointment)}>
                      Reschedule
                    </Button>
                  )}
                  {canCancel && (
                    <Button size="sm" variant="ghost" icon={XCircle} onClick={() => setCancelTarget(appointment)}>
                      Cancel
                    </Button>
                  )}
                  {canNoShow && (
                    <Button size="sm" variant="ghost" icon={UserX} onClick={() => setNoShowTarget(appointment)}>
                      No-show
                    </Button>
                  )}
                  {role === 'doctor' && appointment.status === 'checked_in' && !isToday && (
                    <span className="appt-hint">Start on the day of the visit</span>
                  )}
                </div>

                {isPatient && appointment.status === 'checked_in' && (
                  <div className="appt-queue">
                    <QueueToken appointmentId={appointment._id} />
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {list.meta && list.data && (
        <div className="card pagination-card">
          <Pagination meta={list.meta} onPage={setPage} loading={list.refreshing} />
        </div>
      )}

      <RescheduleModal
        open={Boolean(rescheduleTarget)}
        appointment={rescheduleTarget}
        onClose={() => setRescheduleTarget(null)}
        onDone={refresh}
      />
      <CancelModal
        open={Boolean(cancelTarget)}
        appointment={cancelTarget}
        onClose={() => setCancelTarget(null)}
        onDone={refresh}
        title={isPatient ? 'Cancel appointment' : `Cancel ${cancelTarget?.patient?.name || 'patient'}'s appointment`}
      />
      <ConfirmDialog
        open={Boolean(noShowTarget)}
        title="Mark as no-show?"
        message={noShowTarget
          ? `${noShowTarget.patient?.name || 'This patient'} did not attend the ${formatDateTime(noShowTarget.startAt)} visit with ${noShowTarget.doctor?.user?.name || 'the doctor'}. The slot will be released.`
          : ''}
        confirmLabel="Mark no-show"
        tone="danger"
        icon={UserX}
        loading={Boolean(noShowTarget) && actionBusy === noShowTarget._id}
        onClose={() => setNoShowTarget(null)}
        onConfirm={confirmNoShow}
      />

      {workspace && (
        <ConsultationWorkspace
          appointmentId={workspace}
          open
          onClose={() => setWorkspace(null)}
          onChanged={refresh}
        />
      )}
    </div>
  );
}
