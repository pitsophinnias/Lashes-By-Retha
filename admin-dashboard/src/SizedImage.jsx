import { useEffect, useState } from 'react'
import { cardUrl, largeUrl } from './imageSizes.js'

// An <img> that prefers a generated size over the full-resolution
// original, and falls back to the original automatically if the
// generated size 404s (an upload from before sizes were generated, until
// the backfill script catches it up - see generate-image-sizes.js).
// variant 'card': product/gallery lists and management thumbnails.
// variant 'large': the image position editor's bigger preview.
export default function SizedImage({ src, variant = 'card', alt, className, style, ...rest }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [src])

  const resolved = failed || !src ? src : (variant === 'large' ? largeUrl(src) : cardUrl(src))

  return (
    <img
      src={resolved}
      alt={alt}
      className={className}
      style={style}
      onError={!failed && src ? () => setFailed(true) : undefined}
      {...rest}
    />
  )
}
