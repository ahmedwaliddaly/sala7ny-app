import { cloneElement, isValidElement, useEffect, useId, useRef, useState, type HTMLAttributes, type ReactNode, type SVGProps } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { Link } from 'react-router-dom';
import { fmtDay, statusKey, useI18n } from '../lib/i18n';
import { dialogOpen, refresher, useStale } from '../lib/store/refresh';
import type { BookingStatus } from '../lib/types';
import { softSpring, spring } from './motion';

/* ---------- Brand: Wrench 7 ---------- */
export function Mark({ size = 36, tile = true }: { size?: number; tile?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      {tile && <rect x="2" y="2" width="96" height="96" rx="26" fill="#17143F" />}
      {tile && <rect x="2.75" y="2.75" width="94.5" height="94.5" rx="25.5" fill="none" stroke="rgba(255,255,255,.14)" strokeWidth="1.5" />}
      <path d="M32 32 H70 L47 78" fill="none" stroke="#FF6B1A" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="32" r="12" fill="#FF6B1A" />
      <circle cx="32" cy="32" r="4.8" fill={tile ? '#17143F' : 'currentColor'} />
    </svg>
  );
}

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className="row" style={{ gap: 10, flexWrap: 'nowrap' }} aria-label="Sala7ny">
      <Mark size={36} />
      <span style={{ fontFamily: "'Outfit', sans-serif", fontWeight: 800, fontSize: 24, letterSpacing: '-0.6px', color: light ? '#fff' : 'var(--ink)', direction: 'ltr' }}>
        Sala<span style={{ color: light ? 'var(--orange-hot)' : 'var(--orange)' }}>7</span>ny
      </span>
    </span>
  );
}

/* ---------- Icons (stroke, 24px) ---------- */
type IconName = 'car' | 'search' | 'calendar' | 'book' | 'home' | 'tag' | 'gauge' | 'users' | 'chart' | 'card' | 'shop' | 'star' | 'phone' | 'pin' | 'check' | 'x' | 'plus' | 'clock' | 'wrench' | 'globe' | 'shield' | 'out' | 'chat' | 'back' | 'chev' | 'bell' | 'bolt' | 'receipt' | 'more';
const paths: Record<IconName, ReactNode> = {
  car: <><path d="M5 16V11l2-5h10l2 5v5" /><path d="M3 16h18v3H3z" /><circle cx="7.5" cy="16" r="1.5" /><circle cx="16.5" cy="16" r="1.5" /><path d="M6 11h12" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  book: <><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" /><path d="M5 17a3 3 0 0 1 3-3h11" /><path d="M9 8h6" /></>,
  home: <><path d="M4 11 12 4l8 7" /><path d="M6 10v10h12V10" /></>,
  tag: <><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="8.5" r="1.5" /></>,
  gauge: <><path d="M4 18a8 8 0 1 1 16 0" /><path d="m12 18 4-6" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21 20c0-2.8-1.6-5-4-5.7" /></>,
  chart: <><path d="M4 20V4" /><path d="M4 20h16" /><path d="M8 16v-4M12 16V8M16 16v-6" /></>,
  card: <><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="M3 10h18M7 15h4" /></>,
  shop: <><path d="M4 9h16l-1-4H5z" /><path d="M5 9v11h14V9" /><path d="M10 20v-6h4v6" /></>,
  star: <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.8z" fill="currentColor" stroke="none" />,
  phone: <path d="M6.5 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2 2A16 16 0 0 1 4.5 5.5a2 2 0 0 1 2-2z" />,
  pin: <><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  wrench: <path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L4 17l3 3 5.2-5.2a4 4 0 0 0 5.3-5.3l-2.6 2.6-2.4-.6-.6-2.4z" />,
  globe: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5s1-5.9 3.5-8.5z" /></>,
  shield: <><path d="M12 3.5 19 6v5.5c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6z" /><path d="m9 12 2 2 4-4" /></>,
  out: <><path d="M14 4h5v16h-5" /><path d="M10 8l-4 4 4 4M6 12h10" /></>,
  chat: <path d="M4 18.5 5.3 15A7.5 7.5 0 1 1 9 18.7z" />,
  back: <path d="M15 5l-7 7 7 7" />,
  chev: <path d="m9 5 7 7-7 7" />,
  bell: <><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></>,
  bolt: <path d="M13 3 5 13.5h6L10 21l8-10.5h-6z" />,
  receipt: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></>,
  more: <g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></g>,
};
export function Icon({ name, size = 20, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      {paths[name]}
    </svg>
  );
}

/* ---------- Primitives ---------- */
export function Status({ s, label }: { s: BookingStatus; label?: string }) {
  const { t } = useI18n();
  return <span className={`status st-${s}`}>{label ?? t(statusKey(s))}</span>;
}

