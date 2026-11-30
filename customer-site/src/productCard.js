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

// A product available for pre-order always shows the Pre-order card and
// its "Pre-order" button instead of the compact Add to Cart/Quick Add/
// Sold Out one, regardless of its own stock_quantity - preorder_enabled
// is the single admin-controlled switch between "in stock" and
// "pre-order" mode for a product (any wig can be either). "Sold Out"
// only ever shows once this is false.
export function showsPreorderCard(product) {
  return !!product.preorderEnabled
}

// hasOptions: product has lash length/curl variants.
// hasCustomOptions: product has named custom options (shade, size, etc).
// Exactly one of the two is ever true for a given product (never both).
//
// quickAddOpen/choiceComplete only matter once there are options: while
// the Quick Add panel is open for this card, the button becomes
// "Add to Cart" (disabled until every option group has a choice) instead
// of "Quick Add".
export function getCardButtonState({
  hasOptions, hasCustomOptions, options, customOptions, stockQuantity,
  quickAddOpen = false, choiceComplete = false,
}) {
  const hasAnyOptions = hasOptions || hasCustomOptions
  const soldOut = hasAnyOptions
    ? isAllOptionsSoldOut(hasOptions ? options : customOptions)
    : stockQuantity <= 0

  if (soldOut) return { label: 'Sold Out', disabled: true, action: 'none' }
  if (!hasAnyOptions) return { label: 'Add to Cart', disabled: false, action: 'add' }
  if (quickAddOpen) return { label: 'Add to Cart', disabled: !choiceComplete, action: 'add' }
  return { label: 'Quick Add', disabled: false, action: 'openQuickAdd' }
}
