// Runs one loan from start to liquidation on BNB Smart Chain testnet, against Zama's live relayer, with real
// confidential tokens moving, and writes what happened to docs/testnet-loan.json.
//
//   DEPLOYER_KEY=0x... node scripts/testnet-loan.ts            reuse the contracts in docs/deployment.json
//   DEPLOYER_KEY=0x... node scripts/testnet-loan.ts --fresh    deploy new ones first
//
// The deployer wallet plays the pool's owner, the lender, the keeper and the buyer of seized shares. The borrower
// is a new wallet made for this run, so the test also shows that owner, lender and keeper cannot read the
// borrower's numbers.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { type Hex, parseAbi, parseEther } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

import {
  RELAYER_URL,
  ZAMA_CUSDC,
  ZAMA_USDC,
  artifact,
  decryptAs,
  decryptPublicBit,
  decryptPublicNumber,
  deploy,
  deployerAccount,
  encrypt,
  publicClient,
  refusal,
  retry,
  send,
  steps,
  walletFor,
} from './lib/chain.ts';

const SHARES = 1_000_000n;
const DOLLARS = 1_000_000n;
const PRICE = 100_000_000n;
const WHOLE_STOCK = 10n ** 18n;
const FOREVER = 2 ** 48 - 1;

const BOND = parseEther('0.0005');
const REWARD = parseEther('0.0002');

const started = Date.now();
const deployer = deployerAccount();
const borrower = privateKeyToAccount(generatePrivateKey());
const stranger = privateKeyToAccount(generatePrivateKey());

const market = artifact('PrivityMarket').abi;
const wrapper = artifact('ConfidentialWrapper').abi;
const erc20 = artifact('mocks/MockERC20').abi;
const source = artifact('TestnetPriceSource').abi;
// Zama's test dollar is its own deployment; these are the three calls used on its ordinary side.
const usdc = parseAbi([
  'function mint(address to, uint256 amount)',
  'function approve(address spender, uint256 amount) returns (bool)',
]);

interface Deployment {
  network: string;
  chainId: number;
  market: Hex;
  stock: Hex;
  stockUnderlying: Hex;
  dollar: Hex;
  dollarUnderlying: Hex;
  priceSource: Hex;
  deployer: Hex;
}

console.log(`deployer ${deployer.address}`);
const balanceBefore = await publicClient.getBalance({ address: deployer.address });

// ---------------------------------------------------------------------------------------------------
// Contracts
// ---------------------------------------------------------------------------------------------------

let d: Deployment;
if (!process.argv.includes('--fresh') && existsSync('docs/deployment.json')) {
  d = JSON.parse(readFileSync('docs/deployment.json', 'utf8')) as Deployment;
  console.log(`using the market at ${d.market}`);
} else {
  const stockUnderlying = await deploy(
    'deploy the test stock (an ordinary token anyone can mint)',
    deployer,
    'mocks/MockERC20',
    ['Tesla (Mock)', 'TSLAMock', 18],
  );
  const stock = await deploy('deploy its confidential wrapper', deployer, 'ConfidentialWrapper', [
    stockUnderlying,
    'Confidential Tesla (Mock)',
    'cTSLAMock',
  ]);
  const priceSource = await deploy('deploy the testnet price source (a stand-in)', deployer, 'TestnetPriceSource', [
    450n * PRICE,
  ]);
  // 50% to borrow, 60% to be liquidated, 5% penalty, prices up to a day old, checks settled within 10 minutes.
  // Borrowers pay 8% a year and a tenth of it stays in the pool. On this testnet the pool may be read once a
  // minute so a visitor can try it; a real market would allow it far less often. Seized shares sell 3% under
  // the price.
  const marketAddress = await deploy('deploy the market', deployer, 'PrivityMarket', [
    stock,
    ZAMA_CUSDC,
    priceSource,
    5000,
    6000,
    500,
    86_400,
    600,
    BOND,
    REWARD,
    { borrowRateBps: 800, reserveBps: 1000, readingGap: 60, readingLife: 30 * 24 * 60 * 60, saleDiscountBps: 300 },
  ]);
  d = {
    network: 'BNB Smart Chain testnet',
    chainId: 97,
    market: marketAddress,
    stock,
    stockUnderlying,
    dollar: ZAMA_CUSDC,
    dollarUnderlying: ZAMA_USDC,
    priceSource,
    deployer: deployer.address,
  };
  mkdirSync('docs', { recursive: true });
  writeFileSync('docs/deployment.json', `${JSON.stringify(d, null, 2)}\n`);
}

