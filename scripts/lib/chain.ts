// Shared plumbing for the scripts that talk to BNB Smart Chain testnet and Zama's relayer.
// The Hardhat plugin's encrypt/decrypt helpers only work on local networks, so these use @fhevm/sdk.

import { readFileSync } from 'node:fs';

import { bscTestnet as fhevmBscTestnet, sepolia as fhevmSepolia } from '@fhevm/sdk/chains';
import { createFhevmClient, hasFhevmRuntimeConfig, setFhevmRuntimeConfig } from '@fhevm/sdk/viem';
import { type Abi, type Hex, type PrivateKeyAccount, createPublicClient, createWalletClient, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet, sepolia } from 'viem/chains';

export const RPC = process.env.BSC_TESTNET_RPC ?? 'https://bsc-testnet-rpc.publicnode.com';
const SEPOLIA_RPC = process.env.SEPOLIA_RPC ?? 'https://ethereum-sepolia-rpc.publicnode.com';

/** Zama's confidential test dollar on BNB testnet, and the ordinary test token it wraps (anyone can mint). */
export const ZAMA_CUSDC = '0xbD875FBC6048461f703691793049Da082CeF9e78' as Hex;
export const ZAMA_USDC = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC' as Hex;

export const RELAYER_URL = fhevmBscTestnet.fhevm.relayerUrl;

const transport = http(RPC, { retryCount: 6, retryDelay: 2000, timeout: 60_000 });
export const publicClient = createPublicClient({ chain: bscTestnet, transport });

export function walletFor(account: PrivateKeyAccount) {
  return createWalletClient({ account, chain: bscTestnet, transport });
}

export function deployerAccount(): PrivateKeyAccount {
  const key = process.env.DEPLOYER_KEY;
  if (!key) throw new Error('Set DEPLOYER_KEY to the private key of a wallet that holds a little test BNB');
  return privateKeyToAccount((key.startsWith('0x') ? key : `0x${key}`) as Hex);
}

export function artifact(path: string): { abi: Abi; bytecode: Hex } {
  const name = path.split('/').pop() ?? path;
  return JSON.parse(readFileSync(`artifacts/contracts/${path}.sol/${name}.json`, 'utf8')) as {
    abi: Abi;
    bytecode: Hex;
  };
}

// The contract that vouches for the network's encryption key lives on Sepolia only, so the key is checked there.
if (!hasFhevmRuntimeConfig()) setFhevmRuntimeConfig({});
const sepoliaClient = createPublicClient({
  chain: sepolia,
  transport: http(SEPOLIA_RPC, { retryCount: 6, retryDelay: 2000, timeout: 60_000 }),
});
export const fhevm = createFhevmClient({
  publicClient: publicClient as never,
  chain: fhevmBscTestnet,
  options: { keyVerification: { chain: fhevmSepolia, client: sepoliaClient } },
});
await fhevm.ready;

export interface Step {
  step: string;
  by?: string;
  tx?: Hex;
  gasUsed?: string;
  seconds?: number;
  result?: unknown;
}
export const steps: Step[] = [];

export async function retry<T>(what: string, run: () => Promise<T>, tries = 20, waitMs = 6000): Promise<T> {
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

/** Sends one transaction, waits for it and records it. `quiet` keeps set-up calls out of the record. */
export async function send(
  step: string,
  by: PrivateKeyAccount,
  call: { address: Hex; abi: Abi; functionName: string; args?: readonly unknown[]; value?: bigint },
  quiet = false,
) {
  const t0 = Date.now();
  const hash = await walletFor(by).writeContract(call as never);
  const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
  if (receipt.status !== 'success') throw new Error(`${step} reverted: ${hash}`);
  const seconds = (Date.now() - t0) / 1000;
  if (!quiet) steps.push({ step, by: by.address, tx: hash, gasUsed: receipt.gasUsed.toString(), seconds });
  console.log(`${step}: ${hash} gas ${receipt.gasUsed.toString()} in ${seconds.toFixed(1)}s`);
  return receipt;
}

export async function deploy(step: string, by: PrivateKeyAccount, path: string, args: readonly unknown[]) {
  const { abi, bytecode } = artifact(path);
  const t0 = Date.now();
  const hash = await walletFor(by).deployContract({ abi, bytecode, args });
  const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
  if (receipt.status !== 'success' || !receipt.contractAddress) throw new Error(`${step} failed: ${hash}`);
  const seconds = (Date.now() - t0) / 1000;
  steps.push({ step, by: by.address, tx: hash, gasUsed: receipt.gasUsed.toString(), seconds });
  console.log(`${step}: ${receipt.contractAddress} gas ${receipt.gasUsed.toString()}`);
  return receipt.contractAddress;
}

/** Encrypts one amount so that only `contractAddress` may use it, on behalf of `user`. */
export async function encrypt(value: bigint, contractAddress: Hex, user: PrivateKeyAccount) {
  const res = await retry('encrypt', () =>
    fhevm.encryptValue({ value: { type: 'euint64', value }, contractAddress, userAddress: user.address }),
  );
  return [res.encryptedValue, res.inputProof] as const;
}

/** Asks the relayer to decrypt `handle` for `user`. Throws when `user` is not allowed to read it. */
export async function decryptAs(user: PrivateKeyAccount, handle: Hex, contractAddress: Hex) {
  const transportKeyPair = await fhevm.generateTransportKeyPair();
  const signedPermit = await fhevm.signLegacyDecryptionPermit({
    contractAddresses: [contractAddress],
    startTimestamp: Math.floor(Date.now() / 1000) - 120,
    durationSeconds: 24 * 60 * 60,
    signerAddress: user.address,
    signer: { signTypedData: (data: never) => user.signTypedData(data) },
    transportKeyPair,
  });
  const values = (await fhevm.decryptValues({
    encryptedValues: [handle],
    contractAddress,
    transportKeyPair,
    signedPermit,
  })) as unknown as readonly { value: bigint }[];
  return values[0].value;
}

/** Decrypts a publicly decryptable bit and returns it with the key management service's signatures. */
export async function decryptPublicBit(handle: Hex) {
  const res = (await retry('public decryption', () =>
    fhevm.decryptPublicValuesWithSignatures({ encryptedValues: [handle] }),
  )) as unknown as {
    clearValues: readonly { value: boolean }[];
    checkSignaturesArgs: { decryptionProof: Hex };
  };
  return { value: res.clearValues[0].value, proof: res.checkSignaturesArgs.decryptionProof };
}

/** Decrypts a publicly decryptable small number and returns it with the key management service's signatures. */
export async function decryptPublicNumber(handle: Hex) {
  const res = (await retry('public decryption', () =>
    fhevm.decryptPublicValuesWithSignatures({ encryptedValues: [handle] }),
  )) as unknown as {
    clearValues: readonly { value: number | bigint }[];
    checkSignaturesArgs: { decryptionProof: Hex };
  };
  return { value: Number(res.clearValues[0].value), proof: res.checkSignaturesArgs.decryptionProof };
}

/** Why a refused decryption was refused, in one line. */
export async function refusal(run: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await run();
    return undefined;
  } catch (error) {
    return (error instanceof Error ? error.message : String(error)).split('\n')[0].slice(0, 300);
  }
}
