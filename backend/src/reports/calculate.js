// Business report calculations - one function per section of the spec,
// plus computeReportData() that assembles a full report for a period.
// Every query excludes is_test data and counts money on the date it was
// actually received (paid_at / a payment row's updated_at / a payment
// ledger row's created_at) rather than the date an order/enrolment/
// pre-order was first created - see the README's "Business reports"
// section for the exact rule used in each case.
const payflex = require('../../payflex')
const periods = require('./periods')

const num = (v) => (v === null || v === undefined ? 0 : parseFloat(v))

const STANDARD_NOTES = [
  "Figures are before Ozow/Payflex payment processing fees and courier costs - they show what customers paid, not what actually reaches the bank account.",
  "Profit isn't shown here because product cost prices aren't recorded in this system.",
]

// ── Summary (used standalone for the monthly-breakdown chart too) ───────
async function computeSummary(pool, start, end) {
  const [shopResult, preorderResult, trainingResult] = await Promise.all([
    pool.query(
      `SELECT COALESCE(SUM(total), 0) AS revenue FROM orders
       WHERE is_test = FALSE AND payment_status = 'paid' AND paid_at >= $1 AND paid_at < $2`,
      [start, end]
    ),
    pool.query(
      `SELECT COALESCE(SUM(op.amount), 0) AS amount
       FROM ozow_payments op JOIN preorders pre ON pre.id = op.preorder_id
       WHERE op.purpose IN ('preorder_deposit', 'preorder_balance') AND op.status = 'paid'
         AND pre.is_test = FALSE AND op.updated_at >= $1 AND op.updated_at < $2`,
      [start, end]
    ),
    pool.query(
      `SELECT COALESCE(SUM(sp.amount), 0) AS amount
       FROM student_payments sp JOIN students s ON s.id = sp.student_id
       WHERE s.is_test = FALSE AND sp.created_at >= $1 AND sp.created_at < $2`,
      [start, end]
    ),
  ])
  const shopRevenue = num(shopResult.rows[0].revenue)
  const preorderIn = num(preorderResult.rows[0].amount)
  const trainingIn = num(trainingResult.rows[0].amount)
  return { shopRevenue, preorderIn, trainingIn, totalIn: shopRevenue + preorderIn + trainingIn }
}

