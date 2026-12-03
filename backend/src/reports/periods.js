// Period maths for business reports - all in SA time (Africa/Johannesburg),
// which is UTC+2 year-round with no daylight saving, so a fixed offset is
// exact (not an approximation) rather than needing a timezone library.
//
// Financial year: 1 March to the end of February, named by the calendar
// year it ends in (1 Mar 2026 - 28/29 Feb 2027 = "FY2027"). Quarters within
// it: Q1 Mar-May, Q2 Jun-Aug, Q3 Sep-Nov, Q4 Dec-Feb (Q4 spans a calendar
// year boundary - e.g. Q4 of FY2027 is Dec 2026 - Feb 2027).
//
// Key formats: month "YYYY-MM", quarter "FY{yyyy}-Q{n}", year "FY{yyyy}".
// A range's `end` is always exclusive - the instant the next period starts.
const SA_OFFSET_MS = 2 * 60 * 60 * 1000

const pad2 = (n) => String(n).padStart(2, '0')

// The calendar date (as seen in SA local time) that a given instant falls
// on - a fixed +2h shift read back out with UTC getters.
const saParts = (date = new Date()) => {
  const shifted = new Date(date.getTime() + SA_OFFSET_MS)
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() }
}

// The UTC instant of SA-local midnight on the given SA calendar date.
// Relies on JS Date normalising an out-of-range month (13 -> next Jan) -
// used throughout this module to roll quarter/year boundaries over cleanly.
const saMidnightUTC = (year, month, day = 1) =>
  new Date(Date.UTC(year, month - 1, day, 0, 0, 0) - SA_OFFSET_MS)

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

// ── Month ────────────────────────────────────────────────────────────────
const MONTH_KEY_RE = /^(\d{4})-(\d{2})$/
const monthKey = (year, month) => `${year}-${pad2(month)}`
const parseMonthKey = (key) => {
  const m = MONTH_KEY_RE.exec(key)
  if (!m) throw new Error(`Invalid month key: ${key}`)
  return { year: parseInt(m[1], 10), month: parseInt(m[2], 10) }
}
const monthKeyFromDate = (date = new Date()) => {
  const p = saParts(date)
  return monthKey(p.year, p.month)
}
const monthRange = (key) => {
  const { year, month } = parseMonthKey(key)
  return { start: saMidnightUTC(year, month, 1), end: saMidnightUTC(year, month + 1, 1) }
}
const monthLabel = (key) => {
  const { year, month } = parseMonthKey(key)
  return `${MONTH_NAMES[month - 1]} ${year}`
}
const previousMonthKey = (key) => {
  const { year, month } = parseMonthKey(key)
  return month === 1 ? monthKey(year - 1, 12) : monthKey(year, month - 1)
}
const sameMonthLastYearKey = (key) => {
  const { year, month } = parseMonthKey(key)
  return monthKey(year - 1, month)
}

// ── Financial year / quarter helpers ────────────────────────────────────
const fyYearForCalendar = (year, month) => (month >= 3 ? year + 1 : year)
// 1 = March ... 12 = February
const fyMonthIndex = (month) => ((month - 3 + 12) % 12) + 1
const quarterNumForMonth = (month) => Math.ceil(fyMonthIndex(month) / 3)
const QUARTER_START_MONTH = { 1: 3, 2: 6, 3: 9, 4: 12 }
// Quarter N's first calendar month/year - quarter 4 (Dec-Feb) starts in
// December of fyYear-1.
const quarterStartCalendar = (fyYear, quarter) => ({ year: fyYear - 1, month: QUARTER_START_MONTH[quarter] })

// ── Quarter ──────────────────────────────────────────────────────────────
const QUARTER_KEY_RE = /^FY(\d{4})-Q([1-4])$/
const quarterKey = (fyYear, quarter) => `FY${fyYear}-Q${quarter}`
const parseQuarterKey = (key) => {
  const m = QUARTER_KEY_RE.exec(key)
  if (!m) throw new Error(`Invalid quarter key: ${key}`)
  return { fyYear: parseInt(m[1], 10), quarter: parseInt(m[2], 10) }
}
const quarterKeyFromDate = (date = new Date()) => {
  const p = saParts(date)
  return quarterKey(fyYearForCalendar(p.year, p.month), quarterNumForMonth(p.month))
}
const quarterRange = (key) => {
  const { fyYear, quarter } = parseQuarterKey(key)
  const { year, month } = quarterStartCalendar(fyYear, quarter)
  return { start: saMidnightUTC(year, month, 1), end: saMidnightUTC(year, month + 3, 1) }
}
const quarterLabel = (key) => {
  const { fyYear, quarter } = parseQuarterKey(key)
  return `Q${quarter} FY${fyYear}`
}
const previousQuarterKey = (key) => {
  const { fyYear, quarter } = parseQuarterKey(key)
  return quarter === 1 ? quarterKey(fyYear - 1, 4) : quarterKey(fyYear, quarter - 1)
}
const sameQuarterLastYearKey = (key) => {
  const { fyYear, quarter } = parseQuarterKey(key)
  return quarterKey(fyYear - 1, quarter)
}
const monthKeysInQuarter = (key) => {
  const { fyYear, quarter } = parseQuarterKey(key)
  const { year, month } = quarterStartCalendar(fyYear, quarter)
  return [0, 1, 2].map((i) => {
    const d = new Date(Date.UTC(year, month - 1 + i, 1))
    return monthKey(d.getUTCFullYear(), d.getUTCMonth() + 1)
  })
}

