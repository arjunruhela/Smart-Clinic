import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, CalendarClock, CalendarOff, CalendarPlus, Clock3, Info, Plus,
  RefreshCw, Stethoscope, Timer, Trash2, Users,
} from 'lucide-react';
import { api } from '../api';
import { useAuth, useRealtime, useToast } from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import {
  WEEKDAYS, WEEKDAYS_LONG, dayOfWeek, formatDate, slotDurationOptions, todayStr,
} from '../lib/format';
import {
  Avatar, Badge, Button, ConfirmDialog, EmptyState, ErrorState, Field, Input, Select,
  Skeleton, SkeletonRows, cx,
} from '../components/ui';

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

const toPayload = (window) => ({
  dayOfWeek: window.dayOfWeek,
  startTime: window.startTime,
  endTime: window.endTime,
  slotMinutes: window.slotMinutes,
});

const overlaps = (a, b) => a.startTime < b.endTime && b.startTime < a.endTime;

export default function Availability() {
  const { user } = useAuth();
  const { tick } = useRealtime();
  const toast = useToast();
  const today = todayStr();
  const todayDow = dayOfWeek(today);

  const doctorsRes = useResource('/doctors?limit=100', { tick });
  const myDoctor = (doctorsRes.data || []).find(
    (doctor) => (doctor.user?._id || doctor.user) === (user._id || user.id),
  );
  const doctorId = myDoctor?._id;

  const availability = useResource(doctorId ? `/doctors/${doctorId}/availability` : null, { tick });
  const entries = availability.data || [];
  const weekly = useMemo(() => entries.filter((item) => item.kind === 'weekly'), [entries]);
  const leaves = useMemo(
    () => entries.filter((item) => item.kind === 'leave')
      .sort((a, b) => b.startDate.localeCompare(a.startDate)),
    [entries],
  );

  const byDay = useMemo(() => {
    const map = new Map(DAY_ORDER.map((day) => [day, []]));
    for (const window of weekly) {
      if (!map.has(window.dayOfWeek)) map.set(window.dayOfWeek, []);
      map.get(window.dayOfWeek).push(window);
    }
    for (const list of map.values()) list.sort((a, b) => a.startTime.localeCompare(b.startTime));
    return map;
  }, [weekly]);

  /* ------------------------------- Add window ------------------------------ */
  const [winDay, setWinDay] = useState(1);
  const [winStart, setWinStart] = useState('09:00');
  const [winEnd, setWinEnd] = useState('13:00');
  const [winSlot, setWinSlot] = useState(15);
  const [savingWindow, setSavingWindow] = useState(false);
  const [removingId, setRemovingId] = useState('');
  const [removeTarget, setRemoveTarget] = useState(null);

  const addWindow = async () => {
    if (winStart >= winEnd) {
      toast.error('Check the hours', 'End time must be after start time.');
      return;
    }
    const candidate = {
      dayOfWeek: Number(winDay),
      startTime: winStart,
      endTime: winEnd,
      slotMinutes: Number(winSlot),
    };
    const dayWindows = weekly.filter((item) => item.dayOfWeek === candidate.dayOfWeek);
    if (dayWindows.some((item) => overlaps(item, candidate))) {
      toast.error('Overlapping hours', `${WEEKDAYS[candidate.dayOfWeek]} already has hours that overlap this window.`);
      return;
    }
    setSavingWindow(true);
    try {
      const windows = [...weekly.map(toPayload), candidate];
      await api(`/doctors/${doctorId}/availability`, { method: 'PUT', body: { windows } });
      toast.success('Working hours added', `${WEEKDAYS_LONG[candidate.dayOfWeek]} · ${candidate.startTime}–${candidate.endTime} with ${candidate.slotMinutes}-minute slots.`);
      availability.reload();
    } catch (error) {
      toast.error('Could not save working hours', error.message);
    } finally {
      setSavingWindow(false);
    }
  };

  const removeWindow = async (target) => {
    if (!target) return;
    setRemovingId(target._id);
    try {
      const windows = weekly.filter((item) => item._id !== target._id).map(toPayload);
      await api(`/doctors/${doctorId}/availability`, { method: 'PUT', body: { windows } });
      toast.success('Working hours removed', `${WEEKDAYS[target.dayOfWeek]} · ${target.startTime}–${target.endTime} is no longer offered.`);
      setRemoveTarget(null);
      availability.reload();
    } catch (error) {
      toast.error('Could not remove working hours', error.message);
    } finally {
      setRemovingId('');
    }
  };

  /* -------------------------------- Add leave ------------------------------- */
  const [leaveStart, setLeaveStart] = useState(today);
  const [leaveEnd, setLeaveEnd] = useState(today);
  const [leaveReason, setLeaveReason] = useState('');
  const [savingLeave, setSavingLeave] = useState(false);
  const [conflict, setConflict] = useState(null);

  useEffect(() => {
    if (leaveEnd < leaveStart) setLeaveEnd(leaveStart);
  }, [leaveStart, leaveEnd]);

  const submitLeave = async (cancelAffected = false) => {
    if (!leaveStart || !leaveEnd) {
      toast.error('Pick the dates', 'Choose both a start and end date for your time off.');
      return;
    }
    if (leaveEnd < leaveStart) {
      toast.error('Check the dates', 'The end date must be on or after the start date.');
      return;
    }
    setSavingLeave(true);
    try {
      const body = {
        startDate: leaveStart,
        endDate: leaveEnd,
        cancelAffected,
        ...(leaveReason.trim() && { reason: leaveReason.trim() }),
      };
      const { data } = await api(`/doctors/${doctorId}/leaves`, { method: 'POST', body });
      const cancelled = data?.cancelledAppointments || 0;
      toast.success(
        'Time off added',
        cancelled
          ? `${cancelled} affected appointment${cancelled === 1 ? ' was' : 's were'} cancelled and patients notified.`
          : 'Your schedule now reflects these dates.',
      );
      setConflict(null);
      setLeaveReason('');
      availability.reload();
    } catch (error) {
      const ids = error.details?.appointmentIds;
      if (error.status === 409 && Array.isArray(ids) && ids.length && !cancelAffected) {
        setConflict({ ids });
      } else {
        toast.error('Could not add time off', error.message);
      }
    } finally {
      setSavingLeave(false);
    }
  };

  const removeLeave = async (target) => {
    if (!target) return;
    setRemovingId(target._id);
    try {
      await api(`/doctors/${doctorId}/availability/${target._id}`, { method: 'DELETE' });
      toast.success('Time off removed', 'Those dates are available again.');
      setRemoveTarget(null);
      availability.reload();
    } catch (error) {
      toast.error('Could not remove time off', error.message);
    } finally {
      setRemovingId('');
    }
  };

  if (doctorsRes.loading && !doctorsRes.data) {
    return <div className="card card-pad"><SkeletonRows rows={5} /></div>;
  }

  if (!myDoctor) {
    return (
      <div className="card card-pad">
        <EmptyState
          icon={Stethoscope}
          title="No doctor profile is linked"
          description="Ask an administrator to link your doctor profile to this account so you can manage your working hours."
        />
      </div>
    );
  }

  const name = myDoctor.user?.name || 'Doctor';
  const upcomingLeaves = leaves.filter((leave) => leave.endDate >= today);
  const workingDays = DAY_ORDER.filter((day) => byDay.get(day)?.length);
  const totalWindows = weekly.length;

  return (
    <div className="availability-page stack-lg">
      <section className="card card-pad avo-header">
        <div className="avo-header-profile">
          <Avatar name={name} size="lg" />
          <div>
            <span className="eyebrow"><CalendarClock size={13} aria-hidden="true" /> Weekly schedule</span>
            <h2>{name}</h2>
            <p className="muted">{myDoctor.specialization}{myDoctor.room ? ` · Room ${myDoctor.room}` : ''}</p>
          </div>
        </div>
        <div className="avo-header-stats">
          <div className="avo-stat">
            <span className="avo-stat-icon"><CalendarClock size={17} aria-hidden="true" /></span>
            <div><strong>{workingDays.length}</strong><small>working day{workingDays.length === 1 ? '' : 's'} / week</small></div>
          </div>
          <div className="avo-stat">
            <span className="avo-stat-icon"><Timer size={17} aria-hidden="true" /></span>
            <div><strong>{totalWindows}</strong><small>weekly window{totalWindows === 1 ? '' : 's'}</small></div>
          </div>
          <div className="avo-stat">
            <span className="avo-stat-icon"><CalendarOff size={17} aria-hidden="true" /></span>
            <div><strong>{upcomingLeaves.length}</strong><small>upcoming time off</small></div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            icon={RefreshCw}
            className={cx(availability.refreshing && 'is-spinning')}
            onClick={availability.reload}
          >
            Refresh
          </Button>
        </div>
      </section>

      {availability.error && !availability.data ? (
        <div className="card card-pad"><ErrorState message={availability.error} onRetry={availability.reload} /></div>
      ) : availability.loading && !availability.data ? (
        <div className="avo-layout">
          <div className="card card-pad"><SkeletonRows rows={6} /></div>
          <div className="card card-pad"><Skeleton style={{ height: 280, borderRadius: 18 }} /></div>
        </div>
      ) : (
        <div className="avo-layout">
          <div className="stack-lg">
            <section className="card card-pad">
              <div className="card-head">
                <div className="card-head-title">
                  <span className="card-head-icon"><CalendarClock size={17} aria-hidden="true" /></span>
                  <div>
                    <h3>Your week at a glance</h3>
                    <p className="card-sub">Patients can book any open slot inside these windows.</p>
                  </div>
                </div>
                <Badge tone="teal">{totalWindows} window{totalWindows === 1 ? '' : 's'}</Badge>
              </div>

              <div className="week-grid">
                {DAY_ORDER.map((day) => {
                  const windows = byDay.get(day) || [];
                  const isToday = todayDow === day;
                  return (
                    <div className={cx('day-card', windows.length === 0 && 'is-closed')} key={day}>
                      <div className="day-card-head">
                        <strong>{WEEKDAYS[day]}</strong>
                        {windows.length > 0 ? (
                          <span className="day-count">{windows.length}</span>
                        ) : (
                          <span className="day-off">Off</span>
                        )}
                      </div>
                      <div className="day-windows">
                        {windows.length === 0 ? (
                          <span className="day-closed-text">No hours</span>
                        ) : windows.map((window) => (
                          <div className="day-window" key={window._id}>
                            <div>
                              <strong>{window.startTime} – {window.endTime}</strong>
                              <small>{window.slotMinutes} min slots</small>
                            </div>
                            <button
                              type="button"
                              className="icon-btn tiny danger-hover"
                              onClick={() => setRemoveTarget({ type: 'window', item: window })}
                              aria-label={`Remove ${WEEKDAYS[day]} ${window.startTime} to ${window.endTime}`}
                              title="Remove this window"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="day-add"
                        onClick={() => { setWinDay(day); document.getElementById('add-window-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }}
                      >
                        <Plus size={13} aria-hidden="true" /> Add hours
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="card card-pad">
              <div className="card-head">
                <div className="card-head-title">
                  <span className="card-head-icon"><CalendarOff size={17} aria-hidden="true" /></span>
                  <div>
                    <h3>Time off</h3>
                    <p className="card-sub">Blocked dates — no slots are offered and existing bookings can be cancelled.</p>
                  </div>
                </div>
                <Badge tone="slate">{leaves.length} total</Badge>
              </div>

              {leaves.length === 0 ? (
                <EmptyState
                  compact
                  icon={CalendarOff}
                  title="No time off scheduled"
                  description="Add a leave period whenever you need a break — we will handle your bookings."
                />
              ) : (
                <ul className="leave-list">
                  {leaves.map((leave) => {
                    const state = leave.endDate < today ? 'past' : leave.startDate > today ? 'upcoming' : 'active';
                    return (
                      <li className={cx('leave-item', `is-${state}`)} key={leave._id}>
                        <span className="leave-item-icon"><CalendarOff size={18} aria-hidden="true" /></span>
                        <div className="leave-item-copy">
                          <div className="leave-item-top">
                            <strong>
                              {formatDate(leave.startDate, { weekday: false, year: true })}
                              {leave.endDate !== leave.startDate && ` → ${formatDate(leave.endDate, { weekday: false, year: true })}`}
                            </strong>
                            <Badge tone={state === 'active' ? 'green' : state === 'upcoming' ? 'amber' : 'slate'} dot>
                              {state === 'active' ? 'Ongoing' : state === 'upcoming' ? 'Upcoming' : 'Past'}
                            </Badge>
                          </div>
                          {leave.reason && <p>{leave.reason}</p>}
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={Trash2}
                          loading={removingId === leave._id}
                          onClick={() => setRemoveTarget({ type: 'leave', item: leave })}
                        >
                          Remove
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="leave-form">
                <div className="leave-form-title">
                  <span className="card-head-icon"><CalendarPlus size={17} aria-hidden="true" /></span>
                  <div>
                    <strong>Add time off</strong>
                    <p className="muted small">Inclusive dates. Patients cannot book slots on these days.</p>
                  </div>
                </div>
                <div className="form-grid form-grid-4">
                  <Field label="From" htmlFor="leave-start">
                    <Input
                      id="leave-start"
                      type="date"
                      value={leaveStart}
                      onChange={(event) => setLeaveStart(event.target.value)}
                    />
                  </Field>
                  <Field label="To" htmlFor="leave-end">
                    <Input
                      id="leave-end"
                      type="date"
                      min={leaveStart}
                      value={leaveEnd}
                      onChange={(event) => setLeaveEnd(event.target.value)}
                    />
                  </Field>
                  <Field label="Reason" optional htmlFor="leave-reason" className="span-2">
                    <Input
                      id="leave-reason"
                      maxLength={200}
                      placeholder="e.g. Medical conference, family leave…"
                      value={leaveReason}
                      onChange={(event) => setLeaveReason(event.target.value)}
                    />
                  </Field>
                </div>
                <div className="card-actions">
                  <span className="muted small">
                    <Info size={14} aria-hidden="true" /> If appointments already exist in this period, you can choose to cancel them.
                  </span>
                  <Button icon={CalendarOff} onClick={() => submitLeave(false)} loading={savingLeave}>
                    Add time off
                  </Button>
                </div>
              </div>
            </section>
          </div>

          <aside className="stack-lg">
            <section className="card card-pad" id="add-window-form">
              <div className="card-head">
                <div className="card-head-title">
                  <span className="card-head-icon"><CalendarPlus size={17} aria-hidden="true" /></span>
                  <div>
                    <h3>Add working hours</h3>
                    <p className="card-sub">Create a recurring weekly window for patients to book.</p>
                  </div>
                </div>
              </div>
              <div className="form-grid">
                <Field label="Day of week" htmlFor="win-day">
                  <Select id="win-day" value={winDay} onChange={(event) => setWinDay(Number(event.target.value))}>
                    {DAY_ORDER.map((day) => (
                      <option key={day} value={day}>{WEEKDAYS_LONG[day]}</option>
                    ))}
                  </Select>
                </Field>
                <div className="form-grid form-grid-2">
                  <Field label="Starts" htmlFor="win-start">
                    <Input
                      id="win-start"
                      type="time"
                      step="300"
                      value={winStart}
                      onChange={(event) => setWinStart(event.target.value)}
                    />
                  </Field>
                  <Field label="Ends" htmlFor="win-end">
                    <Input
                      id="win-end"
                      type="time"
                      step="300"
                      value={winEnd}
                      onChange={(event) => setWinEnd(event.target.value)}
                    />
                  </Field>
                </div>
                <Field label="Slot length" htmlFor="win-slot" hint="How long each appointment lasts inside this window.">
                  <Select id="win-slot" value={winSlot} onChange={(event) => setWinSlot(Number(event.target.value))}>
                    {slotDurationOptions.map((minutes) => (
                      <option key={minutes} value={minutes}>{minutes} minutes</option>
                    ))}
                  </Select>
                </Field>
                <div className="window-preview">
                  <Clock3 size={15} aria-hidden="true" />
                  <span>
                    {WEEKDAYS_LONG[Number(winDay)]} · {winStart}–{winEnd} ·{' '}
                    {winStart < winEnd
                      ? `${Math.floor((toMinutes(winEnd) - toMinutes(winStart)) / Number(winSlot))} slot${Math.floor((toMinutes(winEnd) - toMinutes(winStart)) / Number(winSlot)) === 1 ? '' : 's'} of ${winSlot} min`
                      : 'check the times'}
                  </span>
                </div>
                <Button icon={Plus} onClick={addWindow} loading={savingWindow} className="btn-block">
                  Add to weekly hours
                </Button>
              </div>
            </section>

            <section className="card card-pad avo-tips">
              <h3><Users size={17} aria-hidden="true" /> How scheduling works</h3>
              <ul className="tips-list">
                <li><span>1</span><p><strong>Slots are generated from windows.</strong> A 09:00–13:00 window with 15-minute slots offers 16 bookable times.</p></li>
                <li><span>2</span><p><strong>Bookings never double up.</strong> Once a patient books a slot, it disappears for everyone else instantly.</p></li>
                <li><span>3</span><p><strong>Leave blocks the whole day.</strong> Existing bookings in that period are cancelled only with your confirmation, and patients are notified.</p></li>
              </ul>
            </section>
          </aside>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title={removeTarget?.type === 'leave' ? 'Remove this time off?' : 'Remove these working hours?'}
        message={removeTarget?.type === 'leave'
          ? `${formatDate(removeTarget.item.startDate, { weekday: false, year: true })}${removeTarget.item.endDate !== removeTarget.item.startDate ? ` → ${formatDate(removeTarget.item.endDate, { weekday: false, year: true })}` : ''} will be available for booking again. Appointments that were cancelled earlier stay cancelled.`
          : `${removeTarget ? `${WEEKDAYS_LONG[removeTarget.item.dayOfWeek]} ${removeTarget.item.startTime}–${removeTarget.item.endTime}` : ''} will no longer be offered. Existing booked appointments in this window are not cancelled automatically.`}
        confirmLabel={removeTarget?.type === 'leave' ? 'Remove time off' : 'Remove hours'}
        tone="danger"
        icon={AlertTriangle}
        loading={Boolean(removeTarget) && removingId === removeTarget?.item?._id}
        onClose={() => setRemoveTarget(null)}
        onConfirm={() => (removeTarget?.type === 'leave' ? removeLeave(removeTarget.item) : removeWindow(removeTarget?.item))}
      />

      <ConfirmDialog
        open={Boolean(conflict)}
        title="Appointments already booked"
        message={conflict
          ? `${conflict.ids.length} appointment${conflict.ids.length === 1 ? '' : 's'} fall within this leave period. Adding the leave will cancel ${conflict.ids.length === 1 ? 'it' : 'them'} and notify the patient${conflict.ids.length === 1 ? '' : 's'}. Do you want to continue?`
          : ''}
        confirmLabel="Cancel appointments & save leave"
        cancelLabel="Keep appointments"
        tone="danger"
        icon={AlertTriangle}
        loading={savingLeave}
        onClose={() => setConflict(null)}
        onConfirm={() => submitLeave(true)}
      />
    </div>
  );
}

function toMinutes(time) {
  const [hours, minutes] = String(time).split(':').map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}
