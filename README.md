# Privity

Privity lets you borrow dollars against tokenized stocks on BNB Smart Chain while your collateral, your debt and
your liquidation price stay encrypted: the market learns one bit about a loan, whether it has crossed its limit.

Lenders earn interest, and the one figure published about the pool is how many tenths of it are lent out.

**Live on BNB testnet: [privityhq.vercel.app](https://privityhq.vercel.app)** (no wallet needed; the app makes a
guest wallet and sends it test gas).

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
- **Borrowers pay interest** at a public yearly rate (8% on this testnet) through a public index, the way
  Compound does it. Each encrypted debt is stored as of the index at the borrower's last action and is multiplied
  up under encryption when the loan is next touched, so a debt grows without anyone seeing it.
- **Lenders are paid** on the share of the pool that is lent out. That share is encrypted, so the market reads one
  number about itself under encryption: tenths lent out, from 0 to 10, rounded down. Only that number is decrypted
  in public, and no more often than a set interval (a minute on this testnet, so visitors can try it). Lenders earn
  the borrow rate x tenths lent out x 90%; the other 10% stays in the pool as a buffer. Rounding down, and leaving
  interest that has not been added to a debt yet out of the count, keep what lenders are promised at or under what
  borrowers pay. A reading older than its lifetime stops paying until someone asks again.

What stays public: that an address has a loan, the share price, the market's rules and rates, and tenths of the
pool lent out. What stays encrypted: every amount, and therefore every liquidation price.

## What runs today

| Claim                                                                                                                                                                                                                                                                                                                                                                           | Where it ran                                                    | Proof                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| A full loan with real confidential tokens: supply, deposit, borrow, a reading of the pool (2 tenths lent out, lenders earn 1.44%), a refused over-limit borrow, repay, withdraw, a health check that answers "no", a price fall, a health check that answers "yes", a liquidation that takes just over 7 of 9 shares and returns the rest, and a lender whose $10,000 has grown | BNB Smart Chain testnet (chain 97), through Zama's live relayer | [`docs/testnet-loan.json`](docs/testnet-loan.json): every transaction hash, gas used and timings |
| Neither an unrelated wallet nor the pool's own owner, lender and keeper can decrypt the borrower's debt                                                                                                                                                                                                                                                                         | BNB Smart Chain testnet                                         | Same file: the relayer answers "not authorized to decrypt"                                       |
| 25 tests, including a forged health answer, a forged pool reading, an expired check, a stale price, a loan that interest alone pushes over its limit, and a pool that cannot cover a loan                                                                                                                                                                                       | Local FHEVM                                                     | `npm test`                                                                                       |
| Every call fits Zama's compute limits; the heaviest, reading the pool, uses 6.1 of the 20 million units allowed, and a borrow 5.1                                                                                                                                                                                                                                               | Local FHEVM                                                     | `npm test` prints the table                                                                      |
| The web app, with a wallet made in the browser: mint and wrap test shares, reveal, deposit 10, borrow $2,000, watch the debt grow, supply $500, read the pool (2 tenths), repay in full with interest, an over-limit borrow that moves nothing, a simulated 35% price fall, a health check and a liquidation that leaves 2.82 shares                                            | BNB Smart Chain testnet, by hand on Dec 23 2026                 | [privityhq.vercel.app/app](https://privityhq.vercel.app/app) links each transaction on BscScan   |

Contracts on BNB Smart Chain testnet ([`docs/deployment.json`](docs/deployment.json)):

| Contract                                        | Address                                                                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Market                                          | [`0x935847901b9bc37078e75e745f9c77af4379c54d`](https://testnet.bscscan.com/address/0x935847901b9bc37078e75e745f9c77af4379c54d) |
| Confidential stock (cTSLAMock)                  | [`0xee98e2bba6b093eed92a256b687d2b9fbea2659a`](https://testnet.bscscan.com/address/0xee98e2bba6b093eed92a256b687d2b9fbea2659a) |
| Test stock it wraps (TSLAMock, anyone can mint) | [`0xe57c587257bd122588609b1e816194afec026ed9`](https://testnet.bscscan.com/address/0xe57c587257bd122588609b1e816194afec026ed9) |
| Confidential dollar (Zama's cUSDCMock)          | [`0xbD875FBC6048461f703691793049Da082CeF9e78`](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78) |
| Stand-in price source                           | [`0x0637bd95899d5282bd1c6e8288f9b5823b64cd22`](https://testnet.bscscan.com/address/0x0637bd95899d5282bd1c6e8288f9b5823b64cd22) |

## Not done yet

- **The share price is typed in by the contract owner** (`TestnetPriceSource`, a labelled stand-in), and the stock is
  a test token. No signed price feed is connected: the two pull oracles that carry US stock prices, Pyth and
  RedStone, both moved behind paid API keys in 2026. The market reads its price through one small interface
  (`IPriceSource`), so a signed feed can replace the stand-in without touching the market.
- **Anyone can make the testnet price fall** by up to 60% for 15 minutes (`simulateFall`). That switch exists so a
  visitor can watch a liquidation; it would not exist on a mainnet.
- **Shares taken by liquidations stay in the market**, counted in an encrypted total only the pool owner can
  read. Selling them for dollars is not built, so after a liquidation the pool holds shares where it held a loan,
  and lenders can only withdraw the dollars that are there.
- **The borrowers' rate is fixed.** It does not move with how much of the pool is lent out, and the 10% kept back from
  lenders cannot be withdrawn by anyone in this version.
- **The pool can be read once a minute on this testnet.** Each reading publishes one number from 0 to 10; a real
  market would allow it far less often, so that single loans cannot be followed through it.
- The contracts are not verified on BscScan yet, and there is no demo video yet.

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

Hosted at [privityhq.vercel.app](https://privityhq.vercel.app). `/` is the landing page and `/app` is the
product: three tabs for the three roles (borrow, lend, keep watch).

- **Encryption and decryption** use Zama's app SDK (`@zama-fhe/sdk` and `@zama-fhe/react-sdk`) with its BNB testnet
  preset. Amounts are encrypted in the browser; your own numbers are decrypted after one permit signature; the
  health-check bit is decrypted in public and its signatures are passed to the contract.
- **Wallets**: any injected browser wallet, or a guest wallet (a key made in the browser and kept in its storage) so
  a visitor needs nothing installed. A guest wallet gets test BNB for gas from `/api/drip`, which needs `DRIP_KEY`
  in `web/.env.local`: the key of a wallet that holds only test BNB. Without it the app still works with a wallet
  you fund yourself.
- **Interest** is shown live: the app decrypts the stored amount once and scales it by the public index, so a debt
  or a lender's balance ticks up without another decryption. The Lend tab has the button that reads the pool.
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
