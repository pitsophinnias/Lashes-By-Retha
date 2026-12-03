const express = require('express')
const cors = require('cors')
const helmet = require('helmet')
const multer = require('multer')
const path = require('path')
const fs = require('fs')
const crypto = require('crypto')
const dotenv = require('dotenv')
dotenv.config()

const bcrypt = require('bcrypt')
const jwt = require('jsonwebtoken')
const { authenticate, requireRole, JWT_SECRET } = require('./auth')

const { pool, createTables } = require('./db')
const {
  upload: fileUpload,
  checkFileSize,
  relativeUrlForFile,
  deleteByUrl,
  isVideoExtension,
  UPLOAD_DIR,
} = require('./src/storage/local')
const { generateImageSizes, sizeUrlFor } = require('./src/storage/imageSizes')
const ozow = require('./ozow')
const payflex = require('./payflex')
const { normaliseSaPhone } = require('./phone')
const siteSettingsDefaults = require('./src/siteSettings/defaults')
const {
  ValidationError: SiteSettingsValidationError,
  validateAndMergeContent,
  validateAndMergeTheme,
  fillMissingWithDefaults,
  contentFieldSpec,
} = require('./src/siteSettings/schema')
const {
  SITE_SETTINGS_KEYS,
  siteSettingsRolesForKey,
  saveSiteSetting,
} = require('./src/siteSettings/store')
const systemSettingsDefaults = require('./src/systemSettings/defaults')
const { readSystemSettings, saveSystemSetting } = require('./src/systemSettings/store')
const { logError, cleanupErrorLog } = require('./src/errorLog/store')
const { getEffectivePrice, validateSalePrice, getLowestEffectivePrice } = require('./src/pricing/getEffectivePrice')
const { createSession, revokeSession, revokeAllSessionsForUser, cleanupSessions } = require('./src/sessions/store')
const sessionConfig = require('./src/sessions/config')
const { listTemplates, getTemplate, saveTemplateOverride, resetTemplate } = require('./src/messaging/store')
const { findUnknownPlaceholders } = require('./src/messaging/templates')
const { selectReminder } = require('./src/messaging/reminders')
const { recalculateStudentBalance } = require('./src/students/balance')
const {
  generalApiLimiter,
  loginUsernameLimiter,
  loginIpLimiter,
  orderCreationIpLimiter,
  orderCreationPhoneLimiter,
  paymentInitIpLimiter,
  paymentInitKeyLimiter,
  uploadLimiter,
} = require('./src/security/rateLimits')
const { logSecurityEvent, alertIfDue, cleanupSecurityEvents, SEVERITY } = require('./src/security/events')
const { checkSecurityAlerts } = require('./src/security/alerts')
const { BACKUP_MAX_AGE_HOURS } = require('./src/security/backupConfig')
const { getSslDaysRemaining } = require('./src/security/sslCheck')
const reportPeriods = require('./src/reports/periods')
const { computeReportData, computeLiveCurrentMonth } = require('./src/reports/calculate')
const { buildReportCsv } = require('./src/reports/csv')
const { reportReadyTitle, isEligibleToNotify, generateSnapshotIfMissing, generateMissingSnapshots } = require('./src/reports/scheduler')
const { getDiskUsage } = require('./src/security/diskUsage')

const app = express()
const PORT = process.env.PORT || 3002
const HOST = process.env.HOST || '0.0.0.0'
const isProd = process.env.NODE_ENV === 'production'

// Shown on the sysadmin System Health page as the running code version.
// Render sets RENDER_GIT_COMMIT itself; outside Render (local dev, another
// host), the git commit is read once here rather than on every health
// check. Never throws - a repo-less deploy (e.g. a tarball with no .git)
// just falls back to 'unknown'.
const GIT_COMMIT = process.env.RENDER_GIT_COMMIT || (() => {
  try {
    return require('child_process').execSync('git rev-parse --short HEAD', { cwd: __dirname }).toString().trim()
  } catch {
    return 'unknown'
  }
})()

// Authenticates backend/scripts/backup.sh's POST /api/system/backups/report
// - a static shared secret rather than a user login, since the backup
// script has no user to log in as. Left unset, that route is unreachable by
// anyone, rather than falling back to some default.
const BACKUP_REPORT_TOKEN = process.env.BACKUP_REPORT_TOKEN || ''

// Constant-time string compare so a wrong token can't be brute-forced by
// timing how quickly each guess is rejected. Deliberately rejects outright
// (no comparison at all) when the lengths differ - crypto.timingSafeEqual
// requires equal-length buffers, and a length mismatch alone leaks far less
// than a full token would.
const timingSafeStringEqual = (a, b) => {
  const bufA = Buffer.from(String(a))
  const bufB = Buffer.from(String(b))
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

// Flat courier fee for a delivery order. The one place this is defined -
// orders always get their fee computed here, never from the browser.
const DELIVERY_FEE = 120

// Cloudflare (proxied) -> Nginx -> this app. Nginx sets X-Forwarded-For
// from Cloudflare's CF-Connecting-IP, so trusting one hop here gives
// req.ip the real visitor IP, confirmed in production.
app.set('trust proxy', 1)

app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }, // product/gallery images load on the customer site
}))

// ── Rate limiting ────────────────────────────────────────────────────────────
// See src/security/rateLimits.js for every limiter's keying and env vars.
// Defined there (not here) before the Ozow/Payflex routes below, which need
// generalApiLimiter at registration time - Ozow/Payflex's own server-to-
// server notify/callback routes deliberately have NO limiter at all (see
// below): their servers share IPs across all merchants, and they're
// already protected by hash/signature checks and the provider's own status
// API, not by rate limiting.

// ── Ozow return & notify ─────────────────────────────────────────────────────
// Mounted before the CORS middleware below: Ozow's browser redirects come
// from https://pay.ozow.com and its server-to-server notifications may carry
// no or odd Origin headers, so these two paths must never hit the CORS check.
const ozowFormParser = express.urlencoded({ extended: false, limit: '100kb' })

// Caps how long we wait for reconcileOzowPayment before redirecting the
// customer back to the shop - the redirect itself is never proof of payment,
// this is just so the browser doesn't hang if Ozow's status API is slow.
const withTimeout = (promise, ms) => Promise.race([
  promise,
  new Promise((resolve) => setTimeout(resolve, ms)),
])

// A payment row belongs to an order, a student (training enrolment) or a
// pre-order - looks up whichever public token it resolves to, and which
// query param name the customer site expects it back under. whereClause
// must reference the payment row as "p".
async function lookupPublicToken(table, whereClause, params) {
  const result = await pool.query(
    `SELECT o.public_token AS order_token, s.public_token AS student_token, pre.public_token AS preorder_token
     FROM ${table} p
     LEFT JOIN orders o ON o.id = p.order_id
     LEFT JOIN students s ON s.id = p.student_id
     LEFT JOIN preorders pre ON pre.id = p.preorder_id
     WHERE ${whereClause}`,
    params
  )
  const row = result.rows[0]
  if (row?.order_token) return { param: 'order', token: row.order_token }
  if (row?.student_token) return { param: 'enrolment', token: row.student_token }
  if (row?.preorder_token) return { param: 'preorder', token: row.preorder_token }
  return null
}

const handleOzowReturn = async (req, res) => {
  const { outcome } = req.params
  if (!['success', 'cancel', 'error'].includes(outcome)) return res.status(404).end()

  const reference = (req.body && req.body.TransactionReference) || req.query.TransactionReference
  let resolved = null

  if (reference) {
    await withTimeout(ozow.reconcileOzowPayment(reference), 5000)
    try {
      resolved = await lookupPublicToken('ozow_payments', 'p.transaction_reference = $1', [reference])
    } catch (err) {
      console.error('Ozow return lookup failed:', err.message)
    }
  }

  const redirectOutcome = resolved ? outcome : 'error'
  const redirectUrl = new URL(`${ozow.CUSTOMER_SITE_URL || 'http://localhost'}/`)
  redirectUrl.searchParams.set('payment', redirectOutcome)
  if (resolved) redirectUrl.searchParams.set(resolved.param, resolved.token)
  res.redirect(303, redirectUrl.toString())
}

app.get('/api/payments/ozow/return/:outcome', generalApiLimiter, handleOzowReturn)
app.post('/api/payments/ozow/return/:outcome', generalApiLimiter, ozowFormParser, handleOzowReturn)

// No rate limiter - Ozow's own servers call this, not a customer's browser.
app.post('/api/payments/ozow/notify', ozowFormParser, async (req, res) => {
  if (!ozow.isOzowConfigured) return res.status(503).end()
  const body = req.body || {}

  if (String(body.SiteCode) !== String(ozow.OZOW_SITE_CODE)) {
    console.warn('Ozow notify: site code mismatch')
    await logPaymentEvent('ozow', 'site_code_mismatch', body.TransactionReference)
    await logSecurityEvent({
      type: 'payment_site_code_mismatch', severity: SEVERITY.CRITICAL, ip: req.ip,
      identifier: body.TransactionReference, route: 'POST /api/payments/ozow/notify',
      details: 'Ozow notify: site code mismatch',
    })
    await alertIfDue('Ozow site code mismatch', `A notification claiming to be from Ozow had the wrong site code (reference ${body.TransactionReference || 'unknown'}).`)
    return res.status(400).json({ error: 'Invalid notification' })
  }
  if (!ozow.verifyResponseHash(body, ozow.OZOW_PRIVATE_KEY)) {
    console.warn('Ozow notify: hash verification failed')
    await logPaymentEvent('ozow', 'hash_mismatch', body.TransactionReference)
    await logSecurityEvent({
      type: 'payment_hash_mismatch', severity: SEVERITY.CRITICAL, ip: req.ip,
      identifier: body.TransactionReference, route: 'POST /api/payments/ozow/notify',
      details: 'Ozow notify: hash verification failed',
    })
    await alertIfDue('Ozow hash verification failed', `A notification claiming to be from Ozow failed hash verification (reference ${body.TransactionReference || 'unknown'}).`)
    return res.status(400).json({ error: 'Invalid notification' })
  }

  console.log(`Ozow notify received: ${body.TransactionReference} ${body.Status}`)
  await logPaymentEvent('ozow', 'notify_received', body.TransactionReference)

  try {
    await pool.query(
      'UPDATE ozow_payments SET raw_notification = $1, updated_at = NOW() WHERE transaction_reference = $2',
      [JSON.stringify(body), body.TransactionReference]
    )
  } catch (err) {
    console.error('Failed to store Ozow notification:', err.message)
  }

  // A verified notification (SiteCode and hash already checked above) is
  // proof on its own - passed through as a fallback for when the status API
  // has no match yet (e.g. a test transaction not queryable on the live API).
  await ozow.reconcileOzowPayment(body.TransactionReference, body)
  res.status(200).send('OK')
})

// ── Payflex return & callback ─────────────────────────────────────────────────
// Mounted before CORS, same reasoning as the Ozow routes above: Payflex's
// browser redirects and server-to-server callback must never hit the CORS check.
const payflexJsonParser = express.json({ limit: '100kb' })

const handlePayflexReturn = async (req, res) => {
  const { outcome } = req.params
  if (!['confirm', 'cancel'].includes(outcome)) return res.status(404).end()

  const source = req.method === 'POST' ? (req.body || {}) : req.query
  const identifier = source.orderId || source.merchantReference
  let resolved = null

  if (identifier) {
    await withTimeout(payflex.reconcilePayflexPayment(identifier), 5000)
    try {
      resolved = await lookupPublicToken(
        'payflex_payments',
        'p.merchant_reference = $1 OR p.payflex_order_id = $1',
        [identifier]
      )
    } catch (err) {
      console.error('Payflex return lookup failed:', err.message)
    }
  }

  const redirectOutcome = resolved ? outcome : 'error'
  const redirectUrl = new URL(`${payflex.CUSTOMER_SITE_URL || 'http://localhost'}/`)
  redirectUrl.searchParams.set('payment', redirectOutcome)
  if (resolved) redirectUrl.searchParams.set(resolved.param, resolved.token)
  res.redirect(303, redirectUrl.toString())
}

app.get('/api/payments/payflex/return/:outcome', generalApiLimiter, handlePayflexReturn)
app.post('/api/payments/payflex/return/:outcome', generalApiLimiter, payflexJsonParser, handlePayflexReturn)

// No rate limiter - Payflex's own servers call this, not a customer's browser.
app.post('/api/payments/payflex/callback', payflexJsonParser, async (req, res) => {
  if (!payflex.isPayflexConfigured) return res.status(503).end()
  const body = req.body || {}
  // Never trust this body for status - it's only used to find which payment
  // attempt to re-check against Payflex's own GET /order/{orderId}.
  const identifier = body.orderId || body.merchantReference
  let matched = false
  if (identifier) {
    try {
      const existing = await pool.query(
        'SELECT 1 FROM payflex_payments WHERE merchant_reference = $1 OR payflex_order_id = $1',
        [identifier]
      )
      matched = existing.rows.length > 0
    } catch (err) {
      console.error('Payflex callback match lookup failed:', err.message)
    }
  }
  if (matched) {
    await logPaymentEvent('payflex', 'callback_received', identifier)
    await payflex.reconcilePayflexPayment(identifier)
  } else {
    await logPaymentEvent('payflex', 'unmatched_callback', identifier)
    await logSecurityEvent({
      type: 'payment_callback_unmatched', severity: SEVERITY.WARNING, ip: req.ip,
      identifier, route: 'POST /api/payments/payflex/callback',
      details: 'Payflex callback did not match any known payment',
    })
  }
  res.status(200).send('OK')
})

// ── CORS — only allow known frontend origins ────────────────────────────────
// ALLOWED_ORIGINS entries can pick up stray whitespace, quotes or a trailing
// slash when set through a hosting dashboard - clean each one so a valid
// origin doesn't fail CORS just because it doesn't match byte-for-byte.
const cleanOrigin = (origin) => origin.trim().replace(/^['"]|['"]$/g, '').trim().replace(/\/+$/, '')

const allowedOrigins = [
  ...(isProd ? [] : ['http://localhost:5273', 'http://localhost:5274']),
  ...(process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(',').map(cleanOrigin).filter(Boolean)
    : []),
]

if (isProd) {
  console.log('Allowed CORS origins:', allowedOrigins.join(', ') || '(none configured)')
}

app.use(cors({
  origin: (origin, cb) => {
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true)
    cb(new Error(`CORS blocked: ${origin}`))
  },
}))

app.use(express.json({ limit: '1mb' }))
app.use(generalApiLimiter)

// ── Uploads ───────────────────────────────────────────────────────────────────
// Served directly by Nginx in production (see the deploy notes); mounted
// here too so it also works unchanged against the Vite dev server.
app.use('/uploads', express.static(UPLOAD_DIR))

const upload = fileUpload
const UPLOAD_ITEM_TYPES = ['products', 'classes', 'categories']

// ── Notification helper ───────────────────────────────────────────────────────
// orderId/studentId/preorderId (optional) tag a notification to the order,
// student or pre-order it came from, so it can be hidden from owner/staff
// along with the rest of that test row's data - see canIncludeTestData.
const addNotification = async (type, title, message, { orderId, studentId, preorderId, reportPeriodType, reportPeriodKey } = {}) => {
  try {
    await pool.query(
      `INSERT INTO notifications (type, title, message, order_id, student_id, preorder_id, report_period_type, report_period_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [type, title, message, orderId || null, studentId || null, preorderId || null, reportPeriodType || null, reportPeriodKey || null]
    )
  } catch (err) {
    console.error('Failed to add notification:', err.message)
  }
}

ozow.setNotifier(addNotification)
payflex.setNotifier(addNotification)

const logPaymentStatusApiFailure = (details, reference) => logSecurityEvent({
  type: 'payment_status_api_failure', severity: SEVERITY.WARNING, identifier: reference, details,
})
ozow.setSecurityLogger(logPaymentStatusApiFailure)
payflex.setSecurityLogger(logPaymentStatusApiFailure)

// Lash length/curl options, grouped by product id, for attaching to a
// product list response. Pass includeInactive to also return deactivated
// options (used by the admin screen; the public shop never sees them).
const fetchVariantsByProduct = async (includeInactive) => {
  const result = await pool.query(
    includeInactive
      ? 'SELECT * FROM product_variants ORDER BY product_id ASC, length_mm ASC, curl ASC'
      : 'SELECT * FROM product_variants WHERE is_active = TRUE ORDER BY product_id ASC, length_mm ASC, curl ASC'
  )
  const byProduct = {}
  result.rows.forEach(v => {
    if (!byProduct[v.product_id]) byProduct[v.product_id] = []
    byProduct[v.product_id].push({
      id: v.id,
      lengthMm: v.length_mm,
      curl: v.curl,
      stockQuantity: v.stock_quantity,
      lowStockThreshold: v.low_stock_threshold,
      isActive: v.is_active,
      onSale: v.on_sale,
      salePrice: v.sale_price !== null ? parseFloat(v.sale_price) : null,
    })
  })
  return byProduct
}

// Named custom options (e.g. foundation shades), grouped by product id -
// the general-purpose counterpart to fetchVariantsByProduct above. A
// product uses one or the other, never both.
const fetchCustomOptionsByProduct = async (includeInactive) => {
  const result = await pool.query(
    includeInactive
      ? 'SELECT * FROM product_options ORDER BY product_id ASC, position ASC NULLS LAST, id ASC'
      : 'SELECT * FROM product_options WHERE is_active = TRUE ORDER BY product_id ASC, position ASC NULLS LAST, id ASC'
  )
  const byProduct = {}
  result.rows.forEach(o => {
    if (!byProduct[o.product_id]) byProduct[o.product_id] = []
    byProduct[o.product_id].push({
      id: o.id,
      name: o.name,
      swatchHex: o.swatch_hex,
      stockQuantity: o.stock_quantity,
      isActive: o.is_active,
      onSale: o.on_sale,
      salePrice: o.sale_price !== null ? parseFloat(o.sale_price) : null,
      price: o.price !== null ? parseFloat(o.price) : null,
    })
  })
  return byProduct
}

// Attaches { price, originalPrice, onSale, saveAmount } (via
// getEffectivePrice) to a product and each of its options, so every
// listing response carries pre-computed, ready-to-display prices instead
// of making the frontend recompute sale math itself. productRow is the raw
// DB row (needed for its snake_case price/sale_price/on_sale); options is
// the already-serialized camelCase array from fetchVariantsByProduct/
// fetchCustomOptionsByProduct, if any.
const attachEffectivePricing = (productRow, options) => {
  const optionsWithPricing = (options || []).map(o => ({
    ...o,
    ...getEffectivePrice(productRow, { on_sale: o.onSale, sale_price: o.salePrice, price: o.price }),
  }))
  const productPricing = options && options.length > 0
    ? getLowestEffectivePrice(productRow, options.map(o => ({ on_sale: o.onSale, sale_price: o.salePrice, price: o.price })))
    : getEffectivePrice(productRow)
  return { optionsWithPricing, productPricing }
}

const addAuditLog = async (userId, username, action, details, ipAddress) => {
  try {
    await pool.query(
      'INSERT INTO audit_logs (user_id, username, action, details, ip_address) VALUES ($1, $2, $3, $4, $5)',
      [userId, username, action, details || null, ipAddress || null]
    )
  } catch (err) {
    console.error('Audit log error:', err.message)
  }
}

// ── System controls: maintenance mode and payment switches ──────────────────
// Blocks the request with 503 + the configured message while maintenance is
// on. Reads system_settings fresh on every call (see readSystemSettings) so
// a sysadmin turning maintenance off takes effect immediately, and attaches
// the settings it already read to req so the route handler (which also
// needs the payment switches) doesn't have to read them again. Fails open on
// a DB hiccup - a settings read failing is never the reason checkout breaks.
const requireNotInMaintenance = async (req, res, next) => {
  try {
    req.systemSettings = await readSystemSettings()
    if (req.systemSettings.maintenance.enabled) {
      return res.status(503).json({ error: req.systemSettings.maintenance.message })
    }
    next()
  } catch (err) {
    console.error('Failed to read system settings:', err.message)
    next()
  }
}

// requireNotInMaintenance already reads system settings onto req for routes
// that have it mounted; this reuses that read or, if it's missing (route
// didn't need the maintenance check, or that read itself failed), reads
// again, falling back to the published defaults rather than letting a DB
// hiccup turn into an unhandled rejection.
const getSystemSettings = async (req) => {
  if (req.systemSettings) return req.systemSettings
  try {
    return await readSystemSettings()
  } catch (err) {
    console.error('Failed to read system settings:', err.message)
    return systemSettingsDefaults
  }
}

// Shared by every route that starts or offers an Ozow/Payflex payment - a
// provider is only ever offered when it's configured (env) AND its sysadmin
// switch is on.
const isProviderEnabled = (provider, settings) => {
  if (provider === 'ozow') return ozow.isOzowConfigured && settings.payments.ozowEnabled
  if (provider === 'payflex') return payflex.isPayflexConfigured && settings.payments.payflexEnabled
  return false
}

// Logs a payment confirmation or a rejected notification/callback for the
// sysadmin Payments monitor - never secrets or a full request body, just
// enough to see what happened and when. Best-effort, like addNotification.
const logPaymentEvent = async (provider, reason, reference) => {
  try {
    await pool.query(
      'INSERT INTO payment_events (provider, reason, reference) VALUES ($1, $2, $3)',
      [provider, reason, reference || null]
    )
  } catch (err) {
    console.error('Failed to log payment event:', err.message)
  }
}

// A student's full name is personal information the Payments monitor only
// needs enough of to tell rows apart - shown as a first name and last
// initial (or the first few letters of a one-word name), never in full.
const maskName = (name) => {
  if (!name) return 'Unknown'
  const parts = name.trim().split(/\s+/)
  if (parts.length > 1) return `${parts[0]} ${parts[parts.length - 1][0]}.`
  return parts[0].length > 2 ? `${parts[0].slice(0, 2)}***` : parts[0]
}

// Owner/staff never see test data (orders, pre-orders, students, the
// calendar, notifications tied to any of them) - a sysadmin can opt in for
// themselves with ?includeTest=true, or turn on the "Show test data in the
// owner dashboard" switch to show it to every role (see PUT
// /api/admin/system/show-test-data). Reads the setting fresh every call, the
// same as isProviderEnabled/requireNotInMaintenance, so flipping the switch
// takes effect immediately.
const canIncludeTestData = async (req) => {
  if (req.user.role === 'sysadmin' && req.query.includeTest === 'true') return true
  const settings = await getSystemSettings(req)
  return !!settings.showTestData.enabled
}

// Called right after a new Ozow/Payflex payment attempt is inserted - once
// an order or student has any test attempt, it stays marked as test data
// (never auto-unmarked; only a sysadmin can unmark it by hand). A no-op
// when isTest is false, so call sites never need their own guard.
const markOrderTestIfNeeded = async (orderId, isTest) => {
  if (!isTest || !orderId) return
  await pool.query('UPDATE orders SET is_test = TRUE WHERE id = $1', [orderId])
}
const markStudentTestIfNeeded = async (studentId, isTest) => {
  if (!isTest || !studentId) return
  await pool.query('UPDATE students SET is_test = TRUE WHERE id = $1', [studentId])
}
const markPreorderTestIfNeeded = async (preorderId, isTest) => {
  if (!isTest || !preorderId) return
  await pool.query('UPDATE preorders SET is_test = TRUE WHERE id = $1', [preorderId])
}

// Run once at startup (see start() below) to mark any order/student that
// predates is_test existing at all. Ozow attempts carry their own is_test
// per row, so that part is exact; Payflex never has, so a Payflex-linked
// order/student is marked test only when this backend is *currently*
// pointed at the UAT/sandbox API - the best available signal, since there's
// no historical record of which mode was active when an older attempt was made.
const backfillTestData = async () => {
  try {
    await pool.query(`
      UPDATE orders o SET is_test = TRUE
      WHERE is_test = FALSE AND EXISTS (SELECT 1 FROM ozow_payments p WHERE p.order_id = o.id AND p.is_test = TRUE)
    `)
    await pool.query(`
      UPDATE students s SET is_test = TRUE
      WHERE is_test = FALSE AND EXISTS (SELECT 1 FROM ozow_payments p WHERE p.student_id = s.id AND p.is_test = TRUE)
    `)
    if (payflex.PAYFLEX_IS_TEST) {
      await pool.query(`
        UPDATE orders o SET is_test = TRUE
        WHERE is_test = FALSE AND EXISTS (SELECT 1 FROM payflex_payments p WHERE p.order_id = o.id)
      `)
      await pool.query(`
        UPDATE students s SET is_test = TRUE
        WHERE is_test = FALSE AND EXISTS (SELECT 1 FROM payflex_payments p WHERE p.student_id = s.id)
      `)
    }
  } catch (err) {
    console.error('Failed to backfill test data flags:', err.message)
  }
}

// Shared by the payments monitor and the system health overview - a payment
// attempt started or pending for over an hour is almost certainly never
// coming back.
const getStuckPaymentsCount = async () => {
  const result = await pool.query(
    `SELECT COUNT(*) FROM (
       SELECT status, created_at FROM ozow_payments WHERE status IN ('started', 'pending')
       UNION ALL
       SELECT status, created_at FROM payflex_payments WHERE status IN ('started', 'pending')
     ) stuck_candidates
     WHERE created_at < NOW() - INTERVAL '1 hour'`
  )
  return parseInt(result.rows[0].count)
}

// ── Auto-archive notifications older than 7 days ─────────────────────────────
const archiveOldNotifications = async () => {
  try {
    const result = await pool.query(
      `UPDATE notifications SET archived = TRUE
       WHERE archived = FALSE
       AND created_at < NOW() - INTERVAL '7 days'`
    )
    if (result.rowCount > 0) {
      console.log(`Archived ${result.rowCount} old notifications`)
    }
  } catch (err) {
    console.error('Archive error:', err.message)
  }
}

setInterval(archiveOldNotifications, 60 * 60 * 1000)

// ── Auto-archive orders older than 7 days ────────────────────────────────────
// A paid-but-unconfirmed order is never archived - Retha still has to pack
// it. It archives once it's confirmed and old enough, same as any other order.
const archiveOldOrders = async () => {
  try {
    const result = await pool.query(
      `UPDATE orders SET archived = TRUE, archived_at = NOW()
       WHERE archived = FALSE
       AND created_at < NOW() - INTERVAL '7 days'
       AND NOT (payment_status = 'paid' AND status <> 'confirmed')`
    )
    if (result.rowCount > 0) {
      console.log(`Archived ${result.rowCount} old orders`)
    }
  } catch (err) {
    console.error('Order archive error:', err.message)
  }
}

setInterval(archiveOldOrders, 60 * 60 * 1000)

// ── Error log cleanup ────────────────────────────────────────────────────────
setInterval(cleanupErrorLog, 24 * 60 * 60 * 1000)

// ── Session cleanup ──────────────────────────────────────────────────────────
setInterval(cleanupSessions, 24 * 60 * 60 * 1000)

// ── Security events: alerts + 90-day retention ───────────────────────────────
// Event-triggered alerts (username lockout, payment hash/signature
// mismatches) fire immediately where they happen; everything threshold-
// based (failed-login rate, repeat rate-limit IPs, server error rate,
// backups, SSL, disk) is only ever knowable by looking back over a window,
// so it's swept periodically here instead.
setInterval(() => checkSecurityAlerts(UPLOAD_DIR), 5 * 60 * 1000)
setInterval(cleanupSecurityEvents, 24 * 60 * 60 * 1000)

// ── Business reports: generate any still-missing snapshot once its period
// has ended (checked hourly - a snapshot itself never changes once saved,
// so there's no harm in a report appearing up to an hour after its period
// actually ends). See backend/src/reports/.
const runReportScheduler = async () => {
  try {
    await generateMissingSnapshots(pool, {
      notify: async (type, key) => {
        await addNotification('report', reportReadyTitle(type, key), 'View it on the Reports page.',
          { reportPeriodType: type, reportPeriodKey: key })
      },
    })
  } catch (err) {
    console.error('Report snapshot generation failed:', err.message)
  }
}
setInterval(runReportScheduler, 60 * 60 * 1000)

// ── Health check ──────────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', project: 'Lashes By Retha' })
})

// ── Auth ──────────────────────────────────────────────────────────────────────
// Login
app.post('/api/auth/login', loginIpLimiter, loginUsernameLimiter, async (req, res) => {
  const { username, password } = req.body
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' })
  }
  try {
    const result = await pool.query(
      `SELECT u.*, r.name as role_name FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.username = $1 AND u.is_active = TRUE`,
      [username]
    )
    if (result.rows.length === 0) {
      // Checked only to tell a security event apart - the response stays
      // identical either way, so a login attempt can never be used to
      // enumerate which usernames exist.
      const deactivated = await pool.query('SELECT 1 FROM users WHERE username = $1 AND is_active = FALSE', [username])
      if (deactivated.rows.length > 0) {
        await logSecurityEvent({
          type: 'login_deactivated', severity: SEVERITY.WARNING, ip: req.ip,
          identifier: username, route: 'POST /api/auth/login', details: 'Login attempt on a deactivated account',
        })
      } else {
        await logSecurityEvent({
          type: 'login_failed', severity: SEVERITY.INFO, ip: req.ip,
          identifier: username, route: 'POST /api/auth/login', details: 'Unknown username',
        })
      }
      return res.status(401).json({ error: 'Invalid username or password' })
    }
    const user = result.rows[0]
    const valid = await bcrypt.compare(password, user.password_hash)
    if (!valid) {
      await addAuditLog(user.id, user.username, 'LOGIN_FAILED', 'Invalid password', req.ip)
      await logSecurityEvent({
        type: 'login_failed', severity: SEVERITY.INFO, ip: req.ip,
        identifier: username, route: 'POST /api/auth/login', details: 'Invalid password',
      })
      return res.status(401).json({ error: 'Invalid username or password' })
    }

    // A successful login is a stronger signal than "don't count this
    // request" (skipSuccessfulRequests on the limiter already does that) -
    // it clears any failed attempts already on this username's counter.
    loginUsernameLimiter.resetKey(`user:${username.trim().toLowerCase()}`)

    const priorLogin = await pool.query(
      `SELECT 1 FROM audit_logs WHERE user_id = $1 AND action = 'LOGIN' LIMIT 1`, [user.id]
    )
    const priorFromThisIp = await pool.query(
      `SELECT 1 FROM audit_logs WHERE user_id = $1 AND action = 'LOGIN' AND ip_address = $2 LIMIT 1`,
      [user.id, req.ip]
    )
    if (priorLogin.rows.length > 0 && priorFromThisIp.rows.length === 0) {
      await logSecurityEvent({
        type: 'login_new_ip', severity: SEVERITY.WARNING, ip: req.ip,
        identifier: user.username, route: 'POST /api/auth/login', details: 'Successful login from a new IP',
      })
      await alertIfDue(
        `New IP for ${user.username}`,
        `"${user.username}" just logged in from an IP address (${req.ip}) they haven't used before.`
      )
    }

    const session = await createSession(user.id, req)
    // The JWT's own expiry is just an outer safety net, set well past the
    // max session age - the real enforcement is checkAndTouchSession()
    // against the sessions row on every request (see authenticate), which
    // can time out a session (idle or max-age) long before the JWT itself
    // would and returns the typed SESSION_EXPIRED code the frontend needs.
    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role_name, tokenVersion: user.token_version, sessionId: session.id },
      JWT_SECRET,
      { expiresIn: Math.ceil(sessionConfig.maxSessionMs / 1000) + 300 }
    )
    await addAuditLog(user.id, user.username, 'LOGIN', 'Successful login', req.ip)
    res.json({
      token,
      issuedAt: session.issued_at,
      user: {
        id: user.id,
        username: user.username,
        role: user.role_name,
        must_change_password: user.must_change_password,
      }
    })
  } catch (err) {
    res.status(500).json({ error: 'Login failed' })
    await logError('POST /api/auth/login', err, req)
  }
})

