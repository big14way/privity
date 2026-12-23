// The terms the testnet market is deployed with. The deploy script and the verification script both read
// them from here, so the constructor arguments they send cannot drift apart.

import { type Hex, parseEther } from 'viem';

import { ZAMA_CUSDC } from './chain.ts';

export const PRICE = 100_000_000n;
export const BOND = parseEther('0.0005');
export const REWARD = parseEther('0.0002');

export const STOCK_UNDERLYING_ARGS = ['Tesla (Mock)', 'TSLAMock', 18] as const;
export const stockArgs = (underlying: Hex) => [underlying, 'Confidential Tesla (Mock)', 'cTSLAMock'] as const;
export const PRICE_SOURCE_ARGS = [450n * PRICE] as const;

// 50% to borrow, 60% to be liquidated, 5% penalty, prices up to a day old, checks settled within 10 minutes.
// Borrowers pay 8% a year and a tenth of it stays in the pool. On this testnet the pool may be read once a
// minute so a visitor can try it; a real market would allow it far less often. Seized shares sell 3% under
// the price.
export const marketArgs = (stock: Hex, priceSource: Hex) =>
  [
    stock,
    ZAMA_CUSDC,
    priceSource,
    5000,
    6000,
    500,
    86_400,
    600,
    BOND,
    REWARD,
    { borrowRateBps: 800, reserveBps: 1000, readingGap: 60, readingLife: 30 * 24 * 60 * 60, saleDiscountBps: 300 },
  ] as const;
