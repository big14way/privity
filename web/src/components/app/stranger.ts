'use client';

// "Try to read it as a stranger": makes a throwaway wallet, has it sign its own decryption permit, and asks
// Zama's network for someone else's number. It is refused, because the contract never granted that wallet
// access to the ciphertext. This is the same request the app makes for the owner, with a different signer.

import { ZamaSDK } from '@zama-fhe/sdk';
import { bscTestnet as bscTestnetFhe } from '@zama-fhe/sdk/chains';
import { createConfig } from '@zama-fhe/sdk/viem';
import { web } from '@zama-fhe/sdk/web';
import { type Hex, createPublicClient, createWalletClient, http } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

import { RPC_URL, chain } from '@/lib/chain';
import { deployment } from '@/lib/contracts';

export async function tryAsStranger(handle: Hex): Promise<{ refused: boolean; detail: string }> {
  try {
    const account = privateKeyToAccount(generatePrivateKey());
    const transport = http(RPC_URL);
    const fheChain = { ...bscTestnetFhe, network: RPC_URL };
    const sdk = new ZamaSDK(
      createConfig({
        chains: [fheChain],
        publicClient: createPublicClient({ chain, transport }),
        walletClient: createWalletClient({ account, chain, transport }),
        relayers: { [fheChain.id]: web() },
      } as never),
    );
    const market = deployment.market as Hex;
    await sdk.permits.grantPermit([market]);
    const values = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: market }]);
    return { refused: false, detail: `Unexpected: the stranger read ${String(Object.values(values)[0])}.` };
  } catch (error) {
    const text = String((error as Error).message ?? error).split('\n')[0];
    if (/not authorized|not allowed|unauthori[sz]ed|permission|acl/i.test(text)) {
      // Keep the network's own first sentence, with the long hex values shortened.
      const first = text.split(/(?<=\.)\s/)[0];
      return { refused: true, detail: first.replace(/0x[0-9a-fA-F]{12,}/g, (a) => `${a.slice(0, 6)}…${a.slice(-4)}`) };
    }
    return { refused: false, detail: `The attempt failed for another reason: ${text.slice(0, 200)}` };
  }
}
