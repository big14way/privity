'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ZamaProvider } from '@zama-fhe/react-sdk';
import { createConfig as createZamaConfig } from '@zama-fhe/react-sdk/wagmi';
import { bscTestnet as bscTestnetFhe } from '@zama-fhe/sdk/chains';
import { web } from '@zama-fhe/sdk/web';
import { type ReactNode, useState } from 'react';
import { WagmiProvider, createConfig, http } from 'wagmi';
import { injected } from 'wagmi/connectors';

import { RPC_URL, chain } from '@/lib/chain';
import { guest } from '@/lib/guest';

// One wagmi config (wallets and chain reads) and, built from it, one Zama config (encryption, permits and
// decryption through Zama's testnet relayer). Both are made once, in the browser only.
function makeConfigs() {
  const wagmiConfig = createConfig({
    chains: [chain],
    connectors: [guest(), injected()],
    transports: { [chain.id]: http(RPC_URL, { batch: true }) },
  });
  const fheChain = { ...bscTestnetFhe, network: RPC_URL };
  const zamaConfig = createZamaConfig({
    chains: [fheChain],
    wagmiConfig,
    relayers: { [fheChain.id]: web() },
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { refetchOnWindowFocus: false, staleTime: 5_000 } },
  });
  return { wagmiConfig, zamaConfig, queryClient };
}

export function Providers({ children }: { children: ReactNode }) {
  const [configs] = useState(makeConfigs);
  return (
    <WagmiProvider config={configs.wagmiConfig}>
      <QueryClientProvider client={configs.queryClient}>
        <ZamaProvider config={configs.zamaConfig}>{children}</ZamaProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
