// Runs one loan from start to liquidation on BNB Smart Chain testnet, against the real Zama relayer,
// and writes what happened (transactions, gas, timings) to docs/testnet-loan.json.
//
//   LIEN_DEPLOYER_KEY=0x... node scripts/testnet-loan.ts
//
// The key is read from the environment and never written anywhere.

import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';

import { bscTestnet as fhevmBscTestnet, sepolia as fhevmSepolia } from '@fhevm/sdk/chains';
import { createFhevmClient, hasFhevmRuntimeConfig, setFhevmRuntimeConfig } from '@fhevm/sdk/viem';
import { type Hex, createPublicClient, createWalletClient, http } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { bscTestnet, sepolia } from 'viem/chains';

const RPC = process.env.BSC_TESTNET_RPC ?? 'https://bsc-testnet-rpc.publicnode.com';
const SEPOLIA_RPC = process.env.SEPOLIA_RPC ?? 'https://ethereum-sepolia-rpc.publicnode.com';
const SHARES = 1_000_000n;
const DOLLARS = 1_000_000n;
const PRICE = 100_000_000n;

const key = process.env.LIEN_DEPLOYER_KEY;
if (!key) throw new Error('Set LIEN_DEPLOYER_KEY');
const account = privateKeyToAccount((key.startsWith('0x') ? key : `0x${key}`) as Hex);

const artifact = JSON.parse(readFileSync('artifacts/contracts/LienSpike.sol/LienSpike.json', 'utf8')) as {
  abi: readonly unknown[];
  bytecode: Hex;
};
const abi = artifact.abi as never;

const transport = http(RPC, { retryCount: 6, retryDelay: 2000, timeout: 60_000 });
const publicClient = createPublicClient({ chain: bscTestnet, transport });
const wallet = createWalletClient({ account, chain: bscTestnet, transport });

if (!hasFhevmRuntimeConfig()) setFhevmRuntimeConfig({});
// The contract that vouches for the encryption key lives on Sepolia only, so the key is checked there.
const sepoliaClient = createPublicClient({
  chain: sepolia,
  transport: http(SEPOLIA_RPC, { retryCount: 6, retryDelay: 2000, timeout: 60_000 }),
});
const fhevm = createFhevmClient({
  publicClient: publicClient as never,
  chain: fhevmBscTestnet,
  options: { keyVerification: { chain: fhevmSepolia, client: sepoliaClient } } as never,
});
await fhevm.ready;

type Step = { step: string; tx?: Hex; gasUsed?: string; seconds?: number; result?: unknown };
const steps: Step[] = [];
const started = Date.now();

async function retry<T>(what: string, run: () => Promise<T>, tries = 20, waitMs = 6000): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await run();
    } catch (error) {
      last = error;
      const message = error instanceof Error ? error.message.split('\n')[0] : String(error);
      console.log(`  ${what}: not yet (${message.slice(0, 140)})`);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
  throw last;
}

async function send(step: string, functionName: string, args: readonly unknown[], address: Hex) {
  const t0 = Date.now();
  const hash = await wallet.writeContract({ address, abi, functionName, args } as never);
  const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
  if (receipt.status !== 'success') throw new Error(`${step} reverted: ${hash}`);
  const entry = { step, tx: hash, gasUsed: receipt.gasUsed.toString(), seconds: (Date.now() - t0) / 1000 };
  steps.push(entry);
  console.log(`${step}: ${hash} gas ${entry.gasUsed} in ${entry.seconds.toFixed(1)}s`);
  return receipt;
}

