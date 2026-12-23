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

type Address = `0x${string}`;

void describe('PrivityMarket', async function () {
  const connection = await network.create();
  const { fhevm, viem, networkHelpers } = connection;
  const [owner, alice, keeper, lender, stranger] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();

  // 50% to borrow, 60% to be liquidated, 5% penalty, one share costs $450.
  // The lender has put $50,000 in the pool; Alice holds 100 shares and no dollars.
  async function deploy() {
    const tsla = await viem.deployContract('MockERC20', ['Tesla (Mock)', 'TSLAMock', 18]);
    const usdc = await viem.deployContract('MockERC20', ['USD Coin (Mock)', 'USDCMock', 6]);
    const stock = await viem.deployContract('ConfidentialWrapper', [tsla.address, 'Confidential Tesla', 'cTSLAMock']);
    const dollar = await viem.deployContract('ConfidentialWrapper', [usdc.address, 'Confidential USDC', 'cUSDCMock']);
    const source = await viem.deployContract('ManualPriceSource', [450n * PRICE]);
    const market = await viem.deployContract('PrivityMarket', [
      stock.address,
      dollar.address,
      source.address,
      5000,
      6000,
      500,
      PRICE_AGE,
      CHECK_WINDOW,
      BOND,
      REWARD,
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

  void it('every call stays inside the compute limits (20,000,000 a transaction, 5,000,000 deep)', async function () {
    const w = await deploy();
    const cost: Record<string, { total: number; depth: number }> = {};
    const measure = async (name: string, hash: Address) => {
      const info = await fhevm.computeTransactionHCU(hash);
      cost[name] = { total: info.globalHCU, depth: info.maxHCUDepth };
    };

    await measure('deposit', await act(w, 'deposit', 10n * SHARES));
    await measure('borrow', await act(w, 'borrow', 2000n * DOLLARS));
    await measure('repay', await act(w, 'repay', 100n * DOLLARS));
    await measure('withdraw', await act(w, 'withdraw', (1n * SHARES) / 10n));
    await w.source.write.setPrice([250n * PRICE]);
    const check = await openCheck(w);
    await measure('checkHealth', check.hash);
    await measure(
      'resolveHealth (liquidation)',
      await w.market.write.resolveHealth([alice.account.address, true, check.proof], { account: keeper.account }),
    );

    console.log(cost);
    for (const [name, { total, depth }] of Object.entries(cost)) {
      assert.ok(total < 20_000_000 / 2, `${name} uses ${String(total)} HCU`);
      assert.ok(depth < 5_000_000, `${name} is ${String(depth)} HCU deep`);
    }
  });
});
