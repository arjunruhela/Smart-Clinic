import { useMemo, useState } from 'react';
import {
  BadgeCheck, Building2, CalendarDays, CheckCircle2, ChevronRight, Clock3, Globe, Hospital,
  Mail, MapPin, Phone, RefreshCw, Search, ShieldCheck, UserRound, X, XCircle,
} from 'lucide-react';
import { api } from '../api';
import { useRealtime, useToast } from '../context/AppProviders';
import { useDebounced, useResource } from '../hooks/useResource';
import {
  ORG_TYPE_LABEL, ORG_TYPE_OPTIONS, formatDateTime, timeAgo,
} from '../lib/format';
import {
  Badge, Button, ConfirmDialog, Drawer, EmptyState, ErrorState, Field, Input, Modal,
  Pagination, Segmented, Select, Skeleton, SkeletonRows, StatusBadge, Textarea, cx,
} from '../components/ui';

const STATUS_OPTIONS = [
  { value: '', label: 'All' },
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
];

// Only https:// links and inline image data URLs are rendered from organization-supplied data.
const safeWebsite = (value) => (/^https:\/\/[^\s]+$/i.test(String(value || '')) ? String(value) : '');
const safeLogo = (value) => {
  const text = String(value || '');
  return /^https:\/\/[^\s]+$/i.test(text) || /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(text);
};

function OrgAvatar({ org, size = 'md' }) {
  if (safeLogo(org.logoUrl)) {
    return <img className={`org-logo org-logo-${size}`} src={org.logoUrl} alt="" loading="lazy" />;
  }
  return (
    <span className={cx('org-logo', `org-logo-${size}`, 'is-fallback')} aria-hidden="true">
      {org.type === 'hospital' ? <Hospital size={size === 'lg' ? 28 : 21} /> : <Building2 size={size === 'lg' ? 28 : 21} />}
    </span>
  );
}