// Invalidates this one session server-side - does not touch the user's
// other sessions (e.g. another device), unlike logout-everywhere below.
app.post('/api/auth/logout', authenticate, async (req, res) => {
  try {
    await revokeSession(req.sessionId)
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to logout' })
    await logError('POST /api/auth/logout', err, req)
  }
})

// A lightweight, authenticated no-op the frontend calls on genuine user
// activity (throttled client-side) - authenticate() itself is what
// actually refreshes last_activity_at; this route just gives it
// something cheap to attach to that isn't tied to any particular feature.
app.post('/api/auth/activity', authenticate, (req, res) => {
  res.json({ success: true })
})

// Public - the frontend's idle-timeout/max-session-age timers read their
// configured values from here rather than hardcoding them, so changing
// the env vars alone (see README) is enough to retune both ends at once.
app.get('/api/auth/session-config', (req, res) => {
  res.json({
    idleTimeoutMinutes: sessionConfig.idleTimeoutMinutes,
    idleWarningSeconds: sessionConfig.idleWarningSeconds,
    maxSessionHours: sessionConfig.maxSessionHours,
    graceSeconds: sessionConfig.graceSeconds,
  })
})

// Get current user
app.get('/api/auth/me', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT u.id, u.username, u.email, u.must_change_password, r.name as role
       FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`,
      [req.user.id]
    )
    if (result.rows.length === 0) return res.status(404).json({ error: 'User not found' })
    res.json(result.rows[0])
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch user' })
  }
})

// Change password
app.post('/api/auth/change-password', authenticate, async (req, res) => {
  const { current_password, new_password } = req.body
  if (!new_password || new_password.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters' })
  }
  try {
    const result = await pool.query('SELECT * FROM users WHERE id = $1', [req.user.id])
    const user = result.rows[0]
    if (current_password) {
      const valid = await bcrypt.compare(current_password, user.password_hash)
      if (!valid) return res.status(401).json({ error: 'Current password is incorrect' })
    }
    const hash = await bcrypt.hash(new_password, 12)
    await pool.query(
      'UPDATE users SET password_hash = $1, must_change_password = FALSE WHERE id = $2',
      [hash, req.user.id]
    )
    await addAuditLog(req.user.id, req.user.username, 'PASSWORD_CHANGED', 'User changed their password', req.ip)
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to change password' })
  }
})

// Get all users (sysadmin and owner only)
app.get('/api/users', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT u.id, u.username, u.email, u.is_active, u.must_change_password,
              u.created_at, r.name as role
       FROM users u JOIN roles r ON r.id = u.role_id
       ORDER BY u.created_at DESC`
    )
    res.json(result.rows)
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch users' })
  }
})

// Create user (sysadmin: any role, owner: staff only)
app.post('/api/users', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { username, email, password, role_name } = req.body
  if (!username || !password || !role_name) {
    return res.status(400).json({ error: 'Username, password and role are required' })
  }
  // Owner can only create staff
  if (req.user.role === 'owner' && role_name !== 'staff') {
    return res.status(403).json({ error: 'Owners can only create staff users' })
  }
  try {
    const roleResult = await pool.query('SELECT id FROM roles WHERE name = $1', [role_name])
    if (roleResult.rows.length === 0) return res.status(400).json({ error: 'Invalid role' })
    const hash = await bcrypt.hash(password, 12)
    const result = await pool.query(
      `INSERT INTO users (username, email, password_hash, role_id, must_change_password, created_by)
       VALUES ($1, $2, $3, $4, TRUE, $5) RETURNING id, username, email`,
      [username, email || null, hash, roleResult.rows[0].id, req.user.id]
    )
    await addAuditLog(req.user.id, req.user.username, 'USER_CREATED',
      `Created user "${username}" with role "${role_name}"`, req.ip)
    res.status(201).json(result.rows[0])
  } catch (err) {
    if (err.code === '23505') return res.status(400).json({ error: 'Username already exists' })
    res.status(500).json({ error: 'Failed to create user' })
  }
})

// Update user (sysadmin only for role changes, owner can deactivate staff)
app.patch('/api/users/:id', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { is_active, role_name, email } = req.body
  const targetId = parseInt(req.params.id)
  try {
    let roleId = null
    if (role_name) {
      if (req.user.role !== 'sysadmin') {
        return res.status(403).json({ error: 'Only sysadmin can change roles' })
      }
      const roleResult = await pool.query('SELECT id FROM roles WHERE name = $1', [role_name])
      if (roleResult.rows.length === 0) return res.status(400).json({ error: 'Invalid role' })
      roleId = roleResult.rows[0].id
    }
    await pool.query(
      `UPDATE users SET
        is_active = COALESCE($1, is_active),
        role_id = COALESCE($2, role_id),
        email = COALESCE($3, email)
       WHERE id = $4`,
      [is_active, roleId, email, targetId]
    )
    await addAuditLog(req.user.id, req.user.username, 'USER_UPDATED',
      `Updated user id ${targetId}`, req.ip)
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to update user' })
  }
})

// Reset user password (sysadmin only)
app.post('/api/users/:id/reset-password', authenticate, requireRole('sysadmin'), async (req, res) => {
  const { new_password } = req.body
  if (!new_password || new_password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' })
  }
  try {
    const hash = await bcrypt.hash(new_password, 12)
    await pool.query(
      'UPDATE users SET password_hash = $1, must_change_password = TRUE WHERE id = $2',
      [hash, req.params.id]
    )
    await addAuditLog(req.user.id, req.user.username, 'PASSWORD_RESET',
      `Reset password for user id ${req.params.id}`, req.ip)
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to reset password' })
  }
})

// Logs a user out of every device/session at once by bumping token_version -
// authenticate rejects any token whose own tokenVersion claim no longer
// matches, so this takes effect on that user's very next request. Never
// touches must_change_password.
app.post('/api/admin/users/:id/logout-everywhere', authenticate, requireRole('sysadmin'), async (req, res) => {
  try {
    const result = await pool.query(
      'UPDATE users SET token_version = token_version + 1 WHERE id = $1 RETURNING username',
      [req.params.id]
    )
    if (result.rows.length === 0) return res.status(404).json({ error: 'User not found' })
    await revokeAllSessionsForUser(req.params.id)
    await addAuditLog(req.user.id, req.user.username, 'USER_LOGGED_OUT_EVERYWHERE',
      `Logged out all sessions for "${result.rows[0].username}"`, req.ip)
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to log out user' })
    await logError('POST /api/admin/users/:id/logout-everywhere', err, req)
  }
})

// Login Activity page: recent successful/failed logins, how many failed in
// the last 24 hours, and each user's most recent successful login - all
// read from audit_logs, which POST /api/auth/login already writes to.
app.get('/api/admin/login-activity', authenticate, requireRole('sysadmin'), async (req, res) => {
  try {
    const [recentResult, failedLast24hResult, byUserResult] = await Promise.all([
      pool.query(
        `SELECT id, user_id, username, action, ip_address, created_at FROM audit_logs
         WHERE action IN ('LOGIN', 'LOGIN_FAILED')
         ORDER BY created_at DESC LIMIT 100`
      ),
      pool.query(
        `SELECT COUNT(*) FROM audit_logs
         WHERE action = 'LOGIN_FAILED' AND created_at > NOW() - INTERVAL '24 hours'`
      ),
      pool.query(
        `SELECT u.id, u.username, u.is_active, r.name AS role,
                (SELECT MAX(created_at) FROM audit_logs a WHERE a.user_id = u.id AND a.action = 'LOGIN') AS last_login_at
         FROM users u JOIN roles r ON r.id = u.role_id
         ORDER BY u.username ASC`
      ),
    ])
    res.json({
      recentLogins: recentResult.rows.map(r => ({
        id: r.id, userId: r.user_id, username: r.username, action: r.action,
        ipAddress: r.ip_address, createdAt: r.created_at,
      })),
      failedLast24h: parseInt(failedLast24hResult.rows[0].count),
      lastLoginByUser: byUserResult.rows.map(r => ({
        id: r.id, username: r.username, role: r.role, isActive: r.is_active, lastLoginAt: r.last_login_at,
      })),
    })
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch login activity' })
    await logError('GET /api/admin/login-activity', err, req)
  }
})

// Get roles (sysadmin only)
app.get('/api/roles', authenticate, requireRole('sysadmin'), async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM roles ORDER BY id')
    res.json(result.rows)
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch roles' })
  }
})

// Get audit logs (sysadmin only)
app.get('/api/audit-logs', authenticate, requireRole('sysadmin'), async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1
    const limit = 50
    const offset = (page - 1) * limit
    const result = await pool.query(
      'SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT $1 OFFSET $2',
      [limit, offset]
    )
    const count = await pool.query('SELECT COUNT(*) FROM audit_logs')
    res.json({
      logs: result.rows,
      total: parseInt(count.rows[0].count),
      page,
      pages: Math.ceil(parseInt(count.rows[0].count) / limit)
    })
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch audit logs' })
  }
})

// ── Site settings ─────────────────────────────────────────────────────────────
// Lets owner/sysadmin edit the customer site's text (content) and colours/
// fonts (theme) from the admin dashboard, with undo via history. Content can
// be edited by owner and sysadmin; theme is sysadmin only, same split as the
// rest of this file's requireRole() calls.
const requireSiteSettingsRole = (req, res, next) => {
  if (!SITE_SETTINGS_KEYS.includes(req.params.key)) {
    return res.status(400).json({ error: 'Unknown settings key' })
  }
  if (!siteSettingsRolesForKey(req.params.key).includes(req.user.role)) {
    return res.status(403).json({ error: 'Insufficient permissions' })
  }
  next()
}

// Public: the customer site reads its own copy and theme from here.
app.get('/api/site-settings', async (req, res) => {
  try {
    const result = await pool.query('SELECT key, value FROM site_settings')
    const stored = Object.fromEntries(result.rows.map((r) => [r.key, r.value]))
    res.set('Cache-Control', 'public, max-age=60')
    res.json({
      content: fillMissingWithDefaults(stored.content, siteSettingsDefaults.content),
      theme: fillMissingWithDefaults(stored.theme, siteSettingsDefaults.theme),
    })
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch site settings' })
    await logError('GET /api/site-settings', err, req)
  }
})

// Public: the customer site checks this before showing the shop, so it can
// show a full-page maintenance screen instead with no flash of the shop.
app.get('/api/system/status', async (req, res) => {
  try {
    const settings = await readSystemSettings()
    res.set('Cache-Control', 'public, max-age=15')
    res.json({ maintenance: settings.maintenance, showTestData: settings.showTestData })
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch system status' })
    await logError('GET /api/system/status', err, req)
  }
})

// Called by backend/scripts/backup.sh on the server that hosts the database
// - no user login (the script has no user to log in as), just a shared
// token. Rejected outright if BACKUP_REPORT_TOKEN isn't set at all, so this
// route is simply unreachable until a sysadmin deliberately configures it.
app.post('/api/system/backups/report', async (req, res) => {
  if (!BACKUP_REPORT_TOKEN) return res.status(403).json({ error: 'Backup reporting is not configured' })
  const header = req.headers['authorization']
  const token = header && header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token || !timingSafeStringEqual(token, BACKUP_REPORT_TOKEN)) {
    return res.status(401).json({ error: 'Invalid token' })
  }
  const { startedAt, finishedAt, status, sizeBytes, location, message } = req.body || {}
  if (!startedAt || !['ok', 'failed'].includes(status)) {
    return res.status(400).json({ error: 'startedAt and a valid status (ok or failed) are required' })
  }
  try {
    await pool.query(
      `INSERT INTO backup_runs (started_at, finished_at, status, size_bytes, location, message)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [startedAt, finishedAt || null, status, sizeBytes || null, location || null, message || null]
    )
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to record backup run' })
    await logError('POST /api/system/backups/report', err, req)
  }
})

// Backups page (sysadmin only): the last 30 runs, when the last successful
// one was, and whether a warning banner should show (no successful backup
// within BACKUP_MAX_AGE_HOURS, or the most recent run failed outright).
app.get('/api/admin/backups', authenticate, requireRole('sysadmin'), async (req, res) => {
  try {
    const [runsResult, lastSuccessResult] = await Promise.all([
      pool.query('SELECT * FROM backup_runs ORDER BY started_at DESC LIMIT 30'),
      pool.query(`SELECT started_at FROM backup_runs WHERE status = 'ok' ORDER BY started_at DESC LIMIT 1`),
    ])
    const setUp = runsResult.rows.length > 0
    const lastSuccessAt = lastSuccessResult.rows[0]?.started_at || null
    const hoursSinceLastSuccess = lastSuccessAt ? (Date.now() - new Date(lastSuccessAt).getTime()) / (1000 * 60 * 60) : null
    const lastRunFailed = setUp && runsResult.rows[0].status === 'failed'
    const lastSuccessStale = hoursSinceLastSuccess === null || hoursSinceLastSuccess > BACKUP_MAX_AGE_HOURS
    res.json({
      setUp,
      runs: runsResult.rows.map(r => ({
        id: r.id, startedAt: r.started_at, finishedAt: r.finished_at, status: r.status,
        sizeBytes: r.size_bytes, location: r.location, message: r.message,
      })),
      lastSuccessAt,
      maxAgeHours: BACKUP_MAX_AGE_HOURS,
      warning: setUp && (lastRunFailed || lastSuccessStale),
    })
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch backup runs' })
    await logError('GET /api/admin/backups', err, req)
  }
})

// ── Security page (sysadmin only) ───────────────────────────────────────────
const SECURITY_EVENT_TYPES = [
  'rate_limit', 'login_failed', 'login_lockout', 'login_deactivated', 'login_new_ip',
  'deactivated_access', 'forbidden_admin_access',
  'payment_hash_mismatch', 'payment_site_code_mismatch', 'payment_status_api_failure', 'payment_callback_unmatched',
  'upload_rejected',
]
const FAILED_LOGIN_TYPES = ['login_failed', 'login_lockout', 'login_deactivated']
const PAYMENT_PROBLEM_TYPES = ['payment_hash_mismatch', 'payment_site_code_mismatch', 'payment_status_api_failure', 'payment_callback_unmatched']

app.get('/api/admin/security/summary', authenticate, requireRole('sysadmin'), async (req, res) => {
  const countSince = async (hours, typeList) => {
    const result = await pool.query(
      `SELECT COUNT(*) FROM security_events WHERE type = ANY($1) AND created_at > NOW() - INTERVAL '${hours} hours'`,
      [typeList]
    )
    return parseInt(result.rows[0].count, 10)
  }
  const countErrorsSince = async (hours) => {
    const result = await pool.query(
      `SELECT COUNT(*) FROM error_log WHERE status >= 500 AND created_at > NOW() - INTERVAL '${hours} hours'`
    )
    return parseInt(result.rows[0].count, 10)
  }
  try {
    const windows = [24, 24 * 7]
    const [h24, d7] = await Promise.all(windows.map(async (hours) => ({
      failedLogins: await countSince(hours, FAILED_LOGIN_TYPES),
      rateLimitHits: await countSince(hours, ['rate_limit']),
      paymentProblems: await countSince(hours, PAYMENT_PROBLEM_TYPES),
      rejectedUploads: await countSince(hours, ['upload_rejected']),
      serverErrors: await countErrorsSince(hours),
    })))
    res.json({ last24h: h24, last7d: d7 })
  } catch (err) {
    res.status(500).json({ error: 'Failed to load security summary' })
    await logError('GET /api/admin/security/summary', err, req)
  }
})

app.get('/api/admin/security/events', authenticate, requireRole('sysadmin'), async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1)
    const limit = 50
    const offset = (page - 1) * limit
    const conditions = []
    const params = []
    if (req.query.type && SECURITY_EVENT_TYPES.includes(req.query.type)) {
      params.push(req.query.type)
      conditions.push(`type = $${params.length}`)
    }
    if (req.query.severity && ['info', 'warning', 'critical'].includes(req.query.severity)) {
      params.push(req.query.severity)
      conditions.push(`severity = $${params.length}`)
    }
    if (req.query.start) {
      params.push(req.query.start)
      conditions.push(`created_at >= $${params.length}`)
    }
    if (req.query.end) {
      params.push(req.query.end)
      conditions.push(`created_at <= $${params.length}`)
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
    const [eventsResult, countResult] = await Promise.all([
      pool.query(
        `SELECT * FROM security_events ${where} ORDER BY created_at DESC LIMIT ${limit} OFFSET ${offset}`,
        params
      ),
      pool.query(`SELECT COUNT(*) FROM security_events ${where}`, params),
    ])
    const total = parseInt(countResult.rows[0].count, 10)
    res.json({
      events: eventsResult.rows.map(r => ({
        id: r.id, type: r.type, severity: r.severity, ip: r.ip,
        identifier: r.identifier, route: r.route, details: r.details, createdAt: r.created_at,
      })),
      total,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
    })
  } catch (err) {
    res.status(500).json({ error: 'Failed to load security events' })
    await logError('GET /api/admin/security/events', err, req)
  }
})

app.get('/api/admin/security/top-ips', authenticate, requireRole('sysadmin'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT ip, COUNT(*) AS count FROM security_events
       WHERE ip IS NOT NULL AND created_at > NOW() - INTERVAL '24 hours'
       GROUP BY ip ORDER BY count DESC LIMIT 10`
    )
    res.json(result.rows.map(r => ({ ip: r.ip, count: parseInt(r.count, 10) })))
  } catch (err) {
    res.status(500).json({ error: 'Failed to load top IPs' })
    await logError('GET /api/admin/security/top-ips', err, req)
  }
})

app.get('/api/admin/security/health', authenticate, requireRole('sysadmin'), async (req, res) => {
  try {
    const [disk, sslDaysRemaining, lastBackupResult] = await Promise.all([
      getDiskUsage(UPLOAD_DIR),
      getSslDaysRemaining(),
      pool.query('SELECT started_at, status FROM backup_runs ORDER BY started_at DESC LIMIT 1'),
    ])
    const lastBackup = lastBackupResult.rows[0] || null
    res.json({
      disk,
      uptimeSeconds: Math.round(process.uptime()),
      sslDaysRemaining,
      lastBackup: lastBackup ? { at: lastBackup.started_at, status: lastBackup.status } : null,
    })
  } catch (err) {
    res.status(500).json({ error: 'Failed to load server health' })
    await logError('GET /api/admin/security/health', err, req)
  }
})

// Alerts reuse the notifications table (type = 'security') rather than a
// separate table - see src/security/events.js's alertIfDue. Deliberately
// its own endpoints, not the owner/staff /api/notifications* ones: those
// explicitly exclude type = 'security' so a security alert never shows up
// in the owner/staff bell.
app.get('/api/admin/security/alerts', authenticate, requireRole('sysadmin'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT * FROM notifications WHERE type = 'security' ORDER BY created_at DESC LIMIT 100`
    )
    res.json(result.rows.map(r => ({
      id: r.id, title: r.title, message: r.message, read: r.read, createdAt: r.created_at,
    })))
  } catch (err) {
    res.status(500).json({ error: 'Failed to load security alerts' })
    await logError('GET /api/admin/security/alerts', err, req)
  }
})

app.get('/api/admin/security/alerts/unread-count', authenticate, requireRole('sysadmin'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT COUNT(*) FROM notifications WHERE type = 'security' AND read = FALSE`
    )
    res.json({ count: parseInt(result.rows[0].count, 10) })
  } catch {
    res.json({ count: 0 })
  }
})

app.patch('/api/admin/security/alerts/read-all', authenticate, requireRole('sysadmin'), async (req, res) => {
  try {
    await pool.query(`UPDATE notifications SET read = TRUE WHERE type = 'security'`)
    res.json({ success: true })
  } catch {
    res.status(500).json({ error: 'Failed to mark all alerts seen' })
  }
})

app.patch('/api/admin/security/alerts/:id/seen', authenticate, requireRole('sysadmin'), async (req, res) => {
  try {
    await pool.query(`UPDATE notifications SET read = TRUE WHERE id = $1 AND type = 'security'`, [req.params.id])
    res.json({ success: true })
  } catch {
    res.status(500).json({ error: 'Failed to mark alert seen' })
  }
})

app.put('/api/admin/site-settings/content', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT value FROM site_settings WHERE key = $1', ['content'])
    const current = rows[0] ? rows[0].value : siteSettingsDefaults.content
    const merged = validateAndMergeContent(current, req.body)
    await saveSiteSetting('content', merged, req.user.id)
    await addAuditLog(req.user.id, req.user.username, 'SITE_SETTINGS_UPDATED', 'Updated site content', req.ip)
    res.json(merged)
  } catch (err) {
    if (err instanceof SiteSettingsValidationError) {
      return res.status(400).json({ error: err.message, field: err.field })
    }
    res.status(500).json({ error: 'Failed to update site content' })
    await logError('PUT /api/admin/site-settings/content', err, req)
  }
})

// Lets the admin's content form build its character counters from the
// backend's own limits, instead of copying them into the frontend by hand.
app.get('/api/admin/site-settings/content/spec', authenticate, requireRole('sysadmin', 'owner'), (req, res) => {
  res.json(contentFieldSpec())
})

app.put('/api/admin/site-settings/theme', authenticate, requireRole('sysadmin'), async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT value FROM site_settings WHERE key = $1', ['theme'])
    const current = rows[0] ? rows[0].value : siteSettingsDefaults.theme
    const merged = validateAndMergeTheme(current, req.body)
    await saveSiteSetting('theme', merged, req.user.id)
    await addAuditLog(req.user.id, req.user.username, 'SITE_SETTINGS_UPDATED', 'Updated site theme', req.ip)
    res.json(merged)
  } catch (err) {
    if (err instanceof SiteSettingsValidationError) {
      return res.status(400).json({ error: err.message, field: err.field })
    }
    res.status(500).json({ error: 'Failed to update site theme' })
    await logError('PUT /api/admin/site-settings/theme', err, req)
  }
})

app.get('/api/admin/site-settings/:key/history', authenticate, requireSiteSettingsRole, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT h.id, h.value, h.saved_at, u.username AS saved_by
       FROM site_settings_history h
       LEFT JOIN users u ON u.id = h.saved_by
       WHERE h.key = $1
       ORDER BY h.saved_at DESC
       LIMIT 10`,
      [req.params.key]
    )
    res.json(result.rows)
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch site settings history' })
    await logError('GET /api/admin/site-settings/:key/history', err, req)
  }
})

app.post('/api/admin/site-settings/:key/restore/:historyId', authenticate, requireSiteSettingsRole, async (req, res) => {
  const { key, historyId } = req.params
  try {
    const { rows } = await pool.query(
      'SELECT value FROM site_settings_history WHERE id = $1 AND key = $2',
      [historyId, key]
    )
    if (rows.length === 0) return res.status(404).json({ error: 'History entry not found' })
    await saveSiteSetting(key, rows[0].value, req.user.id)
    await addAuditLog(req.user.id, req.user.username, 'SITE_SETTINGS_RESTORED',
      `Restored ${key} from history #${historyId}`, req.ip)
    res.json({ success: true, value: rows[0].value })
  } catch (err) {
    res.status(500).json({ error: 'Failed to restore site settings' })
    await logError('POST /api/admin/site-settings/:key/restore/:historyId', err, req)
  }
})

app.post('/api/admin/site-settings/:key/reset', authenticate, requireSiteSettingsRole, async (req, res) => {
  const { key } = req.params
  try {
    await saveSiteSetting(key, siteSettingsDefaults[key], req.user.id)
    await addAuditLog(req.user.id, req.user.username, 'SITE_SETTINGS_RESET', `Reset ${key} to defaults`, req.ip)
    res.json({ success: true, value: siteSettingsDefaults[key] })
  } catch (err) {
    res.status(500).json({ error: 'Failed to reset site settings' })
    await logError('POST /api/admin/site-settings/:key/reset', err, req)
  }
})

// ── System controls (sysadmin only) ──────────────────────────────────────────
app.get('/api/admin/system/settings', authenticate, requireRole('sysadmin'), async (req, res) => {
  try {
    const settings = await readSystemSettings()
    res.json({
      maintenance: settings.maintenance,
      payments: {
        ozow: { enabled: settings.payments.ozowEnabled, configured: ozow.isOzowConfigured, isTest: ozow.OZOW_IS_TEST },
        payflex: { enabled: settings.payments.payflexEnabled, configured: payflex.isPayflexConfigured, isTest: payflex.PAYFLEX_IS_TEST },
      },
      preorders: settings.preorders,
      showTestData: settings.showTestData,
    })
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch system settings' })
    await logError('GET /api/admin/system/settings', err, req)
  }
})

app.put('/api/admin/system/maintenance', authenticate, requireRole('sysadmin'), async (req, res) => {
  const { enabled, message } = req.body
  if (typeof enabled !== 'boolean') {
    return res.status(400).json({ error: 'enabled must be true or false' })
  }
  const trimmedMessage = typeof message === 'string' ? message.trim() : ''
  if (!trimmedMessage) {
    return res.status(400).json({ error: 'A maintenance message is required' })
  }
  if (/[<>]/.test(trimmedMessage)) {
    return res.status(400).json({ error: 'Message must be plain text - HTML is not allowed' })
  }
  if (trimmedMessage.length > 200) {
    return res.status(400).json({ error: 'Message must be 200 characters or fewer' })
  }
  try {
    const value = { enabled, message: trimmedMessage }
    await saveSystemSetting('maintenance', value, req.user.id)
    await addAuditLog(req.user.id, req.user.username, 'MAINTENANCE_MODE_CHANGED',
      `Maintenance mode turned ${enabled ? 'ON' : 'OFF'}`, req.ip)
    res.json(value)
  } catch (err) {
    res.status(500).json({ error: 'Failed to update maintenance settings' })
    await logError('PUT /api/admin/system/maintenance', err, req)
  }
})

app.put('/api/admin/system/payments', authenticate, requireRole('sysadmin'), async (req, res) => {
  const { ozowEnabled, payflexEnabled } = req.body
  if (typeof ozowEnabled !== 'boolean' || typeof payflexEnabled !== 'boolean') {
    return res.status(400).json({ error: 'ozowEnabled and payflexEnabled must be true or false' })
  }
  try {
    const value = { ozowEnabled, payflexEnabled }
    await saveSystemSetting('payments', value, req.user.id)
    await addAuditLog(req.user.id, req.user.username, 'PAYMENT_SWITCHES_CHANGED',
      `Ozow ${ozowEnabled ? 'ON' : 'OFF'}, Payflex ${payflexEnabled ? 'ON' : 'OFF'}`, req.ip)
    res.json(value)
  } catch (err) {
    res.status(500).json({ error: 'Failed to update payment switches' })
    await logError('PUT /api/admin/system/payments', err, req)
  }
})

// Sysadmin only - shows test orders/pre-orders/students/notifications in
// every owner and staff view too, for testing on the live site without a
// separate account. See canIncludeTestData.
app.put('/api/admin/system/show-test-data', authenticate, requireRole('sysadmin'), async (req, res) => {
  const { enabled } = req.body
  if (typeof enabled !== 'boolean') {
    return res.status(400).json({ error: 'enabled must be true or false' })
  }
  try {
    const value = { enabled }
    await saveSystemSetting('showTestData', value, req.user.id)
    await addAuditLog(req.user.id, req.user.username, 'SHOW_TEST_DATA_CHANGED',
      `Show test data in the owner dashboard turned ${enabled ? 'ON' : 'OFF'}`, req.ip)
    res.json(value)
  } catch (err) {
    res.status(500).json({ error: 'Failed to update the show-test-data setting' })
    await logError('PUT /api/admin/system/show-test-data', err, req)
  }
})

// Public - the customer site and the product editor's "ready in X to Y
// days" note both need the current lead time, with no login required.
app.get('/api/preorder-settings', async (req, res) => {
  try {
    const settings = await readSystemSettings()
    res.json(settings.preorders)
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch pre-order settings' })
    await logError('GET /api/preorder-settings', err, req)
  }
})

// Owner and sysadmin (not sysadmin-only, unlike maintenance/payments) - see
// the "Pre-order settings" box on the Pre-orders page.
app.put('/api/admin/system/preorders', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { minDays, maxDays } = req.body
  const min = parseInt(minDays)
  const max = parseInt(maxDays)
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || min > 120 || max < 1 || max > 120) {
    return res.status(400).json({ error: 'Lead time must be between 1 and 120 days' })
  }
  if (min > max) {
    return res.status(400).json({ error: 'Minimum days cannot be more than maximum days' })
  }
  try {
    const value = { minDays: min, maxDays: max }
    await saveSystemSetting('preorders', value, req.user.id)
    await addAuditLog(req.user.id, req.user.username, 'PREORDER_SETTINGS_CHANGED',
      `Pre-order lead time set to ${min}-${max} days`, req.ip)
    res.json(value)
  } catch (err) {
    res.status(500).json({ error: 'Failed to update pre-order settings' })
    await logError('PUT /api/admin/system/preorders', err, req)
  }
})

// ── Business details & message templates ────────────────────────────────────
// Public - previously hardcoded in customer-site's EFT screen. Deliberately
// returns ONLY the four fields that screen displays, never the reminder
// timing or anything else from systemSettings.messaging - those are
// internal and have no reason to be world-readable. Message templates
// (which also need {business_name}) are built server-side or by an
// authenticated admin, so they read the fuller GET /api/admin/system/
// messaging below instead.
app.get('/api/business-details', async (req, res) => {
  try {
    const settings = await readSystemSettings()
    const { bankName, accountName, accountNumber, proofOfPaymentNumber } = settings.messaging
    res.json({ bankName, accountName, accountNumber, proofOfPaymentNumber })
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch business details' })
    await logError('GET /api/business-details', err, req)
  }
})

// The full settings object, for authenticated admin use only: the Settings
// page's own edit form (owner), and building {business_name}/{bank_details}/
// {pop_number} for message templates and reminders (any role, since staff
// can send messages too - same split as GET /api/message-templates below).
app.get('/api/admin/system/messaging', authenticate, async (req, res) => {
  try {
    const settings = await readSystemSettings()
    res.json(settings.messaging)
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch business details' })
    await logError('GET /api/admin/system/messaging', err, req)
  }
})

