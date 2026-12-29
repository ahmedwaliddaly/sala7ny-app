import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { addDays, cairoNow, locale, today } from './logic';
import type { en as admin } from '../locales/admin';
import type { en as center } from '../locales/center';
import type { en as common } from '../locales/common';
import type { en as customer } from '../locales/customer';
import type { en as shared } from '../locales/shared-demo';
import type { BookingStatus, Win } from './types';

export type Lang = 'en' | 'ar';
type Key = keyof typeof common | keyof typeof customer | keyof typeof center | keyof typeof admin | keyof typeof shared;
type Text = Partial<Record<Key, string>>;
/** The translations one product ships. Each entry passes only its own, so text stays out of the other bundle. */
export type Dict = Record<Lang, Text>;
export const mergeDicts = (...parts: Dict[]): Dict => ({
  en: Object.assign({}, ...parts.map((p) => p.en)) as Text,
  ar: Object.assign({}, ...parts.map((p) => p.ar)) as Text,
});

/**
 * Puts the values in, then picks the plural form.
 * English has two, 1 and the rest: "{{n}|visit|visits}". Arabic has four, 1, 2, 3 to 10 and the rest: "{{n}|يوم|يومين|{n} أيام|{n} يوم}".
 */
export function fillText(s: string, vars?: Record<string, string | number>) {
  if (vars) for (const [name, v] of Object.entries(vars)) s = s.replaceAll(`{${name}}`, String(v));
  return s.replace(/\{(-?[\d,.]+)\|([^{}]*)\}/g, (_m, count: string, list: string) => {
    const n = Number(count.replace(/,/g, '')), forms = list.split('|');
    if (forms.length < 4) return forms[n === 1 ? 0 : 1];
    return forms[n === 1 ? 0 : n === 2 ? 1 : n >= 3 && n <= 10 ? 2 : 3];
  });
}

interface Ctx { lang: Lang; setLang(l: Lang): void; t(k: Key, vars?: Record<string, string | number>): string }
const I18n = createContext<Ctx>(null as unknown as Ctx);

export function I18nProvider({ dict, children }: { dict: Dict; children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(() => {
    try { return (localStorage.getItem('sala7ny-lang') as Lang) || 'en'; } catch { return 'en'; }
  });
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    try { localStorage.setItem('sala7ny-lang', lang); } catch { /* ignore */ }
  }, [lang]);
  const t = (k: Key, vars?: Record<string, string | number>) => {
    return fillText(dict[lang][k] ?? dict.en[k] ?? k, vars);
  };
  return <I18n.Provider value={{ lang, setLang, t }}>{children}</I18n.Provider>;
}

export const useI18n = () => useContext(I18n);
export const statusKey = (s: BookingStatus) => `st.${s}` as Key;
export const winKey = (w: Win) => `win.${w}` as Key;
export const winDescKey = (w: Win) => `win.${w}.d` as Key;
export type { Key as I18nKey };

const DAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_AR = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
export const dayName = (d: number, lang: Lang) => (lang === 'ar' ? DAYS_AR : DAYS_EN)[d];

export function fmtDay(day: string, lang: Lang, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) {
  const [y, m, d] = day.split('-').map(Number);
  return new Intl.DateTimeFormat(locale(lang), opts).format(new Date(y, m - 1, d));
}

/** "19:00" or minutes since midnight -> "7:00 PM" / "7:00 م". The space never breaks. */
export function fmtClock(time: string | number, lang: Lang) {
  const [h, min] = typeof time === 'number' ? [Math.floor(time / 60) % 24, time % 60] : time.split(':').map(Number);
  if (h % 24 === 0 && min === 0) return lang === 'ar' ? 'نص الليل' : 'midnight';
  const half = lang === 'ar' ? (h < 12 ? 'ص' : 'م') : h < 12 ? 'AM' : 'PM';
  return `${h % 12 || 12}:${String(min).padStart(2, '0')}\u00a0${half}`;
}

/** A moment such as a booking event, shown in Cairo time. */
export function fmtTime(iso: string, lang: Lang) {
  const { day, minutes } = cairoNow(new Date(iso));
  return `${fmtDay(day, lang, { day: 'numeric', month: 'short' })}${lang === 'ar' ? '،' : ','} ${fmtClock(minutes, lang)}`;
}

/** When an answer is due: "today, 11:00 AM", "tomorrow, 11:00 AM", then "Thu 31 Dec, 11:00 AM". Midnight belongs to the day that ends. */
export function fmtBy(iso: string, lang: Lang, t: Ctx['t'], at?: Date) {
  const { day, minutes } = cairoNow(new Date(iso));
  const shown = minutes ? day : addDays(day, -1), T = today(at);
  return `${shown === T ? t('b.today') : shown === addDays(T, 1) ? t('b.tomorrow') : fmtDay(shown, lang)}${comma(lang)}${fmtClock(minutes, lang)}`;
}

const AREA_KEYS: Record<string, Key> = {
  'Nasr City': 'area.nasrCity', 'New Cairo': 'area.newCairo', Heliopolis: 'area.heliopolis', Nozha: 'area.nozha', Maadi: 'area.maadi', 'Sheikh Zayed': 'area.sheikhZayed',
};
const GROUP_KEYS: Record<string, Key> = {
  'VW Group': 'group.vw', Stellantis: 'group.stellantis', 'Renault Group': 'group.renault', 'Hyundai Group': 'group.hyundai', Toyota: 'group.toyota', Nissan: 'group.nissan',
};
/** Brand groups are stored in English. One that isn't in the list is shown as saved. */
export const groupName = (group: string, t: Ctx['t']) => (GROUP_KEYS[group] ? t(GROUP_KEYS[group]) : group);
/** Between the parts of a list: a comma in the reader's language. */
export const comma = (lang: Lang) => (lang === 'ar' ? '، ' : ', ');
/** Areas are stored in English. One that isn't in the list is shown as saved. */
export const areaName = (area: string, t: Ctx['t']) => (AREA_KEYS[area] ? t(AREA_KEYS[area]) : area);
