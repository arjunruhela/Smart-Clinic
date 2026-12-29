import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight, ArrowUpRight, Banknote, CalendarDays, CircleDollarSign, CreditCard, Download,
  FilePlus2, Filter, IndianRupee, Receipt, RefreshCw, Search, ShieldCheck, Stethoscope,
  TrendingUp, Wallet, X,
} from 'lucide-react';
import { downloadFile } from '../api';
import { useAuth, useRealtime, useToast } from '../context/AppProviders';
import { useDebounced, useResource } from '../hooks/useResource';
import {
  MONTHS, PAYMENT_METHOD_LABEL, formatDate, formatDateTime, formatINR, invoiceStatusMeta,
  todayStr, addDays,
} from '../lib/format';
import { NewInvoiceModal } from '../components/BillingBits';
import { BarChart, TrendChart } from '../components/charts';
import {
  Avatar, Badge, Button, EmptyState, ErrorState, Field, Input, Pagination, Segmented,
  Select, Skeleton, SkeletonRows, StatCard, StatusBadge, cx,
} from '../components/ui';

const MANUAL_METHOD_FILTERS = ['cash', 'card', 'upi', 'netbanking', 'wallet', 'razorpay', 'other'];
const STATUS_FILTERS = ['pending', 'partially_paid', 'paid', 'failed', 'refunded'];

function DoctorName({ doctor }) {
  if (!doctor) return <span className="muted">—</span>;
  return (
    <span className="invoice-person">
      <strong>{doctor.user?.name || 'Doctor'}</strong>
      <small className="muted">{doctor.specialization}</small>
    </span>
  );
}

function PatientName({ patient, you }) {
  if (!patient) return <span className="muted">—</span>;
  return (
    <span className="invoice-person">
      <strong>{patient.name}{you ? ' (you)' : ''}</strong>
      <small className="muted">{patient.phone || patient.email || ''}</small>
    </span>
  );
}

function InvoiceRow({ invoice, staff, isPatient, onOpen, onPdf, pdfBusy }) {
  return (
    <li className="invoice-row">
      <button type="button" className="invoice-row-main" onClick={() => onOpen(invoice._id)}>
        <span className="invoice-no">
          <span className="invoice-no-icon"><Receipt size={16} aria-hidden="true" /></span>
          <span>
            <strong className="mono">{invoice.invoiceNo}</strong>
            <small className="muted">Issued {formatDate(invoice.issuedAt, { weekday: false, year: true })}</small>
          </span>
        </span>
        {staff ? <PatientName patient={invoice.patient} /> : (
          <span className="invoice-person">
            <small className="muted">Doctor</small>
            <strong>{invoice.doctor?.user?.name || 'Doctor'}</strong>
          </span>
        )}
        {staff && (
          <span className="invoice-person invoice-col-doctor">
            <strong>{invoice.doctor?.user?.name || 'Doctor'}</strong>
            <small className="muted">{invoice.doctor?.specialization}</small>
          </span>
        )}
        <span className="invoice-amounts">
          <strong>{formatINR(invoice.total, { decimals: true })}</strong>
          <small className="muted">
            {invoice.balanceDue > 0 && invoice.status !== 'refunded'
              ? `${formatINR(invoice.balanceDue, { decimals: true })} due`
              : (invoice.status === 'refunded' ? 'Refunded' : 'Settled')}
          </small>
        </span>
      </button>
      <div className="invoice-row-side">
        <StatusBadge status={invoice.status} kind="invoice" />
        {!invoice.finalized && <Badge tone="slate">Draft</Badge>}
        <button
          type="button"
          className="icon-btn bordered"
          onClick={() => onPdf(invoice)}
          disabled={pdfBusy === invoice._id}
          title="Download PDF"
          aria-label={`Download invoice ${invoice.invoiceNo} as PDF`}
        >
          <Download size={16} className={pdfBusy === invoice._id ? 'spin' : undefined} />
        </button>
        <button type="button" className="icon-btn bordered" onClick={() => onOpen(invoice._id)} aria-label={`Open invoice ${invoice.invoiceNo}`}>
          <ArrowRight size={16} />
        </button>
      </div>
    </li>
  );
}

