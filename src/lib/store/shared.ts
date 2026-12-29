// Development only (npm run dev:shared): the demo store, with its data on the laptop instead of in this browser.
// The signed-in users and the language stay on each device. The server side is scripts/shared-demo.mjs.
import type { Product } from '../product';
import { uid } from '../logic';
import { KEY, LocalStore } from './local';

const URL = '/__shared-demo';
const POLL_MS = 1000;
const TIMEOUT_MS = 5000;
const OFFLINE = 'The laptop with the shared demo data did not answer';

interface Copy { rev: number; version: string | null; db: unknown }
/** What one method changed, held back until the laptop has saved it. */
interface Draft { json: string | null; sessions: [string, string | null][] }

export class SharedStore extends LocalStore {
  /** The laptop didn't answer last time. */
  offline = false;
  private raw: string | null = null;
  private rev = 0;
  private draft: Draft | null = null;
  private seatsHere = new Map<string, string>(); // when the browser blocks localStorage
  private first: Promise<void> | null = null;

  constructor(product: Product) {
    super(product);
    // Every async method of the demo store goes through attempt(). They all read, change and save in one step.
    for (const [name, { value: method }] of Object.entries(Object.getOwnPropertyDescriptors(LocalStore.prototype))) {
      if (method?.constructor.name !== 'AsyncFunction') continue;
      Object.assign(this, { [name]: (...args: unknown[]) => this.attempt(() => method.apply(this, args) as Promise<unknown>) });
    }
    void this.poll();
  }

  protected override readDb() { return this.raw ?? null; }
  protected override writeDb(json: string) { if (this.draft) this.draft.json = json; }
  /** Reading can expire a request. That is saved by poll(), so opening a page never needs a save. */
  protected override autosave() { /* see poll */ }
  protected override readSession(key: string) {
    try { return localStorage.getItem(key); } catch { return this.seatsHere?.get(key) ?? null; }
  }
  protected override writeSession(key: string, id: string | null) {
    if (this.draft) { this.draft.sessions.push([key, id]); return; }
    try { if (id) localStorage.setItem(key, id); else localStorage.removeItem(key); }
    catch { if (id) this.seatsHere.set(key, id); else this.seatsHere.delete(key); }
  }
  protected override emit() { if (!this.draft) super.emit(); }

  /** Runs a method on the latest data. When another device saved first, loads its data and runs the method again on top. */
  private async attempt(method: () => Promise<unknown>) {
    await this.ready();
    for (let i = 0; i < 10; i++) {
      const { raw, rev } = this;
      const draft: Draft = { json: null, sessions: [] };
      this.draft = draft;
      let result: Promise<unknown>;
      try { result = method(); } finally { this.draft = null; } // the method has already made its changes here
      const value = await result;
      if (draft.json && draft.json !== raw) {
        const saved = await this.put(rev, draft.json);
        if (!saved) continue;
      }
      draft.sessions.forEach(([key, id]) => this.writeSession(key, id));
      if (draft.json) this.emit();
      return value;
    }
    throw new Error('Another device kept saving at the same time');
  }

  private ready() {
    this.first ??= this.load().catch((e) => { this.first = null; throw e; });
    return this.first;
  }
  /** The first device to connect fills the laptop with fresh demo data. So does the first one after the seed changed. */
  private async load() {
    this.take(await this.send(`${URL}?rev=${this.rev}`) as Copy);
    while (!this.raw) await this.put(this.rev, this.freshDb());
  }
  /** False when another device saved first. Its data is loaded by then. */
  private async put(rev: number, json: string) {
    const body = `{"id":${JSON.stringify(uid())},"rev":${rev},"version":${JSON.stringify(KEY)},"db":${json}}`;
    const send = () => this.send(URL, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body });
    // Asks twice: when only the answer got lost, the laptop recognizes the id and doesn't save it again.
    const res = await send().catch(send) as { ok: true; rev: number } | ({ ok: false } & Copy);
    if (!res.ok) { this.take(res); return false; }
    if (res.rev > this.rev) { this.raw = json; this.rev = res.rev; }
    return true;
  }
  private take(copy: Copy & { same?: boolean }) {
    if (copy.same || copy.rev === this.rev) return false;
    this.rev = copy.rev;
    this.raw = copy.version === KEY && copy.db ? JSON.stringify(copy.db) : null;
    return true;
  }

  private async send(url: string, init?: RequestInit): Promise<unknown> {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, { ...init, cache: 'no-store', signal: stop.signal });
      if (!res.ok) throw new Error(String(res.status));
      const data: unknown = await res.json();
      this.setOffline(false);
      return data;
    } catch {
      this.setOffline(true);
      throw new Error(OFFLINE);
    } finally { clearTimeout(timer); }
  }
  private setOffline(offline: boolean) {
    if (this.offline === offline) return;
    this.offline = offline;
    this.emit();
  }

  /** Looks for changes from other devices every second. */
  private async poll() {
    for (;;) {
      try {
        await this.ready();
        if (this.take(await this.send(`${URL}?rev=${this.rev}`) as Copy)) {
          if (!this.raw) { this.first = null; await this.ready(); }
          this.emit();
        }
        if (this.hasExpired()) await this.attempt(async () => this.saveExpired());
      } catch { /* the banner says so, and the next round tries again */ }
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  }
}
