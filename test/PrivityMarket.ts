import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import { parseEther } from 'viem';

const SHARES = 1_000_000n; // one share of the confidential stock, 6 decimals
const DOLLARS = 1_000_000n; // one confidential dollar, 6 decimals
const PRICE = 100_000_000n; // one dollar of price, 8 decimals
const WHOLE_STOCK = 10n ** 18n; // one share of the ordinary stock token, 18 decimals
const FOREVER = 2n ** 48n - 1n;

const BOND = parseEther('0.001');
const REWARD = parseEther('0.0005');
const PRICE_AGE = 3600;
const CHECK_WINDOW = 600;

const DAY = 24 * 60 * 60;
/** A fifth of a year. The local decryption helper signs permits that last a year, so the tests, which share one
 * chain, keep their jumps in time well under that in total. */
const FIFTH = 73 * DAY;
const READING_GAP = 3600;
/** Seized shares are sold 3% under the price. */
const SALE = { saleDiscountBps: 300 };
/** The older tests run without interest, so their amounts are exact. */
/** A flat rate: nothing is added as more of the pool is lent out. */
const FLAT = { slopeBps: 0, kinkBand: 10, jumpBps: 0 };
const NO_INTEREST = { baseRateBps: 0, ...FLAT, reserveBps: 0, readingGap: READING_GAP, readingLife: 7 * DAY, ...SALE };
/** Borrowers pay 8% a year; a tenth of it stays in the pool as a buffer. */
const INTEREST = {
  baseRateBps: 800,
  ...FLAT,
  reserveBps: 1000,
  readingGap: READING_GAP,
  readingLife: 400 * DAY,
  ...SALE,
};

/** Exchange open: borrow to 50%, liquidated past 60%. Closed: borrow to 40%, liquidated past 75%. 5% penalty. */
const LIMITS = {
  maxLtvBps: 5000,
  liquidationLtvBps: 6000,
  closedMaxLtvBps: 4000,
  closedLiquidationLtvBps: 7500,
  penaltyBps: 500,
};

type Address = `0x${string}`;

