import { useEffect, useRef, useState } from 'react'

// A gallery preview video that never downloads anything until it's
// actually about to be seen: preload="none", no src set at all until an
// IntersectionObserver says it's in the viewport, and paused (with its
// src removed, dropping any buffered data) the moment it scrolls back
// out. Respects prefers-reduced-motion - with that set, it never
// autoplays, just shows a play button the customer can tap.
export default function LazyVideo({ src, className, style }) {
  const videoRef = useRef(null)
  const [inView, setInView] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(false)
  const [userPlaying, setUserPlaying] = useState(false)

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    setReducedMotion(mq.matches)
    const handler = (e) => setReducedMotion(e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])

  useEffect(() => {
    const el = videoRef.current
    if (!el || typeof IntersectionObserver === 'undefined') { setInView(true); return }
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { threshold: 0.25 }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const shouldPlay = inView && (!reducedMotion || userPlaying)

  useEffect(() => {
    const el = videoRef.current
    if (!el) return
    if (shouldPlay) {
      if (el.getAttribute('src') !== src) {
        el.src = src
        el.load()
      }
      const playPromise = el.play()
      if (playPromise) playPromise.catch(() => {})
    } else {
      el.pause()
      if (el.getAttribute('src')) {
        el.removeAttribute('src')
        el.load()
      }
    }
  }, [shouldPlay, src])

  const showPlayButton = reducedMotion && !userPlaying

  return (
    <div style={{ position: 'relative', ...style }} className={className}>
      <video
        ref={videoRef}
        muted
        loop
        playsInline
        preload="none"
        controls={userPlaying}
        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', borderRadius: '8px', background: '#F7EEF0' }}
      />
      {showPlayButton && (
        <button
          type="button"
          aria-label="Play video"
          onClick={(e) => { e.stopPropagation(); setUserPlaying(true) }}
          style={{
            position: 'absolute', inset: 0, margin: 'auto', width: 44, height: 44,
            borderRadius: '50%', border: 'none', background: 'rgba(44, 26, 32, 0.55)',
            color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M8 5v14l11-7z" />
          </svg>
        </button>
      )}
    </div>
  )
}
