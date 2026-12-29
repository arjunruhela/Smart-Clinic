import { useEffect, useMemo, useState } from 'react';
import {
  Building2, Clock3, MapPin, Pencil, Phone, Plus, RefreshCw, ShieldCheck, Stethoscope,
  Users, X,
} from 'lucide-react';
import { api } from '../api';
import { useRealtime, useToast } from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import {
  formatDate,
} from '../lib/format';
import {
  Badge, Button, ConfirmDialog, EmptyState, ErrorState, Field, Input, Modal, Skeleton,
  Switch, Textarea, cx,
} from '../components/ui';

const PHONE_RE = /^\+?[\d\s-]{7,20}$/;

const OFFSETS = [
  { value: 330, label: 'India Standard Time · UTC+05:30' },
  { value: 0, label: 'UTC · UTC+00:00' },
  { value: 60, label: 'Central European · UTC+01:00' },
  { value: 240, label: 'Gulf Standard · UTC+04:00' },
  { value: 480, label: 'Singapore / China · UTC+08:00' },
  { value: 540, label: 'Japan / Korea · UTC+09:00' },
  { value: 600, label: 'Sydney · UTC+10:00' },
  { value: -300, label: 'US Eastern · UTC−05:00' },
  { value: -360, label: 'US Central · UTC−06:00' },
  { value: -480, label: 'US Pacific · UTC−08:00' },
];

