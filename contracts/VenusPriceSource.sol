// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";

import {IPriceSource} from "./IPriceSource.sol";

/// @notice The one call this contract makes on Venus Protocol's price oracle.
interface IVenusOracle {
    /// @return The price of one whole token in dollars, scaled by 10^(36 - the token's decimals).
    function getPrice(address asset) external view returns (uint256);
}

/// @notice The one call this contract makes on the calendar.
interface ISessionCalendar {
    function isOpen(uint256 timestamp) external view returns (bool);
}

/// @title VenusPriceSource
/// @notice Gives the market the share price that Venus Protocol's own oracle reports for the stock token, and
///         says whether the US stock exchanges are open. Nobody at Privity sets or can change the price.
/// @dev Venus lends against tokenized stocks on BNB Smart Chain and prices them through its oracle. On mainnet
///      that oracle is fed by signed stock feeds and refuses a stale price itself. On testnet Venus sets a
///      fixed test price by governance, so a deployment made with `drills` on lets anyone make the price fall
///      by up to 60% for 15 minutes, to watch a loan cross its limit and be liquidated. A fall applies to
///      every loan in the market while it lasts. With `drills` off the two drill functions always revert.
contract VenusPriceSource is IPriceSource {
    uint16 private constant BPS = 10_000;
    uint16 public constant MAX_FALL_BPS = 6000;
    uint32 public constant FALL_SECONDS = 15 minutes;

    IVenusOracle public immutable venusOracle;
    /// The stock token as Venus lists it (the token under the confidential wrapper).
    address public immutable asset;
    ISessionCalendar public immutable calendar;
    bool public immutable drills;
    /// Venus's price divided by this is dollars per whole share with 8 decimals.
    uint256 private immutable _scale;

    uint16 private _fallBps;
    uint64 public fallUntil;

    event FallSimulated(address indexed by, uint16 fallBps, uint64 until);
    event FallEnded(address indexed by);

    error BadConfig();
    error DrillsOff();
    error FallTooLarge();

    constructor(IVenusOracle venusOracle_, address asset_, ISessionCalendar calendar_, bool drills_) {
        uint8 decimals = IERC20Metadata(asset_).decimals();
        if (address(venusOracle_) == address(0) || address(calendar_) == address(0) || decimals > 28)
            revert BadConfig();
        venusOracle = venusOracle_;
        asset = asset_;
        calendar = calendar_;
        drills = drills_;
        _scale = 10 ** (28 - decimals);
    }

    /// @notice Make the price fall by `fallBps` hundredths of a percent for the next 15 minutes (testnet only).
    function simulateFall(uint16 fallBps_) external {
        if (!drills) revert DrillsOff();
        if (fallBps_ > MAX_FALL_BPS) revert FallTooLarge();
        _fallBps = fallBps_;
        fallUntil = uint64(block.timestamp) + FALL_SECONDS;
        emit FallSimulated(msg.sender, fallBps_, fallUntil);
    }

    /// @notice End a simulated fall early (testnet only).
    function endFall() external {
        if (!drills) revert DrillsOff();
        fallUntil = 0;
        emit FallEnded(msg.sender);
    }

    /// @notice The simulated fall in force right now, in hundredths of a percent (0 when there is none).
    function activeFallBps() public view returns (uint16) {
        return block.timestamp < fallUntil ? _fallBps : 0;
    }

    /// @notice Venus's price for the stock token, before any simulated fall: dollars per share, 8 decimals.
    ///         Zero when Venus's oracle gives no price.
    function venusPrice() public view returns (uint64) {
        try venusOracle.getPrice(asset) returns (uint256 raw) {
            uint256 price = raw / _scale;
            return price > type(uint64).max ? 0 : uint64(price);
        } catch {
            return 0;
        }
    }

    /// @inheritdoc IPriceSource
    /// @dev Venus's oracle reverts instead of returning a stale price, so a price it returns is current. When
    ///      it gives none, the price here is zero, which the market treats as unusable.
    function latest() external view returns (uint64 price, uint64 publishedAt) {
        price = uint64((uint256(venusPrice()) * (BPS - activeFallBps())) / BPS);
        publishedAt = uint64(block.timestamp);
    }

    /// @inheritdoc IPriceSource
    function marketOpen() external view returns (bool) {
        return calendar.isOpen(block.timestamp);
    }
}
