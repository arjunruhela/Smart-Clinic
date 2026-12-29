import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight, BadgeCheck, Building2, CalendarCheck2, CalendarDays, CheckCircle2,
  Clock3, DoorOpen, FileText, GraduationCap, Hourglass, MapPin, RefreshCw, Sparkles,
  Stethoscope, Ticket, UserRound, Users, X,
} from 'lucide-react';
import { api } from '../api';
import { useRealtime, useToast } from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import {
  SPECIALIZATION_TONES, WEEKDAYS, dayOfWeek, formatDate, formatDateTime, formatTime,
  todayStr,
} from '../lib/format';
import { SlotPicker } from '../components/SlotPicker';
import {
  Avatar, Badge, Button, EmptyState, ErrorState, Field, Skeleton, Textarea, cx,
} from '../components/ui';

function availabilitySummary(entries, today) {
  const weekly = (entries || []).filter((item) => (item.kind ?? 'weekly') === 'weekly');
  const leaves = (entries || [])
    .filter((item) => (item.kind ?? 'leave') === 'leave' && item.endDate >= today)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  const byDay = new Map();
  for (const item of weekly) {
    if (!byDay.has(item.dayOfWeek)) byDay.set(item.dayOfWeek, []);
    byDay.get(item.dayOfWeek).push(item);
  }
  return { byDay, leaves };
}

/** Map a discovery doctor (across all approved organizations) onto the legacy doctor card shape. */
function fromDiscovery(item) {
  return {
    _id: item.id,
    user: { name: item.name },
    specialization: item.specialization,
    qualifications: item.qualifications,
    bio: item.bio,
    experienceYears: item.experienceYears,
    consultationFee: item.consultationFee,
    clinic: item.org ? {
      _id: item.org.id,
      name: item.org.name,
      city: item.org.city,
      logoUrl: item.org.logoUrl,
    } : null,
  };
}

