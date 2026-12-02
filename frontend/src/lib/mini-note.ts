import { useSyncExternalStore } from 'react';

/**
 * Which notebook is open in the floating mini note. It lives above the router,
 * so the note stays open while moving around the studio.
 */
type State = { id: string | null; win: Window | null };
let state: State = { id: null, win: null };
const listeners = new Set<() => void>();
let flush: (() => Promise<void>) | null = null;

function set(next: State) { state = next; listeners.forEach(l => l()); }

/** Show a notebook in the mini note; `win` is an already opened Picture-in-Picture window. */
export function openMiniNote(id: string, win: Window | null = null) { set({ id, win }); }
/** Move the mini note into (or back out of) a floating window. */
export function setMiniWindow(win: Window | null) { if (state.id) set({ ...state, win }); }
/** Close the mini note after it saves any pending edits. */
export async function closeMiniNote() {
  try { await flush?.(); } finally { set({ id: null, win: null }); }
}
/** The mini note registers how to save its pending edits. */
export function registerMiniFlush(fn: (() => Promise<void>) | null) { flush = fn; }

export function useMiniNote(): State {
  return useSyncExternalStore(
    cb => { listeners.add(cb); return () => listeners.delete(cb); },
    () => state,
    () => state,
  );
}
