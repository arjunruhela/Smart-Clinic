import { useEffect, useMemo, useState } from 'react';
import {
  Building2, CalendarDays, Eye, EyeOff, Mail, Pencil, Phone, Plus, RefreshCw,
  Search, ShieldCheck, Stethoscope, UserPlus, UserRound, Users, UsersRound, X,
} from 'lucide-react';
import { api } from '../api';
import { useAuth, useRealtime, useToast } from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import {
  ROLE_LABEL, ROLE_TONE, formatDate, timeAgo, todayStr,
} from '../lib/format';
import {
  Avatar, Badge, Button, ConfirmDialog, EmptyState, ErrorState, Field, Input, Modal,
  Segmented, Select, SkeletonRows, Switch, Textarea, cx,
} from '../components/ui';

const PHONE_RE = /^\+?[\d\s-]{7,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,72}$/;

const ROLE_TABS = [
  { value: 'all', label: 'Everyone' },
  { value: 'doctor', label: 'Doctors' },
  { value: 'receptionist', label: 'Reception' },
  { value: 'admin', label: 'Admins' },
  { value: 'patient', label: 'Patients' },
];

function PasswordInput({ id, value, onChange, placeholder, autoComplete = 'new-password' }) {
  const [show, setShow] = useState(false);
  return (
    <div className="password-wrap">
      <Input id={id} type={show ? 'text' : 'password'} value={value} onChange={onChange} placeholder={placeholder} autoComplete={autoComplete} />
      <button type="button" className="password-toggle" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'}>
        {show ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}

/* ------------------------------- Staff modal ------------------------------- */

function StaffModal({ open, onClose, onSaved, clinics }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '', role: 'receptionist', clinicId: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm({ name: '', email: '', phone: '', password: '', role: 'receptionist', clinicId: clinics[0]?._id || '' });
      setError('');
      setSaving(false);
    }
  }, [open, clinics]);

  const update = (key) => (event) => {
    const { value } = event.target;
    setForm((current) => ({ ...current, [key]: value, ...(key === 'role' && value === 'admin' ? { clinicId: '' } : {}) }));
    if (error) setError('');
  };

  const submit = async () => {
    setError('');
    const name = form.name.trim();
    const email = form.email.trim().toLowerCase();
    const phone = form.phone.trim();
    if (name.length < 2) { setError('Enter the staff member’s full name.'); return; }
    if (!EMAIL_RE.test(email)) { setError('Enter a valid email address.'); return; }
    if (!PASSWORD_RE.test(form.password)) { setError('Password needs 8+ characters with an uppercase letter, a lowercase letter and a number.'); return; }
    if (phone && !PHONE_RE.test(phone)) { setError('Enter a valid phone number, or leave it blank.'); return; }
    if (form.role === 'receptionist' && !form.clinicId) { setError('Assign receptionists to a clinic.'); return; }
    const body = {
      name, email, password: form.password, role: form.role,
      ...(phone && { phone }),
      ...(form.role === 'receptionist' && { clinicId: form.clinicId }),
    };
    setSaving(true);
    try {
      await api('/admin/staff', { method: 'POST', body });
      toast.success('Staff account created', `${name} can now sign in as a ${ROLE_LABEL[form.role].toLowerCase()}.`);
      onSaved();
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
      title="Add staff account"
      subtitle="Create a receptionist or administrator login for your clinic team."
      icon={UserPlus}
      size="md"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button icon={UserPlus} onClick={submit} loading={saving}>Create account</Button>
        </>
      )}
    >
      <div className="form-grid form-grid-2">
        <Field label="Full name" htmlFor="staff-name">
          <Input id="staff-name" placeholder="e.g. Riya Reception" value={form.name} onChange={update('name')} autoComplete="off" />
        </Field>
        <Field label="Role" htmlFor="staff-role">
          <Select id="staff-role" value={form.role} onChange={update('role')}>
            <option value="receptionist">Receptionist</option>
            <option value="admin">Administrator</option>
          </Select>
        </Field>
        <Field label="Email" htmlFor="staff-email">
          <Input id="staff-email" type="email" placeholder="name@clinic.test" value={form.email} onChange={update('email')} autoComplete="off" />
        </Field>
        <Field label="Phone" optional htmlFor="staff-phone">
          <Input id="staff-phone" placeholder="+91 90000 00000" value={form.phone} onChange={update('phone')} autoComplete="off" />
        </Field>
        <Field label="Temporary password" htmlFor="staff-password" hint="8+ characters with upper, lower and a number." className="span-2">
          <PasswordInput id="staff-password" value={form.password} onChange={update('password')} placeholder="e.g. Welcome@2026" />
        </Field>
        {form.role === 'receptionist' && (
          <Field label="Assigned clinic" htmlFor="staff-clinic" hint="Receptionists can only manage appointments at their clinic." className="span-2">
            <Select id="staff-clinic" value={form.clinicId} onChange={update('clinicId')}>
              <option value="">Select a clinic</option>
              {clinics.map((clinic) => <option key={clinic._id} value={clinic._id}>{clinic.name}</option>)}
            </Select>
          </Field>
        )}
      </div>
      {error && <div className="inline-error" role="alert"><X size={15} aria-hidden="true" /><span>{error}</span></div>}
    </Modal>
  );
}

