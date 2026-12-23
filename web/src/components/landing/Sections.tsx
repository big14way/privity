'use client';

import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { Eyebrow, Icon, type IconName, Logo, PillLink, Reveal } from '@/components/ui';
import { REPO, addressUrl, txUrl } from '@/lib/chain';
import { deployment, testnetRun } from '@/lib/contracts';
import { short } from '@/lib/format';

// ----------------------------------------------------------------------------------------------------
// 01  The loan
// ----------------------------------------------------------------------------------------------------

const loanSteps = [
  {
    title: 'Deposit stock, sealed.',
    body: 'The number of shares is encrypted in your browser before it leaves. The market holds them as collateral and stores only the ciphertext.',
    points: ['Confidential ERC-7984 shares', 'No amount in the transaction', 'No amount in the event log'],
  },
  {
    title: 'Borrow against it, privately.',
    body: 'Ask for dollars. The contract works out your limit on the encrypted numbers and pays out confidential dollars, up to 60% of the value of your stock, or 50% while the US market is closed.',
    points: [
      'Limit checked under encryption',
      'Too much? It lends nothing, quietly',
      'A public rate that follows demand',
    ],
  },
  {
    title: 'Liquidated only when it is true.',
    body: 'Anyone can ask whether a loan has crossed its limit. The answer is a single yes or no, decrypted in public. Amounts never are.',
    points: ['One bit per health check', 'Asking costs a bond', 'Only what is owed is taken, plus 10%'],
  },
];

/** The same position, the way the chain stores it and the way its owner reads it. */
function PositionMock() {
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) return;
    const id = setInterval(() => setOpen((v) => !v), 3200);
    return () => clearInterval(id);
  }, [reduce]);

  const rows = [
    { label: 'Collateral', sealed: '0x▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒', clear: '10.00 TSLAB' },
    { label: 'Debt', sealed: '0x▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒', clear: '$1,900.00' },
    { label: 'Liquidated below', sealed: 'not stored anywhere', clear: '$271.43 a share' },
  ];

  return (
    <div className="card relative overflow-clip p-7">
      <div className="absolute -right-24 -top-24 h-64 w-64 rounded-full bg-accent/10 blur-3xl" />
      <div className="relative flex items-center justify-between">
        <p className="eyebrow text-muted">Your position</p>
        <span
          className={`eyebrow flex items-center gap-2 rounded-full px-3 py-2 text-[11px] transition-colors duration-500 ${open ? 'bg-accent text-accent-ink' : 'bg-panel-2 text-muted'}`}
        >
          <Icon name={open ? 'unlock' : 'lock'} size={13} />
          {open ? 'Read by you' : 'As the chain sees it'}
        </span>
      </div>
      <div className="relative mt-7 divide-y divide-line">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-6 py-5">
            <span className="text-[15px] text-muted">{row.label}</span>
            <span className="relative h-8 min-w-[210px] text-right">
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={open ? 'clear' : 'sealed'}
                  className={`absolute right-0 whitespace-nowrap ${open ? 'font-display text-[24px] tracking-[-0.02em] text-ink' : 'cipher text-[14px] leading-8'}`}
                  initial={{ opacity: 0, filter: 'blur(6px)' }}
                  animate={{ opacity: 1, filter: 'blur(0px)' }}
                  exit={{ opacity: 0, filter: 'blur(6px)' }}
                  transition={{ duration: 0.45 }}
                >
                  {open ? row.clear : row.sealed}
                </motion.span>
              </AnimatePresence>
            </span>
          </div>
        ))}
      </div>
      <div className="relative mt-4">
        <div className="flex justify-between text-[12px] text-muted">
          <span className="eyebrow text-[11px]">Loan to value</span>
          <span className="font-mono">{open ? '47.5%' : '••••'}</span>
        </div>
        <div className="relative mt-3 h-2 rounded-full bg-panel-2">
          <motion.div
            className="h-2 rounded-full bg-accent"
            animate={{ width: open ? '47.5%' : '0%' }}
            transition={{ type: 'spring', bounce: 0.1, duration: 0.9 }}
          />
          <span className="absolute -top-1 left-[60%] h-4 w-px bg-ink/50" />
          <span className="absolute -top-1 left-[70%] h-4 w-px bg-bad" />
        </div>
        <div className="relative mt-2 h-4 font-mono text-[11px] text-muted">
          <span className="absolute left-[60%] -translate-x-full whitespace-nowrap pr-1.5">borrow limit 60%</span>
          <span className="absolute left-[70%] whitespace-nowrap pl-1.5 text-bad">70% liquidation</span>
        </div>
      </div>
      <p className="relative mt-6 text-[13px] leading-relaxed text-muted">
        Figures from the loan recorded on BNB testnet: 10 shares at $400, $1,900 borrowed. Limits as they stand while
        the US market is open.
      </p>
    </div>
  );
}

