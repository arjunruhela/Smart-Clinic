import {
  useEffect, useMemo, useRef, useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  NavLink, Outlet, useLocation, useNavigate,
} from 'react-router-dom';
import {
  AlarmClock, BadgeCheck, Bell, BellOff, Bot, Building2, CalendarCheck2, CalendarClock, CalendarDays,
  CalendarPlus, CalendarX2, CheckCheck, ChevronDown, Command, ConciergeBell,
  CornerDownLeft, FileHeart, HeartPulse, Hourglass, Info, LayoutDashboard, ListOrdered, LogOut,
  MapPinned, Menu, Moon, Pill, Receipt, Search, ScrollText, ShieldCheck, Sparkles, Stethoscope, Sun, UserRound, Users, UsersRound,
  Wifi, WifiOff, X,
} from 'lucide-react';
import { api } from '../api';
import {
  useAuth, useRealtime, useTheme, useToast,
} from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import {
  ROLE_LABEL, formatDate, timeAgo,
} from '../lib/format';
import {
  Avatar, Badge, cx,
} from './ui';
import { AiChatPanel } from './AiChat';

export const NAVIGATION = {
  patient: [
    { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true, title: 'Overview', subtitle: 'Your health at a glance' },
    { to: '/nearby', label: 'Find care', icon: MapPinned, title: 'Find care nearby', subtitle: 'Hospitals and clinics around you, on the map' },
    { to: '/doctors', label: 'Find doctors', icon: Stethoscope, title: 'Find doctors', subtitle: 'Search doctors across every organization and book a slot' },
    { to: '/book', label: 'Book a visit', icon: CalendarPlus, title: 'Book a visit', subtitle: 'Find a doctor and pick a time that suits you' },
    { to: '/ai/assistant', label: 'AI assistant', icon: Sparkles, title: 'AI Health Assistant', subtitle: 'Ask health questions, find care and book appointments with AI — in English or Hindi' },
    { to: '/appointments', label: 'Appointments', icon: CalendarDays, title: 'Appointments', subtitle: 'Upcoming visits, live queue status and past appointments' },
    { to: '/records', label: 'Health records', icon: FileHeart, title: 'Health records', subtitle: 'Consultations, prescriptions and visit history' },
    { to: '/billing', label: 'Billing', icon: Receipt, title: 'Billing & payments', subtitle: 'Invoices, online payments and your payment history' },
  ],
  doctor: [
    { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true, title: 'Overview', subtitle: 'Your day at the clinic' },
    { to: '/queue', label: 'Live queue', icon: ListOrdered, title: 'Live queue', subtitle: 'Who is in the room and who is waiting' },
    { to: '/appointments', label: 'Appointments', icon: CalendarDays, title: 'Appointments', subtitle: 'Schedule, start consultations and review records' },
    { to: '/availability', label: 'Availability', icon: CalendarClock, title: 'Availability', subtitle: 'Weekly hours, slot length and time off' },
    { to: '/billing', label: 'Billing', icon: Receipt, title: 'Billing & payments', subtitle: 'Invoices raised for your patients' },
  ],
  receptionist: [
    { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true, title: 'Overview', subtitle: 'Front desk snapshot for today' },
    { to: '/front-desk', label: 'Front desk', icon: ConciergeBell, title: 'Front desk', subtitle: 'Register patients, book visits and add walk-ins' },
    { to: '/appointments', label: 'Appointments', icon: CalendarDays, title: 'Appointments', subtitle: 'Check in patients and manage the clinic day' },
    { to: '/queue', label: 'Live queue', icon: ListOrdered, title: 'Live queue', subtitle: 'Real-time queue for every doctor' },
    { to: '/billing', label: 'Billing', icon: Receipt, title: 'Billing & payments', subtitle: 'Invoices, cash payments and daily collection' },
  ],
  admin: [
    { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true, title: 'Overview', subtitle: 'Clinic performance and activity' },
    { to: '/admin/organizations', label: 'Approvals', icon: BadgeCheck, title: 'Organization approvals', subtitle: 'Review, approve and decline new hospital and clinic registrations' },
    { to: '/users', label: 'People', icon: UsersRound, title: 'People', subtitle: 'Doctors, staff and patient accounts' },
    { to: '/clinics', label: 'Clinics', icon: Building2, title: 'Clinics', subtitle: 'Locations, contact details and time zones' },
    { to: '/appointments', label: 'Appointments', icon: CalendarDays, title: 'Appointments', subtitle: 'Clinic-wide appointment board' },
    { to: '/billing', label: 'Billing', icon: Receipt, title: 'Billing & payments', subtitle: 'Invoices, payments and revenue reports across organizations' },
    { to: '/ai/analytics', label: 'AI analytics', icon: Sparkles, title: 'AI analytics', subtitle: 'Ask AI about appointments, doctors, patients and revenue across organizations' },
    { to: '/audit', label: 'Audit trail', icon: ScrollText, title: 'Audit trail', subtitle: 'Who did what, and when' },
    { to: '/admin/privacy-requests', label: 'Privacy requests', icon: ShieldCheck, title: 'Privacy requests', subtitle: 'Review correction, erasure and consent-withdrawal requests' },
  ],
  org_admin: [
    { to: '/org', label: 'Overview', icon: LayoutDashboard, end: true, title: 'Organization overview', subtitle: 'Appointments, revenue and your care team at a glance' },
    { to: '/appointments', label: 'Appointments', icon: CalendarDays, title: 'Appointments', subtitle: 'Every appointment in your organization' },
    { to: '/billing', label: 'Billing', icon: Receipt, title: 'Billing & payments', subtitle: 'Invoices, payments and revenue reports for your organization' },
    { to: '/ai/analytics', label: 'AI analytics', icon: Sparkles, title: 'AI analytics', subtitle: 'Ask AI about your organization’s appointments, doctors, patients and revenue' },
    { to: '/org/doctors', label: 'Doctors', icon: Stethoscope, title: 'Doctors', subtitle: 'Add doctors, set consultation fees and manage availability' },
    { to: '/org/staff', label: 'Staff', icon: UsersRound, title: 'Staff', subtitle: 'Receptionists and administrators in your organization' },
    { to: '/org/patients', label: 'Patients', icon: Users, title: 'Patients', subtitle: 'Search and register patients for your organization' },
    { to: '/org/profile', label: 'Organization', icon: Building2, title: 'Organization profile', subtitle: 'Address, map location, logo and specialties' },
    { to: '/org/audit', label: 'Audit trail', icon: ScrollText, title: 'Audit trail', subtitle: 'Who did what in your organization, and when' },
  ],
};

