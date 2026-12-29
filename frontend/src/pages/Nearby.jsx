import {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight, BadgeCheck, Building2, CalendarDays, ChevronRight, Clock3, Crosshair,
  Filter, Globe, Hospital, IndianRupee, Mail, MapPin, Navigation, Phone, RefreshCw,
  Search, Stethoscope, Users, X,
} from 'lucide-react';
import { queryString } from '../api';
import { useResource } from '../hooks/useResource';
import {
  requestGeolocation, useSavedLocation,
} from '../hooks/useGeo';
import { ORG_TYPE_LABEL, ORG_TYPE_OPTIONS, formatDistance, formatINR } from '../lib/format';
import DiscoverMap from '../components/DiscoverMap';
import {
  Badge, Button, Drawer, EmptyState, ErrorState, Field, Input, Pagination, Select, Skeleton, cx,
} from '../components/ui';

const RADIUS_OPTIONS = [5, 10, 25, 50, 100, 250];

// Only https:// links and inline image data URLs are rendered from organization-supplied data.
// Anything else (javascript:, http:, other data: types) is shown as plain text / fallback icon.
const safeWebsite = (value) => (/^https:\/\/[^\s]+$/i.test(String(value || '')) ? String(value) : '');
const safeLogo = (value) => {
  const text = String(value || '');
  return /^https:\/\/[^\s]+$/i.test(text) || /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(text);
};

function OrgLogo({ org, size = 'md' }) {
  if (safeLogo(org.logoUrl)) {
    return <img className={`org-logo org-logo-${size}`} src={org.logoUrl} alt="" loading="lazy" />;
  }
  return (
    <span className={cx('org-logo', `org-logo-${size}`, 'is-fallback')} aria-hidden="true">
      {org.type === 'hospital' ? <Hospital size={size === 'lg' ? 28 : 22} /> : <Building2 size={size === 'lg' ? 28 : 22} />}
    </span>
  );
}