// ── Financial year ───────────────────────────────────────────────────────
const YEAR_KEY_RE = /^FY(\d{4})$/
const yearKey = (fyYear) => `FY${fyYear}`
const parseYearKey = (key) => {
  const m = YEAR_KEY_RE.exec(key)
  if (!m) throw new Error(`Invalid year key: ${key}`)
  return { fyYear: parseInt(m[1], 10) }
}
const yearKeyFromDate = (date = new Date()) => {
  const p = saParts(date)
  return yearKey(fyYearForCalendar(p.year, p.month))
}
const yearRange = (key) => {
  const { fyYear } = parseYearKey(key)
  return { start: saMidnightUTC(fyYear - 1, 3, 1), end: saMidnightUTC(fyYear, 3, 1) }
}
const yearLabel = (key) => key
const previousYearKey = (key) => {
  const { fyYear } = parseYearKey(key)
  return yearKey(fyYear - 1)
}
const monthKeysInYear = (key) => {
  const { fyYear } = parseYearKey(key)
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(fyYear - 1, 2 + i, 1)) // March (month index 2) of fyYear-1, +i months
    return monthKey(d.getUTCFullYear(), d.getUTCMonth() + 1)
  })
}

// ── Generic, type-dispatching helpers ───────────────────────────────────
const TYPES = ['month', 'quarter', 'year']

const rangeFor = (type, key) => {
  if (type === 'month') return monthRange(key)
  if (type === 'quarter') return quarterRange(key)
  if (type === 'year') return yearRange(key)
  throw new Error(`Unknown period type: ${type}`)
}

const labelFor = (type, key) => {
  if (type === 'month') return monthLabel(key)
  if (type === 'quarter') return quarterLabel(key)
  if (type === 'year') return yearLabel(key)
  throw new Error(`Unknown period type: ${type}`)
}

const keyFromDate = (type, date) => {
  if (type === 'month') return monthKeyFromDate(date)
  if (type === 'quarter') return quarterKeyFromDate(date)
  if (type === 'year') return yearKeyFromDate(date)
  throw new Error(`Unknown period type: ${type}`)
}

const previousPeriodKey = (type, key) => {
  if (type === 'month') return previousMonthKey(key)
  if (type === 'quarter') return previousQuarterKey(key)
  if (type === 'year') return previousYearKey(key)
  throw new Error(`Unknown period type: ${type}`)
}

// For a yearly report this is identical to previousPeriodKey - "last year's
// FY" is both the previous period and the same period a year ago.
const sameLastYearKey = (type, key) => {
  if (type === 'month') return sameMonthLastYearKey(key)
  if (type === 'quarter') return sameQuarterLastYearKey(key)
  if (type === 'year') return previousYearKey(key)
  throw new Error(`Unknown period type: ${type}`)
}

const monthKeysIn = (type, key) => {
  if (type === 'month') return [key]
  if (type === 'quarter') return monthKeysInQuarter(key)
  if (type === 'year') return monthKeysInYear(key)
  throw new Error(`Unknown period type: ${type}`)
}

const hasPeriodEnded = (type, key, now = new Date()) => rangeFor(type, key).end.getTime() <= now.getTime()

// The most recently ended period of `type` as of `now` - the current
// period (the one `now` falls in) hasn't ended yet, so this is just its
// predecessor. Used to decide which freshly-generated snapshot, if any, is
// "new news" worth a notification, as opposed to older history being
// quietly backfilled.
const mostRecentlyEndedPeriodKey = (type, now = new Date()) => previousPeriodKey(type, keyFromDate(type, now))

// Every period key of `type`, in order, from the period containing
// `sinceDate` up to (not including) the one `now` currently falls in.
const listEndedPeriodKeys = (type, sinceDate, now = new Date()) => {
  const keys = []
  let key = keyFromDate(type, sinceDate)
  // Safety cap, not a real limit - guards against an infinite loop if the
  // range maths above is ever wrong, never hit by real data.
  for (let i = 0; i < 2000 && hasPeriodEnded(type, key, now); i++) {
    keys.push(key)
    key = keyFromDate(type, rangeFor(type, key).end)
  }
  return keys
}

module.exports = {
  TYPES,
  SA_OFFSET_MS,
  saParts,
  saMidnightUTC,
  monthKey,
  parseMonthKey,
  monthKeyFromDate,
  monthRange,
  monthLabel,
  previousMonthKey,
  sameMonthLastYearKey,
  quarterKey,
  parseQuarterKey,
  quarterKeyFromDate,
  quarterRange,
  quarterLabel,
  previousQuarterKey,
  sameQuarterLastYearKey,
  monthKeysInQuarter,
  yearKey,
  parseYearKey,
  yearKeyFromDate,
  yearRange,
  yearLabel,
  previousYearKey,
  monthKeysInYear,
  fyYearForCalendar,
  fyMonthIndex,
  quarterNumForMonth,
  rangeFor,
  labelFor,
  keyFromDate,
  previousPeriodKey,
  sameLastYearKey,
  monthKeysIn,
  hasPeriodEnded,
  listEndedPeriodKeys,
  mostRecentlyEndedPeriodKey,
}
