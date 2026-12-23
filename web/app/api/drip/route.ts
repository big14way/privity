// Gas money for guest wallets: sends a little test BNB to an address that has too little to use the app.
// The key (DRIP_KEY) belongs to a wallet that holds nothing but test BNB.

import { createPublicClient, createWalletClient, http, isAddress, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

import { gasPriceAtLeast } from '@/lib/chain';

export const runtime = 'nodejs';

const RPC = process.env.NEXT_PUBLIC_BSC_TESTNET_RPC ?? 'https://bsc-testnet-rpc.publicnode.com';
const DRIP = parseEther('0.004'); // a full loan, start to liquidation, costs about 0.001
const ENOUGH = parseEther('0.0015');
const PER_HOUR = 3;

const hits = new Map<string, number[]>();

export async function POST(request: Request) {
  const key = process.env.DRIP_KEY;
  if (!key) return Response.json({ error: 'Gas for guest wallets is not set up on this deployment.' }, { status: 503 });

  const body = (await request.json().catch(() => ({}))) as { address?: string };
  const address = body.address;
  if (typeof address !== 'string' || !isAddress(address)) {
    return Response.json({ error: 'Bad address.' }, { status: 400 });
  }

  const ip = (request.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= PER_HOUR) {
    return Response.json({ error: 'Too many requests from this network. Try again in an hour.' }, { status: 429 });
  }

  try {
    const transport = http(RPC, { retryCount: 3, timeout: 20_000 });
    const account = privateKeyToAccount((key.startsWith('0x') ? key : `0x${key}`) as `0x${string}`);
    const reader = createPublicClient({ chain: bscTestnet, transport });
    const [balance, reserve] = await Promise.all([
      reader.getBalance({ address }),
      reader.getBalance({ address: account.address }),
    ]);
    if (balance >= ENOUGH) return Response.json({ ok: true, funded: false });
    if (reserve < DRIP * 2n) {
      return Response.json({ error: 'The guest-wallet gas reserve is empty.' }, { status: 503 });
    }

    const wallet = createWalletClient({ account, chain: bscTestnet, transport });
    const reported = await reader.getGasPrice().catch(() => 0n);
    const hash = await wallet.sendTransaction({ to: address, value: DRIP, gasPrice: gasPriceAtLeast(reported) });
    await reader.waitForTransactionReceipt({ hash, timeout: 60_000 });
    recent.push(now);
    hits.set(ip, recent);
    return Response.json({ ok: true, funded: true, hash });
  } catch {
    return Response.json({ error: 'Could not reach BNB Smart Chain testnet. Try again.' }, { status: 502 });
  }
}
