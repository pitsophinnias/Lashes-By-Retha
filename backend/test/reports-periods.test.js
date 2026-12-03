const { test } = require('node:test')
const assert = require('node:assert')
const periods = require('../src/reports/periods')

const DAY_MS = 24 * 60 * 60 * 1000

// ── Month ────────────────────────────────────────────────────────────────

test('monthRange: a leap-year February is 29 days', () => {
  const { start, end } = periods.monthRange('2024-02')
  assert.strictEqual((end.getTime() - start.getTime()) / DAY_MS, 29)
})

test('monthRange: a non-leap-year February is 28 days', () => {
  const { start, end } = periods.monthRange('2025-02')
  assert.strictEqual((end.getTime() - start.getTime()) / DAY_MS, 28)
})

test('monthRange: start/end are SAST midnights expressed as UTC instants (UTC+2, no DST)', () => {
  const { start, end } = periods.monthRange('2026-11')
  assert.strictEqual(start.toISOString(), '2026-10-31T22:00:00.000Z') // 1 Nov 2026 00:00 SAST
  assert.strictEqual(end.toISOString(), '2026-11-30T22:00:00.000Z') // 1 Dec 2026 00:00 SAST
})

test('monthKeyFromDate / previousMonthKey / sameMonthLastYearKey', () => {
  assert.strictEqual(periods.monthKeyFromDate(new Date('2026-11-15T10:00:00Z')), '2026-11')
  assert.strictEqual(periods.previousMonthKey('2026-01'), '2025-12')
  assert.strictEqual(periods.previousMonthKey('2026-11'), '2026-10')
  assert.strictEqual(periods.sameMonthLastYearKey('2026-11'), '2025-11')
})

test('monthLabel', () => {
  assert.strictEqual(periods.monthLabel('2026-11'), 'November 2026')
})

// ── Financial year naming ───────────────────────────────────────────────

test('fyYearForCalendar: March counts toward the FY it starts, Jan/Feb toward the FY it ends', () => {
  assert.strictEqual(periods.fyYearForCalendar(2026, 3), 2027) // March 2026 -> FY2027
  assert.strictEqual(periods.fyYearForCalendar(2026, 12), 2027) // December 2026 -> FY2027
  assert.strictEqual(periods.fyYearForCalendar(2027, 1), 2027) // January 2027 -> FY2027
  assert.strictEqual(periods.fyYearForCalendar(2027, 2), 2027) // February 2027 -> FY2027
  assert.strictEqual(periods.fyYearForCalendar(2027, 3), 2028) // March 2027 -> FY2028
})

test('quarterNumForMonth matches Mar-May/Jun-Aug/Sep-Nov/Dec-Feb', () => {
  assert.strictEqual(periods.quarterNumForMonth(3), 1)
  assert.strictEqual(periods.quarterNumForMonth(4), 1)
  assert.strictEqual(periods.quarterNumForMonth(5), 1)
  assert.strictEqual(periods.quarterNumForMonth(6), 2)
  assert.strictEqual(periods.quarterNumForMonth(8), 2)
  assert.strictEqual(periods.quarterNumForMonth(9), 3)
  assert.strictEqual(periods.quarterNumForMonth(11), 3)
  assert.strictEqual(periods.quarterNumForMonth(12), 4)
  assert.strictEqual(periods.quarterNumForMonth(1), 4)
  assert.strictEqual(periods.quarterNumForMonth(2), 4)
})

// ── Quarter ──────────────────────────────────────────────────────────────