// ---------------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------------

async function position() {
  const [collateral, debt] = (await publicClient.readContract({
    address: d.market,
    abi: market,
    functionName: 'positionOf',
    args: [borrower.address],
  })) as [Hex, Hex];
  return { collateral, debt };
}

async function readPosition(step: string) {
  const handles = await position();
  const t0 = Date.now();
  const collateral = await retry('borrower decrypts collateral', () =>
    decryptAs(borrower, handles.collateral, d.market),
  );
  const debt = await retry('borrower decrypts debt', () => decryptAs(borrower, handles.debt, d.market));
  steps.push({
    step,
    by: borrower.address,
    seconds: (Date.now() - t0) / 1000,
    result: { collateralShares: Number(collateral) / 1e6, debtDollars: Number(debt) / 1e6 },
  });
  console.log(`${step}: ${String(Number(collateral) / 1e6)} shares, $${String(Number(debt) / 1e6)}`);
  return { collateral, debt };
}

async function tokenBalance(token: Hex, of: typeof borrower) {
  const handle = (await publicClient.readContract({
    address: token,
    abi: wrapper,
    functionName: 'confidentialBalanceOf',
    args: [of.address],
  })) as Hex;
  if (BigInt(handle) === 0n) return 0n; // never held any
  return retry('holder decrypts balance', () => decryptAs(of, handle, token));
}

function expect(what: string, actual: bigint, wanted: bigint) {
  if (actual !== wanted) throw new Error(`${what}: expected ${String(wanted)}, got ${String(actual)}`);
}

/** A cent, or a hundredth of a share: room for the interest that builds up while the script runs. */
const SLACK = 10_000n;

/** `actual` is `wanted`, or above it by no more than a few minutes of interest. */
function expectJustOver(what: string, actual: bigint, wanted: bigint) {
  if (actual < wanted || actual > wanted + SLACK)
    throw new Error(`${what}: expected ${String(wanted)} plus a little interest, got ${String(actual)}`);
}

/** `actual` is `wanted`, or below it by no more than a few minutes of interest. */
function expectJustUnder(what: string, actual: bigint, wanted: bigint) {
  if (actual > wanted || actual < wanted - SLACK)
    throw new Error(`${what}: expected ${String(wanted)} less a little interest, got ${String(actual)}`);
}

async function act(step: string, functionName: 'deposit' | 'borrow' | 'repay' | 'withdraw', amount: bigint) {
  const args = await encrypt(amount, d.market, borrower);
  await send(step, borrower, { address: d.market, abi: market, functionName, args });
}

async function healthCheck(step: string, expected: boolean) {
  await send(`${step}: a keeper stakes the bond and asks`, deployer, {
    address: d.market,
    abi: market,
    functionName: 'checkHealth',
    args: [borrower.address],
    value: BOND,
  });
  const [handle] = (await publicClient.readContract({
    address: d.market,
    abi: market,
    functionName: 'openCheck',
    args: [borrower.address],
  })) as [Hex, bigint, bigint, Hex];
  const t0 = Date.now();
  const bit = await decryptPublicBit(handle);
  steps.push({
    step: `${step}: the one public bit`,
    seconds: (Date.now() - t0) / 1000,
    result: { crossed: bit.value, handle },
  });
  console.log(`${step}: crossed = ${String(bit.value)}`);
  if (bit.value !== expected) throw new Error(`${step}: expected ${String(expected)}`);
  await send(`${step}: settle with the signed answer`, deployer, {
    address: d.market,
    abi: market,
    functionName: 'resolveHealth',
    args: [borrower.address, bit.value, bit.proof],
  });
}

// ---------------------------------------------------------------------------------------------------
// Set-up: a price, a funded pool, a borrower holding confidential stock
// ---------------------------------------------------------------------------------------------------

await send('set the share price to $450', deployer, {
  address: d.priceSource,
  abi: source,
  functionName: 'setBasePrice',
  args: [450n * PRICE],
});

