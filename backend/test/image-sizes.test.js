const { test } = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const os = require('node:os')
const fs = require('node:fs')
const sharp = require('sharp')
const {
  generateImageSizes, deleteImageSizes, sizePathFor, sizeUrlFor, shouldSkip,
  CARD_MAX_WIDTH, LARGE_MAX_DIMENSION,
} = require('../src/storage/imageSizes')

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hbh-image-sizes-test-'))

// A synthetic photo, not a real one - a plain-colour JPEG with an EXIF
// orientation tag and some made-up GPS/camera metadata, exactly the kind
// of thing a phone photo carries and must never have published.
const makeTestJpeg = async (filePath, { width = 1200, height = 1600, orientation } = {}) => {
  await sharp({ create: { width, height, channels: 3, background: { r: 180, g: 90, b: 110 } } })
    .jpeg()
    .withMetadata({
      orientation,
      // sharp only accepts string values here, IFD-prefixed - this
      // stands in for "a phone's camera info and GPS location", which
      // all live in the same EXIF block sharp strips as a whole when
      // .withMetadata() is never called on the way back out.
      exif: { IFD0: { Make: 'TestPhone', Model: 'Model X', GPSLatitude: '40,0,0', GPSLongitude: '74,0,0' } },
    })
    .toFile(filePath)
}

test('generateImageSizes creates a card (<=600w) and large (<=1600 longest side) WebP, scaled down from a bigger original', async () => {
  const dir = tmpDir()
  const filePath = path.join(dir, 'photo.jpg')
  await makeTestJpeg(filePath, { width: 1200, height: 1600 })

  const result = await generateImageSizes(filePath)
  assert.ok(fs.existsSync(result.cardPath))
  assert.ok(fs.existsSync(result.largePath))

  const cardMeta = await sharp(result.cardPath).metadata()
  const largeMeta = await sharp(result.largePath).metadata()
  assert.strictEqual(cardMeta.format, 'webp')
  assert.strictEqual(largeMeta.format, 'webp')
  assert.ok(cardMeta.width <= CARD_MAX_WIDTH)
  assert.ok(Math.max(largeMeta.width, largeMeta.height) <= LARGE_MAX_DIMENSION)
  // Portrait original (1200x1600) - card's width is capped, height follows
  // the same aspect ratio.
  assert.strictEqual(cardMeta.width, CARD_MAX_WIDTH)
  assert.strictEqual(cardMeta.height, Math.round(CARD_MAX_WIDTH * (1600 / 1200)))

  fs.rmSync(dir, { recursive: true, force: true })
})

test('never upscales an image already smaller than the target size', async () => {
  const dir = tmpDir()
  const filePath = path.join(dir, 'small.jpg')
  await makeTestJpeg(filePath, { width: 300, height: 400 })

  const result = await generateImageSizes(filePath)
  const cardMeta = await sharp(result.cardPath).metadata()
  const largeMeta = await sharp(result.largePath).metadata()

  // Both well under the card/large caps - sizes should match the
  // original exactly, not be blown up to fill 600/1600.
  assert.strictEqual(cardMeta.width, 300)
  assert.strictEqual(cardMeta.height, 400)
  assert.strictEqual(largeMeta.width, 300)
  assert.strictEqual(largeMeta.height, 400)

  fs.rmSync(dir, { recursive: true, force: true })
})

test('strips EXIF/GPS/camera metadata from the card, the large size, and the re-saved original', async () => {
  const dir = tmpDir()
  const filePath = path.join(dir, 'photo.jpg')
  await makeTestJpeg(filePath, { width: 800, height: 600 })

  const beforeMeta = await sharp(filePath).metadata()
  assert.ok(beforeMeta.exif, 'the synthetic test photo should start out with EXIF data')

  const result = await generateImageSizes(filePath)

  const cardMeta = await sharp(result.cardPath).metadata()
  const largeMeta = await sharp(result.largePath).metadata()
  const originalMeta = await sharp(filePath).metadata()
  assert.strictEqual(cardMeta.exif, undefined)
  assert.strictEqual(largeMeta.exif, undefined)
  assert.strictEqual(originalMeta.exif, undefined, 'the re-saved original must have its metadata stripped too')

  fs.rmSync(dir, { recursive: true, force: true })
})