async function encrypt(value: bigint, contractAddress: Hex) {
  const t0 = Date.now();
  const res = await retry('encrypt', () =>
    fhevm.encryptValue({ value: { type: 'euint64', value }, contractAddress, userAddress: account.address }),
  );
  console.log(`  encrypted in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  return [res.encryptedValue, res.inputProof] as const;
}

async function decryptAs(user: typeof account, handle: Hex, contractAddress: Hex) {
  const transportKeyPair = await fhevm.generateTransportKeyPair();
  const signedPermit = await fhevm.signLegacyDecryptionPermit({
    contractAddresses: [contractAddress],
    startTimestamp: Math.floor(Date.now() / 1000) - 120,
    durationSeconds: 24 * 60 * 60,
    signerAddress: user.address,
    signer: { signTypedData: (data: never) => user.signTypedData(data) },
    transportKeyPair,
  } as never);
  const values = await fhevm.decryptValues({
    encryptedValues: [handle],
    contractAddress,
    transportKeyPair,
    signedPermit,
  } as never);
  return (values[0] as { value: bigint }).value;
}

async function readPosition(address: Hex) {
  const [collateral, debt] = (await publicClient.readContract({
    address,
    abi,
    functionName: 'positionOf',
    args: [account.address],
  } as never)) as [Hex, Hex];
  return { collateral, debt };
}

async function healthCheck(step: string, address: Hex, expected: boolean) {
  await send(`${step}: ask`, 'checkHealth', [account.address], address);
  const [handle] = (await publicClient.readContract({
    address,
    abi,
    functionName: 'openCheck',
    args: [account.address],
  } as never)) as [Hex, bigint, Hex];
  const t0 = Date.now();
  const res = await retry('public decryption', () =>
    fhevm.decryptPublicValuesWithSignatures({ encryptedValues: [handle] } as never),
  );
  const crossed = (res as { clearValues: Array<{ value: boolean }> }).clearValues[0].value;
  const seconds = (Date.now() - t0) / 1000;
  steps.push({ step: `${step}: one bit decrypted in public`, seconds, result: { crossed, handle } });
  console.log(`${step}: crossed = ${String(crossed)} (decrypted in ${seconds.toFixed(1)}s)`);
  if (crossed !== expected) throw new Error(`${step}: expected ${String(expected)}`);
  const proof = (res as { checkSignaturesArgs: { decryptionProof: Hex } }).checkSignaturesArgs.decryptionProof;
  await send(`${step}: settle`, 'resolveHealth', [account.address, crossed, proof], address);
}

console.log(`wallet ${account.address}`);
const balanceBefore = await publicClient.getBalance({ address: account.address });

// 50% to borrow, 60% to be liquidated, one share costs $450.
const t0 = Date.now();
const deployHash = await wallet.deployContract({
  abi,
  bytecode: artifact.bytecode,
  args: [5000, 6000, 450n * PRICE],
} as never);
const deployReceipt = await publicClient.waitForTransactionReceipt({ hash: deployHash, timeout: 180_000 });
const lien = deployReceipt.contractAddress as Hex;
steps.push({
  step: 'deploy',
  tx: deployHash,
  gasUsed: deployReceipt.gasUsed.toString(),
  seconds: (Date.now() - t0) / 1000,
  result: { address: lien },
});
console.log(`deployed ${lien} gas ${deployReceipt.gasUsed.toString()}`);

await send('deposit 10 shares (encrypted)', 'deposit', await encrypt(10n * SHARES, lien), lien);
await send('borrow $2,000 (encrypted)', 'borrow', await encrypt(2000n * DOLLARS, lien), lien);

let position = await readPosition(lien);
let t = Date.now();
const debt1 = await retry('borrower decrypts debt', () => decryptAs(account, position.debt, lien));
const collateral1 = await retry('borrower decrypts collateral', () => decryptAs(account, position.collateral, lien));
steps.push({
  step: 'borrower reads their own position',
  seconds: (Date.now() - t) / 1000,
  result: { collateral: collateral1.toString(), debt: debt1.toString() },
});
console.log(`borrower sees collateral ${collateral1} debt ${debt1}`);
if (debt1 !== 2000n * DOLLARS || collateral1 !== 10n * SHARES) throw new Error('unexpected position');

const stranger = privateKeyToAccount(generatePrivateKey());
let strangerRefused = false;
let strangerReason = '';
try {
  await decryptAs(stranger as never, position.debt, lien);
} catch (error) {
  strangerRefused = true;
  strangerReason = (error instanceof Error ? error.message : String(error)).split('\n')[0].slice(0, 300);
}
steps.push({
  step: 'another wallet tries to decrypt the debt',
  result: { refused: strangerRefused, reason: strangerReason },
});
console.log(`stranger refused: ${String(strangerRefused)} (${strangerReason})`);
if (!strangerRefused) throw new Error('a stranger decrypted the debt');

await send('borrow $500 more, past the limit (encrypted)', 'borrow', await encrypt(500n * DOLLARS, lien), lien);
position = await readPosition(lien);
t = Date.now();
const debt2 = await retry('borrower decrypts debt', () => decryptAs(account, position.debt, lien));
steps.push({
  step: 'debt after the refused borrow',
  seconds: (Date.now() - t) / 1000,
  result: { debt: debt2.toString() },
});
console.log(`debt after over-limit borrow ${debt2}`);
if (debt2 !== 2000n * DOLLARS) throw new Error('over-limit borrow changed the debt');

await healthCheck('health check at $450', lien, false);
await send('price falls to $300', 'setPrice', [300n * PRICE], lien);
await healthCheck('health check at $300', lien, true);

position = await readPosition(lien);
const debt3 = await retry('borrower decrypts debt', () => decryptAs(account, position.debt, lien));
const collateral3 = await retry('borrower decrypts collateral', () => decryptAs(account, position.collateral, lien));
steps.push({
  step: 'position after liquidation',
  result: { collateral: collateral3.toString(), debt: debt3.toString() },
});
console.log(`after liquidation collateral ${collateral3} debt ${debt3}`);
if (debt3 !== 0n || collateral3 !== 0n) throw new Error('position not cleared');

const balanceAfter = await publicClient.getBalance({ address: account.address });
const out = {
  network: 'BNB Smart Chain testnet (chain 97)',
  relayer: fhevmBscTestnet.fhevm.relayerUrl,
  ranAt: new Date(started).toISOString(),
  wallet: account.address,
  contract: lien,
  totalSeconds: (Date.now() - started) / 1000,
  tbnbSpent: (Number(balanceBefore - balanceAfter) / 1e18).toFixed(6),
  steps,
};
mkdirSync('docs', { recursive: true });
writeFileSync('docs/testnet-loan.json', `${JSON.stringify(out, null, 2)}\n`);
console.log(`done in ${out.totalSeconds.toFixed(0)}s, spent ${out.tbnbSpent} tBNB; wrote docs/testnet-loan.json`);
process.exit(0);
