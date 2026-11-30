// Generates smaller WebP versions of an uploaded image - a "card" size
// for grid thumbnails and a "large" size for the lightbox/details sheet -
// so the customer site never ships a full-resolution phone photo just to
// show a 150px thumbnail. Also strips all metadata (EXIF, GPS, camera
// info) and fixes rotation on both the generated sizes AND the original
// (re-saved in place, kept only so sizes can be regenerated later - never
// served to customers once sizes exist).
//
// Storage: no new database columns. A size's URL is always derived from
// the original's URL by a fixed naming convention - "<name>.jpg" ->
// "<name>-card.webp" / "<name>-large.webp", living right next to the
// original. This was the cleaner of the two options the product spec
// offered: the media/gallery_images/categories tables already disagree on
// shape (one row per item vs. two plain columns), so three separate
// migrations just to add card_url/large_url everywhere would be more
// moving parts for no real benefit over a one-line string transform that
// works identically everywhere images are referenced. The frontends fall
// back to the plain original URL (always guaranteed to exist) if a
// derived size 404s, which covers rows created before this shipped, until
// the backfill script (generate-image-sizes.js) catches them up.
const path = require('path')
const fs = require('fs')
const sharp = require('sharp')

// One image at a time, one thread each - this runs on a 2-core/2GB VPS
// alongside the API itself, and libvips' default concurrency (one thread
// per core) would otherwise contend with Node for CPU under load.
sharp.concurrency(1)
sharp.cache(false)

const CARD_MAX_WIDTH = 600
const CARD_QUALITY = 78
const LARGE_MAX_DIMENSION = 1600
const LARGE_QUALITY = 82

// Animated GIFs are left alone entirely (served as the original, no
// generated sizes) - re-encoding one through sharp without explicit
// {animated: true} handling on both read and write would silently
// collapse it to its first frame, and GIFs are rare enough here (not
// used for product/gallery photography) that the extra memory cost of
// animated-aware processing on a 2GB box isn't worth it.
const SKIP_EXTENSIONS = new Set(['.gif'])

const SUFFIXES = { card: 'card', large: 'large' }

const sizePathFor = (filePath, suffix) => {
  const ext = path.extname(filePath)
  return `${filePath.slice(0, -ext.length)}-${suffix}.webp`
}

// Same derivation, but for the public URL stored in the database - used
// by the backend API responses and mirrored in both frontends.
const sizeUrlFor = (url, suffix) => {
  const dotIndex = url.lastIndexOf('.')
  if (dotIndex === -1) return url
  return `${url.slice(0, dotIndex)}-${suffix}.webp`
}

const shouldSkip = (filePath) => SKIP_EXTENSIONS.has(path.extname(filePath).toLowerCase())

// Resize "max width" (card) or "max on the longest side" (large) without
// ever upscaling - withoutEnlargement already covers both axes for
// whichever one of width/height is actually passed.
const resizeOptionsFor = (suffix, metadata) => {
  if (suffix === SUFFIXES.card) {
    return { width: Math.min(CARD_MAX_WIDTH, metadata.width), withoutEnlargement: true }
  }
  const longest = Math.max(metadata.width, metadata.height)
  const target = Math.min(LARGE_MAX_DIMENSION, longest)
  return metadata.width >= metadata.height
    ? { width: target, withoutEnlargement: true }
    : { height: target, withoutEnlargement: true }
}

// Generates both sizes for one image file and re-saves the original in
// place with its metadata stripped and rotation fixed. Throws on a
// corrupt file or anything sharp can't decode - callers should treat
// that as "reject this upload", not save a half-processed image.
// Returns null (does nothing) for a skipped extension (gif).
async function generateImageSizes(filePath) {
  if (shouldSkip(filePath)) return null

  const metadata = await sharp(filePath).rotate().metadata()
  if (!metadata.width || !metadata.height) {
    throw new Error('Could not read this image\'s dimensions - it may be corrupt or an unsupported format.')
  }

  const cardPath = sizePathFor(filePath, SUFFIXES.card)
  const largePath = sizePathFor(filePath, SUFFIXES.large)

  await sharp(filePath).rotate()
    .resize(resizeOptionsFor(SUFFIXES.card, metadata))
    .webp({ quality: CARD_QUALITY })
    .toFile(cardPath)

  await sharp(filePath).rotate()
    .resize(resizeOptionsFor(SUFFIXES.large, metadata))
    .webp({ quality: LARGE_QUALITY })
    .toFile(largePath)

  // Re-save the original last, from a fully-buffered copy - never read
  // and write the same path at once. No .withMetadata() call means sharp
  // strips EXIF/GPS/camera info by default; .rotate() bakes in the
  // correct orientation and drops the EXIF orientation tag.
  const original = sharp(filePath).rotate()
  const reencoded = metadata.format === 'jpeg'
    ? await original.jpeg({ quality: 90 }).toBuffer()
    : await original.toBuffer()
  await fs.promises.writeFile(filePath, reencoded)

  return { cardPath, largePath }
}

// Deletes a size pair for an original file path, if present - used
// whenever the original itself is deleted/replaced. Best-effort, like
// the rest of local.js's delete helpers.
function deleteImageSizes(filePath) {
  for (const suffix of Object.values(SUFFIXES)) {
    try { fs.unlinkSync(sizePathFor(filePath, suffix)) } catch {}
  }
}

module.exports = {
  CARD_MAX_WIDTH,
  CARD_QUALITY,
  LARGE_MAX_DIMENSION,
  LARGE_QUALITY,
  sizeUrlFor,
  sizePathFor,
  shouldSkip,
  generateImageSizes,
  deleteImageSizes,
}