export function Loan() {
  return (
    <section id="how" className="wrap py-28">
      <Reveal>
        <Eyebrow>01 — The loan</Eyebrow>
        <h2 className="h2 mt-5 max-w-[820px]">One position. Only you can read it.</h2>
        <p className="lead mt-5 max-w-[560px]">
          On an ordinary lending market every loan is a public target: anyone can see how much you owe and the price at
          which you are sold out. Here those numbers are ciphertext.
        </p>
      </Reveal>

      <div className="mt-16 grid gap-12 lg:grid-cols-[1fr_minmax(0,460px)] lg:gap-20">
        <div>
          {loanSteps.map((step, i) => (
            <Reveal key={step.title} className="border-t border-line py-10 first:border-t-0 first:pt-0">
              <p
                className="font-display text-[44px] leading-none text-transparent"
                style={{ WebkitTextStroke: '1px rgba(237,235,228,0.45)' }}
              >
                0{i + 1}
              </p>
              <h3 className="h3 mt-6">{step.title}</h3>
              <p className="mt-4 max-w-[440px] text-[16px] leading-relaxed text-muted">{step.body}</p>
              <ul className="mt-6 space-y-3.5">
                {step.points.map((point) => (
                  <li key={point} className="flex items-center gap-3 text-[15px]">
                    <Icon name="check" size={15} className="text-accent" />
                    {point}
                  </li>
                ))}
              </ul>
            </Reveal>
          ))}
        </div>
        <div className="lg:sticky lg:top-28 lg:self-start">
          <Reveal delay={0.1}>
            <PositionMock />
          </Reveal>
        </div>
      </div>
    </section>
  );
}

// ----------------------------------------------------------------------------------------------------
// 02  Six actions
// ----------------------------------------------------------------------------------------------------

const actions: { icon: IconName; tags: string; title: string; body: string; label: string; value: string }[] = [
  {
    icon: 'deposit',
    tags: 'Borrower · Encrypted input',
    title: 'Deposit',
    body: 'Move confidential shares into the market as collateral. If you send more than you hold, nothing moves.',
    label: 'Encrypted compute',
    value: '0.59M of 20M',
  },
  {
    icon: 'borrow',
    tags: 'Borrower · Encrypted input',
    title: 'Borrow',
    body: 'Take confidential dollars up to 60% of your collateral value, 50% while the US market is closed. The comparison runs on ciphertext.',
    label: 'Encrypted compute',
    value: '5.08M of 20M',
  },
  {
    icon: 'repay',
    tags: 'Borrower · Encrypted input',
    title: 'Repay',
    body: 'Pay back part or all of the debt. Send more than you owe and only the debt is taken.',
    label: 'Encrypted compute',
    value: '3.37M of 20M',
  },
  {
    icon: 'withdraw',
    tags: 'Borrower · Encrypted input',
    title: 'Withdraw',
    body: 'Take shares back out, as long as what stays still covers the loan. With no debt, everything is yours to take.',
    label: 'Encrypted compute',
    value: '4.99M of 20M',
  },
  {
    icon: 'pool',
    tags: 'Lender · Encrypted input',
    title: 'Supply',
    body: 'Lenders put confidential dollars into the pool that borrowers draw on, earn interest on the lent-out share, and take it all back out the same way.',
    label: 'Token',
    value: 'Zama cUSDC test dollar',
  },
  {
    icon: 'pulse',
    tags: 'Anyone · One public bit',
    title: 'Check health',
    body: 'Stake a bond and ask if a loan is past its limit: 70%, or 80% while the US market is closed. Yes: it is liquidated and you are paid. No: the bond is kept.',
    label: 'Bond per question',
    value: '0.0005 tBNB',
  },
];

