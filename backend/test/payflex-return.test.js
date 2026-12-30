const { test, before, after } = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const http = require('node:http')
const crypto = require('node:crypto')

// node --test runs each test file in its own process, so running the real
// app here never collides with a manually-run dev server on port 3002, and
// these env vars (and the fetch stub below) never leak into other test files.
require('dotenv').config({ path: path.join(__dirname, '..', '.env') })
process.env.PORT = '4036'
process.env.PUBLIC_API_URL = process.env.PUBLIC_API_URL || 'http://localhost:4036'
process.env.CUSTOMER_SITE_URL = process.env.CUSTOMER_SITE_URL || 'https://www.example.com'
process.env.PAYFLEX_CLIENT_ID = process.env.PAYFLEX_CLIENT_ID || 'test-client-id'
process.env.PAYFLEX_CLIENT_SECRET = process.env.PAYFLEX_CLIENT_SECRET || 'test-client-secret'
process.env.PAYFLEX_API_URL = process.env.PAYFLEX_API_URL || 'https://api.uat.example.com'
process.env.PAYFLEX_AUTH_URL = process.env.PAYFLEX_AUTH_URL || 'https://auth-uat.example.com/auth/merchant'
process.env.PAYFLEX_AUDIENCE = process.env.PAYFLEX_AUDIENCE || 'https://audience.example.com'

const mockPayflexOrders = new Map() // payflexOrderId -> remote order status object
const realFetch = global.fetch
global.fetch = async (url, options = {}) => {
  const urlStr = String(url)
  if (urlStr === process.env.PAYFLEX_AUTH_URL) {
    return { ok: true, json: async () => ({ access_token: 'test-token', expires_in: 3600 }) }
  }
  if (/\/order\/[^/]+$/.test(urlStr)) {
    const orderId = decodeURIComponent(urlStr.split('/order/')[1])
    const mocked = mockPayflexOrders.get(orderId)
    if (!mocked) return { ok: false, status: 404, text: async () => 'not found' }
    return { ok: true, json: async () => mocked }
  }
  return realFetch(urlStr, options)
}

const PORT = Number(process.env.PORT)

// Uses node:http directly (not the built-in fetch/undici) - avoids a
// Windows-specific libuv assertion crash seen when undici's connection pool
// and node-postgres's sockets close around the same time in this process.
const request = (method, pathAndQuery) => new Promise((resolve, reject) => {
  const req = http.request({ hostname: 'localhost', port: PORT, path: pathAndQuery, method }, (res) => {
    res.resume()
    res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location }))
  })
  req.on('error', reject)
  req.end()
})

const waitForServer = async () => {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await request('GET', '/api/health')
      if (res.status === 200) return
    } catch {}
    await new Promise(r => setTimeout(r, 100))
  }
  throw new Error('Server did not start in time')
}

const randRef = (prefix) => `${prefix}-${crypto.randomBytes(4).toString('hex')}`

const createdOrderIds = []
const createdStudentIds = []

let api
let pool

const createOrder = async () => {
  const token = randRef('order-token')
  const result = await pool.query(
    `INSERT INTO orders (customer_name, customer_phone, total, payment_method, payment_status, public_token)
     VALUES ('Payflex Return Test', '0821234567', 100.00, 'payflex', 'unpaid', $1) RETURNING *`,
    [token]
  )
  createdOrderIds.push(result.rows[0].id)
  return result.rows[0]
}

const createStudent = async () => {
  const token = randRef('student-token')
  const result = await pool.query(
    `INSERT INTO students (class_id, name, whatsapp, payment_status, status, public_token)
     VALUES (1, 'Payflex Return Test Student', '0821234567', 'unpaid', 'awaiting_payment', $1) RETURNING *`,
    [token]
  )
  createdStudentIds.push(result.rows[0].id)
  return result.rows[0]
}

const createPayflexPayment = async ({ orderId, studentId, merchantReference, payflexOrderId }) => {
  const result = await pool.query(
    `INSERT INTO payflex_payments (order_id, student_id, merchant_reference, payflex_order_id, amount, status)
     VALUES ($1, $2, $3, $4, '100.00', 'started') RETURNING *`,
    [orderId || null, studentId || null, merchantReference, payflexOrderId]
  )
  return result.rows[0]
}

before(async () => {
  api = require('../index')
  await waitForServer()
  pool = require('../db').pool
})

test('a Payflex return for an order resolves the order token, not payment=error', async () => {
  const order = await createOrder()
  const payflexOrderId = randRef('pf-order')
  const merchantReference = `HBH-${order.id}-${randRef('ref')}`
  await createPayflexPayment({ orderId: order.id, merchantReference, payflexOrderId })
  mockPayflexOrders.set(payflexOrderId, { orderId: payflexOrderId, orderStatus: 'Approved', amount: 100.00 })

  try {
    const res = await request('GET', `/api/payments/payflex/return/confirm?orderId=${payflexOrderId}`)
    assert.strictEqual(res.status, 303)
    const redirect = new URL(res.location)
    assert.strictEqual(redirect.searchParams.get('payment'), 'confirm')
    assert.strictEqual(redirect.searchParams.get('order'), order.public_token)
  } finally {
    mockPayflexOrders.delete(payflexOrderId)
  }
})

test('a Payflex return for an enrolment resolves the enrolment token, not payment=error', async () => {
  const student = await createStudent()
  const payflexOrderId = randRef('pf-student')
  const merchantReference = `HBH-${student.id}-${randRef('ref')}`
  await createPayflexPayment({ studentId: student.id, merchantReference, payflexOrderId })
  mockPayflexOrders.set(payflexOrderId, { orderId: payflexOrderId, orderStatus: 'Approved', amount: 100.00 })

  try {
    const res = await request('GET', `/api/payments/payflex/return/confirm?orderId=${payflexOrderId}`)
    assert.strictEqual(res.status, 303)
    const redirect = new URL(res.location)
    assert.strictEqual(redirect.searchParams.get('payment'), 'confirm')
    assert.strictEqual(redirect.searchParams.get('enrolment'), student.public_token)
  } finally {
    mockPayflexOrders.delete(payflexOrderId)
  }
})

after(async () => {
  global.fetch = realFetch
  await pool.query('DELETE FROM notifications WHERE order_id = ANY($1) OR student_id = ANY($2)', [createdOrderIds, createdStudentIds])
  await pool.query('DELETE FROM payflex_payments WHERE order_id = ANY($1) OR student_id = ANY($2)', [createdOrderIds, createdStudentIds])
  await pool.query('DELETE FROM orders WHERE id = ANY($1)', [createdOrderIds])
  await pool.query('DELETE FROM students WHERE id = ANY($1)', [createdStudentIds])
  await new Promise((resolve) => api.getServer().close(resolve))
  await pool.end()
})