// Owner and sysadmin, like pre-order settings above - this is a business
// detail (banking info, reminder timing), not a system-administration one.
// Changes to the banking/WhatsApp fields are audit-logged with their old
// and new values (user and timestamp come from addAuditLog itself), and an
// account number change also raises a notification - money going to the
// wrong account is the one mistake here that's actually dangerous.
app.put('/api/admin/system/messaging', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { businessName, bankName, accountName, accountNumber, proofOfPaymentNumber, paymentReminderDays, certificateWarningDays, reminderSnoozeDays } = req.body
  const trimOrNull = (value) => String(value || '').trim() || null
  const businessNameTrimmed = trimOrNull(businessName)
  const bankNameTrimmed = trimOrNull(bankName)
  const accountNameTrimmed = trimOrNull(accountName)
  const accountNumberTrimmed = trimOrNull(accountNumber)
  const proofOfPaymentTrimmed = trimOrNull(proofOfPaymentNumber)
  if (!businessNameTrimmed || !bankNameTrimmed || !accountNameTrimmed || !accountNumberTrimmed || !proofOfPaymentTrimmed) {
    return res.status(400).json({ error: 'Business name, bank name, account name, account number and proof-of-payment number are all required' })
  }
  const paymentDays = parseInt(paymentReminderDays)
  const certDays = parseInt(certificateWarningDays)
  const snoozeDays = parseInt(reminderSnoozeDays)
  if (!Number.isInteger(paymentDays) || paymentDays < 0 || paymentDays > 60) {
    return res.status(400).json({ error: 'Payment reminder days must be between 0 and 60' })
  }
  if (!Number.isInteger(certDays) || certDays < 0 || certDays > 60) {
    return res.status(400).json({ error: 'Certificate warning days must be between 0 and 60' })
  }
  if (!Number.isInteger(snoozeDays) || snoozeDays < 1 || snoozeDays > 30) {
    return res.status(400).json({ error: 'Reminder snooze gap must be between 1 and 30 days' })
  }
  try {
    const previous = (await readSystemSettings()).messaging
    const value = {
      businessName: businessNameTrimmed,
      bankName: bankNameTrimmed,
      accountName: accountNameTrimmed,
      accountNumber: accountNumberTrimmed,
      proofOfPaymentNumber: proofOfPaymentTrimmed,
      paymentReminderDays: paymentDays,
      certificateWarningDays: certDays,
      reminderSnoozeDays: snoozeDays,
    }
    await saveSystemSetting('messaging', value, req.user.id)

    const sensitiveChanges = []
    if (bankNameTrimmed !== previous.bankName) sensitiveChanges.push(`Bank name: "${previous.bankName}" -> "${bankNameTrimmed}"`)
    if (accountNumberTrimmed !== previous.accountNumber) sensitiveChanges.push(`Account number: "${previous.accountNumber}" -> "${accountNumberTrimmed}"`)
    if (proofOfPaymentTrimmed !== previous.proofOfPaymentNumber) sensitiveChanges.push(`WhatsApp number: "${previous.proofOfPaymentNumber}" -> "${proofOfPaymentTrimmed}"`)
    const details = sensitiveChanges.length > 0
      ? `Business details updated - ${sensitiveChanges.join('; ')}`
      : 'Business details/reminder settings updated'
    await addAuditLog(req.user.id, req.user.username, 'MESSAGING_SETTINGS_CHANGED', details, req.ip)

    if (accountNumberTrimmed !== previous.accountNumber) {
      await addNotification('system', 'Payment account number changed',
        `The payment account number was changed from ${previous.accountNumber} to ${accountNumberTrimmed} by ${req.user.username}.`)
    }

    res.json(value)
  } catch (err) {
    res.status(500).json({ error: 'Failed to update business details' })
    await logError('PUT /api/admin/system/messaging', err, req)
  }
})

// Any authenticated role can read templates (needed to use the Message
// Customer panel) - only owner/sysadmin can edit or reset one.
app.get('/api/message-templates', authenticate, async (req, res) => {
  try {
    res.json(await listTemplates())
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch message templates' })
    await logError('GET /api/message-templates', err, req)
  }
})

app.put('/api/message-templates/:id', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { id } = req.params
  const { body, emailSubject } = req.body
  const existing = await getTemplate(id).catch(() => null)
  if (!existing) return res.status(404).json({ error: 'Unknown template' })
  if (!body || !String(body).trim()) return res.status(400).json({ error: 'Message text is required' })
  if (!emailSubject || !String(emailSubject).trim()) return res.status(400).json({ error: 'Email subject is required' })
  try {
    await saveTemplateOverride(id, { body: body.trim(), emailSubject: emailSubject.trim() }, req.user.id)
    const unknownInBody = findUnknownPlaceholders(body)
    const unknownInSubject = findUnknownPlaceholders(emailSubject)
    const unknownPlaceholders = [...new Set([...unknownInBody, ...unknownInSubject])]
    res.json({
      ...(await getTemplate(id)),
      warning: unknownPlaceholders.length > 0
        ? `Unknown placeholder${unknownPlaceholders.length > 1 ? 's' : ''}: ${unknownPlaceholders.map((p) => `{${p}}`).join(', ')} - will show as blank, never as sent text.`
        : null,
    })
  } catch (err) {
    res.status(500).json({ error: 'Failed to save template' })
    await logError('PUT /api/message-templates/:id', err, req)
  }
})

app.delete('/api/message-templates/:id', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { id } = req.params
  const existing = await getTemplate(id).catch(() => null)
  if (!existing) return res.status(404).json({ error: 'Unknown template' })
  try {
    await resetTemplate(id)
    res.json(await getTemplate(id))
  } catch (err) {
    res.status(500).json({ error: 'Failed to reset template' })
    await logError('DELETE /api/message-templates/:id', err, req)
  }
})

// ── Dashboard reminders ──────────────────────────────────────────────────────
// Owner-only in the UI (financial, like the balance figures already
// hidden from staff elsewhere on the Dashboard) - sysadmin keeps API
// access for consistency, same as the rest of this section.
app.get('/api/admin/reminders', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  try {
    const settings = await readSystemSettings()
    const result = await pool.query(`
      SELECT s.*, c.name AS course_name, c.price AS course_price, c.duration_days AS course_duration_days
      FROM students s
      LEFT JOIN courses c ON c.id = s.class_id
      WHERE s.status IN ('awaiting_payment', 'active') AND s.is_test = FALSE
    `)
    const reminders = []
    const missingCourseDates = []
    const typeOrder = { overdue: 0, certificate: 1, payment: 2 }
    for (const row of result.rows) {
      const course = row.course_name ? { price: row.course_price, duration_days: row.course_duration_days } : null
      if (!row.end_date) {
        missingCourseDates.push({ studentId: row.id, studentName: row.name, classId: row.class_id, courseName: row.course_name })
        continue
      }
      const reminder = selectReminder(row, course, settings.messaging)
      if (!reminder) continue
      reminders.push({
        studentId: row.id,
        studentName: row.name,
        whatsapp: row.whatsapp,
        email: row.email,
        courseName: row.course_name,
        courseDurationDays: row.course_duration_days,
        coursePrice: course ? parseFloat(course.price) : null,
        amountPaid: parseFloat(row.amount_paid) || 0,
        endDate: row.end_date,
        ...reminder,
      })
    }
    reminders.sort((a, b) => typeOrder[a.type] - typeOrder[b.type])
    res.json({ reminders, missingCourseDates })
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch reminders' })
    await logError('GET /api/admin/reminders', err, req)
  }
})

// Marks a reminder as handled - called when the owner sends one on
// WhatsApp, or dismisses it with "Done". Stores only this minimal marker
// (never a message history, out of scope here) so the same reminder
// doesn't resurface until it's stale again or its type changes.
app.patch('/api/admin/students/:id/reminder', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { type } = req.body
  if (!['payment', 'certificate', 'overdue'].includes(type)) {
    return res.status(400).json({ error: 'type must be "payment", "certificate" or "overdue"' })
  }
  try {
    const result = await pool.query(
      'UPDATE students SET last_reminded_at = NOW(), last_reminder_type = $1 WHERE id = $2 RETURNING id',
      [type, req.params.id]
    )
    if (result.rows.length === 0) return res.status(404).json({ error: 'Student not found' })
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to update reminder' })
    await logError('PATCH /api/admin/students/:id/reminder', err, req)
  }
})

// ── Payments monitor (sysadmin only) ─────────────────────────────────────────
// A payment row belongs to either an order (shown as its order number, never
// sensitive) or a training enrolment (shown as a masked student name - see
// maskName). Never exposes anything that would let an amount be hand-edited
// from here - "Check again" only ever re-runs the real reconcile functions.
const formatPaymentRow = (row) => ({
  id: row.id,
  provider: row.provider,
  purpose: row.purpose,
  identifier: row.order_id
    ? `Order #${row.order_id}`
    : row.preorder_id ? `Pre-order #${row.preorder_id} (${maskName(row.preorder_customer_name)})` : maskName(row.student_name),
  orderId: row.order_id,
  studentId: row.student_id,
  preorderId: row.preorder_id,
  amount: parseFloat(row.amount),
  status: row.status,
  isTest: row.is_test,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  stuck: ['started', 'pending'].includes(row.status) &&
    (Date.now() - new Date(row.created_at).getTime()) > 60 * 60 * 1000,
})

app.get('/api/admin/payments', authenticate, requireRole('sysadmin'), async (req, res) => {
  try {
    const provider = ['ozow', 'payflex'].includes(req.query.provider) ? req.query.provider : null
    const status = ['started', 'pending', 'paid', 'failed', 'cancelled'].includes(req.query.status) ? req.query.status : null
    const mode = ['test', 'live'].includes(req.query.mode) ? req.query.mode === 'test' : null
    const days = ['7', '30'].includes(req.query.days) ? parseInt(req.query.days) : null
    const since = days ? new Date(Date.now() - days * 24 * 60 * 60 * 1000) : null

    const result = await pool.query(
      `SELECT * FROM (
         SELECT 'ozow' AS provider, p.id, p.order_id, p.student_id, p.preorder_id, p.purpose, p.amount, p.status, p.is_test,
                p.created_at, p.updated_at, s.name AS student_name, pre.customer_name AS preorder_customer_name
         FROM ozow_payments p
         LEFT JOIN students s ON s.id = p.student_id
         LEFT JOIN preorders pre ON pre.id = p.preorder_id
         UNION ALL
         SELECT 'payflex' AS provider, p.id, p.order_id, p.student_id, NULL::integer AS preorder_id, p.purpose, p.amount, p.status,
                $1::boolean AS is_test, p.created_at, p.updated_at, s.name AS student_name, NULL::text AS preorder_customer_name
         FROM payflex_payments p
         LEFT JOIN students s ON s.id = p.student_id
       ) combined
       WHERE ($2::text IS NULL OR combined.provider = $2)
         AND ($3::text IS NULL OR combined.status = $3)
         AND ($4::boolean IS NULL OR combined.is_test = $4)
         AND ($5::timestamptz IS NULL OR combined.created_at >= $5)
       ORDER BY combined.created_at DESC
       LIMIT 100`,
      [payflex.PAYFLEX_IS_TEST, provider, status, mode, since]
    )

    const stuckCount = await getStuckPaymentsCount()

    const confirmationResult = await pool.query(
      `SELECT provider, MAX(created_at) AS last_at FROM payment_events
       WHERE reason IN ('notify_received', 'callback_received')
       GROUP BY provider`
    )
    const lastConfirmation = Object.fromEntries(confirmationResult.rows.map(r => [r.provider, r.last_at]))

    res.json({
      summary: {
        stuckCount,
        lastOzowNotifyAt: lastConfirmation.ozow || null,
        lastPayflexCallbackAt: lastConfirmation.payflex || null,
      },
      payments: result.rows.map(formatPaymentRow),
    })
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch payments' })
    await logError('GET /api/admin/payments', err, req)
  }
})

app.post('/api/admin/payments/:provider/:id/recheck', authenticate, requireRole('sysadmin'), async (req, res) => {
  const { provider, id } = req.params
  if (!['ozow', 'payflex'].includes(provider)) {
    return res.status(400).json({ error: 'Unknown provider' })
  }
  try {
    const table = provider === 'ozow' ? 'ozow_payments' : 'payflex_payments'
    const result = await pool.query(`SELECT * FROM ${table} WHERE id = $1`, [id])
    const payment = result.rows[0]
    if (!payment) return res.status(404).json({ error: 'Payment not found' })

    if (provider === 'ozow') {
      await ozow.reconcileOzowPayment(payment.transaction_reference)
    } else {
      await payflex.reconcilePayflexPayment(payment.merchant_reference)
    }

    const refreshedResult = await pool.query(
      provider === 'ozow'
        ? `SELECT p.*, s.name AS student_name, pre.customer_name AS preorder_customer_name
           FROM ozow_payments p
           LEFT JOIN students s ON s.id = p.student_id
           LEFT JOIN preorders pre ON pre.id = p.preorder_id
           WHERE p.id = $1`
        : `SELECT p.*, s.name AS student_name, NULL::text AS preorder_customer_name
           FROM payflex_payments p
           LEFT JOIN students s ON s.id = p.student_id
           WHERE p.id = $1`,
      [id]
    )
    const refreshed = refreshedResult.rows[0]
    await addAuditLog(req.user.id, req.user.username, 'PAYMENT_RECHECKED',
      `Rechecked ${provider} payment id ${id}`, req.ip)
    res.json(formatPaymentRow({
      ...refreshed,
      provider,
      is_test: provider === 'ozow' ? refreshed.is_test : payflex.PAYFLEX_IS_TEST,
    }))
  } catch (err) {
    res.status(500).json({ error: 'Failed to recheck payment' })
    await logError('POST /api/admin/payments/:provider/:id/recheck', err, req)
  }
})

app.get('/api/admin/payment-events', authenticate, requireRole('sysadmin'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, provider, reason, reference, created_at FROM payment_events
       WHERE reason IN ('site_code_mismatch', 'hash_mismatch', 'unmatched_callback')
       ORDER BY created_at DESC
       LIMIT 50`
    )
    res.json(result.rows)
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch payment events' })
    await logError('GET /api/admin/payment-events', err, req)
  }
})

// ── System health (sysadmin only) ────────────────────────────────────────────
app.get('/api/admin/system/health', authenticate, requireRole('sysadmin'), async (req, res) => {
  const FREE_PLAN_DB_LIMIT_BYTES = 1024 * 1024 * 1024 // Render's free Postgres plan

  const database = { reachable: false, responseTimeMs: null, sizeBytes: null, sizePercent: null, rowCounts: {} }
  try {
    const startedAt = Date.now()
    await pool.query('SELECT 1')
    database.reachable = true
    database.responseTimeMs = Date.now() - startedAt

    const [sizeResult, orders, students, products, users, ozowPayments, payflexPayments] = await Promise.all([
      pool.query('SELECT pg_database_size(current_database()) AS size'),
      pool.query('SELECT COUNT(*) FROM orders'),
      pool.query('SELECT COUNT(*) FROM students'),
      pool.query('SELECT COUNT(*) FROM products'),
      pool.query('SELECT COUNT(*) FROM users'),
      pool.query('SELECT COUNT(*) FROM ozow_payments'),
      pool.query('SELECT COUNT(*) FROM payflex_payments'),
    ])
    const sizeBytes = parseInt(sizeResult.rows[0].size)
    database.sizeBytes = sizeBytes
    database.sizePercent = Math.round((sizeBytes / FREE_PLAN_DB_LIMIT_BYTES) * 1000) / 10
    database.rowCounts = {
      orders: parseInt(orders.rows[0].count),
      students: parseInt(students.rows[0].count),
      products: parseInt(products.rows[0].count),
      users: parseInt(users.rows[0].count),
      ozowPayments: parseInt(ozowPayments.rows[0].count),
      payflexPayments: parseInt(payflexPayments.rows[0].count),
    }
  } catch (err) {
    await logError('GET /api/admin/system/health', err, req)
  }

  let stuckCount = 0
  try {
    stuckCount = await getStuckPaymentsCount()
  } catch (err) {
    await logError('GET /api/admin/system/health', err, req)
  }

  let errorsLast24h = 0
  try {
    const result = await pool.query(`SELECT COUNT(*) FROM error_log WHERE created_at > NOW() - INTERVAL '24 hours'`)
    errorsLast24h = parseInt(result.rows[0].count)
  } catch (err) {
    await logError('GET /api/admin/system/health', err, req)
  }

  let settings = systemSettingsDefaults
  try {
    settings = await readSystemSettings()
  } catch (err) {
    await logError('GET /api/admin/system/health', err, req)
  }

  const warnings = []
  if (!database.reachable) warnings.push('Database is not reachable.')
  if (database.sizePercent !== null && database.sizePercent > 80) warnings.push('Database is over 80% of the free-plan limit.')
  if (stuckCount > 0) warnings.push(`${stuckCount} payment attempt${stuckCount === 1 ? '' : 's'} stuck for over an hour.`)
  if (errorsLast24h > 0) warnings.push(`${errorsLast24h} error${errorsLast24h === 1 ? '' : 's'} in the last 24 hours.`)

  const memory = process.memoryUsage()
  res.json({
    status: warnings.length === 0 ? 'ok' : 'warning',
    warnings,
    backend: {
      uptimeSeconds: Math.round(process.uptime()),
      nodeVersion: process.version,
      memory: {
        rssMb: Math.round(memory.rss / 1024 / 1024),
        heapUsedMb: Math.round(memory.heapUsed / 1024 / 1024),
        heapTotalMb: Math.round(memory.heapTotal / 1024 / 1024),
      },
      version: GIT_COMMIT,
    },
    database,
    stuckPayments: stuckCount,
    errorsLast24h,
    services: {
      ozow: { configured: ozow.isOzowConfigured, isTest: ozow.OZOW_IS_TEST },
      payflex: { configured: payflex.isPayflexConfigured, isTest: payflex.PAYFLEX_IS_TEST },
    },
    systemSettings: {
      maintenance: { enabled: settings.maintenance.enabled },
      payments: { ozowEnabled: settings.payments.ozowEnabled, payflexEnabled: settings.payments.payflexEnabled },
    },
  })
})

// ── Error log (sysadmin only) ─────────────────────────────────────────────────
// Identical rows (same context/message/route/method/status) are grouped with
// a count, newest group first, rather than listing every occurrence - a
// single recurring bug otherwise buries everything else on the page.
app.get('/api/admin/errors', authenticate, requireRole('sysadmin'), async (req, res) => {
  try {
    const onlyUnresolved = req.query.resolved === 'all' ? null : true
    const days = ['1', '7', '30'].includes(req.query.days) ? parseInt(req.query.days) : null
    const since = days ? new Date(Date.now() - days * 24 * 60 * 60 * 1000) : null

    const result = await pool.query(
      `SELECT context, message, route, method, status,
              COUNT(*) AS count, MAX(created_at) AS last_seen, MIN(created_at) AS first_seen,
              array_agg(id ORDER BY created_at DESC) AS ids
       FROM error_log
       WHERE ($1::boolean IS NULL OR resolved_at IS NULL)
         AND ($2::timestamptz IS NULL OR created_at >= $2)
       GROUP BY context, message, route, method, status
       ORDER BY last_seen DESC
       LIMIT 200`,
      [onlyUnresolved, since]
    )
    res.json(result.rows.map(r => ({
      context: r.context,
      message: r.message,
      route: r.route,
      method: r.method,
      status: r.status,
      count: parseInt(r.count),
      lastSeen: r.last_seen,
      firstSeen: r.first_seen,
      ids: r.ids,
    })))
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch error log' })
    await logError('GET /api/admin/errors', err, req)
  }
})

// Resolves one or many rows at once - the UI's single "Mark resolved" button
// just sends a one-element array.
app.post('/api/admin/errors/resolve', authenticate, requireRole('sysadmin'), async (req, res) => {
  const { ids } = req.body
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every(id => Number.isInteger(id))) {
    return res.status(400).json({ error: 'ids must be a non-empty array of integers' })
  }
  try {
    await pool.query('UPDATE error_log SET resolved_at = NOW() WHERE id = ANY($1) AND resolved_at IS NULL', [ids])
    await addAuditLog(req.user.id, req.user.username, 'ERROR_LOG_RESOLVED', `Resolved ${ids.length} error log row(s)`, req.ip)
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to resolve errors' })
    await logError('POST /api/admin/errors/resolve', err, req)
  }
})

// ── Test data (sysadmin only) ────────────────────────────────────────────────
app.patch('/api/admin/orders/:id/test-flag', authenticate, requireRole('sysadmin'), async (req, res) => {
  const { isTest } = req.body
  if (typeof isTest !== 'boolean') return res.status(400).json({ error: 'isTest must be true or false' })
  try {
    const result = await pool.query('UPDATE orders SET is_test = $1 WHERE id = $2 RETURNING id', [isTest, req.params.id])
    if (result.rows.length === 0) return res.status(404).json({ error: 'Order not found' })
    await addAuditLog(req.user.id, req.user.username, 'ORDER_TEST_FLAG_CHANGED',
      `Order #${req.params.id} marked as ${isTest ? 'test' : 'real'} data`, req.ip)
    res.json({ success: true, isTest })
  } catch (err) {
    res.status(500).json({ error: 'Failed to update order' })
    await logError('PATCH /api/admin/orders/:id/test-flag', err, req)
  }
})

app.patch('/api/admin/students/:id/test-flag', authenticate, requireRole('sysadmin'), async (req, res) => {
  const { isTest } = req.body
  if (typeof isTest !== 'boolean') return res.status(400).json({ error: 'isTest must be true or false' })
  try {
    const result = await pool.query('UPDATE students SET is_test = $1 WHERE id = $2 RETURNING id', [isTest, req.params.id])
    if (result.rows.length === 0) return res.status(404).json({ error: 'Student not found' })
    await addAuditLog(req.user.id, req.user.username, 'STUDENT_TEST_FLAG_CHANGED',
      `Student #${req.params.id} marked as ${isTest ? 'test' : 'real'} data`, req.ip)
    res.json({ success: true, isTest })
  } catch (err) {
    res.status(500).json({ error: 'Failed to update student' })
    await logError('PATCH /api/admin/students/:id/test-flag', err, req)
  }
})

app.get('/api/admin/test-data', authenticate, requireRole('sysadmin'), async (req, res) => {
  try {
    const ordersResult = await pool.query(
      `SELECT o.*, (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id) AS item_count
       FROM orders o WHERE o.is_test = TRUE ORDER BY o.created_at DESC`
    )
    const studentsResult = await pool.query(
      `SELECT s.*, c.name AS course_name FROM students s LEFT JOIN courses c ON c.id = s.class_id
       WHERE s.is_test = TRUE ORDER BY s.enrolled_at DESC`
    )
    const preordersResult = await pool.query(
      `SELECT pre.*, prod.name AS product_name FROM preorders pre JOIN products prod ON prod.id = pre.product_id
       WHERE pre.is_test = TRUE ORDER BY pre.created_at DESC`
    )
    const orders = ordersResult.rows.map(o => ({
      id: o.id, customerName: o.customer_name, total: parseFloat(o.total), status: o.status,
      paymentStatus: o.payment_status, paymentMethod: o.payment_method, createdAt: o.created_at,
      itemCount: parseInt(o.item_count),
    }))
    const students = studentsResult.rows.map(s => ({
      id: s.id, name: s.name, courseName: s.course_name, status: s.status, paymentStatus: s.payment_status,
      amountPaid: parseFloat(s.amount_paid || 0), enrolledAt: s.enrolled_at,
    }))
    const preorders = preordersResult.rows.map(p => ({
      id: p.id, productName: p.product_name, status: p.status,
      amountPaid: parseFloat(p.amount_paid || 0), createdAt: p.created_at,
    }))
    res.json({
      orders,
      students,
      preorders,
      totals: {
        orderCount: orders.length,
        studentCount: students.length,
        preorderCount: preorders.length,
        orderTotal: orders.reduce((sum, o) => sum + o.total, 0),
        studentAmountPaid: students.reduce((sum, s) => sum + s.amountPaid, 0),
        preorderAmountPaid: preorders.reduce((sum, p) => sum + p.amountPaid, 0),
      },
    })
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch test data' })
    await logError('GET /api/admin/test-data', err, req)
  }
})

// Restores stock for every item of a confirmed test order before it's
// deleted, recording a 'test_cleanup' stock_movement for each - the mirror
// image of the 'sale' deduction made when the order was confirmed. These
// rows deliberately leave order_id NULL (naming the order in note instead) -
// the order itself is about to be deleted, and stock_movements.order_id has
// no ON DELETE action, so a row that still pointed at it would block that
// delete. Returns how many line items were restored and how many units.
const restoreStockForTestOrders = async (client, orderIds, userId) => {
  let stockRestoredMovements = 0
  let stockRestoredUnits = 0
  if (orderIds.length === 0) return { stockRestoredMovements, stockRestoredUnits }

  const items = (await client.query('SELECT * FROM order_items WHERE order_id = ANY($1)', [orderIds])).rows
  for (const item of items) {
    const table = item.variant_id ? 'product_variants' : item.product_option_id ? 'product_options' : 'products'
    const idColumn = item.variant_id || item.product_option_id || item.product_id
    const updateResult = await client.query(
      `UPDATE ${table} SET stock_quantity = stock_quantity + $1, updated_at = NOW() WHERE id = $2`,
      [item.qty, idColumn]
    )
    if (updateResult.rowCount === 0) continue // product/option was deleted since - nothing to credit
    await client.query(
      `INSERT INTO stock_movements (product_id, variant_id, product_option_id, change, reason, user_id, note)
       VALUES ($1, $2, $3, $4, 'test_cleanup', $5, $6)`,
      [item.product_id, item.variant_id, item.product_option_id, item.qty, userId, `Restored from deleted test order #${item.order_id}`]
    )
    stockRestoredMovements += 1
    stockRestoredUnits += item.qty
  }
  return { stockRestoredMovements, stockRestoredUnits }
}

// Only ever deletes rows that are actually is_test = TRUE, no matter what
// candidateIds contains - the FOR UPDATE select re-checks that, so a bad id
// slipping into the request body can never touch real data.
const deleteTestOrders = async (client, candidateIds, userId) => {
  if (candidateIds.length === 0) return { ordersDeleted: 0, stockRestoredMovements: 0, stockRestoredUnits: 0 }
  const testOrders = (await client.query(
    'SELECT id, status FROM orders WHERE id = ANY($1) AND is_test = TRUE FOR UPDATE', [candidateIds]
  )).rows
  const orderIds = testOrders.map(o => o.id)
  if (orderIds.length === 0) return { ordersDeleted: 0, stockRestoredMovements: 0, stockRestoredUnits: 0 }

  // Orders created from a pre-order never had stock deducted when confirmed
  // (see PATCH /api/orders/:id/confirm) - restoring stock for them here
  // would credit units that were never taken out.
  const preorderOrderIds = new Set(
    (await client.query('SELECT order_id FROM preorders WHERE order_id = ANY($1)', [orderIds])).rows.map(r => r.order_id)
  )
  const confirmedIds = testOrders.filter(o => o.status === 'confirmed' && !preorderOrderIds.has(o.id)).map(o => o.id)
  const { stockRestoredMovements, stockRestoredUnits } = await restoreStockForTestOrders(client, confirmedIds, userId)

  // The order's own stock_movements history (the original 'sale' deductions)
  // still points at order_id - it has to go before the order itself can.
  await client.query('DELETE FROM stock_movements WHERE order_id = ANY($1)', [orderIds])
  await client.query('DELETE FROM ozow_payments WHERE order_id = ANY($1)', [orderIds])
  await client.query('DELETE FROM payflex_payments WHERE order_id = ANY($1)', [orderIds])
  await client.query('DELETE FROM notifications WHERE order_id = ANY($1)', [orderIds])
  await client.query('DELETE FROM order_items WHERE order_id = ANY($1)', [orderIds])
  const deleted = await client.query('DELETE FROM orders WHERE id = ANY($1)', [orderIds])
  return { ordersDeleted: deleted.rowCount, stockRestoredMovements, stockRestoredUnits }
}

const deleteTestStudents = async (client, candidateIds) => {
  if (candidateIds.length === 0) return { studentsDeleted: 0 }
  const studentIds = (await client.query(
    'SELECT id FROM students WHERE id = ANY($1) AND is_test = TRUE FOR UPDATE', [candidateIds]
  )).rows.map(r => r.id)
  if (studentIds.length === 0) return { studentsDeleted: 0 }

  await client.query('DELETE FROM ozow_payments WHERE student_id = ANY($1)', [studentIds])
  await client.query('DELETE FROM payflex_payments WHERE student_id = ANY($1)', [studentIds])
  await client.query('DELETE FROM notifications WHERE student_id = ANY($1)', [studentIds])
  const deleted = await client.query('DELETE FROM students WHERE id = ANY($1)', [studentIds])
  return { studentsDeleted: deleted.rowCount }
}

// A pre-order that reached paid_in_full has a linked, is_test = TRUE order -
// that's deleted the same way any other test order is, via deleteTestOrders,
// before the pre-order row itself goes.
const deleteTestPreorders = async (client, candidateIds, userId) => {
  if (candidateIds.length === 0) return { preordersDeleted: 0 }
  const preorders = (await client.query(
    'SELECT id, order_id FROM preorders WHERE id = ANY($1) AND is_test = TRUE FOR UPDATE', [candidateIds]
  )).rows
  if (preorders.length === 0) return { preordersDeleted: 0 }

  const preorderIds = preorders.map(p => p.id)
  const linkedOrderIds = preorders.map(p => p.order_id).filter(Boolean)
  if (linkedOrderIds.length > 0) await deleteTestOrders(client, linkedOrderIds, userId)

  await client.query('DELETE FROM ozow_payments WHERE preorder_id = ANY($1)', [preorderIds])
  await client.query('DELETE FROM notifications WHERE preorder_id = ANY($1)', [preorderIds])
  const deleted = await client.query('DELETE FROM preorders WHERE id = ANY($1)', [preorderIds])
  return { preordersDeleted: deleted.rowCount }
}

app.post('/api/admin/test-data/delete', authenticate, requireRole('sysadmin'), async (req, res) => {
  const { orderIds, studentIds, preorderIds, all } = req.body
  let requestedOrderIds = Array.isArray(orderIds) ? orderIds.filter(Number.isInteger) : []
  let requestedStudentIds = Array.isArray(studentIds) ? studentIds.filter(Number.isInteger) : []
  let requestedPreorderIds = Array.isArray(preorderIds) ? preorderIds.filter(Number.isInteger) : []

  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    if (all === true) {
      requestedOrderIds = (await client.query('SELECT id FROM orders WHERE is_test = TRUE')).rows.map(r => r.id)
      requestedStudentIds = (await client.query('SELECT id FROM students WHERE is_test = TRUE')).rows.map(r => r.id)
      requestedPreorderIds = (await client.query('SELECT id FROM preorders WHERE is_test = TRUE')).rows.map(r => r.id)
    }

    if (requestedOrderIds.length === 0 && requestedStudentIds.length === 0 && requestedPreorderIds.length === 0) {
      await client.query('ROLLBACK')
      return res.status(400).json({ error: 'Nothing to delete' })
    }

    // Pre-orders first - a paid-in-full test pre-order's linked order would
    // otherwise also get swept up (harmlessly, but redundantly) by the plain
    // order delete below if it were also passed there directly.
    const preorderSummary = await deleteTestPreorders(client, requestedPreorderIds, req.user.id)
    const orderSummary = await deleteTestOrders(client, requestedOrderIds, req.user.id)
    const studentSummary = await deleteTestStudents(client, requestedStudentIds)

    await client.query('COMMIT')

    await addAuditLog(req.user.id, req.user.username, 'TEST_DATA_DELETED',
      `Deleted ${orderSummary.ordersDeleted} test order(s), ${studentSummary.studentsDeleted} test student(s) and ` +
      `${preorderSummary.preordersDeleted} test pre-order(s); restored stock on ${orderSummary.stockRestoredMovements} ` +
      `line item(s) (${orderSummary.stockRestoredUnits} units).`,
      req.ip)

    res.json({ success: true, ...orderSummary, ...studentSummary, ...preorderSummary })
  } catch (err) {
    await client.query('ROLLBACK')
    res.status(500).json({ error: 'Failed to delete test data' })
    await logError('POST /api/admin/test-data/delete', err, req)
  } finally {
    client.release()
  }
})

