import React, { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import Lightbox, { ExpandHint } from './Lightbox.jsx'
import ProductSheet from './ProductSheet.jsx'
import SizedImage from './SizedImage.jsx'
import LazyVideo from './LazyVideo.jsx'
import ProductCarousel from './ProductCarousel.jsx'
import { cardUrl } from './imageSizes.js'
import QuickAddPanel from './QuickAddPanel.jsx'
import { getCardButtonState, showsPreorderCard, cardObjectPosition } from './productCard.js'

const CLASSES = [
  {
    id: 1,
    name: 'Classic Individual Lash Training',
    duration: '1-day course',
    level: 'Beginner',
    price: 2500,
    deposit: 500,
    description: 'Unlock the art of effortless elegance with our Classic Lash training. A comprehensive 1-day course designed to give you everything you need to start your lash journey.',
    learns: ['Classic lash training', 'Lash theory and anatomy', 'Lash isolation and placement', 'Lash design and mapping', 'Lash prepping and removal', 'Sanitation and safety protocols'],
    includes: ['Lunch and refreshments', 'Training manual', 'Certificate of attendance', 'Lash kit', 'Lash removal kit', 'Ongoing support'],
  },
  {
    id: 2,
    name: 'Classic Individual Lash Training',
    duration: '2-day course',
    level: 'Beginner',
    price: 4000,
    deposit: 500,
    description: 'Our comprehensive 2-day Classic Lash course gives you more time to practise and perfect your technique before you start working with clients.',
    learns: ['Classic lash training', 'Lash theory and anatomy', 'Lash isolation and placement', 'Lash design and mapping', 'Lash prepping and removal', 'Sanitation and safety protocols'],
    includes: ['Lunch and refreshments', 'Training manual', 'Certificate of attendance', 'Lash kit', 'Lash removal kit', 'Ongoing support'],
  },
  {
    id: 3,
    name: 'Advanced Individual Lash Training',
    duration: '4-day intensive course',
    level: 'Advanced',
    price: 6000,
    deposit: 500,
    description: 'Take your lash skills to the next level with our intensive 4-day Advanced course. Covering classic, hybrid and volume techniques, this course is designed to make you a well-rounded lash professional.',
    learns: ['Classic, hybrid and volume lash', 'Fan making', 'Lash theory and anatomy', 'Lash isolation and placement', 'Lash design and mapping', 'Lash prepping and removal', 'Sanitation and safety protocols'],
    includes: ['Lunch and refreshments', 'Training manual', 'Certificate of attendance', 'Lash kit', 'Lash removal kit', 'Ongoing support'],
  },
]

const POLICIES = {
  booking: [
    {
      label: 'Deposit',
      heading: 'Securing Your Appointment',
      body: "To secure your booking, we kindly ask for a non-refundable deposit of R100, payable immediately after your appointment is confirmed. Once your appointment is confirmed, we'll send you a secure Ozow payment link so you can pay straight from your banking app. Your slot is only secured once your deposit has been received.",
    },
    {
      label: 'Cancellation and Rescheduling',
      heading: 'Changes to Your Booking',
      body: 'We completely understand that life happens. If you need to reschedule or cancel, we simply ask that you let us know at least 12 hours before your appointment. Cancellations or reschedules made after this time will unfortunately result in your deposit being forfeited.',
    },
    {
      label: 'Late Arrivals',
      heading: 'Please Try to Be on Time',
      body: 'We have a 15-minute grace period in place for all appointments. If you arrive more than 15 minutes late, we may not be able to accommodate your full service, and your appointment may need to be cancelled with the deposit forfeited. We always do our best to make things work, and we appreciate you doing the same.',
    },
    {
      label: 'After Your Appointment',
      heading: 'Something Not Quite Right?',
      body: 'Your satisfaction means everything to us. If you experience any concerns with your lash extensions after your visit, please reach out to us within 48 hours of your appointment date and we will gladly look into it for you. Unfortunately we are unable to assist with concerns raised after this period.',
    },
    {
      label: 'Refunds',
      heading: 'Refund Policy',
      body: 'As all our services are rendered in person and with care, we are unable to offer refunds on services performed. We always strive to make sure you leave happy, so please do not hesitate to speak to us during your appointment if something does not feel right.',
    },
  ],
  returns: [
    {
      heading: 'Our Promise',
      body: "We want you to love every product you receive from us. If something isn't right, here's how we'll help.",
    },
    {
      heading: 'If Your Product Is Faulty',
      body: "Please let us know on WhatsApp (082 685 5399) as soon as you notice the problem, ideally within 7 days of receiving your order, with a photo of the product. You can return a faulty product within six months of delivery, and you're welcome to choose a replacement, a refund or store credit. A product is not considered faulty if it was damaged through use, incorrect application or not following care instructions.",
    },
    {
      heading: 'Cancelling An Online Order',
      body: "You may cancel an online order within 7 days of receiving it, as long as the lash trays are unopened, sealed and in their original packaging. Please contact us on WhatsApp before sending anything back. The return courier fee is for your account, and we'll refund you within 30 days of receiving the returned items.",
    },
    {
      heading: 'Opened Products',
      body: 'For hygiene reasons, we kindly ask that you understand we cannot accept opened lash trays or used products unless they are faulty.',
    },
    {
      heading: 'Choosing The Right Size',
      body: "Please double-check the length, curl and diameter before placing your order. We are unable to exchange or refund opened trays ordered in the wrong size. If you're unsure which size to choose, please don't hesitate to message us and we'll gladly help.",
    },
    {
      heading: 'Store Credit',
      body: 'Where we offer store credit, it can be used on any of our other products.',
    },
  ],
  delivery: [
    {
      heading: 'Where We Deliver',
      body: 'We deliver anywhere in South Africa using The Courier Guy or Aramex. We do not deliver outside South Africa at this time.',
    },
    {
      heading: 'Delivery Fee',
      body: 'Delivery is a flat fee of R120 per order, added at checkout.',
    },
    {
      heading: 'How Long It Takes',
      body: "We send your order once your payment has been confirmed. Delivery usually takes 3 to 5 working days, depending on your province. Delivery times are set by the courier company, so they may sometimes take a little longer. We'll share your tracking details with you on WhatsApp.",
    },
    {
      heading: 'Collecting Your Order',
      body: "You're welcome to collect your order from our studio at no charge, at 125 Piet Retief Boulevard, Vanderbijlpark SE1. Collection is Tuesday to Saturday, 08:00 to 17:00, once we've let you know your order is ready.",
    },
    {
      heading: 'Damaged Parcels',
      body: "If your parcel arrives damaged, please send us photos of the packaging and the product on WhatsApp within 48 hours of receiving it. We'll look into whether the damage happened in packing or in transit, and we'll make it right with a replacement or refund for any faulty items.",
    },
    {
      heading: 'Missing Parcels',
      body: "If your parcel hasn't arrived within the expected time, please let us know. We'll follow up with the courier straight away and open an investigation. Once the courier's investigation is complete, we'll send you a replacement or a full refund.",
    },
    {
      heading: 'Delivery Details',
      body: 'Please make sure your address and phone number are correct at checkout. If a parcel is returned to us because of an incorrect address, a new delivery fee will apply.',
    },
  ],
  training: [
    {
      heading: 'Securing Your Spot',
      body: 'A non-refundable deposit of R500 secures your place on a training course, paid online when you enrol.',
    },
    {
      heading: 'Paying The Balance',
      body: "The remaining balance is due before your training starts, and we'll send you a personal link to pay it online. You're also welcome to pay your course in full when you enrol, in 4 interest-free instalments with Payflex. Your certificate will be issued once your course fees have been paid in full.",
    },
    {
      heading: 'Moving To Another Date',
      body: "We understand that plans change. If you let us know at least 48 hours before your course starts, we'll gladly move you to another available date and your deposit will carry over. If you cancel or postpone with less than 48 hours' notice, or don't attend, your deposit will unfortunately be forfeited.",
    },
  ],
  preorders: [
    {
      heading: 'Securing Your Pre-order',
      body: "Pre-orders are paid with Ozow, straight from your own banking app. Your deposit secures your item and is deducted from the price, so you only ever pay the difference as your balance.",
    },
    {
      heading: 'Paying The Balance',
      body: "Once your item has arrived at the studio, we'll send you a link to pay the balance online with Ozow. Pre-orders are usually ready in 14 to 21 days from the day your deposit is paid.",
    },
    {
      heading: 'Refunds',
      body: "Your deposit is non-refundable if you simply change your mind. However, it's refunded in full if we're unable to supply your item, or if you'd like a refund after 21 days and we haven't yet sent your order to you. Once your order has been sent by courier within South Africa, it can no longer be refunded.",
    },
    {
      heading: "We'll Keep You Updated",
      body: "We'll keep you updated on WhatsApp if anything changes with your pre-order.",
    },
  ],
  privacy: [
    {
      heading: 'Your Privacy Matters',
      body: 'Your privacy matters to us. This policy explains what information we collect and how we look after it, in line with the Protection of Personal Information Act (POPIA).',
    },
    {
      heading: 'What We Collect',
      list: {
        type: 'bullet',
        items: [
          'Your name and WhatsApp number when you place an order or enrol for training',
          'Your delivery address if you choose delivery',
          'The details of your order or training course',
        ],
      },
    },
    {
      heading: 'Why We Collect It',
      body: "We only use your information to process your order, arrange delivery or collection, manage your training enrolment, and contact you about these. We will not send you marketing messages unless you've agreed to receive them.",
    },
    {
      heading: 'Who We Share It With',
      body: "We never sell your information. We only share what's needed with the courier delivering your order, the payment providers that process your payment, and the services that host our website and images. Each of them only receives what they need to do their part.",
    },
    {
      heading: 'How Long We Keep It',
      body: 'We keep your information for as long as we need it for your order or training, and for any period the law requires for our business records.',
    },
    {
      heading: 'Cookies',
      body: 'Our website does not use advertising or tracking cookies.',
    },
    {
      heading: 'Your Rights',
      body: (
        <>
          You may ask us what information we hold about you, ask us to correct it, or ask us to delete it. Please
          email lashesbyretha@gmail.com and we'll gladly help. If you're unhappy with how we've handled your
          information, you may contact the{' '}
          <a href="https://inforegulator.org.za" target="_blank" rel="noopener noreferrer" style={{ color: '#C47A8A', fontWeight: 600 }}>
            Information Regulator
          </a>
          .
        </>
      ),
    },
  ],
  terms: [
    {
      heading: 'Agreement',
      body: 'By placing an order or enrolling for training on our website, you agree to these terms.',
    },
    {
      heading: 'Terms Of Use',
      list: {
        type: 'numbered',
        items: [
          'Prices: All prices are in South African Rand. We are not VAT registered, so no VAT is added to our prices. Prices may change from time to time, but the price you see when you order is the price you pay.',
          "Orders: Your order is confirmed once we've received your payment. If an item is out of stock after you've paid, we'll let you know and offer you another option or a full refund.",
          'Payment: Orders are paid online at checkout with Ozow, straight from your banking app, or in 4 interest-free instalments with Payflex.',
          'Delivery, returns and training: Our Delivery, Returns and Lash Training policies form part of these terms.',
          'Appointments: Appointments are booked through our Setmore booking page and follow our Booking Policy.',
          'Product use: Our products are for professional use. Please follow the care and application guidance provided.',
          'Your rights: Nothing in these terms takes away your rights under the Consumer Protection Act or the Electronic Communications and Transactions Act.',
          'Changes: We may update these terms from time to time. The version on our website when you order is the one that applies.',
          'Law: These terms are governed by the laws of South Africa.',
        ],
      },
    },
    {
      heading: 'Questions?',
      body: "Please don't hesitate to contact us on WhatsApp at 082 685 5399 or email lashesbyretha@gmail.com.",
    },
  ],
}

// Mirrors backend/src/siteSettings/defaults.js exactly, so the page renders
// with these straight away (no blank flash while the API loads) and falls
// back to them quietly if the API is ever unreachable. Keep this in sync if
// that file's defaults ever change.
const DEFAULT_CONTENT = {
  hero: {
    heading: 'Effortless Booking. Endless Beauty.',
    subtext: 'Lash extensions, brow lamination & luxe wigs.',
    tagline: "Hair so good, it's by her.",
    bookButtonLabel: 'Book Now',
    shopButtonLabel: 'Shop Products',
  },
  contact: {
    addressLine1: '125 Piet Retief Boulevard, SE1',
    addressLine2: 'Vanderbijlpark, Gauteng',
    phone: '+27 82 685 5399',
    email: 'lashesbyretha@gmail.com',
    hoursLabel: 'Beauty Hours',
    hoursLine1: 'Tuesday to Saturday',
    hoursLine2: '8:00 AM to 5:00 PM',
    whatsappLabel: 'WhatsApp',
    whatsappText: 'Chat with us on WhatsApp',
  },
  sectionHeadings: {
    products: 'Our Products',
    classes: 'Lash Training',
    gallery: 'Our Work',
    contact: 'Contact Us',
  },
  footer: {
    text: '',
  },
}

const API = import.meta.env.VITE_API_URL || 'http://localhost:3002'

// Uploaded files are served from the API host as relative URLs
// (/uploads/...) and need it added in front; an already-absolute URL is
// passed through unchanged.
const mediaUrl = (url) => (url && /^https?:\/\//.test(url) ? url : `${API}${url}`)

// For #shop-<slug> deep links - a simple, stable slug from a category name
// ("Lash tools & accessories" -> "lash-tools-accessories").
const slugify = (name) => String(name || '')
  .toLowerCase()
  .trim()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')

// Matches the backend's DELIVERY_FEE - used here only to show a live order
// summary before checkout; the server always computes the real charge.
const DELIVERY_FEE = 120
const PICKUP_ADDRESS = '125 Piet Retief Boulevard, Vanderbijlpark Se1, Gauteng 1911'
const PICKUP_HOURS = 'Tuesday to Saturday, 08:00 to 17:00'

// Render's free tier puts the backend to sleep after 15 minutes idle, and it
// can take up to a minute to wake back up - this is how long we wait for the
// health check before giving up and showing the shop as unreachable.
const BACKEND_WAKE_TIMEOUT_MS = 60000

const SA_PHONE_ERROR = "We're only able to serve customers in South Africa for now, so please use a South African number, for example 082 123 4567."
const EMAIL_ERROR = 'Please enter a valid email address.'

// Mirrors the backend's own normaliseSaPhone - accepts 082 685 5399,
// 0826855399, +27 82 685 5399, +27826855399 and 27826855399 (spaces, dashes,
// dots and brackets ignored); returns the +27XXXXXXXXX form, or null.
const normaliseSaPhone = (input) => {
  if (!input) return null
  const cleaned = String(input).trim().replace(/[\s\-.()]/g, '')
  if (!/^\+?\d+$/.test(cleaned)) return null

  let digits = cleaned.replace(/^\+/, '')
  if (digits.startsWith('27')) {
    digits = `0${digits.slice(2)}`
  }
  if (!/^0[1-8]\d{8}$/.test(digits)) return null

  return `+27${digits.slice(1)}`
}

const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim())

// Builds the wa.me and tel: link targets from the contact card's display
// phone number ("+27 82 685 5399"), so changing the number in Website
// Content updates both links too.
const phoneDigits = (phone) => String(phone || '').replace(/\D/g, '')
const whatsAppHref = (phone) => `https://wa.me/${phoneDigits(phone)}`
const telHref = (phone) => `tel:+${phoneDigits(phone)}`
// Local format ("082 685 5399") from the same stored number, for the spots
// that read the number aloud in a sentence rather than only linking it.
const localPhoneDisplay = (phone) => {
  const digits = phoneDigits(phone)
  const national = digits.startsWith('27') ? `0${digits.slice(2)}` : digits
  return `${national.slice(0, 3)} ${national.slice(3, 6)} ${national.slice(6, 10)}`
}

const ENROL_DATE_ERROR = 'Please choose a future Tuesday to Saturday for your preferred start date.'

// Mirrors the backend's own isValidFutureCourseDate - training runs Tuesday
// to Saturday, same as pickup, and the date must be strictly in the future
// in South Africa's own timezone rather than the visitor's.
const isValidFutureCourseDate = (dateStr) => {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false
  const [year, month, day] = dateStr.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  const nowSAST = new Date(Date.now() + 2 * 60 * 60 * 1000)
  const todaySAST = new Date(Date.UTC(nowSAST.getUTCFullYear(), nowSAST.getUTCMonth(), nowSAST.getUTCDate()))
  if (date <= todaySAST) return false
  const dayOfWeek = date.getUTCDay()
  return dayOfWeek >= 2 && dayOfWeek <= 6
}

// Tomorrow's date (SAST), as yyyy-mm-dd, for the date picker's min attribute.
const tomorrowSAST = () => {
  const nowSAST = new Date(Date.now() + 2 * 60 * 60 * 1000)
  const tomorrow = new Date(Date.UTC(nowSAST.getUTCFullYear(), nowSAST.getUTCMonth(), nowSAST.getUTCDate() + 1))
  return tomorrow.toISOString().slice(0, 10)
}

// Payflex's official product widget (per their widgets docs) - a small
// script-rendered calculator showing the "pay in instalments" message. Each
// instance gets its own <script> tag, appended directly (not via innerHTML,
// which never executes), so the widget can tell them apart on the page.
function PayflexWidget({ amount, min, max }) {
  const containerRef = useRef(null)
  useEffect(() => {
    const el = containerRef.current
    if (!el || amount == null) return
    const script = document.createElement('script')
    script.async = true
    script.type = 'application/javascript'
    const params = new URLSearchParams({ type: 'calculator', amount: String(amount) })
    if (min != null) params.set('min', String(min))
    if (max != null) params.set('max', String(max))
    script.src = `https://widgets.payflex.co.za/2.0.3/payflex-widget.min.js?${params.toString()}`
    el.appendChild(script)
    return () => { try { el.removeChild(script) } catch {} }
  }, [amount, min, max])
  return <div ref={containerRef} />
}

// A row of square, pill-style buttons for choosing a payment option -
// shared by checkout, the enrol form and the balance view so every payment
// choice in the app looks and behaves the same way. Each option is either
// { key, icon } (e.g. the Ozow logo) or { key, label } (plain text, e.g.
// "Payflex" or "Pay R500 deposit now"), optionally with disabled: true.
function PaymentChoiceButtons({ options, selected, onSelect }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '10px' }}>
      {options.map(opt => (
        <button
          key={opt.key}
          type="button"
          onClick={() => !opt.disabled && onSelect(opt.key)}
          disabled={opt.disabled}
          style={{
            flex: 1,
            minWidth: '140px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px 12px',
            borderRadius: '10px',
            fontSize: '16px',
            fontWeight: 700,
            fontFamily: 'inherit',
            letterSpacing: '0.3px',
            textAlign: 'center',
            border: `1px solid ${selected === opt.key ? '#C47A8A' : '#F5DDE2'}`,
            background: selected === opt.key ? '#C47A8A' : 'white',
            color: opt.disabled ? '#C8B8BC' : selected === opt.key ? 'white' : '#2C2C2C',
            cursor: opt.disabled ? 'not-allowed' : 'pointer',
          }}
        >
          {opt.icon ? (
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              padding: selected === opt.key ? '4px 10px' : '0',
              borderRadius: '8px',
              background: selected === opt.key ? 'white' : 'transparent',
            }}>
              {opt.icon}
            </span>
          ) : opt.label}
        </button>
      ))}
    </div>
  )
}

// A custom dropdown for a product's named options (e.g. foundation shades) -
// built from scratch rather than a native <select> so a swatch dot and a
// "Sold out" label can sit in each row. Desktop opens a panel below the
// field; mobile opens a bottom sheet instead, for an easier thumb-scroll
// through a long list. label is the product's own option_label (e.g.
// "Shade"); options is every active option, already in display order.
// respectStock disables and labels an empty option "Sold out" - turned off
// for pre-orders, which (unlike the shop grid) are never limited by stock.
//
// The open panel is rendered through a portal into document.body, fixed-
// positioned from the field's own getBoundingClientRect() - product cards
// clip overflow, so a panel positioned relative to the field (or any other
// fixed-position ancestor inside a clipped/transformed card) would otherwise
// be cut down to a single visible row. Same floating panel on mobile and
// desktop, just more compact on mobile.
const PANEL_GAP = 6

// Whether a "From R X" prefix is warranted - true once the active options'
// own effective prices (post-sale) genuinely differ, not just when
// something's on sale (a per-option sale on an otherwise single-priced
// product already makes prices "differ" this same way). False (a single
// price, however it's reached) means just show that one price plainly.
const optionPricesVary = (options) => {
  const prices = (options || []).filter(o => o.isActive !== false).map(o => o.price)
  return prices.length > 0 && prices.some(p => p !== prices[0])
}

