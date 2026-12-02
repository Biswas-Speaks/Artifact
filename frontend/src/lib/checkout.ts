/**
 * One Razorpay checkout for plans and add-ons.
 * On success it announces `biswa:billing-changed`, so open pages refresh their
 * limits and plan state without a reload.
 */
export type CheckoutItem = { planId: string } | { addonId: string };
export type CheckoutPrefill = { name?: string; email?: string };

export const BILLING_CHANGED = 'biswa:billing-changed';
export const announceBillingChanged = () => window.dispatchEvent(new Event(BILLING_CHANGED));

interface OrderResponse { orderId: string; keyId: string; amount: number; currency: string; itemName: string; error?: string }
interface RazorpayResponse { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }
type RazorpayCtor = new (options: Record<string, unknown>) => { open: () => void; on: (event: string, cb: (e: { error?: { description?: string } }) => void) => void };

let scriptPromise: Promise<void> | null = null;
function loadRazorpay(): Promise<void> {
  if ((window as unknown as { Razorpay?: RazorpayCtor }).Razorpay) return Promise.resolve();
  scriptPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve();
    script.onerror = () => { scriptPromise = null; reject(new Error('Could not load the payment window. Check your connection and retry.')); };
    document.body.appendChild(script);
  });
  return scriptPromise;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Payment request failed. Please retry.');
  return data as T;
}

/**
 * Opens checkout and resolves when the purchase is active.
 * Resolves `null` if the buyer closed the window without paying.
 */
export async function startCheckout(item: CheckoutItem, prefill: CheckoutPrefill = {}): Promise<{ itemName: string } | null> {
  const order = await post<OrderResponse>('/api/subscriptions/create-order', item);
  await loadRazorpay();
  const Razorpay = (window as unknown as { Razorpay: RazorpayCtor }).Razorpay;
  return new Promise((resolve, reject) => {
    let settled = false;
    const rzp = new Razorpay({
      key: order.keyId,
      amount: order.amount,
      currency: order.currency || 'INR',
      name: 'Biswa Artifacts',
      description: order.itemName,
      order_id: order.orderId,
      prefill,
      theme: { color: '#6755f6' },
      handler: async (response: RazorpayResponse) => {
        settled = true;
        try {
          await post('/api/subscriptions/verify-payment', { ...response, ...item });
          announceBillingChanged();
          resolve({ itemName: order.itemName });
        } catch (error) {
          reject(new Error(`${error instanceof Error ? error.message : 'Verification failed.'} If money was taken, open Billing → "Check payment"; you will not be charged twice.`));
        }
      },
      modal: { ondismiss: () => { if (!settled) resolve(null); } },
    });
    // Razorpay keeps the window open after a failed attempt so the buyer can retry.
    rzp.on('payment.failed', () => announceBillingChanged());
    rzp.open();
  });
}

export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
