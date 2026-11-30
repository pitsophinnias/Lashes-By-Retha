import { useEffect, useRef } from 'react'

// popstate is a single global window event, not scoped to whichever
// pushState it's undoing - every mounted overlay's listener fires on
// every popstate. To make Back close only the topmost overlay (lightbox
// opened from inside the product sheet: Back should close the lightbox
// first, not both at once), every overlay registers itself here on mount
// and only the one on top of the stack actually closes.
const overlayStack = []

// Shared by every full-screen overlay (the lightbox, the product details
// sheet): pushes one history entry on mount so the phone's back button
// closes this overlay instead of leaving the page. Every close path (X,
// backdrop, Esc) should call the returned requestClose - which just goes
// through history.back() - rather than calling onClose directly, so
// there's exactly one path (popstate) that ever actually removes the
// overlay.
export function useHistoryClose(onClose) {
  const idRef = useRef(null)
  if (idRef.current === null) idRef.current = {}

  useEffect(() => {
    const id = idRef.current
    overlayStack.push(id)
    window.history.pushState({ hbhOverlay: true }, '')

    const onPopState = () => {
      if (overlayStack[overlayStack.length - 1] === id) onClose()
    }
    window.addEventListener('popstate', onPopState)
    return () => {
      window.removeEventListener('popstate', onPopState)
      const index = overlayStack.indexOf(id)
      if (index !== -1) overlayStack.splice(index, 1)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return () => window.history.back()
}

// Locks page scroll while mounted, restoring whatever the body's overflow
// was before (not just ''), so a sheet-then-lightbox-on-top-of-it nests
// correctly: closing the inner one restores "hidden" (the outer overlay's
// own lock), not the page's original scroll.
export function useBodyScrollLock() {
  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previous }
  }, [])
}