test('fixes rotation from the EXIF orientation tag, on every generated size and the re-saved original', async () => {
  const dir = tmpDir()
  const filePath = path.join(dir, 'sideways.jpg')
  // Orientation 6 = rotate 90deg CW to display correctly - a 1200x1600
  // (portrait) source saved this way should come out landscape (1600x1200)
  // once rotated the right way up.
  await makeTestJpeg(filePath, { width: 1200, height: 1600, orientation: 6 })

  const result = await generateImageSizes(filePath)
  const cardMeta = await sharp(result.cardPath).metadata()
  const largeMeta = await sharp(result.largePath).metadata()
  const originalMeta = await sharp(filePath).metadata()

  assert.ok(cardMeta.width > cardMeta.height, 'card should be landscape after the rotation fix')
  assert.ok(largeMeta.width > largeMeta.height, 'large should be landscape after the rotation fix')
  assert.strictEqual(originalMeta.width, 1600)
  assert.strictEqual(originalMeta.height, 1200)
  assert.strictEqual(originalMeta.orientation, undefined, 'the orientation tag itself should be gone once baked in')

  fs.rmSync(dir, { recursive: true, force: true })
})

test('a corrupt file is rejected rather than producing a broken size', async () => {
  const dir = tmpDir()
  const filePath = path.join(dir, 'corrupt.jpg')
  fs.writeFileSync(filePath, Buffer.from('this is not an image'))

  await assert.rejects(() => generateImageSizes(filePath))
  assert.ok(!fs.existsSync(sizePathFor(filePath, 'card')))
  assert.ok(!fs.existsSync(sizePathFor(filePath, 'large')))

  fs.rmSync(dir, { recursive: true, force: true })
})

test('a GIF is left alone entirely - no sizes, no re-save', async () => {
  const dir = tmpDir()
  const filePath = path.join(dir, 'animated.gif')
  fs.writeFileSync(filePath, Buffer.from('GIF89a'))
  const before = fs.readFileSync(filePath)

  const result = await generateImageSizes(filePath)
  assert.strictEqual(result, null)
  assert.ok(!fs.existsSync(sizePathFor(filePath, 'card')))
  assert.ok(!fs.existsSync(sizePathFor(filePath, 'large')))
  assert.deepStrictEqual(fs.readFileSync(filePath), before)
  assert.strictEqual(shouldSkip(filePath), true)

  fs.rmSync(dir, { recursive: true, force: true })
})

test('deleteImageSizes removes both sizes if present, and is a no-op if they are not', async () => {
  const dir = tmpDir()
  const filePath = path.join(dir, 'photo.jpg')
  await makeTestJpeg(filePath, { width: 800, height: 600 })
  await generateImageSizes(filePath)

  assert.ok(fs.existsSync(sizePathFor(filePath, 'card')))
  assert.ok(fs.existsSync(sizePathFor(filePath, 'large')))

  deleteImageSizes(filePath)
  assert.ok(!fs.existsSync(sizePathFor(filePath, 'card')))
  assert.ok(!fs.existsSync(sizePathFor(filePath, 'large')))

  // Calling it again (nothing left to delete) must not throw.
  assert.doesNotThrow(() => deleteImageSizes(filePath))

  fs.rmSync(dir, { recursive: true, force: true })
})

test('sizeUrlFor derives the card/large URL from an original URL by the naming convention', () => {
  assert.strictEqual(sizeUrlFor('/uploads/images/abc123.jpg', 'card'), '/uploads/images/abc123-card.webp')
  assert.strictEqual(sizeUrlFor('/uploads/images/abc123.jpg', 'large'), '/uploads/images/abc123-large.webp')
})
