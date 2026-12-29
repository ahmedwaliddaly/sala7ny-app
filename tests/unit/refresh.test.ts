// The automatic refresh: when it asks, when it waits, and that it never takes the place of a load that somebody waits for.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVERY, LONGEST, addNew, createRefresher } from '../../src/lib/store/refresh';
import { watchQuery } from '../../src/lib/store/query';

beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); });
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const world = () => { let back = () => {}; const w = { seen: true, visible: () => w.seen, onReturn(fn: () => void) { back = fn; }, show(yes: boolean) { w.seen = yes; back(); } }; return w; };

describe('F: when it asks', () => {
  it('every 30 seconds, not while hidden, and at once when somebody comes back', async () => {
    const w = world(), run = vi.fn(async () => true), stop = createRefresher(w).add(run);
    await tick(EVERY - 1); expect(run).toHaveBeenCalledTimes(0); await tick(1); expect(run).toHaveBeenCalledTimes(1); await tick(EVERY); expect(run).toHaveBeenCalledTimes(2);
    w.show(false); await tick(3_600_000); expect(run).toHaveBeenCalledTimes(2);
    w.show(true); w.show(true); w.show(true); await tick(0); expect(run).toHaveBeenCalledTimes(3); await tick(EVERY); expect(run).toHaveBeenCalledTimes(4);
    stop(); await tick(3_600_000); expect(run).toHaveBeenCalledTimes(4);
  });
  it('hidden and shown again within 2 seconds of the last one: the clock goes on', async () => {
    const w = world(), run = vi.fn(async () => true); createRefresher(w).add(run); await tick(EVERY); w.show(false); await tick(500); w.show(true); expect(run).toHaveBeenCalledTimes(1); await tick(EVERY); expect(run).toHaveBeenCalledTimes(2);
  });
  it('after errors it waits longer, up to 5 minutes, and is back at 30 seconds after the first answer', async () => {
    let ok = false; const at: number[] = [], t0 = Date.now(); createRefresher(world()).add(async () => { at.push((Date.now() - t0) / 1000); return ok; });
    await tick(1_500_000); expect(at.slice(0, 6)).toEqual([30, 90, 210, 450, 750, 1050]); expect(LONGEST).toBe(300_000);
    ok = true; const n = at.length; await tick(LONGEST); const good = at[n]; await tick(EVERY); expect(at[n + 1] - good).toBe(30);
  });
  it('one that never ends does not start a second one, and an exception counts as an error', async () => {
    const slow = vi.fn(() => new Promise<boolean>(() => {})); createRefresher(world()).add(slow); await tick(600_000); expect(slow).toHaveBeenCalledTimes(1);
    const bad = vi.fn(async () => { throw new Error('x'); }); createRefresher(world()).add(bad); await tick(EVERY); await tick(EVERY); expect(bad).toHaveBeenCalledTimes(1); await tick(EVERY); expect(bad).toHaveBeenCalledTimes(2);
  });
});

describe('F2: a quiet load', () => {
  const setup = () => { let tell = () => {}, who = 'me'; const waiting: { yes(v: string): void; no(): void }[] = [], shown: unknown[] = [], quiet: string[] = [];
    const w = watchQuery({ subscribe: (f) => { tell = f; return () => {}; }, who: () => who }, () => new Promise<string>((yes, no) => { waiting.push({ yes, no: () => no(new Error('Failed to fetch')) }); }), (a) => shown.push(a.data ?? a.error));
    return { w, waiting, shown, quiet, change: () => tell(), leave: () => { who = 'other'; }, ask: () => w.quiet((d) => quiet.push(d)) }; };
  it('waits for a normal load, gives its answer apart, and is never two at once', async () => {
    const s = setup(); expect(await s.ask()).toBeNull(); s.waiting[0].yes('a'); await tick(0);
    const q = s.ask(); expect(await s.ask()).toBeNull(); s.waiting[1].yes('b'); expect(await q).toBe(true); expect([s.shown, s.quiet]).toEqual([['a'], ['b']]);
  });
  it('an answer from before a change, or for somebody who left, is thrown away', async () => {
    const s = setup(); s.waiting[0].yes('a'); await tick(0); const q = s.ask(); s.change(); s.waiting[2].yes('new'); s.waiting[1].yes('old'); expect(await q).toBeNull(); expect([s.shown, s.quiet]).toEqual([['a', 'new'], []]);
    const p = s.ask(); s.leave(); s.waiting[3].yes('theirs'); expect(await p).toBeNull(); expect(s.quiet).toEqual([]);
  });
  it('a failure, or no answer in 20 seconds, shows nothing', async () => {
    const s = setup(); s.waiting[0].yes('a'); await tick(0); const q = s.ask(); s.waiting[1].no(); expect(await q).toBe(false); const slow = s.ask(); await tick(20_000); expect(await slow).toBe(false); expect([s.shown, s.quiet]).toEqual([['a'], []]);
    s.w(); expect(await s.ask()).toBeNull();
  });
  it('while somebody is busy a list only grows: nothing is changed or taken away', () => {
    const a = { id: '1', s: 'old' }, b = { id: '2', s: 'old' }, old = [a, b]; expect(addNew(old, [{ id: '2', s: 'new' }, { id: '3', s: 'new' }])).toEqual([a, b, { id: '3', s: 'new' }]); expect(addNew(old, [])).toBe(old);
  });
});