function ReportsPanel({ reports, loading, error, onReload, role, clinics }) {
  const navigate = useNavigate();
  const [from, setFrom] = useState(addDays(todayStr(), -29));
  const [to, setTo] = useState(todayStr());
  const [clinicId, setClinicId] = useState('');
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  if (clinicId) params.set('clinicId', clinicId);
  const report = useResource(`/billing/reports?${params.toString()}`);

  const data = report.data;
  const s = data?.summary;
  const trend = useMemo(
    () => (data?.dailyTrend || []).map((row) => ({
      date: row.date,
      total: row.collected,
      completed: row.refunded,
    })),
    [data],
  );
  const methodData = useMemo(
    () => (data?.byMethod || []).map((row) => ({
      label: PAYMENT_METHOD_LABEL[row.method] || row.method,
      value: row.amount,
      count: row.count,
    })),
    [data],
  );

  return (
    <div className="stack-lg">
      <section className="card toolbar-card">
        <div className="toolbar-row">
          <div className="toolbar-filters invoice-filters">
            <Field label="From" className="filter-field">
              <Input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} aria-label="Report from date" />
            </Field>
            <Field label="To" className="filter-field">
              <Input type="date" value={to} min={from} max={todayStr()} onChange={(event) => setTo(event.target.value)} aria-label="Report to date" />
            </Field>
            {role === 'admin' && clinics?.length > 0 && (
              <Field label="Organization" className="filter-field filter-field-wide">
                <Select value={clinicId} onChange={(event) => setClinicId(event.target.value)} aria-label="Filter report by organization">
                  <option value="">All organizations</option>
                  {clinics.map((clinic) => (
                    <option key={clinic._id} value={clinic._id}>{clinic.name}</option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
          <Button variant="secondary" size="sm" icon={RefreshCw} className={cx(report.refreshing && 'is-spinning')} onClick={report.reload}>
            Refresh
          </Button>
        </div>
        {from && to && from > to && (
          <p className="inline-note is-warn"><X size={14} aria-hidden="true" /> The start date is after the end date, so no report can be built.</p>
        )}
      </section>

      {report.error && !data ? (
        <div className="card card-pad"><ErrorState message={report.error} onRetry={report.reload} /></div>
      ) : report.loading && !data ? (
        <>
          <div className="stat-grid stat-grid-4">
            {[0, 1, 2, 3].map((item) => <div className="card card-pad" key={item}><Skeleton style={{ height: 70, borderRadius: 14 }} /></div>)}
          </div>
          <div className="card card-pad"><Skeleton style={{ height: 220, borderRadius: 16 }} /></div>
        </>
      ) : data ? (
        <>
          <div className="report-range muted small">
            <CalendarDays size={14} aria-hidden="true" /> Showing {formatDate(data.range.from, { weekday: false, year: true })} to {formatDate(data.range.to, { weekday: false, year: true })} · time zone {data.range.timezone}
          </div>
          <div className="stat-grid stat-grid-4">
            <StatCard icon={IndianRupee} label="Revenue collected" value={s.revenueCollected} prefix="₹" tone="green" hint={`${s.paymentsReceived} payment${s.paymentsReceived === 1 ? '' : 's'} in range`} />
            <StatCard icon={Receipt} label="Invoiced in range" value={s.invoicedTotal} prefix="₹" tone="teal" hint={`${s.invoicedInRange} invoice${s.invoicedInRange === 1 ? '' : 's'} issued`} />
            <StatCard icon={CircleDollarSign} label="Outstanding dues" value={s.outstandingAmount} prefix="₹" tone="amber" hint={`${s.outstandingInvoices} open invoice${s.outstandingInvoices === 1 ? '' : 's'} (all time)`} />
            <StatCard icon={CreditCard} label="Refunded" value={s.refundedAmount} prefix="₹" tone="violet" hint={`${s.refunds} refund${s.refunds === 1 ? '' : 's'} in range`} />
          </div>

          <div className="report-grid">
            <section className="card card-pad chart-card report-trend">
              <div className="card-head">
                <div className="card-head-title">
                  <span className="card-head-icon"><TrendingUp size={17} aria-hidden="true" /></span>
                  <div>
                    <h3>Collections &amp; refunds</h3>
                    <p className="card-sub">Money collected each day alongside refunds recorded.</p>
                  </div>
                </div>
              </div>
              <TrendChart data={trend} height={220} emptyLabel="No billing activity in this period yet" />
            </section>

            <section className="card card-pad chart-card">
              <div className="card-head">
                <div className="card-head-title">
                  <span className="card-head-icon"><Wallet size={17} aria-hidden="true" /></span>
                  <div>
                    <h3>By payment method</h3>
                    <p className="card-sub">How patients chose to pay.</p>
                  </div>
                </div>
              </div>
              {methodData.length ? (
                <BarChart
                  data={methodData}
                  tone="teal"
                  height={190}
                  formatValue={(value) => formatINR(value)}
                  emptyLabel="No payments collected yet"
                />
              ) : (
                <EmptyState compact icon={Wallet} title="No payments collected in this range" description="Try a wider date range." />
              )}
            </section>
          </div>

          <div className="report-grid">
            <section className="card card-pad">
              <div className="card-head">
                <div className="card-head-title">
                  <span className="card-head-icon"><Stethoscope size={17} aria-hidden="true" /></span>
                  <div>
                    <h3>Revenue by doctor</h3>
                    <p className="card-sub">Invoiced, collected and outstanding per consulting doctor.</p>
                  </div>
                </div>
              </div>
              {data.byDoctor?.length ? (
                <div className="report-table" role="table" aria-label="Revenue by doctor">
                  <div className="report-table-head" role="row">
                    <span role="columnheader">Doctor</span>
                    <span role="columnheader">Invoices</span>
                    <span role="columnheader">Invoiced</span>
                    <span role="columnheader">Collected</span>
                    <span role="columnheader">Outstanding</span>
                  </div>
                  {data.byDoctor.map((row) => (
                    <div className="report-table-row" role="row" key={row.doctorId}>
                      <span role="cell" className="report-doctor">
                        <strong>{row.name}</strong>
                        <small className="muted">{row.specialization}</small>
                      </span>
                      <span role="cell" className="mono">{row.invoices}</span>
                      <span role="cell" className="mono">{formatINR(row.invoiced, { decimals: true })}</span>
                      <span role="cell" className="mono report-pos">{formatINR(row.collected, { decimals: true })}</span>
                      <span role="cell" className="mono report-due">{formatINR(row.outstanding, { decimals: true })}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState compact icon={Stethoscope} title="No invoices in this range" description="Revenue by doctor appears once invoices are issued." />
              )}
            </section>

            <section className="card card-pad">
              <div className="card-head">
                <div className="card-head-title">
                  <span className="card-head-icon"><Banknote size={17} aria-hidden="true" /></span>
                  <div>
                    <h3>Recent payments</h3>
                    <p className="card-sub">Latest settled or refunded payments.</p>
                  </div>
                </div>
              </div>
              {data.recentPayments?.length ? (
                <ul className="mini-payment-list">
                  {data.recentPayments.map((payment) => (
                    <li key={payment._id}>
                      <span className="mini-payment-dot" aria-hidden="true" />
                      <div className="mini-payment-copy">
                        <strong>{payment.patient?.name || 'Patient'}</strong>
                        <small className="muted">
                          {payment.invoice?.invoiceNo || 'Invoice'} · {PAYMENT_METHOD_LABEL[payment.method] || payment.method} · {formatDate(payment.paidAt || payment.createdAt, { weekday: false })}
                        </small>
                      </div>
                      <div className="mini-payment-amount">
                        <strong>{formatINR(payment.amount, { decimals: true })}</strong>
                        <StatusBadge status={payment.status} kind="payment" />
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState compact icon={Banknote} title="No payments yet" description="Cash and online payments will appear here." />
              )}
            </section>
          </div>

          <section className="card card-pad">
            <div className="card-head">
              <div className="card-head-title">
                <span className="card-head-icon"><Receipt size={17} aria-hidden="true" /></span>
                <div>
                  <h3>Invoice status snapshot</h3>
                  <p className="card-sub">All invoices across every date, grouped by status.</p>
                </div>
              </div>
              <Button variant="ghost" size="sm" onClick={() => navigate('/billing')}>Back to invoices <ArrowUpRight size={14} aria-hidden="true" /></Button>
            </div>
            <div className="status-snapshot">
              {STATUS_FILTERS.map((status) => (
                <div className={cx('status-snapshot-item', `snapshot-${status}`)} key={status}>
                  <StatusBadge status={status} kind="invoice" />
                  <strong>{s.invoiceStatusCounts?.[status] ?? 0}</strong>
                  <small className="muted">invoice{(s.invoiceStatusCounts?.[status] ?? 0) === 1 ? '' : 's'}</small>
                </div>
              ))}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}

export default function Billing() {
  const { user } = useAuth();
  const { tick } = useRealtime();
  const toast = useToast();
  const navigate = useNavigate();
  const role = user.role;
  const isPatient = role === 'patient';
  const isStaff = ['receptionist', 'org_admin', 'admin'].includes(role);
  const canSeePayments = isStaff || isPatient;

  const [tab, setTab] = useState('invoices');
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [scope, setScope] = useState('all');
  const [qInput, setQInput] = useState('');
  const q = useDebounced(qInput.trim(), 350);
  const [doctorId, setDoctorId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [payPage, setPayPage] = useState(1);
  const [payStatus, setPayStatus] = useState('');
  const [payMethod, setPayMethod] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [pdfBusy, setPdfBusy] = useState('');

  const doctorsRes = useResource(isStaff ? '/doctors?limit=100' : null, { tick });
  const doctors = useMemo(
    () => [...(doctorsRes.data || [])].sort((a, b) => (a.user?.name || '').localeCompare(b.user?.name || '')),
    [doctorsRes.data],
  );
  const clinicsRes = useResource(role === 'admin' ? '/clinics?limit=100' : null);
  const clinics = useMemo(
    () => (clinicsRes.data || []).filter((clinic) => clinic.approvalStatus === 'approved'),
    [clinicsRes.data],
  );

  const invoiceParams = new URLSearchParams();
  invoiceParams.set('page', String(page));
  invoiceParams.set('limit', '9');
  if (status) invoiceParams.set('status', status);
  if (scope === 'pending') invoiceParams.set('scope', 'pending');
  if (isStaff && q.length >= 2) invoiceParams.set('q', q);
  if (isStaff && doctorId) invoiceParams.set('doctorId', doctorId);
  if (from) invoiceParams.set('from', from);
  if (to) invoiceParams.set('to', to);
  const invoicesRes = useResource(tab === 'invoices' ? `/invoices?${invoiceParams.toString()}` : null, { tick });
  const invoices = invoicesRes.data || [];

  const pendingRes = useResource('/invoices?scope=pending&limit=100', { tick });
  const pendingList = pendingRes.data || [];
  const pendingTotal = pendingList.reduce((sum, item) => sum + (Number(item.balanceDue) || 0), 0);

  const paymentParams = new URLSearchParams();
  paymentParams.set('page', String(payPage));
  paymentParams.set('limit', '10');
  if (payStatus) paymentParams.set('status', payStatus);
  if (payMethod) paymentParams.set('method', payMethod);
  const paymentsRes = useResource(tab === 'payments' && canSeePayments ? `/payments?${paymentParams.toString()}` : null, { tick });
  const payments = paymentsRes.data || [];

  const reportRes = useResource(tab === 'reports' && isStaff ? '/billing/reports' : null, { tick });
  const reportsSummary = reportRes.data?.summary;

  const hasInvoiceFilters = Boolean(status || scope === 'pending' || q || doctorId || from || to);
  const clearInvoiceFilters = () => {
    setStatus('');
    setScope('all');
    setQInput('');
    setDoctorId('');
    setFrom('');
    setTo('');
    setPage(1);
  };

  const downloadPdf = async (invoice) => {
    setPdfBusy(invoice._id);
    try {
      const name = await downloadFile(`/invoices/${invoice._id}/pdf`, `invoice-${invoice.invoiceNo}.pdf`);
      toast.success('Invoice downloaded', name);
    } catch (error) {
      toast.error('Could not download the invoice', error.message);
    } finally {
      setPdfBusy('');
    }
  };

  const tabs = [
    { value: 'invoices', label: 'Invoices', icon: Receipt },
    ...(canSeePayments ? [{ value: 'payments', label: 'Payment history', icon: Wallet }] : []),
    ...(isStaff ? [{ value: 'reports', label: 'Reports', icon: TrendingUp }] : []),
  ];

  return (
    <div className="billing-page stack-lg">
      <section className="card billing-hero">
        <div className="billing-hero-copy">
          <span className="eyebrow"><Receipt size={13} aria-hidden="true" /> Billing &amp; payments</span>
          <h2>{isPatient ? 'Your bills, payments and receipts' : role === 'doctor' ? 'Invoices for your consultations' : 'Invoices, collections and financial reports'}</h2>
          <p>
            {isPatient
              ? 'Review every invoice from your visits, settle dues online or at the facility, and download PDF receipts.'
              : role === 'doctor'
                ? 'See every invoice raised for your consultations and what has been settled.'
                : 'Create and finalize invoices, record cash and online payments, issue refunds and track collections.'}
          </p>
          <div className="billing-hero-actions">
            {isStaff && (
              <Button icon={FilePlus2} onClick={() => setNewOpen(true)}>New invoice</Button>
            )}
            {isPatient && pendingList.length > 0 && (
              <Button icon={Wallet} onClick={() => { setTab('invoices'); setScope('pending'); setStatus(''); setPage(1); }}>
                View pending bills ({pendingList.length})
              </Button>
            )}
            <Button variant="secondary" icon={Download} onClick={() => downloadPdf(invoices[0] || pendingList[0])} disabled={!invoices[0] && !pendingList[0]}>
              Download latest PDF
            </Button>
          </div>
        </div>
        <div className="billing-hero-side">
          <div className="billing-balance-card">
            <span className="billing-balance-label"><CircleDollarSign size={15} aria-hidden="true" /> Outstanding balance</span>
            <strong>{formatINR(pendingTotal, { decimals: true })}</strong>
            <small className="muted">
              {pendingList.length
                ? `${pendingList.length} open invoice${pendingList.length === 1 ? '' : 's'} awaiting payment`
                : 'Nothing pending — you are all settled'}
            </small>
            {reportsSummary && (
              <span className="billing-balance-extra">
                <ShieldCheck size={13} aria-hidden="true" /> Collected in the last 30 days: {formatINR(reportsSummary.revenueCollected)}
              </span>
            )}
          </div>
        </div>
      </section>

      <div className="billing-tabs">
        <Segmented ariaLabel="Billing sections" value={tab} onChange={setTab} options={tabs} />
      </div>

      {tab === 'invoices' && (
        <div className="stack-lg">
          <section className="card toolbar-card">
            <div className="toolbar-row">
              <div className="toolbar-filters invoice-filters">
                {isStaff && (
                  <Field label="Search" className="filter-field filter-field-wide">
                    <div className="input-icon">
                      <Search size={15} aria-hidden="true" />
                      <Input
                        value={qInput}
                        onChange={(event) => { setQInput(event.target.value); setPage(1); }}
                        placeholder="Invoice number or patient name…"
                        aria-label="Search invoices"
                      />
                    </div>
                  </Field>
                )}
                <Field label="Status" className="filter-field">
                  <Select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} aria-label="Filter by invoice status">
                    <option value="">Any status</option>
                    {STATUS_FILTERS.map((item) => (
                      <option key={item} value={item}>{invoiceStatusMeta[item]?.label || item}</option>
                    ))}
                  </Select>
                </Field>
                {isStaff && (
                  <Field label="Doctor" className="filter-field filter-field-wide">
                    <Select value={doctorId} onChange={(event) => { setDoctorId(event.target.value); setPage(1); }} aria-label="Filter by doctor">
                      <option value="">All doctors</option>
                      {doctors.map((doctor) => (
                        <option key={doctor._id} value={doctor._id}>{doctor.user?.name || 'Doctor'} · {doctor.specialization}</option>
                      ))}
                    </Select>
                  </Field>
                )}
                <Field label="From" className="filter-field">
                  <Input type="date" value={from} max={to || undefined} onChange={(event) => { setFrom(event.target.value); setPage(1); }} aria-label="Invoices from date" />
                </Field>
                <Field label="To" className="filter-field">
                  <Input type="date" value={to} min={from || undefined} onChange={(event) => { setTo(event.target.value); setPage(1); }} aria-label="Invoices to date" />
                </Field>
              </div>
              <div className="invoice-filter-actions">
                <Button
                  variant={scope === 'pending' ? 'primary' : 'secondary'}
                  size="sm"
                  icon={CircleDollarSign}
                  onClick={() => { setScope(scope === 'pending' ? 'all' : 'pending'); setPage(1); }}
                >
                  {scope === 'pending' ? 'Showing pending bills' : 'Pending bills only'}
                </Button>
                {hasInvoiceFilters && (
                  <Button variant="ghost" size="sm" icon={X} onClick={clearInvoiceFilters}>Clear</Button>
                )}
              </div>
            </div>
            {invoicesRes.meta && !invoicesRes.error && (
              <div className="toolbar-sub">
                <Filter size={14} aria-hidden="true" />
                <span>
                  <strong>{invoicesRes.meta.total}</strong> invoice{invoicesRes.meta.total === 1 ? '' : 's'}
                  {scope === 'pending' ? ' with a balance due' : ''} found
                </span>
              </div>
            )}
          </section>

          {invoicesRes.error && !invoicesRes.data ? (
            <div className="card card-pad"><ErrorState message={invoicesRes.error} onRetry={invoicesRes.reload} /></div>
          ) : invoicesRes.loading && !invoicesRes.data ? (
            <div className="card card-pad"><SkeletonRows rows={6} /></div>
          ) : invoices.length === 0 ? (
            <div className="card card-pad">
              <EmptyState
                icon={Receipt}
                title={hasInvoiceFilters ? 'No invoices match these filters' : (isPatient ? 'No invoices yet' : 'No invoices yet')}
                description={hasInvoiceFilters
                  ? 'Try clearing a filter or widening the date range.'
                  : (isPatient
                    ? 'After a visit, your consultation invoice will appear here with options to pay online or at the facility.'
                    : 'Create the first invoice for a consultation, then finalize it to collect payment.')}
                action={hasInvoiceFilters ? (
                  <Button variant="secondary" icon={X} onClick={clearInvoiceFilters}>Clear filters</Button>
                ) : (isStaff ? <Button icon={FilePlus2} onClick={() => setNewOpen(true)}>New invoice</Button> : null)}
              />
            </div>
          ) : (
            <div className={cx('card invoice-list-card', invoicesRes.refreshing && 'is-refreshing')}>
              <div className="invoice-list-head" aria-hidden="true">
                <span>Invoice</span>
                {isStaff ? <span>Patient</span> : <span>Doctor</span>}
                {isStaff && <span>Doctor</span>}
                <span>Amount</span>
                <span>Status</span>
              </div>
              <ul className="invoice-list">
                {invoices.map((invoice) => (
                  <InvoiceRow
                    key={invoice._id}
                    invoice={invoice}
                    staff={isStaff}
                    isPatient={isPatient}
                    onOpen={(id) => navigate(`/billing/${id}`)}
                    onPdf={downloadPdf}
                    pdfBusy={pdfBusy}
                  />
                ))}
              </ul>
              {invoicesRes.meta && invoicesRes.meta.total > invoicesRes.meta.limit && (
                <div className="invoice-list-foot">
                  <Pagination meta={invoicesRes.meta} onPage={setPage} loading={invoicesRes.refreshing} />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'payments' && canSeePayments && (
        <div className="stack-lg">
          <section className="card toolbar-card">
            <div className="toolbar-row">
              <div className="toolbar-filters invoice-filters">
                <Field label="Payment status" className="filter-field">
                  <Select value={payStatus} onChange={(event) => { setPayStatus(event.target.value); setPayPage(1); }} aria-label="Filter by payment status">
                    <option value="">Any status</option>
                    {['success', 'pending', 'failed', 'refunded'].map((item) => (
                      <option key={item} value={item}>{item[0].toUpperCase() + item.slice(1)}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Method" className="filter-field">
                  <Select value={payMethod} onChange={(event) => { setPayMethod(event.target.value); setPayPage(1); }} aria-label="Filter by payment method">
                    <option value="">Any method</option>
                    {MANUAL_METHOD_FILTERS.map((item) => (
                      <option key={item} value={item}>{PAYMENT_METHOD_LABEL[item] || item}</option>
                    ))}
                  </Select>
                </Field>
                {(payStatus || payMethod) && (
                  <Button variant="ghost" size="sm" icon={X} onClick={() => { setPayStatus(''); setPayMethod(''); setPayPage(1); }}>Clear</Button>
                )}
              </div>
            </div>
            {paymentsRes.meta && !paymentsRes.error && (
              <div className="toolbar-sub">
                <Banknote size={14} aria-hidden="true" />
                <span><strong>{paymentsRes.meta.total}</strong> payment record{paymentsRes.meta.total === 1 ? '' : 's'}</span>
              </div>
            )}
          </section>

          {paymentsRes.error && !paymentsRes.data ? (
            <div className="card card-pad"><ErrorState message={paymentsRes.error} onRetry={paymentsRes.reload} /></div>
          ) : paymentsRes.loading && !paymentsRes.data ? (
            <div className="card card-pad"><SkeletonRows rows={6} /></div>
          ) : payments.length === 0 ? (
            <div className="card card-pad">
              <EmptyState
                icon={Banknote}
                title="No payments recorded yet"
                description="Cash, card, UPI and online payments will show up here with their receipt details."
              />
            </div>
          ) : (
            <div className={cx('card invoice-list-card', paymentsRes.refreshing && 'is-refreshing')}>
              <ul className="payment-history-list">
                {payments.map((payment) => (
                  <li className="payment-history-row" key={payment._id}>
                    <span className={`payment-method-icon method-${payment.method}`}>
                      {payment.method === 'cash' ? <Banknote size={17} aria-hidden="true" /> : <CreditCard size={17} aria-hidden="true" />}
                    </span>
                    <div className="payment-history-copy">
                      <strong>
                        {formatINR(payment.amount, { decimals: true })}
                        <span className="muted"> · {PAYMENT_METHOD_LABEL[payment.method] || payment.method}</span>
                      </strong>
                      <small className="muted">
                        {payment.invoice?.invoiceNo || 'Invoice'}
                        {isStaff ? ` · ${payment.patient?.name || 'Patient'}` : ''}
                        {payment.status === 'success' || payment.status === 'refunded'
                          ? ` · ${formatDateTime(payment.paidAt || payment.createdAt)}`
                          : ` · started ${formatDateTime(payment.createdAt)}`}
                      </small>
                      {payment.notes && <small className="payment-history-note">{payment.notes}</small>}
                      {payment.failureReason && <small className="payment-history-note is-error">{payment.failureReason}</small>}
                    </div>
                    <div className="payment-history-side">
                      <StatusBadge status={payment.status} kind="payment" />
                      {payment.invoice?._id && (
                        <button type="button" className="text-btn" onClick={() => navigate(`/billing/${payment.invoice._id}`)}>
                          Invoice <ArrowRight size={13} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              {paymentsRes.meta && paymentsRes.meta.total > paymentsRes.meta.limit && (
                <div className="invoice-list-foot">
                  <Pagination meta={paymentsRes.meta} onPage={setPayPage} loading={paymentsRes.refreshing} />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'reports' && isStaff && (
        <ReportsPanel clinics={clinics} role={role} />
      )}

      {isStaff && (
        <NewInvoiceModal
          open={newOpen}
          onClose={() => setNewOpen(false)}
          onCreated={(invoice) => {
            setNewOpen(false);
            setTab('invoices');
            invoicesRes.reload();
            pendingRes.reload();
            if (invoice?._id) navigate(`/billing/${invoice._id}`);
          }}
        />
      )}
    </div>
  );
}
