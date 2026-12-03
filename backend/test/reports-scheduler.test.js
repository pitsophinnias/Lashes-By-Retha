const { test, before, beforeEach, after } = require('node:test')
const assert = require('node:assert')
const path = require('node:path')

require('dotenv').config({ path: path.join(__dirname, '..', '.env') })

const scheduler = require('../src/reports/scheduler')

let pool

before(async () => {
  pool = require('../db').pool
})

beforeEach(async () => {
  await pool.query('DELETE FROM report_snapshots')
  await pool.query('DELETE FROM order_items')
  await pool.query('DELETE FROM orders')
})

after(async () => {
  await pool.end()
})

test('generateSnapshotIfMissing computes and saves a snapshot the first time, and leaves it untouched the second time', async () => {
  const now = new Date('2026-12-01T00:00:00Z')
  const first = await scheduler.generateSnapshotIfMissing(pool, 'month', '2026-11', now)
  assert.strictEqual(first.created, true)

  const rows1 = await pool.query(`SELECT generated_at FROM report_snapshots WHERE period_type = 'month' AND period_key = '2026-11'`)
  assert.strictEqual(rows1.rows.length, 1)
  const generatedAtFirst = rows1.rows[0].generated_at.getTime()

  const second = await scheduler.generateSnapshotIfMissing(pool, 'month', '2026-11', now)
  assert.strictEqual(second.created, false)

  const rows2 = await pool.query(`SELECT generated_at FROM report_snapshots WHERE period_type = 'month' AND period_key = '2026-11'`)
  assert.strictEqual(rows2.rows.length, 1) // still exactly one row - no duplicate
  assert.strictEqual(rows2.rows[0].generated_at.getTime(), generatedAtFirst) // untouched
})

test('generateMissingSnapshots backfills every ended month/quarter/year since the earliest real order, and is idempotent', async () => {
  // Earliest real (non-test) data: an order paid in April 2026 - by
  // December 2026 that's several ended months, one ended quarter
  // (FY2027-Q1, Mar-May), and no ended year yet.
  await pool.query(
    `INSERT INTO orders (customer_name, customer_phone, total, payment_status, paid_at, created_at, is_test, public_token)
     VALUES ('T', '+27821234567', 100, 'paid', '2026-04-10T00:00:00Z', '2026-04-10T00:00:00Z', FALSE, 'tok-reports-sched-1')`
  )
  const now = new Date('2026-12-05T00:00:00Z')

  const result = await scheduler.generateMissingSnapshots(pool, { now })
  assert.ok(result.generated.some((g) => g.type === 'month' && g.key === '2026-11'))
  assert.ok(result.generated.some((g) => g.type === 'quarter' && g.key === 'FY2027-Q1'))
  assert.ok(!result.generated.some((g) => g.type === 'year')) // FY2027 hasn't ended yet

  const countBefore = (await pool.query('SELECT COUNT(*) FROM report_snapshots')).rows[0].count

  // Running it again must not create anything new.
  const second = await scheduler.generateMissingSnapshots(pool, { now })
  assert.strictEqual(second.generated.length, 0)
  const countAfter = (await pool.query('SELECT COUNT(*) FROM report_snapshots')).rows[0].count
  assert.strictEqual(countAfter, countBefore)
})

test('generateMissingSnapshots only ever notifies for the most recently ended period of each type, never older backfilled history', async () => {
  await pool.query(
    `INSERT INTO orders (customer_name, customer_phone, total, payment_status, paid_at, created_at, is_test, public_token)
     VALUES ('T', '+27821234567', 100, 'paid', '2026-09-10T00:00:00Z', '2026-09-10T00:00:00Z', FALSE, 'tok-reports-sched-2')`
  )
  const now = new Date('2026-11-05T00:00:00Z') // September and October have both ended; only October is "most recent"

  const notified = []
  const result = await scheduler.generateMissingSnapshots(pool, { now, notify: async (type, key) => { notified.push(`${type}:${key}`) } })
  // Both months were still generated (saved) - just not both notified.
  assert.ok(result.generated.some((g) => g.type === 'month' && g.key === '2026-09'))
  assert.ok(result.generated.some((g) => g.type === 'month' && g.key === '2026-10'))
  assert.deepStrictEqual(notified, ['month:2026-10'])

  notified.length = 0
  await scheduler.generateMissingSnapshots(pool, { now, notify: async (type, key) => { notified.push(`${type}:${key}`) } })
  assert.deepStrictEqual(notified, []) // already exists - never notifies again either
})

