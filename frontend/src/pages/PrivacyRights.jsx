import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle, Check, Download, FileText, LifeBuoy, Lock, ShieldCheck, Trash2, X,
} from 'lucide-react';
import { api, downloadJson } from '../api';
import { useAuth, useToast } from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import { formatDateTime } from '../lib/format';
import {
  Badge, Button, Field, InlineError, Select, Textarea, cx,
} from '../components/ui';

const OPTIONAL_PURPOSES = ['ai_assistant', 'voice_input', 'external_ai'];

const REQUEST_LABEL = {
  export: 'Data export',
  erasure: 'Account erasure',
  correction: 'Correction request',
  consent_withdrawal: 'Consent withdrawal',
};

const REQUEST_TONE = {
  pending: 'amber', processing: 'sky', completed: 'green', rejected: 'rose',
};

const latest = (items, field) => (items || []).reduce((max, item) => {
  const value = new Date(item[field]).getTime();
  return Number.isFinite(value) && value > max ? value : max;
}, 0);

export default function PrivacyRights() {
  const {
    user, refresh, setUser,
  } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const noticeRes = useResource('/privacy/notice');
  const requestsRes = useResource('/privacy/requests?limit=20');
  const notice = noticeRes.data;
  const version = notice?.version;

  const [busy, setBusy] = useState('');
  const [consentError, setConsentError] = useState('');
  const [requestType, setRequestType] = useState('correction');
  const [reason, setReason] = useState('');
  const [eraseConfirmed, setEraseConfirmed] = useState(false);
  const [requestError, setRequestError] = useState('');

  const isPatient = user.role === 'patient';

  const consentRows = useMemo(() => {
    const list = notice?.purposes || [];
    return list.map((purpose) => {
      const acceptedAt = latest(
        (user.consents || []).filter((c) => c.purpose === purpose.id && c.version === version),
        'acceptedAt',
      );
      const withdrawnAt = latest(
        (user.consentWithdrawals || []).filter((w) => w.purpose === purpose.id),
        'withdrawnAt',
      );
      return {
        ...purpose,
        required: purpose.id === 'account_and_care',
        optional: OPTIONAL_PURPOSES.includes(purpose.id),
        active: acceptedAt > 0 && acceptedAt >= withdrawnAt,
        acceptedAt,
        withdrawnAt,
      };
    });
  }, [notice, user.consents, user.consentWithdrawals, version]);

  const acceptConsent = async (purpose) => {
    setConsentError('');
    setBusy(`accept-${purpose.id}`);
    try {
      await api('/privacy/consent', {
        method: 'POST',
        body: { purpose: purpose.id, version, context: 'privacy_settings' },
      });
      await refresh();
      toast.success('Consent saved', `You have consented to: ${purpose.label}.`);
    } catch (err) {
      setConsentError(err.message);
    } finally {
      setBusy('');
    }
  };

  const withdrawConsent = async (purpose) => {
    setConsentError('');
    setBusy(`withdraw-${purpose.id}`);
    try {
      await api('/privacy/consent/withdraw', {
        method: 'POST',
        body: { purpose: purpose.id, note: 'Withdrawn from privacy settings' },
      });
      await refresh();
      toast.success('Consent withdrawn', `Withdrawn: ${purpose.label}. This does not affect processing that already happened.`);
    } catch (err) {
      setConsentError(err.message);
    } finally {
      setBusy('');
    }
  };

  const exportData = async () => {
    setBusy('export');
    try {
      const { data } = await api('/privacy/export');
      const stamp = new Date().toISOString().slice(0, 10);
      downloadJson(data.bundle, `smartclinic-data-export-${stamp}.json`);
      toast.success('Export ready', 'A copy of your account and health data has been downloaded.');
      requestsRes.reload();
    } catch (err) {
      toast.error('Could not export your data', err.message);
    } finally {
      setBusy('');
    }
  };

  const submitRequest = async (event) => {
    event.preventDefault();
    setRequestError('');
    if (requestType === 'erasure' && !eraseConfirmed) {
      setRequestError(isPatient
        ? 'Tick the confirmation box to confirm you want to erase your account.'
        : 'Tick the confirmation box to confirm this erasure request.');
      return;
    }
    if (requestType === 'correction' && !reason.trim()) {
      setRequestError('Describe what needs to be corrected so the team can review it.');
      return;
    }
    setBusy('request');
    try {
      const body = { type: requestType, ...(reason.trim() && { reason: reason.trim() }) };
      const { data } = await api('/privacy/requests', { method: 'POST', body });
      if (requestType === 'erasure' && isPatient) {
        toast.success('Account erased', 'Your account has been anonymised and you have been signed out.');
        setUser(null);
        navigate('/login', { replace: true });
        return;
      }
      if (requestType === 'erasure') {
        toast.success('Erasure request submitted', 'A platform administrator will review the request.');
      } else {
        toast.success('Request submitted', 'The team will review your request and record the outcome.');
      }
      setReason('');
      setEraseConfirmed(false);
      requestsRes.reload();
      refresh();
    } catch (err) {
      setRequestError(err.message);
    } finally {
      setBusy('');
    }
  };

  const requests = requestsRes.data || [];

  return (
    <div className="privacy-page stack-lg">
      <section className="hero">
        <div className="hero-copy">
          <span className="hero-eyebrow"><ShieldCheck size={14} aria-hidden="true" /> Privacy &amp; data rights</span>
          <h1>Your health data, your choices</h1>
          <p>
            Manage optional consents, download a portable copy of your data, ask for corrections or request erasure
            of your account. Clinical and financial records that must be retained by law are kept under a
            pseudonymous identifier. <Link to="/privacy" className="text-link">Read the full privacy notice</Link>.
          </p>
        </div>
      </section>

      {noticeRes.error && !notice && <div className="card card-pad"><InlineError>{noticeRes.error}</InlineError></div>}

      <section className="card card-pad stack">
        <div className="card-head">
          <div className="card-head-title">
            <span className="card-head-icon"><Lock size={17} aria-hidden="true" /></span>
            <div>
              <h3>Consents</h3>
              <p className="card-sub">Versioned consent history is kept for auditing. Optional processing stays off until you opt in.</p>
            </div>
          </div>
        </div>
        {consentError && <InlineError>{consentError}</InlineError>}
        <div className="privacy-consent-list">
          {consentRows.map((purpose) => (
            <div key={purpose.id} className={cx('privacy-consent-row', purpose.active && 'is-active')}>
              <div className="privacy-consent-copy">
                <strong>{purpose.label}</strong>
                <small>
                  {purpose.active
                    ? `Consent active for version ${version}${purpose.acceptedAt ? ` since ${formatDateTime(purpose.acceptedAt)}` : ''}`
                    : purpose.withdrawnAt && purpose.withdrawnAt >= purpose.acceptedAt
                      ? `Withdrawn ${formatDateTime(purpose.withdrawnAt)}`
                      : 'Not granted for the current notice version'}
                </small>
              </div>
              <div className="privacy-consent-actions">
                {purpose.optional && !purpose.active && (
                  <Button
                    size="sm"
                    icon={Check}
                    loading={busy === `accept-${purpose.id}`}
                    disabled={Boolean(busy) || !version}
                    onClick={() => acceptConsent(purpose)}
                  >
                    Allow
                  </Button>
                )}
                {purpose.optional && purpose.active && (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={X}
                    loading={busy === `withdraw-${purpose.id}`}
                    disabled={Boolean(busy)}
                    onClick={() => withdrawConsent(purpose)}
                  >
                    Withdraw
                  </Button>
                )}
                {purpose.required && (
                  <Badge tone={purpose.active ? 'green' : 'amber'} dot>
                    {purpose.active ? 'Accepted' : 'Required at registration'}
                  </Badge>
                )}
              </div>
            </div>
          ))}
        </div>
        <p className="muted small">
          Consent for optional external AI processing is only effective while the operator has configured an external
          provider; with the default rules engine your messages never leave the SmartClinic server.
        </p>
      </section>

      <div className="privacy-columns">
        <section className="card card-pad stack">
          <div className="card-head">
            <div className="card-head-title">
              <span className="card-head-icon"><Download size={17} aria-hidden="true" /></span>
              <div>
                <h3>Download your data</h3>
                <p className="card-sub">A JSON copy of your profile, appointments, consultations, prescriptions, billing records, notifications and AI conversations.</p>
              </div>
            </div>
          </div>
          <div className="card-actions">
            <span className="muted small">The export never includes your password hash or internal security fields.</span>
            <Button icon={Download} loading={busy === 'export'} disabled={Boolean(busy)} onClick={exportData}>
              Export my data
            </Button>
          </div>
        </section>

        <section className="card card-pad stack">
          <div className="card-head">
            <div className="card-head-title">
              <span className="card-head-icon"><LifeBuoy size={17} aria-hidden="true" /></span>
              <div>
                <h3>Grievance officer</h3>
                <p className="card-sub">Contact for privacy questions or complaints.</p>
              </div>
            </div>
          </div>
          {notice ? (
            <div className="privacy-grievance">
              <strong>{notice.grievance.officer}</strong>
              <a href={`mailto:${notice.grievance.email}`} className="text-link">{notice.grievance.email}</a>
              {notice.grievance.phone && <span>{notice.grievance.phone}</span>}
              {notice.grievance.dpoEmail && <span className="muted small">Data protection: {notice.grievance.dpoEmail}</span>}
            </div>
          ) : (
            <p className="muted small">Loading contact details…</p>
          )}
          {notice?.legalReviewStatus && notice.legalReviewStatus !== 'reviewed' && (
            <p className="muted small">
              <AlertTriangle size={13} aria-hidden="true" /> The notice and these contact details are pending review by
              qualified Indian legal counsel.
            </p>
          )}
        </section>
      </div>

      <section className="card card-pad stack">
        <div className="card-head">
          <div className="card-head-title">
            <span className="card-head-icon"><FileText size={17} aria-hidden="true" /></span>
            <div>
              <h3>File a request</h3>
              <p className="card-sub">Correction requests and staff erasure requests are reviewed by a platform administrator and recorded in the audit trail.</p>
            </div>
          </div>
        </div>
        <form className="stack" onSubmit={submitRequest} noValidate>
          <div className="form-grid form-grid-2">
            <Field label="Request type" htmlFor="privacy-request-type">
              <Select
                id="privacy-request-type"
                value={requestType}
                onChange={(event) => { setRequestType(event.target.value); setRequestError(''); setEraseConfirmed(false); }}
              >
                <option value="correction">Correct inaccurate information</option>
                <option value="erasure">Erase my account</option>
              </Select>
            </Field>
            <Field
              label={requestType === 'correction' ? 'What needs to be corrected?' : 'Reason (optional)'}
              htmlFor="privacy-request-reason"
              hint={requestType === 'correction' ? 'Required for correction requests.' : undefined}
            >
              <Textarea
                id="privacy-request-reason"
                rows={2}
                maxLength={500}
                value={reason}
                onChange={(event) => { setReason(event.target.value); setRequestError(''); }}
                placeholder={requestType === 'correction' ? 'e.g. My phone number is recorded as…' : 'Tell us why you are leaving (optional)'}
              />
            </Field>
          </div>

          {requestType === 'erasure' && (
            <div className="privacy-erasure-warning">
              <AlertTriangle size={16} aria-hidden="true" />
              <div>
                <strong>{isPatient ? 'This anonymises your account immediately.' : 'Staff erasure needs administrator approval.'}</strong>
                <p>
                  {isPatient
                    ? 'Your name, email, phone and health profile are removed, upcoming appointments are cancelled, you are signed out everywhere and you can no longer sign in. Completed clinical and billing records remain under a pseudonymous id.'
                    : 'Your request is queued for a platform administrator. When approved your personal details are anonymised and your sessions end; clinical records you authored remain under your pseudonymous id.'}
                </p>
                <label className="checkbox privacy-erase-check">
                  <input
                    type="checkbox"
                    checked={eraseConfirmed}
                    onChange={(event) => { setEraseConfirmed(event.target.checked); setRequestError(''); }}
                  />
                  <span>I understand and want to continue</span>
                </label>
              </div>
            </div>
          )}

          {requestError && <InlineError>{requestError}</InlineError>}

          <div className="card-actions">
            <span className="muted small">Requests are visible to you below and to platform administrators.</span>
            <Button
              type="submit"
              variant={requestType === 'erasure' ? 'danger' : 'primary'}
              icon={requestType === 'erasure' ? Trash2 : FileText}
              loading={busy === 'request'}
              disabled={Boolean(busy) || (requestType === 'erasure' && !eraseConfirmed)}
            >
              {requestType === 'erasure' ? (isPatient ? 'Erase my account now' : 'Submit erasure request') : 'Submit request'}
            </Button>
          </div>
        </form>
      </section>

      <section className="card card-pad stack">
        <div className="card-head">
          <div className="card-head-title">
            <span className="card-head-icon"><FileText size={17} aria-hidden="true" /></span>
            <div>
              <h3>Your requests</h3>
              <p className="card-sub">Recent privacy requests on your account.</p>
            </div>
          </div>
        </div>
        {requestsRes.error && !requestsRes.data && <InlineError>{requestsRes.error}</InlineError>}
        {!requestsRes.loading && requests.length === 0 && (
          <p className="muted small">No privacy requests yet.</p>
        )}
        {requests.length > 0 && (
          <ul className="privacy-request-list">
            {requests.map((item) => (
              <li key={item._id} className="privacy-request-row">
                <div className="privacy-request-head">
                  <strong>{REQUEST_LABEL[item.type] || item.type}</strong>
                  <Badge tone={REQUEST_TONE[item.status] || 'slate'}>{item.status}</Badge>
                  <small className="muted">{formatDateTime(item.createdAt)}</small>
                </div>
                {item.reason && <p>{item.reason}</p>}
                {item.decisionNote && <p className="muted small">Decision: {item.decisionNote}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
