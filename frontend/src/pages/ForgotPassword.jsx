import { useState } from 'react';
import { Mail, Send } from 'lucide-react';
import { api } from '../api';
import { Button, Field, InlineError, Input } from '../components/ui';
import AuthShell from './AuthShell';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setSent('');
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setError('Enter the email address you use to sign in.');
      return;
    }
    setBusy(true);
    try {
      const { data } = await api('/auth/forgot-password', { method: 'POST', body: { email: value } });
      setSent(data.message || 'If an account exists for that email, a password reset link has been sent.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Forgot your password?"
      subtitle="Enter your account email and we will send you a single-use link to set a new password. The link expires after 30 minutes."
    >
      <form className="auth-form" onSubmit={submit} noValidate>
        <Field label="Email address" htmlFor="forgot-email">
          <div className="input-icon">
            <Mail size={16} aria-hidden="true" />
            <Input
              id="forgot-email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(event) => { setEmail(event.target.value); if (error) setError(''); }}
              required
            />
          </div>
        </Field>
        {error && <InlineError>{error}</InlineError>}
        {sent && (
          <div className="auth-notice" role="status">
            <Mail size={16} aria-hidden="true" />
            <span>{sent}</span>
          </div>
        )}
        <Button type="submit" size="lg" className="auth-submit" iconRight={Send} loading={busy}>
          Send reset link
        </Button>
      </form>
      <p className="auth-simple-note">
        If email delivery is not configured on this deployment, contact your clinic administrator to reset your password.
      </p>
    </AuthShell>
  );
}
