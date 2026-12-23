'use client';

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type Address, type Hex, formatEther, isAddress } from 'viem';
import { useConnect, useConnection, useConnectors, useDisconnect, useSwitchChain } from 'wagmi';

import { Eyebrow, Icon, type IconName, Logo, PillButton, Spinner } from '@/components/ui';
import { addressUrl, chain, txUrl } from '@/lib/chain';
import {
  BPS,
  UNIT,
  amount,
  dollars,
  exactDollars,
  liquidationPrice,
  ltvBps,
  parseAmount,
  percent,
  price as showPrice,
  short,
  valueOf,
  withInterest,
  tenths,
  tenthsLentOut,
} from '@/lib/format';

import { Providers } from './Providers';
import {
  type AccountState,
  type Actions,
  ActivityContext,
  type ActivityItem,
  LOW_GAS,
  MARKET,
  type MarketState,
  type OwnNumbers,
  type Runner,
  requestDrip,
  useAccountState,
  useActions,
  useMarketState,
  useOwnNumbers,
  useRunner,
} from './hooks';
import { tryAsStranger } from './stranger';

type Tab = 'borrow' | 'lend' | 'watch';
type Note = { tone: 'good' | 'warn' | 'bad'; text: string } | null;

// ----------------------------------------------------------------------------------------------------
// Small pieces
// ----------------------------------------------------------------------------------------------------

/** "a minute", "every 5 minutes": how often the pool may be read. */
function everyMinutes(seconds: bigint): string {
  const minutes = Math.max(1, Math.round(Number(seconds) / 60));
  return minutes === 1 ? 'a minute' : `every ${String(minutes)} minutes`;
}

function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{children}</section>;
}

function Banner({ note }: { note: Note }) {
  if (!note) return null;
  const tone =
    note.tone === 'good'
      ? 'bg-accent/10 text-accent'
      : note.tone === 'warn'
        ? 'bg-warn/10 text-warn'
        : 'bg-bad/10 text-bad';
  return <p className={`mt-4 rounded-2xl px-4 py-3 text-[14px] leading-relaxed ${tone}`}>{note.text}</p>;
}

function Steps({ runner }: { runner: Runner }) {
  if (runner.steps.length === 0 && !runner.error) return null;
  return (
    <div className="mt-5 space-y-2.5 border-t border-line pt-5">
      {runner.steps.map((s, i) => (
        <div key={i} className="flex items-center gap-3 text-[14px]">
          <span className="grid h-5 w-5 shrink-0 place-items-center">
            {s.status === 'running' ? (
              <Spinner size={14} />
            ) : s.status === 'done' ? (
              <Icon name="check" size={14} className="text-accent" />
            ) : (
              <Icon name="x" size={14} className="text-bad" />
            )}
          </span>
          <span className={s.status === 'running' ? 'text-ink' : 'text-muted'}>{s.label}</span>
          {s.hash && (
            <a
              href={txUrl(s.hash)}
              target="_blank"
              rel="noreferrer"
              className="ml-auto font-mono text-[12px] text-muted transition-colors hover:text-accent"
            >
              {short(s.hash, 8, 4)}
            </a>
          )}
        </div>
      ))}
      {runner.error && <p className="rounded-2xl bg-bad/10 px-4 py-3 text-[14px] text-bad">{runner.error}</p>}
    </div>
  );
}

/** A number only its owner can read: the ciphertext handle until revealed, then the value. */
function Sealed({ handle, value, own, big }: { handle?: Hex; value?: string; own: OwnNumbers; big?: boolean }) {
  if (value !== undefined) {
    return (
      <span className={big ? 'font-display text-[34px] leading-none tracking-[-0.03em]' : 'font-mono text-[15px]'}>
        {value}
      </span>
    );
  }
  if (own.revealed) {
    return (
      <span className="inline-flex items-center gap-2 text-[14px] text-muted">
        <Spinner size={13} /> decrypting
      </span>
    );
  }
  return (
    <span className={`cipher inline-flex items-center gap-2 ${big ? 'text-[17px] leading-[34px]' : 'text-[13px]'}`}>
      <Icon name="lock" size={big ? 15 : 13} />
      {handle ? short(handle, 10, 6) : '—'}
    </span>
  );
}

function AmountField({
  value,
  onChange,
  unit,
  max,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  unit: string;
  max?: bigint;
  disabled?: boolean;
}) {
  return (
    <div className="relative">
      <input
        className="field pr-32 font-mono"
        inputMode="decimal"
        placeholder="0.00"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ''))}
      />
      <div className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-2">
        {max !== undefined && max > 0n && (
          <button
            type="button"
            className="eyebrow rounded-full bg-panel-2 px-2.5 py-1.5 text-[10px] text-muted transition-colors hover:text-accent"
            onClick={() => onChange((Number(max) / Number(UNIT)).toString())}
          >
            Max
          </button>
        )}
        <span className="eyebrow text-[11px] text-muted">{unit}</span>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------------------------------------
// Header and connecting
// ----------------------------------------------------------------------------------------------------

