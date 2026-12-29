import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BellRing, Building2, Check, Eye, EyeOff, HeartPulse, KeyRound, Lock, LogOut, Mail, Moon,
  Palette, Phone, Save, ShieldCheck, Sparkles, Stethoscope, Sun, UserRound, X,
} from 'lucide-react';
import { api } from '../api';
import { useAuth, useTheme, useToast } from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import {
  ROLE_LABEL, ROLE_TONE, formatDate,
} from '../lib/format';
import {
  Avatar, Badge, Button, Field, Input, Segmented, Select, Textarea, cx,
} from '../components/ui';
import PushSetup from '../components/PushSetup';

const PHONE_RE = /^\+?[\d\s-]{7,20}$/;
const PASSWORD_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,72}$/;
const GENDERS = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'other', label: 'Other' },
  { value: 'undisclosed', label: 'Prefer not to say' },
];
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

const passwordRules = [
  { key: 'length', label: '8+ characters', test: (value) => value.length >= 8 },
  { key: 'lower', label: 'Lowercase', test: (value) => /[a-z]/.test(value) },
  { key: 'upper', label: 'Uppercase', test: (value) => /[A-Z]/.test(value) },
  { key: 'number', label: 'A number', test: (value) => /\d/.test(value) },
];

function PasswordField({ id, value, onChange, placeholder, autoComplete, label, hint, error }) {
  const [show, setShow] = useState(false);
  return (
    <Field label={label} htmlFor={id} hint={hint} error={error}>
      <div className="password-wrap">
        <Input
          id={id}
          type={show ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          autoComplete={autoComplete}
        />
        <button type="button" className="password-toggle" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'}>
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    </Field>
  );
}

export default function Profile() {
  const {
    user, setUser, logout, bumpSession, refresh,
  } = useAuth();
  const { theme, setTheme } = useTheme();
  const toast = useToast();
  const navigate = useNavigate();
  const myId = user._id || user.id;

  const profile = user.patientProfile || {};
  const isPatient = user.role === 'patient';

  const clinicsRes = useResource(user.role === 'receptionist' ? '/clinics?limit=100' : null);
  const doctorsRes = useResource(user.role === 'doctor' ? '/doctors?limit=100' : null);
  const myDoctor = (doctorsRes.data || []).find((doctor) => (doctor.user?._id || doctor.user) === myId);
  const myClinic = user.role === 'receptionist'
    ? (clinicsRes.data || []).find((clinic) => clinic._id === (user.clinic?._id || user.clinic))
    : myDoctor?.clinic || null;

  const [form, setForm] = useState({
    name: '', phone: '', dateOfBirth: '', gender: '', bloodGroup: '', allergies: '',
    emergencyName: '', emergencyPhone: '',
  });
  const [savingProfile, setSavingProfile] = useState(false);

  const initial = useMemo(() => ({
    name: user.name || '',
    phone: user.phone || '',
    dateOfBirth: profile.dateOfBirth ? String(profile.dateOfBirth).slice(0, 10) : '',
    gender: profile.gender || '',
    bloodGroup: profile.bloodGroup || '',
    allergies: (profile.allergies || []).join(', '),
    emergencyName: profile.emergencyContact?.name || '',
    emergencyPhone: profile.emergencyContact?.phone || '',
  }), [user.name, user.phone, profile.dateOfBirth, profile.gender, profile.bloodGroup, profile.allergies, profile.emergencyContact?.name, profile.emergencyContact?.phone]);

  useEffect(() => {
    setForm(initial);
  }, [initial]);

  const update = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));

  const saveProfile = async () => {
    const name = form.name.trim();
    const phone = form.phone.trim();
    if (name.length < 2) { toast.error('Name is too short', 'Enter your full name (at least 2 characters).'); return; }
    if (phone && !PHONE_RE.test(phone)) { toast.error('Check your phone number', 'Use 7–20 digits; +, spaces and dashes are allowed.'); return; }
    if (!phone && initial.phone) { toast.error('Phone number is required', 'Enter a valid phone number to replace the current one.'); return; }

    const body = { name };
    if (phone && phone !== initial.phone) body.phone = phone;

    if (isPatient) {
      const pp = {};
      if (form.dateOfBirth && form.dateOfBirth !== initial.dateOfBirth) pp.dateOfBirth = form.dateOfBirth;
      if (form.gender && form.gender !== initial.gender) pp.gender = form.gender;
      if (form.bloodGroup && form.bloodGroup !== initial.bloodGroup) pp.bloodGroup = form.bloodGroup;
      const allergies = form.allergies.split(',').map((item) => item.trim()).filter(Boolean);
      if (allergies.join('|').toLowerCase() !== initial.allergies.split(',').map((item) => item.trim()).filter(Boolean).join('|').toLowerCase()) {
        pp.allergies = allergies;
      }
      const emergencyName = form.emergencyName.trim();
      const emergencyPhone = form.emergencyPhone.trim();
      if (emergencyName || emergencyPhone) {
        if (!emergencyName || !emergencyPhone) {
          toast.error('Emergency contact needs both fields', 'Add both a name and a phone number, or leave both blank.');
          return;
        }
        if (!PHONE_RE.test(emergencyPhone)) {
          toast.error('Check the emergency phone number', 'Use 7–20 digits; +, spaces and dashes are allowed.');
          return;
        }
        if (emergencyName !== initial.emergencyName || emergencyPhone !== initial.emergencyPhone) {
          pp.emergencyContact = { name: emergencyName, phone: emergencyPhone };
        }
      }
      if (Object.keys(pp).length) body.patientProfile = pp;
    }

    const changed = name !== initial.name || body.phone !== undefined || body.patientProfile !== undefined;
    if (!changed) {
      toast.info('Nothing to save', 'Your details are already up to date.');
      return;
    }

    setSavingProfile(true);
    try {
      const { data } = await api('/auth/me', { method: 'PATCH', body });
      setUser(data);
      toast.success('Profile updated', 'Your details have been saved.');
    } catch (error) {
      toast.error('Could not save your profile', error.message);
    } finally {
      setSavingProfile(false);
    }
  };

  /* ------------------------------- Password -------------------------------- */
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [pwError, setPwError] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  const changePassword = async (event) => {
    event.preventDefault();
    setPwError('');
    if (!pw.current) { setPwError('Enter your current password.'); return; }
    if (!PASSWORD_RE.test(pw.next)) { setPwError('New password needs 8+ characters with an uppercase letter, a lowercase letter and a number.'); return; }
    if (pw.next !== pw.confirm) { setPwError('The new passwords do not match.'); return; }
    if (pw.next === pw.current) { setPwError('Choose a password that is different from your current one.'); return; }
    setSavingPw(true);
    try {
      // The server rotates the session cookie and revokes every other session.
      await api('/auth/password', {
        method: 'PATCH',
        body: { currentPassword: pw.current, newPassword: pw.next },
      });
      bumpSession();
      await refresh();
      setPw({ current: '', next: '', confirm: '' });
      toast.success('Password changed', 'You stay signed in here — every other device has been signed out.');
    } catch (error) {
      setPwError(error.message);
    } finally {
      setSavingPw(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  /* ---------------------------- Email verification --------------------------- */
  const [emailForm, setEmailForm] = useState({ newEmail: '', password: '' });
  const [emailError, setEmailError] = useState('');
  const [emailSent, setEmailSent] = useState('');
  const [savingEmail, setSavingEmail] = useState(false);
  const [resending, setResending] = useState(false);
  const emailUnverified = Boolean(user.emailVerificationRequired && !user.emailVerifiedAt);

  const requestEmailChange = async (event) => {
    event.preventDefault();
    setEmailError('');
    setEmailSent('');
    const newEmail = emailForm.newEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) { setEmailError('Enter a valid new email address.'); return; }
    if (newEmail.toLowerCase() === String(user.email || '').toLowerCase()) {
      setEmailError('The new email must be different from your current email.');
      return;
    }
    if (!emailForm.password) { setEmailError('Enter your current password to confirm this change.'); return; }
    setSavingEmail(true);
    try {
      const { data } = await api('/auth/email', {
        method: 'PATCH',
        body: { newEmail, password: emailForm.password },
      });
      setEmailSent(data.message || 'A confirmation link has been sent to the new email address.');
      setEmailForm({ newEmail: '', password: '' });
      await refresh();
    } catch (error) {
      setEmailError(error.message);
    } finally {
      setSavingEmail(false);
    }
  };

  const resendVerification = async () => {
    if (!user.email) { toast.error('No email on file', 'Add a contact email before requesting verification.'); return; }
    setResending(true);
    try {
      const { data } = await api('/auth/resend-verification', { method: 'POST', body: { email: user.email } });
      toast.success('Verification email sent', data.message || 'Check your inbox for the new link.');
    } catch (error) {
      toast.error('Could not send verification email', error.message);
    } finally {
      setResending(false);
    }
  };

  const displayName = user.name;
  const roleLabel = ROLE_LABEL[user.role] || user.role;

  return (
    <div className="profile-page stack-lg">
      <section className="card profile-hero">
        <div className="profile-hero-glow" aria-hidden="true" />
        <div className="profile-hero-main">
          <Avatar name={displayName} size="xl" />
          <div className="profile-hero-copy">
            <span className="eyebrow"><Sparkles size={13} aria-hidden="true" /> {roleLabel} account</span>
            <h2>{displayName}</h2>
            <div className="profile-hero-tags">
              <Badge tone={ROLE_TONE[user.role] || 'slate'}>{roleLabel}</Badge>
              {user.email && <span><Mail size={14} aria-hidden="true" /> {user.email}</span>}
              {user.phone && <span><Phone size={14} aria-hidden="true" /> {user.phone}</span>}
              {user.createdAt && <span>Joined {formatDate(user.createdAt, { weekday: false, year: true })}</span>}
            </div>
          </div>
        </div>
        <div className="profile-hero-side">
          {myClinic && (
            <div className="profile-fact">
              <span className="profile-fact-icon"><Building2 size={17} aria-hidden="true" /></span>
              <div>
                <small>{user.role === 'receptionist' ? 'Assigned clinic' : 'Practises at'}</small>
                <strong>{myClinic.name}</strong>
              </div>
            </div>
          )}
          {myDoctor && (
            <div className="profile-fact">
              <span className="profile-fact-icon"><Stethoscope size={17} aria-hidden="true" /></span>
              <div>
                <small>Specialization</small>
                <strong>{myDoctor.specialization}{myDoctor.room ? ` · Room ${myDoctor.room}` : ''}</strong>
              </div>
            </div>
          )}
          <Badge tone={user.isActive === false ? 'rose' : 'green'} dot>{user.isActive === false ? 'Account inactive' : 'Account active'}</Badge>
        </div>
      </section>

      <div className="profile-layout">
        <div className="stack-lg">
          <section className="card card-pad">
            <div className="card-head">
              <div className="card-head-title">
                <span className="card-head-icon"><UserRound size={17} aria-hidden="true" /></span>
                <div>
                  <h3>Personal details</h3>
                  <p className="card-sub">{isPatient ? 'Keep your health profile accurate so doctors can treat you safely.' : 'Your name and contact number shown across the clinic.'}</p>
                </div>
              </div>
              <Button icon={Save} onClick={saveProfile} loading={savingProfile}>Save changes</Button>
            </div>

            <div className="form-grid form-grid-2">
              <Field label="Full name" htmlFor="profile-name">
                <Input id="profile-name" value={form.name} onChange={update('name')} autoComplete="name" />
              </Field>
              <Field label="Phone" htmlFor="profile-phone" hint={initial.phone ? undefined : 'Add a number so the clinic can reach you.'}>
                <Input id="profile-phone" value={form.phone} onChange={update('phone')} placeholder="+91 90000 00000" autoComplete="tel" />
              </Field>
              <Field
                label="Email address"
                htmlFor="profile-email"
                hint={emailUnverified ? 'Not verified yet. Use the email section below to resend the verification link.' : (user.pendingEmail ? `Waiting for confirmation of ${user.pendingEmail}.` : undefined)}
              >
                <Input id="profile-email" value={user.email || 'No email on file'} readOnly disabled />
              </Field>
              <Field label="Role" htmlFor="profile-role">
                <Input id="profile-role" value={roleLabel} readOnly disabled />
              </Field>
            </div>

            {isPatient && (
              <>
                <div className="form-section-title">
                  <span><HeartPulse size={15} aria-hidden="true" /> Health profile</span>
                  <small className="muted">Shared with your treating doctors</small>
                </div>
                <div className="form-grid form-grid-2">
                  <Field label="Date of birth" htmlFor="profile-dob">
                    <Input id="profile-dob" type="date" value={form.dateOfBirth} onChange={update('dateOfBirth')} />
                  </Field>
                  <Field label="Gender" htmlFor="profile-gender">
                    <Select id="profile-gender" value={form.gender} onChange={update('gender')}>
                      <option value="">Not specified</option>
                      {GENDERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                    </Select>
                  </Field>
                  <Field label="Blood group" htmlFor="profile-blood">
                    <Select id="profile-blood" value={form.bloodGroup} onChange={update('bloodGroup')}>
                      <option value="">Not known</option>
                      {BLOOD_GROUPS.map((group) => <option key={group} value={group}>{group}</option>)}
                    </Select>
                  </Field>
                  <Field label="Allergies" htmlFor="profile-allergies" hint="Comma separated, e.g. Penicillin, Peanuts. Clear the field if you have none.">
                    <Input id="profile-allergies" value={form.allergies} onChange={update('allergies')} placeholder="None" />
                  </Field>
                  <Field label="Emergency contact name" htmlFor="profile-em-name">
                    <Input id="profile-em-name" value={form.emergencyName} onChange={update('emergencyName')} placeholder="e.g. Rohan Sharma" />
                  </Field>
                  <Field label="Emergency contact phone" htmlFor="profile-em-phone">
                    <Input id="profile-em-phone" value={form.emergencyPhone} onChange={update('emergencyPhone')} placeholder="+91 90000 00002" />
                  </Field>
                </div>
                <div className="card-actions profile-save-row">
                  <span className="muted small"><ShieldCheck size={14} aria-hidden="true" /> Only you and your treating doctors can see your health profile.</span>
                  <Button icon={Save} onClick={saveProfile} loading={savingProfile}>Save changes</Button>
                </div>
              </>
            )}
          </section>

          <section className="card card-pad">
            <div className="card-head">
              <div className="card-head-title">
                <span className="card-head-icon"><KeyRound size={17} aria-hidden="true" /></span>
                <div>
                  <h3>Change password</h3>
                  <p className="card-sub">Changing your password signs you out everywhere else for safety.</p>
                </div>
              </div>
            </div>
            <form onSubmit={changePassword} noValidate>
              <div className="form-grid form-grid-3">
                <PasswordField
                  id="pw-current"
                  label="Current password"
                  value={pw.current}
                  onChange={(event) => setPw((current) => ({ ...current, current: event.target.value }))}
                  placeholder="Your current password"
                  autoComplete="current-password"
                />
                <PasswordField
                  id="pw-next"
                  label="New password"
                  value={pw.next}
                  onChange={(event) => setPw((current) => ({ ...current, next: event.target.value }))}
                  placeholder="At least 8 characters"
                  autoComplete="new-password"
                />
                <PasswordField
                  id="pw-confirm"
                  label="Confirm new password"
                  value={pw.confirm}
                  onChange={(event) => setPw((current) => ({ ...current, confirm: event.target.value }))}
                  placeholder="Repeat the new password"
                  autoComplete="new-password"
                />
              </div>
              <div className="pw-rules-row">
                <ul className="password-rules" aria-label="Password requirements">
                  {passwordRules.map((rule) => {
                    const passed = rule.test(pw.next);
                    return (
                      <li key={rule.key} className={cx(passed && 'is-pass')}>
                        {passed ? <Check size={13} aria-hidden="true" /> : <X size={13} aria-hidden="true" />}
                        {rule.label}
                      </li>
                    );
                  })}
                </ul>
              </div>
              {pwError && <div className="inline-error" role="alert"><Lock size={15} aria-hidden="true" /><span>{pwError}</span></div>}
              <div className="card-actions">
                <span className="muted small">Use a unique password you do not use on other sites.</span>
                <Button type="submit" icon={Lock} loading={savingPw}>Update password</Button>
              </div>
            </form>
          </section>

          <section className="card card-pad">
            <div className="card-head">
              <div className="card-head-title">
                <span className="card-head-icon"><Mail size={17} aria-hidden="true" /></span>
                <div>
                  <h3>Sign-in email</h3>
                  <p className="card-sub">Changing your email sends a single-use confirmation link to the new address. Existing sessions end once it is confirmed.</p>
                </div>
              </div>
              <Badge tone={emailUnverified ? 'amber' : 'green'} dot>
                {emailUnverified ? 'Verification pending' : 'Verified'}
              </Badge>
            </div>
            {emailUnverified && (
              <div className="inline-note is-warn profile-email-status" role="status">
                <span>We have not confirmed <strong>{user.email}</strong> yet. Check your inbox for the link, or ask for a new one.</span>
                <Button variant="secondary" size="sm" loading={resending} onClick={resendVerification}>Resend link</Button>
              </div>
            )}
            {user.pendingEmail && (
              <div className="inline-note is-warn profile-email-status" role="status">
                <span>Confirmation for <strong>{user.pendingEmail}</strong> is still pending. Open the link sent to that address, or request it again below.</span>
              </div>
            )}
            <form onSubmit={requestEmailChange} noValidate>
              <div className="form-grid form-grid-2">
                <Field label="New email address" htmlFor="profile-new-email">
                  <Input
                    id="profile-new-email"
                    type="email"
                    autoComplete="email"
                    placeholder="new.address@example.com"
                    value={emailForm.newEmail}
                    onChange={(event) => { setEmailForm((current) => ({ ...current, newEmail: event.target.value })); if (emailError) setEmailError(''); }}
                  />
                </Field>
                <Field label="Current password" htmlFor="profile-email-password" hint="Confirms it is really you.">
                  <Input
                    id="profile-email-password"
                    type="password"
                    autoComplete="current-password"
                    placeholder="Your current password"
                    value={emailForm.password}
                    onChange={(event) => { setEmailForm((current) => ({ ...current, password: event.target.value })); if (emailError) setEmailError(''); }}
                  />
                </Field>
              </div>
              {emailError && <div className="inline-error" role="alert"><Lock size={15} aria-hidden="true" /><span>{emailError}</span></div>}
              {emailSent && <div className="inline-note is-ok" role="status">{emailSent}</div>}
              <div className="card-actions">
                <span className="muted small">The link expires after 60 minutes and works once.</span>
                <Button type="submit" icon={Mail} loading={savingEmail}>Send confirmation link</Button>
              </div>
            </form>
          </section>
        </div>

        <aside className="stack-lg">
          <section className="card card-pad">
            <div className="card-head">
              <div className="card-head-title">
                <span className="card-head-icon"><Palette size={17} aria-hidden="true" /></span>
                <div>
                  <h3>Appearance</h3>
                  <p className="card-sub">Choose how SmartClinic looks on this device.</p>
                </div>
              </div>
            </div>
            <Segmented
              ariaLabel="Colour theme"
              value={theme}
              onChange={setTheme}
              options={[
                { value: 'light', label: 'Light', icon: Sun },
                { value: 'dark', label: 'Dark', icon: Moon },
              ]}
              className="theme-segment"
            />
            <div className={cx('theme-preview', theme === 'dark' && 'is-dark')} aria-hidden="true">
              <div className="theme-preview-side">
                <span className="theme-preview-logo" />
                <span className="theme-preview-line" />
                <span className="theme-preview-line short" />
                <span className="theme-preview-line" />
              </div>
              <div className="theme-preview-main">
                <span className="theme-preview-hero" />
                <div className="theme-preview-cards">
                  <span /><span /><span />
                </div>
              </div>
            </div>
            <p className="muted small theme-note">
              {theme === 'dark' ? <Moon size={13} aria-hidden="true" /> : <Sun size={13} aria-hidden="true" />}
              Your preference is remembered on this browser.
            </p>
          </section>

          {isPatient && (
            <section className="card card-pad profile-summary-card">
              <h3><HeartPulse size={17} aria-hidden="true" /> Health snapshot</h3>
              <dl className="snapshot-list">
                <div><dt>Blood group</dt><dd>{profile.bloodGroup || 'Not recorded'}</dd></div>
                <div><dt>Allergies</dt><dd>{profile.allergies?.length ? profile.allergies.join(', ') : 'None recorded'}</dd></div>
                <div>
                  <dt>Emergency contact</dt>
                  <dd>{profile.emergencyContact?.name ? `${profile.emergencyContact.name} · ${profile.emergencyContact.phone}` : 'Not added'}</dd>
                </div>
              </dl>
              <p className="muted small">Doctors see the latest version of this snapshot when they open your consultation.</p>
            </section>
          )}

          <section className="card card-pad">
            <div className="card-head">
              <div className="card-head-title">
                <span className="card-head-icon"><BellRing size={17} aria-hidden="true" /></span>
                <div>
                  <h3>Notifications on this device</h3>
                  <p className="card-sub">Get appointment reminders and updates even when SmartClinic is closed.</p>
                </div>
              </div>
            </div>
            <PushSetup />
          </section>

          <section className="card card-pad">
            <div className="card-head">
              <div className="card-head-title">
                <span className="card-head-icon"><ShieldCheck size={17} aria-hidden="true" /></span>
                <div>
                  <h3>Privacy &amp; data rights</h3>
                  <p className="card-sub">Consents, data export, correction and erasure.</p>
                </div>
              </div>
            </div>
            <div className="stack-sm">
              <Link to="/privacy-rights" className="btn btn-secondary btn-block">Manage consents &amp; data rights</Link>
              <Link to="/privacy" className="text-link">Read the privacy notice</Link>
            </div>
          </section>

          <section className="card card-pad profile-session-card">
            <h3><ShieldCheck size={17} aria-hidden="true" /> Session</h3>
            <p className="muted small">
              Signed in as <strong>{user.email || user.name}</strong>. Your session lives in a secure HttpOnly cookie. Signing out ends your session on every device.
            </p>
            <Button variant="secondary" icon={LogOut} onClick={handleLogout} className="btn-block">Sign out</Button>
          </section>
        </aside>
      </div>
    </div>
  );
}
