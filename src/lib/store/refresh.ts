// Keeps an open page up to date in live mode, quietly: every 30 seconds while somebody can see it, and at once when they come back.
// The demo doesn't need it: there, every change arrives by itself.
import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

export const EVERY = 30_000, LONGEST = 300_000, STALE_AFTER = 180_000, PATIENCE = 20_000;
/** One quiet load of one query. False: it failed. */
type Run = () => Promise<boolean>;
interface World { visible(): boolean; /** Coming back to the page, or back online. */ onReturn(fn: () => void): void }

const browser: World = {
  visible: () => typeof document !== 'undefined' && document.visibilityState === 'visible',
  onReturn(fn) {
    if (typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', fn); addEventListener('focus', fn); addEventListener('online', fn); addEventListener('pageshow', fn);
  },
};

/** One clock for all queries of the page. After an error it waits twice as long, up to 5 minutes. */
export function createRefresher(world: World = browser) {
  const runs = new Set<Run>();
  let timer: ReturnType<typeof setTimeout> | undefined, wait = EVERY, last = 0, busy = false, listening = false;
  const plan = (ms = wait) => { clearTimeout(timer); timer = runs.size && world.visible() ? setTimeout(go, ms) : undefined; };
  async function go() {
    if (busy || !world.visible()) return; // a hidden page asks nothing, and starts again when somebody returns
    busy = true; last = Date.now();
    const all = await Promise.all([...runs].map((r) => r().catch(() => false)));
    busy = false;
    wait = all.every(Boolean) ? EVERY : Math.min(wait * 2, LONGEST);
    plan();
  }
  /** Several of these events come together, so one within 2 seconds is enough. */
  const back = () => { if (!world.visible()) { clearTimeout(timer); timer = undefined; } else if (Date.now() - last > 2000) void go(); else if (!timer) plan(); };
  return {
    add(run: Run) {
      if (!listening) { listening = true; world.onReturn(back); }
      runs.add(run); if (!timer && !busy) plan();
      return () => { runs.delete(run); if (!runs.size) { clearTimeout(timer); timer = undefined; } };
    },
    /** In a moment, for what had to wait. */
    soon(ms = 400) { if (runs.size) plan(ms); },
  };
}
export const refresher = createRefresher();

// ---------- Out of date ----------
const old = new Set<object>(), readers = new Set<() => void>();
/** One query says that it could not be refreshed for some minutes, or that it is fine again. */
export function markStale(who: object, yes: boolean) { if (old.has(who) === yes) return; if (yes) old.add(who); else old.delete(who); for (const r of [...readers]) r(); }
/** True when something on this page may be out of date. <Stale> shows it, once for the whole page. */
export const useStale = () => useSyncExternalStore((r) => { readers.add(r); return () => { readers.delete(r); }; }, () => old.size > 0);

// ---------- Never in somebody's way ----------
let dialogs = 0, held = false;
/** Every open dialog says so. Closing the last one brings what had to wait. */
export function dialogOpen() {
  dialogs++;
  return () => { dialogs--; if (!dialogs && held) { held = false; refresher.soon(); } };
}
const FIELD = 'input:not([type=checkbox]):not([type=radio]):not([type=button]), textarea, select';
const typing = () => !!document.activeElement?.matches(FIELD);
/** True while a dialog is open or somebody is in a field. What is on the page then stays as it is. */
export const occupied = () => { const yes = dialogs > 0 || typing(); if (yes) held = true; return yes; };

/** For a list while somebody is occupied: everything stays as it was, and only what is new is added. */
export const addNew = <T extends { id: string }>(old: T[], next: T[]) => { const had = new Set(old.map((x) => x.id)), more = next.filter((x) => !had.has(x.id)); return more.length ? [...old, ...more] : old; };

/** Changes the page without moving what somebody is looking at: what was in the middle of the screen, or the field they are in, stays where it was. */
export function keepPlace(change: () => void) {
  const field = typing() ? document.activeElement : null;
  const mark = field ?? (scrollY > 0 ? document.elementFromPoint(innerWidth / 2, innerHeight / 2) : null);
  if (!mark || mark === document.body || mark === document.documentElement) { flushSync(change); return; }
  const root = document.documentElement, before = mark.getBoundingClientRect().top, own = root.style.overflowAnchor;
  root.style.overflowAnchor = 'none'; // the browser would correct it a second time
  flushSync(change);
  const moved = mark.isConnected ? mark.getBoundingClientRect().top - before : 0;
  if (Math.abs(moved) > 1) scrollBy({ top: moved, behavior: 'instant' });
  requestAnimationFrame(() => { root.style.overflowAnchor = own; });
}