// ── Products ──────────────────────────────────────────────────────────────────
// Public: active products only, for the customer site.
app.get('/api/products', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, name, description, detail, price, sale_price, on_sale, badge, stock_quantity, low_stock_threshold, preorder_enabled, preorder_deposit, preorder_expected_date, option_label, options_have_own_prices
       FROM products WHERE is_active = TRUE AND deleted_at IS NULL ORDER BY id ASC`
    )
    const variantsByProduct = await fetchVariantsByProduct(false)
    const customOptionsByProduct = await fetchCustomOptionsByProduct(false)
    res.json(result.rows.map(p => {
      const options = variantsByProduct[p.id] || []
      const customOptions = customOptionsByProduct[p.id] || []
      const hasCustomOptions = !!p.option_label
      const activeOptions = options.length > 0 ? options : customOptions
      const { optionsWithPricing, productPricing } = attachEffectivePricing(p, activeOptions)
      const pricedOptions = options.length > 0 ? optionsWithPricing : options
      const pricedCustomOptions = hasCustomOptions ? optionsWithPricing : customOptions
      return {
        id: p.id,
        name: p.name,
        description: p.description,
        detail: p.detail,
        badge: p.badge,
        // A product with custom options has no single stock figure of its
        // own - its stock is however many of each option are left.
        stockQuantity: hasCustomOptions
          ? customOptions.reduce((sum, o) => sum + o.stockQuantity, 0)
          : p.stock_quantity,
        lowStockThreshold: p.low_stock_threshold,
        hasOptions: options.length > 0,
        options: pricedOptions,
        optionLabel: p.option_label,
        hasCustomOptions,
        customOptions: pricedCustomOptions,
        optionsHaveOwnPrices: p.options_have_own_prices,
        preorderEnabled: p.preorder_enabled,
        preorderDeposit: parseFloat(p.preorder_deposit),
        preorderExpectedDate: p.preorder_expected_date,
        // price/originalPrice/onSale/saveAmount - the effective price for
        // this product (lowest across its options, if it has any).
        ...productPricing,
      }
    }))
  } catch (err) {
    res.json([])
    await logError('GET /api/products', err, req)
  }
})

// Admin: every product, active or not, for the management screen.
app.get('/api/admin/products', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM products WHERE deleted_at IS NULL ORDER BY id ASC')
    const variantsByProduct = await fetchVariantsByProduct(true)
    const customOptionsByProduct = await fetchCustomOptionsByProduct(true)
    res.json(result.rows.map(p => {
      const options = variantsByProduct[p.id] || []
      const customOptions = customOptionsByProduct[p.id] || []
      const hasCustomOptions = !!p.option_label
      const activeCustomOptions = customOptions.filter(o => o.isActive)
      const activeOptions = options.length > 0 ? options : customOptions
      const { optionsWithPricing, productPricing } = attachEffectivePricing(p, activeOptions)
      const pricedOptions = options.length > 0 ? optionsWithPricing : options
      const pricedCustomOptions = hasCustomOptions ? optionsWithPricing : customOptions
      return {
        id: p.id,
        name: p.name,
        description: p.description,
        detail: p.detail,
        price: parseFloat(p.price),
        badge: p.badge,
        stockQuantity: hasCustomOptions
          ? activeCustomOptions.reduce((sum, o) => sum + o.stockQuantity, 0)
          : p.stock_quantity,
        lowStockThreshold: p.low_stock_threshold,
        isActive: p.is_active,
        createdAt: p.created_at,
        hasOptions: options.length > 0,
        options: pricedOptions,
        optionLabel: p.option_label,
        hasCustomOptions,
        customOptions: pricedCustomOptions,
        optionsHaveOwnPrices: p.options_have_own_prices,
        preorderEnabled: p.preorder_enabled,
        preorderDeposit: parseFloat(p.preorder_deposit),
        preorderExpectedDate: p.preorder_expected_date,
        // The admin screen needs the product's own normal price (price,
        // above) to edit it, plus whether anything on this product is
        // currently on sale, for the "ON SALE" tag and Manage Sale button.
        onSale: p.on_sale || pricedOptions.some(o => o.onSale) || pricedCustomOptions.some(o => o.onSale),
        salePrice: p.sale_price !== null ? parseFloat(p.sale_price) : null,
        anyOptionOnSale: pricedOptions.some(o => o.onSale) || pricedCustomOptions.some(o => o.onSale),
        effectivePrice: productPricing,
      }
    }))
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch products' })
    await logError('GET /api/admin/products', err, req)
  }
})

// A pre-order deposit must be a real part-payment, never free and never the
// whole price - at least R10, and strictly less than the product's price.
// Returns an error string, or null when valid. Only ever checked while
// pre-order is actually switched on for the product - see the two call
// sites below - so an unrelated product is never blocked by this at all.
const validatePreorderDeposit = (deposit, price) => {
  if (isNaN(deposit) || deposit < 10) return 'Pre-order deposit must be at least R10.'
  if (deposit >= price) return 'Pre-order deposit must be less than the price.'
  return null
}

// The price a pre-order deposit is validated against - the product's own
// price normally, but the CHEAPEST active option's effective price for a
// product with options_have_own_prices on (e.g. a wig priced differently
// per length) - a deposit that's fine against the most expensive length
// could easily exceed the cheapest one otherwise.
// The reduced product shape PATCH /api/admin/products/:id and the bulk
// pre-order routes below all return - not the full admin list shape (no
// options/customOptions arrays), since every caller of these either
// already has those from its own list fetch, or (bulk add/remove) never
// needed them in the first place.
const serializeProductBasic = (p) => {
  const hasCustomOptions = !!p.option_label
  return {
    id: p.id, name: p.name, description: p.description, detail: p.detail,
    price: parseFloat(p.price), badge: p.badge,
    stockQuantity: hasCustomOptions ? null : p.stock_quantity,
    lowStockThreshold: p.low_stock_threshold, isActive: p.is_active,
    preorderEnabled: p.preorder_enabled, preorderDeposit: parseFloat(p.preorder_deposit),
    preorderExpectedDate: p.preorder_expected_date,
    optionLabel: p.option_label, hasCustomOptions, optionsHaveOwnPrices: p.options_have_own_prices,
  }
}

const lowestPriceForProduct = async (productRow) => {
  if (!productRow.options_have_own_prices) return parseFloat(productRow.price)
  const optionsResult = await pool.query(
    'SELECT price, on_sale, sale_price FROM product_options WHERE product_id = $1 AND is_active = TRUE',
    [productRow.id]
  )
  if (optionsResult.rows.length === 0) return parseFloat(productRow.price)
  return getLowestEffectivePrice(productRow, optionsResult.rows).price
}

// The R500 default suits most products, but would always fail validation on
// anything priced at R500 or less - half the price (rounded, at least R10)
// so a cheap item can be switched straight to pre-order with no separate
// deposit entry required.
const suggestedPreorderDeposit = (price) => (price > 500 ? 500 : Math.max(10, Math.round(price / 2)))

app.post('/api/admin/products', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { name, description, detail, price, badge, stockQuantity, lowStockThreshold, preorderEnabled, preorderDeposit } = req.body
  if (!name || !name.trim() || price === undefined || price === null || price === '') {
    return res.status(400).json({ error: 'Name and price are required' })
  }
  const parsedPrice = parseFloat(price)
  const preorderOn = !!preorderEnabled
  const deposit = preorderDeposit !== undefined && preorderDeposit !== ''
    ? parseFloat(preorderDeposit)
    : (preorderOn ? suggestedPreorderDeposit(parsedPrice) : 500)
  if (preorderOn) {
    const depositError = validatePreorderDeposit(deposit, parsedPrice)
    if (depositError) return res.status(400).json({ error: depositError })
  }
  try {
    const result = await pool.query(
      `INSERT INTO products (name, description, detail, price, badge, stock_quantity, low_stock_threshold, preorder_enabled, preorder_deposit)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [
        name.trim(),
        description || '',
        detail || '',
        parsedPrice,
        badge || null,
        parseInt(stockQuantity) || 0,
        parseInt(lowStockThreshold) || 3,
        !!preorderEnabled,
        deposit,
      ]
    )
    const p = result.rows[0]
    await addNotification('section', 'Product added', `"${p.name}" was added to the shop.`)
    res.status(201).json({
      id: p.id, name: p.name, description: p.description, detail: p.detail,
      price: parseFloat(p.price), badge: p.badge, stockQuantity: p.stock_quantity,
      lowStockThreshold: p.low_stock_threshold, isActive: p.is_active,
      preorderEnabled: p.preorder_enabled, preorderDeposit: parseFloat(p.preorder_deposit),
    })
  } catch (err) {
    res.status(500).json({ error: 'Failed to create product' })
    await logError('POST /api/admin/products', err, req)
  }
})

// Edit a product. Never deletes - is_active is the only way to remove one
// from the shop, because old orders still refer to this id.
app.patch('/api/admin/products/:id', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const id = parseInt(req.params.id)
  try {
    const existingResult = await pool.query('SELECT * FROM products WHERE id = $1', [id])
    if (existingResult.rows.length === 0) return res.status(404).json({ error: 'Product not found' })
    const existing = existingResult.rows[0]
    const {
      name, description, detail, price, badge, lowStockThreshold, isActive, preorderEnabled, preorderDeposit,
      preorderExpectedDate, optionLabel, optionsHaveOwnPrices,
    } = req.body

    const merged = {
      name: name !== undefined ? name : existing.name,
      description: description !== undefined ? description : existing.description,
      detail: detail !== undefined ? detail : existing.detail,
      price: price !== undefined && price !== '' ? parseFloat(price) : existing.price,
      badge: badge !== undefined ? (badge || null) : existing.badge,
      low_stock_threshold: lowStockThreshold !== undefined && lowStockThreshold !== ''
        ? parseInt(lowStockThreshold) : existing.low_stock_threshold,
      is_active: isActive !== undefined ? !!isActive : existing.is_active,
      preorder_enabled: preorderEnabled !== undefined ? !!preorderEnabled : existing.preorder_enabled,
      preorder_expected_date: preorderExpectedDate !== undefined ? (preorderExpectedDate || null) : existing.preorder_expected_date,
      option_label: optionLabel !== undefined ? ((optionLabel || '').trim() || null) : existing.option_label,
      options_have_own_prices: optionsHaveOwnPrices !== undefined ? !!optionsHaveOwnPrices : existing.options_have_own_prices,
    }

    // A product can't have both lash length/curl options and named custom
    // options - lash variants are seeded, never created here, so this only
    // ever blocks the rare product that already has some.
    if (merged.option_label && !existing.option_label) {
      const variantCount = await pool.query('SELECT COUNT(*) FROM product_variants WHERE product_id = $1', [id])
      if (parseInt(variantCount.rows[0].count) > 0) {
        return res.status(400).json({ error: 'This product already has lash length/curl options and cannot also have custom options.' })
      }
    }

    // The basis a deposit is checked against - the cheapest active option's
    // price when this product has options_have_own_prices on, else just
    // the (possibly just-changed) product price above.
    const depositPriceBasis = await lowestPriceForProduct({
      id, price: merged.price, options_have_own_prices: merged.options_have_own_prices,
    })

    if (preorderDeposit !== undefined && preorderDeposit !== '') {
      merged.preorder_deposit = parseFloat(preorderDeposit)
    } else {
      // No deposit sent - keep the existing one, unless pre-order is on and
      // it no longer makes sense for this price (e.g. switching pre-order
      // on for a product priced at R500 or less, still carrying the R500
      // default), in which case a sensible one is suggested instead of
      // failing on a value nobody actually chose.
      const existingDeposit = parseFloat(existing.preorder_deposit)
      const existingDepositStillValid = !validatePreorderDeposit(existingDeposit, depositPriceBasis)
      merged.preorder_deposit = (merged.preorder_enabled && !existingDepositStillValid)
        ? suggestedPreorderDeposit(depositPriceBasis)
        : existingDeposit
    }

    if (merged.preorder_enabled) {
      const depositError = validatePreorderDeposit(merged.preorder_deposit, depositPriceBasis)
      if (depositError) return res.status(400).json({ error: depositError })
    }

    const result = await pool.query(
      `UPDATE products SET name=$1, description=$2, detail=$3, price=$4, badge=$5,
        low_stock_threshold=$6, is_active=$7, preorder_enabled=$8, preorder_deposit=$9, option_label=$10,
        options_have_own_prices=$11, preorder_expected_date=$12, updated_at = NOW() WHERE id = $13 RETURNING *`,
      [merged.name, merged.description, merged.detail, merged.price, merged.badge,
       merged.low_stock_threshold, merged.is_active, merged.preorder_enabled, merged.preorder_deposit, merged.option_label,
       merged.options_have_own_prices, merged.preorder_expected_date, id]
    )
    const p = result.rows[0]
    if (existing.is_active && !p.is_active) {
      await addNotification('section', 'Product deactivated', `"${p.name}" was deactivated and removed from the shop.`)
    }
    // Turning the flag on: any option still missing a price (new, or from
    // before the flag existed) is pre-filled with the product's own price,
    // so "every active option needs a price" is immediately true rather
    // than demanding the owner fill them all in before this save succeeds.
    // Turning it off keeps whatever prices are stored, so switching back on
    // later doesn't mean retyping them.
    if (merged.options_have_own_prices && !existing.options_have_own_prices) {
      await pool.query(
        'UPDATE product_options SET price = $1 WHERE product_id = $2 AND price IS NULL',
        [p.price, id]
      )
    }
    res.json(serializeProductBasic(p))
  } catch (err) {
    res.status(500).json({ error: 'Failed to update product' })
    await logError('PATCH /api/admin/products/:id', err, req)
  }
})

// Adds several products to pre-order in one go (the "Add products to
// pre-order" dialog's review step) - all or nothing: every item is
// validated first, and if any one of them fails, nothing is saved and the
// per-product errors are returned so the dialog can show them next to the
// right rows, exactly as if each had been PATCHed on its own.
app.post('/api/admin/products/preorder/bulk', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { items } = req.body
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'At least one product is required' })
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const errors = {}
    const toUpdate = []
    for (const item of items) {
      const productId = parseInt(item.productId)
      const productResult = await client.query(
        'SELECT * FROM products WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [productId]
      )
      const product = productResult.rows[0]
      if (!product || !product.is_active) {
        errors[productId] = 'Product not found'
        continue
      }
      if (product.preorder_enabled) {
        errors[productId] = 'Already on pre-order'
        continue
      }
      const deposit = parseFloat(item.deposit)
      const lowest = await lowestPriceForProduct(product)
      const depositError = validatePreorderDeposit(deposit, lowest)
      if (depositError) {
        errors[productId] = depositError
        continue
      }
      toUpdate.push({ productId, deposit, expectedDate: item.expectedDate || null })
    }

    if (Object.keys(errors).length > 0) {
      await client.query('ROLLBACK')
      return res.status(400).json({ error: 'Some products could not be added to pre-order', errors })
    }

    const products = []
    for (const { productId, deposit, expectedDate } of toUpdate) {
      const result = await client.query(
        `UPDATE products SET preorder_enabled = TRUE, preorder_deposit = $1, preorder_expected_date = $2, updated_at = NOW()
         WHERE id = $3 RETURNING *`,
        [deposit, expectedDate, productId]
      )
      products.push(serializeProductBasic(result.rows[0]))
    }
    await client.query('COMMIT')
    await addNotification('section', 'Products added to pre-order',
      `${products.length} product${products.length !== 1 ? 's' : ''} added to pre-order.`)
    res.json({ products })
  } catch (err) {
    await client.query('ROLLBACK')
    res.status(500).json({ error: 'Failed to add products to pre-order' })
    await logError('POST /api/admin/products/preorder/bulk', err, req)
  } finally {
    client.release()
  }
})

// A product "has history" if it (or one of its options) was ever actually
// used - an order line, a stock movement (sale, restock or correction), or
// a pre-order. All three tables always carry product_id, even for a line
// tied to one specific variant/custom option, so checking product_id alone
// here covers the options too.
const productHasHistory = async (client, productId) => {
  const [orderItems, stockMovements, preorders] = await Promise.all([
    client.query('SELECT 1 FROM order_items WHERE product_id = $1 LIMIT 1', [productId]),
    client.query('SELECT 1 FROM stock_movements WHERE product_id = $1 LIMIT 1', [productId]),
    client.query('SELECT 1 FROM preorders WHERE product_id = $1 LIMIT 1', [productId]),
  ])
  return orderItems.rows.length > 0 || stockMovements.rows.length > 0 || preorders.rows.length > 0
}

// Permanently removes every one of a product's uploaded image files (the
// media mirror row, plus any remaining product_images rows and their
// files - for a hard delete these are usually already gone, cascaded
// away with the product row itself, but a soft-deleted product keeps its
// row and still needs this). Best-effort: a storage hiccup here never
// blocks the product row/history itself.
const deleteAllProductImages = async (productId) => {
  try {
    const mediaResult = await pool.query(
      'SELECT url FROM media WHERE type = $1 AND item_id = $2', ['products', productId]
    )
    if (mediaResult.rows[0]?.url) deleteByUrl(mediaResult.rows[0].url)
    await pool.query('DELETE FROM media WHERE type = $1 AND item_id = $2', ['products', productId])

    const imagesResult = await pool.query('SELECT url FROM product_images WHERE product_id = $1', [productId])
    imagesResult.rows.forEach((row) => deleteByUrl(row.url))
    await pool.query('DELETE FROM product_images WHERE product_id = $1', [productId])
  } catch (err) {
    await logError('deleteAllProductImages', err)
  }
}

// Owner wants both Deactivate (temporary, reversible, already above) and
// Delete (permanent, for duplicates/mistakes). A product with no history
// anywhere is hard deleted outright, including its options and image; one
// that's actually been ordered, stocked or pre-ordered is soft deleted
// instead (deleted_at set) so old orders/analytics keep showing its name
// and price - and it drops out of every listing query exactly like a
// deactivated product already does, because is_active is set FALSE too.
app.delete('/api/admin/products/:id', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const id = parseInt(req.params.id)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const existingResult = await client.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [id])
    if (existingResult.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Product not found' })
    }
    const product = existingResult.rows[0]
    if (product.deleted_at) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Product not found' })
    }

    const hasHistory = await productHasHistory(client, id)
    if (hasHistory) {
      await client.query(
        'UPDATE products SET deleted_at = NOW(), is_active = FALSE, updated_at = NOW() WHERE id = $1',
        [id]
      )
      await client.query('COMMIT')
      await deleteAllProductImages(id)
      await addNotification('section', 'Product deleted', `"${product.name}" was deleted.`)
      return res.json({ success: true, mode: 'soft' })
    }

    // product_images cascades away with the product row itself (ON DELETE
    // CASCADE) - captured here, before that happens, so the files
    // themselves can still be unlinked once the transaction commits.
    const imageUrlsToDelete = (await client.query(
      'SELECT url FROM product_images WHERE product_id = $1', [id]
    )).rows.map((r) => r.url)

    await client.query('DELETE FROM product_variants WHERE product_id = $1', [id])
    await client.query('DELETE FROM product_options WHERE product_id = $1', [id])
    await client.query('DELETE FROM product_categories WHERE product_id = $1', [id])
    await client.query('DELETE FROM products WHERE id = $1', [id])
    await client.query('COMMIT')
    imageUrlsToDelete.forEach((url) => deleteByUrl(url))
    await deleteAllProductImages(id)
    await addNotification('section', 'Product deleted', `"${product.name}" was deleted.`)
    res.json({ success: true, mode: 'hard' })
  } catch (err) {
    await client.query('ROLLBACK')
    res.status(500).json({ error: 'Failed to delete product' })
    await logError('DELETE /api/admin/products/:id', err, req)
  } finally {
    client.release()
  }
})

// Sets onSale/salePrice on the product itself, and/or on a list of its
// options (variants or custom options, whichever it has) in one go, for
// the admin "Manage Sale" modal. Every value is validated server-side
// before anything is written - a bad row in the list fails the whole
// request rather than silently skipping it.
app.patch('/api/admin/products/:id/sale', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const id = parseInt(req.params.id)
  const { onSale, salePrice, options } = req.body
  try {
    const productResult = await pool.query('SELECT * FROM products WHERE id = $1 AND deleted_at IS NULL', [id])
    if (productResult.rows.length === 0) return res.status(404).json({ error: 'Product not found' })
    const product = productResult.rows[0]
    const normalPrice = parseFloat(product.price)

    const optionUpdates = []
    if (Array.isArray(options) && options.length > 0) {
      const isVariantProduct = (await pool.query(
        'SELECT 1 FROM product_variants WHERE product_id = $1 LIMIT 1', [id]
      )).rows.length > 0
      const table = isVariantProduct ? 'product_variants' : 'product_options'
      // product_options also carries its own price (see options_have_own_
      // prices) - when that's what this product uses, a sale is a discount
      // off THAT option's price, not the product's.
      const idsResult = await pool.query(
        `SELECT id${table === 'product_options' ? ', price' : ''} FROM ${table} WHERE product_id = $1`, [id]
      )
      const optionRowsById = new Map(idsResult.rows.map(r => [r.id, r]))

      for (const opt of options) {
        const optionId = parseInt(opt.id)
        const optionRow = optionRowsById.get(optionId)
        if (!optionRow) return res.status(400).json({ error: 'One of these options does not belong to this product.' })
        const optionBasePrice = (product.options_have_own_prices && optionRow.price !== null && optionRow.price !== undefined)
          ? parseFloat(optionRow.price)
          : normalPrice
        const optOnSale = !!opt.onSale
        if (optOnSale) {
          const error = validateSalePrice(opt.salePrice, optionBasePrice)
          if (error) return res.status(400).json({ error: `${error} (option ${optionId})` })
        }
        optionUpdates.push({
          table, id: optionId, onSale: optOnSale,
          salePrice: opt.salePrice !== undefined && opt.salePrice !== '' && opt.salePrice !== null
            ? parseFloat(opt.salePrice) : null,
        })
      }
    }

    const productOnSale = !!onSale
    if (productOnSale) {
      const error = validateSalePrice(salePrice, normalPrice)
      if (error) return res.status(400).json({ error })
    }

    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      if (onSale !== undefined || salePrice !== undefined) {
        // Ending a sale (onSale: false) with no new salePrice sent keeps
        // whatever's already stored, so it can be switched back on later
        // without retyping it - same rule as for options, just below.
        const newSalePrice = productOnSale
          ? parseFloat(salePrice)
          : (salePrice !== undefined && salePrice !== '' && salePrice !== null ? parseFloat(salePrice) : null)
        if (newSalePrice !== null) {
          await client.query('UPDATE products SET on_sale = $1, sale_price = $2 WHERE id = $3', [productOnSale, newSalePrice, id])
        } else {
          await client.query('UPDATE products SET on_sale = $1 WHERE id = $2', [productOnSale, id])
        }
      }
      for (const u of optionUpdates) {
        // Ending a sale (onSale: false) keeps whatever sale price is
        // already stored unless a new one was sent, so it can be switched
        // back on later without retyping it.
        if (u.salePrice !== null) {
          await client.query(`UPDATE ${u.table} SET on_sale = $1, sale_price = $2 WHERE id = $3`, [u.onSale, u.salePrice, u.id])
        } else {
          await client.query(`UPDATE ${u.table} SET on_sale = $1 WHERE id = $2`, [u.onSale, u.id])
        }
      }
      await client.query('COMMIT')
    } catch (err) {
      await client.query('ROLLBACK')
      throw err
    } finally {
      client.release()
    }

    await addNotification('section', 'Sale updated', `The sale on "${product.name}" was updated.`)
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to update sale' })
    await logError('PATCH /api/admin/products/:id/sale', err, req)
  }
})

// Turns off every sale on this product in one tap - the product itself and
// every option - without touching the sale_price values, so the same
// discount can be switched back on later.
app.post('/api/admin/products/:id/sale/end', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const id = parseInt(req.params.id)
  try {
    const productResult = await pool.query('SELECT * FROM products WHERE id = $1 AND deleted_at IS NULL', [id])
    if (productResult.rows.length === 0) return res.status(404).json({ error: 'Product not found' })
    const product = productResult.rows[0]

    await pool.query('UPDATE products SET on_sale = FALSE WHERE id = $1', [id])
    await pool.query('UPDATE product_variants SET on_sale = FALSE WHERE product_id = $1', [id])
    await pool.query('UPDATE product_options SET on_sale = FALSE WHERE product_id = $1', [id])

    await addNotification('section', 'Sale ended', `The sale on "${product.name}" was ended.`)
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to end sale' })
    await logError('POST /api/admin/products/:id/sale/end', err, req)
  }
})

// Adjust stock outside of a sale (restock or a manual correction). Every
// change is recorded in stock_movements for a full history.
app.post('/api/admin/products/:id/stock', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const id = parseInt(req.params.id)
  const { change, reason, note } = req.body
  const delta = parseInt(change)
  if (!delta || isNaN(delta)) {
    return res.status(400).json({ error: 'A non-zero stock change is required' })
  }
  if (!['restock', 'adjustment'].includes(reason)) {
    return res.status(400).json({ error: 'Reason must be "restock" or "adjustment"' })
  }
  try {
    const existingResult = await pool.query('SELECT * FROM products WHERE id = $1', [id])
    if (existingResult.rows.length === 0) return res.status(404).json({ error: 'Product not found' })
    const existing = existingResult.rows[0]
    if (existing.option_label) {
      return res.status(400).json({ error: 'This product has custom options - adjust stock on the option itself instead.' })
    }
    const newStock = Math.max(0, existing.stock_quantity + delta)
    const result = await pool.query(
      'UPDATE products SET stock_quantity = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [newStock, id]
    )
    await pool.query(
      'INSERT INTO stock_movements (product_id, change, reason, user_id, note) VALUES ($1, $2, $3, $4, $5)',
      [id, newStock - existing.stock_quantity, reason, req.user.id, note || null]
    )
    const p = result.rows[0]
    res.json({ id: p.id, stockQuantity: p.stock_quantity })
  } catch (err) {
    res.status(500).json({ error: 'Failed to adjust stock' })
    await logError('POST /api/admin/products/:id/stock', err, req)
  }
})

// Same as above, but for one lash length/curl option rather than the whole
// product.
app.post('/api/admin/products/:productId/variants/:variantId/stock', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const productId = parseInt(req.params.productId)
  const variantId = parseInt(req.params.variantId)
  const { change, reason, note } = req.body
  const delta = parseInt(change)
  if (!delta || isNaN(delta)) {
    return res.status(400).json({ error: 'A non-zero stock change is required' })
  }
  if (!['restock', 'adjustment'].includes(reason)) {
    return res.status(400).json({ error: 'Reason must be "restock" or "adjustment"' })
  }
  try {
    const existingResult = await pool.query(
      'SELECT * FROM product_variants WHERE id = $1 AND product_id = $2', [variantId, productId]
    )
    if (existingResult.rows.length === 0) return res.status(404).json({ error: 'Option not found' })
    const existing = existingResult.rows[0]
    const newStock = Math.max(0, existing.stock_quantity + delta)
    const result = await pool.query(
      'UPDATE product_variants SET stock_quantity = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [newStock, variantId]
    )
    await pool.query(
      'INSERT INTO stock_movements (product_id, variant_id, change, reason, user_id, note) VALUES ($1, $2, $3, $4, $5, $6)',
      [productId, variantId, newStock - existing.stock_quantity, reason, req.user.id, note || null]
    )
    const v = result.rows[0]
    res.json({ id: v.id, stockQuantity: v.stock_quantity })
  } catch (err) {
    res.status(500).json({ error: 'Failed to adjust stock' })
    await logError('POST /api/admin/products/:productId/variants/:variantId/stock', err, req)
  }
})

// ── Custom product options (e.g. foundation shades) ──────────────────────────
const serializeCustomOption = (o) => ({
  id: o.id,
  name: o.name,
  swatchHex: o.swatch_hex,
  stockQuantity: o.stock_quantity,
  position: o.position,
  isActive: o.is_active,
  onSale: o.on_sale,
  salePrice: o.sale_price !== null ? parseFloat(o.sale_price) : null,
  price: o.price !== null ? parseFloat(o.price) : null,
})

// With options_have_own_prices on, every active option needs a price
// greater than R0 - this checks what the option's state WOULD be after
// the given patch (new isActive/price if given, else what it already
// has), so partial updates (e.g. just toggling isActive back on) are
// validated against the full resulting state, not just what changed.
const validateOptionPrice = (product, resultingIsActive, resultingPrice) => {
  if (!product.options_have_own_prices || !resultingIsActive) return null
  const price = parseFloat(resultingPrice)
  if (!Number.isFinite(price) || price <= 0) {
    return `This ${(product.option_label || 'option').toLowerCase()} needs a price greater than R0 while "Different price per option" is on.`
  }
  return null
}

app.post('/api/admin/products/:id/options', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const productId = parseInt(req.params.id)
  const { name, swatchHex, stockQuantity, price } = req.body
  if (!name || !name.trim()) return res.status(400).json({ error: 'Option name is required' })
  try {
    const productResult = await pool.query('SELECT * FROM products WHERE id = $1', [productId])
    if (productResult.rows.length === 0) return res.status(404).json({ error: 'Product not found' })
    const product = productResult.rows[0]
    if (!product.option_label) {
      return res.status(400).json({ error: 'Set an option label for this product before adding options.' })
    }
    // A new option is always created active, so needs a valid price right
    // away if the flag is on - defaulting to the product's own price when
    // none was sent, same as the pre-fill shown when the flag is switched on.
    const optionPrice = product.options_have_own_prices
      ? (price !== undefined && price !== '' ? parseFloat(price) : parseFloat(product.price))
      : (price !== undefined && price !== '' ? parseFloat(price) : null)
    const priceError = validateOptionPrice(product, true, optionPrice)
    if (priceError) return res.status(400).json({ error: priceError })
    const result = await pool.query(
      `INSERT INTO product_options (product_id, name, swatch_hex, stock_quantity, price, position)
       VALUES ($1, $2, $3, $4, $5, (SELECT COALESCE(MAX(position), 0) + 1 FROM product_options WHERE product_id = $1))
       RETURNING *`,
      [productId, name.trim(), swatchHex || null, parseInt(stockQuantity) || 0, optionPrice]
    )
    res.status(201).json(serializeCustomOption(result.rows[0]))
  } catch (err) {
    if (err.code === '23505') return res.status(400).json({ error: `"${name.trim()}" already exists for this product.` })
    res.status(500).json({ error: 'Failed to add option' })
    await logError('POST /api/admin/products/:id/options', err, req)
  }
})