/* ------------------------------- Doctor modal ------------------------------ */

const emptyDoctorForm = {
  name: '', email: '', phone: '', password: '', clinicId: '',
  specialization: '', qualifications: '', room: '', bio: '',
};

function DoctorModal({ open, onClose, onSaved, clinics, doctor }) {
  const toast = useToast();
  const editing = Boolean(doctor);
  const [form, setForm] = useState(emptyDoctorForm);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError('');
    setSaving(false);
    if (doctor) {
      setForm({
        ...emptyDoctorForm,
        specialization: doctor.specialization || '',
        qualifications: doctor.qualifications || '',
        room: doctor.room || '',
        bio: doctor.bio || '',
        clinicId: doctor.clinic?._id || doctor.clinic || '',
      });
    } else {
      const firstClinic = clinics.find((clinic) => clinic.isActive) || clinics[0];
      setForm({ ...emptyDoctorForm, clinicId: firstClinic?._id || '' });
    }
  }, [open, doctor, clinics]);

  const update = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    if (error) setError('');
  };

  const submit = async () => {
    setError('');
    const specialization = form.specialization.trim();
    if (!specialization) { setError('Specialization is required.'); return; }
    setSaving(true);
    try {
      if (editing) {
        const body = {
          specialization,
          ...(form.qualifications.trim() && { qualifications: form.qualifications.trim() }),
          ...(form.room.trim() && { room: form.room.trim() }),
          ...(form.bio.trim() && { bio: form.bio.trim() }),
        };
        await api(`/doctors/${doctor._id}`, { method: 'PATCH', body });
        toast.success('Doctor profile updated', `${doctor.user?.name || 'The doctor'}'s details are up to date.`);
      } else {
        const name = form.name.trim();
        const email = form.email.trim().toLowerCase();
        const phone = form.phone.trim();
        if (name.length < 2) { setError('Enter the doctor’s full name.'); return; }
        if (!EMAIL_RE.test(email)) { setError('Enter a valid email address.'); return; }
        if (!PASSWORD_RE.test(form.password)) { setError('Password needs 8+ characters with an uppercase letter, a lowercase letter and a number.'); return; }
        if (phone && !PHONE_RE.test(phone)) { setError('Enter a valid phone number, or leave it blank.'); return; }
        if (!form.clinicId) { setError('Select the clinic this doctor practices at.'); return; }
        const body = {
          name, email, password: form.password, clinicId: form.clinicId, specialization,
          ...(phone && { phone }),
          ...(form.qualifications.trim() && { qualifications: form.qualifications.trim() }),
          ...(form.room.trim() && { room: form.room.trim() }),
          ...(form.bio.trim() && { bio: form.bio.trim() }),
        };
        await api('/doctors', { method: 'POST', body });
        toast.success('Doctor added', `${name} can now sign in and manage their availability.`);
      }
      onSaved();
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
      title={editing ? `Edit ${doctor?.user?.name || 'doctor'}` : 'Add a doctor'}
      subtitle={editing
        ? 'Update professional details shown to patients when they book.'
        : 'Create a doctor login and professional profile in one step.'}
      icon={Stethoscope}
      size="lg"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button icon={editing ? Pencil : Plus} onClick={submit} loading={saving}>
            {editing ? 'Save changes' : 'Add doctor'}
          </Button>
        </>
      )}
    >
      {editing ? (
        <div className="edit-doctor-banner">
          <Avatar name={doctor?.user?.name || 'Doctor'} size="md" />
          <div>
            <strong>{doctor?.user?.name}</strong>
            <span className="muted small">{doctor?.clinic?.name || 'Clinic'} · joined {doctor?.createdAt ? formatDate(doctor.createdAt, { weekday: false, year: true }) : '—'}</span>
          </div>
        </div>
      ) : (
        <>
          <div className="form-section-title"><span><UserRound size={15} aria-hidden="true" /> Account</span></div>
          <div className="form-grid form-grid-2">
            <Field label="Full name" htmlFor="doc-name">
              <Input id="doc-name" placeholder="e.g. Dr. Meera Iyer" value={form.name} onChange={update('name')} autoComplete="off" />
            </Field>
            <Field label="Email" htmlFor="doc-email">
              <Input id="doc-email" type="email" placeholder="doctor@clinic.test" value={form.email} onChange={update('email')} autoComplete="off" />
            </Field>
            <Field label="Phone" optional htmlFor="doc-phone">
              <Input id="doc-phone" placeholder="+91 90000 00000" value={form.phone} onChange={update('phone')} autoComplete="off" />
            </Field>
            <Field label="Temporary password" htmlFor="doc-password" hint="8+ chars with upper, lower and a number.">
              <PasswordInput id="doc-password" value={form.password} onChange={update('password')} placeholder="e.g. Welcome@2026" />
            </Field>
            <Field label="Clinic" htmlFor="doc-clinic" className="span-2">
              <Select id="doc-clinic" value={form.clinicId} onChange={update('clinicId')}>
                <option value="">Select a clinic</option>
                {clinics.filter((clinic) => clinic.isActive).map((clinic) => (
                  <option key={clinic._id} value={clinic._id}>{clinic.name}</option>
                ))}
              </Select>
            </Field>
          </div>
        </>
      )}

      <div className="form-section-title"><span><Stethoscope size={15} aria-hidden="true" /> Professional profile</span></div>
      <div className="form-grid form-grid-2">
        <Field label="Specialization" htmlFor="doc-spec">
          <Input id="doc-spec" placeholder="e.g. General Medicine" value={form.specialization} onChange={update('specialization')} autoComplete="off" />
        </Field>
        <Field label="Room" optional htmlFor="doc-room">
          <Input id="doc-room" placeholder="e.g. 104" value={form.room} onChange={update('room')} autoComplete="off" />
        </Field>
        <Field label="Qualifications" optional htmlFor="doc-qual" className="span-2">
          <Input id="doc-qual" placeholder="e.g. MBBS, MD — Internal Medicine" value={form.qualifications} onChange={update('qualifications')} autoComplete="off" />
        </Field>
        <Field label="Short bio" optional htmlFor="doc-bio" hint="Shown to patients on the booking page." className="span-2">
          <Textarea id="doc-bio" rows={3} maxLength={1000} placeholder="Areas of focus, approach to care…" value={form.bio} onChange={update('bio')} />
        </Field>
      </div>
      {error && <div className="inline-error" role="alert"><X size={15} aria-hidden="true" /><span>{error}</span></div>}
    </Modal>
  );
}

