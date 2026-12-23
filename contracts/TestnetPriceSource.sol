// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {IPriceSource} from "./IPriceSource.sol";

/// @title TestnetPriceSource
/// @notice The price source of the testnet deployment. It is a stand-in, not an oracle: its owner types the
///         share price in, and the price is reported as current. On a mainnet the market would be deployed
///         with a signed price feed behind the same `IPriceSource` interface.
/// @dev It also carries a switch that only makes sense on a testnet: anyone may make the price fall by up to
///      60% for 15 minutes, so that anyone can watch a loan cross its limit and be liquidated without waiting
///      for a real market move. The fall applies to every loan in the market while it lasts.
contract TestnetPriceSource is IPriceSource {
    uint16 private constant BPS = 10_000;
    uint16 public constant MAX_FALL_BPS = 6000;
    uint32 public constant FALL_SECONDS = 15 minutes;

    address public immutable owner;

    /// Dollars per whole share, 8 decimals, before any simulated fall.
    uint64 public basePrice;
    uint16 private _fallBps;
    uint64 public fallUntil;

    event BasePriceSet(uint64 price);
    event FallSimulated(address indexed by, uint16 fallBps, uint64 until);
    event FallEnded(address indexed by);

    error NotOwner();
    error FallTooLarge();

    constructor(uint64 basePrice_) {
        owner = msg.sender;
        basePrice = basePrice_;
        emit BasePriceSet(basePrice_);
    }

    function setBasePrice(uint64 basePrice_) external {
        if (msg.sender != owner) revert NotOwner();
        basePrice = basePrice_;
        emit BasePriceSet(basePrice_);
    }

    /// @notice Make the price fall by `fallBps` hundredths of a percent for the next 15 minutes.
    function simulateFall(uint16 fallBps_) external {
        if (fallBps_ > MAX_FALL_BPS) revert FallTooLarge();
        _fallBps = fallBps_;
        fallUntil = uint64(block.timestamp) + FALL_SECONDS;
        emit FallSimulated(msg.sender, fallBps_, fallUntil);
    }

    /// @notice End a simulated fall early.
    function endFall() external {
        fallUntil = 0;
        emit FallEnded(msg.sender);
    }

    /// @notice The simulated fall in force right now, in hundredths of a percent (0 when there is none).
    function activeFallBps() public view returns (uint16) {
        return block.timestamp < fallUntil ? _fallBps : 0;
    }

    /// @inheritdoc IPriceSource
    function latest() external view returns (uint64 price, uint64 publishedAt) {
        price = uint64((uint256(basePrice) * (BPS - activeFallBps())) / BPS);
        publishedAt = uint64(block.timestamp);
    }
}
