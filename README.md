# Privity

Privity lets someone who holds tokenized stocks on BNB Smart Chain borrow dollars against them while their
collateral, their debt and their liquidation price stay encrypted: the market learns one bit about a loan, whether
it has crossed its limit.

- **Try it, no wallet needed:** [privityhq.vercel.app/app](https://privityhq.vercel.app/app) (steps under
  [Try it](#try-it))
- **Proof:** [one whole loan on BNB testnet, 40 steps, every transaction](docs/testnet-loan.json), including
  [the liquidation](https://testnet.bscscan.com/tx/0x7fc9908346de4be2c36770178b0c672d59fbac19709949d0e9b31a8564e2e5c2) and
  [the sale of the seized shares](https://testnet.bscscan.com/tx/0xbb3b463dbd030dd9f125fa6fee17d8d088d8da897ee80dabf93e262025f6c28a)
- **Source:** [the market, verified on BscScan](https://testnet.bscscan.com/address/0x64dc3fa6d1c71dbb12b723627144478be71f5831#code)
- **Video (2:36):** [youtu.be/7CyMXt0XY3Y](https://youtu.be/7CyMXt0XY3Y), recorded on the first deployment, before
  the Venus token, the Venus price and the market-hours rule

Built on the Zama Protocol (FHEVM) for the Zama track of the BNB Privacy Hackathon (Zama Developer Program,
Season 6).

**What is different.** Venus Protocol lists a tokenized Tesla share, TSLAB, as collateral on BNB Smart Chain mainnet
(its [vTSLAB market](https://bscscan.com/address/0x97421799419Eb782628e73e7220d8E0A207469a3), listed by proposal
VIP-633: borrow up to 60%, liquidated past 70%, 10% penalty). On that market, as on any public one, anyone can read
a borrower's shares, their debt and the exact price at which they will be liquidated. Privity is that loan with
those three as ciphertext only the borrower can decrypt. It is deployed on BNB testnet against Venus's own test
TSLAB token, reads the price from Venus's own oracle, and uses Venus's limits while the US stock market is open
and more careful ones while it is closed. Loans are still liquidated: a keeper stakes a bond to ask one yes-or-no
question about a loan, and the answer is the only thing that is decrypted. A request the market refuses does not
revert, so a refusal tells an observer nothing either.

Hiding balances is the easy half of confidential lending. The hard half is everything a lending market normally
does by reading them, and Privity does each with one small, stated disclosure: it liquidates on a single bit that
costs a bond to ask for, pays lenders and sets the borrow rate from one coarse figure about the pool (tenths lent
out), and sells seized collateral to buyers who learn only what they themselves bought.

## For judges

Zama's five judging criteria, in Zama's words, and where to look. Each takes about a minute.

| Criterion                                                                                                                               | Where to look                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Use case:** "Does confidentiality unlock something that wasn’t possible before? Would the application break if the data were public?" | [Why](#why). With the data public this is Venus's TSLAB market as it runs on mainnet today: each borrower's shares, debt and liquidation price can be read by anyone, on an asset whose on-chain price is thin for most of the week.                                                                                                                       |
| **Confidentiality design:** "What stays encrypted, and who can decrypt it?"                                                             | The table under [Who can read what](#who-can-read-what). In the app, press "Try to read the debt as a stranger".                                                                                                                                                                                                                                           |
| **Functionality:** "Does it work end-to-end on BNB Smart Chain testnet?"                                                                | [Try it](#try-it) in the browser, or read [`docs/testnet-loan.json`](docs/testnet-loan.json): supply, deposit, borrow, repay, withdraw, interest, two health checks, a liquidation, the sale of the seized shares and a lender paid out in full, each with its transaction.                                                                                |
| **UX:** "Does it make working with encrypted state feel simple?"                                                                        | No wallet to install (a guest wallet is made in the browser and sent gas). One signature reveals your own numbers. A refused request is reported as "Nothing moved". Debt and interest tick up live without another decryption. The app says whether the US market is open and which limits apply.                                                         |
| **Mainnet readiness:** "Is the code clean, well-tested, and documented?"                                                                | `npm test` (43 tests and a compute-cost table), `npm run test:coverage` (96% of lines) and `npm run lint`; tests and lint run on every push. Verified source on BscScan, comments on every external function in [`contracts/PrivityMarket.sol`](contracts/PrivityMarket.sol), [What mainnet needs](#what-mainnet-needs) and [Not done yet](#not-done-yet). |

## Try it

**In the browser** (about three minutes, nothing to install):

1. Open [privityhq.vercel.app/app](https://privityhq.vercel.app/app) and press **Try with a guest wallet**.
   You should see a guest address at the top right and, a few seconds later, about 0.004 tBNB of gas in "Your wallet".
2. Press **Get 100 test shares**, then **Reveal my numbers** (one signature).
   You should see three transactions, then "Confidential shares: 100 TSLAB". The shares come from Venus's faucet.
3. Type `10` and press **Deposit collateral**.
   You should see "Done. Collateral 10 shares, debt $0.00."
4. Switch the card to **Borrow**, type `2000` and press **Borrow dollars**.
   You should see a debt of $2,000.00 and loan to value 50.0%. The line under the bar says whether the US market is
   open and which limits apply: "Liquidated below $285.71" while it is open, "$250.00" while it is closed. The
   small figure under the debt grows with interest.
5. Borrow `500` more. That is past the limit ($2,400 while the US market is open, $2,000 while it is closed).
   You should see "Nothing moved. The market refused this borrow quietly". On BscScan the transaction succeeded like any
   other.
6. Press **Try to read the debt as a stranger**.
   You should see "Refused": Zama's relayer will not decrypt it for a wallet the contract did not name.
7. Open **Keep watch**, press **Fall 40%**, then **Stake the bond and ask**.
   You should see the price at $240.00, then "Over the limit. The loan was liquidated". Back on **Borrow** the collateral
   is 0.83 shares and the debt is $0.00.
8. Still on **Keep watch**, type `3` under "Buy seized shares" and press **Buy seized shares**.
   You should see "You bought 3 shares for $698.40. The dollars went to the pool."
9. Open **Lend** and press **Read the pool**.
   You should see how many tenths of the pool are lent out, the one public number about it, and the borrow rate
   that follows from it.

When you are done, press **End the fall** on **Keep watch** so the next visitor starts at Venus's price, $400.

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

You should see `43 passing` and a table of the compute units each call uses. The tests run on a local FHEVM, so they
need no network and no wallet.

## Why

Tokenized stocks are on BNB Chain already, and the first thing a holder wants from them is dollars without selling.
Venus lends against TSLAB on mainnet today. On a public lending market anyone can read how many shares you pledged,
how much you owe and the exact price at which you get liquidated. For a stock position that is an invitation: others
can trade against your liquidation price, and everyone can see how large your position is.

It is worse for a stock than for a coin. The token trades around the clock, the exchange behind it does not, so for
most of the week the on-chain price has little trading behind it and is cheaper to move. A public liquidation price
tells whoever can move it exactly how far.

Privity hides the target, and its limits follow the exchange's hours: while the US market is closed less can be
borrowed (50% instead of 60%) and a loan must be further over before it is liquidated (80% instead of 70%). The
contract works out New York time, daylight saving and holidays from the block's clock
([`contracts/UsEquityCalendar.sol`](contracts/UsEquityCalendar.sol)), so nobody switches it.

In "privity of contract" only the parties to a contract have a say in it. Here only you are privy to your loan.

## How it works

```mermaid
flowchart LR
    T["Venus test TSLAB<br/>(ordinary token)"] -- wrap --> S["cTSLAB<br/>ERC-7984"]
    B(("Borrower")) -- "encrypted shares" --> M["PrivityMarket"]
    S -.-> B
    M -- "encrypted dollars<br/>(Zama cUSDCMock)" --> B
    L(("Lender")) -- "encrypted dollars" --> M
    O["Venus oracle"] -- "price" --> P["VenusPriceSource"]
    C["UsEquityCalendar"] -- "open or closed" --> P
    P -- "price and session" --> M
    K(("Keeper")) -- "bond + one question" --> M
    M -- "one bit, decrypted in public" --> K
```

- **Collateral** is a confidential tokenized stock: Venus's test TSLAB token wrapped into an ERC-7984 token
  (`ConfidentialWrapper`), so balances and transfer amounts are encrypted.
- **The price** is the one Venus's oracle reports for that token (`VenusPriceSource`). Nobody at Privity can set
  it.
- **The limits follow the exchange.** While the US stock market is open a borrower can take up to 60% of the value
  of their shares and is liquidated past 70%, Venus's own figures for TSLAB. While it is closed the borrowing limit
  is 50% and the liquidation limit 80%: new debt is held back while the price is thin, and a thin price has to
  move further before it costs anyone their shares. `UsEquityCalendar` decides which applies from the block's
  timestamp: 9:30 to 16:00 New York time, Monday to Friday, with the US daylight-saving rule and the exchange
  holidays through 2027.
- **Dollars** are Zama's confidential test dollar on BNB testnet (cUSDCMock). Lenders put them in a pool.
- **Borrowing, repaying and withdrawing** take encrypted amounts. A request that breaks a rule (past the borrowing
  limit, more than you have) moves zero instead of failing, so nobody can tell a refused request from a granted
  one. The ledger always records what the token reports as moved, never what was asked for.
- **A health check** asks one question about a loan: is it over the liquidation limit in force at the current price? The
  answer is one encrypted bit that anyone may decrypt. Whoever asks stakes a bond: it comes back with a reward if
  the answer is yes and is forfeited if it is no, so fishing for information about healthy loans costs money. A
  check is settled at the limit that was in force when it was asked.
- **Liquidation** takes shares worth the debt plus a 10% penalty and leaves the rest with the borrower. It is tested
  again under encryption when it settles, so a borrower who repaid in the meantime loses nothing.
- **Seized shares are sold.** A liquidation leaves the market holding shares where the pool held a loan. Anyone
  may buy them with confidential dollars at 3% under the current price, and the dollars go to the pool. The buyer
  names an encrypted amount and gets that, or all that is for sale if that is less, and pays for what they get; a
  buyer who cannot pay gets nothing. The penalty (10%) is larger than the discount, so at an unchanged price a sale
  brings in more than the debt that was written off, and the contract refuses to be deployed otherwise.
- **Borrowers pay interest** at a public yearly rate through a public index, the way Compound does it. The rate
  follows the one public figure about the pool: 2% plus 0.75% for each tenth lent out, and 6% more for each tenth
  past eight, so a nearly empty pool gets expensive. Each encrypted debt is stored as of the index at the borrower's last action and is multiplied
  up under encryption when the loan is next touched, so a debt grows without anyone seeing it.
- **Lenders are paid** on the share of the pool that is lent out. That share is encrypted, so the market reads one
  number about itself under encryption: tenths lent out, from 0 to 10, rounded down. Only that number is decrypted
  in public, and no more often than a set interval (a minute on this testnet, so visitors can try it). Lenders earn
  the borrow rate x tenths lent out x 90%; the other 10% stays in the pool as a buffer. Rounding down, and leaving
  interest that has not been added to a debt yet out of the count, keep what lenders are promised at or under what
  borrowers pay. A reading older than its lifetime stops paying until someone asks again.

## Prior work

[Ghostlend](https://github.com/Himess/ghostlend), second in the Builder Track of Season 3 of the Zama Developer
Program, showed on Sepolia that a confidential lending market can liquidate on one revealed bit, refuse requests
without reverting, and set its rates from a utilisation figure revealed once per epoch. Privity builds on those
ideas. What is its own: collateral that is a tokenized stock, with limits that follow the exchange's hours; a bond
that makes each question about a loan cost money; the sale of seized collateral under encryption; a pool figure that
is published only as tenths, rounded down; a guest wallet, so a visitor needs nothing installed; and one whole loan
recorded on BNB testnet transaction by transaction.

## Who can read what

| What                                                                                            | On-chain                    | Who can decrypt it                                                                                     |
| ----------------------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------ |
| A borrower's collateral and debt, and so their liquidation price                                | Encrypted                   | That borrower only. Not the pool owner, a lender or a keeper (steps 13 and 14 of the recorded run)     |
| A lender's balance in the pool                                                                  | Encrypted                   | That lender only                                                                                       |
| Token balances and transfer amounts (stock and dollars, ERC-7984)                               | Encrypted                   | The holder only                                                                                        |
| The amount in any request (deposit, borrow, repay, withdraw, buy)                               | Encrypted                   | The sender only. Events name who acted and carry no amounts                                            |
| Whether a request was granted or refused                                                        | Not visible                 | The sender, by reading their own numbers afterwards                                                    |
| "Is this loan over its limit?"                                                                  | One encrypted bit per check | Everyone, and only after someone staked a bond to ask                                                  |
| How much of the pool is lent out                                                                | Computed under encryption   | Everyone, as tenths rounded down, at most once per interval                                            |
| The sum of all debts                                                                            | Encrypted                   | Nobody. The contract computes on it                                                                    |
| Running totals of liquidations and sales                                                        | Encrypted                   | The pool owner only. An owner who reads them after every liquidation can work out the size of each one |
| How many seized shares are for sale                                                             | Encrypted                   | A buyer learns how many they bought, which is all of it when they ask for more than there is           |
| That an address has a position; the share price; whether the US market is open; rules and rates | Public                      | Everyone                                                                                               |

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

| Claim                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Where it ran                                                                                   | Proof                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| A full loan with real confidential tokens, at Venus's price of $400: supply, deposit 11 shares, borrow $1,900, a reading of the pool (1 tenth lent out, borrowers pay 2.75%, lenders earn 0.24%), a refused over-limit borrow, repay, borrow again, withdraw a share, a health check that answers "no", a 45% price drill, a health check that answers "yes", a liquidation that takes just over 9.5 of 10 shares and returns the rest, a buyer who asks for 50 seized shares and gets the 9.5 for sale for $2,027, and a lender who then withdraws everything, $10,000 plus interest | BNB Smart Chain testnet (chain 97), through Zama's live relayer                                | [`docs/testnet-loan.json`](docs/testnet-loan.json): every transaction hash, gas used and timings           |
| Neither an unrelated wallet nor the pool's own owner, lender and keeper can decrypt the borrower's debt                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | BNB Smart Chain testnet                                                                        | Same file, steps 13 and 14: the relayer answers "not authorized to decrypt"                                |
| The price comes from Venus's oracle and the session from the on-chain calendar                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | BNB Smart Chain testnet                                                                        | Same file, step 5: the price, whether the US market was open, and the limits in force when the run started |
| 43 tests, including a forged health answer, a forged pool reading, an expired check, a stale price, a loan that interest alone pushes over its limit, a pool that cannot cover a loan, a buyer who cannot pay, a lender paid in full after a liquidation and a sale, the limits by day and by night, and the calendar checked against the New York time zone at 4,000 moments                                                                                                                                                                                                         | Local FHEVM                                                                                    | `npm test`                                                                                                 |
| A refused borrow and a granted one use the same encrypted compute and emit the same events                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Local FHEVM                                                                                    | The test "a refused borrow costs the same and logs the same as a granted one"                              |
| 96% of contract lines are covered by the tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Local FHEVM                                                                                    | `npm run test:coverage`                                                                                    |
| Every call fits Zama's compute limits; the heaviest, reading the pool, uses 6.1 of the 20 million units allowed, a borrow 5.1 and a purchase of seized shares 4.1                                                                                                                                                                                                                                                                                                                                                                                                                     | Local FHEVM                                                                                    | `npm test` prints the table                                                                                |
| The source of all four deployed contracts is published and matches the deployed bytecode                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | BscScan and Sourcify                                                                           | The address links below; `npm run verify:testnet` repeats it                                               |
| The web app, with a wallet made in the browser: take test shares from Venus's faucet and wrap them, reveal, deposit 10, borrow $2,000 (loan to value 50.0%, liquidated below $285.71 with the US market open), a $500 borrow past the limit that moves nothing, a 40% price drill to $240, a health check and a liquidation that leaves 0.83 shares, 3 seized shares bought for $698.40, and a reading of the pool                                                                                                                                                                    | BNB Smart Chain testnet, by hand on Dec 23 2026, from a local copy of the build that is hosted | [`docs/web-run.json`](docs/web-run.json): the fifteen transactions of that pass, from the guest wallet     |

Contracts on BNB Smart Chain testnet ([`docs/deployment.json`](docs/deployment.json)), each with verified source:

| Contract                                                                                                                                                                                               | Address                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Market                                                                                                                                                                                                 | [`0x64dc3fa6d1c71dbb12b723627144478be71f5831`](https://testnet.bscscan.com/address/0x64dc3fa6d1c71dbb12b723627144478be71f5831#code) |
| Confidential stock (cTSLAB)                                                                                                                                                                            | [`0x2c466b554d75661ae0673f216732555306965845`](https://testnet.bscscan.com/address/0x2c466b554d75661ae0673f216732555306965845#code) |
| Price source (reads Venus's oracle)                                                                                                                                                                    | [`0x3b8df8aee506dc00d48e3ebd2c77062c09ca9c44`](https://testnet.bscscan.com/address/0x3b8df8aee506dc00d48e3ebd2c77062c09ca9c44#code) |
| US market calendar                                                                                                                                                                                     | [`0x9aaa461d6b7b07829946ea91db5808f4d4d17717`](https://testnet.bscscan.com/address/0x9aaa461d6b7b07829946ea91db5808f4d4d17717#code) |
| Test stock it wraps (Venus's TSLAB, not ours; anyone can take some from its `faucet`)                                                                                                                  | [`0x10d63B1203E5A0719AbbE927C8BFc87135b2F129`](https://testnet.bscscan.com/address/0x10d63B1203E5A0719AbbE927C8BFc87135b2F129)      |
| Price oracle (Venus's, not ours)                                                                                                                                                                       | [`0x3cD69251D04A28d887Ac14cbe2E14c52F3D57823`](https://testnet.bscscan.com/address/0x3cD69251D04A28d887Ac14cbe2E14c52F3D57823)      |
| Confidential dollar (Zama's cUSDCMock, not ours; listed in Zama's [token list for BNB testnet](https://raw.githubusercontent.com/zama-ai/protocol-registry/main/tokenlist/bsc_testnet.tokenlist.json)) | [`0xbD875FBC6048461f703691793049Da082CeF9e78`](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78)      |

## What mainnet needs

The pieces this market stands on exist on BNB Smart Chain mainnet today, read from the chain on Dec 23 2026:

| Piece                  | Testnet (used here)                                                  | Mainnet                                                                                                                                                                                                  |
| ---------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The stock token        | Venus's test TSLAB, `0x10d6…F129`                                    | TSLAB ("Tesla, Inc."), [`0x5b1910eAaD6450E50f816082Aa078C41F10C292f`](https://bscscan.com/address/0x5b1910eAaD6450E50f816082Aa078C41F10C292f), about 42,900 tokens in existence                          |
| The price              | Venus's testnet oracle, `0x3cD6…7823`: $400, set by Venus governance | Venus's ResilientOracle, [`0x6592b5DE802159F3E74B2486b091D11a8256ab8A`](https://bscscan.com/address/0x6592b5DE802159F3E74B2486b091D11a8256ab8A): `getPrice(TSLAB)` returned $392.87 at block 141,070,203 |
| The limits             | 60% / 70% / 10% penalty while the US market is open                  | The same three figures Venus set for TSLAB in VIP-633                                                                                                                                                    |
| The Zama configuration | `ZamaMultiChainConfig`, BNB testnet                                  | The same contract covers BNB mainnet                                                                                                                                                                     |

`VenusPriceSource` takes the oracle and the token as constructor arguments and calls the same `getPrice(address)`
on both networks, so moving to mainnet changes two addresses and turns the price drills off (the last constructor
argument). What is still missing is listed next.

## Not done yet

- **The testnet price does not move.** Venus fixes its testnet TSLAB price by governance ($400 on Dec 23 2026). So
  the price source lets anyone make the price fall by up to 60% for 15 minutes (`simulateFall`), so a visitor can
  watch a liquidation. That switch is a constructor flag and would be off on mainnet.
- **The price source trusts Venus for freshness.** Venus's `getPrice` returns no timestamp; when its feed is stale
  it reverts, and the market then treats the price as unusable and refuses to borrow against it or liquidate on
  it. Privity adds no second oracle of its own.
- **The calendar is a fixed list.** Exchange holidays are stored through 2027 and cannot be added to; a later year
  needs a new calendar and price source. Days that close early (1 pm) count as full sessions, and an unscheduled
  closure of the exchange is not seen at all.
- **The wider night limit is a risk lenders carry.** While the exchange is closed a loan can reach 80% before it is
  liquidated. With the 10% penalty that still leaves room (88% of the collateral), but less than by day.
- **Not on mainnet.** It needs the real TSLAB token wrapped as a confidential token and a confidential dollar on BNB
  mainnet to lend.
- **Seized shares sell at a fixed discount, when someone buys them.** Until then the pool holds shares where it
  held a loan, and if the price keeps falling before a buyer comes, a sale can bring in less than the debt. There
  is no auction that deepens the discount over time.
- **A buyer of seized shares learns how many they got.** Someone who buys everything for sale after each
  liquidation can work out the size of each liquidated loan. Loans that are not liquidated are never exposed this
  way.
- **The borrow rate moves only when someone reads the pool.** It follows the last public reading (tenths lent out,
  rounded down), not the pool's true state, and the 10% kept back from lenders cannot be withdrawn by anyone in
  this version.
- **The pool can be read once a minute on this testnet.** Each reading publishes one number from 0 to 10; a real
  market would allow it far less often, so that single loans cannot be followed through it.
- **No audit.** The contracts have tests and nothing more.
- **No X thread yet.**

## How this meets the brief

Zama's submission requirements for Season 6, in Zama's words.

| Requirement                                                                                    | Where it is met                                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "A functioning application built on the Zama Protocol and deployed on BNB Smart Chain testnet" | The contracts above (chain 97) and [privityhq.vercel.app/app](https://privityhq.vercel.app/app)                                                                                     |
| "Smart contract and frontend code base"                                                        | [`contracts/`](contracts), [`test/`](test), [`scripts/`](scripts) and [`web/`](web) in this repository                                                                              |
| "Working demo deployed on a website"                                                           | [privityhq.vercel.app](https://privityhq.vercel.app)                                                                                                                                |
| "Clear, well-structured project documentation"                                                 | This README, and the comments in [`contracts/PrivityMarket.sol`](contracts/PrivityMarket.sol)                                                                                       |
| "A 3-minute video demo pitching the project"                                                   | [youtu.be/7CyMXt0XY3Y](https://youtu.be/7CyMXt0XY3Y), 2 minutes 36 seconds, recorded on the first deployment; its script is in [`docs/video/NARRATION.md`](docs/video/NARRATION.md) |
| "A thread or article published on X introducing your project"                                  | Not published yet                                                                                                                                                                   |

## Run it

```sh
npm install
npm run compile
npm test                # 43 tests on a local FHEVM
npm run test:coverage   # the same tests, with a coverage table
npm run lint            # ESLint and Prettier
```

GitHub runs install, compile, test and lint on every push ([`.github/workflows/test.yml`](.github/workflows/test.yml)).

The rest needs a wallet with a little test BNB (a full run costs about 0.003) or an API key, and is optional:

```sh
DEPLOYER_KEY=0x... npm run loan:testnet            # repeats the recorded loan on the deployed contracts
DEPLOYER_KEY=0x... npm run loan:testnet -- --fresh # deploys new contracts first
ETHERSCAN_API_KEY=... npm run verify:testnet       # publishes their source on BscScan and Sourcify
```

The terms the market is deployed with (the limits by day and by night, the rate curve, the discount) and the
addresses of Venus's token and oracle are in [`scripts/lib/terms.ts`](scripts/lib/terms.ts); the exchange holidays
are in [`scripts/us-holidays.ts`](scripts/us-holidays.ts).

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
