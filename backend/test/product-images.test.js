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
process.env.PORT = '4035'
process.env.PUBLIC_API_URL = process.env.PUBLIC_API_URL || 'http://localhost:4035'
process.env.CUSTOMER_SITE_URL = process.env.CUSTOMER_SITE_URL || 'https://www.example.com'

// Isolated upload dir for this file only - set before ../index (which
// requires ../src/storage/local) is ever required, since UPLOAD_DIR is
// resolved once at require time.
const TEST_UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hbh-product-images-test-'))
process.env.UPLOAD_DIR = TEST_UPLOAD_DIR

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
      try { data = raw ? JSON.parse(raw) : null } catch {}
      resolve({ status: res.statusCode, data })
    })
  })
  req.on('error', reject)
  if (payload) req.write(payload)
  req.end()
})

// Builds a multipart/form-data body carrying any number of files under
// the "images" field, matching what the admin dashboard's multi-file
// picker sends.
const multiUploadRequest = (method, pathAndQuery, { files, headers = {} }) => new Promise((resolve, reject) => {
  const boundary = `testboundary${crypto.randomBytes(8).toString('hex')}`
  const parts = []
  for (const f of files) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="images"; filename="${f.filename}"\r\nContent-Type: ${f.contentType}\r\n\r\n`, 'utf8'))
    parts.push(f.bytes)
    parts.push(Buffer.from('\r\n', 'utf8'))
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'))
  const bodyBuffer = Buffer.concat(parts)

  const req = http.request({
    hostname: 'localhost',
    port: PORT,
    path: pathAndQuery,
    method,
    headers: {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': bodyBuffer.length,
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

const randRef = () => crypto.randomBytes(4).toString('hex')

let api
let pool
let JWT_SECRET
const testUserIds = []
const createdProductIds = []

const roleTokenInfo = {}
const tokenFor = (role) => jwt.sign(
  { id: roleTokenInfo[role].id, username: roleTokenInfo[role].username, role, tokenVersion: roleTokenInfo[role].tokenVersion, sessionId: roleTokenInfo[role].sessionId },
  JWT_SECRET,
  { expiresIn: '1h' }
)
const sysadminHeaders = () => ({ Authorization: `Bearer ${tokenFor('sysadmin')}` })
const staffHeaders = () => ({ Authorization: `Bearer ${tokenFor('staff')}` })

const createProduct = async () => {
  const result = await pool.query(
    `INSERT INTO products (name, price, stock_quantity) VALUES ($1, 100, 5) RETURNING *`,
    [`Product Images Test ${randRef()}`]
  )
  createdProductIds.push(result.rows[0].id)
  return result.rows[0]
}

const uploadDirFor = (url) => path.join(TEST_UPLOAD_DIR, url.replace('/uploads/', ''))

let jpegBytes
const makeJpeg = async (color) => {
  const sharp = require('sharp')
  return sharp({ create: { width: 40, height: 40, channels: 3, background: color } }).jpeg().toBuffer()
}

before(async () => {
  jpegBytes = await makeJpeg({ r: 180, g: 90, b: 110 })

  api = require('../index')
  await waitForServer()
  pool = require('../db').pool
  JWT_SECRET = require('../auth').JWT_SECRET

  const sysadminRow = (await pool.query(
    `SELECT u.id, u.username, u.token_version FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'sysadmin' LIMIT 1`
  )).rows[0]
  roleTokenInfo.sysadmin = { id: sysadminRow.id, username: sysadminRow.username, tokenVersion: sysadminRow.token_version }
  roleTokenInfo.sysadmin.sessionId = await createTestSessionId(pool, sysadminRow.id)

  const staffRoleRow = (await pool.query(`SELECT id FROM roles WHERE name = 'staff'`)).rows[0]
  const staffResult = await pool.query(
    `INSERT INTO users (username, password_hash, role_id, is_active, must_change_password)
     VALUES ($1, 'x', $2, TRUE, FALSE) RETURNING *`,
    [`product-images-test-staff-${randRef()}`, staffRoleRow.id]
  )
  testUserIds.push(staffResult.rows[0].id)
  roleTokenInfo.staff = { id: staffResult.rows[0].id, username: staffResult.rows[0].username, tokenVersion: staffResult.rows[0].token_version }
  roleTokenInfo.staff.sessionId = await createTestSessionId(pool, staffResult.rows[0].id)
})

after(async () => {
  // product_images cascades away with the product row (ON DELETE CASCADE).
  await pool.query('DELETE FROM media WHERE type = $1 AND item_id = ANY($2)', ['products', createdProductIds])
  await pool.query('DELETE FROM products WHERE id = ANY($1)', [createdProductIds])
  await pool.query('DELETE FROM users WHERE id = ANY($1)', [testUserIds])
  await new Promise((resolve) => api.getServer().close(resolve))
  await pool.end()
  fs.rmSync(TEST_UPLOAD_DIR, { recursive: true, force: true })
})

// ── Uploading ────────────────────────────────────────────────────────────────

test('uploading several images at once stores each one, in order, and mirrors the first to the old single-image endpoint', async () => {
  const product = await createProduct()
  const files = [
    { filename: 'front.jpg', contentType: 'image/jpeg', bytes: await makeJpeg({ r: 200, g: 100, b: 100 }) },
    { filename: 'side.jpg', contentType: 'image/jpeg', bytes: await makeJpeg({ r: 100, g: 200, b: 100 }) },
    { filename: 'back.jpg', contentType: 'image/jpeg', bytes: await makeJpeg({ r: 100, g: 100, b: 200 }) },
  ]
  const res = await multiUploadRequest('POST', `/api/admin/products/${product.id}/images`, { files, headers: sysadminHeaders() })
  assert.strictEqual(res.status, 201)
  assert.strictEqual(res.data.length, 3)
  assert.deepStrictEqual(res.data.map(i => i.sortOrder), [0, 1, 2])
  res.data.forEach(img => assert.ok(fs.existsSync(uploadDirFor(img.url))))

  const mirror = await request('GET', `/api/upload/products/${product.id}`)
  assert.strictEqual(mirror.data.url, res.data[0].url)
  assert.strictEqual(mirror.data.images.length, 3)
})

test('adding more images later appends after what the product already has', async () => {
  const product = await createProduct()
  await multiUploadRequest('POST', `/api/admin/products/${product.id}/images`, {
    files: [{ filename: 'one.jpg', contentType: 'image/jpeg', bytes: jpegBytes }],
    headers: sysadminHeaders(),
  })
  // The route responds with the product's full, re-sorted image list, not
  // just the newly-added file(s) - index 1 here is the one just added.
  const second = await multiUploadRequest('POST', `/api/admin/products/${product.id}/images`, {
    files: [{ filename: 'two.jpg', contentType: 'image/jpeg', bytes: jpegBytes }],
    headers: sysadminHeaders(),
  })
  assert.strictEqual(second.status, 201)
  assert.strictEqual(second.data.length, 2)
  assert.strictEqual(second.data[1].sortOrder, 1)

  const list = await request('GET', `/api/admin/products/${product.id}/images`, undefined, sysadminHeaders())
  assert.strictEqual(list.data.length, 2)
})

test('rejects a batch that would push a product over 8 images total', async () => {
  const product = await createProduct()
  for (let i = 0; i < 6; i++) {
    await pool.query(
      'INSERT INTO product_images (product_id, url, sort_order) VALUES ($1, $2, $3)',
      [product.id, `/uploads/images/seed-${randRef()}.jpg`, i]
    )
  }
  const files = [
    { filename: 'a.jpg', contentType: 'image/jpeg', bytes: jpegBytes },
    { filename: 'b.jpg', contentType: 'image/jpeg', bytes: jpegBytes },
    { filename: 'c.jpg', contentType: 'image/jpeg', bytes: jpegBytes },
  ]
  const res = await multiUploadRequest('POST', `/api/admin/products/${product.id}/images`, { files, headers: sysadminHeaders() })
  assert.strictEqual(res.status, 400)
  assert.match(res.data.error, /Up to 8/)

  const list = await request('GET', `/api/admin/products/${product.id}/images`, undefined, sysadminHeaders())
  assert.strictEqual(list.data.length, 6, 'nothing from the rejected batch should have been saved')
})

test('a corrupt file in the batch rejects the whole upload and leaves nothing behind', async () => {
  const product = await createProduct()
  const files = [
    { filename: 'good.jpg', contentType: 'image/jpeg', bytes: jpegBytes },
    { filename: 'bad.jpg', contentType: 'image/jpeg', bytes: Buffer.from('not a real image') },
  ]
  const res = await multiUploadRequest('POST', `/api/admin/products/${product.id}/images`, { files, headers: sysadminHeaders() })
  assert.strictEqual(res.status, 400)

  const list = await request('GET', `/api/admin/products/${product.id}/images`, undefined, sysadminHeaders())
  assert.strictEqual(list.data.length, 0)
})

test('uploading images requires sysadmin or owner', async () => {
  const product = await createProduct()
  const staffAttempt = await multiUploadRequest('POST', `/api/admin/products/${product.id}/images`, {
    files: [{ filename: 'photo.jpg', contentType: 'image/jpeg', bytes: jpegBytes }],
    headers: staffHeaders(),
  })
  assert.strictEqual(staffAttempt.status, 403)
})

// ── Reordering, making main, removing ────────────────────────────────────────

const uploadThree = async (product) => {
  const res = await multiUploadRequest('POST', `/api/admin/products/${product.id}/images`, {
    files: [
      { filename: 'one.jpg', contentType: 'image/jpeg', bytes: await makeJpeg({ r: 10, g: 10, b: 10 }) },
      { filename: 'two.jpg', contentType: 'image/jpeg', bytes: await makeJpeg({ r: 20, g: 20, b: 20 }) },
      { filename: 'three.jpg', contentType: 'image/jpeg', bytes: await makeJpeg({ r: 30, g: 30, b: 30 }) },
    ],
    headers: sysadminHeaders(),
  })
  return res.data
}

test('moving an image right/left swaps it with its neighbour, and rejects moving past either end', async () => {
  const product = await createProduct()
  const [first, second, third] = await uploadThree(product)

  const moveRight = await request('PATCH', `/api/admin/products/${product.id}/images/${first.id}/move`, { direction: 'right' }, sysadminHeaders())
  assert.strictEqual(moveRight.status, 200)
  assert.strictEqual(moveRight.data.find(i => i.id === first.id).sortOrder, 1)
  assert.strictEqual(moveRight.data.find(i => i.id === second.id).sortOrder, 0)

  const pastStart = await request('PATCH', `/api/admin/products/${product.id}/images/${second.id}/move`, { direction: 'left' }, sysadminHeaders())
  assert.strictEqual(pastStart.status, 400)

  const pastEnd = await request('PATCH', `/api/admin/products/${product.id}/images/${third.id}/move`, { direction: 'right' }, sysadminHeaders())
  assert.strictEqual(pastEnd.status, 400)
})

test('"make main" moves an image to the front and updates the mirrored single-image endpoint', async () => {
  const product = await createProduct()
  const [first, , third] = await uploadThree(product)

  const res = await request('PATCH', `/api/admin/products/${product.id}/images/${third.id}/make-main`, {}, sysadminHeaders())
  assert.strictEqual(res.status, 200)
  assert.strictEqual(res.data.find(i => i.id === third.id).sortOrder, 0)
  assert.strictEqual(res.data.find(i => i.id === first.id).sortOrder, 1)

  const mirror = await request('GET', `/api/upload/products/${product.id}`)
  assert.strictEqual(mirror.data.url, third.url)
})

test('removing an image deletes its file from disk and re-syncs the mirror to whatever is now first', async () => {
  const product = await createProduct()
  const [first, second] = await uploadThree(product)
  assert.ok(fs.existsSync(uploadDirFor(first.url)))

  const res = await request('DELETE', `/api/admin/products/${product.id}/images/${first.id}`, undefined, sysadminHeaders())
  assert.strictEqual(res.status, 200)
  assert.strictEqual(res.data.length, 2)
  assert.ok(!fs.existsSync(uploadDirFor(first.url)), 'the removed image\'s file should be gone from disk')

  const mirror = await request('GET', `/api/upload/products/${product.id}`)
  assert.strictEqual(mirror.data.url, second.url)
})

test('removing the last image clears the mirror entirely', async () => {
  const product = await createProduct()
  const res = await multiUploadRequest('POST', `/api/admin/products/${product.id}/images`, {
    files: [{ filename: 'only.jpg', contentType: 'image/jpeg', bytes: jpegBytes }],
    headers: sysadminHeaders(),
  })
  const only = res.data[0]

  await request('DELETE', `/api/admin/products/${product.id}/images/${only.id}`, undefined, sysadminHeaders())
  const mirror = await request('GET', `/api/upload/products/${product.id}`)
  assert.strictEqual(mirror.data.url, null)
  assert.strictEqual(mirror.data.images.length, 0)
})

test('reordering/making main/removing an image all require sysadmin or owner', async () => {
  const product = await createProduct()
  const [first] = await uploadThree(product)

  const moveAttempt = await request('PATCH', `/api/admin/products/${product.id}/images/${first.id}/move`, { direction: 'right' }, staffHeaders())
  assert.strictEqual(moveAttempt.status, 403)
  const mainAttempt = await request('PATCH', `/api/admin/products/${product.id}/images/${first.id}/make-main`, {}, staffHeaders())
  assert.strictEqual(mainAttempt.status, 403)
  const deleteAttempt = await request('DELETE', `/api/admin/products/${product.id}/images/${first.id}`, undefined, staffHeaders())
  assert.strictEqual(deleteAttempt.status, 403)
})

// ── Migration of existing single images ──────────────────────────────────────

test('the startup migration backfills a product_images row from an existing media row, and is safe to re-run', async () => {
  const product = await createProduct()
  await pool.query(
    `INSERT INTO media (type, item_id, url, public_id, resource_type, updated_at) VALUES ('products', $1, $2, $2, 'image', NOW())`,
    [product.id, '/uploads/images/legacy-single-image-test.jpg']
  )

  const { createTables } = require('../db')
  await createTables()

  const rows = (await pool.query('SELECT * FROM product_images WHERE product_id = $1', [product.id])).rows
  assert.strictEqual(rows.length, 1)
  assert.strictEqual(rows[0].url, '/uploads/images/legacy-single-image-test.jpg')
  assert.strictEqual(rows[0].sort_order, 0)

  await createTables()
  const rowsAfterRerun = (await pool.query('SELECT * FROM product_images WHERE product_id = $1', [product.id])).rows
  assert.strictEqual(rowsAfterRerun.length, 1, 're-running the migration must not duplicate the backfilled row')
})

test('a product with no pre-existing image is left with no product_images row after the migration runs', async () => {
  const product = await createProduct()
  const { createTables } = require('../db')
  await createTables()
  const rows = (await pool.query('SELECT * FROM product_images WHERE product_id = $1', [product.id])).rows
  assert.strictEqual(rows.length, 0)
})