test('generateMissingSnapshots backfilling several months, quarters AND a year at once only notifies for the latest of each, and only if within 7 days of ending', async () => {
  // Earliest real data way back in 2025 - a long-overdue first run (or a
  // server that was down for months) must not flood notifications for
  // every period it's catching up on.
  await pool.query(
    `INSERT INTO orders (customer_name, customer_phone, total, payment_status, paid_at, created_at, is_test, public_token)
     VALUES ('T', '+27821234567', 100, 'paid', '2025-01-10T00:00:00Z', '2025-01-10T00:00:00Z', FALSE, 'tok-reports-sched-4')`
  )
  const now = new Date('2026-12-05T00:00:00Z') // several months, quarters, and one full year have ended by now

  const notified = []
  const result = await scheduler.generateMissingSnapshots(pool, { now, notify: async (type, key) => { notified.push(`${type}:${key}`) } })
  assert.ok(result.generated.length > 10) // plenty of history got backfilled...
  // ...but notify fired only for the single most recently ended period of
  // each type - November 2026 (month) and Q3 FY2027 (quarter, Sep-Nov,
  // which ended on exactly the same day as November) - both within 7 days
  // of ending. FY2026 (the most recently ended year) finished at the start
  // of March 2026, 9 months before `now`, so it must not notify either.
  assert.deepStrictEqual(notified.sort(), ['month:2026-11', 'quarter:FY2027-Q3'])
})

test('generateMissingSnapshots notifies for nothing when even the most recent period ended more than 7 days ago', async () => {
  await pool.query(
    `INSERT INTO orders (customer_name, customer_phone, total, payment_status, paid_at, created_at, is_test, public_token)
     VALUES ('T', '+27821234567', 100, 'paid', '2026-04-10T00:00:00Z', '2026-04-10T00:00:00Z', FALSE, 'tok-reports-sched-5')`
  )
  const now = new Date('2027-06-10T00:00:00Z') // first run happens long after everything, including FY2027, has ended

  const notified = []
  const result = await scheduler.generateMissingSnapshots(pool, { now, notify: async (type, key) => { notified.push(`${type}:${key}`) } })
  assert.ok(result.generated.length > 0) // history was still backfilled...
  assert.deepStrictEqual(notified, []) // ...just silently
})

test('isEligibleToNotify: only the most recently ended period, within 7 days of ending', () => {
  const now = new Date('2026-12-05T00:00:00Z')
  assert.strictEqual(scheduler.isEligibleToNotify('month', '2026-11', now), true) // most recent, 4 days after ending
  assert.strictEqual(scheduler.isEligibleToNotify('month', '2026-10', now), false) // not the most recent
  assert.strictEqual(scheduler.isEligibleToNotify('month', '2026-12', now), false) // current month - hasn't even ended
  assert.strictEqual(scheduler.isEligibleToNotify('month', '2026-04', new Date('2026-12-05T00:00:00Z')), false) // old, not most recent either way

  const wayLater = new Date('2027-02-01T00:00:00Z') // 2026-11 ended ~3 months ago by now
  assert.strictEqual(scheduler.isEligibleToNotify('month', '2026-11', wayLater), false) // no longer the most recent AND past the window
})

test('generateMissingSnapshots does nothing when there is no real (non-test) data at all', async () => {
  await pool.query(
    `INSERT INTO orders (customer_name, customer_phone, total, payment_status, paid_at, created_at, is_test, public_token)
     VALUES ('T', '+27821234567', 100, 'paid', '2026-04-10T00:00:00Z', '2026-04-10T00:00:00Z', TRUE, 'tok-reports-sched-3')`
  )
  const result = await scheduler.generateMissingSnapshots(pool, { now: new Date('2026-12-05T00:00:00Z') })
  assert.deepStrictEqual(result.generated, [])
})

test('reportReadyTitle matches the specified wording for each period type', () => {
  assert.strictEqual(scheduler.reportReadyTitle('month', '2026-11'), 'Your November 2026 report is ready')
  assert.strictEqual(scheduler.reportReadyTitle('quarter', 'FY2027-Q3'), 'Your Q3 FY2027 report is ready')
  assert.strictEqual(scheduler.reportReadyTitle('year', 'FY2027'), 'Your FY2027 yearly report is ready')
})
