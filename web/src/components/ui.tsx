'use client';

import { motion, useReducedMotion } from 'motion/react';
import Link from 'next/link';
import { type ReactNode, useEffect, useState } from 'react';

// ----------------------------------------------------------------------------------------------------
// Mark and icons (all drawn here; 1.5px strokes on a 24px grid)
// ----------------------------------------------------------------------------------------------------

/** Two facing arcs and the thing held between them: two parties, one agreement. */
export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 26 26" fill="none" aria-hidden>
      <path d="M10 3.6a10 10 0 0 0 0 18.8" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" />
      <path d="M16 3.6a10 10 0 0 1 0 18.8" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" />
      <circle cx="13" cy="13" r="3" fill="var(--accent)" />
    </svg>
  );
}

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5" aria-label="Privity, home">
      <Mark />
      <span className="font-display text-[19px] font-semibold tracking-[0.04em]">PRIVITY</span>
    </Link>
  );
}

const paths = {
  arrow: 'M7 17 17 7M9 7h8v8',
  right: 'M5 12h14M13 6l6 6-6 6',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  plus: 'M12 5v14M5 12h14',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Zm6 4v2',
  unlock: 'M7 11V8a5 5 0 0 1 9.6-2M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Zm6 4v2',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Zm9.5 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  eyeOff:
    'm4 4 16 16M9.9 5.8A8.6 8.6 0 0 1 12 5.5c6 0 9.500 6.500 9.500 6.500a15 15 0 0 1-3 3.700M14.100 14.100A3 3 0 0 1 9.900 9.900M6.600 7.600A15 15 0 0 0 2.500 12S6 18.500 12 18.500a8.600 8.600 0 0 0 3.400-.7',
  deposit: 'M12 4v11m0 0-4-4m4 4 4-4M5 20h14',
  withdraw: 'M12 15V4m0 0L8 8m4-4 4 4M5 20h14',
  borrow: 'M4 8h13a3 3 0 0 1 3 3v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V8Zm0 0V7a2 2 0 0 1 2-2h10M16 13.500h.01',
  repay:
    'M4 12a8 8 0 0 1 13.700-5.600L20 8.500M20 4v4.500h-4.500M20 12a8 8 0 0 1-13.700 5.600L4 15.500M4 20v-4.500h4.500',
  pool: 'M4 7c0-1.700 3.600-3 8-3s8 1.300 8 3-3.600 3-8 3-8-1.300-8-3Zm0 0v5c0 1.700 3.600 3 8 3s8-1.300 8-3V7M4 12v5c0 1.700 3.600 3 8 3s8-1.300 8-3v-5',
  pulse: 'M3 12h4l2.500-6 4 12 2.500-6h5',
  shield:
    'M12 3.500 19 6v6c0 4.200-2.900 7.300-7 8.500-4.100-1.200-7-4.300-7-8.500V6l7-2.500Zm-2.500 8.500 2 2 3.500-4',
  bit: 'M8 7v10M16 7h-1.500a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2H16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2ZM4 4h16v16H4z',
  mute: 'M4 9.500h3l4-3.500v12l-4-3.500H4v-5ZM15 9.500l5 5m0-5-5 5',
  bond: 'M12 3v18M7.500 7.500C7.500 6 9.500 5 12 5s4.500 1 4.500 2.500S15 10.500 12 11s-4.500 1.500-4.500 3.500S9.500 18 12 18s4.500-1 4.500-2.500',
  sum: 'M17 5H7l6 7-6 7h10',
  ghost: 'M6 20V11a6 6 0 0 1 12 0v9l-2.500-2-2 2-1.500-2-1.500 2-2-2L6 20Zm4-9h.01M14 11h.01',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  external: 'M14 5h5v5M19 5l-8 8M11 7H6a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-5',
  x: 'm6 6 12 12M18 6 6 18',
  spark: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.500 2.500M15.500 15.500 18 18M6 18l2.500-2.500M15.500 8.500 18 6',
  down: 'M4 7l5 6 4-3 7 7M20 12v5h-5',
  github:
    'M9 19c-4 1.300-4-2-5.500-2.500M15 21v-3.200a2.800 2.800 0 0 0-.8-2.200c2.600-.3 5.300-1.300 5.300-5.700a4.400 4.400 0 0 0-1.200-3 4.100 4.100 0 0 0-.1-3s-1-.3-3.200 1.200a11 11 0 0 0-5.800 0C7 3.600 6 3.900 6 3.900a4.100 4.100 0 0 0-.1 3 4.400 4.400 0 0 0-1.200 3c0 4.400 2.700 5.400 5.300 5.700a2.800 2.800 0 0 0-.8 2.200V21',
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d={paths[name]} />
    </svg>
  );
}

