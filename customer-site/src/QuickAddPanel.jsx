// Fashion-retailer-style "Quick Add" panel: slides up over a product
// card's photo so a customer who already knows what they want (e.g.
// "12mm D curl") can choose options and add to cart without leaving the
// shop grid. Pure presentation only - groups/chips are built from the
// exact same option/stock data the product details sheet's pickers use
// (see App.jsx), so availability, cascading and pricing rules are never
// duplicated here.
//
// groups: [{ id, heading, chips: [{ key, label, selected, disabled }] }]
export default function QuickAddPanel({ groups, onSelectChip, onClose }) {
  return (
    <div
      className="quick-add-panel"
      // Stops every tap inside the panel (including empty space, not
      // just a chip) from bubbling up to the photo's lightbox-open
      // handler or the card's sheet-open handler.
      onClick={(e) => e.stopPropagation()}
    >
      <button type="button" className="quick-add-close" aria-label="Close quick add" onClick={onClose}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M5 5L19 19M19 5L5 19" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      </button>

      <div className="quick-add-scroll">
        {groups.map((group) => (
          <div key={group.id} className="quick-add-group">
            <div className="quick-add-heading">{group.heading}</div>
            <div className="quick-add-chip-grid">
              {group.chips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  className="quick-add-chip"
                  disabled={chip.disabled}
                  aria-pressed={chip.selected}
                  aria-label={`${group.heading}: ${chip.label}${chip.disabled ? ' (sold out)' : ''}`}
                  onClick={() => onSelectChip(group.id, chip.key)}
                  style={{
                    border: `1px solid ${chip.selected ? '#C47A8A' : 'rgba(255, 255, 255, 0.6)'}`,
                    background: chip.selected ? '#C47A8A' : 'rgba(255, 255, 255, 0.85)',
                    color: chip.disabled ? '#9A8A92' : chip.selected ? '#FFFFFF' : '#2C2C2C',
                    textDecoration: chip.disabled ? 'line-through' : 'none',
                    opacity: chip.disabled ? 0.55 : 1,
                    cursor: chip.disabled ? 'not-allowed' : 'pointer',
                  }}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <style>{`
        .quick-add-panel {
          position: absolute;
          inset: 0;
          z-index: 5;
          /* Frosted glass over the photo: a soft rose-dark tint plus a
             background blur, so the photo still shows through. The tint
             alone (no blur support - older Android/desktop browsers) is
             dark enough on its own to keep white text/chips readable. */
          background: rgba(40, 20, 28, 0.35);
          -webkit-backdrop-filter: blur(12px);
          backdrop-filter: blur(12px);
          display: flex;
          flex-direction: column;
          animation: quick-add-slide-up 0.2s ease-out;
        }
        @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
          .quick-add-panel {
            background: rgba(30, 16, 22, 0.78);
          }
        }
        @keyframes quick-add-slide-up {
          from { transform: translateY(100%); }
          to { transform: translateY(0); }
        }
        .quick-add-close {
          position: absolute;
          top: 6px;
          right: 6px;
          width: 22px;
          height: 22px;
          border-radius: 50%;
          border: none;
          background: #FFFFFF;
          color: #2C1A20;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          z-index: 1;
          box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
        }
        .quick-add-close:hover {
          background: #F7EEF0;
        }
        .quick-add-scroll {
          flex: 1;
          overflow-y: auto;
          padding: 10px 8px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .quick-add-group:first-child {
          padding-right: 24px;
        }
        .quick-add-heading {
          font-size: 10px;
          font-weight: 700;
          color: #FFFFFF;
          text-shadow: 0 1px 3px rgba(0, 0, 0, 0.45);
          text-transform: uppercase;
          letter-spacing: 0.4px;
          margin-bottom: 4px;
        }
        .quick-add-chip-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 4px;
        }
        .quick-add-chip {
          min-height: 32px;
          font-family: inherit;
          font-size: 11px;
          font-weight: 600;
          line-height: 1.1;
          border-radius: 8px;
          padding: 3px 4px;
          display: flex;
          align-items: center;
          justify-content: center;
          text-align: center;
          white-space: normal;
          overflow-wrap: break-word;
          transition: background 0.15s ease, border-color 0.15s ease;
        }
      `}</style>
    </div>
  )
}
