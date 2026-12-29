import {
  useEffect, useMemo, useRef, useState,
} from 'react';
import {
  BadgeCheck, Building2, Clock3, Crosshair, Globe, Hospital, ImagePlus, Link2, Mail,
  MapPin, Phone, RotateCcw, Save, ShieldCheck, Sparkles, Trash2, X,
} from 'lucide-react';
import { api } from '../api';
import { useRealtime, useToast } from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import { requestGeolocation } from '../hooks/useGeo';
import {
  ORG_TYPE_LABEL, ORG_TYPE_OPTIONS, formatBytes, formatDate,
} from '../lib/format';
import {
  Button, ErrorState, Field, InlineError, Input, Select, Skeleton, StatusBadge, Textarea, cx,
} from '../components/ui';

// Mirrors the backend validator: a public https:// link or a bounded inline image. Remote
// links are only displayed by the browser; the server never fetches them.
const LOGO_RE = /^(https:\/\/[^\s]{4,600}|data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\s]{20,400000})$/;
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

const listFrom = (value) => String(value || '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean)
  .slice(0, 30);

function formFrom(profile) {
  const coords = profile.location?.coordinates || [];
  return {
    name: profile.name || '',
    type: profile.type || 'clinic',
    description: profile.description || '',
    address: profile.address || '',
    city: profile.city || '',
    state: profile.state || '',
    pincode: profile.pincode || '',
    phone: profile.phone || '',
    email: profile.email || '',
    website: profile.website || '',
    registrationNumber: profile.registrationNumber || '',
    emergencyPhone: profile.emergencyPhone || '',
    timings: profile.timings || '',
    utcOffsetMinutes: profile.utcOffsetMinutes ?? 330,
    logoUrl: profile.logoUrl || '',
    specializations: (profile.specializations || []).join(', '),
    services: (profile.services || []).join(', '),
    lat: coords.length === 2 ? String(coords[1]) : '',
    lng: coords.length === 2 ? String(coords[0]) : '',
  };
}

export default function OrgProfile() {
  const { tick } = useRealtime();
  const toast = useToast();
  const profileRes = useResource('/org/profile', { tick });
  const profile = profileRes.data;
  const approved = profile?.approvalStatus === 'approved';

  const [form, setForm] = useState(null);
  const [baseline, setBaseline] = useState(null);
  const [error, setError] = useState('');
  const [logoNote, setLogoNote] = useState('');
  const [logoBusy, setLogoBusy] = useState(false);
  const [geoBusy, setGeoBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef(null);
  const syncKeyRef = useRef('');

  useEffect(() => {
    if (!profile) return;
    const key = `${profile._id || profile.id}:${profile.updatedAt || profile.createdAt || ''}`;
    if (syncKeyRef.current === key) return;
    syncKeyRef.current = key;
    const next = formFrom(profile);
    setForm(next);
    setBaseline(next);
  }, [profile]);

  const specList = useMemo(() => listFrom(form?.specializations), [form?.specializations]);
  const serviceList = useMemo(() => listFrom(form?.services), [form?.services]);

  const dirty = Boolean(form && baseline && JSON.stringify(form) !== JSON.stringify(baseline));

  if (profileRes.error && !profile) {
    return <div className="card card-pad"><ErrorState message={profileRes.error} onRetry={profileRes.reload} /></div>;
  }

  if (!profile || !form) {
    return (
      <div className="stack-lg">
        <div className="card card-pad"><Skeleton style={{ height: 120, borderRadius: 18 }} /></div>
        <div className="card card-pad"><Skeleton style={{ height: 360, borderRadius: 18 }} /></div>
      </div>
    );
  }

  const set = (key) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    setForm((current) => ({ ...current, [key]: value }));
    if (error) setError('');
  };

  const locate = async () => {
    setGeoBusy(true);
    setError('');
    try {
      const position = await requestGeolocation();
      setForm((current) => ({ ...current, lat: String(position.lat), lng: String(position.lng) }));
    } catch (err) {
      setError(err.message);
    } finally {
      setGeoBusy(false);
    }
  };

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
      setLogoBusy(false);
      const result = String(reader.result || '');
      if (!LOGO_RE.test(result)) {
        setLogoNote('This image could not be embedded. Try a smaller PNG or JPEG.');
        return;
      }
      setForm((current) => ({ ...current, logoUrl: result }));
    };
    reader.onerror = () => { setLogoBusy(false); setLogoNote('Could not read that image. Please try again.'); };
    reader.readAsDataURL(file);
  };

  const useLogoLink = () => {
    const url = window.prompt('Paste a public https:// link to your logo', /^https:/.test(form.logoUrl) ? form.logoUrl : '');
    if (url === null) return;
    const trimmed = url.trim();
    if (trimmed && !/^https:\/\/[^\s]{4,600}$/.test(trimmed)) {
      setLogoNote('Enter a full link starting with https://. Plain http links are not accepted.');
      return;
    }
    setForm((current) => ({ ...current, logoUrl: trimmed }));
    setLogoNote('');
  };

  const reset = () => {
    if (!baseline) return;
    setForm(baseline);
    setError('');
    setLogoNote('');
  };

  const validate = () => {
    if (form.name.trim().length < 2) return 'Enter the organization name.';
    if (!/^\+?[\d\s-]{7,20}$/.test(form.phone.trim())) return 'Enter a valid phone number (7–20 digits).';
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return 'Enter a valid email address or leave it blank.';
    if (form.address.trim().length < 2) return 'Enter the street address.';
    if (form.city.trim().length < 2) return 'Enter the city.';
    if (form.logoUrl.trim() && !LOGO_RE.test(form.logoUrl.trim())) return 'The logo must be a public https:// link or a PNG/JPEG/WebP image.';
    if ((form.lat.trim() === '') !== (form.lng.trim() === '')) return 'Both latitude and longitude are needed for the map pin.';
    if (form.lat.trim() !== '') {
      const lat = Number(form.lat);
      const lng = Number(form.lng);
      if (!Number.isFinite(lat) || lat < -90 || lat > 90) return 'Latitude must be between -90 and 90.';
      if (!Number.isFinite(lng) || lng < -180 || lng > 180) return 'Longitude must be between -180 and 180.';
    }
    return '';
  };

  const save = async (event) => {
    event.preventDefault();
    setError('');
    const invalid = validate();
    if (invalid) { setError(invalid); return; }
    const payload = {
      name: form.name.trim(),
      type: form.type,
      address: form.address.trim(),
      city: form.city.trim(),
      phone: form.phone.trim(),
      utcOffsetMinutes: Number(form.utcOffsetMinutes),
      specializations: specList,
      services: serviceList,
    };
    const optional = ['description', 'state', 'pincode', 'email', 'website', 'registrationNumber', 'timings', 'emergencyPhone', 'logoUrl'];
    for (const key of optional) {
      const value = String(form[key] || '').trim();
      if (value) payload[key] = value;
    }
    if (form.lat.trim() !== '' && form.lng.trim() !== '') {
      payload.lat = Number(form.lat);
      payload.lng = Number(form.lng);
    }
    setSaving(true);
    try {
      const { data } = await api('/org/profile', { method: 'PATCH', body: payload });
      const next = formFrom(data);
      setForm(next);
      setBaseline(next);
      toast.success('Organization profile updated', 'Your changes are live for patients and staff.');
      profileRes.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const readOnly = !approved;
  const coordsSet = form.lat.trim() !== '' && form.lng.trim() !== '';

  return (
    <div className="org-profile-page stack-lg">
      <section className="card profile-banner org-profile-banner">
        <div className="profile-banner-main">
          {form.logoUrl && LOGO_RE.test(form.logoUrl) ? (
            <img className="org-logo org-logo-xl" src={form.logoUrl} alt={`${form.name} logo`} />
          ) : (
            <span className="org-logo org-logo-xl is-fallback" aria-hidden="true">
              {form.type === 'hospital' ? <Hospital size={36} /> : <Building2 size={36} />}
            </span>
          )}
          <div className="profile-banner-copy">
            <span className="eyebrow"><Building2 size={13} aria-hidden="true" /> Organization profile</span>
            <h2>{profile.name}</h2>
            <div className="profile-banner-tags">
              <StatusBadge status={profile.approvalStatus} kind="org" />
              <span className="badge badge-slate">{ORG_TYPE_LABEL[profile.type] || profile.type}</span>
              <span className="badge badge-slate"><MapPin size={12} aria-hidden="true" /> {profile.city}</span>
              {profile.slug && <span className="badge badge-slate">/{profile.slug}</span>}
            </div>
            <p className="muted small org-profile-meta">
              Registered {formatDate(profile.createdAt, { weekday: false, year: true })}
              {profile.updatedAt ? ` · Last updated ${formatDate(profile.updatedAt, { weekday: false, year: true })}` : ''}
            </p>
          </div>
        </div>
        <div className="profile-banner-side">
          <div className="org-profile-status-note">
            <ShieldCheck size={16} aria-hidden="true" />
            <span>
              {approved
                ? 'Your listing is approved and visible in nearby discovery. Profile changes go live immediately.'
                : profile.approvalStatus === 'rejected'
                  ? 'Your registration was not approved. Profile editing is locked until a platform admin approves it.'
                  : 'Your registration is awaiting review. You can explore this page, but editing unlocks after approval.'}
            </span>
          </div>
        </div>
      </section>

      {readOnly && (
        <p className="inline-note is-warn" role="status">
          <ShieldCheck size={15} aria-hidden="true" />
          {profile.approvalStatus === 'rejected'
            ? `This registration was rejected${profile.rejectionReason ? `: ${profile.rejectionReason}` : '.'} Contact the platform team or wait for a re-review.`
            : 'You will receive a notification as soon as a platform administrator reviews your organization.'}
        </p>
      )}

      <form className="stack-lg org-profile-form" onSubmit={save} noValidate>
        <section className="card card-pad">
          <div className="card-head">
            <div className="card-head-title">
              <span className="card-head-icon"><Building2 size={17} aria-hidden="true" /></span>
              <div>
                <h3>Basic details</h3>
                <p className="card-sub">Shown on your public listing, prescriptions and invoices.</p>
              </div>
            </div>
          </div>
          <div className="form-grid form-grid-2">
            <Field label="Organization name" htmlFor="op-name">
              <Input id="op-name" value={form.name} onChange={set('name')} maxLength={120} disabled={readOnly} />
            </Field>
            <Field label="Organization type" htmlFor="op-type">
              <Select id="op-type" value={form.type} onChange={set('type')} disabled={readOnly}>
                {ORG_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Description" optional htmlFor="op-description" className="span-2">
              <Textarea id="op-description" rows={3} maxLength={2000} value={form.description} onChange={set('description')} disabled={readOnly} />
            </Field>
            <Field label="Phone" htmlFor="op-phone">
              <Input id="op-phone" value={form.phone} onChange={set('phone')} maxLength={20} disabled={readOnly} />
            </Field>
            <Field label="Public email" optional htmlFor="op-email">
              <Input id="op-email" type="email" value={form.email} onChange={set('email')} maxLength={120} disabled={readOnly} />
            </Field>
            <Field label="Website" optional htmlFor="op-website">
              <Input id="op-website" value={form.website} onChange={set('website')} maxLength={200} placeholder="https://…" disabled={readOnly} />
            </Field>
            <Field label="Registration number" optional htmlFor="op-reg">
              <Input id="op-reg" value={form.registrationNumber} onChange={set('registrationNumber')} maxLength={80} disabled={readOnly} />
            </Field>
            <Field label="Timings" optional htmlFor="op-timings">
              <Input id="op-timings" value={form.timings} onChange={set('timings')} maxLength={160} placeholder="Mon–Sat · 8:00 AM – 9:00 PM" disabled={readOnly} />
            </Field>
            <Field label="Emergency phone" optional htmlFor="op-emergency">
              <Input id="op-emergency" value={form.emergencyPhone} onChange={set('emergencyPhone')} maxLength={30} disabled={readOnly} />
            </Field>
          </div>
        </section>

        <section className="card card-pad">
          <div className="card-head">
            <div className="card-head-title">
              <span className="card-head-icon"><MapPin size={17} aria-hidden="true" /></span>
              <div>
                <h3>Address &amp; location</h3>
                <p className="card-sub">Patients use this to find you by city and on the nearby map.</p>
              </div>
            </div>
          </div>
          <div className="form-grid form-grid-2">
            <Field label="Street address" htmlFor="op-address" className="span-2">
              <Input id="op-address" value={form.address} onChange={set('address')} maxLength={250} disabled={readOnly} />
            </Field>
            <Field label="City" htmlFor="op-city">
              <Input id="op-city" value={form.city} onChange={set('city')} maxLength={80} disabled={readOnly} />
            </Field>
            <Field label="State" optional htmlFor="op-state">
              <Input id="op-state" value={form.state} onChange={set('state')} maxLength={80} disabled={readOnly} />
            </Field>
            <Field label="PIN code" optional htmlFor="op-pincode">
              <Input id="op-pincode" value={form.pincode} onChange={set('pincode')} maxLength={12} disabled={readOnly} />
            </Field>
            <Field label="Time zone" htmlFor="op-offset" hint="Used for daily reports and appointment reminders.">
              <Select id="op-offset" value={form.utcOffsetMinutes} onChange={set('utcOffsetMinutes')} disabled={readOnly}>
                {!OFFSET_OPTIONS.some((option) => option.value === Number(form.utcOffsetMinutes)) && (
                  <option value={form.utcOffsetMinutes}>UTC{Number(form.utcOffsetMinutes) >= 0 ? '+' : '−'}{Math.abs(Number(form.utcOffsetMinutes))} minutes</option>
                )}
                {OFFSET_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </Select>
            </Field>
          </div>

          <div className={cx('register-geo org-geo', coordsSet && 'is-set')}>
            <span className="register-geo-icon"><Crosshair size={18} aria-hidden="true" /></span>
            <div className="register-geo-copy">
              <strong>{coordsSet ? 'Map pin set' : 'No map pin yet'}</strong>
              <span className="muted small">
                {coordsSet
                  ? `Lat ${Number(form.lat).toFixed(5)}, Lng ${Number(form.lng).toFixed(5)} — shown on the nearby map.`
                  : 'Stand at your facility and capture your coordinates to appear on the map. City search still works without a pin.'}
              </span>
            </div>
            <div className="register-geo-actions">
              <Button variant="secondary" size="sm" icon={Crosshair} loading={geoBusy} disabled={readOnly} onClick={locate}>
                {coordsSet ? 'Recapture location' : 'Use my current location'}
              </Button>
              {coordsSet && (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={Trash2}
                  disabled={readOnly}
                  onClick={() => setForm((current) => ({ ...current, lat: '', lng: '' }))}
                >
                  Clear
                </Button>
              )}
            </div>
          </div>
          {(coordsSet || form.lat || form.lng) && (
            <div className="form-grid form-grid-2 org-coords-grid">
              <Field label="Latitude" htmlFor="op-lat" hint="Between -90 and 90.">
                <Input id="op-lat" value={form.lat} onChange={set('lat')} inputMode="decimal" placeholder="e.g. 19.0760" disabled={readOnly} />
              </Field>
              <Field label="Longitude" htmlFor="op-lng" hint="Between -180 and 180.">
                <Input id="op-lng" value={form.lng} onChange={set('lng')} inputMode="decimal" placeholder="e.g. 72.8777" disabled={readOnly} />
              </Field>
            </div>
          )}
        </section>

        <section className="card card-pad">
          <div className="card-head">
            <div className="card-head-title">
              <span className="card-head-icon"><ImagePlus size={17} aria-hidden="true" /></span>
              <div>
                <h3>Logo &amp; specialties</h3>
                <p className="card-sub">Your logo appears on discovery cards, prescriptions and invoices.</p>
              </div>
            </div>
          </div>

          <div className="register-logo-row">
            <span className={cx('org-logo org-logo-lg', !(form.logoUrl && LOGO_RE.test(form.logoUrl)) && 'is-fallback')}>
              {form.logoUrl && LOGO_RE.test(form.logoUrl) ? (
                <img src={form.logoUrl} alt="Logo preview" />
              ) : (
                <Hospital size={28} aria-hidden="true" />
              )}
            </span>
            <div className="register-logo-copy">
              <strong>Organization logo</strong>
              <span className="muted small">PNG, JPEG or WebP up to ~280 KB, or a public https link.</span>
              <div className="register-logo-actions">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  disabled={readOnly}
                  onChange={onLogoFile}
                />
                <Button variant="secondary" size="sm" icon={ImagePlus} loading={logoBusy} disabled={readOnly} onClick={() => fileRef.current?.click()}>
                  Upload image
                </Button>
                <Button variant="ghost" size="sm" icon={Link2} disabled={readOnly} onClick={useLogoLink}>Use a link</Button>
                {form.logoUrl && (
                  <Button variant="ghost" size="sm" icon={X} disabled={readOnly} onClick={() => setForm((current) => ({ ...current, logoUrl: '' }))}>
                    Remove
                  </Button>
                )}
              </div>
              {logoNote && <span className="inline-note is-warn">{logoNote}</span>}
              {form.logoUrl && !LOGO_RE.test(form.logoUrl.trim()) && (
                <span className="inline-note is-error">Logo must be an https link or a PNG/JPEG/WebP image.</span>
              )}
            </div>
          </div>

          <div className="form-grid form-grid-2">
            <Field label="Specializations" optional htmlFor="op-specs" hint="Comma separated — powers the specialization filter in discovery.">
              <Input id="op-specs" value={form.specializations} onChange={set('specializations')} disabled={readOnly} placeholder="Cardiology, Orthopaedics" />
            </Field>
            <Field label="Services" optional htmlFor="op-services" hint="Comma separated — e.g. Pharmacy, Diagnostics, Ambulance.">
              <Input id="op-services" value={form.services} onChange={set('services')} disabled={readOnly} placeholder="Pharmacy, Diagnostics" />
            </Field>
          </div>
          {(specList.length > 0 || serviceList.length > 0) && (
            <div className="register-tags">
              {specList.map((item) => <span className="badge badge-teal" key={`sp-${item}`}><Sparkles size={11} aria-hidden="true" /> {item}</span>)}
              {serviceList.map((item) => <span className="badge badge-sky" key={`sv-${item}`}>{item}</span>)}
            </div>
          )}
        </section>

        {!readOnly && (
          <div className="org-profile-savebar card">
            <div className="org-profile-savecopy">
              <BadgeCheck size={17} aria-hidden="true" />
              <span>{dirty ? 'You have unsaved changes.' : 'All changes saved.'}</span>
            </div>
            <div className="org-profile-saveactions">
              <Button variant="ghost" icon={RotateCcw} disabled={!dirty || saving} onClick={reset}>Discard</Button>
              <Button type="submit" icon={Save} loading={saving} disabled={!dirty}>Save changes</Button>
            </div>
          </div>
        )}

        {error && <InlineError>{error}</InlineError>}
      </form>
    </div>
  );
}