/** errorId: the id of the Err that is about this field. It marks the input as wrong and reads the message with it. */
export function Field({ label, hint, errorId, children }: { label: string; hint?: string; errorId?: string | false; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {errorId && isValidElement<HTMLAttributes<HTMLElement>>(children) ? cloneElement(children, { 'aria-invalid': true, 'aria-describedby': errorId }) : children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Err({ msg, id }: { msg: string | null | undefined; id?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  // In a dialog the message can land below the visible part, most often on phones.
  useEffect(() => { if (msg && ref.current?.closest('.modal-body')) ref.current.scrollIntoView({ block: 'nearest' }); }, [msg]);
  return (
    <AnimatePresence initial={false}>
      {msg && (
        <m.p ref={ref} id={id} key="err" className="error" role="alert" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring}>
          {msg}
        </m.p>
      )}
    </AnimatePresence>
  );
}

/** Skeleton rows while data loads. */
export function Loading({ rows = 3 }: { rows?: number }) {
  const { t } = useI18n();
  return (
    <div className="stack" aria-live="polite" aria-busy="true" style={{ '--gap': '12px' } as React.CSSProperties}>
      <span className="sr-only">{t('loading')}</span>
      <div className="skel" style={{ height: 34, width: '42%' }} />
      {Array.from({ length: rows }, (_, i) => <div key={i} className="skel" style={{ height: 88, borderRadius: 22, opacity: 1 - i * 0.2 }} />)}
    </div>
  );
}

export function Back({ to, label }: { to: string; label: string }) {
  return <Link to={to} className="back"><Icon name="back" size={18} />{label}</Link>;
}

/** Initials tile used for centres that have no logo yet. */
export function Mono({ name, className = 'mono' }: { name: string; className?: string }) {
  const letters = name.replace(/[^\p{L}\s]/gu, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return <span className={className} aria-hidden="true">{letters || '7'}</span>;
}

function useMobile() {
  const q = '(max-width: 640px)';
  const [mob, setMob] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(q).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(q); if (!mq) return;
    const fn = () => setMob(mq.matches); mq.addEventListener('change', fn); return () => mq.removeEventListener('change', fn);
  }, []);
  return mob;
}

/** Dialog: a centred card on desktop, a bottom sheet you can drag down on phones. */
export function Modal({ open, title, onClose, children, footer }: { open: boolean; title: string; onClose(): void; children: ReactNode; footer?: ReactNode }) {
  const { t } = useI18n();
  const mobile = useMobile();
  const reduce = useReducedMotion();
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const closeRef = useRef(onClose); closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null, free = dialogOpen(); // the page behind it stays as it is
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const tm = setTimeout(() => {
      if (panel.current?.contains(document.activeElement)) return; // somebody already chose a field
      const first = panel.current?.querySelector<HTMLElement>('.modal-body input, .modal-body select, .modal-body textarea, .modal-body button');
      (first ?? panel.current)?.focus({ preventScroll: true });
    }, 60);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); closeRef.current(); return; }
      if (e.key !== 'Tab' || !panel.current) return;
      const f = [...panel.current.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')];
      if (!f.length) return;
      const [a, z] = [f[0], f[f.length - 1]];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { free(); clearTimeout(tm); document.removeEventListener('keydown', onKey); document.body.style.overflow = prevOverflow; before?.focus?.({ preventScroll: true }); };
  }, [open]);

  const from = mobile ? { y: '100%' } : { opacity: 0, scale: 0.96, y: 12 };
  const to = mobile ? { y: 0 } : { opacity: 1, scale: 1, y: 0 };

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="sheet-root" key="sheet">
          <m.div className="sheet-backdrop" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.15 } }} transition={{ duration: 0.2 }} />
          <m.div ref={panel} className="sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
            initial={reduce ? { opacity: 0 } : from} animate={reduce ? { opacity: 1 } : to}
            exit={reduce ? { opacity: 0 } : { ...from, transition: { duration: 0.18, ease: [0.7, 0, 0.84, 0] } }}
            transition={mobile ? { type: 'spring', stiffness: 380, damping: 40 } : spring}
            drag={mobile && !reduce ? 'y' : false} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, i) => { if (i.offset.y > 120 || i.velocity.y > 600) onClose(); }}>
            <div className="sheet-grab" aria-hidden="true" />
            <div className="modal-head">
              <h2 id={titleId}>{title}</h2>
              <button className="btn btn-quiet btn-icon" onClick={onClose} aria-label={t('close')}><Icon name="x" /></button>
            </div>
            <div className="modal-body" onPointerDownCapture={(e) => e.stopPropagation()}>{children}</div>
            {footer && <div className="modal-foot">{footer}</div>}
          </m.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** The centre's stamp: lands with a press when it scrolls into view. */
