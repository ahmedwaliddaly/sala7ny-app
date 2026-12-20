import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LazyMotion, MotionConfig, animate, domMax, m, useInView, type Transition } from 'motion/react';
import { useLocation } from 'react-router-dom';

/** One motion language for the whole app: a firm spring with no visible overshoot. */
export const spring: Transition = { type: 'spring', stiffness: 420, damping: 38, mass: 0.9 };
export const softSpring: Transition = { type: 'spring', stiffness: 260, damping: 30 };

export function MotionRoot({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={domMax} strict>
      <MotionConfig reducedMotion="user" transition={spring}>{children}</MotionConfig>
    </LazyMotion>
  );
}

/** Each screen eases in when the route changes. Keyed by path so tab switches replay it. */
export function Screen({ children, className, style }: { children: ReactNode; className?: string; style?: React.CSSProperties }) {
  const { pathname } = useLocation();
  return (
    <m.div key={pathname} className={className} style={style}
      initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, opacity: { duration: 0.22 } }}>
      {children}
    </m.div>
  );
}

/** Children rise in one after another (30 ms apart, capped). */
export const listV = { hidden: {}, show: { transition: { staggerChildren: 0.035, delayChildren: 0.04 } } };
export const itemV = { hidden: { opacity: 0, y: 12 }, show: { opacity: 1, y: 0, transition: spring } };

export function Stagger({ children, className, style, as = 'div' }: { children: ReactNode; className?: string; style?: React.CSSProperties; as?: 'div' | 'ul' | 'ol' | 'section' }) {
  const C = m[as];
  return <C className={className} style={style} variants={listV} initial="hidden" animate="show">{children}</C>;
}
export function Rise({ children, className, style }: { children: ReactNode; className?: string; style?: React.CSSProperties }) {
  return <m.div className={className} style={style} variants={itemV}>{children}</m.div>;
}

/** Number that counts up when it first appears. */
export function CountUp({ value, format = (n) => Math.round(n).toLocaleString('en-US') }: { value: number; format?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true });
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!seen) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setShown(value); return; }
    const c = animate(0, value, { duration: 0.9, ease: [0.16, 1, 0.3, 1], onUpdate: setShown });
    return () => c.stop();
  }, [seen, value]);
  return <span ref={ref} className="num">{format(shown)}</span>;
}

/** Animated tick for "done" moments. */
export function SuccessCheck({ size = 56 }: { size?: number }) {
  return (
    <m.div className="success-ring" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={softSpring}>
      <svg width={size} height={size} viewBox="0 0 52 52" aria-hidden="true">
        <m.circle cx="26" cy="26" r="22" fill="none" stroke="var(--stamp)" strokeWidth="3.5"
          initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }} />
        <m.path d="M16 27 l7 7 l14 -15" fill="none" stroke="var(--stamp)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"
          initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.35, delay: 0.35, ease: [0.16, 1, 0.3, 1] }} />
      </svg>
    </m.div>
  );
}

export { m };
