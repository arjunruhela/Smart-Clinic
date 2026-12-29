import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2, Mail, Send, X,
} from 'lucide-react';
import { api } from '../api';
import {
  Button, Field, InlineError, Input, Spinner,
} from '../components/ui';
import AuthShell from './AuthShell';

export default function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const [status, setStatus] = useState(token ? 'verifying' : 'idle');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState('');
  const [resendError, setResendError] = useState('');
  const attempted = useRef(false);

  useEffect(() => {
    if (!token || attempted.current) return undefined;
    attempted.current = true;
    let alive = true;
    api('/auth/verify-email', { method: 'POST', body: { token } })
      .then(({ data }) => {
        if (!alive) return;
        setStatus('verified');
        setMessage(data.message || 'Email verified. You can now sign in.');
      })
      .catch((err) => {
        if (!alive) return;
        setStatus('error');
        setMessage(err.message || 'This verification link is invalid or has expired.');
      });
    return () => { alive = false; };
  }, [token]);

  const resend = async (event) => {
    event.preventDefault();
    setResendError('');
    setResent('');
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setResendError('Enter the email address you registered with.');
      return;
    }
    setResending(true);
    try {
      const { data } = await api('/auth/resend-verification', { method: 'POST', body: { email: value } });
      setResent(data.message || 'If that account needs email verification, a new link has been sent.');
    } catch (err) {
      setResendError(err.message);
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthShell
      title="Verify your email address"
      subtitle="We email a single-use link to confirm your address. The link expires after 60 minutes."
    >
      {status === 'verifying' && (
        <div className="auth-notice" role="status">
          <Spinner size={16} />
          <span>Checking your verification link…</span>
        </div>
      )}
      {status === 'verified' && (
        <div className="auth-notice is-success" role="status">
          <CheckCircle2 size={17} aria-hidden="true" />
          <span>{message}</span>
        </div>
      )}
      {status === 'error' && (
        <div className="auth-error" role="alert">
          <X size={17} aria-hidden="true" />
          <span>{message}</span>
        </div>
      )}

      {status !== 'verified' && (
        <form className="auth-form" onSubmit={resend} noValidate>
          <Field label="Need a new link?" htmlFor="verify-resend-email">
            <div className="input-icon">
              <Mail size={16} aria-hidden="true" />
              <Input
                id="verify-resend-email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(event) => { setEmail(event.target.value); if (resendError) setResendError(''); }}
                required
              />
            </div>
          </Field>
          {resendError && <InlineError>{resendError}</InlineError>}
          {resent && (
            <div className="auth-notice" role="status">
              <Mail size={16} aria-hidden="true" />
              <span>{resent}</span>
            </div>
          )}
          <Button type="submit" variant="secondary" className="auth-submit" iconRight={Send} loading={resending}>
            Resend verification email
          </Button>
        </form>
      )}

      {status === 'verified' && (
        <Link to="/login" className="btn btn-primary btn-lg auth-submit">Go to sign in</Link>
      )}
      <p className="auth-simple-note">
        Already verified? <Link to="/login" className="text-link">Sign in</Link>.
      </p>
    </AuthShell>
  );
}