// ── Shop ──────────────────────────────────────────────────────────────────
async function computeShopSection(pool, start, end) {
  const [totalsResult, topProductsResult, categoryResult, lengthResult, curlResult, optionResult, discountResult] = await Promise.all([
    pool.query(
      `SELECT COUNT(*) AS paid_orders, COALESCE(SUM(total), 0) AS revenue, COALESCE(AVG(total), 0) AS avg_order_value,
              COALESCE(SUM(delivery_fee) FILTER (WHERE fulfilment_method = 'delivery'), 0) AS delivery_fees,
              COUNT(*) FILTER (WHERE fulfilment_method = 'delivery') AS delivery_count,
              COUNT(*) FILTER (WHERE fulfilment_method = 'pickup') AS pickup_count
       FROM orders WHERE is_test = FALSE AND payment_status = 'paid' AND paid_at >= $1 AND paid_at < $2`,
      [start, end]
    ),
    pool.query(
      `SELECT oi.product_id, MAX(oi.product_name) AS name, SUM(oi.qty) AS units, SUM(oi.price * oi.qty) AS revenue
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.is_test = FALSE AND o.payment_status = 'paid' AND o.paid_at >= $1 AND o.paid_at < $2
       GROUP BY oi.product_id ORDER BY revenue DESC LIMIT 10`,
      [start, end]
    ),
    pool.query(
      `SELECT c.id AS category_id, COALESCE(c.name, 'Uncategorised') AS name,
              SUM(oi.qty) AS units, SUM(oi.price * oi.qty) AS revenue
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       LEFT JOIN product_categories pc ON pc.product_id = oi.product_id
       LEFT JOIN categories c ON c.id = pc.category_id
       WHERE o.is_test = FALSE AND o.payment_status = 'paid' AND o.paid_at >= $1 AND o.paid_at < $2
       GROUP BY c.id, c.name ORDER BY revenue DESC`,
      [start, end]
    ),
    pool.query(
      `SELECT oi.length_mm, SUM(oi.qty) AS units, SUM(oi.price * oi.qty) AS revenue
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.is_test = FALSE AND o.payment_status = 'paid' AND o.paid_at >= $1 AND o.paid_at < $2
         AND oi.length_mm IS NOT NULL
       GROUP BY oi.length_mm ORDER BY units DESC`,
      [start, end]
    ),
    pool.query(
      `SELECT oi.curl, SUM(oi.qty) AS units, SUM(oi.price * oi.qty) AS revenue
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.is_test = FALSE AND o.payment_status = 'paid' AND o.paid_at >= $1 AND o.paid_at < $2
         AND oi.curl IS NOT NULL
       GROUP BY oi.curl ORDER BY units DESC`,
      [start, end]
    ),
    pool.query(
      `SELECT oi.option_name, SUM(oi.qty) AS units, SUM(oi.price * oi.qty) AS revenue
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.is_test = FALSE AND o.payment_status = 'paid' AND o.paid_at >= $1 AND o.paid_at < $2
         AND oi.option_name IS NOT NULL
       GROUP BY oi.option_name ORDER BY units DESC`,
      [start, end]
    ),
    pool.query(
      `SELECT COALESCE(SUM(oi.discount_amount * oi.qty), 0) AS discounts
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.is_test = FALSE AND o.payment_status = 'paid' AND o.paid_at >= $1 AND o.paid_at < $2`,
      [start, end]
    ),
  ])

  const t = totalsResult.rows[0]
  return {
    revenue: num(t.revenue),
    paidOrders: parseInt(t.paid_orders, 10),
    avgOrderValue: num(t.avg_order_value),
    deliveryFeesCollected: num(t.delivery_fees),
    fulfilment: { delivery: parseInt(t.delivery_count, 10), pickup: parseInt(t.pickup_count, 10) },
    discountsGiven: num(discountResult.rows[0].discounts),
    topProducts: topProductsResult.rows.map((r) => ({
      productId: r.product_id, name: r.name, units: parseInt(r.units, 10), revenue: num(r.revenue),
    })),
    byCategory: categoryResult.rows.map((r) => ({
      categoryId: r.category_id, name: r.name, units: parseInt(r.units, 10), revenue: num(r.revenue),
    })),
    byLength: lengthResult.rows.map((r) => ({
      lengthMm: r.length_mm, units: parseInt(r.units, 10), revenue: num(r.revenue),
    })),
    byCurl: curlResult.rows.map((r) => ({
      curl: r.curl, units: parseInt(r.units, 10), revenue: num(r.revenue),
    })),
    byOption: optionResult.rows.map((r) => ({
      optionName: r.option_name, units: parseInt(r.units, 10), revenue: num(r.revenue),
    })),
  }
}

