import {
  useMemo, useRef, useState,
} from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import {
  AlertCircle, ArrowLeft, ArrowRight, Building2, Check, CheckCircle2, Clock3, Crosshair,
  Eye, EyeOff, Globe, HeartPulse, Hospital, ImagePlus, Lock, Mail, MapPin, Phone,
  ShieldCheck, Sparkles, Stethoscope, Trash2, UserRound, X,
} from 'lucide-react';
import { api } from '../api';
import { useAuth, useTheme, useToast } from '../context/AppProviders';
import { requestGeolocation } from '../hooks/useGeo';
import { ORG_TYPE_OPTIONS, formatBytes } from '../lib/format';
import {
  Button, Field, InlineError, Input, Select, Textarea, cx,
} from '../components/ui';

const OFFSET_OPTIONS = [
  { value: 330, label: 'India Standard Time (UTC+05:30)' },
  { value: 0, label: 'UTC (UTC+00:00)' },
  { value: 240, label: 'Gulf (UTC+04:00)' },
  { value: 420, label: 'UTC+07:00' },
  { value: 480, label: 'UTC+08:00' },
  { value: 540, label: 'Japan / Korea (UTC+09:00)' },
  { value: 600, label: 'UTC+10:00' },
  { value: 720, label: 'New Zealand (UTC+12:00)' },
  { value: -300, label: 'US Eastern (UTC-05:00)' },
  { value: -360, label: 'US Central (UTC-06:00)' },
  { value: -480, label: 'US Pacific (UTC-08:00)' },
  { value: -600, label: 'UTC-10:00' },
  { value: 60, label: 'UTC+01:00' },
  { value: 120, label: 'UTC+02:00' },
  { value: 180, label: 'UTC+03:00' },
];

// Mirrors the backend validator: a public https:// link or a bounded inline image. Remote
// links are only used by the browser to display a logo; the server never fetches them.
const LOGO_RE = /^(https:\/\/[^\s]{4,600}|data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\s]{20,400000})$/;

const passwordRules = [
  { key: 'length', label: '8+ characters', test: (value) => value.length >= 8 },
  { key: 'lower', label: 'Lowercase letter', test: (value) => /[a-z]/.test(value) },
  { key: 'upper', label: 'Uppercase letter', test: (value) => /[A-Z]/.test(value) },
  { key: 'number', label: 'A number', test: (value) => /\d/.test(value) },
];

const emptyForm = {
  name: '',
  type: 'clinic',
  description: '',
  phone: '',
  email: '',
  website: '',
  registrationNumber: '',
  emergencyPhone: '',
  timings: '',
  utcOffsetMinutes: 330,
  address: '',
  city: '',
  state: '',
  pincode: '',
  logoUrl: '',
  specializations: '',
  services: '',
  lat: null,
  lng: null,
  ownerName: '',
  ownerEmail: '',
  ownerPhone: '',
  ownerPassword: '',
  confirmPassword: '',
  privacyAccepted: false,
};

