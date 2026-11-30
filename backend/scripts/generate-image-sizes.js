// Backfill: generates card/large WebP sizes (and strips metadata from
// the original) for every image already referenced in the database that
// doesn't have them yet - products/classes/categories via the media
// table, category cover photos, and the gallery. Safe to run more than
// once: a file that already has its sizes on disk is skipped, so a
// second run (or a retry after a failure) only ever touches what's still
// missing.
//
// No database changes are made or needed - card/large URLs are always
// derived from the original's URL by a fixed naming convention (see
// src/storage/imageSizes.js), so there's nothing here to update besides
// the files on disk.
//
// Usage (from backend/):
//   npm run images:sizes:dry   # report only - generates nothing
//   npm run images:sizes       # generates the missing sizes

const path = require('path')
const fs = require('fs')
require('dotenv').config({ path: path.join(__dirname, '..', '.env') })

const { pool } = require('../db')
const { resolveUploadPath } = require('../src/storage/local')
const { generateImageSizes, sizePathFor, shouldSkip } = require('../src/storage/imageSizes')

const DRY_RUN = process.argv.includes('--dry-run')

const summary = {
  processed: 0,
  skippedAlreadyDone: 0,
  skippedNotLocal: 0,
  skippedGif: 0,
  failed: [],
  originalBytesBefore: 0,
  sizesBytesAfter: 0,
}

const resetSummary = () => {
  summary.processed = 0
  summary.skippedAlreadyDone = 0
  summary.skippedNotLocal = 0
  summary.skippedGif = 0
  summary.failed = []
  summary.originalBytesBefore = 0
  summary.sizesBytesAfter = 0
}

// The three places an uploaded image's URL lives - see db.js. Each
// query returns plain url strings; callers don't care which table a
// given url came from.
const collectUrls = async () => {
  const urls = new Set()

  const media = await pool.query(`SELECT url FROM media WHERE resource_type IS DISTINCT FROM 'video'`)
  media.rows.forEach((r) => urls.add(r.url))

  const gallery = await pool.query(`SELECT url FROM gallery_images WHERE type = 'image'`)
  gallery.rows.forEach((r) => urls.add(r.url))

  const categories = await pool.query(`SELECT image_url FROM categories WHERE image_url IS NOT NULL`)
  categories.rows.forEach((r) => urls.add(r.image_url))

  return [...urls]
}

const fileSizeOrZero = (filePath) => {
  try { return fs.statSync(filePath).size } catch { return 0 }
}

const processOne = async (url, dryRun) => {
  const absolutePath = resolveUploadPath(url)
  if (!absolutePath || !fs.existsSync(absolutePath)) {
    summary.skippedNotLocal++
    console.log(`[skip] ${url} - not a local file`)
    return
  }
  if (shouldSkip(absolutePath)) {
    summary.skippedGif++
    console.log(`[skip] ${url} - gif, left as-is`)
    return
  }
  const cardPath = sizePathFor(absolutePath, 'card')
  if (fs.existsSync(cardPath)) {
    summary.skippedAlreadyDone++
    console.log(`[skip] ${url} - already has sizes`)
    return
  }

  if (dryRun) {
    summary.processed++
    console.log(`[would process] ${url}`)
    return
  }

  try {
    const beforeBytes = fileSizeOrZero(absolutePath)
    const result = await generateImageSizes(absolutePath)
    if (!result) {
      summary.skippedGif++
      console.log(`[skip] ${url} - gif, left as-is`)
      return
    }
    summary.originalBytesBefore += beforeBytes
    summary.sizesBytesAfter += fileSizeOrZero(result.cardPath) + fileSizeOrZero(result.largePath)
    summary.processed++
    console.log(`[ok] ${url}`)
  } catch (err) {
    summary.failed.push({ url, error: err.message })
    console.error(`[fail] ${url}: ${err.message}`)
  }
}

const toMb = (bytes) => (bytes / (1024 * 1024)).toFixed(2)

const run = async ({ dryRun = DRY_RUN } = {}) => {
  resetSummary()
  console.log(dryRun ? 'Dry run - nothing will be generated.\n' : 'Generating missing image sizes...\n')

  const urls = await collectUrls()
  console.log(`Found ${urls.length} unique image reference(s) in the database.\n`)

  // One at a time, deliberately - see sharp.concurrency(1) in
  // imageSizes.js for why, on this server in particular.
  for (const url of urls) {
    await processOne(url, dryRun)
  }

  console.log('\n── Summary ──────────────────────────────────────')
  console.log(`Processed: ${summary.processed}${dryRun ? ' (dry run - nothing written)' : ''}`)
  console.log(`Already had sizes (skipped): ${summary.skippedAlreadyDone}`)
  console.log(`Not a local file (skipped): ${summary.skippedNotLocal}`)
  console.log(`GIFs (skipped, left as-is): ${summary.skippedGif}`)
  console.log(`Failed: ${summary.failed.length}`)
  summary.failed.forEach((f) => console.log(`  - ${f.url}: ${f.error}`))
  if (!dryRun && summary.processed > 0) {
    console.log(`Download size before (original only): ${toMb(summary.originalBytesBefore)} MB`)
    console.log(`Download size after (card + large): ${toMb(summary.sizesBytesAfter)} MB`)
  }
  console.log('──────────────────────────────────────────────────\n')

  return summary
}

if (require.main === module) {
  run()
    .then(async () => {
      await pool.end()
      process.exit(summary.failed.length > 0 ? 1 : 0)
    })
    .catch(async (err) => {
      console.error(err)
      try { await pool.end() } catch {}
      process.exit(1)
    })
}

module.exports = { run, collectUrls, summary }
