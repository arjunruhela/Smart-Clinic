import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2, FilePlus2, Pencil, Plus, ReceiptIndianRupee, RotateCcw, Trash2, Wallet,
} from 'lucide-react';
import { api } from '../api';
import { useToast } from '../context/AppProviders';
import { useDebounced, useResource } from '../hooks/useResource';
import {
  MANUAL_METHODS, PAYMENT_METHOD_LABEL, formatINR, todayStr,
} from '../lib/format';
import {
  Button, Field, InlineError, Input, Modal, Select, Textarea,
} from './ui';

export const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

export const blankItem = (kind = 'service', description = '', unitPrice = '') => ({
  kind, description, quantity: 1, unitPrice,
});

export const draftFromInvoice = (invoice) => ({
  items: (invoice?.items || []).map((item) => ({
    kind: item.kind || 'service',
    description: item.description || '',
    quantity: item.quantity ?? 1,
    unitPrice: item.unitPrice ?? '',
  })),
  discountType: invoice?.discountType || 'amount',
  discountValue: invoice?.discountValue ?? 0,
  taxRate: invoice?.taxRate ?? 0,
  notes: invoice?.notes || '',
  dueDate: invoice?.dueDate ? String(invoice.dueDate).slice(0, 10) : '',
});

/** Mirrors the server-side totals calculation so the user sees the payable amount before saving. */
export function previewTotals({ items, discountType, discountValue, taxRate }) {
  const normalized = (items || [])
    .map((item) => {
      const quantity = Number(item.quantity) || 0;
      const unitPrice = Number(item.unitPrice) || 0;
      return { ...item, quantity, unitPrice, amount: round2(quantity * unitPrice) };
    })
    .filter((item) => item.description.trim() || item.unitPrice > 0);
  const subtotal = round2(normalized.reduce((sum, item) => sum + item.amount, 0));
  const consultationFee = round2(normalized
    .filter((item) => item.kind === 'consultation')
    .reduce((sum, item) => sum + item.amount, 0));
  const discountNumber = Number(discountValue) || 0;
  const discountAmount = round2(discountType === 'percent'
    ? (subtotal * Math.min(Math.max(discountNumber, 0), 100)) / 100
    : Math.min(Math.max(discountNumber, 0), subtotal));
  const rate = Math.min(Math.max(Number(taxRate) || 0, 0), 100);
  const taxable = round2(subtotal - discountAmount);
  const taxAmount = round2((taxable * rate) / 100);
  const total = round2(taxable + taxAmount);
  return {
    items: normalized,
    subtotal,
    consultationFee,
    additionalCharges: round2(subtotal - consultationFee),
    discountAmount,
    taxAmount,
    total,
  };
}

/** Turns the editable draft into the strict API payload. */
export function draftPayload(draft) {
  return {
    items: (draft.items || [])
      .map((item) => ({
        kind: item.kind || 'other',
        description: String(item.description || '').trim(),
        quantity: Number(item.quantity) || 0,
        unitPrice: Number(item.unitPrice),
      }))
      .filter((item) => item.description || Number.isFinite(item.unitPrice)),
    discountType: draft.discountType === 'percent' ? 'percent' : 'amount',
    discountValue: Number(draft.discountValue) || 0,
    taxRate: Number(draft.taxRate) || 0,
    notes: String(draft.notes || '').trim(),
    ...(draft.dueDate && { dueDate: draft.dueDate }),
  };
}

export function validateDraft(draft) {
  const rows = (draft.items || []).map((item) => ({
    description: String(item.description || '').trim(),
    quantity: Number(item.quantity),
    unitPrice: Number(item.unitPrice),
  }));
  if (!rows.length) return 'Add at least one line item.';
  if (rows.length > 30) return 'An invoice can have at most 30 line items.';
  for (const [index, row] of rows.entries()) {
    if (!row.description) return `Line ${index + 1} needs a description.`;
    if (row.description.length > 200) return `Line ${index + 1} description is too long.`;
    if (!Number.isFinite(row.quantity) || row.quantity <= 0 || row.quantity > 1000) return `Line ${index + 1} needs a quantity between 0.01 and 1000.`;
    if (!Number.isFinite(row.unitPrice) || row.unitPrice < 0 || row.unitPrice > 10000000) return `Line ${index + 1} needs a valid unit price.`;
  }
  const discount = Number(draft.discountValue) || 0;
  const totals = previewTotals(draft);
  if (discount < 0) return 'Discount cannot be negative.';
  if (draft.discountType === 'percent' && discount > 100) return 'Percentage discount cannot exceed 100%.';
  if (draft.discountType !== 'percent' && discount > totals.subtotal + 0.005) return 'Discount cannot exceed the subtotal.';
  const tax = Number(draft.taxRate) || 0;
  if (tax < 0 || tax > 100) return 'Tax rate must be between 0 and 100%.';
  return '';
}

