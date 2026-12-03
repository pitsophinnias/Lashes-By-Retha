const { test, before, after } = require('node:test')
const assert = require('node:assert')
const os = require('node:os')

// Must be set before backupConfig.js is first required (it reads this once
// at module load) - proves the Security alert actually uses a configured
// threshold rather than the hardcoded 26 hours it used to.
process.env.BACKUP_MAX_AGE_HOURS = '96'

const { pool } = require('../db')
const { checkSecurityAlerts } = require('../src/security/alerts')
const { BACKUP_MAX_AGE_HOURS } = require('../src/security/backupConfig')

const ALERT_TITLE = 'Backups are overdue'
const createdBackupRunIds = []

const insertBackupRun = async (hoursAgo) => {
  const startedAt = new Date(Date.now() - hoursAgo * 60 * 60 * 1000).toISOString()
  const result = await pool.query(
    `INSERT INTO backup_runs (started_at, finished_at, status) VALUES ($1, $1, 'ok') RETURNING id`,
    [startedAt]
  )
  createdBackupRunIds.push(result.rows[0].id)
}

const resetState = async () => {
  if (createdBackupRunIds.length > 0) {
    await pool.query('DELETE FROM backup_runs WHERE id = ANY($1)', [createdBackupRunIds])
    createdBackupRunIds.length = 0
  }
  await pool.query(`DELETE FROM notifications WHERE type = 'security' AND title = $1`, [ALERT_TITLE])
}

before(async () => { await resetState() })

test('BACKUP_MAX_AGE_HOURS is read from the env as a number', () => {
  assert.strictEqual(BACKUP_MAX_AGE_HOURS, 96)
})

test('a custom 96-hour threshold does not flag a 30-hour-old backup as overdue', async () => {
  await resetState()
  await insertBackupRun(30)
  await checkSecurityAlerts(os.tmpdir())

  const rows = (await pool.query(
    `SELECT 1 FROM notifications WHERE type = 'security' AND title = $1`, [ALERT_TITLE]
  )).rows
  assert.strictEqual(rows.length, 0, 'a 30-hour-old backup must not be overdue under a 96-hour threshold')
})

test('a custom 96-hour threshold still flags a 100-hour-old backup as overdue', async () => {
  await resetState()
  await insertBackupRun(100)
  await checkSecurityAlerts(os.tmpdir())

  const rows = (await pool.query(
    `SELECT 1 FROM notifications WHERE type = 'security' AND title = $1`, [ALERT_TITLE]
  )).rows
  assert.strictEqual(rows.length, 1, 'a 100-hour-old backup must be overdue under a 96-hour threshold')
})

after(async () => {
  await resetState()
  await pool.end()
})