// Pastes one name per line, any number - duplicates (against existing
// options or within the same paste, case-insensitive) are skipped and
// listed rather than failing the whole batch.
app.post('/api/admin/products/:id/options/bulk', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const productId = parseInt(req.params.id)
  const { names, startStock } = req.body
  if (!Array.isArray(names) || names.length === 0) {
    return res.status(400).json({ error: 'At least one option name is required' })
  }
  try {
    const productResult = await pool.query('SELECT * FROM products WHERE id = $1', [productId])
    if (productResult.rows.length === 0) return res.status(404).json({ error: 'Product not found' })
    const product = productResult.rows[0]
    if (!product.option_label) {
      return res.status(400).json({ error: 'Set an option label for this product before adding options.' })
    }

    const existingNames = new Set(
      (await pool.query('SELECT lower(name) AS name FROM product_options WHERE product_id = $1', [productId])).rows.map(r => r.name)
    )
    const stock = Math.max(0, parseInt(startStock) || 0)
    // There's no per-name price field in a bulk paste - each new option
    // defaults to the product's own price when the flag is on (same as
    // the single-add form and switching the flag on itself), editable one
    // at a time afterward if some of them should actually cost more or less.
    const price = product.options_have_own_prices ? parseFloat(product.price) : null
    const created = []
    const skipped = []
    const seenInBatch = new Set()

    let nextPosition = (await pool.query(
      'SELECT COALESCE(MAX(position), 0) AS max FROM product_options WHERE product_id = $1', [productId]
    )).rows[0].max

    for (const raw of names) {
      const trimmed = String(raw || '').trim()
      if (!trimmed) continue
      const key = trimmed.toLowerCase()
      if (existingNames.has(key) || seenInBatch.has(key)) {
        skipped.push(trimmed)
        continue
      }
      seenInBatch.add(key)
      nextPosition += 1
      const result = await pool.query(
        `INSERT INTO product_options (product_id, name, stock_quantity, price, position) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [productId, trimmed, stock, price, nextPosition]
      )
      created.push(serializeCustomOption(result.rows[0]))
    }

    res.status(201).json({ created, skipped })
  } catch (err) {
    res.status(500).json({ error: 'Failed to add options' })
    await logError('POST /api/admin/products/:id/options/bulk', err, req)
  }
})

app.patch('/api/admin/products/:productId/options/:optionId', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const productId = parseInt(req.params.productId)
  const optionId = parseInt(req.params.optionId)
  const { name, swatchHex, isActive, price } = req.body
  try {
    const productResult = await pool.query('SELECT * FROM products WHERE id = $1', [productId])
    if (productResult.rows.length === 0) return res.status(404).json({ error: 'Product not found' })
    const product = productResult.rows[0]
    const existingResult = await pool.query(
      'SELECT * FROM product_options WHERE id = $1 AND product_id = $2', [optionId, productId]
    )
    if (existingResult.rows.length === 0) return res.status(404).json({ error: 'Option not found' })
    const existing = existingResult.rows[0]
    if (name !== undefined && !name.trim()) return res.status(400).json({ error: 'Option name is required' })
    const merged = {
      name: name !== undefined ? name.trim() : existing.name,
      swatch_hex: swatchHex !== undefined ? (swatchHex || null) : existing.swatch_hex,
      is_active: isActive !== undefined ? !!isActive : existing.is_active,
      price: price !== undefined && price !== '' ? parseFloat(price) : existing.price,
    }
    const priceError = validateOptionPrice(product, merged.is_active, merged.price)
    if (priceError) return res.status(400).json({ error: priceError })
    const result = await pool.query(
      'UPDATE product_options SET name=$1, swatch_hex=$2, is_active=$3, price=$4, updated_at=NOW() WHERE id=$5 RETURNING *',
      [merged.name, merged.swatch_hex, merged.is_active, merged.price, optionId]
    )
    res.json(serializeCustomOption(result.rows[0]))
  } catch (err) {
    if (err.code === '23505') return res.status(400).json({ error: `"${name.trim()}" already exists for this product.` })
    res.status(500).json({ error: 'Failed to update option' })
    await logError('PATCH /api/admin/products/:productId/options/:optionId', err, req)
  }
})

// Swaps this option's position with its neighbour above/below, scoped to
// its own product - mirrors PATCH /api/categories/:id/move.
app.patch('/api/admin/products/:productId/options/:optionId/move', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const productId = parseInt(req.params.productId)
  const optionId = parseInt(req.params.optionId)
  const { direction } = req.body
  if (!['up', 'down'].includes(direction)) return res.status(400).json({ error: 'direction must be up or down' })
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const ordered = (await client.query(
      'SELECT id FROM product_options WHERE product_id = $1 ORDER BY position ASC NULLS LAST, id ASC FOR UPDATE',
      [productId]
    )).rows
    const idx = ordered.findIndex(o => o.id === optionId)
    if (idx === -1) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Option not found' })
    }
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1
    if (swapIdx < 0 || swapIdx >= ordered.length) {
      await client.query('ROLLBACK')
      return res.status(400).json({ error: `This option is already at the ${direction === 'up' ? 'top' : 'bottom'}` })
    }
    for (let i = 0; i < ordered.length; i++) {
      await client.query('UPDATE product_options SET position = $1 WHERE id = $2', [i + 1, ordered[i].id])
    }
    await client.query('UPDATE product_options SET position = $1 WHERE id = $2', [swapIdx + 1, ordered[idx].id])
    await client.query('UPDATE product_options SET position = $1 WHERE id = $2', [idx + 1, ordered[swapIdx].id])
    await client.query('COMMIT')
    const result = await pool.query(
      'SELECT * FROM product_options WHERE product_id = $1 ORDER BY position ASC NULLS LAST, id ASC', [productId]
    )
    res.json(result.rows.map(serializeCustomOption))
  } catch (err) {
    await client.query('ROLLBACK')
    res.status(500).json({ error: 'Failed to reorder option' })
    await logError('PATCH /api/admin/products/:productId/options/:optionId/move', err, req)
  } finally {
    client.release()
  }
})

// Same pattern as the lash-variant stock route - every change goes through
// stock_movements for a full history.
app.post('/api/admin/products/:productId/options/:optionId/stock', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const productId = parseInt(req.params.productId)
  const optionId = parseInt(req.params.optionId)
  const { change, reason, note } = req.body
  const delta = parseInt(change)
  if (!delta || isNaN(delta)) {
    return res.status(400).json({ error: 'A non-zero stock change is required' })
  }
  if (!['restock', 'adjustment'].includes(reason)) {
    return res.status(400).json({ error: 'Reason must be "restock" or "adjustment"' })
  }
  try {
    const existingResult = await pool.query(
      'SELECT * FROM product_options WHERE id = $1 AND product_id = $2', [optionId, productId]
    )
    if (existingResult.rows.length === 0) return res.status(404).json({ error: 'Option not found' })
    const existing = existingResult.rows[0]
    const newStock = Math.max(0, existing.stock_quantity + delta)
    const result = await pool.query(
      'UPDATE product_options SET stock_quantity = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [newStock, optionId]
    )
    await pool.query(
      'INSERT INTO stock_movements (product_id, product_option_id, change, reason, user_id, note) VALUES ($1, $2, $3, $4, $5, $6)',
      [productId, optionId, newStock - existing.stock_quantity, reason, req.user.id, note || null]
    )
    const o = result.rows[0]
    res.json({ id: o.id, stockQuantity: o.stock_quantity })
  } catch (err) {
    res.status(500).json({ error: 'Failed to adjust stock' })
    await logError('POST /api/admin/products/:productId/options/:optionId/stock', err, req)
  }
})

// Dedicated "add stock" for the Options modal's own row - always a
// positive whole number, always added to the option's current stock.
// Kept separate from the /stock route above (which also allows negative
// changes, for corrections made via the stock-adjustment popup) so this
// one can reject anything that isn't a straightforward restock. Still
// logged to stock_movements with reason "restock", same as any other
// restock, so history/analytics stay correct.
app.post('/api/admin/products/:productId/options/:optionId/restock', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const productId = parseInt(req.params.productId)
  const optionId = parseInt(req.params.optionId)
  const amount = Number(req.body.quantity)
  if (!Number.isInteger(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Enter a whole number greater than 0.' })
  }
  try {
    const existingResult = await pool.query(
      'SELECT * FROM product_options WHERE id = $1 AND product_id = $2', [optionId, productId]
    )
    if (existingResult.rows.length === 0) return res.status(404).json({ error: 'Option not found' })
    const existing = existingResult.rows[0]
    const newStock = existing.stock_quantity + amount
    const result = await pool.query(
      'UPDATE product_options SET stock_quantity = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [newStock, optionId]
    )
    await pool.query(
      'INSERT INTO stock_movements (product_id, product_option_id, change, reason, user_id) VALUES ($1, $2, $3, $4, $5)',
      [productId, optionId, amount, 'restock', req.user.id]
    )
    const o = result.rows[0]
    res.json({ id: o.id, stockQuantity: o.stock_quantity })
  } catch (err) {
    res.status(500).json({ error: 'Failed to add stock' })
    await logError('POST /api/admin/products/:productId/options/:optionId/restock', err, req)
  }
})

// ── Pre-orders (admin) ───────────────────────────────────────────────────────
// Past promised_by_date, not yet sent/collected - whether or not the item
// has actually arrived at the studio. Clears the moment it's dispatched or
// collected, whichever comes first.
const isPreorderRefundable = (p) =>
  !!p.promised_by_date &&
  !['dispatched', 'collected', 'cancelled', 'refunded'].includes(p.status) &&
  new Date(p.promised_by_date) < new Date()

const serializePreorder = (p) => {
  const quantity = parseInt(p.quantity) || 1
  const priceAtOrder = parseFloat(p.price_at_order)
  const deliveryFee = parseFloat(p.delivery_fee)
  const amountPaid = parseFloat(p.amount_paid)
  const balance = Math.max(0, (priceAtOrder * quantity + deliveryFee) - amountPaid)
  const now = new Date()
  const promisedBy = p.promised_by_date ? new Date(p.promised_by_date) : null
  const daysDiff = promisedBy ? Math.round((promisedBy - now) / (24 * 60 * 60 * 1000)) : null
  return {
    id: p.id,
    productId: p.product_id,
    productName: p.product_name,
    quantity,
    // Unmasked, unlike the sysadmin Payments monitor's own use of
    // maskName - the owner genuinely needs the real name and contact
    // details to message a pre-order customer, the entire point of this
    // field existing, and orders already work this way (never masked).
    customerName: p.customer_name,
    customerPhone: p.customer_phone,
    customerEmail: p.customer_email,
    optionName: p.option_name,
    price: priceAtOrder,
    originalPrice: p.original_price_at_order !== null ? parseFloat(p.original_price_at_order) : priceAtOrder,
    discountAmount: parseFloat(p.discount_amount) || 0,
    deposit: parseFloat(p.deposit_amount),
    deliveryFee,
    amountPaid,
    balance,
    status: p.status,
    fulfilmentMethod: p.fulfilment_method,
    promisedByDate: p.promised_by_date,
    daysLeft: p.status !== 'dispatched' && p.status !== 'collected' ? daysDiff : null,
    courierTracking: p.courier_tracking,
    dispatchedAt: p.dispatched_at,
    orderId: p.order_id,
    isTest: p.is_test,
    createdAt: p.created_at,
    arrivedAt: p.arrived_at,
    refundable: isPreorderRefundable(p),
    link: `${ozow.CUSTOMER_SITE_URL || payflex.CUSTOMER_SITE_URL || ''}/?preorder=${p.public_token}`,
  }
}

app.get('/api/admin/preorders', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  try {
    const conditions = []
    if (!(await canIncludeTestData(req))) conditions.push('pre.is_test = FALSE')
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
    const result = await pool.query(
      `SELECT pre.*, prod.name AS product_name FROM preorders pre
       JOIN products prod ON prod.id = pre.product_id
       ${where} ORDER BY prod.name ASC, pre.created_at DESC`
    )
    const preorders = result.rows.map(serializePreorder)

    const byProduct = {}
    for (const p of preorders) {
      if (!byProduct[p.productId]) byProduct[p.productId] = { productId: p.productId, productName: p.productName, preorders: [], statusCounts: {} }
      byProduct[p.productId].preorders.push(p)
      byProduct[p.productId].statusCounts[p.status] = (byProduct[p.productId].statusCounts[p.status] || 0) + 1
    }

    res.json({
      products: Object.values(byProduct),
      refundableCount: preorders.filter(p => p.refundable).length,
    })
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch pre-orders' })
    await logError('GET /api/admin/preorders', err, req)
  }
})

// Marks arrived, for one pre-order or (with productId) every deposit_paid
// pre-order for that product at once.
app.post('/api/admin/preorders/mark-arrived', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { id, productId } = req.body
  try {
    let result
    if (productId) {
      result = await pool.query(
        `UPDATE preorders SET status = 'arrived', arrived_at = NOW(), updated_at = NOW() WHERE product_id = $1 AND status = 'deposit_paid' RETURNING id`,
        [productId]
      )
    } else if (id) {
      result = await pool.query(
        `UPDATE preorders SET status = 'arrived', arrived_at = NOW(), updated_at = NOW() WHERE id = $1 AND status = 'deposit_paid' RETURNING id`,
        [id]
      )
    } else {
      return res.status(400).json({ error: 'id or productId is required' })
    }
    await addAuditLog(req.user.id, req.user.username, 'PREORDERS_MARKED_ARRIVED',
      `Marked ${result.rows.length} pre-order(s) as arrived`, req.ip)
    res.json({ success: true, count: result.rows.length })
  } catch (err) {
    res.status(500).json({ error: 'Failed to mark pre-order(s) as arrived' })
    await logError('POST /api/admin/preorders/mark-arrived', err, req)
  }
})

app.patch('/api/admin/preorders/:id/dispatch', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { courierTracking } = req.body
  try {
    const existingResult = await pool.query('SELECT * FROM preorders WHERE id = $1', [req.params.id])
    const preorder = existingResult.rows[0]
    if (!preorder) return res.status(404).json({ error: 'Pre-order not found' })
    if (preorder.status !== 'paid_in_full') {
      return res.status(400).json({ error: 'A pre-order can only be dispatched once it is paid in full.' })
    }
    await pool.query(
      `UPDATE preorders SET status = 'dispatched', dispatched_at = NOW(), updated_at = NOW(), courier_tracking = $1 WHERE id = $2`,
      [(courierTracking || '').trim() || null, preorder.id]
    )
    if (preorder.order_id) {
      await pool.query(`UPDATE orders SET status = 'confirmed' WHERE id = $1 AND status != 'confirmed'`, [preorder.order_id])
    }
    await addAuditLog(req.user.id, req.user.username, 'PREORDER_DISPATCHED', `Pre-order #${preorder.id} marked dispatched`, req.ip)
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to mark pre-order as dispatched' })
    await logError('PATCH /api/admin/preorders/:id/dispatch', err, req)
  }
})

app.patch('/api/admin/preorders/:id/collect', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  try {
    const existingResult = await pool.query('SELECT * FROM preorders WHERE id = $1', [req.params.id])
    const preorder = existingResult.rows[0]
    if (!preorder) return res.status(404).json({ error: 'Pre-order not found' })
    if (preorder.status !== 'paid_in_full') {
      return res.status(400).json({ error: 'A pre-order can only be collected once it is paid in full.' })
    }
    await pool.query(`UPDATE preorders SET status = 'collected', updated_at = NOW() WHERE id = $1`, [preorder.id])
    if (preorder.order_id) {
      await pool.query(`UPDATE orders SET status = 'confirmed' WHERE id = $1 AND status != 'confirmed'`, [preorder.order_id])
    }
    await addAuditLog(req.user.id, req.user.username, 'PREORDER_COLLECTED', `Pre-order #${preorder.id} marked collected`, req.ip)
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to mark pre-order as collected' })
    await logError('PATCH /api/admin/preorders/:id/collect', err, req)
  }
})

// Cancel/refund record a status change only - the refund itself is done in
// the Ozow dashboard. Not allowed once sent or collected, since it can no
// longer be refunded at that point.
app.patch('/api/admin/preorders/:id/cancel', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE preorders SET status = 'cancelled', updated_at = NOW() WHERE id = $1 AND status NOT IN ('dispatched', 'collected') RETURNING id`,
      [req.params.id]
    )
    if (result.rows.length === 0) return res.status(400).json({ error: 'This pre-order cannot be cancelled.' })
    await addAuditLog(req.user.id, req.user.username, 'PREORDER_CANCELLED', `Pre-order #${req.params.id} cancelled`, req.ip)
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to cancel pre-order' })
    await logError('PATCH /api/admin/preorders/:id/cancel', err, req)
  }
})

app.patch('/api/admin/preorders/:id/refund', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE preorders SET status = 'refunded', updated_at = NOW() WHERE id = $1 AND status NOT IN ('dispatched', 'collected') RETURNING id`,
      [req.params.id]
    )
    if (result.rows.length === 0) return res.status(400).json({ error: 'This pre-order cannot be marked refunded.' })
    await addAuditLog(req.user.id, req.user.username, 'PREORDER_REFUNDED', `Pre-order #${req.params.id} marked refunded`, req.ip)
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to mark pre-order as refunded' })
    await logError('PATCH /api/admin/preorders/:id/refund', err, req)
  }
})

// ── Students ──────────────────────────────────────────────────────────────────
// Classes are a static list on the frontend (CLASSES), backed by the courses
// table now - class_id matches a courses.id, not a foreign key, so an
// unrecognised id just means course/balance come back null.
const getCourse = async (classId) => {
  const result = await pool.query('SELECT * FROM courses WHERE id = $1', [classId])
  return result.rows[0] || null
}

const serializeStudent = (s, course) => {
  const amountPaid = parseFloat(s.amount_paid || 0)
  const price = course ? parseFloat(course.price) : null
  return {
    id: s.id, classId: s.class_id, name: s.name, whatsapp: s.whatsapp, email: s.email,
    preferredStartDate: s.preferred_start_date,
    startDate: s.start_date, endDate: s.end_date,
    paymentStatus: s.payment_status, notes: s.notes, enrolledAt: s.enrolled_at,
    status: s.status, completedAt: s.completed_at,
    amountPaid, balance: price !== null ? Math.max(0, price - amountPaid) : null,
    source: s.source, publicToken: s.public_token, isTest: s.is_test,
    certificateOnHold: s.certificate_on_hold,
  }
}

app.get('/api/classes/:classId/students', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  try {
    const course = await getCourse(req.params.classId)
    const result = await pool.query(
      (await canIncludeTestData(req))
        ? 'SELECT * FROM students WHERE class_id = $1 ORDER BY enrolled_at DESC'
        : 'SELECT * FROM students WHERE class_id = $1 AND is_test = FALSE ORDER BY enrolled_at DESC',
      [req.params.classId]
    )
    res.json(result.rows.map(s => serializeStudent(s, course)))
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch students' })
    await logError('GET /api/classes/:classId/students', err, req)
  }
})

// Looks up one student by id regardless of which class they're in - used
// by the Dashboard's "certificate cleared" toast, which only has a
// studentId from a notification row to go on.
app.get('/api/admin/students/:id', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM students WHERE id = $1', [req.params.id])
    const student = result.rows[0]
    if (!student) return res.status(404).json({ error: 'Student not found' })
    const course = await getCourse(student.class_id)
    res.json(serializeStudent(student, course))
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch student' })
    await logError('GET /api/admin/students/:id', err, req)
  }
})

app.post('/api/classes/:classId/students', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { name, whatsapp, paymentStatus, notes } = req.body
  if (!name || !name.trim() || !whatsapp || !whatsapp.trim()) {
    return res.status(400).json({ error: 'Name and WhatsApp number are required' })
  }
  try {
    const result = await pool.query(
      `INSERT INTO students (class_id, name, whatsapp, payment_status, notes, status, source)
       VALUES ($1, $2, $3, $4, $5, 'active', 'admin') RETURNING *`,
      [req.params.classId, name.trim(), whatsapp.trim(), paymentStatus || 'unpaid', notes || '']
    )
    const s = result.rows[0]
    await addNotification('section', 'New student enrolled', `${s.name} was added to a Lash Training class.`, { studentId: s.id })
    const course = await getCourse(req.params.classId)
    res.status(201).json(serializeStudent(s, course))
  } catch (err) {
    res.status(500).json({ error: 'Failed to add student' })
    await logError('POST /api/classes/:classId/students', err, req)
  }
})

app.patch('/api/classes/:classId/students/:studentId', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { paymentStatus, notes } = req.body
  try {
    const result = await pool.query(
      `UPDATE students SET payment_status = COALESCE($1, payment_status),
       notes = COALESCE($2, notes)
       WHERE id = $3 AND class_id = $4 RETURNING *`,
      [paymentStatus, notes, req.params.studentId, req.params.classId]
    )
    if (result.rows.length === 0) return res.status(404).json({ error: 'Student not found' })
    const course = await getCourse(req.params.classId)
    res.json(serializeStudent(result.rows[0], course))
  } catch (err) {
    res.status(500).json({ error: 'Failed to update student' })
    await logError('PATCH /api/classes/:classId/students/:studentId', err, req)
  }
})

// Lets Retha delete an "awaiting payment" enrolment that never completed -
// these aren't current students, but they're still rows in the same table.
app.delete('/api/classes/:classId/students/:studentId', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  try {
    const result = await pool.query(
      'DELETE FROM students WHERE id = $1 AND class_id = $2 RETURNING id',
      [req.params.studentId, req.params.classId]
    )
    if (result.rows.length === 0) return res.status(404).json({ error: 'Student not found' })
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to remove student' })
    await logError('DELETE /api/classes/:classId/students/:studentId', err, req)
  }
})

// Admin-added students never get a public_token at creation (orders/website
// enrolments do) - this creates one on first use, so "Copy balance link"
// always has something to copy.
app.post('/api/classes/:classId/students/:studentId/ensure-token', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  try {
    const existing = await pool.query(
      'SELECT public_token FROM students WHERE id = $1 AND class_id = $2',
      [req.params.studentId, req.params.classId]
    )
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Student not found' })
    let token = existing.rows[0].public_token
    if (!token) {
      token = crypto.randomBytes(24).toString('hex')
      await pool.query('UPDATE students SET public_token = $1 WHERE id = $2', [token, req.params.studentId])
    }
    const siteUrl = ozow.CUSTOMER_SITE_URL || payflex.CUSTOMER_SITE_URL || ''
    res.json({ token, link: `${siteUrl}/?enrolment=${token}` })
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate link' })
    await logError('POST /api/classes/:classId/students/:studentId/ensure-token', err, req)
  }
})

// Records the actual start/end dates Retha confirmed with a student -
// start defaults to preferred_start_date and end to start + the course's
// duration_days in the frontend's dialog, but both are freely editable
// here (holidays, changes), and this is also how an already-confirmed
// pair gets corrected later. Reminders and message templates use end_date
// only, never preferred_start_date.
app.patch('/api/classes/:classId/students/:studentId/dates', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { startDate, endDate } = req.body
  if (!startDate || !endDate || isNaN(new Date(startDate).getTime()) || isNaN(new Date(endDate).getTime())) {
    return res.status(400).json({ error: 'A valid start date and end date are required' })
  }
  if (new Date(endDate) < new Date(startDate)) {
    return res.status(400).json({ error: 'End date must be on or after the start date' })
  }
  try {
    const result = await pool.query(
      `UPDATE students SET start_date = $1, end_date = $2 WHERE id = $3 AND class_id = $4 RETURNING *`,
      [startDate, endDate, req.params.studentId, req.params.classId]
    )
    if (result.rows.length === 0) return res.status(404).json({ error: 'Student not found' })
    const course = await getCourse(req.params.classId)
    res.json(serializeStudent(result.rows[0], course))
  } catch (err) {
    res.status(500).json({ error: 'Failed to save course dates' })
    await logError('PATCH /api/classes/:classId/students/:studentId/dates', err, req)
  }
})

// Marks a student as having finished the course, so they move from Current
// students to Past students without losing their history. If tuition
// isn't fully paid yet, the certificate is held back (certificateOnHold)
// until the balance is settled - the frontend warns about this before
// calling here (see completeStudent's ConfirmDialog). certificateOnHold
// itself is always derived fresh from the real balance via
// recalculateStudentBalance, the same function every payment path uses,
// rather than computed separately here.
app.patch('/api/classes/:classId/students/:studentId/complete', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const studentResult = await client.query(
      'SELECT id FROM students WHERE id = $1 AND class_id = $2 FOR UPDATE', [req.params.studentId, req.params.classId]
    )
    if (studentResult.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Student not found' })
    }
    await client.query(`UPDATE students SET status = 'completed', completed_at = NOW() WHERE id = $1`, [req.params.studentId])
    const outcome = await recalculateStudentBalance(client, req.params.studentId)
    await client.query('COMMIT')
    res.json(serializeStudent(outcome.student, outcome.student.course))
  } catch (err) {
    await client.query('ROLLBACK')
    res.status(500).json({ error: 'Failed to mark student as finished' })
    await logError('PATCH /api/classes/:classId/students/:studentId/complete', err, req)
  } finally {
    client.release()
  }
})

// Undoes a mistaken "Finished course" - moves the student back to Current
// students. certificate_on_hold only ever applies to a 'completed'
// student, so recalculateStudentBalance clears it on its own once status
// is no longer 'completed' - nothing else to do here.
app.patch('/api/classes/:classId/students/:studentId/reactivate', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const studentResult = await client.query(
      'SELECT id FROM students WHERE id = $1 AND class_id = $2 FOR UPDATE', [req.params.studentId, req.params.classId]
    )
    if (studentResult.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Student not found' })
    }
    await client.query(`UPDATE students SET status = 'active', completed_at = NULL WHERE id = $1`, [req.params.studentId])
    const outcome = await recalculateStudentBalance(client, req.params.studentId)
    await client.query('COMMIT')
    res.json(serializeStudent(outcome.student, outcome.student.course))
  } catch (err) {
    await client.query('ROLLBACK')
    res.status(500).json({ error: 'Failed to move student back to current students' })
    await logError('PATCH /api/classes/:classId/students/:studentId/reactivate', err, req)
  } finally {
    client.release()
  }
})

// ── Student payments ledger ──────────────────────────────────────────────
// One row per payment, manual or gateway (see applyStudentOutcome in
// paymentOutcomes.js for the gateway side) - amount_paid/payment_status/
// status/certificate_on_hold are always recomputed from this table's
// total via recalculateStudentBalance, never hand-incremented, so
// recording, correcting or deleting a payment here keeps everything else
// consistent automatically.
app.get('/api/classes/:classId/students/:studentId/payments', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT p.*, u.username AS created_by_username FROM student_payments p
       LEFT JOIN users u ON u.id = p.created_by
       WHERE p.student_id = $1 ORDER BY p.created_at DESC`,
      [req.params.studentId]
    )
    res.json(result.rows.map((p) => ({
      id: p.id, amount: parseFloat(p.amount), source: p.source, note: p.note,
      createdAt: p.created_at, createdBy: p.created_by_username,
    })))
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch payments' })
    await logError('GET /api/classes/:classId/students/:studentId/payments', err, req)
  }
})

app.post('/api/classes/:classId/students/:studentId/payments', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const amount = parseFloat(req.body.amount)
  const note = String(req.body.note || '').trim() || null
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'amount must be a positive number' })
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const studentResult = await client.query(
      'SELECT id FROM students WHERE id = $1 AND class_id = $2 FOR UPDATE', [req.params.studentId, req.params.classId]
    )
    if (studentResult.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Student not found' })
    }
    await client.query(
      `INSERT INTO student_payments (student_id, amount, source, note, created_by) VALUES ($1, $2, 'manual', $3, $4)`,
      [req.params.studentId, amount.toFixed(2), note, req.user.id]
    )
    const outcome = await recalculateStudentBalance(client, req.params.studentId)
    await client.query('COMMIT')
    await addAuditLog(req.user.id, req.user.username, 'STUDENT_PAYMENT_RECORDED',
      `Recorded a payment of R${amount.toFixed(2)} for student #${req.params.studentId}`, req.ip)
    res.status(201).json({
      student: serializeStudent(outcome.student, outcome.student.course),
      certificateJustCleared: outcome.certificateJustCleared,
    })
  } catch (err) {
    await client.query('ROLLBACK')
    res.status(500).json({ error: 'Failed to record payment' })
    await logError('POST /api/classes/:classId/students/:studentId/payments', err, req)
  } finally {
    client.release()
  }
})

app.delete('/api/classes/:classId/students/:studentId/payments/:paymentId', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const studentResult = await client.query(
      'SELECT id FROM students WHERE id = $1 AND class_id = $2 FOR UPDATE', [req.params.studentId, req.params.classId]
    )
    if (studentResult.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Student not found' })
    }
    const deleteResult = await client.query(
      'DELETE FROM student_payments WHERE id = $1 AND student_id = $2 RETURNING amount',
      [req.params.paymentId, req.params.studentId]
    )
    if (deleteResult.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Payment not found' })
    }
    const outcome = await recalculateStudentBalance(client, req.params.studentId)
    await client.query('COMMIT')
    await addAuditLog(req.user.id, req.user.username, 'STUDENT_PAYMENT_DELETED',
      `Deleted a R${parseFloat(deleteResult.rows[0].amount).toFixed(2)} payment for student #${req.params.studentId}`, req.ip)
    res.json({
      student: serializeStudent(outcome.student, outcome.student.course),
      certificateJustReHeld: outcome.certificateJustReHeld,
    })
  } catch (err) {
    await client.query('ROLLBACK')
    res.status(500).json({ error: 'Failed to delete payment' })
    await logError('DELETE /api/classes/:classId/students/:studentId/payments/:paymentId', err, req)
  } finally {
    client.release()
  }
})

// ── Orders ────────────────────────────────────────────────────────────────────
// Public: the customer site has no login and must be able to place orders.
const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim())

// Catches an over-length field before it reaches the database as a raw,
// unfriendly "value too long for type character varying(255)" error - every
// public order/enrolment/pre-order route below checks its own free-text
// fields against these before doing anything else.
const FIELD_MAX_LENGTHS = { name: 255, email: 255, address: 255, suburb: 255, city: 255, postalCode: 20, notes: 2000 }
const isTooLong = (value, max) => typeof value === 'string' && value.length > max

// Training runs Tuesday to Saturday (same days as pickup) - a preferred
// start date must be one of those days and strictly in the future, in SA's
// own timezone rather than the server's.
function isValidFutureCourseDate(dateStr) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false
  // Built from the string's own year/month/day at UTC midnight, not by
  // parsing "+02:00" - that would shift the instant back into the previous
  // UTC day and get this calendar date's weekday wrong.
  const [year, month, day] = dateStr.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (isNaN(date.getTime())) return false
  const nowSAST = new Date(Date.now() + 2 * 60 * 60 * 1000)
  const todaySAST = new Date(Date.UTC(nowSAST.getUTCFullYear(), nowSAST.getUTCMonth(), nowSAST.getUTCDate()))
  if (date <= todaySAST) return false
  const dayOfWeek = date.getUTCDay() // 0 Sun .. 6 Sat
  return dayOfWeek >= 2 && dayOfWeek <= 6 // Tuesday to Saturday
}

