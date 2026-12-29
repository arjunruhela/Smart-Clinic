import {
  useEffect, useMemo, useState,
} from 'react';
import {
  CalendarDays, Check, Droplet, Mail, Phone, Plus, RefreshCw, Search, ShieldAlert, UserPlus,
  UserRound, Users, X,
} from 'lucide-react';
import { api } from '../api';
import { useRealtime, useToast } from '../context/AppProviders';
import { useDebounced, useResource } from '../hooks/useResource';
import {
  ageFromDob, formatDate, formatGender, timeAgo,
} from '../lib/format';
import {
  Avatar, Badge, Button, EmptyState, ErrorState, Field, InlineError, Input, Modal, Select,
  SkeletonRows, cx,
} from '../components/ui';

const GENDERS = [
  { value: '', label: 'Not specified' },
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'other', label: 'Other' },
  { value: 'undisclosed', label: 'Prefer not to say' },
];

const BLOOD_GROUPS = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

const passwordRules = [
  { key: 'length', label: '8+ characters', test: (value) => value.length >= 8 },
  { key: 'lower', label: 'Lowercase letter', test: (value) => /[a-z]/.test(value) },
  { key: 'upper', label: 'Uppercase letter', test: (value) => /[A-Z]/.test(value) },
  { key: 'number', label: 'A number', test: (value) => /\d/.test(value) },
];

const emptyForm = {
  name: '', phone: '', email: '', password: '', dateOfBirth: '', gender: '', bloodGroup: '',
  allergies: '', emergencyName: '', emergencyPhone: '',
};

function RegisterPatientModal({ open, onClose, onCreated }) {
  const toast = useToast();
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(emptyForm);
    setError('');
    setSaving(false);
  }, [open]);

  const set = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    if (error) setError('');
  };

  const includesLogin = Boolean(form.email.trim() || form.password);

  const submit = async () => {
    setError('');
    if (form.name.trim().length < 2) { setError('Enter the patient\'s full name.'); return; }
    if (!/^\+?[\d\s-]{7,20}$/.test(form.phone.trim())) { setError('Enter a valid phone number (7–20 digits).'); return; }
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) { setError('Enter a valid email address or leave it blank.'); return; }
    if (form.password) {
      if (!form.email.trim()) { setError('An email address is required to give the patient a login password.'); return; }
      if (!passwordRules.every((rule) => rule.test(form.password))) {
        setError('The password needs 8+ characters with an uppercase letter, a lowercase letter and a number.');
        return;
      }
    }
    if ((form.emergencyName.trim() && !form.emergencyPhone.trim()) || (!form.emergencyName.trim() && form.emergencyPhone.trim())) {
      setError('Add both a name and a phone number for the emergency contact, or leave both blank.');
      return;
    }
    if (form.emergencyPhone.trim() && !/^\+?[\d\s-]{7,20}$/.test(form.emergencyPhone.trim())) {
      setError('Enter a valid emergency contact phone number.'); return;
    }

    const profile = {};
    if (form.dateOfBirth) profile.dateOfBirth = form.dateOfBirth;
    if (form.gender) profile.gender = form.gender;
    if (form.bloodGroup) profile.bloodGroup = form.bloodGroup;
    const allergies = form.allergies.split(',').map((item) => item.trim()).filter(Boolean).slice(0, 20);
    if (allergies.length) profile.allergies = allergies;
    if (form.emergencyName.trim() && form.emergencyPhone.trim()) {
      profile.emergencyContact = { name: form.emergencyName.trim(), phone: form.emergencyPhone.trim() };
    }

    const body = {
      name: form.name.trim(),
      phone: form.phone.trim(),
      ...(form.email.trim() && { email: form.email.trim() }),
      ...(form.password && { password: form.password }),
      ...(Object.keys(profile).length && { patientProfile: profile }),
    };

    setSaving(true);
    try {
      await api('/patients', { method: 'POST', body });
      toast.success('Patient registered', form.email.trim() && form.password
        ? `${form.name.trim()} can now sign in with ${form.email.trim()}.`
        : `${form.name.trim()} is on file and can be booked at the front desk.`);
      onCreated?.();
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
      title="Register a patient"
      subtitle="Create a patient record for your organization. Add an email and password only if the patient should be able to sign in themselves."
      icon={UserPlus}
      size="lg"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button icon={Plus} loading={saving} onClick={submit}>Register patient</Button>
        </>
      )}
    >
      <div className="stack">
        {error && <InlineError>{error}</InlineError>}
        <div className="form-grid form-grid-2">
          <Field label="Full name" htmlFor="pat-name">
            <Input id="pat-name" value={form.name} onChange={set('name')} maxLength={80} placeholder="e.g. Asha Sharma" autoFocus />
          </Field>
          <Field label="Phone" htmlFor="pat-phone">
            <Input id="pat-phone" type="tel" value={form.phone} onChange={set('phone')} maxLength={20} placeholder="+91 90000 00000" />
          </Field>
          <Field label="Email" optional htmlFor="pat-email" hint="Needed for a patient login.">
            <Input id="pat-email" type="email" value={form.email} onChange={set('email')} maxLength={120} placeholder="patient@example.com" autoComplete="off" />
          </Field>
          <Field label="Login password" optional htmlFor="pat-password" hint="Leave blank to register without a login.">
            <Input id="pat-password" type="password" value={form.password} onChange={set('password')} maxLength={72} autoComplete="new-password" />
          </Field>
        </div>

        {includesLogin && (
          <ul className="password-rules" aria-label="Password requirements">
            {passwordRules.map((rule) => {
              const passed = rule.test(form.password);
              return (
                <li key={rule.key} className={cx(passed && 'is-pass')}>
                  {passed ? <Check size={13} aria-hidden="true" /> : <X size={13} aria-hidden="true" />}
                  {rule.label}
                </li>
              );
            })}
          </ul>
        )}

        <div className="form-grid form-grid-2">
          <Field label="Date of birth" optional htmlFor="pat-dob">
            <Input id="pat-dob" type="date" value={form.dateOfBirth} max={new Date().toISOString().slice(0, 10)} onChange={set('dateOfBirth')} />
          </Field>
          <Field label="Gender" optional htmlFor="pat-gender">
            <Select id="pat-gender" value={form.gender} onChange={set('gender')}>
              {GENDERS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
          </Field>
          <Field label="Blood group" optional htmlFor="pat-blood">
            <Select id="pat-blood" value={form.bloodGroup} onChange={set('bloodGroup')}>
              {BLOOD_GROUPS.map((group) => <option key={group} value={group}>{group || 'Unknown'}</option>)}
            </Select>
          </Field>
          <Field label="Allergies" optional htmlFor="pat-allergies" hint="Comma separated, e.g. Penicillin, Peanuts.">
            <Input id="pat-allergies" value={form.allergies} onChange={set('allergies')} placeholder="None known" />
          </Field>
          <Field label="Emergency contact name" optional htmlFor="pat-em-name">
            <Input id="pat-em-name" value={form.emergencyName} onChange={set('emergencyName')} maxLength={80} />
          </Field>
          <Field label="Emergency contact phone" optional htmlFor="pat-em-phone">
            <Input id="pat-em-phone" type="tel" value={form.emergencyPhone} onChange={set('emergencyPhone')} maxLength={20} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}