await send(
  'lender mints test dollars',
  deployer,
  { address: d.dollarUnderlying, abi: usdc, functionName: 'mint', args: [deployer.address, 13_000n * DOLLARS] },
  true,
);
await send(
  'lender approves the wrapper',
  deployer,
  { address: d.dollarUnderlying, abi: usdc, functionName: 'approve', args: [d.dollar, 13_000n * DOLLARS] },
  true,
);
await send('lender wraps $13,000 into confidential dollars: $10,000 for the pool, $3,000 kept for later', deployer, {
  address: d.dollar,
  abi: wrapper,
  functionName: 'wrap',
  args: [deployer.address, 13_000n * DOLLARS],
});
await send(
  'lender lets the market move their confidential dollars',
  deployer,
  { address: d.dollar, abi: wrapper, functionName: 'setOperator', args: [d.market, FOREVER] },
  true,
);
await send('lender supplies $10,000 to the pool (encrypted)', deployer, {
  address: d.market,
  abi: market,
  functionName: 'supply',
  args: await encrypt(10_000n * DOLLARS, d.market, deployer),
});
await send(
  'fund the keeper pot',
  deployer,
  { address: d.market, abi: market, functionName: 'fundKeeperPot', value: REWARD },
  true,
);

const fundHash = await walletFor(deployer).sendTransaction({ to: borrower.address, value: parseEther('0.004') });
await publicClient.waitForTransactionReceipt({ hash: fundHash });
console.log(`borrower ${borrower.address}`);

await send(
  'borrower mints 100 test shares',
  borrower,
  { address: d.stockUnderlying, abi: erc20, functionName: 'mint', args: [borrower.address, 100n * WHOLE_STOCK] },
  true,
);
await send(
  'borrower approves the wrapper',
  borrower,
  { address: d.stockUnderlying, abi: erc20, functionName: 'approve', args: [d.stock, 100n * WHOLE_STOCK] },
  true,
);
await send('borrower wraps 100 shares into confidential stock', borrower, {
  address: d.stock,
  abi: wrapper,
  functionName: 'wrap',
  args: [borrower.address, 100n * WHOLE_STOCK],
});
await send(
  'borrower lets the market move their confidential stock',
  borrower,
  { address: d.stock, abi: wrapper, functionName: 'setOperator', args: [d.market, FOREVER] },
  true,
);
await send(
  'borrower lets the market move their confidential dollars',
  borrower,
  { address: d.dollar, abi: wrapper, functionName: 'setOperator', args: [d.market, FOREVER] },
  true,
);

// ---------------------------------------------------------------------------------------------------
// The loan
// ---------------------------------------------------------------------------------------------------

await act('deposit 10 shares as collateral (encrypted)', 'deposit', 10n * SHARES);
await act('borrow $2,000 (encrypted)', 'borrow', 2000n * DOLLARS);
let p = await readPosition('borrower reads their own position');
expect('collateral', p.collateral, 10n * SHARES);
expect('debt', p.debt, 2000n * DOLLARS);

const dollarsHeld = await tokenBalance(d.dollar, borrower);
const sharesHeld = await tokenBalance(d.stock, borrower);
steps.push({
  step: 'borrower reads their token balances',
  by: borrower.address,
  result: { confidentialDollars: Number(dollarsHeld) / 1e6, confidentialShares: Number(sharesHeld) / 1e6 },
});
expect('dollars received', dollarsHeld, 2000n * DOLLARS);
expect('shares left', sharesHeld, 90n * SHARES);

const debtHandle = (await position()).debt;
for (const [who, account] of [
  ['an unrelated wallet', stranger],
  ['the pool owner, lender and keeper', deployer],
] as const) {
  const reason = await refusal(() => decryptAs(account, debtHandle, d.market));
  steps.push({
    step: `${who} tries to decrypt the debt`,
    by: account.address,
    result: { refused: reason !== undefined, reason },
  });
  console.log(`${who} refused: ${reason ?? 'NO'}`);
  if (!reason?.includes('not authorized')) throw new Error(`${who} was not refused for lack of permission`);
}

// Lenders are paid on the lent-out share of the pool. That share is encrypted, so anyone may ask the market to
// read it in tenths, rounded down: $2,000 of $10,000 is 2.
await send('anyone asks how much of the pool is lent out', deployer, {
  address: d.market,
  abi: market,
  functionName: 'readUtilisation',
});
{
  const [handle] = (await publicClient.readContract({
    address: d.market,
    abi: market,
    functionName: 'pendingReading',
  })) as [Hex, bigint];
  const t0 = Date.now();
  const band = await decryptPublicNumber(handle);
  await send('settle the reading with the signed answer', deployer, {
    address: d.market,
    abi: market,
    functionName: 'settleUtilisation',
    args: [band.value, band.proof],
  });
  const supplyRateBps = (await publicClient.readContract({
    address: d.market,
    abi: market,
    functionName: 'supplyRateBps',
  })) as bigint;
  steps.push({
    step: 'the one public number about the pool: tenths lent out, and what lenders earn on it',
    seconds: (Date.now() - t0) / 1000,
    result: { tenthsLentOut: band.value, borrowRatePercent: 8, supplyRatePercent: Number(supplyRateBps) / 100 },
  });
  console.log(`tenths lent out: ${String(band.value)}; lenders earn ${String(Number(supplyRateBps) / 100)}%`);
  if (band.value !== 2) throw new Error('expected 2 tenths lent out');
  if (supplyRateBps !== 144n) throw new Error('expected lenders to earn 1.44%');
}

