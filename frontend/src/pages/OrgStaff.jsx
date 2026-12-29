import {
  useEffect, useMemo, useState,
} from 'react';
import {
  BadgeCheck, ConciergeBell, Mail, Pencil, Phone, Plus, Power, RefreshCw, Search,
  ShieldCheck, UserPlus, Users, X,
} from 'lucide-react';
import { api } from '../api';
import { useAuth, useRealtime, useToast } from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import {
  ROLE_LABEL, ROLE_TONE, formatDate,
} from '../lib/format';
import {
  Avatar, Badge, Button, ConfirmDialog, EmptyState, ErrorState, Field, InlineError, Input,
  Modal, SkeletonRows, cx,
} from '../components/ui';

const passwordRules = [
  { key: 'length', label: '8+ characters', test: (value) => value.length >= 8 },
  { key: 'lower', label: 'Lowercase letter', test: (value) => /[a-z]/.test(value) },
  { key: 'upper', label: 'Uppercase letter', test: (value) => /[A-Z]/.test(value) },
  { key: 'number', label: 'A number', test: (value) => /\d/.test(value) },
];

const emptyForm = { name: '', email: '', phone: '', password: '' };

function AddStaffModal({ open, onClose, onCreated }) {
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

  const submit = async () => {
    setError('');
    if (form.name.trim().length < 2) { setError('Enter the staff member\'s full name.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) { setError('Enter a valid sign-in email.'); return; }
    if (!passwordRules.every((rule) => rule.test(form.password))) {
      setError('The temporary password needs 8+ characters with an uppercase letter, a lowercase letter and a number.');
      return;
    }
    if (form.phone.trim() && !/^\+?[\d\s-]{7,20}$/.test(form.phone.trim())) {
      setError('Enter a valid phone number (7–20 digits) or leave it blank.');
      return;
    }
    setSaving(true);
    try {
      const body = {
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        ...(form.phone.trim() && { phone: form.phone.trim() }),
      };
      await api('/org/staff', { method: 'POST', body });
      toast.success('Receptionist added', `${form.name.trim()} can now sign in and run the front desk for your organization.`);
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
      title="Add reception staff"
      subtitle="Receptionists can register patients, book and check in visits, record payments and manage the live queue for your organization."
      icon={UserPlus}
      size="md"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button icon={Plus} loading={saving} onClick={submit}>Add receptionist</Button>
        </>
      )}
    >
      <div className="stack">
        {error && <InlineError>{error}</InlineError>}
        <div className="form-grid form-grid-2">
          <Field label="Full name" htmlFor="staff-name">
            <Input id="staff-name" value={form.name} onChange={set('name')} maxLength={80} placeholder="e.g. Pooja Deshmukh" autoFocus />
          </Field>
          <Field label="Sign-in email" htmlFor="staff-email">
            <Input id="staff-email" type="email" value={form.email} onChange={set('email')} maxLength={120} placeholder="pooja@yourclinic.in" autoComplete="off" />
          </Field>
          <Field label="Temporary password" htmlFor="staff-password" hint="8+ characters with uppercase, lowercase and a number." className="span-2">
            <Input id="staff-password" type="password" value={form.password} onChange={set('password')} maxLength={72} autoComplete="new-password" />
          </Field>
          <Field label="Phone" optional htmlFor="staff-phone" className="span-2">
            <Input id="staff-phone" type="tel" value={form.phone} onChange={set('phone')} maxLength={20} placeholder="+91 98000 00000" />
          </Field>
        </div>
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
      </div>
    </Modal>
  );
}

export default function OrgStaff() {
  const { user } = useAuth();
  const { tick } = useRealtime();
  const toast = useToast();
  const [qInput, setQInput] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [toggleTarget, setToggleTarget] = useState(null);
  const [toggling, setToggling] = useState(false);

  const staffRes = useResource('/org/staff', { tick });
  const all = useMemo(() => staffRes.data || [], [staffRes.data]);
  const staff = useMemo(() => {
    const q = qInput.trim().toLowerCase();
    const list = q
      ? all.filter((member) => `${member.name || ''} ${member.email || ''} ${member.phone || ''} ${member.role || ''}`.toLowerCase().includes(q))
      : all;
    return [...list].sort((a, b) => {
      const order = { org_admin: 0, receptionist: 1 };
      return (order[a.role] ?? 2) - (order[b.role] ?? 2) || String(a.name || '').localeCompare(String(b.name || ''));
    });
  }, [all, qInput]);

  const receptionists = all.filter((member) => member.role === 'receptionist');
  const activeReceptionists = receptionists.filter((member) => member.isActive).length;

  const toggleActive = async () => {
    if (!toggleTarget) return;
    const next = !toggleTarget.isActive;
    setToggling(true);
    try {
      await api(`/org/staff/${toggleTarget._id || toggleTarget.id}`, { method: 'PATCH', body: { isActive: next } });
      toast.success(next ? 'Receptionist reactivated' : 'Receptionist deactivated', next
        ? `${toggleTarget.name} can sign in to the front desk again.`
        : `${toggleTarget.name} can no longer sign in. Their past records are kept.`);
      setToggleTarget(null);
      staffRes.reload();
    } catch (error) {
      toast.error('Could not update the staff member', error.message);
    } finally {
      setToggling(false);
    }
  };

  return (
    <div className="org-staff-page stack-lg">
      <section className="card org-list-hero">
        <div>
          <span className="eyebrow"><ConciergeBell size={13} aria-hidden="true" /> Team &amp; access</span>
          <h2>Reception staff at your organization</h2>
          <p>
            {receptionists.length
              ? `${activeReceptionists} active receptionist${activeReceptionists === 1 ? '' : 's'} of ${receptionists.length}. Staff only see patients, appointments, billing and the queue for your organization.`
              : 'Add receptionists to manage bookings, check-ins, billing and the live queue for your organization.'}
          </p>
          <div className="org-list-hero-actions">
            <Button icon={UserPlus} onClick={() => setAddOpen(true)}>Add receptionist</Button>
          </div>
        </div>
        <div className="org-list-hero-side">
          <div className="org-list-hero-stat">
            <span>Active receptionists</span>
            <strong>{activeReceptionists}</strong>
          </div>
          <div className="org-list-hero-stat">
            <span>Total team members</span>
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
                  placeholder="Name, email or phone…"
                  aria-label="Search staff"
                />
              </div>
            </Field>
            {qInput && <Button variant="ghost" size="sm" icon={X} onClick={() => setQInput('')}>Clear</Button>}
          </div>
          <Button
            variant="secondary"
            size="sm"
            icon={RefreshCw}
            className={cx(staffRes.refreshing && 'is-spinning')}
            onClick={staffRes.reload}
          >
            Refresh
          </Button>
        </div>
        <div className="toolbar-sub">
          <Users size={14} aria-hidden="true" />
          <span><strong>{staff.length}</strong> team member{staff.length === 1 ? '' : 's'}{qInput.trim() ? ' match your search' : ''}</span>
        </div>
      </section>

      {staffRes.error && !staffRes.data ? (
        <div className="card card-pad"><ErrorState message={staffRes.error} onRetry={staffRes.reload} /></div>
      ) : staffRes.loading && !staffRes.data ? (
        <div className="card card-pad"><SkeletonRows rows={4} /></div>
      ) : staff.length === 0 ? (
        <div className="card card-pad">
          <EmptyState
            icon={ConciergeBell}
            title={qInput.trim() ? 'No staff match your search' : 'No reception staff yet'}
            description={qInput.trim()
              ? 'Try a different name, email or phone number.'
              : 'Add your first receptionist so they can handle front desk, billing and the live queue for your organization.'}
            action={qInput.trim()
              ? <Button variant="secondary" icon={X} onClick={() => setQInput('')}>Clear search</Button>
              : <Button icon={UserPlus} onClick={() => setAddOpen(true)}>Add receptionist</Button>}
          />
        </div>
      ) : (
        <div className={cx('org-staff-grid', staffRes.refreshing && 'is-refreshing')}>
          {staff.map((member) => {
            const isReceptionist = member.role === 'receptionist';
            const isSelf = member.id === user.id || String(member._id) === String(user.id);
            const active = member.isActive !== false;
            return (
              <article className={cx('card org-staff-card', !active && 'is-inactive')} key={member.id || member._id}>
                <div className="org-staff-card-head">
                  <Avatar name={member.name || 'Staff'} size="lg" />
                  <div className="org-staff-card-title">
                    <h3>{member.name}{isSelf ? ' (you)' : ''}</h3>
                    <div className="chip-row">
                      <Badge tone={ROLE_TONE[member.role] || 'slate'}>{ROLE_LABEL[member.role] || member.role}</Badge>
                      <Badge tone={active ? 'green' : 'slate'} dot>{active ? 'Active' : 'Inactive'}</Badge>
                    </div>
                  </div>
                </div>
                <ul className="org-staff-facts">
                  <li><Mail size={14} aria-hidden="true" /><span>{member.email || 'No email'}</span></li>
                  <li><Phone size={14} aria-hidden="true" /><span>{member.phone || 'No phone on file'}</span></li>
                  <li><ShieldCheck size={14} aria-hidden="true" /><span>Joined {formatDate(member.createdAt, { weekday: false, year: true })}</span></li>
                </ul>
                {!isReceptionist && (
                  <p className="muted small org-staff-note">
                    Organization admins manage the whole workspace. Their access is controlled by the platform team.
                  </p>
                )}
                {isReceptionist && (
                  <div className="org-staff-actions">
                    <Button
                      variant={active ? 'ghost' : 'secondary'}
                      size="sm"
                      icon={active ? Power : BadgeCheck}
                      onClick={() => setToggleTarget(member)}
                    >
                      {active ? 'Deactivate access' : 'Reactivate access'}
                    </Button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <AddStaffModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onCreated={() => { setAddOpen(false); staffRes.reload(); }}
      />

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={toggleTarget?.isActive ? 'Deactivate this receptionist?' : 'Reactivate this receptionist?'}
        message={toggleTarget?.isActive
          ? `${toggleTarget?.name || 'This staff member'} will be signed out immediately and can no longer access your organization's front desk. Past records are kept.`
          : `${toggleTarget?.name || 'This staff member'} will be able to sign in and work the front desk for your organization again.`}
        confirmLabel={toggleTarget?.isActive ? 'Deactivate access' : 'Reactivate access'}
        tone={toggleTarget?.isActive ? 'danger' : 'primary'}
        icon={Power}
        loading={toggling}
        onConfirm={toggleActive}
        onClose={() => { if (!toggling) setToggleTarget(null); }}
      />
    </div>
  );
}
