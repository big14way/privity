// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

/// @notice Where the market reads the public share price from, and whether the stock's exchange is open.
interface IPriceSource {
    /// @return price Dollars per whole share, 8 decimals.
    /// @return publishedAt Unix time at which that price was published.
    function latest() external view returns (uint64 price, uint64 publishedAt);

    /// @return Whether the exchange the stock is listed on is in its regular session right now.
    function marketOpen() external view returns (bool);
}