export function Actions() {
  return (
    <section className="wrap py-28">
      <Reveal>
        <Eyebrow>02 — What you can do</Eyebrow>
        <h2 className="h2 mt-5 max-w-[820px]">Six actions. One sealed position.</h2>
        <p className="lead mt-5 max-w-[560px]">
          Every amount you type is encrypted in the browser. The compute figures are measured per call, against the
          protocol&apos;s limit of 20 million units a transaction.
        </p>
      </Reveal>
      <div className="mt-14 grid gap-4 md:grid-cols-2">
        {actions.map((a, i) => (
          <Reveal key={a.title} delay={(i % 2) * 0.08}>
            <Link
              href="/app"
              className="card group flex h-full flex-col transition-colors duration-300 hover:bg-panel-2"
            >
              <div className="flex items-start justify-between gap-4">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-accent/10 text-accent">
                  <Icon name={a.icon} size={22} />
                </span>
                <span className="eyebrow pt-1 text-right text-[11px] text-muted">{a.tags}</span>
              </div>
              <h3 className="h3 mt-12">{a.title}</h3>
              <p className="mt-3 max-w-[420px] text-[16px] leading-relaxed text-muted">{a.body}</p>
              <div className="mt-8 flex items-end justify-between border-t border-line pt-5">
                <div>
                  <p className="eyebrow text-[11px] text-muted">{a.label}</p>
                  <p className="mt-2 font-mono text-[17px]">{a.value}</p>
                </div>
                <span className="grid h-10 w-10 place-items-center rounded-full bg-panel-2 text-ink transition-all duration-300 group-hover:bg-accent group-hover:text-accent-ink">
                  <Icon name="arrow" size={16} />
                </span>
              </div>
            </Link>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

// ----------------------------------------------------------------------------------------------------
// 03  Privacy design
// ----------------------------------------------------------------------------------------------------

const guards: { icon: IconName; title: string; body: string }[] = [
  { icon: 'lock', title: 'Encrypted amounts', body: 'Collateral, debt and pool shares are stored as ciphertext.' },
  { icon: 'mute', title: 'Events without numbers', body: 'Logs say who acted, never how much.' },
  { icon: 'ghost', title: 'Quiet refusals', body: 'An over-limit request moves zero. It does not revert and tell.' },
  { icon: 'bit', title: 'One-bit health checks', body: 'Over the limit or not. Nothing else is decrypted.' },
  { icon: 'bond', title: 'Bonded questions', body: 'Each check costs a bond, lost when the loan is healthy.' },
  {
    icon: 'sum',
    title: 'One number about the pool',
    body: 'Tenths lent out, rounded down. It sets what lenders earn.',
  },
];

function Layers() {
  const reduce = useReducedMotion();
  return (
    <div className="relative mx-auto h-[360px] w-full max-w-[520px]" style={{ perspective: 1200 }}>
      <div
        className="absolute left-1/2 top-[38%] h-[230px] w-[230px]"
        style={{ transform: 'translate(-50%,-50%) rotateX(62deg) rotateZ(45deg)', transformStyle: 'preserve-3d' }}
      >
        {[5, 4, 3, 2, 1, 0].map((i) => (
          <motion.div
            key={i}
            className="absolute inset-0 rounded-[34px]"
            style={{
              background: i === 0 ? 'var(--accent)' : `rgba(200,255,61,${0.16 - i * 0.022})`,
              boxShadow: i === 0 ? '0 0 80px rgba(200,255,61,0.35)' : 'inset 0 0 0 1px rgba(200,255,61,0.28)',
            }}
            initial={{ translateZ: 0, opacity: 0 }}
            whileInView={{ translateZ: -i * 34, opacity: 1 }}
            viewport={{ once: true, margin: '0px 0px -80px 0px' }}
            transition={{ type: 'spring', bounce: 0.1, duration: reduce ? 0 : 1.4, delay: reduce ? 0 : i * 0.09 }}
          >
            {i === 0 && (
              <span
                className="absolute inset-0 grid place-items-center text-accent-ink"
                style={{ transform: 'rotateZ(-45deg)' }}
              >
                <Icon name="lock" size={40} />
              </span>
            )}
          </motion.div>
        ))}
      </div>
    </div>
  );
}

export function Privacy() {
  return (
    <section id="privacy" className="wrap py-28">
      <Reveal>
        <Eyebrow>03 — Confidentiality</Eyebrow>
        <h2 className="h2 mt-5 max-w-[820px]">
          Four ways the loan stays yours,
          <br className="hidden sm:block" /> and the two things that are public.
        </h2>
        <p className="lead mt-5 max-w-[520px]">
          Privacy is not a setting here. It is how the contract is written, down to what it refuses to say when a
          request fails.
        </p>
      </Reveal>
      <div className="mt-14 grid gap-x-16 gap-y-10 sm:grid-cols-2">
        {guards.map((g, i) => (
          <Reveal key={g.title} delay={(i % 2) * 0.08}>
            <Icon name={g.icon} size={22} className="text-accent" />
            <h3 className="mt-5 font-display text-[21px] tracking-[-0.01em]">{g.title}</h3>
            <p className="mt-2 text-[15px] text-muted">{g.body}</p>
          </Reveal>
        ))}
      </div>
      <Reveal className="mt-16">
        <div className="relative overflow-hidden rounded-[32px] bg-[radial-gradient(ellipse_at_50%_40%,rgba(200,255,61,0.10),transparent_60%)] px-6 pb-8 pt-14 shadow-[inset_0_0_0_1px_var(--line)]">
          <Layers />
          <span className="eyebrow inline-flex items-center gap-2 rounded-full bg-panel px-3.5 py-2.5 text-[11px] text-muted shadow-[inset_0_0_0_1px_var(--line)]">
            <span className="pulse h-1.5 w-1.5 rounded-full bg-accent" />
            Position sealed · one bit a check · one number a pool
          </span>
        </div>
      </Reveal>
    </section>
  );
}

// ----------------------------------------------------------------------------------------------------
// Measured numbers
// ----------------------------------------------------------------------------------------------------

const measured = [
  { figure: '6.07', unit: 'M', label: 'Compute units for the heaviest call, reading the pool. The limit is 20M.' },
  {
    figure: String(Math.round(testnetRun.totalSeconds)),
    unit: 's',
    label: 'For the whole recorded loan on BNB testnet, deploys included.',
  },
  {
    figure: testnetRun.tbnbSpent.slice(0, 6),
    unit: ' tBNB',
    label: 'Spent on that whole run: gas, four contract deploys and one forfeited bond.',
  },
  {
    figure: '29',
    unit: '/29',
    label: 'Contract tests passing: liquidations, interest, sales and forged answers included.',
  },
];

export function Measured() {
  return (
    <section className="wrap">
      <div className="grid border-y border-line sm:grid-cols-2">
        {measured.map((m, i) => (
          <Reveal
            key={m.label}
            delay={(i % 2) * 0.08}
            className={`py-12 ${i % 2 ? 'sm:border-l sm:border-line sm:pl-10' : ''} ${i > 1 ? 'border-t border-line' : i === 1 ? 'border-t border-line sm:border-t-0' : ''}`}
          >
            <p className="font-display text-[clamp(44px,6vw,64px)] font-semibold leading-none tracking-[-0.04em]">
              {m.figure}
              <span className="text-accent">{m.unit}</span>
            </p>
            <p className="eyebrow mt-8 max-w-[300px] leading-relaxed text-muted">{m.label}</p>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

// ----------------------------------------------------------------------------------------------------
// Built on
// ----------------------------------------------------------------------------------------------------

const stack = [
  'Zama Protocol',
  'BNB Smart Chain',
  'ERC-7984',
  'OpenZeppelin Confidential Contracts',
  'FHEVM Solidity',
  'Zama React SDK',
  'viem',
  'wagmi',
  'Hardhat 3',
];

export function Stack() {
  const row = [...stack, ...stack];
  return (
    <section className="py-28">
      <Reveal className="wrap text-center">
        <Eyebrow>
          <span>04 — Built on</span>
        </Eyebrow>
        <h2 className="h2 mx-auto mt-5 max-w-[820px]">Standard parts you can check.</h2>
      </Reveal>
      <div className="marquee-mask mt-14">
        <div className="marquee" style={{ ['--marquee-time' as string]: '46s' }}>
          {row.map((name, i) => (
            <span
              key={`${name}-${i}`}
              className="mx-9 whitespace-nowrap font-display text-[26px] font-medium tracking-[-0.02em] text-muted/70"
            >
              {name}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

// ----------------------------------------------------------------------------------------------------
// 05  Proof: the recorded run
// ----------------------------------------------------------------------------------------------------

/** Dollars to as many places as the run recorded, so a few minutes of interest stay visible. */
const money = (value: unknown) => `$${Number(value).toLocaleString('en-US', { maximumFractionDigits: 6 })}`;

function describe(result: unknown): string | null {
  if (!result || typeof result !== 'object') return null;
  const r = result as Record<string, unknown>;
  if (r.refused) return 'Refused: not authorized to decrypt.';
  if ('crossed' in r) return r.crossed ? 'Answer: over the limit.' : 'Answer: not over the limit.';
  if ('collateralShares' in r) return `${String(r.collateralShares)} shares, ${money(r.debtDollars)} owed.`;
  if ('tenthsLentOut' in r)
    return `${String(r.tenthsLentOut)} tenths lent out. Borrowers pay ${String(r.borrowRatePercent)}%, lenders earn ${String(r.supplyRatePercent)}%.`;
  if ('sharesBought' in r)
    return `${String(r.sharesBought)} shares bought for ${money(r.dollarsPaid)}, at $${String(r.pricePerShare)} each.`;
  if ('sharesStillForSale' in r)
    return `${String(r.sharesStillForSale)} shares left for sale, ${money(r.saleProceedsDollars)} brought in.`;
  if ('withdrawnDollars' in r) return `${money(r.withdrawnDollars)} withdrawn, ${money(r.suppliedDollars)} left in.`;
  if ('suppliedDollars' in r) return `${money(r.suppliedDollars)} in the pool, interest included.`;
  if ('confidentialShares' in r)
    return `${String(r.confidentialShares)} shares and $${Number(r.confidentialDollars).toLocaleString('en-US')} in the wallet.`;
  if ('seizedShares' in r)
    return `${String(r.seizedShares)} shares taken, $${Number(r.writtenOffDollars).toLocaleString('en-US')} written off.`;
  return null;
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1) + '.';

export function Proof() {
  const cards = testnetRun.steps.map((s, i) => ({ ...s, n: i + 1 })).filter((s) => s.n > 4);
  const row = [...cards, ...cards];
  return (
    <section id="proof" className="py-28">
      <Reveal className="wrap text-center">
        <Eyebrow>
          <span>05 — Proof</span>
        </Eyebrow>
        <h2 className="h2 mx-auto mt-5 max-w-[820px]">One real loan, step by step.</h2>
        <p className="lead mx-auto mt-5 max-w-[560px]">
          Recorded on BNB Smart Chain testnet on{' '}
          {new Date(testnetRun.ranAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })},
          from deposit to liquidation. Every card with a hash opens the transaction.
        </p>
      </Reveal>
      <div className="marquee-mask mt-14">
        <div className="marquee" style={{ ['--marquee-time' as string]: '150s' }}>
          {row.map((s, i) => {
            const note = describe(s.result);
            return (
              <div key={i} className="card mx-2 flex h-[236px] w-[380px] shrink-0 flex-col">
                <p className="eyebrow flex items-center gap-2 text-[11px] text-accent">
                  Step {String(s.n).padStart(2, '0')}
                  <span className="text-muted">/ {testnetRun.steps.length}</span>
                </p>
                <p className="mt-5 text-[17px] leading-snug">{sentence(s.step)}</p>
                {note && <p className="mt-2 text-[15px] text-muted">{note}</p>}
                <div className="mt-auto flex items-center justify-between pt-5">
                  {s.tx ? (
                    <a
                      href={txUrl(s.tx)}
                      target="_blank"
                      rel="noreferrer"
                      className="eyebrow flex items-center gap-2 text-[11px] text-muted transition-colors hover:text-accent"
                    >
                      {short(s.tx, 10, 6)}
                      <Icon name="external" size={13} />
                    </a>
                  ) : (
                    <span className="eyebrow text-[11px] text-muted">Read through Zama&apos;s relayer</span>
                  )}
                  <Icon name={s.tx ? 'check' : 'eye'} size={18} className="text-accent" />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

// ----------------------------------------------------------------------------------------------------
// 06  Roles
// ----------------------------------------------------------------------------------------------------

const roles = [
  {
    name: 'Lender',
    figure: '90%',
    per: 'of the interest, at most, to lenders',
    blurb:
      'Supply confidential dollars to the pool and earn on the share of it that is lent out. The rest of the interest stays in the pool as a buffer.',
    points: [
      'Supply and withdraw, both encrypted',
      'Your share of the pool is ciphertext',
      'One public number about the pool: tenths lent out',
    ],
    cta: 'Supply test dollars',
    hot: false,
  },
  {
    name: 'Borrower',
    figure: '60%',
    per: 'of your stock value, at most',
    blurb: 'Keep your shares and take dollars against them, without publishing your position.',
    points: [
      'Collateral and debt encrypted',
      'Liquidated only past 70%',
      'Only what is owed is taken, plus 10%',
      'A debt-free position is always withdrawable',
    ],
    cta: 'Open a loan',
    hot: true,
  },
  {
    name: 'Keeper',
    figure: '0.0005',
    per: 'tBNB bond per check',
    blurb:
      'Watch the price. Ask about any loan. Be paid when your question finds one over its limit, then buy what the liquidation took.',
    points: [
      'Bond back plus a reward on a true check',
      'Bond kept by the market on a false one',
      'Seized shares sold 3% under the price',
    ],
    cta: 'Check a loan',
    hot: false,
  },
];

export function Roles() {
  return (
    <section id="roles" className="wrap py-28">
      <Reveal className="text-center">
        <Eyebrow>
          <span>06 — Roles</span>
        </Eyebrow>
        <h2 className="h2 mx-auto mt-5 max-w-[820px]">Public rules. Private positions.</h2>
        <p className="lead mx-auto mt-5 max-w-[520px]">
          The limits are plain numbers in the contract that anyone can read. What each person holds is not.
        </p>
      </Reveal>
      <div className="mx-auto mt-14 flex max-w-[520px] flex-col gap-4">
        {roles.map((r, i) => (
          <Reveal key={r.name} delay={i * 0.06}>
            <div
              className={`rounded-[28px] p-8 ${r.hot ? 'bg-accent text-accent-ink' : 'bg-panel shadow-[inset_0_0_0_1px_var(--line)]'}`}
            >
              <div className="flex items-center justify-between">
                <p className={`eyebrow ${r.hot ? '' : 'text-muted'}`}>{r.name}</p>
                {r.hot && (
                  <span className="eyebrow rounded-full bg-accent-ink px-3 py-2 text-[11px] text-accent">
                    Start here
                  </span>
                )}
              </div>
              <p className="mt-6 flex items-baseline gap-3">
                <span className="font-display text-[60px] font-semibold leading-none tracking-[-0.04em]">
                  {r.figure}
                </span>
                <span className={`eyebrow ${r.hot ? 'opacity-70' : 'text-muted'}`}>/ {r.per}</span>
              </p>
              <p className={`mt-6 text-[16px] leading-relaxed ${r.hot ? 'opacity-80' : 'text-muted'}`}>{r.blurb}</p>
              <ul className={`mt-7 space-y-4 border-t pt-7 ${r.hot ? 'border-accent-ink/15' : 'border-line'}`}>
                {r.points.map((point) => (
                  <li key={point} className="flex items-center gap-3 text-[15px]">
                    <span
                      className={`grid h-5 w-5 place-items-center rounded-full ${r.hot ? 'bg-accent-ink text-accent' : 'bg-accent/10 text-accent'}`}
                    >
                      <Icon name="check" size={11} />
                    </span>
                    {point}
                  </li>
                ))}
              </ul>
              <Link
                href="/app"
                className={`mt-8 block rounded-full py-4 text-center text-[15px] font-medium transition-opacity hover:opacity-85 ${r.hot ? 'bg-accent-ink text-ink' : 'bg-panel-2 text-ink'}`}
              >
                {r.cta}
              </Link>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

// ----------------------------------------------------------------------------------------------------
// Questions
// ----------------------------------------------------------------------------------------------------

const questions = [
  {
    q: 'Is this real stock and real money?',
    a: 'No. This runs on BNB Smart Chain testnet. The stock is the test Tesla token that Venus Protocol runs on this testnet (anyone can take some from its faucet), the dollar is Zama’s test cUSDC, and the share price is the one Venus’s testnet oracle reports, which Venus fixes by governance. The encryption, the contracts and the Zama Protocol underneath are the real thing.',
  },
  {
    q: 'Who can read my position?',
    a: 'You, by signing a permit in your wallet. Nobody else: not other users, not lenders, not keepers, not the pool owner. In the recorded run an unrelated wallet and the owner both tried to decrypt a borrower’s debt and were refused.',
  },
  {
    q: 'How can a loan be liquidated if nobody can see it?',
    a: 'The contract compares the encrypted debt with the encrypted collateral at the current price and produces one encrypted yes or no. Only that bit is decrypted in public, with signatures the contract verifies. If it is a yes, the contract takes the shares that cover the debt plus 10% and leaves the rest to the borrower.',
  },
  {
    q: 'What stops someone from probing my loan?',
    a: 'Each question costs a bond. If the loan is healthy the bond is kept by the market, so asking again and again to track a position gets expensive, and each answer is still only a yes or a no at one price.',
  },
  {
    q: 'What happens if I ask to borrow too much?',
    a: 'Nothing moves. A revert would tell the world that your request was over your limit, so the contract lends zero instead. The app decrypts your position afterwards and shows you that it did not change.',
  },
  {
    q: 'How are lenders paid if the pool is encrypted?',
    a: 'Borrowers pay a public rate through a public index, so each encrypted debt grows without being revealed. What lenders can be paid depends on how much of the pool is lent out, which is encrypted. So the market reads one number about itself under encryption, tenths lent out rounded down, and only that number is decrypted in public. Rounding down keeps the promise to lenders at or under what borrowers pay, and a tenth of the interest stays in the pool as a buffer. The same number sets the borrow rate: 2% a year plus 0.75% for each tenth lent out, and 6% more for each tenth past eight.',
  },
  {
    q: 'What happens to the shares a liquidation takes?',
    a: 'They are for sale. Anyone can buy them with confidential dollars at 3% under the current price, and the dollars go to the pool. The penalty is 10%, so at an unchanged price a sale brings in more than the debt that was written off, and lenders can be paid in full. Only the buyer learns how many shares they bought.',
  },
  {
    q: 'What would have to change for mainnet?',
    a: 'The real TSLAB token and Venus’s mainnet oracle in place of their testnet twins (both are live on BNB Smart Chain today), a confidential dollar on BNB mainnet, an audit, and a longer wait between readings of the pool. The Zama configuration the contracts use already covers BNB Smart Chain mainnet.',
  },
  {
    q: 'Why do the limits change when the US market is closed?',
    a: 'A tokenized stock trades all week, but the exchange it follows is open six and a half hours a day, five days a week. Outside those hours the price is thin and easy to push. So while the exchange is closed less can be borrowed, 50% instead of 60%, and a loan has to be further over before it is liquidated, 80% instead of 70%. The contract works out New York time from the block’s clock itself, so nobody switches it.',
  },
];

export function Questions() {
  const [open, setOpen] = useState(0);
  return (
    <section id="faq" className="wrap py-28">
      <Reveal>
        <h2 className="h2 max-w-[820px]">Questions, answered.</h2>
        <p className="lead mt-5 max-w-[520px]">The contracts are short and commented. Reading them answers the rest.</p>
        <div className="mt-8">
          <PillLink href={REPO} tone="dark">
            Read the contracts
          </PillLink>
        </div>
      </Reveal>
      <div className="mt-14 border-t border-line">
        {questions.map((item, i) => {
          const isOpen = open === i;
          return (
            <Reveal key={item.q} className="border-b border-line">
              <button
                type="button"
                className="flex w-full items-center justify-between gap-6 py-7 text-left"
                onClick={() => setOpen(isOpen ? -1 : i)}
                aria-expanded={isOpen}
              >
                <span className="font-display text-[21px] tracking-[-0.01em]">{item.q}</span>
                <span
                  className={`grid h-9 w-9 shrink-0 place-items-center rounded-full transition-all duration-300 ${isOpen ? 'rotate-45 bg-accent text-accent-ink' : 'bg-panel-2 text-ink'}`}
                >
                  <Icon name="plus" size={16} />
                </span>
              </button>
              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ type: 'spring', bounce: 0, duration: 0.5 }}
                    className="overflow-hidden"
                  >
                    <p className="max-w-[860px] pb-8 text-[16px] leading-relaxed text-muted">{item.a}</p>
                  </motion.div>
                )}
              </AnimatePresence>
            </Reveal>
          );
        })}
      </div>
    </section>
  );
}

// ----------------------------------------------------------------------------------------------------
// Closing call, run-it-yourself, footer
// ----------------------------------------------------------------------------------------------------

function Dial() {
  return (
    <svg
      viewBox="0 0 400 400"
      className="pointer-events-none absolute -bottom-28 -right-20 h-[420px] w-[420px] text-accent-ink/35"
      style={{ animation: 'spin-slow 90s linear infinite' }}
      aria-hidden
    >
      {[70, 110, 150, 190].map((r, i) => (
        <circle
          key={r}
          cx="200"
          cy="200"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
          strokeDasharray={i % 2 ? '1 6' : undefined}
        />
      ))}
      <path d="M200 10v380M10 200h380" stroke="currentColor" strokeWidth="1" opacity="0.5" />
      <circle cx="200" cy="90" r="4" fill="currentColor" />
      <circle cx="335" cy="265" r="3" fill="currentColor" />
    </svg>
  );
}

export function Closing() {
  const [copied, setCopied] = useState(false);
  const command = 'npm install && npm test';
  return (
    <>
      <section className="wrap pb-10 pt-10">
        <Reveal>
          <div className="relative overflow-hidden rounded-[32px] bg-accent px-6 py-24 text-center text-accent-ink">
            <Dial />
            <h2 className="display relative mx-auto max-w-[760px] text-[clamp(40px,6vw,64px)] font-normal leading-[0.95] tracking-[-0.035em]">
              Borrow without showing your hand.
            </h2>
            <p className="relative mx-auto mt-6 max-w-[380px] text-[17px] leading-relaxed opacity-75">
              Try a full loan on testnet in a few minutes. A guest wallet is made for you, gas included.
            </p>
            <div className="relative mt-9 flex justify-center">
              <PillLink href="/app" tone="ink">
                Open the app
              </PillLink>
            </div>
          </div>
        </Reveal>
      </section>

      <section className="wrap border-t border-line py-20">
        <Reveal>
          <h2 className="h2 max-w-[620px]">Do not take our word. Run it.</h2>
          <p className="mt-5 text-[15px] text-muted">Clone the repository and run the tests. No keys, no accounts.</p>
          <div className="mt-8 flex h-[60px] items-center justify-between rounded-full bg-panel pl-7 pr-2 shadow-[inset_0_0_0_1px_var(--line)]">
            <code className="truncate font-mono text-[15px] text-ink">{command}</code>
            <button
              type="button"
              aria-label="Copy the command"
              onClick={() => {
                void navigator.clipboard.writeText(command).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1600);
                });
              }}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-accent text-accent-ink transition-transform hover:scale-105"
            >
              <Icon name={copied ? 'check' : 'copy'} size={17} />
            </button>
          </div>
        </Reveal>
      </section>
    </>
  );
}

export function Footer() {
  const columns = [
    {
      title: 'Product',
      links: [
        { label: 'Open the app', href: '/app' },
        { label: 'How it works', href: '/#how' },
        { label: 'Questions', href: '/#faq' },
      ],
    },
    {
      title: 'Contracts',
      links: [
        { label: 'Market', href: addressUrl(deployment.market) },
        { label: 'Confidential stock', href: addressUrl(deployment.stock) },
        { label: 'Price source', href: addressUrl(deployment.priceSource) },
      ],
    },
    {
      title: 'Source',
      links: [
        { label: 'GitHub', href: REPO },
        { label: 'Zama Protocol', href: 'https://docs.zama.org/protocol' },
        { label: 'BNB Smart Chain testnet', href: 'https://testnet.bscscan.com' },
      ],
    },
  ];
  return (
    <footer className="wrap border-t border-line pb-10 pt-14">
      <div className="max-w-[340px]">
        <Logo />
        <p className="mt-5 text-[15px] leading-relaxed text-muted">
          Borrow against tokenized stock with the position encrypted. Built for the BNB Privacy Hackathon on the Zama
          Protocol.
        </p>
        <a
          href={REPO}
          target="_blank"
          rel="noreferrer"
          aria-label="Source on GitHub"
          className="mt-6 grid h-10 w-10 place-items-center rounded-full bg-panel text-muted shadow-[inset_0_0_0_1px_var(--line)] transition-colors hover:text-ink"
        >
          <Icon name="github" size={17} />
        </a>
      </div>
      <div className="mt-12 grid gap-10 sm:grid-cols-3">
        {columns.map((col) => (
          <div key={col.title}>
            <p className="eyebrow text-[11px] text-muted">{col.title}</p>
            <ul className="mt-5 space-y-3.5 text-[15px]">
              {col.links.map((l) => (
                <li key={l.label}>
                  <a
                    href={l.href}
                    className="text-ink/85 transition-colors hover:text-accent"
                    {...(l.href.startsWith('http') ? { target: '_blank', rel: 'noreferrer' } : {})}
                  >
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="mt-20 flex flex-wrap justify-between gap-4 border-t border-line pt-7 text-[13px] text-muted">
        <p>© 2026 Privity. Testnet only: test tokens, a test price, nothing of value.</p>
        <p>BSD-3-Clause-Clear licence</p>
      </div>
    </footer>
  );
}
