import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity, AlertTriangle, CalendarClock, CalendarPlus, ClipboardList, Clock3, Download, FileHeart,
  FileText, HeartPulse, History, Pill, ShieldCheck, Stethoscope, UserRound,
} from 'lucide-react';
import { downloadFile } from '../api';
import { useRealtime, useToast } from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import {
  ageFromDob, formatDate, formatDateTime, formatGender, formatTime,
} from '../lib/format';
import {
  Avatar, Badge, Button, EmptyState, ErrorState, ExpandableText, Segmented, Skeleton,
  SkeletonRows, cx,
} from '../components/ui';

function RxCard({ prescription, doctorName, specialty, dateLabel, compact = false }) {
  const toast = useToast();
  const [pdfBusy, setPdfBusy] = useState(false);
  const revoked = prescription.status === 'revoked';
  const doc = prescription.doctorSnapshot || {};
  const org = prescription.clinicSnapshot || {};
  const displayDoctor = doc.name || doctorName || 'Doctor';
  const displaySpecialty = doc.specialization || specialty || '';
  const orgAddress = [org.address, org.city, org.state, org.pincode].filter(Boolean).join(', ');
  const ageGender = [
    prescription.ageYears != null ? `${prescription.ageYears} yrs` : null,
    formatGender(prescription.gender),
  ].filter(Boolean).join(' · ');
  const version = prescription.version || 1;

  const downloadPdf = async () => {
    setPdfBusy(true);
    try {
      await downloadFile(`/prescriptions/${prescription._id}/pdf`, `prescription-${prescription._id}.pdf`);
      toast.success('Prescription downloaded', 'The PDF has been saved to your device.');
    } catch (error) {
      toast.error('Could not download the prescription', error.message);
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <article className={cx('rx-card', revoked && 'is-revoked', compact && 'is-compact')}>
      <header className="rx-head">
        <div className="rx-head-main">
          <span className="rx-icon"><Pill size={16} aria-hidden="true" /></span>
          <div>
            <strong className="rx-title">Prescription</strong>
            <span className="muted small">
              {displayDoctor}{displaySpecialty ? ` · ${displaySpecialty}` : ''} · {dateLabel || formatDateTime(prescription.issuedAt || prescription.createdAt)}
            </span>
            {(doc.qualifications || doc.registrationNo) && (
              <span className="muted small rx-doc-meta">
                {[doc.qualifications, doc.registrationNo ? `Reg. No. ${doc.registrationNo}` : null].filter(Boolean).join(' · ')}
              </span>
            )}
          </div>
        </div>
        <div className="rx-head-side">
          <Badge tone={revoked ? 'rose' : 'green'} dot>{revoked ? 'Revoked' : 'Active'}</Badge>
          {version > 1 && <Badge tone="slate">Edited · v{version}</Badge>}
          <Button
            variant="secondary"
            size="sm"
            icon={Download}
            loading={pdfBusy}
            onClick={downloadPdf}
            aria-label="Download prescription PDF"
          >
            PDF
          </Button>
        </div>
      </header>

      {!compact && org.name && (
        <div className="rx-org">
          {org.logoUrl && <img className="rx-org-logo" src={org.logoUrl} alt="" loading="lazy" />}
          <div className="rx-org-copy">
            <strong>{org.name}</strong>
            {orgAddress && <small>{orgAddress}</small>}
            {(org.phone || org.email) && <small>{[org.phone, org.email].filter(Boolean).join(' · ')}</small>}
          </div>
        </div>
      )}

      {(ageGender || prescription.followUpDate || prescription.diagnosis || prescription.symptoms) && (
        <div className="rx-facts">
          {ageGender && (
            <span><UserRound size={13} aria-hidden="true" /> <strong>Patient:</strong> {ageGender}</span>
          )}
          {prescription.followUpDate && (
            <span><CalendarClock size={13} aria-hidden="true" /> <strong>Follow-up:</strong> {formatDate(prescription.followUpDate, { weekday: false, year: true })}</span>
          )}
          {prescription.diagnosis && (
            <span className="rx-fact-wide"><HeartPulse size={13} aria-hidden="true" /> <strong>Diagnosis:</strong> {prescription.diagnosis}</span>
          )}
          {prescription.symptoms && (
            <span className="rx-fact-wide"><Activity size={13} aria-hidden="true" /> <strong>Symptoms:</strong> {prescription.symptoms}</span>
          )}
        </div>
      )}

      <ul className="rx-medicines">
        {prescription.medicines.map((medicine, index) => (
          <li key={`${medicine.name}-${index}`}>
            <span className="med-index">{index + 1}</span>
            <div>
              <strong>{medicine.name}</strong>
              <span>{medicine.dosage} · {medicine.frequency} · {medicine.durationDays} days</span>
              {medicine.instructions && <small>{medicine.instructions}</small>}
            </div>
          </li>
        ))}
      </ul>
      {prescription.advice && (
        <p className="rx-advice">
          <ClipboardList size={15} aria-hidden="true" />
          <span><strong>Advice:</strong> {prescription.advice}</span>
        </p>
      )}
      {revoked && (
        <p className="rx-revoked-reason">
          <AlertTriangle size={14} aria-hidden="true" />
          Revoked{prescription.revokedReason ? `: ${prescription.revokedReason}` : ''}
        </p>
      )}
    </article>
  );
}

function VisitDetail({ visit, consultation, prescriptions }) {
  const doctorName = visit.doctor?.user?.name || 'Doctor';
  const specialty = visit.doctor?.specialization || 'Consultation';
  return (
    <div className="visit-detail stack">
      <div className="visit-detail-head">
        <div className="visit-detail-doctor">
          <Avatar name={doctorName} size="lg" />
          <div>
            <h3>{doctorName}</h3>
            <p className="muted">{specialty}</p>
          </div>
        </div>
        <div className="visit-detail-when">
          <Badge tone="green" dot>Completed</Badge>
          <strong>{formatDate(visit.startAt, { weekday: true, year: true })}</strong>
          <span className="muted small">{formatTime(visit.startAt)} – {formatTime(visit.endAt)}</span>
        </div>
      </div>

      {visit.reason && (
        <div className="visit-reason">
          <FileText size={15} aria-hidden="true" />
          <span><strong>Reason for visit:</strong> {visit.reason}</span>
        </div>
      )}

      <section className="consult-record">
        <div className="section-label">
          <span className="section-label-icon"><Stethoscope size={16} aria-hidden="true" /></span>
          <h4>Consultation notes</h4>
          {consultation?.followUpDate && (
            <Badge tone="amber">Follow-up {formatDate(consultation.followUpDate, { weekday: false })}</Badge>
          )}
        </div>
        {consultation ? (
          <div className="consult-record-grid">
            {consultation.symptoms && (
              <div className="record-block">
                <span className="record-label"><Activity size={14} aria-hidden="true" /> Symptoms</span>
                <ExpandableText text={consultation.symptoms} limit={220} />
              </div>
            )}
            {consultation.diagnosis && (
              <div className="record-block record-block-diagnosis">
                <span className="record-label"><HeartPulse size={14} aria-hidden="true" /> Diagnosis</span>
                <p className="diagnosis-text">{consultation.diagnosis}</p>
              </div>
            )}
            <div className="record-block record-block-full">
              <span className="record-label"><ClipboardList size={14} aria-hidden="true" /> Doctor&apos;s notes</span>
              <ExpandableText text={consultation.notes} limit={420} />
            </div>
          </div>
        ) : (
          <p className="muted small">No consultation notes were recorded for this visit.</p>
        )}
      </section>

      <section className="consult-record">
        <div className="section-label">
          <span className="section-label-icon"><Pill size={16} aria-hidden="true" /></span>
          <h4>Prescriptions</h4>
          <Badge tone="slate">{prescriptions.length}</Badge>
        </div>
        {prescriptions.length === 0 ? (
          <p className="muted small">No prescription was issued for this visit.</p>
        ) : (
          <div className="rx-list">
            {prescriptions.map((prescription) => (
              <RxCard key={prescription._id} prescription={prescription} compact />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default function Records() {
  const navigate = useNavigate();
  const { tick } = useRealtime();
  const [searchParams, setSearchParams] = useSearchParams();
  const history = useResource('/patients/me/history', { tick });

  const [tab, setTab] = useState('visits');
  const [selectedVisitId, setSelectedVisitId] = useState(searchParams.get('visit') || '');

  const data = history.data;
  const patient = data?.patient;
  const profile = patient?.patientProfile || {};
  const visits = data?.visits || [];
  const consultations = data?.consultations || [];
  const prescriptions = data?.prescriptions || [];

  const consultationByVisit = useMemo(() => {
    const map = new Map();
    for (const item of consultations) map.set(item.appointment?._id || item.appointment, item);
    return map;
  }, [consultations]);

  const prescriptionsByVisit = useMemo(() => {
    const map = new Map();
    for (const item of prescriptions) {
      const key = item.appointment?._id || item.appointment;
      if (!key) continue;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(item);
    }
    return map;
  }, [prescriptions]);

  const visitById = useMemo(() => new Map(visits.map((visit) => [visit._id, visit])), [visits]);

  useEffect(() => {
    const fromQuery = searchParams.get('visit');
    if (fromQuery) {
      setSelectedVisitId(fromQuery);
      setTab('visits');
    }
  }, [searchParams]);

  const chooseVisit = (visitId) => {
    setSelectedVisitId(visitId);
    setSearchParams({ visit: visitId }, { replace: true });
  };

  const switchTab = (next) => {
    setTab(next);
    if (next !== 'visits' && searchParams.has('visit')) setSearchParams({}, { replace: true });
  };

  if (history.error && !data) {
    return <div className="card card-pad"><ErrorState message={history.error} onRetry={history.reload} /></div>;
  }

  if (history.loading && !data) {
    return (
      <div className="stack-lg">
        <div className="card card-pad"><Skeleton style={{ height: 132, borderRadius: 18 }} /></div>
        <div className="records-grid">
          <div className="card card-pad"><SkeletonRows rows={5} /></div>
          <div className="card card-pad"><SkeletonRows rows={4} /></div>
        </div>
      </div>
    );
  }

  const activeVisit = visits.find((visit) => visit._id === selectedVisitId) || visits[0];
  const age = ageFromDob(profile.dateOfBirth);
  const activePrescriptions = prescriptions.filter((item) => item.status === 'issued').length;

  return (
    <div className="records-page stack-lg">
      <section className="card profile-banner">
        <div className="profile-banner-main">
          <Avatar name={patient?.name || 'Patient'} size="xl" />
          <div className="profile-banner-copy">
            <span className="eyebrow"><ShieldCheck size={13} aria-hidden="true" /> Private health record</span>
            <h2>{patient?.name || 'Your health'}</h2>
            <div className="profile-banner-tags">
              {age != null && <Badge tone="slate"><UserRound size={12} aria-hidden="true" /> {age} years</Badge>}
              {profile.gender && <Badge tone="slate">{profile.gender[0].toUpperCase() + profile.gender.slice(1)}</Badge>}
              {profile.bloodGroup && <Badge tone="rose">{profile.bloodGroup}</Badge>}
              <Badge tone="teal">{visits.length} visit{visits.length === 1 ? '' : 's'}</Badge>
              <Badge tone="amber">{prescriptions.length} prescription{prescriptions.length === 1 ? '' : 's'}</Badge>
            </div>
          </div>
        </div>
        <div className="profile-banner-side">
          <div className="record-vital">
            <span className="record-vital-label"><AlertTriangle size={13} aria-hidden="true" /> Allergies</span>
            {profile.allergies?.length ? (
              <div className="chip-row">
                {profile.allergies.map((allergy) => <Badge key={allergy} tone="rose">{allergy}</Badge>)}
              </div>
            ) : (
              <strong className="small">None recorded</strong>
            )}
          </div>
          <div className="record-vital">
            <span className="record-vital-label"><HeartPulse size={13} aria-hidden="true" /> Emergency contact</span>
            {profile.emergencyContact?.name ? (
              <>
                <strong className="small">{profile.emergencyContact.name}</strong>
                <span className="muted small">{profile.emergencyContact.phone}</span>
              </>
            ) : (
              <strong className="small">Not added yet</strong>
            )}
          </div>
          <Button variant="secondary" size="sm" onClick={() => navigate('/profile')}>Update profile</Button>
        </div>
      </section>

      <div className="records-toolbar">
        <Segmented
          ariaLabel="Records view"
          value={tab}
          onChange={switchTab}
          options={[
            { value: 'visits', label: 'Visit history', icon: History, count: visits.length },
            { value: 'prescriptions', label: 'All prescriptions', icon: Pill, count: prescriptions.length },
          ]}
        />
        {prescriptions.length > 0 && (
          <span className="records-summary muted small">
            <ShieldCheck size={14} aria-hidden="true" /> {activePrescriptions} active prescription{activePrescriptions === 1 ? '' : 's'} · read-only record
          </span>
        )}
      </div>

      {tab === 'visits' ? (
        visits.length === 0 ? (
          <div className="card card-pad">
            <EmptyState
              icon={FileHeart}
              title="No past visits yet"
              description="After your first completed consultation, your notes and prescriptions will live here."
              action={<Button icon={CalendarPlus} onClick={() => navigate('/book')}>Book a visit</Button>}
            />
          </div>
        ) : (
          <div className="records-grid">
            <aside className="card card-pad visit-list-card">
              <div className="card-head">
                <div>
                  <h3><History size={17} aria-hidden="true" /> Visit timeline</h3>
                  <p className="card-sub">{visits.length} completed visit{visits.length === 1 ? '' : 's'}</p>
                </div>
              </div>
              <ul className="visit-timeline">
                {visits.map((visit) => {
                  const isActive = activeVisit?._id === visit._id;
                  const rxCount = (prescriptionsByVisit.get(visit._id) || []).length;
                  const hasConsult = consultationByVisit.has(visit._id);
                  return (
                    <li key={visit._id}>
                      <button
                        type="button"
                        className={cx('visit-item', isActive && 'is-active')}
                        onClick={() => chooseVisit(visit._id)}
                        aria-current={isActive ? 'true' : undefined}
                      >
                        <span className="visit-item-dot" aria-hidden="true" />
                        <span className="visit-item-main">
                          <strong>{visit.doctor?.user?.name || 'Doctor'}</strong>
                          <small>{visit.doctor?.specialization || 'Consultation'}</small>
                          <span className="visit-item-date">
                            <Clock3 size={12} aria-hidden="true" /> {formatDate(visit.startAt, { weekday: false, year: true })} · {formatTime(visit.startAt)}
                          </span>
                        </span>
                        <span className="visit-item-meta">
                          {hasConsult && <span className="mini-tag">Notes</span>}
                          {rxCount > 0 && <span className="mini-tag mini-tag-rx">{rxCount} Rx</span>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </aside>

            <section className="card card-pad visit-detail-card">
              {activeVisit ? (
                <VisitDetail
                  visit={activeVisit}
                  consultation={consultationByVisit.get(activeVisit._id)}
                  prescriptions={prescriptionsByVisit.get(activeVisit._id) || []}
                />
              ) : (
                <EmptyState icon={FileHeart} title="Select a visit" description="Choose a visit from the timeline to read its details." />
              )}
            </section>
          </div>
        )
      ) : prescriptions.length === 0 ? (
        <div className="card card-pad">
          <EmptyState
            icon={Pill}
            title="No prescriptions yet"
            description="When a doctor issues a prescription after your consultation, it will appear here."
          />
        </div>
      ) : (
        <div className="rx-list rx-list-all">
          {prescriptions.map((prescription) => {
            const visit = visitById.get(prescription.appointment?._id || prescription.appointment);
            return (
              <RxCard
                key={prescription._id}
                prescription={prescription}
                doctorName={visit?.doctor?.user?.name}
                specialty={visit?.doctor?.specialization}
                dateLabel={formatDateTime(prescription.createdAt)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
