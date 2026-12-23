# Privity

Privity lets you borrow dollars against tokenized stocks on BNB Smart Chain while your collateral, your debt and
your liquidation price stay encrypted: the market learns one bit about a loan, whether it has crossed its limit.

Built on the Zama Protocol (FHEVM) for the BNB Privacy Hackathon, Zama track. **Work in progress.**

## Why

On a public lending market anyone can read how many shares you pledged, how much you owe and the exact price at
which you get liquidated. For a stock position that is an invitation: others can trade against your liquidation
price. In "privity of contract" only the parties to a contract have a say in it. Here only you are privy to your
loan.

## What runs today

| Claim                                                                                                                                    | Where it ran                                                    | Proof                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Deposit, borrow, an over-limit borrow that lends nothing, a health check that reveals one bit, and a liquidation with no amount revealed | BNB Smart Chain testnet (chain 97), through Zama's live relayer | [`docs/testnet-loan.json`](docs/testnet-loan.json): every transaction hash, gas used and timings |
| Another wallet cannot decrypt the borrower's debt                                                                                        | BNB Smart Chain testnet                                         | Same file: the relayer refuses with "not authorized to decrypt"                                  |
| The same flow, plus a forged health answer being refused                                                                                 | Local FHEVM                                                     | `npm test`                                                                                       |

## Not done yet

- Tokens do not move yet: this first contract keeps an internal ledger. Confidential token transfers (ERC-7984) for
  the stock and the dollar side come next.
- The share price is set by the contract owner. A real price feed comes next.
- Repay and withdraw, the web app and the demo video.

## Run it

```sh
npm install
npm run compile
npm test
```

To repeat the testnet run you need a wallet with a little test BNB:

```sh
DEPLOYER_KEY=0x... npm run loan:testnet
```

## Licence

BSD-3-Clause-Clear. Started from Zama's [FHEVM Hardhat template](https://github.com/zama-ai/fhevm-hardhat-template).
