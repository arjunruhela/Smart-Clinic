import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, X } from 'lucide-react';
import { api } from '../api';
import { Spinner } from '../components/ui';
import AuthShell from './AuthShell';

export default function VerifyEmailChange() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const [status, setStatus] = useState(token ? 'verifying' : 'error');
  const [message, setMessage] = useState(token ? '' : 'This page needs the confirmation token from the email we sent to your new address.');
  const attempted = useRef(false);

  useEffect(() => {
    if (!token || attempted.current) return undefined;
    attempted.current = true;
    let alive = true;
    api('/auth/verify-email-change', { method: 'POST', body: { token } })
      .then(({ data }) => {
        if (!alive) return;
        setStatus('verified');
        setMessage(data.message || 'Email address updated. Please sign in again.');
      })
      .catch((err) => {
        if (!alive) return;
        setStatus('error');
        setMessage(err.message || 'This confirmation link is invalid or has expired.');
      });
    return () => { alive = false; };
  }, [token]);

  return (
    <AuthShell
      title="Confirm your new email"
      subtitle="Changing your sign-in email signs out every existing session for safety."
    >
      {status === 'verifying' && (
        <div className="auth-notice" role="status">
          <Spinner size={16} />
          <span>Confirming your new email address…</span>
        </div>
      )}
      {status === 'verified' && (
        <>
          <div className="auth-notice is-success" role="status">
            <CheckCircle2 size={17} aria-hidden="true" />
            <span>{message}</span>
          </div>
          <Link to="/login" className="btn btn-primary btn-lg auth-submit">Sign in with the new email</Link>
        </>
      )}
      {status === 'error' && (
        <>
          <div className="auth-error" role="alert">
            <X size={17} aria-hidden="true" />
            <span>{message}</span>
          </div>
          <p className="auth-simple-note">
            You can request a new confirmation link from <Link to="/profile" className="text-link">your profile</Link> after signing in.
          </p>
        </>
      )}
    </AuthShell>
  );
}
