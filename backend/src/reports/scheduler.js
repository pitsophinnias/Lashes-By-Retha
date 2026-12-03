// Generates any missing report snapshot for a period that has already
// ended - called hourly from index.js, and once eagerly on startup (same
// convention as the other periodic jobs there). Also used by the GET
// snapshot route to fill a just-ended period before the next hourly tick,
// and by the regenerate endpoint.
const periods = require('./periods')
const { computeReportData } = require('./calculate')

// Earliest real (non-test) activity across the three lines of business -
// the floor for backfilling snapshots the first time this ever runs.
async function earliestRealDataDate(pool) {
  const result = await pool.query(`
    SELECT MIN(at) AS earliest FROM (
      SELECT MIN(created_at) AS at FROM orders WHERE is_test = FALSE
      UNION ALL
      SELECT MIN(created_at) AS at FROM preorders WHERE is_test = FALSE
      UNION ALL
      SELECT MIN(enrolled_at) AS at FROM students WHERE is_test = FALSE
    ) x
  `)
  const earliest = result.rows[0].earliest
  return earliest ? new Date(earliest) : null
}

const reportReadyTitle = (type, key) => {
  const label = periods.labelFor(type, key)
  return type === 'year' ? `Your ${label} yearly report is ready` : `Your ${label} report is ready`
}

// A freshly-created snapshot is only "new news" worth a notification when
// it's the most recently ended period of its type AND it was generated
// within a week of that period ending - otherwise it's either older
// history being quietly backfilled (the first time this feature ever
// runs, or someone opening a years-old report for the first time), or a
// notification that's simply arrived too late to be useful. Regenerating
// an existing snapshot never goes through this at all - see index.js's
// regenerate route, which doesn't call notify in the first place.
const NOTIFY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000
const isEligibleToNotify = (type, key, now = new Date()) => {
  if (key !== periods.mostRecentlyEndedPeriodKey(type, now)) return false
  const { end } = periods.rangeFor(type, key)
  return (now.getTime() - end.getTime()) <= NOTIFY_WINDOW_MS
}

// Computes and saves a snapshot only if one doesn't already exist for this
// period - a later data correction never silently changes a saved report.
// Returns the data either way (freshly computed, or the one already
// saved), plus whether this call is the one that created it.
async function generateSnapshotIfMissing(pool, type, key, now = new Date()) {
  const existing = await pool.query(
    `SELECT data FROM report_snapshots WHERE period_type = $1 AND period_key = $2`,
    [type, key]
  )
  if (existing.rows.length > 0) return { data: existing.rows[0].data, created: false }

  const data = await computeReportData(pool, type, key, now)
  const result = await pool.query(
    `INSERT INTO report_snapshots (period_type, period_key, data)
     VALUES ($1, $2, $3)
     ON CONFLICT (period_type, period_key) DO NOTHING
     RETURNING data`,
    [type, key, JSON.stringify(data)]
  )
  // A concurrent call could have won the race between the SELECT above and
  // this INSERT - ON CONFLICT DO NOTHING means only one caller ever sees a
  // returned row, so only that one reports created: true (and should fire
  // the one notification).
  if (result.rows.length > 0) return { data, created: true }
  const saved = await pool.query(
    `SELECT data FROM report_snapshots WHERE period_type = $1 AND period_key = $2`,
    [type, key]
  )
  return { data: saved.rows[0].data, created: false }
}

// Finds and generates every missing snapshot for a period that has already
// ended, oldest first. `notify(type, key, data)` is called once per newly
// created snapshot (not for ones that already existed).
async function generateMissingSnapshots(pool, { notify, now = new Date() } = {}) {
  const earliest = await earliestRealDataDate(pool)
  if (!earliest) return { generated: [] }

  const generated = []
  for (const type of ['month', 'quarter', 'year']) {
    for (const key of periods.listEndedPeriodKeys(type, earliest, now)) {
      const { data, created } = await generateSnapshotIfMissing(pool, type, key, now)
      if (created) {
        generated.push({ type, key })
        if (notify && isEligibleToNotify(type, key, now)) await notify(type, key, data)
      }
    }
  }
  return { generated }
}

module.exports = { earliestRealDataDate, reportReadyTitle, isEligibleToNotify, generateSnapshotIfMissing, generateMissingSnapshots }
