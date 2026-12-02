import { useEffect, useRef, useState } from 'react';
import { useRouterState } from '@tanstack/react-router';
import { subscribeActivity } from '@/lib/activity';

/**
 * Thin gradient bar at the top of the screen while a page or request is busy.
 * Appears only after 250 ms (fast actions never flash), creeps towards 90 %,
 * then completes and fades out.
 */
export function TopProgress() {
  const routing = useRouterState({ select: s => s.status === 'pending' });
  const [requests, setRequests] = useState(0);
  const [progress, setProgress] = useState(0);
  const [visible, setVisible] = useState(false);
  const busy = routing || requests > 0;
  const timers = useRef<number[]>([]);

  useEffect(() => subscribeActivity(setRequests), []);

  useEffect(() => {
    const clear = () => { timers.current.forEach(t => window.clearTimeout(t)); timers.current = []; };
    clear();
    if (busy) {
      timers.current.push(window.setTimeout(() => { setVisible(true); setProgress(0.15); }, 250));
      const creep = window.setInterval(() => setProgress(p => (p > 0 ? Math.min(0.9, p + (0.9 - p) * 0.12) : p)), 300);
      return () => { clear(); window.clearInterval(creep); };
    }
    setProgress(p => (p > 0 ? 1 : 0));
    timers.current.push(window.setTimeout(() => { setVisible(false); setProgress(0); }, 400));
    return clear;
  }, [busy]);

  return (
    <div className="top-progress" aria-hidden="true">
      <i style={{ transform: `scaleX(${progress})`, opacity: visible ? 1 : 0 }} />
    </div>
  );
}
