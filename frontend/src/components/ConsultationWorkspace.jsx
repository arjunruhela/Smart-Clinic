import {
  useEffect, useMemo, useState,
} from 'react';
import {
  Activity, AlertTriangle, CheckCircle2, ClipboardList, Clock3, Download, History, Pencil, Pill,
  Plus, Stethoscope, Trash2, UserRound,
} from 'lucide-react';
import { api, downloadFile } from '../api';
import { useRealtime, useToast } from '../context/AppProviders';
import { useNow, useResource } from '../hooks/useResource';
import {
  ageFromDob, formatDate, formatDateTime, formatGender, formatTime, pad2, todayStr,
} from '../lib/format';
import {
  Avatar, Badge, Button, Drawer, EmptyState, ErrorState, ExpandableText, Field, Input,
  Modal, Select, Skeleton, StatusBadge, Textarea, cx,
} from './ui';

const blankMedicine = () => ({
  name: '', dosage: '', frequency: '', durationDays: '', instructions: '',
});

const blankEditForm = () => ({
  medicines: [blankMedicine()],
  advice: '',
  diagnosis: '',
  symptoms: '',
  followUpDate: '',
  ageYears: '',
  gender: '',
  note: '',
});

const FREQUENCY_HINTS = [
  'Once daily', 'Twice daily', 'Thrice daily', 'Once at night', 'Every 6 hours',
  'Every 8 hours', 'Before breakfast', 'After food', 'As needed',
];

function elapsedLabel(startedAt, now) {
  if (!startedAt) return '00:00';
  const seconds = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  return hours > 0 ? `${hours}:${pad2(minutes)}:${pad2(rest)}` : `${pad2(minutes)}:${pad2(rest)}`;
}

