import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { asHuman } from '../captcha';
import { errorKey } from '../errors';
import { useI18n, type I18nKey } from '../i18n';
import { product, sharedDemo } from '../product';
import { LocalStore } from './local';
import { createLiveStore } from './live';
import { seenBy, watchQuery, whoIn, type Answer } from './query';
import { STALE_AFTER, PATIENCE, keepPlace, markStale, occupied, refresher } from './refresh';
import { SharedStore } from './shared';
import type { Store } from './types';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

type Subscribable = Store & { subscribe(fn: () => void): () => void };

export const store: Subscribable = sharedDemo ? new SharedStore(product) : url && key && import.meta.env.MODE !== 'demo'
  ? createLiveStore(url, key, product, undefined, import.meta.env.VITE_GOOGLE_SIGNIN === 'on' ? ['google'] : [], asHuman)
  : new LocalStore(product);

const subscribe = (fn: () => void) => store.subscribe(fn);
const who = () => whoIn(store);

/**
 * Runs an async query and re-runs it whenever the store changes. A failed refresh keeps the last data; retry() loads again. When somebody else is signed in, the data is gone at once.
 * refresh: also every 30 seconds in live mode, quietly. While somebody types or has a dialog open, the page keeps what it has; whileBusy can add what is new.
 * When that did not work for some minutes, <Stale> in the frame of the page says so.
 */
export function useQuery<T>(fn: () => Promise<T>, deps: unknown[] = [], { refresh = false, whileBusy }: { refresh?: boolean; whileBusy?(old: T, next: T): T } = {}) {
  const { t } = useI18n();
  const me = useSyncExternalStore(subscribe, who);
  const [answer, setAnswer] = useState<Answer<T>>({ who: me, error: null, loading: true });
  const [tries, setTries] = useState(0);
  const fnRef = useRef(fn), busyRef = useRef(whileBusy), dataRef = useRef<T>();
  fnRef.current = fn; busyRef.current = whileBusy;

  useEffect(() => {
    setAnswer((old) => ({ ...seenBy(old, me), loading: true }));
    dataRef.current = undefined;
    let good = Date.now(); const own = {};
    const watch = watchQuery(store, () => fnRef.current(), (a) => {
      if ('data' in a) { dataRef.current = a.data; good = Date.now(); markStale(own, false); }
      setAnswer((old) => ({ ...seenBy(old, a.who), ...a, loading: false }));
    });
    if (!refresh || store.mode === 'demo') return watch;
    const leave = refresher.add(async () => {
      if (dataRef.current === undefined) return true; // the page says itself that it could not load, and offers to try again
      const worked = await watch.quiet((next) => {
        const old = dataRef.current as T, busy = occupied(), wanted = busy ? busyRef.current?.(old, next) ?? old : next;
        const same = JSON.stringify(wanted) === JSON.stringify(old), show = same ? old : wanted;
        good = Date.now();
        if (busy && same) { markStale(own, false); return; }
        dataRef.current = show;
        // Also when nothing changed: time passes too, and a deadline can be over by now
        keepPlace(() => { markStale(own, false); setAnswer((a) => ({ ...a, data: show, error: null, loading: false })); });
      }, PATIENCE);
      if (worked === false && Date.now() - good > STALE_AFTER) keepPlace(() => markStale(own, true));
      return worked !== false;
    });
    return () => { leave(); watch(); markStale(own, false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, me, tries, refresh]);

  const retry = useCallback(() => setTries((n) => n + 1), []);
  const { data, error, loading } = seenBy(answer, me);
  return { data, error: error && t(error), loading, retry };
}

/** Wraps an action with busy + error state for buttons. Throw messages listed in lib/errors.ts; the error comes back translated, and code says which one it is. */
export function useAction() {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<I18nKey | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true); setError(null);
    try { return await fn(); }
    catch (e) { setError(errorKey((e as Error).message)); return undefined; }
    finally { setBusy(false); }
  }, []);
  return { busy, error: error && t(error), code: error, run, setError };
}

export type { Store } from './types';
