// Derives a generated size's URL from an original upload URL - see
// backend/src/storage/imageSizes.js for the matching naming convention
// ("<name>.jpg" -> "<name>-card.webp" / "<name>-large.webp", right next
// to the original). No API ever needs to tell the frontend these exist;
// they're always at a predictable path, and SizedImage.jsx falls back to
// the original automatically if a derived size turns out to be missing
// (an upload from before this shipped, until the backfill script catches
// it up).
export const sizeUrl = (url, suffix) => {
  if (!url) return url
  const dotIndex = url.lastIndexOf('.')
  if (dotIndex === -1) return url
  return `${url.slice(0, dotIndex)}-${suffix}.webp`
}

export const cardUrl = (url) => sizeUrl(url, 'card')
export const largeUrl = (url) => sizeUrl(url, 'large')

// Matches the shop grid's own breakpoints (2 cols below 768px, 3 from
// 768px, 4 from 1100px) closely enough for the browser to pick a
// sensibly-sized candidate at any viewport/density.
export const CARD_IMAGE_SIZES = '(max-width: 767px) 45vw, (max-width: 1099px) 30vw, 280px'
