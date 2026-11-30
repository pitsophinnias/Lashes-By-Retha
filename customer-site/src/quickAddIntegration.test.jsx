import { useState } from 'react'
import { render, screen, fireEvent, within } from '@testing-library/react'
import QuickAddPanel from './QuickAddPanel.jsx'

// A minimal stand-in for one of App.jsx's product cards, wired the same
// way: a shared quickAddProductId decides which single card's panel (if
// any) is open, selecting a chip updates local selection state and the
// displayed price exactly like the real pricing/activeOption logic does,
// and Add to Cart only enables once a choice is made. The real
// option/stock/cascading rules live in App.jsx and productCard.js (and
// are already covered there) - what's under test here is the shared
// "only one open" state and the panel-to-card wiring contract itself.
function Card({ id, basePrice, optionPrice, quickAddProductId, setQuickAddProductId, addToCart }) {
  const open = quickAddProductId === id
  const [selected, setSelected] = useState(null)
  const price = selected ? optionPrice : basePrice

  const groups = [{
    id: 'size',
    heading: 'Size',
    chips: [{ key: 'big', label: 'Big', selected: selected === 'big', disabled: false }],
  }]

  const buttonLabel = !open ? 'Quick Add' : 'Add to Cart'
  const buttonDisabled = open && !selected

  const handleButtonClick = () => {
    if (!open) { setQuickAddProductId(id); return }
    if (!selected) return
    addToCart({ id, option: selected })
    setQuickAddProductId(null)
  }

  return (
    <div data-testid={`card-${id}`} style={{ position: 'relative' }}>
      <p>R {price}</p>
      {open && (
        <QuickAddPanel
          groups={groups}
          onSelectChip={(_, key) => setSelected((prev) => (prev === key ? null : key))}
          onClose={() => setQuickAddProductId(null)}
        />
      )}
      <button onClick={handleButtonClick} disabled={buttonDisabled}>{buttonLabel}</button>
    </div>
  )
}

function Harness({ addToCart }) {
  const [quickAddProductId, setQuickAddProductId] = useState(null)
  return (
    <>
      <Card id="a" basePrice={100} optionPrice={150} quickAddProductId={quickAddProductId} setQuickAddProductId={setQuickAddProductId} addToCart={addToCart} />
      <Card id="b" basePrice={200} optionPrice={250} quickAddProductId={quickAddProductId} setQuickAddProductId={setQuickAddProductId} addToCart={addToCart} />
    </>
  )
}

test('opening a card\'s Quick Add panel closes any other card\'s panel - only one open at a time', () => {
  render(<Harness addToCart={vi.fn()} />)
  const cardA = screen.getByTestId('card-a')
  const cardB = screen.getByTestId('card-b')

  fireEvent.click(within(cardA).getByRole('button', { name: 'Quick Add' }))
  expect(within(cardA).getByText('Size')).toBeInTheDocument()

  fireEvent.click(within(cardB).getByRole('button', { name: 'Quick Add' }))
  expect(within(cardB).getByText('Size')).toBeInTheDocument()
  expect(within(cardA).queryByText('Size')).not.toBeInTheDocument()
})

test('the X in the panel closes it, leaving the card back at "Quick Add"', () => {
  render(<Harness addToCart={vi.fn()} />)
  const cardA = screen.getByTestId('card-a')
  fireEvent.click(within(cardA).getByRole('button', { name: 'Quick Add' }))
  fireEvent.click(within(cardA).getByLabelText('Close quick add'))
  expect(within(cardA).queryByText('Size')).not.toBeInTheDocument()
  expect(within(cardA).getByRole('button', { name: 'Quick Add' })).toBeInTheDocument()
})

test('Add to Cart stays disabled until a chip is chosen, and the price updates to the chosen option\'s own price', () => {
  render(<Harness addToCart={vi.fn()} />)
  const cardA = screen.getByTestId('card-a')
  fireEvent.click(within(cardA).getByRole('button', { name: 'Quick Add' }))

  const addButton = within(cardA).getByRole('button', { name: 'Add to Cart' })
  expect(addButton).toBeDisabled()
  expect(within(cardA).getByText('R 100')).toBeInTheDocument()

  fireEvent.click(within(cardA).getByRole('button', { name: /Size: Big/ }))
  expect(within(cardA).getByText('R 150')).toBeInTheDocument()
  expect(within(cardA).getByRole('button', { name: 'Add to Cart' })).not.toBeDisabled()
})

test('adding from the panel calls addToCart with the chosen option and closes the panel', () => {
  const addToCart = vi.fn()
  render(<Harness addToCart={addToCart} />)
  const cardA = screen.getByTestId('card-a')

  fireEvent.click(within(cardA).getByRole('button', { name: 'Quick Add' }))
  fireEvent.click(within(cardA).getByRole('button', { name: /Size: Big/ }))
  fireEvent.click(within(cardA).getByRole('button', { name: 'Add to Cart' }))

  expect(addToCart).toHaveBeenCalledWith({ id: 'a', option: 'big' })
  expect(within(cardA).queryByText('Size')).not.toBeInTheDocument()
  expect(within(cardA).getByRole('button', { name: 'Quick Add' })).toBeInTheDocument()
})
