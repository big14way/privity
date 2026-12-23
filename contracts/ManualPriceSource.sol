// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {IPriceSource} from "./IPriceSource.sol";

/// @title ManualPriceSource
/// @notice A stand-in price source: its owner types the price in. It exists so the market can be run and
///         tested end to end before a real feed is connected. It is not a price oracle.
contract ManualPriceSource is IPriceSource {
    address public immutable owner;
    uint64 private _price;
    uint64 private _publishedAt;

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

    function _set(uint64 price_) private {
        _price = price_;
        _publishedAt = uint64(block.timestamp);
        emit PriceSet(price_, uint64(block.timestamp));
    }
}
