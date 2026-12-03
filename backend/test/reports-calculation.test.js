const { test, before, beforeEach, after } = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const crypto = require('node:crypto')

require('dotenv').config({ path: path.join(__dirname, '..', '.env') })

const calculate = require('../src/reports/calculate')

let pool

before(async () => {
  pool = require('../db').pool
})

// Every test in this file builds its own orders/preorders/students/stock
// movements inside the same fixed date window - without a reset between
// tests, one test's rows would still be there (and counted) by the next.
// Deleted in FK-safe order; wiping the demo seed data createTables() put
// in is harmless since nothing else in this file-run depends on it.
beforeEach(async () => {
  await pool.query('DELETE FROM order_items')
  await pool.query('DELETE FROM ozow_payments')
  await pool.query('DELETE FROM payflex_payments')
  await pool.query('DELETE FROM preorders')
  await pool.query('DELETE FROM orders')
  await pool.query('DELETE FROM student_payments')
  await pool.query('DELETE FROM students')
  await pool.query('DELETE FROM stock_movements')
  await pool.query('DELETE FROM product_categories')
  await pool.query('DELETE FROM product_variants')
  await pool.query('DELETE FROM product_options')
  await pool.query('DELETE FROM products')
  await pool.query('DELETE FROM categories')
  await pool.query('DELETE FROM courses')
})

after(async () => {
  await pool.end()
})

// Window used by most tests: a fixed, arbitrary month-sized range.
const START = new Date('2026-06-01T00:00:00Z')
const END = new Date('2026-07-01T00:00:00Z')
const BEFORE = new Date('2026-05-15T00:00:00Z') // before START
const AFTER = new Date('2026-07-15T00:00:00Z') // after END
const INSIDE = new Date('2026-06-15T00:00:00Z') // inside [START, END)

const ref = () => crypto.randomBytes(8).toString('hex')

const insertProduct = async (overrides = {}) => {
  const result = await pool.query(
    `INSERT INTO products (name, low_stock_threshold) VALUES ($1, $2) RETURNING id`,
    [overrides.name || `Test Product ${ref()}`, overrides.lowStockThreshold ?? 3]
  )
  return result.rows[0].id
}

const insertCategory = async (name) => {
  const result = await pool.query(`INSERT INTO categories (name) VALUES ($1) RETURNING id`, [name])
  return result.rows[0].id
}

