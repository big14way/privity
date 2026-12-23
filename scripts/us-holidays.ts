/**
 * Full-day holidays of the US stock exchanges from Christmas 2026 to the end of 2027, as the calendar contract
 * takes them: days since 1 January 1970. Source: the New York Stock Exchange's published holiday schedule.
 * Days when the exchanges close early (for example the day after Thanksgiving) are not in the list.
 */
export const US_MARKET_HOLIDAYS = [
  '2026-12-25', // Christmas Day
  '2027-01-01', // New Year's Day
  '2027-01-18', // Martin Luther King Jr. Day
  '2027-02-15', // Washington's Birthday
  '2027-03-26', // Good Friday
  '2027-05-31', // Memorial Day
  '2027-06-18', // Juneteenth, observed
  '2027-07-05', // Independence Day, observed
  '2027-09-06', // Labor Day
  '2027-11-25', // Thanksgiving Day
  '2027-12-24', // Christmas Day, observed
] as const;

export function holidayDayNumbers(): number[] {
  return US_MARKET_HOLIDAYS.map((date) => Date.parse(`${date}T00:00:00Z`) / 86_400_000);
}