test('quarterKeyFromDate: a date in each quarter resolves to the right FY quarter', () => {
  assert.strictEqual(periods.quarterKeyFromDate(new Date('2026-03-15T10:00:00Z')), 'FY2027-Q1')
  assert.strictEqual(periods.quarterKeyFromDate(new Date('2026-07-15T10:00:00Z')), 'FY2027-Q2')
  assert.strictEqual(periods.quarterKeyFromDate(new Date('2026-10-15T10:00:00Z')), 'FY2027-Q3')
  assert.strictEqual(periods.quarterKeyFromDate(new Date('2026-12-15T10:00:00Z')), 'FY2027-Q4')
  assert.strictEqual(periods.quarterKeyFromDate(new Date('2027-01-15T10:00:00Z')), 'FY2027-Q4')
  assert.strictEqual(periods.quarterKeyFromDate(new Date('2027-02-15T10:00:00Z')), 'FY2027-Q4')
})

test('quarterRange: Q4 (Dec-Feb) crosses the calendar year boundary correctly', () => {
  const { start, end } = periods.quarterRange('FY2027-Q4')
  assert.strictEqual(start.toISOString(), '2026-11-30T22:00:00.000Z') // 1 Dec 2026 00:00 SAST
  assert.strictEqual(end.toISOString(), '2027-02-28T22:00:00.000Z') // 1 Mar 2027 00:00 SAST
})

test('quarterRange: Q4 of a leap financial year still ends exactly at 1 March, Feb is 29 days inside it', () => {
  // FY2024 Q4 = Dec 2023 - Feb 2024 (2024 is a leap year)
  const { start, end } = periods.quarterRange('FY2024-Q4')
  assert.strictEqual((end.getTime() - start.getTime()) / DAY_MS, 31 + 31 + 29) // Dec + Jan + Feb(leap)
})

test('quarterLabel / previousQuarterKey / sameQuarterLastYearKey', () => {
  assert.strictEqual(periods.quarterLabel('FY2027-Q3'), 'Q3 FY2027')
  assert.strictEqual(periods.previousQuarterKey('FY2027-Q1'), 'FY2026-Q4')
  assert.strictEqual(periods.previousQuarterKey('FY2027-Q3'), 'FY2027-Q2')
  assert.strictEqual(periods.sameQuarterLastYearKey('FY2027-Q3'), 'FY2026-Q3')
})

test('monthKeysInQuarter: Q4 FY2027 is Dec 2026, Jan 2027, Feb 2027', () => {
  assert.deepStrictEqual(periods.monthKeysInQuarter('FY2027-Q4'), ['2026-12', '2027-01', '2027-02'])
})

// ── Year ─────────────────────────────────────────────────────────────────

test('yearKeyFromDate', () => {
  // 1 Mar 2026 00:01 SAST == 28 Feb 2026 22:01 UTC
  assert.strictEqual(periods.yearKeyFromDate(new Date('2026-02-28T22:01:00Z')), 'FY2027')
  // 28 Feb 2026 23:59 SAST == 28 Feb 2026 21:59 UTC - still in FY2026
  assert.strictEqual(periods.yearKeyFromDate(new Date('2026-02-28T21:59:00Z')), 'FY2026')
})

test('yearRange: FY2027 runs 1 March 2026 - 1 March 2027 (SAST), spanning a leap February', () => {
  const { start, end } = periods.yearRange('FY2027')
  assert.strictEqual(start.toISOString(), '2026-02-28T22:00:00.000Z') // 1 Mar 2026 00:00 SAST
  assert.strictEqual(end.toISOString(), '2027-02-28T22:00:00.000Z') // 1 Mar 2027 00:00 SAST
  // Includes Feb 2027 (28 days, not a leap year) - total days = 365
  assert.strictEqual((end.getTime() - start.getTime()) / DAY_MS, 365)
})

test('yearRange: FY2024 includes the leap February, so it is 366 days', () => {
  const { start, end } = periods.yearRange('FY2024')
  assert.strictEqual((end.getTime() - start.getTime()) / DAY_MS, 366)
})

test('monthKeysInYear: FY2027 is March 2026 through February 2027', () => {
  assert.deepStrictEqual(periods.monthKeysInYear('FY2027'), [
    '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08',
    '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02',
  ])
})