const PROFILE_ITEM = {
  to: '/profile', label: 'Profile', icon: UserRound, title: 'Profile', subtitle: 'Your details, preferences and password',
};

const NOTIF_ICONS = {
  booked: CalendarCheck2,
  cancelled: CalendarX2,
  rescheduled: CalendarClock,
  reminder: AlarmClock,
  waitlist: Hourglass,
  prescription: Pill,
  queue: Users,
  billing: Receipt,
  organization: Building2,
  system: Info,
};

const NOTIF_TONES = {
  booked: 'blue',
  cancelled: 'rose',
  rescheduled: 'violet',
  reminder: 'amber',
  waitlist: 'amber',
  prescription: 'teal',
  queue: 'violet',
  billing: 'green',
  organization: 'sky',
  system: 'slate',
};

function CommandPalette({ open, onClose, commands }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    setQuery('');
    setIndex(0);
    const timer = setTimeout(() => inputRef.current?.focus(), 40);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter((command) => `${command.label} ${command.hint}`.toLowerCase().includes(q));
  }, [commands, query]);

  useEffect(() => {
    if (index >= filtered.length) setIndex(0);
  }, [filtered.length, index]);

  if (!open) return null;

  const run = (command) => {
    if (!command) return;
    onClose();
    command.run();
  };

  return createPortal(
    <div
      className="cmd-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="cmd-card" role="dialog" aria-modal="true" aria-label="Quick navigation">
        <div className="cmd-input-row">
          <Search size={18} aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => { setQuery(event.target.value); setIndex(0); }}
            placeholder="Search pages and actions…"
            aria-label="Search pages and actions"
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setIndex((i) => Math.min(i + 1, filtered.length - 1));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setIndex((i) => Math.max(i - 1, 0));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                run(filtered[index]);
              }
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <div className="cmd-list">
          {filtered.length === 0 ? (
            <div className="cmd-empty">No pages or actions match “{query}”</div>
          ) : filtered.map((command, itemIndex) => {
            const Icon = command.icon;
            return (
              <button
                key={command.id}
                type="button"
                className={cx('cmd-item', itemIndex === index && 'is-active')}
                onMouseEnter={() => setIndex(itemIndex)}
                onClick={() => run(command)}
              >
                <span className="cmd-item-icon"><Icon size={17} aria-hidden="true" /></span>
                <span className="cmd-item-text">
                  <strong>{command.label}</strong>
                  <small>{command.hint}</small>
                </span>
                {itemIndex === index && <CornerDownLeft size={14} className="cmd-enter" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        <div className="cmd-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
          <span><kbd>↵</kbd> open</span>
          <span><kbd>esc</kbd> close</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function NotificationsPopover({
  notifications, unread, onItemClick, onMarkAll, onClose,
}) {
  const { data, loading, error, reload } = notifications;
  const list = data || [];
  return (
    <div className="popover notif-pop" role="dialog" aria-label="Notifications">
      <header className="notif-head">
        <div>
          <strong>Notifications</strong>
          <span className="muted small">{unread > 0 ? `${unread} unread` : 'You are all caught up'}</span>
        </div>
        <button
          type="button"
          className="text-btn"
          onClick={onMarkAll}
          disabled={unread === 0}
        >
          <CheckCheck size={14} aria-hidden="true" /> Mark all read
        </button>
      </header>
      <div className="notif-body">
        {loading && !data ? (
          <div className="notif-loading" aria-hidden="true">
            {[0, 1, 2].map((item) => (
              <div className="notif-skeleton" key={item}>
                <span className="skeleton skeleton-avatar" />
                <div className="skeleton-lines">
                  <span className="skeleton" style={{ width: '70%', height: 12 }} />
                  <span className="skeleton" style={{ width: '90%', height: 10 }} />
                </div>
              </div>
            ))}
          </div>
        ) : error && !data ? (
          <div className="popover-error">
            <p>{error}</p>
            <button type="button" className="text-btn" onClick={reload}>Try again</button>
          </div>
        ) : list.length === 0 ? (
          <div className="notif-empty">
            <span className="notif-empty-icon"><BellOff size={20} aria-hidden="true" /></span>
            <strong>No notifications yet</strong>
            <p>Booking updates, reminders and queue alerts will show up here.</p>
          </div>
        ) : (
          <ul className="notif-list">
            {list.map((item) => {
              const Icon = NOTIF_ICONS[item.type] || Bell;
              const tone = NOTIF_TONES[item.type] || 'slate';
              return (
                <li key={item._id}>
                  <button
                    type="button"
                    className={cx('notif-item', !item.readAt && 'is-unread')}
                    onClick={() => onItemClick(item)}
                  >
                    <span className={`notif-icon badge-${tone}`}><Icon size={16} aria-hidden="true" /></span>
                    <span className="notif-copy">
                      <strong>{item.title}</strong>
                      <span>{item.message}</span>
                      <small>{timeAgo(item.createdAt)}</small>
                    </span>
                    {!item.readAt && <span className="notif-unread-dot" aria-label="Unread" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <footer className="notif-foot">
        <button type="button" className="text-btn" onClick={onClose}>Close</button>
      </footer>
    </div>
  );
}

export default function AppShell() {
  const {
    user, logout,
  } = useAuth();
  const {
    connected, tick,
  } = useRealtime();
  const {
    theme, toggleTheme,
  } = useTheme();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [userMenu, setUserMenu] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiConversationId, setAiConversationId] = useState(null);

  const isOrgAdmin = user.role === 'org_admin';
  const isPatient = user.role === 'patient';
  const onAiRoute = location.pathname.startsWith('/ai');
  const orgProfile = useResource(isOrgAdmin ? '/org/profile' : null, { tick });
  const aiConfig = useResource(isPatient ? '/ai/config' : null, {});
  const orgApproved = !isOrgAdmin || orgProfile.data?.approvalStatus === 'approved';

  const navItems = useMemo(() => {
    const base = NAVIGATION[user.role] || [];
    const gated = isOrgAdmin && !orgApproved
      ? base.filter((item) => item.to === '/org' || item.to === '/org/profile')
      : base;
    return [...gated, PROFILE_ITEM];
  }, [user.role, isOrgAdmin, orgApproved]);
  const aiNavItem = navItems.find((item) => item.to === '/ai/assistant' || item.to === '/ai/analytics');
  const baseActive = navItems.find((item) => (
    item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)
  )) || (onAiRoute && aiNavItem) || navItems[0];
  const active = isPatient && location.pathname.startsWith('/ai/appointment') && aiNavItem
    ? {
      ...aiNavItem,
      title: 'AI Appointment Assistant',
      subtitle: 'Book, reschedule or cancel real appointments with AI — in English or Hindi',
    }
    : baseActive;

  const notifications = useResource('/notifications?limit=30', { tick });
  const unread = notifications.meta?.unread ?? (notifications.data || []).filter((item) => !item.readAt).length;

  useEffect(() => {
    document.title = `${active?.title || 'SmartClinic'} · SmartClinic`;
    setMobileOpen(false);
    setNotifOpen(false);
    setUserMenu(false);
  }, [location.pathname, active?.title]);

  useEffect(() => {
    const onKey = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!notifOpen && !userMenu) return undefined;
    const onDown = (event) => {
      if (!event.target.closest?.('.popover-wrap')) {
        setNotifOpen(false);
        setUserMenu(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [notifOpen, userMenu]);

  const commands = useMemo(() => [
    ...navItems.map((item) => ({
      id: item.to, label: item.label, hint: item.subtitle, icon: item.icon, run: () => navigate(item.to),
    })),
    {
      id: 'theme',
      label: theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
      hint: 'Appearance',
      icon: theme === 'dark' ? Sun : Moon,
      run: toggleTheme,
    },
    {
      id: 'logout', label: 'Sign out', hint: 'End this session', icon: LogOut, run: logout,
    },
  ], [navItems, theme, toggleTheme, navigate, logout]);

  const handleNotificationClick = async (item) => {
    setNotifOpen(false);
    if (!item.readAt) {
      try {
        await api(`/notifications/${item._id}/read`, { method: 'PATCH' });
        notifications.reload();
      } catch { /* non-blocking */ }
    }
    if (user.role === 'patient') {
      if (item.type === 'waitlist') navigate('/book');
      else if (item.type === 'prescription') navigate('/records');
      else if (item.type === 'billing') navigate('/billing');
      else navigate('/appointments');
    } else if (item.type === 'billing') {
      navigate('/billing');
    } else if (item.type === 'organization') {
      navigate(user.role === 'admin' ? '/admin/organizations' : '/org');
    } else if (user.role === 'org_admin') {
      navigate('/org');
    } else {
      navigate('/app');
    }
  };

  const markAllRead = async () => {
    try {
      await api('/notifications/read-all', { method: 'PATCH' });
      notifications.reload();
      toast.success('All caught up', 'Every notification is marked as read.');
    } catch (error) {
      toast.error('Could not update notifications', error.message);
    }
  };

  const handleLogout = async () => {
    setUserMenu(false);
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="app-shell">
      <aside className={cx('sidebar', mobileOpen && 'is-open')} aria-label="Primary">
        <div className="sidebar-glow sidebar-glow-a" aria-hidden="true" />
        <div className="sidebar-glow sidebar-glow-b" aria-hidden="true" />

        <NavLink to={isOrgAdmin ? '/org' : '/app'} className="brand" onClick={() => setMobileOpen(false)}>
          <span className="brand-mark"><HeartPulse size={21} strokeWidth={2.4} aria-hidden="true" /></span>
          <span className="brand-text">
            <strong>SmartClinic</strong>
            <small>Care, connected.</small>
          </span>
        </NavLink>

        <nav className="side-nav" aria-label="Workspace">
          <span className="side-label">Workspace</span>
          {navItems.filter((item) => item.to !== '/profile').map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => cx(
                  'side-link',
                  (isActive || (item.to.startsWith('/ai/') && onAiRoute)) && 'is-active',
                )}
                onClick={() => setMobileOpen(false)}
              >
                <Icon size={19} aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
          <span className="side-label side-label-gap">Account</span>
          <NavLink
            to="/profile"
            className={({ isActive }) => cx('side-link', isActive && 'is-active')}
            onClick={() => setMobileOpen(false)}
          >
            <UserRound size={19} aria-hidden="true" />
            <span>Profile</span>
          </NavLink>
        </nav>

        <div className="sidebar-foot">
          <div className={cx('sync-card', connected ? 'is-online' : 'is-offline')}>
            <span className="sync-pulse" aria-hidden="true">
              {connected ? <Wifi size={15} /> : <WifiOff size={15} />}
            </span>
            <div>
              <strong>{connected ? 'Live updates on' : 'Reconnecting…'}</strong>
              <small>{connected ? 'Queue & visits sync in real time' : 'Trying to reach the clinic server'}</small>
            </div>
          </div>
          <div className="side-user">
            <Avatar name={user.name} size="sm" />
            <div className="side-user-text">
              <strong>{user.name}</strong>
              <small>{ROLE_LABEL[user.role]}</small>
            </div>
            <button type="button" className="icon-btn on-dark" onClick={handleLogout} title="Sign out" aria-label="Sign out">
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>

      {mobileOpen && (
        <button
          type="button"
          className="sidebar-scrim"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <div className="main-area">
        <header className="topbar">
          <button
            type="button"
            className="icon-btn bordered mobile-menu"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
          >
            <Menu size={20} />
          </button>

          <div className="topbar-title">
            <h1>{active?.title}</h1>
            <p>{active?.subtitle}</p>
          </div>

          <div className="topbar-actions">
            <button type="button" className="search-pill" onClick={() => setPaletteOpen(true)} aria-label="Search pages and actions">
              <Search size={16} aria-hidden="true" />
              <span>Jump to…</span>
              <kbd><Command size={11} aria-hidden="true" />K</kbd>
            </button>

            <button type="button" className="icon-btn bordered" onClick={toggleTheme} aria-label="Toggle colour theme" title="Toggle colour theme">
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>

            <div className="popover-wrap">
              <button
                type="button"
                className={cx('icon-btn bordered bell-btn', notifOpen && 'is-active')}
                onClick={() => { setNotifOpen((v) => !v); setUserMenu(false); }}
                aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
                aria-expanded={notifOpen}
              >
                <Bell size={18} />
                {unread > 0 && <span className="bell-count">{unread > 9 ? '9+' : unread}</span>}
              </button>
              {notifOpen && (
                <NotificationsPopover
                  notifications={notifications}
                  unread={unread}
                  onItemClick={handleNotificationClick}
                  onMarkAll={markAllRead}
                  onClose={() => setNotifOpen(false)}
                />
              )}
            </div>

            <div className="popover-wrap">
              <button
                type="button"
                className="user-chip"
                onClick={() => { setUserMenu((v) => !v); setNotifOpen(false); }}
                aria-haspopup="menu"
                aria-expanded={userMenu}
              >
                <Avatar name={user.name} size="sm" />
                <span className="user-chip-name">{user.name.split(' ')[0]}</span>
                <ChevronDown size={15} aria-hidden="true" />
              </button>
              {userMenu && (
                <div className="popover menu-card" role="menu">
                  <div className="menu-head">
                    <Avatar name={user.name} size="md" />
                    <div>
                      <strong>{user.name}</strong>
                      <span>{user.email || ROLE_LABEL[user.role]}</span>
                    </div>
                  </div>
                  <button type="button" role="menuitem" onClick={() => { setUserMenu(false); navigate('/profile'); }}>
                    <UserRound size={16} aria-hidden="true" /> Profile & settings
                  </button>
                  <button type="button" role="menuitem" onClick={toggleTheme}>
                    {theme === 'dark' ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
                    {theme === 'dark' ? 'Light theme' : 'Dark theme'}
                  </button>
                  <button type="button" role="menuitem" className="menu-danger" onClick={handleLogout}>
                    <LogOut size={16} aria-hidden="true" /> Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="page" key={location.pathname}>
          <Outlet />
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} />

      {isPatient && !onAiRoute && (
        <>
          {aiOpen && (
            <section className="ai-widget" role="dialog" aria-label="SmartClinic AI assistant">
              <AiChatPanel
                compact
                mode="chat"
                config={aiConfig.data}
                conversationId={aiConversationId}
                onConversationId={setAiConversationId}
                onClose={() => setAiOpen(false)}
                onOpenFull={() => {
                  setAiOpen(false);
                  navigate(aiConversationId ? `/ai/assistant?c=${aiConversationId}` : '/ai/assistant');
                }}
                onOpenAppointment={() => {
                  setAiOpen(false);
                  navigate('/ai/appointment');
                }}
                onNavigate={(to) => {
                  setAiOpen(false);
                  navigate(to);
                }}
              />
            </section>
          )}
          <button
            type="button"
            className={cx('ai-fab', aiOpen && 'is-open')}
            onClick={() => setAiOpen((value) => !value)}
            aria-label={aiOpen ? 'Close SmartClinic AI assistant' : 'Open SmartClinic AI assistant'}
            aria-expanded={aiOpen}
            title="Ask SmartClinic AI"
          >
            {aiOpen ? <X size={20} aria-hidden="true" /> : <Bot size={21} aria-hidden="true" />}
            {!aiOpen && <span>Ask AI</span>}
          </button>
        </>
      )}
    </div>
  );
}
