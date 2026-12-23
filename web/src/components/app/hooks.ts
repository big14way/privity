'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  useDecryptPublicValues,
  useDecryptValues,
  useEncrypt,
  useGrantPermit,
  useHasPermit,
} from '@zama-fhe/react-sdk';
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { type Address, type Hex, parseEther } from 'viem';
import { useBalance, useConnection, usePublicClient, useReadContracts, useWriteContract } from 'wagmi';

import { deployment, erc20Abi, marketAbi, priceSourceAbi, wrapperAbi } from '@/lib/contracts';
import { isZeroHandle, tenthsLentOut } from '@/lib/format';

export const MARKET = deployment.market as Address;
export const STOCK = deployment.stock as Address;
export const STOCK_UNDERLYING = deployment.stockUnderlying as Address;
export const DOLLAR = deployment.dollar as Address;
export const DOLLAR_UNDERLYING = deployment.dollarUnderlying as Address;
export const PRICE_SOURCE = deployment.priceSource as Address;

const market = { address: MARKET, abi: marketAbi } as const;
const source = { address: PRICE_SOURCE, abi: priceSourceAbi } as const;
const stock = { address: STOCK, abi: wrapperAbi } as const;
const dollar = { address: DOLLAR, abi: wrapperAbi } as const;

const REFRESH = 6_000;

// ----------------------------------------------------------------------------------------------------
// What everyone can read
// ----------------------------------------------------------------------------------------------------

/** The public side of the market: the price and the rules. */
export function useMarketState() {
  const { data, refetch } = useReadContracts({
    allowFailure: false,
    contracts: [
      { ...market, functionName: 'currentPrice' },
      { ...source, functionName: 'venusPrice' },
      { ...source, functionName: 'activeFallBps' },
      { ...source, functionName: 'fallUntil' },
      { ...market, functionName: 'maxLtvBps' },
      { ...market, functionName: 'liquidationLtvBps' },
      { ...market, functionName: 'penaltyBps' },
      { ...market, functionName: 'checkBond' },
      { ...market, functionName: 'keeperReward' },
      { ...market, functionName: 'checkWindow' },
      { ...market, functionName: 'keeperPot' },
      { ...market, functionName: 'borrowRateBps' },
      { ...market, functionName: 'supplyRateBps' },
      { ...market, functionName: 'utilisationBand' },
      { ...market, functionName: 'bandSettledAt' },
      { ...market, functionName: 'bandAskedAt' },
      { ...market, functionName: 'readingGap' },
      { ...market, functionName: 'readingLife' },
      { ...market, functionName: 'indicesNow' },
      { ...market, functionName: 'pendingReading' },
      { ...market, functionName: 'salePrice' },
      { ...market, functionName: 'saleDiscountBps' },
      { ...market, functionName: 'limitsNow' },
      { ...market, functionName: 'closedMaxLtvBps' },
      { ...market, functionName: 'closedLiquidationLtvBps' },
    ],
    query: { refetchInterval: REFRESH },
  });
  if (!data) return { ready: false as const, refetch };
  const [[price, usable], basePrice, fallBps, fallUntil, maxLtv, liqLtv, penalty, bond, reward, window_, pot] = data;
  const [, , , , , , , , , , , borrowRate, supplyRate, band, bandSettledAt, bandAskedAt, readingGap, readingLife] =
    data;
  const [borrowIndex, supplyIndex] = data[18];
  const [pendingBand] = data[19];
  const [salePrice] = data[20];
  const [maxLtvNow, liqLtvNow, marketOpen] = data[22];
  return {
    ready: true as const,
    refetch,
    price,
    priceUsable: usable,
    basePrice,
    fallBps: BigInt(fallBps),
    fallUntil,
    /** The two limits in force right now: they depend on whether the US exchanges are open. */
    maxLtvBps: BigInt(maxLtvNow),
    liquidationLtvBps: BigInt(liqLtvNow),
    marketOpen,
    /** The same limits for each state of the exchanges. */
    openLimits: { maxLtvBps: BigInt(maxLtv), liquidationLtvBps: BigInt(liqLtv) },
    closedLimits: { maxLtvBps: BigInt(data[23]), liquidationLtvBps: BigInt(data[24]) },
    penaltyBps: BigInt(penalty),
    checkBond: bond,
    keeperReward: reward,
    checkWindow: BigInt(window_),
    keeperPot: pot,
    borrowRateBps: BigInt(borrowRate),
    supplyRateBps: supplyRate,
    /** Tenths of the pool lent out at the last public reading, and when that reading was settled. */
    utilisationBand: band,
    bandSettledAt,
    bandAskedAt,
    readingGap: BigInt(readingGap),
    readingLife: BigInt(readingLife),
    /** Both interest indices as of the latest block. */
    borrowIndex,
    supplyIndex,
    pendingBand: isZeroHandle(pendingBand) ? undefined : pendingBand,
    /** What one seized share costs now: the price less the discount. */
    salePrice,
    saleDiscountBps: BigInt(data[21]),
  };
}
export type MarketState = ReturnType<typeof useMarketState>;