function OptionPicker({ label, options, value, onChange, isMobile, respectStock = true, showPrices = false }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [highlightIndex, setHighlightIndex] = useState(-1)
  const [panelPos, setPanelPos] = useState(null)
  const fieldRef = useRef(null)
  const panelRef = useRef(null)
  const searchRef = useRef(null)
  const listRef = useRef(null)

  const panelMaxHeight = isMobile ? 200 : 220
  const selected = options.find(o => o.id === value) || null
  const showSearch = options.length > 8
  const filtered = showSearch && search.trim()
    ? options.filter(o => o.name.toLowerCase().includes(search.trim().toLowerCase()))
    : options

  // Outside-click closing has to check the field AND the portaled panel -
  // the panel is no longer a DOM descendant of the field once portaled, so
  // a plain "is this inside the field" check would close it on every click
  // inside the panel itself.
  useEffect(() => {
    if (!open) return
    const handleClick = (e) => {
      if (fieldRef.current?.contains(e.target)) return
      if (panelRef.current?.contains(e.target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [open])

  useEffect(() => {
    if (!open) return
    setHighlightIndex(options.findIndex(o => o.id === value))
    if (showSearch && searchRef.current) searchRef.current.focus()
    else if (listRef.current) listRef.current.focus()
  }, [open])

  useEffect(() => {
    if (!open) return

    const computePosition = () => {
      const el = fieldRef.current
      if (!el) return null
      const rect = el.getBoundingClientRect()
      const spaceBelow = window.innerHeight - rect.bottom
      if (spaceBelow < panelMaxHeight + 20) {
        return { left: rect.left, width: rect.width, bottom: window.innerHeight - rect.top + PANEL_GAP, placement: 'above' }
      }
      return { left: rect.left, width: rect.width, top: rect.bottom + PANEL_GAP, placement: 'below' }
    }

    setPanelPos(computePosition())

    let rafId = null
    const update = () => {
      rafId = null
      const el = fieldRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      // The field has scrolled out of view - close rather than show a
      // panel anchored to nothing visible.
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        setOpen(false)
        return
      }
      setPanelPos(computePosition())
    }
    const onScrollOrResize = () => {
      if (rafId != null) return
      rafId = requestAnimationFrame(update)
    }
    window.addEventListener('scroll', onScrollOrResize, { passive: true, capture: true })
    window.addEventListener('resize', onScrollOrResize, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, { capture: true })
      window.removeEventListener('resize', onScrollOrResize)
      if (rafId != null) cancelAnimationFrame(rafId)
    }
  }, [open, panelMaxHeight])

  const selectOption = (option) => {
    if (respectStock && option.stockQuantity <= 0) return
    onChange(option.id)
    setOpen(false)
    setSearch('')
  }

  const handleListKeyDown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setHighlightIndex(prev => Math.min(filtered.length - 1, prev + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlightIndex(prev => Math.max(0, prev - 1)) }
    else if (e.key === 'Enter') {
      e.preventDefault()
      const option = filtered[highlightIndex]
      if (option) selectOption(option)
    }
  }

  const swatchDot = (hex) => (
    <span style={{ width: '14px', height: '14px', borderRadius: '50%', background: hex, border: '1px solid rgba(44,44,44,0.15)', flexShrink: 0, display: 'inline-block' }} />
  )

  const rows = (
    <div
      ref={listRef}
      role="listbox"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={handleListKeyDown}
      style={{ maxHeight: `${panelMaxHeight}px`, overflowY: 'auto', outline: 'none' }}
    >
      {filtered.length === 0 && (
        <div style={{ padding: '14px 16px', fontSize: '13px', color: '#9A7A82', textAlign: 'center' }}>No matches</div>
      )}
      {filtered.map((o, idx) => {
        const soldOut = respectStock && o.stockQuantity <= 0
        return (
          <div
            key={o.id}
            role="option"
            aria-selected={value === o.id}
            aria-disabled={soldOut}
            onClick={() => selectOption(o)}
            onMouseEnter={() => setHighlightIndex(idx)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              padding: isMobile ? '8px 14px' : '9px 14px',
              minHeight: isMobile ? '36px' : '38px',
              boxSizing: 'border-box',
              cursor: soldOut ? 'not-allowed' : 'pointer',
              background: idx === highlightIndex ? '#FDF0F3' : 'white',
              opacity: soldOut ? 0.5 : 1,
              fontSize: '14px',
              color: '#2C2C2C',
            }}
          >
            {o.swatchHex ? swatchDot(o.swatchHex) : <span style={{ width: '14px', flexShrink: 0 }} />}
            <span style={{ flex: 1 }}>{o.name}</span>
            {showPrices && !soldOut && (
              <span style={{ fontSize: '12px', fontWeight: 600, color: o.onSale ? '#C4365B' : '#7A6670' }}>
                R {o.price.toFixed(2)}
              </span>
            )}
            {soldOut && <span style={{ fontSize: '12px', color: '#9A7A82', fontStyle: 'italic' }}>Sold out</span>}
          </div>
        )
      })}
    </div>
  )

  const searchInputStyle = {
    width: '100%', height: isMobile ? '34px' : undefined, padding: isMobile ? '0 10px' : '10px 12px',
    borderRadius: '8px', border: '1px solid #F5DDE2',
    fontSize: '14px', fontFamily: 'inherit', color: '#2C2C2C', boxSizing: 'border-box', outline: 'none',
  }

  const triggerLabel = selected ? (
    <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
      {selected.swatchHex && swatchDot(selected.swatchHex)}
      {selected.name}
    </span>
  ) : (
    <span style={{ color: '#9A7A82' }}>Choose a {label.toLowerCase()}</span>
  )

  const triggerStyle = {
    width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '12px 14px', borderRadius: '10px', border: `1px solid ${open ? '#C47A8A' : '#F5DDE2'}`,
    background: 'white', fontSize: '14px', fontFamily: 'inherit', cursor: 'pointer', textAlign: 'left',
  }

  return (
    <div ref={fieldRef}>
      <button
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen(prev => !prev)}
        onKeyDown={e => {
          if (['Enter', ' ', 'ArrowDown'].includes(e.key)) { e.preventDefault(); setOpen(true) }
          else if (e.key === 'Escape') setOpen(false)
        }}
        style={triggerStyle}
      >
        {triggerLabel}
        <span style={{ color: '#9A7A82', marginLeft: '8px' }}>&#9662;</span>
      </button>
      {open && panelPos && typeof document !== 'undefined' && createPortal(
        <div
          ref={panelRef}
          style={{
            position: 'fixed',
            left: `${panelPos.left}px`,
            width: `${panelPos.width}px`,
            ...(panelPos.placement === 'below' ? { top: `${panelPos.top}px` } : { bottom: `${panelPos.bottom}px` }),
            background: 'white',
            border: '1px solid #F5DDE2', borderRadius: '10px', boxShadow: '0 8px 28px rgba(44,44,44,0.18)',
            zIndex: 1000, overflow: 'hidden',
          }}
        >
          {showSearch && (
            <div style={{ padding: '8px', borderBottom: '1px solid #F5DDE2' }}>
              <input
                ref={searchRef}
                value={search}
                onChange={e => setSearch(e.target.value)}
                onKeyDown={handleListKeyDown}
                placeholder={`Search ${label.toLowerCase()}s...`}
                style={searchInputStyle}
              />
            </div>
          )}
          {rows}
        </div>,
        document.body
      )}
    </div>
  )
}

const OZOW_ICON = <img src="/ozow-logo.png" alt="Ozow" style={{ height: '22px', width: 'auto', display: 'block' }} />

