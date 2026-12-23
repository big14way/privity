// Publishes the source of the contracts in docs/deployment.json on BscScan and on Sourcify.
//
//   ETHERSCAN_API_KEY=... npm run verify:testnet
//
// BscScan needs an Etherscan API key; Sourcify needs none. A contract that is already verified is skipped.

import { readFileSync } from 'node:fs';

import { verifyContract } from '@nomicfoundation/hardhat-verify/verify';
import hre from 'hardhat';
import type { Hex } from 'viem';

import { PRICE_SOURCE_ARGS, STOCK_UNDERLYING_ARGS, marketArgs, stockArgs } from './lib/terms.ts';

const d = JSON.parse(readFileSync('docs/deployment.json', 'utf8')) as {
  market: Hex;
  stock: Hex;
  stockUnderlying: Hex;
  priceSource: Hex;
};

const contracts = [
  { contract: 'contracts/mocks/MockERC20.sol:MockERC20', address: d.stockUnderlying, args: STOCK_UNDERLYING_ARGS },
  {
    contract: 'contracts/ConfidentialWrapper.sol:ConfidentialWrapper',
    address: d.stock,
    args: stockArgs(d.stockUnderlying),
  },
  { contract: 'contracts/TestnetPriceSource.sol:TestnetPriceSource', address: d.priceSource, args: PRICE_SOURCE_ARGS },
  {
    contract: 'contracts/PrivityMarket.sol:PrivityMarket',
    address: d.market,
    args: marketArgs(d.stock, d.priceSource),
  },
];

const providers = process.env.ETHERSCAN_API_KEY ? (['etherscan', 'sourcify'] as const) : (['sourcify'] as const);
let failed = 0;
for (const c of contracts) {
  for (const provider of providers) {
    try {
      const ok = await verifyContract(
        { address: c.address, contract: c.contract, constructorArgs: [...c.args], provider },
        hre,
      );
      console.log(`${provider}: ${c.contract} at ${c.address}: ${ok ? 'verified' : 'NOT verified'}`);
      if (!ok) failed++;
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      if (/already.*verified/i.test(text)) {
        console.log(`${provider}: ${c.contract} at ${c.address}: already verified`);
      } else {
        failed++;
        console.log(`${provider}: ${c.contract} at ${c.address}: FAILED: ${text.split('\n')[0]}`);
      }
    }
  }
}
process.exit(failed === 0 ? 0 : 1);