void describe('PrivityMarket', async function () {
  const connection = await network.create();
  const { fhevm, viem, networkHelpers } = connection;
  const [owner, alice, keeper, lender, stranger] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();

  // 50% to borrow, 60% to be liquidated, 5% penalty, one share costs $450.
  // The lender has put $50,000 in the pool; Alice holds 100 shares and no dollars.
  async function deploy(terms = NO_INTEREST, limits = LIMITS) {
    const tsla = await viem.deployContract('MockERC20', ['Tesla (Mock)', 'TSLAMock', 18]);
    const usdc = await viem.deployContract('MockERC20', ['USD Coin (Mock)', 'USDCMock', 6]);
    const stock = await viem.deployContract('ConfidentialWrapper', [tsla.address, 'Confidential Tesla', 'cTSLAMock']);
    const dollar = await viem.deployContract('ConfidentialWrapper', [usdc.address, 'Confidential USDC', 'cUSDCMock']);
    const source = await viem.deployContract('ManualPriceSource', [450n * PRICE]);
    const market = await viem.deployContract('PrivityMarket', [
      stock.address,
      dollar.address,
      source.address,
      limits,
      PRICE_AGE,
      CHECK_WINDOW,
      BOND,
      REWARD,
      terms,
    ]);

    await usdc.write.mint([lender.account.address, 60_000n * DOLLARS]);
    await usdc.write.approve([dollar.address, 60_000n * DOLLARS], { account: lender.account });
    await dollar.write.wrap([lender.account.address, 60_000n * DOLLARS], { account: lender.account });
    await dollar.write.setOperator([market.address, Number(FOREVER)], { account: lender.account });
    await market.write.supply(await encrypted(market.address, lender.account.address, 50_000n * DOLLARS), {
      account: lender.account,
    });

    await tsla.write.mint([alice.account.address, 100n * WHOLE_STOCK]);
    await tsla.write.approve([stock.address, 100n * WHOLE_STOCK], { account: alice.account });
    await stock.write.wrap([alice.account.address, 100n * WHOLE_STOCK], { account: alice.account });
    await stock.write.setOperator([market.address, Number(FOREVER)], { account: alice.account });
    await dollar.write.setOperator([market.address, Number(FOREVER)], { account: alice.account });

    return { stock, dollar, source, market };
  }
  type World = Awaited<ReturnType<typeof deploy>>;

  async function encrypted(contract: Address, user: Address, value: bigint) {
    const e = await fhevm.helpers.encryptUint64({ value, contractAddress: contract, userAddress: user });
    return [e.externalEuint64, e.inputProof] as const;
  }

  function read(euint64: Address, contractAddress: Address, userAddress: Address) {
    return fhevm.helpers.decryptUint64({ euint64, contractAddress, userAddress });
  }

  async function position(w: World, user: Address = alice.account.address) {
    const [collateral, debt] = await w.market.read.positionOf([user]);
    return {
      collateral: await read(collateral, w.market.address, user),
      debt: await read(debt, w.market.address, user),
    };
  }

  async function balance(token: World['stock'], user: Address) {
    return read(await token.read.confidentialBalanceOf([user]), token.address, user);
  }

  type Action = 'deposit' | 'borrow' | 'repay' | 'withdraw';
  async function act(w: World, action: Action, amount: bigint, who = alice) {
    const args = await encrypted(w.market.address, who.account.address, amount);
    const hash = await w.market.write[action](args, { account: who.account });
    await publicClient.waitForTransactionReceipt({ hash });
    return hash;
  }

  /** Alice pledges 10 shares (worth $4,500) and borrows. */
  async function openLoan(w: World, dollars: bigint) {
    await act(w, 'deposit', 10n * SHARES);
    await act(w, 'borrow', dollars * DOLLARS);
  }

  async function openCheck(w: World, borrower: Address = alice.account.address) {
    const hash = await w.market.write.checkHealth([borrower], { account: keeper.account, value: BOND });
    await publicClient.waitForTransactionReceipt({ hash });
    const [handle] = await w.market.read.openCheck([borrower]);
    const { clearValue, checkSignaturesArgs } = await fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: handle });
    return { hash, crossed: clearValue, proof: checkSignaturesArgs.decryptionProof };
  }

  void it('moves real tokens: collateral in, dollars out, and only the borrower can read the position', async function () {
    const w = await deploy();
    await openLoan(w, 2000n); // the limit is $2,250

    assert.deepEqual(await position(w), { collateral: 10n * SHARES, debt: 2000n * DOLLARS });
    assert.equal(await balance(w.stock, alice.account.address), 90n * SHARES);
    assert.equal(await balance(w.dollar, alice.account.address), 2000n * DOLLARS);

    const [, debt] = await w.market.read.positionOf([alice.account.address]);
    await assert.rejects(read(debt, w.market.address, stranger.account.address));
  });

  void it('lends nothing past the limit, without reverting', async function () {
    const w = await deploy();
    await openLoan(w, 2000n);

    const hash = await act(w, 'borrow', 500n * DOLLARS);
    assert.equal((await publicClient.getTransactionReceipt({ hash })).status, 'success');

    assert.equal((await position(w)).debt, 2000n * DOLLARS);
    assert.equal(await balance(w.dollar, alice.account.address), 2000n * DOLLARS);
  });

  void it('records what the token moved, not what was asked: a deposit larger than the balance adds nothing', async function () {
    const w = await deploy();
    await act(w, 'deposit', 500n * SHARES); // Alice only has 100

    assert.equal((await position(w)).collateral, 0n);
    assert.equal(await balance(w.stock, alice.account.address), 100n * SHARES);
  });

  void it('lends nothing when the pool cannot cover the request, and the debt does not grow', async function () {
    const w = await deploy();
    await act(w, 'deposit', 100n * SHARES); // worth $45,000: the limit is $22,500
    await w.market.write.withdrawSupply(await encrypted(w.market.address, lender.account.address, 45_000n * DOLLARS), {
      account: lender.account,
    }); // $5,000 left in the pool

    await act(w, 'borrow', 6000n * DOLLARS);

    assert.equal((await position(w)).debt, 0n);
  });

  void it('repays, never taking more than the debt', async function () {
    const w = await deploy();
    await openLoan(w, 2000n);

    await act(w, 'repay', 500n * DOLLARS);
    assert.equal((await position(w)).debt, 1500n * DOLLARS);

    await act(w, 'repay', 1800n * DOLLARS); // more than the debt, and more than she holds
    assert.equal((await position(w)).debt, 0n);
    assert.equal(await balance(w.dollar, alice.account.address), 0n);
  });

  void it('lets collateral out only while the rest still covers the debt', async function () {
    const w = await deploy();
    await openLoan(w, 2000n); // $2,000 needs 8.89 shares at $450 and 50%

    await act(w, 'withdraw', 1n * SHARES);
    assert.equal((await position(w)).collateral, 9n * SHARES);

    await act(w, 'withdraw', 1n * SHARES); // 8 shares would not cover it
    assert.equal((await position(w)).collateral, 9n * SHARES);

    await act(w, 'withdraw', 50n * SHARES); // more than she has in
    assert.equal((await position(w)).collateral, 9n * SHARES);

    await act(w, 'repay', 2000n * DOLLARS);
    await act(w, 'withdraw', 9n * SHARES);
    assert.deepEqual(await position(w), { collateral: 0n, debt: 0n });
    assert.equal(await balance(w.stock, alice.account.address), 100n * SHARES);
  });

  void it('a health check on a safe loan reveals only "not crossed" and costs the asker the bond', async function () {
    const w = await deploy();
    await openLoan(w, 2000n); // liquidation starts above $2,700

    const check = await openCheck(w);
    assert.equal(check.crossed, false);
    await w.market.write.resolveHealth([alice.account.address, false, check.proof], { account: keeper.account });

    assert.deepEqual(await position(w), { collateral: 10n * SHARES, debt: 2000n * DOLLARS });
    assert.equal(await w.market.read.keeperPot(), BOND);
  });

  void it('after a price fall, one public bit liquidates: debt plus 5% is taken in shares, the rest stays hers', async function () {
    const w = await deploy();
    await openLoan(w, 2000n);
    await w.market.write.fundKeeperPot({ value: REWARD });

    await w.source.write.setPrice([300n * PRICE]); // 10 shares are worth $3,000: liquidation above $1,800
    const check = await openCheck(w);
    assert.equal(check.crossed, true);

    const before = await publicClient.getBalance({ address: keeper.account.address });
    await w.market.write.resolveHealth([alice.account.address, true, check.proof], { account: stranger.account });
    const after = await publicClient.getBalance({ address: keeper.account.address });

    // $2,000 + 5% = $2,100 = 7 shares at $300.
    assert.deepEqual(await position(w), { collateral: 3n * SHARES, debt: 0n });
    assert.equal(after - before, BOND + REWARD);
    assert.equal(await w.market.read.keeperPot(), 0n);

    const [seized, writtenOff] = await w.market.read.liquidationTotals();
    assert.equal(await read(seized, w.market.address, owner.account.address), 7n * SHARES);
    assert.equal(await read(writtenOff, w.market.address, owner.account.address), 2000n * DOLLARS);
    await assert.rejects(read(seized, w.market.address, keeper.account.address));

    // What is left is hers to take back.
    await act(w, 'withdraw', 3n * SHARES);
    assert.equal(await balance(w.stock, alice.account.address), 93n * SHARES);
  });

  void it('takes all the collateral, and no more, when it is worth less than the debt plus penalty', async function () {
    const w = await deploy();
    await openLoan(w, 2000n);

    await w.source.write.setPrice([200n * PRICE]); // 10 shares are worth $2,000; $2,100 is wanted
    const check = await openCheck(w);
    await w.market.write.resolveHealth([alice.account.address, true, check.proof], { account: keeper.account });

    assert.deepEqual(await position(w), { collateral: 0n, debt: 0n });
  });

  void it('a borrower who repays between the check and its settlement keeps everything', async function () {
    const w = await deploy();
    await openLoan(w, 2000n);

    await w.source.write.setPrice([300n * PRICE]);
    const check = await openCheck(w);
    assert.equal(check.crossed, true);

    await act(w, 'repay', 500n * DOLLARS); // $1,500 against a limit of $1,800
    await w.market.write.resolveHealth([alice.account.address, true, check.proof], { account: keeper.account });

    assert.deepEqual(await position(w), { collateral: 10n * SHARES, debt: 1500n * DOLLARS });
  });

  void it('refuses a made-up answer, a wrong bond and a second check while one is open', async function () {
    const w = await deploy();
    await openLoan(w, 2000n);

    await assert.rejects(
      w.market.write.checkHealth([alice.account.address], { account: keeper.account, value: BOND - 1n }),
      /WrongBond/,
    );
    const check = await openCheck(w);
    await assert.rejects(
      w.market.write.resolveHealth([alice.account.address, true, check.proof], { account: keeper.account }),
    );
    await assert.rejects(
      w.market.write.checkHealth([alice.account.address], { account: stranger.account, value: BOND }),
      /CheckStillOpen/,
    );
  });

  void it('a check that is not settled in time expires and its bond is forfeited', async function () {
    const w = await deploy();
    await openLoan(w, 2000n);

    const stale = await openCheck(w);
    await networkHelpers.time.increase(CHECK_WINDOW + 1);
    await assert.rejects(
      w.market.write.resolveHealth([alice.account.address, false, stale.proof], { account: keeper.account }),
      /CheckExpired/,
    );

    await openCheck(w);
    assert.equal(await w.market.read.keeperPot(), BOND);
  });

  void it('stops lending on a stale price, but a borrower without debt can still take collateral back', async function () {
    const w = await deploy();
    await act(w, 'deposit', 10n * SHARES);
    await networkHelpers.time.increase(PRICE_AGE + 1);

    await assert.rejects(act(w, 'borrow', 100n * DOLLARS), /PriceUnavailable/);
    await assert.rejects(
      w.market.write.checkHealth([alice.account.address], { account: keeper.account, value: BOND }),
      /PriceUnavailable/,
    );

    await act(w, 'withdraw', 10n * SHARES);
    assert.equal(await balance(w.stock, alice.account.address), 100n * SHARES);
  });

  void it('a lender takes dollars back out, never more than they put in', async function () {
    const w = await deploy();
    const who = lender.account.address;

    await w.market.write.withdrawSupply(await encrypted(w.market.address, who, 80_000n * DOLLARS), {
      account: lender.account,
    });

    assert.equal(await read(await w.market.read.suppliedOf([who]), w.market.address, who), 0n);
    assert.equal(await balance(w.dollar, who), 60_000n * DOLLARS);
  });

  /** Whether `value` is `dollars`, or up to a cent above it (a few seconds of interest). */
  function about(value: bigint, dollars: number) {
    const floor = BigInt(Math.round(dollars * 1e6));
    return value >= floor && value <= floor + 10_000n;
  }

  async function supplied(w: World, who: Address = lender.account.address) {
    return read(await w.market.read.suppliedOf([who]), w.market.address, who);
  }

  /** Asks how much of the pool is lent out and settles the public answer. Returns the answer. */
  async function readUtilisation(w: World) {
    const hash = await w.market.write.readUtilisation({ account: stranger.account });
    await publicClient.waitForTransactionReceipt({ hash });
    const [handle] = await w.market.read.pendingReading();
    const { clearValue, checkSignaturesArgs } = await fhevm.helpers.decryptPublicUint8WithSignatures({
      euint8: handle,
    });
    const band = clearValue;
    await w.market.write.settleUtilisation([band, checkSignaturesArgs.decryptionProof], { account: stranger.account });
    return { hash, band, proof: checkSignaturesArgs.decryptionProof };
  }

  /** Alice pledges all 100 shares (limit $22,500) and borrows $20,000 of the $50,000 pool: 40% lent out. */
  async function openBigLoan(w: World) {
    await act(w, 'deposit', 100n * SHARES);
    await act(w, 'borrow', 20_000n * DOLLARS);
  }

  void it('debt grows at the public rate: $2,000 at 8% a year is $2,032 after a fifth of a year, and can be repaid in full', async function () {
    const w = await deploy(INTEREST);
    await openLoan(w, 2000n);

    await networkHelpers.time.increase(FIFTH);
    await act(w, 'repay', 0n); // touching the loan brings the stored debt up to date
    assert.ok(about((await position(w)).debt, 2032), String((await position(w)).debt));

    // She was lent $2,000, so she needs $32 and a bit from elsewhere to clear it.
    const usdc = await viem.getContractAt('MockERC20', await w.dollar.read.underlying());
    await usdc.write.mint([alice.account.address, 200n * DOLLARS]);
    await usdc.write.approve([w.dollar.address, 200n * DOLLARS], { account: alice.account });
    await w.dollar.write.wrap([alice.account.address, 200n * DOLLARS], { account: alice.account });
    await act(w, 'repay', 5000n * DOLLARS);

    assert.equal((await position(w)).debt, 0n);
    const left = await balance(w.dollar, alice.account.address);
    assert.ok(left < 168n * DOLLARS && left > 167n * DOLLARS, String(left));
  });

  void it('interest alone can take a loan over its limit, and then it is liquidated', async function () {
    const w = await deploy({ ...INTEREST, baseRateBps: 10_000 }); // 100% a year, to keep the wait short
    await openLoan(w, 2250n); // at the 50% limit; 60% is $2,700
    await w.market.write.fundKeeperPot({ value: REWARD });

    await networkHelpers.time.increase(80 * DAY); // $2,250 at 100% for 80 days is $2,743
    await w.source.write.setPrice([450n * PRICE]); // same price, fresh
    const check = await openCheck(w);
    assert.equal(check.crossed, true);
    await w.market.write.resolveHealth([alice.account.address, true, check.proof], { account: keeper.account });

    const after = await position(w);
    assert.equal(after.debt, 0n);
    // $2,743 plus 5% at $450 a share is 6.40 shares.
    assert.ok(after.collateral > 3_590_000n && after.collateral < 3_610_000n, String(after.collateral));
  });

  void it('lenders earn nothing until the pool is read, then earn on the lent-out share, rounded down', async function () {
    const w = await deploy(INTEREST);
    await openBigLoan(w);
    assert.equal(await w.market.read.supplyRateBps(), 0n);

    const reading = await readUtilisation(w);
    assert.equal(reading.band, 4); // $20,000 of $50,000
    assert.equal(await w.market.read.utilisationBand(), 4);
    assert.equal(await w.market.read.supplyRateBps(), 288n); // 8% x 40% x 90%

    await networkHelpers.time.increase(FIFTH);
    await w.market.write.supply(await encrypted(w.market.address, lender.account.address, 0n), {
      account: lender.account,
    });
    assert.ok(about(await supplied(w), 50_288), String(await supplied(w))); // $50,000 at 2.88% for a fifth of a year

    await act(w, 'repay', 0n);
    assert.ok(about((await position(w)).debt, 20_320), String((await position(w)).debt)); // $20,000 at 8%
  });

  void it('the pool can pay every lender in full once borrowers repay, with the buffer left over', async function () {
    const w = await deploy(INTEREST);
    await openBigLoan(w);
    await readUtilisation(w);
    await networkHelpers.time.increase(FIFTH / 2); // a tenth of a year

    const usdc = await viem.getContractAt('MockERC20', await w.dollar.read.underlying());
    await usdc.write.mint([alice.account.address, 2000n * DOLLARS]);
    await usdc.write.approve([w.dollar.address, 2000n * DOLLARS], { account: alice.account });
    await w.dollar.write.wrap([alice.account.address, 2000n * DOLLARS], { account: alice.account });
    await act(w, 'repay', 30_000n * DOLLARS);
    assert.equal((await position(w)).debt, 0n);

    await w.market.write.withdrawSupply(await encrypted(w.market.address, lender.account.address, 90_000n * DOLLARS), {
      account: lender.account,
    });
    assert.equal(await supplied(w), 0n);
    // $10,000 never supplied, plus $50,000 and $144 of interest. The borrower paid $160; $16 stays in the pool.
    const got = await balance(w.dollar, lender.account.address);
    assert.ok(about(got, 60_144), String(got));
  });

  void it('a reading cannot be repeated inside the gap, and a made-up answer is refused', async function () {
    const w = await deploy(INTEREST);
    await openBigLoan(w);

    await assert.rejects(w.market.write.settleUtilisation([4, '0x'], { account: stranger.account }));
    const hash = await w.market.write.readUtilisation({ account: stranger.account });
    await publicClient.waitForTransactionReceipt({ hash });
    await assert.rejects(w.market.write.readUtilisation({ account: stranger.account }));

    const [handle] = await w.market.read.pendingReading();
    const { checkSignaturesArgs } = await fhevm.helpers.decryptPublicUint8WithSignatures({ euint8: handle });
    await assert.rejects(
      w.market.write.settleUtilisation([9, checkSignaturesArgs.decryptionProof], { account: stranger.account }),
    );
    await w.market.write.settleUtilisation([4, checkSignaturesArgs.decryptionProof], { account: stranger.account });

    await networkHelpers.time.increase(READING_GAP + 1);
    await act(w, 'repay', 10_000n * DOLLARS); // $10,000 and a little interest of $50,000 and a little
    assert.equal((await readUtilisation(w)).band, 2);
  });

  void it('a reading that nobody renews stops paying lenders when it runs out', async function () {
    const w = await deploy({ ...INTEREST, readingLife: 7 * DAY });
    await openBigLoan(w);
    await readUtilisation(w);

    await networkHelpers.time.increase(14 * DAY);
    assert.equal(await w.market.read.supplyRateBps(), 0n);
    await w.market.write.supply(await encrypted(w.market.address, lender.account.address, 0n), {
      account: lender.account,
    });
    // Seven days at 2.88% on $50,000 is $27.62; fourteen days would be $55.23.
    const earned = (await supplied(w)) - 50_000n * DOLLARS;
    assert.ok(earned > 27_600_000n && earned < 27_630_000n, String(earned));
  });

  void it('an empty pool and a pool with no loans both read as nothing lent out', async function () {
    const w = await deploy(INTEREST);
    assert.equal((await readUtilisation(w)).band, 0);
    assert.equal(await w.market.read.supplyRateBps(), 0n);
  });

  /** Alice's $2,000 loan is liquidated at $300 a share: 7 of her 10 shares are taken. */
  async function liquidate(w: World) {
    await openLoan(w, 2000n);
    await w.source.write.setPrice([300n * PRICE]);
    const check = await openCheck(w);
    await w.market.write.resolveHealth([alice.account.address, true, check.proof], { account: keeper.account });
  }

  /** Gives `who` confidential dollars and lets the market move them. */
  async function fund(w: World, who: typeof stranger, dollars: bigint) {
    const usdc = await viem.getContractAt('MockERC20', await w.dollar.read.underlying());
    await usdc.write.mint([who.account.address, dollars * DOLLARS]);
    await usdc.write.approve([w.dollar.address, dollars * DOLLARS], { account: who.account });
    await w.dollar.write.wrap([who.account.address, dollars * DOLLARS], { account: who.account });
    await w.dollar.write.setOperator([w.market.address, Number(FOREVER)], { account: who.account });
  }

  async function buy(w: World, shares: bigint, who = stranger) {
    const hash = await w.market.write.buySeized(await encrypted(w.market.address, who.account.address, shares), {
      account: who.account,
    });
    await publicClient.waitForTransactionReceipt({ hash });
    return hash;
  }

  async function saleTotals(w: World) {
    const [forSale, proceeds] = await w.market.read.saleTotals();
    return {
      forSale: await read(forSale, w.market.address, owner.account.address),
      proceeds: await read(proceeds, w.market.address, owner.account.address),
    };
  }

  void it('seized shares are sold 3% under the price, and the dollars go to the pool', async function () {
    const w = await deploy();
    await liquidate(w);
    await fund(w, stranger, 5000n);
    assert.deepEqual(await w.market.read.salePrice(), [291n * PRICE, true]); // $300 less 3%

    await buy(w, 3n * SHARES);

    assert.equal(await balance(w.stock, stranger.account.address), 3n * SHARES);
    assert.equal(await balance(w.dollar, stranger.account.address), (5000n - 873n) * DOLLARS); // 3 x $291
    assert.deepEqual(await saleTotals(w), { forSale: 4n * SHARES, proceeds: 873n * DOLLARS });

    const [forSale] = await w.market.read.saleTotals();
    await assert.rejects(read(forSale, w.market.address, stranger.account.address));
  });

  void it('a buyer who asks for more than is for sale gets what is there, and the pool ends up whole', async function () {
    const w = await deploy();
    await liquidate(w);
    await fund(w, stranger, 5000n);

    await buy(w, 50n * SHARES); // only 7 are for sale

    assert.equal(await balance(w.stock, stranger.account.address), 7n * SHARES);
    assert.equal(await balance(w.dollar, stranger.account.address), (5000n - 2037n) * DOLLARS); // 7 x $291
    // $2,000 was written off and $2,037 came in.
    assert.deepEqual(await saleTotals(w), { forSale: 0n, proceeds: 2037n * DOLLARS });

    // Before the sale the pool held $48,000 against the $50,000 the lender put in. Now it can pay in full.
    await w.market.write.withdrawSupply(await encrypted(w.market.address, lender.account.address, 50_000n * DOLLARS), {
      account: lender.account,
    });
    assert.equal(await supplied(w), 0n);
    assert.equal(await balance(w.dollar, lender.account.address), 60_000n * DOLLARS);
  });

  void it('a buyer who cannot pay gets nothing and pays nothing, and so does anyone when nothing is for sale', async function () {
    const w = await deploy();
    await fund(w, stranger, 500n);

    const hash = await buy(w, 1n * SHARES); // no liquidation has happened
    assert.equal((await publicClient.getTransactionReceipt({ hash })).status, 'success');
    assert.equal(await balance(w.dollar, stranger.account.address), 500n * DOLLARS);

    await liquidate(w);
    await buy(w, 3n * SHARES); // $873, and the buyer holds $500

    assert.equal(await balance(w.dollar, stranger.account.address), 500n * DOLLARS);
    assert.deepEqual(await saleTotals(w), { forSale: 7n * SHARES, proceeds: 0n });

    await buy(w, 1n * SHARES); // $291: this one they can pay
    assert.equal(await balance(w.stock, stranger.account.address), 1n * SHARES);
    assert.equal(await balance(w.dollar, stranger.account.address), 209n * DOLLARS);
  });

  void it('sells nothing on a stale price, and cannot be deployed with a discount the penalty does not cover', async function () {
    const w = await deploy();
    await liquidate(w);
    await fund(w, stranger, 5000n);
    await networkHelpers.time.increase(PRICE_AGE + 1);
    await assert.rejects(buy(w, 1n * SHARES), /PriceUnavailable/);

    // A 5% penalty covers a discount of up to 4.76%.
    await assert.rejects(deploy({ ...NO_INTEREST, saleDiscountBps: 500 }), /BadConfig/);
  });

  void it('every call stays inside the compute limits (20,000,000 a transaction, 5,000,000 deep)', async function () {
    const w = await deploy(INTEREST); // with interest on, so every call also brings an amount up to date
    const cost: Record<string, { total: number; depth: number }> = {};
    const measure = async (name: string, hash: Address) => {
      const info = await fhevm.computeTransactionHCU(hash);
      cost[name] = { total: info.globalHCU, depth: info.maxHCUDepth };
    };

    // 100 shares in and $20,000 out of a $50,000 pool, so the reading is not zero and lenders accrue too.
    await measure('deposit', await act(w, 'deposit', 100n * SHARES));
    await measure('borrow', await act(w, 'borrow', 20_000n * DOLLARS));
    await measure('readUtilisation', (await readUtilisation(w)).hash);
    await measure(
      'supply',
      await w.market.write.supply(await encrypted(w.market.address, lender.account.address, 1000n * DOLLARS), {
        account: lender.account,
      }),
    );
    await measure(
      'withdrawSupply',
      await w.market.write.withdrawSupply(await encrypted(w.market.address, lender.account.address, 500n * DOLLARS), {
        account: lender.account,
      }),
    );
    await measure('repay', await act(w, 'repay', 100n * DOLLARS));
    await measure('withdraw', await act(w, 'withdraw', (1n * SHARES) / 10n));
    await w.source.write.setPrice([250n * PRICE]);
    const check = await openCheck(w);
    await measure('checkHealth', check.hash);
    await measure(
      'resolveHealth (liquidation)',
      await w.market.write.resolveHealth([alice.account.address, true, check.proof], { account: keeper.account }),
    );
    await fund(w, stranger, 5000n);
    await measure('buySeized', await buy(w, 2n * SHARES));

    console.log(cost);
    for (const [name, { total, depth }] of Object.entries(cost)) {
      assert.ok(total < 20_000_000 / 2, `${name} uses ${String(total)} HCU`);
      assert.ok(depth < 5_000_000, `${name} is ${String(depth)} HCU deep`);
    }
  });

  // ----------------------------------------------------------------------------------------------
  // Market hours
  // ----------------------------------------------------------------------------------------------

  void it('while the exchange is closed less can be borrowed, and the full limit comes back when it opens', async function () {
    const w = await deploy();
    await act(w, 'deposit', 10n * SHARES); // worth $4,500
    assert.deepEqual(await w.market.read.limitsNow(), [5000, 6000, true]);

    await w.source.write.setMarketOpen([false]);
    assert.deepEqual(await w.market.read.limitsNow(), [4000, 7500, false]);

    await act(w, 'borrow', 2000n * DOLLARS); // fine by day, over the $1,800 limit now
    assert.equal((await position(w)).debt, 0n);
    await act(w, 'borrow', 1800n * DOLLARS);
    assert.equal((await position(w)).debt, 1800n * DOLLARS);

    await w.source.write.setMarketOpen([true]);
    await act(w, 'borrow', 400n * DOLLARS); // $2,200 of $2,250
    assert.equal((await position(w)).debt, 2200n * DOLLARS);
  });

  void it('while the exchange is closed collateral is held to the lower limit too', async function () {
    const w = await deploy();
    await openLoan(w, 1800n); // by day 8 shares cover it, closed it takes all 10

    await w.source.write.setMarketOpen([false]);
    await act(w, 'withdraw', 1n * SHARES);
    assert.equal((await position(w)).collateral, 10n * SHARES);

    await w.source.write.setMarketOpen([true]);
    await act(w, 'withdraw', 2n * SHARES);
    assert.equal((await position(w)).collateral, 8n * SHARES);
  });

  void it('while the exchange is closed a loan has to be further over before it is liquidated', async function () {
    const w = await deploy();
    await openLoan(w, 2000n);
    await w.source.write.setMarketOpen([false]);

    // 10 shares at $300 are worth $3,000. The debt is 66.7% of that: over the 60% limit of the day, under
    // the 75% limit of the night.
    await w.source.write.setPrice([300n * PRICE]);
    const early = await openCheck(w);
    assert.equal(early.crossed, false);
    await w.market.write.resolveHealth([alice.account.address, false, early.proof], { account: keeper.account });
    assert.deepEqual(await position(w), { collateral: 10n * SHARES, debt: 2000n * DOLLARS });
    assert.equal(await w.market.read.keeperPot(), BOND);

    // At $260 the debt is 76.9% of the collateral: over the night limit as well.
    await w.source.write.setPrice([260n * PRICE]);
    const late = await openCheck(w);
    assert.equal(late.crossed, true);
    await w.market.write.resolveHealth([alice.account.address, true, late.proof], { account: keeper.account });

    // $2,000 + 5% = $2,100 = 8.076923 shares at $260.
    assert.deepEqual(await position(w), { collateral: 1_923_077n, debt: 0n });
  });

  void it('a check is settled at the limit that was in force when it was opened', async function () {
    // Opened by night at 66.7%: not over, and it stays "not over" although the exchange opens before settlement.
    const night = await deploy();
    await openLoan(night, 2000n);
    await night.source.write.setMarketOpen([false]);
    await night.source.write.setPrice([300n * PRICE]);
    const first = await openCheck(night);
    assert.equal(first.crossed, false);
    assert.equal((await night.market.read.openCheck([alice.account.address]))[4], 7500);
    await night.source.write.setMarketOpen([true]);
    await night.market.write.resolveHealth([alice.account.address, false, first.proof], { account: keeper.account });
    assert.deepEqual(await position(night), { collateral: 10n * SHARES, debt: 2000n * DOLLARS });

    // Opened by day at 66.7%: over, and the liquidation goes through although the exchange closes meanwhile.
    const day = await deploy();
    await openLoan(day, 2000n);
    await day.source.write.setPrice([300n * PRICE]);
    const second = await openCheck(day);
    assert.equal(second.crossed, true);
    assert.equal((await day.market.read.openCheck([alice.account.address]))[4], 6000);
    await day.source.write.setMarketOpen([false]);
    await day.market.write.resolveHealth([alice.account.address, true, second.proof], { account: keeper.account });
    assert.deepEqual(await position(day), { collateral: 3n * SHARES, debt: 0n });
  });

  void it('cannot be deployed with night limits that are looser to borrow, tighter to liquidate, or not covered', async function () {
    await assert.rejects(deploy(NO_INTEREST, { ...LIMITS, closedMaxLtvBps: 5500 }), /BadConfig/);
    await assert.rejects(deploy(NO_INTEREST, { ...LIMITS, closedMaxLtvBps: 0 }), /BadConfig/);
    await assert.rejects(deploy(NO_INTEREST, { ...LIMITS, closedLiquidationLtvBps: 5900 }), /BadConfig/);
    // A loan at 96% of its collateral cannot also pay a 5% penalty out of it.
    await assert.rejects(deploy(NO_INTEREST, { ...LIMITS, closedLiquidationLtvBps: 9600 }), /BadConfig/);
  });

  // ----------------------------------------------------------------------------------------------
  // A borrow rate that follows how much of the pool is lent out
  // ----------------------------------------------------------------------------------------------

  /** 2% a year with nothing lent out, 0.75% more per tenth lent out, and 6% more per tenth past eight tenths. */
  const CURVE = { ...INTEREST, baseRateBps: 200, slopeBps: 75, kinkBand: 8, jumpBps: 600 };

  void it('the borrow rate follows the public reading of the pool, and jumps past eight tenths', async function () {
    const w = await deploy(CURVE);
    await openBigLoan(w);
    assert.equal(await w.market.read.borrowRateBps(), 200n); // no reading yet

    assert.equal((await readUtilisation(w)).band, 4);
    assert.equal(await w.market.read.borrowRateBps(), 500n); // 2% + 4 x 0.75%
    assert.equal(await w.market.read.supplyRateBps(), 180n); // 5% x 40% x 90%

    // The lender takes $28,000 back: $20,000 of the $22,000 left is lent out, nine tenths.
    await w.market.write.withdrawSupply(await encrypted(w.market.address, lender.account.address, 28_000n * DOLLARS), {
      account: lender.account,
    });
    await networkHelpers.time.increase(READING_GAP);
    assert.equal((await readUtilisation(w)).band, 9);
    assert.equal(await w.market.read.borrowRateBps(), 1475n); // 2% + 9 x 0.75% + 1 x 6%

    // From here the debt grows at 14.75% a year: $20,000 becomes about $20,590 in a fifth of a year.
    await act(w, 'repay', 0n);
    const before = (await position(w)).debt;
    await networkHelpers.time.increase(FIFTH);
    await act(w, 'repay', 0n);
    const grown = Number((await position(w)).debt - before) / 1e6;
    assert.ok(grown > 589 && grown < 592, String(grown));
  });

  void it('cannot be deployed with a rate curve that tops 100% a year', async function () {
    await assert.rejects(deploy({ ...CURVE, jumpBps: 5000 }), /BadConfig/); // 2% + 7.5% + 2 x 50%
    await assert.rejects(deploy({ ...CURVE, kinkBand: 11 }), /BadConfig/);
  });

  // ----------------------------------------------------------------------------------------------
  // What an observer can measure
  // ----------------------------------------------------------------------------------------------

  void it('a refused loan and a granted one cost the same computation and emit the same events', async function () {
    const w = await deploy(INTEREST);
    await openLoan(w, 1000n);

    const granted = await act(w, 'borrow', 500n * DOLLARS);
    const refused = await act(w, 'borrow', 5000n * DOLLARS);
    assert.ok(about((await position(w)).debt, 1500), 'only the $500 was lent');

    const [a, b] = [await fhevm.computeTransactionHCU(granted), await fhevm.computeTransactionHCU(refused)];
    assert.equal(a.globalHCU, b.globalHCU);
    assert.equal(a.maxHCUDepth, b.maxHCUDepth);

    const [ra, rb] = [
      await publicClient.getTransactionReceipt({ hash: granted }),
      await publicClient.getTransactionReceipt({ hash: refused }),
    ];
    assert.equal(ra.status, 'success');
    assert.equal(rb.status, 'success');
    assert.deepEqual(
      ra.logs.map((l) => l.topics[0]),
      rb.logs.map((l) => l.topics[0]),
    );
  });
});
