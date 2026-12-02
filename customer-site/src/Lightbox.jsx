import { useEffect, useRef, useState } from 'react'
import { useHistoryClose, useBodyScrollLock } from './useOverlay.js'
import SizedImage from './SizedImage.jsx'

// Full-screen image/video viewer. items: [{ type: 'image' | 'video', url, alt }].
// Handles its own history entry (so the phone's back button closes it
// instead of leaving the site), body scroll lock, keyboard nav, swipe nav
// and focus management - everything section 2 of the image-viewer work
// asked for, in one self-contained place.
export default function Lightbox({ items, startIndex = 0, onClose }) {
  const [index, setIndex] = useState(startIndex)
  const dialogRef = useRef(null)
  const touchStartX = useRef(null)
  const touchStartY = useRef(null)

  const count = items.length
  const hasMultiple = count > 1
  const current = items[index]

  const goTo = (i) => setIndex(((i % count) + count) % count)
  const next = () => goTo(index + 1)
  const prev = () => goTo(index - 1)

  // Tapping the backdrop, the X or Esc all go through the browser's own
  // back button instead of closing directly - that's what keeps the
  // history entry pushed below in sync, so there's only ever one path
  // (popstate) that actually removes the viewer from the page.
  const requestClose = useHistoryClose(onClose)
  useBodyScrollLock()

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); requestClose() }
      else if (hasMultiple && e.key === 'ArrowRight') next()
      else if (hasMultiple && e.key === 'ArrowLeft') prev()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, hasMultiple])

  useEffect(() => {
    dialogRef.current?.focus()
  }, [])

  const handleTouchStart = (e) => {
    if (e.touches.length !== 1) { touchStartX.current = null; return } // ignore pinch
    touchStartX.current = e.touches[0].clientX
    touchStartY.current = e.touches[0].clientY
  }

  const handleTouchEnd = (e) => {
    if (touchStartX.current == null || !hasMultiple) return
    const touch = e.changedTouches[0]
    const dx = touch.clientX - touchStartX.current
    const dy = touch.clientY - touchStartY.current
    touchStartX.current = null
    // Mostly horizontal and far enough to count as a deliberate swipe, not
    // a tap or a vertical scroll attempt.
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) next()
      else prev()
    }
  }

  return (
    <div
      className="hbh-lightbox-backdrop"
      onClick={(e) => { if (e.target === e.currentTarget) requestClose() }}
    >
      <div
        className="hbh-lightbox-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={current.alt || 'Image viewer'}
        tabIndex={-1}
        ref={dialogRef}
      >
        <button type="button" className="hbh-lightbox-close" aria-label="Close" onClick={requestClose}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M5 5L19 19M19 5L5 19" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        </button>

        {hasMultiple && (
          <button type="button" className="hbh-lightbox-arrow hbh-lightbox-arrow-left" aria-label="Previous image" onClick={prev}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M15 5L7 12L15 19" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}

        <div
          className="hbh-lightbox-media"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          {current.type === 'video' ? (
            <video src={current.url} controls autoPlay playsInline className="hbh-lightbox-video" />
          ) : (
            <SizedImage variant="large" src={current.url} alt={current.alt || ''} className="hbh-lightbox-image" loading="eager" />
          )}
        </div>

        {hasMultiple && (
          <button type="button" className="hbh-lightbox-arrow hbh-lightbox-arrow-right" aria-label="Next image" onClick={next}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M9 5L17 12L9 19" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}

        {hasMultiple && (
          <div className="hbh-lightbox-counter">{index + 1} of {count}</div>
        )}

        {hasMultiple && (
          <div className="hbh-lightbox-thumbs" role="tablist" aria-label="Choose an image">
            {items.map((item, i) => (
              <button
                key={i}
                type="button"
                className={`hbh-lightbox-thumb${i === index ? ' hbh-lightbox-thumb-active' : ''}`}
                role="tab"
                aria-selected={i === index}
                aria-label={`View image ${i + 1} of ${count}`}
                onClick={() => goTo(i)}
              >
                {item.type === 'video' ? (
                  <span className="hbh-lightbox-thumb-video-icon" aria-hidden="true">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                  </span>
                ) : (
                  <SizedImage variant="card" src={item.url} alt="" className="hbh-lightbox-thumb-img" loading="lazy" />
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      <style>{`
        .hbh-lightbox-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(30, 20, 23, 0.88);
          z-index: 2000;
          display: flex;
          align-items: center;
          justify-content: center;
          touch-action: pinch-zoom;
        }
        .hbh-lightbox-dialog {
          position: relative;
          width: 100%;
          height: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          outline: none;
        }
        .hbh-lightbox-media {
          width: 100%;
          height: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 56px 64px 112px;
          box-sizing: border-box;
          touch-action: pinch-zoom;
        }
        .hbh-lightbox-image, .hbh-lightbox-video {
          max-width: 100%;
          max-height: 100%;
          object-fit: contain;
          border-radius: 6px;
        }
        .hbh-lightbox-close {
          position: absolute;
          top: 16px;
          right: 16px;
          width: 40px;
          height: 40px;
          border-radius: 50%;
          border: none;
          background: rgba(255, 255, 255, 0.14);
          color: #FFFFFF;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          z-index: 2010;
        }
        .hbh-lightbox-close:hover {
          background: rgba(255, 255, 255, 0.26);
        }
        .hbh-lightbox-arrow {
          position: absolute;
          top: 50%;
          transform: translateY(-50%);
          width: 44px;
          height: 44px;
          border-radius: 50%;
          border: none;
          background: rgba(255, 255, 255, 0.14);
          color: #FFFFFF;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          z-index: 2010;
        }
        .hbh-lightbox-arrow:hover {
          background: rgba(255, 255, 255, 0.26);
        }
        .hbh-lightbox-arrow-left { left: 12px; }
        .hbh-lightbox-arrow-right { right: 12px; }
        .hbh-lightbox-counter {
          position: absolute;
          bottom: 92px;
          left: 50%;
          transform: translateX(-50%);
          background: rgba(255, 255, 255, 0.14);
          color: #FFFFFF;
          font-family: 'Lato', sans-serif;
          font-size: 13px;
          font-weight: 600;
          letter-spacing: 0.3px;
          padding: 6px 14px;
          border-radius: 20px;
          z-index: 2010;
        }
        .hbh-lightbox-thumbs {
          position: absolute;
          bottom: 0;
          left: 0;
          right: 0;
          display: flex;
          gap: 8px;
          padding: 12px 16px calc(12px + env(safe-area-inset-bottom, 0px));
          overflow-x: auto;
          background: linear-gradient(to top, rgba(20, 12, 14, 0.55), rgba(20, 12, 14, 0));
          z-index: 2010;
          -webkit-overflow-scrolling: touch;
        }
        .hbh-lightbox-thumb {
          flex: 0 0 auto;
          width: 48px;
          height: 48px;
          border-radius: 6px;
          border: 2px solid rgba(255, 255, 255, 0.3);
          background: rgba(255, 255, 255, 0.08);
          padding: 0;
          overflow: hidden;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          color: #FFFFFF;
        }
        .hbh-lightbox-thumb-active {
          border-color: #C47A8A;
        }
        .hbh-lightbox-thumb-img {
          width: 100%;
          height: 100%;
          object-fit: cover;
        }
        @media (max-width: 768px) {
          .hbh-lightbox-media { padding: 32px 16px 100px; }
          .hbh-lightbox-arrow { width: 38px; height: 38px; }
          .hbh-lightbox-arrow-left { left: 6px; }
          .hbh-lightbox-arrow-right { right: 6px; }
          .hbh-lightbox-counter { bottom: 80px; }
          .hbh-lightbox-thumb { width: 40px; height: 40px; }
        }
      `}</style>
    </div>
  )
}

// Small "tap to expand" hint drawn on top of an image box - inline SVG,
// no icon library. Always a little visible on touch devices (which have
// no hover state to reveal it otherwise), fades in on hover on desktop.
export function ExpandHint() {
  return (
    <span className="hbh-expand-hint" aria-hidden="true">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
        <path
          d="M9 3H3V9M15 3H21V9M9 21H3V15M15 21H21V15"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <style>{`
        .hbh-expand-hint {
          position: absolute;
          bottom: 8px;
          right: 8px;
          width: 26px;
          height: 26px;
          border-radius: 50%;
          background: rgba(44, 26, 32, 0.45);
          color: #FFFFFF;
          display: flex;
          align-items: center;
          justify-content: center;
          opacity: 0;
          transition: opacity 0.2s ease;
          pointer-events: none;
          z-index: 2;
        }
        .hbh-image-box:hover .hbh-expand-hint {
          opacity: 1;
        }
        @media (hover: none) {
          .hbh-expand-hint { opacity: 0.85; }
        }
      `}</style>
    </span>
  )
}
