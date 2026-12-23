import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';

import { US_MARKET_HOLIDAYS, holidayDayNumbers } from '../scripts/us-holidays.ts';

const newYork = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  weekday: 'short',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

/** The same question answered by the computer's own time-zone data. */
function openInNewYork(timestamp: number) {
  const parts = Object.fromEntries(newYork.formatToParts(new Date(timestamp * 1000)).map((p) => [p.type, p.value]));
  const minute = Number(parts.hour) * 60 + Number(parts.minute);
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const weekday = !['Sat', 'Sun'].includes(parts.weekday);
  return weekday && minute >= 570 && minute < 960 && !(US_MARKET_HOLIDAYS as readonly string[]).includes(date);
}

const at = (iso: string) => Date.parse(iso) / 1000;

void describe('UsEquityCalendar', async function () {
  const { viem } = await network.create();
  const calendar = await viem.deployContract('UsEquityCalendar', [holidayDayNumbers()]);
  const isOpen = (timestamp: number) => calendar.read.isOpen([BigInt(timestamp)]);

  void it('opens at 9:30 and closes at 16:00 New York time, in winter and in summer', async function () {
    // Wednesday 13 January 2027: New York is five hours behind UTC.
    assert.equal(await isOpen(at('2027-01-13T14:29:59Z')), false);
    assert.equal(await isOpen(at('2027-01-13T14:30:00Z')), true);
    assert.equal(await isOpen(at('2027-01-13T20:59:59Z')), true);
    assert.equal(await isOpen(at('2027-01-13T21:00:00Z')), false);
    // Wednesday 14 July 2027: four hours behind.
    assert.equal(await isOpen(at('2027-07-14T13:29:59Z')), false);
    assert.equal(await isOpen(at('2027-07-14T13:30:00Z')), true);
    assert.equal(await isOpen(at('2027-07-14T19:59:59Z')), true);
    assert.equal(await isOpen(at('2027-07-14T20:00:00Z')), false);
  });

  void it('moves with the clocks on the right days: 14 March and 7 November 2027', async function () {
    assert.equal(await isOpen(at('2027-03-12T14:00:00Z')), false); // Friday before: 9:00 in New York
    assert.equal(await isOpen(at('2027-03-15T14:00:00Z')), true); // Monday after: 10:00
    assert.equal(await isOpen(at('2027-11-05T14:00:00Z')), true); // Friday before: 10:00
    assert.equal(await isOpen(at('2027-11-08T14:00:00Z')), false); // Monday after: 9:00
  });

  void it('is closed at weekends and on the listed holidays', async function () {
    assert.equal(await isOpen(at('2027-01-16T16:00:00Z')), false); // Saturday
    assert.equal(await isOpen(at('2027-01-17T16:00:00Z')), false); // Sunday
    assert.equal(await isOpen(at('2027-01-18T16:00:00Z')), false); // Martin Luther King Jr. Day, a Monday
    assert.equal(await isOpen(at('2027-01-19T16:00:00Z')), true);
    assert.equal(await isOpen(at('2027-03-26T16:00:00Z')), false); // Good Friday
    assert.equal(await calendar.read.holidayCount(), BigInt(US_MARKET_HOLIDAYS.length));
  });

  void it("agrees with the computer's own New York time at 4,000 moments across 2027", async function () {
    const start = at('2026-12-20T00:00:00Z');
    const step = 2 * 3600 + 23 * 60 + 11; // an odd step, so the samples fall all over the day
    const moments = Array.from({ length: 4000 }, (_, i) => start + i * step);
    const answers = await Promise.all(moments.map((t) => isOpen(t)));
    const wrong = moments.filter((t, i) => answers[i] !== openInNewYork(t));
    assert.deepEqual(
      wrong.map((t) => new Date(t * 1000).toISOString()),
      [],
    );
    assert.ok(answers.filter(Boolean).length > 700, 'the sample includes open moments');
  });
});
