import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight, CalendarCheck2, CalendarPlus, CheckCircle2, ChevronRight, Clock3,
  DoorOpen, Eye, EyeOff, FileText, GraduationCap, Info, ListOrdered, Phone, Plus,
  Search, Stethoscope, Ticket, UserCheck, UserPlus, UserRound, Users, X,
} from 'lucide-react';
import { api } from '../api';
import { useRealtime, useToast } from '../context/AppProviders';
import { useDebounced, useResource } from '../hooks/useResource';
import {
  SPECIALIZATION_TONES, ageFromDob, formatDate, formatDateTime, formatTime, todayStr,
} from '../lib/format';
import { SlotPicker } from '../components/SlotPicker';
import {
  Avatar, Badge, Button, EmptyState, ErrorState, Field, Input, Modal, Segmented, Select,
  Skeleton, SkeletonRows, Textarea, cx,
} from '../components/ui';

const PHONE_RE = /^\+?[\d\s-]{7,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,72}$/;
const GENDERS = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'other', label: 'Other' },
  { value: 'undisclosed', label: 'Prefer not to say' },
];
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

const emptyPatientForm = {
  name: '', phone: '', email: '', password: '',
  dateOfBirth: '', gender: '', bloodGroup: '', allergies: '',
  emergencyName: '', emergencyPhone: '',
};

