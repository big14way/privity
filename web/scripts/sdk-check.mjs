// Checks that Zama's app SDK (@zama-fhe/sdk, the one the web app uses) works against the deployed market on
// BNB Smart Chain testnet: encrypt an input the market accepts, decrypt the caller's own number, decrypt a
// public bit with its signatures. Uses the same deployer key as the contract scripts.
//
//   DEPLOYER_KEY=0x... node scripts/sdk-check.mjs

import { readFileSync } from 'node:fs';

import { ZamaSDK } from '@zama-fhe/sdk';
import { bscTestnet as bscTestnetFhe } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import { createPublicClient, createWalletClient, http, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

const RPC = process.env.BSC_TESTNET_RPC ?? 'https://bsc-testnet-rpc.publicnode.com';
const d = JSON.parse(readFileSync('../docs/deployment.json', 'utf8'));
const run = JSON.parse(readFileSync('../docs/testnet-loan.json', 'utf8'));

const key = process.env.DEPLOYER_KEY;
if (!key) throw new Error('Set DEPLOYER_KEY');
const account = privateKeyToAccount(key.startsWith('0x') ? key : `0x${key}`);
const transport = http(RPC, { retryCount: 6, retryDelay: 2000, timeout: 60_000 });
const publicClient = createPublicClient({ chain: bscTestnet, transport });
const walletClient = createWalletClient({ account, chain: bscTestnet, transport });

const chain = { ...bscTestnetFhe, network: RPC };
console.log(
  'preset:',
  JSON.stringify({
    id: chain.id,
    relayerUrl: chain.relayerUrl,
    keyVerification: chain.keyVerification?.chain?.id ?? chain.keyVerification,
  }),
);
const sdk = new ZamaSDK(
  createConfig({ chains: [chain], publicClient, walletClient, relayers: { [chain.id]: node() } }),
);

const market = parseAbi([
  'function supply(bytes32 amount, bytes inputProof)',
  'function suppliedOf(address lender) view returns (bytes32)',
]);

let t = Date.now();
const { encryptedValues, inputProof } = await sdk.encrypt({
  values: [{ value: 0n, type: 'euint64' }],
  contractAddress: d.market,
  userAddress: account.address,
});
console.log(
  `encrypted in ${((Date.now() - t) / 1000).toFixed(1)}s:`,
  encryptedValues[0].slice(0, 18),
  'proof bytes',
  (inputProof.length - 2) / 2,
);

const hash = await walletClient.writeContract({
  address: d.market,
  abi: market,
  functionName: 'supply',
  args: [encryptedValues[0], inputProof],
});
const receipt = await publicClient.waitForTransactionReceipt({ hash });
console.log('market accepted the input:', receipt.status, hash);

const handle = await publicClient.readContract({
  address: d.market,
  abi: market,
  functionName: 'suppliedOf',
  args: [account.address],
});
t = Date.now();
await sdk.permits.grantPermit([d.market]);
let clear;
for (let i = 0; i < 20; i++) {
  try {
    clear = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: d.market }]);
    break;
  } catch (e) {
    console.log(
      '  not yet:',
      String(e.message ?? e)
        .split('\n')[0]
        .slice(0, 120),
    );
    await new Promise((r) => setTimeout(r, 6000));
  }
}
console.log(`own supply decrypted in ${((Date.now() - t) / 1000).toFixed(1)}s:`, clear?.[handle]);

const bit = run.steps.find((s) => s.step.includes('$300: the one public bit'))?.result;
t = Date.now();
const pub = await sdk.decryption.decryptPublicValues([bit.handle]);
console.log(
  `public bit decrypted in ${((Date.now() - t) / 1000).toFixed(1)}s:`,
  pub.clearValues,
  'proof bytes',
  (pub.decryptionProof.length - 2) / 2,
  'abi',
  pub.abiEncodedClearValues,
);
process.exit(0);
