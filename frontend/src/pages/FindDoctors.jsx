import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight, Building2, CalendarDays, Clock3, Filter, GraduationCap, IndianRupee,
  MapPin, Search, Stethoscope, Users, X,
} from 'lucide-react';
import { queryString } from '../api';
import { useResource } from '../hooks/useResource';
import {
  ORG_TYPE_LABEL, formatINR, formatTime, todayStr,
} from '../lib/format';
import {
  Avatar, Badge, Button, EmptyState, ErrorState, Field, Input, Pagination, Select, Skeleton, cx,
} from '../components/ui';

const SORT_OPTIONS = [
  { value: 'relevance', label: 'Most relevant' },
  { value: 'experience', label: 'Most experienced' },
  { value: 'fee_low', label: 'Fee: low to high' },
  { value: 'fee_high', label: 'Fee: high to low' },
];

export default function FindDoctors() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const orgFromUrl = searchParams.get('orgId') || '';

  const [filters, setFilters] = useState({
    specialization: '',
    orgId: /^[a-f\d]{24}$/i.test(orgFromUrl) ? orgFromUrl : '',
    city: '',
    minFee: '',
    maxFee: '',
    date: '',
    sort: 'relevance',
  });
  const [qInput, setQInput] = useState(searchParams.get('q') || '');
  const [q, setQ] = useState(searchParams.get('q') || '');
  const [page, setPage] = useState(1);

  const meta = useResource('/discover/meta');
  const orgsRes = useResource('/discover/organizations?limit=50');
  const orgs = useMemo(
    () => [...(orgsRes.data || [])].sort((a, b) => (a.name || '').localeCompare(b.name || '')),
    [orgsRes.data],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(qInput.trim().length >= 2 ? qInput.trim() : '');
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [qInput]);

  // Keep the organization filter in sync when arriving from "View doctors" on a nearby card.
  useEffect(() => {
    if (orgFromUrl && /^[a-f\d]{24}$/i.test(orgFromUrl)) {
      setFilters((current) => (current.orgId === orgFromUrl ? current : { ...current, orgId: orgFromUrl }));
    }
  }, [orgFromUrl]);

  const setFilter = (key, value) => {
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
    if (key === 'orgId') {
      const next = new URLSearchParams(searchParams);
      if (value) next.set('orgId', value); else next.delete('orgId');
      setSearchParams(next, { replace: true });
    }
  };

  const clearFilters = () => {
    setQInput('');
    setQ('');
    setFilters({
      specialization: '', orgId: '', city: '', minFee: '', maxFee: '', date: '', sort: 'relevance',
    });
    setPage(1);
    setSearchParams({}, { replace: true });
  };

  const path = useMemo(() => {
    const minFee = filters.minFee === '' ? '' : Number(filters.minFee);
    const maxFee = filters.maxFee === '' ? '' : Number(filters.maxFee);
    // Avoid sending an invalid range (min > max) that would simply return nothing confusingly.
    const safeMin = minFee !== '' && maxFee !== '' && minFee > maxFee ? '' : minFee;
    return `/discover/doctors${queryString({
      page,
      limit: 9,
      q,
      specialization: filters.specialization,
      orgId: filters.orgId,
      city: filters.city,
      minFee: safeMin,
      maxFee,
      date: filters.date,
      sort: filters.sort === 'relevance' ? '' : filters.sort,
    })}`;
  }, [page, q, filters]);

  const doctorsRes = useResource(path);
  const doctors = doctorsRes.data || [];
  const specializations = meta.data?.specializations || [];
  const cities = meta.data?.cities || [];
  const selectedOrg = orgs.find((org) => org.id === filters.orgId) || null;
  const hasFilters = Boolean(q || filters.specialization || filters.orgId || filters.city
    || filters.minFee !== '' || filters.maxFee !== '' || filters.date);
  const feeRangeInvalid = filters.minFee !== '' && filters.maxFee !== ''
    && Number(filters.minFee) > Number(filters.maxFee);

  return (
    <div className="find-doctors-page stack-lg">
      <section className="card find-hero">
        <div className="find-hero-copy">
          <span className="eyebrow"><Stethoscope size={13} aria-hidden="true" /> Doctor directory</span>
          <h2>Find the right doctor, across every SmartClinic organization</h2>
          <p>
            Search approved hospitals and clinics by name, speciality, organization, consultation fee or date —
            then view a profile and book an open slot.
          </p>
          <div className="find-hero-actions">
            <Button variant="secondary" icon={Building2} onClick={() => navigate('/nearby')}>Find nearby hospitals &amp; clinics</Button>
            <Button variant="ghost" icon={CalendarDays} onClick={() => navigate('/book')}>Book from my clinic</Button>
          </div>
        </div>
        {selectedOrg && (
          <div className="find-hero-org">
            <small className="muted">Filtering by organization</small>
            <strong>{selectedOrg.name}</strong>
            <span className="muted small">{ORG_TYPE_LABEL[selectedOrg.type] || selectedOrg.type} · {selectedOrg.city}</span>
            <button type="button" className="text-btn" onClick={() => setFilter('orgId', '')}>
              <X size={13} aria-hidden="true" /> Remove organization filter
            </button>
          </div>
        )}
      </section>

      <section className="card toolbar-card">
        <div className="toolbar-row">
          <div className="toolbar-filters find-filters">
            <Field label="Search doctors" className="filter-field filter-field-wide">
              <Input
                value={qInput}
                onChange={(event) => setQInput(event.target.value)}
                placeholder="Name, speciality or organization…"
                aria-label="Search doctors"
              />
            </Field>
            <Field label="Specialization" className="filter-field">
              <Select value={filters.specialization} onChange={(event) => setFilter('specialization', event.target.value)} aria-label="Specialization">
                <option value="">Any speciality</option>
                {specializations.map((item) => <option key={item} value={item}>{item}</option>)}
              </Select>
            </Field>
            <Field label="Organization" className="filter-field filter-field-wide">
              <Select value={filters.orgId} onChange={(event) => setFilter('orgId', event.target.value)} aria-label="Organization">
                <option value="">All organizations</option>
                {orgs.map((org) => (
                  <option key={org.id} value={org.id}>{org.name} · {org.city}</option>
                ))}
              </Select>
            </Field>
            <Field label="City" className="filter-field">
              <Select value={filters.city} onChange={(event) => setFilter('city', event.target.value)} aria-label="City">
                <option value="">Any city</option>
                {cities.map((city) => <option key={city} value={city}>{city}</option>)}
              </Select>
            </Field>
            <Field label="Min fee" className="filter-field find-fee-field">
              <Input
                type="number"
                min="0"
                step="50"
                value={filters.minFee}
                placeholder="Any"
                onChange={(event) => setFilter('minFee', event.target.value)}
                aria-label="Minimum consultation fee"
              />
            </Field>
            <Field label="Max fee" className="filter-field find-fee-field">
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
            <Field label="Available on" className="filter-field">
              <Input
                type="date"
                min={todayStr()}
                value={filters.date}
                onChange={(event) => setFilter('date', event.target.value)}
                aria-label="Available on date"
              />
            </Field>
            <Field label="Sort by" className="filter-field">
              <Select value={filters.sort} onChange={(event) => setFilter('sort', event.target.value)} aria-label="Sort doctors">
                {SORT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </Select>
            </Field>
          </div>
          {hasFilters && (
            <Button variant="ghost" size="sm" icon={X} onClick={clearFilters}>Clear filters</Button>
          )}
        </div>
        {feeRangeInvalid && (
          <p className="inline-note is-warn"><IndianRupee size={14} aria-hidden="true" /> Minimum fee is higher than maximum fee, so the minimum is ignored.</p>
        )}
        {doctorsRes.meta && !doctorsRes.error && (
          <div className="toolbar-sub">
            <Filter size={14} aria-hidden="true" />
            <span>
              <strong>{doctorsRes.meta.total}</strong> doctor{doctorsRes.meta.total === 1 ? '' : 's'} found
              {filters.date ? ` with open slots on ${filters.date}` : ''}
              {q ? ` for “${q}”` : ''}
            </span>
          </div>
        )}
      </section>

      {doctorsRes.error && !doctorsRes.data ? (
        <div className="card card-pad"><ErrorState message={doctorsRes.error} onRetry={doctorsRes.reload} /></div>
      ) : doctorsRes.loading && !doctorsRes.data ? (
        <div className="doctor-dir-grid">
          {[0, 1, 2, 3, 4, 5].map((item) => (
            <div className="card card-pad" key={item}>
              <div className="doctor-dir-head">
                <Skeleton className="skeleton-avatar" style={{ width: 52, height: 52, borderRadius: 16 }} />
                <div style={{ flex: 1 }}>
                  <Skeleton style={{ width: '55%', height: 15 }} />
                  <Skeleton style={{ width: '38%', height: 12, marginTop: 9 }} />
                </div>
              </div>
              <Skeleton style={{ width: '100%', height: 36, marginTop: 16, borderRadius: 12 }} />
            </div>
          ))}
        </div>
      ) : doctors.length === 0 ? (
        <div className="card card-pad">
          <EmptyState
            icon={Stethoscope}
            title={filters.date ? 'No doctors with open slots on this date' : 'No doctors match your search'}
            description={filters.date
              ? 'Try another date, or clear the date filter to browse every doctor.'
              : 'Try a different speciality, organization or fee range.'}
            action={(
              <div className="nearby-empty-actions">
                {filters.date && (
                  <Button size="sm" variant="secondary" icon={X} onClick={() => setFilter('date', '')}>Clear date</Button>
                )}
                <Button size="sm" icon={X} onClick={clearFilters}>Clear all filters</Button>
              </div>
            )}
          />
        </div>
      ) : (
        <div className={cx('doctor-dir-grid', doctorsRes.refreshing && 'is-refreshing')}>
          {doctors.map((doctor) => (
            <article className="card doctor-dir-card" key={doctor.id}>
              <div className="doctor-dir-head">
                <Avatar name={doctor.name} size="lg" />
                <div className="doctor-dir-title">
                  <h3>{doctor.name}</h3>
                  <span className="doctor-dir-spec">{doctor.specialization}</span>
                </div>
                <div className="doctor-dir-fee">
                  <strong>{formatINR(doctor.consultationFee)}</strong>
                  <small className="muted">consultation</small>
                </div>
              </div>

              <ul className="doctor-dir-facts">
                {doctor.qualifications && (
                  <li><GraduationCap size={14} aria-hidden="true" /><span>{doctor.qualifications}</span></li>
                )}
                <li>
                  <Users size={14} aria-hidden="true" />
                  <span>{doctor.experienceYears ? `${doctor.experienceYears} years experience` : 'Experience not listed'}</span>
                </li>
                {doctor.languages?.length > 0 && (
                  <li><Stethoscope size={14} aria-hidden="true" /><span>Speaks {doctor.languages.join(', ')}</span></li>
                )}
              </ul>

              {doctor.org && (
                <div className="doctor-dir-org">
                  <span className="doctor-dir-org-icon"><Building2 size={16} aria-hidden="true" /></span>
                  <div>
                    <strong>{doctor.org.name}</strong>
                    <small className="muted">
                      <MapPin size={12} aria-hidden="true" /> {[doctor.org.city, ORG_TYPE_LABEL[doctor.org.type] || doctor.org.type].filter(Boolean).join(' · ')}
                    </small>
                  </div>
                </div>
              )}

              {filters.date && (
                <div className="doctor-dir-slots">
                  {doctor.slotsAvailable > 0 ? (
                    <>
                      <span className="doctor-dir-slots-label">
                        <Clock3 size={13} aria-hidden="true" /> {doctor.slotsAvailable} slot{doctor.slotsAvailable === 1 ? '' : 's'} on {filters.date}
                      </span>
                      <div className="chip-row">
                        {(doctor.availableSlots || []).slice(0, 4).map((slot) => (
                          <span className="slot-pill" key={slot.startAt}>{formatTime(slot.startAt)}</span>
                        ))}
                        {doctor.slotsAvailable > 4 && <span className="slot-pill is-more">+{doctor.slotsAvailable - 4}</span>}
                      </div>
                    </>
                  ) : (
                    <span className="muted small">No slots left on this date.</span>
                  )}
                </div>
              )}

              <div className="doctor-dir-actions">
                <Button size="sm" icon={CalendarDays} onClick={() => navigate(`/doctors/${doctor.id}${filters.date ? `?date=${filters.date}` : ''}`)}>
                  View profile &amp; book
                </Button>
                <button type="button" className="text-btn" onClick={() => navigate(`/doctors/${doctor.id}`)}>
                  Details <ArrowRight size={13} aria-hidden="true" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <Pagination meta={doctorsRes.meta} onPage={setPage} loading={doctorsRes.refreshing} />
    </div>
  );
}
