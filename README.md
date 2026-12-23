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

| Claim                                                                                                                                                                                                                                                                                                     | Where it ran                                                    | Proof                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| A full loan with real confidential tokens: supply, deposit, borrow, a refused over-limit borrow, repay, withdraw, a health check that answers "no", a price fall, a health check that answers "yes", a liquidation that takes 7 of 9 shares and returns 2                                                 | BNB Smart Chain testnet (chain 97), through Zama's live relayer | [`docs/testnet-loan.json`](docs/testnet-loan.json): every transaction hash, gas used and timings |
| Neither an unrelated wallet nor the pool's own owner, lender and keeper can decrypt the borrower's debt                                                                                                                                                                                                   | BNB Smart Chain testnet                                         | Same file: the relayer answers "not authorized to decrypt"                                       |
| 18 tests, including a forged health answer, an expired check, a stale price and a pool that cannot cover a loan                                                                                                                                                                                           | Local FHEVM                                                     | `npm test`                                                                                       |
| Every call fits Zama's compute limits; the heaviest, a liquidation, uses 4.6 of the 20 million units allowed                                                                                                                                                                                              | Local FHEVM                                                     | `npm test` prints the table                                                                      |
| The web app, with a wallet made in the browser: mint and wrap test shares, reveal, deposit 10, borrow $2,000, an over-limit borrow that moves nothing, a throwaway wallet refused when it tries to decrypt the debt, a simulated 35% price fall, a health check and a liquidation that leaves 2.82 shares | BNB Smart Chain testnet, from a local build of [`web/`](web)    | Run it as below; the app links each transaction on BscScan. Not hosted yet                       |

Contracts on BNB Smart Chain testnet ([`docs/deployment.json`](docs/deployment.json)):

| Contract                                        | Address                                                                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Market                                          | [`0x0523a88ad2652d528e7b37c77f917fc407eee6d3`](https://testnet.bscscan.com/address/0x0523a88ad2652d528e7b37c77f917fc407eee6d3) |
| Confidential stock (cTSLAMock)                  | [`0x23678bf3e79620ccaf1f5a32c00e23265ebaa0e7`](https://testnet.bscscan.com/address/0x23678bf3e79620ccaf1f5a32c00e23265ebaa0e7) |
| Test stock it wraps (TSLAMock, anyone can mint) | [`0x9159fc690a2fdd3e78074e8fc676e98327e1f664`](https://testnet.bscscan.com/address/0x9159fc690a2fdd3e78074e8fc676e98327e1f664) |
| Confidential dollar (Zama's cUSDCMock)          | [`0xbD875FBC6048461f703691793049Da082CeF9e78`](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78) |
| Stand-in price source                           | [`0xa074389790e3955b5b6cc0ee780a19c7f6031b2b`](https://testnet.bscscan.com/address/0xa074389790e3955b5b6cc0ee780a19c7f6031b2b) |

## Not done yet

- **The share price is typed in by the contract owner** (`TestnetPriceSource`, a labelled stand-in), and the stock is
  a test token. No signed price feed is connected: the two pull oracles that carry US stock prices, Pyth and
  RedStone, both moved behind paid API keys in 2026. The market reads its price through one small interface
  (`IPriceSource`), so a signed feed can replace the stand-in without touching the market.
- **Anyone can make the testnet price fall** by up to 60% for 15 minutes (`simulateFall`). That switch exists so a
  visitor can watch a liquidation; it would not exist on a mainnet.
- **Lenders earn no interest yet**, and shares taken by liquidations stay in the market, counted in an encrypted
  total only the pool owner can read. Selling them is not built.
- The web app is built ([`web/`](web)) and runs locally against the testnet contracts. It is not hosted yet, and
  there is no demo video yet.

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

## The web app

```sh
cd web
npm install
npm run dev        # http://localhost:3217
```

`/` is the landing page and `/app` is the product: three tabs for the three roles (borrow, lend, keep watch).

- **Encryption and decryption** use Zama's app SDK (`@zama-fhe/sdk` and `@zama-fhe/react-sdk`) with its BNB testnet
  preset. Amounts are encrypted in the browser; your own numbers are decrypted after one permit signature; the
  health-check bit is decrypted in public and its signatures are passed to the contract.
- **Wallets**: any injected browser wallet, or a guest wallet (a key made in the browser and kept in its storage) so
  a visitor needs nothing installed. A guest wallet gets test BNB for gas from `/api/drip`, which needs `DRIP_KEY`
  in `web/.env.local`: the key of a wallet that holds only test BNB. Without it the app still works with a wallet
  you fund yourself.
- **A request the market refuses moves nothing and does not revert.** The app decrypts the position afterwards and
  tells the user that nothing changed.
- `web/src/lib/contracts.ts` is generated from the build and the deployment record by `npm run export:web`.
- `npm run check:sdk` (in `web/`, with `DEPLOYER_KEY` set) repeats the encrypt, decrypt and public-decrypt round
  trip from Node.

The page design follows the Vault 27 template from the Framer Marketplace, rebuilt by hand; every word, icon and
drawing is ours. Fonts: Clash Display (Fontshare, ITF Free Font Licence), Geist and Geist Mono (SIL Open Font
Licence).

## Licence

BSD-3-Clause-Clear. Started from Zama's [FHEVM Hardhat template](https://github.com/zama-ai/fhevm-hardhat-template).
