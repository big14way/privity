// The terms the testnet market is deployed with. The deploy script and the verification script both read
// them from here, so the constructor arguments they send cannot drift apart.

import { type Hex, parseEther } from 'viem';

import { holidayDayNumbers } from '../us-holidays.ts';
import { ZAMA_CUSDC } from './chain.ts';

export const PRICE = 100_000_000n;
export const BOND = parseEther('0.0005');
export const REWARD = parseEther('0.0002');

// The stock is the test Tesla token that Venus Protocol runs on BNB testnet for its own stock market (anyone
// can mint it from its faucet), and the price is the one Venus's testnet oracle reports for it. On BNB mainnet
// the token Venus lists is TSLAB at 0x5b1910eAaD6450E50f816082Aa078C41F10C292f and Venus's oracle is at
// 0x6592b5DE802159F3E74B2486b091D11a8256ab8A.
export const VENUS_TSLAB: Hex = '0x10d63B1203E5A0719AbbE927C8BFc87135b2F129';
export const VENUS_ORACLE: Hex = '0x3cD69251D04A28d887Ac14cbe2E14c52F3D57823';

export const stockArgs = (underlying: Hex) => [underlying, 'Confidential TSLAB (testnet)', 'cTSLAB'] as const;
export const CALENDAR_ARGS = [holidayDayNumbers()] as const;
// The last argument turns the testnet price drills on.
export const priceSourceArgs = (calendar: Hex) => [VENUS_ORACLE, VENUS_TSLAB, calendar, true] as const;

// While the US exchanges are open: 60% to borrow, 70% to be liquidated, the limits Venus uses for TSLAB.
// While they are closed: 50% to borrow, 80% to be liquidated. A liquidation takes 10% on top of the debt.
// Checks are settled within 10 minutes. Borrowers pay 2% a year plus 0.75% for every tenth of the pool that is
// lent out, and 6% more for each tenth past eight; a tenth of the interest stays in the pool. On this testnet
// the pool may be read once a minute so a visitor can try it; a real market would allow it far less often.
// Seized shares sell 3% under the price.
export const LIMITS = {
  maxLtvBps: 6000,
  liquidationLtvBps: 7000,
  closedMaxLtvBps: 5000,
  closedLiquidationLtvBps: 8000,
  penaltyBps: 1000,
} as const;
export const TERMS = {
  baseRateBps: 200,
  slopeBps: 75,
  kinkBand: 8,
  jumpBps: 600,
  reserveBps: 1000,
  readingGap: 60,
  readingLife: 30 * 24 * 60 * 60,
  saleDiscountBps: 300,
} as const;

export const marketArgs = (stock: Hex, priceSource: Hex) =>
  [stock, ZAMA_CUSDC, priceSource, LIMITS, 86_400, 600, BOND, REWARD, TERMS] as const;
