// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.24;

import {FHE, ebool, euint64, euint128, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title LienSpike
/// @notice First test of the risky part of Lien: a loan whose collateral, debt and loan-to-value stay
///         encrypted, and a liquidation that makes one bit public: "this loan crossed its limit".
/// @dev Balances are an internal ledger here. No tokens move yet, and the price is set by the owner.
contract LienSpike is ZamaMultiChainConfig {
    /// Collateral is counted in stock-token units with 6 decimals, debt in dollars with 6 decimals,
    /// and the price in dollars per whole share with 8 decimals.
    uint128 private constant PRICE_UNIT = 1e8;
    uint128 private constant BPS = 10_000;

    uint16 public immutable maxLtvBps;
    uint16 public immutable liquidationLtvBps;
    address public immutable owner;

    /// Dollars per whole share, 8 decimals. Public: only amounts are hidden.
    uint64 public price;

    struct Position {
        euint64 collateral;
        euint64 debt;
    }

    struct HealthCheck {
        ebool crossed;
        uint64 priceUsed;
        address keeper;
    }

    mapping(address borrower => Position) private _positions;
    mapping(address borrower => HealthCheck) private _checks;

    /// Collateral taken from liquidated loans and the debt written off against it. Both stay encrypted.
    euint64 private _seizedCollateral;
    euint64 private _writtenOffDebt;

    event Deposited(address indexed borrower);
    event Borrowed(address indexed borrower);
    event PriceSet(uint64 price);
    event HealthCheckOpened(address indexed borrower, bytes32 handle, uint64 priceUsed, address keeper);
    event HealthCheckClosed(address indexed borrower, bool crossed);
    event Liquidated(address indexed borrower, address indexed keeper);

    error NotOwner();
    error NoPosition();
    error NoOpenCheck();
    error PriceMoved();

    constructor(uint16 maxLtvBps_, uint16 liquidationLtvBps_, uint64 price_) {
        owner = msg.sender;
        maxLtvBps = maxLtvBps_;
        liquidationLtvBps = liquidationLtvBps_;
        price = price_;
        _seizedCollateral = FHE.asEuint64(0);
        _writtenOffDebt = FHE.asEuint64(0);
        FHE.allowThis(_seizedCollateral);
        FHE.allowThis(_writtenOffDebt);
        FHE.allow(_seizedCollateral, msg.sender);
        FHE.allow(_writtenOffDebt, msg.sender);
    }

    function setPrice(uint64 price_) external {
        if (msg.sender != owner) revert NotOwner();
        price = price_;
        emit PriceSet(price_);
    }

    function positionOf(address borrower) external view returns (euint64 collateral, euint64 debt) {
        Position storage p = _positions[borrower];
        return (p.collateral, p.debt);
    }

    function backstop() external view returns (euint64 seizedCollateral, euint64 writtenOffDebt) {
        return (_seizedCollateral, _writtenOffDebt);
    }

    function openCheck(address borrower) external view returns (bytes32 handle, uint64 priceUsed, address keeper) {
        HealthCheck storage c = _checks[borrower];
        return (FHE.toBytes32(c.crossed), c.priceUsed, c.keeper);
    }

    /// @notice Add encrypted collateral to the caller's position.
    function deposit(externalEuint64 amount, bytes calldata inputProof) external {
        euint64 added = FHE.fromExternal(amount, inputProof);
        Position storage p = _positions[msg.sender];
        p.collateral = FHE.isInitialized(p.collateral) ? FHE.add(p.collateral, added) : added;
        if (!FHE.isInitialized(p.debt)) {
            p.debt = FHE.asEuint64(0);
        }
        _share(p, msg.sender);
        emit Deposited(msg.sender);
    }

    /// @notice Borrow an encrypted amount. If it would take the loan over the limit, nothing is lent
    ///         and the call still succeeds, so an observer cannot tell which happened.
    function borrow(externalEuint64 amount, bytes calldata inputProof) external {
        Position storage p = _positions[msg.sender];
        if (!FHE.isInitialized(p.collateral)) revert NoPosition();

        euint64 asked = FHE.fromExternal(amount, inputProof);
        euint128 debtAfter = FHE.add(FHE.asEuint128(p.debt), FHE.asEuint128(asked));
        ebool withinLimit = FHE.le(_scaleDebt(debtAfter), _collateralValue(p.collateral, price, maxLtvBps));

        euint64 lent = FHE.select(withinLimit, asked, FHE.asEuint64(0));
        p.debt = FHE.add(p.debt, lent);
        _share(p, msg.sender);
        emit Borrowed(msg.sender);
    }

    /// @notice Anyone may ask whether a loan has crossed its liquidation limit at the current price.
    ///         The answer is one encrypted bit, marked for public decryption. Nothing else is revealed.
    function checkHealth(address borrower) external {
        Position storage p = _positions[borrower];
        if (!FHE.isInitialized(p.collateral)) revert NoPosition();

        ebool crossed = FHE.gt(
            _scaleDebt(FHE.asEuint128(p.debt)),
            _collateralValue(p.collateral, price, liquidationLtvBps)
        );
        FHE.allowThis(crossed);
        FHE.makePubliclyDecryptable(crossed);

        _checks[borrower] = HealthCheck({crossed: crossed, priceUsed: price, keeper: msg.sender});
        emit HealthCheckOpened(borrower, FHE.toBytes32(crossed), price, msg.sender);
    }

    /// @notice Close a health check with the decrypted bit and the proof that it is the real answer.
    ///         If the loan crossed its limit, its collateral moves to the backstop and its debt is
    ///         written off, both still encrypted.
    function resolveHealth(address borrower, bool crossed, bytes calldata decryptionProof) external {
        HealthCheck memory c = _checks[borrower];
        if (!FHE.isInitialized(c.crossed)) revert NoOpenCheck();
        if (c.priceUsed != price) revert PriceMoved();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(c.crossed);
        FHE.checkSignatures(handles, abi.encode(crossed), decryptionProof);

        delete _checks[borrower];
        emit HealthCheckClosed(borrower, crossed);
        if (!crossed) return;

        Position storage p = _positions[borrower];
        _seizedCollateral = FHE.add(_seizedCollateral, p.collateral);
        _writtenOffDebt = FHE.add(_writtenOffDebt, p.debt);
        FHE.allowThis(_seizedCollateral);
        FHE.allowThis(_writtenOffDebt);
        FHE.allow(_seizedCollateral, owner);
        FHE.allow(_writtenOffDebt, owner);

        p.collateral = FHE.asEuint64(0);
        p.debt = FHE.asEuint64(0);
        _share(p, borrower);
        emit Liquidated(borrower, c.keeper);
    }

    /// Debt in dollars (6 decimals), scaled so it can be compared with `_collateralValue`.
    function _scaleDebt(euint128 debt) private returns (euint128) {
        return FHE.mul(debt, PRICE_UNIT * BPS);
    }

    /// Collateral worth at `price_`, cut to `ltvBps` of its value, on the same scale as `_scaleDebt`.
    function _collateralValue(euint64 collateral, uint64 price_, uint16 ltvBps) private returns (euint128) {
        return FHE.mul(FHE.asEuint128(collateral), uint128(price_) * ltvBps);
    }

    function _share(Position storage p, address borrower) private {
        FHE.allowThis(p.collateral);
        FHE.allowThis(p.debt);
        FHE.allow(p.collateral, borrower);
        FHE.allow(p.debt, borrower);
    }
}