await act('borrow $500 more, past the limit (encrypted)', 'borrow', 500n * DOLLARS);
p = await readPosition('position after the refused borrow: the same debt, plus interest since it was taken');
expectJustOver('debt after the refused borrow', p.debt, 2000n * DOLLARS);
if (p.debt === 2000n * DOLLARS) throw new Error('no interest was added to the debt');

await act('repay $500 (encrypted)', 'repay', 500n * DOLLARS);
await act('borrow $500 again (encrypted)', 'borrow', 500n * DOLLARS);
await act('withdraw 1 share of collateral (encrypted)', 'withdraw', 1n * SHARES);
p = await readPosition('position after repaying, borrowing again and withdrawing');
expect('collateral', p.collateral, 9n * SHARES);
expectJustOver('debt', p.debt, 2000n * DOLLARS);

await healthCheck('health check at $450', false);
await send('the share price falls to $300', deployer, {
  address: d.priceSource,
  abi: source,
  functionName: 'setBasePrice',
  args: [300n * PRICE],
});
await healthCheck('health check at $300', true);

// $2,000 and a little interest, plus the 5% penalty, is just over $2,100: just over 7 shares at $300. Just
// under two shares stay with the borrower.
p = await readPosition('position after liquidation');
expectJustUnder('collateral left', p.collateral, 2n * SHARES);
expect('debt left', p.debt, 0n);

await act('withdraw the shares that are left (encrypted)', 'withdraw', p.collateral);
expectJustUnder('shares back with the borrower', await tokenBalance(d.stock, borrower), 93n * SHARES);

// The market now holds about 7 shares where the pool held a $2,000 loan. Anyone may buy them with dollars at
// 3% under the price; the buyer asks for far more than there is and gets what is for sale.
{
  const [salePrice] = (await publicClient.readContract({
    address: d.market,
    abi: market,
    functionName: 'salePrice',
  })) as [bigint, boolean];
  expect('sale price', salePrice, 291n * PRICE);
  const sharesBefore = await tokenBalance(d.stock, deployer);
  const dollarsBefore = await tokenBalance(d.dollar, deployer);

  await send('a buyer asks for 50 seized shares at $291, 3% under the price (encrypted)', deployer, {
    address: d.market,
    abi: market,
    functionName: 'buySeized',
    args: await encrypt(50n * SHARES, d.market, deployer),
  });

  const bought = (await tokenBalance(d.stock, deployer)) - sharesBefore;
  const paid = dollarsBefore - (await tokenBalance(d.dollar, deployer));
  steps.push({
    step: 'the buyer reads their own balances: they got what was for sale and paid for that much',
    by: deployer.address,
    result: { sharesBought: Number(bought) / 1e6, dollarsPaid: Number(paid) / 1e6, pricePerShare: 291 },
  });
  console.log(`bought ${String(Number(bought) / 1e6)} shares for $${String(Number(paid) / 1e6)}`);
  expectJustOver('shares bought', bought, 7n * SHARES);
  expectJustOver('dollars paid', paid, 2037n * DOLLARS);

  const [forSale, proceeds] = (await publicClient.readContract({
    address: d.market,
    abi: market,
    functionName: 'saleTotals',
  })) as [Hex, Hex];
  const left = await retry('owner decrypts what is still for sale', () => decryptAs(deployer, forSale, d.market));
  const cameIn = await retry('owner decrypts the sale proceeds', () => decryptAs(deployer, proceeds, d.market));
  steps.push({
    step: 'pool owner reads the sale totals: nothing left for sale, and more came in than was written off',
    by: deployer.address,
    result: { sharesStillForSale: Number(left) / 1e6, saleProceedsDollars: Number(cameIn) / 1e6 },
  });
  expect('shares still for sale', left, 0n);
  if (cameIn < 2000n * DOLLARS) throw new Error('the sale brought in less than the debt written off');
}

