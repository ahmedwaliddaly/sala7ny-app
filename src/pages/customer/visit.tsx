import type { ReactNode } from 'react';
import { Icon, Status, type IconName } from '../../components/ui';
import { dayName, fmtClock, statusKey, useI18n } from '../../lib/i18n';
import { cairoNow, closedByUs, isBlocked, mapsLink, telLink, windowTimes, waLink } from '../../lib/logic';
import type { BookingFull, BookingStatus, Center, PublicCenter, Win } from '../../lib/types';

/** A request is "new" to the center. The customer is waiting for a reply. */
export const customerStatusKey = (s: BookingStatus) => (s === 'requested' ? 'b.waitingReply' : statusKey(s));
/** After the center suggests another time, the customer is the one who has to answer. */
/** At a suspended center neither "confirmed" nor "declined" would be true. */
const unavailable = (b: BookingFull) => closedByUs(b) || (!!b.center && isBlocked(b, b.center));
export const bookingStatusKey = (b: BookingFull) => (unavailable(b) ? 'st.unavailable' : b.status === 'requested' && b.proposed_day ? 'b.newTimeSuggested' : customerStatusKey(b.status));
export function CustomerStatus({ b }: { b: BookingFull }) {
  const { t } = useI18n();
  return <Status s={unavailable(b) ? 'rejected' : b.status} label={t(bookingStatusKey(b))} />;
}

/** When the car can arrive: the window, or the center's opening hours for drop-off. No exact time exists. */
export function useArrival() {
  const { lang } = useI18n();
  return (win: Win, c: Pick<Center, 'opens_at' | 'closes_at'>) => {
    if (win === 'dropoff') return { from: fmtClock(c.opens_at, lang), to: fmtClock(c.closes_at, lang) };
    const w = windowTimes(win, c);
    return { from: fmtClock(w.start, lang), to: fmtClock(w.end, lang) };
  };
}
/** The same for a booking, as a sentence, until the end that it was made with. */
export function useBookedArrival() {
  const { t, lang } = useI18n();
  return (win: Win, c: Pick<Center, 'opens_at' | 'closes_at'>, ends: string) => {
    const to = cairoNow(new Date(ends)).minutes || 24 * 60;
    const [h, m] = c.opens_at.split(':').map(Number), from = win === 'dropoff' ? h * 60 + m : windowTimes(win, c).start;
    // The center can open later now than the end that was agreed.
    if (from >= to) return t('b.arrive.until', { to: fmtClock(to, lang) });
    return t(win === 'dropoff' ? 'b.arrive.dropoff' : 'b.arrive', { from: fmtClock(from, lang), to: fmtClock(to, lang) });
  };
}

/** "Open 9:00 AM – 7:00 PM, Closed on Fri" */
export function useOpeningHours() {
  const { t, lang } = useI18n();
  const ar = lang === 'ar';
  return (c: Pick<Center, 'opens_at' | 'closes_at' | 'closed_days'>) => t('centers.open', { from: fmtClock(c.opens_at, lang), to: fmtClock(c.closes_at, lang) })
    + (c.closed_days.length ? `${ar ? '،' : ','} ${t('centers.closed', { days: c.closed_days.map((d) => dayName(d, lang)).join(ar ? '، ' : ', ') })}` : '');
}

/** Maps, Call and WhatsApp in one row of equal buttons. They stack when the text is too large to fit. */
export function ContactRow({ center, message, className }: { center: PublicCenter; message: string; className: string }) {
  const { t } = useI18n();
  const wa = waLink(center.whatsapp, message), call = telLink(center.phone);
  const link = (href: string, icon: IconName, label: ReactNode, out = true) => (
    <a className={`btn btn-sm ${className}`} href={href} {...(out ? { target: '_blank', rel: 'noreferrer' } : {})}><Icon name={icon} size={18} />{label}</a>
  );
  if (center.closed_at) return null; // nobody is there any more
  return (
    <div className="contact-row">
      {link(mapsLink(center), 'pin', t('centers.mapsShort'))}
      {call && link(call, 'phone', t('centers.call'), false)}
      {wa && link(wa, 'chat', t('centers.whatsapp'))}
    </div>
  );
}
