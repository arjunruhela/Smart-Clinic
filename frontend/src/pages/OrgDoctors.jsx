import {
  useEffect, useMemo, useState,
} from 'react';
import {
  BadgeCheck, Building2, DoorOpen, GraduationCap, IndianRupee, Languages, Mail,
  Pencil, Phone, Plus, Power, RefreshCw, Search, Stethoscope, UserPlus, X,
} from 'lucide-react';
import { api } from '../api';
import { useRealtime, useToast } from '../context/AppProviders';
import { useDebounced, useResource } from '../hooks/useResource';
import {
  SPECIALIZATION_TONES, formatINR,
} from '../lib/format';
import {
  Avatar, Badge, Button, ConfirmDialog, EmptyState, ErrorState, Field, InlineError, Input,
  Modal, SkeletonRows, Textarea, cx,
} from '../components/ui';

const passwordRules = [
  { key: 'length', label: '8+ characters', test: (value) => value.length >= 8 },
  { key: 'lower', label: 'Lowercase letter', test: (value) => /[a-z]/.test(value) },
  { key: 'upper', label: 'Uppercase letter', test: (value) => /[A-Z]/.test(value) },
  { key: 'number', label: 'A number', test: (value) => /\d/.test(value) },
];

const emptyForm = {
  name: '', email: '', password: '', phone: '', specialization: '', qualifications: '',
  registrationNo: '', consultationFee: '', experienceYears: '', room: '', languages: '', bio: '',
};

function formFromDoctor(doctor) {
  return {
    name: doctor.user?.name || '',
    email: doctor.user?.email || '',
    password: '',
    phone: doctor.user?.phone || '',
    specialization: doctor.specialization || '',
    qualifications: doctor.qualifications || '',
    registrationNo: doctor.registrationNo || '',
    consultationFee: doctor.consultationFee != null ? String(doctor.consultationFee) : '',
    experienceYears: doctor.experienceYears != null ? String(doctor.experienceYears) : '',
    room: doctor.room || '',
    languages: (doctor.languages || []).join(', '),
    bio: doctor.bio || '',
  };
}

