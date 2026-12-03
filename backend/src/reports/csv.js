// Turns a computed report into a single CSV with clearly labelled
// sections - for Retha to hand to her accountant. No library: the escaping
// a CSV needs (quote fields containing a comma/quote/newline, double up
// internal quotes) is a few lines on its own.
const escapeCsvField = (value) => {
  const str = value === null || value === undefined ? '' : String(value)
  if (/[",\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`
  return str
}

const csvRow = (fields) => fields.map(escapeCsvField).join(',') + '\r\n'
const blank = () => csvRow([])

function buildReportCsv(report) {
  let out = ''
  out += csvRow(['Lashes By Retha - Business Report'])
  out += csvRow(['Period', report.label])
  out += csvRow(['Generated', new Date().toISOString()])
  out += blank()
  for (const note of report.notes) out += csvRow(['Note', note])
  out += blank()

  out += csvRow(['SUMMARY'])
  out += csvRow(['Total money in', report.summary.totalIn])
  out += csvRow(['Shop revenue', report.summary.shopRevenue])
  out += csvRow(['Pre-order money in', report.summary.preorderIn])
  out += csvRow(['Training money in', report.summary.trainingIn])
  out += blank()

  out += csvRow(['SHOP'])
  out += csvRow(['Revenue', report.shop.revenue])
  out += csvRow(['Paid orders', report.shop.paidOrders])
  out += csvRow(['Average order value', report.shop.avgOrderValue])
  out += csvRow(['Delivery orders', report.shop.fulfilment.delivery])
  out += csvRow(['Pickup orders', report.shop.fulfilment.pickup])
  out += csvRow(['Delivery fees collected', report.shop.deliveryFeesCollected])
  out += csvRow(['Discounts given', report.shop.discountsGiven])
  out += blank()
  out += csvRow(['Top products', 'Units', 'Revenue'])
  for (const p of report.shop.topProducts) out += csvRow([p.name, p.units, p.revenue])
  out += blank()
  out += csvRow(['Sales by category', 'Units', 'Revenue'])
  for (const c of report.shop.byCategory) out += csvRow([c.name, c.units, c.revenue])
  out += blank()
  out += csvRow(['Sales by length (mm)', 'Units', 'Revenue'])
  for (const l of report.shop.byLength) out += csvRow([l.lengthMm, l.units, l.revenue])
  out += blank()
  out += csvRow(['Sales by curl', 'Units', 'Revenue'])
  for (const c of report.shop.byCurl) out += csvRow([c.curl, c.units, c.revenue])
  out += blank()
  out += csvRow(['Sales by option', 'Units', 'Revenue'])
  for (const o of report.shop.byOption) out += csvRow([o.optionName, o.units, o.revenue])
  out += blank()

  out += csvRow(['PAYMENTS'])
  out += csvRow(['Provider', 'Amount', 'Paid orders'])
  for (const [provider, v] of Object.entries(report.payments.byProvider)) out += csvRow([provider, v.amount, v.count])
  out += blank()
  out += csvRow(['Payment attempts', 'Provider', 'Count'])
  for (const provider of ['ozow', 'payflex']) {
    out += csvRow(['Failed', provider, report.payments.attempts[provider].failed])
    out += csvRow(['Cancelled', provider, report.payments.attempts[provider].cancelled])
  }
  out += blank()
  out += csvRow(['Refunds (count)', report.payments.refunds.count])
  out += csvRow(['Refunds (amount)', report.payments.refunds.amount])
  out += blank()

  out += csvRow(['PRE-ORDERS'])
  out += csvRow(['Deposits received', report.preorders.depositsReceived.amount])
  out += csvRow(['Balances received', report.preorders.balancesReceived.amount])
  out += csvRow(['Outstanding at period end', report.preorders.outstandingAtPeriodEnd])
  out += csvRow(['Arrived', report.preorders.counts.arrived])
  out += csvRow(['Collected', report.preorders.counts.collected])
  out += csvRow(['Dispatched', report.preorders.counts.dispatched])
  out += csvRow(['Cancelled', report.preorders.counts.cancelled])
  out += csvRow(['Refunded', report.preorders.counts.refunded])
  out += blank()

  out += csvRow(['LASH TRAINING'])
  out += csvRow(['Course', 'New enrolments'])
  for (const e of report.training.newEnrolments) out += csvRow([e.courseName, e.count])
  out += csvRow(['Tuition received online (Ozow)', report.training.tuitionReceived.online.ozow])
  out += csvRow(['Tuition received online (Payflex)', report.training.tuitionReceived.online.payflex])
  out += csvRow(['Tuition received manually (cash/EFT)', report.training.tuitionReceived.manual])
  out += csvRow(['Outstanding at period end', report.training.outstandingAtPeriodEnd])
  out += csvRow(['Finished', report.training.finished])
  out += csvRow(['Certificates on hold', report.training.certificatesOnHold])
  out += blank()

  out += csvRow(['STOCK'])
  out += csvRow(['Units sold', report.stock.unitsSold])
  out += csvRow(['Units restocked', report.stock.restocked])
  out += csvRow(['Stock adjustments (count)', report.stock.adjustments.count])
  out += csvRow(['Stock adjustments (net change)', report.stock.adjustments.netChange])
  out += csvRow(['Out of stock at period end', report.stock.outOfStockAtPeriodEnd])
  out += csvRow(['Low stock at period end', report.stock.lowStockAtPeriodEnd])
  out += blank()

  out += csvRow(['CUSTOMERS'])
  out += csvRow(['Unique customers', report.customers.unique])
  out += csvRow(['New customers', report.customers.new])
  out += csvRow(['Returning customers', report.customers.returning])

  if (report.monthlyBreakdown) {
    out += blank()
    out += csvRow(['MONTH-BY-MONTH BREAKDOWN'])
    out += csvRow(['Month', 'Total in', 'Shop revenue', 'Pre-order money in', 'Training money in'])
    for (const m of report.monthlyBreakdown) out += csvRow([m.label, m.totalIn, m.shopRevenue, m.preorderIn, m.trainingIn])
  }

  return out
}

module.exports = { buildReportCsv, escapeCsvField, csvRow }
