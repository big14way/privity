'use client';

import { motion, useReducedMotion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';

import { Icon, Logo, PillLink, Scramble } from '@/components/ui';
import { REPO } from '@/lib/chain';
import { testnetRun } from '@/lib/contracts';

const spring = (delay: number, duration = 0.9) => ({ type: 'spring' as const, bounce: 0.1, duration, delay });

export function Nav() {
  return (
    <header className="fixed inset-x-0 top-0 z-40 border-b border-line bg-bg/70 backdrop-blur-xl">
      <div className="wrap flex h-[76px] items-center justify-between">
        <Logo />
        <nav className="hidden items-center gap-8 text-[15px] font-medium text-muted md:flex">
          <a className="transition-colors hover:text-ink" href="#how">
            How it works
          </a>
          <a className="transition-colors hover:text-ink" href="#privacy">
            Privacy
          </a>
          <a className="transition-colors hover:text-ink" href="#proof">
            Proof
          </a>
          <a className="transition-colors hover:text-ink" href="#roles">
            Roles
          </a>
          <a className="transition-colors hover:text-ink" href="#faq">
            Questions
          </a>
        </nav>
        <PillLink href="/app">Open the app</PillLink>
      </div>
    </header>
  );
}

/** Slow streaks of colour drifting out from the centre, behind fine rings. Drawn on a canvas. */
function Field() {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduce = useReducedMotion();

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const colours = ['#c8ff3d', '#c8ff3d', '#8f6bff', '#39d98a', '#ff9d42', '#edebe4'];
    let w = 0;
    let h = 0;
    let frame = 0;
    const dots = Array.from({ length: 150 }, () => ({
      angle: Math.random() * Math.PI * 2,
      dist: Math.random(),
      speed: 0.00035 + Math.random() * 0.0009,
      colour: colours[Math.floor(Math.random() * colours.length)],
      size: 0.8 + Math.random() * 1.6,
    }));

    const fit = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = w * ratio;
      canvas.height = h * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2;
      const cy = h * 0.46;
      const reach = Math.hypot(w, h) * 0.6;
      for (const d of dots) {
        if (!reduce) d.dist += d.speed * (0.4 + d.dist * 2.2);
        if (d.dist > 1) {
          d.dist = 0.02;
          d.angle = Math.random() * Math.PI * 2;
        }
        const r = d.dist * reach;
        const len = 2 + d.dist * 16;
        const x = cx + Math.cos(d.angle) * r;
        const y = cy + Math.sin(d.angle) * r * 0.72;
        ctx.globalAlpha = Math.min(1, d.dist * 2.4) * (1 - d.dist * 0.35) * 0.85;
        ctx.strokeStyle = d.colour;
        ctx.lineWidth = d.size;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(d.angle) * len, y + Math.sin(d.angle) * len * 0.72);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (!reduce) frame = requestAnimationFrame(draw);
    };

    fit();
    draw();
    window.addEventListener('resize', fit);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', fit);
    };
  }, [reduce]);

  return <canvas ref={ref} className="absolute inset-0 h-full w-full" aria-hidden />;
}

function Rings() {
  return (
    <motion.svg
      viewBox="0 0 600 600"
      className="pointer-events-none absolute left-1/2 top-[46%] h-[640px] w-[640px] -translate-x-1/2 -translate-y-1/2"
      initial={{ opacity: 0, rotate: -40, scale: 0.7 }}
      animate={{ opacity: 1, rotate: 0, scale: 1 }}
      transition={spring(0, 2)}
      aria-hidden
    >
      {[110, 170, 235, 298].map((r, i) => (
        <circle
          key={r}
          cx="300"
          cy="300"
          r={r}
          fill="none"
          stroke="rgba(237,235,228,0.10)"
          strokeWidth="1"
          strokeDasharray={i % 2 ? '2 7' : undefined}
        />
      ))}
      <circle cx="300" cy="300" r="26" fill="none" stroke="rgba(200,255,61,0.55)" strokeWidth="1" />
      <circle cx="300" cy="190" r="3" fill="#c8ff3d" />
      <circle cx="489" cy="418" r="2.5" fill="#c8ff3d" opacity="0.7" />
    </motion.svg>
  );
}

