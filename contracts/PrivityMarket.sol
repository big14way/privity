// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, ebool, euint64, euint128, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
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
contract PrivityMarket is ZamaMultiChainConfig {
    /// Stock and dollar amounts have 6 decimals; the price is dollars per whole share with 8 decimals.
    uint128 private constant PRICE_UNIT = 1e8;
    uint128 private constant BPS = 10_000;

    /// Bounds on the price the market accepts. The upper bound keeps `collateral * price * ltv` inside 128
    /// bits for any 64-bit collateral: 2^64 * 1e14 * 1e4 < 2^128.
    uint64 public constant MIN_PRICE = 1e4; // $0.0001
    uint64 public constant MAX_PRICE = 1e14; // $1,000,000

    IERC7984 public immutable stock;
    IERC7984 public immutable dollar;
    IPriceSource public immutable priceSource;
    address public immutable owner;

    /// Borrowing and withdrawing must leave debt at or under this share of the collateral's value.
    uint16 public immutable maxLtvBps;
    /// A loan above this share of its collateral's value can be liquidated.
    uint16 public immutable liquidationLtvBps;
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
    }

    mapping(address borrower => Position) private _positions;
    mapping(address borrower => HealthCheck) private _checks;
    mapping(address lender => euint64) private _supplied;

    /// Running totals of what liquidations took and wrote off. Only the owner can decrypt them.
    euint64 private _seizedShares;
    euint64 private _writtenOffDebt;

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

    error BadConfig();
    error NoPosition();
    error PriceUnavailable();
    error WrongBond();
    error CheckStillOpen();
    error NoOpenCheck();
    error CheckExpired();
    error Reentered();
    error PayoutFailed();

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
        uint16 maxLtvBps_,
        uint16 liquidationLtvBps_,
        uint16 penaltyBps_,
        uint32 maxPriceAge_,
        uint32 checkWindow_,
        uint256 checkBond_,
        uint256 keeperReward_
    ) {
        if (
            maxLtvBps_ == 0 ||
            maxLtvBps_ >= liquidationLtvBps_ ||
            liquidationLtvBps_ >= BPS ||
            penaltyBps_ >= BPS ||
            checkWindow_ == 0 ||
            stock_.decimals() != 6 ||
            dollar_.decimals() != 6
        ) revert BadConfig();

        stock = stock_;
        dollar = dollar_;
        priceSource = priceSource_;
        owner = msg.sender;
        maxLtvBps = maxLtvBps_;
        liquidationLtvBps = liquidationLtvBps_;
        penaltyBps = penaltyBps_;
        maxPriceAge = maxPriceAge_;
        checkWindow = checkWindow_;
        checkBond = checkBond_;
        keeperReward = keeperReward_;

        _seizedShares = FHE.asEuint64(0);
        _writtenOffDebt = FHE.asEuint64(0);
        _shareTotals();
    }

    // ------------------------------------------------------------------------------------------------
    // Reading
    // ------------------------------------------------------------------------------------------------

    /// @notice The encrypted collateral and debt of a borrower. Only that borrower can decrypt them.
    function positionOf(address borrower) external view returns (euint64 collateral, euint64 debt) {
        Position storage p = _positions[borrower];
        return (p.collateral, p.debt);
    }

    /// @notice The encrypted amount a lender has in the pool. Only that lender can decrypt it.
    function suppliedOf(address lender) external view returns (euint64) {
        return _supplied[lender];
    }

    /// @notice Encrypted totals of collateral taken and debt written off by liquidations (owner only).
    function liquidationTotals() external view returns (euint64 seizedShares, euint64 writtenOffDebt) {
        return (_seizedShares, _writtenOffDebt);
    }

    /// @notice The open health check on a borrower, if any. `crossed` is decryptable by anyone.
    function openCheck(
        address borrower
    ) external view returns (ebool crossed, uint64 price, uint64 openedAt, address keeper) {
        HealthCheck storage c = _checks[borrower];
        return (c.crossed, c.price, c.openedAt, c.keeper);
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
        euint64 moved = _pull(dollar, msg.sender, FHE.fromExternal(amount, inputProof));
        euint64 current = _supplied[msg.sender];
        _supplied[msg.sender] = FHE.isInitialized(current) ? FHE.add(current, moved) : moved;
        _shareSupply(msg.sender);
        emit Supplied(msg.sender);
    }

    /// @notice Take dollars back out, up to what the caller supplied. If the pool does not hold the amount
    ///         right now (it is lent out), nothing moves.
    function withdrawSupply(externalEuint64 amount, bytes calldata inputProof) external {
        euint64 current = _supplied[msg.sender];
        if (!FHE.isInitialized(current)) revert NoPosition();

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

        euint64 asked = FHE.fromExternal(amount, inputProof);
        euint128 debtAfter = FHE.add(FHE.asEuint128(p.debt), FHE.asEuint128(asked));
        ebool withinLimit = FHE.le(_scaled(debtAfter), _value(p.collateral, price, maxLtvBps));

        euint64 sent = _push(dollar, msg.sender, FHE.select(withinLimit, asked, FHE.asEuint64(0)));
        p.debt = FHE.add(p.debt, sent);
        _sharePosition(p, msg.sender);
        emit Borrowed(msg.sender);
    }

    /// @notice Pay debt back. Anything above the debt is not taken.
    function repay(externalEuint64 amount, bytes calldata inputProof) external {
        Position storage p = _positions[msg.sender];
        if (!FHE.isInitialized(p.collateral)) revert NoPosition();

        euint64 moved = _pull(dollar, msg.sender, FHE.min(FHE.fromExternal(amount, inputProof), p.debt));
        p.debt = FHE.sub(p.debt, moved);
        _sharePosition(p, msg.sender);
        emit Repaid(msg.sender);
    }

    /// @notice Take collateral back. Nothing moves if the rest would not cover the debt at the limit.
    /// @dev When no usable price exists, a borrower with no debt can still withdraw.
    function withdraw(externalEuint64 amount, bytes calldata inputProof) external {
        Position storage p = _positions[msg.sender];
        if (!FHE.isInitialized(p.collateral)) revert NoPosition();
        (uint64 price, bool usable) = currentPrice();

        euint64 asked = FHE.fromExternal(amount, inputProof);
        ebool hasIt = FHE.le(asked, p.collateral);
        // Wraps when the caller asks for more than they have; `hasIt` then discards the result.
        euint64 rest = FHE.sub(p.collateral, asked);
        ebool covered = usable
            ? FHE.le(_scaled(FHE.asEuint128(p.debt)), _value(rest, price, maxLtvBps))
            : FHE.eq(p.debt, uint64(0));

        euint64 sent = _push(stock, msg.sender, FHE.select(FHE.and(hasIt, covered), asked, FHE.asEuint64(0)));
        p.collateral = FHE.sub(p.collateral, sent);
        _sharePosition(p, msg.sender);
        emit Withdrawn(msg.sender);
    }

    // ------------------------------------------------------------------------------------------------
    // Health checks and liquidation
    // ------------------------------------------------------------------------------------------------

    /// @notice Ask one question about a loan: is it over the liquidation limit at the current price? The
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

        ebool crossed = _overLimit(p, price);
        FHE.allowThis(crossed);
        FHE.makePubliclyDecryptable(crossed);

        _checks[borrower] = HealthCheck({
            crossed: crossed,
            price: price,
            openedAt: uint64(block.timestamp),
            keeper: msg.sender
        });
        emit HealthCheckOpened(borrower, msg.sender, price);
    }

    /// @notice Settle a health check with the decrypted bit and the key management service's signatures.
    /// @dev The public bit says the loan was over its limit when the check was opened. The borrower may have
    ///      repaid or added collateral since, so the limit is tested again here, under encryption, at the
    ///      price of the check, and the liquidation only takes effect if the loan is still over. A borrower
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

        _liquidate(_positions[borrower], borrower, c.price);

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
    // Internals
    // ------------------------------------------------------------------------------------------------

    /// Takes shares worth the debt plus the penalty, at the price of the check, and clears the debt. What is
    /// left of the collateral stays the borrower's. If the collateral is worth less than that, all of it goes.
    function _liquidate(Position storage p, address borrower, uint64 price) private {
        ebool stillOver = _overLimit(p, price);

        euint128 wanted = FHE.div(
            FHE.mul(FHE.asEuint128(p.debt), PRICE_UNIT * (BPS + penaltyBps)),
            uint128(price) * BPS
        );
        euint64 capped = FHE.asEuint64(FHE.min(wanted, FHE.asEuint128(p.collateral)));

        euint64 taken = FHE.select(stillOver, capped, FHE.asEuint64(0));
        euint64 writtenOff = FHE.select(stillOver, p.debt, FHE.asEuint64(0));

        p.collateral = FHE.sub(p.collateral, taken);
        p.debt = FHE.sub(p.debt, writtenOff);
        _sharePosition(p, borrower);

        _seizedShares = FHE.add(_seizedShares, taken);
        _writtenOffDebt = FHE.add(_writtenOffDebt, writtenOff);
        _shareTotals();
    }

    /// debt * PRICE_UNIT * BPS > collateral * price * liquidationLtvBps
    function _overLimit(Position storage p, uint64 price) private returns (ebool) {
        return FHE.gt(_scaled(FHE.asEuint128(p.debt)), _value(p.collateral, price, liquidationLtvBps));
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
        FHE.allow(_seizedShares, owner);
        FHE.allow(_writtenOffDebt, owner);
    }
}
