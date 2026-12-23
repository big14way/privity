import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';

const SHARES = 1_000_000n; // one share, 6 decimals
const DOLLARS = 1_000_000n; // one dollar, 6 decimals
const PRICE = 100_000_000n; // one dollar of price, 8 decimals

void describe('LienSpike', async function () {
  const connection = await network.create();
  const { fhevm, viem } = connection;
  const [owner, alice, keeper] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();

  // 50% to borrow, 60% to be liquidated, one share costs $450.
  async function deploy() {
    return viem.deployContract('LienSpike', [5000, 6000, 450n * PRICE]);
  }

  async function encrypted(contract: `0x${string}`, user: `0x${string}`, value: bigint) {
    const e = await fhevm.helpers.encryptUint64({ value, contractAddress: contract, userAddress: user });
    return [e.externalEuint64, e.inputProof] as const;
  }

  async function position(lien: Awaited<ReturnType<typeof deploy>>, user: `0x${string}`) {
    const [collateral, debt] = await lien.read.positionOf([user]);
    const read = (euint64: `0x${string}`) =>
      fhevm.helpers.decryptUint64({ euint64, contractAddress: lien.address, userAddress: user });
    return { collateral: await read(collateral), debt: await read(debt) };
  }

  async function openTenShareLoan(lien: Awaited<ReturnType<typeof deploy>>, borrowDollars: bigint) {
    const who = alice.account.address;
    await lien.write.deposit(await encrypted(lien.address, who, 10n * SHARES), { account: alice.account });
    await lien.write.borrow(await encrypted(lien.address, who, borrowDollars * DOLLARS), {
      account: alice.account,
    });
  }

  void it('lends up to the limit and the borrower can read their own position', async function () {
    const lien = await deploy();
    await openTenShareLoan(lien, 2000n); // 10 shares are worth $4,500, so the limit is $2,250

    assert.deepEqual(await position(lien, alice.account.address), {
      collateral: 10n * SHARES,
      debt: 2000n * DOLLARS,
    });
  });

  void it('lends nothing past the limit, without reverting', async function () {
    const lien = await deploy();
    await openTenShareLoan(lien, 2000n);

    const hash = await lien.write.borrow(await encrypted(lien.address, alice.account.address, 500n * DOLLARS), {
      account: alice.account,
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });

    assert.equal(receipt.status, 'success');
    assert.equal((await position(lien, alice.account.address)).debt, 2000n * DOLLARS);
  });

  void it('a health check on a safe loan reveals only "not crossed" and changes nothing', async function () {
    const lien = await deploy();
    await openTenShareLoan(lien, 2000n); // liquidation limit is $2,700

    await lien.write.checkHealth([alice.account.address], { account: keeper.account });
    const [handle] = await lien.read.openCheck([alice.account.address]);
    const { clearValue, checkSignaturesArgs } = await fhevm.helpers.decryptPublicBoolWithSignatures({
      ebool: handle,
    });
    assert.equal(clearValue, false);

    await lien.write.resolveHealth([alice.account.address, false, checkSignaturesArgs.decryptionProof], {
      account: keeper.account,
    });
    assert.equal((await position(lien, alice.account.address)).debt, 2000n * DOLLARS);
  });

  void it('after a price fall, one public bit liquidates the loan and no amount is revealed', async function () {
    const lien = await deploy();
    await openTenShareLoan(lien, 2000n);

    await lien.write.setPrice([300n * PRICE]); // 10 shares are now worth $3,000: the limit is $1,800
    await lien.write.checkHealth([alice.account.address], { account: keeper.account });
    const [handle] = await lien.read.openCheck([alice.account.address]);
    const { clearValue, checkSignaturesArgs } = await fhevm.helpers.decryptPublicBoolWithSignatures({
      ebool: handle,
    });
    assert.equal(clearValue, true);

    await lien.write.resolveHealth([alice.account.address, true, checkSignaturesArgs.decryptionProof], {
      account: keeper.account,
    });

    assert.deepEqual(await position(lien, alice.account.address), { collateral: 0n, debt: 0n });
    const [seized, writtenOff] = await lien.read.backstop();
    const readAsOwner = (euint64: `0x${string}`) =>
      fhevm.helpers.decryptUint64({
        euint64,
        contractAddress: lien.address,
        userAddress: owner.account.address,
      });
    assert.equal(await readAsOwner(seized), 10n * SHARES);
    assert.equal(await readAsOwner(writtenOff), 2000n * DOLLARS);
  });

  void it('refuses a made-up answer to a health check', async function () {
    const lien = await deploy();
    await openTenShareLoan(lien, 2000n);

    await lien.write.checkHealth([alice.account.address], { account: keeper.account });
    const [handle] = await lien.read.openCheck([alice.account.address]);
    const { checkSignaturesArgs } = await fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: handle });

    await assert.rejects(
      lien.write.resolveHealth([alice.account.address, true, checkSignaturesArgs.decryptionProof], {
        account: keeper.account,
      }),
    );
  });

  void it('nobody but the borrower can decrypt the position', async function () {
    const lien = await deploy();
    await openTenShareLoan(lien, 2000n);

    const [, debt] = await lien.read.positionOf([alice.account.address]);
    await assert.rejects(
      fhevm.helpers.decryptUint64({
        euint64: debt,
        contractAddress: lien.address,
        userAddress: keeper.account.address,
      }),
    );
  });

  void it('every call stays far inside the compute limits (20,000,000 a transaction, 5,000,000 deep)', async function () {
    const lien = await deploy();
    const who = alice.account.address;
    const cost: Record<string, { total: number; depth: number }> = {};
    const measure = async (name: string, hash: `0x${string}`) => {
      await publicClient.waitForTransactionReceipt({ hash });
      const info = await fhevm.computeTransactionHCU(hash);
      cost[name] = { total: info.globalHCU, depth: info.maxHCUDepth };
    };

    await measure(
      'deposit',
      await lien.write.deposit(await encrypted(lien.address, who, 10n * SHARES), { account: alice.account }),
    );
    await measure(
      'borrow',
      await lien.write.borrow(await encrypted(lien.address, who, 2000n * DOLLARS), { account: alice.account }),
    );
    await lien.write.setPrice([300n * PRICE]);
    await measure('checkHealth', await lien.write.checkHealth([who], { account: keeper.account }));
    const [handle] = await lien.read.openCheck([who]);
    const { checkSignaturesArgs } = await fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: handle });
    await measure(
      'resolveHealth (liquidation)',
      await lien.write.resolveHealth([who, true, checkSignaturesArgs.decryptionProof], { account: keeper.account }),
    );

    console.log(cost);
    for (const [name, { total, depth }] of Object.entries(cost)) {
      assert.ok(total < 20_000_000 / 4, `${name} uses ${String(total)} HCU`);
      assert.ok(depth < 5_000_000 / 2, `${name} is ${String(depth)} HCU deep`);
    }
  });
});