// The lender's balance is brought up to date when they next act; supplying nothing is enough.
await send('lender touches their balance (supplies $0, encrypted)', deployer, {
  address: d.market,
  abi: market,
  functionName: 'supply',
  args: await encrypt(0n, d.market, deployer),
});
{
  const handle = (await publicClient.readContract({
    address: d.market,
    abi: market,
    functionName: 'suppliedOf',
    args: [deployer.address],
  })) as Hex;
  const supplied = await retry('lender decrypts their balance', () => decryptAs(deployer, handle, d.market));
  steps.push({
    step: 'lender reads their balance in the pool: what they put in, plus interest',
    by: deployer.address,
    result: { suppliedDollars: Number(supplied) / 1e6 },
  });
  console.log(`lender balance: $${String(Number(supplied) / 1e6)}`);
  expectJustOver('lender balance', supplied, 10_000n * DOLLARS);
  if (supplied === 10_000n * DOLLARS) throw new Error('the lender earned no interest');

  // With the sale's dollars in the pool, the lender can take everything out, interest included.
  await send('lender withdraws everything (asks for $20,000, encrypted)', deployer, {
    address: d.market,
    abi: market,
    functionName: 'withdrawSupply',
    args: await encrypt(20_000n * DOLLARS, d.market, deployer),
  });
  const after = (await publicClient.readContract({
    address: d.market,
    abi: market,
    functionName: 'suppliedOf',
    args: [deployer.address],
  })) as Hex;
  const leftIn = await retry('lender decrypts their balance', () => decryptAs(deployer, after, d.market));
  steps.push({
    step: 'lender reads their balance in the pool after withdrawing: paid in full',
    by: deployer.address,
    result: { suppliedDollars: Number(leftIn) / 1e6, withdrawnDollars: Number(supplied - leftIn) / 1e6 },
  });
  console.log(`lender withdrew $${String(Number(supplied - leftIn) / 1e6)}`);
  expect('lender balance after withdrawing', leftIn, 0n);

  // Leave the testnet pool with dollars to lend to whoever tries the app next.
  await send(
    'lender supplies $10,000 again for the next visitor (encrypted)',
    deployer,
    {
      address: d.market,
      abi: market,
      functionName: 'supply',
      args: await encrypt(10_000n * DOLLARS, d.market, deployer),
    },
    true,
  );
}

const [seized, writtenOff] = (await publicClient.readContract({
  address: d.market,
  abi: market,
  functionName: 'liquidationTotals',
})) as [Hex, Hex];
const seizedTotal = await retry('owner decrypts the seized total', () => decryptAs(deployer, seized, d.market));
const writtenOffTotal = await retry('owner decrypts the written-off total', () =>
  decryptAs(deployer, writtenOff, d.market),
);
steps.push({
  step: 'pool owner reads the running totals of all liquidations',
  by: deployer.address,
  result: { seizedShares: Number(seizedTotal) / 1e6, writtenOffDollars: Number(writtenOffTotal) / 1e6 },
});

await send(
  'set the share price back to $450',
  deployer,
  { address: d.priceSource, abi: source, functionName: 'setBasePrice', args: [450n * PRICE] },
  true,
);

// Hand the borrower's unused test BNB back.
const left = await publicClient.getBalance({ address: borrower.address });
const gasPrice = await publicClient.getGasPrice();
const refund = left - 21_000n * gasPrice * 2n;
if (refund > 0n) {
  const hash = await walletFor(borrower).sendTransaction({
    to: deployer.address,
    value: refund,
    gas: 21_000n,
    gasPrice,
  });
  await publicClient.waitForTransactionReceipt({ hash });
}

const balanceAfter = await publicClient.getBalance({ address: deployer.address });
const out = {
  network: 'BNB Smart Chain testnet (chain 97)',
  relayer: RELAYER_URL,
  ranAt: new Date(started).toISOString(),
  contracts: d,
  borrower: borrower.address,
  totalSeconds: (Date.now() - started) / 1000,
  tbnbSpent: (Number(balanceBefore - balanceAfter) / 1e18).toFixed(6),
  steps,
};
writeFileSync('docs/testnet-loan.json', `${JSON.stringify(out, null, 2)}\n`);
console.log(`done in ${out.totalSeconds.toFixed(0)}s, spent ${out.tbnbSpent} tBNB; wrote docs/testnet-loan.json`);
process.exit(0);
