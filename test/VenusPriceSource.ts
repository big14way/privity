import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';

import { holidayDayNumbers } from '../scripts/us-holidays.ts';

const PRICE = 100_000_000n; // one dollar of price, 8 decimals

void describe('VenusPriceSource', async function () {
  const { viem, networkHelpers } = await network.create();
  const [, stranger] = await viem.getWalletClients();

  async function deploy(decimals = 18, drills = true) {
    const token = await viem.deployContract('MockERC20', ['Tesla, Inc.', 'TSLAB', decimals]);
    const oracle = await viem.deployContract('MockVenusOracle');
    // Venus reports dollars per whole token scaled by 10^(36 - decimals).
    await oracle.write.setPrice([token.address, 400n * 10n ** BigInt(36 - decimals)]);
    const calendar = await viem.deployContract('UsEquityCalendar', [holidayDayNumbers()]);
    const source = await viem.deployContract('VenusPriceSource', [
      oracle.address,
      token.address,
      calendar.address,
      drills,
    ]);
    return { token, oracle, source };
  }

  void it("reports Venus's price in dollars per share, whatever the token's decimals", async function () {
    for (const decimals of [18, 8, 6]) {
      const { source } = await deploy(decimals);
      const [price, publishedAt] = await source.read.latest();
      assert.equal(price, 400n * PRICE);
      assert.equal(publishedAt, BigInt(await networkHelpers.time.latest()));
    }
  });

  void it("follows Venus when its price moves, and reports no price when Venus's oracle gives none", async function () {
    const { token, oracle, source } = await deploy();
    await oracle.write.setPrice([token.address, 39287n * 10n ** 16n]); // $392.87
    assert.equal((await source.read.latest())[0], 39_287_000_000n);

    await oracle.write.setBroken([true]);
    assert.equal(await source.read.venusPrice(), 0n);
    assert.equal((await source.read.latest())[0], 0n);
  });

  void it('anyone can make the price fall by up to 60% for 15 minutes, and anyone can end it', async function () {
    const { source } = await deploy();
    await source.write.simulateFall([4000], { account: stranger.account });
    assert.equal(await source.read.activeFallBps(), 4000);
    assert.equal((await source.read.latest())[0], 240n * PRICE);

    await assert.rejects(source.write.simulateFall([6001]), /FallTooLarge/);

    await networkHelpers.time.increase(15 * 60 + 1);
    assert.equal((await source.read.latest())[0], 400n * PRICE);

    await source.write.simulateFall([6000]);
    assert.equal((await source.read.latest())[0], 160n * PRICE);
    await source.write.endFall({ account: stranger.account });
    assert.equal((await source.read.latest())[0], 400n * PRICE);
  });

  void it('a deployment without drills has no way to move the price', async function () {
    const { source } = await deploy(18, false);
    await assert.rejects(source.write.simulateFall([1000]), /DrillsOff/);
    await assert.rejects(source.write.endFall(), /DrillsOff/);
    assert.equal((await source.read.latest())[0], 400n * PRICE);
  });

  void it('says the exchange is open on a weekday afternoon and closed at the weekend', async function () {
    const { source } = await deploy();
    await networkHelpers.time.increaseTo(Date.parse('2027-03-01T16:00:00Z') / 1000); // Monday, 11:00 in New York
    assert.equal(await source.read.marketOpen(), true);
    await networkHelpers.time.increaseTo(Date.parse('2027-03-06T16:00:00Z') / 1000); // Saturday
    assert.equal(await source.read.marketOpen(), false);
  });
});