/** What the chain holds about one address: encrypted handles, plus the few public facts. */
export function useAccountState(address?: Address) {
  const who = address ?? MARKET;
  const { data, refetch } = useReadContracts({
    allowFailure: false,
    contracts: [
      { ...market, functionName: 'positionOf', args: [who] },
      { ...market, functionName: 'suppliedOf', args: [who] },
      { ...stock, functionName: 'confidentialBalanceOf', args: [who] },
      { ...dollar, functionName: 'confidentialBalanceOf', args: [who] },
      { ...stock, functionName: 'isOperator', args: [who, MARKET] },
      { ...dollar, functionName: 'isOperator', args: [who, MARKET] },
      { address: STOCK_UNDERLYING, abi: erc20Abi, functionName: 'balanceOf', args: [who] },
      { ...market, functionName: 'openCheck', args: [who] },
      { ...market, functionName: 'debtIndexOf', args: [who] },
      { ...market, functionName: 'supplyIndexOf', args: [who] },
    ],
    query: { enabled: !!address, refetchInterval: REFRESH },
  });
  const coin = useBalance({ address, query: { enabled: !!address, refetchInterval: REFRESH } });

  if (!address || !data) return { ready: false as const, refetch };
  const [[collateral, debt], supplied, shares, dollars, stockOperator, dollarOperator, plainShares, check] = data;
  const debtIndex = data[8];
  const supplyIndex = data[9];
  return {
    ready: true as const,
    refetch,
    handles: { collateral, debt, supplied, shares, dollars },
    hasPosition: !isZeroHandle(collateral),
    stockOperator,
    dollarOperator,
    plainShares,
    /** The interest index each stored amount stands at. Stored amount x index now / this = amount now. */
    debtIndex,
    supplyIndex,
    coin: coin.data?.value,
    openCheck: isZeroHandle(check[0])
      ? undefined
      : { handle: check[0], price: check[1], openedAt: check[2], keeper: check[3] },
  };
}
export type AccountState = ReturnType<typeof useAccountState>;

// ----------------------------------------------------------------------------------------------------
// What only the owner of the numbers can read
// ----------------------------------------------------------------------------------------------------

const PERMIT_CONTRACTS = [MARKET, STOCK, DOLLAR];

/**
 * Decrypts the connected wallet's own numbers. Nothing is decrypted until the wallet has signed a permit,
 * once; the permit is kept in the browser for 30 days.
 */
export function useOwnNumbers(account: AccountState) {
  const permit = useHasPermit({ contractAddresses: PERMIT_CONTRACTS });
  const grant = useGrantPermit();

  const inputs = useMemo(() => {
    if (!account.ready) return [];
    const h = account.handles;
    return [
      { encryptedValue: h.collateral, contractAddress: MARKET },
      { encryptedValue: h.debt, contractAddress: MARKET },
      { encryptedValue: h.supplied, contractAddress: MARKET },
      { encryptedValue: h.shares, contractAddress: STOCK },
      { encryptedValue: h.dollars, contractAddress: DOLLAR },
    ].filter((i) => !isZeroHandle(i.encryptedValue));
  }, [account]);

  const revealed = permit.data === true;
  // A handle that was written a moment ago is not decryptable until the coprocessor has computed it, so a
  // failed read is tried again for a while before it counts as an error.
  const decrypted = useDecryptValues(inputs as never, {
    enabled: revealed && inputs.length > 0,
    retry: 10,
    retryDelay: 3_000,
  });

  const read = useCallback(
    (handle?: Hex): bigint | undefined => {
      if (!handle) return undefined;
      if (isZeroHandle(handle)) return 0n;
      if (!revealed) return undefined;
      const value = (decrypted.data as Record<string, unknown> | undefined)?.[handle];
      return typeof value === 'bigint' ? value : undefined;
    },
    [decrypted.data, revealed],
  );

  const reveal = useCallback(async () => {
    await grant.mutateAsync(PERMIT_CONTRACTS);
    await permit.refetch();
  }, [grant, permit]);

  return {
    revealed,
    revealing: grant.isPending,
    loading: revealed && decrypted.isFetching,
    reveal,
    read,
    error: grant.error ?? decrypted.error ?? null,
  };
}
export type OwnNumbers = ReturnType<typeof useOwnNumbers>;

