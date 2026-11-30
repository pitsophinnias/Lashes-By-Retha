import { useEffect, useState } from 'react'
import { cardUrl, largeUrl, CARD_IMAGE_SIZES } from './imageSizes.js'

// An <img> that prefers a generated size over the full-resolution
// original, and falls back to the original automatically if the
// generated size 404s (an upload from before sizes were generated, until
// the backfill script catches it up - see generate-image-sizes.js).
//
// variant 'card': srcset of the card (600w) and large (1600w) sizes, so
// high-density phone screens still look sharp - this is the one used
// for every grid thumbnail (product cards, gallery tiles).
// variant 'large': just the large size - the lightbox and the details
// sheet only ever show one photo at a time, no responsive set needed.
export default function SizedImage({ src, variant = 'card', alt, className, style, loading = 'lazy', ...rest }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [src])

  if (!src || failed) {
    return <img src={src} alt={alt} className={className} style={style} loading={loading} {...rest} />
  }

  if (variant === 'large') {
    return (
      <img
        src={largeUrl(src)}
        alt={alt}
        className={className}
        style={style}
        loading={loading}
        onError={() => setFailed(true)}
        {...rest}
      />
    )
  }

  return (
    <img
      src={cardUrl(src)}
      srcSet={`${cardUrl(src)} 600w, ${largeUrl(src)} 1600w`}
      sizes={CARD_IMAGE_SIZES}
      alt={alt}
      className={className}
      style={style}
      loading={loading}
      onError={() => setFailed(true)}
      {...rest}
    />
  )
}
