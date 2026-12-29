import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle, ArrowRight, Building2, CalendarCheck2, Check, ConciergeBell, Eye, EyeOff, FileHeart,
  HeartPulse, ListOrdered, Loader2, Lock, Mail, Phone, ShieldCheck, Sparkles, Stethoscope,
  UserRound, X,
} from 'lucide-react';
import { useAuth, useTheme, useToast } from '../context/AppProviders';
import { Button, Input, Segmented, cx } from '../components/ui';
import { formatDate, todayStr } from '../lib/format';

// Demo shortcuts exist only in development builds. Vite replaces import.meta.env.DEV with
// false for production builds, so neither the accounts nor the password reach a release bundle.
const DEV = import.meta.env.DEV;
// The password itself lives only in the developer's local `.env.development`, never in source.
const DEMO_PASSWORD = DEV ? (import.meta.env.VITE_DEMO_PASSWORD || '') : '';

const DEMOS = DEV ? [
  { role: 'Patient', email: 'asha@smartclinic.test', icon: HeartPulse, desc: 'Book visits & track queue', tone: 'teal' },
  { role: 'Doctor', email: 'kabir@smartclinic.test', icon: Stethoscope, desc: 'Consult & run the queue', tone: 'violet' },
  { role: 'Reception', email: 'reception@smartclinic.test', icon: ConciergeBell, desc: 'Front desk & walk-ins', tone: 'amber' },
  { role: 'Org admin', email: 'ayesha@smartclinic.test', icon: Building2, desc: 'Run a hospital or clinic', tone: 'sky' },
  { role: 'Admin', email: 'admin@smartclinic.test', icon: ShieldCheck, desc: 'Platform, approvals & clinics', tone: 'blue' },
] : [];

const passwordRules = [
  { key: 'length', label: '8+ characters', test: (value) => value.length >= 8 },
  { key: 'lower', label: 'Lowercase letter', test: (value) => /[a-z]/.test(value) },
  { key: 'upper', label: 'Uppercase letter', test: (value) => /[A-Z]/.test(value) },
  { key: 'number', label: 'A number', test: (value) => /\d/.test(value) },
];

const emptyForm = {
  name: '', email: '', phone: '', password: '', confirm: '', privacyAccepted: false,
};