/* --------------------------------- Page ----------------------------------- */

export default function AdminPeople() {
  const { user } = useAuth();
  const { tick } = useRealtime();
  const toast = useToast();
  const myId = user._id || user.id;

  const usersRes = useResource('/admin/users?limit=100', { tick });
  const doctorsRes = useResource('/doctors?limit=100', { tick });
  const clinicsRes = useResource('/clinics?limit=100', { tick });

  const users = usersRes.data || [];
  const doctors = doctorsRes.data || [];
  const clinics = clinicsRes.data || [];

  const [tab, setTab] = useState('all');
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState(null);
  const [busyId, setBusyId] = useState('');
  const [deactivateTarget, setDeactivateTarget] = useState(null);

  const clinicName = useMemo(() => new Map(clinics.map((clinic) => [clinic._id, clinic.name])), [clinics]);
  const doctorByUser = useMemo(() => {
    const map = new Map();
    for (const doctor of doctors) map.set(String(doctor.user?._id || doctor.user), doctor);
    return map;
  }, [doctors]);

  const counts = useMemo(() => {
    const result = { all: users.length, doctor: 0, receptionist: 0, admin: 0, patient: 0 };
    for (const item of users) result[item.role] = (result[item.role] || 0) + 1;
    return result;
  }, [users]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users
      .filter((item) => tab === 'all' || item.role === tab)
      .filter((item) => !q || [item.name, item.email, item.phone].filter(Boolean).some((value) => value.toLowerCase().includes(q)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [users, tab, query]);

  const reloadAll = () => {
    usersRes.reload();
    doctorsRes.reload();
  };

  const setActive = async (target, isActive, silent = false) => {
    setBusyId(target._id);
    try {
      await api(`/admin/users/${target._id}`, { method: 'PATCH', body: { isActive } });
      if (!silent) {
        toast.success(
          isActive ? 'Account reactivated' : 'Account deactivated',
          isActive
            ? `${target.name} can sign in again.`
            : `${target.name} has been signed out and can no longer sign in.`,
        );
      }
      setDeactivateTarget(null);
      reloadAll();
    } catch (error) {
      toast.error('Could not update the account', error.message);
    } finally {
      setBusyId('');
    }
  };

  const toggleActive = (target) => {
    if (target._id === myId || busyId === target._id) return;
    if (target.isActive) setDeactivateTarget(target);
    else setActive(target, true);
  };

  const changeClinic = async (target, clinicId) => {
    if (!clinicId || clinicId === (target.clinic || '')) return;
    setBusyId(target._id);
    try {
      await api(`/admin/users/${target._id}`, { method: 'PATCH', body: { clinicId } });
      toast.success('Clinic updated', `${target.name} now works at ${clinicName.get(clinicId) || 'the selected clinic'}.`);
      usersRes.reload();
    } catch (error) {
      toast.error('Could not change clinic', error.message);
    } finally {
      setBusyId('');
    }
  };

  if ((usersRes.error && !usersRes.data) || (clinicsRes.error && !clinicsRes.data)) {
    return (
      <div className="card card-pad">
        <ErrorState message={usersRes.error || clinicsRes.error} onRetry={() => { usersRes.reload(); clinicsRes.reload(); }} />
      </div>
    );
  }

  return (
    <div className="people-page stack-lg">
      <section className="card card-pad people-hero">
        <div className="people-hero-copy">
          <span className="eyebrow"><ShieldCheck size={13} aria-hidden="true" /> Access &amp; accounts</span>
          <h2>Your care team and patients</h2>
          <p>Create logins, assign receptionists to clinics and deactivate accounts instantly. Deactivating a doctor also removes them from booking.</p>
        </div>
        <div className="people-hero-actions">
          <Button variant="secondary" icon={UserPlus} onClick={() => setModal({ type: 'staff' })}>Add staff</Button>
          <Button icon={Stethoscope} onClick={() => setModal({ type: 'doctor' })}>Add doctor</Button>
        </div>
      </section>

      <div className="people-stats">
        <div className="people-stat"><span className="people-stat-icon tone-teal"><UsersRound size={18} /></span><div><strong>{counts.all}</strong><small>Total accounts</small></div></div>
        <div className="people-stat"><span className="people-stat-icon tone-violet"><Stethoscope size={18} /></span><div><strong>{counts.doctor}</strong><small>Doctors</small></div></div>
        <div className="people-stat"><span className="people-stat-icon tone-amber"><Users size={18} /></span><div><strong>{counts.receptionist}</strong><small>Receptionists</small></div></div>
        <div className="people-stat"><span className="people-stat-icon tone-blue"><ShieldCheck size={18} /></span><div><strong>{counts.admin}</strong><small>Administrators</small></div></div>
        <div className="people-stat"><span className="people-stat-icon tone-rose"><UserRound size={18} /></span><div><strong>{counts.patient}</strong><small>Patients</small></div></div>
      </div>

      <section className="card">
        <div className="people-toolbar">
          <div className="people-tabs-scroll">
            <Segmented
              ariaLabel="Filter by role"
              value={tab}
              onChange={setTab}
              options={ROLE_TABS.map((item) => ({ ...item, count: counts[item.value] ?? 0 }))}
            />
          </div>
          <div className="people-search">
            <Search size={16} aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name, email or phone…"
              aria-label="Search people"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} aria-label="Clear search"><X size={14} /></button>
            )}
          </div>
        </div>

        {usersRes.loading && !usersRes.data ? (
          <div className="card-pad"><SkeletonRows rows={6} /></div>
        ) : filtered.length === 0 ? (
          <div className="card-pad">
            <EmptyState
              icon={UsersRound}
              title={query ? 'No people match your search' : 'Nobody in this group yet'}
              description={query ? 'Try a different name, email or phone number.' : 'New accounts will appear here as soon as they are created.'}
              action={query ? <Button variant="secondary" size="sm" icon={X} onClick={() => setQuery('')}>Clear search</Button> : null}
            />
          </div>
        ) : (
          <div className="people-table-wrap">
            <div className="people-table" role="table" aria-label="People">
              <div className="people-row people-row-head" role="row">
                <span>Person</span>
                <span>Role</span>
                <span>Contact</span>
                <span>Clinic / profile</span>
                <span>Status</span>
                <span aria-hidden="true" />
              </div>
              {filtered.map((item) => {
                const doctor = item.role === 'doctor' ? doctorByUser.get(String(item._id)) : null;
                const isSelf = item._id === myId;
                const busy = busyId === item._id;
                const isDoctor = item.role === 'doctor';
                return (
                  <div className={cx('people-row', !item.isActive && 'is-inactive', busy && 'is-busy')} role="row" key={item._id}>
                    <div className="people-person">
                      <Avatar name={item.name} size="md" />
                      <div>
                        <strong>{item.name}{isSelf && <span className="you-tag">You</span>}</strong>
                        <small>{item.email || 'No email on file'}</small>
                        <small className="people-mobile-meta">Joined {item.createdAt ? timeAgo(item.createdAt) : '—'}</small>
                      </div>
                    </div>

                    <div className="people-role">
                      <Badge tone={ROLE_TONE[item.role] || 'slate'}>{ROLE_LABEL[item.role] || item.role}</Badge>
                      {item.createdAt && <small className="people-joined">Since {formatDate(item.createdAt, { weekday: false, year: true })}</small>}
                    </div>

                    <div className="people-contact">
                      {item.phone ? <span><Phone size={13} aria-hidden="true" /> {item.phone}</span> : <span className="muted">No phone</span>}
                      {item.email && <span><Mail size={13} aria-hidden="true" /> {item.email}</span>}
                    </div>

                    <div className="people-clinic">
                      {isDoctor ? (
                        doctor ? (
                          <>
                            <span><Stethoscope size={13} aria-hidden="true" /> {doctor.specialization}{doctor.room ? ` · Room ${doctor.room}` : ''}</span>
                            <small><Building2 size={12} aria-hidden="true" /> {doctor.clinic?.name || clinicName.get(String(item.clinic)) || 'Clinic'}</small>
                          </>
                        ) : (
                          <span className="muted">Doctor profile missing</span>
                        )
                      ) : item.role === 'receptionist' ? (
                        <Select
                          aria-label={`Clinic for ${item.name}`}
                          className="select-sm"
                          value={item.clinic || ''}
                          disabled={busy}
                          onChange={(event) => changeClinic(item, event.target.value)}
                        >
                          <option value="" disabled>Assign a clinic…</option>
                          {clinics.filter((clinic) => clinic.isActive || clinic._id === item.clinic).map((clinic) => (
                            <option key={clinic._id} value={clinic._id}>{clinic.name}</option>
                          ))}
                        </Select>
                      ) : item.role === 'patient' ? (
                        <span className="muted">Patient portal access</span>
                      ) : (
                        <span className="muted">Full clinic administration</span>
                      )}
                    </div>

                    <div className="people-status">
                      <Switch
                        checked={Boolean(item.isActive)}
                        onChange={() => toggleActive(item)}
                        label={`${item.isActive ? 'Deactivate' : 'Activate'} ${item.name}`}
                        disabled={isSelf || busy}
                      />
                      <Badge tone={item.isActive ? 'green' : 'slate'} dot>{item.isActive ? 'Active' : 'Inactive'}</Badge>
                    </div>

                    <div className="people-actions">
                      {isDoctor && doctor && (
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={Pencil}
                          onClick={() => setModal({ type: 'doctor', doctor })}
                        >
                          Edit
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      <StaffModal
        open={modal?.type === 'staff'}
        onClose={() => setModal(null)}
        onSaved={reloadAll}
        clinics={clinics}
      />
      <DoctorModal
        open={modal?.type === 'doctor'}
        onClose={() => setModal(null)}
        onSaved={reloadAll}
        clinics={clinics}
        doctor={modal?.doctor || null}
      />
      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        title="Deactivate this account?"
        message={deactivateTarget
          ? `${deactivateTarget.name} will be signed out on all devices and unable to sign in.${deactivateTarget.role === 'doctor' ? ' They will also stop accepting new bookings.' : ''} You can reactivate them at any time.`
          : ''}
        confirmLabel="Deactivate account"
        tone="danger"
        loading={Boolean(deactivateTarget) && busyId === deactivateTarget?._id}
        onClose={() => setDeactivateTarget(null)}
        onConfirm={() => setActive(deactivateTarget, false)}
      />
    </div>
  );
}
