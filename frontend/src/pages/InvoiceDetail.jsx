import { useMemo, useState } from 'react';
import {
  useNavigate, useParams,
} from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, Banknote, Building2, CalendarDays, CheckCircle2, CreditCard,
  Download, FileText, History, IndianRupee, LockKeyhole, Mail, MapPin, Pencil, Phone,
  Receipt, RotateCcw, ShieldCheck, Stethoscope, UserRound, Wallet,
} from 'lucide-react';
import { api, downloadFile } from '../api';
import { useAuth, useRealtime, useToast } from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import {
  ITEM_KIND_LABEL, PAYMENT_METHOD_LABEL, formatDate, formatDateTime, formatINR,
  formatTime, todayStr,
} from '../lib/format';
import RazorpayPayButton from '../components/RazorpayPayButton';
import {
  ConfirmDialog, ErrorState, Skeleton, StatusBadge, Button, Badge, EmptyState,
} from '../components/ui';
import { EditInvoiceModal, RecordPaymentModal, RefundModal } from '../components/BillingBits';

function ItemsTable({ items = [] }) {
  return (
    <div className="invoice-items" role="table" aria-label="Invoice line items">
      <div className="invoice-items-head" role="row">
        <span role="columnheader">Description</span>
        <span role="columnheader" className="invoice-col-qty">Qty</span>
        <span role="columnheader" className="invoice-col-rate">Rate</span>
        <span role="columnheader" className="invoice-col-amount">Amount</span>
      </div>
      {items.map((item, index) => (
        <div className="invoice-item-row" role="row" key={`${item.description}-${index}`}>
          <span role="cell" className="invoice-item-desc">
            <Badge tone={item.kind === 'consultation' ? 'teal' : item.kind === 'medicine' ? 'amber' : item.kind === 'diagnostic' ? 'violet' : 'slate'}>
              {ITEM_KIND_LABEL[item.kind] || item.kind}
            </Badge>
            <strong>{item.description}</strong>
          </span>
          <span role="cell" className="mono invoice-col-qty">{Number(item.quantity)}</span>
          <span role="cell" className="mono invoice-col-rate">{formatINR(item.unitPrice, { decimals: true })}</span>
          <span role="cell" className="mono invoice-col-amount">{formatINR(item.amount, { decimals: true })}</span>
        </div>
      ))}
    </div>
  );
}

function Totals({ invoice }) {
  return (
    <div className="invoice-totals">
      <div><span>Consultation fee</span><strong>{formatINR(invoice.consultationFee, { decimals: true })}</strong></div>
      {invoice.additionalCharges > 0 && (
        <div><span>Additional charges</span><strong>{formatINR(invoice.additionalCharges, { decimals: true })}</strong></div>
      )}
      <div><span>Subtotal</span><strong>{formatINR(invoice.subtotal, { decimals: true })}</strong></div>
      {invoice.discountAmount > 0 && (
        <div className="is-credit">
          <span>Discount{invoice.discountType === 'percent' ? ` (${invoice.discountValue}%)` : ''}</span>
          <strong>− {formatINR(invoice.discountAmount, { decimals: true })}</strong>
        </div>
      )}
      <div>
        <span>Tax{invoice.taxRate ? ` (${invoice.taxRate}%)` : ''}</span>
        <strong>{formatINR(invoice.taxAmount, { decimals: true })}</strong>
      </div>
      <div className="invoice-totals-grand"><span>Total payable</span><strong>{formatINR(invoice.total, { decimals: true })}</strong></div>
      <div className="is-paid"><span>Amount paid</span><strong>− {formatINR(invoice.amountPaid, { decimals: true })}</strong></div>
      <div className={invoice.balanceDue > 0 && invoice.status !== 'refunded' ? 'invoice-totals-balance is-due' : 'invoice-totals-balance'}>
        <span>{invoice.status === 'refunded' ? 'Refunded' : 'Balance due'}</span>
        <strong>{invoice.status === 'refunded' ? formatINR(invoice.amountPaid, { decimals: true }) : formatINR(invoice.balanceDue, { decimals: true })}</strong>
      </div>
    </div>
  );
}