function DoctorFormModal({ open, doctor, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const editing = Boolean(doctor);

  useEffect(() => {
    if (!open) return;
    setForm(doctor ? formFromDoctor(doctor) : emptyForm);
    setError('');
    setSaving(false);
  }, [open, doctor]);

  const set = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    if (error) setError('');
  };

  const submit = async () => {
    setError('');
    if (!editing) {
      if (form.name.trim().length < 2) { setError('Enter the doctor\'s full name.'); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) { setError('Enter a valid sign-in email for the doctor.'); return; }
      if (!passwordRules.every((rule) => rule.test(form.password))) {
        setError('The temporary password needs 8+ characters with an uppercase letter, a lowercase letter and a number.');
        return;
      }
    }
    if (form.specialization.trim().length < 2) { setError('Enter the doctor\'s specialization.'); return; }
    if (form.consultationFee !== '' && (!Number.isFinite(Number(form.consultationFee)) || Number(form.consultationFee) < 0)) {
      setError('Consultation fee must be zero or more.'); return;
    }
    if (form.experienceYears !== '' && (!Number.isInteger(Number(form.experienceYears)) || Number(form.experienceYears) < 0)) {
      setError('Experience must be a whole number of years.'); return;
    }
    if (!editing && form.phone.trim() && !/^\+?[\d\s-]{7,20}$/.test(form.phone.trim())) {
      setError('Enter a valid phone number (7–20 digits) or leave it blank.'); return;
    }

    const languages = form.languages.split(',').map((item) => item.trim()).filter(Boolean).slice(0, 12);
    const shared = { specialization: form.specialization.trim() };
    const optionalText = ['qualifications', 'registrationNo', 'room', 'bio'];
    for (const key of optionalText) {
      const value = form[key].trim();
      if (value) shared[key] = value;
    }
    if (form.consultationFee !== '') shared.consultationFee = Number(form.consultationFee);
    if (form.experienceYears !== '') shared.experienceYears = Number(form.experienceYears);

    setSaving(true);
    try {
      if (editing) {
        await api(`/doctors/${doctor._id}`, {
          method: 'PATCH',
          body: { ...shared, languages },
        });
        toast.success('Doctor profile updated', `${form.name || 'The doctor'} has been saved.`);
      } else {
        const body = {
          name: form.name.trim(),
          email: form.email.trim(),
          password: form.password,
          specialization: shared.specialization,
          languages,
          ...(form.phone.trim() && { phone: form.phone.trim() }),
          ...(shared.qualifications && { qualifications: shared.qualifications }),
          ...(shared.registrationNo && { registrationNo: shared.registrationNo }),
          ...(shared.room && { room: shared.room }),
          ...(shared.bio && { bio: shared.bio }),
          ...(shared.consultationFee !== undefined && { consultationFee: shared.consultationFee }),
          ...(shared.experienceYears !== undefined && { experienceYears: shared.experienceYears }),
        };
        await api('/doctors', { method: 'POST', body });
        toast.success('Doctor added', `${form.name.trim()} can now sign in and receive appointments at your organization.`);
      }
      onSaved?.();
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
      title={editing ? 'Edit doctor' : 'Add a doctor'}
      subtitle={editing
        ? `Update the consulting profile for ${doctor?.user?.name || 'this doctor'}. Contact details are managed by the doctor in their profile.`
        : 'Creates a doctor account inside your organization with a temporary password they can change later.'}
      icon={editing ? Pencil : UserPlus}
      size="lg"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button icon={editing ? Pencil : Plus} loading={saving} onClick={submit}>
            {editing ? 'Save changes' : 'Add doctor'}
          </Button>
        </>
      )}
    >
      <div className="stack">
        {error && <InlineError>{error}</InlineError>}

        {!editing && (
          <div className="form-grid form-grid-2">
            <Field label="Full name" htmlFor="doc-name">
              <Input id="doc-name" value={form.name} onChange={set('name')} maxLength={80} placeholder="e.g. Dr. Meera Nair" autoFocus />
            </Field>
            <Field label="Sign-in email" htmlFor="doc-email">
              <Input id="doc-email" type="email" value={form.email} onChange={set('email')} maxLength={120} placeholder="doctor@yourclinic.in" autoComplete="off" />
            </Field>
            <Field label="Temporary password" htmlFor="doc-password" hint="8+ characters with uppercase, lowercase and a number.">
              <Input id="doc-password" type="password" value={form.password} onChange={set('password')} maxLength={72} autoComplete="new-password" />
            </Field>
            <Field label="Phone" optional htmlFor="doc-phone">
              <Input id="doc-phone" type="tel" value={form.phone} onChange={set('phone')} maxLength={20} placeholder="+91 98000 00000" />
            </Field>
          </div>
        )}

        <div className="form-grid form-grid-2">
          <Field label="Specialization" htmlFor="doc-spec">
            <Input id="doc-spec" value={form.specialization} onChange={set('specialization')} maxLength={80} placeholder="e.g. Cardiology" />
          </Field>
          <Field label="Qualifications" optional htmlFor="doc-qual">
            <Input id="doc-qual" value={form.qualifications} onChange={set('qualifications')} maxLength={150} placeholder="e.g. MBBS, MD (Cardiology)" />
          </Field>
          <Field label="Registration number" optional htmlFor="doc-reg">
            <Input id="doc-reg" value={form.registrationNo} onChange={set('registrationNo')} maxLength={60} placeholder="State medical council reg. no." />
          </Field>
          <Field label="Room / chamber" optional htmlFor="doc-room">
            <Input id="doc-room" value={form.room} onChange={set('room')} maxLength={30} placeholder="e.g. 204, Block B" />
          </Field>
          <Field label="Consultation fee (INR)" optional htmlFor="doc-fee" hint="Used as the default consultation line item on invoices.">
            <Input id="doc-fee" type="number" min="0" step="50" value={form.consultationFee} onChange={set('consultationFee')} placeholder="e.g. 700" />
          </Field>
          <Field label="Experience (years)" optional htmlFor="doc-exp">
            <Input id="doc-exp" type="number" min="0" max="80" step="1" value={form.experienceYears} onChange={set('experienceYears')} placeholder="e.g. 12" />
          </Field>
          <Field label="Languages spoken" optional htmlFor="doc-langs" hint="Comma separated, e.g. English, Hindi, Marathi." className="span-2">
            <Input id="doc-langs" value={form.languages} onChange={set('languages')} placeholder="English, Hindi" />
          </Field>
          <Field label="Short bio" optional htmlFor="doc-bio" className="span-2" hint="Shown on the doctor's public profile.">
            <Textarea id="doc-bio" rows={3} maxLength={1000} value={form.bio} onChange={set('bio')} placeholder="Areas of interest, procedures, approach to care…" />
          </Field>
        </div>

        {!editing && (
          <ul className="password-rules" aria-label="Password requirements">
            {passwordRules.map((rule) => {
              const passed = rule.test(form.password);
              return (
                <li key={rule.key} className={cx(passed && 'is-pass')}>
                  {passed ? <BadgeCheck size={13} aria-hidden="true" /> : <X size={13} aria-hidden="true" />}
                  {rule.label}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}

export default function OrgDoctors() {
  const { tick } = useRealtime();
  const toast = useToast();
  const [qInput, setQInput] = useState('');
  const q = useDebounced(qInput.trim().toLowerCase(), 250);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [toggleTarget, setToggleTarget] = useState(null);
  const [toggling, setToggling] = useState(false);

  const doctorsRes = useResource('/doctors?limit=100', { tick });
  const all = useMemo(() => doctorsRes.data || [], [doctorsRes.data]);
  const doctors = useMemo(() => {
    const list = q
      ? all.filter((doctor) => `${doctor.user?.name || ''} ${doctor.specialization || ''} ${doctor.registrationNo || ''}`.toLowerCase().includes(q))
      : all;
    return [...list].sort((a, b) => (a.user?.name || '').localeCompare(b.user?.name || ''));
  }, [all, q]);

  const activeCount = all.filter((doctor) => doctor.isActive && doctor.user?.isActive !== false).length;

  const openAdd = () => { setEditing(null); setFormOpen(true); };
  const openEdit = (doctor) => { setEditing(doctor); setFormOpen(true); };

  const toggleActive = async () => {
    if (!toggleTarget) return;
    const next = !toggleTarget.isActive;
    setToggling(true);
    try {
      await api(`/doctors/${toggleTarget._id}`, { method: 'PATCH', body: { isActive: next } });
      toast.success(next ? 'Doctor reactivated' : 'Doctor deactivated', next
        ? `${toggleTarget.user?.name || 'The doctor'} is visible and can receive bookings again.`
        : `${toggleTarget.user?.name || 'The doctor'} is hidden from discovery and booking. Existing records are kept.`);
      setToggleTarget(null);
      doctorsRes.reload();
    } catch (error) {
      toast.error('Could not update the doctor', error.message);
    } finally {
      setToggling(false);
    }
  };

  return (
    <div className="org-doctors-page stack-lg">
      <section className="card org-list-hero">
        <div>
          <span className="eyebrow"><Stethoscope size={13} aria-hidden="true" /> Care team</span>
          <h2>Doctors at your organization</h2>
          <p>
            {all.length
              ? `${activeCount} active doctor${activeCount === 1 ? '' : 's'} of ${all.length}. Active doctors appear in nearby discovery and can receive online bookings.`
              : 'Add your doctors so patients can discover them, view their profile and book open slots.'}
          </p>
          <div className="org-list-hero-actions">
            <Button icon={UserPlus} onClick={openAdd}>Add doctor</Button>
          </div>
        </div>
        <div className="org-list-hero-side">
          <div className="org-list-hero-stat">
            <span>Active doctors</span>
            <strong>{activeCount}</strong>
          </div>
          <div className="org-list-hero-stat">
            <span>Total doctors</span>
            <strong>{all.length}</strong>
          </div>
        </div>
      </section>

      <section className="card toolbar-card">
        <div className="toolbar-row">
          <div className="toolbar-filters">
            <Field label="Search" className="filter-field filter-field-wide">
              <div className="input-icon">
                <Search size={15} aria-hidden="true" />
                <Input
                  value={qInput}
                  onChange={(event) => setQInput(event.target.value)}
                  placeholder="Doctor name, specialization or registration no.…"
                  aria-label="Search doctors"
                />
              </div>
            </Field>
            {qInput && (
              <Button variant="ghost" size="sm" icon={X} onClick={() => setQInput('')}>Clear</Button>
            )}
          </div>
          <Button
            variant="secondary"
            size="sm"
            icon={RefreshCw}
            className={cx(doctorsRes.refreshing && 'is-spinning')}
            onClick={doctorsRes.reload}
          >
            Refresh
          </Button>
        </div>
      </section>

      {doctorsRes.error && !doctorsRes.data ? (
        <div className="card card-pad"><ErrorState message={doctorsRes.error} onRetry={doctorsRes.reload} /></div>
      ) : doctorsRes.loading && !doctorsRes.data ? (
        <div className="card card-pad"><SkeletonRows rows={5} /></div>
      ) : doctors.length === 0 ? (
        <div className="card card-pad">
          <EmptyState
            icon={Stethoscope}
            title={all.length === 0 ? 'No doctors added yet' : 'No doctors match your search'}
            description={all.length === 0
              ? 'Add your first doctor with their specialization, fee and qualifications. They will appear in discovery immediately.'
              : 'Try a different name, specialization or registration number.'}
            action={all.length === 0
              ? <Button icon={UserPlus} onClick={openAdd}>Add doctor</Button>
              : <Button variant="secondary" icon={X} onClick={() => setQInput('')}>Clear search</Button>}
          />
        </div>
      ) : (
        <div className={cx('org-doctor-grid', doctorsRes.refreshing && 'is-refreshing')}>
          {doctors.map((doctor, index) => {
            const name = doctor.user?.name || 'Doctor';
            const active = doctor.isActive && doctor.user?.isActive !== false;
            const tone = SPECIALIZATION_TONES[index % SPECIALIZATION_TONES.length];
            return (
              <article className={cx('card org-doctor-card', `tone-${tone}`, !active && 'is-inactive')} key={doctor._id}>
                <div className="org-doctor-card-head">
                  <Avatar name={name} size="lg" />
                  <div className="org-doctor-card-title">
                    <h3>{name}</h3>
                    <span className="org-doctor-card-spec">{doctor.specialization}</span>
                  </div>
                  <Badge tone={active ? 'green' : 'slate'} dot>{active ? 'Active' : 'Inactive'}</Badge>
                </div>

                {doctor.bio && <p className="org-doctor-card-bio">{doctor.bio}</p>}

                <ul className="org-doctor-facts">
                  {doctor.qualifications && (
                    <li><GraduationCap size={14} aria-hidden="true" /><span>{doctor.qualifications}</span></li>
                  )}
                  {doctor.experienceYears > 0 && (
                    <li><BadgeCheck size={14} aria-hidden="true" /><span>{doctor.experienceYears} years experience</span></li>
                  )}
                  {doctor.registrationNo && (
                    <li><BadgeCheck size={14} aria-hidden="true" /><span>Reg. {doctor.registrationNo}</span></li>
                  )}
                  {doctor.room && (
                    <li><DoorOpen size={14} aria-hidden="true" /><span>Room {doctor.room}</span></li>
                  )}
                  {doctor.languages?.length > 0 && (
                    <li><Languages size={14} aria-hidden="true" /><span>{doctor.languages.join(', ')}</span></li>
                  )}
                </ul>

                <div className="org-doctor-card-meta">
                  <span className="org-doctor-fee">
                    <IndianRupee size={15} aria-hidden="true" />
                    <strong>{formatINR(doctor.consultationFee ?? 0)}</strong>
                    <small className="muted">consultation</small>
                  </span>
                  <div className="org-doctor-contact">
                    {doctor.user?.email && <span><Mail size={13} aria-hidden="true" /> {doctor.user.email}</span>}
                    {doctor.user?.phone && <span><Phone size={13} aria-hidden="true" /> {doctor.user.phone}</span>}
                  </div>
                </div>

                {doctor.clinic?.name && (
                  <p className="org-doctor-clinic muted small"><Building2 size={13} aria-hidden="true" /> {doctor.clinic.name}</p>
                )}

                <div className="org-doctor-card-actions">
                  <Button variant="secondary" size="sm" icon={Pencil} onClick={() => openEdit(doctor)}>Edit profile</Button>
                  <Button
                    variant={active ? 'ghost' : 'primary'}
                    size="sm"
                    icon={Power}
                    onClick={() => setToggleTarget(doctor)}
                  >
                    {active ? 'Deactivate' : 'Reactivate'}
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <DoctorFormModal
        open={formOpen}
        doctor={editing}
        onClose={() => setFormOpen(false)}
        onSaved={() => { setFormOpen(false); doctorsRes.reload(); }}
      />

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={toggleTarget?.isActive ? 'Deactivate this doctor?' : 'Reactivate this doctor?'}
        message={toggleTarget?.isActive
          ? `${toggleTarget?.user?.name || 'This doctor'} will be hidden from nearby discovery and cannot receive new online bookings. Existing appointments, prescriptions and invoices are kept.`
          : `${toggleTarget?.user?.name || 'This doctor'} will be listed in discovery again and can receive new bookings.`}
        confirmLabel={toggleTarget?.isActive ? 'Deactivate doctor' : 'Reactivate doctor'}
        tone={toggleTarget?.isActive ? 'danger' : 'primary'}
        icon={Power}
        loading={toggling}
        onConfirm={toggleActive}
        onClose={() => { if (!toggling) setToggleTarget(null); }}
      />
    </div>
  );
}
