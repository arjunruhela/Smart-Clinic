import { useEffect, useState } from 'react';
import {
  CalendarClock, CalendarDays, ChevronLeft, ChevronRight, XCircle,
} from 'lucide-react';
import { api } from '../api';
import { useRealtime, useToast } from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import {
  addDays, formatDateTime, relativeDay, todayStr,
} from '../lib/format';
import { SlotPicker } from './SlotPicker';
import {
  Button, Field, Modal, Select, Skeleton, Textarea, cx,
} from './ui';

export function DateNav({ value, onChange }) {
  const today = todayStr();
  const move = (delta) => onChange(addDays(value, delta));
  return (
    <div className="date-nav">
      <button type="button" className="icon-btn bordered" onClick={() => move(-1)} aria-label="Previous day">
        <ChevronLeft size={18} />
      </button>
      <label className="date-nav-field">
        <CalendarDays size={16} aria-hidden="true" />
        <input
          type="date"
          value={value}
          onChange={(event) => event.target.value && onChange(event.target.value)}
          aria-label="Choose date"
        />
      </label>
      <button type="button" className="icon-btn bordered" onClick={() => move(1)} aria-label="Next day">
        <ChevronRight size={18} />
      </button>
      <span className="date-nav-relative">{relativeDay(value)}</span>
      {value !== today && (
        <Button variant="ghost" size="sm" onClick={() => onChange(today)}>Today</Button>
      )}
    </div>
  );
}

export function DoctorSelect({
  doctors, value, onChange, placeholder = 'Select a doctor', id, disabled,
}) {
  return (
    <Select id={id} value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled}>
      {placeholder != null && <option value="">{placeholder}</option>}
      {(doctors || []).map((doctor) => (
        <option key={doctor._id} value={doctor._id}>
          {doctor.user?.name}{doctor.specialization ? ` · ${doctor.specialization}` : ''}
        </option>
      ))}
    </Select>
  );
}

export function QueueToken({ appointmentId, compact = false }) {
  const { tick } = useRealtime();
  const { data, error } = useResource(`/appointments/${appointmentId}/queue-position`, { tick });

  if (error) {
    return (
      <div className={cx('queue-token', 'is-muted', compact && 'is-compact')}>
        <div className="token-copy">
          <strong>You are checked in</strong>
          <span>Your live queue position will appear here shortly.</span>
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className={cx('queue-token', compact && 'is-compact')} aria-hidden="true">
        <Skeleton style={{ width: 58, height: 52, borderRadius: 14 }} />
        <div className="token-copy" style={{ flex: 1 }}>
          <Skeleton style={{ width: 150, height: 13 }} />
          <Skeleton style={{ width: 110, height: 11, marginTop: 8 }} />
        </div>
      </div>
    );
  }

  const { position, estimatedWait } = data;
  return (
    <div className={cx('queue-token', compact && 'is-compact')} role="status">
      <div className="token-number">
        <small>{compact ? 'Token' : 'Your token'}</small>
        <b>{String(position).padStart(2, '0')}</b>
      </div>
      <div className="token-copy">
        <strong>{position === 1 ? "You're next in line" : `${position - 1} ${position - 1 === 1 ? 'person' : 'people'} ahead of you`}</strong>
        <span>Estimated wait: about {estimatedWait.label}</span>
        {!compact && <small>{estimatedWait.disclaimer}</small>}
      </div>
      <span className="token-pulse" aria-hidden="true" />
    </div>
  );
}

export function RescheduleModal({
  open, appointment, onClose, onDone,
}) {
  const toast = useToast();
  const { tick } = useRealtime();
  const [selected, setSelected] = useState(null);
  const [saving, setSaving] = useState(false);
  const doctorId = appointment?.doctor?._id || appointment?.doctor || '';
  const doctorName = appointment?.doctor?.user?.name || 'your doctor';

  useEffect(() => {
    if (open) {
      setSelected(null);
      setSaving(false);
    }
  }, [open, appointment?._id]);

  const submit = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      await api(`/appointments/${appointment._id}/reschedule`, { method: 'PATCH', body: { startAt: selected } });
      toast.success('Appointment rescheduled', `New time: ${formatDateTime(selected)} with ${doctorName}.`);
      onDone?.();
      onClose?.();
    } catch (error) {
      toast.error('Could not reschedule', error.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? undefined : onClose}
      title="Reschedule appointment"
      subtitle={`Choose a new time with ${doctorName}`}
      icon={CalendarClock}
      size="lg"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Keep current time</Button>
          <Button onClick={submit} disabled={!selected} loading={saving}>
            {selected ? `Move to ${formatDateTime(selected)}` : 'Pick a new time'}
          </Button>
        </>
      )}
    >
      {appointment && (
        <SlotPicker
          doctorId={doctorId}
          value={selected}
          onSelect={setSelected}
          tick={tick}
        />
      )}
    </Modal>
  );
}

export function CancelModal({
  open, appointment, onClose, onDone, title = 'Cancel appointment',
}) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setReason('');
      setSaving(false);
    }
  }, [open, appointment?._id]);

  const submit = async () => {
    setSaving(true);
    try {
      await api(`/appointments/${appointment._id}/cancel`, {
        method: 'POST',
        body: reason.trim() ? { reason: reason.trim() } : {},
      });
      toast.success('Appointment cancelled', 'The time slot has been released.');
      onDone?.();
      onClose?.();
    } catch (error) {
      toast.error('Could not cancel appointment', error.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? undefined : onClose}
      title={title}
      subtitle="This frees the time slot for other patients."
      icon={XCircle}
      size="sm"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Keep appointment</Button>
          <Button variant="danger" onClick={submit} loading={saving}>Cancel appointment</Button>
        </>
      )}
    >
      <Field label="Reason for cancelling" optional hint="Shared with the clinic team to help them plan better.">
        <Textarea
          rows={3}
          maxLength={300}
          placeholder="e.g. Schedule conflict, feeling better, rescheduling for next week…"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </Field>
    </Modal>
  );
}