export function Stamp({ center, day, small }: { center: string; day: string; small?: boolean }) {
  const { t, lang } = useI18n();
  const date = fmtDay(day, lang, { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <m.div className={`stamp ${small ? 'stamp-sm' : ''}`} role="img" aria-label={t('stamp.label', { center, date })}
      initial={{ opacity: 0, scale: 1.7, rotate: -28 }} whileInView={{ opacity: 0.94, scale: 1, rotate: -11 }}
      viewport={{ once: true, margin: '-40px' }} transition={{ type: 'spring', stiffness: 520, damping: 24, mass: 0.8 }}>
      <div>
        <span>✓ {lang === 'ar' ? 'موثّقة' : 'VERIFIED'}</span>
        <b dir="auto">{shortName(center)}</b>
        {/* Arabic months are long, so the year goes below, where the circle is narrow */}
        {lang === 'ar'
          ? <><span className="stamp-date">{fmtDay(day, lang, { day: 'numeric', month: 'short' })}</span><span className="stamp-date">{day.slice(0, 4)}</span></>
          : <span className="stamp-date">{fmtDay(day, lang, { day: '2-digit', month: 'short', year: '2-digit' })}</span>}
      </div>
    </m.div>
  );
}

/** Service ring: how much of the interval since the last service is used. */
export function Ring({ used, state, big, sub, size = 96, still = false }: { used: number | null; state: 'overdue' | 'soon' | 'ok' | 'unknown'; big: string; sub: string; size?: number; still?: boolean }) {
  const color = state === 'overdue' ? 'var(--danger)' : state === 'soon' ? 'var(--orange)' : state === 'ok' ? 'var(--stamp)' : 'var(--line-strong)';
  const pct = used == null ? 0 : Math.min(Math.max(used, 0.02), 1);
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="42" fill="none" stroke="var(--ink-soft)" strokeWidth="9" />
        <m.circle cx="50" cy="50" r="42" fill="none" stroke={color} strokeWidth="9" strokeLinecap="round"
          initial={still ? false : { pathLength: 0 }} animate={{ pathLength: pct }} transition={{ ...softSpring, delay: 0.15 }} />
      </svg>
      <div className="ring-label"><div><b className={sub ? 'num' : 'ring-word'} style={{ color }}>{big}</b><span>{sub}</span></div></div>
    </div>
  );
}

export function Stars({ value, onChange, size = 28 }: { value: number; onChange?(n: number): void; size?: number }) {
  return (
    <span className="stars" role={onChange ? 'radiogroup' : undefined}>
      {[1, 2, 3, 4, 5].map((n) => onChange ? (
        <m.button key={n} type="button" aria-pressed={n <= value} aria-label={`${n} / 5`} onClick={() => onChange(n)}
          animate={{ scale: n <= value ? [1, 1.25, 1] : 1 }} transition={{ duration: 0.3, delay: n <= value ? (n - 1) * 0.04 : 0 }}>
          <Icon name="star" size={size} />
        </m.button>
      ) : (
        <Icon key={n} name="star" size={size} style={{ color: n <= value ? '#FFB020' : 'var(--line-strong)' }} />
      ))}
    </span>
  );
}

export function Plate({ text }: { text: string | null }) {
  const { t } = useI18n();
  if (!text) return null;
  return <span className="plate" role="img" aria-label={t('plate.label', { plate: text })}><span>مصر<br />EG</span><span>{text}</span></span>;
}

export function Empty({ text, action, icon = 'car' }: { text: string; action?: ReactNode; icon?: IconName }) {
  return (
    <m.div className="empty" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
      <span className="ico"><Icon name={icon} size={28} /></span>
      <p style={{ maxWidth: '40ch' }}>{text}</p>
      {action}
    </m.div>
  );
}

/** What a page shows when loading failed: the reason, and a way to try again. */
export function LoadError({ msg, retry }: { msg: string; retry(): void }) {
  const { t } = useI18n();
  return <div className="panel" role="alert"><Empty icon="bolt" text={msg} action={<button className="btn btn-line" onClick={retry}>{t('retry')}</button>} /></div>;
}

/** Says that the page could not be refreshed for some minutes. What was loaded before stays. */
export function Stale() {
  const { t } = useI18n();
  if (!useStale()) return null;
  return <div className="page" style={{ paddingBottom: 0 }}><p className="notice row" role="status"><span className="grow">{t('stale')}</span><button className="btn btn-line btn-sm" onClick={() => refresher.soon(0)}>{t('retry')}</button></p></div>;
}

/** Fit a center name inside the stamp ring: cut at a word break, never mid-word. */
function shortName(name: string) {
  if (name.length <= 14) return name;
  const cut = name.slice(0, 15);
  const sp = cut.lastIndexOf(' ');
  return sp > 4 ? cut.slice(0, sp) : name.slice(0, 13) + '…';
}

/** A button that asks inside the page before doing something hard to undo (browser confirm() is blocked in some viewers). */
export function ConfirmButton({ className, label, question, detail, confirmLabel, cancelLabel, disabled, onConfirm }: {
  className: string; label: ReactNode; question: string; detail?: string; confirmLabel: string; cancelLabel?: string; disabled?: boolean; onConfirm(): void;
}) {
  const [open, setOpen] = useState(false);
  const { t } = useI18n();
  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={() => setOpen(true)}>{label}</button>
      <Modal open={open} title={question} onClose={() => setOpen(false)}
        footer={<><button className="btn btn-line" onClick={() => setOpen(false)}>{cancelLabel ?? t('cancel')}</button>
          <button className="btn btn-danger" onClick={() => { setOpen(false); onConfirm(); }}>{confirmLabel}</button></>}>
        {detail ? <p>{detail}</p> : <span />}
      </Modal>
    </>
  );
}

export type { IconName };