// Shown in place of the entire site while maintenance mode is on - see the
// early return in App() below. siteContent is whatever's loaded so far
// (DEFAULT_CONTENT until/unless /api/site-settings has answered), so the
// WhatsApp link always works even if that fetch never completes.
function MaintenanceScreen({ message, siteContent }) {
  return (
    <div style={{
      minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'center', textAlign: 'center', padding: '24px', background: '#FFFAF8',
      fontFamily: "'Lato', sans-serif", color: '#2C2C2C',
    }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Lato:wght@400;700&display=swap');`}</style>
      <img src="/logo.png" alt="Hair By Her" style={{ height: '72px', width: 'auto', objectFit: 'contain', marginBottom: '28px' }} />
      <h1 style={{ fontSize: '22px', fontWeight: 700, marginBottom: '14px', maxWidth: '480px' }}>We'll be right back</h1>
      <p style={{ fontSize: '15px', color: '#5A4A4E', maxWidth: '440px', lineHeight: 1.6, marginBottom: '22px' }}>
        {message || "We're making a few improvements and will be back shortly. Thank you for your patience."}
      </p>
      <a
        href={whatsAppHref(siteContent.contact.phone)}
        target="_blank"
        rel="noopener noreferrer"
        style={{
          display: 'inline-block', padding: '12px 24px', borderRadius: '10px',
          background: '#C47A8A', color: 'white', textDecoration: 'none', fontWeight: 700, fontSize: '14px',
        }}
      >
        Message us on WhatsApp
      </a>
    </div>
  )
}

function App() {
  const [showPolicies, setShowPolicies] = useState(false)
  const [cart, setCart] = useState([])
  const [cartOpen, setCartOpen] = useState(false)
  const [checkoutStep, setCheckoutStep] = useState(false)
  const [orderName, setOrderName] = useState('')
  const [orderPhone, setOrderPhone] = useState('')
  const [phoneTouched, setPhoneTouched] = useState(false)
  const [orderEmail, setOrderEmail] = useState('')
  const [emailTouched, setEmailTouched] = useState(false)
  const [orderError, setOrderError] = useState('')
  const [fulfilmentMethod, setFulfilmentMethod] = useState(null)
  const [paymentOptions, setPaymentOptions] = useState({ ozow: false, payflex: { enabled: false, minimumAmount: null, maximumAmount: null } })
  const [paymentMethod, setPaymentMethod] = useState(null)
  const [paymentSubmitting, setPaymentSubmitting] = useState(false)
  const [paymentResult, setPaymentResult] = useState(null)
  const [paymentResultLoading, setPaymentResultLoading] = useState(false)
  const [pendingPollCount, setPendingPollCount] = useState(0)
  const [deliveryAddress, setDeliveryAddress] = useState('')
  const [deliverySuburb, setDeliverySuburb] = useState('')
  const [deliveryCity, setDeliveryCity] = useState('')
  const [deliveryPostalCode, setDeliveryPostalCode] = useState('')
  const [deliveryNotes, setDeliveryNotes] = useState('')
  const [policyTab, setPolicyTab] = useState('booking')
  const [products, setProducts] = useState([])
  const [selectedOptions, setSelectedOptions] = useState({})
  // Chosen custom option (e.g. shade) id, keyed by product id.
  const [selectedCustomOptionId, setSelectedCustomOptionId] = useState({})
  const [productImages, setProductImages] = useState({})
  // Every image for a product, in order (the first is the same one
  // productImages above holds) - keyed by product id, [] until loaded or
  // if the product has no images at all. Only used where a product can
  // show more than one photo (the card carousel, the full viewer); every
  // other place a product image appears still just reads productImages.
  const [productImagesList, setProductImagesList] = useState({})
  const [productPositions, setProductPositions] = useState({})
  const [galleryImages, setGalleryImages] = useState([])
  const [categories, setCategories] = useState([])
  const [productCategories, setProductCategories] = useState({})
  // "Shop by category" grid - only one category's products expanded at a
  // time, shown in a panel below the whole grid (see the shop section below).
  const [expandedCategoryId, setExpandedCategoryId] = useState(null)
  const expandedPanelRef = useRef(null)
  const hashHandledRef = useRef(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [isMobile, setIsMobile] = useState(false)
  // Full-screen image/video viewer - null when closed, otherwise
  // { items: [{ type, url, alt }], index }. One piece of state shared by
  // every tappable image on the page (products, gallery), so there's only
  // ever one viewer open at a time.
  const [lightbox, setLightbox] = useState(null)
  const openLightbox = (items, index = 0) => setLightbox({ items, index })
  // Product id whose full-details sheet is open, or null. Only ever one
  // open at a time, same idea as the lightbox above.
  const [detailsSheetProductId, setDetailsSheetProductId] = useState(null)
  // Product id whose Quick Add panel (slides up over the card's photo) is
  // open, or null - also only ever one at a time. Opening either this or
  // the details sheet for any product closes the other.
  const [quickAddProductId, setQuickAddProductId] = useState(null)
  // Briefly shows "Added" on a card's button right after adding to cart
  // from the Quick Add panel, before it reverts to its normal label.
  const [justAddedProductId, setJustAddedProductId] = useState(null)

  // Esc closes the Quick Add panel on desktop - has to live here, not
  // inside renderProductCard, since that's a plain function called once
  // per product while rendering, not a component of its own (hooks can't
  // live there).
  useEffect(() => {
    if (!quickAddProductId) return
    const onKeyDown = (e) => { if (e.key === 'Escape') setQuickAddProductId(null) }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [quickAddProductId])

  const [expandedClassId, setExpandedClassId] = useState(null)
  // 'checking' while we wait for a sleeping backend to wake up, 'ready' once
  // it responds, 'unreachable' once it fails to respond within the timeout.
  const [backendStatus, setBackendStatus] = useState('checking')
  // Checked before anything else renders, so maintenance mode can replace
  // the whole site with no flash of the shop first. Fails open (false) on a
  // timeout or error, rather than leaving visitors on a blank screen forever
  // if the status check itself can't be reached.
  const [maintenanceChecked, setMaintenanceChecked] = useState(false)
  const [maintenanceInfo, setMaintenanceInfo] = useState({ enabled: false, message: '' })
  // Bank/WhatsApp details shown on the EFT screen - null until the real
  // values load. Deliberately NOT seeded with a hardcoded default: if the
  // account number ever changes and this fetch then failed, showing a
  // stale hardcoded number here would send a customer's money to the
  // wrong account. See businessDetailsFailed below for the one place a
  // hardcoded number is still shown - as plain text in an error message,
  // never as data.
  const [businessDetails, setBusinessDetails] = useState(null)
  const [businessDetailsFailed, setBusinessDetailsFailed] = useState(false)
  // Live name/price/deposit by course id, merged over CLASSES below - the
  // descriptions and curriculum text stay hard-coded here for now.
  const [courseData, setCourseData] = useState({})
  // Starts as DEFAULT_CONTENT so the page never shows a blank flash while
  // the API loads, and stays on it quietly if the API fails.
  const [siteContent, setSiteContent] = useState(DEFAULT_CONTENT)
  const [enrolFormOpenFor, setEnrolFormOpenFor] = useState(null)
  const [enrolName, setEnrolName] = useState('')
  const [enrolPhone, setEnrolPhone] = useState('')
  const [enrolPhoneTouched, setEnrolPhoneTouched] = useState(false)
  const [enrolEmail, setEnrolEmail] = useState('')
  const [enrolEmailTouched, setEnrolEmailTouched] = useState(false)
  const [enrolStartDate, setEnrolStartDate] = useState('')
  const [enrolPaymentOption, setEnrolPaymentOption] = useState(null)
  const [enrolSubmitting, setEnrolSubmitting] = useState(false)
  const [enrolError, setEnrolError] = useState('')
  const [enrolmentResult, setEnrolmentResult] = useState(null)
  const [enrolmentResultLoading, setEnrolmentResultLoading] = useState(false)
  const [enrolPendingPollCount, setEnrolPendingPollCount] = useState(0)

  // ── Pre-orders ────────────────────────────────────────────────────────────
  const [preorderLeadTime, setPreorderLeadTime] = useState({ minDays: 14, maxDays: 21 })
  const [preorderFormOpenFor, setPreorderFormOpenFor] = useState(null) // product id, or null
  const [preorderCustomOptionId, setPreorderCustomOptionId] = useState(null)
  const [preorderName, setPreorderName] = useState('')
  const [preorderPhone, setPreorderPhone] = useState('')
  const [preorderPhoneTouched, setPreorderPhoneTouched] = useState(false)
  const [preorderEmail, setPreorderEmail] = useState('')
  const [preorderEmailTouched, setPreorderEmailTouched] = useState(false)
  const [preorderFulfilmentMethod, setPreorderFulfilmentMethod] = useState(null)
  const [preorderDeliveryAddress, setPreorderDeliveryAddress] = useState('')
  const [preorderDeliverySuburb, setPreorderDeliverySuburb] = useState('')
  const [preorderDeliveryCity, setPreorderDeliveryCity] = useState('')
  const [preorderDeliveryPostalCode, setPreorderDeliveryPostalCode] = useState('')
  const [preorderDeliveryNotes, setPreorderDeliveryNotes] = useState('')
  const [preorderAcceptedTerms, setPreorderAcceptedTerms] = useState(false)
  const [preorderSubmitting, setPreorderSubmitting] = useState(false)
  const [preorderError, setPreorderError] = useState('')
  const [preorderResult, setPreorderResult] = useState(null)
  const [preorderResultLoading, setPreorderResultLoading] = useState(false)
  const [preorderPendingPollCount, setPreorderPendingPollCount] = useState(0)

  const bookingUrl = 'https://lashesbyretha.setmore.com'

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px)')
    setIsMobile(mq.matches)
    const handler = (e) => setIsMobile(e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])

  // Smooth-scrolls the expanded category's products into view - for a
  // #shop-<slug> deep link landing straight on a closed grid, and for
  // tapping a card lower down the page on mobile.
  useEffect(() => {
    if (!expandedCategoryId) return
    const frame = requestAnimationFrame(() => {
      expandedPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
    return () => cancelAnimationFrame(frame)
  }, [expandedCategoryId])

  // Supports #shop-<category-slug> links opening straight to that
  // category's products - checked once categories have loaded.
  useEffect(() => {
    if (hashHandledRef.current || categories.length === 0) return
    const match = window.location.hash.match(/^#shop-(.+)$/)
    if (match) {
      const slug = match[1]
      if (slug === 'other-products') {
        setExpandedCategoryId('other')
      } else {
        const target = categories.find(c => slugify(c.name) === slug)
        if (target) setExpandedCategoryId(target.id)
      }
    }
    hashHandledRef.current = true
  }, [categories])

  // Wakes a sleeping Render backend before we rely on it for anything. The
  // rest of the page (hero, about, training, contact, policies) is static
  // and never waits on this.
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), BACKEND_WAKE_TIMEOUT_MS)
    fetch(`${API}/api/health`, { signal: controller.signal })
      .then(r => { if (r.ok) setBackendStatus('ready'); else setBackendStatus('unreachable') })
      .catch(() => setBackendStatus('unreachable'))
      .finally(() => clearTimeout(timer))
    return () => { clearTimeout(timer); controller.abort() }
  }, [])

  // Runs in parallel with the backend wake-up check above - checked before
  // the shop renders at all (see the early return below App's main JSX).
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), BACKEND_WAKE_TIMEOUT_MS)
    fetch(`${API}/api/system/status`, { signal: controller.signal })
      .then(r => r.json())
      .then(data => { if (data?.maintenance) setMaintenanceInfo(data.maintenance) })
      .catch(() => {})
      .finally(() => { clearTimeout(timer); setMaintenanceChecked(true) })
    return () => { clearTimeout(timer); controller.abort() }
  }, [])

  useEffect(() => {
    if (backendStatus !== 'ready') return
    fetch(`${API}/api/products`)
      .then(r => r.json())
      .then(data => {
        if (Array.isArray(data)) setProducts(data)
        else setProducts([])
      })
      .catch(() => setProducts([]))
    fetch(`${API}/api/gallery`)
      .then(r => r.json())
      .then(data => {
        if (Array.isArray(data)) setGalleryImages(data)
        else setGalleryImages([])
      })
      .catch(() => setGalleryImages([]))
    fetch(`${API}/api/categories`)
      .then(r => r.json())
      .then(data => {
        if (Array.isArray(data)) setCategories(data)
        else setCategories([])
      })
      .catch(() => setCategories([]))
    fetch(`${API}/api/categories/products/all`)
      .then(r => r.json())
      .then(data => {
        if (data && typeof data === 'object' && !Array.isArray(data)) setProductCategories(data)
        else setProductCategories({})
      })
      .catch(() => setProductCategories({}))
    fetch(`${API}/api/payments/options`)
      .then(r => r.json())
      .then(data => setPaymentOptions({
        ozow: !!data?.ozow,
        payflex: {
          enabled: !!data?.payflex?.enabled,
          minimumAmount: data?.payflex?.minimumAmount ?? null,
          maximumAmount: data?.payflex?.maximumAmount ?? null,
        },
      }))
      .catch(() => setPaymentOptions({ ozow: false, payflex: { enabled: false, minimumAmount: null, maximumAmount: null } }))
    fetch(`${API}/api/preorder-settings`)
      .then(r => r.json())
      .then(data => { if (data?.minDays && data?.maxDays) setPreorderLeadTime(data) })
      .catch(() => {})
    fetch(`${API}/api/courses`)
      .then(r => r.json())
      .then(data => {
        if (!Array.isArray(data)) return
        const byId = {}
        data.forEach(c => { byId[c.id] = c })
        setCourseData(byId)
      })
      .catch(() => {})
    // If this fails, siteContent just stays on DEFAULT_CONTENT - quietly,
    // with no error shown to the visitor.
    fetch(`${API}/api/site-settings`)
      .then(r => r.json())
      .then(data => { if (data?.content) setSiteContent(data.content) })
      .catch(() => {})
    // Retries once before giving up - this is what the EFT screen tells a
    // customer to pay into, so it's worth one extra try rather than
    // immediately falling back to the soft error message.
    const loadBusinessDetails = (attempt = 1) => {
      fetch(`${API}/api/business-details`)
        .then(r => r.json())
        .then(data => {
          if (data?.accountNumber) setBusinessDetails(data)
          else if (attempt < 2) loadBusinessDetails(attempt + 1)
          else setBusinessDetailsFailed(true)
        })
        .catch(() => {
          if (attempt < 2) loadBusinessDetails(attempt + 1)
          else setBusinessDetailsFailed(true)
        })
    }
    loadBusinessDetails()
  }, [backendStatus])

  // Looks up an order by its token for the payment result panel below.
  const fetchOrderByToken = async (token) => {
    const res = await fetch(`${API}/api/orders/by-token/${token}`)
    const data = await res.json().catch(() => null)
    if (!res.ok || !data) return null
    return data
  }

  // Looks up an enrolment by its token for the enrolment result/balance panel below.
  const fetchEnrolmentByToken = async (token) => {
    const res = await fetch(`${API}/api/enrolments/by-token/${token}`)
    const data = await res.json().catch(() => null)
    if (!res.ok || !data) return null
    return data
  }

  // Looks up a pre-order by its token for the pre-order result/balance panel below.
  const fetchPreorderByToken = async (token) => {
    const res = await fetch(`${API}/api/preorders/by-token/${token}`)
    const data = await res.json().catch(() => null)
    if (!res.ok || !data) return null
    return data
  }

  // Reads ?payment=&order= (shop) or ?payment=&enrolment= left behind by a
  // provider redirect, or a bare ?enrolment= balance link Retha sends
  // directly (no payment= - there was no redirect), then removes it from
  // the URL so refreshing the page doesn't re-trigger the lookup.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const payment = params.get('payment')
    const orderToken = params.get('order')
    const enrolmentToken = params.get('enrolment')
    const preorderToken = params.get('preorder')
    if (!payment && !enrolmentToken && !preorderToken) return
    window.history.replaceState({}, '', window.location.pathname)
    if (preorderToken) {
      setPreorderResultLoading(true)
      fetchPreorderByToken(preorderToken).then(data => {
        setPreorderResult({ outcome: payment || null, data, token: preorderToken })
        setPreorderResultLoading(false)
      })
      return
    }
    if (enrolmentToken) {
      setEnrolmentResultLoading(true)
      fetchEnrolmentByToken(enrolmentToken).then(data => {
        setEnrolmentResult({ outcome: payment || null, data, token: enrolmentToken })
        setEnrolmentResultLoading(false)
      })
      return
    }
    if (!payment) return
    if (!orderToken) {
      setPaymentResult({ outcome: 'error', order: null, token: null })
      return
    }
    setPaymentResultLoading(true)
    fetchOrderByToken(orderToken).then(data => {
      setPaymentResult({ outcome: payment, order: data, token: orderToken })
      setPaymentResultLoading(false)
    })
  }, [])

  // While a payment looks pending, re-check every 5 seconds for up to a minute.
  useEffect(() => {
    if (!paymentResult || !paymentResult.token) return
    const status = paymentResult.order?.paymentStatus
    const isPendingLike = status === 'pending' || status === 'unpaid'
    const isEft = paymentResult.order?.paymentMethod === 'eft'
    if (!isPendingLike || isEft || pendingPollCount >= 12) return
    const timer = setTimeout(async () => {
      const data = await fetchOrderByToken(paymentResult.token)
      if (data) setPaymentResult(prev => (prev ? { ...prev, order: data } : prev))
      setPendingPollCount(c => c + 1)
    }, 5000)
    return () => clearTimeout(timer)
  }, [paymentResult, pendingPollCount])

  // Same pending re-check, for the enrolment result panel.
  useEffect(() => {
    if (!enrolmentResult || !enrolmentResult.token) return
    const latestStatus = enrolmentResult.data?.latestStatus
    const isPendingLike = latestStatus === 'pending' || latestStatus === 'started'
    if (!isPendingLike || enrolPendingPollCount >= 12) return
    const timer = setTimeout(async () => {
      const data = await fetchEnrolmentByToken(enrolmentResult.token)
      if (data) setEnrolmentResult(prev => (prev ? { ...prev, data } : prev))
      setEnrolPendingPollCount(c => c + 1)
    }, 5000)
    return () => clearTimeout(timer)
  }, [enrolmentResult, enrolPendingPollCount])

  // Same pending re-check, for the pre-order result panel.
  useEffect(() => {
    if (!preorderResult || !preorderResult.token) return
    const latestStatus = preorderResult.data?.latestStatus
    const isPendingLike = latestStatus === 'pending' || latestStatus === 'started'
    if (!isPendingLike || preorderPendingPollCount >= 12) return
    const timer = setTimeout(async () => {
      const data = await fetchPreorderByToken(preorderResult.token)
      if (data) setPreorderResult(prev => (prev ? { ...prev, data } : prev))
      setPreorderPendingPollCount(c => c + 1)
    }, 5000)
    return () => clearTimeout(timer)
  }, [preorderResult, preorderPendingPollCount])

  // Product images and positions depend on the product list having
  // loaded. Card photos crop with object-fit: cover again (the client
  // didn't like the blurred-sides look), so the saved image_positions
  // focus point is back in use there - see the README note on it.
  useEffect(() => {
    products.forEach(async p => {
      try {
        const res = await fetch(`${API}/api/upload/products/${p.id}`)
        const data = await res.json()
        if (data && data.url) setProductImages(prev => ({ ...prev, [p.id]: data.url }))
        if (data && Array.isArray(data.images)) setProductImagesList(prev => ({ ...prev, [p.id]: data.images }))
      } catch {}
      try {
        const posRes = await fetch(`${API}/api/position/products/${p.id}`)
        const posData = await posRes.json()
        if (posData && posData.position) setProductPositions(prev => ({ ...prev, [p.id]: posData.position }))
      } catch {}
    })
  }, [products])

  const scrollToShop = () => {
    document.getElementById('shop')?.scrollIntoView({ behavior: 'smooth' })
  }

  const renderBackendStatus = () => {
    if (backendStatus === 'checking') {
      return (
        <p className="backend-status-message is-loading">
          Just a moment while we get everything ready for you.
        </p>
      )
    }
    if (backendStatus === 'unreachable') {
      return (
        <p className="backend-status-message is-error">
          We're having trouble loading our products right now. Please refresh the page, or message us on{' '}
          <a href={whatsAppHref(siteContent.contact.phone)} target="_blank" rel="noopener noreferrer">WhatsApp at {localPhoneDisplay(siteContent.contact.phone)}</a>.
        </p>
      )
    }
    return null
  }

  // A cart line is identified by cartKey, not product id, so the same
  // product in two different lash lengths is two separate lines.
  const addToCart = (item) => {
    if (item.stockQuantity <= 0) return
    setCart(prev => {
      const existing = prev.find(i => i.cartKey === item.cartKey)
      const currentQty = existing ? existing.qty : 0
      if (currentQty >= item.stockQuantity) return prev // already at the most we have
      if (existing) {
        return prev.map(i => i.cartKey === item.cartKey ? { ...i, qty: i.qty + 1 } : i)
      }
      return [...prev, { ...item, qty: 1 }]
    })
    setCartOpen(true)
  }

  const removeFromCart = (cartKey) => {
    setCart(prev => prev.filter(item => item.cartKey !== cartKey))
  }

  const updateQty = (cartKey, delta) => {
    setCart(prev => prev.map(item =>
      item.cartKey === cartKey ? { ...item, qty: Math.max(1, Math.min(item.stockQuantity, item.qty + delta)) } : item
    ).filter(item => item.qty > 0))
  }

  const cartTotal = cart.reduce((sum, item) => sum + item.price * item.qty, 0)
  const cartCount = cart.reduce((sum, item) => sum + item.qty, 0)
  const deliveryFeeApplicable = fulfilmentMethod === 'delivery' ? DELIVERY_FEE : 0
  const orderTotal = cartTotal + deliveryFeeApplicable
  const deliveryAddressComplete = !!(deliveryAddress.trim() && deliverySuburb.trim() && deliveryCity.trim() && deliveryPostalCode.trim())
  const normalisedOrderPhone = normaliseSaPhone(orderPhone)
  const phoneError = (phoneTouched && !normalisedOrderPhone) ? SA_PHONE_ERROR : ''
  const payflexAvailableForAmount = paymentOptions.payflex.enabled &&
    (paymentOptions.payflex.minimumAmount == null || orderTotal >= paymentOptions.payflex.minimumAmount) &&
    (paymentOptions.payflex.maximumAmount == null || orderTotal <= paymentOptions.payflex.maximumAmount)
  const noWayToPay = !paymentOptions.ozow && !payflexAvailableForAmount
  const emailRequired = paymentMethod === 'payflex'
  const emailProvided = !!orderEmail.trim()
  const emailOk = emailRequired ? (emailProvided && isValidEmail(orderEmail)) : (!emailProvided || isValidEmail(orderEmail))
  const emailError = (emailTouched && !emailOk) ? EMAIL_ERROR : ''
  const canPlaceOrder = !!(orderName.trim() && normalisedOrderPhone && fulfilmentMethod &&
    (fulfilmentMethod === 'pickup' || deliveryAddressComplete) &&
    !noWayToPay && emailOk &&
    ((paymentMethod === 'ozow' && paymentOptions.ozow) || (paymentMethod === 'payflex' && payflexAvailableForAmount)))

  // CLASSES' hard-coded name/price/deposit are overridden by the live
  // courses API, matched by id - descriptions and curriculum text stay local.
  const coursesMerged = CLASSES.map(c => ({ ...c, ...(courseData[c.id] || {}) }))

  const closePaymentResult = () => {
    setPaymentResult(null)
    setPendingPollCount(0)
  }

  // Builds a hidden form and submits it - used by both the shop and training
  // payment flows to hand off to Ozow. The browser navigates away from here.
  const submitOzowForm = (action, fields) => {
    const form = document.createElement('form')
    form.method = 'POST'
    form.action = action
    Object.entries(fields).forEach(([key, value]) => {
      const input = document.createElement('input')
      input.type = 'hidden'
      input.name = key
      input.value = value
      form.appendChild(input)
    })
    document.body.appendChild(form)
    form.submit()
  }

  const submitToOzow = async (orderToken) => {
    try {
      const res = await fetch(`${API}/api/payments/ozow/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderToken }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.action || !data?.fields) {
        setOrderError(data?.error || "I couldn't take you to Ozow just now. Please try again in a moment.")
        setPaymentSubmitting(false)
        setPaymentResultLoading(false)
        return
      }
      submitOzowForm(data.action, data.fields)
    } catch (err) {
      console.error('Ozow start failed:', err)
      setOrderError("I couldn't reach the shop just now. Please check your connection and try again.")
      setPaymentSubmitting(false)
      setPaymentResultLoading(false)
    }
  }

  const submitToPayflex = async (orderToken) => {
    try {
      const res = await fetch(`${API}/api/payments/payflex/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderToken }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.redirectUrl) {
        setOrderError(data?.error || "I couldn't take you to Payflex just now. Please try again in a moment.")
        setPaymentSubmitting(false)
        setPaymentResultLoading(false)
        return
      }
      window.location.assign(data.redirectUrl)
    } catch (err) {
      console.error('Payflex start failed:', err)
      setOrderError("I couldn't reach the shop just now. Please check your connection and try again.")
      setPaymentSubmitting(false)
      setPaymentResultLoading(false)
    }
  }

  // Retries the same provider the order already used.
  const retryPayment = async () => {
    if (!paymentResult?.token) return
    setPaymentResultLoading(true)
    if (paymentResult.order?.paymentMethod === 'payflex') await submitToPayflex(paymentResult.token)
    else await submitToOzow(paymentResult.token)
  }

  // Switches the same order to the other online provider, then immediately
  // starts that provider's payment flow.
  const switchProvider = async (toProvider) => {
    if (!paymentResult?.token) return
    setPaymentResultLoading(true)
    try {
      const res = await fetch(`${API}/api/orders/${paymentResult.token}/switch-provider`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: toProvider }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setOrderError(data?.error || "I couldn't switch payment methods just now. Please try again.")
        setPaymentResultLoading(false)
        return
      }
      if (toProvider === 'payflex') await submitToPayflex(paymentResult.token)
      else await submitToOzow(paymentResult.token)
    } catch (err) {
      console.error('Switch provider failed:', err)
      setOrderError("I couldn't reach the shop just now. Please check your connection and try again.")
      setPaymentResultLoading(false)
    }
  }

  const openEnrolForm = (courseId) => {
    setEnrolFormOpenFor(courseId)
    setEnrolName('')
    setEnrolPhone('')
    setEnrolPhoneTouched(false)
    setEnrolEmail('')
    setEnrolEmailTouched(false)
    setEnrolStartDate('')
    setEnrolPaymentOption(null)
    setEnrolError('')
  }

  const closeEnrolmentResult = () => {
    setEnrolmentResult(null)
    setEnrolPendingPollCount(0)
  }

  const closePreorderResult = () => {
    setPreorderResult(null)
    setPreorderPendingPollCount(0)
  }

  const openCourse = enrolFormOpenFor != null ? coursesMerged.find(c => c.id === enrolFormOpenFor) : null
  const normalisedEnrolPhone = normaliseSaPhone(enrolPhone)
  const enrolPhoneError = (enrolPhoneTouched && !normalisedEnrolPhone) ? SA_PHONE_ERROR : ''
  const enrolEmailOk = !!enrolEmail.trim() && isValidEmail(enrolEmail)
  const enrolEmailError = (enrolEmailTouched && !enrolEmailOk) ? EMAIL_ERROR : ''
  const enrolDateOk = isValidFutureCourseDate(enrolStartDate)
  const enrolDateError = (enrolStartDate && !enrolDateOk) ? ENROL_DATE_ERROR : ''
  const enrolPayflexAvailable = !!openCourse && paymentOptions.payflex.enabled &&
    (paymentOptions.payflex.minimumAmount == null || openCourse.price >= paymentOptions.payflex.minimumAmount) &&
    (paymentOptions.payflex.maximumAmount == null || openCourse.price <= paymentOptions.payflex.maximumAmount)
  const enrolNoWayToPay = !!openCourse && !paymentOptions.ozow && !enrolPayflexAvailable
  const canSubmitEnrolment = !!(openCourse && enrolName.trim() && normalisedEnrolPhone && enrolEmailOk && enrolDateOk &&
    enrolPaymentOption && !enrolNoWayToPay &&
    (enrolPaymentOption === 'full_payflex' ? enrolPayflexAvailable : paymentOptions.ozow))

  const submitEnrolment = async () => {
    setEnrolPhoneTouched(true)
    setEnrolEmailTouched(true)
    if (!canSubmitEnrolment) return
    setEnrolError('')
    setEnrolSubmitting(true)
    try {
      const res = await fetch(`${API}/api/enrolments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          courseId: openCourse.id,
          name: enrolName,
          phone: enrolPhone,
          email: enrolEmail,
          preferredStartDate: enrolStartDate,
          paymentOption: enrolPaymentOption,
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.success) {
        setEnrolError(data?.error || "I couldn't start your enrolment just now. Please try again in a moment.")
        setEnrolSubmitting(false)
        return
      }
      if (data.redirectUrl) window.location.assign(data.redirectUrl)
      else if (data.action && data.fields) submitOzowForm(data.action, data.fields)
    } catch (err) {
      console.error('Enrolment failed:', err)
      setEnrolError("I couldn't reach the shop just now. Please check your connection and try again.")
      setEnrolSubmitting(false)
    }
  }

  // Retries the most recent payment attempt exactly as it was (same
  // provider, amount and purpose) - for a deposit or full-price attempt
  // that was cancelled or failed.
  const retryEnrolmentPayment = async () => {
    if (!enrolmentResult?.token) return
    setEnrolError('')
    setEnrolmentResultLoading(true)
    try {
      const res = await fetch(`${API}/api/enrolments/${enrolmentResult.token}/retry`, { method: 'POST' })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setEnrolError(data?.error || "I couldn't retry that payment just now. Please try again.")
        setEnrolmentResultLoading(false)
        return
      }
      if (data.redirectUrl) window.location.assign(data.redirectUrl)
      else if (data.action && data.fields) submitOzowForm(data.action, data.fields)
    } catch (err) {
      console.error('Retry enrolment payment failed:', err)
      setEnrolError("I couldn't reach the shop just now. Please check your connection and try again.")
      setEnrolmentResultLoading(false)
    }
  }

  // Starts a new payment for whatever is still owed - separate from
  // retrying, since a balance can be paid any time after the deposit.
  const payEnrolmentBalance = async (provider) => {
    if (!enrolmentResult?.token) return
    setEnrolError('')
    setEnrolmentResultLoading(true)
    try {
      const res = await fetch(`${API}/api/enrolments/${enrolmentResult.token}/pay-balance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setEnrolError(data?.error || "I couldn't start that payment just now. Please try again.")
        setEnrolmentResultLoading(false)
        return
      }
      if (data.redirectUrl) window.location.assign(data.redirectUrl)
      else if (data.action && data.fields) submitOzowForm(data.action, data.fields)
    } catch (err) {
      console.error('Pay balance failed:', err)
      setEnrolError("I couldn't reach the shop just now. Please check your connection and try again.")
      setEnrolmentResultLoading(false)
    }
  }

  // ── Pre-orders ────────────────────────────────────────────────────────────
  const preorderProduct = preorderFormOpenFor != null ? products.find(p => p.id === preorderFormOpenFor) : null
  const normalisedPreorderPhone = normaliseSaPhone(preorderPhone)
  const preorderPhoneError = (preorderPhoneTouched && !normalisedPreorderPhone) ? SA_PHONE_ERROR : ''
  const preorderEmailOk = !!preorderEmail.trim() && isValidEmail(preorderEmail)
  const preorderEmailError = (preorderEmailTouched && !preorderEmailOk) ? EMAIL_ERROR : ''
  const preorderDeliveryAddressComplete = !!(preorderDeliveryAddress.trim() && preorderDeliverySuburb.trim() &&
    preorderDeliveryCity.trim() && preorderDeliveryPostalCode.trim())
  const preorderDeliveryFeeApplicable = preorderFulfilmentMethod === 'delivery' ? DELIVERY_FEE : 0
  const preorderHasCustomOptions = !!preorderProduct?.hasCustomOptions && preorderProduct.customOptions?.length > 0
  const canSubmitPreorder = !!(preorderProduct && paymentOptions.ozow && preorderName.trim() && normalisedPreorderPhone &&
    preorderEmailOk && preorderFulfilmentMethod && (preorderFulfilmentMethod === 'pickup' || preorderDeliveryAddressComplete) &&
    preorderAcceptedTerms && (!preorderHasCustomOptions || preorderCustomOptionId != null))

  const closePreorderForm = () => {
    setPreorderFormOpenFor(null)
    setPreorderCustomOptionId(null)
    setPreorderName('')
    setPreorderPhone('')
    setPreorderPhoneTouched(false)
    setPreorderEmail('')
    setPreorderEmailTouched(false)
    setPreorderFulfilmentMethod(null)
    setPreorderDeliveryAddress('')
    setPreorderDeliverySuburb('')
    setPreorderDeliveryCity('')
    setPreorderDeliveryPostalCode('')
    setPreorderDeliveryNotes('')
    setPreorderAcceptedTerms(false)
    setPreorderError('')
  }

  const submitPreorder = async () => {
    setPreorderPhoneTouched(true)
    setPreorderEmailTouched(true)
    if (!canSubmitPreorder) return
    setPreorderError('')
    setPreorderSubmitting(true)
    try {
      const res = await fetch(`${API}/api/preorders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: preorderProduct.id,
          name: preorderName,
          phone: preorderPhone,
          email: preorderEmail,
          fulfilmentMethod: preorderFulfilmentMethod,
          deliveryAddress: preorderFulfilmentMethod === 'delivery' ? preorderDeliveryAddress : undefined,
          deliverySuburb: preorderFulfilmentMethod === 'delivery' ? preorderDeliverySuburb : undefined,
          deliveryCity: preorderFulfilmentMethod === 'delivery' ? preorderDeliveryCity : undefined,
          deliveryPostalCode: preorderFulfilmentMethod === 'delivery' ? preorderDeliveryPostalCode : undefined,
          deliveryNotes: preorderFulfilmentMethod === 'delivery' ? preorderDeliveryNotes : undefined,
          acceptedTerms: preorderAcceptedTerms,
          productOptionId: preorderCustomOptionId || undefined,
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.success) {
        setPreorderError(data?.error || "I couldn't start your pre-order just now. Please try again in a moment.")
        setPreorderSubmitting(false)
        return
      }
      if (data.action && data.fields) submitOzowForm(data.action, data.fields)
    } catch (err) {
      console.error('Pre-order failed:', err)
      setPreorderError("I couldn't reach the shop just now. Please check your connection and try again.")
      setPreorderSubmitting(false)
    }
  }

  // Retries the deposit payment exactly as it was - for when it was
  // cancelled or failed before anything was paid.
  const retryPreorderPayment = async () => {
    if (!preorderResult?.token) return
    setPreorderError('')
    setPreorderResultLoading(true)
    try {
      const res = await fetch(`${API}/api/preorders/${preorderResult.token}/retry`, { method: 'POST' })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setPreorderError(data?.error || "I couldn't retry that payment just now. Please try again.")
        setPreorderResultLoading(false)
        return
      }
      if (data.action && data.fields) submitOzowForm(data.action, data.fields)
    } catch (err) {
      console.error('Retry pre-order payment failed:', err)
      setPreorderError("I couldn't reach the shop just now. Please check your connection and try again.")
      setPreorderResultLoading(false)
    }
  }

  // Starts the balance payment, once the item has arrived.
  const payPreorderBalance = async () => {
    if (!preorderResult?.token) return
    setPreorderError('')
    setPreorderResultLoading(true)
    try {
      const res = await fetch(`${API}/api/preorders/${preorderResult.token}/pay-balance`, { method: 'POST' })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setPreorderError(data?.error || "I couldn't start that payment just now. Please try again.")
        setPreorderResultLoading(false)
        return
      }
      if (data.action && data.fields) submitOzowForm(data.action, data.fields)
    } catch (err) {
      console.error('Pay pre-order balance failed:', err)
      setPreorderError("I couldn't reach the shop just now. Please check your connection and try again.")
      setPreorderResultLoading(false)
    }
  }

  const renderFieldError = (msg) => (
    <p style={{ fontSize: '12px', color: '#C47A8A', margin: '0 0 12px 0', lineHeight: 1.6 }}>{msg}</p>
  )

  const openPolicies = (tab) => {
    setPolicyTab(tab)
    setShowPolicies(true)
    window.scrollTo(0, 0)
  }

  const renderPolicySections = (sections) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {sections.map((section, i) => (
        <div
          key={i}
          style={{
            background: '#FFFFFF',
            borderRadius: '12px',
            borderLeft: '4px solid #C47A8A',
            padding: '24px 28px',
            boxShadow: '0 2px 12px rgba(196, 122, 138, 0.08)',
          }}
        >
          <div
            style={{
              fontFamily: "'Cormorant Garamond', serif",
              fontSize: '20px',
              fontWeight: 600,
              color: '#2C2C2C',
              marginBottom: '10px',
            }}
          >
            {section.heading}
          </div>
          {section.body && (
            <div style={{ fontSize: '14px', lineHeight: 1.8, color: '#4A4A4A' }}>{section.body}</div>
          )}
          {section.list && section.list.type === 'numbered' && (
            <ol style={{ margin: 0, paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {section.list.items.map((item, idx) => (
                <li key={idx} style={{ fontSize: '14px', lineHeight: 1.8, color: '#4A4A4A' }}>{item}</li>
              ))}
            </ol>
          )}
          {section.list && section.list.type === 'bullet' && (
            <ul style={{ margin: 0, paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {section.list.items.map((item, idx) => (
                <li key={idx} style={{ fontSize: '14px', lineHeight: 1.8, color: '#4A4A4A' }}>{item}</li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  )

  const buildOrderPayload = () => ({
    customerName: orderName,
    customerPhone: orderPhone,
    customerEmail: orderEmail.trim() || undefined,
    items: cart.map(i => ({ id: i.id, variantId: i.variantId, productOptionId: i.productOptionId, name: i.name, qty: i.qty, price: i.price })),
    fulfilmentMethod,
    deliveryAddress: fulfilmentMethod === 'delivery' ? deliveryAddress : undefined,
    deliverySuburb: fulfilmentMethod === 'delivery' ? deliverySuburb : undefined,
    deliveryCity: fulfilmentMethod === 'delivery' ? deliveryCity : undefined,
    deliveryPostalCode: fulfilmentMethod === 'delivery' ? deliveryPostalCode : undefined,
    deliveryNotes: fulfilmentMethod === 'delivery' ? deliveryNotes : undefined,
  })

  const startOzowPayment = async () => {
    if (!canPlaceOrder) return
    setOrderError('')
    setPaymentSubmitting(true)
    try {
      const res = await fetch(`${API}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...buildOrderPayload(), paymentMethod: 'ozow' }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.orderToken) {
        setOrderError(data?.error || "I couldn't get your order through just now, but don't worry, your cart is still here. Please try again in a moment.")
        setPaymentSubmitting(false)
        return
      }
      // The cart isn't persisted and this page is about to unload for Ozow,
      // so it's safe to clear it now that the order has been created.
      setCart([])
      await submitToOzow(data.orderToken)
    } catch (err) {
      console.error('Ozow order creation failed:', err)
      setOrderError("I couldn't reach the shop just now, but your cart is safe. Please check your connection and try again.")
      setPaymentSubmitting(false)
    }
  }

  const startPayflexPayment = async () => {
    if (!canPlaceOrder) return
    setOrderError('')
    setPaymentSubmitting(true)
    try {
      const res = await fetch(`${API}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...buildOrderPayload(), paymentMethod: 'payflex' }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.orderToken) {
        setOrderError(data?.error || "I couldn't get your order through just now, but don't worry, your cart is still here. Please try again in a moment.")
        setPaymentSubmitting(false)
        return
      }
      // The cart isn't persisted and this page is about to unload for Payflex,
      // so it's safe to clear it now that the order has been created.
      setCart([])
      await submitToPayflex(data.orderToken)
    } catch (err) {
      console.error('Payflex order creation failed:', err)
      setOrderError("I couldn't reach the shop just now, but your cart is safe. Please check your connection and try again.")
      setPaymentSubmitting(false)
    }
  }

  const placeOrder = () => {
    setPhoneTouched(true)
    setEmailTouched(true)
    if (paymentMethod === 'payflex') startPayflexPayment()
    else if (paymentMethod === 'ozow') startOzowPayment()
  }

  // A pre-order product never takes stock/cart logic - it always shows its
  // own badge, lead time and a Pre-order button in place of Add to Cart.
  const renderPreorderCard = (product) => (
    <div className="product-card" key={product.id}>
      <div
        className="product-image-box product-image-box-card hbh-image-box"
        role={productImages[product.id] ? 'button' : undefined}
        tabIndex={productImages[product.id] ? 0 : undefined}
        aria-label={productImages[product.id] ? `View full image of ${product.name}` : undefined}
        onClick={() => productImages[product.id] && openLightbox([{ type: 'image', url: mediaUrl(productImages[product.id]), alt: product.name }])}
        onKeyDown={(e) => { if (productImages[product.id] && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openLightbox([{ type: 'image', url: mediaUrl(productImages[product.id]), alt: product.name }]) } }}
      >
        {productImages[product.id] ? (
          <>
            <SizedImage
              variant="card"
              className="product-img product-img-cover"
              src={mediaUrl(productImages[product.id])}
              alt={product.name}
              loading="lazy"
              style={{ objectPosition: cardObjectPosition(productPositions[product.id]) }}
            />
            <ExpandHint />
          </>
        ) : (
          <div className="product-image-placeholder product-image-placeholder-card">Product Image</div>
        )}
        {product.onSale && <span className="sale-badge">SAVE R {product.saveAmount.toFixed(2)}</span>}
      </div>
      <div className="product-card-compact-body">
        <span className="product-badge" style={{ background: '#6A1B9A' }}>Pre-order</span>
        <h3 className="product-name-compact">{product.name}</h3>
        {product.detail && <div className="product-subtitle-compact">{product.detail}</div>}
        {product.hasCustomOptions && optionPricesVary(product.customOptions) ? (
          <p className="product-price-compact">From R {product.price.toFixed(2)}</p>
        ) : product.onSale ? (
          <p className="product-price-compact">
            <span style={{ color: '#C4365B' }}>R {product.price.toFixed(2)}</span>{' '}
            <span style={{ color: '#9A8A8E', fontWeight: 400, textDecoration: 'line-through', fontSize: '0.85em' }}>
              R {product.originalPrice.toFixed(2)}
            </span>
          </p>
        ) : (
          <p className="product-price-compact">R {product.price.toFixed(2)}</p>
        )}
        <div style={{ fontSize: '11px', color: '#7A6670', marginBottom: '10px', flex: 1 }}>
          Ready in {preorderLeadTime.minDays} to {preorderLeadTime.maxDays} days
          {product.preorderExpectedDate && (
            <> · Expected: {new Date(product.preorderExpectedDate).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' })}</>
          )}
        </div>
        <button
          className="btn-add-cart add-to-cart-btn"
          onClick={() => setPreorderFormOpenFor(product.id)}
          disabled={!paymentOptions.ozow}
          style={!paymentOptions.ozow ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
        >
          Pre-order
        </button>
      </div>
    </div>
  )

  const renderProductCard = (product) => {
    if (showsPreorderCard(product)) return renderPreorderCard(product)
    const hasOptions = product.options && product.options.length > 0
    const hasCustomOptions = !hasOptions && product.hasCustomOptions && product.customOptions && product.customOptions.length > 0
    const selectedCustomOption = hasCustomOptions
      ? product.customOptions.find(o => o.id === selectedCustomOptionId[product.id])
      : null
    const sel = selectedOptions[product.id] || {}
    const lengths = hasOptions ? [...new Set(product.options.map(o => o.lengthMm))].sort((a, b) => a - b) : []
    const curls = hasOptions ? [...new Set(product.options.map(o => o.curl))] : []
    const showCurlPicker = curls.length > 1

    const lengthDisabled = (len) =>
      !product.options.some(o => o.lengthMm === len && o.isActive && o.stockQuantity > 0)
    const curlDisabled = (curl) => {
      if (sel.lengthMm) {
        const match = product.options.find(o => o.lengthMm === sel.lengthMm && o.curl === curl)
        return !match || !match.isActive || match.stockQuantity <= 0
      }
      return !product.options.some(o => o.curl === curl && o.isActive && o.stockQuantity > 0)
    }
    // Mobile dropdown only: the length list narrows to the chosen curl, the
    // same way the curl pills already narrow to the chosen length above.
    const lengthDisabledForCurl = (len) => {
      if (showCurlPicker && sel.curl) {
        const match = product.options.find(o => o.lengthMm === len && o.curl === sel.curl)
        return !match || !match.isActive || match.stockQuantity <= 0
      }
      return lengthDisabled(len)
    }

    const selectedVariant = hasOptions
      ? product.options.find(o => o.lengthMm === sel.lengthMm && (!showCurlPicker || o.curl === sel.curl))
      : null
    const choiceComplete = hasOptions ? !!selectedVariant : hasCustomOptions ? !!selectedCustomOption : true
    const effectiveStock = hasOptions
      ? (selectedVariant ? selectedVariant.stockQuantity : null)
      : hasCustomOptions ? (selectedCustomOption ? selectedCustomOption.stockQuantity : null)
      : product.stockQuantity
    const effectiveLowThreshold = hasOptions ? (selectedVariant ? selectedVariant.lowStockThreshold : null) : product.lowStockThreshold

    // Price always comes straight from the backend (product.price/
    // originalPrice/onSale/saveAmount, or the same fields on the chosen
    // option) - this never recomputes a sale price itself. With options but
    // none chosen yet, there's no single price to show - "From R <lowest>"
    // instead, with a plain "SALE" badge rather than a specific save amount.
    const activeOption = hasOptions ? selectedVariant : hasCustomOptions ? selectedCustomOption : null
    const showingFromPrice = (hasOptions || hasCustomOptions) && !activeOption
    const anyOptionOnSale = hasOptions
      ? product.options.some(o => o.onSale)
      : hasCustomOptions
      ? product.customOptions.some(o => o.onSale)
      : false
    // "From " shows whenever the options' own prices genuinely differ -
    // which already covers the old "some option is on sale" case (a sale
    // price differing from the rest counts), plus now a wig-style product
    // whose lengths just cost different amounts even with nothing on sale.
    const pricesVary = optionPricesVary(hasOptions ? product.options : hasCustomOptions ? product.customOptions : [])
    const pricing = activeOption || product

    // Clicking an already-selected length or curl unselects it.
    const pickLength = (len) => setSelectedOptions(prev => ({
      ...prev,
      [product.id]: { ...prev[product.id], lengthMm: prev[product.id]?.lengthMm === len ? undefined : len },
    }))
    const pickCurl = (curl) => setSelectedOptions(prev => ({
      ...prev,
      [product.id]: { ...prev[product.id], curl: prev[product.id]?.curl === curl ? undefined : curl },
    }))

    const handleLengthSelect = (e) => {
      const value = e.target.value
      setSelectedOptions(prev => ({
        ...prev,
        [product.id]: { ...prev[product.id], lengthMm: value ? Number(value) : undefined },
      }))
    }
    const handleCurlSelect = (e) => {
      const value = e.target.value
      setSelectedOptions(prev => ({
        ...prev,
        [product.id]: { ...prev[product.id], curl: value || undefined },
      }))
    }

    const pillStyle = (active, disabled) => ({
      padding: '6px 10px',
      borderRadius: '16px',
      fontSize: '12px',
      fontWeight: 600,
      border: `1px solid ${active ? '#C47A8A' : '#F5DDE2'}`,
      background: active ? '#C47A8A' : '#FFFFFF',
      color: disabled ? '#C8B8BC' : active ? '#FFFFFF' : '#2C2C2C',
      cursor: disabled ? 'not-allowed' : 'pointer',
      opacity: disabled ? 0.5 : 1,
      textDecoration: disabled ? 'line-through' : 'none',
    })

    const handleAdd = () => {
      if (!choiceComplete) return
      const item = hasOptions
        ? {
            id: product.id,
            variantId: selectedVariant.id,
            lengthMm: selectedVariant.lengthMm,
            curl: selectedVariant.curl,
            name: `${product.name}, ${selectedVariant.lengthMm}mm, ${selectedVariant.curl} curl`,
            price: selectedVariant.price,
            originalPrice: selectedVariant.originalPrice,
            onSale: selectedVariant.onSale,
            stockQuantity: selectedVariant.stockQuantity,
            cartKey: `${product.id}-${selectedVariant.id}`,
          }
        : hasCustomOptions
        ? {
            id: product.id,
            variantId: null,
            productOptionId: selectedCustomOption.id,
            name: `${product.name}, ${product.optionLabel}: ${selectedCustomOption.name}`,
            price: selectedCustomOption.price,
            originalPrice: selectedCustomOption.originalPrice,
            onSale: selectedCustomOption.onSale,
            stockQuantity: selectedCustomOption.stockQuantity,
            cartKey: `${product.id}-${selectedCustomOption.id}`,
          }
        : {
            id: product.id,
            variantId: null,
            lengthMm: null,
            curl: null,
            name: product.name,
            price: product.price,
            originalPrice: product.originalPrice,
            onSale: product.onSale,
            stockQuantity: product.stockQuantity,
            cartKey: String(product.id),
          }
      addToCart(item)
    }

    // Compact card: no options shown here at all, just enough to decide
    // what to tap - see productCard.js for the sold-out/button logic.
    const quickAddOpen = quickAddProductId === product.id
    const cardButton = getCardButtonState({
      hasOptions, hasCustomOptions,
      options: product.options, customOptions: product.customOptions,
      stockQuantity: product.stockQuantity,
      quickAddOpen, choiceComplete,
    })
    const justAdded = justAddedProductId === product.id
    const openSheet = () => { setQuickAddProductId(null); setDetailsSheetProductId(product.id) }
    const openQuickAdd = () => { setDetailsSheetProductId(null); setQuickAddProductId(product.id) }
    const closeQuickAdd = () => setQuickAddProductId(null)
    const addFromQuickAdd = () => {
      handleAdd()
      setQuickAddProductId(null)
      setJustAddedProductId(product.id)
      setTimeout(() => setJustAddedProductId((current) => (current === product.id ? null : current)), 1200)
    }
    const handleCardButtonClick = (e) => {
      e.stopPropagation()
      if (cardButton.action === 'openQuickAdd') openQuickAdd()
      else if (cardButton.action === 'add') {
        if (quickAddOpen) { if (!cardButton.disabled) addFromQuickAdd() }
        else handleAdd()
      }
    }

    // Quick Add panel content, in the same generic { id, heading, chips }
    // shape regardless of whether this product uses length/curl options
    // or named custom options - built from the exact same
    // lengths/curls/lengthDisabledForCurl/curlDisabled/selectedCustomOption
    // data the details sheet's own pickers use just below, never a second
    // copy of the availability rules.
    const quickAddGroups = hasOptions
      ? [
          {
            id: 'length',
            heading: 'Length (mm)',
            chips: lengths.map((len) => ({
              key: String(len), label: String(len),
              selected: sel.lengthMm === len, disabled: lengthDisabledForCurl(len),
            })),
          },
          ...(showCurlPicker ? [{
            id: 'curl',
            heading: 'Curl',
            chips: curls.map((curl) => ({
              key: curl, label: curl,
              selected: sel.curl === curl, disabled: curlDisabled(curl),
            })),
          }] : []),
        ]
      : hasCustomOptions
      ? [{
          id: 'custom',
          heading: product.optionLabel,
          chips: product.customOptions.map((o) => ({
            key: String(o.id), label: o.name,
            selected: selectedCustomOptionId[product.id] === o.id,
            disabled: !o.isActive || o.stockQuantity <= 0,
          })),
        }]
      : []

    const handleQuickAddChipSelect = (groupId, key) => {
      if (groupId === 'length') pickLength(Number(key))
      else if (groupId === 'curl') pickCurl(key)
      else if (groupId === 'custom') {
        const id = Number(key)
        setSelectedCustomOptionId((prev) => ({ ...prev, [product.id]: prev[product.id] === id ? null : id }))
      }
    }

    // Shared by the compact card and the details sheet below, so the
    // photo/lightbox markup and its click handling exist in exactly one
    // place. stopPropagate is true on the card (which has its own
    // card-wide "open the sheet" click handler to not trigger too) and
    // false inside the sheet (nothing above it to avoid triggering).
    // overlay (card only) is the Quick Add panel, covering just this box.
    // variant 'card': fills its 3:4 box with object-fit: cover, using the
    // product's saved image_positions focus point - matches the shop
    // grid's thumbnail. variant 'sheet' (default): the full, uncropped
    // photo via object-fit: contain with a blurred copy of itself behind
    // it, so letterboxing reads as deliberate rather than empty space.
    const renderImageBox = (stopPropagate, overlay, variant = 'sheet') => {
      const isCard = variant === 'card'
      const objectPosition = cardObjectPosition(productPositions[product.id])
      const images = productImagesList[product.id] && productImagesList[product.id].length > 0
        ? productImagesList[product.id]
        : (productImages[product.id] ? [{ id: 'main', url: productImages[product.id] }] : [])
      const hasMultipleImages = isCard && images.length > 1
      const saleBadge = showingFromPrice
        ? anyOptionOnSale && <span className="sale-badge">SALE</span>
        : pricing.onSale && <span className="sale-badge">SAVE R {pricing.saveAmount.toFixed(2)}</span>

      // A product with more than one photo gets a swipeable carousel
      // instead - its own click handling per slide/arrow/dot, so the box
      // itself carries no single onClick/onKeyDown opener like the
      // single-image case below does.
      if (hasMultipleImages) {
        return (
          <div className={`product-image-box product-image-box-card hbh-image-box`}>
            <ProductCarousel
              images={images.map(img => ({ id: img.id, url: mediaUrl(img.url) }))}
              alt={product.name}
              objectPosition={objectPosition}
              onImageClick={(i, e) => {
                if (stopPropagate) e.stopPropagation()
                openLightbox(images.map(img => ({ type: 'image', url: mediaUrl(img.url), alt: product.name })), i)
              }}
            />
            <ExpandHint />
            {saleBadge}
            {overlay}
          </div>
        )
      }

      return (
        <div
          className={`product-image-box${isCard ? ' product-image-box-card' : ''} hbh-image-box`}
          role={productImages[product.id] ? 'button' : undefined}
          tabIndex={productImages[product.id] ? 0 : undefined}
          aria-label={productImages[product.id] ? `View full image of ${product.name}` : undefined}
          onClick={(e) => {
            if (stopPropagate) e.stopPropagation()
            if (productImages[product.id]) openLightbox([{ type: 'image', url: mediaUrl(productImages[product.id]), alt: product.name }])
          }}
          onKeyDown={(e) => {
            if (productImages[product.id] && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault()
              if (stopPropagate) e.stopPropagation()
              openLightbox([{ type: 'image', url: mediaUrl(productImages[product.id]), alt: product.name }])
            }
          }}
        >
          {productImages[product.id] ? (
            <>
              {!isCard && (
                <div className="product-image-blur-bg" style={{ backgroundImage: `url(${cardUrl(mediaUrl(productImages[product.id]))})` }} aria-hidden="true" />
              )}
              <SizedImage
                variant={isCard ? 'card' : 'large'}
                className={isCard ? 'product-img product-img-cover' : 'product-img'}
                src={mediaUrl(productImages[product.id])}
                alt={product.name}
                loading="lazy"
                style={isCard ? { objectPosition } : undefined}
              />
              <ExpandHint />
            </>
          ) : (
            <div className={`product-image-placeholder${isCard ? ' product-image-placeholder-card' : ''}`}>Product Image</div>
          )}
          {saleBadge}
          {overlay}
        </div>
      )
    }

    const priceDisplay = (className) => (
      showingFromPrice ? (
        <p className={className}>{pricesVary ? 'From ' : ''}R {pricing.price.toFixed(2)}</p>
      ) : pricing.onSale ? (
        <p className={className}>
          <span style={{ color: '#C4365B' }}>R {pricing.price.toFixed(2)}</span>{' '}
          <span style={{ color: '#9A8A8E', fontWeight: 400, textDecoration: 'line-through', fontSize: '0.85em' }}>
            R {pricing.originalPrice.toFixed(2)}
          </span>
        </p>
      ) : (
        <p className={className}>R {pricing.price.toFixed(2)}</p>
      )
    )

    return (
      <>
      <div className="product-card" key={product.id} onClick={openSheet}>
        {renderImageBox(true, quickAddOpen && (
          <QuickAddPanel groups={quickAddGroups} onSelectChip={handleQuickAddChipSelect} onClose={(e) => { e.stopPropagation(); closeQuickAdd() }} />
        ), 'card')}
        <div className="product-card-compact-body">
          {product.badge && <span className="product-badge">{product.badge}</span>}
          <h3 className="product-name-compact">{product.name}</h3>
          {product.detail && <div className="product-subtitle-compact">{product.detail}</div>}
          {priceDisplay('product-price-compact')}
          <button
            className="btn-add-cart add-to-cart-btn"
            onClick={handleCardButtonClick}
            disabled={cardButton.disabled}
            style={cardButton.disabled ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
          >
            {justAdded ? 'Added' : cardButton.label}
          </button>
        </div>
      </div>

      {detailsSheetProductId === product.id && (
        <ProductSheet title={product.name} onClose={() => setDetailsSheetProductId(null)}>
          {renderImageBox(false)}
          <div className="product-card-body" style={{ padding: '18px 0 0 0', flex: 1, display: 'flex', flexDirection: 'column' }}>
          {product.badge && <span className="product-badge" style={{ marginBottom: '8px' }}>{product.badge}</span>}
          <h3 className="product-name">{product.name}</h3>
          <p className="product-description">{product.description}</p>
          <div className="product-detail-line" style={{ fontSize: '11px', color: '#C4A0A8', letterSpacing: '0.3px', marginBottom: '10px', fontStyle: 'italic', textTransform: 'uppercase' }}>
            {product.detail}
          </div>
          {priceDisplay('product-price')}

          {hasOptions && (
            <div className="product-options" style={{ marginBottom: '10px' }}>
              {isMobile ? (
                <>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#7A6670', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '6px' }}>
                    Length
                  </label>
                  <select
                    className="option-select"
                    value={sel.lengthMm ?? ''}
                    onChange={handleLengthSelect}
                    style={{ marginBottom: showCurlPicker ? '10px' : '0' }}
                  >
                    <option value="">Choose a length</option>
                    {lengths.map(len => {
                      const disabled = lengthDisabledForCurl(len)
                      return (
                        <option key={len} value={len} disabled={disabled}>
                          {len}mm{disabled ? ' (sold out)' : ''}
                        </option>
                      )
                    })}
                  </select>

                  {showCurlPicker && (
                    <>
                      <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#7A6670', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '6px' }}>
                        Curl
                      </label>
                      <select className="option-select" value={sel.curl ?? ''} onChange={handleCurlSelect}>
                        <option value="">Choose a curl</option>
                        {curls.map(curl => {
                          const disabled = curlDisabled(curl)
                          return (
                            <option key={curl} value={curl} disabled={disabled}>
                              {curl} curl{disabled ? ' (sold out)' : ''}
                            </option>
                          )
                        })}
                      </select>
                    </>
                  )}
                </>
              ) : (
                <>
                  <div style={{ fontSize: '11px', fontWeight: 700, color: '#7A6670', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '6px' }}>
                    Length
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: showCurlPicker ? '12px' : '0' }}>
                    {lengths.map(len => (
                      <button
                        key={len}
                        type="button"
                        onClick={() => !lengthDisabled(len) && pickLength(len)}
                        disabled={lengthDisabled(len)}
                        style={pillStyle(sel.lengthMm === len, lengthDisabled(len))}
                      >
                        {len}mm
                      </button>
                    ))}
                  </div>

                  {showCurlPicker && (
                    <>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#7A6670', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '6px' }}>
                        Curl
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {curls.map(curl => (
                          <button
                            key={curl}
                            type="button"
                            onClick={() => !curlDisabled(curl) && pickCurl(curl)}
                            disabled={curlDisabled(curl)}
                            style={pillStyle(sel.curl === curl, curlDisabled(curl))}
                          >
                            {curl} curl
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          )}

          {hasCustomOptions && (
            <div style={{ marginBottom: '10px' }}>
              <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#7A6670', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '6px' }}>
                {product.optionLabel}
              </label>
              <OptionPicker
                label={product.optionLabel}
                options={product.customOptions}
                value={selectedCustomOptionId[product.id] ?? null}
                onChange={(id) => setSelectedCustomOptionId(prev => ({ ...prev, [product.id]: id }))}
                isMobile={isMobile}
                showPrices={product.optionsHaveOwnPrices}
              />
            </div>
          )}

          <div className="product-availability" style={{ fontSize: '12px', marginBottom: '10px', fontWeight: 600 }}>
            {!choiceComplete ? (
              <span style={{ color: '#9A7A82', fontStyle: 'italic', fontWeight: 400 }}>
                {hasCustomOptions
                  ? `Choose a ${product.optionLabel.toLowerCase()} to see availability`
                  : `Choose a length${showCurlPicker ? ' and curl' : ''} to see availability`}
              </span>
            ) : effectiveStock <= 0 ? (
              <span style={{ color: '#9A7A82', fontStyle: 'italic', fontWeight: 400 }}>Sold out for now</span>
            ) : effectiveStock <= effectiveLowThreshold ? (
              <span style={{ color: '#C47A8A' }}>Only {effectiveStock} left</span>
            ) : (
              <span style={{ color: '#9A7A82', fontWeight: 400 }}>In stock</span>
            )}
          </div>
          <button
            className="btn-add-cart add-to-cart-btn"
            onClick={() => { handleAdd(); setDetailsSheetProductId(null) }}
            disabled={!choiceComplete || effectiveStock <= 0}
            style={(!choiceComplete || effectiveStock <= 0) ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
          >
            {!choiceComplete ? 'Select Options' : effectiveStock <= 0 ? 'Sold Out' : 'Add to Cart'}
          </button>
          </div>
        </ProductSheet>
      )}
      </>
    )
  }

  // Checked before anything else renders, so maintenance mode replaces the
  // whole site with no flash of the shop first - not even the nav or hero.
  if (!maintenanceChecked) return null
  if (maintenanceInfo.enabled) return <MaintenanceScreen message={maintenanceInfo.message} siteContent={siteContent} />

  return (
    <div className="page">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,600;0,700;1,400&family=Lato:wght@300;400;700&display=swap');

        * {
          box-sizing: border-box;
          margin: 0;
          padding: 0;
        }

        html {
          scroll-behavior: smooth;
        }

        body {
          font-family: 'Lato', sans-serif;
          background: #FFFAF8;
          color: #2C2C2C;
        }

        .page {
          font-family: 'Lato', sans-serif;
          color: #2C2C2C;
          background-color: #FFFAF8;
          min-height: 100vh;
        }

        /* Nav */
        .nav {
          display: flex;
          align-items: center;
          justify-content: space-between;
          background-color: #FDF0F3;
          color: #2C2C2C;
          height: 100px;
          padding-left: 2rem;
          padding-right: 2rem;
          position: sticky;
          top: 0;
          z-index: 100;
          box-shadow: 0 1px 8px rgba(196, 122, 138, 0.12);
        }

        .nav-links {
          list-style: none;
          display: flex;
          gap: 2rem;
          align-items: center;
        }

        .nav-links a {
          color: #2C2C2C;
          text-decoration: none;
          font-size: 0.95rem;
          transition: color 0.2s ease;
        }

        .nav-links a:hover {
          color: #C47A8A;
        }

        .nav-links .book-now-link {
          background-color: #C47A8A;
          color: #FFFFFF;
          padding: 8px 20px;
          border-radius: 24px;
          transition: background-color 0.2s ease;
        }

        .nav-links .book-now-link:hover {
          background-color: #A8606F;
          color: #FFFFFF;
        }

        /* Hero */
        .hero {
          width: 100%;
          background: radial-gradient(ellipse at 60% 40%, #FADADD 0%, #FFFAF8 70%);
          padding-top: 6rem;
          padding-bottom: 48px;
          padding-left: 2rem;
          padding-right: 2rem;
          text-align: center;
        }

        .hero-headline {
          font-family: 'Cormorant Garamond', serif;
          font-size: 52px;
          font-weight: 700;
          line-height: 1.2;
          margin-bottom: 1rem;
          color: #2C2C2C;
        }

        .hero-subtext {
          font-family: 'Lato', sans-serif;
          font-size: 16px;
          font-weight: 300;
          letter-spacing: 0.3px;
          color: #7A6670;
          max-width: 600px;
          margin: 0 auto 0.5rem auto;
          line-height: 1.6;
        }

        .hero-tagline {
          font-family: 'Cormorant Garamond', serif;
          font-style: italic;
          font-size: 22px;
          color: #C47A8A;
          max-width: 600px;
          margin: 0 auto 2.5rem auto;
        }

        .hero-buttons {
          display: flex;
          gap: 1rem;
          justify-content: center;
          flex-wrap: wrap;
        }

        .btn {
          display: inline-block;
          padding: 14px 32px;
          border-radius: 28px;
          font-size: 15px;
          font-weight: 700;
          letter-spacing: 0.5px;
          text-decoration: none;
          cursor: pointer;
          border: none;
          transition: background-color 0.2s ease, transform 0.1s ease;
        }

        .btn-primary {
          background-color: #C47A8A;
          color: #FFFFFF;
        }

        .btn-primary:hover {
          background-color: #A8606F;
        }

        .btn-secondary {
          background-color: transparent;
          color: #C47A8A;
          border: 2px solid #C47A8A;
        }

        .btn-secondary:hover {
          background-color: #C47A8A;
          color: #FFFFFF;
        }

        /* Generic section */
        .section {
          padding: 5rem 2rem;
          text-align: center;
        }

        .section-alt {
          background-color: #FDF0F3;
        }

        #shop {
          background-color: #FFFAF8;
        }

        #classes {
          background-color: #FDF0F3;
        }

        #gallery {
          background-color: #FFFAF8;
        }

        #contact {
          background-color: #FDF0F3;
        }

        .section-heading {
          font-family: 'Cormorant Garamond', serif;
          font-size: 38px;
          font-weight: 700;
          margin-bottom: 0;
          color: #2C2C2C;
        }

        .section-heading::after {
          content: '';
          display: block;
          width: 48px;
          height: 2px;
          background: #C47A8A;
          margin: 8px auto 24px auto;
        }

        .section-text {
          font-size: 1.05rem;
          color: #7A6670;
        }

        /* Backend wake-up / unreachable states */
        .backend-status-message {
          max-width: 480px;
          margin: 0 auto;
          padding: 48px 20px;
          text-align: center;
          font-size: 1.05rem;
          color: #7A6670;
        }

        .backend-status-message.is-loading {
          animation: backendStatusPulse 1.6s ease-in-out infinite;
        }

        .backend-status-message.is-error {
          color: #A0566A;
          font-weight: 600;
        }

        .backend-status-message a {
          color: #C47A8A;
          text-decoration: underline;
        }

        @keyframes backendStatusPulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.45; }
        }

        /* Shop by category */
        .category-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 20px;
          max-width: 1200px;
          margin: 0 auto;
        }

        @media (max-width: 1100px) {
          .category-grid { grid-template-columns: repeat(3, 1fr) !important; }
        }

        @media (max-width: 768px) {
          .category-grid { grid-template-columns: repeat(2, 1fr) !important; gap: 14px !important; }
        }

        .category-card {
          background: #FFFFFF;
          border: 2px solid #F5DDE2;
          border-radius: 16px;
          overflow: hidden;
          cursor: pointer;
          padding: 0;
          font-family: inherit;
          text-align: center;
          box-shadow: 0 2px 16px rgba(196, 122, 138, 0.10);
          transition: border-color 0.2s ease, transform 0.2s ease, box-shadow 0.2s ease;
        }

        .category-card:hover {
          transform: translateY(-2px);
        }

        .category-card-open {
          border-color: #C47A8A;
          box-shadow: 0 4px 20px rgba(196, 122, 138, 0.3);
        }

        .category-card-image {
          height: 150px;
          background-color: #FADADD;
          background-size: cover;
          background-position: center;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .category-card-logo {
          height: 46px;
          width: auto;
          opacity: 0.85;
        }

        .category-card-name {
          padding: 12px 8px;
          font-weight: 700;
          font-size: 15px;
          color: #C47A8A;
          letter-spacing: 0.3px;
        }

        @media (max-width: 768px) {
          .category-card-image { height: 100px !important; }
          .category-card-logo { height: 34px !important; }
          .category-card-name { font-size: 13px !important; padding: 10px 6px !important; }
        }

        .category-expanded-panel {
          background: #FDF6F4;
          border-radius: 16px;
          padding: 24px;
          max-width: 1200px;
          margin: 24px auto 0 auto;
          text-align: left;
        }

        /* Same grid, same breakpoints, wherever products are listed - the
           shop (by category or the flat fallback) and pre-order products
           alike: 2 per row on phones (including a 320px-wide one), 3 from
           tablet width up, 4 from desktop width up. */
        .category-expanded-products, .product-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 24px;
          /* Default (stretch) on purpose - cards in the same row line up
             to the same height (price/button pinned to the bottom via
             .product-price-compact's own flex: 1) whether or not a card
             has a badge above its name. */
          text-align: left;
        }

        @media (max-width: 1099px) {
          .category-expanded-products, .product-grid {
            grid-template-columns: repeat(3, 1fr);
            gap: 18px;
          }
        }

        @media (max-width: 767px) {
          .category-expanded-products, .product-grid {
            grid-template-columns: repeat(2, 1fr);
            gap: 10px;
          }
        }

        .category-expanded-header {
          display: flex;
          justify-content: space-between;
          align-items: baseline;
          margin-bottom: 20px;
          gap: 12px;
        }

        .category-expanded-header h3 {
          font-family: 'Cormorant Garamond', serif;
          font-size: 26px;
          font-weight: 700;
          color: #2C2C2C;
        }

        .show-less-link {
          background: none;
          border: none;
          color: #C47A8A;
          font-weight: 700;
          font-size: 14px;
          cursor: pointer;
          text-decoration: underline;
          white-space: nowrap;
          font-family: inherit;
        }

        @media (max-width: 768px) {
          .category-expanded-panel { padding: 16px !important; }
        }

        /* Products */
        .products-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 24px;
          max-width: 1200px;
          margin: 2rem auto 0 auto;
          text-align: left;
        }

        .product-card {
          background: #FFFFFF;
          border-radius: 16px;
          overflow: hidden;
          box-shadow: 0 2px 16px rgba(196, 122, 138, 0.10);
          border: 1px solid #F5DDE2;
          display: flex;
          flex-direction: column;
        }

        .hbh-image-box {
          position: relative;
          cursor: pointer;
        }

        /* The details sheet/lightbox trigger box: the whole photo, never
           cropped, with a softly blurred copy of itself filling the
           background (so letterboxing reads as intentional, not empty)
           behind the real photo at object-fit: contain. */
        .product-image-box {
          aspect-ratio: 4 / 5;
          overflow: hidden;
          background-color: #FADADD;
        }

        /* The shop-card thumbnail: fills its box completely (no blurred
           sides) at a fixed 3:4 portrait shape, matching a typical phone
           camera photo. Which part of the photo shows is the saved
           image_positions focus point (see .product-img-cover below). */
        .product-image-box-card {
          aspect-ratio: 3 / 4;
        }

        .product-image-blur-bg {
          position: absolute;
          inset: 0;
          background-size: cover;
          background-position: center;
          filter: blur(18px) brightness(0.92);
          transform: scale(1.15);
        }

        .product-img {
          position: relative;
          width: 100%;
          height: 100%;
          object-fit: contain;
          display: block;
          transition: transform 0.3s ease;
        }

        .product-img-cover {
          object-fit: cover;
        }

        /* The card carousel - native horizontal scroll-snap does the
           actual swiping, so a vertical finger drag still scrolls the
           page as normal instead of being captured by the card. */
        .hbh-carousel-track {
          display: flex;
          width: 100%;
          height: 100%;
          overflow-x: auto;
          overflow-y: hidden;
          scroll-snap-type: x mandatory;
          -webkit-overflow-scrolling: touch;
          scrollbar-width: none;
          /* Claims horizontal drags for the carousel itself (native
             scroll-snap); a mostly-vertical drag is left for the browser
             to scroll the page with, exactly as if this box weren't here. */
          touch-action: pan-x;
        }
        .hbh-carousel-track::-webkit-scrollbar { display: none; }
        .hbh-carousel-slide {
          flex: 0 0 100%;
          width: 100%;
          height: 100%;
          scroll-snap-align: start;
          cursor: pointer;
        }
        .hbh-carousel-arrow {
          position: absolute;
          top: 50%;
          transform: translateY(-50%);
          width: 30px;
          height: 30px;
          border-radius: 50%;
          border: none;
          background: rgba(44, 26, 32, 0.45);
          color: #FFFFFF;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          opacity: 0;
          transition: opacity 0.2s ease;
          z-index: 2;
        }
        .hbh-carousel-arrow-left { left: 6px; }
        .hbh-carousel-arrow-right { right: 6px; }
        @media (hover: hover) {
          .product-card:hover .hbh-carousel-arrow { opacity: 1; }
        }
        .hbh-carousel-dots {
          position: absolute;
          bottom: 8px;
          left: 0;
          right: 0;
          display: flex;
          justify-content: center;
          gap: 5px;
          z-index: 2;
        }
        .hbh-carousel-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          border: none;
          padding: 0;
          background: rgba(255, 255, 255, 0.65);
          cursor: pointer;
        }
        .hbh-carousel-dot-active {
          background: #FFFFFF;
          width: 7px;
          height: 7px;
        }

        .product-card:hover .product-img {
          transform: scale(1.03);
        }

        .product-image-placeholder {
          aspect-ratio: 4 / 5;
          background-color: #FADADD;
          display: flex;
          align-items: center;
          justify-content: center;
          color: #C47A8A;
          font-size: 13px;
          font-style: italic;
        }

        .product-image-placeholder-card {
          aspect-ratio: 3 / 4;
        }

        .product-badge {
          display: inline-block;
          background-color: #C47A8A;
          color: #FFFFFF;
          font-size: 11px;
          padding: 3px 10px;
          border-radius: 20px;
          margin-bottom: 8px;
          width: fit-content;
        }

        .product-name {
          font-family: 'Cormorant Garamond', serif;
          font-weight: 700;
          font-size: 18px;
          color: #2C2C2C;
          margin-bottom: 6px;
          line-height: 1.2;
        }

        .product-description {
          font-size: 13px;
          color: #7A6670;
          line-height: 1.6;
          margin-bottom: 8px;
          flex: 1;
        }

        .product-price {
          font-size: 20px;
          font-weight: 700;
          color: #C47A8A;
          margin-bottom: 14px;
        }

        .sale-badge {
          position: absolute;
          top: 10px;
          left: 10px;
          background-color: #C4365B;
          color: #FFFFFF;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.3px;
          padding: 4px 10px;
          border-radius: 20px;
          z-index: 1;
        }

        /* Compact card body - badge, name, one-line subtitle, price and a
           single button only; everything else (full description, option
           pickers, availability detail) lives in the product details
           sheet instead, reusing this exact same markup there. */
        .product-card-compact-body {
          padding: 14px 16px 16px 16px;
          flex: 1;
          display: flex;
          flex-direction: column;
          cursor: pointer;
        }

        .product-name-compact {
          font-family: 'Cormorant Garamond', serif;
          font-weight: 700;
          font-size: 17px;
          color: #2C2C2C;
          line-height: 1.25;
          margin-bottom: 4px;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }

        .product-subtitle-compact {
          font-size: 11px;
          color: #C4A0A8;
          letter-spacing: 0.3px;
          font-style: italic;
          text-transform: uppercase;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          margin-bottom: 8px;
        }

        .product-price-compact {
          font-size: 17px;
          font-weight: 700;
          color: #C47A8A;
          margin-bottom: 12px;
          flex: 1;
        }

        @media (max-width: 767px) {
          .product-card-compact-body { padding: 10px 12px 12px 12px; }
          .product-name-compact { font-size: 14px; margin-bottom: 3px; }
          .product-subtitle-compact { font-size: 10px; margin-bottom: 6px; }
          .product-price-compact { font-size: 14px; margin-bottom: 8px; }
          .product-badge { font-size: 10px; padding: 2px 8px; margin-bottom: 6px; }
          .btn-add-cart { padding: 9px; font-size: 11px; }
        }

        .option-select {
          display: block;
          width: 100%;
          min-height: 44px;
          padding: 8px 12px;
          border-radius: 8px;
          border: 1px solid #F5DDE2;
          background: #FFFFFF;
          color: #2C2C2C;
          font-family: 'Lato', sans-serif;
          font-size: 14px;
          cursor: pointer;
        }

        .option-select:focus {
          outline: none;
          border-color: #C47A8A;
          box-shadow: 0 0 0 2px rgba(196, 122, 138, 0.25);
        }

        .btn-add-cart {
          width: 100%;
          background-color: #C47A8A;
          color: #FFFFFF;
          border: none;
          padding: 12px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
          letter-spacing: 0.5px;
          transition: background 0.2s;
        }

        .btn-add-cart:hover {
          background-color: #A8606F;
        }

        .add-to-cart-btn:hover {
          background: #A0566A !important;
        }

        /* Classes */
        .classes-grid {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          gap: 24px;
          max-width: 1000px;
          margin: 2rem auto 0 auto;
          text-align: left;
        }

        .class-card {
          background-color: #FFFFFF;
          box-shadow: 0 2px 16px rgba(196, 122, 138, 0.10);
          border-radius: 16px;
          border: 1px solid #F5DDE2;
          padding: 28px;
          display: flex;
          flex-direction: column;
          position: relative;
          overflow: hidden;
        }

        .class-card-top {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 12px;
        }

        .class-name {
          font-family: 'Cormorant Garamond', serif;
          font-weight: 700;
          font-size: 20px;
          color: #2C2C2C;
          margin-bottom: 4px;
        }

        .class-level-badge {
          background-color: #FADADD;
          color: #C47A8A;
          font-size: 11px;
          font-weight: 600;
          padding: 4px 12px;
          border-radius: 20px;
          white-space: nowrap;
        }

        .class-duration {
          font-size: 13px;
          color: #9A8A8E;
          margin-top: 4px;
          margin-bottom: 12px;
        }

        .class-description {
          font-size: 13px;
          color: #5A4A50;
          line-height: 1.7;
          margin-bottom: 16px;
        }

        .class-price {
          font-size: 24px;
          font-weight: 700;
          color: #C47A8A;
          margin-bottom: 4px;
        }

        .class-seats {
          font-size: 12px;
          color: #9A8A8E;
          margin-top: 4px;
          margin-bottom: 18px;
          font-style: italic;
        }

        .class-certification {
          font-size: 13px;
          color: #7A6670;
          font-style: italic;
          margin-bottom: 16px;
        }

        .btn-enquire {
          width: 100%;
          border: 2px solid #C47A8A;
          background-color: transparent;
          color: #C47A8A;
          padding: 12px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
          letter-spacing: 0.5px;
          margin-top: auto;
          transition: all 0.2s;
        }

        .btn-enquire:hover {
          background-color: #C47A8A;
          color: #FFFFFF;
        }

        .enquire-btn:hover {
          background: #C47A8A !important;
          color: white !important;
        }

        /* Gallery */
        .gallery-subheading {
          margin-bottom: 0;
        }

        .gallery-grid {
          column-count: 3;
          column-gap: 12px;
          max-width: 1100px;
          margin: 0 auto;
        }

        @media (max-width: 768px) {
          .products-grid {
            grid-template-columns: repeat(2, 1fr);
          }

          .classes-grid {
            grid-template-columns: repeat(2, 1fr);
            gap: 12px;
          }
        }

        /* Contact */
        #contact {
          padding: 72px 24px;
        }

        /* Footer */
        .footer {
          background-color: #2C1A20;
          color: #C4A0A8;
          text-align: center;
          padding: 32px 20px;
          font-size: 13px;
          display: flex;
          flex-direction: column;
          align-items: center;
        }

        .social-icon-link:hover {
          background: #C47A8A !important;
          border-color: #C47A8A !important;
        }

        .social-icon-link:hover svg {
          color: #FFFFFF;
          fill: #FFFFFF;
        }

        .footer-policies-link {
          background: none;
          border: none;
          color: rgba(255,255,255,0.5);
          font-size: 12px;
          text-decoration: underline;
          cursor: pointer;
          font-family: inherit;
          padding: 0;
          transition: color 0.2s ease;
        }

        .footer-policies-link:hover {
          color: #C47A8A;
        }

        .class-item::before {
          content: '-';
          position: absolute;
          left: 0;
          color: #C47A8A;
        }

        @media (max-width: 440px) {
          .cart-drawer {
            width: 100vw !important;
            right: -100vw !important;
          }

          .cart-drawer.open {
            right: 0 !important;
          }
        }

        @media (max-width: 640px) {
          .hero-headline {
            font-size: 2rem;
          }

          .hero-tagline {
            font-size: 18px;
          }
        }

        /* ── Mobile base ── */
        @media (max-width: 768px) {

          /* Nav */
          .mobile-nav { padding: 0 16px !important; }
          .mobile-logo {
            height: 60px !important;
            position: absolute !important;
            top: 50% !important;
            left: 50% !important;
            transform: translate(-50%, -50%) !important;
          }

          /* Hero */
          .hero-section { padding: 48px 20px 40px 20px !important; }
          .hero-heading { font-size: 34px !important; line-height: 1.2 !important; }
          .hero-tagline { font-size: 17px !important; }
          .hero-buttons { flex-direction: column !important; align-items: center !important; gap: 12px !important; }
          .hero-btn { width: 100% !important; max-width: 280px !important; }

          /* Products */
          .products-section { padding: 60px 16px !important; }
          .product-card-body { padding: 12px 14px 14px 14px !important; }
          .product-name { margin-bottom: 4px !important; }
          .product-description {
            display: -webkit-box !important;
            -webkit-line-clamp: 2 !important;
            -webkit-box-orient: vertical !important;
            overflow: hidden !important;
            margin-bottom: 6px !important;
          }
          .product-detail-line {
            white-space: nowrap !important;
            overflow: hidden !important;
            text-overflow: ellipsis !important;
            margin-bottom: 8px !important;
          }
          .product-price { margin-bottom: 8px !important; }
          .product-options { margin-bottom: 8px !important; }
          .product-availability { margin-bottom: 8px !important; }

          /* Classes */
          .classes-grid { grid-template-columns: repeat(2, 1fr) !important; gap: 12px !important; }
          .classes-grid > *:last-child:nth-child(odd) {
            grid-column: 1 / -1 !important;
            max-width: calc(50% - 6px) !important;
            margin: 0 auto !important;
          }
          .classes-section { padding: 60px 16px !important; }
          .scope-grid-customer { grid-template-columns: 1fr !important; }
          .scope-grid-customer > div > div:first-child { font-size: 9px !important; letter-spacing: 1px !important; margin-bottom: 6px !important; }
          .class-card { padding: 16px !important; }
          .class-name { font-size: 15px !important; margin-bottom: 2px !important; }
          .class-level-badge { font-size: 9px !important; padding: 3px 8px !important; }
          .class-duration { font-size: 11px !important; margin-bottom: 10px !important; }
          .class-description { font-size: 12px !important; line-height: 1.5 !important; margin-bottom: 12px !important; }
          .class-item { font-size: 11px !important; line-height: 1.5 !important; }
          .class-price { font-size: 18px !important; }
          .class-seats { font-size: 10px !important; margin-bottom: 12px !important; }
          .class-certification { font-size: 11px !important; margin-bottom: 12px !important; }
          .btn-enquire { font-size: 11px !important; padding: 10px !important; }

          /* Gallery */
          .gallery-section { padding: 60px 16px !important; }
          .gallery-grid { column-count: 2 !important; column-gap: 8px !important; }

          /* Contact */
          .contact-section { padding: 60px 16px !important; }
          .contact-card { padding: 24px 20px !important; max-width: 100% !important; }

          /* Cart drawer */
          .cart-drawer { width: 100vw !important; }

          /* Footer */
          .site-footer { padding: 24px 16px !important; }

        }

        .desktop-nav-links {
          display: flex;
          align-items: center;
          gap: 32px;
        }

        .hamburger-btn {
          display: none;
          background: none;
          border: none;
          cursor: pointer;
          padding: 4px;
          color: #2C2C2C;
          line-height: 1;
        }

        @media (max-width: 768px) {
          .desktop-nav-links { display: none !important; }
          .hamburger-btn { display: block !important; }
        }

        @media (max-width: 480px) {
          .hero-heading { font-size: 28px !important; }
          .hero-tagline { font-size: 16px !important; }

          .policies-nav { padding: 0 16px !important; height: auto !important; min-height: 60px !important; flex-wrap: wrap !important; gap: 8px !important; padding-top: 10px !important; padding-bottom: 10px !important; }
          .policies-content { padding: 40px 16px !important; }
          .policies-tabs { width: 100% !important; max-width: 100% !important; overflow-x: auto !important; -webkit-overflow-scrolling: touch; }
          .policies-tabs button { flex-shrink: 0 !important; white-space: nowrap !important; }
        }
      `}</style>

      {!showPolicies && (
      <>
      <nav className="nav mobile-nav" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
        <button
          className="hamburger-btn"
          onClick={() => setMobileMenuOpen(prev => !prev)}
          style={{
            display: 'none',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: '4px',
            color: '#2C2C2C',
          }}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            {mobileMenuOpen
              ? <><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></>
              : <><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></>
            }
          </svg>
        </button>
        <img
          src="/logo.png"
          alt="Lashes By Retha"
          className="mobile-logo"
          style={{ height: '90px', width: 'auto', objectFit: 'contain', display: 'block' }}
        />
        <div className="nav-links desktop-nav-links" style={{ display: 'flex', alignItems: 'center', gap: '32px' }}>
          <a href="#home">Home</a>
          <a href="#shop">Shop</a>
          <a href="#classes">Lash Training</a>
          <a
            className="book-now-link"
            href={bookingUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Book Now
          </a>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginLeft: 'auto' }}>
          <button
            onClick={() => setCartOpen(true)}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              position: 'relative',
              padding: '6px',
              marginLeft: '12px',
              color: '#2C2C2C',
            }}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <path d="M16 10a4 4 0 0 1-8 0" />
            </svg>
            {cartCount > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: 0,
                  right: 0,
                  background: '#C47A8A',
                  color: 'white',
                  borderRadius: '50%',
                  width: '16px',
                  height: '16px',
                  fontSize: '10px',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {cartCount}
              </span>
            )}
          </button>
        </div>
      </nav>

      {mobileMenuOpen && (
        <div style={{
          position: 'fixed',
          top: '100px',
          left: 0,
          right: 0,
          background: '#FDF0F3',
          borderBottom: '1px solid #F5DDE2',
          zIndex: 999,
          padding: '16px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
          boxShadow: '0 4px 16px rgba(196,122,138,0.15)',
        }}>
          {[
            { label: 'Home', href: '#home' },
            { label: 'Shop', href: '#shop' },
            { label: 'Lash Training', href: '#classes' },
          ].map(link => (
            <a
              key={link.label}
              href={link.href}
              onClick={() => setMobileMenuOpen(false)}
              style={{
                display: 'block',
                padding: '12px 8px',
                fontSize: '15px',
                fontWeight: '600',
                color: '#2C2C2C',
                textDecoration: 'none',
                borderBottom: '1px solid #F5DDE2',
              }}
            >
              {link.label}
            </a>
          ))}
          <a
            href="https://lashesbyretha.setmore.com"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setMobileMenuOpen(false)}
            style={{
              display: 'block',
              marginTop: '8px',
              padding: '12px',
              background: '#C47A8A',
              color: 'white',
              borderRadius: '10px',
              textAlign: 'center',
              fontWeight: '700',
              fontSize: '14px',
              textDecoration: 'none',
              letterSpacing: '0.5px',
            }}
          >
            Book Now
          </a>
        </div>
      )}

      <section id="home" className="hero hero-section">
        <h1 className="hero-headline hero-heading">{siteContent.hero.heading}</h1>
        <p className="hero-subtext">
          {siteContent.hero.subtext}
        </p>
        <p className="hero-tagline">{siteContent.hero.tagline}</p>
        <div className="hero-buttons">
          <a
            className="btn btn-primary hero-btn"
            href={bookingUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            {siteContent.hero.bookButtonLabel}
          </a>
          <button className="btn btn-secondary hero-btn" onClick={scrollToShop}>
            {siteContent.hero.shopButtonLabel}
          </button>
        </div>
      </section>

      <section id="shop" className="section products-section">
        <h2 className="section-heading">{siteContent.sectionHeadings.products}</h2>
        {backendStatus !== 'ready' ? renderBackendStatus() : (() => {
          // Categories already come back from the API in their saved
          // "Shop by category" order - only ones with at least one active
          // product (already the only kind the public /api/products
          // returns) get a card.
          const shopCategories = categories
            .map(cat => ({
              id: cat.id,
              name: cat.name,
              imageUrl: cat.imageUrl,
              products: products.filter(p => productCategories[p.id] === cat.id),
            }))
            .filter(group => group.products.length > 0)

          const uncategorisedProducts = products.filter(p => {
            const catId = productCategories[p.id]
            return !catId || !categories.some(c => c.id === catId)
          })
          if (uncategorisedProducts.length > 0) {
            shopCategories.push({ id: 'other', name: 'Other products', imageUrl: null, products: uncategorisedProducts })
          }

          // Categories failed to load, or none have an active product yet,
          // but there are still products - show them in one flat grid
          // rather than an empty section.
          if (shopCategories.length === 0) {
            return products.length === 0 ? null : (
              <div className="product-grid">
                {products.map(product => renderProductCard(product))}
              </div>
            )
          }

          const openCategory = expandedCategoryId != null
            ? shopCategories.find(c => c.id === expandedCategoryId)
            : null
          const toggleCategory = (id) => setExpandedCategoryId(prev => (prev === id ? null : id))

          return (
            <>
              <div className="category-grid">
                {shopCategories.map(cat => {
                  const isOpen = cat.id === expandedCategoryId
                  const coverImage = cat.imageUrl || productImages[cat.products[0]?.id] || null
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      className={`category-card${isOpen ? ' category-card-open' : ''}`}
                      onClick={() => toggleCategory(cat.id)}
                    >
                      <div
                        className="category-card-image"
                        style={coverImage ? { backgroundImage: `url(${cardUrl(mediaUrl(coverImage))})` } : undefined}
                      >
                        {!coverImage && <img src="/logo.png" alt="" className="category-card-logo" />}
                      </div>
                      <div className="category-card-name">{cat.name}</div>
                    </button>
                  )
                })}
              </div>
              {openCategory && (
                <div className="category-expanded-panel" ref={expandedPanelRef}>
                  <div className="category-expanded-header">
                    <h3>{openCategory.name}</h3>
                    <button type="button" className="show-less-link" onClick={() => setExpandedCategoryId(null)}>
                      Show less
                    </button>
                  </div>
                  <div className="category-expanded-products">
                    {openCategory.products.map(product => renderProductCard(product))}
                  </div>
                </div>
              )}
            </>
          )
        })()}
      </section>

      <section id="classes" className="section section-alt classes-section">
        <h2 className="section-heading">{siteContent.sectionHeadings.classes}</h2>
        <div className="classes-grid">
          {coursesMerged.map((cls) => (
            <div
              className="class-card"
              key={cls.id}
              onClick={() => { if (isMobile) setExpandedClassId(cls.id) }}
              style={{ cursor: isMobile ? 'pointer' : 'default' }}
            >
              <div style={{
                position: 'absolute',
                top: 0,
                right: 0,
                width: 80,
                height: 80,
                background: 'radial-gradient(circle at top right, #F7EEF0 0%, transparent 70%)',
                pointerEvents: 'none',
              }} />
              <div className="class-card-top">
                <span className="class-name">{cls.name}</span>
                <span className="class-level-badge">{cls.level}</span>
              </div>
              {!isMobile && <p className="class-duration">{cls.duration}</p>}
              <p className="class-description">{cls.description}</p>
              {!isMobile && (
                <div className="scope-grid-customer" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '1.5px', color: '#C47A8A', textTransform: 'uppercase', marginBottom: '8px' }}>
                      What you will learn
                    </div>
                    {cls.learns.map((item) => (
                      <div
                        className="class-item"
                        key={item}
                        style={{ fontSize: '13px', color: '#5A4A50', lineHeight: 1.7, paddingLeft: '12px', position: 'relative' }}
                      >
                        {item}
                      </div>
                    ))}
                  </div>
                  <div>
                    <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '1.5px', color: '#C47A8A', textTransform: 'uppercase', marginBottom: '8px' }}>
                      What is included
                    </div>
                    {cls.includes.map((item) => (
                      <div
                        className="class-item"
                        key={item}
                        style={{ fontSize: '13px', color: '#5A4A50', lineHeight: 1.7, paddingLeft: '12px', position: 'relative' }}
                      >
                        {item}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <p className="class-price">R {cls.price}</p>
              {!isMobile && <p className="class-seats">Non-refundable deposit of R{cls.deposit} to secure your spot</p>}
              {isMobile && (
                <p style={{ fontSize: '11px', color: '#C47A8A', fontWeight: 600, textAlign: 'center', marginTop: '4px' }}>
                  Tap to view full details
                </p>
              )}
              {!isMobile && (
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    className="btn-enquire enquire-btn"
                    onClick={(e) => { e.stopPropagation(); openEnrolForm(cls.id) }}
                    style={{ flex: 1, display: 'block', textAlign: 'center', border: 'none', cursor: 'pointer', fontFamily: 'inherit' }}
                  >
                    Enrol Now
                  </button>
                  <a
                    className="btn-enquire enquire-btn"
                    href={`${whatsAppHref(siteContent.contact.phone)}?text=Hi%20Retha%2C%20I%20am%20interested%20in%20the%20${encodeURIComponent(cls.name)}%20(${encodeURIComponent(cls.duration)})`}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ flex: 1, display: 'block', textAlign: 'center', textDecoration: 'none', background: 'white', color: '#C47A8A', border: '1px solid #C47A8A' }}
                  >
                    Enquire Now
                  </a>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {expandedClassId && isMobile && (() => {
        const cls = coursesMerged.find((c) => c.id === expandedClassId)
        if (!cls) return null
        return (
          <>
            <div
              style={{
                position: 'fixed',
                top: 0,
                left: 0,
                width: '100%',
                height: '100%',
                background: 'rgba(44,44,44,0.4)',
                zIndex: 800,
              }}
              onClick={() => setExpandedClassId(null)}
            />
            <div
              style={{
                position: 'fixed',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                width: '90%',
                maxWidth: '380px',
                maxHeight: '85vh',
                overflowY: 'auto',
                background: '#FFFAF8',
                borderRadius: '16px',
                zIndex: 900,
                padding: '40px 24px 24px 24px',
                boxShadow: '0 12px 40px rgba(44,44,44,0.25)',
              }}
            >
              <button
                onClick={() => setExpandedClassId(null)}
                style={{ position: 'absolute', top: '16px', right: '16px', background: 'none', border: 'none', fontSize: '20px', cursor: 'pointer', color: '#7A6670' }}
              >
                x
              </button>
              <div className="class-card-top">
                <span className="class-name">{cls.name}</span>
                <span className="class-level-badge">{cls.level}</span>
              </div>
              <p className="class-duration">{cls.duration}</p>
              <p className="class-description">{cls.description}</p>
              <div className="scope-grid-customer" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '1.5px', color: '#C47A8A', textTransform: 'uppercase', marginBottom: '8px' }}>
                    What you will learn
                  </div>
                  {cls.learns.map((item) => (
                    <div
                      className="class-item"
                      key={item}
                      style={{ fontSize: '13px', color: '#5A4A50', lineHeight: 1.7, paddingLeft: '12px', position: 'relative' }}
                    >
                      {item}
                    </div>
                  ))}
                </div>
                <div>
                  <div style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '1.5px', color: '#C47A8A', textTransform: 'uppercase', marginBottom: '8px' }}>
                    What is included
                  </div>
                  {cls.includes.map((item) => (
                    <div
                      className="class-item"
                      key={item}
                      style={{ fontSize: '13px', color: '#5A4A50', lineHeight: 1.7, paddingLeft: '12px', position: 'relative' }}
                    >
                      {item}
                    </div>
                  ))}
                </div>
              </div>
              <p className="class-price">R {cls.price}</p>
              <p className="class-seats">Non-refundable deposit of R{cls.deposit} to secure your spot</p>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  className="btn-enquire enquire-btn"
                  onClick={() => { setExpandedClassId(null); openEnrolForm(cls.id) }}
                  style={{ flex: 1, display: 'block', textAlign: 'center', border: 'none', cursor: 'pointer', fontFamily: 'inherit' }}
                >
                  Enrol Now
                </button>
                <a
                  className="btn-enquire enquire-btn"
                  href={`${whatsAppHref(siteContent.contact.phone)}?text=Hi%20Retha%2C%20I%20am%20interested%20in%20the%20${encodeURIComponent(cls.name)}%20(${encodeURIComponent(cls.duration)})`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ flex: 1, display: 'block', textAlign: 'center', textDecoration: 'none', background: 'white', color: '#C47A8A', border: '1px solid #C47A8A' }}
                >
                  Enquire Now
                </a>
              </div>
            </div>
          </>
        )
      })()}

      {enrolFormOpenFor != null && openCourse && (() => {
        const fieldStyle = (error, extra) => ({
          width: '100%',
          padding: '12px 14px',
          borderRadius: '10px',
          border: `1px solid ${error ? '#C47A8A' : '#F5DDE2'}`,
          fontSize: '14px',
          marginBottom: error ? '6px' : '12px',
          background: 'white',
          color: '#2C2C2C',
          fontFamily: 'inherit',
          boxSizing: 'border-box',
          outline: 'none',
          ...extra,
        })
        return (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(44,44,44,0.5)', zIndex: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
            <div style={{ position: 'relative', background: '#FFFAF8', borderRadius: '16px', padding: '32px', maxWidth: '440px', width: '100%', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 8px 32px rgba(44,44,44,0.2)' }}>
              <button
                onClick={() => setEnrolFormOpenFor(null)}
                style={{ position: 'absolute', top: '16px', right: '16px', background: 'none', border: 'none', fontSize: '20px', cursor: 'pointer', color: '#7A6670' }}
              >
                x
              </button>
              <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: '22px', fontWeight: 700, color: '#2C2C2C', marginBottom: '4px' }}>
                Enrol in {openCourse.name}
              </div>
              <p style={{ fontSize: '13px', color: '#9A7A82', marginTop: 0, marginBottom: '16px' }}>{openCourse.duration}</p>

              <input
                type="text"
                placeholder="Full name"
                value={enrolName}
                onChange={(e) => setEnrolName(e.target.value)}
                style={fieldStyle(false)}
              />

              <input
                type="tel"
                inputMode="tel"
                placeholder="e.g. 082 123 4567"
                value={enrolPhone}
                onChange={(e) => setEnrolPhone(e.target.value)}
                onBlur={() => setEnrolPhoneTouched(true)}
                style={fieldStyle(enrolPhoneError)}
              />
              {enrolPhoneError && renderFieldError(enrolPhoneError)}

              <input
                type="email"
                inputMode="email"
                placeholder="Your email address"
                value={enrolEmail}
                onChange={(e) => setEnrolEmail(e.target.value)}
                onBlur={() => setEnrolEmailTouched(true)}
                style={fieldStyle(enrolEmailError)}
              />
              {enrolEmailError && renderFieldError(enrolEmailError)}

              <input
                type="date"
                min={tomorrowSAST()}
                value={enrolStartDate}
                onChange={(e) => setEnrolStartDate(e.target.value)}
                style={fieldStyle(enrolDateError)}
              />
              {enrolDateError && renderFieldError(enrolDateError)}

              <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: '18px', fontWeight: 700, color: '#2C2C2C', margin: '8px 0 12px' }}>
                How Would You Like To Pay
              </div>

              <PaymentChoiceButtons
                options={[
                  { key: 'deposit_ozow', label: `Pay R${openCourse.deposit} deposit now`, disabled: !paymentOptions.ozow },
                  { key: 'full_ozow', label: `Pay R${openCourse.price} in full now`, disabled: !paymentOptions.ozow },
                  paymentOptions.payflex.enabled && {
                    key: 'full_payflex', label: 'Pay in 4 interest-free instalments', disabled: !enrolPayflexAvailable,
                  },
                ].filter(Boolean)}
                selected={enrolPaymentOption}
                onSelect={setEnrolPaymentOption}
              />

              {paymentOptions.payflex.enabled && !enrolPayflexAvailable && (
                <p style={{ fontSize: '12px', color: '#7A6670', marginTop: '0', lineHeight: 1.6 }}>
                  Instalments available for amounts between R{paymentOptions.payflex.minimumAmount} and R{paymentOptions.payflex.maximumAmount}.
                </p>
              )}
              {enrolPaymentOption === 'full_payflex' && (
                <PayflexWidget amount={openCourse.price} min={paymentOptions.payflex.minimumAmount} max={paymentOptions.payflex.maximumAmount} />
              )}

              {enrolNoWayToPay && (
                <div style={{ background: '#FDF0F3', borderRadius: '12px', padding: '16px 20px', marginTop: '8px', marginBottom: '16px', border: '1px solid #F5DDE2' }}>
                  <p style={{ fontSize: '13px', color: '#2C2C2C', margin: 0, lineHeight: 1.7 }}>
                    Online payments are taking a short break. Please message us on{' '}
                    <a href={whatsAppHref(siteContent.contact.phone)} target="_blank" rel="noopener noreferrer" style={{ color: '#C47A8A', fontWeight: 600 }}>
                      WhatsApp at {localPhoneDisplay(siteContent.contact.phone)}
                    </a>{' '}and we'll gladly help you enrol.
                  </p>
                </div>
              )}

              <p style={{ fontSize: '12px', color: '#7A6670', margin: '12px 0', lineHeight: 1.6 }}>
                Your deposit secures your place. The balance is due before your course starts, and we'll send you a
                link to pay it.{' '}
                <button
                  onClick={() => { setEnrolFormOpenFor(null); openPolicies('training') }}
                  style={{ background: 'none', border: 'none', padding: 0, color: '#C47A8A', fontWeight: 600, cursor: 'pointer', fontSize: '12px', textDecoration: 'underline', fontFamily: 'inherit' }}
                >
                  View our training policy
                </button>
              </p>

              {enrolError && renderFieldError(enrolError)}

              <button
                onClick={submitEnrolment}
                disabled={!canSubmitEnrolment || enrolSubmitting}
                style={{
                  width: '100%',
                  background: '#C47A8A',
                  color: 'white',
                  border: 'none',
                  borderRadius: '24px',
                  padding: '14px 22px',
                  fontSize: '15px',
                  fontWeight: 700,
                  fontFamily: 'inherit',
                  cursor: (!canSubmitEnrolment || enrolSubmitting) ? 'not-allowed' : 'pointer',
                  opacity: (!canSubmitEnrolment || enrolSubmitting) ? 0.6 : 1,
                  marginTop: '8px',
                }}
              >
                {enrolSubmitting
                  ? (enrolPaymentOption === 'full_payflex' ? 'Taking you to Payflex...' : 'Taking you to Ozow...')
                  : 'Continue'}
              </button>
            </div>
          </div>
        )
      })()}

      {enrolmentResult && (() => {
        const data = enrolmentResult.data
        // 'paid' always means balance is 0 (payment_status only becomes
        // 'paid' once amountPaid >= price) - 'partial' is deposit-paid,
        // balance-owing, which needs its own framing, not "still confirming".
        const status = !data ? 'error'
          : data.paymentStatus === 'paid' ? 'paid'
          : data.paymentStatus === 'partial' ? 'partial'
          : (data.latestStatus === 'cancelled' || data.latestStatus === 'failed') ? data.latestStatus
          : 'pending'

        const btnPrimary = {
          background: '#C47A8A', color: 'white', border: 'none', borderRadius: '24px',
          padding: '12px 22px', fontSize: '14px', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
        }
        const btnSecondary = {
          background: 'white', color: '#C47A8A', border: '1px solid #C47A8A', borderRadius: '24px',
          padding: '12px 22px', fontSize: '14px', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
        }
        const heading = { fontFamily: "'Cormorant Garamond', serif", fontSize: '22px', fontWeight: 700, color: '#2C2C2C', marginBottom: '12px' }
        const body = { fontSize: '14px', color: '#7A6670', lineHeight: 1.7, marginBottom: '20px' }

        const payBalanceOptions = data ? [
          data.providers?.ozow && { key: 'ozow', icon: OZOW_ICON },
          data.providers?.payflex && { key: 'payflex', label: 'Payflex' },
        ].filter(Boolean) : []

        return (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(44,44,44,0.5)', zIndex: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
            <div style={{ background: '#FFFAF8', borderRadius: '16px', padding: '32px', maxWidth: '420px', width: '100%', boxShadow: '0 8px 32px rgba(44,44,44,0.2)' }}>
              {enrolmentResultLoading ? (
                <p style={{ fontSize: '14px', color: '#7A6670', textAlign: 'center', margin: 0 }}>
                  Just a moment while we check on your payment...
                </p>
              ) : status === 'paid' ? (
                <>
                  <div style={heading}>Thank you, you're all paid up!</div>
                  <p style={body}>
                    We've received your full payment for {data.courseName}. We're looking forward to having you on
                    the course!
                  </p>
                  <button onClick={closeEnrolmentResult} style={btnPrimary}>Close</button>
                </>
              ) : status === 'partial' ? (
                <>
                  <div style={heading}>Your balance is waiting for you</div>
                  <p style={body}>
                    We've received R{data.amountPaid.toFixed(2)} for {data.courseName}. The remaining balance of
                    R{data.balance.toFixed(2)} is due before your course starts - you're welcome to pay it now, or
                    wait for the link we'll send you closer to the time.
                  </p>
                  {enrolError && renderFieldError(enrolError)}
                  {payBalanceOptions.length > 0 && (
                    <PaymentChoiceButtons options={payBalanceOptions} selected={null} onSelect={payEnrolmentBalance} />
                  )}
                  <button onClick={closeEnrolmentResult} style={{ ...btnSecondary, marginTop: '8px' }}>Close</button>
                </>
              ) : status === 'pending' ? (
                <>
                  <div style={heading}>We're still confirming your payment</div>
                  <p style={body}>
                    This usually only takes a moment. We'll keep checking for you, so please don't close this page
                    just yet. If you'd rather not wait, you're welcome to close this and we'll update your enrolment
                    as soon as it's confirmed.
                  </p>
                  <button onClick={closeEnrolmentResult} style={btnSecondary}>Close</button>
                </>
              ) : (
                <>
                  <div style={heading}>
                    {status === 'error' ? "We couldn't find that enrolment" : "It looks like your payment didn't go through"}
                  </div>
                  <p style={body}>
                    Not to worry, your enrolment is still here for you. Please don't hesitate to try paying again.
                  </p>
                  {enrolError && renderFieldError(enrolError)}
                  {data ? (
                    <button onClick={retryEnrolmentPayment} style={btnPrimary}>Try paying again</button>
                  ) : (
                    <button onClick={closeEnrolmentResult} style={btnPrimary}>Close</button>
                  )}
                </>
              )}
            </div>
          </div>
        )
      })()}

      {preorderFormOpenFor != null && preorderProduct && (() => {
        const fieldStyle = (error) => ({
          width: '100%', padding: '12px 14px', borderRadius: '10px',
          border: `1px solid ${error ? '#C47A8A' : '#F5DDE2'}`, fontSize: '14px',
          marginBottom: error ? '6px' : '12px', background: 'white', color: '#2C2C2C',
          fontFamily: 'inherit', boxSizing: 'border-box', outline: 'none',
        })
        const balancePreview = Math.max(0, parseFloat(preorderProduct.price) + preorderDeliveryFeeApplicable - parseFloat(preorderProduct.preorderDeposit))
        return (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(44,44,44,0.5)', zIndex: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
            <div style={{ position: 'relative', background: '#FFFAF8', borderRadius: '16px', padding: '32px', maxWidth: '440px', width: '100%', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 8px 32px rgba(44,44,44,0.2)' }}>
              <button
                onClick={closePreorderForm}
                style={{ position: 'absolute', top: '16px', right: '16px', background: 'none', border: 'none', fontSize: '20px', cursor: 'pointer', color: '#7A6670' }}
              >
                x
              </button>
              <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: '22px', fontWeight: 700, color: '#2C2C2C', marginBottom: '4px' }}>
                Pre-order {preorderProduct.name}
              </div>
              <p style={{ fontSize: '13px', color: '#9A7A82', marginTop: 0, marginBottom: '16px' }}>
                Price{' '}
                {preorderProduct.onSale ? (
                  <>
                    <span style={{ color: '#C4365B', fontWeight: 700 }}>R{preorderProduct.price.toFixed(2)}</span>{' '}
                    <span style={{ textDecoration: 'line-through' }}>R{preorderProduct.originalPrice.toFixed(2)}</span>
                  </>
                ) : (
                  <>R{preorderProduct.price}</>
                )}
                {' '}· Deposit R{preorderProduct.preorderDeposit} · Ready in {preorderLeadTime.minDays} to {preorderLeadTime.maxDays} days
                {preorderProduct.preorderExpectedDate && (
                  <> · Expected: {new Date(preorderProduct.preorderExpectedDate).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' })}</>
                )}
              </p>

              <input
                type="text"
                placeholder="Full name"
                value={preorderName}
                onChange={(e) => setPreorderName(e.target.value)}
                style={fieldStyle(false)}
              />
              <input
                type="tel"
                inputMode="tel"
                placeholder="e.g. 082 123 4567"
                value={preorderPhone}
                onChange={(e) => setPreorderPhone(e.target.value)}
                onBlur={() => setPreorderPhoneTouched(true)}
                style={fieldStyle(preorderPhoneError)}
              />
              {preorderPhoneError && renderFieldError(preorderPhoneError)}
              <input
                type="email"
                inputMode="email"
                placeholder="Your email address"
                value={preorderEmail}
                onChange={(e) => setPreorderEmail(e.target.value)}
                onBlur={() => setPreorderEmailTouched(true)}
                style={fieldStyle(preorderEmailError)}
              />
              {preorderEmailError && renderFieldError(preorderEmailError)}

              {preorderHasCustomOptions && (
                <div style={{ marginBottom: '16px' }}>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#7A6670', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '6px' }}>
                    {preorderProduct.optionLabel}
                  </label>
                  <OptionPicker
                    label={preorderProduct.optionLabel}
                    options={preorderProduct.customOptions}
                    value={preorderCustomOptionId}
                    onChange={setPreorderCustomOptionId}
                    isMobile={isMobile}
                    respectStock={false}
                    showPrices={preorderProduct.optionsHaveOwnPrices}
                  />
                </div>
              )}

              <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: '18px', fontWeight: 700, color: '#2C2C2C', margin: '8px 0 12px' }}>
                Delivery or Pickup
              </div>
              <div style={{ display: 'flex', gap: '10px', marginBottom: '16px' }}>
                {['delivery', 'pickup'].map((method) => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setPreorderFulfilmentMethod(method)}
                    style={{
                      flex: 1, padding: '12px', borderRadius: '10px', fontSize: '14px', fontWeight: 700, textTransform: 'capitalize',
                      border: `1px solid ${preorderFulfilmentMethod === method ? '#C47A8A' : '#F5DDE2'}`,
                      background: preorderFulfilmentMethod === method ? '#C47A8A' : 'white',
                      color: preorderFulfilmentMethod === method ? 'white' : '#2C2C2C',
                      cursor: 'pointer', fontFamily: 'inherit',
                    }}
                  >
                    {method}
                  </button>
                ))}
              </div>

              {preorderFulfilmentMethod === 'delivery' && (
                <div style={{ marginBottom: '16px' }}>
                  <input type="text" placeholder="Street address" value={preorderDeliveryAddress} onChange={(e) => setPreorderDeliveryAddress(e.target.value)} style={fieldStyle(false)} />
                  <input type="text" placeholder="Suburb" value={preorderDeliverySuburb} onChange={(e) => setPreorderDeliverySuburb(e.target.value)} style={fieldStyle(false)} />
                  <div style={{ display: 'flex', gap: '10px', marginBottom: '12px' }}>
                    <input type="text" placeholder="Town or city" value={preorderDeliveryCity} onChange={(e) => setPreorderDeliveryCity(e.target.value)} style={{ ...fieldStyle(false), flex: 1, marginBottom: 0 }} />
                    <input type="text" placeholder="Postal code" value={preorderDeliveryPostalCode} onChange={(e) => setPreorderDeliveryPostalCode(e.target.value)} style={{ ...fieldStyle(false), width: '120px', marginBottom: 0 }} />
                  </div>
                  <input type="text" placeholder="Delivery notes (optional)" value={preorderDeliveryNotes} onChange={(e) => setPreorderDeliveryNotes(e.target.value)} style={{ ...fieldStyle(false), marginBottom: 0 }} />
                </div>
              )}
              {preorderFulfilmentMethod === 'pickup' && (
                <div style={{ background: '#FDF0F3', borderRadius: '12px', padding: '14px 18px', marginBottom: '16px', border: '1px solid #F5DDE2' }}>
                  <div style={{ fontSize: '13px', color: '#2C2C2C', lineHeight: 1.7 }}>Pickup from {PICKUP_ADDRESS}</div>
                  <div style={{ fontSize: '13px', color: '#2C2C2C', lineHeight: 1.7 }}>{PICKUP_HOURS}</div>
                </div>
              )}

              {preorderFulfilmentMethod && (
                <p style={{ fontSize: '13px', color: '#2C2C2C', fontWeight: 600, marginBottom: '16px' }}>
                  Balance of R{balancePreview.toFixed(2)} payable once your item arrives.
                </p>
              )}

              <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: '18px', fontWeight: 700, color: '#2C2C2C', margin: '8px 0 12px' }}>
                How You'll Pay
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 14px', borderRadius: '10px', border: '1px solid #F5DDE2', background: 'white', marginBottom: '6px' }}>
                {OZOW_ICON}
              </div>
              <p style={{ fontSize: '12px', color: '#7A6670', marginTop: '0', marginBottom: '16px', lineHeight: 1.6 }}>
                Pay securely from your own banking app.
              </p>

              {!paymentOptions.ozow && (
                <div style={{ background: '#FDF0F3', borderRadius: '12px', padding: '16px 20px', marginBottom: '16px', border: '1px solid #F5DDE2' }}>
                  <p style={{ fontSize: '13px', color: '#2C2C2C', margin: 0, lineHeight: 1.7 }}>
                    Online payments are taking a short break. Please message us on{' '}
                    <a href={whatsAppHref(siteContent.contact.phone)} target="_blank" rel="noopener noreferrer" style={{ color: '#C47A8A', fontWeight: 600 }}>
                      WhatsApp at {localPhoneDisplay(siteContent.contact.phone)}
                    </a>{' '}and we'll gladly help you secure your pre-order.
                  </p>
                </div>
              )}

              <label style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', marginBottom: '16px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={preorderAcceptedTerms}
                  onChange={(e) => setPreorderAcceptedTerms(e.target.checked)}
                  style={{ marginTop: '3px' }}
                />
                <span style={{ fontSize: '12px', color: '#7A6670', lineHeight: 1.6 }}>
                  I understand my R{preorderProduct.preorderDeposit} deposit secures my order and is non-refundable if I change my mind.
                  My deposit will be refunded in full if Hair By Her is unable to supply my item, or if it hasn't been sent to me within{' '}
                  {preorderLeadTime.maxDays} days of my deposit being paid. Once my order has been sent, it can no longer be refunded.
                </span>
              </label>

              {preorderError && renderFieldError(preorderError)}

              <button
                onClick={submitPreorder}
                disabled={!canSubmitPreorder || preorderSubmitting}
                style={{
                  width: '100%', background: '#C47A8A', color: 'white', border: 'none', borderRadius: '24px',
                  padding: '14px 22px', fontSize: '15px', fontWeight: 700, fontFamily: 'inherit',
                  cursor: (!canSubmitPreorder || preorderSubmitting) ? 'not-allowed' : 'pointer',
                  opacity: (!canSubmitPreorder || preorderSubmitting) ? 0.6 : 1,
                }}
              >
                {preorderSubmitting ? 'Taking you to Ozow...' : `Pay R${preorderProduct.preorderDeposit} deposit with Ozow`}
              </button>
            </div>
          </div>
        )
      })()}

      {preorderResult && (() => {
        const data = preorderResult.data
        const status = !data ? 'error'
          : data.status === 'paid_in_full' || data.status === 'dispatched' || data.status === 'collected' ? 'paid_in_full'
          : data.status === 'arrived' ? 'arrived'
          : (data.latestStatus === 'cancelled' || data.latestStatus === 'failed') ? data.latestStatus
          : 'pending'

        const btnPrimary = {
          background: '#C47A8A', color: 'white', border: 'none', borderRadius: '24px',
          padding: '12px 22px', fontSize: '14px', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
        }
        const btnSecondary = {
          background: 'white', color: '#C47A8A', border: '1px solid #C47A8A', borderRadius: '24px',
          padding: '12px 22px', fontSize: '14px', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
        }
        const heading = { fontFamily: "'Cormorant Garamond', serif", fontSize: '22px', fontWeight: 700, color: '#2C2C2C', marginBottom: '12px' }
        const body = { fontSize: '14px', color: '#7A6670', lineHeight: 1.7, marginBottom: '20px' }

        return (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(44,44,44,0.5)', zIndex: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
            <div style={{ background: '#FFFAF8', borderRadius: '16px', padding: '32px', maxWidth: '420px', width: '100%', boxShadow: '0 8px 32px rgba(44,44,44,0.2)' }}>
              {preorderResultLoading ? (
                <p style={{ fontSize: '14px', color: '#7A6670', textAlign: 'center', margin: 0 }}>
                  Just a moment while we check on your payment...
                </p>
              ) : status === 'paid_in_full' ? (
                <>
                  <div style={heading}>Thank you!</div>
                  <p style={body}>
                    Your {data.productName} is paid in full. We'll be in touch about delivery or collection.
                  </p>
                  <button onClick={closePreorderResult} style={btnPrimary}>Close</button>
                </>
              ) : status === 'arrived' ? (
                <>
                  <div style={heading}>Your {data.productName} has arrived</div>
                  <p style={body}>
                    Your balance of R{data.balance.toFixed(2)} is ready to pay with Ozow.
                  </p>
                  {preorderError && renderFieldError(preorderError)}
                  <button onClick={payPreorderBalance} style={btnPrimary}>Pay my balance with Ozow</button>
                  <button onClick={closePreorderResult} style={{ ...btnSecondary, marginTop: '8px', marginLeft: '8px' }}>Close</button>
                </>
              ) : status === 'pending' ? (
                <>
                  <div style={heading}>Thank you, your pre-order is secured</div>
                  <p style={body}>
                    {data
                      ? <>We've received your deposit of R{data.deposit.toFixed(2)} for {data.productName}{data.optionName ? ` (${data.optionName})` : ''}. Your item will be ready by{' '}
                          {data.promisedByDate ? new Date(data.promisedByDate).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' }) : 'the date we promised'}. We're still confirming your payment, this usually only takes a moment.</>
                      : 'We are still confirming your payment.'}
                  </p>
                  <button onClick={closePreorderResult} style={btnSecondary}>Close</button>
                </>
              ) : (
                <>
                  <div style={heading}>
                    {status === 'error' ? "We couldn't find that pre-order" : "It looks like your payment didn't go through"}
                  </div>
                  <p style={body}>
                    Not to worry, your pre-order is still here for you. Please don't hesitate to try paying again.
                  </p>
                  {preorderError && renderFieldError(preorderError)}
                  {data ? (
                    <button onClick={retryPreorderPayment} style={btnPrimary}>Try paying again</button>
                  ) : (
                    <button onClick={closePreorderResult} style={btnPrimary}>Close</button>
                  )}
                </>
              )}
            </div>
          </div>
        )
      })()}

      <section id="gallery" className="section section-alt gallery-section">
        <h2 className="section-heading">{siteContent.sectionHeadings.gallery}</h2>
        <p className="section-text gallery-subheading">A glimpse of the sets we create</p>
        {backendStatus !== 'ready' ? renderBackendStatus() : (
        <div className="gallery-grid">
          {galleryImages.length > 0 ? (
            galleryImages.map((img, i) => (
              <div
                key={img.filename}
                className="hbh-image-box"
                role="button"
                tabIndex={0}
                aria-label={`View full ${img.type === 'video' ? 'video' : 'image'} ${i + 1} of ${galleryImages.length}`}
                style={{ borderRadius: '10px', overflow: 'hidden', marginBottom: '12px', breakInside: 'avoid', position: 'relative', cursor: 'pointer' }}
                onClick={() => openLightbox(galleryImages.map(g => ({ type: g.type, url: mediaUrl(g.url), alt: 'Lash work' })), i)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLightbox(galleryImages.map(g => ({ type: g.type, url: mediaUrl(g.url), alt: 'Lash work' })), i) } }}
              >
                {img.type === 'video' ? (
                  <LazyVideo
                    src={mediaUrl(img.url)}
                    style={{ width: '100%', height: '220px' }}
                  />
                ) : (
                  <SizedImage
                    variant="card"
                    src={mediaUrl(img.url)}
                    alt="Lash work"
                    loading="lazy"
                    style={{ width: '100%', height: '220px', objectFit: 'cover', display: 'block' }}
                  />
                )}
                <ExpandHint />
              </div>
            ))
          ) : (
            [
              { height: 220, background: '#F7EEF0' },
              { height: 280, background: '#EDD5DB' },
              { height: 200, background: '#F2E4E8' },
              { height: 260, background: '#EDD5DB' },
              { height: 240, background: '#F7EEF0' },
              { height: 300, background: '#F7EEF0' },
              { height: 210, background: '#F2E4E8' },
              { height: 270, background: '#F5EDF0' },
              { height: 230, background: '#EDD5DB' },
            ].map((tile, i) => (
              <div
                key={i}
                style={{
                  height: `${tile.height}px`,
                  background: tile.background,
                  borderRadius: '10px',
                  overflow: 'hidden',
                  marginBottom: '12px',
                  breakInside: 'avoid',
                  display: 'flex',
                  alignItems: 'flex-end',
                  justifyContent: 'center',
                  paddingBottom: '12px',
                }}
              >
                <span style={{ fontSize: '11px', fontStyle: 'italic', color: '#C4A0A8', letterSpacing: '1px', textTransform: 'uppercase' }}>Lash Work</span>
              </div>
            ))
          )}
        </div>
        )}
      </section>

      <section id="contact" className="section contact-section">
        <div style={{ maxWidth: '900px', margin: '0 auto' }}>
          <div style={{ textAlign: 'center', marginBottom: '48px' }}>
            <h2 style={{
              fontFamily: "'Cormorant Garamond', serif",
              fontSize: '38px',
              fontWeight: '700',
              color: '#2C2C2C',
              marginBottom: '8px',
            }}>
              {siteContent.sectionHeadings.contact}
            </h2>
            <div style={{ width: '48px', height: '2px', background: '#C47A8A', margin: '8px auto 0 auto' }} />
          </div>

          <div className="contact-card" style={{ background: '#FFFFFF', borderRadius: '16px', padding: '32px', boxShadow: '0 2px 16px rgba(196,122,138,0.10)', border: '1px solid #F5DDE2', maxWidth: '560px', margin: '0 auto' }}>
            <span style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '2px', color: '#C47A8A', textTransform: 'uppercase', marginBottom: '20px', display: 'block' }}>
              Get in Touch
            </span>

            <div style={{ display: 'flex', flexDirection: 'column', marginBottom: '16px', paddingBottom: '16px', borderBottom: '1px solid #F7EEF0' }}>
              <span style={{ fontSize: '10px', fontWeight: 700, color: '#C4A0A8', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '4px' }}>Address</span>
              <span style={{ fontSize: '14px', color: '#2C2C2C', lineHeight: 1.6 }}>{siteContent.contact.addressLine1}<br />{siteContent.contact.addressLine2}</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', marginBottom: '16px', paddingBottom: '16px', borderBottom: '1px solid #F7EEF0' }}>
              <span style={{ fontSize: '10px', fontWeight: 700, color: '#C4A0A8', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '4px' }}>Phone</span>
              <a href={telHref(siteContent.contact.phone)} style={{ fontSize: '14px', color: '#2C2C2C', textDecoration: 'none' }}>{siteContent.contact.phone}</a>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', marginBottom: '16px', paddingBottom: '16px', borderBottom: '1px solid #F7EEF0' }}>
              <span style={{ fontSize: '10px', fontWeight: 700, color: '#C4A0A8', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '4px' }}>{siteContent.contact.hoursLabel}</span>
              <span style={{ fontSize: '14px', color: '#2C2C2C', lineHeight: 1.6 }}>{siteContent.contact.hoursLine1}<br />{siteContent.contact.hoursLine2}</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', marginBottom: '16px', paddingBottom: '16px', borderBottom: '1px solid #F7EEF0' }}>
              <span style={{ fontSize: '10px', fontWeight: 700, color: '#C4A0A8', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '4px' }}>{siteContent.contact.whatsappLabel}</span>
              <a href={whatsAppHref(siteContent.contact.phone)} target="_blank" rel="noopener noreferrer" style={{ fontSize: '14px', color: '#C47A8A', fontWeight: 600, textDecoration: 'none' }}>
                {siteContent.contact.whatsappText}
              </a>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '10px', fontWeight: 700, color: '#C4A0A8', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '4px' }}>Email</span>
              <a href={`mailto:${siteContent.contact.email}`} style={{ fontSize: '14px', color: '#C47A8A', fontWeight: 600, textDecoration: 'none' }}>
                {siteContent.contact.email}
              </a>
            </div>
          </div>
        </div>
      </section>

      <footer className="footer site-footer">
        <div style={{ maxWidth: '860px', margin: '0 auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '20px' }}>
        <div style={{ display: 'flex', gap: '16px', alignItems: 'center', justifyContent: 'center' }}>
          <a
            className="social-icon-link"
            href="https://www.instagram.com/lashes_by_retha/"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Instagram"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '40px',
              height: '40px',
              borderRadius: '50%',
              background: 'rgba(255,255,255,0.08)',
              border: '1px solid rgba(255,255,255,0.15)',
              color: '#C4A0A8',
              transition: 'background 0.2s',
            }}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
              <circle cx="12" cy="12" r="4" />
              <circle cx="17.5" cy="6.5" r="0.5" fill="currentColor" stroke="none" />
            </svg>
          </a>
          <a
            className="social-icon-link"
            href="https://web.facebook.com/hairbyherza"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Facebook"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '40px',
              height: '40px',
              borderRadius: '50%',
              background: 'rgba(255,255,255,0.08)',
              border: '1px solid rgba(255,255,255,0.15)',
              color: '#C4A0A8',
              transition: 'background 0.2s',
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="none">
              <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
            </svg>
          </a>
          <a
            className="social-icon-link"
            href="https://www.tiktok.com/@lashes_by_retha?_r=1&_t=ZS-99kLLHuvNt2"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="TikTok"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '40px',
              height: '40px',
              borderRadius: '50%',
              background: 'rgba(255,255,255,0.08)',
              border: '1px solid rgba(255,255,255,0.15)',
              color: '#C4A0A8',
              transition: 'background 0.2s',
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="none">
              <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1V9.01a6.27 6.27 0 0 0-.79-.05 6.34 6.34 0 0 0-6.34 6.34 6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.33-6.34V8.69a8.18 8.18 0 0 0 4.78 1.52V6.75a4.85 4.85 0 0 1-1.01-.06z" />
            </svg>
          </a>
        </div>
        <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', justifyContent: 'center' }}>
          <button className="footer-policies-link" onClick={() => openPolicies('booking')}>Policies</button>
          <button className="footer-policies-link" onClick={() => openPolicies('returns')}>Returns</button>
          <button className="footer-policies-link" onClick={() => openPolicies('delivery')}>Delivery</button>
          <button className="footer-policies-link" onClick={() => openPolicies('privacy')}>Privacy</button>
          <button className="footer-policies-link" onClick={() => openPolicies('terms')}>Terms</button>
        </div>
        {siteContent.footer.text && (
          <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.5)', textAlign: 'center', maxWidth: '480px' }}>
            {siteContent.footer.text}
          </p>
        )}
        <p style={{ fontSize: '11px', color: 'rgba(255,255,255,0.35)' }}>
          Hair By Her (Pty) Ltd &middot; Reg. No. 2022/273934/07
        </p>
        <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.4)' }}>&copy; {new Date().getFullYear()} Hair By Her. All rights reserved.</p>
        </div>
      </footer>
      </>
      )}

      {showPolicies && (
        <div style={{ minHeight: '100vh', background: '#FFFAF8', fontFamily: "'Lato', sans-serif" }}>
          <div
            className="policies-nav"
            style={{
              background: '#FDF0F3',
              borderBottom: '1px solid #F5DDE2',
              padding: '0 40px',
              height: '60px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span
              style={{
                fontFamily: "'Cormorant Garamond', serif",
                fontSize: '20px',
                fontWeight: 700,
                color: '#C47A8A',
              }}
            >
              Hair By Her
            </span>
            <button
              onClick={() => setShowPolicies(false)}
              style={{
                background: 'none',
                border: '1px solid #C47A8A',
                color: '#C47A8A',
                borderRadius: '20px',
                padding: '6px 18px',
                fontSize: '13px',
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              Back to site
            </button>
          </div>

          <div className="policies-content" style={{ maxWidth: '720px', margin: '0 auto', padding: '60px 24px' }}>
            <h1
              style={{
                fontFamily: "'Cormorant Garamond', serif",
                fontSize: '42px',
                fontWeight: 700,
                color: '#2C2C2C',
                marginBottom: '8px',
              }}
            >
              Our Policies
            </h1>
            <p style={{ fontSize: '15px', color: '#7A6670', lineHeight: 1.6, marginBottom: '8px' }}>
              We want every visit to be a wonderful experience for you. These policies help us make sure things run smoothly for everyone — we truly appreciate your understanding and cooperation.
            </p>
            <div style={{ width: '48px', height: '2px', background: '#C47A8A', margin: '16px 0 48px 0' }} />

            <div
              className="policies-tabs"
              style={{
                display: 'flex',
                gap: 0,
                marginBottom: '32px',
                borderRadius: '24px',
                border: '1px solid #F5DDE2',
                overflow: 'hidden',
                width: 'fit-content',
              }}
            >
              {[
                ['booking', 'Booking'],
                ['returns', 'Returns'],
                ['delivery', 'Delivery'],
                ['training', 'Lash Training'],
                ['preorders', 'Pre-orders'],
                ['privacy', 'Privacy'],
                ['terms', 'Terms'],
              ].map(([tab, label]) => (
                <button
                  key={tab}
                  onClick={() => setPolicyTab(tab)}
                  style={{
                    padding: '10px 24px',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    border: 'none',
                    fontFamily: 'inherit',
                    transition: 'background 0.2s',
                    background: policyTab === tab ? '#C47A8A' : '#FFFFFF',
                    color: policyTab === tab ? '#FFFFFF' : '#7A6670',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {renderPolicySections(POLICIES[policyTab])}

            <div
              style={{
                marginTop: '48px',
                paddingTop: '32px',
                borderTop: '1px solid #F5DDE2',
                textAlign: 'center',
              }}
            >
              <div
                style={{
                  fontFamily: "'Cormorant Garamond', serif",
                  fontSize: '22px',
                  fontWeight: 600,
                  color: '#2C2C2C',
                  marginBottom: '8px',
                }}
              >
                Download Our Policies
              </div>
              <p style={{ fontSize: '13px', color: '#7A6670', marginBottom: '20px' }}>
                Prefer to save a copy? Download our policies summary below.
              </p>
              <a
                href="/Hair-By-Her-Policies.pdf"
                download="Hair-By-Her-Policies.pdf"
                style={{
                  display: 'inline-block',
                  background: '#C47A8A',
                  color: '#FFFFFF',
                  borderRadius: '24px',
                  padding: '12px 28px',
                  fontSize: '14px',
                  fontWeight: 700,
                  textDecoration: 'none',
                  letterSpacing: '0.3px',
                }}
              >
                Download PDF
              </a>
            </div>
          </div>
        </div>
      )}

      {!showPolicies && cartCount > 0 && (
        <div
          style={{ position: 'fixed', bottom: '32px', right: '24px', zIndex: 500, cursor: 'pointer' }}
          onClick={() => setCartOpen(true)}
        >
          <div
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '50%',
              background: '#C47A8A',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 4px 16px rgba(196, 122, 138, 0.4)',
              position: 'relative',
            }}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="white"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <path d="M16 10a4 4 0 0 1-8 0" />
            </svg>
            <div
              style={{
                position: 'absolute',
                top: '-4px',
                right: '-4px',
                background: '#2C2C2C',
                color: 'white',
                borderRadius: '50%',
                width: '20px',
                height: '20px',
                fontSize: '11px',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {cartCount}
            </div>
          </div>
        </div>
      )}

      {!showPolicies && (
        <>
          {cartOpen && (
            <div
              style={{
                position: 'fixed',
                top: 0,
                left: 0,
                width: '100%',
                height: '100%',
                background: 'rgba(44,44,44,0.4)',
                zIndex: 600,
              }}
              onClick={() => {
                setCartOpen(false)
                setCheckoutStep(false)
                setOrderError('')
              }}
            />
          )}

          <div
            className={`cart-drawer${cartOpen ? ' open' : ''}`}
            style={{
              position: 'fixed',
              top: 0,
              right: cartOpen ? '0' : '-420px',
              width: '400px',
              maxWidth: '100vw',
              height: '100%',
              background: '#FFFAF8',
              zIndex: 700,
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '-4px 0 24px rgba(44,44,44,0.12)',
              transition: 'right 0.3s ease',
            }}
          >
            <div
              style={{
                padding: '20px 24px',
                borderBottom: '1px solid #F5DDE2',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: '22px', fontWeight: 700, color: '#2C2C2C' }}>
                Your Cart
              </div>
              <button
                onClick={() => {
                  setCartOpen(false)
                  setCheckoutStep(false)
                  setOrderError('')
                }}
                style={{ background: 'none', border: 'none', fontSize: '20px', cursor: 'pointer', color: '#7A6670' }}
              >
                x
              </button>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: '24px' }}>
              {!checkoutStep ? (
                cart.length === 0 ? (
                  <p style={{ fontSize: '14px', color: '#7A6670', textAlign: 'center', marginTop: '40px' }}>
                    Your cart is empty.
                  </p>
                ) : (
                  <>
                    {cart.map((item) => (
                      <div
                        key={item.cartKey}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          paddingBottom: '16px',
                          marginBottom: '16px',
                          borderBottom: '1px solid #F5DDE2',
                        }}
                      >
                        <div>
                          <div style={{ fontSize: '14px', fontWeight: 600, color: '#2C2C2C', marginBottom: '4px' }}>
                            {item.name}
                          </div>
                          <div style={{ fontSize: '13px', color: '#9A7A82' }}>
                            {item.onSale ? (
                              <>
                                <span style={{ color: '#C4365B', fontWeight: 700 }}>R {item.price.toFixed(2)}</span>{' '}
                                <span style={{ textDecoration: 'line-through' }}>R {item.originalPrice.toFixed(2)}</span>
                              </>
                            ) : (
                              <>R {item.price.toFixed(2)}</>
                            )}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <button
                            onClick={() => updateQty(item.cartKey, -1)}
                            style={{
                              width: '28px',
                              height: '28px',
                              borderRadius: '50%',
                              border: '1px solid #F5DDE2',
                              background: 'white',
                              cursor: 'pointer',
                              fontSize: '16px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: '#2C2C2C',
                            }}
                          >
                            -
                          </button>
                          <span style={{ fontSize: '14px', fontWeight: 600, color: '#2C2C2C', minWidth: '16px', textAlign: 'center' }}>
                            {item.qty}
                          </span>
                          <button
                            onClick={() => addToCart(item)}
                            disabled={item.qty >= item.stockQuantity}
                            style={{
                              width: '28px',
                              height: '28px',
                              borderRadius: '50%',
                              border: '1px solid #F5DDE2',
                              background: 'white',
                              cursor: item.qty >= item.stockQuantity ? 'not-allowed' : 'pointer',
                              opacity: item.qty >= item.stockQuantity ? 0.4 : 1,
                              fontSize: '16px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: '#2C2C2C',
                            }}
                          >
                            +
                          </button>
                          <button
                            onClick={() => removeFromCart(item.cartKey)}
                            style={{ background: 'none', border: 'none', color: '#C8A8B0', fontSize: '14px', cursor: 'pointer', marginLeft: '4px' }}
                          >
                            x
                          </button>
                        </div>
                      </div>
                    ))}

                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        marginTop: '8px',
                        paddingTop: '16px',
                        borderTop: '2px solid #F5DDE2',
                      }}
                    >
                      <span style={{ fontSize: '14px', fontWeight: 600, color: '#2C2C2C' }}>Subtotal</span>
                      <span style={{ fontSize: '16px', fontWeight: 700, color: '#C47A8A' }}>R {cartTotal}</span>
                    </div>

                    <button
                      onClick={() => setCheckoutStep(true)}
                      style={{
                        width: '100%',
                        background: '#C47A8A',
                        color: 'white',
                        border: 'none',
                        borderRadius: '24px',
                        padding: '14px',
                        fontSize: '15px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        marginTop: '20px',
                      }}
                    >
                      Proceed to Checkout
                    </button>
                  </>
                )
              ) : (
                <>
                  <button
                    onClick={() => setCheckoutStep(false)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#C47A8A',
                      fontSize: '13px',
                      cursor: 'pointer',
                      padding: 0,
                      marginBottom: '20px',
                      textDecoration: 'underline',
                      fontFamily: 'inherit',
                    }}
                  >
                    Back to cart
                  </button>

                  <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: '20px', fontWeight: 700, color: '#2C2C2C', marginBottom: '16px' }}>
                    Your Details
                  </div>

                  <input
                    type="text"
                    placeholder="Your name"
                    value={orderName}
                    onChange={(e) => setOrderName(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '12px 14px',
                      borderRadius: '10px',
                      border: '1px solid #F5DDE2',
                      fontSize: '14px',
                      marginBottom: '12px',
                      background: 'white',
                      color: '#2C2C2C',
                      fontFamily: 'inherit',
                      boxSizing: 'border-box',
                      outline: 'none',
                    }}
                  />

                  <input
                    type="tel"
                    inputMode="tel"
                    placeholder="e.g. 082 123 4567"
                    value={orderPhone}
                    onChange={(e) => setOrderPhone(e.target.value)}
                    onBlur={() => setPhoneTouched(true)}
                    style={{
                      width: '100%',
                      padding: '12px 14px',
                      borderRadius: '10px',
                      border: `1px solid ${phoneError ? '#C47A8A' : '#F5DDE2'}`,
                      fontSize: '14px',
                      marginBottom: phoneError ? '6px' : '12px',
                      background: 'white',
                      color: '#2C2C2C',
                      fontFamily: 'inherit',
                      boxSizing: 'border-box',
                      outline: 'none',
                    }}
                  />

                  {phoneError && (
                    <p style={{ fontSize: '12px', color: '#C47A8A', margin: '0 0 12px 0', lineHeight: 1.6 }}>
                      {phoneError}
                    </p>
                  )}

                  <input
                    type="email"
                    inputMode="email"
                    placeholder={emailRequired ? 'Your email address' : 'Your email address (optional)'}
                    value={orderEmail}
                    onChange={(e) => setOrderEmail(e.target.value)}
                    onBlur={() => setEmailTouched(true)}
                    style={{
                      width: '100%',
                      padding: '12px 14px',
                      borderRadius: '10px',
                      border: `1px solid ${emailError ? '#C47A8A' : '#F5DDE2'}`,
                      fontSize: '14px',
                      marginBottom: emailError ? '6px' : '12px',
                      background: 'white',
                      color: '#2C2C2C',
                      fontFamily: 'inherit',
                      boxSizing: 'border-box',
                      outline: 'none',
                    }}
                  />

                  {emailError && (
                    <p style={{ fontSize: '12px', color: '#C47A8A', margin: '0 0 12px 0', lineHeight: 1.6 }}>
                      {emailError}
                    </p>
                  )}

                  <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: '20px', fontWeight: 700, color: '#2C2C2C', marginBottom: '12px' }}>
                    Delivery or Pickup
                  </div>

                  <div style={{ display: 'flex', gap: '10px', marginBottom: '16px' }}>
                    {['delivery', 'pickup'].map((method) => (
                      <button
                        key={method}
                        type="button"
                        onClick={() => setFulfilmentMethod(method)}
                        style={{
                          flex: 1,
                          padding: '12px',
                          borderRadius: '10px',
                          fontSize: '14px',
                          fontWeight: 700,
                          textTransform: 'capitalize',
                          border: `1px solid ${fulfilmentMethod === method ? '#C47A8A' : '#F5DDE2'}`,
                          background: fulfilmentMethod === method ? '#C47A8A' : 'white',
                          color: fulfilmentMethod === method ? 'white' : '#2C2C2C',
                          cursor: 'pointer',
                          fontFamily: 'inherit',
                        }}
                      >
                        {method}
                      </button>
                    ))}
                  </div>

                  {fulfilmentMethod === 'delivery' && (
                    <div style={{ marginBottom: '16px' }}>
                      <input
                        type="text"
                        placeholder="Street address"
                        value={deliveryAddress}
                        onChange={(e) => setDeliveryAddress(e.target.value)}
                        style={{
                          width: '100%', padding: '12px 14px', borderRadius: '10px', border: '1px solid #F5DDE2',
                          fontSize: '14px', marginBottom: '10px', background: 'white', color: '#2C2C2C',
                          fontFamily: 'inherit', boxSizing: 'border-box', outline: 'none',
                        }}
                      />
                      <input
                        type="text"
                        placeholder="Suburb"
                        value={deliverySuburb}
                        onChange={(e) => setDeliverySuburb(e.target.value)}
                        style={{
                          width: '100%', padding: '12px 14px', borderRadius: '10px', border: '1px solid #F5DDE2',
                          fontSize: '14px', marginBottom: '10px', background: 'white', color: '#2C2C2C',
                          fontFamily: 'inherit', boxSizing: 'border-box', outline: 'none',
                        }}
                      />
                      <div style={{ display: 'flex', gap: '10px', marginBottom: '10px' }}>
                        <input
                          type="text"
                          placeholder="Town or city"
                          value={deliveryCity}
                          onChange={(e) => setDeliveryCity(e.target.value)}
                          style={{
                            flex: 1, padding: '12px 14px', borderRadius: '10px', border: '1px solid #F5DDE2',
                            fontSize: '14px', background: 'white', color: '#2C2C2C',
                            fontFamily: 'inherit', boxSizing: 'border-box', outline: 'none',
                          }}
                        />
                        <input
                          type="text"
                          placeholder="Postal code"
                          value={deliveryPostalCode}
                          onChange={(e) => setDeliveryPostalCode(e.target.value)}
                          style={{
                            width: '120px', padding: '12px 14px', borderRadius: '10px', border: '1px solid #F5DDE2',
                            fontSize: '14px', background: 'white', color: '#2C2C2C',
                            fontFamily: 'inherit', boxSizing: 'border-box', outline: 'none',
                          }}
                        />
                      </div>
                      <input
                        type="text"
                        placeholder="Delivery notes (optional)"
                        value={deliveryNotes}
                        onChange={(e) => setDeliveryNotes(e.target.value)}
                        style={{
                          width: '100%', padding: '12px 14px', borderRadius: '10px', border: '1px solid #F5DDE2',
                          fontSize: '14px', background: 'white', color: '#2C2C2C',
                          fontFamily: 'inherit', boxSizing: 'border-box', outline: 'none',
                        }}
                      />
                    </div>
                  )}

                  {fulfilmentMethod === 'pickup' && (
                    <div
                      style={{
                        background: '#FDF0F3',
                        borderRadius: '12px',
                        padding: '14px 18px',
                        marginBottom: '16px',
                        border: '1px solid #F5DDE2',
                      }}
                    >
                      <div style={{ fontSize: '13px', color: '#2C2C2C', lineHeight: 1.7 }}>
                        Pickup from {PICKUP_ADDRESS}
                      </div>
                      <div style={{ fontSize: '13px', color: '#2C2C2C', lineHeight: 1.7 }}>
                        {PICKUP_HOURS}
                      </div>
                      <div style={{ fontSize: '12px', color: '#7A6670', marginTop: '6px', lineHeight: 1.6 }}>
                        We'll let you know on WhatsApp when your order is ready to collect.
                      </div>
                    </div>
                  )}

                  {(paymentOptions.ozow || paymentOptions.payflex.enabled) && (
                    <div style={{ marginTop: '8px', marginBottom: '16px' }}>
                      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: '20px', fontWeight: 700, color: '#2C2C2C', marginBottom: '12px' }}>
                        How Would You Like To Pay
                      </div>

                      <PaymentChoiceButtons
                        options={[
                          paymentOptions.ozow && { key: 'ozow', icon: OZOW_ICON },
                          paymentOptions.payflex.enabled && { key: 'payflex', label: 'Payflex', disabled: !payflexAvailableForAmount },
                        ].filter(Boolean)}
                        selected={paymentMethod}
                        onSelect={setPaymentMethod}
                      />

                      {paymentOptions.ozow && (
                        <p style={{ fontSize: '12px', color: '#7A6670', marginTop: '0', marginBottom: '6px', lineHeight: 1.6 }}>
                          Pay securely from your own banking app.
                        </p>
                      )}

                      {paymentOptions.payflex.enabled && (
                        <>
                          <p style={{ fontSize: '12px', color: '#7A6670', marginTop: '0', lineHeight: 1.6 }}>
                            {payflexAvailableForAmount
                              ? 'Pay in 4 interest-free instalments.'
                              : `Available for orders between R${paymentOptions.payflex.minimumAmount} and R${paymentOptions.payflex.maximumAmount}.`}
                          </p>
                          {paymentMethod === 'payflex' && (
                            <PayflexWidget
                              amount={orderTotal}
                              min={paymentOptions.payflex.minimumAmount}
                              max={paymentOptions.payflex.maximumAmount}
                            />
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {noWayToPay && (
                    <div
                      style={{
                        background: '#FDF0F3',
                        borderRadius: '12px',
                        padding: '16px 20px',
                        marginTop: '8px',
                        marginBottom: '20px',
                        border: '1px solid #F5DDE2',
                      }}
                    >
                      <p style={{ fontSize: '13px', color: '#2C2C2C', lineHeight: 1.7, margin: 0 }}>
                        Online payments are taking a short break. Please message us on{' '}
                        <a href={whatsAppHref(siteContent.contact.phone)} target="_blank" rel="noopener noreferrer" style={{ color: '#C47A8A', fontWeight: 600 }}>
                          WhatsApp at {localPhoneDisplay(siteContent.contact.phone)}
                        </a>
                        {' '}and we'll gladly help you place your order.
                      </p>
                    </div>
                  )}

                  {paymentMethod === 'ozow' && (
                    <div
                      style={{
                        background: '#FDF0F3',
                        borderRadius: '12px',
                        padding: '16px 20px',
                        marginTop: '8px',
                        marginBottom: '20px',
                        border: '1px solid #F5DDE2',
                      }}
                    >
                      <p style={{ fontSize: '13px', color: '#2C2C2C', lineHeight: 1.7, margin: 0 }}>
                        You'll be taken to Ozow to complete your payment securely from your own banking app. Please
                        don't close this page until you're redirected back to us.
                      </p>
                    </div>
                  )}

                  {paymentMethod === 'payflex' && (
                    <div
                      style={{
                        background: '#FDF0F3',
                        borderRadius: '12px',
                        padding: '16px 20px',
                        marginTop: '8px',
                        marginBottom: '20px',
                        border: '1px solid #F5DDE2',
                      }}
                    >
                      <p style={{ fontSize: '13px', color: '#2C2C2C', lineHeight: 1.7, margin: 0 }}>
                        You'll be taken to Payflex to set up your instalments. Please don't close this page until
                        you're redirected back to us.
                      </p>
                    </div>
                  )}

                  <div style={{ marginBottom: '16px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: '#7A6670', marginBottom: '4px' }}>
                      <span>Subtotal</span>
                      <span>R {cartTotal}</span>
                    </div>
                    {fulfilmentMethod === 'delivery' && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: '#7A6670', marginBottom: '4px' }}>
                        <span>Delivery fee</span>
                        <span>R {DELIVERY_FEE}</span>
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '15px', fontWeight: 700, color: '#2C2C2C', marginTop: '8px', paddingTop: '8px', borderTop: '1px solid #F5DDE2' }}>
                      <span>Total</span>
                      <span>R {orderTotal}</span>
                    </div>
                  </div>

                  {orderError && (
                    <div style={{
                      background: '#FDF0F3',
                      border: '1px solid #F5C0CC',
                      borderRadius: '10px',
                      padding: '12px 14px',
                      marginBottom: '16px',
                      fontSize: '13px',
                      color: '#A0566A',
                      lineHeight: 1.6,
                    }}>
                      {orderError}
                    </div>
                  )}

                  {!noWayToPay && (
                    <button
                      onClick={placeOrder}
                      disabled={!canPlaceOrder || paymentSubmitting}
                      style={{
                        width: '100%',
                        background: '#C47A8A',
                        color: 'white',
                        border: 'none',
                        borderRadius: '24px',
                        padding: '14px',
                        fontSize: '15px',
                        fontWeight: 700,
                        cursor: (!canPlaceOrder || paymentSubmitting) ? 'not-allowed' : 'pointer',
                        opacity: (!canPlaceOrder || paymentSubmitting) ? 0.5 : 1,
                      }}
                    >
                      {paymentSubmitting
                        ? (paymentMethod === 'payflex' ? 'Taking you to Payflex...' : 'Taking you to Ozow...')
                        : 'Place Order'}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </>
      )}

      {paymentResult && (() => {
        const order = paymentResult.order
        const status = !order ? 'error'
          : order.paymentStatus === 'paid' ? 'paid'
          : (order.paymentStatus === 'cancelled' || order.paymentStatus === 'failed') ? order.paymentStatus
          : order.paymentMethod === 'eft' ? 'eft'
          : 'pending'

        const otherProvider = order?.paymentMethod === 'ozow' ? 'payflex' : 'ozow'
        const otherProviderAvailable = !order ? false
          : otherProvider === 'ozow'
            ? paymentOptions.ozow
            : paymentOptions.payflex.enabled &&
              (paymentOptions.payflex.minimumAmount == null || order.total >= paymentOptions.payflex.minimumAmount) &&
              (paymentOptions.payflex.maximumAmount == null || order.total <= paymentOptions.payflex.maximumAmount)

        const btnPrimary = {
          background: '#C47A8A', color: 'white', border: 'none', borderRadius: '24px',
          padding: '12px 22px', fontSize: '14px', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
        }
        const btnSecondary = {
          background: 'white', color: '#C47A8A', border: '1px solid #C47A8A', borderRadius: '24px',
          padding: '12px 22px', fontSize: '14px', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
        }
        const heading = { fontFamily: "'Cormorant Garamond', serif", fontSize: '22px', fontWeight: 700, color: '#2C2C2C', marginBottom: '12px' }
        const body = { fontSize: '14px', color: '#7A6670', lineHeight: 1.7, marginBottom: '20px' }

        return (
          <div
            style={{
              position: 'fixed', inset: 0, background: 'rgba(44,44,44,0.5)',
              zIndex: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px',
            }}
          >
            <div style={{ background: '#FFFAF8', borderRadius: '16px', padding: '32px', maxWidth: '420px', width: '100%', boxShadow: '0 8px 32px rgba(44,44,44,0.2)' }}>
              {paymentResultLoading ? (
                <p style={{ fontSize: '14px', color: '#7A6670', textAlign: 'center', margin: 0 }}>
                  Just a moment while we check on your payment...
                </p>
              ) : status === 'paid' ? (
                <>
                  <div style={heading}>Thank you, your payment went through!</div>
                  <p style={body}>
                    Your order number is #{order.id}. Retha will be in touch about your delivery or pickup shortly.
                    We appreciate your support!
                  </p>
                  {order.items?.length > 0 && (
                    <div style={{ marginBottom: '20px' }}>
                      {order.items.map((item, idx) => (
                        <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: '#2C2C2C', padding: '6px 0', borderBottom: '1px solid #F5DDE2' }}>
                          <span>
                            {item.name}{item.optionName ? `, ${item.optionName}` : ''} x{item.qty}
                          </span>
                          <span>
                            {item.discountAmount > 0 ? (
                              <>
                                <span style={{ color: '#C4365B', fontWeight: 700 }}>R {(item.price * item.qty).toFixed(2)}</span>{' '}
                                <span style={{ textDecoration: 'line-through', color: '#9A8A8E' }}>
                                  R {(item.originalPrice * item.qty).toFixed(2)}
                                </span>
                              </>
                            ) : (
                              <>R {(item.price * item.qty).toFixed(2)}</>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <button onClick={closePaymentResult} style={btnPrimary}>Continue Shopping</button>
                </>
              ) : status === 'eft' ? (
                <>
                  <div style={heading}>No problem, let's pay by EFT</div>
                  <p style={body}>
                    Your order is still here and waiting for you. Please use HBH-{order?.id} as your payment
                    reference.
                  </p>
                  <div style={{ background: '#FDF0F3', borderRadius: '12px', padding: '16px 20px', marginBottom: '20px', border: '1px solid #F5DDE2' }}>
                    {businessDetails ? (
                      <>
                        <div style={{ fontSize: '13px', color: '#2C2C2C', lineHeight: 1.8 }}>Bank: {businessDetails.bankName}</div>
                        <div style={{ fontSize: '13px', color: '#2C2C2C', lineHeight: 1.8 }}>Account name: {businessDetails.accountName}</div>
                        <div style={{ fontSize: '13px', color: '#2C2C2C', lineHeight: 1.8 }}>Account number: {businessDetails.accountNumber}</div>
                        <p style={{ fontSize: '12px', color: '#7A6670', marginTop: '8px', marginBottom: 0, lineHeight: 1.6 }}>
                          Please send your proof of payment via WhatsApp to {businessDetails.proofOfPaymentNumber} after making payment.
                        </p>
                      </>
                    ) : businessDetailsFailed ? (
                      <p style={{ fontSize: '13px', color: '#2C2C2C', lineHeight: 1.6, margin: 0 }}>
                        We couldn't load our payment details. Please WhatsApp us on 082 685 5399.
                      </p>
                    ) : (
                      <p style={{ fontSize: '13px', color: '#9A8A8E', lineHeight: 1.6, margin: 0 }}>Loading payment details…</p>
                    )}
                  </div>
                  <button onClick={closePaymentResult} style={btnPrimary}>Continue Shopping</button>
                </>
              ) : status === 'pending' ? (
                <>
                  <div style={heading}>Your bank is still confirming the payment</div>
                  <p style={body}>
                    This usually only takes a moment. We'll keep checking for you, so please don't close this page
                    just yet. If you'd rather not wait, you're welcome to close this and we'll update your order as
                    soon as your bank confirms it.
                  </p>
                  <button onClick={closePaymentResult} style={btnSecondary}>Close</button>
                </>
              ) : (
                <>
                  <div style={heading}>
                    {status === 'error' ? "We couldn't find that payment" : "It looks like your payment didn't go through"}
                  </div>
                  <p style={body}>
                    Not to worry, your order is still here for you. Please don't hesitate to try paying again.
                  </p>
                  {order ? (
                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                      <button onClick={retryPayment} style={btnPrimary}>Try paying again</button>
                      {otherProviderAvailable && (
                        <button onClick={() => switchProvider(otherProvider)} style={btnSecondary}>
                          Try another way to pay
                        </button>
                      )}
                    </div>
                  ) : (
                    <button onClick={closePaymentResult} style={btnPrimary}>Close</button>
                  )}
                </>
              )}
            </div>
          </div>
        )
      })()}

      {lightbox && (
        <Lightbox
          items={lightbox.items}
          startIndex={lightbox.index}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  )
}

export default App