const listFrom = (value) => String(value || '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean)
  .slice(0, 30);

function Section({ step, title, subtitle, icon: Icon, children }) {
  return (
    <section className="register-section">
      <div className="register-section-head">
        <span className="register-step">{step}</span>
        <span className="register-section-icon"><Icon size={18} aria-hidden="true" /></span>
        <div>
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>
      </div>
      <div className="register-section-body">{children}</div>
    </section>
  );
}

export default function RegisterOrganization() {
  const {
    user, acceptSession,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const toast = useToast();
  const navigate = useNavigate();
  const fileRef = useRef(null);

  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [busy, setBusy] = useState(false);
  const [geoBusy, setGeoBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoNote, setLogoNote] = useState('');

  const specList = useMemo(() => listFrom(form.specializations), [form.specializations]);
  const serviceList = useMemo(() => listFrom(form.services), [form.services]);
  const logoValid = !form.logoUrl || LOGO_RE.test(form.logoUrl);

  if (user) return <Navigate to="/app" replace />;

  const set = (key) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    setForm((current) => ({ ...current, [key]: value }));
    if (error) setError('');
    if (fieldError) setFieldError('');
  };

  const locate = async () => {
    setGeoBusy(true);
    setFieldError('');
    try {
      const position = await requestGeolocation();
      setForm((current) => ({ ...current, lat: position.lat, lng: position.lng }));
    } catch (err) {
      setFieldError(err.message);
    } finally {
      setGeoBusy(false);
    }
  };

  const clearLocation = () => setForm((current) => ({ ...current, lat: null, lng: null }));

  const onLogoFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setLogoNote('');
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setLogoNote('Choose a PNG, JPEG or WebP image.');
      return;
    }
    if (file.size > 280 * 1024) {
      setLogoNote(`That image is ${formatBytes(file.size)} — choose one under 280 KB so it fits the logo limit.`);
      return;
    }
    setLogoBusy(true);
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      setLogoBusy(false);
      if (!LOGO_RE.test(result)) {
        setLogoNote('This image could not be embedded. Try a smaller PNG or JPEG.');
        return;
      }
      setForm((current) => ({ ...current, logoUrl: result }));
      setLogoNote('');
    };
    reader.onerror = () => {
      setLogoBusy(false);
      setLogoNote('Could not read that image. Please try again.');
    };
    reader.readAsDataURL(file);
  };

  const useLogoUrl = () => {
    const url = window.prompt('Paste a public https:// link to your logo');
    if (!url) return;
    const trimmed = url.trim();
    if (!/^https:\/\/[^\s]{4,600}$/.test(trimmed)) {
      setLogoNote('Enter a full https:// link. Plain http links are not accepted.');
      return;
    }
    setForm((current) => ({ ...current, logoUrl: trimmed }));
    setLogoNote('');
  };

  const validate = () => {
    if (form.name.trim().length < 2) return 'Enter your hospital or clinic name.';
    if (!/^\+?[\d\s-]{7,20}$/.test(form.phone.trim())) return 'Enter a valid organization phone number (7–20 digits).';
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return 'Enter a valid organization email or leave it blank.';
    if (form.address.trim().length < 2) return 'Enter the street address.';
    if (form.city.trim().length < 2) return 'Enter the city.';
    if (form.logoUrl && !LOGO_RE.test(form.logoUrl.trim())) return 'The logo must be a public https:// link or a PNG/JPEG/WebP image.';
    if (form.ownerName.trim().length < 2) return 'Enter the name of the person who will manage this organization.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.ownerEmail.trim())) return 'Enter a valid work email for the organization admin.';
    if (!passwordRules.every((rule) => rule.test(form.ownerPassword))) {
      return 'The admin password needs 8+ characters with an uppercase letter, a lowercase letter and a number.';
    }
    if (form.ownerPassword !== form.confirmPassword) return 'The two passwords do not match.';
    if (form.ownerPhone.trim() && !/^\+?[\d\s-]{7,20}$/.test(form.ownerPhone.trim())) return 'Enter a valid phone number or leave it blank.';
    if ((form.lat === null) !== (form.lng === null)) return 'Location coordinates are incomplete. Use the location button again.';
    if (!form.privacyAccepted) return 'Please read and accept the Privacy Notice to create the organization and its admin account.';
    return '';
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    const invalid = validate();
    if (invalid) {
      setError(invalid);
      return;
    }
    const body = {
      name: form.name.trim(),
      type: form.type,
      address: form.address.trim(),
      city: form.city.trim(),
      phone: form.phone.trim(),
      utcOffsetMinutes: Number(form.utcOffsetMinutes),
      ownerName: form.ownerName.trim(),
      ownerEmail: form.ownerEmail.trim(),
      ownerPassword: form.ownerPassword,
      privacyAccepted: true,
    };
    const optional = ['description', 'email', 'website', 'registrationNumber', 'emergencyPhone', 'timings', 'state', 'pincode', 'logoUrl', 'ownerPhone'];
    for (const key of optional) {
      const value = String(form[key] || '').trim();
      if (value) body[key] = value;
    }
    if (specList.length) body.specializations = specList;
    if (serviceList.length) body.services = serviceList;
    if (form.lat !== null && form.lng !== null) {
      body.lat = Number(form.lat);
      body.lng = Number(form.lng);
    }
    setBusy(true);
    try {
      const { data } = await api('/organizations/register', { method: 'POST', body });
      // The session cookie was set by the response; nothing is stored in page scripts.
      acceptSession(data.user);
      toast.success('Registration received', data.message || 'A platform administrator will review your organization shortly.');
      navigate('/org', { replace: true });
    } catch (err) {
      setError(err.message || 'Could not submit the registration. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="register-page">
      <aside className="register-side">
        <div className="auth-orb auth-orb-a" aria-hidden="true" />
        <div className="auth-orb auth-orb-b" aria-hidden="true" />
        <Link to="/login" className="brand register-brand">
          <span className="brand-mark brand-mark-lg"><HeartPulse size={22} strokeWidth={2.4} aria-hidden="true" /></span>
          <span className="brand-text">
            <strong>SmartClinic</strong>
            <small>Care, connected.</small>
          </span>
        </Link>

        <div className="register-side-copy">
          <span className="auth-eyebrow"><Sparkles size={14} aria-hidden="true" /> For hospitals &amp; clinics</span>
          <h1>Bring your <em>whole clinic</em> online.</h1>
          <p>
            Register your hospital, clinic, diagnostic centre or specialty centre on SmartClinic. Once a platform
            administrator approves your listing, patients nearby can discover you, compare doctors and book open slots.
          </p>
          <ul className="register-benefits">
            <li>
              <span><CheckCircle2 size={17} aria-hidden="true" /></span>
              <div><strong>Listed in nearby discovery</strong><small>Show up on the map with your address, timings and logo.</small></div>
            </li>
            <li>
              <span><Stethoscope size={17} aria-hidden="true" /></span>
              <div><strong>Your own doctors &amp; front desk</strong><small>Add doctors, invite reception staff and manage your own team.</small></div>
            </li>
            <li>
              <span><ShieldCheck size={17} aria-hidden="true" /></span>
              <div><strong>Billing, invoices &amp; payments</strong><small>Create GST-ready invoices, take cash or online payments and track dues.</small></div>
            </li>
            <li>
              <span><Building2 size={17} aria-hidden="true" /></span>
              <div><strong>Strictly isolated workspace</strong><small>Your patients, staff and records stay inside your organization.</small></div>
            </li>
          </ul>
        </div>

        <div className="register-steps-note">
          <strong>What happens after you submit?</strong>
          <ol>
            <li><span>1</span> Your organization is created in <em>pending approval</em> state and you are signed in as its admin.</li>
            <li><span>2</span> A platform administrator reviews the details — you will get a notification with the result.</li>
            <li><span>3</span> Once approved, your doctors, billing and dashboard tools unlock for your team.</li>
          </ol>
        </div>
      </aside>

      <main className="register-main">
        <div className="register-topbar">
          <Link to="/login" className="text-btn"><ArrowLeft size={15} aria-hidden="true" /> Back to sign in</Link>
          <button
            type="button"
            className="icon-btn bordered"
            onClick={toggleTheme}
            aria-label="Toggle colour theme"
            title="Toggle colour theme"
          >
            {theme === 'dark' ? 'Light' : 'Dark'}
          </button>
        </div>

        <div className="register-card">
          <header className="register-head">
            <span className="eyebrow"><Hospital size={13} aria-hidden="true" /> Organization registration</span>
            <h2>Register your hospital or clinic</h2>
            <p>Fields marked <span className="req">*</span> are required. You can update the rest after approval from your organization profile.</p>
          </header>

          <form className="register-form" onSubmit={submit} noValidate>
            {error && (
              <div className="register-error" role="alert">
                <AlertCircle size={17} aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <Section step="1" title="Organization details" subtitle="What patients will see when they discover you." icon={Building2}>
              <div className="form-grid form-grid-2">
                <Field label="Organization name *" htmlFor="reg-name">
                  <Input id="reg-name" value={form.name} onChange={set('name')} maxLength={120} placeholder="e.g. Sunrise Multispecialty Hospital" required />
                </Field>
                <Field label="Organization type" htmlFor="reg-type">
                  <Select id="reg-type" value={form.type} onChange={set('type')}>
                    {ORG_TYPE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Phone *" htmlFor="reg-phone" hint="Reception or main line, 7–20 digits.">
                  <Input id="reg-phone" type="tel" value={form.phone} onChange={set('phone')} placeholder="+91 22 4000 1234" required />
                </Field>
                <Field label="Public email" optional htmlFor="reg-email">
                  <Input id="reg-email" type="email" value={form.email} onChange={set('email')} placeholder="frontdesk@yourclinic.in" />
                </Field>
                <Field label="Description" optional htmlFor="reg-description" className="span-2">
                  <Textarea id="reg-description" rows={3} maxLength={2000} value={form.description} onChange={set('description')} placeholder="A short introduction: services, facilities, what makes your care team special…" />
                </Field>
                <Field label="Website" optional htmlFor="reg-website">
                  <Input id="reg-website" value={form.website} onChange={set('website')} maxLength={200} placeholder="https://www.yourclinic.in" />
                </Field>
                <Field label="Registration number" optional htmlFor="reg-regno">
                  <Input id="reg-regno" value={form.registrationNumber} onChange={set('registrationNumber')} maxLength={80} placeholder="Hospital / clinical establishment licence no." />
                </Field>
                <Field label="Timings" optional htmlFor="reg-timings">
                  <Input id="reg-timings" value={form.timings} onChange={set('timings')} maxLength={160} placeholder="Mon–Sat · 8:00 AM – 9:00 PM" />
                </Field>
                <Field label="Emergency phone" optional htmlFor="reg-emergency">
                  <Input id="reg-emergency" type="tel" value={form.emergencyPhone} onChange={set('emergencyPhone')} maxLength={30} placeholder="24×7 emergency helpline" />
                </Field>
              </div>
            </Section>

            <Section step="2" title="Location & time zone" subtitle="Used for nearby search, sorting by distance and appointment reminders." icon={MapPin}>
              <div className="form-grid form-grid-2">
                <Field label="Street address *" htmlFor="reg-address" className="span-2">
                  <Input id="reg-address" value={form.address} onChange={set('address')} maxLength={250} placeholder="Building, street, area" required />
                </Field>
                <Field label="City *" htmlFor="reg-city">
                  <Input id="reg-city" value={form.city} onChange={set('city')} maxLength={80} placeholder="e.g. Mumbai" required />
                </Field>
                <Field label="State" optional htmlFor="reg-state">
                  <Input id="reg-state" value={form.state} onChange={set('state')} maxLength={80} placeholder="e.g. Maharashtra" />
                </Field>
                <Field label="PIN code" optional htmlFor="reg-pincode">
                  <Input id="reg-pincode" value={form.pincode} onChange={set('pincode')} maxLength={12} placeholder="e.g. 400001" />
                </Field>
                <Field label="Time zone" htmlFor="reg-offset" hint="Reminders and daily reports use this time zone.">
                  <Select id="reg-offset" value={form.utcOffsetMinutes} onChange={set('utcOffsetMinutes')}>
                    {OFFSET_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </Select>
                </Field>
              </div>

              <div className={cx('register-geo', form.lat !== null && 'is-set')}>
                <span className="register-geo-icon"><Crosshair size={18} aria-hidden="true" /></span>
                <div className="register-geo-copy">
                  <strong>{form.lat !== null ? 'Map coordinates captured' : 'Map coordinates (optional)'}</strong>
                  <span className="muted small">
                    {form.lat !== null
                      ? `Lat ${Number(form.lat).toFixed(5)}, Lng ${Number(form.lng).toFixed(5)} — patients will see you on the nearby map.`
                      : 'Share your device location while at the facility to pin it on the map. Without coordinates you still appear in city and name searches.'}
                  </span>
                </div>
                <div className="register-geo-actions">
                  {form.lat !== null ? (
                    <>
                      <Button variant="secondary" size="sm" icon={Crosshair} loading={geoBusy} onClick={locate}>Update</Button>
                      <Button variant="ghost" size="sm" icon={Trash2} onClick={clearLocation}>Remove</Button>
                    </>
                  ) : (
                    <Button variant="secondary" size="sm" icon={Crosshair} loading={geoBusy} onClick={locate}>Use my current location</Button>
                  )}
                </div>
              </div>
            </Section>

            <Section step="3" title="Logo, specialities & services" subtitle="Help patients recognise and filter your organization." icon={Stethoscope}>
              <div className="register-logo-row">
                <span className={cx('org-logo org-logo-lg', !form.logoUrl && 'is-fallback')}>
                  {form.logoUrl && logoValid
                    ? <img src={form.logoUrl} alt="Organization logo preview" />
                    : <Hospital size={28} aria-hidden="true" />}
                </span>
                <div className="register-logo-copy">
                  <strong>Organization logo</strong>
                  <span className="muted small">PNG, JPEG or WebP up to ~280 KB, or a public https link. Shown on prescriptions, invoices and listings.</span>
                  <div className="register-logo-actions">
                    <input
                      ref={fileRef}
                      id="reg-logo-file"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      onChange={onLogoFile}
                    />
                    <Button variant="secondary" size="sm" icon={ImagePlus} loading={logoBusy} onClick={() => fileRef.current?.click()}>
                      Upload image
                    </Button>
                    <Button variant="ghost" size="sm" icon={Globe} onClick={useLogoUrl}>Use a link</Button>
                    {form.logoUrl && (
                      <Button variant="ghost" size="sm" icon={X} onClick={() => { setForm((current) => ({ ...current, logoUrl: '' })); setLogoNote(''); }}>
                        Remove
                      </Button>
                    )}
                  </div>
                  {logoNote && <span className="inline-note is-warn">{logoNote}</span>}
                  {form.logoUrl && !logoValid && <span className="inline-note is-error">Logo must be an https link or a PNG/JPEG/WebP image.</span>}
                </div>
              </div>

              <div className="form-grid form-grid-2">
                <Field label="Specializations" optional htmlFor="reg-specs" hint="Comma separated. These power the specialization filter.">
                  <Input id="reg-specs" value={form.specializations} onChange={set('specializations')} placeholder="Cardiology, Orthopaedics, Paediatrics" />
                </Field>
                <Field label="Services" optional htmlFor="reg-services" hint="Comma separated. e.g. Pharmacy, Lab, Ambulance.">
                  <Input id="reg-services" value={form.services} onChange={set('services')} placeholder="Pharmacy, Diagnostics, Day care surgery" />
                </Field>
              </div>
              {(specList.length > 0 || serviceList.length > 0) && (
                <div className="register-tags">
                  {specList.map((item) => <span className="badge badge-teal" key={`spec-${item}`}>{item}</span>)}
                  {serviceList.map((item) => <span className="badge badge-sky" key={`svc-${item}`}>{item}</span>)}
                </div>
              )}
            </Section>

            <Section step="4" title="Organization admin account" subtitle="You will use these details to sign in and manage your organization." icon={UserRound}>
              <div className="form-grid form-grid-2">
                <Field label="Your full name *" htmlFor="reg-owner-name">
                  <Input id="reg-owner-name" value={form.ownerName} onChange={set('ownerName')} maxLength={80} autoComplete="name" placeholder="e.g. Dr. Ayesha Khan" required />
                </Field>
                <Field label="Work email *" htmlFor="reg-owner-email" hint="This becomes your sign-in email.">
                  <Input id="reg-owner-email" type="email" value={form.ownerEmail} onChange={set('ownerEmail')} maxLength={120} autoComplete="email" placeholder="you@yourclinic.in" required />
                </Field>
                <Field label="Phone" optional htmlFor="reg-owner-phone">
                  <Input id="reg-owner-phone" type="tel" value={form.ownerPhone} onChange={set('ownerPhone')} autoComplete="tel" placeholder="+91 98000 00000" />
                </Field>
                <div className="field" />
                <Field label="Password *" htmlFor="reg-owner-password">
                  <div className="input-icon input-icon-action">
                    <Lock size={16} aria-hidden="true" />
                    <Input
                      id="reg-owner-password"
                      type={showPassword ? 'text' : 'password'}
                      value={form.ownerPassword}
                      onChange={set('ownerPassword')}
                      autoComplete="new-password"
                      placeholder="Create a strong password"
                      required
                    />
                    <button
                      type="button"
                      className="input-action"
                      onClick={() => setShowPassword((value) => !value)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </Field>
                <Field label="Confirm password *" htmlFor="reg-owner-confirm">
                  <div className="input-icon">
                    <Lock size={16} aria-hidden="true" />
                    <Input
                      id="reg-owner-confirm"
                      type={showPassword ? 'text' : 'password'}
                      value={form.confirmPassword}
                      onChange={set('confirmPassword')}
                      autoComplete="new-password"
                      placeholder="Re-enter your password"
                      required
                    />
                  </div>
                </Field>
              </div>
              <ul className="password-rules" aria-label="Password requirements">
                {passwordRules.map((rule) => {
                  const passed = rule.test(form.ownerPassword);
                  return (
                    <li key={rule.key} className={cx(passed && 'is-pass')}>
                      {passed ? <Check size={13} aria-hidden="true" /> : <X size={13} aria-hidden="true" />}
                      {rule.label}
                    </li>
                  );
                })}
              </ul>
            </Section>

            {fieldError && <p className="inline-note is-warn" role="status"><MapPin size={14} aria-hidden="true" /> {fieldError}</p>}

            <label className="checkbox auth-consent">
              <input
                type="checkbox"
                checked={form.privacyAccepted}
                onChange={set('privacyAccepted')}
                required
              />
              <span>
                I have read and accept the{' '}
                <Link to="/privacy" target="_blank" rel="noopener noreferrer" className="text-link">Privacy Notice</Link>
                {' '}on behalf of the organization, and I confirm I am authorised to create this account.
              </span>
            </label>

            <div className="register-submit-row">
              <p className="register-submit-note">
                <ShieldCheck size={14} aria-hidden="true" /> Use SmartClinic only for lawful care delivery and keep patient data accurate.
              </p>
              <Button type="submit" size="lg" iconRight={ArrowRight} loading={busy}>
                Submit registration
              </Button>
            </div>
          </form>

          <footer className="register-foot">
            <span className="muted small">Already registered? <Link to="/login" className="text-link">Sign in</Link></span>
            <span className="muted small"><Mail size={13} aria-hidden="true" /> A platform admin reviews every new organization before it goes live.</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
