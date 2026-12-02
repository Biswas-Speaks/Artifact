import { useCallback, useEffect, useState } from 'react';
import { request, errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
type Order = { id: string; plan_id: string | null; item_name: string; status: string; created_at: string };
export function PaymentRecovery({ onRecovered }: { onRecovered: () => void }) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => { const data = await request<{ orders: Order[] }>('/api/subscriptions/orders'); setOrders(data.orders.filter(o => o.status === 'created' || o.status === 'failed')); }, []);
  useEffect(() => { void load().catch(e => setError(errorMessage(e))); }, [load]);
  return <section className="my-6 rounded border p-4">
    <h2 className="font-semibold">Payment recovery</h2><p className="text-sm text-muted-foreground">Paid but your plan is not active? Check your recent order. This does not charge you again.</p>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    <Button variant="outline" onClick={() => void load().catch(e => setError(errorMessage(e)))}>Refresh orders</Button>
    {orders.map(order => <div key={order.id} className="mt-2 flex flex-wrap items-center gap-3 text-sm"><span>{order.item_name} · {new Date(order.created_at).toLocaleDateString()}</span>
      <Button disabled={busy !== null} onClick={() => { setBusy(order.id); setError(''); void request('/api/subscriptions/reconcile', { method: 'POST', body: JSON.stringify({ orderId: order.id }) })
        .then(async () => { await load(); onRecovered(); }).catch(e => setError(errorMessage(e))).finally(() => setBusy(null)); }}>{busy === order.id ? 'Checking…' : 'Check payment'}</Button>
    </div>)}
    {!orders.length && <p className="mt-2 text-sm">No pending recent orders.</p>}
  </section>;
}
