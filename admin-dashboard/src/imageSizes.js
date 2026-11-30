// Derives a generated size's URL from an original upload URL - see
// backend/src/storage/imageSizes.js for the matching naming convention
// ("<name>.jpg" -> "<name>-card.webp" / "<name>-large.webp", right next
// to the original). No API ever needs to tell the frontend these exist;
// SizedImage.jsx falls back to the original automatically if a derived
// size turns out to be missing (an upload from before this shipped,
// until the backfill script catches it up).
export const sizeUrl = (url, suffix) => {
  if (!url) return url
  const dotIndex = url.lastIndexOf('.')
  if (dotIndex === -1) return url
  return `${url.slice(0, dotIndex)}-${suffix}.webp`
}

export const cardUrl = (url) => sizeUrl(url, 'card')
export const largeUrl = (url) => sizeUrl(url, 'large')
