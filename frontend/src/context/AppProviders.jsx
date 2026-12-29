import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import { io } from 'socket.io-client';
import { AlertCircle, Bell, CheckCircle2, Info, X } from 'lucide-react';
import { URL, api } from '../api';

const AuthCtx = createContext(null);
const ToastCtx = createContext(null);
const RealtimeCtx = createContext(null);
const ThemeCtx = createContext(null);

/* ---------------------------------- Theme --------------------------------- */

export function useTheme() {
  const ctx = useContext(ThemeCtx);
  if (!ctx) throw new Error('useTheme must be used inside AppProviders');
  return ctx;
}

function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('smartclinic.theme') || 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('smartclinic.theme', theme);
    } catch { /* storage may be disabled */ }
  }, [theme]);

  const toggleTheme = useCallback(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), []);
  const value = useMemo(() => ({ theme, toggleTheme, setTheme }), [theme, toggleTheme]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

/* ---------------------------------- Toasts -------------------------------- */

export function useToast() {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error('useToast must be used inside AppProviders');
  return ctx;
}

const TOAST_ICONS = {
  success: CheckCircle2,
  error: AlertCircle,
  info: Info,
  bell: Bell,
};

function ToastViewport({ toasts, onDismiss }) {
  return (
    <div className="toast-stack" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => {
        const Icon = TOAST_ICONS[toast.icon || toast.tone] || Info;
        return (
          <div key={toast.id} className={`toast toast-${toast.tone}`} role="status">
            <span className="toast-icon"><Icon size={18} /></span>
            <div className="toast-copy">
              {toast.title && <strong>{toast.title}</strong>}
              {toast.message && <p>{toast.message}</p>}
            </div>
            <button type="button" className="toast-close" onClick={() => onDismiss(toast.id)} aria-label="Dismiss notification">
              <X size={15} />
            </button>
            {toast.duration > 0 && (
              <span className="toast-progress" style={{ animationDuration: `${toast.duration}ms` }} />
            )}
          </div>
        );
      })}
    </div>
  );
}

let toastSeq = 0;

function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map());

  const dismiss = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const push = useCallback((toast) => {
    const id = (toastSeq += 1);
    const item = { id, tone: 'success', duration: 4500, ...toast };
    setToasts((list) => [...list.slice(-3), item]);
    if (item.duration > 0) {
      timers.current.set(id, setTimeout(() => dismiss(id), item.duration));
    }
    return id;
  }, [dismiss]);

  useEffect(() => {
    const store = timers.current;
    return () => {
      store.forEach((timer) => clearTimeout(timer));
      store.clear();
    };
  }, []);

  const toast = useMemo(() => ({
    push,
    dismiss,
    success: (title, message) => push({ tone: 'success', title, message }),
    error: (title, message) => push({ tone: 'error', title, message, duration: 6000 }),
    info: (title, message) => push({ tone: 'info', title, message }),
  }), [push, dismiss]);

  return (
    <ToastCtx.Provider value={toast}>
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </ToastCtx.Provider>
  );
}

/* ----------------------------------- Auth --------------------------------- */

export function useAuth() {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error('useAuth must be used inside AppProviders');
  return ctx;
}

function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [sessionEpoch, setSessionEpoch] = useState(0);

  // The session JWT is stored in an HttpOnly cookie and cannot be read by scripts, so we
  // always ask the server who we are on boot. A 401 simply means "not signed in".
  useEffect(() => {
    let alive = true;
    api('/auth/me')
      .then(({ data }) => { if (alive) setUser(data); })
      .catch(() => { if (alive) setUser(null); })
      .finally(() => { if (alive) setBooting(false); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const onUnauthorized = () => {
      setUser(null);
      setSessionEpoch((n) => n + 1);
    };
    window.addEventListener('smartclinic:unauthorized', onUnauthorized);
    return () => window.removeEventListener('smartclinic:unauthorized', onUnauthorized);
  }, []);

  const login = useCallback(async ({ email, password }) => {
    const { data } = await api('/auth/login', { method: 'POST', body: { email, password } });
    setUser(data.user);
    return data;
  }, []);

  const register = useCallback(async ({
    name, email, password, phone, privacyAccepted,
  }) => {
    const body = {
      name, email, password, ...(phone ? { phone } : {}), privacyAccepted: privacyAccepted === true,
    };
    const { data } = await api('/auth/register', { method: 'POST', body });
    setUser(data.user);
    return data;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch { /* session may already be gone */ }
    setUser(null);
    setSessionEpoch((n) => n + 1);
  }, []);

  const refresh = useCallback(async () => {
    const { data } = await api('/auth/me');
    setUser(data);
    return data;
  }, []);

  // Adopts a session established by an API call that signs the user in (organization
  // registration). The cookie itself was set by the server response; nothing is stored here.
  const acceptSession = useCallback((sessionUser) => {
    setUser(sessionUser);
  }, []);

  const bumpSession = useCallback(() => setSessionEpoch((n) => n + 1), []);

  const value = useMemo(() => ({
    user, booting, login, register, logout, refresh, acceptSession, setUser, sessionEpoch, bumpSession,
  }), [user, booting, login, register, logout, refresh, acceptSession, sessionEpoch, bumpSession]);

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

/* --------------------------------- Realtime -------------------------------- */

export function useRealtime() {
  const ctx = useContext(RealtimeCtx);
  if (!ctx) throw new Error('useRealtime must be used inside AppProviders');
  return ctx;
}

function RealtimeProvider({ children }) {
  const { user, sessionEpoch } = useAuth();
  const toast = useToast();
  const [connected, setConnected] = useState(false);
  const [tick, setTick] = useState(0);

  const userId = user?._id || user?.id || null;

  useEffect(() => {
    if (!userId) {
      setConnected(false);
      return undefined;
    }
    // The session travels in the HttpOnly cookie; withCredentials lets the browser send it
    // on the cross-origin dev socket (same-origin in production).
    const socket = io(URL || window.location.origin, {
      withCredentials: true,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
    });
    const refresh = () => setTick((t) => t + 1);
    const liveEvents = ['appointment:updated', 'queue:updated', 'queue:position', 'waitlist:slot', 'billing:updated'];
    liveEvents.forEach((event) => socket.on(event, refresh));
    const onNotification = (notification) => {
      refresh();
      toast.push({
        tone: 'info',
        icon: 'bell',
        title: notification.title || 'New notification',
        message: notification.message,
        duration: 5500,
      });
    };
    socket.on('notification:new', onNotification);
    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', () => setConnected(false));
    return () => {
      socket.close();
      setConnected(false);
    };
  }, [userId, sessionEpoch, toast]);

  const value = useMemo(() => ({ connected, tick }), [connected, tick]);
  return <RealtimeCtx.Provider value={value}>{children}</RealtimeCtx.Provider>;
}

/* --------------------------------- Wrapper -------------------------------- */

export function AppProviders({ children }) {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <RealtimeProvider>{children}</RealtimeProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
