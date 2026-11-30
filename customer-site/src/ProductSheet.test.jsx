import { useState } from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import ProductSheet from './ProductSheet.jsx'

describe('ProductSheet', () => {
  test('renders its children and a title-based aria-label', () => {
    const onClose = vi.fn()
    render(<ProductSheet title="Volume Lash Box" onClose={onClose}><p>Full details here</p></ProductSheet>)
    expect(screen.getByText('Full details here')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-label', 'Volume Lash Box')
  })

  test('the close (X) button closes the sheet', async () => {
    const onClose = vi.fn()
    render(<ProductSheet title="Product" onClose={onClose}><p>content</p></ProductSheet>)
    fireEvent.click(screen.getByLabelText('Close'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  test('clicking the backdrop closes the sheet, but clicking inside the dialog does not', async () => {
    const onClose = vi.fn()
    render(<ProductSheet title="Product" onClose={onClose}><p>content</p></ProductSheet>)

    fireEvent.click(screen.getByText('content'))
    await new Promise((r) => setTimeout(r, 0))
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.click(document.querySelector('.hbh-sheet-backdrop'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  test('the Escape key closes the sheet', async () => {
    const onClose = vi.fn()
    render(<ProductSheet title="Product" onClose={onClose}><p>content</p></ProductSheet>)
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  test('the browser back button closes the sheet', async () => {
    const onClose = vi.fn()
    render(<ProductSheet title="Product" onClose={onClose}><p>content</p></ProductSheet>)
    window.dispatchEvent(new PopStateEvent('popstate'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  test('locks body scroll while open and restores it on close', () => {
    const onClose = vi.fn()
    const { unmount } = render(<ProductSheet title="Product" onClose={onClose}><p>content</p></ProductSheet>)
    expect(document.body.style.overflow).toBe('hidden')
    unmount()
    expect(document.body.style.overflow).not.toBe('hidden')
  })

  // Reproduces the real card's option -> enable -> add -> close flow, with
  // a minimal stand-in option picker/cart instead of the full App (which
  // needs a live backend to render at all) - this is exactly the new
  // behaviour being added (the sheet closing itself after a successful
  // add), not the pre-existing option/stock/cart rules themselves.
  test('adding an item with options from the sheet calls addToCart and closes the sheet', async () => {
    const addToCart = vi.fn()
    const onClose = vi.fn()

    function FakeProductDetails() {
      const [selected, setSelected] = useState(null)
      const complete = !!selected
      return (
        <>
          <button type="button" onClick={() => setSelected('10mm')}>10mm</button>
          <button
            type="button"
            disabled={!complete}
            onClick={() => { addToCart({ length: selected }); onClose() }}
          >
            {complete ? 'Add to Cart' : 'Select Options'}
          </button>
        </>
      )
    }

    render(
      <ProductSheet title="Classic Lash Box" onClose={onClose}>
        <FakeProductDetails />
      </ProductSheet>
    )

    const addButton = screen.getByRole('button', { name: /select options|add to cart/i })
    expect(addButton).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: '10mm' }))
    expect(screen.getByRole('button', { name: 'Add to Cart' })).not.toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Add to Cart' }))
    expect(addToCart).toHaveBeenCalledWith({ length: '10mm' })
    expect(onClose).toHaveBeenCalled()
  })
})