function PatientSnapshot({ patient, appointment }) {
  const profile = patient?.patientProfile || {};
  const age = ageFromDob(profile.dateOfBirth);
  const rows = [
    { label: 'Phone', value: appointment?.patient?.phone || 'Not recorded' },
    { label: 'Date of birth', value: profile.dateOfBirth ? formatDate(profile.dateOfBirth, { weekday: false, year: true }) : 'Not recorded' },
    { label: 'Age', value: age != null ? `${age} years` : '—' },
    { label: 'Gender', value: profile.gender ? profile.gender[0].toUpperCase() + profile.gender.slice(1) : '—' },
    { label: 'Blood group', value: profile.bloodGroup || '—' },
  ];
  return (
    <section className="card consult-aside-card">
      <div className="card-head">
        <div>
          <h3><UserRound size={17} aria-hidden="true" /> Patient snapshot</h3>
          <p className="card-sub">Key details for this visit</p>
        </div>
      </div>
      <dl className="snapshot-list">
        {rows.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
        {profile.emergencyContact?.name && (
          <div>
            <dt>Emergency contact</dt>
            <dd>{profile.emergencyContact.name} · {profile.emergencyContact.phone}</dd>
          </div>
        )}
      </dl>
      <div className="allergy-box">
        <span className="allergy-title"><AlertTriangle size={14} aria-hidden="true" /> Allergies</span>
        {profile.allergies?.length ? (
          <div className="chip-row">
            {profile.allergies.map((allergy) => <Badge key={allergy} tone="rose">{allergy}</Badge>)}
          </div>
        ) : (
          <span className="muted">None recorded</span>
        )}
      </div>
    </section>
  );
}

function PastRecords({ history, currentAppointmentId }) {
  const consultations = (history?.consultations || []).filter((item) => (item.appointment?._id || item.appointment) !== currentAppointmentId);
  const prescriptions = (history?.prescriptions || []).filter((item) => (item.appointment?._id || item.appointment) !== currentAppointmentId);
  const doctorByAppointment = useMemo(() => {
    const map = new Map();
    for (const visit of history?.visits || []) {
      map.set(visit._id, visit.doctor?.user?.name || visit.doctor?.specialization);
    }
    return map;
  }, [history?.visits]);

  const entries = [
    ...consultations.slice(0, 4).map((item) => ({
      id: `c-${item._id}`,
      kind: 'Consultation',
      title: item.diagnosis || 'Consultation',
      date: item.createdAt,
      meta: doctorByAppointment.get(item.appointment?._id || item.appointment) || '',
      detail: item.notes,
    })),
    ...prescriptions.slice(0, 3).map((item) => ({
      id: `p-${item._id}`,
      kind: 'Prescription',
      title: item.medicines.map((m) => m.name).join(', '),
      date: item.createdAt,
      meta: item.status === 'revoked' ? 'Revoked' : '',
      detail: item.advice || '',
    })),
  ].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 5);

  return (
    <section className="card consult-aside-card">
      <div className="card-head">
        <div>
          <h3><History size={17} aria-hidden="true" /> Previous records</h3>
          <p className="card-sub">Recent history for this patient</p>
        </div>
        {(history?.visits?.length || 0) > 0 && (
          <Badge tone="slate">{history.visits.length} past {history.visits.length === 1 ? 'visit' : 'visits'}</Badge>
        )}
      </div>
      {entries.length === 0 ? (
        <p className="muted small">No earlier consultations or prescriptions. This looks like a first visit.</p>
      ) : (
        <ul className="mini-history">
          {entries.map((entry) => (
            <li key={entry.id}>
              <span className={cx('mini-history-dot', entry.kind === 'Prescription' && 'is-rx')} aria-hidden="true" />
              <div>
                <div className="mini-history-top">
                  <Badge tone={entry.kind === 'Prescription' ? 'amber' : 'teal'}>{entry.kind}</Badge>
                  <span className="muted small">{formatDate(entry.date, { weekday: false, year: true })}</span>
                </div>
                <strong>{entry.title}</strong>
                {entry.meta && <span className="mini-history-meta">{entry.meta}</span>}
                {entry.detail && <ExpandableText text={entry.detail} limit={90} className="small muted" />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const EDIT_GENDERS = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'other', label: 'Other' },
  { value: 'undisclosed', label: 'Not disclosed' },
];

function PrescriptionView({
  prescription, onRevoke, onEdit, onDownload, pdfBusy = false,
}) {
  const revoked = prescription.status === 'revoked';
  const version = prescription.version || 1;
  const doc = prescription.doctorSnapshot || {};
  const org = prescription.clinicSnapshot || {};
  const ageGender = [
    prescription.ageYears != null ? `${prescription.ageYears} yrs` : null,
    formatGender(prescription.gender),
  ].filter(Boolean).join(' · ');
  const lastEdit = prescription.editHistory?.[prescription.editHistory.length - 1];

  return (
    <article className={cx('rx-card', revoked && 'is-revoked')}>
      <header className="rx-head">
        <div>
          <strong className="rx-title"><Pill size={15} aria-hidden="true" /> Prescription</strong>
          <span className="muted small">
            {formatDateTime(prescription.issuedAt || prescription.createdAt)}
            {doc.name ? ` · ${doc.name}` : ''}
          </span>
          {(doc.qualifications || doc.registrationNo) && (
            <span className="muted small rx-doc-meta">
              {[doc.qualifications, doc.registrationNo ? `Reg. No. ${doc.registrationNo}` : null].filter(Boolean).join(' · ')}
            </span>
          )}
        </div>
        <div className="rx-head-actions">
          <Badge tone={revoked ? 'rose' : 'green'} dot>{revoked ? 'Revoked' : 'Issued'}</Badge>
          {version > 1 && <Badge tone="slate">Edited · v{version}</Badge>}
          <Button
            variant="secondary"
            size="sm"
            icon={Download}
            loading={pdfBusy}
            onClick={() => onDownload?.(prescription)}
            aria-label="Download prescription PDF"
          >
            PDF
          </Button>
          {!revoked && onEdit && (
            <Button variant="secondary" size="sm" icon={Pencil} onClick={() => onEdit(prescription)}>Edit</Button>
          )}
          {!revoked && onRevoke && (
            <Button variant="ghost" size="sm" onClick={() => onRevoke(prescription)}>Revoke</Button>
          )}
        </div>
      </header>

      {org.name && (
        <div className="rx-org">
          {org.logoUrl && <img className="rx-org-logo" src={org.logoUrl} alt="" loading="lazy" />}
          <div className="rx-org-copy">
            <strong>{org.name}</strong>
            {[org.address, org.city, org.state, org.pincode].filter(Boolean).length > 0 && (
              <small>{[org.address, org.city, org.state, org.pincode].filter(Boolean).join(', ')}</small>
            )}
            {(org.phone || org.email) && <small>{[org.phone, org.email].filter(Boolean).join(' · ')}</small>}
          </div>
        </div>
      )}

      {(ageGender || prescription.followUpDate || prescription.diagnosis || prescription.symptoms) && (
        <div className="rx-facts">
          {ageGender && <span><UserRound size={13} aria-hidden="true" /> <strong>Patient:</strong> {ageGender}</span>}
          {prescription.followUpDate && (
            <span><Clock3 size={13} aria-hidden="true" /> <strong>Follow-up:</strong> {formatDate(prescription.followUpDate, { weekday: false, year: true })}</span>
          )}
          {prescription.diagnosis && (
            <span className="rx-fact-wide"><Stethoscope size={13} aria-hidden="true" /> <strong>Diagnosis:</strong> {prescription.diagnosis}</span>
          )}
          {prescription.symptoms && (
            <span className="rx-fact-wide"><Activity size={13} aria-hidden="true" /> <strong>Symptoms:</strong> {prescription.symptoms}</span>
          )}
        </div>
      )}

      <ul className="rx-medicines">
        {prescription.medicines.map((medicine, index) => (
          <li key={`${medicine.name}-${index}`}>
            <strong>{medicine.name}</strong>
            <span>{medicine.dosage} · {medicine.frequency} · {medicine.durationDays} days</span>
            {medicine.instructions && <small>{medicine.instructions}</small>}
          </li>
        ))}
      </ul>
      {prescription.advice && (
        <p className="rx-advice"><ClipboardList size={14} aria-hidden="true" /><span>{prescription.advice}</span></p>
      )}
      {version > 1 && lastEdit && (
        <p className="rx-edit-note muted small">
          Last edited {formatDateTime(lastEdit.editedAt)}
          {lastEdit.changedFields?.length ? ` · ${lastEdit.changedFields.join(', ')}` : ''}
          {lastEdit.note ? ` · “${lastEdit.note}”` : ''}
        </p>
      )}
      {revoked && prescription.revokedReason && (
        <p className="rx-revoked-reason">Revoked: {prescription.revokedReason}</p>
      )}
    </article>
  );
}

export function ConsultationWorkspace({
  appointmentId, open, onClose, onChanged,
}) {
  const toast = useToast();
  const { tick: liveTick } = useRealtime();

  const appt = useResource(open && appointmentId ? `/appointments/${appointmentId}` : null, { tick: liveTick });
  const appointment = appt.data;
  const patientId = appointment?.patient?._id || appointment?.patient || null;
  const history = useResource(open && appointmentId && patientId ? `/patients/${patientId}/history` : null, { tick: liveTick });

  const [hydrated, setHydrated] = useState(false);
  const [saved, setSaved] = useState(null);
  const [symptoms, setSymptoms] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [notes, setNotes] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [medicines, setMedicines] = useState([blankMedicine()]);
  const [advice, setAdvice] = useState('');
  const [issuing, setIssuing] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revoking, setRevoking] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState(blankEditForm);
  const [savingEdit, setSavingEdit] = useState(false);
  const [pdfBusyId, setPdfBusyId] = useState('');

  const now = useNow(1000, open && appointment?.status === 'in_progress');

  useEffect(() => {
    if (!open) return;
    setHydrated(false);
    setSaved(null);
    setSymptoms('');
    setDiagnosis('');
    setNotes('');
    setFollowUpDate('');
    setMedicines([blankMedicine()]);
    setAdvice('');
    setRevokeTarget(null);
    setEditTarget(null);
    setEditForm(blankEditForm());
    setCompleting(false);
    setIssuing(false);
    setSavingNotes(false);
  }, [appointmentId, open]);

  useEffect(() => {
    if (!open || hydrated || !appointment) return;
    const list = history.data?.consultations || [];
    const existing = list.find((item) => (item.appointment?._id || item.appointment) === appointmentId);
    if (existing) {
      setSaved(existing);
      setSymptoms(existing.symptoms || '');
      setDiagnosis(existing.diagnosis || '');
      setNotes(existing.notes || '');
      setFollowUpDate(existing.followUpDate || '');
    }
    if (history.data || history.error) setHydrated(true);
  }, [open, hydrated, appointment, history.data, history.error, appointmentId]);

  const allPrescriptions = history.data?.prescriptions || [];
  const prescriptionForVisit = allPrescriptions.filter(
    (item) => (item.appointment?._id || item.appointment) === appointmentId,
  );
  const consultation = saved || (history.data?.consultations || []).find(
    (item) => (item.appointment?._id || item.appointment) === appointmentId,
  );
  const patient = history.data?.patient;
  const profile = patient?.patientProfile || {};
  const canComplete = appointment?.status === 'in_progress' && Boolean(consultation);
  const elapsed = elapsedLabel(appointment?.startedAt, now);

  const updateMedicine = (index, key, value) => {
    setMedicines((rows) => rows.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: value } : row)));
  };
  const addMedicine = () => setMedicines((rows) => [...rows, blankMedicine()]);
  const removeMedicine = (index) => setMedicines((rows) => (
    rows.length === 1 ? [blankMedicine()] : rows.filter((_, rowIndex) => rowIndex !== index)
  ));

  const saveNotes = async () => {
    if (!notes.trim()) {
      toast.error('Notes are required', 'Write your clinical notes before saving.');
      return;
    }
    setSavingNotes(true);
    try {
      const body = {
        notes: notes.trim(),
        ...(symptoms.trim() && { symptoms: symptoms.trim() }),
        ...(diagnosis.trim() && { diagnosis: diagnosis.trim() }),
        ...(followUpDate && { followUpDate }),
      };
      const { data } = await api(`/appointments/${appointmentId}/consultation`, { method: 'PUT', body });
      setSaved(data);
      toast.success('Consultation notes saved', 'You can keep editing until the visit is completed.');
      history.reload();
      onChanged?.();
    } catch (error) {
      toast.error('Could not save notes', error.message);
    } finally {
      setSavingNotes(false);
    }
  };

  const issuePrescription = async () => {
    if (!consultation) {
      toast.error('Save notes first', 'Consultation notes must be saved before issuing a prescription.');
      return;
    }
    const cleaned = medicines
      .map((medicine) => ({
        name: medicine.name.trim(),
        dosage: medicine.dosage.trim(),
        frequency: medicine.frequency.trim(),
        durationDays: Number(medicine.durationDays),
        ...(medicine.instructions.trim() && { instructions: medicine.instructions.trim() }),
      }))
      .filter((medicine) => medicine.name || medicine.dosage || medicine.frequency || medicine.durationDays || medicine.instructions);

    if (!cleaned.length) {
      toast.error('Add a medicine', 'At least one medicine is needed to issue a prescription.');
      return;
    }
    const invalid = cleaned.some((medicine) => !medicine.name || !medicine.dosage || !medicine.frequency
      || !Number.isInteger(medicine.durationDays) || medicine.durationDays < 1 || medicine.durationDays > 365);
    if (invalid) {
      toast.error('Check the medicine details', 'Every row needs a name, dosage, frequency and a duration from 1 to 365 days.');
      return;
    }
    setIssuing(true);
    const patientAge = ageFromDob(profile.dateOfBirth);
    try {
      await api(`/appointments/${appointmentId}/prescriptions`, {
        method: 'POST',
        body: {
          medicines: cleaned,
          ...(advice.trim() && { advice: advice.trim() }),
          ...(diagnosis.trim() && { diagnosis: diagnosis.trim() }),
          ...(symptoms.trim() && { symptoms: symptoms.trim() }),
          ...(followUpDate && { followUpDate }),
          ...(patientAge != null && { ageYears: patientAge }),
          ...(profile.gender && { gender: profile.gender }),
        },
      });
      toast.success('Prescription issued', 'The patient can now see it in their health records.');
      setMedicines([blankMedicine()]);
      setAdvice('');
      history.reload();
      onChanged?.();
    } catch (error) {
      toast.error('Could not issue prescription', error.message);
    } finally {
      setIssuing(false);
    }
  };

  const submitRevoke = async () => {
    if (!revokeReason.trim()) {
      toast.error('Reason required', 'Tell the patient why this prescription is being revoked.');
      return;
    }
    setRevoking(true);
    try {
      await api(`/prescriptions/${revokeTarget._id}/revoke`, {
        method: 'POST',
        body: { reason: revokeReason.trim() },
      });
      toast.success('Prescription revoked', 'The record has been updated for the patient.');
      setRevokeTarget(null);
      setRevokeReason('');
      history.reload();
    } catch (error) {
      toast.error('Could not revoke prescription', error.message);
    } finally {
      setRevoking(false);
    }
  };

  const openEdit = (prescription) => {
    setEditTarget(prescription);
    setEditForm({
      medicines: (prescription.medicines || []).map((medicine) => ({
        name: medicine.name || '',
        dosage: medicine.dosage || '',
        frequency: medicine.frequency || '',
        durationDays: medicine.durationDays != null ? String(medicine.durationDays) : '',
        instructions: medicine.instructions || '',
      })),
      advice: prescription.advice || '',
      diagnosis: prescription.diagnosis || '',
      symptoms: prescription.symptoms || '',
      followUpDate: prescription.followUpDate || '',
      ageYears: prescription.ageYears != null ? String(prescription.ageYears) : '',
      gender: prescription.gender || '',
      note: '',
    });
  };

  const updateEditMedicine = (index, key, value) => {
    setEditForm((form) => ({
      ...form,
      medicines: form.medicines.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: value } : row)),
    }));
  };
  const addEditMedicine = () => setEditForm((form) => ({ ...form, medicines: [...form.medicines, blankMedicine()] }));
  const removeEditMedicine = (index) => setEditForm((form) => ({
    ...form,
    medicines: form.medicines.length === 1
      ? [blankMedicine()]
      : form.medicines.filter((_, rowIndex) => rowIndex !== index),
  }));

  const saveEdit = async () => {
    if (!editTarget) return;
    const orig = editTarget;
    const cleaned = editForm.medicines
      .map((medicine) => ({
        name: medicine.name.trim(),
        dosage: medicine.dosage.trim(),
        frequency: medicine.frequency.trim(),
        durationDays: Number(medicine.durationDays),
        ...(medicine.instructions.trim() && { instructions: medicine.instructions.trim() }),
      }))
      .filter((medicine) => medicine.name || medicine.dosage || medicine.frequency
        || medicine.durationDays || medicine.instructions);

    if (!cleaned.length) {
      toast.error('Add a medicine', 'A prescription needs at least one medicine.');
      return;
    }
    const invalid = cleaned.some((medicine) => !medicine.name || !medicine.dosage || !medicine.frequency
      || !Number.isInteger(medicine.durationDays) || medicine.durationDays < 1 || medicine.durationDays > 365);
    if (invalid) {
      toast.error('Check the medicine details', 'Every row needs a name, dosage, frequency and a duration from 1 to 365 days.');
      return;
    }

    const origMeds = (orig.medicines || []).map((medicine) => ({
      name: medicine.name,
      dosage: medicine.dosage,
      frequency: medicine.frequency,
      durationDays: medicine.durationDays,
      ...(medicine.instructions ? { instructions: medicine.instructions } : {}),
    }));
    const payload = {};
    if (JSON.stringify(cleaned) !== JSON.stringify(origMeds)) payload.medicines = cleaned;

    const textFields = [
      ['advice', 'Advice'],
      ['diagnosis', 'Diagnosis'],
      ['symptoms', 'Symptoms'],
      ['followUpDate', 'Follow-up date'],
    ];
    for (const [key, label] of textFields) {
      const next = (editForm[key] || '').trim();
      const prev = orig[key] || '';
      if (next === prev) continue;
      if (!next) {
        toast.error(`${label} cannot be cleared`, 'Enter a replacement value or keep the existing text.');
        return;
      }
      payload[key] = next;
    }
    if (editForm.gender && editForm.gender !== (orig.gender || '')) payload.gender = editForm.gender;
    if (editForm.ageYears !== '' && Number(editForm.ageYears) !== orig.ageYears) {
      const age = Number(editForm.ageYears);
      if (!Number.isInteger(age) || age < 0 || age > 130) {
        toast.error('Check patient age', 'Age must be a whole number between 0 and 130.');
        return;
      }
      payload.ageYears = age;
    }
    if (editForm.note.trim()) payload.note = editForm.note.trim();
    if (!Object.keys(payload).some((key) => key !== 'note')) {
      toast.error('No changes to save', 'Update a field before saving the prescription.');
      return;
    }

    setSavingEdit(true);
    try {
      await api(`/prescriptions/${editTarget._id}`, { method: 'PUT', body: payload });
      toast.success('Prescription updated', 'The edit is recorded in the audit trail and the patient is notified.');
      setEditTarget(null);
      history.reload();
      onChanged?.();
    } catch (error) {
      toast.error('Could not update prescription', error.message);
      history.reload();
    } finally {
      setSavingEdit(false);
    }
  };

  const downloadPrescriptionPdf = async (prescription) => {
    setPdfBusyId(prescription._id);
    try {
      await downloadFile(`/prescriptions/${prescription._id}/pdf`, `prescription-${prescription._id}.pdf`);
      toast.success('Prescription downloaded', 'The PDF has been saved to your device.');
    } catch (error) {
      toast.error('Could not download the prescription', error.message);
    } finally {
      setPdfBusyId('');
    }
  };

  const completeVisit = async () => {
    if (!consultation) return;
    setCompleting(true);
    try {
      await api(`/appointments/${appointmentId}/complete`, { method: 'POST' });
      toast.success('Visit completed', 'The appointment has been closed and the patient notified.');
      onChanged?.();
      onClose?.();
    } catch (error) {
      toast.error('Could not complete the visit', error.message);
      setCompleting(false);
    }
  };

  const patientName = appointment?.patient?.name || 'Consultation';
  const isCompleted = appointment?.status === 'completed';

  return (
    <>
      <Drawer
        open={open}
        onClose={completing ? undefined : onClose}
        width={1120}
        title={appt.loading ? 'Consultation' : patientName}
        subtitle={appt.loading ? 'Loading visit details…' : (
          `${isCompleted ? 'Completed visit' : 'Consultation in progress'} · ${formatDateTime(appointment.startAt)}`
        )}
        headerExtra={appointment && (
          <div className="drawer-badges">
            <StatusBadge status={appointment.status} />
            {appointment.status === 'in_progress' && (
              <span className="consult-timer"><Clock3 size={14} aria-hidden="true" /> {elapsed}</span>
            )}
          </div>
        )}
        footer={appointment && (
          <div className="drawer-footer-row">
            <span className="drawer-footer-hint">
              {isCompleted
                ? `Completed ${appointment.completedAt ? formatDateTime(appointment.completedAt) : ''}`
                : consultation
                  ? 'Notes saved. Complete the visit whenever you are ready.'
                  : 'Save consultation notes to unlock completion and prescriptions.'}
            </span>
            <div className="drawer-footer-actions">
              <Button variant="secondary" onClick={onClose} disabled={completing}>Close</Button>
              {!isCompleted && (
                <Button
                  icon={CheckCircle2}
                  onClick={completeVisit}
                  loading={completing}
                  disabled={!canComplete}
                  title={!consultation ? 'Save consultation notes first' : undefined}
                >
                  Complete visit
                </Button>
              )}
            </div>
          </div>
        )}
      >
        {appt.loading ? (
          <div className="consult-skeleton">
            <Skeleton style={{ height: 92, borderRadius: 18 }} />
            <div className="consult-layout">
              <div className="stack">
                <Skeleton style={{ height: 280, borderRadius: 18 }} />
                <Skeleton style={{ height: 260, borderRadius: 18 }} />
              </div>
              <div className="stack">
                <Skeleton style={{ height: 260, borderRadius: 18 }} />
                <Skeleton style={{ height: 180, borderRadius: 18 }} />
              </div>
            </div>
          </div>
        ) : appt.error ? (
          <ErrorState message={appt.error} onRetry={appt.reload} />
        ) : !appointment ? (
          <EmptyState icon={Stethoscope} title="Visit not found" description="This appointment may have been removed or you may not have access to it." />
        ) : !['in_progress', 'completed'].includes(appointment.status) ? (
          <EmptyState
            icon={Stethoscope}
            title="Consultation has not started yet"
            description="Check the patient in and start the consultation from the appointments list first."
          />
        ) : (
          <div className="consult">
            {isCompleted && (
              <div className="completed-banner">
                <span className="completed-icon"><CheckCircle2 size={18} aria-hidden="true" /></span>
                <div>
                  <strong>This visit is completed</strong>
                  <p>You can still review or update the consultation record and prescriptions below.</p>
                </div>
              </div>
            )}

            <div className="patient-strip">
              <Avatar name={patientName} size="lg" />
              <div className="patient-strip-main">
                <div className="patient-strip-name">
                  <h3>{patientName}</h3>
                  {appointment.type === 'walk_in' && <Badge tone="amber">Walk-in</Badge>}
                  {profile.bloodGroup && <Badge tone="rose">{profile.bloodGroup}</Badge>}
                  {ageFromDob(profile.dateOfBirth) != null && <Badge tone="slate">{ageFromDob(profile.dateOfBirth)} yrs</Badge>}
                </div>
                <p className="muted">
                  {appointment.reason ? `Reason: ${appointment.reason}` : 'No reason recorded'}
                  {appointment.patient?.phone ? ` · ${appointment.patient.phone}` : ''}
                </p>
              </div>
              <div className="patient-strip-side">
                <span className="muted small">Scheduled</span>
                <strong>{formatTime(appointment.startAt)}</strong>
              </div>
            </div>

            <div className="consult-layout">
              <div className="stack">
                <section className="card card-pad consult-card">
                  <div className="card-head">
                    <div>
                      <h3><Stethoscope size={17} aria-hidden="true" /> Clinical notes</h3>
                      <p className="card-sub">Capture symptoms, diagnosis and the plan for this visit</p>
                    </div>
                    {consultation ? (
                      <Badge tone="green" dot>Saved</Badge>
                    ) : (
                      <Badge tone="slate" dot>Not saved</Badge>
                    )}
                  </div>
                  <div className="form-grid form-grid-2">
                    <Field label="Symptoms" optional className="span-2">
                      <Textarea
                        rows={2}
                        placeholder="What the patient reported, onset and severity…"
                        value={symptoms}
                        onChange={(event) => setSymptoms(event.target.value)}
                      />
                    </Field>
                    <Field label="Diagnosis" optional>
                      <Input
                        placeholder="e.g. Viral upper respiratory infection"
                        value={diagnosis}
                        onChange={(event) => setDiagnosis(event.target.value)}
                      />
                    </Field>
                    <Field label="Follow-up date" optional>
                      <Input
                        type="date"
                        min={todayStr()}
                        value={followUpDate}
                        onChange={(event) => setFollowUpDate(event.target.value)}
                      />
                    </Field>
                    <Field label="Consultation notes" className="span-2" hint="Required before completing the visit.">
                      <Textarea
                        rows={5}
                        placeholder="Examination findings, advice, red flags and plan…"
                        value={notes}
                        onChange={(event) => setNotes(event.target.value)}
                      />
                    </Field>
                  </div>
                  <div className="card-actions">
                    <span className="muted small">
                      {consultation?.updatedAt ? `Last saved ${formatDateTime(consultation.updatedAt)}` : 'Notes stay editable until you complete the visit.'}
                    </span>
                    <Button icon={ClipboardList} onClick={saveNotes} loading={savingNotes}>
                      {consultation ? 'Update notes' : 'Save notes'}
                    </Button>
                  </div>
                </section>

                <section className="card card-pad consult-card">
                  <div className="card-head">
                    <div>
                      <h3><Pill size={17} aria-hidden="true" /> Prescription</h3>
                      <p className="card-sub">Medicines, dosage and advice for the patient</p>
                    </div>
                    {prescriptionForVisit.length > 0 && (
                      <Badge tone="amber">{prescriptionForVisit.length} issued</Badge>
                    )}
                  </div>

                  {prescriptionForVisit.length > 0 && (
                    <div className="rx-list">
                      {prescriptionForVisit.map((prescription) => (
                        <PrescriptionView
                          key={prescription._id}
                          prescription={prescription}
                          onRevoke={(target) => { setRevokeTarget(target); setRevokeReason(''); }}
                          onEdit={openEdit}
                          onDownload={downloadPrescriptionPdf}
                          pdfBusy={pdfBusyId === prescription._id}
                        />
                      ))}
                    </div>
                  )}

                  {!consultation && (
                    <div className="soft-note">
                      <Activity size={16} aria-hidden="true" />
                      <span>Save the consultation notes first, then add medicines and issue a prescription.</span>
                    </div>
                  )}

                  <div className="rx-builder">
                    <div className="rx-builder-head">
                      <strong>New prescription</strong>
                      <Button variant="secondary" size="sm" icon={Plus} onClick={addMedicine}>Add medicine</Button>
                    </div>
                    {medicines.map((medicine, index) => (
                      <div className="med-row" key={index}>
                        <div className="med-row-index">{index + 1}</div>
                        <div className="med-row-fields">
                          <Field label={index === 0 ? 'Medicine' : undefined}>
                            <Input
                              placeholder="e.g. Paracetamol 500 mg"
                              value={medicine.name}
                              onChange={(event) => updateMedicine(index, 'name', event.target.value)}
                              aria-label={`Medicine ${index + 1} name`}
                            />
                          </Field>
                          <Field label={index === 0 ? 'Dosage' : undefined}>
                            <Input
                              placeholder="1 tablet"
                              value={medicine.dosage}
                              onChange={(event) => updateMedicine(index, 'dosage', event.target.value)}
                              aria-label={`Medicine ${index + 1} dosage`}
                            />
                          </Field>
                          <Field label={index === 0 ? 'Frequency' : undefined}>
                            <Input
                              list="frequency-hints"
                              placeholder="Twice daily"
                              value={medicine.frequency}
                              onChange={(event) => updateMedicine(index, 'frequency', event.target.value)}
                              aria-label={`Medicine ${index + 1} frequency`}
                            />
                          </Field>
                          <Field label={index === 0 ? 'Days' : undefined} className="med-days">
                            <Input
                              type="number"
                              min="1"
                              max="365"
                              placeholder="5"
                              value={medicine.durationDays}
                              onChange={(event) => updateMedicine(index, 'durationDays', event.target.value)}
                              aria-label={`Medicine ${index + 1} duration in days`}
                            />
                          </Field>
                          <div className="med-row-remove">
                            <button
                              type="button"
                              className="icon-btn bordered danger-hover"
                              onClick={() => removeMedicine(index)}
                              aria-label={`Remove medicine ${index + 1}`}
                              title="Remove medicine"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </div>
                        <Field label={index === 0 ? 'Instructions' : undefined} className="med-instructions">
                          <Input
                            placeholder="e.g. After food, with warm water"
                            value={medicine.instructions}
                            onChange={(event) => updateMedicine(index, 'instructions', event.target.value)}
                            aria-label={`Medicine ${index + 1} instructions`}
                          />
                        </Field>
                      </div>
                    ))}
                    <datalist id="frequency-hints">
                      {FREQUENCY_HINTS.map((hint) => <option key={hint} value={hint} />)}
                    </datalist>
                    <Field label="Advice for the patient" optional>
                      <Textarea
                        rows={2}
                        placeholder="Lifestyle advice, warning signs, when to return…"
                        value={advice}
                        onChange={(event) => setAdvice(event.target.value)}
                      />
                    </Field>
                    <div className="card-actions">
                      <span className="muted small">The patient is notified as soon as a prescription is issued.</span>
                      <Button icon={Pill} onClick={issuePrescription} loading={issuing} disabled={!consultation}>
                        Issue prescription
                      </Button>
                    </div>
                  </div>
                </section>
              </div>

              <aside className="stack consult-aside">
                <PatientSnapshot patient={patient} appointment={appointment} />
                <PastRecords history={history.data} currentAppointmentId={appointmentId} />
              </aside>
            </div>
          </div>
        )}
      </Drawer>

      <Modal
        open={Boolean(revokeTarget)}
        onClose={revoking ? undefined : () => setRevokeTarget(null)}
        title="Revoke prescription"
        subtitle="The prescription stays in the record, marked as revoked."
        icon={AlertTriangle}
        size="sm"
        footer={(
          <>
            <Button variant="secondary" onClick={() => setRevokeTarget(null)} disabled={revoking}>Keep prescription</Button>
            <Button variant="danger" onClick={submitRevoke} loading={revoking}>Revoke prescription</Button>
          </>
        )}
      >
        <Field label="Reason for revoking" hint="Shown to the patient in their records.">
          <Textarea
            rows={3}
            placeholder="e.g. Dosage correction, medicine unavailable, entered in error…"
            value={revokeReason}
            onChange={(event) => setRevokeReason(event.target.value)}
          />
        </Field>
      </Modal>

      <Modal
        open={Boolean(editTarget)}
        onClose={savingEdit ? undefined : () => setEditTarget(null)}
        title="Edit prescription"
        subtitle="Changes are versioned, audited and shown to the patient."
        icon={Pencil}
        size="lg"
        footer={(
          <>
            <Button variant="secondary" onClick={() => setEditTarget(null)} disabled={savingEdit}>Cancel</Button>
            <Button onClick={saveEdit} loading={savingEdit}>Save changes</Button>
          </>
        )}
      >
        {editTarget && (
          <div className="rx-edit-form stack">
            <div className="form-grid form-grid-2">
              <Field label="Diagnosis" optional>
                <Input
                  value={editForm.diagnosis}
                  onChange={(event) => setEditForm((form) => ({ ...form, diagnosis: event.target.value }))}
                  placeholder="Diagnosis recorded for this visit"
                />
              </Field>
              <Field label="Follow-up date" optional>
                <Input
                  type="date"
                  value={editForm.followUpDate}
                  onChange={(event) => setEditForm((form) => ({ ...form, followUpDate: event.target.value }))}
                />
              </Field>
              <Field label="Symptoms" optional className="span-2">
                <Textarea
                  rows={2}
                  value={editForm.symptoms}
                  onChange={(event) => setEditForm((form) => ({ ...form, symptoms: event.target.value }))}
                  placeholder="Symptoms reported by the patient"
                />
              </Field>
              <Field label="Patient age (years)" optional>
                <Input
                  type="number"
                  min="0"
                  max="130"
                  value={editForm.ageYears}
                  onChange={(event) => setEditForm((form) => ({ ...form, ageYears: event.target.value }))}
                  placeholder="e.g. 34"
                />
              </Field>
              <Field label="Patient gender" optional>
                <Select
                  value={editForm.gender}
                  onChange={(event) => setEditForm((form) => ({ ...form, gender: event.target.value }))}
                >
                  <option value="">Not specified</option>
                  {EDIT_GENDERS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </Select>
              </Field>
            </div>

            <div className="rx-builder">
              <div className="rx-builder-head">
                <strong>Medicines</strong>
                <Button variant="secondary" size="sm" icon={Plus} onClick={addEditMedicine}>Add medicine</Button>
              </div>
              {editForm.medicines.map((medicine, index) => (
                <div className="med-row" key={index}>
                  <div className="med-row-index">{index + 1}</div>
                  <div className="med-row-fields">
                    <Field label={index === 0 ? 'Medicine' : undefined}>
                      <Input
                        placeholder="e.g. Paracetamol 500 mg"
                        value={medicine.name}
                        onChange={(event) => updateEditMedicine(index, 'name', event.target.value)}
                        aria-label={`Medicine ${index + 1} name`}
                      />
                    </Field>
                    <Field label={index === 0 ? 'Dosage' : undefined}>
                      <Input
                        placeholder="1 tablet"
                        value={medicine.dosage}
                        onChange={(event) => updateEditMedicine(index, 'dosage', event.target.value)}
                        aria-label={`Medicine ${index + 1} dosage`}
                      />
                    </Field>
                    <Field label={index === 0 ? 'Frequency' : undefined}>
                      <Input
                        placeholder="Twice daily"
                        value={medicine.frequency}
                        onChange={(event) => updateEditMedicine(index, 'frequency', event.target.value)}
                        aria-label={`Medicine ${index + 1} frequency`}
                      />
                    </Field>
                    <Field label={index === 0 ? 'Days' : undefined} className="med-days">
                      <Input
                        type="number"
                        min="1"
                        max="365"
                        placeholder="5"
                        value={medicine.durationDays}
                        onChange={(event) => updateEditMedicine(index, 'durationDays', event.target.value)}
                        aria-label={`Medicine ${index + 1} duration in days`}
                      />
                    </Field>
                    <div className="med-row-remove">
                      <button
                        type="button"
                        className="icon-btn bordered danger-hover"
                        onClick={() => removeEditMedicine(index)}
                        aria-label={`Remove medicine ${index + 1}`}
                        title="Remove medicine"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                  <Field label={index === 0 ? 'Instructions' : undefined} className="med-instructions">
                    <Input
                      placeholder="e.g. After food, with warm water"
                      value={medicine.instructions}
                      onChange={(event) => updateEditMedicine(index, 'instructions', event.target.value)}
                      aria-label={`Medicine ${index + 1} instructions`}
                    />
                  </Field>
                </div>
              ))}
            </div>

            <Field label="Advice for the patient" optional>
              <Textarea
                rows={2}
                value={editForm.advice}
                onChange={(event) => setEditForm((form) => ({ ...form, advice: event.target.value }))}
                placeholder="Lifestyle advice, warning signs, when to return…"
              />
            </Field>
            <Field label="Edit note" optional hint="Stored in the prescription history along with the changed fields.">
              <Input
                value={editForm.note}
                onChange={(event) => setEditForm((form) => ({ ...form, note: event.target.value }))}
                placeholder="e.g. Corrected dosage after follow-up call"
                maxLength={300}
              />
            </Field>
            <p className="muted small">Version {editTarget.version || 1} will become {(editTarget.version || 1) + 1}. Existing text fields can be changed but not cleared.</p>
          </div>
        )}
      </Modal>
    </>
  );
}
