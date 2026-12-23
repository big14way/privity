// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint64, euint128, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";

import {IPriceSource} from "./IPriceSource.sol";

/// @title PrivityMarket
/// @notice Borrow confidential dollars against a confidential tokenized stock. Collateral, debt and therefore
///         the liquidation price of every loan stay encrypted. The share price and the rules are public.
///         The one thing the market can learn about a loan is one bit: "has it crossed its limit?".
/// @dev Amount rules that follow from how encrypted tokens behave:
///      - nothing here reverts because of an amount. A request that breaks a rule moves zero instead;
///      - an ERC-7984 transfer moves zero when the sender's balance is short, so the ledger always records the
///        amount the token reports as moved, never the amount asked for.
///
///      Market hours. A tokenized stock trades all week, the exchange it follows does not. While that exchange
///      is closed the price is thin or frozen, so two public limits change: borrowing and withdrawing are held
///      to a lower share of the collateral's value, and a loan has to be further over before it can be
///      liquidated. Which pair of limits applies depends only on the clock, so it tells nobody anything.
///
///      Interest. Borrowers pay a public yearly rate that follows how much of the pool is lent out (see
///      `borrowRateBps`). It is carried by a public index, as in Compound: each
///      encrypted debt is stored as of the index at the borrower's last action and is brought up to date, under
///      encryption, the next time the loan is touched. Lenders are paid the same way through a second index.
///      What lenders can be paid depends on how much of the pool is lent out, which is encrypted, so the market
///      reads one coarse number about itself: lent-out tenths of the pool, rounded down, decrypted in public no
///      more often than `readingGap`. Rounding down keeps the promise to lenders at or under what borrowers pay.
///
///      Seized shares. A liquidation leaves the market holding shares where the pool held a loan. Anyone may
///      buy those shares with dollars at the current price less a public discount, and the dollars go to the
///      pool. The discount is smaller than the penalty, so at an unchanged price a sale brings in more than the
///      debt that was written off. Amounts are encrypted here too: only the buyer learns how much they bought.
contract PrivityMarket is ZamaMultiChainConfig {
    /// Stock and dollar amounts have 6 decimals; the price is dollars per whole share with 8 decimals.
    uint128 private constant PRICE_UNIT = 1e8;
    uint128 private constant BPS = 10_000;

    /// Bounds on the price the market accepts. The upper bound keeps `collateral * price * ltv` inside 128
    /// bits for any 64-bit collateral: 2^64 * 1e14 * 1e4 < 2^128.
    uint64 public constant MIN_PRICE = 1e4; // $0.0001
    uint64 public constant MAX_PRICE = 1e14; // $1,000,000

    /// Interest indices start here. An index stays under 2^64, so `amount * index` fits in 128 bits.
    uint128 private constant INDEX_UNIT = 1e15;
    uint128 private constant MAX_INDEX = type(uint64).max;
    uint256 private constant YEAR = 365 days;
    /// The lent-out share of the pool is read in this many steps: 10 means tenths.
    uint8 public constant BANDS = 10;

    /// The terms of interest and of the sale of seized shares, fixed at deployment.
    struct Terms {
        /// What borrowers pay per year when none of the pool is lent out, in hundredths of a percent.
        uint16 baseRateBps;
        /// Added to that for every tenth of the pool that is lent out.
        uint16 slopeBps;
        /// Above this many tenths lent out, each further tenth also adds `jumpBps`.
        uint8 kinkBand;
        uint16 jumpBps;
        /// The share of that interest the pool keeps as a buffer instead of promising it to lenders.
        uint16 reserveBps;
        /// The least time between two readings of how much of the pool is lent out.
        uint32 readingGap;
        /// How long a reading keeps paying lenders. After that they earn nothing until someone reads again,
        /// so a stale reading cannot promise interest that borrowers are no longer paying.
        uint32 readingLife;
        /// How far under the current price seized shares are sold, in hundredths of a percent.
        uint16 saleDiscountBps;
    }

    /// The public limits on a loan, as shares of its collateral's value in hundredths of a percent.
    struct Limits {
        /// While the stock's exchange is open: the most that can be borrowed, and where liquidation starts.
        uint16 maxLtvBps;
        uint16 liquidationLtvBps;
        /// While it is closed: less can be borrowed, and liquidation starts later.
        uint16 closedMaxLtvBps;
        uint16 closedLiquidationLtvBps;
        /// Extra collateral, on top of the debt, that a liquidation takes.
        uint16 penaltyBps;
    }

    IERC7984 public immutable stock;
    IERC7984 public immutable dollar;
    IPriceSource public immutable priceSource;
    address public immutable owner;

    /// Borrowing and withdrawing must leave debt at or under this share of the collateral's value.
    uint16 public immutable maxLtvBps;
    /// A loan above this share of its collateral's value can be liquidated.
    uint16 public immutable liquidationLtvBps;
    /// The same two limits while the stock's exchange is closed.
    uint16 public immutable closedMaxLtvBps;
    uint16 public immutable closedLiquidationLtvBps;
    /// Extra collateral, on top of the debt, that a liquidation takes.
    uint16 public immutable penaltyBps;
    /// A price older than this many seconds is not used.
    uint32 public immutable maxPriceAge;
    /// A health check must be settled within this many seconds.
    uint32 public immutable checkWindow;
    /// What a keeper stakes, in the chain's coin, to ask for one bit about a loan.
    uint256 public immutable checkBond;
    /// What a keeper earns for a check that finds a loan over its limit, while the pot has it.
    uint256 public immutable keeperReward;
    uint16 public immutable baseRateBps;
    uint16 public immutable slopeBps;
    uint8 public immutable kinkBand;
    uint16 public immutable jumpBps;
    uint16 public immutable reserveBps;
    uint32 public immutable readingGap;
    uint32 public immutable readingLife;
    uint16 public immutable saleDiscountBps;

    /// Forfeited bonds and top-ups, in the chain's coin. Keeper rewards are paid from here.
    uint256 public keeperPot;

    struct Position {
        euint64 collateral;
        euint64 debt;
    }

    struct HealthCheck {
        ebool crossed;
        uint64 price;
        uint64 openedAt;
        address keeper;
        /// The liquidation limit in force when the check was opened.
        uint16 ltvBps;
    }

    mapping(address borrower => Position) private _positions;
    mapping(address borrower => HealthCheck) private _checks;
    mapping(address lender => euint64) private _supplied;

    /// The interest indices and when they were last moved forward.
    uint128 public borrowIndex = INDEX_UNIT;
    uint128 public supplyIndex = INDEX_UNIT;
    uint64 public accruedAt;
    /// The borrow index a borrower's stored debt is expressed at, and the same for a lender's stored balance.
    mapping(address borrower => uint128) public debtIndexOf;
    mapping(address lender => uint128) public supplyIndexOf;

    /// The last public reading: how many tenths of the pool were lent out, rounded down, and when it was
    /// settled. Lenders are paid on this share of the pool.
    uint8 public utilisationBand;
    uint64 public bandSettledAt;
    /// A reading that has been asked for and not settled yet.
    euint8 private _pendingBand;
    uint64 public bandAskedAt;

    /// The sum of all stored debts. No account can decrypt it; the market uses it for the reading above.
    euint64 private _totalDebt;

    /// Running totals of what liquidations took and wrote off. Only the owner can decrypt them.
    euint64 private _seizedShares;
    euint64 private _writtenOffDebt;
    /// Seized shares not sold yet, and the dollars that sales have brought into the pool. Owner only as well.
    euint64 private _forSale;
    euint64 private _saleProceeds;

    bool private _entered;

    event Supplied(address indexed lender);
    event SupplyWithdrawn(address indexed lender);
    event Deposited(address indexed borrower);
    event Borrowed(address indexed borrower);
    event Repaid(address indexed borrower);
    event Withdrawn(address indexed borrower);
    event HealthCheckOpened(address indexed borrower, address indexed keeper, uint64 price);
    event HealthCheckClosed(address indexed borrower, address indexed keeper, bool crossed);
    event KeeperPotFunded(address indexed from, uint256 amount);
    event UtilisationAsked(address indexed by);
    event UtilisationRead(uint8 band);
    event SeizedSharesBought(address indexed buyer);

    error BadConfig();
    error NoPosition();
    error PriceUnavailable();
    error WrongBond();
    error CheckStillOpen();
    error NoOpenCheck();
    error CheckExpired();
    error Reentered();
    error PayoutFailed();
    error ReadingTooSoon();
    error NoOpenReading();

    modifier nonReentrant() {
        if (_entered) revert Reentered();
        _entered = true;
        _;
        _entered = false;
    }

    constructor(
        IERC7984 stock_,
        IERC7984 dollar_,
        IPriceSource priceSource_,
        Limits memory limits_,
        uint32 maxPriceAge_,
        uint32 checkWindow_,
        uint256 checkBond_,
        uint256 keeperReward_,
        Terms memory terms_
    ) {
        if (
            limits_.closedMaxLtvBps == 0 ||
            limits_.closedMaxLtvBps > limits_.maxLtvBps ||
            limits_.maxLtvBps >= limits_.liquidationLtvBps ||
            limits_.liquidationLtvBps > limits_.closedLiquidationLtvBps ||
            // A loan at the later limit must still be covered by its collateral, penalty included.
            uint256(limits_.closedLiquidationLtvBps) * (BPS + limits_.penaltyBps) >= BPS * BPS ||
            checkWindow_ == 0 ||
            terms_.kinkBand > BANDS ||
            uint256(terms_.baseRateBps) +
                uint256(terms_.slopeBps) *
                BANDS +
                uint256(terms_.jumpBps) *
                (BANDS - terms_.kinkBand) >
            BPS ||
            terms_.reserveBps > BPS ||
            terms_.saleDiscountBps >= BPS ||
            // At an unchanged price, shares taken for a debt must sell for at least that debt.
            (BPS + limits_.penaltyBps) * (BPS - terms_.saleDiscountBps) < BPS * BPS ||
            stock_.decimals() != 6 ||
            dollar_.decimals() != 6
        ) revert BadConfig();

        stock = stock_;
        dollar = dollar_;
        priceSource = priceSource_;
        owner = msg.sender;
        maxLtvBps = limits_.maxLtvBps;
        liquidationLtvBps = limits_.liquidationLtvBps;
        closedMaxLtvBps = limits_.closedMaxLtvBps;
        closedLiquidationLtvBps = limits_.closedLiquidationLtvBps;
        penaltyBps = limits_.penaltyBps;
        maxPriceAge = maxPriceAge_;
        checkWindow = checkWindow_;
        checkBond = checkBond_;
        keeperReward = keeperReward_;
        baseRateBps = terms_.baseRateBps;
        slopeBps = terms_.slopeBps;
        kinkBand = terms_.kinkBand;
        jumpBps = terms_.jumpBps;
        reserveBps = terms_.reserveBps;
        readingGap = terms_.readingGap;
        readingLife = terms_.readingLife;
        saleDiscountBps = terms_.saleDiscountBps;
        accruedAt = uint64(block.timestamp);

        _totalDebt = FHE.asEuint64(0);
        FHE.allowThis(_totalDebt);
        _seizedShares = FHE.asEuint64(0);
        _writtenOffDebt = FHE.asEuint64(0);
        _forSale = FHE.asEuint64(0);
        _saleProceeds = FHE.asEuint64(0);
        _shareTotals();
    }

    // ------------------------------------------------------------------------------------------------
    // Reading
    // ------------------------------------------------------------------------------------------------

    /// @notice The encrypted collateral and debt of a borrower. Only that borrower can decrypt them.
    /// @dev The debt is as of `debtIndexOf(borrower)`. What is owed now is `debt * borrowIndexNow / that`.
    function positionOf(address borrower) external view returns (euint64 collateral, euint64 debt) {
        Position storage p = _positions[borrower];
        return (p.collateral, p.debt);
    }

    /// @notice The encrypted amount a lender has in the pool. Only that lender can decrypt it.
    /// @dev As of `supplyIndexOf(lender)`. What it is worth now is `amount * supplyIndexNow / that`.
    function suppliedOf(address lender) external view returns (euint64) {
        return _supplied[lender];
    }

    /// @notice Encrypted totals of collateral taken and debt written off by liquidations (owner only).
    function liquidationTotals() external view returns (euint64 seizedShares, euint64 writtenOffDebt) {
        return (_seizedShares, _writtenOffDebt);
    }

    /// @notice Encrypted totals of seized shares still for sale and of the dollars sales have brought in
    ///         (owner only).
    function saleTotals() external view returns (euint64 forSale, euint64 proceeds) {
        return (_forSale, _saleProceeds);
    }

    /// @notice What one whole seized share costs right now: the current price less the discount, rounded up.
    function salePrice() public view returns (uint64 price, bool usable) {
        (price, usable) = currentPrice();
        price = uint64((uint256(price) * (BPS - saleDiscountBps) + BPS - 1) / BPS);
    }

    /// @notice The open health check on a borrower, if any. `crossed` is decryptable by anyone.
    function openCheck(
        address borrower
    ) external view returns (ebool crossed, uint64 price, uint64 openedAt, address keeper, uint16 ltvBps) {
        HealthCheck storage c = _checks[borrower];
        return (c.crossed, c.price, c.openedAt, c.keeper, c.ltvBps);
    }

    /// @notice The two limits in force right now, and whether the stock's exchange is open.
    function limitsNow() public view returns (uint16 maxLtv, uint16 liquidationLtv, bool open) {
        open = priceSource.marketOpen();
        (maxLtv, liquidationLtv) = open
            ? (maxLtvBps, liquidationLtvBps)
            : (closedMaxLtvBps, closedLiquidationLtvBps);
    }

    /// @notice What borrowers pay per year right now, in hundredths of a percent. It rises with the lent-out
    ///         share of the pool at the last reading, and faster once that share is past `kinkBand` tenths.
    function borrowRateBps() public view returns (uint256 rate) {
        uint256 band = utilisationBand;
        rate = uint256(baseRateBps) + uint256(slopeBps) * band;
        if (band > kinkBand) rate += uint256(jumpBps) * (band - kinkBand);
    }

    /// @notice Both interest indices as they stand at this moment, including time not yet written to storage.
    function indicesNow() public view returns (uint128 borrowNow, uint128 supplyNow) {
        uint256 since = block.timestamp - accruedAt;
        uint256 rate = borrowRateBps();
        uint256 b = borrowIndex + (uint256(borrowIndex) * rate * since) / (BPS * YEAR);

        // Lenders are paid only while the last reading is alive.
        uint256 until = uint256(bandSettledAt) + readingLife;
        uint256 paid = accruedAt >= until ? 0 : (block.timestamp < until ? block.timestamp : until) - accruedAt;
        uint256 s = supplyIndex +
            (uint256(supplyIndex) * rate * utilisationBand * (BPS - reserveBps) * paid) /
            (uint256(BANDS) * BPS * BPS * YEAR);

        borrowNow = b > MAX_INDEX ? MAX_INDEX : uint128(b);
        supplyNow = s > MAX_INDEX ? MAX_INDEX : uint128(s);
    }

    /// @notice What lenders earn per year right now, in hundredths of a percent: the borrow rate, times the
    ///         lent-out share of the pool at the last reading, less the buffer. Zero once the reading is stale.
    function supplyRateBps() external view returns (uint256) {
        if (block.timestamp >= uint256(bandSettledAt) + readingLife) return 0;
        return (borrowRateBps() * utilisationBand * (BPS - reserveBps)) / (uint256(BANDS) * BPS);
    }

    /// @notice The reading that is waiting to be settled, if any. Anyone may decrypt it.
    function pendingReading() external view returns (euint8 band, uint64 askedAt) {
        return (_pendingBand, bandAskedAt);
    }

    /// @notice The price the market would use now, and whether it is fresh and inside the bounds.
    function currentPrice() public view returns (uint64 price, bool usable) {
        uint64 publishedAt;
        (price, publishedAt) = priceSource.latest();
        usable =
            price >= MIN_PRICE &&
            price <= MAX_PRICE &&
            publishedAt <= block.timestamp &&
            block.timestamp - publishedAt <= maxPriceAge;
    }

    // ------------------------------------------------------------------------------------------------
    // Lenders
    // ------------------------------------------------------------------------------------------------

    /// @notice Put dollars into the pool. The market must be an operator of the caller's dollar token.
    function supply(externalEuint64 amount, bytes calldata inputProof) external {
        euint64 current = _accruedSupply(msg.sender);
        euint64 moved = _pull(dollar, msg.sender, FHE.fromExternal(amount, inputProof));
        _supplied[msg.sender] = FHE.isInitialized(current) ? FHE.add(current, moved) : moved;
        _shareSupply(msg.sender);
        emit Supplied(msg.sender);
    }

    /// @notice Take dollars back out, up to what the caller supplied plus the interest it earned. If the pool
    ///         does not hold the amount right now (it is lent out), nothing moves.
    function withdrawSupply(externalEuint64 amount, bytes calldata inputProof) external {
        if (!FHE.isInitialized(_supplied[msg.sender])) revert NoPosition();
        euint64 current = _accruedSupply(msg.sender);

        euint64 out = FHE.min(FHE.fromExternal(amount, inputProof), current);
        euint64 sent = _push(dollar, msg.sender, out);
        _supplied[msg.sender] = FHE.sub(current, sent);
        _shareSupply(msg.sender);
        emit SupplyWithdrawn(msg.sender);
    }

    // ------------------------------------------------------------------------------------------------
    // Borrowers
    // ------------------------------------------------------------------------------------------------

    /// @notice Add stock as collateral. The market must be an operator of the caller's stock token.
    function deposit(externalEuint64 amount, bytes calldata inputProof) external {
        euint64 moved = _pull(stock, msg.sender, FHE.fromExternal(amount, inputProof));
        Position storage p = _positions[msg.sender];
        if (FHE.isInitialized(p.collateral)) {
            p.collateral = FHE.add(p.collateral, moved);
        } else {
            p.collateral = moved;
            p.debt = FHE.asEuint64(0);
            _accrue();
            debtIndexOf[msg.sender] = borrowIndex;
        }
        _sharePosition(p, msg.sender);
        emit Deposited(msg.sender);
    }

    /// @notice Borrow dollars. If the request would take the debt past the limit, nothing is lent and
    ///         nothing reverts, so an observer cannot tell a refused request from a granted one.
    function borrow(externalEuint64 amount, bytes calldata inputProof) external {
        Position storage p = _positions[msg.sender];
        if (!FHE.isInitialized(p.collateral)) revert NoPosition();
        (uint64 price, bool usable) = currentPrice();
        if (!usable) revert PriceUnavailable();
        (uint16 maxLtv, , ) = limitsNow();
        _accrueDebt(p, msg.sender);

        euint64 asked = FHE.fromExternal(amount, inputProof);
        euint128 debtAfter = FHE.add(FHE.asEuint128(p.debt), FHE.asEuint128(asked));
        ebool withinLimit = FHE.le(_scaled(debtAfter), _value(p.collateral, price, maxLtv));

        euint64 sent = _push(dollar, msg.sender, FHE.select(withinLimit, asked, FHE.asEuint64(0)));
        p.debt = FHE.add(p.debt, sent);
        _setTotalDebt(FHE.add(_totalDebt, sent));
        _sharePosition(p, msg.sender);
        emit Borrowed(msg.sender);
    }

    /// @notice Pay debt back, interest included. Anything above the debt is not taken.
    function repay(externalEuint64 amount, bytes calldata inputProof) external {
        Position storage p = _positions[msg.sender];
        if (!FHE.isInitialized(p.collateral)) revert NoPosition();
        _accrueDebt(p, msg.sender);

        euint64 moved = _pull(dollar, msg.sender, FHE.min(FHE.fromExternal(amount, inputProof), p.debt));
        p.debt = FHE.sub(p.debt, moved);
        _setTotalDebt(FHE.sub(_totalDebt, moved));
        _sharePosition(p, msg.sender);
        emit Repaid(msg.sender);
    }

    /// @notice Take collateral back. Nothing moves if the rest would not cover the debt at the limit.
    /// @dev When no usable price exists, a borrower with no debt can still withdraw.
    function withdraw(externalEuint64 amount, bytes calldata inputProof) external {
        Position storage p = _positions[msg.sender];
        if (!FHE.isInitialized(p.collateral)) revert NoPosition();
        (uint64 price, bool usable) = currentPrice();
        _accrueDebt(p, msg.sender);

        euint64 asked = FHE.fromExternal(amount, inputProof);
        ebool hasIt = FHE.le(asked, p.collateral);
        // Wraps when the caller asks for more than they have; `hasIt` then discards the result.
        euint64 rest = FHE.sub(p.collateral, asked);
        ebool covered;
        if (usable) {
            (uint16 maxLtv, , ) = limitsNow();
            covered = FHE.le(_scaled(FHE.asEuint128(p.debt)), _value(rest, price, maxLtv));
        } else {
            covered = FHE.eq(p.debt, uint64(0));
        }

        euint64 sent = _push(stock, msg.sender, FHE.select(FHE.and(hasIt, covered), asked, FHE.asEuint64(0)));
        p.collateral = FHE.sub(p.collateral, sent);
        _sharePosition(p, msg.sender);
        emit Withdrawn(msg.sender);
    }

    // ------------------------------------------------------------------------------------------------
    // Health checks and liquidation
    // ------------------------------------------------------------------------------------------------

    /// @notice Ask one question about a loan: is it over the liquidation limit in force, at the current price? The
    ///         answer is one encrypted bit that anyone may decrypt. The caller stakes `checkBond`: it comes
    ///         back with a reward when the answer is yes, and is forfeited when the answer is no, so asking
    ///         about healthy loans to learn something about them costs money every time.
    function checkHealth(address borrower) external payable {
        Position storage p = _positions[borrower];
        if (!FHE.isInitialized(p.collateral)) revert NoPosition();
        if (msg.value != checkBond) revert WrongBond();
        (uint64 price, bool usable) = currentPrice();
        if (!usable) revert PriceUnavailable();

        HealthCheck storage c = _checks[borrower];
        if (FHE.isInitialized(c.crossed)) {
            if (block.timestamp - c.openedAt <= checkWindow) revert CheckStillOpen();
            // The earlier keeper never settled: their bond is forfeited.
            keeperPot += checkBond;
        }

        // The question is about what is owed now, interest included.
        _accrueDebt(p, borrower);
        _sharePosition(p, borrower);

        (, uint16 liquidationLtv, ) = limitsNow();
        ebool crossed = _overLimit(p, price, liquidationLtv);
        FHE.allowThis(crossed);
        FHE.makePubliclyDecryptable(crossed);

        _checks[borrower] = HealthCheck({
            crossed: crossed,
            price: price,
            openedAt: uint64(block.timestamp),
            keeper: msg.sender,
            ltvBps: liquidationLtv
        });
        emit HealthCheckOpened(borrower, msg.sender, price);
    }

    /// @notice Settle a health check with the decrypted bit and the key management service's signatures.
    /// @dev The public bit says the loan was over its limit when the check was opened. The borrower may have
    ///      repaid or added collateral since, so the limit is tested again here, under encryption, at the
    ///      price and the limit of the check, and the liquidation only takes effect if the loan is still over. A borrower
    ///      who fixed the loan in time loses nothing, and nobody learns which of the two happened.
    function resolveHealth(address borrower, bool crossed, bytes calldata decryptionProof) external nonReentrant {
        HealthCheck memory c = _checks[borrower];
        if (!FHE.isInitialized(c.crossed)) revert NoOpenCheck();
        if (block.timestamp - c.openedAt > checkWindow) revert CheckExpired();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(c.crossed);
        FHE.checkSignatures(handles, abi.encode(crossed), decryptionProof);

        delete _checks[borrower];
        emit HealthCheckClosed(borrower, c.keeper, crossed);

        if (!crossed) {
            keeperPot += checkBond;
            return;
        }

        _liquidate(_positions[borrower], borrower, c.price, c.ltvBps);

        uint256 reward = keeperReward < keeperPot ? keeperReward : keeperPot;
        keeperPot -= reward;
        (bool paid, ) = c.keeper.call{value: checkBond + reward}("");
        if (!paid) revert PayoutFailed();
    }

    /// @notice Add to the pot that pays keepers.
    function fundKeeperPot() external payable {
        keeperPot += msg.value;
        emit KeeperPotFunded(msg.sender, msg.value);
    }

    // ------------------------------------------------------------------------------------------------
    // Sale of seized shares
    // ------------------------------------------------------------------------------------------------

    /// @notice Buy shares that liquidations took, at `salePrice()`, paid in dollars that go to the pool. The
    ///         market must be an operator of the caller's dollar token. The caller gets the amount asked for,
    ///         or all that is for sale if that is less, and pays for what they get. A caller who cannot pay
    ///         for it gets nothing and pays nothing. Nothing reverts because of an amount.
    /// @dev Only the buyer learns how many shares they got, from their own balance. Asking for more than
    ///      there is tells the buyer how much was for sale.
    function buySeized(externalEuint64 shares, bytes calldata inputProof) external {
        (uint64 price, bool usable) = salePrice();
        if (!usable) revert PriceUnavailable();

        euint64 lot = FHE.min(FHE.fromExternal(shares, inputProof), _forSale);
        // Keep the cost inside 64 bits, whatever the price.
        uint256 most = (uint256(type(uint64).max) * PRICE_UNIT) / price;
        if (most < type(uint64).max) lot = FHE.min(lot, uint64(most));

        // cost = lot * price / PRICE_UNIT, rounded up, so a sale never brings in less than its price.
        euint64 cost = FHE.asEuint64(
            FHE.div(FHE.add(FHE.mul(FHE.asEuint128(lot), uint128(price)), PRICE_UNIT - 1), PRICE_UNIT)
        );

        // The dollar token moves all of the cost or, when the buyer is short, nothing.
        euint64 paid = _pull(dollar, msg.sender, cost);
        euint64 sent = _push(stock, msg.sender, FHE.select(FHE.eq(paid, cost), lot, FHE.asEuint64(0)));

        _forSale = FHE.sub(_forSale, sent);
        _saleProceeds = FHE.add(_saleProceeds, paid);
        _shareTotals();
        emit SeizedSharesBought(msg.sender);
    }

    // ------------------------------------------------------------------------------------------------
    // Interest for lenders
    // ------------------------------------------------------------------------------------------------

    /// @notice Ask how much of the pool is lent out. The answer is one encrypted number from 0 to `BANDS`
    ///         (tenths, rounded down) that anyone may decrypt. Nothing else about the pool becomes public, and
    ///         this can be asked at most once per `readingGap`.
    /// @dev lent out = debt / (debt + dollars the market holds). The market's own dollar balance is a
    ///      ciphertext it is allowed to compute on. The stored debts leave out interest not yet brought up to
    ///      date, which makes the number err low, the safe side.
    function readUtilisation() external {
        if (bandAskedAt != 0 && block.timestamp - bandAskedAt < readingGap) revert ReadingTooSoon();

        euint64 held = dollar.confidentialBalanceOf(address(this));
        euint128 debt = FHE.asEuint128(_totalDebt);
        euint128 pool = FHE.isInitialized(held) ? FHE.add(debt, FHE.asEuint128(held)) : debt;

        // The band is the largest k with debt * BANDS >= pool * k. An empty pool reads as zero.
        euint128 scaledDebt = FHE.mul(debt, uint128(BANDS));
        euint8 band = FHE.asEuint8(0);
        euint128 step = pool;
        for (uint8 k = 1; k <= BANDS; ++k) {
            band = FHE.select(FHE.ge(scaledDebt, step), FHE.asEuint8(k), band);
            if (k < BANDS) step = FHE.add(step, pool);
        }
        band = FHE.select(FHE.eq(_totalDebt, uint64(0)), FHE.asEuint8(0), band);

        FHE.allowThis(band);
        FHE.makePubliclyDecryptable(band);
        _pendingBand = band;
        bandAskedAt = uint64(block.timestamp);
        emit UtilisationAsked(msg.sender);
    }

    /// @notice Settle a reading with the decrypted number and the key management service's signatures. From
    ///         here lenders are paid on that share of the pool until the reading runs out or is replaced.
    function settleUtilisation(uint8 band, bytes calldata decryptionProof) external {
        if (!FHE.isInitialized(_pendingBand)) revert NoOpenReading();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(_pendingBand);
        FHE.checkSignatures(handles, abi.encode(band), decryptionProof);

        // The old reading pays up to this moment, the new one from here.
        _accrue();
        utilisationBand = band;
        bandSettledAt = uint64(block.timestamp);
        _pendingBand = euint8.wrap(bytes32(0));
        emit UtilisationRead(band);
    }

    // ------------------------------------------------------------------------------------------------
    // Internals
    // ------------------------------------------------------------------------------------------------

    /// Moves both indices forward to now.
    function _accrue() private {
        if (block.timestamp == accruedAt) return;
        (borrowIndex, supplyIndex) = indicesNow();
        accruedAt = uint64(block.timestamp);
    }

    /// Brings a borrower's stored debt up to date: debt * index now / index at their last action.
    function _accrueDebt(Position storage p, address borrower) private {
        _accrue();
        uint128 from = debtIndexOf[borrower];
        if (from == borrowIndex) return;
        debtIndexOf[borrower] = borrowIndex;

        euint64 grown = _rescaled(p.debt, borrowIndex, from);
        _setTotalDebt(FHE.add(_totalDebt, FHE.sub(grown, p.debt)));
        p.debt = grown;
    }

    /// Returns a lender's balance brought up to date, and records that it now stands at the current index.
    function _accruedSupply(address lender) private returns (euint64 current) {
        _accrue();
        current = _supplied[lender];
        uint128 from = supplyIndexOf[lender];
        supplyIndexOf[lender] = supplyIndex;
        if (FHE.isInitialized(current) && from != supplyIndex) current = _rescaled(current, supplyIndex, from);
    }

    /// amount * to / from, rounded down. Both indices are under 2^64, so the product fits in 128 bits.
    function _rescaled(euint64 amount, uint128 to, uint128 from) private returns (euint64) {
        return FHE.asEuint64(FHE.div(FHE.mul(FHE.asEuint128(amount), to), from));
    }

    function _setTotalDebt(euint64 total) private {
        _totalDebt = total;
        FHE.allowThis(total);
    }

    /// Takes shares worth the debt plus the penalty, at the price of the check, and clears the debt. What is
    /// left of the collateral stays the borrower's. If the collateral is worth less than that, all of it goes.
    function _liquidate(Position storage p, address borrower, uint64 price, uint16 ltvBps) private {
        ebool stillOver = _overLimit(p, price, ltvBps);

        euint128 wanted = FHE.div(
            FHE.mul(FHE.asEuint128(p.debt), PRICE_UNIT * (BPS + penaltyBps)),
            uint128(price) * BPS
        );
        euint64 capped = FHE.asEuint64(FHE.min(wanted, FHE.asEuint128(p.collateral)));

        euint64 taken = FHE.select(stillOver, capped, FHE.asEuint64(0));
        euint64 writtenOff = FHE.select(stillOver, p.debt, FHE.asEuint64(0));

        p.collateral = FHE.sub(p.collateral, taken);
        p.debt = FHE.sub(p.debt, writtenOff);
        _setTotalDebt(FHE.sub(_totalDebt, writtenOff));
        _sharePosition(p, borrower);

        _seizedShares = FHE.add(_seizedShares, taken);
        _writtenOffDebt = FHE.add(_writtenOffDebt, writtenOff);
        _forSale = FHE.add(_forSale, taken);
        _shareTotals();
    }

    /// debt * PRICE_UNIT * BPS > collateral * price * ltvBps
    function _overLimit(Position storage p, uint64 price, uint16 ltvBps) private returns (ebool) {
        return FHE.gt(_scaled(FHE.asEuint128(p.debt)), _value(p.collateral, price, ltvBps));
    }

    function _scaled(euint128 debt) private returns (euint128) {
        return FHE.mul(debt, PRICE_UNIT * BPS);
    }

    function _value(euint64 collateral, uint64 price, uint16 ltvBps) private returns (euint128) {
        return FHE.mul(FHE.asEuint128(collateral), uint128(price) * ltvBps);
    }

    /// Moves `amount` of `token` from `from` into the market and returns what the token says it moved.
    function _pull(IERC7984 token, address from, euint64 amount) private returns (euint64 moved) {
        FHE.allowTransient(amount, address(token));
        moved = token.confidentialTransferFrom(from, address(this), amount);
    }

    /// Sends `amount` of `token` from the market to `to` and returns what the token says it moved.
    function _push(IERC7984 token, address to, euint64 amount) private returns (euint64 moved) {
        FHE.allowTransient(amount, address(token));
        moved = token.confidentialTransfer(to, amount);
    }

    function _sharePosition(Position storage p, address borrower) private {
        FHE.allowThis(p.collateral);
        FHE.allowThis(p.debt);
        FHE.allow(p.collateral, borrower);
        FHE.allow(p.debt, borrower);
    }

    function _shareSupply(address lender) private {
        FHE.allowThis(_supplied[lender]);
        FHE.allow(_supplied[lender], lender);
    }

    function _shareTotals() private {
        FHE.allowThis(_seizedShares);
        FHE.allowThis(_writtenOffDebt);
        FHE.allowThis(_forSale);
        FHE.allowThis(_saleProceeds);
        FHE.allow(_seizedShares, owner);
        FHE.allow(_writtenOffDebt, owner);
        FHE.allow(_forSale, owner);
        FHE.allow(_saleProceeds, owner);
    }
}
