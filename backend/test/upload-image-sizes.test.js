const { test, before, after } = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const http = require('node:http')
const crypto = require('node:crypto')
const jwt = require('jsonwebtoken')
const { createTestSessionId } = require('./helpers/session')

require('dotenv').config({ path: path.join(__dirname, '..', '.env') })
process.env.PORT = '4034'
process.env.PUBLIC_API_URL = process.env.PUBLIC_API_URL || 'http://localhost:4034'
process.env.CUSTOMER_SITE_URL = process.env.CUSTOMER_SITE_URL || 'https://www.example.com'

const TEST_UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hbh-upload-sizes-test-'))
process.env.UPLOAD_DIR = TEST_UPLOAD_DIR

const PORT = Number(process.env.PORT)

const request = (method, pathAndQuery, body, headers = {}) => new Promise((resolve, reject) => {
  const payload = body !== undefined ? JSON.stringify(body) : null
  const req = http.request({
    hostname: 'localhost', port: PORT, path: pathAndQuery, method,
    headers: {
      ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
      ...headers,
    },
  }, (res) => {
    let raw = ''
    res.on('data', (chunk) => { raw += chunk })
    res.on('end', () => {
      let data = null
      try { data = raw ? JSON.parse(raw) : null } catch {}
      resolve({ status: res.statusCode, data })
    })
  })
  req.on('error', reject)
  if (payload) req.write(payload)
  req.end()
})

