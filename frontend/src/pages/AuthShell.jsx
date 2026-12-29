import { Link } from 'react-router-dom';
import { ArrowLeft, HeartPulse, Moon, Sun } from 'lucide-react';
import { useTheme } from '../context/AppProviders';

/**
 * Minimal centred card used by the public account-recovery and email-verification pages.
 * Rendered outside the authenticated shell, so it carries its own brand and theme toggle.
 */
export default function AuthShell({
  title, subtitle, children, wide = false, backTo = '/login', backLabel = 'Back to sign in',
}) {
  const { theme, toggleTheme } = useTheme();
  return (
    <div className="auth-simple">
      <button
        type="button"
        className="icon-btn bordered auth-simple-theme"
        onClick={toggleTheme}
        aria-label="Toggle colour theme"
        title="Toggle colour theme"
      >
        {theme === 'dark' ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
      </button>
      <main className={wide ? 'card card-pad auth-simple-card is-wide' : 'card card-pad auth-simple-card'}>
        <Link to="/login" className="auth-simple-brand">
          <span className="brand-mark"><HeartPulse size={18} aria-hidden="true" /></span>
          <strong>SmartClinic</strong>
        </Link>
        <h1>{title}</h1>
        {subtitle && <p className="auth-simple-sub">{subtitle}</p>}
        {children}
        {backTo && (
          <p className="auth-simple-foot">
            <Link to={backTo} className="text-link"><ArrowLeft size={14} aria-hidden="true" /> {backLabel}</Link>
          </p>
        )}
      </main>
    </div>
  );
}