function RegisterPatientModal({ open, onClose, onRegistered }) {
  const toast = useToast();
  const [form, setForm] = useState(emptyPatientForm);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(emptyPatientForm);
      setError('');
      setShowPassword(false);
      setSaving(false);
    }
  }, [open]);

  const update = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    if (error) setError('');
  };

  const submit = async () => {
    setError('');
    const name = form.name.trim();
    const phone = form.phone.trim();
    const email = form.email.trim();
    const password = form.password;
    if (name.length < 2) { setError('Enter the patient’s full name (at least 2 characters).'); return; }
    if (!PHONE_RE.test(phone)) { setError('Enter a valid phone number (7–20 digits, may include +, spaces or dashes).'); return; }
    if (email && !EMAIL_RE.test(email)) { setError('Enter a valid email address, or leave it blank.'); return; }
    if (password) {
      if (!email) { setError('An email address is required when creating a patient login.'); return; }
      if (!PASSWORD_RE.test(password)) { setError('Password needs 8+ characters with an uppercase letter, a lowercase letter and a number.'); return; }
    }
    const emergencyName = form.emergencyName.trim();
    const emergencyPhone = form.emergencyPhone.trim();
    if ((emergencyName && !emergencyPhone) || (!emergencyName && emergencyPhone)) {
      setError('Add both the emergency contact’s name and phone number, or leave both blank.');
      return;
    }
    if (emergencyPhone && !PHONE_RE.test(emergencyPhone)) {
      setError('Enter a valid phone number for the emergency contact.');
      return;
    }

    const body = { name, phone };
    if (email) body.email = email.toLowerCase();
    if (password) body.password = password;

    const profile = {};
    if (form.dateOfBirth) profile.dateOfBirth = form.dateOfBirth;
    if (form.gender) profile.gender = form.gender;
    if (form.bloodGroup) profile.bloodGroup = form.bloodGroup;
    const allergies = form.allergies.split(',').map((item) => item.trim()).filter(Boolean);
    if (allergies.length) profile.allergies = allergies;
    if (emergencyName && emergencyPhone) profile.emergencyContact = { name: emergencyName, phone: emergencyPhone };
    if (Object.keys(profile).length) body.patientProfile = profile;

    setSaving(true);
    try {
      const { data } = await api('/patients', { method: 'POST', body });
      toast.success('Patient registered', `${data.name} is ready to book or join a queue.`);
      onRegistered({
        _id: data.id, name: data.name, phone: data.phone, email: data.email,
        patientProfile: profile,
      });
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? undefined : onClose}
      title="Register a new patient"
      subtitle="Create a patient record — add an email and password if they should be able to sign in."
      icon={UserPlus}
      size="lg"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button icon={UserPlus} onClick={submit} loading={saving}>Register patient</Button>
        </>
      )}
    >
      <div className="form-grid form-grid-2">
        <Field label="Full name" htmlFor="reg-name">
          <Input id="reg-name" placeholder="e.g. Ananya Sharma" value={form.name} onChange={update('name')} autoComplete="off" />
        </Field>
        <Field label="Phone" htmlFor="reg-phone">
          <Input id="reg-phone" placeholder="+91 90000 00000" value={form.phone} onChange={update('phone')} autoComplete="off" />
        </Field>
        <Field label="Email" optional htmlFor="reg-email" hint="Needed only if the patient will sign in.">
          <Input id="reg-email" type="email" placeholder="patient@example.com" value={form.email} onChange={update('email')} autoComplete="off" />
        </Field>
        <Field label="Temporary password" optional htmlFor="reg-password" hint="8+ characters with upper, lower and a number.">
          <div className="password-wrap">
            <Input
              id="reg-password"
              type={showPassword ? 'text' : 'password'}
              placeholder="Leave blank for a records-only profile"
              value={form.password}
              onChange={update('password')}
              autoComplete="new-password"
            />
            <button
              type="button"
              className="password-toggle"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </Field>
      </div>

      <div className="form-section-title">
        <span><UserRound size={15} aria-hidden="true" /> Health profile</span>
        <small className="muted">Optional, but helpful for the doctor.</small>
      </div>
      <div className="form-grid form-grid-2">
        <Field label="Date of birth" optional htmlFor="reg-dob">
          <Input id="reg-dob" type="date" value={form.dateOfBirth} onChange={update('dateOfBirth')} />
        </Field>
        <Field label="Gender" optional htmlFor="reg-gender">
          <Select id="reg-gender" value={form.gender} onChange={update('gender')}>
            <option value="">Not specified</option>
            {GENDERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </Select>
        </Field>
        <Field label="Blood group" optional htmlFor="reg-blood">
          <Select id="reg-blood" value={form.bloodGroup} onChange={update('bloodGroup')}>
            <option value="">Not known</option>
            {BLOOD_GROUPS.map((group) => <option key={group} value={group}>{group}</option>)}
          </Select>
        </Field>
        <Field label="Allergies" optional htmlFor="reg-allergies" hint="Comma separated, e.g. Penicillin, Peanuts.">
          <Input id="reg-allergies" placeholder="None" value={form.allergies} onChange={update('allergies')} />
        </Field>
        <Field label="Emergency contact name" optional htmlFor="reg-em-name">
          <Input id="reg-em-name" placeholder="e.g. Rohan Sharma" value={form.emergencyName} onChange={update('emergencyName')} />
        </Field>
        <Field label="Emergency contact phone" optional htmlFor="reg-em-phone">
          <Input id="reg-em-phone" placeholder="+91 90000 00002" value={form.emergencyPhone} onChange={update('emergencyPhone')} />
        </Field>
      </div>

      {error && <div className="inline-error" role="alert"><Info size={15} aria-hidden="true" /><span>{error}</span></div>}
    </Modal>
  );
}

function DoctorChoice({ doctor, selected, onSelect, index }) {
  const tone = SPECIALIZATION_TONES[index % SPECIALIZATION_TONES.length];
  return (
    <button
      type="button"
      className={cx('fd-doctor', `tone-${tone}`, selected && 'is-active')}
      onClick={() => onSelect(doctor._id)}
      aria-pressed={selected}
    >
      <Avatar name={doctor.user?.name || 'Doctor'} size="md" />
      <span className="fd-doctor-copy">
        <strong>{doctor.user?.name}</strong>
        <small>{doctor.specialization}{doctor.room ? ` · Room ${doctor.room}` : ''}</small>
      </span>
      {selected && <CheckCircle2 size={18} className="fd-doctor-check" aria-hidden="true" />}
    </button>
  );
}

