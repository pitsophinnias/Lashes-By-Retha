import { render, screen, fireEvent } from '@testing-library/react'
import QuickAddPanel from './QuickAddPanel.jsx'

const lengthGroup = (overrides = {}) => ({
  id: 'length',
  heading: 'Length (mm)',
  chips: [
    { key: '7', label: '7', selected: false, disabled: false },
    { key: '10', label: '10', selected: false, disabled: false },
    { key: '12', label: '12', selected: true, disabled: false },
    { key: '18', label: '18', selected: false, disabled: true },
  ],
  ...overrides,
})

describe('QuickAddPanel', () => {
  test('renders each group heading and its chips', () => {
    render(<QuickAddPanel groups={[lengthGroup()]} onSelectChip={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByText('Length (mm)')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Length \(mm\): 7/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Length \(mm\): 12/ })).toHaveAttribute('aria-pressed', 'true')
  })

  test('a sold-out chip is disabled and not clickable', () => {
    const onSelectChip = vi.fn()
    render(<QuickAddPanel groups={[lengthGroup()]} onSelectChip={onSelectChip} onClose={vi.fn()} />)
    const soldOutChip = screen.getByRole('button', { name: /Length \(mm\): 18 \(sold out\)/ })
    expect(soldOutChip).toBeDisabled()
    fireEvent.click(soldOutChip)
    expect(onSelectChip).not.toHaveBeenCalled()
  })

  test('clicking an available chip calls onSelectChip with the group id and chip key', () => {
    const onSelectChip = vi.fn()
    render(<QuickAddPanel groups={[lengthGroup()]} onSelectChip={onSelectChip} onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /Length \(mm\): 10/ }))
    expect(onSelectChip).toHaveBeenCalledWith('length', '10')
  })

  test('the close (X) button calls onClose', () => {
    const onClose = vi.fn()
    render(<QuickAddPanel groups={[lengthGroup()]} onSelectChip={vi.fn()} onClose={onClose} />)
    fireEvent.click(screen.getByLabelText('Close quick add'))
    expect(onClose).toHaveBeenCalled()
  })

  test('renders more than one group (e.g. Length then Curl)', () => {
    const curlGroup = {
      id: 'curl', heading: 'Curl',
      chips: [{ key: 'D', label: 'D', selected: false, disabled: false }],
    }
    render(<QuickAddPanel groups={[lengthGroup(), curlGroup]} onSelectChip={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByText('Length (mm)')).toBeInTheDocument()
    expect(screen.getByText('Curl')).toBeInTheDocument()
  })

  test('a tap anywhere in the panel (not just a chip) never bubbles to an ancestor click handler', () => {
    const ancestorClick = vi.fn()
    render(
      <div onClick={ancestorClick}>
        <QuickAddPanel groups={[lengthGroup()]} onSelectChip={vi.fn()} onClose={vi.fn()} />
      </div>
    )
    // Click the panel's own background (the scroll container), not a chip.
    fireEvent.click(document.querySelector('.quick-add-scroll'))
    expect(ancestorClick).not.toHaveBeenCalled()
  })

  test('clicking an available chip also never bubbles to an ancestor click handler', () => {
    const ancestorClick = vi.fn()
    render(
      <div onClick={ancestorClick}>
        <QuickAddPanel groups={[lengthGroup()]} onSelectChip={vi.fn()} onClose={vi.fn()} />
      </div>
    )
    fireEvent.click(screen.getByRole('button', { name: /Length \(mm\): 10/ }))
    expect(ancestorClick).not.toHaveBeenCalled()
  })
})