test('previousYearKey', () => {
  assert.strictEqual(periods.previousYearKey('FY2027'), 'FY2026')
})

// ── hasPeriodEnded / listEndedPeriodKeys (SAST boundary) ────────────────

test('hasPeriodEnded: exactly at the SAST midnight boundary counts as ended', () => {
  // 1 Feb 2026 00:00 SAST == 31 Jan 2026 22:00 UTC
  const boundary = new Date('2026-01-31T22:00:00.000Z')
  assert.strictEqual(periods.hasPeriodEnded('month', '2026-01', boundary), true)
})

test('hasPeriodEnded: one minute before the SAST boundary has not ended yet', () => {
  const justBefore = new Date('2026-01-31T21:59:00.000Z') // 23:59 SAST, still 31 Jan locally
  assert.strictEqual(periods.hasPeriodEnded('month', '2026-01', justBefore), false)
})

test('listEndedPeriodKeys: months from the first real data through to just before the current one', () => {
  const since = new Date('2026-09-10T00:00:00Z') // mid-September 2026
  const now = new Date('2026-12-05T00:00:00Z') // early December 2026
  assert.deepStrictEqual(periods.listEndedPeriodKeys('month', since, now), ['2026-09', '2026-10', '2026-11'])
})

test('listEndedPeriodKeys: quarters, including one that crosses the calendar year boundary', () => {
  const since = new Date('2026-04-01T00:00:00Z') // inside FY2027-Q1 (Mar-May 2026)
  const now = new Date('2027-03-15T00:00:00Z') // inside FY2028-Q1 - FY2027-Q4 (Dec 2026-Feb 2027) has ended by now
  assert.deepStrictEqual(periods.listEndedPeriodKeys('quarter', since, now), [
    'FY2027-Q1', 'FY2027-Q2', 'FY2027-Q3', 'FY2027-Q4',
  ])
})

test('mostRecentlyEndedPeriodKey: the current (not-yet-ended) period never counts, only the one before it', () => {
  assert.strictEqual(periods.mostRecentlyEndedPeriodKey('month', new Date('2026-11-15T10:00:00Z')), '2026-10')
  assert.strictEqual(periods.mostRecentlyEndedPeriodKey('quarter', new Date('2027-01-15T10:00:00Z')), 'FY2027-Q3') // currently in Q4 (Dec-Feb), Q3 (Sep-Nov) just ended
  assert.strictEqual(periods.mostRecentlyEndedPeriodKey('year', new Date('2026-04-01T00:00:00Z')), 'FY2026') // currently in FY2027, FY2026 just ended
})

test('listEndedPeriodKeys: nothing has ended yet if "since" is still the current period', () => {
  const now = new Date('2026-06-15T00:00:00Z')
  assert.deepStrictEqual(periods.listEndedPeriodKeys('month', now, now), [])
})

// ── Generic dispatch helpers ─────────────────────────────────────────────

test('rangeFor / labelFor / previousPeriodKey / sameLastYearKey dispatch correctly per type', () => {
  assert.deepStrictEqual(periods.rangeFor('month', '2026-11'), periods.monthRange('2026-11'))
  assert.strictEqual(periods.labelFor('quarter', 'FY2027-Q3'), 'Q3 FY2027')
  assert.strictEqual(periods.previousPeriodKey('year', 'FY2027'), 'FY2026')
  // A yearly report's "same period last year" is the same as "previous period"
  assert.strictEqual(periods.sameLastYearKey('year', 'FY2027'), periods.previousPeriodKey('year', 'FY2027'))
})

test('monthKeysIn dispatches per type, including the trivial month case', () => {
  assert.deepStrictEqual(periods.monthKeysIn('month', '2026-11'), ['2026-11'])
  assert.deepStrictEqual(periods.monthKeysIn('quarter', 'FY2027-Q4'), ['2026-12', '2027-01', '2027-02'])
})
