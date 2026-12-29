// Cloudflare Turnstile: shows Supabase that a person sends the form, and not a program. Off without VITE_TURNSTILE_SITE_KEY, and in the demo: then nothing is loaded.
// Supabase checks the token before anything else, so every try uses one up, also a try with a wrong password.
import type { Lang } from './i18n';
import { sharedDemo } from './product';

const env = import.meta.env;
/** Public by design. The secret key belongs only in the Supabase dashboard. */
export const siteKey: string = env.MODE !== 'demo' && !sharedDemo && env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY ? (env.VITE_TURNSTILE_SITE_KEY as string | undefined) ?? '' : '';

/** working: the script loads or the check runs. ask: the person has to do something in it. */
export type CheckState = 'working' | 'ask' | 'ready' | 'failed';
interface Turnstile { render(box: HTMLElement, options: Record<string, unknown>): string | undefined; reset(id: string): void; remove(id: string): void }
type Loaded = { turnstile?: Turnstile; sala7nyCheckLoaded?(): void };

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=sala7nyCheckLoaded';
/** How long a slow connection may take for the script, and how long a pressed button waits for the check. */
const LOADING = 20_000, PRESSED = 10_000;
let script: Promise<Turnstile> | null = null;
/** Once for the whole page. After a failure the next try loads it again. */
function load(): Promise<Turnstile> {
  const page = window as unknown as Loaded;
  if (page.turnstile) return Promise.resolve(page.turnstile);
  return script ??= new Promise<Turnstile>((done, no) => {
    const tag = document.createElement('script');
    const fail = () => { clearTimeout(timer); tag.remove(); script = null; no(new Error('The security check did not load')); };
    const timer = setTimeout(fail, LOADING);
    page.sala7nyCheckLoaded = () => { clearTimeout(timer); if (page.turnstile) done(page.turnstile); else fail(); };
    tag.src = SCRIPT; tag.async = true; tag.onerror = fail;
    document.head.append(tag);
  });
}

/** One check on the page. The newest one that is open is the one that counts: a dialog lies above its page. */
export class HumanCheck {
  private tool?: Turnstile; private id?: string; private token = ''; private gone = false; private state: CheckState = 'working'; private waiting = new Set<() => void>();
  constructor(private box: HTMLElement, private lang: Lang, private show: (s: CheckState, code?: string) => void) { open.push(this); this.start(); }
  private set(s: CheckState, code?: string) { if (this.gone) return; this.state = s; this.show(s, code); this.waiting.forEach((f) => f()); }
  private clear() { if (this.tool && this.id !== undefined) this.tool.remove(this.id); this.id = undefined; this.token = ''; }

  start() {
    this.clear(); this.set('working');
    load().then((tool) => {
      if (this.gone || this.id !== undefined) return;
      this.tool = tool;
      const fresh = (token: string) => { this.token = token; this.set('ready'); }, none = (s: CheckState) => () => { this.token = ''; this.set(s); };
      // The wide one needs 300 pixels. On most phones the form has a little less, so it uses some of the space beside the form.
      const wide = this.box.parentElement!.clientWidth >= 268;
      this.box.style.marginInline = wide ? 'calc((100% - max(100%, 300px)) / 2)' : '';
      this.id = tool.render(this.box, {
        sitekey: siteKey, callback: fresh, theme: 'light', language: this.lang === 'ar' ? 'ar-eg' : 'en', 'response-field': false,
        size: wide ? 'flexible' : 'compact',
        retry: 'never', // our own button does it, so the person knows what happens
        'before-interactive-callback': none('ask'), 'after-interactive-callback': () => { if (!this.token) this.set('working'); },
        'expired-callback': none('working'), 'timeout-callback': none('working'), // it gets a new one by itself
        'error-callback': (code?: string) => { this.token = ''; this.set('failed', String(code ?? '').replace(/\D/g, '').slice(0, 6)); return true; },
        'unsupported-callback': none('failed'),
      });
    }).catch(() => this.set('failed'));
  }

  /** The token, for one use. Somebody can press the button before the check is ready. */
  private async take(): Promise<string> {
    if (this.state === 'failed') this.start();
    if (!this.token) await new Promise<void>((done) => {
      const look = () => { if (this.token || this.gone || this.state === 'ask' || this.state === 'failed') end(); };
      const end = () => { clearTimeout(timer); this.waiting.delete(look); done(); }, timer = setTimeout(end, PRESSED);
      this.waiting.add(look); look();
    });
    const { token } = this; this.token = '';
    if (!token) throw new Error(this.state === 'failed' ? 'The security check did not load' : 'Finish the security check first');
    return token;
  }
  async use<T>(call: (token: string) => Promise<T>): Promise<T> {
    const token = await this.take();
    // The next one starts only after the answer: the documentation doesn't say what a reset does to a token on its way.
    try { return await call(token); } finally { if (!this.gone && this.tool && this.id !== undefined) { this.set('working'); this.tool.reset(this.id); } }
  }
  close() { this.clear(); this.gone = true; this.waiting.forEach((f) => f()); open.splice(open.indexOf(this), 1); }
}
const open: HumanCheck[] = [];

/** Runs a call that Supabase protects, with a new token when the check is on. */
export type Human = <T>(call: (captchaToken?: string) => Promise<T>) => Promise<T>;
export const asHuman: Human = (call) => { const now = siteKey ? open.at(-1) : undefined; return now ? now.use(call) : call(); };