export function InvoiceItemsEditor({ items, onChange }) {
  const update = (index, key, value) => {
    onChange(items.map((row, rowIndex) => (rowIndex === index ? { ...row, [key]: value } : row)));
  };
  const remove = (index) => onChange(items.filter((_, rowIndex) => rowIndex !== index));
  const add = () => onChange([...items, blankItem('service', '', '')]);

  return (
    <div className="invoice-items-editor">
      <div className="invoice-item-row invoice-item-head" aria-hidden="true">
        <span>Type</span>
        <span>Description</span>
        <span>Qty</span>
        <span>Unit price</span>
        <span>Amount</span>
        <span />
      </div>
      {items.map((item, index) => {
        const amount = (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0);
        return (
          <div className="invoice-item-row" key={index}>
            <Select
              value={item.kind}
              aria-label={`Item ${index + 1} type`}
              onChange={(event) => update(index, 'kind', event.target.value)}
            >
              {ITEM_KIND_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </Select>
            <Input
              value={item.description}
              aria-label={`Item ${index + 1} description`}
              placeholder="e.g. Consultation - General Medicine"
              maxLength={200}
              onChange={(event) => update(index, 'description', event.target.value)}
            />
            <Input
              type="number"
              min="0.01"
              max="1000"
              step="1"
              value={item.quantity}
              aria-label={`Item ${index + 1} quantity`}
              onChange={(event) => update(index, 'quantity', event.target.value)}
            />
            <Input
              type="number"
              min="0"
              max="10000000"
              step="0.01"
              value={item.unitPrice}
              aria-label={`Item ${index + 1} unit price`}
              placeholder="0"
              onChange={(event) => update(index, 'unitPrice', event.target.value)}
            />
            <span className="invoice-item-amount">{formatINR(amount, { decimals: true })}</span>
            <button
              type="button"
              className="icon-btn invoice-item-remove"
              aria-label={`Remove line ${index + 1}`}
              title="Remove line"
              disabled={items.length <= 1}
              onClick={() => remove(index)}
            >
              <Trash2 size={16} />
            </button>
          </div>
        );
      })}
      <Button variant="secondary" size="sm" icon={Plus} onClick={add} disabled={items.length >= 30}>
        Add line item
      </Button>
    </div>
  );
}

export function InvoiceDraftFields({ draft, onChange }) {
  const totals = previewTotals(draft);
  const set = (key, value) => onChange({ ...draft, [key]: value });
  return (
    <div className="stack">
      <InvoiceItemsEditor items={draft.items} onChange={(items) => set('items', items)} />

      <div className="form-grid form-grid-4">
        <label className="field">
          <span className="field-label">Discount type</span>
          <Select value={draft.discountType} onChange={(event) => set('discountType', event.target.value)}>
            <option value="amount">Flat amount (INR)</option>
            <option value="percent">Percentage (%)</option>
          </Select>
        </label>
        <label className="field">
          <span className="field-label">Discount value</span>
          <Input
            type="number"
            min="0"
            step="0.01"
            value={draft.discountValue}
            onChange={(event) => set('discountValue', event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Tax rate (%)</span>
          <Input
            type="number"
            min="0"
            max="100"
            step="0.01"
            value={draft.taxRate}
            onChange={(event) => set('taxRate', event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Due date <small>optional</small></span>
          <Input type="date" value={draft.dueDate} onChange={(event) => set('dueDate', event.target.value)} />
        </label>
      </div>

      <label className="field">
        <span className="field-label">Notes for the patient <small>optional</small></span>
        <Input
          value={draft.notes}
          maxLength={1000}
          placeholder="e.g. Follow-up review charges included"
          onChange={(event) => set('notes', event.target.value)}
        />
      </label>

      <div className="invoice-totals invoice-totals-preview">
        <div><span>Subtotal</span><strong>{formatINR(totals.subtotal, { decimals: true })}</strong></div>
        <div><span>Discount</span><strong>- {formatINR(totals.discountAmount, { decimals: true })}</strong></div>
        <div><span>Tax</span><strong>{formatINR(totals.taxAmount, { decimals: true })}</strong></div>
        <div className="invoice-totals-grand"><span>Payable</span><strong>{formatINR(totals.total, { decimals: true })}</strong></div>
      </div>
    </div>
  );
}

const newKey = () => {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `key-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

const doctorNameOf = (doctor) => doctor?.user?.name || doctor?.name || 'Doctor';

/* ------------------------------ New invoice modal ------------------------------ */

export function NewInvoiceModal({
  open, onClose, onCreated, defaultPatient = null, defaultDoctorId = '',
}) {
  const toast = useToast();
  const [patientQuery, setPatientQuery] = useState('');
  const debouncedQuery = useDebounced(patientQuery.trim(), 300);
  const [patient, setPatient] = useState(null);
  const [doctorId, setDoctorId] = useState(defaultDoctorId);
  const [draft, setDraft] = useState({
    items: [blankItem('consultation', '', '')],
    discountType: 'amount', discountValue: 0, taxRate: 0, notes: '', dueDate: '',
  });
  const [finalize, setFinalize] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const searchPath = open && debouncedQuery.length >= 2 && !patient
    ? `/patients?q=${encodeURIComponent(debouncedQuery)}&limit=8`
    : null;
  const patients = useResource(searchPath);
  const doctorsRes = useResource(open ? '/doctors?limit=100' : null);
  const doctors = useMemo(
    () => [...(doctorsRes.data || [])].sort((a, b) => doctorNameOf(a).localeCompare(doctorNameOf(b))),
    [doctorsRes.data],
  );

  useEffect(() => {
    if (!open) return;
    setPatientQuery('');
    setPatient(defaultPatient);
    setDoctorId(defaultDoctorId || '');
    setDraft({
      items: [blankItem('consultation', '', '')],
      discountType: 'amount', discountValue: 0, taxRate: 0, notes: '', dueDate: '',
    });
    setFinalize(true);
    setError('');
    setSaving(false);
  }, [open, defaultPatient, defaultDoctorId]);

  const doctor = doctors.find((item) => item._id === doctorId) || null;

  const chooseDoctor = (id) => {
    setDoctorId(id);
    const picked = doctors.find((item) => item._id === id);
    if (!picked) return;
    setDraft((current) => {
      const items = [...current.items];
      const first = items[0];
      if (first && first.kind === 'consultation' && !String(first.description || '').trim() && !Number(first.unitPrice)) {
        items[0] = {
          ...first,
          description: `Consultation - ${picked.specialization}`,
          unitPrice: picked.consultationFee ?? '',
        };
      }
      return { ...current, items };
    });
  };

  const submit = async () => {
    setError('');
    if (!patient) { setError('Choose the patient this invoice is for.'); return; }
    if (!doctorId) { setError('Choose the consulting doctor.'); return; }
    const invalid = validateDraft(draft);
    if (invalid) { setError(invalid); return; }
    const payload = draftPayload(draft);
    setSaving(true);
    try {
      const { data } = await api('/invoices', {
        method: 'POST',
        body: {
          patientId: patient._id,
          doctorId,
          ...payload,
          ...(payload.notes ? { notes: payload.notes } : {}),
          ...(payload.dueDate ? { dueDate: payload.dueDate } : {}),
          finalize,
        },
      });
      toast.success(
        finalize ? 'Invoice created and finalized' : 'Draft invoice created',
        `${data.invoiceNo} for ${formatINR(data.total)} is ready.`,
      );
      onCreated?.(data);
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
      title="New invoice"
      subtitle="Build the bill from line items, then finalize it so the patient can pay."
      icon={FilePlus2}
      size="xl"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button icon={CheckCircle2} loading={saving} onClick={submit}>
            {finalize ? 'Create & finalize invoice' : 'Save draft'}
          </Button>
        </>
      )}
    >
      <div className="stack">
        {error && <InlineError>{error}</InlineError>}

        <div className="form-grid form-grid-2">
          <div className="field">
            <span className="field-label">Patient</span>
            {patient ? (
              <div className="billing-picked">
                <div>
                  <strong>{patient.name}</strong>
                  <small className="muted">
                    {[patient.phone, patient.email].filter(Boolean).join(' · ') || 'No contact on file'}
                  </small>
                </div>
                <Button variant="ghost" size="sm" onClick={() => { setPatient(null); setPatientQuery(''); }}>Change</Button>
              </div>
            ) : (
              <>
                <Input
                  value={patientQuery}
                  onChange={(event) => setPatientQuery(event.target.value)}
                  placeholder="Search patient by name or phone…"
                  aria-label="Search patient by name or phone"
                  autoComplete="off"
                />
                {debouncedQuery.length >= 2 && (
                  <div className="billing-pick-list">
                    {patients.loading && !patients.data ? (
                      <span className="muted small billing-pick-note">Searching patients…</span>
                    ) : patients.error ? (
                      <span className="muted small billing-pick-note">{patients.error}</span>
                    ) : (patients.data || []).length === 0 ? (
                      <span className="muted small billing-pick-note">
                        No patients match “{debouncedQuery}”. Ask the front desk to register them first.
                      </span>
                    ) : (patients.data || []).map((item) => (
                      <button
                        key={item._id}
                        type="button"
                        className="billing-pick"
                        onClick={() => { setPatient(item); setPatientQuery(''); }}
                      >
                        <strong>{item.name}</strong>
                        <small>{[item.phone, item.email].filter(Boolean).join(' · ')}</small>
                      </button>
                    ))}
                  </div>
                )}
                {debouncedQuery.length < 2 && (
                  <span className="field-hint">Type at least 2 characters of the patient&apos;s name or phone.</span>
                )}
              </>
            )}
          </div>

          <Field label="Doctor" hint={doctor?.clinic?.name ? `Practises at ${doctor.clinic.name}` : undefined}>
            <Select value={doctorId} onChange={(event) => chooseDoctor(event.target.value)} aria-label="Doctor">
              <option value="">{doctorsRes.loading ? 'Loading doctors…' : 'Select consulting doctor'}</option>
              {doctors.map((item) => (
                <option key={item._id} value={item._id}>
                  {doctorNameOf(item)} · {item.specialization}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <InvoiceDraftFields draft={draft} onChange={setDraft} />

        <div className="form-grid form-grid-2">
          <Field label="Due date" optional htmlFor="invoice-due">
            <Input
              id="invoice-due"
              type="date"
              min={todayStr()}
              value={draft.dueDate}
              onChange={(event) => setDraft((current) => ({ ...current, dueDate: event.target.value }))}
            />
          </Field>
          <div className="field">
            <span className="field-label">After saving</span>
            <label className="checkbox billing-finalize-toggle">
              <input type="checkbox" checked={finalize} onChange={(event) => setFinalize(event.target.checked)} />
              <span>Finalize immediately (locks the invoice and notifies the patient)</span>
            </label>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* --------------------------- Record payment modal --------------------------- */

export function RecordPaymentModal({
  open, invoice, onClose, onDone,
}) {
  const toast = useToast();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const keyRef = useRef('');

  const balance = Number(invoice?.balanceDue || 0);

  useEffect(() => {
    if (!open) return;
    setAmount(balance > 0 ? String(balance) : '');
    setMethod('cash');
    setNotes('');
    setError('');
    setSaving(false);
    keyRef.current = newKey();
  }, [open, invoice?._id, balance]);

  const submit = async () => {
    setError('');
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) { setError('Enter an amount greater than zero.'); return; }
    if (value > balance + 0.005) { setError(`Amount cannot exceed the balance due (${formatINR(balance, { decimals: true })}).`); return; }
    setSaving(true);
    try {
      const { data } = await api(`/invoices/${invoice._id}/payments`, {
        method: 'POST',
        body: {
          amount: Math.round(value * 100) / 100,
          method,
          ...(notes.trim() && { notes: notes.trim() }),
          idempotencyKey: keyRef.current,
        },
      });
      toast.success(
        'Payment recorded',
        `${formatINR(data.payment?.amount ?? value)} collected via ${PAYMENT_METHOD_LABEL[method] || method}.`,
      );
      onDone?.(data);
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
      title="Record payment"
      subtitle={invoice ? `${invoice.invoiceNo} · balance ${formatINR(balance, { decimals: true })}` : ''}
      icon={Wallet}
      size="md"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button icon={Wallet} loading={saving} onClick={submit}>Record payment</Button>
        </>
      )}
    >
      <div className="stack">
        {error && <InlineError>{error}</InlineError>}
        <div className="form-grid form-grid-2">
          <Field label="Amount (INR)" hint={`Balance due ${formatINR(balance, { decimals: true })}`}>
            <Input
              type="number"
              min="0.01"
              step="0.01"
              max={balance}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              autoFocus
            />
          </Field>
          <Field label="Payment method">
            <Select value={method} onChange={(event) => setMethod(event.target.value)}>
              {MANUAL_METHODS.map((item) => (
                <option key={item} value={item}>{PAYMENT_METHOD_LABEL[item] || item}</option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="billing-quick-amounts">
          <Button variant="secondary" size="sm" onClick={() => setAmount(String(balance))}>Full balance</Button>
          <Button variant="secondary" size="sm" onClick={() => setAmount(String(Math.round((balance / 2) * 100) / 100))}>Half</Button>
          <span className="muted small">Partial payments are welcome — the invoice stays open until the balance is cleared.</span>
        </div>
        <Field label="Reference / note" optional>
          <Input
            value={notes}
            maxLength={500}
            placeholder="e.g. Cash receipt #1042"
            onChange={(event) => setNotes(event.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

/* -------------------------------- Refund modal ------------------------------- */

export function RefundModal({
  open, invoice, onClose, onDone,
}) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setReason('');
    setError('');
    setSaving(false);
  }, [open, invoice?._id]);

  const submit = async () => {
    setError('');
    setSaving(true);
    try {
      const { data } = await api(`/invoices/${invoice._id}/refund`, {
        method: 'POST',
        body: reason.trim() ? { reason: reason.trim() } : {},
      });
      toast.success('Refund recorded', `${formatINR(invoice.amountPaid)} was marked as refunded for ${invoice.invoiceNo}.`);
      onDone?.(data);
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
      title="Refund invoice"
      subtitle={invoice ? `${invoice.invoiceNo} · paid ${formatINR(invoice.amountPaid, { decimals: true })}` : ''}
      icon={RotateCcw}
      size="sm"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Keep invoice</Button>
          <Button variant="danger" loading={saving} onClick={submit}>Record refund</Button>
        </>
      )}
    >
      <div className="stack">
        {error && <InlineError>{error}</InlineError>}
        <p className="muted small">
          Every recorded payment on this invoice will be marked as refunded and the invoice will be closed.
          Online refunds to the original payment method must be issued from your Razorpay dashboard; this records the refund in SmartClinic.
        </p>
        <Field label="Reason" optional>
          <Textarea
            rows={3}
            maxLength={300}
            value={reason}
            placeholder="e.g. Duplicate charge, visit cancelled…"
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

/* ------------------------------ Edit invoice modal ----------------------------- */

export function EditInvoiceModal({
  open, invoice, onClose, onDone,
}) {
  const toast = useToast();
  const [draft, setDraft] = useState(() => draftFromInvoice(invoice));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !invoice) return;
    setDraft(draftFromInvoice(invoice));
    setError('');
    setSaving(false);
  }, [open, invoice]);

  const submit = async () => {
    setError('');
    const invalid = validateDraft(draft);
    if (invalid) { setError(invalid); return; }
    setSaving(true);
    try {
      const { data } = await api(`/invoices/${invoice._id}`, { method: 'PATCH', body: draftPayload(draft) });
      toast.success('Draft updated', `New total is ${formatINR(data.total, { decimals: true })}.`);
      onDone?.(data);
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
      title="Edit draft invoice"
      subtitle={invoice ? `${invoice.invoiceNo} · draft invoices stay editable until finalized` : ''}
      icon={Pencil}
      size="xl"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button icon={ReceiptIndianRupee} loading={saving} onClick={submit}>Save changes</Button>
        </>
      )}
    >
      <div className="stack">
        {error && <InlineError>{error}</InlineError>}
        <InvoiceDraftFields draft={draft} onChange={setDraft} />
        {invoice?.finalized && (
          <p className="inline-note">Finalized invoices are locked and can no longer be edited.</p>
        )}
      </div>
    </Modal>
  );
}
