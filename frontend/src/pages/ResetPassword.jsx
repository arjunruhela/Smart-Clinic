import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, CheckCircle2, Lock, X } from 'lucide-react';
import { api } from '../api';
import { Button, Field, InlineError, Input, cx } from '../components/ui';
import AuthShell from './AuthShell';

const RULES = [
  { key: 'length', label: '8+ characters', test: (value) => value.length >= 8 },
  { key: 'lower', label: 'Lowercase letter', test: (value) => /[a-z]/.test(value) },
  { key: 'upper', label: 'Uppercase letter', test: (value) => /[A-Z]/.test(value) },
  { key: 'number', label: 'A number', test: (value) => /\d/.test(value) },
];

export default function ResetPassword() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (!RULES.every((rule) => rule.test(next))) {
      setError('New password needs 8+ characters with an uppercase letter, a lowercase letter and a number.');
      return;
    }
    if (next !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const { data } = await api('/auth/reset-password', { method: 'POST', body: { token, newPassword: next } });
      setDone(data.message || 'Password has been reset. Please sign in with your new password.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return (
      <AuthShell title="Reset link missing" subtitle="Open the full reset link from your email, or request a new one.">
        <div className="auth-error" role="alert">
          <X size={17} aria-hidden="true" />
          <span>This page needs the single-use token that is part of the reset link.</span>
        </div>
        <p className="auth-simple-note"><Link to="/forgot-password" className="text-link">Request a new reset link</Link></p>
      </AuthShell>
    );
  }

  if (done) {
    return (
      <AuthShell title="Password updated" subtitle={done}>
        <div className="auth-notice" role="status">
          <CheckCircle2 size={17} aria-hidden="true" />
          <span>Every other session has been signed out. Sign in again with your new password.</span>
        </div>
        <Link to="/login" className="btn btn-primary btn-lg auth-submit">Go to sign in</Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Choose a new password"
      subtitle="This link can be used once and expires shortly. Setting a new password signs out every existing session."
    >
      <form className="auth-form" onSubmit={submit} noValidate>
        <Field label="New password" htmlFor="reset-next">
          <div className="input-icon">
            <Lock size={16} aria-hidden="true" />
            <Input
              id="reset-next"
              type="password"
              autoComplete="new-password"
              placeholder="Create a strong password"
              value={next}
              onChange={(event) => { setNext(event.target.value); if (error) setError(''); }}
              required
            />
          </div>
        </Field>
        <Field label="Confirm new password" htmlFor="reset-confirm">
          <div className="input-icon">
            <Lock size={16} aria-hidden="true" />
            <Input
              id="reset-confirm"
              type="password"
              autoComplete="new-password"
              placeholder="Re-enter the new password"
              value={confirm}
              onChange={(event) => { setConfirm(event.target.value); if (error) setError(''); }}
              required
            />
          </div>
        </Field>
        <ul className="password-rules" aria-label="Password requirements">
          {RULES.map((rule) => {
            const passed = rule.test(next);
            return (
              <li key={rule.key} className={cx(passed && 'is-pass')}>
                {passed ? <Check size={13} aria-hidden="true" /> : <X size={13} aria-hidden="true" />}
                {rule.label}
              </li>
            );
          })}
        </ul>
        {error && <InlineError>{error}</InlineError>}
        <Button type="submit" size="lg" className="auth-submit" loading={busy}>Reset password</Button>
      </form>
      <p className="auth-simple-note">
        Link expired? <Link to="/forgot-password" className="text-link">Request a new one</Link>.
      </p>
    </AuthShell>
  );
}