// ── Payments ──────────────────────────────────────────────────────────────
async function computePaymentsSection(pool, start, end) {
  const [byProviderResult, attemptsResult, refundsResult] = await Promise.all([
    pool.query(
      `SELECT payment_method, COALESCE(SUM(total), 0) AS amount, COUNT(*) AS count
       FROM orders WHERE is_test = FALSE AND payment_status = 'paid' AND paid_at >= $1 AND paid_at < $2
       GROUP BY payment_method`,
      [start, end]
    ),
    // Same ozow_payments/payflex_payments UNION ALL pattern as
    // GET /api/admin/payments - payflex has no per-row is_test column, it
    // runs in one mode at a time (payflex.PAYFLEX_IS_TEST).
    pool.query(
      `SELECT provider, status, COUNT(*) AS count FROM (
         SELECT 'ozow' AS provider, status, is_test, updated_at FROM ozow_payments
         UNION ALL
         SELECT 'payflex' AS provider, status, $3::boolean AS is_test, updated_at FROM payflex_payments
       ) combined
       WHERE combined.is_test = FALSE AND combined.status IN ('failed', 'cancelled')
         AND combined.updated_at >= $1 AND combined.updated_at < $2
       GROUP BY provider, status`,
      [start, end, payflex.PAYFLEX_IS_TEST]
    ),
    // Refunds only exist for pre-orders (a status change only - there's no
    // refund tracking for ordinary shop orders in this system).
    pool.query(
      `SELECT COUNT(*) AS count, COALESCE(SUM(amount_paid), 0) AS amount
       FROM preorders WHERE is_test = FALSE AND status = 'refunded' AND updated_at >= $1 AND updated_at < $2`,
      [start, end]
    ),
  ])

  const byProvider = { ozow: { amount: 0, count: 0 }, payflex: { amount: 0, count: 0 }, eft: { amount: 0, count: 0 } }
  for (const row of byProviderResult.rows) {
    const key = ['ozow', 'payflex'].includes(row.payment_method) ? row.payment_method : 'eft'
    byProvider[key] = { amount: num(row.amount), count: parseInt(row.count, 10) }
  }

  const attempts = {
    ozow: { failed: 0, cancelled: 0 },
    payflex: { failed: 0, cancelled: 0 },
  }
  for (const row of attemptsResult.rows) {
    if (attempts[row.provider]) attempts[row.provider][row.status] = parseInt(row.count, 10)
  }

  return {
    byProvider,
    attempts,
    refunds: { count: parseInt(refundsResult.rows[0].count, 10), amount: num(refundsResult.rows[0].amount) },
  }
}