function OrgDetailDrawer({ orgId, onClose, onBookDoctor }) {
  const detail = useResource(orgId ? `/discover/organizations/${orgId}` : null);
  const org = detail.data;

  return (
    <Drawer
      open={Boolean(orgId)}
      onClose={onClose}
      width={760}
      title={org?.name || 'Organization'}
      subtitle={org ? [ORG_TYPE_LABEL[org.type] || org.type, org.city].filter(Boolean).join(' · ') : 'Loading organization…'}
    >
      {detail.loading && !org ? (
        <div className="stack">
          <Skeleton style={{ height: 120, borderRadius: 18 }} />
          <Skeleton style={{ height: 180, borderRadius: 18 }} />
          <Skeleton style={{ height: 200, borderRadius: 18 }} />
        </div>
      ) : detail.error && !org ? (
        <ErrorState message={detail.error} onRetry={detail.reload} />
      ) : !org ? (
        <EmptyState icon={Building2} title="Organization not found" description="It may no longer be listed." />
      ) : (
        <div className="stack-lg org-detail">
          <section className="org-detail-hero">
            <OrgLogo org={org} size="lg" />
            <div className="org-detail-hero-copy">
              <div className="chip-row">
                <Badge tone="teal">{ORG_TYPE_LABEL[org.type] || org.type}</Badge>
                {org.specializations?.slice(0, 4).map((item) => (
                  <Badge key={item} tone="slate">{item}</Badge>
                ))}
              </div>
              {org.description && <p>{org.description}</p>}
            </div>
          </section>

          <section className="org-facts">
            <div>
              <span className="org-fact-icon"><MapPin size={16} aria-hidden="true" /></span>
              <div>
                <small>Address</small>
                <strong>{[org.address, org.city, org.state, org.pincode].filter(Boolean).join(', ')}</strong>
              </div>
            </div>
            {org.timings && (
              <div>
                <span className="org-fact-icon"><Clock3 size={16} aria-hidden="true" /></span>
                <div><small>Timings</small><strong>{org.timings}</strong></div>
              </div>
            )}
            {org.phone && (
              <div>
                <span className="org-fact-icon"><Phone size={16} aria-hidden="true" /></span>
                <div><small>Phone</small><strong>{org.phone}</strong></div>
              </div>
            )}
            {org.emergencyPhone && (
              <div>
                <span className="org-fact-icon"><Phone size={16} aria-hidden="true" /></span>
                <div><small>Emergency</small><strong>{org.emergencyPhone}</strong></div>
              </div>
            )}
            {org.email && (
              <div>
                <span className="org-fact-icon"><Mail size={16} aria-hidden="true" /></span>
                <div><small>Email</small><strong>{org.email}</strong></div>
              </div>
            )}
            {safeWebsite(org.website) && (
              <div>
                <span className="org-fact-icon"><Globe size={16} aria-hidden="true" /></span>
                <div>
                  <small>Website</small>
                  <strong>
                    <a href={safeWebsite(org.website)} target="_blank" rel="noreferrer noopener">{safeWebsite(org.website).replace(/^https:\/\//, '')}</a>
                  </strong>
                </div>
              </div>
            )}
            {org.registrationNumber && (
              <div>
                <span className="org-fact-icon"><BadgeCheck size={16} aria-hidden="true" /></span>
                <div><small>Registration no.</small><strong>{org.registrationNumber}</strong></div>
              </div>
            )}
          </section>

          {org.services?.length > 0 && (
            <section>
              <h4 className="org-section-title">Services offered</h4>
              <div className="chip-row">
                {org.services.map((service) => <Badge key={service} tone="sky">{service}</Badge>)}
              </div>
            </section>
          )}

          <section>
            <div className="org-section-head">
              <h4 className="org-section-title">Doctors at {org.name}</h4>
              <Badge tone="slate">{org.doctors?.length || 0} available</Badge>
            </div>
            {org.doctors?.length ? (
              <ul className="org-doctor-list">
                {org.doctors.map((doctor) => (
                  <li key={doctor.id} className="org-doctor-row">
                    <span className="org-doctor-avatar" aria-hidden="true">
                      {(doctor.name || 'D').replace(/^Dr\.?\s+/i, '').slice(0, 1)}
                    </span>
                    <div className="org-doctor-copy">
                      <strong>{doctor.name}</strong>
                      <small>
                        {doctor.specialization}
                        {doctor.qualifications ? ` · ${doctor.qualifications}` : ''}
                        {doctor.experienceYears ? ` · ${doctor.experienceYears} yrs exp.` : ''}
                      </small>
                      {doctor.languages?.length > 0 && (
                        <span className="muted small">Speaks {doctor.languages.join(', ')}</span>
                      )}
                    </div>
                    <div className="org-doctor-side">
                      <strong>{formatINR(doctor.consultationFee)}</strong>
                      <small className="muted">consultation</small>
                      <Button size="sm" variant="secondary" icon={CalendarDays} onClick={() => onBookDoctor(doctor.id)}>
                        Book
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">No doctors are listed at this organization right now.</p>
            )}
          </section>
        </div>
      )}
    </Drawer>
  );
}

function OrgCard({ org, onOpen, onViewDoctors, onLocate }) {
  return (
    <article className="card org-card">
      <div className="org-card-head">
        <OrgLogo org={org} />
        <div className="org-card-title">
          <div className="org-card-tags">
            <Badge tone="teal">{ORG_TYPE_LABEL[org.type] || org.type}</Badge>
            {org.distanceKm != null && (
              <Badge tone="blue" icon={Navigation}>{formatDistance(org.distanceKm)} away</Badge>
            )}
          </div>
          <h3>{org.name}</h3>
          <p className="org-card-location">
            <MapPin size={14} aria-hidden="true" /> {[org.address, org.city].filter(Boolean).join(', ')}
          </p>
        </div>
      </div>

      {org.description && <p className="org-card-desc">{org.description}</p>}

      <div className="org-card-stats">
        <span><Users size={15} aria-hidden="true" /><strong>{org.doctorCount ?? 0}</strong> doctor{org.doctorCount === 1 ? '' : 's'}</span>
        {org.minConsultationFee != null && (
          <span><IndianRupee size={15} aria-hidden="true" />from <strong>{formatINR(org.minConsultationFee)}</strong></span>
        )}
        {org.timings && <span><Clock3 size={15} aria-hidden="true" />{org.timings}</span>}
      </div>

      {org.specializations?.length > 0 && (
        <div className="chip-row org-card-chips">
          {org.specializations.slice(0, 4).map((item) => <Badge key={item} tone="slate">{item}</Badge>)}
          {org.specializations.length > 4 && <Badge tone="slate">+{org.specializations.length - 4}</Badge>}
        </div>
      )}

      {org.doctors?.length > 0 && (
        <ul className="org-card-doctors">
          {org.doctors.slice(0, 2).map((doctor) => (
            <li key={doctor.id}>
              <Stethoscope size={14} aria-hidden="true" />
              <span><strong>{doctor.name}</strong> · {doctor.specialization}</span>
              <small>{formatINR(doctor.consultationFee)}</small>
            </li>
          ))}
        </ul>
      )}

      <div className="org-card-actions">
        <Button size="sm" icon={CalendarDays} onClick={() => onViewDoctors(org.id)}>View doctors</Button>
        <Button size="sm" variant="secondary" icon={ChevronRight} onClick={() => onOpen(org.id)}>Details</Button>
        {org.location && (
          <button type="button" className="text-btn org-card-locate" onClick={() => onLocate(org)}>
            <Crosshair size={13} aria-hidden="true" /> Show on map
          </button>
        )}
      </div>
    </article>
  );
}

export default function Nearby() {
  const navigate = useNavigate();
  const [savedGeo, setSavedGeo] = useSavedLocation();
  const [coords, setCoords] = useState(savedGeo);
  const [cityMode, setCityMode] = useState(false);
  const [geoBusy, setGeoBusy] = useState(false);
  const [geoMessage, setGeoMessage] = useState('');
  const autoTried = useRef(false);

  const [filters, setFilters] = useState({
    q: '', city: '', type: '', specialization: '', doctor: '', maxFee: '', radiusKm: 25,
  });
  const [qInput, setQInput] = useState('');
  const [doctorInput, setDoctorInput] = useState('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState(null);
  const [drawerOrgId, setDrawerOrgId] = useState(null);

  const meta = useResource('/discover/meta');

  const setFilter = (key, value) => {
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
  };

  // Debounce free-text inputs and enforce the API's 2-character minimum.
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((current) => ({ ...current, q: qInput.trim().length >= 2 ? qInput.trim() : '' }));
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [qInput]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((current) => ({ ...current, doctor: doctorInput.trim().length >= 2 ? doctorInput.trim() : '' }));
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [doctorInput]);

  const locate = useCallback(async ({ silent = false } = {}) => {
    setGeoBusy(true);
    setGeoMessage('');
    try {
      const position = await requestGeolocation();
      setCoords(position);
      setSavedGeo(position);
      setCityMode(false);
      setFilters((current) => ({ ...current, city: '' }));
      setPage(1);
    } catch (error) {
      if (!silent) setGeoMessage(error.message);
      else setGeoMessage('Location is off, so we are showing all organizations. Allow location access or filter by city.');
    } finally {
      setGeoBusy(false);
    }
  }, [setSavedGeo]);

  // Ask once per visit when no location is saved and permission has not been blocked.
  useEffect(() => {
    if (autoTried.current || savedGeo) return;
    autoTried.current = true;
    let alive = true;
    (async () => {
      try {
        if (navigator.permissions?.query) {
          const status = await navigator.permissions.query({ name: 'geolocation' });
          if (status.state === 'denied') {
            if (alive) setGeoMessage('Location permission is blocked in this browser. Allow it or search by city instead.');
            return;
          }
        }
      } catch { /* permissions API unavailable; try geolocation directly */ }
      if (alive) locate({ silent: true });
    })();
    return () => { alive = false; };
  }, [savedGeo, locate]);

  const useCity = (value) => {
    setCoords(null);
    setCityMode(true);
    setGeoMessage('');
    setFilters((current) => ({ ...current, city: value }));
    setPage(1);
  };

  const clearLocation = () => {
    setCoords(null);
    setSavedGeo(null);
    setCityMode(false);
    setGeoMessage('');
    setPage(1);
  };

  const geoActive = Boolean(coords) && !cityMode;

  const path = useMemo(() => {
    const params = {
      page,
      limit: 9,
      q: filters.q,
      city: geoActive ? '' : filters.city,
      type: filters.type,
      specialization: filters.specialization,
      doctor: filters.doctor,
      maxFee: filters.maxFee === '' ? '' : filters.maxFee,
    };
    if (geoActive) {
      params.lat = coords.lat;
      params.lng = coords.lng;
      params.radiusKm = filters.radiusKm;
    }
    return `/discover/organizations${queryString(params)}`;
  }, [page, filters, geoActive, coords]);

  const orgsRes = useResource(path);
  const orgs = orgsRes.data || [];

  const markers = useMemo(() => orgs
    .filter((org) => org.location)
    .map((org) => ({
      id: org.id,
      name: org.name,
      lat: org.location.lat,
      lng: org.location.lng,
      subtitle: `${ORG_TYPE_LABEL[org.type] || org.type} · ${org.city}`,
      meta: [
        org.distanceKm != null ? `${formatDistance(org.distanceKm)} away` : null,
        org.doctorCount ? `${org.doctorCount} doctor${org.doctorCount === 1 ? '' : 's'}` : null,
        org.minConsultationFee != null ? `from ${formatINR(org.minConsultationFee)}` : null,
      ].filter(Boolean).join(' · '),
    })), [orgs]);

  const hasFilters = Boolean(filters.q || filters.type || filters.specialization || filters.doctor
    || filters.maxFee !== '' || (filters.city && !geoActive));
  const locationCities = meta.data?.cities || [];
  const specializations = meta.data?.specializations || [];

  const clearFilters = () => {
    setQInput('');
    setDoctorInput('');
    setCityMode(false);
    setFilters({
      q: '', city: '', type: '', specialization: '', doctor: '', maxFee: '', radiusKm: 25,
    });
    setPage(1);
  };

  const statusLabel = geoActive
    ? `Near your location${coords.accuracy ? ` (±${coords.accuracy} m)` : ''}`
    : filters.city
      ? `In ${filters.city}`
      : 'Across all organizations';

  return (
    <div className="nearby-page stack-lg">
      <section className="card nearby-hero">
        <div className="nearby-hero-copy">
          <span className="eyebrow"><Navigation size={13} aria-hidden="true" /> Find care near you</span>
          <h2>Hospitals &amp; clinics around you</h2>
          <p>
            Discover approved hospitals and clinics, compare consultation fees across organizations, and book the
            doctor who suits you best.
          </p>
          <div className="nearby-hero-actions">
            <Button icon={Crosshair} loading={geoBusy} onClick={() => locate()}>
              {coords ? 'Update my location' : 'Use my location'}
            </Button>
            {(coords || savedGeo) && (
              <Button variant="ghost" icon={X} onClick={clearLocation}>Clear location</Button>
            )}
            <Button variant="secondary" icon={Stethoscope} onClick={() => navigate('/doctors')}>Search all doctors</Button>
          </div>
        </div>
        <div className="nearby-hero-status" aria-live="polite">
          <span className={cx('nearby-status-dot', geoActive && 'is-on')} aria-hidden="true" />
          <div>
            <small>Searching</small>
            <strong>{statusLabel}</strong>
            <span className="muted small">
              {geoActive
                ? `Within ${filters.radiusKm} km, sorted by distance`
                : 'Use your location for distance-sorted results'}
            </span>
          </div>
        </div>
      </section>

      {geoMessage && (
        <p className="inline-note is-warn nearby-geo-note" role="status">
          <MapPin size={15} aria-hidden="true" /> {geoMessage}
        </p>
      )}

      <section className="card toolbar-card">
        <div className="toolbar-row">
          <div className="toolbar-filters nearby-filters">
            <Field label="Search" className="filter-field filter-field-wide">
              <Input
                value={qInput}
                onChange={(event) => setQInput(event.target.value)}
                placeholder="Name, service or speciality…"
                aria-label="Search hospitals and clinics"
              />
            </Field>
            <Field label="City" className="filter-field">
              <Input
                list="nearby-cities"
                value={geoActive ? '' : filters.city}
                disabled={geoActive}
                placeholder={geoActive ? 'Using your location' : 'e.g. Mumbai'}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value.trim()) useCity(value); else setFilter('city', value);
                }}
                aria-label="Filter by city"
              />
              <datalist id="nearby-cities">
                {locationCities.map((item) => <option key={item} value={item} />)}
              </datalist>
            </Field>
            <Field label="Type" className="filter-field">
              <Select value={filters.type} onChange={(event) => setFilter('type', event.target.value)} aria-label="Organization type">
                <option value="">All types</option>
                {ORG_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Specialization" className="filter-field">
              <Select value={filters.specialization} onChange={(event) => setFilter('specialization', event.target.value)} aria-label="Specialization">
                <option value="">Any speciality</option>
                {specializations.map((item) => <option key={item} value={item}>{item}</option>)}
              </Select>
            </Field>
            <Field label="Doctor name" className="filter-field">
              <Input
                value={doctorInput}
                onChange={(event) => setDoctorInput(event.target.value)}
                placeholder="e.g. Kabir"
                aria-label="Filter by doctor name"
              />
            </Field>
            <Field label="Max consultation fee" className="filter-field nearby-fee-field">
              <Input
                type="number"
                min="0"
                step="50"
                value={filters.maxFee}
                placeholder="Any"
                onChange={(event) => setFilter('maxFee', event.target.value)}
                aria-label="Maximum consultation fee"
              />
            </Field>
            {geoActive && (
              <Field label="Within" className="filter-field nearby-radius-field">
                <Select value={filters.radiusKm} onChange={(event) => setFilter('radiusKm', Number(event.target.value))} aria-label="Search radius">
                  {RADIUS_OPTIONS.map((radius) => <option key={radius} value={radius}>{radius} km</option>)}
                </Select>
              </Field>
            )}
          </div>
          {hasFilters && (
            <Button variant="ghost" size="sm" icon={X} onClick={clearFilters}>Clear filters</Button>
          )}
        </div>
        {orgsRes.meta && (
          <div className="toolbar-sub">
            <Filter size={14} aria-hidden="true" />
            <span>
              <strong>{orgsRes.meta.total}</strong> {orgsRes.meta.total === 1 ? 'organization matches' : 'organizations match'}
              {geoActive ? ' your location' : filters.city ? ` in ${filters.city}` : ''}
            </span>
          </div>
        )}
      </section>

      <div className="nearby-layout">
        <div className="stack-lg">
          {orgsRes.error && !orgsRes.data ? (
            <div className="card card-pad"><ErrorState message={orgsRes.error} onRetry={orgsRes.reload} /></div>
          ) : orgsRes.loading && !orgsRes.data ? (
            <div className="org-grid">
              {[0, 1, 2, 3].map((item) => (
                <div className="card card-pad" key={item}>
                  <Skeleton style={{ width: 52, height: 52, borderRadius: 16 }} />
                  <Skeleton style={{ width: '65%', height: 16, marginTop: 16 }} />
                  <Skeleton style={{ width: '85%', height: 12, marginTop: 10 }} />
                  <Skeleton style={{ width: '100%', height: 38, marginTop: 18, borderRadius: 12 }} />
                </div>
              ))}
            </div>
          ) : orgs.length === 0 ? (
            <div className="card card-pad">
              <EmptyState
                icon={Hospital}
                title={geoActive ? 'No hospitals or clinics in this radius' : 'No organizations match these filters'}
                description={geoActive
                  ? 'Try widening the distance or clearing a filter. You can also browse by city.'
                  : 'Clear a filter or search by city to see more organizations.'}
                action={(
                  <div className="nearby-empty-actions">
                    {geoActive && filters.radiusKm < 250 && (
                      <Button size="sm" icon={Navigation} onClick={() => setFilter('radiusKm', 250)}>Search within 250 km</Button>
                    )}
                    <Button size="sm" variant="secondary" icon={X} onClick={clearFilters}>Clear all filters</Button>
                  </div>
                )}
              />
            </div>
          ) : (
            <div className={cx('org-grid', orgsRes.refreshing && 'is-refreshing')}>
              {orgs.map((org) => (
                <OrgCard
                  key={org.id}
                  org={org}
                  onOpen={(id) => setDrawerOrgId(id)}
                  onViewDoctors={(id) => navigate(`/doctors?orgId=${id}`)}
                  onLocate={(item) => { setSelectedId(item.id); document.getElementById('nearby-map')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }}
                />
              ))}
            </div>
          )}

          <Pagination meta={orgsRes.meta} onPage={setPage} loading={orgsRes.refreshing} />
        </div>

        <aside className="nearby-map-col" id="nearby-map">
          <div className="card nearby-map-card">
            <div className="card-head">
              <div className="card-head-title">
                <span className="card-head-icon"><MapPin size={17} aria-hidden="true" /></span>
                <div>
                  <h3>Map view</h3>
                  <p className="card-sub">{markers.length ? `${markers.length} pinned on this page — tap a pin for details` : 'Pins appear for organizations with map coordinates'}</p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                icon={RefreshCw}
                className={cx(orgsRes.refreshing && 'is-spinning')}
                onClick={orgsRes.reload}
                aria-label="Refresh results"
              />
            </div>
            <DiscoverMap
              markers={markers}
              userLocation={geoActive ? { lat: coords.lat, lng: coords.lng } : null}
              selectedId={selectedId}
              onSelect={(id) => { setSelectedId(id); setDrawerOrgId(id); }}
              height={430}
            />
            {markers.length === 0 && !orgsRes.loading && (
              <p className="nearby-map-hint muted small">
                None of the results on this page have coordinates yet. Open an organization&apos;s details to see its address.
              </p>
            )}
          </div>
        </aside>
      </div>

      <OrgDetailDrawer
        orgId={drawerOrgId}
        onClose={() => setDrawerOrgId(null)}
        onBookDoctor={(doctorId) => navigate(`/doctors/${doctorId}`)}
      />
    </div>
  );
}