// ── Courses ───────────────────────────────────────────────────────────────────
app.get('/api/courses', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM courses WHERE is_active = TRUE ORDER BY id ASC')
    res.json(result.rows.map(c => ({
      id: c.id, name: c.name, durationDays: c.duration_days,
      price: parseFloat(c.price), deposit: parseFloat(c.deposit),
    })))
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch courses' })
    await logError('GET /api/courses', err, req)
  }
})

// ── Dashboard calendar ────────────────────────────────────────────────────────
// Training start dates and orders placed in a given month, for the admin
// dashboard's business calendar. One call instead of the dashboard fetching
// every class's students plus every order just to find what falls in a month.
app.get('/api/dashboard/calendar', authenticate, requireRole('sysadmin', 'owner', 'staff'), async (req, res) => {
  const month = req.query.month
  if (!/^\d{4}-\d{2}$/.test(month || '')) {
    return res.status(400).json({ error: 'month must be in YYYY-MM format' })
  }
  const [year, mon] = month.split('-').map(Number)
  const start = new Date(year, mon - 1, 1)
  const end = new Date(year, mon, 1)
  try {
    const includeTest = await canIncludeTestData(req)
    const studentsResult = await pool.query(
      `SELECT s.id, s.class_id, s.name, s.status, s.preferred_start_date, s.amount_paid,
              c.name AS course_name, c.price AS course_price
       FROM students s
       LEFT JOIN courses c ON c.id = s.class_id
       WHERE s.status IN ('active', 'awaiting_payment')
         AND s.preferred_start_date >= $1 AND s.preferred_start_date < $2
         AND ($3::boolean OR s.is_test = FALSE)
       ORDER BY s.preferred_start_date ASC`,
      [start, end, includeTest]
    )
    // Students' payment amounts are owner/sysadmin only everywhere else
    // (classes/:id/students denies staff outright) - staff get whether a
    // balance is owed, never the figure itself.
    const isStaff = req.user.role === 'staff'
    const students = studentsResult.rows.map(s => {
      const amountPaid = parseFloat(s.amount_paid || 0)
      const price = s.course_price !== null ? parseFloat(s.course_price) : null
      const balance = price !== null ? Math.max(0, price - amountPaid) : null
      return {
        id: s.id,
        classId: s.class_id,
        courseName: s.course_name,
        name: s.name,
        status: s.status,
        preferredStartDate: s.preferred_start_date,
        hasBalance: balance !== null && balance > 0,
        balance: isStaff ? null : balance,
      }
    })

    const ordersResult = await pool.query(
      `SELECT id, customer_name, total, status, payment_status, created_at
       FROM orders
       WHERE created_at >= $1 AND created_at < $2
         AND ($3::boolean OR is_test = FALSE)
       ORDER BY created_at ASC`,
      [start, end, includeTest]
    )
    const orders = ordersResult.rows.map(o => ({
      id: o.id,
      customerName: o.customer_name,
      total: parseFloat(o.total),
      status: o.status,
      paymentStatus: o.payment_status,
      createdAt: o.created_at,
      needsConfirmation: o.payment_status === 'paid' && o.status !== 'confirmed',
    }))

    const preordersResult = await pool.query(
      `SELECT pre.id, pre.status, pre.promised_by_date, pre.customer_name, prod.name AS product_name
       FROM preorders pre
       JOIN products prod ON prod.id = pre.product_id
       WHERE pre.promised_by_date >= $1 AND pre.promised_by_date < $2
         AND ($3::boolean OR pre.is_test = FALSE)
       ORDER BY pre.promised_by_date ASC`,
      [start, end, includeTest]
    )
    const preorders = preordersResult.rows.map(p => ({
      id: p.id,
      productName: p.product_name,
      customerName: maskName(p.customer_name),
      status: p.status,
      promisedByDate: p.promised_by_date,
    }))

    res.json({ students, orders, preorders })
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch calendar data' })
    await logError('GET /api/dashboard/calendar', err, req)
  }
})