function PatientCard({ patient, onBook }) {
  const profile = patient.patientProfile || {};
  const age = profile.dateOfBirth ? ageFromDob(profile.dateOfBirth) : null;
  return (
    <article className="card org-patient-card">
      <div className="org-patient-card-head">
        <Avatar name={patient.name || 'Patient'} size="lg" />
        <div className="org-patient-card-title">
          <h3>{patient.name || 'Patient'}</h3>
          <div className="chip-row">
            {age !== null && <Badge tone="teal">{age} yrs</Badge>}
            {profile.gender && <Badge tone="violet">{formatGender(profile.gender)}</Badge>}
            {profile.bloodGroup && <Badge tone="rose"><Droplet size={11} aria-hidden="true" /> {profile.bloodGroup}</Badge>}
          </div>
        </div>
      </div>
      <ul className="org-patient-facts">
        <li><Phone size={14} aria-hidden="true" /><span>{patient.phone || 'No phone on file'}</span></li>
        <li><Mail size={14} aria-hidden="true" /><span>{patient.email || 'No email on file'}</span></li>
        {profile.dateOfBirth && (
          <li><CalendarDays size={14} aria-hidden="true" /><span>Born {formatDate(profile.dateOfBirth, { weekday: false, year: true })}</span></li>
        )}
        {patient.createdAt && (
          <li><UserRound size={14} aria-hidden="true" /><span>Added {timeAgo(patient.createdAt)}</span></li>
        )}
        {profile.allergies?.length > 0 && (
          <li className="is-alert"><ShieldAlert size={14} aria-hidden="true" /><span>Allergies: {profile.allergies.join(', ')}</span></li>
        )}
      </ul>
      {onBook && (
        <div className="org-patient-card-actions">
          <Button variant="secondary" size="sm" icon={CalendarDays} onClick={() => onBook(patient)}>Book appointment</Button>
        </div>
      )}
    </article>
  );
}