// ----------------------------------------------------------------------------------------------------
// Buttons
// ----------------------------------------------------------------------------------------------------

type Tone = 'accent' | 'dark' | 'ink';

export function PillLink({
  href,
  children,
  tone = 'accent',
  icon = 'arrow',
  external,
}: {
  href: string;
  children: ReactNode;
  tone?: Tone;
  icon?: IconName;
  external?: boolean;
}) {
  const body = (
    <>
      {children}
      <span className="dot">
        <Icon name={icon} size={16} />
      </span>
    </>
  );
  if (external || href.startsWith('http')) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className={`pill pill-${tone}`}>
        {body}
      </a>
    );
  }
  return (
    <Link href={href} className={`pill pill-${tone}`}>
      {body}
    </Link>
  );
}

export function PillButton({
  children,
  tone = 'accent',
  icon = 'arrow',
  onClick,
  disabled,
  busy,
  full,
}: {
  children: ReactNode;
  tone?: Tone;
  icon?: IconName;
  onClick?: () => void;
  disabled?: boolean;
  busy?: boolean;
  full?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      className={`pill pill-${tone} ${full ? 'w-full justify-between' : ''}`}
    >
      {children}
      <span className="dot">{busy ? <Spinner /> : <Icon name={icon} size={16} />}</span>
    </button>
  );
}

export function Spinner({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="animate-spin" aria-label="Working">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

// ----------------------------------------------------------------------------------------------------
// Motion
// ----------------------------------------------------------------------------------------------------

/** The template's entrance: 16px up and a fade, on a soft spring, once, when it scrolls into view. */
export function Reveal({
  children,
  delay = 0,
  y = 16,
  className,
}: {
  children: ReactNode;
  delay?: number;
  y?: number;
  className?: string;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: reduce ? 0 : y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '0px 0px -60px 0px' }}
      transition={{ type: 'spring', bounce: 0.1, duration: 0.9, delay }}
    >
      {children}
    </motion.div>
  );
}

const GLYPHS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789$€£%#+/';

/** Text that settles out of noise, left to right, the way a ciphertext becomes a number. */
export function Scramble({ text, delay = 150, duration = 1100 }: { text: string; delay?: number; duration?: number }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(text);

  useEffect(() => {
    if (reduce) return;
    let frame = 0;
    const started = performance.now() + delay;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - started) / duration));
      const settled = Math.floor(t * text.length);
      setShown(
        text
          .split('')
          .map((ch, i) =>
            i < settled || ch === ' ' || ch === ',' || ch === '.'
              ? ch
              : GLYPHS[Math.floor(Math.random() * GLYPHS.length)],
          )
          .join(''),
      );
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [text, delay, duration, reduce]);

  return (
    <span aria-label={text}>
      <span aria-hidden>{shown}</span>
    </span>
  );
}

export function Eyebrow({ children, tone = 'accent' }: { children: ReactNode; tone?: 'accent' | 'muted' }) {
  return (
    <p className={`eyebrow flex items-center gap-2 ${tone === 'accent' ? 'text-accent' : 'text-muted'}`}>
      <span className="inline-block h-1.5 w-1.5 rounded-full bg-current" />
      {children}
    </p>
  );
}
