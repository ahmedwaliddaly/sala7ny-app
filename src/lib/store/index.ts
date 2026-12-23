import { useCallback, useEffect, useRef, useState } from 'react';
import { product } from '../product';
import { LocalStore } from './local';
import { SupabaseStore } from './supabase';
import type { Store } from './types';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

type Subscribable = Store & { subscribe(fn: () => void): () => void };

export const store: Subscribable = url && key && import.meta.env.MODE !== 'demo'
  ? new SupabaseStore(url, key)
  : new LocalStore(product);

/** Runs an async query and re-runs it whenever the store changes. */
export function useQuery<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const run = useCallback(() => {
    let alive = true;
    fnRef.current()
      .then((d) => { if (alive) { setData(d); setError(null); } })
      .catch((e: Error) => { if (alive) setError(e.message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    setLoading(true);
    let cancel = run();
    const unsub = store.subscribe(() => { cancel(); cancel = run(); });
    return () => { cancel(); unsub(); };
  }, [run]);

  return { data, error, loading };
}

/** Wraps an action with busy + error state for buttons. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true); setError(null);
    try { return await fn(); }
    catch (e) { setError((e as Error).message); return undefined; }
    finally { setBusy(false); }
  }, []);
  return { busy, error, run, setError };
}

export type { Store } from './types';
