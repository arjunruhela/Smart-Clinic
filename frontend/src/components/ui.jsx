import {
  forwardRef, useEffect, useRef, useState, useId,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle, Loader2, RefreshCw, X,
} from 'lucide-react';
import {
  avatarTone, initials, invoiceStatusMeta, orgStatusMeta, paymentStatusMeta, statusMeta,
  waitlistMeta,
} from '../lib/format';

export const cx = (...parts) => parts.filter(Boolean).join(' ');

/* --------------------------------- Button --------------------------------- */

export function Button({
  variant = 'primary', size = 'md', loading = false, icon: Icon, iconRight: IconRight,
  children, className, disabled, type = 'button', ...rest
}) {
  return (
    <button
      type={type}
      className={cx('btn', `btn-${variant}`, `btn-${size}`, loading && 'is-loading', className)}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <Loader2 size={16} className="spin" aria-hidden="true" /> : Icon ? <Icon size={size === 'sm' ? 15 : 17} aria-hidden="true" /> : null}
      {children != null && <span>{children}</span>}
      {!loading && IconRight && <IconRight size={size === 'sm' ? 15 : 17} aria-hidden="true" />}
    </button>
  );
}

export function IconButton({ label, icon: Icon, className, size = 18, ...rest }) {
  return (
    <button type="button" className={cx('icon-btn', className)} aria-label={label} title={label} {...rest}>
      <Icon size={size} aria-hidden="true" />
    </button>
  );
}

/* ---------------------------------- Badge --------------------------------- */

export function Badge({ tone = 'slate', dot = false, icon: Icon, children, className }) {
  return (
    <span className={cx('badge', `badge-${tone}`, className)}>
      {dot && <span className="badge-dot" aria-hidden="true" />}
      {Icon && <Icon size={12} aria-hidden="true" />}
      {children}
    </span>
  );
}

const STATUS_MAPS = {
  waitlist: waitlistMeta,
  invoice: invoiceStatusMeta,
  payment: paymentStatusMeta,
  org: orgStatusMeta,
};

export function StatusBadge({ status, kind = 'appointment' }) {
  const map = STATUS_MAPS[kind] || statusMeta;
  const meta = map[status] || { label: String(status || '').replace(/_/g, ' '), tone: 'slate' };
  return <Badge tone={meta.tone} dot>{meta.label}</Badge>;
}

/* --------------------------------- Avatar --------------------------------- */

export function Avatar({ name = '', size = 'md', className, tone }) {
  return (
    <span className={cx('avatar', `avatar-${size}`, `tone-${tone ?? avatarTone(name)}`, className)} aria-hidden="true">
      {initials(name)}
    </span>
  );
}

/* ---------------------------------- Form ---------------------------------- */

export function Field({
  label, hint, error, htmlFor, children, className, optional,
}) {
  return (
    <div className={cx('field', className)}>
      {label && (
        <label htmlFor={htmlFor}>
          {label}
          {optional && <span className="field-optional">Optional</span>}
        </label>
      )}
      {children}
      {error ? <span className="field-error" role="alert">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}

export const Input = forwardRef(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cx('input', className)} {...props} />;
});

export const Textarea = forwardRef(function Textarea({ className, rows = 3, ...props }, ref) {
  return <textarea ref={ref} rows={rows} className={cx('input textarea', className)} {...props} />;
});

export const Select = forwardRef(function Select({ className, children, ...props }, ref) {
  return <select ref={ref} className={cx('input select', className)} {...props}>{children}</select>;
});

export function Switch({
  checked, onChange, label, disabled, id,
}) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      disabled={disabled}
      className={cx('switch', checked && 'is-on')}
      onClick={() => onChange?.(!checked)}
    >
      <span className="switch-thumb" />
    </button>
  );
}

/* ------------------------------- Segmented -------------------------------- */

