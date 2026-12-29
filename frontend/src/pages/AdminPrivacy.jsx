import { useState } from 'react';
import {
  Check, RefreshCw, ShieldCheck, X,
} from 'lucide-react';
import { api } from '../api';
import { useToast } from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import { formatDateTime } from '../lib/format';
import {
  Badge, Button, EmptyState, ErrorState, Input, Segmented, Spinner,
} from '../components/ui';

const REQUEST_LABEL = {
  export: 'Data export',
  erasure: 'Account erasure',
  correction: 'Correction request',
  consent_withdrawal: 'Consent withdrawal',
};

const REQUEST_TONE = {
  pending: 'amber', processing: 'sky', completed: 'green', rejected: 'rose',
};

const NEXT_STATUS = {
  pending: ['processing', 'completed', 'rejected'],
  processing: ['completed', 'rejected'],
  completed: ['rejected'],
  rejected: ['pending'],
};

export default function AdminPrivacy() {
  const toast = useToast();
  const [statusFilter, setStatusFilter] = useState('');
  const requestsRes = useResource(`/admin/privacy-requests?limit=50${statusFilter ? `&status=${statusFilter}` : ''}`);
  const items = requestsRes.data || [];
  const [drafts, setDrafts] = useState({});
  const [savingId, setSavingId] = useState('');

  const draftFor = (item) => drafts[item._id] || {
    status: NEXT_STATUS[item.status]?.[0] || item.status,
    decisionNote: '',
  };

  const setDraft = (id, patch) => setDrafts((current) => ({
    ...current,
    [id]: { ...(current[id] || {}), ...patch },
  }));

  const update = async (item) => {
    const draft = draftFor(item);
    if (!draft.status) return;
    setSavingId(item._id);
    try {
      await api(`/admin/privacy-requests/${item._id}`, {
        method: 'PATCH',
        body: { status: draft.status, ...(draft.decisionNote?.trim() ? { decisionNote: draft.decisionNote.trim() } : {}) },
      });
      toast.success(
        'Request updated',
        draft.status === 'completed' && item.type === 'erasure'
          ? 'The account has been anonymised and its sessions were ended.'
          : `Marked as ${draft.status}.`,
      );
      setDrafts((current) => {
        const next = { ...current };
        delete next[item._id];
        return next;
      });
      requestsRes.reload();
    } catch (err) {
      toast.error('Could not update the request', err.message);
    } finally {
      setSavingId('');
    }
  };

  return (
    <div className="stack-lg">
      <section className="hero">
        <div className="hero-copy">
          <span className="hero-eyebrow"><ShieldCheck size={14} aria-hidden="true" /> Data-subject rights</span>
          <h1>Privacy requests</h1>
          <p>
            Review correction, erasure and consent-withdrawal requests raised by users. Patient self-erasure is completed
            immediately; staff erasure requests are executed here when you mark them completed.
          </p>
        </div>
      </section>

      <section className="card card-pad stack">
        <div className="card-head">
          <div className="card-head-title">
            <span className="card-head-icon"><ShieldCheck size={17} aria-hidden="true" /></span>
            <div>
              <h3>Requests</h3>
              <p className="card-sub">Every decision is written to the audit trail.</p>
            </div>
          </div>
          <div className="privacy-admin-controls">
            <Segmented
              ariaLabel="Filter by status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: '', label: 'All' },
                { value: 'pending', label: 'Pending' },
                { value: 'processing', label: 'Processing' },
                { value: 'completed', label: 'Completed' },
                { value: 'rejected', label: 'Rejected' },
              ]}
            />
            <Button variant="secondary" size="sm" icon={RefreshCw} onClick={requestsRes.reload}>Refresh</Button>
          </div>
        </div>

        {requestsRes.loading && !requestsRes.data && (
          <div className="card-pad" role="status"><Spinner size={18} /> Loading requests…</div>
        )}
        {requestsRes.error && !requestsRes.data && <ErrorState message={requestsRes.error} onRetry={requestsRes.reload} compact />}
        {!requestsRes.loading && requestsRes.data && items.length === 0 && (
          <EmptyState icon={ShieldCheck} title="No privacy requests" message="Requests raised from the privacy settings page will appear here." />
        )}
        {items.length > 0 && (
          <div className="privacy-admin-list">
            {items.map((item) => {
              const draft = draftFor(item);
              const owner = item.user || {};
              const options = NEXT_STATUS[item.status] || [item.status];
              return (
                <article key={item._id} className="privacy-admin-row">
                  <header>
                    <div>
                      <strong>{REQUEST_LABEL[item.type] || item.type}</strong>
                      <Badge tone={REQUEST_TONE[item.status] || 'slate'}>{item.status}</Badge>
                    </div>
                    <small className="muted">{formatDateTime(item.createdAt)}</small>
                  </header>
                  <p className="muted small">
                    {owner.name || 'Unknown user'}{owner.email ? ` · ${owner.email}` : ''}{owner.role ? ` · ${owner.role}` : ''}
                  </p>
                  {item.reason && <p><strong>Reason:</strong> {item.reason}</p>}
                  {item.decisionNote && <p className="muted small"><strong>Decision note:</strong> {item.decisionNote}</p>}
                  {(Boolean(drafts[item._id]) || (item.status !== 'completed' && item.status !== 'rejected')) && (
                    <div className="privacy-admin-form">
                      <label className="sr-only" htmlFor={`status-${item._id}`}>New status</label>
                      <select
                        id={`status-${item._id}`}
                        className="select"
                        value={draft.status || options[0]}
                        onChange={(event) => setDraft(item._id, { status: event.target.value })}
                      >
                        {options.map((status) => <option key={status} value={status}>{status}</option>)}
                      </select>
                      <Input
                        aria-label="Decision note"
                        placeholder="Decision note (optional)"
                        value={draft.decisionNote || ''}
                        maxLength={500}
                        onChange={(event) => setDraft(item._id, { decisionNote: event.target.value })}
                      />
                      <Button
                        size="sm"
                        icon={draft.status === 'rejected' ? X : Check}
                        loading={savingId === item._id}
                        onClick={() => update(item)}
                      >
                        Update
                      </Button>
                    </div>
                  )}
                  {item.status === 'rejected' && !drafts[item._id] && (
                    <div className="privacy-admin-form">
                      <Button size="sm" variant="secondary" onClick={() => setDraft(item._id, { status: 'pending' })}>
                        Reopen
                      </Button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
