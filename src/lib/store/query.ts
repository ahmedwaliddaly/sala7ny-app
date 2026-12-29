import type { I18nKey } from '../i18n';
import { errorKey } from '../errors';

/** What a page has of one query, and whose it is. who is empty in the demo, where a page always belongs to one user. */
export interface Answer<T> { who: string; data?: T; error: I18nKey | null; loading: boolean }
/** Never show what was loaded for somebody else: from the first moment it is as if nothing was loaded yet. */
export const seenBy = <T,>(a: Answer<T>, who: string): Answer<T> => (a.who === who ? a : { who, error: null, loading: true });

type Source = { subscribe(fn: () => void): () => void; who?(): string };
export const whoIn = (store: Source) => store.who?.() ?? '';

/**
 * Loads now and after every change, for whoever is signed in now. Only the newest answer counts. When that person leaves it does nothing more: the page starts again for the next one.
 * Returns how to stop, and quiet(): the same load in the background. That one never takes the place of a load that somebody waits for, and fails without a word. It answers whether it worked, or null when there was nothing to do.
 */
export function watchQuery<T>(store: Source, load: () => Promise<T>, show: (a: { who: string; data?: T; error: I18nKey | null }) => void) {
  const who = whoIn(store);
  let turn = 0, waiting = 0, asking = false;
  const run = () => {
    if (who !== whoIn(store)) return;
    const mine = ++turn;
    const current = () => mine === turn && who === whoIn(store);
    waiting++;
    load().then(
      (data) => { waiting--; if (current()) show({ who, data, error: null }); },
      (e: Error) => { waiting--; if (current()) show({ who, error: errorKey(e.message) }); });
  };
  const quiet = async (take: (data: T) => void, patience = 20_000): Promise<boolean | null> => {
    if (waiting || asking || turn < 0 || who !== whoIn(store)) return null;
    const mine = turn; let timer: ReturnType<typeof setTimeout> | undefined;
    asking = true;
    try {
      const data = await Promise.race([load(), new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('Failed to fetch')), patience); })]);
      if (mine !== turn || who !== whoIn(store)) return null; // something newer was asked in the meantime
      take(data);
      return true;
    } catch { return mine === turn ? false : null; } finally { clearTimeout(timer); asking = false; }
  };
  run();
  const stop = store.subscribe(run);
  return Object.assign(() => { turn = -1; stop(); }, { quiet });
}