export default function Login() {
  const {
    user, login, register,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [mode, setMode] = useState('signin');
  const [form, setForm] = useState(emptyForm);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [showDemo, setShowDemo] = useState(false);

  useEffect(() => {
    if (user) navigate('/app', { replace: true });
  }, [user, navigate]);

  if (user) return <Navigate to="/app" replace />;

  const update = (key) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    setForm((current) => ({ ...current, [key]: value }));
    if (error) setError('');
  };

  const switchMode = (next) => {
    setMode(next);
    setError('');
    setShowPassword(false);
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (mode === 'signup') {
      if (form.name.trim().length < 2) { setError('Please enter your full name.'); return; }
      if (!passwordRules.every((rule) => rule.test(form.password))) {
        setError('Password needs 8+ characters with an uppercase letter, a lowercase letter and a number.');
        return;
      }
      if (form.password !== form.confirm) { setError('Passwords do not match.'); return; }
      if (!form.privacyAccepted) { setError('Please read and accept the Privacy Notice to create an account.'); return; }
    }
    setBusy('form');
    try {
      if (mode === 'signin') {
        const result = await login({ email: form.email.trim(), password: form.password });
        if (result?.emailVerificationRequired) {
          toast.info('Verify your email', 'We sent a verification link to your email address. You can keep using SmartClinic meanwhile.');
        }
      } else {
        const result = await register({
          name: form.name.trim(),
          email: form.email.trim(),
          password: form.password,
          phone: form.phone.trim() || undefined,
          privacyAccepted: form.privacyAccepted,
        });
        if (result?.emailVerificationRequired) {
          toast.info('Check your inbox', 'We sent a verification link so you can confirm your email address.');
        }
      }
      navigate(location.state?.from?.pathname || '/app', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  const quickLogin = async (email) => {
    if (!DEV || !DEMO_PASSWORD) return;
    setError('');
    setBusy(email);
    setForm((current) => ({ ...current, email, password: DEMO_PASSWORD }));
    try {
      await login({ email, password: DEMO_PASSWORD });
      navigate('/app', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="auth-layout">
      <section className="auth-visual" aria-label="About SmartClinic">
        <div className="auth-orb auth-orb-a" aria-hidden="true" />
        <div className="auth-orb auth-orb-b" aria-hidden="true" />
        <div className="auth-brand">
          <span className="brand-mark brand-mark-lg"><HeartPulse size={22} strokeWidth={2.4} aria-hidden="true" /></span>
          <span className="brand-text">
            <strong>SmartClinic</strong>
            <small>Care, connected.</small>
          </span>
        </div>

        <div className="auth-hero">
          <span className="auth-eyebrow"><Sparkles size={14} aria-hidden="true" /> Clinic management, reimagined</span>
          <h1>Calm care,<br /><em>beautifully</em> connected.</h1>
          <p>
            Appointments, a live queue and secure health records in one place — for patients,
            doctors, front desk teams and administrators.
          </p>
          <ul className="auth-features">
            <li><span><CalendarCheck2 size={17} /></span><div><strong>Effortless scheduling</strong><small>Real-time slots with zero double bookings</small></div></li>
            <li><span><ListOrdered size={17} /></span><div><strong>Live queue updates</strong><small>Patients see their position update instantly</small></div></li>
            <li><span><FileHeart size={17} /></span><div><strong>Private health records</strong><small>Consultations and prescriptions, always in sync</small></div></li>
          </ul>
        </div>

        <div className="auth-preview" aria-hidden="true">
          <div className="preview-card preview-queue">
            <div className="preview-head">
              <span className="live-dot" />
              <strong>Live queue</strong>
              <span className="preview-soft">Dr. Kabir Rao</span>
            </div>
            <div className="preview-row">
              <span className="preview-token">02</span>
              <div><strong>Rahul Sample</strong><small>You&apos;re next in line · about 10–20 min</small></div>
            </div>
            <div className="preview-row preview-row-muted">
              <span className="preview-token">03</span>
              <div><strong>Meera Sample</strong><small>2 people ahead · about 20–35 min</small></div>
            </div>
          </div>
          <div className="preview-card preview-visit">
            <span className="preview-check"><Check size={14} /></span>
            <div>
              <strong>Appointment confirmed</strong>
              <small>{formatDate(todayStr())} · 10:00 AM · General Medicine</small>
            </div>
          </div>
        </div>

        <p className="auth-disclaimer">College demo project · Fictional data only</p>
      </section>

      <section className="auth-panel">
        <button
          type="button"
          className="icon-btn bordered auth-theme"
          onClick={toggleTheme}
          aria-label="Toggle colour theme"
          title="Toggle colour theme"
        >
          {theme === 'dark' ? '☀' : '☾'}
        </button>

        <div className="auth-card">
          <div className="auth-card-head">
            <span className="mobile-brand">
              <span className="brand-mark"><HeartPulse size={18} aria-hidden="true" /></span>
              <strong>SmartClinic</strong>
            </span>
            <h2>{mode === 'signin' ? 'Welcome back' : 'Create your account'}</h2>
            <p>{mode === 'signin' ? 'Sign in to continue to your clinic workspace.' : 'Register as a patient in a few seconds.'}</p>
          </div>

          <Segmented
            className="auth-switch"
            ariaLabel="Authentication mode"
            value={mode}
            onChange={switchMode}
            options={[
              { value: 'signin', label: 'Sign in' },
              { value: 'signup', label: 'Create account' },
            ]}
          />

          <form className="auth-form" onSubmit={submit} noValidate>
            {mode === 'signup' && (
              <label className="field">
                <span className="field-label">Full name</span>
                <div className="input-icon">
                  <UserRound size={16} aria-hidden="true" />
                  <Input
                    name="name"
                    autoComplete="name"
                    placeholder="e.g. Asha Sharma"
                    value={form.name}
                    onChange={update('name')}
                    required
                  />
                </div>
              </label>
            )}

            <label className="field">
              <span className="field-label">Email address</span>
              <div className="input-icon">
                <Mail size={16} aria-hidden="true" />
                <Input
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={form.email}
                  onChange={update('email')}
                  required
                />
              </div>
            </label>

            {mode === 'signup' && (
              <label className="field">
                <span className="field-label">Phone <small>optional</small></span>
                <div className="input-icon">
                  <Phone size={16} aria-hidden="true" />
                  <Input
                    name="phone"
                    type="tel"
                    autoComplete="tel"
                    placeholder="+91 90000 00000"
                    value={form.phone}
                    onChange={update('phone')}
                  />
                </div>
              </label>
            )}

            <label className="field">
              <span className="field-label">Password</span>
              <div className="input-icon input-icon-action">
                <Lock size={16} aria-hidden="true" />
                <Input
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  placeholder={mode === 'signin' ? 'Enter your password' : 'Create a strong password'}
                  value={form.password}
                  onChange={update('password')}
                  required
                />
                <button
                  type="button"
                  className="input-action"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </label>

            {mode === 'signup' && (
              <>
                <label className="field">
                  <span className="field-label">Confirm password</span>
                  <div className="input-icon">
                    <Lock size={16} aria-hidden="true" />
                    <Input
                      name="confirm"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Re-enter your password"
                      value={form.confirm}
                      onChange={update('confirm')}
                      required
                    />
                  </div>
                </label>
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
                <label className="checkbox auth-consent">
                  <input type="checkbox" checked={form.privacyAccepted} onChange={update('privacyAccepted')} required />
                  <span>
                    I have read and accept the{' '}
                    <Link to="/privacy" target="_blank" rel="noopener noreferrer" className="text-link">Privacy Notice</Link>
                    {' '}for account, appointment and clinical-record processing.
                  </span>
                </label>
              </>
            )}

            {mode === 'signin' && (
              <div className="auth-row">
                <span className="auth-hint"><ShieldCheck size={13} aria-hidden="true" /> Secure HttpOnly cookie session</span>
                <Link to="/forgot-password" className="text-link">Forgot password?</Link>
              </div>
            )}

            {error && (
              <div className="auth-error" role="alert">
                <AlertCircle size={17} aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <Button type="submit" size="lg" className="auth-submit" loading={busy === 'form'} iconRight={ArrowRight}>
              {mode === 'signin' ? 'Sign in to SmartClinic' : 'Create my account'}
            </Button>
          </form>

          {DEV && (
            <>
              <div className="auth-divider"><span>or try a demo role (development only)</span></div>

              <div className="demo-grid">
                {DEMOS.map((demo) => {
                  const Icon = demo.icon;
                  return (
                    <button
                      key={demo.role}
                      type="button"
                      className={cx('demo-btn', `demo-${demo.tone}`)}
                      onClick={() => quickLogin(demo.email)}
                      disabled={Boolean(busy)}
                    >
                      <span className="demo-icon">
                        {busy === demo.email ? <Loader2 size={18} className="spin" aria-hidden="true" /> : <Icon size={18} aria-hidden="true" />}
                      </span>
                      <span className="demo-copy">
                        <strong>{demo.role}</strong>
                        <small>{demo.desc}</small>
                      </span>
                      <ArrowRight size={15} className="demo-arrow" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <div className="auth-register-cta">
            <div>
              <span className="auth-register-cta-icon"><Building2 size={18} aria-hidden="true" /></span>
              <span>
                <strong>Run a hospital or clinic?</strong>
                <small>Register your organization, get verified by our team and manage your own workspace.</small>
              </span>
            </div>
            <Link to="/register-organization" className="btn btn-secondary btn-sm auth-register-link">
              Register organization
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>

          {DEV && (
            <div className="auth-demo-note">
              <button type="button" className="text-btn" onClick={() => setShowDemo((value) => !value)}>
                {showDemo ? 'Hide demo details' : 'Show demo details'}
              </button>
              {showDemo && (
                <>
                  <p>
                    Demo accounts use the password from <code>VITE_DEMO_PASSWORD</code> (see <code>.env.development</code>)
                    after running <code>npm run seed</code> in the backend. Use fictional data only.
                  </p>
                  <p className="demo-note-extra">
                    Approval states to explore: <code>kunal@smartclinic.test</code> is a pending organization admin and
                    {' '}<code>suresh@smartclinic.test</code> is a rejected one — sign in as <code>admin@smartclinic.test</code> to approve or review them.
                  </p>
                </>
              )}
            </div>
          )}

          <p className="auth-legal-links">
            <Link to="/privacy" className="text-link">Privacy Notice</Link>
            <span aria-hidden="true">·</span>
            <Link to="/register-organization" className="text-link">For clinics &amp; hospitals</Link>
          </p>
        </div>
      </section>
    </div>
  );
}