function Chip({
  label,
  value,
  icon,
  className,
  delay,
}: {
  label: string;
  value: string;
  icon: 'lock' | 'eyeOff';
  className: string;
  delay: number;
}) {
  return (
    <motion.div
      className={`absolute hidden items-center gap-3 rounded-2xl bg-panel/90 px-3.5 py-3 shadow-[inset_0_0_0_1px_var(--line)] backdrop-blur lg:flex ${className}`}
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={spring(delay)}
    >
      <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent/10 text-accent">
        <Icon name={icon} size={17} />
      </span>
      <span>
        <span className="eyebrow block text-[11px] text-muted">{label}</span>
        <span className="mt-1 block font-mono text-[13px] text-ink">{value}</span>
      </span>
    </motion.div>
  );
}

const stats = [
  { figure: '0', label: 'Position amounts in public state or events' },
  { figure: '1 bit', label: 'All a health check ever reveals' },
  { figure: '50%', label: 'Most you can borrow against your stock' },
  { figure: String(testnetRun.steps.length), label: 'Steps in the loan recorded on BNB testnet' },
];

export function Hero() {
  return (
    <section className="relative overflow-hidden border-b border-line pt-[76px]">
      <div className="absolute inset-0">
        <Field />
        <Rings />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_30%,var(--bg)_85%)]" />
      </div>

      <div className="wrap relative">
        <Chip label="Your debt" value="encrypted" icon="lock" className="left-6 top-[150px]" delay={0.9} />
        <Chip label="What others see" value="0x▒▒▒▒▒▒▒▒" icon="eyeOff" className="right-6 top-[120px]" delay={1.05} />

        <div className="flex flex-col items-center pb-20 pt-[190px] text-center">
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={spring(0.1)}>
            <Link
              href="/app"
              className="group inline-flex items-center gap-3 rounded-full bg-panel/80 py-1.5 pl-1.5 pr-4 text-[14px] text-ink shadow-[inset_0_0_0_1px_var(--line)] backdrop-blur"
            >
              <span className="eyebrow rounded-full bg-accent px-2.5 py-1.5 text-[11px] text-accent-ink">Live</span>
              Running on BNB Smart Chain testnet
              <Icon name="right" size={14} className="text-muted transition-transform group-hover:translate-x-0.5" />
            </Link>
          </motion.div>

          <motion.h1
            className="display mt-8 text-[clamp(52px,9.2vw,100px)]"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={spring(0.2)}
          >
            <Scramble text="Borrow, unseen." />
          </motion.h1>

          <motion.p
            className="lead mt-7 max-w-[560px]"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={spring(0.35)}
          >
            Put up tokenized stock, take out dollars. Your collateral, your debt and the price that would liquidate you
            stay encrypted on-chain. The market checks your loan without ever reading it.
          </motion.p>

          <motion.div
            className="mt-9 flex flex-wrap items-center justify-center gap-3"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={spring(0.5)}
          >
            <PillLink href="/app">Open the app</PillLink>
            <PillLink href="#how" tone="dark" icon="right">
              See how it works
            </PillLink>
          </motion.div>

          <motion.p
            className="eyebrow mt-7 text-[11px] text-muted/70"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.9, duration: 0.8 }}
          >
            Chain 97 · Zama Protocol · ERC-7984
          </motion.p>
        </div>

        <motion.div
          className="grid grid-cols-1 border-t border-line sm:grid-cols-2"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={spring(0.9)}
        >
          {stats.map((s, i) => (
            <div
              key={s.label}
              className={`py-7 ${i % 2 ? 'sm:border-l sm:border-line sm:pl-8' : ''} ${i > 1 ? 'border-t border-line' : i === 1 ? 'border-t border-line sm:border-t-0' : ''}`}
            >
              <p className="font-display text-[30px] leading-none tracking-[-0.02em]">{s.figure}</p>
              <p className="eyebrow mt-3 text-muted">{s.label}</p>
            </div>
          ))}
        </motion.div>
      </div>
    </section>
  );
}

export function RepoLink({ children }: { children: React.ReactNode }) {
  return (
    <a href={REPO} target="_blank" rel="noreferrer" className="transition-colors hover:text-ink">
      {children}
    </a>
  );
}