const uploadRequest = (method, pathAndQuery, { filename, contentType, bytes, headers = {} }) => new Promise((resolve, reject) => {
  const boundary = `testboundary${crypto.randomBytes(8).toString('hex')}`
  const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`, 'utf8')
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8')
  const bodyBuffer = Buffer.concat([head, bytes, tail])
  const req = http.request({
    hostname: 'localhost', port: PORT, path: pathAndQuery, method,
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': bodyBuffer.length, ...headers },
  }, (res) => {
    let raw = ''
    res.on('data', (chunk) => { raw += chunk })
    res.on('end', () => {
      let data = null
      try { data = raw ? JSON.parse(raw) : null } catch {}
      resolve({ status: res.statusCode, data })
    })
  })
  req.on('error', reject)
  req.write(bodyBuffer)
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

let api
let pool
let JWT_SECRET
let REAL_JPEG_BYTES
const createdProductIds = []
const createdCategoryIds = []
const randRef = () => crypto.randomBytes(4).toString('hex')

const roleTokenInfo = {}
const tokenFor = (role) => jwt.sign(
  { id: roleTokenInfo[role].id, username: roleTokenInfo[role].username, role, tokenVersion: roleTokenInfo[role].tokenVersion, sessionId: roleTokenInfo[role].sessionId },
  JWT_SECRET,
  { expiresIn: '1h' }
)
const sysadminHeaders = () => ({ Authorization: `Bearer ${tokenFor('sysadmin')}` })

const createProduct = async () => {
  const result = await pool.query(`INSERT INTO products (name, price, stock_quantity) VALUES ($1, 100, 5) RETURNING *`, [`Sizes Test Product ${randRef()}`])
  createdProductIds.push(result.rows[0].id)
  return result.rows[0]
}

const createCategory = async () => {
  const result = await pool.query(`INSERT INTO categories (name) VALUES ($1) RETURNING *`, [`Sizes Test Category ${randRef()}`])
  createdCategoryIds.push(result.rows[0].id)
  return result.rows[0]
}

const absolutePathFor = (url) => path.join(TEST_UPLOAD_DIR, url.replace('/uploads/', ''))
const sizePathFor = (url, suffix) => {
  const abs = absolutePathFor(url)
  const ext = path.extname(abs)
  return `${abs.slice(0, -ext.length)}-${suffix}.webp`
}

before(async () => {
  const sharp = require('sharp')
  REAL_JPEG_BYTES = await sharp({ create: { width: 1000, height: 1200, channels: 3, background: { r: 180, g: 100, b: 120 } } }).jpeg().toBuffer()

  api = require('../index')
  await waitForServer()
  pool = require('../db').pool
  JWT_SECRET = require('../auth').JWT_SECRET

  const sysadminRow = (await pool.query(
    `SELECT u.id, u.username, u.token_version FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'sysadmin' LIMIT 1`
  )).rows[0]
  roleTokenInfo.sysadmin = { id: sysadminRow.id, username: sysadminRow.username, tokenVersion: sysadminRow.token_version }
  roleTokenInfo.sysadmin.sessionId = await createTestSessionId(pool, sysadminRow.id)
})

after(async () => {
  await pool.query('DELETE FROM media WHERE item_id = ANY($1)', [createdProductIds])
  await pool.query('DELETE FROM products WHERE id = ANY($1)', [createdProductIds])
  await pool.query('DELETE FROM categories WHERE id = ANY($1)', [createdCategoryIds])
  await new Promise((resolve) => api.getServer().close(resolve))
  await pool.end()
  fs.rmSync(TEST_UPLOAD_DIR, { recursive: true, force: true })
})

test('uploading a real image creates card and large WebP sizes on disk alongside the original', async () => {
  const product = await createProduct()
  const res = await uploadRequest('POST', `/api/upload/products/${product.id}`, {
    filename: 'photo.jpg', contentType: 'image/jpeg', bytes: REAL_JPEG_BYTES, headers: sysadminHeaders(),
  })
  assert.strictEqual(res.status, 200)
  assert.ok(fs.existsSync(absolutePathFor(res.data.url)), 'original should exist')
  assert.ok(fs.existsSync(sizePathFor(res.data.url, 'card')), 'card size should exist')
  assert.ok(fs.existsSync(sizePathFor(res.data.url, 'large')), 'large size should exist')
})

test('a corrupt upload (valid extension/mimetype, unreadable bytes) is rejected with a friendly message and leaves nothing behind', async () => {
  const before = fs.readdirSync(path.join(TEST_UPLOAD_DIR, 'images')).sort()

  const product = await createProduct()
  const res = await uploadRequest('POST', `/api/upload/products/${product.id}`, {
    filename: 'broken.jpg', contentType: 'image/jpeg', bytes: Buffer.from('this is not a real jpeg'), headers: sysadminHeaders(),
  })
  assert.strictEqual(res.status, 400)
  assert.ok(res.data.error, 'should have a friendly error message')
  assert.doesNotMatch(res.data.error, /stack|ENOENT|sharp|Error:/i)

  const row = (await pool.query('SELECT 1 FROM media WHERE type = $1 AND item_id = $2', ['products', product.id])).rows[0]
  assert.strictEqual(row, undefined, 'no media row should have been created')

  const after = fs.readdirSync(path.join(TEST_UPLOAD_DIR, 'images')).sort()
  assert.deepStrictEqual(after, before, 'the broken upload should not be left on disk alongside whatever was already there')
})

test('replacing a product image deletes the old original and both of its sizes', async () => {
  const product = await createProduct()
  const first = await uploadRequest('POST', `/api/upload/products/${product.id}`, {
    filename: 'one.jpg', contentType: 'image/jpeg', bytes: REAL_JPEG_BYTES, headers: sysadminHeaders(),
  })
  const firstOriginal = absolutePathFor(first.data.url)
  const firstCard = sizePathFor(first.data.url, 'card')
  const firstLarge = sizePathFor(first.data.url, 'large')
  assert.ok(fs.existsSync(firstOriginal) && fs.existsSync(firstCard) && fs.existsSync(firstLarge))

  const second = await uploadRequest('POST', `/api/upload/products/${product.id}`, {
    filename: 'two.jpg', contentType: 'image/jpeg', bytes: REAL_JPEG_BYTES, headers: sysadminHeaders(),
  })
  assert.notStrictEqual(second.data.url, first.data.url)
  assert.ok(!fs.existsSync(firstOriginal), 'old original should be gone')
  assert.ok(!fs.existsSync(firstCard), 'old card size should be gone')
  assert.ok(!fs.existsSync(firstLarge), 'old large size should be gone')
  assert.ok(fs.existsSync(sizePathFor(second.data.url, 'card')))
  assert.ok(fs.existsSync(sizePathFor(second.data.url, 'large')))
})

test('removing a product image (DELETE /api/upload/:type/:id) deletes the original and both sizes', async () => {
  const product = await createProduct()
  const uploaded = await uploadRequest('POST', `/api/upload/products/${product.id}`, {
    filename: 'photo.jpg', contentType: 'image/jpeg', bytes: REAL_JPEG_BYTES, headers: sysadminHeaders(),
  })
  const original = absolutePathFor(uploaded.data.url)
  const card = sizePathFor(uploaded.data.url, 'card')
  const large = sizePathFor(uploaded.data.url, 'large')

  const del = await request('DELETE', `/api/upload/products/${product.id}`, undefined, sysadminHeaders())
  assert.strictEqual(del.status, 200)
  assert.ok(!fs.existsSync(original) && !fs.existsSync(card) && !fs.existsSync(large))
})

test('removing a category image deletes the original and both sizes', async () => {
  const category = await createCategory()
  const uploaded = await uploadRequest('POST', `/api/upload/categories/${category.id}`, {
    filename: 'cover.jpg', contentType: 'image/jpeg', bytes: REAL_JPEG_BYTES, headers: sysadminHeaders(),
  })
  const original = absolutePathFor(uploaded.data.url)
  const card = sizePathFor(uploaded.data.url, 'card')
  const large = sizePathFor(uploaded.data.url, 'large')

  const del = await request('DELETE', `/api/categories/${category.id}/image`, undefined, sysadminHeaders())
  assert.strictEqual(del.status, 200)
  assert.ok(!fs.existsSync(original) && !fs.existsSync(card) && !fs.existsSync(large))
})

test('deleting a gallery item deletes the original and both sizes', async () => {
  const uploaded = await uploadRequest('POST', '/api/upload/gallery', {
    filename: 'gallery.jpg', contentType: 'image/jpeg', bytes: REAL_JPEG_BYTES, headers: sysadminHeaders(),
  })
  const original = absolutePathFor(uploaded.data.url)
  const card = sizePathFor(uploaded.data.url, 'card')
  const large = sizePathFor(uploaded.data.url, 'large')

  const row = (await pool.query('SELECT id FROM gallery_images WHERE url = $1', [uploaded.data.url])).rows[0]
  const del = await request('DELETE', `/api/gallery/${row.id}`, undefined, sysadminHeaders())
  assert.strictEqual(del.status, 200)
  assert.ok(!fs.existsSync(original) && !fs.existsSync(card) && !fs.existsSync(large))
})

test('hard-deleting a product with no history removes the original and both sizes', async () => {
  const product = await createProduct()
  const uploaded = await uploadRequest('POST', `/api/upload/products/${product.id}`, {
    filename: 'photo.jpg', contentType: 'image/jpeg', bytes: REAL_JPEG_BYTES, headers: sysadminHeaders(),
  })
  const original = absolutePathFor(uploaded.data.url)
  const card = sizePathFor(uploaded.data.url, 'card')
  const large = sizePathFor(uploaded.data.url, 'large')

  const del = await request('DELETE', `/api/admin/products/${product.id}`, undefined, sysadminHeaders())
  assert.strictEqual(del.status, 200)
  assert.strictEqual(del.data.mode, 'hard')
  assert.ok(!fs.existsSync(original) && !fs.existsSync(card) && !fs.existsSync(large))
  createdProductIds.splice(createdProductIds.indexOf(product.id), 1)
})
