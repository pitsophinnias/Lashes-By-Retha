const { test, before, after } = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const http = require('node:http')
const jwt = require('jsonwebtoken')
const { createTestSessionId } = require('./helpers/session')
const reportPeriods = require('../src/reports/periods')

require('dotenv').config({ path: path.join(__dirname, '..', '.env') })
process.env.PORT = '4036'
process.env.PUBLIC_API_URL = process.env.PUBLIC_API_URL || 'http://localhost:4036'
process.env.CUSTOMER_SITE_URL = process.env.CUSTOMER_SITE_URL || 'https://www.example.com'

const PORT = Number(process.env.PORT)

const request = (method, pathAndQuery, body, headers = {}) => new Promise((resolve, reject) => {
  const payload = body !== undefined ? JSON.stringify(body) : null
  const req = http.request({
    hostname: 'localhost',
    port: PORT,
    path: pathAndQuery,
    method,
    headers: {
      ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
      ...headers,
    },
  }, (res) => {
    let raw = ''
    res.on('data', (chunk) => { raw += chunk })
    res.on('end', () => {
      let data = null
      try { data = raw ? JSON.parse(raw) : null } catch { data = raw }
      resolve({ status: res.statusCode, data, headers: res.headers })
    })
  })
  req.on('error', reject)
  if (payload) req.write(payload)
  req.end()
})

const waitForServer = async () => {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await request('GET', '/api/health')
      if (res.status === 200) return
    } catch {}
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error('Server did not start in time')
}

let api, pool, JWT_SECRET
const testUserIds = []