const insertOrder = async ({
  total, paidAt, createdAt, isTest = false, paymentStatus = 'paid', paymentMethod = 'ozow',
  fulfilmentMethod = 'pickup', deliveryFee = 0, phone = '+27821234567',
}) => {
  const result = await pool.query(
    `INSERT INTO orders (customer_name, customer_phone, total, payment_status, payment_method,
       fulfilment_method, delivery_fee, paid_at, created_at, is_test, public_token)
     VALUES ('Test Customer', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [phone, total, paymentStatus, paymentMethod, fulfilmentMethod, deliveryFee, paidAt, createdAt || paidAt, isTest, ref()]
  )
  return result.rows[0].id
}

const insertOrderItem = async (orderId, productId, { qty = 1, price = 100, originalPrice, discountAmount = 0, lengthMm, curl, optionName } = {}) => {
  await pool.query(
    `INSERT INTO order_items (order_id, product_id, product_name, qty, price, original_price, discount_amount, length_mm, curl, option_name)
     VALUES ($1, $2, 'Test Item', $3, $4, $5, $6, $7, $8, $9)`,
    [orderId, productId, qty, price, originalPrice ?? price, discountAmount, lengthMm || null, curl || null, optionName || null]
  )
}

const insertPreorder = async ({ productId, isTest = false, createdAt, status = 'awaiting_deposit', priceAtOrder = 1000, depositAmount = 500, deliveryFee = 0, amountPaid = 0 }) => {
  const result = await pool.query(
    `INSERT INTO preorders (product_id, customer_name, customer_phone, customer_email, fulfilment_method,
       price_at_order, deposit_amount, delivery_fee, amount_paid, status, is_test, created_at, updated_at)
     VALUES ($1, 'Test Customer', '+27821234567', 'test@example.com', 'collection', $2, $3, $4, $5, $6, $7, $8, $8)
     RETURNING id`,
    [productId, priceAtOrder, depositAmount, deliveryFee, amountPaid, status, isTest, createdAt]
  )
  return result.rows[0].id
}

const insertOzowPreorderPayment = async (preorderId, { purpose, amount, status = 'paid', updatedAt }) => {
  await pool.query(
    `INSERT INTO ozow_payments (preorder_id, transaction_reference, amount, status, purpose, is_test, updated_at)
     VALUES ($1, $2, $3, $4, $5, FALSE, $6)`,
    [preorderId, ref(), amount, status, purpose, updatedAt]
  )
}

const insertStudent = async ({ classId, isTest = false, enrolledAt, status = 'active', completedAt = null, phone = '+27821234567' }) => {
  const result = await pool.query(
    `INSERT INTO students (class_id, name, whatsapp, is_test, enrolled_at, status, completed_at)
     VALUES ($1, 'Test Student', $2, $3, $4, $5, $6) RETURNING id`,
    [classId, phone, isTest, enrolledAt, status, completedAt]
  )
  return result.rows[0].id
}

const insertStudentPayment = async (studentId, { amount, source = 'manual', createdAt }) => {
  await pool.query(
    `INSERT INTO student_payments (student_id, amount, source, created_at) VALUES ($1, $2, $3, $4)`,
    [studentId, amount, source, createdAt]
  )
}

const insertStockMovement = async (productId, { change, reason, createdAt }) => {
  await pool.query(
    `INSERT INTO stock_movements (product_id, change, reason, created_at) VALUES ($1, $2, $3, $4)`,
    [productId, change, reason, createdAt]
  )
}

// ── Summary: date-received rule + is_test exclusion ─────────────────────

test('computeSummary counts an order on its paid_at, not its created_at', async () => {
  const productId = await insertProduct()
  // Created before the window, but paid inside it - should count.
  await insertOrder({ total: 500, createdAt: BEFORE, paidAt: INSIDE })
  // Created inside the window, but paid after it - should NOT count.
  await insertOrder({ total: 900, createdAt: INSIDE, paidAt: AFTER })

  const summary = await calculate.computeSummary(pool, START, END)
  assert.strictEqual(summary.shopRevenue, 500)
})

test('computeSummary excludes is_test orders/preorders/training payments', async () => {
  const productId = await insertProduct()
  await insertOrder({ total: 1234, paidAt: INSIDE, isTest: true })

  const preorderId = await insertPreorder({ productId, isTest: true, createdAt: INSIDE })
  await insertOzowPreorderPayment(preorderId, { purpose: 'preorder_deposit', amount: 500, updatedAt: INSIDE })

  const classResult = await pool.query(`INSERT INTO courses (name, duration_days, price, deposit) VALUES ('T', 1, 2500, 500) RETURNING id`)
  const studentId = await insertStudent({ classId: classResult.rows[0].id, isTest: true, enrolledAt: INSIDE })
  await insertStudentPayment(studentId, { amount: 2500, createdAt: INSIDE })

  const summary = await calculate.computeSummary(pool, START, END)
  assert.strictEqual(summary.shopRevenue, 0)
  assert.strictEqual(summary.preorderIn, 0)
  assert.strictEqual(summary.trainingIn, 0)
})

// ── Shop section ──────────────────────────────────────────────────────────

test('computeShopSection: top products, category breakdown, discounts, delivery fees', async () => {
  const categoryId = await insertCategory(`Wigs ${ref()}`)
  const productId = await insertProduct()
  await pool.query(`INSERT INTO product_categories (product_id, category_id) VALUES ($1, $2)`, [productId, categoryId])
  const uncategorisedProductId = await insertProduct()

  const order1 = await insertOrder({ total: 300, paidAt: INSIDE, fulfilmentMethod: 'delivery', deliveryFee: 50 })
  await insertOrderItem(order1, productId, { qty: 2, price: 100, originalPrice: 125, discountAmount: 25 })
  // 2 units * R25 discount = R50 given

  const order2 = await insertOrder({ total: 80, paidAt: INSIDE, fulfilmentMethod: 'pickup' })
  await insertOrderItem(order2, uncategorisedProductId, { qty: 1, price: 80 })

  const shop = await calculate.computeShopSection(pool, START, END)
  assert.strictEqual(shop.paidOrders, 2)
  assert.strictEqual(shop.revenue, 380)
  assert.strictEqual(shop.deliveryFeesCollected, 50)
  assert.strictEqual(shop.fulfilment.delivery, 1)
  assert.strictEqual(shop.fulfilment.pickup, 1)
  assert.strictEqual(shop.discountsGiven, 50)

  const top = shop.topProducts.find((p) => p.productId === productId)
  assert.strictEqual(top.units, 2)
  assert.strictEqual(top.revenue, 200)

  const cat = shop.byCategory.find((c) => c.categoryId === categoryId)
  assert.strictEqual(cat.revenue, 200)
  const uncategorised = shop.byCategory.find((c) => c.name === 'Uncategorised')
  assert.strictEqual(uncategorised.revenue, 80)
})

test('computeShopSection: length/curl/option breakdowns only include items that have them', async () => {
  const productId = await insertProduct()
  const order = await insertOrder({ total: 300, paidAt: INSIDE })
  await insertOrderItem(order, productId, { qty: 1, price: 100, lengthMm: 16 })
  await insertOrderItem(order, productId, { qty: 1, price: 100, curl: 'D' })
  await insertOrderItem(order, productId, { qty: 1, price: 100, optionName: 'Caramel Blonde' })

  const shop = await calculate.computeShopSection(pool, START, END)
  assert.ok(shop.byLength.some((l) => l.lengthMm === 16 && l.units === 1))
  assert.ok(shop.byCurl.some((c) => c.curl === 'D' && c.units === 1))
  assert.ok(shop.byOption.some((o) => o.optionName === 'Caramel Blonde' && o.units === 1))
})

// ── Payments section ──────────────────────────────────────────────────────

test('computePaymentsSection: revenue by provider, failed/cancelled attempts, pre-order refunds', async () => {
  await insertOrder({ total: 400, paidAt: INSIDE, paymentMethod: 'ozow' })
  await insertOrder({ total: 600, paidAt: INSIDE, paymentMethod: 'payflex' })

  await pool.query(
    `INSERT INTO ozow_payments (transaction_reference, amount, status, is_test, updated_at) VALUES ($1, 50, 'failed', FALSE, $2)`,
    [ref(), INSIDE]
  )
  await pool.query(
    `INSERT INTO ozow_payments (transaction_reference, amount, status, is_test, updated_at) VALUES ($1, 70, 'cancelled', FALSE, $2)`,
    [ref(), INSIDE]
  )

  const productId = await insertProduct()
  const preorderId = await insertPreorder({ productId, createdAt: BEFORE, status: 'refunded', amountPaid: 500 })
  await pool.query(`UPDATE preorders SET updated_at = $1 WHERE id = $2`, [INSIDE, preorderId])

  const payments = await calculate.computePaymentsSection(pool, START, END)
  assert.strictEqual(payments.byProvider.ozow.amount, 400)
  assert.strictEqual(payments.byProvider.payflex.amount, 600)
  assert.strictEqual(payments.attempts.ozow.failed, 1)
  assert.strictEqual(payments.attempts.ozow.cancelled, 1)
  assert.strictEqual(payments.refunds.count, 1)
  assert.strictEqual(payments.refunds.amount, 500)
})

// ── Pre-orders section ────────────────────────────────────────────────────

test('computePreordersSection: deposits/balances dated by payment confirmation, not creation', async () => {
  const productId = await insertProduct()
  const preorderId = await insertPreorder({ productId, createdAt: BEFORE, priceAtOrder: 1000, depositAmount: 500, status: 'paid_in_full', amountPaid: 1000 })
  await insertOzowPreorderPayment(preorderId, { purpose: 'preorder_deposit', amount: 500, updatedAt: INSIDE })
  await insertOzowPreorderPayment(preorderId, { purpose: 'preorder_balance', amount: 500, updatedAt: AFTER }) // outside window

  const preorders = await calculate.computePreordersSection(pool, START, END)
  assert.strictEqual(preorders.depositsReceived.amount, 500)
  assert.strictEqual(preorders.balancesReceived.amount, 0) // the balance payment lands after END
})

test('computePreordersSection: outstanding at period end reconstructs amount paid as of that instant', async () => {
  const productId = await insertProduct()
  // price 1000 + no delivery fee, only the deposit (500) had been confirmed by END - 500 still owed at period end,
  // even though by *today* it might be fully paid (a later payment after END shouldn't reduce the period-end figure).
  const preorderId = await insertPreorder({ productId, createdAt: BEFORE, priceAtOrder: 1000, depositAmount: 500, status: 'arrived', amountPaid: 1000 })
  await insertOzowPreorderPayment(preorderId, { purpose: 'preorder_deposit', amount: 500, updatedAt: INSIDE })
  await insertOzowPreorderPayment(preorderId, { purpose: 'preorder_balance', amount: 500, updatedAt: AFTER })

  const preorders = await calculate.computePreordersSection(pool, START, END)
  assert.strictEqual(preorders.outstandingAtPeriodEnd, 500)
})

test('computePreordersSection: collected/cancelled/refunded are dated by their (terminal) status change', async () => {
  const productId = await insertProduct()
  const collectedId = await insertPreorder({ productId, createdAt: BEFORE, status: 'collected' })
  await pool.query(`UPDATE preorders SET updated_at = $1 WHERE id = $2`, [INSIDE, collectedId])
  const cancelledId = await insertPreorder({ productId, createdAt: BEFORE, status: 'cancelled' })
  await pool.query(`UPDATE preorders SET updated_at = $1 WHERE id = $2`, [AFTER, cancelledId]) // outside window

  const preorders = await calculate.computePreordersSection(pool, START, END)
  assert.strictEqual(preorders.counts.collected, 1)
  assert.strictEqual(preorders.counts.cancelled, 0)
})

// ── Training section ──────────────────────────────────────────────────────

test('computeTrainingSection: tuition split online vs manual, enrolments, finished, outstanding/certificate reconstruction', async () => {
  const courseResult = await pool.query(`INSERT INTO courses (name, duration_days, price, deposit) VALUES ($1, 1, 2500, 500) RETURNING id`, [`Course ${ref()}`])
  const classId = courseResult.rows[0].id

  const studentId = await insertStudent({ classId, enrolledAt: INSIDE })
  await insertStudentPayment(studentId, { amount: 500, source: 'ozow', createdAt: INSIDE })
  await insertStudentPayment(studentId, { amount: 300, source: 'manual', createdAt: INSIDE })

  const training = await calculate.computeTrainingSection(pool, START, END)
  assert.strictEqual(training.tuitionReceived.online.ozow, 500)
  assert.strictEqual(training.tuitionReceived.manual, 300)
  assert.ok(training.newEnrolments.some((e) => e.courseId === classId && e.count === 1))
  // Outstanding: price 2500 - 800 paid = 1700
  assert.strictEqual(training.outstandingAtPeriodEnd, 1700)
})

test('computeTrainingSection: a student who finished within the window but still owes counts as a certificate on hold at period end', async () => {
  const courseResult = await pool.query(`INSERT INTO courses (name, duration_days, price, deposit) VALUES ($1, 1, 2500, 500) RETURNING id`, [`Course ${ref()}`])
  const classId = courseResult.rows[0].id
  const studentId = await insertStudent({ classId, enrolledAt: BEFORE, status: 'completed', completedAt: INSIDE })
  await insertStudentPayment(studentId, { amount: 500, source: 'manual', createdAt: BEFORE })

  const training = await calculate.computeTrainingSection(pool, START, END)
  assert.strictEqual(training.finished, 1)
  assert.strictEqual(training.certificatesOnHold, 1)
})

// ── Stock section ─────────────────────────────────────────────────────────

test('computeStockSection: units sold/restocked within the window', async () => {
  const productId = await insertProduct()
  await insertStockMovement(productId, { change: -3, reason: 'sale', createdAt: INSIDE })
  await insertStockMovement(productId, { change: 10, reason: 'restock', createdAt: INSIDE })
  await insertStockMovement(productId, { change: -3, reason: 'sale', createdAt: AFTER }) // outside window

  const stock = await calculate.computeStockSection(pool, START, END)
  assert.strictEqual(stock.unitsSold, 3)
  assert.strictEqual(stock.restocked, 10)
})

test('computeStockSection: out-of-stock/low-stock at period end is reconstructed, not read from current stock', async () => {
  // Starts with plenty of stock (10, threshold 3). A sale during the
  // window drops it to 2 (low stock) by END. A LATER restock (after END)
  // brings it back up to a healthy level - the report for this period must
  // still show it as low stock at period end, even though it looks fine
  // *today*.
  const productId = await insertProduct({ lowStockThreshold: 3 })
  await pool.query(`UPDATE products SET stock_quantity = 10 WHERE id = $1`, [productId]) // current (post-restock) stock
  await insertStockMovement(productId, { change: -8, reason: 'sale', createdAt: INSIDE }) // dropped it during the window
  await insertStockMovement(productId, { change: 8, reason: 'restock', createdAt: AFTER }) // back up to 10, AFTER period end

  const stock = await calculate.computeStockSection(pool, START, END)
  assert.strictEqual(stock.lowStockAtPeriodEnd, 1)
  assert.strictEqual(stock.outOfStockAtPeriodEnd, 0)

  // Sanity check: the product's CURRENT stock (10) is well above the
  // threshold - proves the number above really is reconstructed, not just
  // read off the live stock_quantity column.
  const current = await pool.query('SELECT stock_quantity FROM products WHERE id = $1', [productId])
  assert.strictEqual(parseInt(current.rows[0].stock_quantity, 10), 10)
})

// ── Customers section ──────────────────────────────────────────────────────

test('computeCustomersSection: a first-ever purchase in the window counts as new, a repeat as returning', async () => {
  const productId = await insertProduct()
  await insertOrder({ total: 100, paidAt: BEFORE, phone: '+27821111111' }) // this customer's first order was before the window
  await insertOrder({ total: 100, paidAt: INSIDE, phone: '+27821111111' }) // ...and they ordered again inside it - returning
  await insertOrder({ total: 100, paidAt: INSIDE, phone: '+27822222222' }) // brand new customer inside the window - new

  const customers = await calculate.computeCustomersSection(pool, START, END)
  assert.strictEqual(customers.unique, 2)
  assert.strictEqual(customers.new, 1)
  assert.strictEqual(customers.returning, 1)
})
