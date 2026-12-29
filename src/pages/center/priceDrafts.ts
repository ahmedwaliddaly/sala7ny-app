import { useCallback, useEffect, useRef, useState } from 'react';
import type { PackagePrice } from '../../lib/types';
import { store } from '../../lib/store';

export function fields(price?: PackagePrice) {
  return {
    price: String(price?.price_egp ?? ''),
    km: String(price?.interval_km ?? ''),
    days: String(price?.interval_days ?? ''),
    includes: price?.includes ?? '',
  };
}
export type PriceFields = ReturnType<typeof fields>;
export type Draft = { pkg: string; model: number; base: PriceFields; value: PriceFields };
type Drafts = Record<string, Draft>;
type Fills = Record<string, { value: PriceFields; originalPrices: Record<number, number> }>;
export const draftKey = (pkg: string, model: number) => `${pkg}:${model}`;
export const equal = (a: PriceFields, b: PriceFields) =>
  a.price === b.price && a.km === b.km && a.days === b.days && a.includes === b.includes;

// The center layout stays mounted across routes. Session storage also survives a refresh.
export function usePriceDrafts(centerId: string) {
  const key = `sala7ny-prices-v1:${store.mode}:${centerId}`;
  // Drafts belong to one copy of the demo data. A reset starts a new copy, even while this page is closed.
  const demo = useRef(store.demoId?.());
  const [initial] = useState<{ drafts?: Drafts; fills?: Fills }>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) || '{}') ?? {};
      return saved.demo === demo.current ? saved : {};
    } catch { return {}; }
  });
  const [drafts, setDrafts] = useState(initial.drafts ?? {});
  const [fills, setFills] = useState(initial.fills ?? {});
  const dirty = Object.keys(drafts).length > 0 || Object.keys(fills).length > 0;
  const [storageFailed, setStorageFailed] = useState(false);
  useEffect(() => {
    try {
      if (dirty) sessionStorage.setItem(key, JSON.stringify({ drafts, fills, demo: demo.current }));
      else sessionStorage.removeItem(key);
      setStorageFailed(false);
    } catch { setStorageFailed(dirty); }
  }, [drafts, fills, dirty, key]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const clear = useCallback(() => {
    // Sign-out may unmount the layout before another effect runs.
    try { sessionStorage.removeItem(key); } catch { /* memory only */ }
    setDrafts({});
    setFills({});
  }, [key]);

  useEffect(() => store.subscribe(() => {
    const id = store.demoId?.();
    if (id === demo.current) return; // an ordinary update keeps the drafts
    demo.current = id;
    clear();
  }), [clear]);

  // Sign-out can unmount the other dashboard before a broadcast arrives.
  useEffect(() => {
    if (!dirty || store.mode !== 'demo') return;
    return store.subscribe(() => {
      void store.currentUser().then((user) => { if (!user) clear(); });
    });
  }, [dirty, clear]);

  // Only exchange the presence of drafts, never the edits themselves.
  useEffect(() => {
    if (!dirty || typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(key);
    channel.onmessage = ({ data }) => {
      if (data === 'reset') clear();
      if (data === 'check') channel.postMessage('dirty');
    };
    return () => channel.close();
  }, [dirty, key, clear]);
  async function hasDrafts() {
    if (dirty || typeof BroadcastChannel === 'undefined') return dirty;
    const channel = new BroadcastChannel(key);
    const found = await new Promise<boolean>((resolve) => {
      const timeout = window.setTimeout(() => resolve(false), 150);
      channel.onmessage = ({ data }) => {
        if (data === 'dirty') { window.clearTimeout(timeout); resolve(true); }
      };
      channel.postMessage('check');
    });
    channel.close();
    return found;
  }
  function clearTabs() {
    clear();
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(key);
    channel.postMessage('reset');
    channel.close();
  }

  function setFill(pkg: string, value: PriceFields, prices: PackagePrice[] = []) {
    setFills((current) => {
      const next = { ...current };
      if (equal(value, fields())) delete next[pkg];
      else next[pkg] = {
        value,
        originalPrices: current[pkg]?.originalPrices ?? Object.fromEntries(prices.map((p) => [p.car_model_id, p.price_egp])),
      };
      return next;
    });
  }
  function drop(draft: Draft) {
    setDrafts((current) => {
      const id = draftKey(draft.pkg, draft.model);
      if (current[id] !== draft) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
  }
  function edit(draft: Draft) {
    const id = draftKey(draft.pkg, draft.model);
    setDrafts((current) => ({ ...current, [id]: draft }));
  }
  return { drafts, fills, dirty, hasDrafts, storageFailed, clearTabs, drop, edit, setFill };
}
