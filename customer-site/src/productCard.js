// Pure "what should the compact card's button say and do" logic, pulled
// out of App.jsx's renderProductCard so it's unit-testable on its own.
// Mirrors the exact same option/stock shape used everywhere else in the
// app - never recomputes availability itself, just reads it.
//
// A product with no options is "sold out" when its own stock is gone.
// A product with options is "sold out" only when every single option is
// inactive or out of stock - not just that none has been picked yet.
export function isAllOptionsSoldOut(options) {
  return options.length > 0 && options.every((o) => !o.isActive || o.stockQuantity <= 0)
}

// hasOptions: product has lash length/curl variants.
// hasCustomOptions: product has named custom options (shade, size, etc).
// Exactly one of the two is ever true for a given product (never both).
export function getCardButtonState({ hasOptions, hasCustomOptions, options, customOptions, stockQuantity }) {
  const hasAnyOptions = hasOptions || hasCustomOptions
  const soldOut = hasAnyOptions
    ? isAllOptionsSoldOut(hasOptions ? options : customOptions)
    : stockQuantity <= 0

  return {
    label: soldOut ? 'Sold Out' : hasAnyOptions ? 'Choose Options' : 'Add to Cart',
    disabled: soldOut,
    opensSheet: !soldOut && hasAnyOptions,
    addsDirectly: !soldOut && !hasAnyOptions,
  }
}