app.post('/api/orders', orderCreationIpLimiter, orderCreationPhoneLimiter, requireNotInMaintenance, async (req, res) => {
  const {
    customerName, customerPhone, customerEmail, items, fulfilmentMethod, paymentMethod,
    deliveryAddress, deliverySuburb, deliveryCity, deliveryPostalCode, deliveryNotes,
  } = req.body
  if (!customerName || !customerPhone || !items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Missing required fields' })
  }
  if (isTooLong(customerName, FIELD_MAX_LENGTHS.name) || isTooLong(customerEmail, FIELD_MAX_LENGTHS.email) ||
      isTooLong(deliveryAddress, FIELD_MAX_LENGTHS.address) || isTooLong(deliverySuburb, FIELD_MAX_LENGTHS.suburb) ||
      isTooLong(deliveryCity, FIELD_MAX_LENGTHS.city) || isTooLong(deliveryPostalCode, FIELD_MAX_LENGTHS.postalCode) ||
      isTooLong(deliveryNotes, FIELD_MAX_LENGTHS.notes)) {
    return res.status(400).json({ error: 'One of the fields is too long.' })
  }
  if (items.length > 100 || items.some(i => typeof i !== 'object' || i === null)) {
    return res.status(400).json({ error: 'Invalid order items.' })
  }
  const normalisedPhone = normaliseSaPhone(customerPhone)
  if (!normalisedPhone) {
    return res.status(400).json({
      error: "We're only able to serve customers in South Africa for now, so please use a South African number, for example 082 123 4567."
    })
  }
  if (!['delivery', 'pickup'].includes(fulfilmentMethod)) {
    return res.status(400).json({ error: 'Please choose delivery or pickup.' })
  }
  if (fulfilmentMethod === 'delivery' &&
      (!deliveryAddress?.trim() || !deliverySuburb?.trim() || !deliveryCity?.trim() || !deliveryPostalCode?.trim())) {
    return res.status(400).json({ error: 'Please complete your delivery address.' })
  }
  if (!['ozow', 'payflex'].includes(paymentMethod)) {
    return res.status(400).json({ error: "We're only able to take online payments at the moment." })
  }
  const settings = await getSystemSettings(req)
  if (!isProviderEnabled(paymentMethod, settings)) {
    return res.status(503).json({
      error: "Online payments are taking a short break. Please message us on WhatsApp at 082 685 5399 and we'll gladly help you place your order."
    })
  }
  if (paymentMethod === 'payflex' && !isValidEmail(customerEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address to pay with Payflex.' })
  }
  try {
    // Look up every product server-side - price and total are never trusted
    // from the browser, and unknown or inactive products are rejected.
    const productIds = items.map(i => parseInt(i.id)).filter(n => !isNaN(n))
    const productResult = productIds.length
      ? await pool.query('SELECT * FROM products WHERE id = ANY($1)', [productIds])
      : { rows: [] }
    const productsById = {}
    productResult.rows.forEach(p => { productsById[p.id] = p })

    // A product with lash length/curl options requires a valid, active,
    // in-stock option; a product without any never looks at variantId.
    const variantResult = productIds.length
      ? await pool.query('SELECT * FROM product_variants WHERE product_id = ANY($1)', [productIds])
      : { rows: [] }
    const variantsByProduct = {}
    variantResult.rows.forEach(v => {
      if (!variantsByProduct[v.product_id]) variantsByProduct[v.product_id] = []
      variantsByProduct[v.product_id].push(v)
    })

    // Same idea for named custom options (e.g. foundation shades) - a
    // product has one kind of option or the other, never both.
    const customOptionResult = productIds.length
      ? await pool.query('SELECT * FROM product_options WHERE product_id = ANY($1)', [productIds])
      : { rows: [] }
    const customOptionsByProduct = {}
    customOptionResult.rows.forEach(o => {
      if (!customOptionsByProduct[o.product_id]) customOptionsByProduct[o.product_id] = []
      customOptionsByProduct[o.product_id].push(o)
    })

    const orderItems = []
    let subtotal = 0
    for (const item of items) {
      const product = productsById[parseInt(item.id)]
      if (!product || !product.is_active) {
        return res.status(400).json({
          error: `"${item.name || 'One of the items in your cart'}" is no longer available. Please remove it and try again.`
        })
      }
      const qty = parseInt(item.qty)
      if (!qty || qty <= 0) {
        return res.status(400).json({ error: 'Invalid quantity' })
      }

      const productVariants = variantsByProduct[product.id] || []
      let variant = null
      if (productVariants.length > 0) {
        variant = productVariants.find(v => v.id === parseInt(item.variantId))
        if (!variant || !variant.is_active) {
          return res.status(400).json({
            error: `Please choose a length for "${product.name}" before adding it to your cart.`
          })
        }
        if (qty > variant.stock_quantity) {
          return res.status(400).json({
            error: `Only ${variant.stock_quantity} left of "${product.name}" in ${variant.length_mm}mm, ${variant.curl} curl. Please lower the quantity.`
          })
        }
      }

      let customOption = null
      if (product.option_label) {
        const productCustomOptions = customOptionsByProduct[product.id] || []
        customOption = productCustomOptions.find(o => o.id === parseInt(item.productOptionId))
        if (!customOption || !customOption.is_active) {
          return res.status(400).json({
            error: `Please choose a ${product.option_label.toLowerCase()} for "${product.name}" before adding it to your cart.`
          })
        }
        if (qty > customOption.stock_quantity) {
          return res.status(400).json({
            error: `Only ${customOption.stock_quantity} left of "${product.name}" in ${customOption.name}. Please lower the quantity.`
          })
        }
      }

      const { price, originalPrice, saveAmount } = getEffectivePrice(product, variant || customOption)
      subtotal += price * qty
      orderItems.push({
        productId: product.id,
        name: product.name,
        qty,
        price,
        originalPrice,
        discountAmount: saveAmount,
        variantId: variant ? variant.id : null,
        lengthMm: variant ? variant.length_mm : null,
        curl: variant ? variant.curl : null,
        productOptionId: customOption ? customOption.id : null,
        optionName: customOption ? customOption.name : null,
      })
    }

    const deliveryFee = fulfilmentMethod === 'delivery' ? DELIVERY_FEE : 0
    const total = subtotal + deliveryFee
    const publicToken = crypto.randomBytes(24).toString('hex')

    const orderResult = await pool.query(
      `INSERT INTO orders (
         customer_name, customer_phone, customer_email, total, fulfilment_method, subtotal, delivery_fee,
         delivery_address, delivery_suburb, delivery_city, delivery_postal_code, delivery_notes,
         payment_method, public_token
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING *`,
      [
        customerName, normalisedPhone, (customerEmail || '').trim() || null, total, fulfilmentMethod, subtotal, deliveryFee,
        fulfilmentMethod === 'delivery' ? deliveryAddress.trim() : null,
        fulfilmentMethod === 'delivery' ? deliverySuburb.trim() : null,
        fulfilmentMethod === 'delivery' ? deliveryCity.trim() : null,
        fulfilmentMethod === 'delivery' ? deliveryPostalCode.trim() : null,
        fulfilmentMethod === 'delivery' ? ((deliveryNotes || '').trim() || null) : null,
        paymentMethod, publicToken,
      ]
    )
    const order = orderResult.rows[0]
    for (const item of orderItems) {
      await pool.query(
        `INSERT INTO order_items (order_id, product_id, product_name, qty, price, original_price, discount_amount, variant_id, length_mm, curl, product_option_id, option_name)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [order.id, item.productId, item.name, item.qty, item.price, item.originalPrice, item.discountAmount, item.variantId, item.lengthMm, item.curl, item.productOptionId, item.optionName]
      )
    }
    await addNotification('order', 'New order received',
      `${customerName} placed a ${fulfilmentMethod} order for ${orderItems.length} item${orderItems.length !== 1 ? 's' : ''} totalling R${total}.`,
      { orderId: order.id })
    console.log('New order:', order.id)
    res.status(201).json({ success: true, orderId: order.id, orderToken: order.public_token })
  } catch (err) {
    res.status(500).json({ error: 'Failed to save order' })
    await logError('POST /api/orders', err, req)
  }
})

app.get('/api/orders', authenticate, async (req, res) => {
  try {
    const view = ['active', 'archived'].includes(req.query.view) ? req.query.view : 'all'
    const conditions = []
    if (view === 'active') conditions.push('archived = FALSE')
    if (view === 'archived') conditions.push('archived = TRUE')
    if (!(await canIncludeTestData(req))) conditions.push('is_test = FALSE')
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
    const ordersResult = await pool.query(`SELECT * FROM orders ${where} ORDER BY created_at DESC`)
    const orders = ordersResult.rows
    for (const order of orders) {
      const itemsResult = await pool.query(
        `SELECT oi.*, p.option_label FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = $1`,
        [order.id]
      )
      order.items = itemsResult.rows.map(i => ({
        id: i.product_id,
        name: i.product_name,
        qty: i.qty,
        price: parseFloat(i.price),
        originalPrice: i.original_price !== null ? parseFloat(i.original_price) : parseFloat(i.price),
        discountAmount: parseFloat(i.discount_amount) || 0,
        variantId: i.variant_id,
        lengthMm: i.length_mm,
        curl: i.curl,
        productOptionId: i.product_option_id,
        optionName: i.option_name,
        optionLabel: i.option_label,
      }))
      const latestOzowResult = await pool.query(
        'SELECT ozow_transaction_id, status FROM ozow_payments WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1',
        [order.id]
      )
      const latestOzow = latestOzowResult.rows[0]
      const latestPayflexResult = await pool.query(
        'SELECT payflex_order_id, status FROM payflex_payments WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1',
        [order.id]
      )
      const latestPayflex = latestPayflexResult.rows[0]
      order.customerName = order.customer_name
      order.customerPhone = order.customer_phone
      order.customerEmail = order.customer_email
      order.createdAt = order.created_at
      order.total = parseFloat(order.total)
      order.fulfilmentMethod = order.fulfilment_method
      order.subtotal = order.subtotal !== null ? parseFloat(order.subtotal) : null
      order.deliveryFee = order.delivery_fee !== null ? parseFloat(order.delivery_fee) : null
      order.deliveryAddress = order.delivery_address
      order.deliverySuburb = order.delivery_suburb
      order.deliveryCity = order.delivery_city
      order.deliveryPostalCode = order.delivery_postal_code
      order.deliveryNotes = order.delivery_notes
      order.paymentMethod = order.payment_method
      order.paymentStatus = order.payment_status
      order.paidAt = order.paid_at
      order.ozowTransactionId = latestOzow ? latestOzow.ozow_transaction_id : null
      order.ozowStatus = latestOzow ? latestOzow.status : null
      order.payflexOrderId = latestPayflex ? latestPayflex.payflex_order_id : null
      order.payflexStatus = latestPayflex ? latestPayflex.status : null
      order.archivedAt = order.archived_at
      order.isTest = order.is_test
    }
    res.json(orders)
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch orders' })
    await logError('GET /api/orders', err, req)
  }
})

// ── Ozow payments ─────────────────────────────────────────────────────────────
app.get('/api/payments/options', async (req, res) => {
  let settings
  try {
    settings = await readSystemSettings()
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch payment options' })
    await logError('GET /api/payments/options', err, req)
    return
  }
  const payflexEnabled = isProviderEnabled('payflex', settings)
  const payflexOptions = { enabled: payflexEnabled, minimumAmount: null, maximumAmount: null }
  if (payflexEnabled) {
    try {
      const config = await payflex.getConfiguration()
      if (config) {
        payflexOptions.minimumAmount = config.minimumAmount
        payflexOptions.maximumAmount = config.maximumAmount
      }
    } catch (err) {
      console.error('Failed to fetch Payflex configuration:', err.message)
    }
  }
  res.json({ ozow: isProviderEnabled('ozow', settings), payflex: payflexOptions })
})

app.post('/api/payments/ozow/start', paymentInitIpLimiter, paymentInitKeyLimiter, requireNotInMaintenance, async (req, res) => {
  const startSettings = await getSystemSettings(req)
  if (!isProviderEnabled('ozow', startSettings)) {
    return res.status(503).json({ error: 'Ozow payments are not available right now.' })
  }
  const { orderToken } = req.body
  if (!orderToken) return res.status(400).json({ error: 'Missing order token' })
  try {
    const orderResult = await pool.query('SELECT * FROM orders WHERE public_token = $1', [orderToken])
    const order = orderResult.rows[0]
    if (!order) return res.status(404).json({ error: 'Order not found' })
    if (order.payment_method !== 'ozow') {
      return res.status(400).json({ error: 'This order is not set up for Ozow payment.' })
    }
    if (order.payment_status === 'paid') {
      return res.status(400).json({ error: 'This order has already been paid.' })
    }
    if (order.status === 'confirmed') {
      return res.status(400).json({ error: 'This order has already been confirmed.' })
    }

    const { transactionReference, amountStr, fields } = ozow.buildOzowFields(order.id, order.total)
    await pool.query(
      `INSERT INTO ozow_payments (order_id, transaction_reference, amount, status, is_test)
       VALUES ($1, $2, $3, 'started', $4)`,
      [order.id, transactionReference, amountStr, ozow.OZOW_IS_TEST]
    )
    await markOrderTestIfNeeded(order.id, ozow.OZOW_IS_TEST)
    res.json({ action: 'https://pay.ozow.com/', fields })
  } catch (err) {
    res.status(500).json({ error: 'Failed to start Ozow payment' })
    await logError('POST /api/payments/ozow/start', err, req)
  }
})

app.post('/api/payments/payflex/start', paymentInitIpLimiter, paymentInitKeyLimiter, requireNotInMaintenance, async (req, res) => {
  const startSettings = await getSystemSettings(req)
  if (!isProviderEnabled('payflex', startSettings)) {
    return res.status(503).json({ error: 'Payflex payments are not available right now.' })
  }
  const { orderToken } = req.body
  if (!orderToken) return res.status(400).json({ error: 'Missing order token' })
  try {
    const orderResult = await pool.query('SELECT * FROM orders WHERE public_token = $1', [orderToken])
    const order = orderResult.rows[0]
    if (!order) return res.status(404).json({ error: 'Order not found' })
    if (order.payment_method !== 'payflex') {
      return res.status(400).json({ error: 'This order is not set up for Payflex payment.' })
    }
    if (order.payment_status === 'paid') {
      return res.status(400).json({ error: 'This order has already been paid.' })
    }
    if (order.status === 'confirmed') {
      return res.status(400).json({ error: 'This order has already been confirmed.' })
    }

    const config = await payflex.getConfiguration()
    const total = parseFloat(order.total)
    if (!payflex.isAmountWithinRange(total, config)) {
      return res.status(400).json({
        error: `Payflex is only available for orders between R${config.minimumAmount} and R${config.maximumAmount}.`
      })
    }

    const itemsResult = await pool.query('SELECT * FROM order_items WHERE order_id = $1', [order.id])
    const merchantReference = payflex.generateMerchantReference(order.id)
    const payflexOrder = await payflex.createPayflexOrder({
      orderId: order.id,
      amount: total,
      shippingAmount: order.delivery_fee || 0,
      customerName: order.customer_name,
      customerPhone: order.customer_phone,
      email: order.customer_email,
      merchantReference,
      items: itemsResult.rows.map(i => ({
        name: i.product_name,
        sku: i.product_id,
        quantity: i.qty,
        price: i.price,
      })),
    })

    await pool.query(
      `INSERT INTO payflex_payments (order_id, merchant_reference, payflex_order_id, amount, status)
       VALUES ($1, $2, $3, $4, 'started')`,
      [order.id, merchantReference, payflexOrder.payflexOrderId, total.toFixed(2)]
    )
    await markOrderTestIfNeeded(order.id, payflex.PAYFLEX_IS_TEST)
    res.json({ redirectUrl: payflexOrder.redirectUrl })
  } catch (err) {
    res.status(500).json({ error: 'Failed to start Payflex payment' })
    await logError('POST /api/payments/payflex/start', err, req)
  }
})

// In-memory maps of orderId -> last reconcile check timestamp, so a customer
// refreshing the result page repeatedly can't hammer either provider's status API.
const lastOzowCheck = new Map()
const lastPayflexCheck = new Map()

app.get('/api/orders/by-token/:token', async (req, res) => {
  try {
    const orderResult = await pool.query('SELECT * FROM orders WHERE public_token = $1', [req.params.token])
    let order = orderResult.rows[0]
    if (!order) return res.status(404).json({ error: 'Order not found' })

    if (ozow.isOzowConfigured && order.payment_method === 'ozow' &&
        ['unpaid', 'pending'].includes(order.payment_status)) {
      const latestPaymentResult = await pool.query(
        'SELECT * FROM ozow_payments WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1',
        [order.id]
      )
      const latestPayment = latestPaymentResult.rows[0]
      const isRecent = latestPayment && (Date.now() - new Date(latestPayment.created_at).getTime()) < 24 * 60 * 60 * 1000
      const lastCheck = lastOzowCheck.get(order.id) || 0
      if (latestPayment && isRecent && Date.now() - lastCheck > 30000) {
        lastOzowCheck.set(order.id, Date.now())
        await ozow.reconcileOzowPayment(latestPayment.transaction_reference)
        const refreshed = await pool.query('SELECT * FROM orders WHERE id = $1', [order.id])
        order = refreshed.rows[0]
      }
    }

    if (payflex.isPayflexConfigured && order.payment_method === 'payflex' &&
        ['unpaid', 'pending'].includes(order.payment_status)) {
      const latestPaymentResult = await pool.query(
        'SELECT * FROM payflex_payments WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1',
        [order.id]
      )
      const latestPayment = latestPaymentResult.rows[0]
      const isRecent = latestPayment && (Date.now() - new Date(latestPayment.created_at).getTime()) < 24 * 60 * 60 * 1000
      const lastCheck = lastPayflexCheck.get(order.id) || 0
      if (latestPayment && isRecent && Date.now() - lastCheck > 30000) {
        lastPayflexCheck.set(order.id, Date.now())
        await payflex.reconcilePayflexPayment(latestPayment.merchant_reference)
        const refreshed = await pool.query('SELECT * FROM orders WHERE id = $1', [order.id])
        order = refreshed.rows[0]
      }
    }

    const latestOzowResult = await pool.query(
      'SELECT ozow_transaction_id, status FROM ozow_payments WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1',
      [order.id]
    )
    const latestOzow = latestOzowResult.rows[0]
    const latestPayflexResult = await pool.query(
      'SELECT payflex_order_id, status FROM payflex_payments WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1',
      [order.id]
    )
    const latestPayflex = latestPayflexResult.rows[0]
    const itemsResult = await pool.query('SELECT * FROM order_items WHERE order_id = $1', [order.id])

    res.json({
      id: order.id,
      total: parseFloat(order.total),
      fulfilmentMethod: order.fulfilment_method,
      paymentMethod: order.payment_method,
      paymentStatus: order.payment_status,
      status: order.status,
      items: itemsResult.rows.map(i => ({
        name: i.product_name, qty: i.qty, price: parseFloat(i.price),
        originalPrice: i.original_price !== null ? parseFloat(i.original_price) : parseFloat(i.price),
        discountAmount: parseFloat(i.discount_amount) || 0,
        optionName: i.option_name,
      })),
      ozowTransactionId: latestOzow ? latestOzow.ozow_transaction_id : null,
      ozowStatus: latestOzow ? latestOzow.status : null,
      payflexOrderId: latestPayflex ? latestPayflex.payflex_order_id : null,
      payflexStatus: latestPayflex ? latestPayflex.status : null,
    })
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch order' })
    await logError('GET /api/orders/by-token/:token', err, req)
  }
})

app.patch('/api/orders/:token/switch-to-eft', async (req, res) => {
  res.status(410).json({ error: 'Paying by EFT is no longer available. Please try paying again online.' })
})

// Lets a customer switch an unpaid, unconfirmed order to the other online
// payment provider - e.g. after Ozow was cancelled, try Payflex instead.
app.patch('/api/orders/:token/switch-provider', async (req, res) => {
  const { provider } = req.body
  if (!['ozow', 'payflex'].includes(provider)) {
    return res.status(400).json({ error: 'Please choose Ozow or Payflex.' })
  }
  const switchSettings = await getSystemSettings(req)
  if (!isProviderEnabled(provider, switchSettings)) {
    return res.status(503).json({ error: 'That payment method is not available right now.' })
  }
  try {
    const orderResult = await pool.query('SELECT * FROM orders WHERE public_token = $1', [req.params.token])
    const order = orderResult.rows[0]
    if (!order) return res.status(404).json({ error: 'Order not found' })
    if (order.payment_status === 'paid') {
      return res.status(400).json({ error: 'This order has already been paid.' })
    }
    if (order.status === 'confirmed') {
      return res.status(400).json({ error: 'This order has already been confirmed.' })
    }
    if (provider === 'payflex' && !isValidEmail(order.customer_email)) {
      return res.status(400).json({ error: 'Please provide a valid email address to pay with Payflex.' })
    }
    await pool.query(
      `UPDATE orders SET payment_method = $1, payment_status = 'unpaid' WHERE id = $2`,
      [provider, order.id]
    )
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to switch payment method' })
    await logError('PATCH /api/orders/:token/switch-provider', err, req)
  }
})

// ── Training enrolment ───────────────────────────────────────────────────────
app.post('/api/enrolments', orderCreationIpLimiter, orderCreationPhoneLimiter, requireNotInMaintenance, async (req, res) => {
  const { courseId, name, phone, email, preferredStartDate, paymentOption } = req.body
  if (!name || !name.trim() || !phone || !email || !preferredStartDate || !paymentOption) {
    return res.status(400).json({ error: 'Missing required fields' })
  }
  if (isTooLong(name, FIELD_MAX_LENGTHS.name) || isTooLong(email, FIELD_MAX_LENGTHS.email)) {
    return res.status(400).json({ error: 'One of the fields is too long.' })
  }
  const normalisedPhone = normaliseSaPhone(phone)
  if (!normalisedPhone) {
    return res.status(400).json({
      error: "We're only able to serve customers in South Africa for now, so please use a South African number, for example 082 123 4567."
    })
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' })
  }
  if (!['deposit_ozow', 'full_ozow', 'full_payflex'].includes(paymentOption)) {
    return res.status(400).json({ error: 'Please choose how you would like to pay.' })
  }
  if (!isValidFutureCourseDate(preferredStartDate)) {
    return res.status(400).json({ error: 'Please choose a future Tuesday to Saturday date for your preferred start.' })
  }
  const provider = paymentOption === 'full_payflex' ? 'payflex' : 'ozow'
  const enrolSettings = await getSystemSettings(req)
  if (!isProviderEnabled(provider, enrolSettings)) {
    return res.status(503).json({
      error: "Online payments are taking a short break. Please message us on WhatsApp at 082 685 5399 and we'll gladly help you enrol."
    })
  }
  try {
    const course = await getCourse(courseId)
    if (!course || !course.is_active) {
      return res.status(400).json({ error: 'Please choose a course.' })
    }
    const amount = paymentOption === 'deposit_ozow' ? parseFloat(course.deposit) : parseFloat(course.price)

    if (provider === 'payflex') {
      const config = await payflex.getConfiguration()
      if (!payflex.isAmountWithinRange(amount, config)) {
        return res.status(400).json({
          error: `Payflex is only available for amounts between R${config.minimumAmount} and R${config.maximumAmount}.`
        })
      }
    }

    const publicToken = crypto.randomBytes(24).toString('hex')
    const studentResult = await pool.query(
      `INSERT INTO students (class_id, name, whatsapp, email, preferred_start_date, payment_status, status, public_token, source)
       VALUES ($1, $2, $3, $4, $5, 'unpaid', 'awaiting_payment', $6, 'website') RETURNING *`,
      [course.id, name.trim(), normalisedPhone, email.trim(), preferredStartDate, publicToken]
    )
    const student = studentResult.rows[0]

    if (provider === 'ozow') {
      const { transactionReference, amountStr, fields } = ozow.buildOzowFields(student.id, amount, {
        bankReferenceLabel: `HBH Training ${student.id}`,
      })
      await pool.query(
        `INSERT INTO ozow_payments (student_id, transaction_reference, amount, status, is_test, purpose)
         VALUES ($1, $2, $3, 'started', $4, $5)`,
        [student.id, transactionReference, amountStr, ozow.OZOW_IS_TEST, paymentOption === 'deposit_ozow' ? 'deposit' : 'full']
      )
      await markStudentTestIfNeeded(student.id, ozow.OZOW_IS_TEST)
      await addNotification('section', 'New training enrolment',
        `${student.name} started enrolling for ${course.name}.`, { studentId: student.id })
      return res.status(201).json({ success: true, enrolmentToken: publicToken, action: 'https://pay.ozow.com/', fields })
    }

    const merchantReference = payflex.generateMerchantReference(student.id)
    const payflexOrder = await payflex.createPayflexOrder({
      amount,
      description: `Hair By Her training: ${course.name}`,
      customerName: name.trim(),
      customerPhone: normalisedPhone,
      email: email.trim(),
      merchantReference,
      items: [{ name: course.name, sku: course.id, quantity: 1, price: amount }],
    })
    await pool.query(
      `INSERT INTO payflex_payments (student_id, merchant_reference, payflex_order_id, amount, status, purpose)
       VALUES ($1, $2, $3, $4, 'started', 'full')`,
      [student.id, merchantReference, payflexOrder.payflexOrderId, amount.toFixed(2)]
    )
    await markStudentTestIfNeeded(student.id, payflex.PAYFLEX_IS_TEST)
    await addNotification('section', 'New training enrolment',
      `${student.name} started enrolling for ${course.name}.`, { studentId: student.id })
    res.status(201).json({ success: true, enrolmentToken: publicToken, redirectUrl: payflexOrder.redirectUrl })
  } catch (err) {
    res.status(500).json({ error: 'Failed to create enrolment' })
    await logError('POST /api/enrolments', err, req)
  }
})

app.get('/api/enrolments/by-token/:token', async (req, res) => {
  try {
    const studentResult = await pool.query('SELECT * FROM students WHERE public_token = $1', [req.params.token])
    let student = studentResult.rows[0]
    if (!student) return res.status(404).json({ error: 'Enrolment not found' })

    if (ozow.isOzowConfigured) {
      const latestResult = await pool.query(
        'SELECT * FROM ozow_payments WHERE student_id = $1 ORDER BY created_at DESC LIMIT 1', [student.id]
      )
      const latest = latestResult.rows[0]
      const isRecent = latest && (Date.now() - new Date(latest.created_at).getTime()) < 24 * 60 * 60 * 1000
      const lastCheck = lastOzowCheck.get(`student-${student.id}`) || 0
      if (latest && ['started', 'pending'].includes(latest.status) && isRecent && Date.now() - lastCheck > 30000) {
        lastOzowCheck.set(`student-${student.id}`, Date.now())
        await ozow.reconcileOzowPayment(latest.transaction_reference)
        const refreshed = await pool.query('SELECT * FROM students WHERE id = $1', [student.id])
        student = refreshed.rows[0]
      }
    }

    if (payflex.isPayflexConfigured) {
      const latestResult = await pool.query(
        'SELECT * FROM payflex_payments WHERE student_id = $1 ORDER BY created_at DESC LIMIT 1', [student.id]
      )
      const latest = latestResult.rows[0]
      const isRecent = latest && (Date.now() - new Date(latest.created_at).getTime()) < 24 * 60 * 60 * 1000
      const lastCheck = lastPayflexCheck.get(`student-${student.id}`) || 0
      if (latest && ['started', 'pending'].includes(latest.status) && isRecent && Date.now() - lastCheck > 30000) {
        lastPayflexCheck.set(`student-${student.id}`, Date.now())
        await payflex.reconcilePayflexPayment(latest.merchant_reference)
        const refreshed = await pool.query('SELECT * FROM students WHERE id = $1', [student.id])
        student = refreshed.rows[0]
      }
    }

    const course = await getCourse(student.class_id)
    const price = course ? parseFloat(course.price) : 0
    const amountPaid = parseFloat(student.amount_paid)
    const balance = Math.max(0, price - amountPaid)

    const latestOzowResult = await pool.query(
      'SELECT status FROM ozow_payments WHERE student_id = $1 ORDER BY created_at DESC LIMIT 1', [student.id]
    )
    const latestPayflexResult = await pool.query(
      'SELECT status FROM payflex_payments WHERE student_id = $1 ORDER BY created_at DESC LIMIT 1', [student.id]
    )
    const latestOzowStatus = latestOzowResult.rows[0]?.status || null
    const latestPayflexStatus = latestPayflexResult.rows[0]?.status || null
    const latestIsOzow = latestOzowResult.rows[0] && (!latestPayflexResult.rows[0] ||
      new Date(latestOzowResult.rows[0].created_at) > new Date(latestPayflexResult.rows[0].created_at))

    let payflexAvailableForBalance = false
    if (payflex.isPayflexConfigured && balance > 0) {
      const config = await payflex.getConfiguration()
      payflexAvailableForBalance = payflex.isAmountWithinRange(balance, config)
    }

    res.json({
      courseName: course ? course.name : null,
      price,
      amountPaid,
      balance,
      paymentStatus: student.payment_status,
      status: student.status,
      latestProvider: latestOzowStatus || latestPayflexStatus ? (latestIsOzow ? 'ozow' : 'payflex') : null,
      latestStatus: latestIsOzow ? latestOzowStatus : latestPayflexStatus,
      providers: { ozow: ozow.isOzowConfigured && balance > 0, payflex: payflexAvailableForBalance },
    })
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch enrolment' })
    await logError('GET /api/enrolments/by-token/:token', err, req)
  }
})

app.post('/api/enrolments/:token/pay-balance', paymentInitIpLimiter, paymentInitKeyLimiter, requireNotInMaintenance, async (req, res) => {
  const { provider } = req.body
  if (!['ozow', 'payflex'].includes(provider)) {
    return res.status(400).json({ error: 'Please choose Ozow or Payflex.' })
  }
  const balanceSettings = await getSystemSettings(req)
  if (!isProviderEnabled(provider, balanceSettings)) {
    return res.status(503).json({ error: 'That payment method is not available right now.' })
  }
  try {
    const studentResult = await pool.query('SELECT * FROM students WHERE public_token = $1', [req.params.token])
    const student = studentResult.rows[0]
    if (!student) return res.status(404).json({ error: 'Enrolment not found' })
    const course = await getCourse(student.class_id)
    if (!course) return res.status(400).json({ error: 'Course not found' })
    const balance = parseFloat(course.price) - parseFloat(student.amount_paid)
    if (balance <= 0) {
      return res.status(400).json({ error: 'There is nothing left to pay on this enrolment.' })
    }

    if (provider === 'ozow') {
      const { transactionReference, amountStr, fields } = ozow.buildOzowFields(student.id, balance, {
        bankReferenceLabel: `HBH Balance ${student.id}`,
      })
      await pool.query(
        `INSERT INTO ozow_payments (student_id, transaction_reference, amount, status, is_test, purpose)
         VALUES ($1, $2, $3, 'started', $4, 'balance')`,
        [student.id, transactionReference, amountStr, ozow.OZOW_IS_TEST]
      )
      await markStudentTestIfNeeded(student.id, ozow.OZOW_IS_TEST)
      return res.json({ action: 'https://pay.ozow.com/', fields })
    }

    const config = await payflex.getConfiguration()
    if (!payflex.isAmountWithinRange(balance, config)) {
      return res.status(400).json({
        error: `Payflex is only available for amounts between R${config.minimumAmount} and R${config.maximumAmount}.`
      })
    }
    const merchantReference = payflex.generateMerchantReference(student.id)
    const payflexOrder = await payflex.createPayflexOrder({
      amount: balance,
      description: `Hair By Her training balance: ${course.name}`,
      customerName: student.name,
      customerPhone: student.whatsapp,
      email: student.email,
      merchantReference,
      items: [{ name: `${course.name} balance`, sku: course.id, quantity: 1, price: balance }],
    })
    await pool.query(
      `INSERT INTO payflex_payments (student_id, merchant_reference, payflex_order_id, amount, status, purpose)
       VALUES ($1, $2, $3, $4, 'started', 'balance')`,
      [student.id, merchantReference, payflexOrder.payflexOrderId, balance.toFixed(2)]
    )
    await markStudentTestIfNeeded(student.id, payflex.PAYFLEX_IS_TEST)
    res.json({ redirectUrl: payflexOrder.redirectUrl })
  } catch (err) {
    res.status(500).json({ error: 'Failed to start balance payment' })
    await logError('POST /api/enrolments/:token/pay-balance', err, req)
  }
})

// Retries the most recent payment attempt exactly as it was (same provider,
// same amount and purpose) - for when a deposit or full-price attempt was
// cancelled or failed, before anything has been paid. Pay-balance above is
// for a *new* balance payment once something already has been.
app.post('/api/enrolments/:token/retry', paymentInitIpLimiter, paymentInitKeyLimiter, requireNotInMaintenance, async (req, res) => {
  try {
    const retrySettings = await getSystemSettings(req)
    const studentResult = await pool.query('SELECT * FROM students WHERE public_token = $1', [req.params.token])
    const student = studentResult.rows[0]
    if (!student) return res.status(404).json({ error: 'Enrolment not found' })

    const [latestOzowResult, latestPayflexResult] = await Promise.all([
      pool.query('SELECT * FROM ozow_payments WHERE student_id = $1 ORDER BY created_at DESC LIMIT 1', [student.id]),
      pool.query('SELECT * FROM payflex_payments WHERE student_id = $1 ORDER BY created_at DESC LIMIT 1', [student.id]),
    ])
    const latestOzow = latestOzowResult.rows[0]
    const latestPayflex = latestPayflexResult.rows[0]
    let latest = null, provider = null
    if (latestOzow && (!latestPayflex || new Date(latestOzow.created_at) > new Date(latestPayflex.created_at))) {
      latest = latestOzow; provider = 'ozow'
    } else if (latestPayflex) {
      latest = latestPayflex; provider = 'payflex'
    }
    if (!latest) return res.status(400).json({ error: 'There is no previous payment to retry.' })
    if (latest.status === 'paid') return res.status(400).json({ error: 'This has already been paid.' })

    const amount = parseFloat(latest.amount)
    const course = await getCourse(student.class_id)

    if (provider === 'ozow') {
      if (!isProviderEnabled('ozow', retrySettings)) return res.status(503).json({ error: 'Ozow payments are not available right now.' })
      const { transactionReference, amountStr, fields } = ozow.buildOzowFields(student.id, amount, {
        bankReferenceLabel: `HBH Training ${student.id}`,
      })
      await pool.query(
        `INSERT INTO ozow_payments (student_id, transaction_reference, amount, status, is_test, purpose)
         VALUES ($1, $2, $3, 'started', $4, $5)`,
        [student.id, transactionReference, amountStr, ozow.OZOW_IS_TEST, latest.purpose]
      )
      await markStudentTestIfNeeded(student.id, ozow.OZOW_IS_TEST)
      return res.json({ action: 'https://pay.ozow.com/', fields })
    }

    if (!isProviderEnabled('payflex', retrySettings)) return res.status(503).json({ error: 'Payflex payments are not available right now.' })
    const merchantReference = payflex.generateMerchantReference(student.id)
    const payflexOrder = await payflex.createPayflexOrder({
      amount,
      description: `Hair By Her training: ${course ? course.name : ''}`,
      customerName: student.name,
      customerPhone: student.whatsapp,
      email: student.email,
      merchantReference,
      items: [{ name: course ? course.name : 'Training', sku: student.class_id, quantity: 1, price: amount }],
    })
    await pool.query(
      `INSERT INTO payflex_payments (student_id, merchant_reference, payflex_order_id, amount, status, purpose)
       VALUES ($1, $2, $3, $4, 'started', $5)`,
      [student.id, merchantReference, payflexOrder.payflexOrderId, amount.toFixed(2), latest.purpose]
    )
    await markStudentTestIfNeeded(student.id, payflex.PAYFLEX_IS_TEST)
    res.json({ redirectUrl: payflexOrder.redirectUrl })
  } catch (err) {
    res.status(500).json({ error: 'Failed to retry payment' })
    await logError('POST /api/enrolments/:token/retry', err, req)
  }
})

// ── Pre-orders ────────────────────────────────────────────────────────────────
// Ozow only, always - never offered as a choice and never accepted from the
// browser as anything else. Refunds through Payflex would affect the
// business's standing with that provider, so Payflex is never wired up here
// at all, even when it's enabled for the shop.
app.post('/api/preorders', orderCreationIpLimiter, orderCreationPhoneLimiter, requireNotInMaintenance, async (req, res) => {
  const {
    productId, name, phone, email, quantity, fulfilmentMethod, acceptedTerms, provider, productOptionId,
    deliveryAddress, deliverySuburb, deliveryCity, deliveryPostalCode, deliveryNotes,
  } = req.body
  if (!productId || !name || !name.trim() || !phone || !email) {
    return res.status(400).json({ error: 'Missing required fields' })
  }
  if (isTooLong(name, FIELD_MAX_LENGTHS.name) || isTooLong(email, FIELD_MAX_LENGTHS.email) ||
      isTooLong(deliveryAddress, FIELD_MAX_LENGTHS.address) || isTooLong(deliverySuburb, FIELD_MAX_LENGTHS.suburb) ||
      isTooLong(deliveryCity, FIELD_MAX_LENGTHS.city) || isTooLong(deliveryPostalCode, FIELD_MAX_LENGTHS.postalCode) ||
      isTooLong(deliveryNotes, FIELD_MAX_LENGTHS.notes)) {
    return res.status(400).json({ error: 'One of the fields is too long.' })
  }
  if (provider !== undefined && provider !== 'ozow') {
    return res.status(400).json({ error: 'Pre-orders can only be paid with Ozow.' })
  }
  const normalisedPhone = normaliseSaPhone(phone)
  if (!normalisedPhone) {
    return res.status(400).json({
      error: "We're only able to serve customers in South Africa for now, so please use a South African number, for example 082 123 4567."
    })
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' })
  }
  if (!['delivery', 'pickup'].includes(fulfilmentMethod)) {
    return res.status(400).json({ error: 'Please choose delivery or pickup.' })
  }
  if (fulfilmentMethod === 'delivery' &&
      (!deliveryAddress?.trim() || !deliverySuburb?.trim() || !deliveryCity?.trim() || !deliveryPostalCode?.trim())) {
    return res.status(400).json({ error: 'Please complete your delivery address.' })
  }
  if (acceptedTerms !== true) {
    return res.status(400).json({ error: 'Please accept the pre-order terms to continue.' })
  }
  const preorderSettings = await getSystemSettings(req)
  if (!isProviderEnabled('ozow', preorderSettings)) {
    return res.status(503).json({
      error: "Online payments are taking a short break. Please message us on WhatsApp at 082 685 5399 and we'll gladly help you secure your pre-order."
    })
  }
  try {
    const productResult = await pool.query('SELECT * FROM products WHERE id = $1', [parseInt(productId)])
    const product = productResult.rows[0]
    if (!product || !product.is_active || product.deleted_at || !product.preorder_enabled) {
      return res.status(400).json({ error: 'This item is not available for pre-order.' })
    }
    const qty = parseInt(quantity) || 1
    if (qty <= 0 || qty > 100) return res.status(400).json({ error: 'Invalid quantity' })

    // Pre-orders are never limited by stock, but a product with custom
    // options still needs a valid, active one chosen.
    let customOption = null
    if (product.option_label) {
      const optionResult = await pool.query(
        'SELECT * FROM product_options WHERE id = $1 AND product_id = $2', [parseInt(productOptionId), product.id]
      )
      customOption = optionResult.rows[0]
      if (!customOption || !customOption.is_active) {
        return res.status(400).json({ error: `Please choose a ${product.option_label.toLowerCase()} before pre-ordering.` })
      }
    }

    // Price and deposit always come from the database - never trusted from
    // the browser.
    const { price: priceAtOrder, originalPrice: originalPriceAtOrder, saveAmount: discountAmount } =
      getEffectivePrice(product, customOption)
    const depositAmount = parseFloat(product.preorder_deposit)
    const deliveryFee = fulfilmentMethod === 'delivery' ? DELIVERY_FEE : 0
    const publicToken = crypto.randomBytes(24).toString('hex')

    const preorderResult = await pool.query(
      `INSERT INTO preorders (
         product_id, quantity, customer_name, customer_phone, customer_email, fulfilment_method,
         delivery_address, delivery_suburb, delivery_city, delivery_postal_code, delivery_notes,
         price_at_order, original_price_at_order, discount_amount, deposit_amount, delivery_fee, public_token, product_option_id, option_name
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
      [
        product.id, qty, name.trim(), normalisedPhone, email.trim(), fulfilmentMethod,
        fulfilmentMethod === 'delivery' ? deliveryAddress.trim() : null,
        fulfilmentMethod === 'delivery' ? deliverySuburb.trim() : null,
        fulfilmentMethod === 'delivery' ? deliveryCity.trim() : null,
        fulfilmentMethod === 'delivery' ? deliveryPostalCode.trim() : null,
        fulfilmentMethod === 'delivery' ? ((deliveryNotes || '').trim() || null) : null,
        priceAtOrder, originalPriceAtOrder, discountAmount, depositAmount, deliveryFee, publicToken,
        customOption ? customOption.id : null, customOption ? customOption.name : null,
      ]
    )
    const preorder = preorderResult.rows[0]

    try {
      const { transactionReference, amountStr, fields } = ozow.buildOzowFields(preorder.id, depositAmount, {
        bankReferenceLabel: `HBH Preorder ${preorder.id}`,
      })
      await pool.query(
        `INSERT INTO ozow_payments (preorder_id, transaction_reference, amount, status, is_test, purpose)
         VALUES ($1, $2, $3, 'started', $4, 'preorder_deposit')`,
        [preorder.id, transactionReference, amountStr, ozow.OZOW_IS_TEST]
      )
      await markPreorderTestIfNeeded(preorder.id, ozow.OZOW_IS_TEST)
      await addNotification('order', 'New pre-order started',
        `${preorder.customer_name} started a pre-order for "${product.name}".`, { preorderId: preorder.id })
      return res.status(201).json({ success: true, preorderToken: publicToken, action: 'https://pay.ozow.com/', fields })
    } catch (startErr) {
      // Starting the Ozow attempt failed - don't leave an orphaned pre-order
      // with no way to pay for it.
      await pool.query('DELETE FROM preorders WHERE id = $1', [preorder.id])
      throw startErr
    }
  } catch (err) {
    res.status(500).json({ error: 'Failed to create pre-order' })
    await logError('POST /api/preorders', err, req)
  }
})

app.get('/api/preorders/by-token/:token', async (req, res) => {
  try {
    const preorderResult = await pool.query('SELECT * FROM preorders WHERE public_token = $1', [req.params.token])
    let preorder = preorderResult.rows[0]
    if (!preorder) return res.status(404).json({ error: 'Pre-order not found' })

    if (ozow.isOzowConfigured) {
      const latestResult = await pool.query(
        'SELECT * FROM ozow_payments WHERE preorder_id = $1 ORDER BY created_at DESC LIMIT 1', [preorder.id]
      )
      const latest = latestResult.rows[0]
      const isRecent = latest && (Date.now() - new Date(latest.created_at).getTime()) < 24 * 60 * 60 * 1000
      const lastCheck = lastOzowCheck.get(`preorder-${preorder.id}`) || 0
      if (latest && ['started', 'pending'].includes(latest.status) && isRecent && Date.now() - lastCheck > 30000) {
        lastOzowCheck.set(`preorder-${preorder.id}`, Date.now())
        await ozow.reconcileOzowPayment(latest.transaction_reference)
        const refreshed = await pool.query('SELECT * FROM preorders WHERE id = $1', [preorder.id])
        preorder = refreshed.rows[0]
      }
    }

    const productResult = await pool.query('SELECT * FROM products WHERE id = $1', [preorder.product_id])
    const product = productResult.rows[0] || null
    const settings = await readSystemSettings()

    const quantity = parseInt(preorder.quantity) || 1
    const priceAtOrder = parseFloat(preorder.price_at_order)
    const deliveryFee = parseFloat(preorder.delivery_fee)
    const amountPaid = parseFloat(preorder.amount_paid)
    const balance = Math.max(0, (priceAtOrder * quantity + deliveryFee) - amountPaid)

    const latestResult = await pool.query(
      'SELECT status FROM ozow_payments WHERE preorder_id = $1 ORDER BY created_at DESC LIMIT 1', [preorder.id]
    )

    res.json({
      productName: product ? product.name : null,
      productId: preorder.product_id,
      quantity,
      price: priceAtOrder,
      deposit: parseFloat(preorder.deposit_amount),
      deliveryFee,
      amountPaid,
      balance,
      status: preorder.status,
      promisedByDate: preorder.promised_by_date,
      leadTime: settings.preorders,
      latestStatus: latestResult.rows[0]?.status || null,
      ozowAvailableForBalance: ozow.isOzowConfigured && balance > 0 && preorder.status === 'arrived',
      optionLabel: product ? product.option_label : null,
      optionName: preorder.option_name,
    })
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch pre-order' })
    await logError('GET /api/preorders/by-token/:token', err, req)
  }
})

app.post('/api/preorders/:token/pay-balance', paymentInitIpLimiter, paymentInitKeyLimiter, requireNotInMaintenance, async (req, res) => {
  const balanceSettings = await getSystemSettings(req)
  if (!isProviderEnabled('ozow', balanceSettings)) {
    return res.status(503).json({ error: 'Ozow payments are not available right now.' })
  }
  try {
    const preorderResult = await pool.query('SELECT * FROM preorders WHERE public_token = $1', [req.params.token])
    const preorder = preorderResult.rows[0]
    if (!preorder) return res.status(404).json({ error: 'Pre-order not found' })
    if (preorder.status !== 'arrived') {
      return res.status(400).json({ error: 'The balance can only be paid once your item has arrived.' })
    }
    const quantity = parseInt(preorder.quantity) || 1
    const balance = (parseFloat(preorder.price_at_order) * quantity + parseFloat(preorder.delivery_fee)) - parseFloat(preorder.amount_paid)
    if (balance <= 0) {
      return res.status(400).json({ error: 'There is nothing left to pay on this pre-order.' })
    }

    const recentResult = await pool.query(
      `SELECT * FROM ozow_payments WHERE preorder_id = $1 AND purpose = 'preorder_balance'
       ORDER BY created_at DESC LIMIT 1`, [preorder.id]
    )
    const recent = recentResult.rows[0]
    if (recent && ['started', 'pending'].includes(recent.status) &&
        (Date.now() - new Date(recent.created_at).getTime()) < 30 * 60 * 1000) {
      return res.status(409).json({ error: 'A balance payment was already started recently. Please check your bank app, or try again shortly.' })
    }

    const { transactionReference, amountStr, fields } = ozow.buildOzowFields(preorder.id, balance, {
      bankReferenceLabel: `HBH Balance ${preorder.id}`,
    })
    await pool.query(
      `INSERT INTO ozow_payments (preorder_id, transaction_reference, amount, status, is_test, purpose)
       VALUES ($1, $2, $3, 'started', $4, 'preorder_balance')`,
      [preorder.id, transactionReference, amountStr, ozow.OZOW_IS_TEST]
    )
    await markPreorderTestIfNeeded(preorder.id, ozow.OZOW_IS_TEST)
    res.json({ action: 'https://pay.ozow.com/', fields })
  } catch (err) {
    res.status(500).json({ error: 'Failed to start balance payment' })
    await logError('POST /api/preorders/:token/pay-balance', err, req)
  }
})

// Retries the most recent Ozow attempt (deposit or balance) exactly as it
// was - for when it was cancelled or failed, before anything was paid.
app.post('/api/preorders/:token/retry', paymentInitIpLimiter, paymentInitKeyLimiter, requireNotInMaintenance, async (req, res) => {
  if (!isProviderEnabled('ozow', await getSystemSettings(req))) {
    return res.status(503).json({ error: 'Ozow payments are not available right now.' })
  }
  try {
    const preorderResult = await pool.query('SELECT * FROM preorders WHERE public_token = $1', [req.params.token])
    const preorder = preorderResult.rows[0]
    if (!preorder) return res.status(404).json({ error: 'Pre-order not found' })

    const latestResult = await pool.query(
      'SELECT * FROM ozow_payments WHERE preorder_id = $1 ORDER BY created_at DESC LIMIT 1', [preorder.id]
    )
    const latest = latestResult.rows[0]
    if (!latest) return res.status(400).json({ error: 'There is no previous payment to retry.' })
    if (latest.status === 'paid') return res.status(400).json({ error: 'This has already been paid.' })

    const { transactionReference, amountStr, fields } = ozow.buildOzowFields(preorder.id, parseFloat(latest.amount), {
      bankReferenceLabel: latest.purpose === 'preorder_balance' ? `HBH Balance ${preorder.id}` : `HBH Preorder ${preorder.id}`,
    })
    await pool.query(
      `INSERT INTO ozow_payments (preorder_id, transaction_reference, amount, status, is_test, purpose)
       VALUES ($1, $2, $3, 'started', $4, $5)`,
      [preorder.id, transactionReference, amountStr, ozow.OZOW_IS_TEST, latest.purpose]
    )
    await markPreorderTestIfNeeded(preorder.id, ozow.OZOW_IS_TEST)
    res.json({ action: 'https://pay.ozow.com/', fields })
  } catch (err) {
    res.status(500).json({ error: 'Failed to retry payment' })
    await logError('POST /api/preorders/:token/retry', err, req)
  }
})

// Confirming an order is when stock actually leaves the shelf. Done inside
// one transaction: every item's stock is locked and checked before any of
// it is touched, so a short-on-stock item refuses the whole confirmation
// rather than leaving some products deducted and others not.
app.patch('/api/orders/:id/confirm', authenticate, async (req, res) => {
  const id = parseInt(req.params.id)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    const orderResult = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [id])
    if (orderResult.rows.length === 0) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Order not found' })
    }
    const order = orderResult.rows[0]
    if (order.status === 'confirmed') {
      await client.query('ROLLBACK')
      return res.json({ success: true })
    }

    // An order created from a pre-order (see applyPreorderOutcome) never
    // deducts stock here - the item was never held in general stock to
    // begin with, it was made/sourced to order.
    const fromPreorderResult = await client.query('SELECT 1 FROM preorders WHERE order_id = $1', [id])
    const isFromPreorder = fromPreorderResult.rows.length > 0

    const itemsResult = isFromPreorder
      ? { rows: [] }
      : await client.query('SELECT * FROM order_items WHERE order_id = $1', [id])
    const lowStockCrossed = []

    for (const item of itemsResult.rows) {
      const productResult = await client.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [item.product_id])
      const product = productResult.rows[0]
      if (!product) continue // product no longer exists; nothing to deduct

      if (item.variant_id) {
        // This item was for a specific lash length/curl - stock lives on
        // the option, not the product.
        const variantResult = await client.query('SELECT * FROM product_variants WHERE id = $1 FOR UPDATE', [item.variant_id])
        const variant = variantResult.rows[0]
        if (!variant) continue // option no longer exists; nothing to deduct

        const optionLabel = `${variant.length_mm}mm, ${variant.curl} curl`
        if (variant.stock_quantity < item.qty) {
          await client.query('ROLLBACK')
          return res.status(400).json({
            error: `Not enough stock for "${product.name}" (${optionLabel}) - only ${variant.stock_quantity} left, but this order needs ${item.qty}. Restock before confirming.`
          })
        }

        const newStock = variant.stock_quantity - item.qty
        await client.query('UPDATE product_variants SET stock_quantity = $1, updated_at = NOW() WHERE id = $2', [newStock, variant.id])
        await client.query(
          'INSERT INTO stock_movements (product_id, variant_id, change, reason, order_id, user_id) VALUES ($1, $2, $3, $4, $5, $6)',
          [product.id, variant.id, -item.qty, 'sale', id, req.user.id]
        )
        if (variant.stock_quantity > variant.low_stock_threshold && newStock <= variant.low_stock_threshold) {
          lowStockCrossed.push({ name: `${product.name} ${variant.length_mm}mm ${variant.curl} curl`, stock: newStock })
        }
        continue
      }

      if (item.product_option_id) {
        // This item was for a named custom option (e.g. a shade) - stock
        // lives on the option, not the product. Custom options share the
        // product's own low-stock threshold - they have no threshold of
        // their own.
        const optionResult = await client.query('SELECT * FROM product_options WHERE id = $1 FOR UPDATE', [item.product_option_id])
        const option = optionResult.rows[0]
        if (!option) continue // option no longer exists; nothing to deduct

        if (option.stock_quantity < item.qty) {
          await client.query('ROLLBACK')
          return res.status(400).json({
            error: `Not enough stock for "${product.name}" (${option.name}) - only ${option.stock_quantity} left, but this order needs ${item.qty}. Restock before confirming.`
          })
        }

        const newStock = option.stock_quantity - item.qty
        await client.query('UPDATE product_options SET stock_quantity = $1, updated_at = NOW() WHERE id = $2', [newStock, option.id])
        await client.query(
          'INSERT INTO stock_movements (product_id, product_option_id, change, reason, order_id, user_id) VALUES ($1, $2, $3, $4, $5, $6)',
          [product.id, option.id, -item.qty, 'sale', id, req.user.id]
        )
        if (option.stock_quantity > product.low_stock_threshold && newStock <= product.low_stock_threshold) {
          lowStockCrossed.push({ name: `${product.name} (${option.name})`, stock: newStock })
        }
        continue
      }

      if (product.stock_quantity < item.qty) {
        await client.query('ROLLBACK')
        return res.status(400).json({
          error: `Not enough stock for "${product.name}" - only ${product.stock_quantity} left, but this order needs ${item.qty}. Restock before confirming.`
        })
      }

      const newStock = product.stock_quantity - item.qty
      await client.query('UPDATE products SET stock_quantity = $1, updated_at = NOW() WHERE id = $2', [newStock, product.id])
      await client.query(
        'INSERT INTO stock_movements (product_id, change, reason, order_id, user_id) VALUES ($1, $2, $3, $4, $5)',
        [product.id, -item.qty, 'sale', id, req.user.id]
      )
      if (product.stock_quantity > product.low_stock_threshold && newStock <= product.low_stock_threshold) {
        lowStockCrossed.push({ name: product.name, stock: newStock })
      }
    }

    await client.query("UPDATE orders SET status = 'confirmed' WHERE id = $1", [id])
    await client.query('COMMIT')

    await addNotification('order', 'Order confirmed',
      `Order #${id} for ${order.customer_name} has been marked as confirmed.`, { orderId: id })
    for (const p of lowStockCrossed) {
      // Tagged with the order that crossed the threshold - a test order's
      // stock deduction should never read to Retha as a real low-stock alert.
      await addNotification('stock', 'Low stock',
        `"${p.name}" is running low - only ${p.stock} left.`, { orderId: id })
    }
    res.json({ success: true })
  } catch (err) {
    await client.query('ROLLBACK')
    res.status(500).json({ error: 'Failed to confirm order' })
    await logError('PATCH /api/orders/:id/confirm', err, req)
  } finally {
    client.release()
  }
})

// ── Image uploads ─────────────────────────────────────────────────────────────
app.post('/api/upload/:type/:id', authenticate, uploadLimiter, requireRole('sysadmin', 'owner'), upload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' })
  const { type, id } = req.params
  if (!UPLOAD_ITEM_TYPES.includes(type)) {
    deleteByUrl(relativeUrlForFile(req.file))
    return res.status(400).json({ error: 'Invalid type' })
  }
  const sizeError = checkFileSize(req.file)
  if (sizeError) {
    deleteByUrl(relativeUrlForFile(req.file))
    await logSecurityEvent({
      type: 'upload_rejected', severity: SEVERITY.INFO, ip: req.ip, identifier: req.user?.username,
      route: 'POST /api/upload/:type/:id', details: sizeError,
    })
    return res.status(400).json({ error: sizeError })
  }

  const url = relativeUrlForFile(req.file)
  const resourceType = isVideoExtension(req.file.filename) ? 'video' : 'image'

  if (resourceType === 'image') {
    try {
      await generateImageSizes(req.file.path)
    } catch (err) {
      deleteByUrl(url)
      await logSecurityEvent({
        type: 'upload_rejected', severity: SEVERITY.INFO, ip: req.ip, identifier: req.user?.username,
        route: 'POST /api/upload/:type/:id', details: 'Failed to process image',
      })
      return res.status(400).json({ error: "We couldn't process that image - please try a different photo." })
    }
  }

  try {
    // A category's cover image lives directly on categories.image_url -
    // never in media, which is keyed by (type, item_id) for everything
    // else. It's a cover photo, not operational content, so it's never
    // worth its own "Image uploaded" notification either.
    if (type === 'categories') {
      const existing = await pool.query('SELECT image_url FROM categories WHERE id = $1', [id])
      await pool.query(
        'UPDATE categories SET image_url = $1, image_public_id = $2 WHERE id = $3',
        [url, url, id]
      )
      if (existing.rows[0]?.image_url) deleteByUrl(existing.rows[0].image_url)
      return res.json({ success: true, url })
    }

    const existing = await pool.query('SELECT url FROM media WHERE type = $1 AND item_id = $2', [type, id])
    await pool.query(
      `INSERT INTO media (type, item_id, url, public_id, resource_type, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (type, item_id) DO UPDATE
       SET url = $3, public_id = $4, resource_type = $5, updated_at = NOW()`,
      [type, id, url, url, resourceType]
    )
    if (existing.rows[0]?.url) deleteByUrl(existing.rows[0].url)
    await addNotification('image', 'Image uploaded', `A new image was uploaded for ${type} (id: ${id}).`)
    res.json({ success: true, url })
  } catch (err) {
    deleteByUrl(url)
    res.status(500).json({ error: 'Failed to upload image' })
    await logError('POST /api/upload/:type/:id', err, req)
  }
})

