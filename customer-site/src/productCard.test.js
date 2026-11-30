import { getCardButtonState, isAllOptionsSoldOut, showsPreorderCard, cardObjectPosition } from './productCard.js'

const option = (overrides) => ({ isActive: true, stockQuantity: 5, ...overrides })

describe('cardObjectPosition', () => {
  test('uses the saved image_positions focus point when there is one', () => {
    expect(cardObjectPosition({ x: 20, y: 80 })).toBe('20% 80%')
  })

  test('defaults to dead centre when no position has been saved', () => {
    expect(cardObjectPosition(null)).toBe('50% 50%')
    expect(cardObjectPosition(undefined)).toBe('50% 50%')
  })

  test('still works for a 0% edge position (not falsy-but-meaningful)', () => {
    expect(cardObjectPosition({ x: 0, y: 0 })).toBe('0% 0%')
  })
})

describe('isAllOptionsSoldOut', () => {
  test('false when at least one option is active and in stock', () => {
    expect(isAllOptionsSoldOut([option({ stockQuantity: 0 }), option()])).toBe(false)
  })

  test('true when every option is out of stock', () => {
    expect(isAllOptionsSoldOut([option({ stockQuantity: 0 }), option({ stockQuantity: 0 })])).toBe(true)
  })

  test('true when every option is inactive', () => {
    expect(isAllOptionsSoldOut([option({ isActive: false })])).toBe(true)
  })

  test('false for an empty list (nothing to be sold out of)', () => {
    expect(isAllOptionsSoldOut([])).toBe(false)
  })
})

describe('getCardButtonState', () => {
  test('a product with no options and stock shows "Add to Cart" and adds directly', () => {
    const state = getCardButtonState({
      hasOptions: false, hasCustomOptions: false, options: [], customOptions: [], stockQuantity: 5,
    })
    expect(state).toEqual({ label: 'Add to Cart', disabled: false, action: 'add' })
  })

  test('a product with no options and no stock shows a disabled "Sold Out"', () => {
    const state = getCardButtonState({
      hasOptions: false, hasCustomOptions: false, options: [], customOptions: [], stockQuantity: 0,
    })
    expect(state).toEqual({ label: 'Sold Out', disabled: true, action: 'none' })
  })

  test('a product with length/curl options and at least one in stock shows "Quick Add"', () => {
    const state = getCardButtonState({
      hasOptions: true, hasCustomOptions: false,
      options: [option({ stockQuantity: 0 }), option()],
      customOptions: [],
      stockQuantity: 0, // irrelevant once there are options
    })
    expect(state).toEqual({ label: 'Quick Add', disabled: false, action: 'openQuickAdd' })
  })

  test('a product with custom options (shade, size) behaves the same way as length/curl options', () => {
    const state = getCardButtonState({
      hasOptions: false, hasCustomOptions: true,
      options: [],
      customOptions: [option()],
      stockQuantity: 0,
    })
    expect(state).toEqual({ label: 'Quick Add', disabled: false, action: 'openQuickAdd' })
  })

  test('a product with options but every one sold out shows a disabled "Sold Out", not "Quick Add"', () => {
    const state = getCardButtonState({
      hasOptions: true, hasCustomOptions: false,
      options: [option({ stockQuantity: 0 }), option({ isActive: false })],
      customOptions: [],
      stockQuantity: 999,
    })
    expect(state).toEqual({ label: 'Sold Out', disabled: true, action: 'none' })
  })

  test('while the Quick Add panel is open, the button becomes a disabled "Add to Cart" until the choice is complete', () => {
    const base = {
      hasOptions: true, hasCustomOptions: false,
      options: [option()], customOptions: [], stockQuantity: 0, quickAddOpen: true,
    }
    expect(getCardButtonState({ ...base, choiceComplete: false })).toEqual({ label: 'Add to Cart', disabled: true, action: 'add' })
    expect(getCardButtonState({ ...base, choiceComplete: true })).toEqual({ label: 'Add to Cart', disabled: false, action: 'add' })
  })

  test('the Quick Add panel being open never overrides a genuinely sold-out product', () => {
    const state = getCardButtonState({
      hasOptions: true, hasCustomOptions: false,
      options: [option({ stockQuantity: 0 })], customOptions: [], stockQuantity: 0,
      quickAddOpen: true, choiceComplete: true,
    })
    expect(state).toEqual({ label: 'Sold Out', disabled: true, action: 'none' })
  })
})

describe('showsPreorderCard (Pre-order vs Sold Out)', () => {
  test('a product marked available for pre-order shows the Pre-order card even with zero stock', () => {
    expect(showsPreorderCard({ preorderEnabled: true, stockQuantity: 0 })).toBe(true)
  })

  test('a product not marked for pre-order falls through to the normal card (and "Sold Out" once out of stock)', () => {
    expect(showsPreorderCard({ preorderEnabled: false, stockQuantity: 0 })).toBe(false)
    // Confirms the two functions compose the way renderProductCard uses
    // them: only once showsPreorderCard is false does getCardButtonState's
    // "Sold Out" ever apply.
    const product = { preorderEnabled: false, stockQuantity: 0 }
    expect(showsPreorderCard(product)).toBe(false)
    expect(getCardButtonState({
      hasOptions: false, hasCustomOptions: false, options: [], customOptions: [], stockQuantity: product.stockQuantity,
    })).toEqual({ label: 'Sold Out', disabled: true, action: 'none' })
  })

  test('pre-order status is independent of stock - a product can be marked for pre-order while still in stock', () => {
    expect(showsPreorderCard({ preorderEnabled: true, stockQuantity: 25 })).toBe(true)
  })
})