function Header({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  const { address, connector } = useConnection();
  const { mutate: disconnect } = useDisconnect();
  const [copied, setCopied] = useState(false);
  const tabs: { id: Tab; label: string }[] = [
    { id: 'borrow', label: 'Borrow' },
    { id: 'lend', label: 'Lend' },
    { id: 'watch', label: 'Keep watch' },
  ];
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-bg/80 backdrop-blur-xl">
      <div className="wrap flex flex-wrap items-center justify-between gap-x-4 gap-y-3 py-3 md:h-[76px] md:flex-nowrap md:py-0">
        <Logo />
        <nav className="order-last flex w-full items-center justify-between gap-1 rounded-full bg-panel p-1 shadow-[inset_0_0_0_1px_var(--line)] md:order-none md:w-auto md:justify-start">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex-1 whitespace-nowrap rounded-full px-4 py-2 text-[14px] font-medium transition-colors md:flex-none ${tab === t.id ? 'bg-accent text-accent-ink' : 'text-muted hover:text-ink'}`}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <span className="eyebrow hidden items-center gap-2 rounded-full bg-panel px-3 py-2.5 text-[11px] text-muted shadow-[inset_0_0_0_1px_var(--line)] lg:flex">
            <span className="pulse h-1.5 w-1.5 rounded-full bg-accent" />
            BNB testnet
          </span>
          {address && (
            <div className="flex items-center rounded-full bg-panel shadow-[inset_0_0_0_1px_var(--line)]">
              <button
                type="button"
                title="Copy the address"
                className="flex items-center gap-2 py-2.5 pl-3.5 pr-2 font-mono text-[13px]"
                onClick={() => {
                  void navigator.clipboard.writeText(address).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1400);
                  });
                }}
              >
                {connector?.id === 'guest' && (
                  <span className="eyebrow rounded-full bg-accent/10 px-2 py-1 text-[10px] text-accent">Guest</span>
                )}
                {copied ? 'copied' : short(address)}
              </button>
              <button
                type="button"
                title="Disconnect"
                className="grid h-9 w-9 place-items-center rounded-full text-muted transition-colors hover:text-ink"
                onClick={() => disconnect()}
              >
                <Icon name="x" size={14} />
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

function Connect() {
  const connectors = useConnectors();
  const { mutate: connect, isPending, error } = useConnect();
  const guest = connectors.find((c) => c.id === 'guest');
  const browser = connectors.find((c) => c.id !== 'guest');
  return (
    <div className="wrap grid min-h-[calc(100vh-76px)] place-items-center py-16">
      <div className="w-full max-w-[520px] text-center">
        <div className="flex justify-center">
          <Eyebrow>Testnet · nothing of value</Eyebrow>
        </div>
        <h1 className="display mt-6 text-[clamp(40px,7vw,64px)]">Open a sealed loan.</h1>
        <p className="lead mx-auto mt-5 max-w-[420px]">
          Deposit test shares, borrow test dollars, and see what the chain can and cannot read about you.
        </p>
        <div className="mt-9 flex flex-col items-center gap-3">
          {guest && (
            <PillButton onClick={() => connect({ connector: guest })} busy={isPending}>
              Try with a guest wallet
            </PillButton>
          )}
          {browser && (
            <PillButton tone="dark" icon="right" onClick={() => connect({ connector: browser })} disabled={isPending}>
              Use my browser wallet
            </PillButton>
          )}
        </div>
        <p className="mx-auto mt-7 max-w-[420px] text-[13px] leading-relaxed text-muted">
          The guest wallet is a key made in this browser and kept in its storage. It is sent a little test BNB for gas.
          Use it only here.
        </p>
        {error && <p className="mt-4 text-[14px] text-bad">{error.message.split('\n')[0]}</p>}
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------------------------------------
// Borrow
// ----------------------------------------------------------------------------------------------------

function PositionCard({ account, market, own }: { account: AccountState; market: MarketState; own: OwnNumbers }) {
  const h = account.ready ? account.handles : undefined;
  const collateral = own.read(h?.collateral);
  const debt = withInterest(
    own.read(h?.debt),
    market.ready ? market.borrowIndex : undefined,
    account.ready ? account.debtIndex : undefined,
  );
  const sharePrice = market.ready ? market.price : undefined;
  const known = collateral !== undefined && debt !== undefined && sharePrice !== undefined && market.ready;
  const ltv = known ? ltvBps(debt, collateral, sharePrice) : undefined;
  const liq = known ? liquidationPrice(debt, collateral, market.liquidationLtvBps) : undefined;
  const over = known && ltv !== undefined && ltv > market.liquidationLtvBps;

  return (
    <Panel className="relative overflow-clip">
      <div className="absolute -right-28 -top-28 h-72 w-72 rounded-full bg-accent/[0.07] blur-3xl" />
      <div className="relative flex flex-wrap items-center justify-between gap-3">
        <Eyebrow tone="muted">Your position</Eyebrow>
        {own.revealed ? (
          <span className="eyebrow flex items-center gap-2 rounded-full bg-accent/10 px-3 py-2 text-[11px] text-accent">
            <Icon name="unlock" size={13} /> Decrypted for you only
          </span>
        ) : (
          <PillButton icon="eye" onClick={() => void own.reveal()} busy={own.revealing}>
            Reveal my numbers
          </PillButton>
        )}
      </div>

      <div className="relative mt-8 grid gap-8 sm:grid-cols-3">
        <div>
          <p className="text-[14px] text-muted">Collateral</p>
          <p className="mt-3">
            <Sealed
              big
              own={own}
              handle={h?.collateral}
              value={collateral !== undefined ? amount(collateral) : undefined}
            />
          </p>
          <p className="mt-2 text-[13px] text-muted">
            {known ? `TSLAB · worth ${dollars(valueOf(collateral, sharePrice))}` : 'TSLAB shares'}
          </p>
        </div>
        <div>
          <p className="text-[14px] text-muted">Debt</p>
          <p className="mt-3">
            <Sealed big own={own} handle={h?.debt} value={debt !== undefined ? dollars(debt) : undefined} />
          </p>
          <p className="mt-2 text-[13px] text-muted">
            {debt !== undefined && debt > 0n && market.ready
              ? `${exactDollars(debt)} with interest at ${percent(market.borrowRateBps, 2)} a year`
              : `confidential dollars${market.ready ? ` · ${percent(market.borrowRateBps, 2)} a year` : ''}`}
          </p>
        </div>
        <div>
          <p className="text-[14px] text-muted">Liquidated below</p>
          <p className="mt-3">
            {known ? (
              <span className="font-display text-[34px] leading-none tracking-[-0.03em]">
                {liq !== undefined ? showPrice(liq) : '—'}
              </span>
            ) : (
              <span className="cipher inline-flex items-center gap-2 whitespace-nowrap text-[15px] leading-[34px]">
                <Icon name="lock" size={15} /> not stored
              </span>
            )}
          </p>
          <p className="mt-2 text-[13px] text-muted">
            {sharePrice !== undefined ? `a share · now ${showPrice(sharePrice)}` : 'a share'}
          </p>
        </div>
      </div>

      <div className="relative mt-9">
        <div className="flex items-center justify-between">
          <span className="eyebrow text-[11px] text-muted">Loan to value</span>
          <span className={`font-mono text-[14px] ${over ? 'text-bad' : ''}`}>
            {ltv !== undefined ? percent(ltv, 1) : '••••'}
          </span>
        </div>
        <div className="relative mt-3 h-2 rounded-full bg-panel-2">
          <div
            className={`h-2 rounded-full transition-all duration-700 ${over ? 'bg-bad' : 'bg-accent'}`}
            style={{ width: `${ltv !== undefined ? Math.min(100, Number(ltv) / 100) : 0}%` }}
          />
          {market.ready && (
            <>
              <span
                className="absolute -top-1 h-4 w-px bg-ink/50"
                style={{ left: `${Number(market.maxLtvBps) / 100}%` }}
              />
              <span
                className="absolute -top-1 h-4 w-px bg-bad"
                style={{ left: `${Number(market.liquidationLtvBps) / 100}%` }}
              />
            </>
          )}
        </div>
        {market.ready && (
          <p className="mt-3 text-[12px] text-muted">
            US market {market.marketOpen ? 'open' : 'closed'}: borrow up to {percent(market.maxLtvBps)} · liquidated
            past {percent(market.liquidationLtvBps)} · penalty {percent(market.penaltyBps)}
          </p>
        )}
      </div>

      {account.ready && !account.hasPosition ? (
        <p className="relative mt-6 rounded-2xl bg-panel-2 px-4 py-3 text-[13px] leading-relaxed text-muted">
          No position yet. Get test shares on the right, then deposit some as collateral.
        </p>
      ) : (
        !own.revealed && (
          <p className="relative mt-6 rounded-2xl bg-panel-2 px-4 py-3 text-[13px] leading-relaxed text-muted">
            These are the ciphertext handles the contract stores. Revealing asks your wallet for one signature and
            decrypts the numbers for you alone, through Zama&apos;s key management network.
          </p>
        )
      )}
      {own.error && <p className="relative mt-4 text-[13px] text-bad">{own.error.message.split('\n')[0]}</p>}
    </Panel>
  );
}

type Verb = 'deposit' | 'borrow' | 'repay' | 'withdraw';
const verbs: { id: Verb; label: string; icon: IconName; unit: string; cta: string }[] = [
  { id: 'deposit', label: 'Deposit', icon: 'deposit', unit: 'TSLAB', cta: 'Deposit collateral' },
  { id: 'borrow', label: 'Borrow', icon: 'borrow', unit: 'USD', cta: 'Borrow dollars' },
  { id: 'repay', label: 'Repay', icon: 'repay', unit: 'USD', cta: 'Repay debt' },
  { id: 'withdraw', label: 'Withdraw', icon: 'withdraw', unit: 'TSLAB', cta: 'Withdraw collateral' },
];

function ActionCard({
  account,
  market,
  own,
  actions,
}: {
  account: AccountState;
  market: MarketState;
  own: OwnNumbers;
  actions: Actions;
}) {
  const [verb, setVerb] = useState<Verb>('deposit');
  const [text, setText] = useState('');
  const [note, setNote] = useState<Note>(null);
  const runner = useRunner();
  const watch = useRef<{ verb: Verb; value: bigint; c?: bigint; d?: bigint; hc: Hex; hd: Hex } | null>(null);

  const h = account.ready ? account.handles : undefined;
  const collateral = own.read(h?.collateral);
  // The debt as the contract stores it (as of the borrower's last action), and what is owed right now.
  const storedDebt = own.read(h?.debt);
  const debt = withInterest(
    storedDebt,
    market.ready ? market.borrowIndex : undefined,
    account.ready ? account.debtIndex : undefined,
  );
  const walletShares = own.read(h?.shares);
  const walletDollars = own.read(h?.dollars);
  const value = parseAmount(text);

  // What the market will allow, worked out here from the decrypted numbers so the user is told before
  // sending. The contract enforces the same rule on the encrypted numbers.
  const limits = useMemo(() => {
    if (!market.ready || collateral === undefined || debt === undefined) return undefined;
    const ceiling = (valueOf(collateral, market.price) * market.maxLtvBps) / BPS;
    const room = ceiling > debt ? ceiling - debt : 0n;
    const locked =
      debt === 0n
        ? 0n
        : (debt * 100_000_000n * BPS + (market.price * market.maxLtvBps - 1n)) / (market.price * market.maxLtvBps);
    const free = collateral > locked ? collateral - locked : 0n;
    return { room, free };
  }, [collateral, debt, market]);

  const max =
    verb === 'deposit'
      ? walletShares
      : verb === 'borrow'
        ? limits?.room
        : verb === 'repay'
          ? debt !== undefined && walletDollars !== undefined
            ? // A cent over what is owed now, so interest that arrives before the transaction lands is covered.
              // The market never takes more than the debt.
              debt + 10_000n < walletDollars
              ? debt + 10_000n
              : walletDollars
            : undefined
          : limits?.free;

  const hint =
    verb === 'deposit'
      ? walletShares !== undefined
        ? `${amount(walletShares)} confidential shares in your wallet`
        : 'Reveal your numbers to see what you hold'
      : verb === 'borrow'
        ? limits
          ? `You can borrow up to ${dollars(limits.room)} more`
          : 'Reveal your numbers to see your limit'
        : verb === 'repay'
          ? debt !== undefined
            ? debt === 0n
              ? `You owe nothing, and hold ${dollars(walletDollars)}`
              : `You owe ${exactDollars(debt)} with interest, and hold ${dollars(walletDollars)}`
            : 'Reveal your numbers to see what you owe'
          : limits
            ? `${amount(limits.free)} shares are free to withdraw`
            : 'Reveal your numbers to see what is free';

  const tooMuch = value !== undefined && max !== undefined && value > max;
  const warning = tooMuch
    ? verb === 'repay'
      ? 'More than you owe or hold. The market takes only what it can.'
      : 'Over the limit. The market will move nothing, and will not say why on-chain.'
    : null;

  // After a transaction the position has new ciphertext. Once it decrypts, compare with before: a request
  // the market refused moves nothing. (The stored debt still picks up interest, which is far smaller than
  // any request, so "did the debt move by about what was asked" tells the two apart.)
  useEffect(() => {
    const w = watch.current;
    if (!w || !h || runner.busy) return;
    if (h.collateral === w.hc && h.debt === w.hd) return;
    if (collateral === undefined || storedDebt === undefined) return;
    watch.current = null;
    const debt = storedDebt;
    const moved =
      w.c === undefined || w.d === undefined
        ? undefined
        : w.verb === 'deposit' || w.verb === 'withdraw'
          ? collateral !== w.c
          : w.verb === 'borrow'
            ? debt - w.d >= w.value / 2n
            : debt < w.d;
    if (moved === undefined) {
      setNote({ tone: 'good', text: `Confirmed. Collateral ${amount(collateral)} shares, debt ${dollars(debt)}.` });
    } else if (!moved) {
      setNote({
        tone: 'warn',
        text: `Nothing moved. The market refused this ${w.verb} quietly: the transaction succeeded, your position is unchanged, and nobody watching the chain can tell which happened.`,
      });
    } else {
      setNote({ tone: 'good', text: `Done. Collateral ${amount(collateral)} shares, debt ${dollars(debt)}.` });
    }
  }, [h, collateral, storedDebt, runner.busy]);

  const submit = () => {
    if (value === undefined || value === 0n || !h) return;
    setNote(null);
    watch.current = { verb, value, c: collateral, d: storedDebt, hc: h.collateral, hd: h.debt };
    void runner.run(async (step) => {
      await actions[verb](step, value);
      setText('');
    });
  };

  const current = verbs.find((v) => v.id === verb)!;
  return (
    <Panel>
      <div className="grid grid-cols-4 gap-1 rounded-2xl bg-bg p-1">
        {verbs.map((v) => (
          <button
            key={v.id}
            type="button"
            disabled={runner.busy}
            onClick={() => {
              setVerb(v.id);
              setText('');
              setNote(null);
              runner.clear();
            }}
            className={`flex items-center justify-center gap-2 rounded-xl py-3 text-[14px] font-medium transition-colors ${verb === v.id ? 'bg-panel-2 text-ink' : 'text-muted hover:text-ink'}`}
          >
            <Icon name={v.icon} size={15} className={verb === v.id ? 'text-accent' : ''} />
            <span className="hidden sm:inline">{v.label}</span>
          </button>
        ))}
      </div>

      <div className="mt-6">
        <AmountField value={text} onChange={setText} unit={current.unit} max={max} disabled={runner.busy} />
        <p className={`mt-3 text-[13px] ${warning ? 'text-warn' : 'text-muted'}`}>{warning ?? hint}</p>
      </div>

      <div className="mt-6">
        <PillButton
          full
          icon={current.icon}
          busy={runner.busy}
          disabled={value === undefined || value === 0n || !account.ready}
          onClick={submit}
        >
          {current.cta}
        </PillButton>
      </div>
      <Steps runner={runner} />
      <Banner note={note} />
    </Panel>
  );
}

function WalletCard({
  account,
  own,
  actions,
  gasNote,
}: {
  account: AccountState;
  own: OwnNumbers;
  actions: Actions;
  gasNote: string | null;
}) {
  const runner = useRunner();
  const h = account.ready ? account.handles : undefined;
  const shares = own.read(h?.shares);
  const cash = own.read(h?.dollars);
  return (
    <Panel>
      <Eyebrow tone="muted">Your wallet</Eyebrow>
      <dl className="mt-6 divide-y divide-line">
        <div className="flex items-center justify-between py-3.5">
          <dt className="text-[14px] text-muted">Confidential shares</dt>
          <dd>
            <Sealed own={own} handle={h?.shares} value={shares !== undefined ? `${amount(shares)} TSLAB` : undefined} />
          </dd>
        </div>
        <div className="flex items-center justify-between py-3.5">
          <dt className="text-[14px] text-muted">Confidential dollars</dt>
          <dd>
            <Sealed own={own} handle={h?.dollars} value={cash !== undefined ? dollars(cash) : undefined} />
          </dd>
        </div>
        <div className="flex items-center justify-between py-3.5">
          <dt className="text-[14px] text-muted">Gas</dt>
          <dd className="font-mono text-[15px]">
            {account.ready && account.coin !== undefined ? `${Number(formatEther(account.coin)).toFixed(4)} tBNB` : '—'}
          </dd>
        </div>
      </dl>
      {gasNote && <p className="mt-2 text-[13px] text-warn">{gasNote}</p>}
      <div className="mt-5">
        <PillButton
          tone="dark"
          icon="plus"
          full
          busy={runner.busy}
          disabled={!account.ready}
          onClick={() => void runner.run((step) => actions.getShares(step, 100n))}
        >
          Get 100 test shares
        </PillButton>
      </div>
      <div className="mt-2">
        <PillButton
          tone="dark"
          icon="plus"
          full
          disabled={runner.busy || !account.ready}
          onClick={() => void runner.run((step) => actions.getDollars(step, 1000n * UNIT))}
        >
          Get 1,000 test dollars
        </PillButton>
      </div>
      <p className="mt-3 text-[12px] leading-relaxed text-muted">
        Takes test shares from Venus’s faucet, or mints test dollars, and wraps them into confidential ones. That part
        is public; from the wrap on, amounts are not. The dollars are for repaying a loan with its interest.
      </p>
      <Steps runner={runner} />
    </Panel>
  );
}

function PublicCard({ account, address }: { account: AccountState; address: Address }) {
  const [state, setState] = useState<'idle' | 'trying' | 'refused' | 'error'>('idle');
  const [detail, setDetail] = useState('');
  const h = account.ready ? account.handles : undefined;

  const attempt = async () => {
    if (!h) return;
    setState('trying');
    const result = await tryAsStranger(h.debt);
    setDetail(result.detail);
    setState(result.refused ? 'refused' : 'error');
  };

  return (
    <Panel>
      <Eyebrow tone="muted">What everyone else sees</Eyebrow>
      <dl className="mt-6 space-y-4">
        {[
          { label: 'Collateral', handle: h?.collateral },
          { label: 'Debt', handle: h?.debt },
        ].map((row) => (
          <div key={row.label}>
            <dt className="text-[13px] text-muted">{row.label}</dt>
            <dd className="cipher mt-1.5 rounded-xl bg-bg px-3 py-2.5 text-[12px] leading-relaxed">
              {row.handle ?? '—'}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-[13px] leading-relaxed text-muted">
        That is all the contract holds about this address. Its events name who acted, with no amounts.
      </p>
      <div className="mt-5">
        <PillButton
          tone="dark"
          icon="ghost"
          full
          busy={state === 'trying'}
          disabled={!account.ready || !account.hasPosition}
          onClick={() => void attempt()}
        >
          Try to read the debt as a stranger
        </PillButton>
      </div>
      {state === 'refused' && (
        <Banner
          note={{
            tone: 'good',
            text: `Refused. A wallet made a moment ago signed its own permit and asked Zama's network for this debt. The answer: ${detail}`,
          }}
        />
      )}
      {state === 'error' && <Banner note={{ tone: 'bad', text: detail }} />}
      <a
        href={addressUrl(address)}
        target="_blank"
        rel="noreferrer"
        className="eyebrow mt-5 flex items-center gap-2 text-[11px] text-muted transition-colors hover:text-accent"
      >
        This address on BscScan <Icon name="external" size={13} />
      </a>
    </Panel>
  );
}

