import { getCardButtonState, isAllOptionsSoldOut } from './productCard.js'

const option = (overrides) => ({ isActive: true, stockQuantity: 5, ...overrides })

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
    expect(state).toEqual({ label: 'Add to Cart', disabled: false, opensSheet: false, addsDirectly: true })
  })

  test('a product with no options and no stock shows a disabled "Sold Out"', () => {
    const state = getCardButtonState({
      hasOptions: false, hasCustomOptions: false, options: [], customOptions: [], stockQuantity: 0,
    })
    expect(state).toEqual({ label: 'Sold Out', disabled: true, opensSheet: false, addsDirectly: false })
  })

  test('a product with length/curl options and at least one in stock shows "Choose Options" and opens the sheet', () => {
    const state = getCardButtonState({
      hasOptions: true, hasCustomOptions: false,
      options: [option({ stockQuantity: 0 }), option()],
      customOptions: [],
      stockQuantity: 0, // irrelevant once there are options
    })
    expect(state).toEqual({ label: 'Choose Options', disabled: false, opensSheet: true, addsDirectly: false })
  })

  test('a product with custom options (shade, size) behaves the same way as length/curl options', () => {
    const state = getCardButtonState({
      hasOptions: false, hasCustomOptions: true,
      options: [],
      customOptions: [option()],
      stockQuantity: 0,
    })
    expect(state).toEqual({ label: 'Choose Options', disabled: false, opensSheet: true, addsDirectly: false })
  })

  test('a product with options but every one sold out shows a disabled "Sold Out", not "Choose Options"', () => {
    const state = getCardButtonState({
      hasOptions: true, hasCustomOptions: false,
      options: [option({ stockQuantity: 0 }), option({ isActive: false })],
      customOptions: [],
      stockQuantity: 999,
    })
    expect(state).toEqual({ label: 'Sold Out', disabled: true, opensSheet: false, addsDirectly: false })
  })
})
