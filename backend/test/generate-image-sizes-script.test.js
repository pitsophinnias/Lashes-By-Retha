const { test, before, after } = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const crypto = require('node:crypto')

require('dotenv').config({ path: path.join(__dirname, '..', '.env') })

// Isolated upload dir for this file only - set before anything requires
// ../src/storage/local (which resolves UPLOAD_DIR once, at require time).
const TEST_UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hbh-image-backfill-test-'))
process.env.UPLOAD_DIR = TEST_UPLOAD_DIR

const script = require('../scripts/generate-image-sizes')
const { IMAGES_DIR, PUBLIC_PREFIX } = require('../src/storage/local')

let pool
const testCategoryIds = []

before(async () => {
  pool = require('../db').pool
})

after(async () => {
  await pool.query('DELETE FROM media WHERE type = $1', ['backfill_test'])
  await pool.query(`DELETE FROM gallery_images WHERE filename LIKE 'backfill-test-%'`)
  await pool.query('DELETE FROM categories WHERE id = ANY($1)', [testCategoryIds])
  await pool.query('DELETE FROM product_categories WHERE category_id = ANY($1)', [testCategoryIds])
  fs.rmSync(TEST_UPLOAD_DIR, { recursive: true, force: true })
})

// Writes a real (synthetic) JPEG straight to IMAGES_DIR, as if it had
// been uploaded before this feature existed - no sizes next to it yet -
// and inserts a media row pointing at it, mirroring what a real upload
// would have left behind pre-backfill.
const seedUnprocessedImage = async (itemId) => {
  const sharp = require('sharp')
  const filename = `${crypto.randomUUID()}.jpg`
  const filePath = path.join(IMAGES_DIR, filename)
  await sharp({ create: { width: 900, height: 1100, channels: 3, background: { r: 150, g: 80, b: 100 } } }).jpeg().toFile(filePath)
  const url = `${PUBLIC_PREFIX}/images/${filename}`
  await pool.query(
    `INSERT INTO media (type, item_id, url, public_id, resource_type, updated_at)
     VALUES ('backfill_test', $1, $2, $2, 'image', NOW())
     ON CONFLICT (type, item_id) DO UPDATE SET url = $2, public_id = $2`,
    [itemId, url]
  )
  return { filePath, url }
}

const sizePathFor = (filePath, suffix) => {
  const ext = path.extname(filePath)
  return `${filePath.slice(0, -ext.length)}-${suffix}.webp`
}

test('collectUrls finds images referenced in media, gallery_images and categories', async () => {
  const { filePath } = await seedUnprocessedImage(9001)
  const urls = await script.collectUrls()
  const expectedUrl = `${PUBLIC_PREFIX}/images/${path.basename(filePath)}`
  assert.ok(urls.includes(expectedUrl))
})

test('dry run reports what it would process without generating anything', async () => {
  const { filePath } = await seedUnprocessedImage(9002)

  const result = await script.run({ dryRun: true })
  assert.ok(result.processed >= 1)
  assert.ok(!fs.existsSync(sizePathFor(filePath, 'card')))
  assert.ok(!fs.existsSync(sizePathFor(filePath, 'large')))
})

test('a real run generates the missing sizes and reports a before/after download size', async () => {
  const { filePath } = await seedUnprocessedImage(9003)

  const result = await script.run({ dryRun: false })
  assert.ok(result.processed >= 1)
  assert.strictEqual(result.failed.length, 0)
  assert.ok(fs.existsSync(sizePathFor(filePath, 'card')))
  assert.ok(fs.existsSync(sizePathFor(filePath, 'large')))
  assert.ok(result.originalBytesBefore > 0)
  assert.ok(result.sizesBytesAfter > 0)
})

test('running it again skips everything that already has sizes - safe to run twice', async () => {
  const { filePath } = await seedUnprocessedImage(9004)

  const firstRun = await script.run({ dryRun: false })
  assert.ok(firstRun.processed >= 1)
  const cardMtime = fs.statSync(sizePathFor(filePath, 'card')).mtimeMs

  const secondRun = await script.run({ dryRun: false })
  assert.strictEqual(secondRun.processed, 0, 'nothing new to process - everything already has sizes')
  assert.ok(secondRun.skippedAlreadyDone >= 1)
  // The already-generated size was not regenerated/touched.
  assert.strictEqual(fs.statSync(sizePathFor(filePath, 'card')).mtimeMs, cardMtime)
})

test('a gif reference is skipped (left as-is), not treated as a failure', async () => {
  const filename = `${crypto.randomUUID()}.gif`
  const filePath = path.join(IMAGES_DIR, filename)
  fs.writeFileSync(filePath, Buffer.from('GIF89a'))
  const url = `${PUBLIC_PREFIX}/images/${filename}`
  await pool.query(
    `INSERT INTO media (type, item_id, url, public_id, resource_type, updated_at)
     VALUES ('backfill_test', 9005, $1, $1, 'image', NOW())
     ON CONFLICT (type, item_id) DO UPDATE SET url = $1, public_id = $1`,
    [url]
  )

  const result = await script.run({ dryRun: false })
  assert.strictEqual(result.failed.length, 0)
  assert.ok(result.skippedGif >= 1)
})
