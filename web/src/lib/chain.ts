import { bscTestnet } from 'viem/chains';

export const chain = bscTestnet;

/** The RPC used for reads and for the guest wallet's transactions. */
export const RPC_URL = process.env.NEXT_PUBLIC_BSC_TESTNET_RPC ?? 'https://bsc-testnet-rpc.publicnode.com';

export const EXPLORER = 'https://testnet.bscscan.com';
export const txUrl = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const addressUrl = (address: string) => `${EXPLORER}/address/${address}`;

export const REPO = 'https://github.com/big14way/privity';