// ----------------------------------------------------------------------------------------------------
// Lend
// ----------------------------------------------------------------------------------------------------

function LendTab({
  account,
  market,
  own,
  actions,
}: {
  account: AccountState;
  market: MarketState;
  own: OwnNumbers;
  actions: Actions;
}) {
  const [mode, setMode] = useState<'supply' | 'withdraw'>('supply');
  const [text, setText] = useState('');
  const [note, setNote] = useState<Note>(null);
  const runner = useRunner();
  const reader = useRunner();
  const h = account.ready ? account.handles : undefined;
  // What the lender put in as the contract stores it, and what it is worth now with interest.
  const supplied = withInterest(
    own.read(h?.supplied),
    market.ready ? market.supplyIndex : undefined,
    account.ready ? account.supplyIndex : undefined,
  );
  const value = parseAmount(text);

  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  const wait = market.ready ? Math.max(0, Number(market.bandAskedAt) + Number(market.readingGap) - now) : 0;
  const pending = market.ready ? market.pendingBand : undefined;
  const everRead = market.ready && market.bandSettledAt > 0n;

  const readPool = () => {
    setNote(null);
    void reader.run(async (step) => {
      const band = await actions.readPool(step, pending);
      setNote({
        tone: 'good',
        text: `${tenthsLentOut(band)}. That one number is now public; nothing else about the pool is.`,
      });
    });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Eyebrow tone="muted">Your share of the pool</Eyebrow>
          {!own.revealed && (
            <PillButton icon="eye" onClick={() => void own.reveal()} busy={own.revealing}>
              Reveal my numbers
            </PillButton>
          )}
        </div>
        <p className="mt-8">
          <Sealed big own={own} handle={h?.supplied} value={supplied !== undefined ? dollars(supplied) : undefined} />
        </p>
        <p className="mt-2 text-[13px] text-muted">
          {supplied !== undefined && supplied > 0n
            ? `${exactDollars(supplied)} with the interest earned so far`
            : 'confidential dollars supplied'}
        </p>

        <dl className="mt-8 grid gap-3 sm:grid-cols-3">
          {[
            { k: 'Borrowers pay', v: market.ready ? `${percent(market.borrowRateBps, 2)} a year` : '—' },
            { k: 'Lenders earn', v: market.ready ? `${percent(market.supplyRateBps, 2)} a year` : '—' },
            {
              k: 'Pool lent out',
              v: !market.ready ? '—' : everRead ? tenths(market.utilisationBand) : 'not read yet',
            },
          ].map((x) => (
            <div key={x.k} className="rounded-2xl bg-bg px-4 py-4">
              <dt className="eyebrow text-[10px] text-muted">{x.k}</dt>
              <dd className="mt-2 font-display text-[22px] tracking-[-0.02em]">{x.v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-5 max-w-[620px] text-[13px] leading-relaxed text-muted">
          Lenders are paid on the share of the pool that is lent out, and that share is encrypted. So the market reads
          one number about itself under encryption: tenths lent out, rounded down. Only that number is decrypted in
          public, at most once {market.ready ? everyMinutes(market.readingGap) : 'every few minutes'} on this testnet.
          Rounding down keeps what lenders are promised at or under what borrowers pay; a tenth of the interest stays in
          the pool as a buffer. The same number sets what borrowers pay: the more of the pool is lent out, the higher
          the rate.
        </p>
        <div className="mt-5 max-w-[340px]">
          <PillButton
            tone="dark"
            icon="pulse"
            full
            busy={reader.busy}
            disabled={!market.ready || (!pending && wait > 0)}
            onClick={readPool}
          >
            {pending ? 'Settle the open reading' : wait > 0 ? `Read the pool again in ${wait}s` : 'Read the pool'}
          </PillButton>
        </div>
        <Steps runner={reader} />
        <Banner note={note} />
      </Panel>
      <Panel>
        <div className="grid grid-cols-2 gap-1 rounded-2xl bg-bg p-1">
          {(['supply', 'withdraw'] as const).map((m) => (
            <button
              key={m}
              type="button"
              disabled={runner.busy}
              onClick={() => {
                setMode(m);
                setText('');
                runner.clear();
              }}
              className={`rounded-xl py-3 text-[14px] font-medium capitalize transition-colors ${mode === m ? 'bg-panel-2 text-ink' : 'text-muted hover:text-ink'}`}
            >
              {m}
            </button>
          ))}
        </div>
        <div className="mt-6">
          <AmountField
            value={text}
            onChange={setText}
            unit="USD"
            max={mode === 'withdraw' ? supplied : undefined}
            disabled={runner.busy}
          />
          <p className="mt-3 text-[13px] leading-relaxed text-muted">
            {mode === 'supply'
              ? 'Test dollars are minted for you, wrapped into Zama’s confidential cUSDC, then supplied. Five signatures.'
              : 'If the pool is lent out and cannot cover it, nothing moves.'}
          </p>
        </div>
        <div className="mt-6">
          <PillButton
            full
            icon="pool"
            busy={runner.busy}
            disabled={value === undefined || value === 0n || !account.ready}
            onClick={() =>
              void runner.run(async (step) => {
                await (mode === 'supply' ? actions.supply(step, value!) : actions.withdrawSupply(step, value!));
                setText('');
              })
            }
          >
            {mode === 'supply' ? 'Supply to the pool' : 'Withdraw from the pool'}
          </PillButton>
        </div>
        <Steps runner={runner} />
      </Panel>
    </div>
  );
}

// ----------------------------------------------------------------------------------------------------
// Keep watch
// ----------------------------------------------------------------------------------------------------

/** Buy what liquidations took, at a discount, with dollars that go to the pool. */
function SaleCard({
  market,
  account,
  own,
  actions,
}: {
  market: MarketState;
  account: AccountState;
  own: OwnNumbers;
  actions: Actions;
}) {
  const [text, setText] = useState('');
  const [note, setNote] = useState<Note>(null);
  const runner = useRunner();
  const watch = useRef<{ s?: bigint; d?: bigint; hs: Hex; hd: Hex } | null>(null);
  const h = account.ready ? account.handles : undefined;
  const shares = own.read(h?.shares);
  const cash = own.read(h?.dollars);
  const value = parseAmount(text);
  const each = market.ready ? market.salePrice : undefined;
  const cost = value !== undefined && each !== undefined ? (value * each + 99_999_999n) / 100_000_000n : undefined;

  // How many shares are for sale is encrypted, so the only way to know what a purchase did is to compare
  // the buyer's own balances before and after.
  useEffect(() => {
    const w = watch.current;
    if (!w || !h || runner.busy) return;
    if (h.shares === w.hs || h.dollars === w.hd) return;
    if (shares === undefined || cash === undefined) return;
    watch.current = null;
    if (w.s === undefined || w.d === undefined) {
      setNote({ tone: 'good', text: `Confirmed. You now hold ${amount(shares)} shares and ${dollars(cash)}.` });
    } else if (shares > w.s) {
      setNote({
        tone: 'good',
        text: `You bought ${amount(shares - w.s)} shares for ${dollars(w.d - cash)}. The dollars went to the pool.`,
      });
    } else {
      setNote({
        tone: 'warn',
        text: 'Nothing moved. Either nothing is for sale right now, or your dollars do not cover the price. On-chain the transaction looks the same either way.',
      });
    }
  }, [h, shares, cash, runner.busy]);

  const buy = () => {
    if (value === undefined || value === 0n || !h) return;
    setNote(null);
    watch.current = { s: shares, d: cash, hs: h.shares, hd: h.dollars };
    void runner.run(async (step) => {
      await actions.buySeized(step, value);
      setText('');
    });
  };

  return (
    <Panel className="lg:col-span-2">
      <div className="grid gap-8 lg:grid-cols-2">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Eyebrow tone="muted">Buy seized shares</Eyebrow>
            {!own.revealed && (
              <PillButton icon="eye" onClick={() => void own.reveal()} busy={own.revealing}>
                Reveal my numbers
              </PillButton>
            )}
          </div>
          <p className="mt-6 text-[14px] leading-relaxed text-muted">
            A liquidation leaves the market holding shares where the pool held a loan. Anyone can buy them with
            confidential dollars at {market.ready ? percent(market.saleDiscountBps) : '3%'} under the price, and the
            dollars go to the pool for lenders. How many are for sale is encrypted: ask for an amount and you get that,
            or all there is, and pay for what you get.
          </p>
          <dl className="mt-6 grid grid-cols-3 gap-3 text-[13px]">
            {[
              { k: 'Sale price', v: each !== undefined ? showPrice(each) : '—' },
              { k: 'Under the price', v: market.ready ? percent(market.saleDiscountBps) : '—' },
              { k: 'You hold', v: cash !== undefined ? dollars(cash) : 'sealed' },
            ].map((x) => (
              <div key={x.k} className="rounded-2xl bg-bg px-3 py-3">
                <dt className="eyebrow text-[10px] text-muted">{x.k}</dt>
                <dd className="mt-1.5 font-mono">{x.v}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div>
          <AmountField value={text} onChange={setText} unit="TSLAB" disabled={runner.busy} />
          <p className="mt-3 text-[13px] leading-relaxed text-muted">
            {cost !== undefined && value !== undefined && value > 0n
              ? `${amount(value)} shares would cost ${dollars(cost)}${cash !== undefined && cost > cash ? ', more than you hold: if that many are for sale, nothing will move' : ''}.`
              : 'Shares you want, at most. You pay only for what you get.'}
          </p>
          <div className="mt-5">
            <PillButton
              full
              icon="bond"
              busy={runner.busy}
              disabled={value === undefined || value === 0n || !account.ready || !market.ready}
              onClick={buy}
            >
              Buy seized shares
            </PillButton>
          </div>
          <div className="mt-2">
            <PillButton
              tone="dark"
              icon="plus"
              full
              disabled={runner.busy || !account.ready}
              onClick={() => void runner.run((step) => actions.getDollars(step, 1000n * UNIT))}
            >
              Get 1,000 test dollars
            </PillButton>
          </div>
          <Steps runner={runner} />
          <Banner note={note} />
        </div>
      </div>
    </Panel>
  );
}

function WatchTab({
  market,
  account,
  own,
  actions,
  me,
}: {
  market: MarketState;
  account: AccountState;
  own: OwnNumbers;
  actions: Actions;
  me: Address;
}) {
  const [target, setTarget] = useState<string>(me);
  const [note, setNote] = useState<Note>(null);
  const priceRunner = useRunner();
  const checkRunner = useRunner();
  const valid = isAddress(target);
  const borrower = useAccountState(valid ? (target as Address) : undefined);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);

  const falling = market.ready && market.fallBps > 0n;
  const left = market.ready ? Math.max(0, Number(market.fallUntil) - now) : 0;
  const open = borrower.ready ? borrower.openCheck : undefined;
  const openIsFresh = open && market.ready ? now < Number(open.openedAt) + Number(market.checkWindow) : false;

  const check = () => {
    if (!valid) return;
    setNote(null);
    void checkRunner.run(async (step) => {
      const crossed = await actions.checkHealth(step, target as Address, openIsFresh ? open : undefined);
      setNote(
        crossed
          ? {
              tone: 'good',
              text: 'Over the limit. The loan was liquidated: shares covering the debt plus the penalty were taken and are now for sale below, the rest stays with the borrower, and your bond came back with the reward.',
            }
          : {
              tone: 'warn',
              text: 'Not over the limit. That one bit is all you learn, and the bond stays with the market.',
            },
      );
    });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel>
        <div className="flex items-center justify-between">
          <Eyebrow tone="muted">Share price</Eyebrow>
          <span className="eyebrow rounded-full bg-accent/10 px-3 py-2 text-[11px] text-accent">
            From Venus’s testnet oracle
          </span>
        </div>
        <p className="mt-8 font-display text-[56px] font-semibold leading-none tracking-[-0.04em]">
          {market.ready ? showPrice(market.price) : '—'}
        </p>
        <p className="mt-3 text-[14px] text-muted">
          {falling && market.ready
            ? `Down ${percent(market.fallBps)} from ${showPrice(market.basePrice)} · back in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
            : 'TSLAB test share · the price Venus Protocol reports for it'}
        </p>
        <p className="mt-7 text-[13px] leading-relaxed text-muted">
          Nobody at Privity sets this price: the market reads it from Venus Protocol’s oracle, as Venus does for its own
          stock loans. On testnet Venus fixes it by governance and it never moves, so anyone can run a drill: a fall for
          15 minutes to try a liquidation. On mainnet Venus’s oracle follows a live stock price feed.
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          {[2000, 4000, 5500].map((bps) => (
            <button
              key={bps}
              type="button"
              disabled={priceRunner.busy}
              onClick={() => void priceRunner.run((step) => actions.simulateFall(step, bps))}
              className="flex items-center gap-2 rounded-full bg-panel-2 px-4 py-3 text-[14px] font-medium transition-colors hover:bg-accent hover:text-accent-ink disabled:opacity-40"
            >
              <Icon name="down" size={15} /> Fall {bps / 100}%
            </button>
          ))}
          {falling && (
            <button
              type="button"
              disabled={priceRunner.busy}
              onClick={() => void priceRunner.run((step) => actions.endFall(step))}
              className="rounded-full px-4 py-3 text-[14px] font-medium text-muted shadow-[inset_0_0_0_1px_var(--line)] transition-colors hover:text-ink disabled:opacity-40"
            >
              End the fall
            </button>
          )}
        </div>
        <Steps runner={priceRunner} />
        {market.ready && (
          <div className="mt-7 rounded-2xl bg-panel-2 px-4 py-4">
            <p className="flex items-center gap-2 text-[14px] font-medium">
              <span className={`h-2 w-2 rounded-full ${market.marketOpen ? 'bg-accent' : 'bg-warn'}`} />
              US stock market: {market.marketOpen ? 'open' : 'closed'}
            </p>
            <p className="mt-2 text-[13px] leading-relaxed text-muted">
              The token trades all week, the exchange does not. While it is closed the price is thin, so less can be
              borrowed ({percent(market.closedLimits.maxLtvBps)} instead of {percent(market.openLimits.maxLtvBps)}) and
              a loan must be further over before it is liquidated ({percent(market.closedLimits.liquidationLtvBps)}{' '}
              instead of {percent(market.openLimits.liquidationLtvBps)}). The contract reads the clock: 9:30 to 16:00
              New York time, Monday to Friday.
            </p>
          </div>
        )}
      </Panel>

      <Panel>
        <Eyebrow tone="muted">Ask about a loan</Eyebrow>
        <p className="mt-6 text-[14px] leading-relaxed text-muted">
          Stake the bond and ask one question: is this loan past{' '}
          {market.ready ? percent(market.liquidationLtvBps) : '70%'} at the current price? The answer is decrypted in
          public as a single bit.
        </p>
        <label className="eyebrow mt-6 block text-[11px] text-muted" htmlFor="borrower">
          Borrower address
        </label>
        <input
          id="borrower"
          className="field mt-2 font-mono text-[14px]"
          value={target}
          spellCheck={false}
          onChange={(e) => setTarget(e.target.value.trim())}
        />
        <p className="mt-3 text-[13px] text-muted">
          {!valid
            ? 'Enter a full address.'
            : !borrower.ready
              ? 'Looking it up…'
              : !borrower.hasPosition
                ? 'This address has no loan in the market.'
                : openIsFresh
                  ? 'A check on this loan is open. Settle it with the signed answer.'
                  : target.toLowerCase() === me.toLowerCase()
                    ? 'This is your own loan. Checking it works the same way.'
                    : 'This address has a position. Its size is not visible to you.'}
        </p>
        <dl className="mt-5 grid grid-cols-3 gap-3 text-[13px]">
          {[
            { k: 'Bond', v: market.ready ? `${formatEther(market.checkBond)} tBNB` : '—' },
            { k: 'Reward', v: market.ready ? `${formatEther(market.keeperReward)} tBNB` : '—' },
            { k: 'Reward pot', v: market.ready ? `${Number(formatEther(market.keeperPot)).toFixed(4)} tBNB` : '—' },
          ].map((x) => (
            <div key={x.k} className="rounded-2xl bg-bg px-3 py-3">
              <dt className="eyebrow text-[10px] text-muted">{x.k}</dt>
              <dd className="mt-1.5 font-mono">{x.v}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-6">
          <PillButton
            full
            icon="pulse"
            busy={checkRunner.busy}
            disabled={!valid || !borrower.ready || !borrower.hasPosition || !market.ready}
            onClick={check}
          >
            {openIsFresh ? 'Settle the open check' : 'Stake the bond and ask'}
          </PillButton>
        </div>
        <Steps runner={checkRunner} />
        <Banner note={note} />
      </Panel>

      <SaleCard market={market} account={account} own={own} actions={actions} />
    </div>
  );
}

// ----------------------------------------------------------------------------------------------------
// Screen
// ----------------------------------------------------------------------------------------------------

function ActivityList({ items }: { items: ActivityItem[] }) {
  if (items.length === 0) return null;
  return (
    <Panel className="mt-4">
      <Eyebrow tone="muted">This session</Eyebrow>
      <ul className="mt-5 divide-y divide-line">
        {items.slice(0, 8).map((item) => (
          <li key={item.hash} className="flex items-center justify-between gap-4 py-3 text-[14px]">
            <span>{item.label}</span>
            <a
              href={txUrl(item.hash)}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-2 font-mono text-[12px] text-muted transition-colors hover:text-accent"
            >
              {short(item.hash, 10, 6)} <Icon name="external" size={13} />
            </a>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Workspace({ tab, address, items }: { tab: Tab; address: Address; items: ActivityItem[] }) {
  const { connector, chainId } = useConnection();
  const { mutate: switchChain, isPending: switching } = useSwitchChain();
  const market = useMarketState();
  const account = useAccountState(address);
  const own = useOwnNumbers(account);
  const actions = useActions(account, market);
  const [gasNote, setGasNote] = useState<string | null>(null);
  const asked = useRef(false);

  // A guest wallet starts empty: ask the app's own endpoint for gas, once.
  const coin = account.ready ? account.coin : undefined;
  useEffect(() => {
    if (connector?.id !== 'guest' || coin === undefined || coin >= LOW_GAS || asked.current) return;
    asked.current = true;
    setGasNote('Sending a little test BNB to your guest wallet…');
    void requestDrip(address).then((r) => {
      setGasNote(r.ok ? null : (r.message ?? 'Could not send gas.'));
      void account.refetch();
    });
  }, [account, address, coin, connector]);

  if (chainId !== chain.id) {
    return (
      <div className="wrap grid min-h-[60vh] place-items-center text-center">
        <div>
          <h1 className="h2">Your wallet is on another network.</h1>
          <p className="lead mt-4">Privity runs on BNB Smart Chain testnet.</p>
          <div className="mt-8 flex justify-center">
            <PillButton busy={switching} onClick={() => switchChain({ chainId: chain.id })}>
              Switch to BNB testnet
            </PillButton>
          </div>
        </div>
      </div>
    );
  }

  const lowGas = connector?.id !== 'guest' && coin !== undefined && coin < LOW_GAS;

  return (
    <main className="wrap py-10">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>
            {tab === 'borrow' ? 'Borrow against stock' : tab === 'lend' ? 'Lend to the pool' : 'Keep the market honest'}
          </Eyebrow>
          <h1 className="h2 mt-4">
            {tab === 'borrow'
              ? 'Your loan, sealed.'
              : tab === 'lend'
                ? 'Supply dollars, privately.'
                : 'One question. One bit.'}
          </h1>
        </div>
        <p className="font-mono text-[13px] text-muted">
          TSLAB {market.ready ? showPrice(market.price) : '—'}
          {market.ready && market.fallBps > 0n
            ? ` · simulated fall of ${percent(market.fallBps)}`
            : ' · Venus testnet price'}
          {market.ready ? ` · US market ${market.marketOpen ? 'open' : 'closed'}` : ''}
        </p>
      </div>

      {lowGas && (
        <p className="mb-4 rounded-2xl bg-warn/10 px-4 py-3 text-[14px] text-warn">
          This wallet has almost no test BNB. Get some from the BNB Chain testnet faucet, or use the guest wallet.
        </p>
      )}

      {tab === 'borrow' && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
          <div className="space-y-4">
            <PositionCard account={account} market={market} own={own} />
            <ActionCard account={account} market={market} own={own} actions={actions} />
          </div>
          <div className="space-y-4">
            <WalletCard account={account} own={own} actions={actions} gasNote={gasNote} />
            <PublicCard account={account} address={address} />
          </div>
        </div>
      )}
      {tab === 'lend' && <LendTab account={account} market={market} own={own} actions={actions} />}
      {tab === 'watch' && <WatchTab market={market} account={account} own={own} actions={actions} me={address} />}

      <ActivityList items={items} />

      <p className="mt-10 text-center text-[12px] text-muted">
        Market{' '}
        <a className="font-mono hover:text-accent" href={addressUrl(MARKET)} target="_blank" rel="noreferrer">
          {short(MARKET, 8, 6)}
        </a>{' '}
        on BNB Smart Chain testnet · test tokens only
      </p>
    </main>
  );
}

function Screen() {
  const { address, isConnected } = useConnection();
  const [tab, setTab] = useState<Tab>('borrow');
  const [items, setItems] = useState<ActivityItem[]>([]);
  const add = useCallback((item: ActivityItem) => setItems((list) => [item, ...list]), []);
  const store = useMemo(() => ({ items, add }), [items, add]);

  return (
    <ActivityContext.Provider value={store}>
      <Header tab={tab} setTab={setTab} />
      {isConnected && address ? <Workspace tab={tab} address={address} items={items} /> : <Connect />}
    </ActivityContext.Provider>
  );
}

export default function App() {
  return (
    <Providers>
      <Screen />
    </Providers>
  );
}