export default function InvoiceDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { tick } = useRealtime();
  const toast = useToast();
  const role = user.role;
  const isStaff = ['receptionist', 'org_admin', 'admin'].includes(role);
  const isPatient = role === 'patient';
  const canRefundRole = ['admin', 'org_admin'].includes(role);

  const invoiceRes = useResource(id ? `/invoices/${id}` : null, { tick });
  const invoice = invoiceRes.data;
  const payments = invoice?.payments || [];

  const [editOpen, setEditOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const [finalizeOpen, setFinalizeOpen] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);

  const unpaid = invoice && invoice.finalized && !['paid', 'refunded'].includes(invoice.status) && invoice.balanceDue > 0;
  const hasSuccessfulPayment = useMemo(() => payments.some((item) => item.status === 'success'), [payments]);
  const canEdit = isStaff && invoice && !invoice.finalized && !payments.some((item) => ['success', 'refunded'].includes(item.status));
  const canFinalize = isStaff && invoice && !invoice.finalized;
  const canRecord = isStaff && invoice && invoice.finalized && !['paid', 'refunded'].includes(invoice.status) && invoice.balanceDue > 0;
  const canRefund = canRefundRole && invoice && invoice.status !== 'refunded' && hasSuccessfulPayment;
  const canPayOnline = invoice && invoice.finalized && !['paid', 'refunded'].includes(invoice.status) && invoice.balanceDue >= 1
    && (isPatient || isStaff);
  const settled = ['paid', 'refunded'].includes(invoice?.status || '');

  const reload = () => invoiceRes.reload();

  const finalize = async () => {
    setFinalizing(true);
    try {
      await api(`/invoices/${invoice._id}/finalize`, { method: 'POST' });
      toast.success('Invoice finalized', `${invoice.invoiceNo} is now locked and the patient has been notified.`);
      setFinalizeOpen(false);
      reload();
    } catch (error) {
      toast.error('Could not finalize the invoice', error.message);
    } finally {
      setFinalizing(false);
    }
  };

  const downloadPdf = async () => {
    setPdfBusy(true);
    try {
      const name = await downloadFile(`/invoices/${invoice._id}/pdf`, `invoice-${invoice.invoiceNo}.pdf`);
      toast.success('Invoice downloaded', name);
    } catch (error) {
      toast.error('Could not download the invoice', error.message);
    } finally {
      setPdfBusy(false);
    }
  };

  if (invoiceRes.loading && !invoice) {
    return (
      <div className="invoice-page stack-lg">
        <div className="card card-pad"><Skeleton style={{ height: 60, borderRadius: 14 }} /></div>
        <div className="card card-pad">
          <Skeleton style={{ width: '40%', height: 26 }} />
          <Skeleton style={{ width: '65%', height: 13, marginTop: 12 }} />
          <Skeleton style={{ height: 180, marginTop: 24, borderRadius: 16 }} />
          <Skeleton style={{ width: '45%', height: 150, marginTop: 20, marginLeft: 'auto', borderRadius: 16 }} />
        </div>
      </div>
    );
  }

  if (invoiceRes.error || !invoice) {
    return (
      <div className="card card-pad">
        {invoiceRes.error ? (
          <ErrorState message={invoiceRes.error} onRetry={invoiceRes.reload} />
        ) : (
          <EmptyState
            icon={Receipt}
            title="Invoice not found"
            description="This invoice may have been removed, or you do not have access to it."
            action={<Button icon={ArrowLeft} onClick={() => navigate('/billing')}>Back to billing</Button>}
          />
        )}
      </div>
    );
  }

  const org = invoice.clinic || {};
  const patient = invoice.patient || {};
  const doctor = invoice.doctor || {};
  const address = [org.address, org.city, org.state, org.pincode].filter(Boolean).join(', ');

  return (
    <div className="invoice-page stack-lg">
      <div className="invoice-topbar">
        <button type="button" className="text-btn back-link" onClick={() => navigate('/billing')}>
          <ArrowLeft size={15} aria-hidden="true" /> Back to billing
        </button>
        <div className="invoice-actions">
          <Button variant="secondary" size="sm" icon={Download} loading={pdfBusy} onClick={downloadPdf}>Download PDF</Button>
          {canEdit && <Button variant="secondary" size="sm" icon={Pencil} onClick={() => setEditOpen(true)}>Edit draft</Button>}
          {canFinalize && <Button size="sm" icon={CheckCircle2} onClick={() => setFinalizeOpen(true)}>Finalize invoice</Button>}
          {canRecord && <Button size="sm" icon={Wallet} onClick={() => setPayOpen(true)}>Record payment</Button>}
          {canRefund && <Button variant="danger" size="sm" icon={RotateCcw} onClick={() => setRefundOpen(true)}>Refund</Button>}
        </div>
      </div>

      {!invoice.finalized && (
        <p className="inline-note is-warn invoice-draft-note" role="status">
          <AlertTriangle size={15} aria-hidden="true" />
          This is a <strong>draft</strong> invoice. {isStaff
            ? 'You can still edit the line items; finalize it to lock the amounts and let the patient pay.'
            : 'It will be payable after the facility finalizes it.'}
        </p>
      )}

      {invoice.status === 'refunded' && (
        <p className="inline-note invoice-refunded-note" role="status">
          <RotateCcw size={15} aria-hidden="true" />
          This invoice was refunded{invoice.refundedAt ? ` on ${formatDateTime(invoice.refundedAt)}` : ''}
          {invoice.refundReason ? ` — ${invoice.refundReason}` : ''}.
        </p>
      )}

      <article className="invoice-doc" aria-label={`Invoice ${invoice.invoiceNo}`}>
        <header className="invoice-doc-head">
          <div className="invoice-org">
            {org.logoUrl ? (
              <img className="org-logo org-logo-lg" src={org.logoUrl} alt={`${org.name || 'Organization'} logo`} />
            ) : (
              <span className="org-logo org-logo-lg is-fallback" aria-hidden="true"><Building2 size={28} /></span>
            )}
            <div className="invoice-org-copy">
              <h2>{org.name || 'Organization'}</h2>
              {address && <p><MapPin size={13} aria-hidden="true" /> {address}</p>}
              <p className="invoice-org-contact">
                {org.phone && <span><Phone size={13} aria-hidden="true" /> {org.phone}</span>}
                {org.email && <span><Mail size={13} aria-hidden="true" /> {org.email}</span>}
              </p>
            </div>
          </div>
          <div className="invoice-doc-title">
            <span className="invoice-word">INVOICE</span>
            <strong className="mono">{invoice.invoiceNo}</strong>
            <StatusBadge status={invoice.status} kind="invoice" />
            {!invoice.finalized && <Badge tone="slate">Draft</Badge>}
          </div>
        </header>

        <div className="invoice-doc-meta">
          <section className="invoice-meta-block">
            <span className="invoice-meta-label"><UserRound size={13} aria-hidden="true" /> Billed to</span>
            <strong>{patient.name || 'Patient'}</strong>
            {patient.phone && <span>{patient.phone}</span>}
            {patient.email && <span>{patient.email}</span>}
            {patient.patientProfile?.dateOfBirth && (
              <span className="muted">Date of birth: {formatDate(patient.patientProfile.dateOfBirth, { weekday: false, year: true })}</span>
            )}
          </section>
          <section className="invoice-meta-block">
            <span className="invoice-meta-label"><Stethoscope size={13} aria-hidden="true" /> Consulting doctor</span>
            <strong>{doctor.user?.name || 'Doctor'}</strong>
            <span>{[doctor.specialization, doctor.qualifications].filter(Boolean).join(' · ')}</span>
            {doctor.registrationNo && <span className="muted">Reg. no. {doctor.registrationNo}</span>}
          </section>
          <section className="invoice-meta-block">
            <span className="invoice-meta-label"><CalendarDays size={13} aria-hidden="true" /> Invoice details</span>
            <span><strong>Issued:</strong> {formatDate(invoice.issuedAt, { weekday: false, year: true })}</span>
            {invoice.dueDate && <span><strong>Due:</strong> {formatDate(invoice.dueDate, { weekday: false, year: true })}</span>}
            {invoice.appointment && (
              <span>
                <strong>Visit:</strong> {formatDate(invoice.appointment.startAt || invoice.appointment.date, { weekday: false })}
                {invoice.appointment.startAt ? `, ${formatTime(invoice.appointment.startAt)}` : ''}
              </span>
            )}
            {invoice.method && <span><strong>Method:</strong> {PAYMENT_METHOD_LABEL[invoice.method] || invoice.method}</span>}
            {invoice.finalized && invoice.finalizedAt && (
              <span className="muted">Finalized {formatDateTime(invoice.finalizedAt)}</span>
            )}
          </section>
        </div>

        <ItemsTable items={invoice.items} />

        <div className="invoice-doc-bottom">
          <div className="invoice-doc-notes">
            {invoice.notes && (
              <>
                <span className="invoice-meta-label"><FileText size={13} aria-hidden="true" /> Notes</span>
                <p>{invoice.notes}</p>
              </>
            )}
            <p className="invoice-thanks"><ShieldCheck size={14} aria-hidden="true" /> Thank you for choosing {org.name || 'us'}. Get well soon!</p>
          </div>
          <Totals invoice={invoice} />
        </div>

        <footer className="invoice-doc-foot">
          <span>This is a computer-generated invoice and does not require a physical signature.</span>
          <span className="mono">{invoice.invoiceNo}</span>
        </footer>
      </article>

      {canPayOnline && (
        <section className="card card-pad invoice-pay-card">
          <div className="card-head">
            <div className="card-head-title">
              <span className="card-head-icon"><CreditCard size={17} aria-hidden="true" /></span>
              <div>
                <h3>Pay online</h3>
                <p className="card-sub">
                  {formatINR(invoice.balanceDue, { decimals: true })} outstanding — pay securely by UPI, card, net banking or wallet via Razorpay.
                </p>
              </div>
            </div>
          </div>
          <div className="invoice-pay-actions">
            <RazorpayPayButton
              invoice={invoice}
              onPaid={(result) => {
                if (!result?.failed) {
                  toast.success('Payment confirmed', 'Your invoice has been updated.');
                  reload();
                }
              }}
            />
            <span className="muted small">
              <LockKeyhole size={13} aria-hidden="true" /> Card and UPI details are handled by Razorpay — SmartClinic never sees them.
            </span>
          </div>
        </section>
      )}

      <section className="card card-pad invoice-payments-card">
        <div className="card-head">
          <div className="card-head-title">
            <span className="card-head-icon"><History size={17} aria-hidden="true" /></span>
            <div>
              <h3>Payment history</h3>
              <p className="card-sub">
                {payments.length
                  ? `${payments.length} payment record${payments.length === 1 ? '' : 's'} on this invoice`
                  : 'No payments have been recorded for this invoice yet.'}
              </p>
            </div>
          </div>
          {canRecord && !canPayOnline && (
            <Button size="sm" icon={Wallet} onClick={() => setPayOpen(true)}>Record payment</Button>
          )}
        </div>
        {payments.length === 0 ? (
          <EmptyState
            compact
            icon={Banknote}
            title={invoice.finalized ? 'Awaiting payment' : 'Finalize to collect payment'}
            description={invoice.finalized
              ? 'Pay online, or at the facility — staff will record cash or card payments here.'
              : 'Draft invoices cannot accept payments until they are finalized.'}
          />
        ) : (
          <ul className="invoice-payment-list">
            {payments.map((payment) => (
              <li key={payment._id} className="invoice-payment-item">
                <span className={`payment-method-icon method-${payment.method}`}>
                  {payment.method === 'cash' ? <Banknote size={17} aria-hidden="true" /> : <CreditCard size={17} aria-hidden="true" />}
                </span>
                <div className="invoice-payment-copy">
                  <strong>
                    {formatINR(payment.amount, { decimals: true })}
                    <span className="muted"> · {PAYMENT_METHOD_LABEL[payment.method] || payment.method}</span>
                  </strong>
                  <small className="muted">
                    {payment.status === 'success' && payment.paidAt && `Paid ${formatDateTime(payment.paidAt)}`}
                    {payment.status === 'pending' && `Started ${formatDateTime(payment.createdAt)} — awaiting gateway confirmation`}
                    {payment.status === 'refunded' && `Refunded${payment.refundedAt ? ` ${formatDateTime(payment.refundedAt)}` : ''}`}
                    {payment.status === 'failed' && `Failed ${formatDateTime(payment.updatedAt || payment.createdAt)}`}
                    {payment.razorpayPaymentId ? ` · Ref ${payment.razorpayPaymentId}` : ''}
                  </small>
                  {payment.notes && <small className="payment-history-note">{payment.notes}</small>}
                  {payment.refundReason && <small className="payment-history-note">Refund reason: {payment.refundReason}</small>}
                  {payment.failureReason && <small className="payment-history-note is-error">{payment.failureReason}</small>}
                </div>
                <StatusBadge status={payment.status} kind="payment" />
              </li>
            ))}
          </ul>
        )}
        {invoice.finalized && !settled && (
          <p className="invoice-pay-at-facility muted small">
            <IndianRupee size={13} aria-hidden="true" /> You can also pay in cash or by card at the facility reception — staff will record it against this invoice.
          </p>
        )}
      </section>

      <EditInvoiceModal
        open={editOpen}
        invoice={invoice}
        onClose={() => setEditOpen(false)}
        onDone={() => { setEditOpen(false); reload(); }}
      />
      <RecordPaymentModal
        open={payOpen}
        invoice={invoice}
        onClose={() => setPayOpen(false)}
        onDone={() => { setPayOpen(false); reload(); }}
      />
      <RefundModal
        open={refundOpen}
        invoice={invoice}
        onClose={() => setRefundOpen(false)}
        onDone={() => { setRefundOpen(false); reload(); }}
      />
      <ConfirmDialog
        open={finalizeOpen}
        title="Finalize this invoice?"
        message={`Once finalized, ${invoice.invoiceNo} is locked — line items, discount and tax can no longer be changed. The patient will be notified that ${formatINR(invoice.total, { decimals: true })} is ready to pay.`}
        confirmLabel="Finalize invoice"
        tone="primary"
        icon={LockKeyhole}
        loading={finalizing}
        onConfirm={finalize}
        onClose={() => setFinalizeOpen(false)}
      />
    </div>
  );
}