export default function FrontDesk() {
  const toast = useToast();
  const navigate = useNavigate();
  const { tick } = useRealtime();
  const [searchParams] = useSearchParams();
  const today = todayStr();

  const walkinParam = searchParams.get('walkin');
  const [tab, setTab] = useState(walkinParam ? 'walkin' : 'book');
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [patientQuery, setPatientQuery] = useState('');
  const debouncedQuery = useDebounced(patientQuery.trim(), 350);
  const canSearch = debouncedQuery.length >= 2;
  const searchRes = useResource(
    canSearch ? `/patients?q=${encodeURIComponent(debouncedQuery)}&limit=8` : null,
    { tick },
  );

  const doctorsRes = useResource('/doctors?limit=100', { tick });
  const doctors = useMemo(
    () => [...(doctorsRes.data || [])].sort((a, b) => (a.user?.name || '').localeCompare(b.user?.name || '')),
    [doctorsRes.data],
  );

  const [doctorId, setDoctorId] = useState('');
  const [date, setDate] = useState(today);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [reason, setReason] = useState('');
  const [slotTick, setSlotTick] = useState(0);

  // Apply ?walkin=<doctorId> once doctors are loaded.
  useEffect(() => {
    if (walkinParam && doctors.some((doctor) => doctor._id === walkinParam) && !doctorId) {
      setDoctorId(walkinParam);
      setTab('walkin');
    }
  }, [walkinParam, doctors, doctorId]);

  useEffect(() => {
    setSelectedSlot(null);
  }, [doctorId]);

  /* --------------------------------- Booking -------------------------------- */
  const [booking, setBooking] = useState(false);

  const book = async () => {
    if (!selectedPatient || !doctorId || !selectedSlot) return;
    setBooking(true);
    try {
      const body = {
        doctorId,
        patientId: selectedPatient._id,
        startAt: selectedSlot,
        ...(reason.trim() && { reason: reason.trim() }),
      };
      await api('/appointments', { method: 'POST', body });
      const doctor = doctors.find((item) => item._id === doctorId);
      toast.success(
        'Appointment booked',
        `${selectedPatient.name} is booked with ${doctor?.user?.name || 'the doctor'} on ${formatDateTime(selectedSlot)}.`,
      );
      setSelectedSlot(null);
      setReason('');
      setSlotTick((n) => n + 1);
    } catch (error) {
      toast.error('Could not book the appointment', error.message);
      setSlotTick((n) => n + 1);
    } finally {
      setBooking(false);
    }
  };

  /* --------------------------------- Walk-in -------------------------------- */
  const [walkinBusy, setWalkinBusy] = useState(false);
  const [walkinSuccess, setWalkinSuccess] = useState(null);

  const addWalkIn = async () => {
    if (!selectedPatient || !doctorId) return;
    setWalkinBusy(true);
    try {
      const body = {
        doctorId,
        patientId: selectedPatient._id,
        ...(reason.trim() && { reason: reason.trim() }),
      };
      const { data } = await api('/appointments/walk-in', { method: 'POST', body });
      const doctor = doctors.find((item) => item._id === doctorId);
      toast.success('Added to the live queue', `${selectedPatient.name} is now waiting for ${doctor?.user?.name || 'the doctor'}.`);
      setWalkinSuccess({
        appointmentId: data?._id,
        patientName: selectedPatient.name,
        doctorId,
        doctorName: doctor?.user?.name || 'the doctor',
        at: new Date().toISOString(),
      });
      setReason('');
      setSlotTick((n) => n + 1);
    } catch (error) {
      toast.error('Could not add walk-in', error.message);
    } finally {
      setWalkinBusy(false);
    }
  };

  const activeDoctor = doctors.find((doctor) => doctor._id === doctorId) || null;
  const activeDoctorIndex = doctors.findIndex((doctor) => doctor._id === doctorId);
  const switchingTab = (next) => {
    setTab(next);
    setWalkinSuccess(null);
  };

  return (
    <div className="frontdesk-page">
      <div className="fd-layout">
        {/* Patient column */}
        <aside className="stack-lg fd-side">
          <section className="card card-pad fd-patient-card">
            <div className="card-head">
              <div className="card-head-title">
                <span className="card-head-icon"><UserRound size={17} aria-hidden="true" /></span>
                <div>
                  <h3>Patient</h3>
                  <p className="card-sub">Find an existing patient or register a new one</p>
                </div>
              </div>
            </div>

            {selectedPatient ? (
              <div className="fd-selected">
                <div className="fd-selected-head">
                  <Avatar name={selectedPatient.name} size="lg" />
                  <div>
                    <strong>{selectedPatient.name}</strong>
                    <span className="muted small">
                      {selectedPatient.phone || 'No phone on file'}
                      {selectedPatient.email ? ` · ${selectedPatient.email}` : ''}
                    </span>
                    <div className="fd-selected-tags">
                      {selectedPatient.patientProfile?.dateOfBirth && (
                        <Badge tone="slate">
                          {ageFromDob(selectedPatient.patientProfile.dateOfBirth) != null
                            ? `${ageFromDob(selectedPatient.patientProfile.dateOfBirth)} yrs`
                            : formatDate(selectedPatient.patientProfile.dateOfBirth, { weekday: false, year: true })}
                        </Badge>
                      )}
                      {selectedPatient.patientProfile?.bloodGroup && <Badge tone="rose">{selectedPatient.patientProfile.bloodGroup}</Badge>}
                    </div>
                  </div>
                </div>
                <div className="fd-selected-actions">
                  <Button variant="secondary" size="sm" icon={Users} onClick={() => { setSelectedPatient(null); setPatientQuery(''); setWalkinSuccess(null); }}>
                    Change patient
                  </Button>
                  <Button variant="ghost" size="sm" icon={UserPlus} onClick={() => setRegisterOpen(true)}>
                    New patient
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <div className="fd-search">
                  <Search size={17} aria-hidden="true" />
                  <input
                    value={patientQuery}
                    onChange={(event) => setPatientQuery(event.target.value)}
                    placeholder="Search by name or phone…"
                    aria-label="Search patients by name or phone"
                    autoFocus
                  />
                  {patientQuery && (
                    <button type="button" className="fd-search-clear" onClick={() => setPatientQuery('')} aria-label="Clear search">
                      <X size={14} />
                    </button>
                  )}
                </div>

                {!canSearch ? (
                  <div className="fd-search-hint">
                    <span className="fd-search-hint-icon"><Search size={18} aria-hidden="true" /></span>
                    <strong>Start typing to search</strong>
                    <p>Enter at least 2 characters of the patient&apos;s name or phone number.</p>
                  </div>
                ) : searchRes.loading && !searchRes.data ? (
                  <div className="fd-results" aria-hidden="true">
                    {[0, 1, 2].map((item) => (
                      <div className="fd-result is-skeleton" key={item}>
                        <Skeleton className="skeleton-avatar" />
                        <div className="skeleton-lines">
                          <Skeleton style={{ width: '55%', height: 13 }} />
                          <Skeleton style={{ width: '40%', height: 11 }} />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : searchRes.error ? (
                  <ErrorState message={searchRes.error} onRetry={searchRes.reload} compact />
                ) : (searchRes.data || []).length === 0 ? (
                  <div className="fd-no-results">
                    <EmptyState
                      compact
                      icon={UserRound}
                      title="No patient found"
                      description={`Nobody matches “${debouncedQuery}”. Register them as a new patient to continue.`}
                      action={<Button size="sm" icon={UserPlus} onClick={() => setRegisterOpen(true)}>Register patient</Button>}
                    />
                  </div>
                ) : (
                  <ul className="fd-results">
                    {searchRes.data.map((patient) => (
                      <li key={patient._id}>
                        <button
                          type="button"
                          className="fd-result"
                          onClick={() => { setSelectedPatient(patient); setPatientQuery(''); setWalkinSuccess(null); }}
                        >
                          <Avatar name={patient.name} size="sm" />
                          <span className="fd-result-copy">
                            <strong>{patient.name}</strong>
                            <small>
                              {patient.phone}
                              {patient.patientProfile?.dateOfBirth ? ` · ${ageFromDob(patient.patientProfile.dateOfBirth) ?? '—'} yrs` : ''}
                            </small>
                          </span>
                          <ChevronRight size={16} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}

            {!selectedPatient && (
              <Button variant="secondary" icon={UserPlus} className="btn-block fd-register-btn" onClick={() => setRegisterOpen(true)}>
                Register a new patient
              </Button>
            )}
          </section>

          <section className="card card-pad fd-tips">
            <h3><Phone size={17} aria-hidden="true" /> Front desk reminders</h3>
            <ul className="tips-list">
              <li><span>1</span><p>Patients can be checked in from the <strong>Appointments</strong> board on the day of their visit.</p></li>
              <li><span>2</span><p>Walk-ins join today&apos;s live queue instantly and are seen in check-in order.</p></li>
              <li><span>3</span><p>If a slot is full, the patient can join the waitlist from their own portal.</p></li>
            </ul>
          </section>
        </aside>

        {/* Workspace column */}
        <div className="stack-lg fd-main">
          <section className="card">
            <div className="fd-tabs">
              <Segmented
                size="lg"
                ariaLabel="Front desk task"
                value={tab}
                onChange={switchingTab}
                options={[
                  { value: 'book', label: 'Book appointment', icon: CalendarPlus },
                  { value: 'walkin', label: 'Walk-in today', icon: ListOrdered },
                ]}
              />
              <span className="fd-tabs-hint">
                {tab === 'book'
                  ? 'Reserve a future slot from the doctor’s schedule.'
                  : 'Add the patient to today’s live queue immediately.'}
              </span>
            </div>

            {!selectedPatient && (
              <div className="fd-notice">
                <Info size={16} aria-hidden="true" />
                <span>Select or register a patient on the left to {tab === 'book' ? 'book an appointment' : 'add a walk-in'}.</span>
              </div>
            )}

            <div className="fd-workspace">
              <div className="fd-step">
                <div className="step-head">
                  <span className="step-num">1</span>
                  <div>
                    <h2>Choose a doctor</h2>
                    <p>{tab === 'book' ? 'Pick who the patient should see.' : 'The walk-in joins this doctor’s queue.'}</p>
                  </div>
                </div>
                {doctorsRes.loading && !doctors.length ? (
                  <div className="fd-doctors" aria-hidden="true">
                    {[0, 1, 2, 3].map((item) => <Skeleton key={item} style={{ height: 74, borderRadius: 16 }} />)}
                  </div>
                ) : doctors.length === 0 ? (
                  <EmptyState compact icon={Stethoscope} title="No doctors available" description="Ask an administrator to add a doctor before booking appointments." />
                ) : (
                  <div className="fd-doctors">
                    {doctors.map((doctor, index) => (
                      <DoctorChoice
                        key={doctor._id}
                        doctor={doctor}
                        index={index}
                        selected={doctor._id === doctorId}
                        onSelect={(id) => { setDoctorId(id); setWalkinSuccess(null); }}
                      />
                    ))}
                  </div>
                )}
              </div>

              {tab === 'book' ? (
                <>
                  <div className="fd-step">
                    <div className="step-head">
                      <span className="step-num">2</span>
                      <div>
                        <h2>Choose a date &amp; time</h2>
                        <p>{activeDoctor ? `Open slots with ${activeDoctor.user?.name}.` : 'Select a doctor to see open slots.'}</p>
                      </div>
                    </div>
                    {!doctorId ? (
                      <div className="locked-hint">
                        <CalendarPlus size={20} aria-hidden="true" />
                        <span>Pick a doctor above and their open times will appear here.</span>
                      </div>
                    ) : (
                      <SlotPicker
                        doctorId={doctorId}
                        date={date}
                        onDateChange={setDate}
                        value={selectedSlot}
                        onSelect={setSelectedSlot}
                        tick={tick + slotTick}
                        minDate={today}
                        days={14}
                      />
                    )}
                  </div>

                  <div className="fd-step">
                    <div className="step-head">
                      <span className="step-num">3</span>
                      <div>
                        <h2>Visit details</h2>
                        <p>Add an optional note for the doctor and confirm the booking.</p>
                      </div>
                    </div>
                    <Field label="Reason for visit" optional htmlFor="fd-book-reason">
                      <Textarea
                        id="fd-book-reason"
                        rows={2}
                        maxLength={300}
                        placeholder="e.g. Follow-up for blood pressure, persistent cough…"
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                      />
                    </Field>
                    <div className="fd-confirm">
                      <div className="fd-confirm-summary">
                        {selectedPatient ? (
                          <span><UserCheck size={15} aria-hidden="true" /> <strong>{selectedPatient.name}</strong></span>
                        ) : (
                          <span className="muted"><UserRound size={15} aria-hidden="true" /> No patient selected</span>
                        )}
                        {selectedSlot ? (
                          <span><Clock3 size={15} aria-hidden="true" /> <strong>{formatDate(selectedSlot, { weekday: true, year: true })} · {formatTime(selectedSlot)}</strong></span>
                        ) : (
                          <span className="muted"><Clock3 size={15} aria-hidden="true" /> No time selected</span>
                        )}
                      </div>
                      <Button
                        size="lg"
                        icon={CalendarCheck2}
                        loading={booking}
                        disabled={!selectedPatient || !doctorId || !selectedSlot}
                        onClick={book}
                      >
                        {selectedSlot ? `Book for ${formatDateTime(selectedSlot)}` : 'Confirm booking'}
                      </Button>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {walkinSuccess && (
                    <div className="fd-walkin-success" role="status">
                      <span className="fd-walkin-icon"><CheckCircle2 size={24} aria-hidden="true" /></span>
                      <div className="fd-walkin-copy">
                        <span className="eyebrow">Added to the queue</span>
                        <h3>{walkinSuccess.patientName} is checked in</h3>
                        <p>
                          {walkinSuccess.patientName} joined {walkinSuccess.doctorName}&apos;s live queue at {formatTime(walkinSuccess.at)}.
                          Open the live queue to watch the visit move along.
                        </p>
                        <div className="fd-walkin-actions">
                          <Button icon={ListOrdered} onClick={() => navigate(`/queue?doctor=${walkinSuccess.doctorId}`)}>
                            Open live queue
                          </Button>
                          <Button variant="secondary" icon={Plus} onClick={() => setWalkinSuccess(null)}>Add another</Button>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="fd-step">
                    <div className="step-head">
                      <span className="step-num">2</span>
                      <div>
                        <h2>Walk-in details</h2>
                        <p>Today · {formatDate(today, { weekday: true, year: true })}</p>
                      </div>
                    </div>
                    <div className="fd-walkin-note">
                      <Info size={16} aria-hidden="true" />
                      <span>
                        Walk-ins join today&apos;s queue immediately with status <strong>checked in</strong>.
                        A patient can only join the same doctor&apos;s queue once per day.
                      </span>
                    </div>
                    <Field label="Reason for visit" optional htmlFor="fd-walkin-reason">
                      <Textarea
                        id="fd-walkin-reason"
                        rows={2}
                        maxLength={300}
                        placeholder="e.g. Sudden fever, minor injury, walk-in consultation…"
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                      />
                    </Field>
                    <div className="fd-confirm">
                      <div className="fd-confirm-summary">
                        {selectedPatient ? (
                          <span><UserCheck size={15} aria-hidden="true" /> <strong>{selectedPatient.name}</strong></span>
                        ) : (
                          <span className="muted"><UserRound size={15} aria-hidden="true" /> No patient selected</span>
                        )}
                        {activeDoctor ? (
                          <span><Stethoscope size={15} aria-hidden="true" /> <strong>{activeDoctor.user?.name}</strong> · {activeDoctor.specialization}</span>
                        ) : (
                          <span className="muted"><Stethoscope size={15} aria-hidden="true" /> No doctor selected</span>
                        )}
                      </div>
                      <Button
                        size="lg"
                        icon={Ticket}
                        loading={walkinBusy}
                        disabled={!selectedPatient || !doctorId}
                        onClick={addWalkIn}
                      >
                        Add to today&apos;s queue
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </section>
        </div>
      </div>

      <RegisterPatientModal
        open={registerOpen}
        onClose={() => setRegisterOpen(false)}
        onRegistered={(patient) => {
          setSelectedPatient(patient);
          setPatientQuery('');
          setWalkinSuccess(null);
        }}
      />
    </div>
  );
}