export default function Book() {
  const toast = useToast();
  const navigate = useNavigate();
  const { tick } = useRealtime();
  const today = todayStr();

  const doctorsRes = useResource('/discover/doctors?limit=50', { tick });
  const doctors = useMemo(
    () => (doctorsRes.data || []).map(fromDiscovery)
      .sort((a, b) => (a.user?.name || '').localeCompare(b.user?.name || '')),
    [doctorsRes.data],
  );

  const waitlistRes = useResource('/waitlist?limit=20', { tick });
  const waitlistEntries = waitlistRes.data || [];
  const activeWaitlist = waitlistEntries.filter((entry) => ['waiting', 'notified'].includes(entry.status));
  const offers = waitlistEntries.filter((entry) => entry.status === 'notified');

  const [doctorId, setDoctorId] = useState('');
  const [date, setDate] = useState(today);
  const [selected, setSelected] = useState(null);
  const [reason, setReason] = useState('');
  const [booking, setBooking] = useState(false);
  const [success, setSuccess] = useState(null);
  const [slotTick, setSlotTick] = useState(0);
  const [waitlistBusy, setWaitlistBusy] = useState('');
  const [joining, setJoining] = useState(false);

  const doctor = doctors.find((item) => item._id === doctorId) || null;
  const doctorIndex = doctors.findIndex((item) => item._id === doctorId);
  const tone = doctor ? SPECIALIZATION_TONES[Math.max(0, doctorIndex) % SPECIALIZATION_TONES.length] : 'teal';

  const doctorDetail = useResource(doctorId ? `/discover/doctors/${doctorId}` : null, { tick });
  const { byDay, leaves } = useMemo(() => {
    const detail = doctorDetail.data;
    if (detail) {
      const windows = (detail.availability || []).map((item) => ({ ...item, kind: item.kind || 'weekly' }));
      const leaveRows = (detail.leaves || []).map((item) => ({ ...item, kind: item.kind || 'leave' }));
      return availabilitySummary([...windows, ...leaveRows], today);
    }
    return availabilitySummary([], today);
  }, [doctorDetail.data, today]);

  // Reset the selected time whenever the doctor changes.
  useEffect(() => {
    setSelected(null);
    setDate(today);
  }, [doctorId, today]);

  const selectDoctor = (id) => {
    setSuccess(null);
    setDoctorId(id);
    setSlotTick((n) => n + 1);
  };

  const confirmBooking = async () => {
    if (!doctor || !selected) return;
    setBooking(true);
    try {
      const body = {
        doctorId: doctor._id,
        startAt: selected,
        ...(reason.trim() && { reason: reason.trim() }),
      };
      await api('/appointments', { method: 'POST', body });
      setSuccess({ doctor, startAt: selected, reason: reason.trim() });
      toast.success('Appointment confirmed', `${formatDateTime(selected)} with ${doctor.user?.name || 'your doctor'}.`);
      setSelected(null);
      setReason('');
      setSlotTick((n) => n + 1);
      waitlistRes.reload();
    } catch (error) {
      toast.error('Could not book the appointment', error.message);
      setSlotTick((n) => n + 1);
    } finally {
      setBooking(false);
    }
  };

  const joinWaitlist = async () => {
    if (!doctor) return;
    setJoining(true);
    try {
      await api('/waitlist', { method: 'POST', body: { doctorId: doctor._id, date } });
      toast.success('You are on the waitlist', `We will notify you the moment a slot opens on ${formatDate(date)}.`);
      waitlistRes.reload();
    } catch (error) {
      if (error.status === 409 && /still open/i.test(error.message)) {
        toast.info('Slots just opened up', 'Pick a time above before joining the waitlist.');
        setSlotTick((n) => n + 1);
      } else {
        toast.error('Could not join the waitlist', error.message);
      }
    } finally {
      setJoining(false);
    }
  };

  const claimOffer = async (entry, startAt) => {
    setWaitlistBusy(`${entry._id}:${startAt}`);
    try {
      await api(`/waitlist/${entry._id}/claim`, { method: 'POST', body: { startAt } });
      toast.success('Slot claimed', `Your visit is confirmed for ${formatDateTime(startAt)}.`);
      waitlistRes.reload();
      setSlotTick((n) => n + 1);
      navigate('/appointments');
    } catch (error) {
      toast.error('Could not claim that slot', error.message);
      waitlistRes.reload();
    } finally {
      setWaitlistBusy('');
    }
  };

  const leaveWaitlist = async (entry) => {
    setWaitlistBusy(entry._id);
    try {
      await api(`/waitlist/${entry._id}`, { method: 'DELETE' });
      toast.success('Removed from the waitlist');
      waitlistRes.reload();
    } catch (error) {
      toast.error('Could not leave the waitlist', error.message);
    } finally {
      setWaitlistBusy('');
    }
  };

  if (doctorsRes.error && !doctorsRes.data) {
    return (
      <div className="card card-pad">
        <ErrorState message={doctorsRes.error} onRetry={doctorsRes.reload} />
      </div>
    );
  }

  return (
    <div className="book-page">
      <div className="book-main stack-lg">
        {success && (
          <section className="card success-panel" role="status">
            <span className="success-burst" aria-hidden="true"><CheckCircle2 size={26} /></span>
            <div className="success-copy">
              <span className="eyebrow"><Sparkles size={13} aria-hidden="true" /> You&apos;re all set</span>
              <h2>Appointment confirmed</h2>
              <p>
                {formatDate(success.startAt, { weekday: true, year: true })} at {formatTime(success.startAt)} with{' '}
                <strong>{success.doctor.user?.name}</strong> ({success.doctor.specialization}).
                {success.doctor.room ? ` Room ${success.doctor.room}.` : ''} We&apos;ve added it to your upcoming visits.
              </p>
              <div className="success-actions">
                <Button icon={CalendarDays} onClick={() => navigate('/appointments')}>View my appointments</Button>
                <Button variant="secondary" icon={RefreshCw} onClick={() => setSuccess(null)}>Book another visit</Button>
              </div>
            </div>
            <button type="button" className="icon-btn" onClick={() => setSuccess(null)} aria-label="Dismiss confirmation">
              <X size={17} />
            </button>
          </section>
        )}

        {offers.length > 0 && (
          <section className="card card-pad offer-card">
            <div className="card-head">
              <div className="card-head-title">
                <span className="card-head-icon"><Ticket size={17} aria-hidden="true" /></span>
                <div>
                  <h3>A slot opened up for you</h3>
                  <p className="card-sub">Claim it before someone else does — offers go to whoever claims first.</p>
                </div>
              </div>
              <Badge tone="amber" dot>{offers.length} live offer{offers.length === 1 ? '' : 's'}</Badge>
            </div>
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
                        loading={waitlistBusy === `${entry._id}:${slot}`}
                        onClick={() => claimOffer(entry, slot)}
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

        {/* Step 1 — doctor */}
        <section className="card card-pad">
          <div className="step-head">
            <span className="step-num">1</span>
            <div>
              <h2>Choose a doctor</h2>
              <p>Pick the specialist who best fits what you need — across every hospital and clinic on SmartClinic.</p>
            </div>
          </div>
          <div className="book-find-banner">
            <div>
              <strong>Looking for a specific doctor or another hospital?</strong>
              <span className="muted small">Search by name, specialty, organization, fee and available dates.</span>
            </div>
            <Button variant="secondary" size="sm" icon={Stethoscope} onClick={() => navigate('/doctors')}>
              Search all doctors
            </Button>
          </div>
          {doctorsRes.loading && !doctors.length ? (
            <div className="doctor-grid">
              {[0, 1, 2, 3].map((item) => (
                <div className="doctor-card is-skeleton" key={item}>
                  <Skeleton style={{ width: 52, height: 52, borderRadius: 16 }} />
                  <Skeleton style={{ width: '62%', height: 15, marginTop: 16 }} />
                  <Skeleton style={{ width: '44%', height: 12, marginTop: 9 }} />
                  <Skeleton style={{ width: '100%', height: 34, marginTop: 18, borderRadius: 12 }} />
                </div>
              ))}
            </div>
          ) : doctors.length === 0 ? (
            <EmptyState icon={Stethoscope} title="No doctors available" description="Please check back soon — the clinic team is updating schedules." />
          ) : (
            <div className="doctor-grid" role="radiogroup" aria-label="Doctors">
              {doctors.map((item, index) => {
                const active = item._id === doctorId;
                const itemTone = SPECIALIZATION_TONES[index % SPECIALIZATION_TONES.length];
                return (
                  <button
                    key={item._id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={cx('doctor-card', `tone-${itemTone}`, active && 'is-active')}
                    onClick={() => selectDoctor(item._id)}
                  >
                    <div className="doctor-card-top">
                      <Avatar name={item.user?.name || 'Doctor'} size="lg" />
                      {active && <span className="doctor-picked"><BadgeCheck size={18} aria-hidden="true" /></span>}
                    </div>
                    <strong className="doctor-name">{item.user?.name}</strong>
                    <span className="doctor-spec">{item.specialization}</span>
                    <div className="doctor-facts">
                      {item.qualifications && (
                        <span><GraduationCap size={14} aria-hidden="true" /> {item.qualifications}</span>
                      )}
                      {item.room && <span><DoorOpen size={14} aria-hidden="true" /> Room {item.room}</span>}
                      {item.clinic?.name && <span><Building2 size={14} aria-hidden="true" /> {item.clinic.name}</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Step 2 — time */}
        <section className={cx('card card-pad', !doctor && 'is-locked')}>
          <div className="step-head">
            <span className="step-num">2</span>
            <div>
              <h2>Pick a date and time</h2>
              <p>{doctor ? `Showing open slots for ${doctor.user?.name}.` : 'Select a doctor above to see their open slots.'}</p>
            </div>
          </div>
          {!doctor ? (
            <div className="locked-hint">
              <CalendarDays size={20} aria-hidden="true" />
              <span>Available times will appear here once you choose a doctor.</span>
            </div>
          ) : (
            <SlotPicker
              doctorId={doctorId}
              date={date}
              onDateChange={setDate}
              value={selected}
              onSelect={(value) => setSelected(value)}
              tick={tick + slotTick}
              minDate={today}
              days={14}
              emptyAction={(
                <Button
                  size="sm"
                  variant="secondary"
                  icon={Hourglass}
                  loading={joining}
                  onClick={joinWaitlist}
                >
                  Join the waitlist for this day
                </Button>
              )}
            />
          )}
        </section>

        {/* Waitlist */}
        {activeWaitlist.length > 0 && (
          <section className="card card-pad">
            <div className="card-head">
              <div className="card-head-title">
                <span className="card-head-icon"><Hourglass size={17} aria-hidden="true" /></span>
                <div>
                  <h3>Your waitlist</h3>
                  <p className="card-sub">We hold your place and alert you the instant a slot frees up.</p>
                </div>
              </div>
            </div>
            <ul className="waitlist-list">
              {activeWaitlist.filter((entry) => entry.status === 'waiting').map((entry) => (
                <li key={entry._id}>
                  <div className="waitlist-who">
                    <Avatar name={entry.doctor?.user?.name || 'Doctor'} size="sm" />
                    <div>
                      <strong>{entry.doctor?.user?.name || 'Doctor'}</strong>
                      <small>{entry.doctor?.specialization} · {formatDate(entry.date, { year: true })}</small>
                    </div>
                  </div>
                  <div className="waitlist-actions">
                    <Badge tone="blue" dot>Waiting for a slot</Badge>
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={waitlistBusy === entry._id}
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

      {/* Summary sidebar */}
      <aside className="book-side">
        <div className="card card-pad summary-card">
          <span className="eyebrow"><Sparkles size={13} aria-hidden="true" /> Your booking</span>
          <h3>Visit summary</h3>

          {doctor ? (
            <>
              <div className={cx('summary-doctor', `tone-${tone}`)}>
                <Avatar name={doctor.user?.name || 'Doctor'} size="lg" />
                <div>
                  <strong>{doctor.user?.name}</strong>
                  <span>{doctor.specialization}</span>
                  <div className="summary-doctor-tags">
                    {doctor.room && <Badge tone="slate"><DoorOpen size={12} aria-hidden="true" /> Room {doctor.room}</Badge>}
                    {doctor.clinic?.name && <Badge tone="slate"><MapPin size={12} aria-hidden="true" /> {doctor.clinic.name}</Badge>}
                  </div>
                </div>
              </div>

              {doctor.bio && <p className="summary-bio">{doctor.bio}</p>}

              <div className="summary-pick">
                <div className={cx('summary-pick-row', selected && 'is-set')}>
                  <span className="summary-pick-icon"><CalendarDays size={16} aria-hidden="true" /></span>
                  <div>
                    <small>Date</small>
                    <strong>{selected ? formatDate(selected, { weekday: true, year: true }) : 'Choose a time'}</strong>
                  </div>
                </div>
                <div className={cx('summary-pick-row', selected && 'is-set')}>
                  <span className="summary-pick-icon"><Clock3 size={16} aria-hidden="true" /></span>
                  <div>
                    <small>Time</small>
                    <strong>{selected ? formatTime(selected) : '—'}</strong>
                  </div>
                </div>
              </div>

              <Field label="Reason for your visit" optional htmlFor="booking-reason" hint="A short note helps the doctor prepare.">
                <Textarea
                  id="booking-reason"
                  rows={3}
                  maxLength={300}
                  placeholder="e.g. Persistent cough for 4 days…"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              </Field>

              <Button
                size="lg"
                className="summary-submit"
                icon={CalendarCheck2}
                loading={booking}
                disabled={!selected}
                onClick={confirmBooking}
              >
                {selected ? `Confirm ${formatDate(selected, { weekday: false })} · ${formatTime(selected)}` : 'Select a time to continue'}
              </Button>
              <p className="summary-note">
                <CheckCircle2 size={14} aria-hidden="true" /> Free to reschedule or cancel up to the appointment time.
              </p>
            </>
          ) : (
            <div className="summary-empty">
              <span className="summary-empty-icon"><UserRound size={22} aria-hidden="true" /></span>
              <strong>No doctor selected yet</strong>
              <p>Choose a doctor to see their open times and complete your booking.</p>
            </div>
          )}
        </div>

        {doctor && (
          <div className="card card-pad hours-card">
            <div className="card-head">
              <div>
                <h3><CalendarDays size={17} aria-hidden="true" /> Weekly hours</h3>
                <p className="card-sub">{doctor.user?.name}&apos;s regular schedule</p>
              </div>
            </div>
            {doctorDetail.loading && !doctorDetail.data ? (
              <div className="hours-skeleton" aria-hidden="true">
                {[0, 1, 2].map((item) => <Skeleton key={item} style={{ height: 26, borderRadius: 10 }} />)}
              </div>
            ) : (
              <>
                <ul className="hours-list">
                  {[1, 2, 3, 4, 5, 6, 0].map((day) => {
                    const windows = byDay.get(day);
                    const isToday = dayOfWeek(today) === day;
                    return (
                      <li key={day} className={cx(!windows?.length && 'is-off', isToday && 'is-today')}>
                        <span className="hours-day">{WEEKDAYS[day]}</span>
                        {windows?.length ? (
                          <span className="hours-times">
                            {windows.map((window) => (
                              <span key={`${window.dayOfWeek}-${window.startTime}-${window.endTime}`}>
                                {window.startTime}–{window.endTime}
                              </span>
                            ))}
                          </span>
                        ) : (
                          <span className="hours-off">Closed</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {leaves.length > 0 && (
                  <div className="leave-notes">
                    {leaves.map((leave) => (
                      <p key={`${leave.startDate}-${leave.endDate}`}>
                        <AlertDot /> On leave {formatDate(leave.startDate, { weekday: false })} – {formatDate(leave.endDate, { weekday: false, year: true })}
                      </p>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        <div className="card card-pad tips-card">
          <h3><Users size={17} aria-hidden="true" /> Good to know</h3>
          <ul className="tips-list">
            <li><span>1</span><p>Arrive 10 minutes early and check in at the front desk to join the live queue.</p></li>
            <li><span>2</span><p>Your queue position updates live on your phone once you are checked in.</p></li>
            <li><span>3</span><p>Prescriptions and consultation notes appear in Health records right after your visit.</p></li>
          </ul>
        </div>
      </aside>
    </div>
  );
}

function AlertDot() {
  return <span className="leave-dot" aria-hidden="true" />;
}
