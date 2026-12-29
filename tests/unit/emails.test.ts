// The emails: what they say, that nobody can put anything into them, and that dates, prices and cars look as in the app.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WINDOWS, carLabel, compose, egp, fmtBy, fmtDay, type Message } from '../../supabase/functions/send-messages/emails.ts';
import { fmtBy as appBy, fmtDay as appDay, type I18nKey } from '../../src/lib/i18n';
import { carLabel as appCar, egp as appEgp, modelById, brandById } from '../../src/lib/logic';
import * as common from '../../src/locales/common';

const APP = 'https://app.test', ID = '00000000-0000-4000-8000-000000000001';
const DATA: Message['data'] = { booking: ID, center: { name: 'Flow Garage', name_ar: 'جراج فلو' }, service: { name: 'Oil change', name_ar: 'تغيير زيت' }, car: { brand: 'Audi', brand_ar: 'أودي', model: 'A3', year: 2019 },
  day: '2026-12-31', win: 'morning', new_day: '2027-01-02', new_win: 'dropoff', deadline: '2026-12-30T09:00:00Z', customer_late: false, open: true, work: 'New brake pads', price: 1500, yes: true, trial: true, overdue: 2, not_sent: 3 };
export const KINDS = ['new_request', 'customer_cancelled', 'new_time_accepted', 'extra_answered', 'center_approved', 'center_rejected', 'center_suspended', 'period_ends', 'accepted', 'declined', 'new_time', 'request_expired', 'extra_waiting', 'visit_tomorrow', 'center_gone', 'center_waiting', 'admin_summary'];
const mail = (kind: string, lang: 'en' | 'ar' = 'en', data = {}) => compose({ kind, lang, to: 'who@test.local', key: 'k', data: { ...DATA, ...data } }, APP);
const all = KINDS.flatMap((k) => (['en', 'ar'] as const).map((l) => [k, l] as const));