function offsetLabel(minutes) {
  const value = Number(minutes) || 0;
  const sign = value >= 0 ? '+' : '−';
  const abs = Math.abs(value);
  return `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

function localClock(minutes) {
  const value = Number(minutes) || 0;
  const shifted = new Date(Date.now() + value * 60000);
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function ClinicModal({ open, onClose, onSaved, clinic }) {
  const toast = useToast();
  const editing = Boolean(clinic);
  const [form, setForm] = useState({ name: '', address: '', phone: '', utcOffsetMinutes: 330 });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError('');
    setSaving(false);
    setForm({
      name: clinic?.name || '',
      address: clinic?.address || '',
      phone: clinic?.phone || '',
      utcOffsetMinutes: clinic?.utcOffsetMinutes ?? 330,
    });
  }, [open, clinic]);

  const update = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    if (error) setError('');
  };

  const offsetOptions = OFFSETS.some((item) => item.value === Number(form.utcOffsetMinutes))
    ? OFFSETS
    : [...OFFSETS, { value: Number(form.utcOffsetMinutes), label: offsetLabel(form.utcOffsetMinutes) }];

  const submit = async () => {
    setError('');
    const name = form.name.trim();
    const address = form.address.trim();
    const phone = form.phone.trim();
    const utcOffsetMinutes = Number(form.utcOffsetMinutes);
    if (name.length < 2) { setError('Enter a clinic name (at least 2 characters).'); return; }
    if (address.length < 4) { setError('Enter the clinic’s full address.'); return; }
    if (!PHONE_RE.test(phone)) { setError('Enter a valid clinic phone number.'); return; }
    if (!Number.isInteger(utcOffsetMinutes) || utcOffsetMinutes < -720 || utcOffsetMinutes > 840) {
      setError('Choose a valid time zone offset.');
      return;
    }
    const body = { name, address, phone, utcOffsetMinutes };
    setSaving(true);
    try {
      if (editing) {
        await api(`/clinics/${clinic._id}`, { method: 'PATCH', body });
        toast.success('Clinic updated', `${name} has been saved.`);
      } else {
        await api('/clinics', { method: 'POST', body });
        toast.success('Clinic created', `${name} is ready for doctors and staff.`);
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
      title={editing ? `Edit ${clinic?.name || 'clinic'}` : 'Add a clinic'}
      subtitle={editing
        ? 'Update location and contact details. Clinic time drives all appointment dates.'
        : 'Clinics group doctors, receptionists and appointments under one location.'}
      icon={Building2}
      size="md"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button icon={editing ? Pencil : Plus} onClick={submit} loading={saving}>
            {editing ? 'Save changes' : 'Create clinic'}
          </Button>
        </>
      )}
    >
      <div className="form-grid">
        <Field label="Clinic name" htmlFor="clinic-name">
          <Input id="clinic-name" placeholder="e.g. Sunrise Multispeciality Clinic" value={form.name} onChange={update('name')} autoComplete="off" />
        </Field>
        <Field label="Address" htmlFor="clinic-address">
          <Textarea id="clinic-address" rows={2} maxLength={250} placeholder="Street, area, city" value={form.address} onChange={update('address')} autoComplete="off" />
        </Field>
        <Field label="Phone" htmlFor="clinic-phone">
          <Input id="clinic-phone" placeholder="+91 00000 00000" value={form.phone} onChange={update('phone')} autoComplete="off" />
        </Field>
        <Field label="Time zone" htmlFor="clinic-offset" hint="Appointment dates and queue days follow the clinic’s local time.">
          <select
            id="clinic-offset"
            className="input select"
            value={Number(form.utcOffsetMinutes)}
            onChange={update('utcOffsetMinutes')}
          >
            {offsetOptions.map((item) => (
              <option key={item.value} value={item.value}>{item.label}</option>
            ))}
          </select>
        </Field>
      </div>
      {form.utcOffsetMinutes !== '' && (
        <div className="clinic-clock-hint">
          <Clock3 size={15} aria-hidden="true" />
          Local time in this clinic right now: <strong>{localClock(form.utcOffsetMinutes)}</strong> ({offsetLabel(form.utcOffsetMinutes)})
        </div>
      )}
      {error && <div className="inline-error" role="alert"><X size={15} aria-hidden="true" /><span>{error}</span></div>}
    </Modal>
  );
}

export default function AdminClinics() {
  const { tick } = useRealtime();
  const toast = useToast();
  const clinicsRes = useResource('/clinics?limit=100', { tick });
  const doctorsRes = useResource('/doctors?limit=100', { tick });
  const usersRes = useResource('/admin/users?limit=100', { tick });

  const clinics = clinicsRes.data || [];
  const doctors = doctorsRes.data || [];
  const users = usersRes.data || [];

  const [modal, setModal] = useState(null);
  const [busyId, setBusyId] = useState('');
  const [deactivateTarget, setDeactivateTarget] = useState(null);

  const statsByClinic = useMemo(() => {
    const map = new Map();
    for (const clinic of clinics) {
      map.set(clinic._id, { doctors: 0, receptionists: 0, patients: 0 });
    }
    for (const doctor of doctors) {
      const key = String(doctor.clinic?._id || doctor.clinic);
      if (map.has(key)) map.get(key).doctors += 1;
    }
    for (const user of users) {
      if (!user.clinic) continue;
      const key = String(user.clinic);
      if (!map.has(key)) continue;
      if (user.role === 'receptionist') map.get(key).receptionists += 1;
      if (user.role === 'patient') map.get(key).patients += 1;
    }
    return map;
  }, [clinics, doctors, users]);

  const sorted = useMemo(
    () => [...clinics].sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name)),
    [clinics],
  );

  const activeCount = clinics.filter((clinic) => clinic.isActive).length;

  const reloadAll = () => {
    clinicsRes.reload();
    doctorsRes.reload();
    usersRes.reload();
  };

  const setActive = async (target, isActive) => {
    setBusyId(target._id);
    try {
      await api(`/clinics/${target._id}`, { method: 'PATCH', body: { isActive } });
      toast.success(
        isActive ? 'Clinic reactivated' : 'Clinic deactivated',
        isActive
          ? `${target.name} is open for bookings again.`
          : `${target.name} no longer accepts new bookings or staff actions.`,
      );
      setDeactivateTarget(null);
      reloadAll();
    } catch (error) {
      toast.error('Could not update the clinic', error.message);
    } finally {
      setBusyId('');
    }
  };

  const toggleClinic = (clinic) => {
    if (clinic.isActive) setDeactivateTarget(clinic);
    else setActive(clinic, true);
  };

  if (clinicsRes.error && !clinicsRes.data) {
    return (
      <div className="card card-pad">
        <ErrorState message={clinicsRes.error} onRetry={clinicsRes.reload} />
      </div>
    );
  }

  return (
    <div className="clinics-page stack-lg">
      <section className="card card-pad clinics-hero">
        <div className="clinics-hero-copy">
          <span className="eyebrow"><ShieldCheck size={13} aria-hidden="true" /> Locations</span>
          <h2>{activeCount} active clinic{activeCount === 1 ? '' : 's'}</h2>
          <p>
            Clinics hold their own doctors, staff and appointments. Deactivating a clinic hides it from booking
            and stops its reception team from managing visits — nothing is deleted.
          </p>
        </div>
        <div className="clinics-hero-actions">
          <Button
            variant="secondary"
            icon={RefreshCw}
            className={cx(clinicsRes.refreshing && 'is-spinning')}
            onClick={reloadAll}
          >
            Refresh
          </Button>
          <Button icon={Plus} onClick={() => setModal({ type: 'create' })}>Add clinic</Button>
        </div>
      </section>

      {clinicsRes.loading && !clinicsRes.data ? (
        <div className="clinic-grid">
          {[0, 1, 2].map((item) => <div className="card card-pad" key={item}><Skeleton style={{ height: 220, borderRadius: 18 }} /></div>)}
        </div>
      ) : sorted.length === 0 ? (
        <div className="card card-pad">
          <EmptyState
            icon={Building2}
            title="No clinics yet"
            description="Create your first clinic so doctors, receptionists and patients have a place to book and work."
            action={<Button icon={Plus} onClick={() => setModal({ type: 'create' })}>Add clinic</Button>}
          />
        </div>
      ) : (
        <div className="clinic-grid">
          {sorted.map((clinic, index) => {
            const stats = statsByClinic.get(clinic._id) || { doctors: 0, receptionists: 0, patients: 0 };
            const busy = busyId === clinic._id;
            const tone = ['teal', 'violet', 'blue', 'amber'][index % 4];
            return (
              <article className={cx('card clinic-card', !clinic.isActive && 'is-inactive')} key={clinic._id}>
                <div className="clinic-card-top">
                  <span className={cx('clinic-mark', `tone-${tone}`)}>
                    <Building2 size={24} aria-hidden="true" />
                  </span>
                  <div className="clinic-card-title">
                    <h3>{clinic.name}</h3>
                    <Badge tone={clinic.isActive ? 'green' : 'slate'} dot>{clinic.isActive ? 'Active' : 'Inactive'}</Badge>
                  </div>
                </div>

                <ul className="clinic-facts">
                  <li><MapPin size={15} aria-hidden="true" /><span>{clinic.address}</span></li>
                  <li><Phone size={15} aria-hidden="true" /><span>{clinic.phone}</span></li>
                  <li>
                    <Clock3 size={15} aria-hidden="true" />
                    <span>{offsetLabel(clinic.utcOffsetMinutes)} · local time {localClock(clinic.utcOffsetMinutes)}</span>
                  </li>
                </ul>

                <div className="clinic-stats">
                  <div><Stethoscope size={15} aria-hidden="true" /><strong>{stats.doctors}</strong><small>Doctor{stats.doctors === 1 ? '' : 's'}</small></div>
                  <div><Users size={15} aria-hidden="true" /><strong>{stats.receptionists}</strong><small>Receptionist{stats.receptionists === 1 ? '' : 's'}</small></div>
                  <div><Building2 size={15} aria-hidden="true" /><strong>{formatDate(clinic.createdAt, { weekday: false, year: true })}</strong><small>Added</small></div>
                </div>

                <div className="clinic-card-foot">
                  <label className="clinic-switch">
                    <Switch
                      checked={Boolean(clinic.isActive)}
                      onChange={() => toggleClinic(clinic)}
                      label={`${clinic.isActive ? 'Deactivate' : 'Activate'} ${clinic.name}`}
                      disabled={busy}
                    />
                    <span>{clinic.isActive ? 'Accepting bookings' : 'Hidden from booking'}</span>
                  </label>
                  <Button variant="secondary" size="sm" icon={Pencil} onClick={() => setModal({ type: 'edit', clinic })}>
                    Edit
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ClinicModal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        onSaved={reloadAll}
        clinic={modal?.clinic || null}
      />
      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        title="Deactivate this clinic?"
        message={deactivateTarget
          ? `${deactivateTarget.name} will be hidden from patients and its reception team will be unable to manage appointments. Existing records stay intact and you can reactivate it any time.`
          : ''}
        confirmLabel="Deactivate clinic"
        tone="danger"
        loading={Boolean(deactivateTarget) && busyId === deactivateTarget?._id}
        onClose={() => setDeactivateTarget(null)}
        onConfirm={() => setActive(deactivateTarget, false)}
      />
    </div>
  );
}
