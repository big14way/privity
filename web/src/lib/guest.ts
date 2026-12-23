// A guest wallet: a key made in this browser and kept in its local storage, so a visitor can try the testnet
// app without installing a wallet. It only ever holds test tokens. It speaks the same provider interface as a
// browser wallet, so the rest of the app (wagmi, Zama's SDK) cannot tell the difference.

import { type Address, type Hex, createWalletClient, getAddress, hexToBigInt, http, isHex, numberToHex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { getGasPrice } from 'viem/actions';
import { createConnector } from 'wagmi';

import { RPC_URL, chain, gasPriceAtLeast } from './chain';

const SLOT = 'privity.guest-key';
const CONNECTED = 'privity.guest-connected';

function guestAccount() {
  let key = localStorage.getItem(SLOT) as Hex | null;
  if (!key || !isHex(key)) {
    key = generatePrivateKey();
    localStorage.setItem(SLOT, key);
  }
  return privateKeyToAccount(key);
}

interface RpcTransaction {
  to?: Address;
  data?: Hex;
  value?: Hex;
  gas?: Hex;
}

guest.type = 'guest' as const;
export function guest() {
  let provider:
    | {
        request: (args: { method: string; params?: unknown }) => Promise<unknown>;
        on: () => void;
        removeListener: () => void;
      }
    | undefined;

  return createConnector((config) => ({
    id: 'guest',
    name: 'Guest wallet',
    type: guest.type,

    async connect() {
      const account = guestAccount();
      localStorage.setItem(CONNECTED, '1');
      return { accounts: [account.address] as never, chainId: chain.id };
    },
    async disconnect() {
      localStorage.removeItem(CONNECTED);
    },
    async getAccounts() {
      return [guestAccount().address];
    },
    async getChainId() {
      return chain.id;
    },
    async isAuthorized() {
      return localStorage.getItem(CONNECTED) === '1' && !!localStorage.getItem(SLOT);
    },
    async switchChain({ chainId }) {
      const found = config.chains.find((c) => c.id === chainId);
      if (!found || chainId !== chain.id) throw new Error('The guest wallet only works on BNB Smart Chain testnet.');
      return found;
    },
    onAccountsChanged(accounts) {
      config.emitter.emit('change', { accounts: accounts.map((a) => getAddress(a)) });
    },
    onChainChanged(id) {
      config.emitter.emit('change', { chainId: Number(id) });
    },
    onDisconnect() {
      config.emitter.emit('disconnect');
    },

    async getProvider() {
      if (provider) return provider;
      const account = guestAccount();
      const wallet = createWalletClient({ account, chain, transport: http(RPC_URL) });

      provider = {
        // The guest account and chain never change, so there is nothing to announce.
        on: () => undefined,
        removeListener: () => undefined,
        async request({ method, params }) {
          const p = (params ?? []) as unknown[];
          switch (method) {
            case 'eth_chainId':
              return numberToHex(chain.id);
            case 'eth_accounts':
            case 'eth_requestAccounts':
              return [account.address];
            case 'wallet_switchEthereumChain':
              return null;
            case 'personal_sign': {
              const data = p[0] as Hex;
              return account.signMessage({ message: isHex(data) ? { raw: data } : String(data) });
            }
            case 'eth_signTypedData_v4': {
              const typed = typeof p[1] === 'string' ? JSON.parse(p[1]) : p[1];
              const { EIP712Domain: _domain, ...types } = typed.types;
              return account.signTypedData({
                domain: typed.domain,
                types,
                primaryType: typed.primaryType,
                message: typed.message,
              });
            }
            case 'eth_sendTransaction': {
              const tx = p[0] as RpcTransaction;
              const reported = await getGasPrice(wallet).catch(() => 0n);
              return wallet.sendTransaction({
                to: tx.to,
                data: tx.data,
                value: tx.value ? hexToBigInt(tx.value) : undefined,
                gas: tx.gas ? hexToBigInt(tx.gas) : undefined,
                gasPrice: gasPriceAtLeast(reported),
              });
            }
            default:
              return wallet.request({ method, params } as never);
          }
        },
      };
      return provider;
    },
  }));
}

export const guestAddress = () => (typeof window === 'undefined' ? undefined : guestAccount().address);
