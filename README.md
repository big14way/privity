# Privity

Privity lets you borrow dollars against tokenized stocks on BNB Smart Chain while your collateral, your debt and
your liquidation price stay encrypted: the market learns one bit about a loan, whether it has crossed its limit.

Built on the Zama Protocol (FHEVM) for the BNB Privacy Hackathon, Zama track. **Work in progress.**

## Why

On a public lending market anyone can read how many shares you pledged, how much you owe and the exact price at
which you get liquidated. For a stock position that is an invitation: others can trade against your liquidation
price. In "privity of contract" only the parties to a contract have a say in it. Here only you are privy to your
loan.

## How it works

- **Collateral** is a confidential tokenized stock: an ordinary token wrapped into an ERC-7984 token
  (`ConfidentialWrapper`), so balances and transfer amounts are encrypted.
- **Dollars** are Zama's confidential test dollar on BNB testnet (cUSDCMock). Lenders put them in a pool.
- **Borrowing, repaying and withdrawing** take encrypted amounts. A request that breaks a rule (past the borrowing
  limit, more than you have) moves zero instead of failing, so nobody can tell a refused request from a granted
  one. The ledger always records what the token reports as moved, never what was asked for.
- **A health check** asks one question about a loan: is it over the liquidation limit at the current price? The
  answer is one encrypted bit that anyone may decrypt. Whoever asks stakes a bond: it comes back with a reward if
  the answer is yes and is forfeited if it is no, so fishing for information about healthy loans costs money.
- **Liquidation** takes shares worth the debt plus a 5% penalty and leaves the rest with the borrower. It is tested
  again under encryption when it settles, so a borrower who repaid in the meantime loses nothing.

What stays public: that an address has a loan, the share price and the market's rules. What stays encrypted:
every amount, and therefore every liquidation price.

## What runs today

| Claim                                                                                                                                                                                                                                                     | Where it ran                                                    | Proof                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| A full loan with real confidential tokens: supply, deposit, borrow, a refused over-limit borrow, repay, withdraw, a health check that answers "no", a price fall, a health check that answers "yes", a liquidation that takes 7 of 9 shares and returns 2 | BNB Smart Chain testnet (chain 97), through Zama's live relayer | [`docs/testnet-loan.json`](docs/testnet-loan.json): every transaction hash, gas used and timings |
| Neither an unrelated wallet nor the pool's own owner, lender and keeper can decrypt the borrower's debt                                                                                                                                                   | BNB Smart Chain testnet                                         | Same file: the relayer answers "not authorized to decrypt"                                       |
| 15 tests, including a forged health answer, an expired check, a stale price and a pool that cannot cover a loan                                                                                                                                           | Local FHEVM                                                     | `npm test`                                                                                       |
| Every call fits Zama's compute limits; the heaviest, a liquidation, uses 4.6 of the 20 million units allowed                                                                                                                                              | Local FHEVM                                                     | `npm test` prints the table                                                                      |

Contracts on BNB Smart Chain testnet ([`docs/deployment.json`](docs/deployment.json)):

| Contract                                        | Address                                                                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Market                                          | [`0xeb2e96260da4caf322fb18bc25b4601d5f504ecc`](https://testnet.bscscan.com/address/0xeb2e96260da4caf322fb18bc25b4601d5f504ecc) |
| Confidential stock (cTSLAMock)                  | [`0x3e06c2685640a1f5cec29947ce818a05606c1002`](https://testnet.bscscan.com/address/0x3e06c2685640a1f5cec29947ce818a05606c1002) |
| Test stock it wraps (TSLAMock, anyone can mint) | [`0x0386aeffa7c34b50fe0aa5b61aeb36e23cd927f3`](https://testnet.bscscan.com/address/0x0386aeffa7c34b50fe0aa5b61aeb36e23cd927f3) |
| Confidential dollar (Zama's cUSDCMock)          | [`0xbD875FBC6048461f703691793049Da082CeF9e78`](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78) |
| Stand-in price source                           | [`0x9437f5aae454e6a9f983dadfdee000a0f89aa6e4`](https://testnet.bscscan.com/address/0x9437f5aae454e6a9f983dadfdee000a0f89aa6e4) |

## Not done yet

- **The share price is typed in by the contract owner** (`ManualPriceSource`, a labelled stand-in), and the stock is
  a test token. A real price feed is not connected.
- **Lenders earn no interest yet**, and shares taken by liquidations stay in the market, counted in an encrypted
  total only the pool owner can read. Selling them is not built.
- The web app and the demo video.

## Run it

```sh
npm install
npm run compile
npm test
```

To repeat the testnet run you need a wallet with a little test BNB (a run costs about 0.0025):

```sh
DEPLOYER_KEY=0x... npm run loan:testnet            # uses the deployed contracts
DEPLOYER_KEY=0x... npm run loan:testnet -- --fresh # deploys new ones first
```

## Licence

BSD-3-Clause-Clear. Started from Zama's [FHEVM Hardhat template](https://github.com/zama-ai/fhevm-hardhat-template).