describe('E: the emails', () => {
  it('every kind of the outbox has one', () => {
    const list = /constraint messages_kind check \(kind in \(([^)]+)\)/.exec(fs.readFileSync('supabase/migrations/20261229000016_messages.sql', 'utf8'))![1].match(/\w+/g)!;
    expect([...list].sort()).toEqual([...KINDS].sort());
    expect(() => mail('something_else')).toThrow();
  });
  it.each(all)('%s in %s: one button to our own page, no picture, no script, no tracking, no token', (kind, lang) => {
    const { subject, html, text } = mail(kind, lang), links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    expect(links).toHaveLength(1); expect(links[0]).toMatch(/^https:\/\/app\.test\/(app\.html#\/app\/bookings\/[\w-]+|index\.html#\/(center(\/plan|\/bookings\/[\w-]+)?|admin))$/);
    expect(html).not.toMatch(/<img|<script|<link|url\(|src=|@import|token|utm_/i); expect(text.match(/https?:\/\//g)).toHaveLength(1); expect(text).toContain(links[0]);
    expect(subject).not.toMatch(/undefined|null|NaN|[\r\n]/); expect(html + text).not.toMatch(/undefined|null|NaN/); expect(subject.length).toBeGreaterThan(8);
    if (lang === 'ar') { expect(html).toContain('dir="rtl"'); expect(html + text).not.toMatch(/[٠-٩]/); expect(subject).toMatch(/[\u0600-\u06ff]/); }
  });
  it('a customer never gets a plate or the car, and a center never the name of a customer: there is no place for it', () => {
    for (const k of ['accepted', 'declined', 'new_time', 'request_expired', 'extra_waiting', 'visit_tomorrow', 'center_gone']) expect(mail(k).text, k).not.toContain('A3');
    const source = fs.readFileSync('supabase/functions/send-messages/emails.ts', 'utf8'); expect(source).not.toMatch(/plate(?!s)|customer_name|phone|notes?:/);
  });

  const EVIL = `"><script>alert(1)</script><a href='https://evil.test'>x</a>\r\nBcc: everybody@test.local\u2028\u202egnp.exe&amp;`;
  it.each(all)('E5: %s in %s: text of a person stays text, and adds no line to the subject', (kind, lang) => {
    const n = { name: EVIL, name_ar: EVIL }, { subject, html, text } = mail(kind, lang, { center: n, service: n, work: EVIL, car: { brand: EVIL, brand_ar: null, model: EVIL, year: 2019 } });
    expect(html).not.toMatch(/<script|evil\.test'|<a href='/); expect(html.match(/<a /g)).toHaveLength(1);
    // eslint-disable-next-line no-control-regex
    expect(subject).not.toMatch(/[\x00-\x1f\u2028\u2029\u202e]/); expect(html + text).not.toMatch(/\u202e/); expect(text).not.toMatch(/^Bcc:/m); expect([...subject].length).toBeLessThanOrEqual(150);
  });
  it('a very long text is cut', () => { const { subject, text } = mail('declined', 'en', { center: { name: 'x'.repeat(5000), name_ar: null } }); expect([...subject].length).toBe(150); expect(text).toContain('…'.length ? 'x' : ''); expect(mail('extra_waiting', 'en', { work: 'y'.repeat(1000) }).text).not.toContain('y'.repeat(301)); });

  it('E4: days, moments, prices, cars and windows are the ones of the app', () => {
    for (const lang of ['en', 'ar'] as const) {
      const t = (k: I18nKey) => (common[lang] as Record<string, string>)[k] ?? k, words = common[lang] as Record<string, string>;
      for (const d of ['2026-12-31', '2027-04-30', '2027-10-28', '2027-02-01']) expect(fmtDay(d, lang)).toBe(appDay(d, lang));
      // Noon, midnight, both clock-change nights, and the hour that exists twice
      for (const iso of ['2026-12-30T10:00:00Z', '2026-12-30T22:00:00Z', '2027-04-29T21:59:00Z', '2027-04-29T22:00:00Z', '2027-10-28T20:30:00Z', '2027-10-28T21:30:00Z', '2027-10-28T22:00:00Z', '2027-07-01T21:00:00Z', '2027-07-01T06:05:00Z'])
        expect(fmtBy(iso, lang), iso).toBe(appBy(iso, lang, t, new Date('2026-01-01T12:00:00Z')));
      for (const n of [5, 1500, 1_000_000]) expect(egp(n, lang)).toBe(appEgp(n, lang));
      const m = modelById(201)!, b = brandById(m.brand)!; expect(carLabel({ brand: b.name, brand_ar: b.name_ar, model: m.name, year: 2019 }, lang)).toBe(appCar({ car_model_id: 201, year: 2019 }, lang));
      for (const w of ['morning', 'afternoon']) expect(WINDOWS[lang][w]).toBe(`${words[`win.${w}`]} (${words[`win.${w}.d`]})`);
      expect(WINDOWS[lang].dropoff).toBe(words['win.dropoff']);
    }
  });
  it('the colors and the font are the ones of supabase/templates', () => {
    const style = fs.readFileSync('supabase/templates/confirm.html', 'utf8'), html = mail('accepted').html;
    const used = new Set(html.match(/#[0-9a-fA-F]{6}\b/g)); for (const c of used) expect(style).toContain(c);
    for (const s of ['max-width:480px', 'font-family:Arial,sans-serif', 'padding:14px 28px;border-radius:14px;background:#FF6B1A;color:#17143F;font-weight:bold']) { expect(style).toContain(s); expect(html).toContain(s); }
  });
  it('SHOW: writes every email to a folder, to look at', () => {
    if (!process.env.MAILS) return;
    for (const [k, l] of all) { const m = mail(k, l); fs.writeFileSync(`${process.env.MAILS}/${k}-${l}.html`, m.html); fs.writeFileSync(`${process.env.MAILS}/${k}-${l}.txt`, `${m.subject}\n\n${m.text}`); }
    for (const l of ['en', 'ar'] as const) for (const [k, n, d] of [['extra_answered', 'no', { yes: false }], ['period_ends', 'paid', { trial: false }], ['request_expired', 'you', { customer_late: true }], ['center_gone', 'closed', { open: false }]] as const) { const m = mail(k, l, d); fs.writeFileSync(`${process.env.MAILS}/${k}_${n}-${l}.txt`, `${m.subject}\n\n${m.text}`); }
  });
});
