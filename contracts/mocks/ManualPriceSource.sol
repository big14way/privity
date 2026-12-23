// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {IPriceSource} from "../IPriceSource.sol";

/// @title ManualPriceSource
/// @notice A price source for tests: its owner types the price in, and the price ages like a real one, so
///         the market's handling of a stale price can be tested. It is not a price oracle.
contract ManualPriceSource is IPriceSource {
    address public immutable owner;
    uint64 private _price;
    uint64 private _publishedAt;
    /// Whether the stock's exchange is in session. The tests switch it by hand.
    bool public marketOpen = true;

    event PriceSet(uint64 price, uint64 publishedAt);

    error NotOwner();

    constructor(uint64 price_) {
        owner = msg.sender;
        _set(price_);
    }

    function setPrice(uint64 price_) external {
        if (msg.sender != owner) revert NotOwner();
        _set(price_);
    }

    /// @inheritdoc IPriceSource
    function latest() external view returns (uint64 price, uint64 publishedAt) {
        return (_price, _publishedAt);
    }

    function setMarketOpen(bool open) external {
        if (msg.sender != owner) revert NotOwner();
        marketOpen = open;
    }

    function _set(uint64 price_) private {
        _price = price_;
        _publishedAt = uint64(block.timestamp);
        emit PriceSet(price_, uint64(block.timestamp));
    }
}
