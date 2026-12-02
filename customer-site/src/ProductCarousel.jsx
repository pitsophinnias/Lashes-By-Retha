import { useRef, useState } from 'react'
import SizedImage from './SizedImage.jsx'

// The product card's photo, swipeable when a product has more than one
// image - scroll-snap does the actual swiping (native horizontal scroll,
// so a vertical finger drag still scrolls the page normally instead of
// being captured), dots and hover arrows are just alternate ways to move
// between the same slides. Tapping a slide opens the full-screen viewer
// at that exact photo; a tap is only ever a tap, never also a stray drag,
// because nothing here calls preventDefault on touch events.
export default function ProductCarousel({ images, alt, objectPosition, onImageClick }) {
  const [active, setActive] = useState(0)
  const trackRef = useRef(null)
  const count = images.length

  const scrollToIndex = (i) => {
    const track = trackRef.current
    if (!track) return
    const clamped = ((i % count) + count) % count
    track.scrollTo({ left: clamped * track.clientWidth, behavior: 'smooth' })
    setActive(clamped)
  }

  // Fires on every scroll frame (native momentum scroll included), so
  // the active dot/arrow state stays in sync whether the move came from
  // a swipe, a dot click, or an arrow click.
  const handleScroll = () => {
    const track = trackRef.current
    if (!track || track.clientWidth === 0) return
    const i = Math.round(track.scrollLeft / track.clientWidth)
    if (i !== active) setActive(Math.max(0, Math.min(count - 1, i)))
  }

  return (
    <>
      <div className="hbh-carousel-track" ref={trackRef} onScroll={handleScroll}>
        {images.map((img, i) => (
          <div
            className="hbh-carousel-slide"
            key={img.id ?? i}
            onClick={(e) => onImageClick(i, e)}
          >
            <SizedImage
              variant="card"
              className="product-img product-img-cover"
              src={img.url}
              alt={alt}
              loading={i === 0 ? 'eager' : 'lazy'}
              style={{ objectPosition }}
            />
          </div>
        ))}
      </div>

      <button
        type="button"
        className="hbh-carousel-arrow hbh-carousel-arrow-left"
        aria-label="Previous photo"
        onClick={(e) => { e.stopPropagation(); scrollToIndex(active - 1) }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M15 5L7 12L15 19" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <button
        type="button"
        className="hbh-carousel-arrow hbh-carousel-arrow-right"
        aria-label="Next photo"
        onClick={(e) => { e.stopPropagation(); scrollToIndex(active + 1) }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M9 5L17 12L9 19" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      <div className="hbh-carousel-dots" onClick={(e) => e.stopPropagation()}>
        {images.map((_, i) => (
          <button
            key={i}
            type="button"
            className={`hbh-carousel-dot${i === active ? ' hbh-carousel-dot-active' : ''}`}
            aria-label={`Go to photo ${i + 1} of ${count}`}
            aria-current={i === active}
            onClick={() => scrollToIndex(i)}
          />
        ))}
      </div>
    </>
  )
}
