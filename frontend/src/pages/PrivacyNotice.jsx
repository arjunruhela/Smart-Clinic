import { Link } from 'react-router-dom';
import {
  Bot, Clock3, FileCheck2, Lock, ShieldCheck,
} from 'lucide-react';
import { useResource } from '../hooks/useResource';
import { Spinner, ErrorState } from '../components/ui';
import AuthShell from './AuthShell';

/**
 * Public, versioned privacy notice. Rendered before sign-in so people can read what data is
 * processed (and why) before creating an account. It is informational and explicitly not a
 * legal certification: the notice carries the backend's legal-review status.
 */
export default function PrivacyNotice() {
  const noticeRes = useResource('/privacy/notice');
  const notice = noticeRes.data;

  return (
    <AuthShell
      title={notice?.title || 'SmartClinic Privacy Notice'}
      subtitle={notice ? `Version ${notice.version} · Updated ${notice.updatedAt}` : 'Loading the current notice…'}
      wide
      backTo={null}
    >
      {noticeRes.loading && !notice && (
        <div className="auth-notice" role="status"><Spinner size={16} /><span>Loading privacy notice…</span></div>
      )}
      {noticeRes.error && !notice && <ErrorState message={noticeRes.error} onRetry={noticeRes.reload} compact />}

      {notice && (
        <div className="privacy-doc stack">
          <div className="auth-notice">
            <ShieldCheck size={17} aria-hidden="true" />
            <span>{notice.summary}</span>
          </div>

          <section>
            <h2><FileCheck2 size={16} aria-hidden="true" /> Why we process your information</h2>
            <ul className="privacy-list">
              {(notice.purposes || []).map((purpose) => (
                <li key={purpose.id}>
                  <strong>{purpose.label}</strong>
                  <code>{purpose.id}</code>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h2><Lock size={16} aria-hidden="true" /> Your rights</h2>
            <ul className="privacy-list">
              {(notice.rights || []).map((right) => <li key={right}>{right}</li>)}
            </ul>
            <p className="muted small">
              Signed-in users can manage consents, download a copy of their data and file requests from{' '}
              <Link to="/privacy-rights" className="text-link">Privacy &amp; data rights</Link>.
            </p>
          </section>

          <section>
            <h2><Clock3 size={16} aria-hidden="true" /> How long we keep data</h2>
            <div className="privacy-grid">
              <div><small>AI conversations</small><strong>{notice.retention.aiConversationDays} days</strong></div>
              <div><small>Notifications</small><strong>{notice.retention.notificationDays} days</strong></div>
              <div><small>Audit logs</small><strong>{notice.retention.auditLogDays} days</strong></div>
              <div><small>One-time email links</small><strong>{notice.retention.authTokenDays} days</strong></div>
            </div>
            {notice.retention.summary && <p className="muted small">{notice.retention.summary}</p>}
            <p className="muted small">
              Clinical and financial records that must be retained for medical and accounting purposes are kept under a
              pseudonymous identifier after account erasure.
            </p>
          </section>

          <section>
            <h2><Bot size={16} aria-hidden="true" /> AI assistants and voice input</h2>
            <p>
              The built-in AI assistants run on a deterministic rules engine by default. Optional external AI
              processing is {notice.ai?.externalProviderEnabled ? 'enabled on this deployment' : 'not enabled on this deployment'};
              when enabled it additionally requires your explicit consent for the current notice version, and direct
              identifiers are redacted before any text leaves our server.
            </p>
            <p className="muted small">{notice.ai?.voice}</p>
            <p className="muted small">
              Voice replies are read aloud by your browser&apos;s speech synthesis; recognised text is shown in the
              composer for you to review before sending.
            </p>
          </section>

          <section>
            <h2><ShieldCheck size={16} aria-hidden="true" /> Grievance officer</h2>
            <p>
              {notice.grievance?.officer} · <a href={`mailto:${notice.grievance?.email}`} className="text-link">{notice.grievance?.email}</a>
              {notice.grievance?.phone ? ` · ${notice.grievance.phone}` : ''}
            </p>
            {notice.grievance?.dpoEmail && (
              <p className="muted small">Data protection contact: <a href={`mailto:${notice.grievance.dpoEmail}`} className="text-link">{notice.grievance.dpoEmail}</a></p>
            )}
          </section>

          {notice.legalReviewStatus && notice.legalReviewStatus !== 'reviewed' && (
            <div className="auth-notice" role="note">
              <Lock size={16} aria-hidden="true" />
              <span>
                This notice is a working draft. Legal review status: <strong>{String(notice.legalReviewStatus).replace(/_/g, ' ')}</strong>.
                It is not a certification of compliance with any law; qualified Indian healthcare/privacy counsel must
                review the notice and grievance contacts before production use.
              </span>
            </div>
          )}

          <p className="auth-simple-foot">
            <Link to="/login" className="text-link">Back to sign in</Link>
          </p>
        </div>
      )}
    </AuthShell>
  );
}
