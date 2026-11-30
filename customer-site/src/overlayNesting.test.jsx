import { useState } from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import ProductSheet from './ProductSheet.jsx'
import Lightbox from './Lightbox.jsx'

// Reproduces how App.jsx nests these two: the product details sheet is
// open, the customer taps the photo inside it, and the lightbox mounts on
// top. Each overlay pushes its own history entry independently, so the
// back button should close whichever one is on top first.
function SheetWithLightboxInside() {
  const [sheetOpen, setSheetOpen] = useState(true)
  const [lightboxOpen, setLightboxOpen] = useState(false)

  if (!sheetOpen) return <p>Shop grid</p>

  return (
    <ProductSheet title="Volume Lash Box" onClose={() => setSheetOpen(false)}>
      <button type="button" onClick={() => setLightboxOpen(true)}>View photo</button>
      {lightboxOpen && (
        <Lightbox
          items={[{ type: 'image', url: 'https://example.com/1.jpg', alt: 'Volume Lash Box' }]}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </ProductSheet>
  )
}

test('the back button closes the lightbox first, then the sheet underneath it', async () => {
  render(<SheetWithLightboxInside />)

  expect(screen.getByRole('dialog', { name: 'Volume Lash Box' })).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'View photo' }))
  expect(screen.getByAltText('Volume Lash Box')).toBeInTheDocument()

  // First back press: closes the lightbox, the sheet (and its photo
  // trigger) is still there underneath.
  window.dispatchEvent(new PopStateEvent('popstate'))
  await waitFor(() => expect(screen.queryByAltText('Volume Lash Box')).not.toBeInTheDocument())
  expect(screen.getByRole('dialog', { name: 'Volume Lash Box' })).toBeInTheDocument()

  // Second back press: now closes the sheet itself.
  window.dispatchEvent(new PopStateEvent('popstate'))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
})

test('closing the sheet directly (not via the lightbox) also works when no lightbox was ever opened', async () => {
  render(<SheetWithLightboxInside />)
  fireEvent.click(screen.getByLabelText('Close'))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(screen.getByText('Shop grid')).toBeInTheDocument()
})