app.post('/api/upload/gallery', authenticate, uploadLimiter, requireRole('sysadmin', 'owner'), upload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' })
  const sizeError = checkFileSize(req.file)
  if (sizeError) {
    deleteByUrl(relativeUrlForFile(req.file))
    await logSecurityEvent({
      type: 'upload_rejected', severity: SEVERITY.INFO, ip: req.ip, identifier: req.user?.username,
      route: 'POST /api/upload/gallery', details: sizeError,
    })
    return res.status(400).json({ error: sizeError })
  }

  const url = relativeUrlForFile(req.file)
  const fileType = isVideoExtension(req.file.filename) ? 'video' : 'image'

  if (fileType === 'image') {
    try {
      await generateImageSizes(req.file.path)
    } catch (err) {
      deleteByUrl(url)
      await logSecurityEvent({
        type: 'upload_rejected', severity: SEVERITY.INFO, ip: req.ip, identifier: req.user?.username,
        route: 'POST /api/upload/gallery', details: 'Failed to process image',
      })
      return res.status(400).json({ error: "We couldn't process that image - please try a different photo." })
    }
  }

  try {
    await pool.query(
      'INSERT INTO gallery_images (filename, url, type, public_id) VALUES ($1, $2, $3, $4)',
      [req.file.filename, url, fileType, url]
    )
    await addNotification('image', 'Gallery image added', 'A new file was added to the gallery.')
    res.json({ success: true, url, type: fileType })
  } catch (err) {
    deleteByUrl(url)
    res.status(500).json({ error: 'Failed to save gallery image' })
    await logError('POST /api/upload/gallery', err, req)
  }
})

app.get('/api/gallery', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM gallery_images ORDER BY created_at DESC')
    res.json(result.rows.map(r => ({ id: r.id, filename: r.filename, url: r.url, type: r.type })))
  } catch {
    res.json([])
  }
})

app.delete('/api/gallery/:id', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { id } = req.params
  try {
    const result = await pool.query('SELECT * FROM gallery_images WHERE id = $1', [id])
    const row = result.rows[0]
    if (!row) return res.status(404).json({ error: 'Gallery item not found' })

    deleteByUrl(row.public_id || row.url)

    await pool.query('DELETE FROM gallery_images WHERE id = $1', [id])
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete gallery item' })
    await logError('DELETE /api/gallery/:id', err, req)
  }
})

// For products, also returns every photo (not just the first/main one),
// so the customer site's card carousel and full viewer have the whole
// set without a separate request per product.
app.get('/api/upload/:type/:id', async (req, res) => {
  const { type, id } = req.params
  if (type !== 'products' && type !== 'classes') return res.status(400).json({ error: 'Invalid type' })
  try {
    const result = await pool.query(
      'SELECT url FROM media WHERE type = $1 AND item_id = $2',
      [type, id]
    )
    if (type === 'products') {
      const images = await pool.query(
        'SELECT id, url FROM product_images WHERE product_id = $1 ORDER BY sort_order ASC, id ASC',
        [id]
      )
      return res.json({ url: result.rows[0]?.url || null, images: images.rows })
    }
    res.json({ url: result.rows[0]?.url || null })
  } catch {
    res.json({ url: null, images: [] })
  }
})

// Removes a product/class/category's image entirely - deletes the file
// from disk and clears the reference, using the same deleteByUrl() every
// replacement upload above already uses. Same sysadmin/owner-only access
// as uploading or replacing one.
app.delete('/api/upload/:type/:id', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { type, id } = req.params
  if (!UPLOAD_ITEM_TYPES.includes(type)) return res.status(400).json({ error: 'Invalid type' })
  try {
    if (type === 'categories') {
      const result = await pool.query('SELECT image_url FROM categories WHERE id = $1', [id])
      if (result.rows.length === 0) return res.status(404).json({ error: 'Category not found' })
      deleteByUrl(result.rows[0].image_url)
      await pool.query('UPDATE categories SET image_url = NULL, image_public_id = NULL WHERE id = $1', [id])
      return res.json({ success: true })
    }
    const result = await pool.query('SELECT url FROM media WHERE type = $1 AND item_id = $2', [type, id])
    if (result.rows.length === 0) return res.status(404).json({ error: 'No image found' })
    deleteByUrl(result.rows[0].url)
    await pool.query('DELETE FROM media WHERE type = $1 AND item_id = $2', [type, id])
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to remove image' })
    await logError('DELETE /api/upload/:type/:id', err, req)
  }
})

// ── Multiple product photos (front/side/back/detail, etc.) ───────────────────
const MAX_PRODUCT_IMAGES = 8

const serializeProductImage = (img) => ({ id: img.id, url: img.url, sortOrder: img.sort_order })

// Keeps media (type='products') pointed at the first (lowest sort_order)
// product_images row, so every place that still reads a product's photo
// through the old single-image endpoint - cart, order summaries, admin
// lists, anywhere not specifically updated to show every photo - keeps
// working exactly as before, with no changes needed there. Clears the
// mirror entirely once a product has no images left at all.
const syncProductImageMirror = async (productId) => {
  const first = await pool.query(
    'SELECT url FROM product_images WHERE product_id = $1 ORDER BY sort_order ASC, id ASC LIMIT 1',
    [productId]
  )
  if (first.rows.length === 0) {
    await pool.query(`DELETE FROM media WHERE type = 'products' AND item_id = $1`, [productId])
    return
  }
  await pool.query(
    `INSERT INTO media (type, item_id, url, public_id, resource_type, updated_at)
     VALUES ('products', $1, $2, $2, 'image', NOW())
     ON CONFLICT (type, item_id) DO UPDATE SET url = $2, public_id = $2, resource_type = 'image', updated_at = NOW()`,
    [productId, first.rows[0].url]
  )
}

app.get('/api/admin/products/:id/images', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM product_images WHERE product_id = $1 ORDER BY sort_order ASC, id ASC',
      [req.params.id]
    )
    res.json(result.rows.map(serializeProductImage))
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch images' })
    await logError('GET /api/admin/products/:id/images', err, req)
  }
})

// Several files in one request (field name "images"), appended after
// whatever the product already has - up to MAX_PRODUCT_IMAGES in total,
// checked here rather than left to multer's own per-request cap, since
// the limit is on the product, not on any one upload. Validated the same
// way every other upload in this app is: fileFilter (extension + mimetype)
// already ran by the time this handler runs, checkFileSize and
// generateImageSizes run per file below - a single bad file fails (and
// cleans up) the whole batch rather than silently saving the rest.
app.post('/api/admin/products/:id/images', authenticate, uploadLimiter, requireRole('sysadmin', 'owner'), upload.array('images', MAX_PRODUCT_IMAGES), async (req, res) => {
  const productId = parseInt(req.params.id)
  const files = req.files || []
  if (files.length === 0) return res.status(400).json({ error: 'No files uploaded' })
  const cleanupAll = () => files.forEach((f) => deleteByUrl(relativeUrlForFile(f)))

  const productResult = await pool.query('SELECT id FROM products WHERE id = $1', [productId])
  if (productResult.rows.length === 0) {
    cleanupAll()
    return res.status(404).json({ error: 'Product not found' })
  }

  // fileFilter allows video generally (for gallery uploads elsewhere) -
  // not a product photo, so the whole batch is rejected rather than
  // silently dropping just the video.
  if (files.some((f) => isVideoExtension(f.filename))) {
    cleanupAll()
    return res.status(400).json({ error: 'Only images are allowed for product photos.' })
  }

  for (const file of files) {
    const sizeError = checkFileSize(file)
    if (sizeError) {
      cleanupAll()
      return res.status(400).json({ error: sizeError })
    }
  }

  const existingCount = parseInt((await pool.query(
    'SELECT COUNT(*) FROM product_images WHERE product_id = $1', [productId]
  )).rows[0].count)
  if (existingCount + files.length > MAX_PRODUCT_IMAGES) {
    cleanupAll()
    return res.status(400).json({
      error: `Up to ${MAX_PRODUCT_IMAGES} photos per product - this one already has ${existingCount}.`,
    })
  }

  for (const file of files) {
    try {
      await generateImageSizes(file.path)
    } catch (err) {
      cleanupAll()
      await logSecurityEvent({
        type: 'upload_rejected', severity: SEVERITY.INFO, ip: req.ip, identifier: req.user?.username,
        route: 'POST /api/admin/products/:id/images', details: 'Failed to process image',
      })
      return res.status(400).json({ error: "We couldn't process one of those photos - please try different photos." })
    }
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const existingRows = (await client.query(
      'SELECT sort_order FROM product_images WHERE product_id = $1 FOR UPDATE', [productId]
    )).rows
    let nextSortOrder = existingRows.length > 0 ? Math.max(...existingRows.map((r) => r.sort_order)) + 1 : 0
    for (const file of files) {
      await client.query(
        'INSERT INTO product_images (product_id, url, sort_order) VALUES ($1, $2, $3)',
        [productId, relativeUrlForFile(file), nextSortOrder]
      )
      nextSortOrder += 1
    }
    await client.query('COMMIT')
    await syncProductImageMirror(productId)
    const result = await pool.query(
      'SELECT * FROM product_images WHERE product_id = $1 ORDER BY sort_order ASC, id ASC', [productId]
    )
    res.status(201).json(result.rows.map(serializeProductImage))
  } catch (err) {
    await client.query('ROLLBACK')
    cleanupAll()
    res.status(500).json({ error: 'Failed to save images' })
    await logError('POST /api/admin/products/:id/images', err, req)
  } finally {
    client.release()
  }
})

// Swaps this image's position with its neighbour left/right, scoped to
// its own product - mirrors PATCH /api/admin/products/:productId/options/:optionId/move.
app.patch('/api/admin/products/:productId/images/:imageId/move', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const productId = parseInt(req.params.productId)
  const imageId = parseInt(req.params.imageId)
  const { direction } = req.body
  if (!['left', 'right'].includes(direction)) return res.status(400).json({ error: 'direction must be left or right' })
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const ordered = (await client.query(
      'SELECT id FROM product_images WHERE product_id = $1 ORDER BY sort_order ASC, id ASC FOR UPDATE',
      [productId]
    )).rows
    const idx = ordered.findIndex((img) => img.id === imageId)
    if (idx === -1) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Image not found' })
    }
    const swapIdx = direction === 'left' ? idx - 1 : idx + 1
    if (swapIdx < 0 || swapIdx >= ordered.length) {
      await client.query('ROLLBACK')
      return res.status(400).json({ error: `This photo is already ${direction === 'left' ? 'first' : 'last'}` })
    }
    for (let i = 0; i < ordered.length; i++) {
      await client.query('UPDATE product_images SET sort_order = $1 WHERE id = $2', [i, ordered[i].id])
    }
    await client.query('UPDATE product_images SET sort_order = $1 WHERE id = $2', [swapIdx, ordered[idx].id])
    await client.query('UPDATE product_images SET sort_order = $1 WHERE id = $2', [idx, ordered[swapIdx].id])
    await client.query('COMMIT')
    await syncProductImageMirror(productId)
    const result = await pool.query(
      'SELECT * FROM product_images WHERE product_id = $1 ORDER BY sort_order ASC, id ASC', [productId]
    )
    res.json(result.rows.map(serializeProductImage))
  } catch (err) {
    await client.query('ROLLBACK')
    res.status(500).json({ error: 'Failed to reorder image' })
    await logError('PATCH /api/admin/products/:productId/images/:imageId/move', err, req)
  } finally {
    client.release()
  }
})

// Moves this image to the front (sort_order 0), shifting the rest down in
// their existing relative order - "Make main".
app.patch('/api/admin/products/:productId/images/:imageId/make-main', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const productId = parseInt(req.params.productId)
  const imageId = parseInt(req.params.imageId)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const ordered = (await client.query(
      'SELECT id FROM product_images WHERE product_id = $1 ORDER BY sort_order ASC, id ASC FOR UPDATE',
      [productId]
    )).rows
    const idx = ordered.findIndex((img) => img.id === imageId)
    if (idx === -1) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Image not found' })
    }
    const reordered = [ordered[idx], ...ordered.slice(0, idx), ...ordered.slice(idx + 1)]
    for (let i = 0; i < reordered.length; i++) {
      await client.query('UPDATE product_images SET sort_order = $1 WHERE id = $2', [i, reordered[i].id])
    }
    await client.query('COMMIT')
    await syncProductImageMirror(productId)
    const result = await pool.query(
      'SELECT * FROM product_images WHERE product_id = $1 ORDER BY sort_order ASC, id ASC', [productId]
    )
    res.json(result.rows.map(serializeProductImage))
  } catch (err) {
    await client.query('ROLLBACK')
    res.status(500).json({ error: 'Failed to set main image' })
    await logError('PATCH /api/admin/products/:productId/images/:imageId/make-main', err, req)
  } finally {
    client.release()
  }
})

// Deletes the file from disk (card/large sizes included, via deleteByUrl)
// as well as the row, then re-syncs the media mirror in case the main
// image itself was just removed.
app.delete('/api/admin/products/:productId/images/:imageId', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const productId = parseInt(req.params.productId)
  const imageId = parseInt(req.params.imageId)
  try {
    const existing = await pool.query(
      'SELECT * FROM product_images WHERE id = $1 AND product_id = $2', [imageId, productId]
    )
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Image not found' })
    deleteByUrl(existing.rows[0].url)
    await pool.query('DELETE FROM product_images WHERE id = $1', [imageId])
    await syncProductImageMirror(productId)
    const result = await pool.query(
      'SELECT * FROM product_images WHERE product_id = $1 ORDER BY sort_order ASC, id ASC', [productId]
    )
    res.json(result.rows.map(serializeProductImage))
  } catch (err) {
    res.status(500).json({ error: 'Failed to remove image' })
    await logError('DELETE /api/admin/products/:productId/images/:imageId', err, req)
  }
})

// ── Image positions ───────────────────────────────────────────────────────────
app.post('/api/position/:type/:id', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { type, id } = req.params
  const { position } = req.body
  if (!position || typeof position.x !== 'number' || typeof position.y !== 'number') {
    return res.status(400).json({ error: 'Invalid position' })
  }
  try {
    await pool.query(
      `INSERT INTO image_positions (type, item_id, x, y)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (type, item_id) DO UPDATE SET x = $3, y = $4`,
      [type, parseInt(id), position.x, position.y]
    )
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to save position' })
    await logError('POST /api/position/:type/:id', err, req)
  }
})

app.get('/api/position/:type/:id', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT x, y FROM image_positions WHERE type = $1 AND item_id = $2',
      [req.params.type, parseInt(req.params.id)]
    )
    if (result.rows.length === 0) return res.json({ position: null })
    const { x, y } = result.rows[0]
    res.json({ position: { x: parseFloat(x), y: parseFloat(y) } })
  } catch {
    res.json({ position: null })
  }
})

// ── Categories ────────────────────────────────────────────────────────────────
const serializeCategory = (r) => ({
  id: r.id, name: r.name, position: r.position, imageUrl: r.image_url, createdAt: r.created_at,
})

app.get('/api/categories', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM categories ORDER BY position ASC NULLS LAST, id ASC')
    res.json(result.rows.map(serializeCategory))
  } catch {
    res.json([])
  }
})

app.post('/api/categories', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { name } = req.body
  if (!name || !name.trim()) return res.status(400).json({ error: 'Category name is required' })
  const trimmed = name.trim()
  try {
    // New sections go to the end of the shop-by-category order - a
    // sysadmin/owner can move them with the up/down buttons afterwards.
    const result = await pool.query(
      `INSERT INTO categories (name, position)
       VALUES ($1, (SELECT COALESCE(MAX(position), 0) + 1 FROM categories))
       RETURNING *`,
      [trimmed]
    )
    await addNotification('section', 'Section created',
      `A new product section "${trimmed}" was created.`)
    res.status(201).json(serializeCategory(result.rows[0]))
  } catch (err) {
    if (err.code === '23505') return res.status(400).json({ error: 'A category with that name already exists' })
    res.status(500).json({ error: 'Failed to create category' })
  }
})

// Swaps this category's position with its neighbour above/below in the
// current order. Normalises every category to sequential 1..N positions
// first, so the swap is well-defined even if positions have gaps (a
// category created before this feature shipped, etc).
app.patch('/api/categories/:id/move', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const id = parseInt(req.params.id)
  const { direction } = req.body
  if (!['up', 'down'].includes(direction)) return res.status(400).json({ error: 'direction must be up or down' })
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const ordered = (await client.query(
      'SELECT id FROM categories ORDER BY position ASC NULLS LAST, id ASC FOR UPDATE'
    )).rows
    const idx = ordered.findIndex(c => c.id === id)
    if (idx === -1) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Category not found' })
    }
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1
    if (swapIdx < 0 || swapIdx >= ordered.length) {
      await client.query('ROLLBACK')
      return res.status(400).json({ error: `This section is already at the ${direction === 'up' ? 'top' : 'bottom'}` })
    }
    for (let i = 0; i < ordered.length; i++) {
      await client.query('UPDATE categories SET position = $1 WHERE id = $2', [i + 1, ordered[i].id])
    }
    await client.query('UPDATE categories SET position = $1 WHERE id = $2', [swapIdx + 1, ordered[idx].id])
    await client.query('UPDATE categories SET position = $1 WHERE id = $2', [idx + 1, ordered[swapIdx].id])
    await client.query('COMMIT')
    const result = await pool.query('SELECT * FROM categories ORDER BY position ASC NULLS LAST, id ASC')
    res.json(result.rows.map(serializeCategory))
  } catch (err) {
    await client.query('ROLLBACK')
    res.status(500).json({ error: 'Failed to reorder category' })
    await logError('PATCH /api/categories/:id/move', err, req)
  } finally {
    client.release()
  }
})

app.delete('/api/categories/:id/image', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const id = parseInt(req.params.id)
  try {
    const result = await pool.query('SELECT image_url FROM categories WHERE id = $1', [id])
    if (result.rows.length === 0) return res.status(404).json({ error: 'Category not found' })
    deleteByUrl(result.rows[0].image_url)
    await pool.query('UPDATE categories SET image_url = NULL, image_public_id = NULL WHERE id = $1', [id])
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to remove category image' })
    await logError('DELETE /api/categories/:id/image', err, req)
  }
})

app.delete('/api/categories/:id', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const id = parseInt(req.params.id)
  try {
    const catResult = await pool.query('SELECT name, image_url FROM categories WHERE id = $1', [id])
    if (catResult.rows.length === 0) return res.status(404).json({ error: 'Category not found' })
    const { name, image_url } = catResult.rows[0]
    deleteByUrl(image_url)
    await pool.query('DELETE FROM categories WHERE id = $1', [id])
    await addNotification('section', 'Section removed',
      `The product section "${name}" was removed.`)
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete category' })
    await logError('DELETE /api/categories/:id', err, req)
  }
})

app.get('/api/categories/products/all', async (req, res) => {
  try {
    const result = await pool.query('SELECT product_id, category_id FROM product_categories')
    const map = {}
    result.rows.forEach(r => { map[r.product_id] = r.category_id })
    res.json(map)
  } catch {
    res.json({})
  }
})

app.get('/api/categories/product/:productId', async (req, res) => {
  const pid = parseInt(req.params.productId)
  try {
    const result = await pool.query(
      `SELECT pc.category_id, c.name FROM product_categories pc
       JOIN categories c ON c.id = pc.category_id
       WHERE pc.product_id = $1`,
      [pid]
    )
    if (result.rows.length === 0) return res.json({ categoryId: null, categoryName: null })
    res.json({ categoryId: result.rows[0].category_id, categoryName: result.rows[0].name })
  } catch {
    res.json({ categoryId: null, categoryName: null })
  }
})

app.post('/api/categories/product/:productId', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const pid = parseInt(req.params.productId)
  const { categoryId } = req.body
  try {
    if (!categoryId) {
      await pool.query('DELETE FROM product_categories WHERE product_id = $1', [pid])
      return res.json({ success: true, message: 'Product removed from category' })
    }
    await pool.query(
      `INSERT INTO product_categories (product_id, category_id)
       VALUES ($1, $2)
       ON CONFLICT (product_id) DO UPDATE SET category_id = $2`,
      [pid, categoryId]
    )
    const catResult = await pool.query('SELECT name FROM categories WHERE id = $1', [categoryId])
    res.json({ success: true, categoryId, categoryName: catResult.rows[0]?.name })
  } catch (err) {
    res.status(500).json({ error: 'Failed to assign category' })
    await logError('POST /api/categories/product/:productId', err, req)
  }
})

// ── Business reports ─────────────────────────────────────────────────────────
// Owner and sysadmin only - staff never sees the Reports page, and that's
// enforced here too, not just by hiding the nav link. See backend/src/reports/.
const REPORT_TYPES = ['month', 'quarter', 'year']
const isValidReportPeriodKey = (type, key) => {
  try {
    reportPeriods.rangeFor(type, key)
    return true
  } catch {
    return false
  }
}
// Generates+saves a snapshot if one doesn't exist yet (same as the hourly
// scheduler would) and, only if it's newly-created *and* eligible (see
// isEligibleToNotify - the most recently ended period of its type, within
// a week of ending), fires the one "report is ready" notification for it -
// so viewing the Reports page right after a period ends, before the next
// hourly tick, behaves identically to waiting for the scheduler. Opening a
// years-old report for the first time must never notify.
const ensureReportSnapshot = async (type, key) => {
  const result = await generateSnapshotIfMissing(pool, type, key)
  if (result.created && isEligibleToNotify(type, key)) {
    await addNotification('report', reportReadyTitle(type, key), 'View it on the Reports page.',
      { reportPeriodType: type, reportPeriodKey: key })
  }
  return result.data
}

app.get('/api/admin/reports', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  if (!REPORT_TYPES.includes(req.query.type)) {
    return res.status(400).json({ error: 'type must be one of month, quarter, year' })
  }
  const type = req.query.type
  try {
    const result = await pool.query(
      `SELECT period_key, generated_at FROM report_snapshots WHERE period_type = $1 ORDER BY period_key DESC`,
      [type]
    )
    res.json(result.rows.map(r => ({
      periodKey: r.period_key,
      label: reportPeriods.labelFor(type, r.period_key),
      generatedAt: r.generated_at,
    })))
  } catch (err) {
    res.status(500).json({ error: 'Failed to list reports' })
    await logError('GET /api/admin/reports', err, req)
  }
})

app.get('/api/admin/reports/live/current-month', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  try {
    res.json(await computeLiveCurrentMonth(pool))
  } catch (err) {
    res.status(500).json({ error: 'Failed to compute the live report' })
    await logError('GET /api/admin/reports/live/current-month', err, req)
  }
})

app.get('/api/admin/reports/:type/:key', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { type, key } = req.params
  if (!REPORT_TYPES.includes(type) || !isValidReportPeriodKey(type, key)) {
    return res.status(400).json({ error: 'Unknown report period' })
  }
  if (!reportPeriods.hasPeriodEnded(type, key)) {
    return res.status(400).json({ error: 'This period has not ended yet - use the live current-month report instead.' })
  }
  try {
    res.json(await ensureReportSnapshot(type, key))
  } catch (err) {
    res.status(500).json({ error: 'Failed to load report' })
    await logError('GET /api/admin/reports/:type/:key', err, req)
  }
})

app.get('/api/admin/reports/:type/:key/csv', authenticate, requireRole('sysadmin', 'owner'), async (req, res) => {
  const { type, key } = req.params
  if (!REPORT_TYPES.includes(type) || !isValidReportPeriodKey(type, key)) {
    return res.status(400).json({ error: 'Unknown report period' })
  }
  if (!reportPeriods.hasPeriodEnded(type, key)) {
    return res.status(400).json({ error: 'This period has not ended yet.' })
  }
  try {
    const data = await ensureReportSnapshot(type, key)
    res.set('Content-Type', 'text/csv; charset=utf-8')
    res.set('Content-Disposition', `attachment; filename="report-${type}-${key}.csv"`)
    res.send(buildReportCsv(data))
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate CSV' })
    await logError('GET /api/admin/reports/:type/:key/csv', err, req)
  }
})

// Sysadmin only (not owner) - e.g. after fixing bad data, so a past report
// reflects reality. Always overwrites the saved snapshot, even if one
// already exists.
app.post('/api/admin/reports/:type/:key/regenerate', authenticate, requireRole('sysadmin'), async (req, res) => {
  const { type, key } = req.params
  if (!REPORT_TYPES.includes(type) || !isValidReportPeriodKey(type, key)) {
    return res.status(400).json({ error: 'Unknown report period' })
  }
  if (!reportPeriods.hasPeriodEnded(type, key)) {
    return res.status(400).json({ error: 'This period has not ended yet.' })
  }
  try {
    const data = await computeReportData(pool, type, key)
    await pool.query(
      `INSERT INTO report_snapshots (period_type, period_key, data, generated_at, generated_by)
       VALUES ($1, $2, $3, NOW(), $4)
       ON CONFLICT (period_type, period_key) DO UPDATE SET data = $3, generated_at = NOW(), generated_by = $4`,
      [type, key, JSON.stringify(data), req.user.id]
    )
    await addAuditLog(req.user.id, req.user.username, 'REPORT_REGENERATED', `Regenerated the ${type} report for ${key}`, req.ip)
    res.json(data)
  } catch (err) {
    res.status(500).json({ error: 'Failed to regenerate report' })
    await logError('POST /api/admin/reports/:type/:key/regenerate', err, req)
  }
})

// ── Notifications ─────────────────────────────────────────────────────────────
// A notification tagged with a test order/student (see addNotification) is
// excluded the same way the order/student itself is - unless the caller is
// a sysadmin who opted in with ?includeTest=true.
const TEST_NOTIFICATION_EXCLUSION = `
  AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = notifications.order_id AND o.is_test = TRUE)
  AND NOT EXISTS (SELECT 1 FROM students s WHERE s.id = notifications.student_id AND s.is_test = TRUE)
  AND NOT EXISTS (SELECT 1 FROM preorders pre WHERE pre.id = notifications.preorder_id AND pre.is_test = TRUE)
`

// Security alerts (type = 'security') live in this same table but are
// sysadmin-only - read and acknowledged through /api/admin/security/alerts*
// instead - so every owner/staff-facing notifications route below excludes
// them, the same way test data is excluded above.
const SECURITY_NOTIFICATION_EXCLUSION = `AND notifications.type != 'security'`

// Report-ready notifications are owner/sysadmin only - staff can't open
// the Reports page, so they must never see, count, or be able to mark read
// one of these either (whether through the list they're shown, or a
// crafted direct call by id).
const reportNotificationExclusionFor = (role) => (role === 'staff' ? `AND notifications.type != 'report'` : '')

app.get('/api/notifications/archived', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT * FROM notifications WHERE archived = TRUE
       ${SECURITY_NOTIFICATION_EXCLUSION}
       ${reportNotificationExclusionFor(req.user.role)}
       ${(await canIncludeTestData(req)) ? '' : TEST_NOTIFICATION_EXCLUSION}
       ORDER BY created_at DESC LIMIT 100`
    )
    res.json(result.rows.map(r => ({
      id: r.id, type: r.type, title: r.title,
      message: r.message, read: r.read, createdAt: r.created_at
    })))
  } catch {
    res.json([])
  }
})

app.get('/api/notifications/unread-count', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT COUNT(*) FROM notifications WHERE read = FALSE AND archived = FALSE
       ${SECURITY_NOTIFICATION_EXCLUSION}
       ${reportNotificationExclusionFor(req.user.role)}
       ${(await canIncludeTestData(req)) ? '' : TEST_NOTIFICATION_EXCLUSION}`
    )
    res.json({ count: parseInt(result.rows[0].count) })
  } catch {
    res.json({ count: 0 })
  }
})

app.get('/api/notifications', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT * FROM notifications WHERE archived = FALSE
       ${SECURITY_NOTIFICATION_EXCLUSION}
       ${reportNotificationExclusionFor(req.user.role)}
       ${(await canIncludeTestData(req)) ? '' : TEST_NOTIFICATION_EXCLUSION}
       ORDER BY created_at DESC LIMIT 50`
    )
    res.json(result.rows.map(r => ({
      id: r.id, type: r.type, title: r.title,
      message: r.message, read: r.read, createdAt: r.created_at,
      // Only certificate_cleared/report notifications actually need these
      // today - harmless to include on every row rather than special-casing it.
      studentId: r.student_id,
      reportPeriodType: r.report_period_type,
      reportPeriodKey: r.report_period_key,
    })))
  } catch {
    res.json([])
  }
})

app.patch('/api/notifications/read-all', authenticate, async (req, res) => {
  try {
    await pool.query(`UPDATE notifications SET read = TRUE WHERE archived = FALSE ${SECURITY_NOTIFICATION_EXCLUSION} ${reportNotificationExclusionFor(req.user.role)}`)
    res.json({ success: true })
  } catch {
    res.status(500).json({ error: 'Failed to mark all read' })
  }
})

app.patch('/api/notifications/:id/read', authenticate, async (req, res) => {
  try {
    await pool.query(`UPDATE notifications SET read = TRUE WHERE id = $1 ${SECURITY_NOTIFICATION_EXCLUSION} ${reportNotificationExclusionFor(req.user.role)}`, [req.params.id])
    res.json({ success: true })
  } catch {
    res.status(500).json({ error: 'Failed to mark read' })
  }
})

// ── Error handler ─────────────────────────────────────────────────────────────
// The last middleware in the chain - catches a blocked origin, an oversized
// upload, and anything else that reached here uncaught, logging each one via
// logError instead of letting it fall through to Express's default handler.
app.use((err, req, res, next) => {
  if (err.message?.startsWith('CORS blocked')) {
    res.status(403).json({ error: 'Origin not allowed' })
    logError('CORS', err, req)
    return
  }
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
    res.status(400).json({ error: 'File is too large.' })
    logError('Upload', err, req)
    logSecurityEvent({
      type: 'upload_rejected', severity: SEVERITY.INFO, ip: req.ip, identifier: req.user?.username,
      route: `${req.method} ${req.path}`, details: 'File too large',
    })
    return
  }
  if (err.message?.startsWith('Only jpg, jpeg, png, webp, gif images')) {
    res.status(400).json({ error: err.message })
    logError('Upload', err, req)
    logSecurityEvent({
      type: 'upload_rejected', severity: SEVERITY.INFO, ip: req.ip, identifier: req.user?.username,
      route: `${req.method} ${req.path}`, details: err.message,
    })
    return
  }
  // Never leaks a stack trace, SQL error or other internal detail to the
  // client, in production or otherwise - logError already captured those
  // details server-side above.
  res.status(500).json({ error: 'Something went wrong' })
  logError('Unhandled', err, req)
})

// ── Start server ──────────────────────────────────────────────────────────────
let server
const start = async () => {
  await createTables()
  await backfillTestData()
  await archiveOldNotifications()
  await archiveOldOrders()
  await cleanupErrorLog()
  await cleanupSessions()
  await cleanupSecurityEvents()
  checkSecurityAlerts(UPLOAD_DIR)
  runReportScheduler()
  server = app.listen(PORT, HOST, () => {
    console.log(`Lashes By Retha backend listening on ${HOST}:${PORT}`)
  })
}

start()

// Exposed only so tests can close the listening server cleanly - nothing in
// the app itself reads these exports.
module.exports = { app, getServer: () => server }
