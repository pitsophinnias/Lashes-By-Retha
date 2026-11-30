import { useEffect, useRef } from 'react'
import { useHistoryClose, useBodyScrollLock } from './useOverlay.js'

// Full product details: a bottom sheet that slides up on phones, a
// centred modal on desktop. Same close mechanics as the lightbox (X,
// backdrop, Esc, the phone's back button via a pushed history entry) -
// opening the lightbox from inside here (tapping the photo) just mounts
// it on top, so Back closes the lightbox first and this sheet second.
export default function ProductSheet({ title, onClose, children }) {
  const dialogRef = useRef(null)
  const requestClose = useHistoryClose(onClose)
  useBodyScrollLock()

  useEffect(() => {
    const onKeyDown = (e) => { if (e.key === 'Escape') { e.preventDefault(); requestClose() } }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    dialogRef.current?.focus()
  }, [])

  return (
    <div
      className="hbh-sheet-backdrop"
      onClick={(e) => { if (e.target === e.currentTarget) requestClose() }}
    >
      <div
        className="hbh-sheet-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title || 'Product details'}
        tabIndex={-1}
        ref={dialogRef}
      >
        <button type="button" className="hbh-sheet-close" aria-label="Close" onClick={requestClose}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M5 5L19 19M19 5L5 19" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        </button>
        <div className="hbh-sheet-content">
          {children}
        </div>
      </div>

      <style>{`
        .hbh-sheet-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(44, 26, 32, 0.45);
          z-index: 1800;
          display: flex;
          align-items: flex-end;
          justify-content: center;
        }
        .hbh-sheet-dialog {
          position: relative;
          background: #FFFAF8;
          width: 100%;
          max-height: 88vh;
          border-radius: 20px 20px 0 0;
          overflow-y: auto;
          outline: none;
          animation: hbh-sheet-slide-up 0.25s ease-out;
          box-shadow: 0 -8px 30px rgba(44, 26, 32, 0.25);
        }
        @keyframes hbh-sheet-slide-up {
          from { transform: translateY(100%); }
          to { transform: translateY(0); }
        }
        .hbh-sheet-close {
          position: absolute;
          top: 14px;
          right: 14px;
          width: 34px;
          height: 34px;
          border-radius: 50%;
          border: none;
          background: rgba(44, 26, 32, 0.08);
          color: #2C2C2C;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          z-index: 10;
        }
        .hbh-sheet-close:hover {
          background: rgba(44, 26, 32, 0.16);
        }
        .hbh-sheet-content {
          padding: 20px;
        }

        @media (min-width: 768px) {
          .hbh-sheet-backdrop {
            align-items: center;
            padding: 24px;
          }
          .hbh-sheet-dialog {
            width: 100%;
            max-width: 560px;
            max-height: 85vh;
            border-radius: 20px;
            animation: hbh-sheet-fade-in 0.2s ease-out;
          }
          @keyframes hbh-sheet-fade-in {
            from { opacity: 0; transform: translateY(12px); }
            to { opacity: 1; transform: translateY(0); }
          }
          .hbh-sheet-content {
            padding: 28px;
          }
        }
      `}</style>
    </div>
  )
}