export default function OrgPatients() {
  const { tick } = useRealtime();
  const toast = useToast();
  const [qInput, setQInput] = useState('');
  const q = useDebounced(qInput.trim(), 300);
  const [registerOpen, setRegisterOpen] = useState(false);

  const dashRes = useResource('/org/dashboard', { tick });
  const recent = useMemo(() => dashRes.data?.recentPatients || [], [dashRes.data]);
  const searchActive = q.length >= 2;
  const searchRes = useResource(searchActive ? `/patients?q=${encodeURIComponent(q)}&limit=24` : null, { tick });

  const list = searchActive ? (searchRes.data || []) : recent;
  const loading = searchActive ? (searchRes.loading && !searchRes.data) : (dashRes.loading && !dashRes.data);
  const error = searchActive ? (searchRes.error && !searchRes.data ? searchRes.error : '') : (dashRes.error && !dashRes.data ? dashRes.error : '');
  const refreshing = searchActive ? searchRes.refreshing : dashRes.refreshing;
  const reload = () => {
    dashRes.reload();
    if (searchActive) searchRes.reload();
  };
  const bookPatient = (patient) => {
    if (patient.email || patient.phone) {
      toast.info('Book from the front desk', `${patient.name} can be selected when you add an appointment from Front desk.`);
    }
  };

  const totalRegistered = dashRes.data?.stats?.totalPatients;

  return (
    <div className="org-patients-page stack-lg">
      <section className="card org-list-hero">
        <div>
          <span className="eyebrow"><Users size={13} aria-hidden="true" /> Patient records</span>
          <h2>Patients of your organization</h2>
          <p>
            {typeof totalRegistered === 'number'
              ? `${totalRegistered} patient${totalRegistered === 1 ? '' : 's'} registered at or seen by your organization. `
              : ''}
            Search by name or phone to find an existing patient, or register a new one for follow-up visits and billing.
          </p>
          <div className="org-list-hero-actions">
            <Button icon={UserPlus} onClick={() => setRegisterOpen(true)}>Register patient</Button>
          </div>
        </div>
        <div className="org-list-hero-side">
          <div className="org-list-hero-stat">
            <span>Total patients</span>
            <strong>{typeof totalRegistered === 'number' ? totalRegistered : '—'}</strong>
          </div>
          <div className="org-list-hero-stat">
            <span>Recently added</span>
            <strong>{recent.length}</strong>
          </div>
        </div>
      </section>

      <section className="card toolbar-card">
        <div className="toolbar-row">
          <div className="toolbar-filters">
            <Field label="Search patients" className="filter-field filter-field-wide" hint="Type at least 2 characters of the patient's name or phone number.">
              <div className="input-icon">
                <Search size={15} aria-hidden="true" />
                <Input
                  value={qInput}
                  onChange={(event) => setQInput(event.target.value)}
                  placeholder="e.g. Asha or 90000…"
                  aria-label="Search patients by name or phone"
                />
              </div>
            </Field>
            {qInput && <Button variant="ghost" size="sm" icon={X} onClick={() => setQInput('')}>Clear</Button>}
          </div>
          <Button
            variant="secondary"
            size="sm"
            icon={RefreshCw}
            className={cx(refreshing && 'is-spinning')}
            onClick={reload}
          >
            Refresh
          </Button>
        </div>
        <div className="toolbar-sub">
          <Users size={14} aria-hidden="true" />
          {searchActive ? (
            searchRes.meta
              ? <span><strong>{searchRes.meta.total}</strong> patient{searchRes.meta.total === 1 ? '' : 's'} match “{q}”</span>
              : <span>Searching for “{q}”…</span>
          ) : (
            <span>Showing the <strong>{recent.length}</strong> most recent patient{recent.length === 1 ? '' : 's'} — search to find anyone else.</span>
          )}
        </div>
      </section>

      {error ? (
        <div className="card card-pad"><ErrorState message={error} onRetry={reload} /></div>
      ) : loading ? (
        <div className="card card-pad"><SkeletonRows rows={5} /></div>
      ) : list.length === 0 ? (
        <div className="card card-pad">
          <EmptyState
            icon={searchActive ? Search : Users}
            title={searchActive ? 'No patients match your search' : 'No patients yet'}
            description={searchActive
              ? 'Only patients registered at or previously seen by your organization can be found. Try a different name or phone number.'
              : 'Register your first patient to start booking visits and raising invoices for them.'}
            action={searchActive
              ? <Button variant="secondary" icon={X} onClick={() => setQInput('')}>Clear search</Button>
              : <Button icon={UserPlus} onClick={() => setRegisterOpen(true)}>Register patient</Button>}
          />
        </div>
      ) : (
        <div className={cx('org-patient-grid', refreshing && 'is-refreshing')}>
          {list.map((patient) => (
            <PatientCard key={patient._id || patient.id} patient={patient} onBook={searchActive ? bookPatient : undefined} />
          ))}
        </div>
      )}

      <RegisterPatientModal
        open={registerOpen}
        onClose={() => setRegisterOpen(false)}
        onCreated={() => {
          setRegisterOpen(false);
          reload();
        }}
      />
    </div>
  );
}