const createTestUser = async (roleName) => {
  const roleRow = (await pool.query('SELECT id FROM roles WHERE name = $1', [roleName])).rows[0]
  const username = `reports-test-${roleName}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  const result = await pool.query(
    `INSERT INTO users (username, password_hash, role_id, is_active, must_change_password)
     VALUES ($1, 'x', $2, TRUE, FALSE) RETURNING *`,
    [username, roleRow.id]
  )
  testUserIds.push(result.rows[0].id)
  result.rows[0].sessionId = await createTestSessionId(pool, result.rows[0].id)
  return result.rows[0]
}

const headersFor = (user, role) => ({
  Authorization: `Bearer ${jwt.sign(
    { id: user.id, username: user.username, role, tokenVersion: user.token_version, sessionId: user.sessionId },
    JWT_SECRET, { expiresIn: '1h' }
  )}`,
})

let sysadminUser, ownerUser, staffUser

before(async () => {
  api = require('../index')
  await waitForServer()
  pool = require('../db').pool
  JWT_SECRET = require('../auth').JWT_SECRET

  const existingSysadmin = (await pool.query(
    `SELECT u.id, u.username, u.token_version FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'sysadmin' LIMIT 1`
  )).rows[0]
  sysadminUser = existingSysadmin
  sysadminUser.sessionId = await createTestSessionId(pool, sysadminUser.id)
  ownerUser = await createTestUser('owner')
  staffUser = await createTestUser('staff')

  // One real (non-test) paid order in a past, now-ended month, so there is
  // something for the report to compute and something for the scheduler's
  // "earliest real data" floor to find.
  await pool.query(
    `INSERT INTO orders (customer_name, customer_phone, total, payment_status, paid_at, created_at, is_test, public_token)
     VALUES ('Reports Route Test', '+27821234567', 450, 'paid', '2025-01-15T00:00:00Z', '2025-01-15T00:00:00Z', FALSE, 'tok-reports-route-1')`
  )
})

after(async () => {
  await pool.query(`DELETE FROM report_snapshots`)
  await pool.query(`DELETE FROM orders WHERE public_token = 'tok-reports-route-1'`)
  await pool.query('DELETE FROM users WHERE id = ANY($1)', [testUserIds])
  await new Promise((resolve) => api.getServer().close(resolve))
  await pool.end()
})

// ── Permissions ──────────────────────────────────────────────────────────

test('staff is blocked (403) from every report route', async () => {
  const h = headersFor(staffUser, 'staff')
  const checks = [
    await request('GET', '/api/admin/reports?type=month', undefined, h),
    await request('GET', '/api/admin/reports/live/current-month', undefined, h),
    await request('GET', '/api/admin/reports/month/2025-01', undefined, h),
    await request('GET', '/api/admin/reports/month/2025-01/csv', undefined, h),
    await request('POST', '/api/admin/reports/month/2025-01/regenerate', undefined, h),
  ]
  for (const res of checks) assert.strictEqual(res.status, 403)
})

test('owner can view reports but cannot regenerate (403); sysadmin can do both', async () => {
  const ownerHeaders = headersFor(ownerUser, 'owner')
  const sysadminHeaders = headersFor(sysadminUser, 'sysadmin')

  const ownerList = await request('GET', '/api/admin/reports?type=month', undefined, ownerHeaders)
  assert.strictEqual(ownerList.status, 200)

  const ownerRegenerate = await request('POST', '/api/admin/reports/month/2025-01/regenerate', undefined, ownerHeaders)
  assert.strictEqual(ownerRegenerate.status, 403)

  const sysadminRegenerate = await request('POST', '/api/admin/reports/month/2025-01/regenerate', undefined, sysadminHeaders)
  assert.strictEqual(sysadminRegenerate.status, 200)
})

test('no auth at all is rejected with 401, not 403', async () => {
  const res = await request('GET', '/api/admin/reports?type=month', undefined)
  assert.strictEqual(res.status, 401)
})

// ── Snapshot generation via the GET route ────────────────────────────────

test('GET a period that has not ended yet returns 400, pointing at the live endpoint', async () => {
  const futureMonth = `${new Date().getFullYear() + 5}-01`
  const res = await request('GET', `/api/admin/reports/month/${futureMonth}`, undefined, headersFor(ownerUser, 'owner'))
  assert.strictEqual(res.status, 400)
})

test('GET an unknown period type/key is rejected with 400', async () => {
  const res1 = await request('GET', '/api/admin/reports/bogus/2025-01', undefined, headersFor(ownerUser, 'owner'))
  assert.strictEqual(res1.status, 400)
  const res2 = await request('GET', '/api/admin/reports/month/not-a-key', undefined, headersFor(ownerUser, 'owner'))
  assert.strictEqual(res2.status, 400)
})

test('GET an ended period with no snapshot yet generates and saves one, with no duplicate on a second request', async () => {
  const res1 = await request('GET', '/api/admin/reports/month/2025-02', undefined, headersFor(ownerUser, 'owner'))
  assert.strictEqual(res1.status, 200)
  assert.strictEqual(res1.data.periodKey, '2025-02')
  assert.ok(res1.data.summary)

  const rows1 = await pool.query(`SELECT generated_at FROM report_snapshots WHERE period_type = 'month' AND period_key = '2025-02'`)
  assert.strictEqual(rows1.rows.length, 1)

  const res2 = await request('GET', '/api/admin/reports/month/2025-02', undefined, headersFor(ownerUser, 'owner'))
  assert.strictEqual(res2.status, 200)
  const rows2 = await pool.query(`SELECT generated_at FROM report_snapshots WHERE period_type = 'month' AND period_key = '2025-02'`)
  assert.strictEqual(rows2.rows.length, 1) // still only one row
})

test('generating an old (not the most recently ended) period\'s snapshot never creates a notification', async () => {
  await pool.query(`DELETE FROM notifications WHERE report_period_type = 'month' AND report_period_key = '2025-03'`)
  await request('GET', '/api/admin/reports/month/2025-03', undefined, headersFor(ownerUser, 'owner'))
  await request('GET', '/api/admin/reports/month/2025-03', undefined, headersFor(ownerUser, 'owner'))
  const rows = await pool.query(`SELECT COUNT(*) FROM notifications WHERE report_period_type = 'month' AND report_period_key = '2025-03'`)
  assert.strictEqual(parseInt(rows.rows[0].count, 10), 0)
})

test('generating the most recently ended month\'s snapshot creates exactly one "report ready" notification, not one per view', async () => {
  const key = reportPeriods.mostRecentlyEndedPeriodKey('month', new Date())
  await pool.query(`DELETE FROM notifications WHERE report_period_type = 'month' AND report_period_key = $1`, [key])
  await pool.query(`DELETE FROM report_snapshots WHERE period_type = 'month' AND period_key = $1`, [key])

  const res1 = await request('GET', `/api/admin/reports/month/${key}`, undefined, headersFor(ownerUser, 'owner'))
  assert.strictEqual(res1.status, 200)
  const res2 = await request('GET', `/api/admin/reports/month/${key}`, undefined, headersFor(ownerUser, 'owner'))
  assert.strictEqual(res2.status, 200)

  const rows = await pool.query(`SELECT COUNT(*) FROM notifications WHERE report_period_type = 'month' AND report_period_key = $1`, [key])
  assert.strictEqual(parseInt(rows.rows[0].count, 10), 1)
})

test('regenerate never creates a notification, even for the most recently ended period', async () => {
  const key = reportPeriods.mostRecentlyEndedPeriodKey('month', new Date())
  await pool.query(`DELETE FROM notifications WHERE report_period_type = 'month' AND report_period_key = $1`, [key])
  // Already exists from the test above, but regenerate must still never
  // notify regardless of whether it's creating or overwriting.
  await request('POST', `/api/admin/reports/month/${key}/regenerate`, undefined, headersFor(sysadminUser, 'sysadmin'))
  const rows = await pool.query(`SELECT COUNT(*) FROM notifications WHERE report_period_type = 'month' AND report_period_key = $1`, [key])
  assert.strictEqual(parseInt(rows.rows[0].count, 10), 0)
})

test('GET /api/admin/reports lists saved snapshots newest first, with a label and generatedAt', async () => {
  const res = await request('GET', '/api/admin/reports?type=month', undefined, headersFor(ownerUser, 'owner'))
  assert.strictEqual(res.status, 200)
  const entry = res.data.find((r) => r.periodKey === '2025-02')
  assert.ok(entry)
  assert.strictEqual(entry.label, 'February 2025')
  assert.ok(entry.generatedAt)
})

test('GET /api/admin/reports/live/current-month always computes fresh and is marked live', async () => {
  const res = await request('GET', '/api/admin/reports/live/current-month', undefined, headersFor(ownerUser, 'owner'))
  assert.strictEqual(res.status, 200)
  assert.strictEqual(res.data.live, true)
})

test('GET the CSV export returns a labelled, downloadable CSV', async () => {
  const res = await request('GET', '/api/admin/reports/month/2025-02/csv', undefined, headersFor(ownerUser, 'owner'))
  assert.strictEqual(res.status, 200)
  assert.ok(res.headers['content-type'].includes('text/csv'))
  assert.ok(res.headers['content-disposition'].includes('report-month-2025-02.csv'))
  assert.ok(String(res.data).includes('SUMMARY'))
  assert.ok(String(res.data).includes('Lashes By Retha'))
})

// ── Regenerate (sysadmin only) ────────────────────────────────────────────

test('regenerate overwrites the saved snapshot and logs an audit entry', async () => {
  const before = await pool.query(`SELECT generated_at FROM report_snapshots WHERE period_type = 'month' AND period_key = '2025-01'`)
  await new Promise((r) => setTimeout(r, 20)) // ensure a measurably later generated_at

  const res = await request('POST', '/api/admin/reports/month/2025-01/regenerate', undefined, headersFor(sysadminUser, 'sysadmin'))
  assert.strictEqual(res.status, 200)

  const after = await pool.query(`SELECT generated_at, generated_by FROM report_snapshots WHERE period_type = 'month' AND period_key = '2025-01'`)
  assert.strictEqual(after.rows.length, 1) // still exactly one row, not a duplicate
  assert.ok(after.rows[0].generated_at.getTime() > before.rows[0].generated_at.getTime())
  assert.strictEqual(after.rows[0].generated_by, sysadminUser.id)

  // >= 1, not === 1: an earlier test in this file (permissions) also
  // called regenerate on this same period, as a side effect of checking
  // that a sysadmin is allowed to.
  const audit = await pool.query(`SELECT 1 FROM audit_logs WHERE action = 'REPORT_REGENERATED' AND details LIKE '%2025-01%'`)
  assert.ok(audit.rows.length >= 1)
})

test('regenerate on a period that has not ended yet is rejected with 400', async () => {
  const futureMonth = `${new Date().getFullYear() + 5}-01`
  const res = await request('POST', `/api/admin/reports/month/${futureMonth}/regenerate`, undefined, headersFor(sysadminUser, 'sysadmin'))
  assert.strictEqual(res.status, 400)
})

// ── Notification visibility (owner and sysadmin only, never staff) ──────────

test('a report-ready notification is visible to owner and sysadmin, but never to staff', async () => {
  const staffCountBefore = (await request('GET', '/api/notifications/unread-count', undefined, headersFor(staffUser, 'staff'))).data.count
  const ownerCountBefore = (await request('GET', '/api/notifications/unread-count', undefined, headersFor(ownerUser, 'owner'))).data.count

  const inserted = await pool.query(
    `INSERT INTO notifications (type, title, message, report_period_type, report_period_key)
     VALUES ('report', 'Your Test Month report is ready', 'View it on the Reports page.', 'month', '2025-04')
     RETURNING id`
  )
  const notificationId = inserted.rows[0].id

  const ownerList = await request('GET', '/api/notifications', undefined, headersFor(ownerUser, 'owner'))
  assert.ok(ownerList.data.some((n) => n.id === notificationId))

  const sysadminList = await request('GET', '/api/notifications', undefined, headersFor(sysadminUser, 'sysadmin'))
  assert.ok(sysadminList.data.some((n) => n.id === notificationId))

  const staffList = await request('GET', '/api/notifications', undefined, headersFor(staffUser, 'staff'))
  assert.ok(!staffList.data.some((n) => n.id === notificationId))

  const staffCountAfter = (await request('GET', '/api/notifications/unread-count', undefined, headersFor(staffUser, 'staff'))).data.count
  const ownerCountAfter = (await request('GET', '/api/notifications/unread-count', undefined, headersFor(ownerUser, 'owner'))).data.count
  assert.strictEqual(staffCountAfter, staffCountBefore) // staff's count is unaffected
  // >= rather than exactly +1: the background hourly/eager scheduler (see
  // index.js's runReportScheduler) can independently create its own real
  // report notification at any time while this suite runs - the one
  // invariant under test is that owner's count reflects this notification
  // at all, not an exact delta.
  assert.ok(ownerCountAfter >= ownerCountBefore + 1)

  await pool.query(`DELETE FROM notifications WHERE id = $1`, [notificationId])
})

test('staff cannot mark a report notification read, individually or via "mark all read" - owner can', async () => {
  const inserted = await pool.query(
    `INSERT INTO notifications (type, title, message, report_period_type, report_period_key)
     VALUES ('report', 'Your Test Month report is ready', 'View it on the Reports page.', 'month', '2025-05')
     RETURNING id`
  )
  const notificationId = inserted.rows[0].id

  await request('PATCH', `/api/notifications/${notificationId}/read`, undefined, headersFor(staffUser, 'staff'))
  let row = (await pool.query(`SELECT read FROM notifications WHERE id = $1`, [notificationId])).rows[0]
  assert.strictEqual(row.read, false) // untouched by staff

  await request('PATCH', '/api/notifications/read-all', undefined, headersFor(staffUser, 'staff'))
  row = (await pool.query(`SELECT read FROM notifications WHERE id = $1`, [notificationId])).rows[0]
  assert.strictEqual(row.read, false) // still untouched - staff's "mark all read" must not reach it

  await request('PATCH', `/api/notifications/${notificationId}/read`, undefined, headersFor(ownerUser, 'owner'))
  row = (await pool.query(`SELECT read FROM notifications WHERE id = $1`, [notificationId])).rows[0]
  assert.strictEqual(row.read, true) // owner can mark it read

  await pool.query(`DELETE FROM notifications WHERE id = $1`, [notificationId])
})