export function Segmented({
  options, value, onChange, className, size = 'md', ariaLabel,
}) {
  return (
    <div className={cx('segmented', `segmented-${size}`, className)} role="tablist" aria-label={ariaLabel}>
      {options.map((option) => {
        const Icon = option.icon;
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={cx('segmented-item', active && 'is-active')}
            onClick={() => onChange(option.value)}
          >
            {Icon && <Icon size={15} aria-hidden="true" />}
            <span>{option.label}</span>
            {option.count != null && <span className="segmented-count">{option.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------- Feedback UI ------------------------------ */

export function Skeleton({ className, style }) {
  return <span className={cx('skeleton', className)} style={style} aria-hidden="true" />;
}

export function SkeletonRows({ rows = 3, className }) {
  return (
    <div className={cx('skeleton-rows', className)} aria-hidden="true">
      {Array.from({ length: rows }).map((_, index) => (
        <div className="skeleton-row" key={index}>
          <Skeleton className="skeleton-avatar" />
          <div className="skeleton-lines">
            <Skeleton style={{ width: `${58 + ((index * 13) % 26)}%`, height: 13 }} />
            <Skeleton style={{ width: `${34 + ((index * 17) % 22)}%`, height: 11 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function Spinner({ size = 20, className }) {
  return <Loader2 size={size} className={cx('spin', className)} aria-hidden="true" />;
}

export function PageLoader({ label = 'Loading…' }) {
  return (
    <div className="page-loader" role="status">
      <Spinner size={26} />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({
  icon: Icon, title, description, action, compact = false, tone = 'teal',
}) {
  return (
    <div className={cx('empty-state', compact && 'is-compact', `empty-${tone}`)}>
      {Icon && <span className="empty-icon"><Icon size={compact ? 20 : 24} aria-hidden="true" /></span>}
      <div className="empty-copy">
        <strong>{title}</strong>
        {description && <p>{description}</p>}
      </div>
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function ErrorState({ message = 'Something went wrong', onRetry, compact = false }) {
  return (
    <div className={cx('error-state', compact && 'is-compact')} role="alert">
      <span className="error-icon"><AlertTriangle size={18} aria-hidden="true" /></span>
      <div className="error-copy">
        <strong>We could not load this</strong>
        <p>{message}</p>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={onRetry}>Try again</Button>
      )}
    </div>
  );
}

export function InlineError({ children }) {
  if (!children) return null;
  return (
    <div className="inline-error" role="alert">
      <AlertTriangle size={15} aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

/* ---------------------------------- Modal --------------------------------- */

export function Modal({
  open, onClose, title, subtitle, icon: Icon, children, footer, size = 'md', className, hideClose = false,
}) {
  const dialogRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = setTimeout(() => dialogRef.current?.focus(), 30);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
      clearTimeout(focusTimer);
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={cx('modal', `modal-${size}`, className)}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : 'Dialog'}
      >
        {(title || (!hideClose && onClose)) && (
          <header className="modal-head">
            <div className="modal-head-text">
              {Icon && <span className="modal-icon"><Icon size={19} aria-hidden="true" /></span>}
              <div>
                {title && <h2>{title}</h2>}
                {subtitle && <p>{subtitle}</p>}
              </div>
            </div>
            {!hideClose && onClose && (
              <button type="button" className="icon-btn" onClick={onClose} aria-label="Close dialog">
                <X size={18} />
              </button>
            )}
          </header>
        )}
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

export function Drawer({
  open, onClose, title, subtitle, headerExtra, children, footer, width = 980, className,
}) {
  const panelRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = setTimeout(() => panelRef.current?.focus(), 40);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
      clearTimeout(focusTimer);
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="drawer-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <aside
        ref={panelRef}
        tabIndex={-1}
        className={cx('drawer', className)}
        style={{ '--drawer-width': `${width}px` }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="drawer-head">
          <div className="drawer-head-text">
            <div>
              <h2 id={titleId}>{title}</h2>
              {subtitle && <p>{subtitle}</p>}
            </div>
            {headerExtra}
          </div>
          {onClose && (
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close panel">
              <X size={18} />
            </button>
          )}
        </header>
        <div className="drawer-body">{children}</div>
        {footer && <footer className="drawer-foot">{footer}</footer>}
      </aside>
    </div>,
    document.body,
  );
}

export function ConfirmDialog({
  open, title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', tone = 'danger',
  loading = false, onConfirm, onClose, children, icon = AlertTriangle,
}) {
  return (
    <Modal
      open={open}
      onClose={loading ? undefined : onClose}
      title={title}
      icon={icon}
      size="sm"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>{cancelLabel}</Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      )}
    >
      {message && <p className="confirm-text">{message}</p>}
      {children}
    </Modal>
  );
}

/* ------------------------------ AnimatedNumber ---------------------------- */

export function AnimatedNumber({
  value, decimals = 0, prefix = '', suffix = '', duration = 850,
}) {
  const numeric = typeof value === 'number' && Number.isFinite(value);
  const [display, setDisplay] = useState(numeric ? 0 : value);
  const fromRef = useRef(0);

  useEffect(() => {
    if (!numeric) return undefined;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const from = fromRef.current;
    const to = value;
    if (reduce || from === to) {
      fromRef.current = to;
      setDisplay(to);
      return undefined;
    }
    let raf;
    const start = performance.now();
    const step = (now) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - progress) ** 3;
      const current = from + (to - from) * eased;
      setDisplay(current);
      fromRef.current = current;
      if (progress < 1) raf = requestAnimationFrame(step);
      else {
        fromRef.current = to;
        setDisplay(to);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, numeric, duration]);

  if (!numeric) return <>{value ?? '—'}</>;
  const text = display.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return <>{prefix}{text}{suffix}</>;
}

/* --------------------------------- StatCard ------------------------------- */

export function StatCard({
  icon: Icon, label, value, hint, tone = 'teal', loading = false, decimals = 0, suffix = '', prefix = '',
}) {
  return (
    <div className={cx('stat-card', `stat-${tone}`)}>
      <span className="stat-icon">{Icon && <Icon size={20} aria-hidden="true" />}</span>
      <div className="stat-copy">
        <span className="stat-label">{label}</span>
        {loading ? (
          <Skeleton style={{ width: 64, height: 28, marginTop: 6 }} />
        ) : (
          <strong className="stat-value">
            {typeof value === 'number'
              ? <AnimatedNumber value={value} decimals={decimals} suffix={suffix} prefix={prefix} />
              : (value ?? '—')}
          </strong>
        )}
        {hint && <span className="stat-hint">{hint}</span>}
      </div>
    </div>
  );
}

/* -------------------------------- Pagination ------------------------------ */

export function Pagination({
  meta, onPage, loading = false,
}) {
  if (!meta || !meta.total || meta.total <= meta.limit) return null;
  const pages = Math.max(1, Math.ceil(meta.total / meta.limit));
  return (
    <div className="pagination">
      <Button variant="secondary" size="sm" disabled={loading || meta.page <= 1} onClick={() => onPage(meta.page - 1)}>
        Previous
      </Button>
      <span className="pagination-info">Page {meta.page} of {pages} · {meta.total} total</span>
      <Button variant="secondary" size="sm" disabled={loading || meta.page >= pages} onClick={() => onPage(meta.page + 1)}>
        Next
      </Button>
    </div>
  );
}

/* -------------------------------- Expandable ------------------------------ */

export function ExpandableText({ text, limit = 160, className }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  const long = text.length > limit;
  const shown = !long || open ? text : `${text.slice(0, limit).trimEnd()}…`;
  return (
    <p className={cx('expandable-text', className)}>
      {shown}
      {long && (
        <button type="button" className="text-link" onClick={() => setOpen((v) => !v)}>
          {open ? 'Show less' : 'Read more'}
        </button>
      )}
    </p>
  );
}
