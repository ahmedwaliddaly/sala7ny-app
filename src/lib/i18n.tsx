import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { locale } from './logic';
import type { en as admin } from '../locales/admin';
import type { en as center } from '../locales/center';
import type { en as common } from '../locales/common';
import type { en as customer } from '../locales/customer';
import type { BookingStatus, Win } from './types';

export type Lang = 'en' | 'ar';
type Key = keyof typeof common | keyof typeof customer | keyof typeof center | keyof typeof admin;
type Text = Partial<Record<Key, string>>;
/** The translations one product ships. Each entry passes only its own, so text stays out of the other bundle. */
export type Dict = Record<Lang, Text>;
export const mergeDicts = (...parts: Dict[]): Dict => ({
  en: Object.assign({}, ...parts.map((p) => p.en)) as Text,
  ar: Object.assign({}, ...parts.map((p) => p.ar)) as Text,
});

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
    let s: string = dict[lang][k] ?? dict.en[k] ?? k;
    if (vars) for (const [name, v] of Object.entries(vars)) s = s.replaceAll(`{${name}}`, String(v));
    // English plurals: "{1|visit|visits}" -> "visit"
    return s.replace(/\{(-?[\d,.]+)\|([^|}]*)\|([^}]*)\}/g, (_m, n, one, many) => (n === '1' ? one : many));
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

/** A moment such as a booking event, shown in Cairo time. */
export const fmtTime = (iso: string, lang: Lang) =>
  new Intl.DateTimeFormat(locale(lang), { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

const AREA_KEYS: Record<string, Key> = {
  'Nasr City': 'area.nasrCity', 'New Cairo': 'area.newCairo', Heliopolis: 'area.heliopolis', Nozha: 'area.nozha', Maadi: 'area.maadi', 'Sheikh Zayed': 'area.sheikhZayed',
};
/** Areas are stored in English. One that isn't in the list is shown as saved. */
export const areaName = (area: string, t: Ctx['t']) => (AREA_KEYS[area] ? t(AREA_KEYS[area]) : area);
