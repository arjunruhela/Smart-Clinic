import { useCallback, useRef, useState } from 'react';
import { CreditCard, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import { useToast } from '../context/AppProviders';
import { useResource } from '../hooks/useResource';
import { formatINR } from '../lib/format';
import { Button } from './ui';

let scriptPromise = null;

function loadCheckoutScript() {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-razorpay-checkout]');
    if (existing) {
      existing.addEventListener('load', () => resolve(window.Razorpay));
      existing.addEventListener('error', () => reject(new Error('The payment gateway could not be loaded.')));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.dataset.razorpayCheckout = 'true';
    script.onload = () => resolve(window.Razorpay);
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error('The payment gateway could not be loaded. Check your internet connection.'));
    };
    document.body.appendChild(script);
  });
  return scriptPromise;
}

function newKey() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * "Pay online" button backed by Razorpay Checkout.
 * The backend creates the order and verifies the signature; only the public key id reaches the browser.
 * When the server has no Razorpay keys configured, online payment is disabled with a clear note so
 * patients know to pay at the facility instead.
 */
export default function RazorpayPayButton({
  invoice, amount, onPaid, variant = 'primary', size = 'md', className, label,
}) {
  const toast = useToast();
  const config = useResource('/payments/config');
  const [busy, setBusy] = useState(false);
  const idempotencyRef = useRef({});

  const payable = Number(
    amount ?? (invoice?.balanceDue > 0 ? invoice.balanceDue : Math.max(0, Number(invoice?.total || 0) - Number(invoice?.amountPaid || 0))),
  );
  const eligible = invoice && invoice.finalized !== false
    && !['paid', 'refunded'].includes(invoice.status) && payable >= 1;

  const verify = useCallback(async (response) => {
    try {
      const { data } = await api('/payments/razorpay/verify', {
        method: 'POST',
        body: {
          razorpay_order_id: response.razorpay_order_id,
          razorpay_payment_id: response.razorpay_payment_id,
          razorpay_signature: response.razorpay_signature,
        },
      });
      toast.success('Payment successful', `${formatINR(payable)} received for invoice ${invoice.invoiceNo || ''}.`.trim());
      onPaid?.(data);
    } catch (error) {
      toast.error('Payment verification failed', error.message);
      onPaid?.({ failed: true });
    } finally {
      setBusy(false);
    }
  }, [invoice, payable, onPaid, toast]);

  const pay = async () => {
    if (!invoice || busy) return;
    setBusy(true);
    try {
      const Razorpay = await loadCheckoutScript();
      const key = idempotencyRef.current[`${invoice._id}:${payable}`]
        || (idempotencyRef.current[`${invoice._id}:${payable}`] = newKey());
      const { data: order } = await api('/payments/razorpay/order', {
        method: 'POST',
        body: { invoiceId: invoice._id, amount: payable, idempotencyKey: key },
      });
      delete idempotencyRef.current[`${invoice._id}:${payable}`];
      const checkout = new Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency || 'INR',
        name: order.organizationName || 'SmartClinic',
        description: order.description || `Invoice ${order.invoiceNo || ''}`,
        order_id: order.orderId,
        prefill: order.prefill || {},
        remember_customer: true,
        theme: { color: '#0f9d8a' },
        handler: (response) => { verify(response); },
        modal: {
          ondismiss: () => {
            setBusy(false);
            toast.info('Payment cancelled', 'No money was deducted. You can pay online or at the facility anytime.');
          },
        },
      });
      checkout.on?.('payment.failed', (response) => {
        setBusy(false);
        const reason = response?.error?.description || 'The payment could not be completed.';
        toast.error('Payment failed', reason);
        onPaid?.({ failed: true });
      });
      checkout.open();
    } catch (error) {
      setBusy(false);
      toast.error('Could not start online payment', error.message);
      onPaid?.({ failed: true, message: error.message });
    }
  };

  if (config.loading && !config.data) {
    return <Button variant={variant} size={size} className={className} loading disabled>Pay online</Button>;
  }
  if (!config.data?.enabled) {
    return (
      <div className={`pay-online-off ${className || ''}`}>
        <Button variant={variant} size={size} icon={CreditCard} disabled>Pay online</Button>
        <span className="pay-online-note">
          <ShieldCheck size={13} aria-hidden="true" />
          Online payments are not enabled on this server yet. Please pay at the facility.
        </span>
      </div>
    );
  }
  if (!eligible) return null;

  return (
    <Button
      variant={variant}
      size={size}
      className={className}
      icon={CreditCard}
      loading={busy}
      onClick={pay}
    >
      {label || `Pay ${formatINR(payable)} online`}
    </Button>
  );
}
