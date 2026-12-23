import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';

const PRICE = 100_000_000n;

void describe('TestnetPriceSource', async function () {
  const { viem, networkHelpers } = await network.create();
  const [, stranger] = await viem.getWalletClients();

  void it('reports the price its owner typed in, as current', async function () {
    const source = await viem.deployContract('TestnetPriceSource', [450n * PRICE]);
    const [price, publishedAt] = await source.read.latest();

    assert.equal(price, 450n * PRICE);
    assert.equal(publishedAt, BigInt(await networkHelpers.time.latest()));

    await assert.rejects(source.write.setBasePrice([1n], { account: stranger.account }), /NotOwner/);
    await source.write.setBasePrice([300n * PRICE]);
    assert.equal((await source.read.latest())[0], 300n * PRICE);
  });

  void it('lets anyone simulate a fall of up to 60% that ends by itself after 15 minutes', async function () {
    const source = await viem.deployContract('TestnetPriceSource', [450n * PRICE]);

    await assert.rejects(source.write.simulateFall([6001], { account: stranger.account }), /FallTooLarge/);
    await source.write.simulateFall([4000], { account: stranger.account });
    assert.equal((await source.read.latest())[0], 270n * PRICE);
    assert.equal(await source.read.activeFallBps(), 4000);

    await networkHelpers.time.increase(15 * 60 + 1);
    assert.equal((await source.read.latest())[0], 450n * PRICE);
    assert.equal(await source.read.activeFallBps(), 0);
  });

  void it('lets anyone end a fall early', async function () {
    const source = await viem.deployContract('TestnetPriceSource', [450n * PRICE]);
    await source.write.simulateFall([5000]);
    await source.write.endFall({ account: stranger.account });

    assert.equal((await source.read.latest())[0], 450n * PRICE);
  });
});
