import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { errorKey } from '../../src/lib/errors';
import { fmtDay, fmtTime } from '../../src/lib/i18n';
import { egp, km } from '../../src/lib/logic';
import * as admin from '../../src/locales/admin';
import * as center from '../../src/locales/center';
import * as common from '../../src/locales/common';
import * as customer from '../../src/locales/customer';

const read = (f: string) => fs.readFileSync(f, 'utf8');
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(`${dir}/${f.name}`) : [`${dir}/${f.name}`]));

describe('errors', () => {
  const sql = files('supabase/migrations').flatMap((f) => [...read(f).matchAll(/raise exception '((?:[^']|'')+)'/g)].map((m) => m[1].replace(/''/g, "'")))
    .filter((m) => !/^Migration \d+ stopped/.test(m)); // only whoever runs the file reads those
  // Functions named ..._error give the message to private.refuse()
  const refused = files('supabase/migrations').flatMap((f) => [...read(f).matchAll(/create function private\.\w+_error\([\s\S]*?\$\$;/g)]).flatMap((m) => [...m[0].matchAll(/then '([A-Z][^']+ [^']+)'/g)].map((x) => x[1]));
  const thrown = files('src').flatMap((f) => [...read(f).matchAll(/new Error\((?:'([^']+)'|`([^`]+)`)\)/g)].map((m) => m[1] ?? m[2]));
  const returned = [...read('src/lib/logic.ts').matchAll(/(?:return|\?) '([A-Z][^'\n]+ [^'\n]+)'/g)].map((m) => m[1]);
  it('finds the messages it checks', () => { expect(sql.length).toBeGreaterThan(20); expect(thrown.length).toBeGreaterThan(30); expect(returned.length).toBeGreaterThan(9); expect(refused.length).toBeGreaterThan(9); });
  it.each([...new Set([...sql, ...refused, ...thrown, ...returned])])('is translated: %s', (raw) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    errorKey(raw.replace(/\$\{[^}]+\}|%/g, 'x'));
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
  it('gives unknown errors a friendly message', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(errorKey('duplicate key value violates unique constraint')).toBe('err.unknown');
    expect(warn).toHaveBeenCalled(); warn.mockRestore();
  });
});

describe('digits', () => {
  it('stay Western in Arabic', () => {
    const text = [egp(12345, 'ar'), km(67890, 'ar'), fmtDay('2026-12-23', 'ar'), fmtTime('2026-12-23T10:00:00Z', 'ar')].join(' ');
    expect(text).toMatch(/12,345.*67,890.*23.*12:00/);
    expect(text).not.toMatch(/[٠-٩۰-۹]/);
  });
  it('are not formatted without a language', () => {
    for (const f of files('src').filter((x) => /\.tsx?$/.test(x))) {
      expect(read(f), f).not.toMatch(/toLocale(Date|Time)?String\(\)|'ar-EG'/);
    }
  });
});

describe('translations', () => {
  const products = {
    'customer app': { dicts: [common, customer], src: ['src/pages/customer', 'src/components', 'src/entries/customer.tsx'] },
    website: { dicts: [common, center, admin], src: ['src/pages/center', 'src/pages/admin', 'src/pages/Landing.tsx', 'src/components/ui.tsx', 'src/components/shell.tsx', 'src/components/SignIn.tsx', 'src/components/Password.tsx', 'src/components/LinkPage.tsx', 'src/components/ContactUs.tsx'] },
  };
  const all = new Set([common, customer, center, admin].flatMap((d) => Object.keys(d.en)));
  /** Shared files pick these by role, so each product only needs its own. */
  const byRole = /^auth\.(sub\.|toApp)/;
  it.each(Object.entries(products))('%s ships every key it uses, in both languages', (_n, { dicts, src }) => {
    const en = Object.assign({}, ...dicts.map((d) => d.en)), ar = Object.assign({}, ...dicts.map((d) => d.ar));
    const text = src.flatMap((p) => (fs.statSync(p).isDirectory() ? files(p) : [p])).map(read).join('\n');
    const used = [...new Set([...text.matchAll(/'([a-zA-Z]+(?:\.[\w]+)+|[a-z]+)'/g)].map((m) => m[1]))].filter((k) => all.has(k) && !byRole.test(k));
    expect(used.length).toBeGreaterThan(50);
    expect(used.filter((k) => !en[k] || !ar[k])).toEqual([]);
  });
  it('keep each key in one file', () => {
    const keys = [common, customer, center, admin].flatMap((d) => Object.keys(d.en));
    expect(keys.length).toBe(new Set(keys).size);
  });
});
