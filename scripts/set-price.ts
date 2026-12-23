// Sets the testnet stand-in share price. Only the wallet that deployed the price source can.
//
//   DEPLOYER_KEY=0x... node scripts/set-price.ts 450

import { readFileSync } from 'node:fs';

import type { Hex } from 'viem';

import { artifact, deployerAccount, publicClient, walletFor } from './lib/chain.ts';

const dollars = Number(process.argv[2] ?? '450');
if (!Number.isFinite(dollars) || dollars <= 0) throw new Error('Give a price in dollars, for example 450');

const { priceSource } = JSON.parse(readFileSync('docs/deployment.json', 'utf8')) as { priceSource: Hex };
const { abi } = artifact('TestnetPriceSource');
const price = BigInt(Math.round(dollars * 1e8));

const hash = await walletFor(deployerAccount()).writeContract({
  address: priceSource,
  abi,
  functionName: 'setBasePrice',
  args: [price],
});
await publicClient.waitForTransactionReceipt({ hash });
console.log(`share price set to $${String(dollars)} in ${hash}`);
process.exit(0);
