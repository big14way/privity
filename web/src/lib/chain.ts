import { bscTestnet } from 'viem/chains';

export const chain = bscTestnet;

/** The RPC used for reads and for the guest wallet's transactions. */
export const RPC_URL = process.env.NEXT_PUBLIC_BSC_TESTNET_RPC ?? 'https://bsc-testnet-rpc.publicnode.com';

/**
 * BNB testnet's public RPCs now and then report a gas price of zero, and a transaction priced at zero can sit
 * unmined for minutes. 0.1 gwei is the testnet's usual price, so the app never offers less.
 */
export const MIN_GAS_PRICE = 100_000_000n;
export const gasPriceAtLeast = (reported: bigint) => (reported > MIN_GAS_PRICE ? reported : MIN_GAS_PRICE);

export const EXPLORER = 'https://testnet.bscscan.com';
export const txUrl = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const addressUrl = (address: string) => `${EXPLORER}/address/${address}`;

export const REPO = 'https://github.com/big14way/privity';