function OrgDetailDrawer({ orgId, onClose, onApprove, onReject, actionBusy }) {
  const detail = useResource(orgId ? `/organizations/${orgId}` : null);
  const org = detail.data;
  const owner = org?.owner;
  return (
    <Drawer
      open={Boolean(orgId)}
      onClose={actionBusy ? undefined : onClose}
      width={720}
      title={org?.name || 'Organization'}
      subtitle={org ? `${ORG_TYPE_LABEL[org.type] || org.type} · ${org.city}, ${org.state || 'India'}` : 'Loading organization…'}
      footer={org ? (
        <>
          <Button variant="ghost" onClick={onClose} disabled={Boolean(actionBusy)}>Close</Button>
          {org.approvalStatus !== 'rejected' && (
            <Button
              variant="secondary"
              icon={XCircle}
              loading={actionBusy === `${org._id}:rejected`}
              disabled={Boolean(actionBusy)}
              onClick={() => onReject(org)}
            >
              {org.approvalStatus === 'approved' ? 'Revoke & reject' : 'Reject'}
            </Button>
          )}
          {org.approvalStatus !== 'approved' && (
            <Button
              icon={CheckCircle2}
              loading={actionBusy === `${org._id}:approved`}
              disabled={Boolean(actionBusy)}
              onClick={() => onApprove(org)}
            >
              {org.approvalStatus === 'rejected' ? 'Approve after all' : 'Approve organization'}
            </Button>
          )}
        </>
      ) : null}
    >
      {detail.loading && !org ? (
        <div className="stack">
          <Skeleton style={{ height: 110, borderRadius: 18 }} />
          <Skeleton style={{ height: 170, borderRadius: 18 }} />
          <Skeleton style={{ height: 150, borderRadius: 18 }} />
        </div>
      ) : detail.error && !org ? (
        <ErrorState message={detail.error} onRetry={detail.reload} />
      ) : org ? (
        <div className="stack-lg">
          <section className="org-detail-hero">
            <OrgAvatar org={org} size="lg" />
            <div className="org-detail-hero-copy">
              <div className="chip-row">
                <StatusBadge status={org.approvalStatus} kind="org" />
                <Badge tone="teal">{ORG_TYPE_LABEL[org.type] || org.type}</Badge>
                {org.isActive === false && <Badge tone="rose">Disabled</Badge>}
              </div>
              <h3>{org.name}</h3>
              {org.description && <p>{org.description}</p>}
            </div>
          </section>

          {org.approvalStatus === 'rejected' && org.rejectionReason && (
            <p className="inline-note is-error"><XCircle size={15} aria-hidden="true" /> Rejected: {org.rejectionReason}</p>
          )}

          <section className="org-facts">
            <div>
              <span className="org-fact-icon"><MapPin size={16} aria-hidden="true" /></span>
              <div><small>Address</small><strong>{[org.address, org.city, org.state, org.pincode].filter(Boolean).join(', ')}</strong></div>
            </div>
            {org.phone && (
              <div>
                <span className="org-fact-icon"><Phone size={16} aria-hidden="true" /></span>
                <div><small>Phone</small><strong>{org.phone}</strong></div>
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
                  <strong><a href={safeWebsite(org.website)} target="_blank" rel="noreferrer noopener">{safeWebsite(org.website).replace(/^https:\/\//, '')}</a></strong>
                </div>
              </div>
            )}
            {org.registrationNumber && (
              <div>
                <span className="org-fact-icon"><BadgeCheck size={16} aria-hidden="true" /></span>
                <div><small>Registration no.</small><strong>{org.registrationNumber}</strong></div>
              </div>
            )}
            {org.timings && (
              <div>
                <span className="org-fact-icon"><Clock3 size={16} aria-hidden="true" /></span>
                <div><small>Timings</small><strong>{org.timings}</strong></div>
              </div>
            )}
            {org.emergencyPhone && (
              <div>
                <span className="org-fact-icon"><Phone size={16} aria-hidden="true" /></span>
                <div><small>Emergency phone</small><strong>{org.emergencyPhone}</strong></div>
              </div>
            )}
            <div>
              <span className="org-fact-icon"><Building2 size={16} aria-hidden="true" /></span>
              <div>
                <small>Map coordinates &amp; time zone</small>
                <strong>
                  {org.location?.coordinates
                    ? `${Number(org.location.coordinates[1]).toFixed(4)}, ${Number(org.location.coordinates[0]).toFixed(4)}`
                    : 'Not pinned yet'}
                  {' · '}UTC{org.utcOffsetMinutes >= 0 ? '+' : '−'}{String(Math.floor(Math.abs(org.utcOffsetMinutes ?? 330) / 60)).padStart(2, '0')}:{String(Math.abs(org.utcOffsetMinutes ?? 330) % 60).padStart(2, '0')}
                </strong>
              </div>
            </div>
          </section>

          {org.specializations?.length > 0 && (
            <section>
              <h4 className="org-section-title">Specializations</h4>
              <div className="chip-row">{org.specializations.map((item) => <Badge key={item} tone="teal">{item}</Badge>)}</div>
            </section>
          )}
          {org.services?.length > 0 && (
            <section>
              <h4 className="org-section-title">Services</h4>
              <div className="chip-row">{org.services.map((item) => <Badge key={item} tone="sky">{item}</Badge>)}</div>
            </section>
          )}

          <section className="card card-pad org-owner-card">
            <h4 className="org-section-title">Organization admin account</h4>
            {owner ? (
              <div className="org-owner-row">
                <span className="org-owner-icon"><UserRound size={18} aria-hidden="true" /></span>
                <div>
                  <strong>{owner.name || 'Owner'}</strong>
                  <small className="muted">{[owner.email, owner.phone].filter(Boolean).join(' · ')}</small>
                </div>
              </div>
            ) : (
              <p className="muted small">No owner account is linked to this organization.</p>
            )}
            <div className="org-review-meta">
              <span><CalendarDays size={13} aria-hidden="true" /> Submitted {formatDateTime(org.createdAt)}</span>
              {org.reviewedAt && (
                <span>
                  <ShieldCheck size={13} aria-hidden="true" /> Reviewed {formatDateTime(org.reviewedAt)}
                  {org.reviewedBy?.name ? ` by ${org.reviewedBy.name}` : ''}
                </span>
              )}
            </div>
          </section>
        </div>
      ) : null}
    </Drawer>
  );
}

export default function AdminOrganizations() {
  const { tick } = useRealtime();
  const toast = useToast();
  const [status, setStatus] = useState('pending');
  const [type, setType] = useState('');
  const [qInput, setQInput] = useState('');
  const q = useDebounced(qInput.trim(), 350);
  const [page, setPage] = useState(1);
  const [detailId, setDetailId] = useState(null);
  const [approveTarget, setApproveTarget] = useState(null);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState('');
  const [actionBusy, setActionBusy] = useState('');

  const query = useMemo(() => {
    const params = new URLSearchParams();
    params.set('page', String(page));
    params.set('limit', '9');
    if (status) params.set('status', status);
    if (type) params.set('type', type);
    if (q.length >= 2) params.set('q', q);
    return `/organizations?${params.toString()}`;
  }, [page, status, type, q]);

  const orgsRes = useResource(query, { tick });
  const orgs = orgsRes.data || [];
  const countsRes = useResource('/organizations?limit=100', { tick });
  const counts = useMemo(() => {
    const map = { pending: 0, approved: 0, rejected: 0 };
    for (const item of countsRes.data || []) {
      if (map[item.approvalStatus] !== undefined) map[item.approvalStatus] += 1;
    }
    return map;
  }, [countsRes.data]);

  const refreshAll = () => {
    orgsRes.reload();
    countsRes.reload();
  };

  const approve = async () => {
    if (!approveTarget) return;
    const id = approveTarget._id;
    setActionBusy(`${id}:approved`);
    try {
      await api(`/organizations/${id}/review`, { method: 'PATCH', body: { decision: 'approved' } });
      toast.success('Organization approved', `${approveTarget.name} is now live in discovery and its team can sign in.`);
      setApproveTarget(null);
      refreshAll();
    } catch (error) {
      toast.error('Could not approve the organization', error.message);
    } finally {
      setActionBusy('');
    }
  };

  const askReject = (org) => {
    setApproveTarget(null);
    setRejectTarget(org);
    setRejectReason(org.rejectionReason || '');
    setRejectError('');
    setDetailId(null);
  };

  const reject = async () => {
    if (!rejectTarget) return;
    if (rejectReason.trim().length < 1) {
      setRejectError('Tell the organization what needs to change before they can be approved.');
      return;
    }
    const id = rejectTarget._id;
    setActionBusy(`${id}:rejected`);
    setRejectError('');
    try {
      await api(`/organizations/${id}/review`, {
        method: 'PATCH',
        body: { decision: 'rejected', reason: rejectReason.trim() },
      });
      toast.success('Decision recorded', `${rejectTarget.name} was rejected and its admin has been notified.`);
      setRejectTarget(null);
      refreshAll();
    } catch (error) {
      setRejectError(error.message);
    } finally {
      setActionBusy('');
    }
  };

  return (
    <div className="admin-orgs-page stack-lg">
      <section className="card admin-orgs-hero">
        <div className="admin-orgs-hero-copy">
          <span className="eyebrow"><ShieldCheck size={13} aria-hidden="true" /> Platform administration</span>
          <h2>Hospital &amp; clinic approvals</h2>
          <p>
            Review every organization that registers on SmartClinic. Approving a listing makes it visible in nearby
            discovery and unlocks the organization admin workspace; rejecting sends the reason back to its owner.
          </p>
          <div className="admin-orgs-counts">
            <div className={cx('admin-orgs-count', 'is-pending')}>
              <span>Awaiting review</span>
              <strong>{counts.pending}</strong>
            </div>
            <div className="admin-orgs-count">
              <span>Approved</span>
              <strong>{counts.approved}</strong>
            </div>
            <div className="admin-orgs-count">
              <span>Rejected</span>
              <strong>{counts.rejected}</strong>
            </div>
          </div>
        </div>
        <div className="admin-orgs-hero-art" aria-hidden="true">
          <span className="hero-pulse"><Building2 size={34} /></span>
        </div>
      </section>

      <section className="card toolbar-card">
        <div className="toolbar-row">
          <div className="toolbar-filters admin-org-filters">
            <Field label="Search" className="filter-field filter-field-wide">
              <div className="input-icon">
                <Search size={15} aria-hidden="true" />
                <Input
                  value={qInput}
                  onChange={(event) => { setQInput(event.target.value); setPage(1); }}
                  placeholder="Organization name or city…"
                  aria-label="Search organizations"
                />
              </div>
            </Field>
            <Field label="Type" className="filter-field">
              <Select value={type} onChange={(event) => { setType(event.target.value); setPage(1); }} aria-label="Filter by organization type">
                <option value="">All types</option>
                {ORG_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="admin-org-filter-actions">
            <Segmented
              size="sm"
              ariaLabel="Filter by approval status"
              value={status}
              onChange={(value) => { setStatus(value); setPage(1); }}
              options={STATUS_OPTIONS}
            />
            <Button variant="secondary" size="sm" icon={RefreshCw} className={cx(orgsRes.refreshing && 'is-spinning')} onClick={refreshAll}>
              Refresh
            </Button>
          </div>
        </div>
        {orgsRes.meta && !orgsRes.error && (
          <div className="toolbar-sub">
            <span><strong>{orgsRes.meta.total}</strong> organization{orgsRes.meta.total === 1 ? '' : 's'}{status ? ` · ${status}` : ''}</span>
          </div>
        )}
      </section>

      {orgsRes.error && !orgsRes.data ? (
        <div className="card card-pad"><ErrorState message={orgsRes.error} onRetry={orgsRes.reload} /></div>
      ) : orgsRes.loading && !orgsRes.data ? (
        <div className="card card-pad"><SkeletonRows rows={5} /></div>
      ) : orgs.length === 0 ? (
        <div className="card card-pad">
          <EmptyState
            icon={Building2}
            title={status === 'pending' ? 'No organizations are waiting for review' : 'No organizations match these filters'}
            description={status === 'pending'
              ? 'New registrations will appear here the moment a hospital or clinic signs up.'
              : 'Try a different status, type or search term.'}
          />
        </div>
      ) : (
        <div className={cx('admin-org-grid', orgsRes.refreshing && 'is-refreshing')}>
          {orgs.map((org) => {
            const owner = org.owner;
            return (
              <article className="card admin-org-card" key={org._id}>
                <div className="admin-org-card-head">
                  <OrgAvatar org={org} />
                  <div className="admin-org-card-title">
                    <div className="chip-row">
                      <StatusBadge status={org.approvalStatus} kind="org" />
                      <Badge tone="slate">{ORG_TYPE_LABEL[org.type] || org.type}</Badge>
                    </div>
                    <h3>{org.name}</h3>
                    <p className="muted small"><MapPin size={13} aria-hidden="true" /> {org.city}{org.state ? `, ${org.state}` : ''}</p>
                  </div>
                </div>

                {org.description && <p className="admin-org-desc">{org.description}</p>}

                <ul className="admin-org-meta">
                  <li><UserRound size={14} aria-hidden="true" /><span>{owner?.name || 'Owner not linked'}{owner?.email ? ` · ${owner.email}` : ''}</span></li>
                  <li><CalendarDays size={14} aria-hidden="true" /><span>Submitted {timeAgo(org.createdAt)}</span></li>
                  {org.approvalStatus === 'rejected' && org.rejectionReason && (
                    <li className="is-rejected"><XCircle size={14} aria-hidden="true" /><span>{org.rejectionReason}</span></li>
                  )}
                </ul>

                <div className="admin-org-card-actions">
                  <Button variant="secondary" size="sm" icon={ChevronRight} onClick={() => setDetailId(org._id)}>Review details</Button>
                  {org.approvalStatus !== 'approved' && (
                    <Button size="sm" icon={CheckCircle2} loading={actionBusy === `${org._id}:approved`} disabled={Boolean(actionBusy)} onClick={() => setApproveTarget(org)}>
                      Approve
                    </Button>
                  )}
                  {org.approvalStatus !== 'rejected' && (
                    <Button variant="ghost" size="sm" icon={X} disabled={Boolean(actionBusy)} onClick={() => askReject(org)}>
                      {org.approvalStatus === 'approved' ? 'Reject' : 'Decline'}
                    </Button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Pagination meta={orgsRes.meta} onPage={setPage} loading={orgsRes.refreshing} />

      <OrgDetailDrawer
        orgId={detailId}
        onClose={() => setDetailId(null)}
        onApprove={(org) => setApproveTarget(org)}
        onReject={askReject}
        actionBusy={actionBusy}
      />

      <ConfirmDialog
        open={Boolean(approveTarget)}
        title={approveTarget?.approvalStatus === 'rejected' ? 'Approve this organization?' : 'Approve this organization?'}
        message={approveTarget
          ? `${approveTarget.name} in ${approveTarget.city} will become visible in nearby discovery and its admin can start adding doctors and staff right away.`
          : ''}
        confirmLabel="Approve organization"
        tone="primary"
        icon={CheckCircle2}
        loading={approveTarget ? actionBusy === `${approveTarget._id}:approved` : false}
        onConfirm={approve}
        onClose={() => { if (!actionBusy) setApproveTarget(null); }}
      />

      <Modal
        open={Boolean(rejectTarget)}
        onClose={actionBusy ? undefined : () => setRejectTarget(null)}
        title={rejectTarget?.approvalStatus === 'approved' ? 'Reject & remove this organization?' : 'Reject this registration'}
        subtitle={rejectTarget ? `${rejectTarget.name} · ${rejectTarget.city}` : ''}
        icon={XCircle}
        size="md"
        footer={(
          <>
            <Button variant="secondary" onClick={() => setRejectTarget(null)} disabled={Boolean(actionBusy)}>Cancel</Button>
            <Button variant="danger" loading={Boolean(actionBusy)} onClick={reject}>Record rejection</Button>
          </>
        )}
      >
        <div className="stack">
          <p className="muted small">
            {rejectTarget?.approvalStatus === 'approved'
              ? 'The organization will disappear from public discovery and its admin tools will be locked until it is approved again. Existing records are kept.'
              : 'The owner is notified with your reason and cannot access organization tools until the listing is approved.'}
          </p>
          <Field
            label="Reason for rejection"
            hint="Shared with the organization admin in their notification."
            error={rejectError}
          >
            <Textarea
              rows={4}
              maxLength={500}
              value={rejectReason}
              placeholder="e.g. Registration number could not be verified. Please reply with a valid licence copy."
              onChange={(event) => { setRejectReason(event.target.value); if (rejectError) setRejectError(''); }}
              autoFocus
            />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
