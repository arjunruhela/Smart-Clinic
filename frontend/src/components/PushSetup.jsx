import { useCallback, useEffect, useState } from 'react';
import { BellRing, BellOff, Loader2, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import { useToast } from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import { Badge, Button } from './ui';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

const supported = () => (
  typeof window !== 'undefined'
  && 'serviceWorker' in navigator
  && 'PushManager' in window
  && 'Notification' in window
);

/**
 * Lets the signed-in user turn browser push notifications on or off.
 * Push delivery needs VAPID keys on the server; when they are missing the card explains
 * that in-app notifications and live Socket.IO updates keep working.
 */
export default function PushSetup({ compact = false }) {
  const toast = useToast();
  const config = useResource('/notifications/push/config');
  const [subscribed, setSubscribed] = useState(false);
  const [permission, setPermission] = useState(() => (supported() ? Notification.permission : 'unsupported'));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const refreshSubscription = useCallback(async () => {
    if (!supported()) return;
    try {
      const registration = await navigator.serviceWorker.getRegistration('/');
      const sub = await registration?.pushManager?.getSubscription();
      setSubscribed(Boolean(sub));
      setPermission(Notification.permission);
    } catch {
      setSubscribed(false);
    }
  }, []);

  useEffect(() => {
    refreshSubscription();
  }, [refreshSubscription]);

  const enable = async () => {
    setError('');
    if (!supported()) {
      setError('This browser does not support push notifications. In-app alerts still work.');
      return;
    }
    if (!config.data?.enabled) {
      setError('Browser push is not configured on this server yet.');
      return;
    }
    setBusy('enable');
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== 'granted') {
        setError('Notifications are blocked in your browser settings. Allow notifications for this site to turn them on.');
        return;
      }
      const registration = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      let sub = await registration.pushManager.getSubscription();
      if (!sub) {
        sub = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(config.data.publicKey),
        });
      }
      const payload = sub.toJSON();
      await api('/notifications/push/subscribe', {
        method: 'POST',
        body: {
          endpoint: payload.endpoint,
          keys: { p256dh: payload.keys.p256dh, auth: payload.keys.auth },
          userAgent: navigator.userAgent.slice(0, 250),
        },
      });
      setSubscribed(true);
      toast.success('Browser notifications on', 'Appointment reminders and billing updates will pop up here.');
    } catch (err) {
      setError(err.message || 'Could not enable browser notifications.');
    } finally {
      setBusy('');
    }
  };

  const disable = async () => {
    setError('');
    setBusy('disable');
    try {
      const registration = await navigator.serviceWorker.getRegistration('/');
      const sub = await registration?.pushManager?.getSubscription();
      if (sub) {
        await api('/notifications/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } });
        await sub.unsubscribe();
      } else {
        await api('/notifications/push/unsubscribe', { method: 'POST', body: {} });
      }
      setSubscribed(false);
      toast.success('Browser notifications off', 'You will still see alerts inside SmartClinic.');
    } catch (err) {
      setError(err.message || 'Could not turn off browser notifications.');
    } finally {
      setBusy('');
    }
  };

  const enabledOnServer = Boolean(config.data?.enabled);

  return (
    <div className={compact ? 'push-setup is-compact' : 'push-setup'}>
      <div className="push-setup-head">
        <span className="push-setup-icon"><BellRing size={18} aria-hidden="true" /></span>
        <div>
          <strong>Browser notifications</strong>
          <p className="muted small">
            Get appointment reminders and billing alerts as desktop or phone notifications, even when this tab is closed.
          </p>
        </div>
        {subscribed
          ? <Badge tone="green" dot>On</Badge>
          : <Badge tone="slate" dot>Off</Badge>}
      </div>

      {config.loading && !config.data ? (
        <p className="muted small"><Loader2 size={14} className="spin" aria-hidden="true" /> Checking push settings…</p>
      ) : !supported() ? (
        <p className="inline-note"><BellOff size={15} aria-hidden="true" /> This browser does not support web push. In-app notifications and live updates still work.</p>
      ) : !enabledOnServer ? (
        <p className="inline-note">
          <ShieldCheck size={15} aria-hidden="true" />
          Browser push is not configured on this server. In-app notifications still arrive live; ask the administrator to set
          {' '}<code>VAPID_PUBLIC_KEY</code> and <code>VAPID_PRIVATE_KEY</code>.
        </p>
      ) : (
        <>
          {permission === 'denied' && (
            <p className="inline-note is-warn">
              Notifications are blocked for this site. Allow them in your browser&apos;s site settings, then try again.
            </p>
          )}
          <div className="push-setup-actions">
            {subscribed ? (
              <Button variant="secondary" size="sm" icon={BellOff} loading={busy === 'disable'} onClick={disable}>
                Turn off on this browser
              </Button>
            ) : (
              <Button size="sm" icon={BellRing} loading={busy === 'enable'} onClick={enable}>
                Enable browser notifications
              </Button>
            )}
            <span className="muted small">Works on localhost and HTTPS sites.</span>
          </div>
        </>
      )}
      {error && <p className="inline-note is-error" role="alert">{error}</p>}
    </div>
  );
}
