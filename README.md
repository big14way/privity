# Privity

Privity lets someone who holds tokenized stocks on BNB Smart Chain borrow dollars against them while their
collateral, their debt and their liquidation price stay encrypted: the market learns one bit about a loan, whether
it has crossed its limit.

- **Try it, no wallet needed:** [privityhq.vercel.app/app](https://privityhq.vercel.app/app) (steps under
  [Try it](#try-it))
- **Proof:** [one whole loan on BNB testnet, 40 steps, every transaction](docs/testnet-loan.json), including
  [the liquidation](https://testnet.bscscan.com/tx/0xf0978b412c9d3255daa092d4c73487297754ece1e9ffbf0098c5cd7807fbc833)
  and
  [the sale of the seized shares](https://testnet.bscscan.com/tx/0xb894360b3aa6b18e62ae509634bf992dcb87676e277ebf9d01347d0e230665f8)
- **Source:**
  [the market, verified on BscScan](https://testnet.bscscan.com/address/0x4aa94cdfd6b27f3b376594bbe9878cd580fd241d#code)
- **Video (2:36):** [youtu.be/7CyMXt0XY3Y](https://youtu.be/7CyMXt0XY3Y)

Built on the Zama Protocol (FHEVM) for the Zama track of the BNB Privacy Hackathon (Zama Developer Program,
Season 6).

**What is different.** On a public lending market such as Venus or Aave, anyone can read a borrower's collateral,
their debt and the exact price at which they will be liquidated. Here those three are ciphertext that only the
borrower can decrypt, and loans are still liquidated: a keeper stakes a bond to ask one yes-or-no question about a
loan, and the answer is the only thing that is decrypted. A request the market refuses does not revert, so a
refusal tells an observer nothing either.

Hiding balances is the easy half of confidential lending. The hard half is everything a lending market normally
does by reading them, and Privity does each with one small, stated disclosure: it liquidates on a single bit that
costs a bond to ask for, pays lenders from one coarse figure about the pool (tenths lent out), and sells seized
collateral to buyers who learn only what they themselves bought.

## For judges

Zama's five judging criteria, in Zama's words, and where to look. Each takes about a minute.

| Criterion                                                                                                                               | Where to look                                                                                                                                                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Use case:** "Does confidentiality unlock something that wasn’t possible before? Would the application break if the data were public?" | [Why](#why). With the data public this is an ordinary lending market, and a borrower's liquidation price is there for others to trade against.                                                                                                                              |
| **Confidentiality design:** "What stays encrypted, and who can decrypt it?"                                                             | The table under [Who can read what](#who-can-read-what). In the app, press "Try to read the debt as a stranger".                                                                                                                                                            |
| **Functionality:** "Does it work end-to-end on BNB Smart Chain testnet?"                                                                | [Try it](#try-it) in the browser, or read [`docs/testnet-loan.json`](docs/testnet-loan.json): supply, deposit, borrow, repay, withdraw, interest, two health checks, a liquidation, the sale of the seized shares and a lender paid out in full, each with its transaction. |
| **UX:** "Does it make working with encrypted state feel simple?"                                                                        | No wallet to install (a guest wallet is made in the browser and sent gas). One signature reveals your own numbers. A refused request is reported as "Nothing moved". Debt and interest tick up live without another decryption.                                             |
| **Mainnet readiness:** "Is the code clean, well-tested, and documented?"                                                                | `npm test` (29 tests and a compute-cost table) and `npm run lint`, both run on every push, verified source on BscScan, comments on every external function in [`contracts/PrivityMarket.sol`](contracts/PrivityMarket.sol), and [Not done yet](#not-done-yet).              |

## Try it

**In the browser** (about three minutes, nothing to install):

1. Open [privityhq.vercel.app/app](https://privityhq.vercel.app/app) and press **Try with a guest wallet**.
   You should see a guest address at the top right and, a few seconds later, about 0.004 tBNB of gas in "Your wallet".
2. Press **Get 100 test shares**, then **Reveal my numbers** (one signature).
   You should see three transactions, then "Confidential shares: 100 TSLAm".
3. Type `10` and press **Deposit collateral**.
   You should see "Done. Collateral 10 shares, debt $0.00."
4. Switch the card to **Borrow**, type `2000` and press **Borrow dollars**.
   You should see a debt of $2,000.00, loan to value 44.4% and "Liquidated below $333.33". The small figure under the
   debt grows with interest.
5. Borrow `500` more. That is past the limit of $2,250.
   You should see "Nothing moved. The market refused this borrow quietly". On BscScan the transaction succeeded like any
   other.
6. Press **Try to read the debt as a stranger**.
   You should see "Refused": Zama's relayer will not decrypt it for a wallet the contract did not name.
7. Open **Keep watch**, press **Fall 35%**, then **Stake the bond and ask**.
   You should see the price at $292.50, then "Over the limit. The loan was liquidated". Back on **Borrow** the collateral
   is 2.82 shares and the debt is $0.00.
8. Still on **Keep watch**, type `3` under "Buy seized shares" and press **Buy seized shares**.
   You should see "You bought 3 shares for $851.18. The dollars went to the pool."
9. Open **Lend** and press **Read the pool**.
   You should see how many tenths of the pool are lent out, the one public number about it.

When you are done, press **End the fall** on **Keep watch** so the next visitor starts at $450.

This is one shared testnet deployment. If another visitor has made the price fall or has borrowed most of the pool,
your numbers will differ. Guest gas comes from a small faucet wallet; if it is empty the app says so, and you can
use your own browser wallet with test BNB instead.

**On your machine** (no keys, no funds; needs a current Node 22 or newer):

```sh
git clone https://github.com/big14way/privity
cd privity
npm install
npm run compile
npm test
```

You should see `29 passing` and a table of the compute units each call uses. The tests run on a local FHEVM, so they
need no network and no wallet.

## Why

Tokenized stocks are moving onchain, BNB Chain included, and the first thing a holder wants from them is dollars
without selling. On a public lending market anyone can read how many shares you pledged, how much you owe and the exact
price at which you get liquidated. For a stock position that is an invitation: others can trade against your
liquidation price, and everyone can see how large your position is.

In "privity of contract" only the parties to a contract have a say in it. Here only you are privy to your loan.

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
- **Seized shares are sold.** A liquidation leaves the market holding shares where the pool held a loan. Anyone
  may buy them with confidential dollars at 3% under the current price, and the dollars go to the pool. The buyer
  names an encrypted amount and gets that, or all that is for sale if that is less, and pays for what they get; a
  buyer who cannot pay gets nothing. The penalty (5%) is larger than the discount, so at an unchanged price a sale
  brings in more than the debt that was written off, and the contract refuses to be deployed otherwise.
- **Borrowers pay interest** at a public yearly rate (8% on this testnet) through a public index, the way
  Compound does it. Each encrypted debt is stored as of the index at the borrower's last action and is multiplied
  up under encryption when the loan is next touched, so a debt grows without anyone seeing it.
- **Lenders are paid** on the share of the pool that is lent out. That share is encrypted, so the market reads one
  number about itself under encryption: tenths lent out, from 0 to 10, rounded down. Only that number is decrypted
  in public, and no more often than a set interval (a minute on this testnet, so visitors can try it). Lenders earn
  the borrow rate x tenths lent out x 90%; the other 10% stays in the pool as a buffer. Rounding down, and leaving
  interest that has not been added to a debt yet out of the count, keep what lenders are promised at or under what
  borrowers pay. A reading older than its lifetime stops paying until someone asks again.

## Who can read what

| What                                                              | On-chain                    | Who can decrypt it                                                                                     |
| ----------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------ |
| A borrower's collateral and debt, and so their liquidation price  | Encrypted                   | That borrower only. Not the pool owner, a lender or a keeper (steps 13 and 14 of the recorded run)     |
| A lender's balance in the pool                                    | Encrypted                   | That lender only                                                                                       |
| Token balances and transfer amounts (stock and dollars, ERC-7984) | Encrypted                   | The holder only                                                                                        |
| The amount in any request (deposit, borrow, repay, withdraw, buy) | Encrypted                   | The sender only. Events name who acted and carry no amounts                                            |
| Whether a request was granted or refused                          | Not visible                 | The sender, by reading their own numbers afterwards                                                    |
| "Is this loan over its limit?"                                    | One encrypted bit per check | Everyone, and only after someone staked a bond to ask                                                  |
| How much of the pool is lent out                                  | Computed under encryption   | Everyone, as tenths rounded down, at most once per interval                                            |
| The sum of all debts                                              | Encrypted                   | Nobody. The contract computes on it                                                                    |
| Running totals of liquidations and sales                          | Encrypted                   | The pool owner only. An owner who reads them after every liquidation can work out the size of each one |
| How many seized shares are for sale                               | Encrypted                   | A buyer learns how many they bought, which is all of it when they ask for more than there is           |
| That an address has a position; the share price; rules and rates  | Public                      | Everyone                                                                                               |

## What the Zama Protocol does here

Without it there is no product: a contract has no other way to compare a hidden debt with the value of a hidden
collateral, let alone act on the result.

| Zama piece                                                                       | What it does in Privity                                                                                                | Where                                                                    |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Encrypted integers and arithmetic on them (`euint64`, `euint128`)                | Collateral, debt and balances are kept and updated as ciphertext; limits are checked with encrypted comparisons        | [`contracts/PrivityMarket.sol`](contracts/PrivityMarket.sol)             |
| `FHE.select`                                                                     | A request that breaks a rule moves zero instead of reverting                                                           | `borrow`, `withdraw`, `buySeized`                                        |
| The access control list (`FHE.allow`)                                            | Each amount can be decrypted by its owner and nobody else                                                              | `_sharePosition`, `_shareSupply`, `_shareTotals`                         |
| Public decryption with signatures (`makePubliclyDecryptable`, `checkSignatures`) | The health-check bit and the pool reading. The contract acts only on an answer signed by Zama's key management service | `resolveHealth`, `settleUtilisation`                                     |
| ERC-7984 confidential tokens (OpenZeppelin Confidential Contracts)               | The stock is a real confidential token; collateral and seized shares move as encrypted transfers                       | [`contracts/ConfidentialWrapper.sol`](contracts/ConfidentialWrapper.sol) |
| Zama's cUSDCMock on BNB testnet                                                  | The dollar that is lent, repaid and paid for seized shares                                                             | `0xbD875FBC6048461f703691793049Da082CeF9e78`                             |
| The app SDK (`@zama-fhe/sdk`, `@zama-fhe/react-sdk`) and the relayer             | Encrypts amounts in the browser, decrypts your own numbers after one permit, fetches the signed public answers         | [`web/src/components/app/hooks.ts`](web/src/components/app/hooks.ts)     |
| `ZamaMultiChainConfig`                                                           | One configuration for BNB testnet today and BNB mainnet when the protocol is live there                                | The market's base contract                                               |

## What runs today

| Claim                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Where it ran                                                                                   | Proof                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| A full loan with real confidential tokens: supply, deposit, borrow, a reading of the pool (2 tenths lent out, lenders earn 1.44%), a refused over-limit borrow, repay, withdraw, a health check that answers "no", a price fall, a health check that answers "yes", a liquidation that takes just over 7 of 9 shares and returns the rest, a buyer who asks for 50 seized shares and gets the 7 for sale for $2,037, and a lender who then withdraws everything, $10,000 plus interest | BNB Smart Chain testnet (chain 97), through Zama's live relayer                                | [`docs/testnet-loan.json`](docs/testnet-loan.json): every transaction hash, gas used and timings        |
| Neither an unrelated wallet nor the pool's own owner, lender and keeper can decrypt the borrower's debt                                                                                                                                                                                                                                                                                                                                                                                | BNB Smart Chain testnet                                                                        | Same file, steps 13 and 14: the relayer answers "not authorized to decrypt"                             |
| 29 tests, including a forged health answer, a forged pool reading, an expired check, a stale price, a loan that interest alone pushes over its limit, a pool that cannot cover a loan, a buyer who cannot pay, and a lender paid in full after a liquidation and a sale                                                                                                                                                                                                                | Local FHEVM                                                                                    | `npm test`                                                                                              |
| Every call fits Zama's compute limits; the heaviest, reading the pool, uses 6.1 of the 20 million units allowed, a borrow 5.1 and a purchase of seized shares 4.1                                                                                                                                                                                                                                                                                                                      | Local FHEVM                                                                                    | `npm test` prints the table                                                                             |
| The source of all four deployed contracts is published and matches the deployed bytecode                                                                                                                                                                                                                                                                                                                                                                                               | BscScan and Sourcify                                                                           | The address links below; `npm run verify:testnet` repeats it                                            |
| The web app, with a wallet made in the browser: mint and wrap test shares, reveal, deposit 10, borrow $2,000, a simulated 35% price fall, a health check and a liquidation, then the buy card: 3 seized shares bought for $851.18, a request for 50 that bought the 4.18 left, and a third request that moved nothing. On the contracts before this deployment, also by hand: supply $500, read the pool, repay in full with interest, an over-limit borrow that moves nothing         | BNB Smart Chain testnet, by hand on Dec 23 2026, from a local copy of the build that is hosted | [`docs/web-run.json`](docs/web-run.json): the thirteen transactions of that pass, from the guest wallet |

Contracts on BNB Smart Chain testnet ([`docs/deployment.json`](docs/deployment.json)), each with verified source:

| Contract                                                                                                                                                                                               | Address                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Market                                                                                                                                                                                                 | [`0x4aa94cdfd6b27f3b376594bbe9878cd580fd241d`](https://testnet.bscscan.com/address/0x4aa94cdfd6b27f3b376594bbe9878cd580fd241d#code) |
| Confidential stock (cTSLAMock)                                                                                                                                                                         | [`0x3ca2f19759a46cf470ea185339fadf3648a8be4a`](https://testnet.bscscan.com/address/0x3ca2f19759a46cf470ea185339fadf3648a8be4a#code) |
| Test stock it wraps (TSLAMock, anyone can mint)                                                                                                                                                        | [`0x7813a1143b6c637685b12f046b51f1842eb1f1c9`](https://testnet.bscscan.com/address/0x7813a1143b6c637685b12f046b51f1842eb1f1c9#code) |
| Confidential dollar (Zama's cUSDCMock, not ours; listed in Zama's [token list for BNB testnet](https://raw.githubusercontent.com/zama-ai/protocol-registry/main/tokenlist/bsc_testnet.tokenlist.json)) | [`0xbD875FBC6048461f703691793049Da082CeF9e78`](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78)      |
| Stand-in price source                                                                                                                                                                                  | [`0xc3356d25bf30078662a25538c8dbba9f8e99ab2a`](https://testnet.bscscan.com/address/0xc3356d25bf30078662a25538c8dbba9f8e99ab2a#code) |

## Not done yet

- **The share price is typed in by the contract owner** (`TestnetPriceSource`, a labelled stand-in), and the stock is
  a test token. No signed price feed is connected: the two pull oracles that carry US stock prices, Pyth and
  RedStone, both moved behind paid API keys in 2026. The market reads its price through one small interface
  (`IPriceSource`), so a signed feed can replace the stand-in without touching the market.
- **Anyone can make the testnet price fall** by up to 60% for 15 minutes (`simulateFall`). That switch exists so a
  visitor can watch a liquidation; it would not exist on a mainnet.
- **Seized shares sell at a fixed discount, when someone buys them.** Until then the pool holds shares where it
  held a loan, and if the price keeps falling before a buyer comes, a sale can bring in less than the debt. There
  is no auction that deepens the discount over time.
- **A buyer of seized shares learns how many they got.** Someone who buys everything for sale after each
  liquidation can work out the size of each liquidated loan. Loans that are not liquidated are never exposed this
  way.
- **The borrowers' rate is fixed.** It does not move with how much of the pool is lent out, and the 10% kept back from
  lenders cannot be withdrawn by anyone in this version.
- **The pool can be read once a minute on this testnet.** Each reading publishes one number from 0 to 10; a real
  market would allow it far less often, so that single loans cannot be followed through it.
- **No audit.** The contracts have tests and nothing more.
- **No X thread yet.**

## How this meets the brief

Zama's submission requirements for Season 6, in Zama's words.

| Requirement                                                                                    | Where it is met                                                                                                                                   |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| "A functioning application built on the Zama Protocol and deployed on BNB Smart Chain testnet" | The contracts above (chain 97) and [privityhq.vercel.app/app](https://privityhq.vercel.app/app)                                                   |
| "Smart contract and frontend code base"                                                        | [`contracts/`](contracts), [`test/`](test), [`scripts/`](scripts) and [`web/`](web) in this repository                                            |
| "Working demo deployed on a website"                                                           | [privityhq.vercel.app](https://privityhq.vercel.app)                                                                                              |
| "Clear, well-structured project documentation"                                                 | This README, and the comments in [`contracts/PrivityMarket.sol`](contracts/PrivityMarket.sol)                                                     |
| "A 3-minute video demo pitching the project"                                                   | [youtu.be/7CyMXt0XY3Y](https://youtu.be/7CyMXt0XY3Y), 2 minutes 36 seconds; its script is in [`docs/video/NARRATION.md`](docs/video/NARRATION.md) |
| "A thread or article published on X introducing your project"                                  | Not published yet                                                                                                                                 |

## Run it

```sh
npm install
npm run compile
npm test         # 29 tests on a local FHEVM
npm run lint     # ESLint and Prettier
```

GitHub runs the same four commands on every push ([`.github/workflows/test.yml`](.github/workflows/test.yml)).

The rest needs a wallet with a little test BNB (a full run costs about 0.003) or an API key, and is optional:

```sh
DEPLOYER_KEY=0x... npm run loan:testnet            # repeats the recorded loan on the deployed contracts
DEPLOYER_KEY=0x... npm run loan:testnet -- --fresh # deploys new contracts first
ETHERSCAN_API_KEY=... npm run verify:testnet       # publishes their source on BscScan and Sourcify
```

The terms the market is deployed with (limits, rates, the discount) are in
[`scripts/lib/terms.ts`](scripts/lib/terms.ts).

## The web app

```sh
npm run web:install
npm run web:dev    # http://localhost:3217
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
- **Seized shares** are bought on the Keep watch tab. How many are for sale is encrypted, so the app compares the
  buyer's own balances before and after and says what the purchase did.
- **Interest** is shown live: the app decrypts the stored amount once and scales it by the public index, so a debt
  or a lender's balance ticks up without another decryption. The Lend tab has the button that reads the pool.
- **A request the market refuses moves nothing and does not revert.** The app decrypts the position afterwards and
  tells the user that nothing changed.
- `web/src/lib/contracts.ts` is generated from the build and the deployment record by `npm run export:web`.
- `npm run check:sdk` (in `web/`, with `DEPLOYER_KEY` set) repeats the encrypt, decrypt and public-decrypt round
  trip from Node.

## Credits and licence

- Started on Dec 23 2026, inside the hackathon window, from Zama's
  [FHEVM Hardhat template](https://github.com/zama-ai/fhevm-hardhat-template). Everything in `contracts/`, `test/`,
  `scripts/` and `web/` was written for this entry.
- Libraries: `@fhevm/solidity`, OpenZeppelin Confidential Contracts and Contracts, Hardhat 3, viem, wagmi,
  Next.js, Zama's app SDK.
- The page design follows the Vault 27 template from the Framer Marketplace, rebuilt in code from its public
  preview; every word, icon and drawing is ours. Fonts: Clash Display (Fontshare, ITF Free Font Licence), Geist and
  Geist Mono (SIL Open Font Licence).
- Licence: BSD-3-Clause-Clear.