// ── Pre-orders ────────────────────────────────────────────────────────────
async function computePreordersSection(pool, start, end) {
  const [depositsResult, balancesResult, outstandingResult, countsResult] = await Promise.all([
    pool.query(
      `SELECT COALESCE(SUM(op.amount), 0) AS amount, COUNT(*) AS count
       FROM ozow_payments op JOIN preorders pre ON pre.id = op.preorder_id
       WHERE op.purpose = 'preorder_deposit' AND op.status = 'paid' AND pre.is_test = FALSE
         AND op.updated_at >= $1 AND op.updated_at < $2`,
      [start, end]
    ),
    pool.query(
      `SELECT COALESCE(SUM(op.amount), 0) AS amount, COUNT(*) AS count
       FROM ozow_payments op JOIN preorders pre ON pre.id = op.preorder_id
       WHERE op.purpose = 'preorder_balance' AND op.status = 'paid' AND pre.is_test = FALSE
         AND op.updated_at >= $1 AND op.updated_at < $2`,
      [start, end]
    ),
    // "Outstanding at period end" combines the *live* status (a pre-order
    // already cancelled/refunded owes nothing, regardless of when that
    // happened) with how much had actually been paid by the period's end
    // (reconstructed from ozow_payments, since preorders.amount_paid is
    // only ever the current running total, not a historical ledger).
    pool.query(
      `WITH paid_as_of AS (
         SELECT preorder_id, COALESCE(SUM(amount), 0) AS amt FROM ozow_payments
         WHERE preorder_id IS NOT NULL AND status = 'paid' AND updated_at < $1
         GROUP BY preorder_id
       )
       SELECT COALESCE(SUM(GREATEST(pre.price_at_order * pre.quantity + pre.delivery_fee - COALESCE(p.amt, 0), 0)), 0) AS outstanding
       FROM preorders pre LEFT JOIN paid_as_of p ON p.preorder_id = pre.id
       WHERE pre.is_test = FALSE AND pre.created_at < $1 AND pre.status NOT IN ('cancelled', 'refunded')`,
      [end]
    ),
    // Arrived/dispatched are historical events (their own timestamp
    // columns); collected/cancelled/refunded are terminal statuses, so
    // "updated_at within the period" reliably means "became this status
    // during the period" (nothing changes a preorder's status afterwards).
    pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE arrived_at >= $1 AND arrived_at < $2) AS arrived,
         COUNT(*) FILTER (WHERE dispatched_at >= $1 AND dispatched_at < $2) AS dispatched,
         COUNT(*) FILTER (WHERE status = 'collected' AND updated_at >= $1 AND updated_at < $2) AS collected,
         COUNT(*) FILTER (WHERE status = 'cancelled' AND updated_at >= $1 AND updated_at < $2) AS cancelled,
         COUNT(*) FILTER (WHERE status = 'refunded' AND updated_at >= $1 AND updated_at < $2) AS refunded
       FROM preorders WHERE is_test = FALSE`,
      [start, end]
    ),
  ])

  const c = countsResult.rows[0]
  return {
    depositsReceived: { amount: num(depositsResult.rows[0].amount), count: parseInt(depositsResult.rows[0].count, 10) },
    balancesReceived: { amount: num(balancesResult.rows[0].amount), count: parseInt(balancesResult.rows[0].count, 10) },
    outstandingAtPeriodEnd: num(outstandingResult.rows[0].outstanding),
    counts: {
      arrived: parseInt(c.arrived, 10),
      dispatched: parseInt(c.dispatched, 10),
      collected: parseInt(c.collected, 10),
      cancelled: parseInt(c.cancelled, 10),
      refunded: parseInt(c.refunded, 10),
    },
  }
}

// ── Lash training ─────────────────────────────────────────────────────────
async function computeTrainingSection(pool, start, end) {
  const [enrolmentsResult, tuitionResult, outstandingResult, finishedResult, certsOnHoldResult] = await Promise.all([
    pool.query(
      `SELECT s.class_id AS course_id, COALESCE(co.name, 'Unknown course') AS course_name, COUNT(*) AS count
       FROM students s LEFT JOIN courses co ON co.id = s.class_id
       WHERE s.is_test = FALSE AND s.enrolled_at >= $1 AND s.enrolled_at < $2
       GROUP BY s.class_id, co.name ORDER BY count DESC`,
      [start, end]
    ),
    pool.query(
      `SELECT sp.source, COALESCE(SUM(sp.amount), 0) AS amount
       FROM student_payments sp JOIN students s ON s.id = sp.student_id
       WHERE s.is_test = FALSE AND sp.created_at >= $1 AND sp.created_at < $2
       GROUP BY sp.source`,
      [start, end]
    ),
    // Reconstructs each student's balance as of period end from the
    // payment ledger, the same way src/students/balance.js computes it
    // live - just evaluated at a historical instant.
    pool.query(
      `SELECT COALESCE(SUM(GREATEST(co.price - COALESCE(paid.amt, 0), 0)), 0) AS outstanding
       FROM students s
       JOIN courses co ON co.id = s.class_id
       LEFT JOIN (
         SELECT student_id, SUM(amount) AS amt FROM student_payments WHERE created_at < $1 GROUP BY student_id
       ) paid ON paid.student_id = s.id
       WHERE s.is_test = FALSE AND s.enrolled_at < $1`,
      [end]
    ),
    pool.query(
      `SELECT COUNT(*) AS count FROM students
       WHERE is_test = FALSE AND status = 'completed' AND completed_at >= $1 AND completed_at < $2`,
      [start, end]
    ),
    pool.query(
      `SELECT COUNT(*) AS count
       FROM students s JOIN courses co ON co.id = s.class_id
       LEFT JOIN (
         SELECT student_id, SUM(amount) AS amt FROM student_payments WHERE created_at < $1 GROUP BY student_id
       ) paid ON paid.student_id = s.id
       WHERE s.is_test = FALSE AND s.completed_at IS NOT NULL AND s.completed_at < $1
         AND (co.price - COALESCE(paid.amt, 0)) > 0.005`,
      [end]
    ),
  ])

  const tuitionBySource = { ozow: 0, payflex: 0, manual: 0, legacy: 0 }
  for (const row of tuitionResult.rows) {
    if (tuitionBySource[row.source] !== undefined) tuitionBySource[row.source] = num(row.amount)
    else tuitionBySource[row.source] = num(row.amount)
  }

  return {
    newEnrolments: enrolmentsResult.rows.map((r) => ({
      courseId: r.course_id, courseName: r.course_name, count: parseInt(r.count, 10),
    })),
    tuitionReceived: {
      online: { ozow: tuitionBySource.ozow, payflex: tuitionBySource.payflex },
      manual: tuitionBySource.manual + tuitionBySource.legacy,
    },
    outstandingAtPeriodEnd: num(outstandingResult.rows[0].outstanding),
    finished: parseInt(finishedResult.rows[0].count, 10),
    certificatesOnHold: parseInt(certsOnHoldResult.rows[0].count, 10),
  }
}

// ── Stock ─────────────────────────────────────────────────────────────────
async function computeStockSection(pool, start, end) {
  const [movementResult, levelsResult] = await Promise.all([
    pool.query(
      `SELECT
         COALESCE(SUM(-change) FILTER (WHERE reason = 'sale'), 0) AS units_sold,
         COALESCE(SUM(change) FILTER (WHERE reason = 'restock'), 0) AS restocked,
         COUNT(*) FILTER (WHERE reason = 'adjustment') AS adjustment_count,
         COALESCE(SUM(change) FILTER (WHERE reason = 'adjustment'), 0) AS adjustment_net
       FROM stock_movements WHERE created_at >= $1 AND created_at < $2`,
      [start, end]
    ),
    // Reconstructs each product/variant/option's stock level as of period
    // end: current stock minus every movement logged after that instant
    // (stock_movements is the complete ledger - sale/restock/adjustment are
    // the only ways stock_quantity ever changes).
    pool.query(
      `WITH current_level AS (
         SELECT 'product' AS level, p.id AS product_id, NULL::integer AS variant_id, NULL::integer AS option_id,
                p.stock_quantity AS current_qty, COALESCE(p.low_stock_threshold, 0) AS threshold
         FROM products p
         WHERE p.deleted_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id)
           AND NOT EXISTS (SELECT 1 FROM product_options o WHERE o.product_id = p.id)
         UNION ALL
         SELECT 'variant', v.product_id, v.id, NULL, v.stock_quantity, COALESCE(v.low_stock_threshold, 0)
         FROM product_variants v
         UNION ALL
         SELECT 'option', o.product_id, NULL, o.id, o.stock_quantity, COALESCE(p.low_stock_threshold, 0)
         FROM product_options o JOIN products p ON p.id = o.product_id
       ),
       with_movement AS (
         SELECT cl.*, cl.current_qty - COALESCE((
           SELECT SUM(sm.change) FROM stock_movements sm
           WHERE sm.created_at > $1
             AND (
               (cl.level = 'product' AND sm.product_id = cl.product_id AND sm.variant_id IS NULL AND sm.product_option_id IS NULL)
               OR (cl.level = 'variant' AND sm.variant_id = cl.variant_id)
               OR (cl.level = 'option' AND sm.product_option_id = cl.option_id)
             )
         ), 0) AS stock_at_end
         FROM current_level cl
       )
       SELECT
         COUNT(*) FILTER (WHERE stock_at_end <= 0) AS out_of_stock,
         COUNT(*) FILTER (WHERE stock_at_end > 0 AND stock_at_end <= threshold) AS low_stock
       FROM with_movement`,
      [end]
    ),
  ])

  const m = movementResult.rows[0]
  const l = levelsResult.rows[0]
  return {
    unitsSold: parseInt(m.units_sold, 10),
    restocked: parseInt(m.restocked, 10),
    adjustments: { count: parseInt(m.adjustment_count, 10), netChange: parseInt(m.adjustment_net, 10) },
    outOfStockAtPeriodEnd: parseInt(l.out_of_stock, 10),
    lowStockAtPeriodEnd: parseInt(l.low_stock, 10),
  }
}

// ── Customers ─────────────────────────────────────────────────────────────
async function computeCustomersSection(pool, start, end) {
  // "Activity" per line of business, each dated by what best represents
  // when the customer relationship happened: a paid order's payment date,
  // a pre-order's creation (committed interest, even though it's paid over
  // time), an enrolment's signup date.
  const result = await pool.query(
    `WITH activity AS (
       SELECT customer_phone AS phone, paid_at AS at FROM orders WHERE is_test = FALSE AND payment_status = 'paid'
       UNION ALL
       SELECT customer_phone AS phone, created_at AS at FROM preorders WHERE is_test = FALSE
       UNION ALL
       SELECT whatsapp AS phone, enrolled_at AS at FROM students WHERE is_test = FALSE
     ),
     first_seen AS (
       SELECT phone, MIN(at) AS first_at FROM activity GROUP BY phone
     )
     SELECT f.first_at
     FROM (SELECT DISTINCT phone FROM activity WHERE at >= $1 AND at < $2) a
     JOIN first_seen f ON f.phone = a.phone`,
    [start, end]
  )
  const unique = result.rows.length
  const newCount = result.rows.filter((r) => {
    const firstAt = new Date(r.first_at).getTime()
    return firstAt >= start.getTime() && firstAt < end.getTime()
  }).length
  return { unique, new: newCount, returning: unique - newCount }
}

// ── Comparison (flat KPIs, used for "vs previous period" badges) ─────────
async function computeComparisonKpis(pool, start, end) {
  const [summary, shopTotals, preorderTotals, trainingTuition, customers] = await Promise.all([
    computeSummary(pool, start, end),
    pool.query(
      `SELECT COUNT(*) AS paid_orders, COALESCE(AVG(total), 0) AS avg_order_value
       FROM orders WHERE is_test = FALSE AND payment_status = 'paid' AND paid_at >= $1 AND paid_at < $2`,
      [start, end]
    ),
    pool.query(
      `SELECT
         COALESCE(SUM(op.amount) FILTER (WHERE op.purpose = 'preorder_deposit'), 0) AS deposits,
         COALESCE(SUM(op.amount) FILTER (WHERE op.purpose = 'preorder_balance'), 0) AS balances
       FROM ozow_payments op JOIN preorders pre ON pre.id = op.preorder_id
       WHERE op.status = 'paid' AND pre.is_test = FALSE AND op.updated_at >= $1 AND op.updated_at < $2`,
      [start, end]
    ),
    pool.query(
      `SELECT COALESCE(SUM(sp.amount), 0) AS amount
       FROM student_payments sp JOIN students s ON s.id = sp.student_id
       WHERE s.is_test = FALSE AND sp.created_at >= $1 AND sp.created_at < $2`,
      [start, end]
    ),
    computeCustomersSection(pool, start, end),
  ])
  return {
    totalIn: summary.totalIn,
    shopRevenue: summary.shopRevenue,
    paidOrders: parseInt(shopTotals.rows[0].paid_orders, 10),
    avgOrderValue: num(shopTotals.rows[0].avg_order_value),
    preorderDepositsReceived: num(preorderTotals.rows[0].deposits),
    preorderBalancesReceived: num(preorderTotals.rows[0].balances),
    trainingTuitionReceived: num(trainingTuition.rows[0].amount),
    uniqueCustomers: customers.unique,
  }
}

const hasAnyData = (kpis) => kpis.totalIn > 0 || kpis.uniqueCustomers > 0

const pctDelta = (current, previous) => {
  if (!previous) return null
  return ((current - previous) / previous) * 100
}

async function computeComparison(pool, type, key, now) {
  const comparisonFor = async (comparisonKey) => {
    if (!periods.hasPeriodEnded(type, comparisonKey, now)) return null
    const { start, end } = periods.rangeFor(type, comparisonKey)
    const kpis = await computeComparisonKpis(pool, start, end)
    return hasAnyData(kpis) ? { periodKey: comparisonKey, label: periods.labelFor(type, comparisonKey), kpis } : null
  }
  const previous = await comparisonFor(periods.previousPeriodKey(type, key))
  const lastYear = await comparisonFor(periods.sameLastYearKey(type, key))
  return { previous, lastYear }
}

const withDeltas = (currentKpis, comparison) => {
  const annotate = (entry) => {
    if (!entry) return null
    const deltas = {}
    for (const metric of Object.keys(currentKpis)) {
      deltas[metric] = pctDelta(currentKpis[metric], entry.kpis[metric])
    }
    return { periodKey: entry.periodKey, label: entry.label, kpis: entry.kpis, deltaPct: deltas }
  }
  return { previous: annotate(comparison.previous), lastYear: annotate(comparison.lastYear) }
}

// ── Assembling a full report ─────────────────────────────────────────────
async function computeSections(pool, start, end) {
  const [summary, shop, payments, preorders, training, stock, customers] = await Promise.all([
    computeSummary(pool, start, end),
    computeShopSection(pool, start, end),
    computePaymentsSection(pool, start, end),
    computePreordersSection(pool, start, end),
    computeTrainingSection(pool, start, end),
    computeStockSection(pool, start, end),
    computeCustomersSection(pool, start, end),
  ])
  return { summary, shop, payments, preorders, training, stock, customers }
}

async function computeMonthlyBreakdown(pool, type, key) {
  if (type === 'month') return null
  const monthKeys = periods.monthKeysIn(type, key)
  const months = await Promise.all(monthKeys.map(async (monthKey) => {
    const { start, end } = periods.monthRange(monthKey)
    const summary = await computeSummary(pool, start, end)
    return { monthKey, label: periods.monthLabel(monthKey), ...summary }
  }))
  return months
}

// Computes a full report for an ended month/quarter/year, including
// comparisons and (for quarter/year) the month-by-month breakdown.
async function computeReportData(pool, type, key, now = new Date()) {
  const { start, end } = periods.rangeFor(type, key)
  const [sections, comparison, monthlyBreakdown] = await Promise.all([
    computeSections(pool, start, end),
    computeComparison(pool, type, key, now),
    computeMonthlyBreakdown(pool, type, key),
  ])
  const currentKpis = {
    totalIn: sections.summary.totalIn,
    shopRevenue: sections.shop.revenue,
    paidOrders: sections.shop.paidOrders,
    avgOrderValue: sections.shop.avgOrderValue,
    preorderDepositsReceived: sections.preorders.depositsReceived.amount,
    preorderBalancesReceived: sections.preorders.balancesReceived.amount,
    trainingTuitionReceived: sections.training.tuitionReceived.online.ozow + sections.training.tuitionReceived.online.payflex + sections.training.tuitionReceived.manual,
    uniqueCustomers: sections.customers.unique,
  }
  return {
    periodType: type,
    periodKey: key,
    label: periods.labelFor(type, key),
    start: start.toISOString(),
    end: end.toISOString(),
    notes: STANDARD_NOTES,
    ...sections,
    comparisons: withDeltas(currentKpis, comparison),
    monthlyBreakdown,
  }
}

// The live "this month so far" report - always computed fresh, never
// cached as a snapshot (the period hasn't ended, so there's nothing final
// to save). No comparisons/monthly breakdown - it's a single in-progress
// month, not a finished period.
async function computeLiveCurrentMonth(pool, now = new Date()) {
  const key = periods.monthKeyFromDate(now)
  const { start } = periods.monthRange(key)
  const sections = await computeSections(pool, start, now)
  return {
    periodType: 'month',
    periodKey: key,
    label: periods.monthLabel(key),
    start: start.toISOString(),
    end: now.toISOString(),
    live: true,
    notes: [...STANDARD_NOTES, 'This month is still in progress - these figures will keep changing until the month ends.'],
    ...sections,
  }
}

module.exports = {
  STANDARD_NOTES,
  computeSummary,
  computeShopSection,
  computePaymentsSection,
  computePreordersSection,
  computeTrainingSection,
  computeStockSection,
  computeCustomersSection,
  computeSections,
  computeReportData,
  computeLiveCurrentMonth,
}