// ----------------------------------------------------------------------------------------------------
// Doing things
// ----------------------------------------------------------------------------------------------------

export interface Step {
  label: string;
  status: 'running' | 'done' | 'failed';
  hash?: Hex;
}
export interface ActivityItem {
  label: string;
  hash: Hex;
  at: number;
}

interface ActivityStore {
  items: ActivityItem[];
  add: (item: ActivityItem) => void;
}
export const ActivityContext = createContext<ActivityStore>({ items: [], add: () => undefined });

function reason(error: unknown): string {
  const e = error as { shortMessage?: string; message?: string; cause?: { shortMessage?: string } };
  const text = e.cause?.shortMessage ?? e.shortMessage ?? e.message ?? String(error);
  if (/rejected|denied/i.test(text)) return 'You declined the request in your wallet.';
  if (/insufficient funds/i.test(text)) return 'This wallet does not have enough test BNB for gas.';
  if (/PriceUnavailable/.test(text)) return 'The market has no usable price right now.';
  if (/CheckStillOpen/.test(text)) return 'A health check on this loan is already open. Settle it or wait 10 minutes.';
  if (/NoPosition/.test(text)) return 'This address has no loan in the market.';
  if (/CheckExpired/.test(text)) return 'That health check expired before it was settled.';
  if (/ERC7984UnauthorizedSpender/.test(text)) return 'The market is not allowed to move your confidential tokens yet.';
  if (/ReadingTooSoon/.test(text)) return 'The pool was read a moment ago. Try again in a minute.';
  return text.split('\n')[0].slice(0, 220);
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs a sequence of steps (encrypt, sign, confirm), showing each one as it happens. */
export function useRunner() {
  const [steps, setSteps] = useState<Step[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const run = useCallback(
    async (work: (step: <T>(label: string, job: () => Promise<T>) => Promise<T>) => Promise<void>) => {
      setBusy(true);
      setError(null);
      setSteps([]);
      const step = async <T>(label: string, job: () => Promise<T>): Promise<T> => {
        setSteps((s) => [...s, { label, status: 'running' }]);
        try {
          const result = await job();
          const hash = typeof result === 'string' && /^0x[0-9a-f]{64}$/i.test(result) ? (result as Hex) : undefined;
          setSteps((s) => s.map((x, i) => (i === s.length - 1 ? { ...x, status: 'done', hash } : x)));
          return result;
        } catch (e) {
          setSteps((s) => s.map((x, i) => (i === s.length - 1 ? { ...x, status: 'failed' } : x)));
          throw e;
        }
      };
      try {
        await work(step);
      } catch (e) {
        setError(reason(e));
      } finally {
        setBusy(false);
        await queryClient.invalidateQueries();
      }
    },
    [queryClient],
  );

  return { steps, busy, error, run, clear: () => setSteps([]) };
}
export type Runner = ReturnType<typeof useRunner>;

/** Every write the app can make, as plain functions that take a runner's `step`. */
export function useActions(account: AccountState, marketState: MarketState) {
  const { address } = useConnection();
  const client = usePublicClient();
  const { writeContractAsync } = useWriteContract();
  const encrypt = useEncrypt();
  const decryptPublic = useDecryptPublicValues();
  const activity = useContext(ActivityContext);

  type StepFn = <T>(label: string, job: () => Promise<T>) => Promise<T>;

  const send = useCallback(
    async (step: StepFn, label: string, request: Record<string, unknown>) =>
      step(label, async () => {
        const hash = await writeContractAsync(request as never);
        const receipt = await client!.waitForTransactionReceipt({ hash, timeout: 120_000 });
        if (receipt.status !== 'success') throw new Error('The transaction was reverted.');
        activity.add({ label, hash, at: Date.now() });
        return hash;
      }),
    [activity, client, writeContractAsync],
  );

  const sealed = useCallback(
    async (step: StepFn, value: bigint) =>
      step('Encrypting the amount in your browser', async () => {
        const result = await encrypt.mutateAsync({
          values: [{ value, type: 'euint64' }],
          contractAddress: MARKET,
          userAddress: address!,
        } as never);
        const r = result as unknown as { encryptedValues: Hex[]; inputProof: Hex };
        return [r.encryptedValues[0], r.inputProof] as const;
      }),
    [address, encrypt],
  );

  const allow = useCallback(
    async (step: StepFn, token: Address, name: string) => {
      const until = Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60;
      await send(step, `Letting the market move your ${name} for 30 days`, {
        address: token,
        abi: wrapperAbi,
        functionName: 'setOperator',
        args: [MARKET, until],
      });
    },
    [send],
  );

  return useMemo(() => {
    const me = address!;
    const marketCall = (functionName: string, args: readonly unknown[], value?: bigint) => ({
      address: MARKET,
      abi: marketAbi,
      functionName,
      args,
      value,
    });

    return {
      /** Take test shares from Venus Protocol's faucet and wrap them into confidential ones. */
      async getShares(step: StepFn, wholeShares: bigint) {
        const plain = wholeShares * 10n ** 18n;
        await send(step, `Taking ${wholeShares} test shares from Venus's faucet`, {
          address: STOCK_UNDERLYING,
          abi: erc20Abi,
          functionName: 'faucet',
          args: [plain],
        });
        await send(step, 'Approving the confidential wrapper', {
          address: STOCK_UNDERLYING,
          abi: erc20Abi,
          functionName: 'approve',
          args: [STOCK, plain],
        });
        await send(step, 'Wrapping them into confidential shares', {
          address: STOCK,
          abi: wrapperAbi,
          functionName: 'wrap',
          args: [me, plain],
        });
      },

      async deposit(step: StepFn, value: bigint) {
        if (account.ready && !account.stockOperator) await allow(step, STOCK, 'confidential shares');
        const args = await sealed(step, value);
        await send(step, 'Depositing collateral', marketCall('deposit', args));
      },

      async borrow(step: StepFn, value: bigint) {
        const args = await sealed(step, value);
        await send(step, 'Borrowing', marketCall('borrow', args));
      },

      async repay(step: StepFn, value: bigint) {
        if (account.ready && !account.dollarOperator) await allow(step, DOLLAR, 'confidential dollars');
        const args = await sealed(step, value);
        await send(step, 'Repaying', marketCall('repay', args));
      },

      async withdraw(step: StepFn, value: bigint) {
        const args = await sealed(step, value);
        await send(step, 'Withdrawing collateral', marketCall('withdraw', args));
      },

      /** Mint test dollars and wrap them into Zama's confidential dollar, for paying interest. */
      async getDollars(step: StepFn, value: bigint) {
        await send(step, 'Minting test dollars', {
          address: DOLLAR_UNDERLYING,
          abi: erc20Abi,
          functionName: 'mint',
          args: [me, value],
        });
        await send(step, 'Approving the confidential wrapper', {
          address: DOLLAR_UNDERLYING,
          abi: erc20Abi,
          functionName: 'approve',
          args: [DOLLAR, value],
        });
        await send(step, 'Wrapping them into confidential dollars', {
          address: DOLLAR,
          abi: wrapperAbi,
          functionName: 'wrap',
          args: [me, value],
        });
      },

      /**
       * Ask how much of the pool is lent out: the market works out one number from 0 to 10 under encryption,
       * it is decrypted in public, and the signed answer sets what lenders earn.
       */
      async readPool(step: StepFn, pending?: Hex): Promise<number> {
        let handle = pending;
        if (!handle) {
          await send(step, 'Asking how much of the pool is lent out', marketCall('readUtilisation', []));
          const reading = await client!.readContract({
            address: MARKET,
            abi: marketAbi,
            functionName: 'pendingReading',
          });
          handle = reading[0];
        }
        const answer = await step('Decrypting the one public number', async () => {
          for (let i = 0; ; i++) {
            try {
              const r = (await decryptPublic.mutateAsync([handle!] as never)) as unknown as {
                clearValues: Record<string, unknown>;
                decryptionProof: Hex;
              };
              return { band: Number(r.clearValues[handle!]), proof: r.decryptionProof };
            } catch (e) {
              if (i >= 12) throw e;
              await wait(4_000);
            }
          }
        });
        await send(
          step,
          `Settling: ${tenthsLentOut(answer.band)}`,
          marketCall('settleUtilisation', [answer.band, answer.proof]),
        );
        return answer.band;
      },

      /** Mint test dollars, wrap them into Zama's confidential dollar and put them in the pool. */
      async supply(step: StepFn, value: bigint) {
        await send(step, 'Minting test dollars', {
          address: DOLLAR_UNDERLYING,
          abi: erc20Abi,
          functionName: 'mint',
          args: [me, value],
        });
        await send(step, 'Approving the confidential wrapper', {
          address: DOLLAR_UNDERLYING,
          abi: erc20Abi,
          functionName: 'approve',
          args: [DOLLAR, value],
        });
        await send(step, 'Wrapping them into confidential dollars', {
          address: DOLLAR,
          abi: wrapperAbi,
          functionName: 'wrap',
          args: [me, value],
        });
        if (account.ready && !account.dollarOperator) await allow(step, DOLLAR, 'confidential dollars');
        const args = await sealed(step, value);
        await send(step, 'Supplying to the pool', marketCall('supply', args));
      },

      async withdrawSupply(step: StepFn, value: bigint) {
        const args = await sealed(step, value);
        await send(step, 'Withdrawing from the pool', marketCall('withdrawSupply', args));
      },

      /** Buy shares that liquidations took. The market sends what is for sale, up to `shares`. */
      async buySeized(step: StepFn, shares: bigint) {
        if (account.ready && !account.dollarOperator) await allow(step, DOLLAR, 'confidential dollars');
        const args = await sealed(step, shares);
        await send(step, 'Buying seized shares', marketCall('buySeized', args));
      },

      /** Stake the bond, read the one public bit, and settle with the signed answer. */
      async checkHealth(step: StepFn, borrower: Address, open?: { handle: Hex }): Promise<boolean> {
        if (!marketState.ready) throw new Error('The market is still loading.');
        let handle = open?.handle;
        if (!handle) {
          await send(
            step,
            'Staking the bond and asking the question',
            marketCall('checkHealth', [borrower], marketState.checkBond),
          );
          const check = await client!.readContract({
            address: MARKET,
            abi: marketAbi,
            functionName: 'openCheck',
            args: [borrower],
          });
          handle = check[0];
        }
        const answer = await step('Decrypting the one public bit', async () => {
          for (let i = 0; ; i++) {
            try {
              const r = (await decryptPublic.mutateAsync([handle!] as never)) as unknown as {
                clearValues: Record<string, unknown>;
                decryptionProof: Hex;
              };
              return { crossed: r.clearValues[handle!] === true, proof: r.decryptionProof };
            } catch (e) {
              if (i >= 12) throw e;
              await wait(4_000);
            }
          }
        });
        await send(
          step,
          answer.crossed ? 'Settling: the loan is over its limit' : 'Settling: the loan is not over its limit',
          marketCall('resolveHealth', [borrower, answer.crossed, answer.proof]),
        );
        return answer.crossed;
      },

      async simulateFall(step: StepFn, fallBps: number) {
        await send(step, `Simulating a ${fallBps / 100}% price fall`, {
          address: PRICE_SOURCE,
          abi: priceSourceAbi,
          functionName: 'simulateFall',
          args: [fallBps],
        });
      },

      async endFall(step: StepFn) {
        await send(step, 'Ending the simulated fall', {
          address: PRICE_SOURCE,
          abi: priceSourceAbi,
          functionName: 'endFall',
          args: [],
        });
      },
    };
  }, [account, address, allow, client, decryptPublic, marketState, sealed, send]);
}
export type Actions = ReturnType<typeof useActions>;

/** Asks the app's own endpoint for gas when a guest wallet has too little. */
export async function requestDrip(address: Address): Promise<{ ok: boolean; message?: string }> {
  try {
    const res = await fetch('/api/drip', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address }),
    });
    const body = (await res.json()) as { error?: string };
    return res.ok ? { ok: true } : { ok: false, message: body.error };
  } catch {
    return { ok: false, message: 'Could not reach the gas endpoint.' };
  }
}

export const LOW_GAS = parseEther('0.0015');
