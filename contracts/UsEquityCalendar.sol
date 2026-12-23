// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

/// @title UsEquityCalendar
/// @notice Says whether the US stock exchanges are in their regular session at a given time: Monday to Friday,
///         9:30 to 16:00 New York time, except on the full-day holidays listed at deployment.
/// @dev New York time is worked out here from the US daylight saving rule in force since 2007: clocks are an
///      hour ahead from the second Sunday of March to the first Sunday of November. The holiday list is fixed
///      at deployment and nobody can change it. Limits: a day when the exchanges close early counts as a full
///      session, and a holiday that is not on the list counts as an ordinary day.
contract UsEquityCalendar {
    uint256 private constant DAY = 1 days;
    uint256 private constant OPENS = 9 hours + 30 minutes;
    uint256 private constant CLOSES = 16 hours;

    /// Full-day holidays, each as a number of days since 1 January 1970 in New York's own calendar.
    mapping(uint256 day => bool) public isHoliday;
    uint256 public immutable holidayCount;

    constructor(uint32[] memory holidays_) {
        for (uint256 i = 0; i < holidays_.length; ++i) isHoliday[holidays_[i]] = true;
        holidayCount = holidays_.length;
    }

    /// @notice Whether the regular session is open at `timestamp` (Unix time).
    function isOpen(uint256 timestamp) external view returns (bool) {
        (uint256 day, uint256 second) = newYorkTime(timestamp);
        uint256 weekday = (day + 4) % 7; // 0 is Sunday: 1 January 1970 was a Thursday
        return weekday >= 1 && weekday <= 5 && second >= OPENS && second < CLOSES && !isHoliday[day];
    }

    /// @notice New York's local day (days since 1 January 1970) and second of that day at `timestamp`.
    /// @dev Exact except between 1:00 and 3:00 at night on the two days the clocks change.
    function newYorkTime(uint256 timestamp) public pure returns (uint256 day, uint256 second) {
        uint256 local = timestamp - 5 hours;
        if (_summerTime(local / DAY)) local += 1 hours;
        return (local / DAY, local % DAY);
    }

    function _summerTime(uint256 day) private pure returns (bool) {
        (uint256 year, uint256 month, uint256 dayOfMonth) = _civil(day);
        if (month < 3 || month > 11) return false;
        if (month > 3 && month < 11) return true;
        if (month == 3) return dayOfMonth >= _firstSunday(year, 3) + 7;
        return dayOfMonth < _firstSunday(year, 11);
    }

    /// The day of the month of the first Sunday of `month`.
    function _firstSunday(uint256 year, uint256 month) private pure returns (uint256) {
        uint256 weekdayOfFirst = (_days(year, month, 1) + 4) % 7;
        return 1 + ((7 - weekdayOfFirst) % 7);
    }

    /// Days since 1 January 1970 to a calendar date (Howard Hinnant's civil_from_days).
    function _civil(uint256 z) private pure returns (uint256 year, uint256 month, uint256 dayOfMonth) {
        z += 719468;
        uint256 era = z / 146097;
        uint256 doe = z - era * 146097;
        uint256 yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
        uint256 doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        uint256 mp = (5 * doy + 2) / 153;
        dayOfMonth = doy - (153 * mp + 2) / 5 + 1;
        month = mp < 10 ? mp + 3 : mp - 9;
        year = yoe + era * 400 + (month <= 2 ? 1 : 0);
    }

    /// A calendar date to days since 1 January 1970 (Howard Hinnant's days_from_civil).
    function _days(uint256 year, uint256 month, uint256 dayOfMonth) private pure returns (uint256) {
        if (month <= 2) year -= 1;
        uint256 era = year / 400;
        uint256 yoe = year - era * 400;
        uint256 doy = (153 * (month > 2 ? month - 3 : month + 9) + 2) / 5 + dayOfMonth - 1;
        uint256 doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
        return era * 146097 + doe - 719468;
    }
}
