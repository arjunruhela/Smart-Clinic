import { useEffect, useMemo, useState } from 'react';
import {
  useNavigate, useParams, useSearchParams,
} from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, BadgeCheck, Building2, CalendarCheck2, CalendarDays,
  CheckCircle2, Clock3, GraduationCap, IndianRupee, Languages, MapPin, Phone,
  RefreshCw, Sparkles, Stethoscope, X,
} from 'lucide-react';
import { api } from '../api';
import { useAuth, useToast } from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import {
  ORG_TYPE_LABEL, SPECIALIZATION_TONES, WEEKDAYS, dayOfWeek, formatDate, formatDateTime,
  formatINR, formatTime, todayStr,
} from '../lib/format';
import { SlotPicker } from '../components/SlotPicker';
import {
  Avatar, Badge, Button, EmptyState, ErrorState, Field, Skeleton, Textarea, cx,
} from '../components/ui';

function availabilityByDay(windows = []) {
  const map = new Map();
  for (const item of windows) {
    if (!map.has(item.dayOfWeek)) map.set(item.dayOfWeek, []);
    map.get(item.dayOfWeek).push(item);
  }
  return map;
}

export default function DoctorProfile() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const toast = useToast();
  const today = todayStr();
  const isPatient = user.role === 'patient';

  const doctorRes = useResource(id ? `/discover/doctors/${id}` : null);
  const doctor = doctorRes.data;

  const initialDate = useMemo(() => {
    const fromQuery = searchParams.get('date');
    return fromQuery && /^\d{4}-\d{2}-\d{2}$/.test(fromQuery) && fromQuery >= today ? fromQuery : today;
  }, [searchParams, today]);

  const [date, setDate] = useState(initialDate);
  const [selected, setSelected] = useState(null);
  const [reason, setReason] = useState('');
  const [booking, setBooking] = useState(false);
  const [bookError, setBookError] = useState('');
  const [success, setSuccess] = useState(null);
  const [slotTick, setSlotTick] = useState(0);

  useEffect(() => {
    setDate(initialDate);
    setSelected(null);
    setReason('');
    setBookError('');
    setSuccess(null);
  }, [id, initialDate]);

  const byDay = useMemo(() => availabilityByDay(doctor?.availability), [doctor?.availability]);
  const leaves = doctor?.leaves || [];
  const nextAvailable = doctor?.nextAvailable;
  const tone = doctor ? SPECIALIZATION_TONES[(doctor.name || '').length % SPECIALIZATION_TONES.length] : 'teal';

  const pickNextSlot = (startAt) => {
    setDate(nextAvailable.date);
    setSelected(startAt);
    setSuccess(null);
    setBookError('');
  };

  const confirmBooking = async () => {
    if (!doctor || !selected) return;
    setBookError('');
    setBooking(true);
    try {
      const body = {
        doctorId: doctor.id,
        startAt: selected,
        ...(reason.trim() && { reason: reason.trim() }),
      };
      await api('/appointments', { method: 'POST', body });
      setSuccess({ startAt: selected, doctorName: doctor.name, orgName: doctor.org?.name, room: doctor.room });
      setSelected(null);
      setReason('');
      setSlotTick((n) => n + 1);
      toast.success('Appointment confirmed', `${formatDateTime(selected)} with ${doctor.name}.`);
    } catch (error) {
      setBookError(error.message);
      toast.error('Could not book the appointment', error.message);
      setSlotTick((n) => n + 1);
    } finally {
      setBooking(false);
    }
  };

  if (doctorRes.loading && !doctor) {
    return (
      <div className="doctor-profile-page stack-lg">
        <div className="card card-pad">
          <div className="profile-loading">
            <Skeleton style={{ width: 84, height: 84, borderRadius: 26 }} />
            <div style={{ flex: 1 }}>
              <Skeleton style={{ width: 240, height: 24 }} />
              <Skeleton style={{ width: 170, height: 14, marginTop: 12 }} />
              <Skeleton style={{ width: '70%', height: 14, marginTop: 18 }} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (doctorRes.error || !doctor) {
    return (
      <div className="card card-pad">
        {doctorRes.error ? (
          <ErrorState message={doctorRes.error} onRetry={doctorRes.reload} />
        ) : (
          <EmptyState
            icon={Stethoscope}
            title="Doctor not found"
            description="This doctor may no longer be available for online booking."
            action={<Button icon={ArrowLeft} onClick={() => navigate('/doctors')}>Back to doctor search</Button>}
          />
        )}
      </div>
    );
  }

  return (
    <div className="doctor-profile-page stack-lg">
      <button type="button" className="text-btn back-link" onClick={() => navigate(-1)}>
        <ArrowLeft size={15} aria-hidden="true" /> Back
      </button>

      <section className={cx('card profile-hero-card', `tone-${tone}`)}>
        <div className="profile-hero-main">
          <Avatar name={doctor.name} size="xl" />
          <div className="profile-hero-copy">
            <span className="eyebrow"><Stethoscope size={13} aria-hidden="true" /> {doctor.specialization}</span>
            <h2>{doctor.name}</h2>
            <div className="profile-hero-tags">
              <Badge tone="teal">{doctor.specialization}</Badge>
              {doctor.experienceYears > 0 && <Badge tone="slate">{doctor.experienceYears} years experience</Badge>}
              {doctor.qualifications && <Badge tone="slate"><GraduationCap size={12} aria-hidden="true" /> {doctor.qualifications}</Badge>}
              {doctor.registrationNo && <Badge tone="green"><BadgeCheck size={12} aria-hidden="true" /> Reg. {doctor.registrationNo}</Badge>}
            </div>
            {doctor.bio && <p className="profile-bio">{doctor.bio}</p>}
            {doctor.languages?.length > 0 && (
              <p className="profile-langs muted small">
                <Languages size={14} aria-hidden="true" /> Speaks {doctor.languages.join(', ')}
              </p>
            )}
          </div>
        </div>
        <div className="profile-hero-side">
          <div className="profile-fact">
            <span className="profile-fact-icon"><IndianRupee size={17} aria-hidden="true" /></span>
            <div>
              <small>Consultation fee</small>
              <strong>{formatINR(doctor.consultationFee)}</strong>
            </div>
          </div>
          {doctor.room && (
            <div className="profile-fact">
              <span className="profile-fact-icon"><MapPin size={17} aria-hidden="true" /></span>
              <div><small>Room</small><strong>{doctor.room}</strong></div>
            </div>
          )}
          {doctor.org && (
            <div className="profile-fact">
              <span className="profile-fact-icon"><Building2 size={17} aria-hidden="true" /></span>
              <div>
                <small>Practises at</small>
                <strong>{doctor.org.name}</strong>
              </div>
            </div>
          )}
        </div>
      </section>

      <div className="profile-page-grid">
        <div className="stack-lg">
          {doctor.org && (
            <section className="card card-pad">
              <div className="card-head">
                <div className="card-head-title">
                  <span className="card-head-icon"><Building2 size={17} aria-hidden="true" /></span>
                  <div>
                    <h3>{doctor.org.name}</h3>
                    <p className="card-sub">{ORG_TYPE_LABEL[doctor.org.type] || doctor.org.type} · {doctor.org.city}</p>
                  </div>
                </div>
                <Button variant="secondary" size="sm" icon={Building2} onClick={() => navigate(`/doctors?orgId=${doctor.org.id}`)}>
                  More doctors here
                </Button>
              </div>
              <div className="profile-org-facts">
                <span><MapPin size={15} aria-hidden="true" /> {[doctor.org.address, doctor.org.city, doctor.org.state, doctor.org.pincode].filter(Boolean).join(', ')}</span>
                {doctor.org.phone && <span><Phone size={15} aria-hidden="true" /> {doctor.org.phone}</span>}
                {doctor.org.timings && <span><Clock3 size={15} aria-hidden="true" /> {doctor.org.timings}</span>}
              </div>
              {doctor.org.specializations?.length > 0 && (
                <div className="chip-row" style={{ marginTop: 12 }}>
                  {doctor.org.specializations.slice(0, 8).map((item) => <Badge key={item} tone="slate">{item}</Badge>)}
                </div>
              )}
            </section>
          )}

          <section className="card card-pad">
            <div className="card-head">
              <div className="card-head-title">
                <span className="card-head-icon"><CalendarDays size={17} aria-hidden="true" /></span>
                <div>
                  <h3>Weekly hours</h3>
                  <p className="card-sub">Regular consulting schedule at {doctor.org?.name || 'the clinic'}</p>
                </div>
              </div>
            </div>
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
                            <small className="muted"> · {window.slotMinutes} min slots</small>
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
                {leaves.map((leave, index) => (
                  <p key={`${leave.startDate}-${index}`}>
                    <span className="leave-dot" aria-hidden="true" />
                    On leave {formatDate(leave.startDate, { weekday: false })} – {formatDate(leave.endDate, { weekday: false, year: true })}
                  </p>
                ))}
              </div>
            )}
          </section>
        </div>

        <aside className="stack-lg">
          {success ? (
            <section className="card success-panel doctor-book-success" role="status">
              <span className="success-burst" aria-hidden="true"><CheckCircle2 size={26} /></span>
              <div className="success-copy">
                <span className="eyebrow"><Sparkles size={13} aria-hidden="true" /> You&apos;re all set</span>
                <h2>Appointment confirmed</h2>
                <p>
                  {formatDate(success.startAt, { weekday: true, year: true })} at {formatTime(success.startAt)} with{' '}
                  <strong>{success.doctorName}</strong>{success.orgName ? ` at ${success.orgName}` : ''}.
                  {success.room ? ` Room ${success.room}.` : ''} A reminder will be sent one hour before your visit.
                </p>
                <div className="success-actions">
                  <Button icon={CalendarDays} onClick={() => navigate('/appointments')}>View my appointments</Button>
                  <Button variant="secondary" icon={RefreshCw} onClick={() => setSuccess(null)}>Book another slot</Button>
                </div>
              </div>
              <button type="button" className="icon-btn" onClick={() => setSuccess(null)} aria-label="Dismiss confirmation">
                <X size={17} />
              </button>
            </section>
          ) : !isPatient ? (
            <section className="card card-pad">
              <h3 className="booking-side-title"><CalendarCheck2 size={17} aria-hidden="true" /> Booking</h3>
              <p className="muted small">
                Online self-booking is available from a patient account. Front desk and organization staff can book
                this doctor from the appointments or front desk screens.
              </p>
              <Button variant="secondary" icon={ArrowLeft} onClick={() => navigate('/doctors')}>Back to doctor search</Button>
            </section>
          ) : (
            <section className="card card-pad">
              <div className="card-head">
                <div className="card-head-title">
                  <span className="card-head-icon"><CalendarCheck2 size={17} aria-hidden="true" /></span>
                  <div>
                    <h3>Book an appointment</h3>
                    <p className="card-sub">Choose an open slot with {doctor.name}</p>
                  </div>
                </div>
              </div>

              {nextAvailable && (
                <div className="next-available">
                  <div className="next-available-head">
                    <span><Sparkles size={14} aria-hidden="true" /> Next available: {formatDate(nextAvailable.date, { year: true })}</span>
                    <small className="muted">{nextAvailable.total} open slot{nextAvailable.total === 1 ? '' : 's'}</small>
                  </div>
                  <div className="chip-row">
                    {nextAvailable.slots.map((slot) => (
                      <button
                        key={slot.startAt}
                        type="button"
                        className={cx('slot-btn slot-btn-sm', selected === slot.startAt && date === nextAvailable.date && 'is-selected')}
                        onClick={() => pickNextSlot(slot.startAt)}
                      >
                        {formatTime(slot.startAt)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <SlotPicker
                doctorId={doctor.id}
                date={date}
                onDateChange={(next) => { setDate(next); setSelected(null); }}
                value={selected}
                onSelect={setSelected}
                tick={slotTick}
                minDate={today}
                days={14}
              />

              <div className="doctor-booking-form">
                <Field label="Reason for your visit" optional htmlFor="doctor-book-reason" hint="A short note helps the doctor prepare.">
                  <Textarea
                    id="doctor-book-reason"
                    rows={2}
                    maxLength={300}
                    placeholder="e.g. Persistent cough for 4 days…"
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </Field>
                {bookError && <p className="inline-note is-error" role="alert">{bookError}</p>}
                <Button
                  size="lg"
                  className="btn-block"
                  icon={CalendarCheck2}
                  loading={booking}
                  disabled={!selected}
                  onClick={confirmBooking}
                >
                  {selected
                    ? `Confirm ${formatDate(selected, { weekday: false })} · ${formatTime(selected)}`
                    : 'Select a time to continue'}
                </Button>
                <p className="summary-note">
                  <CheckCircle2 size={14} aria-hidden="true" /> Fee {formatINR(doctor.consultationFee)} is payable at the facility or online once billed.
                </p>
              </div>
            </section>
          )}

          <div className="card card-pad tips-card">
            <h3><Stethoscope size={17} aria-hidden="true" /> What happens next</h3>
            <ul className="tips-list">
              <li><span>1</span><p>Your appointment is confirmed instantly and appears under upcoming visits.</p></li>
              <li><span>2</span><p>We remind you an hour before the visit by notification, email and browser push.</p></li>
              <li><span>3</span><p>Check in at the front desk on arrival and follow your live queue position.</p></li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
