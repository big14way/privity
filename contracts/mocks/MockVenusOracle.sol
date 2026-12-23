// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

/// @notice Stands in for Venus Protocol's oracle in the tests: one price per asset, and it can be made to fail.
contract MockVenusOracle {
    mapping(address asset => uint256) private _prices;
    bool public broken;

    error NoPrice();

    function setPrice(address asset, uint256 price) external {
        _prices[asset] = price;
    }

    function setBroken(bool broken_) external {
        broken = broken_;
    }

    function getPrice(address asset) external view returns (uint256) {
        if (broken || _prices[asset] == 0) revert NoPrice();
        return _prices[asset];
    }
}
