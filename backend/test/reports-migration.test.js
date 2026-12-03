const { test, before, after } = require('node:test')
const assert = require('node:assert')
const path = require('node:path')

require('dotenv').config({ path: path.join(__dirname, '..', '.env') })

let pool, createTables

before(async () => {
  const db = require('../db')
  pool = db.pool
  createTables = db.createTables
})

after(async () => {
  await pool.end()
})

test('report_snapshots exists and createTables() can be re-run safely without touching existing snapshots', async () => {
  const productResult = await pool.query(`INSERT INTO products (name) VALUES ('Migration Test Product') RETURNING id`)
  await pool.query(
    `INSERT INTO report_snapshots (period_type, period_key, data) VALUES ('month', '2099-01', '{"existing": true}')`
  )
  await createTables() // re-run - must not error, must not touch the row above
  const row = (await pool.query(`SELECT data FROM report_snapshots WHERE period_type = 'month' AND period_key = '2099-01'`)).rows[0]
  assert.deepStrictEqual(row.data, { existing: true })

  await pool.query(`DELETE FROM report_snapshots WHERE period_type = 'month' AND period_key = '2099-01'`)
  await pool.query(`DELETE FROM products WHERE id = $1`, [productResult.rows[0].id])
})

test('createTables() backfills preorders.updated_at for pre-existing rows that never had it, from the best available signal, without touching rows that already have it', async () => {
  const productResult = await pool.query(`INSERT INTO products (name) VALUES ('Migration Test Product 2') RETURNING id`)
  const productId = productResult.rows[0].id

  // Simulates a row inserted before this migration existed (no updated_at),
  // but already dispatched - the backfill should prefer dispatched_at.
  const dispatchedAt = new Date('2025-06-01T00:00:00Z')
  const createdAt = new Date('2025-05-01T00:00:00Z')
  const legacy = await pool.query(
    `INSERT INTO preorders (product_id, customer_name, customer_phone, customer_email, fulfilment_method,
       price_at_order, deposit_amount, status, dispatched_at, created_at)
     VALUES ($1, 'Legacy', '+27821234567', 'legacy@example.com', 'collection', 1000, 500, 'dispatched', $2, $3)
     RETURNING id`,
    [productId, dispatchedAt, createdAt]
  )
  await pool.query(`UPDATE preorders SET updated_at = NULL WHERE id = $1`, [legacy.rows[0].id])

  // A row that already has an explicit, already-correct updated_at -
  // must be left exactly as it is.
  const alreadySet = new Date('2025-07-01T00:00:00Z')
  const current = await pool.query(
    `INSERT INTO preorders (product_id, customer_name, customer_phone, customer_email, fulfilment_method,
       price_at_order, deposit_amount, status, updated_at)
     VALUES ($1, 'Current', '+27821234567', 'current@example.com', 'collection', 1000, 500, 'awaiting_deposit', $2)
     RETURNING id`,
    [productId, alreadySet]
  )

  await createTables()

  const legacyRow = (await pool.query(`SELECT updated_at FROM preorders WHERE id = $1`, [legacy.rows[0].id])).rows[0]
  assert.strictEqual(legacyRow.updated_at.toISOString(), dispatchedAt.toISOString())

  const currentRow = (await pool.query(`SELECT updated_at FROM preorders WHERE id = $1`, [current.rows[0].id])).rows[0]
  assert.strictEqual(currentRow.updated_at.toISOString(), alreadySet.toISOString()) // untouched

  await pool.query(`DELETE FROM preorders WHERE id = ANY($1)`, [[legacy.rows[0].id, current.rows[0].id]])
  await pool.query(`DELETE FROM products WHERE id = $1`, [productId])
})
