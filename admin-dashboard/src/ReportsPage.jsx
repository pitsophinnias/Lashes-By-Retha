import { useState, useEffect } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts'

// Self-contained - mounted from both the owner dashboard (App.jsx, at
// /reports) and the sysadmin dashboard (SysAdminDashboard.jsx, at
// /sysadmin/reports), which don't share a CSS file or a fetch helper, so
// this defines its own of each rather than depending on whichever shell
// happens to be hosting it. `role` decides whether Regenerate shows
// (sysadmin only - owner can view but never regenerate, enforced again on
// the backend regardless).
const API = import.meta.env.VITE_API_URL || 'http://localhost:3002'
const getHeaders = () => ({
  'Content-Type': 'application/json',
  Authorization: `Bearer ${localStorage.getItem('hbh_token')}`,
})

const fmtR = (n) => `R ${Number(n || 0).toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const fmtInt = (n) => Number(n || 0).toLocaleString('en-ZA')

const TABS = [
  { value: 'live', label: 'This Month So Far' },
  { value: 'month', label: 'Monthly' },
  { value: 'quarter', label: 'Quarterly' },
  { value: 'year', label: 'Yearly' },
]

function DeltaBadge({ deltaPct, label }) {
  if (deltaPct === null || deltaPct === undefined) return null
  const sign = deltaPct >= 0 ? '+' : ''
  return (
    <span className={`rpt-delta ${deltaPct >= 0 ? 'rpt-delta-up' : 'rpt-delta-down'}`}>
      {sign}{deltaPct.toFixed(0)}% vs {label}
    </span>
  )
}

function StatTile({ label, value, deltas, deltaKey }) {
  return (
    <div className="rpt-stat-tile">
      <div className="rpt-stat-value">{value}</div>
      <div className="rpt-stat-label">{label}</div>
      {deltas && (
        <div className="rpt-stat-deltas">
          {deltas.previous && <DeltaBadge deltaPct={deltas.previous.deltaPct[deltaKey]} label="last period" />}
          {deltas.lastYear && <DeltaBadge deltaPct={deltas.lastYear.deltaPct[deltaKey]} label="last year" />}
        </div>
      )}
    </div>
  )
}

function Section({ title, children }) {
  return (
    <div className="rpt-panel">
      <div className="rpt-panel-heading">{title}</div>
      <div className="rpt-panel-body">{children}</div>
    </div>
  )
}

function SimpleTable({ columns, rows, emptyText }) {
  if (!rows || rows.length === 0) {
    return <div className="rpt-empty">{emptyText || 'Nothing to show for this period.'}</div>
  }
  return (
    <div className="rpt-table-wrap">
      <table className="rpt-table">
        <thead>
          <tr>{columns.map((c) => <th key={c.key} style={c.align === 'right' ? { textAlign: 'right' } : undefined}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {columns.map((c) => (
                <td key={c.key} style={c.align === 'right' ? { textAlign: 'right' } : undefined}>{c.render ? c.render(row) : row[c.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function ReportsPage({ role }) {
  const initial = new URLSearchParams(window.location.search)
  const [tab, setTab] = useState(initial.get('reportTab') || 'live')
  const [periodKey, setPeriodKey] = useState(initial.get('reportKey') || '')
  const [periods, setPeriods] = useState([])
  const [report, setReport] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [regenerating, setRegenerating] = useState(false)

  // Keeps the current tab/period in the URL, same replaceState pattern the
  // rest of the admin dashboard uses for its own per-page tabs/filters.
  useEffect(() => {
    const url = new URL(window.location.href)
    url.searchParams.set('reportTab', tab)
    if (periodKey) url.searchParams.set('reportKey', periodKey)
    else url.searchParams.delete('reportKey')
    window.history.replaceState(null, '', url.pathname + url.search)
  }, [tab, periodKey])

  useEffect(() => {
    if (tab === 'live') { setPeriods([]); return }
    let cancelled = false
    fetch(`${API}/api/admin/reports?type=${tab}`, { headers: getHeaders() })
      .then((r) => r.json())
      .then((list) => {
        if (cancelled || !Array.isArray(list)) return
        setPeriods(list)
        setPeriodKey((prev) => (list.some((p) => p.periodKey === prev) ? prev : (list[0]?.periodKey || '')))
      })
      .catch(() => { if (!cancelled) setPeriods([]) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab])

  useEffect(() => {
    if (tab !== 'live' && !periodKey) { setReport(null); return }
    let cancelled = false
    setLoading(true)
    setError('')
    const url = tab === 'live' ? `${API}/api/admin/reports/live/current-month` : `${API}/api/admin/reports/${tab}/${periodKey}`
    fetch(url, { headers: getHeaders() })
      .then(async (r) => {
        const data = await r.json()
        if (!r.ok) throw new Error(data.error || 'Failed to load report')
        if (!cancelled) setReport(data)
      })
      .catch((err) => { if (!cancelled) setError(err.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [tab, periodKey])

  const handleRegenerate = async () => {
    if (!report) return
    if (!window.confirm(`Regenerate the ${report.label} report? This recalculates it from current data and overwrites the saved version.`)) return
    setRegenerating(true)
    try {
      const res = await fetch(`${API}/api/admin/reports/${tab}/${periodKey}/regenerate`, { method: 'POST', headers: getHeaders() })
      const data = await res.json()
      if (res.ok) setReport(data)
      else setError(data.error || 'Failed to regenerate report')
    } finally {
      setRegenerating(false)
    }
  }

  const handleDownloadCsv = async () => {
    const res = await fetch(`${API}/api/admin/reports/${tab}/${periodKey}/csv`, { headers: getHeaders() })
    if (!res.ok) return
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `report-${tab}-${periodKey}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const canRegenerate = role === 'sysadmin' && tab !== 'live'
  const deltas = report?.comparisons

  return (
    <div className="rpt-root">
      <style>{`
        .rpt-root { font-family: 'Lato', sans-serif; color: #2C1A20; }
        .rpt-tabs { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 16px; }
        .rpt-tab { border: 1px solid #EDD5DB; background: #FFFFFF; color: #8C5A6A; border-radius: 20px;
          padding: 8px 16px; font-size: 13px; font-weight: 600; cursor: pointer; }
        .rpt-tab-active { background: #C47A8A; color: #FFFFFF; border-color: #C47A8A; }
        .rpt-toolbar { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 20px; }
        .rpt-select { padding: 8px 10px; border: 1px solid #EDD5DB; border-radius: 8px; font-size: 13px; color: #2C1A20; background: #FFFFFF; }
        .rpt-btn { padding: 8px 14px; border-radius: 8px; border: 1px solid #C47A8A; background: #FFFFFF;
          color: #C47A8A; font-size: 13px; font-weight: 600; cursor: pointer; }
        .rpt-btn:disabled { opacity: 0.5; cursor: default; }
        .rpt-btn-primary { background: #C47A8A; color: #FFFFFF; }
        .rpt-btn-danger { border-color: #9E5A6A; color: #9E5A6A; }
        .rpt-notes { font-size: 12px; color: #9A8A8E; margin-bottom: 18px; }
        .rpt-notes div { margin-bottom: 4px; }
        .rpt-stat-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 14px; margin-bottom: 20px; }
        .rpt-stat-tile { background: #FFFFFF; border: 1px solid #F7F0F2; border-radius: 12px; padding: 16px; }
        .rpt-stat-value { font-size: 20px; font-weight: 700; color: #2C1A20; }
        .rpt-stat-label { font-size: 11px; color: #9A8A8E; text-transform: uppercase; letter-spacing: 0.6px; margin-top: 4px; }
        .rpt-stat-deltas { display: flex; flex-direction: column; gap: 2px; margin-top: 8px; }
        .rpt-delta { font-size: 11px; font-weight: 700; }
        .rpt-delta-up { color: #2E7D32; }
        .rpt-delta-down { color: #C47A8A; }
        .rpt-panel { background: #FFFFFF; border-radius: 12px; border: 1px solid #F7F0F2; margin-bottom: 20px; overflow: hidden; }
        .rpt-panel-heading { background: #C47A8A; color: #FFFFFF; padding: 12px 18px; font-size: 14px; font-weight: 700; }
        .rpt-panel-body { padding: 16px 18px; }
        .rpt-subheading { font-size: 12px; font-weight: 700; color: #8C5A6A; text-transform: uppercase; letter-spacing: 0.6px; margin: 16px 0 8px; }
        .rpt-subheading:first-child { margin-top: 0; }
        .rpt-table-wrap { overflow-x: auto; margin-bottom: 4px; }
        .rpt-table { width: 100%; border-collapse: collapse; font-size: 13px; min-width: 320px; }
        .rpt-table th { text-align: left; color: #9A8A8E; font-weight: 600; font-size: 11px; text-transform: uppercase;
          padding: 6px 10px; border-bottom: 1px solid #F7F0F2; white-space: nowrap; }
        .rpt-table td { padding: 8px 10px; border-bottom: 1px solid #F7F0F2; white-space: nowrap; }
        .rpt-empty { color: #AAAAAA; font-size: 13px; padding: 10px 0; }
        .rpt-error { color: #C47A8A; font-size: 13px; padding: 12px 0; }
        .rpt-print-header { display: none; }
        @media print {
          .rpt-toolbar, .rpt-tabs { display: none !important; }
          .rpt-print-header { display: block !important; margin-bottom: 16px; }
          .rpt-panel { border: none; break-inside: avoid; }
          .rpt-panel-heading { background: #FFFFFF !important; color: #2C1A20 !important; border-bottom: 2px solid #C47A8A; }
        }
        @media (max-width: 560px) {
          .rpt-stat-grid { grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); }
        }
      `}</style>

      <div className="rpt-print-header">
        <div style={{ fontSize: 18, fontWeight: 700 }}>Lashes By Retha - Business Report</div>
        {report && <div style={{ fontSize: 13, color: '#9A8A8E' }}>{report.label} - generated {new Date().toLocaleDateString('en-ZA')}</div>}
      </div>

      <div className="rpt-tabs">
        {TABS.map((t) => (
          <button key={t.value} type="button" className={`rpt-tab ${tab === t.value ? 'rpt-tab-active' : ''}`}
            onClick={() => { setTab(t.value); setPeriodKey('') }}>
            {t.label}
          </button>
        ))}
      </div>

      <div className="rpt-toolbar">
        {tab !== 'live' && (
          <select className="rpt-select" value={periodKey} onChange={(e) => setPeriodKey(e.target.value)} disabled={periods.length === 0}>
            {periods.length === 0 && <option value="">No reports yet</option>}
            {periods.map((p) => <option key={p.periodKey} value={p.periodKey}>{p.label}</option>)}
          </select>
        )}
        {report && (
          <>
            <button type="button" className="rpt-btn" onClick={handleDownloadCsv} disabled={tab === 'live'}>Download CSV</button>
            <button type="button" className="rpt-btn" onClick={() => window.print()}>Download PDF</button>
            {canRegenerate && (
              <button type="button" className="rpt-btn rpt-btn-danger" onClick={handleRegenerate} disabled={regenerating}>
                {regenerating ? 'Regenerating...' : 'Regenerate'}
              </button>
            )}
          </>
        )}
      </div>

      {tab !== 'live' && periods.length === 0 && !loading && (
        <div className="rpt-empty">No {tab}ly reports have been generated yet - one appears automatically once a period ends.</div>
      )}
      {loading && <div className="rpt-empty">Loading report...</div>}
      {error && <div className="rpt-error">{error}</div>}

      {report && !loading && (
        <>
          <div className="rpt-notes">
            {report.live && <div style={{ fontWeight: 700 }}>This month is still in progress - these figures are not final.</div>}
            {report.notes.map((n, i) => <div key={i}>{n}</div>)}
          </div>

          <div className="rpt-stat-grid">
            <StatTile label="Total Money In" value={fmtR(report.summary.totalIn)} deltas={deltas} deltaKey="totalIn" />
            <StatTile label="Shop Revenue" value={fmtR(report.summary.shopRevenue)} deltas={deltas} deltaKey="shopRevenue" />
            <StatTile label="Pre-order Money In" value={fmtR(report.summary.preorderIn)} />
            <StatTile label="Training Money In" value={fmtR(report.summary.trainingIn)} />
          </div>

          {report.monthlyBreakdown && (
            <Section title="Money In By Month">
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={report.monthlyBreakdown} margin={{ top: 4, right: 0, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EDD5DB" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#5A4A50', fontWeight: 600 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#5A4A50', fontWeight: 600 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ border: '1px solid #E8E8E8', borderRadius: 8, fontSize: 12 }}
                    formatter={(value) => [fmtR(value), 'Total in']} />
                  <Bar dataKey="totalIn" fill="#C47A8A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </Section>
          )}

          <Section title="Shop">
            <div className="rpt-stat-grid">
              <StatTile label="Revenue" value={fmtR(report.shop.revenue)} deltas={deltas} deltaKey="shopRevenue" />
              <StatTile label="Paid Orders" value={fmtInt(report.shop.paidOrders)} deltas={deltas} deltaKey="paidOrders" />
              <StatTile label="Average Order Value" value={fmtR(report.shop.avgOrderValue)} deltas={deltas} deltaKey="avgOrderValue" />
              <StatTile label="Delivery Fees Collected" value={fmtR(report.shop.deliveryFeesCollected)} />
              <StatTile label="Discounts Given" value={fmtR(report.shop.discountsGiven)} />
              <StatTile label="Delivery / Pickup" value={`${fmtInt(report.shop.fulfilment.delivery)} / ${fmtInt(report.shop.fulfilment.pickup)}`} />
            </div>

            <div className="rpt-subheading">Top Products</div>
            <SimpleTable
              columns={[
                { key: 'name', label: 'Product' },
                { key: 'units', label: 'Units', align: 'right' },
                { key: 'revenue', label: 'Revenue', align: 'right', render: (r) => fmtR(r.revenue) },
              ]}
              rows={report.shop.topProducts}
            />

            <div className="rpt-subheading">Sales By Category</div>
            {report.shop.byCategory.length > 0 && (
              <ResponsiveContainer width="100%" height={Math.max(120, report.shop.byCategory.length * 36)}>
                <BarChart data={report.shop.byCategory} layout="vertical" margin={{ top: 4, right: 20, left: 10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EDD5DB" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 10, fill: '#5A4A50' }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11, fill: '#5A4A50', fontWeight: 600 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ border: '1px solid #E8E8E8', borderRadius: 8, fontSize: 12 }} formatter={(value) => [fmtR(value), 'Revenue']} />
                  <Bar dataKey="revenue" fill="#C47A8A" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
            {report.shop.byCategory.length === 0 && <div className="rpt-empty">No paid orders this period.</div>}

            {report.shop.byLength.length > 0 && (
              <>
                <div className="rpt-subheading">Best-Selling Lengths</div>
                <SimpleTable
                  columns={[{ key: 'lengthMm', label: 'Length (mm)' }, { key: 'units', label: 'Units', align: 'right' }, { key: 'revenue', label: 'Revenue', align: 'right', render: (r) => fmtR(r.revenue) }]}
                  rows={report.shop.byLength}
                />
              </>
            )}
            {report.shop.byCurl.length > 0 && (
              <>
                <div className="rpt-subheading">Best-Selling Curls</div>
                <SimpleTable
                  columns={[{ key: 'curl', label: 'Curl' }, { key: 'units', label: 'Units', align: 'right' }, { key: 'revenue', label: 'Revenue', align: 'right', render: (r) => fmtR(r.revenue) }]}
                  rows={report.shop.byCurl}
                />
              </>
            )}
            {report.shop.byOption.length > 0 && (
              <>
                <div className="rpt-subheading">Best-Selling Options</div>
                <SimpleTable
                  columns={[{ key: 'optionName', label: 'Option' }, { key: 'units', label: 'Units', align: 'right' }, { key: 'revenue', label: 'Revenue', align: 'right', render: (r) => fmtR(r.revenue) }]}
                  rows={report.shop.byOption}
                />
              </>
            )}
          </Section>

          <Section title="Payments">
            <div className="rpt-subheading">Revenue By Provider</div>
            <SimpleTable
              columns={[
                { key: 'provider', label: 'Provider' },
                { key: 'amount', label: 'Amount', align: 'right', render: (r) => fmtR(r.amount) },
                { key: 'count', label: 'Orders', align: 'right' },
              ]}
              rows={Object.entries(report.payments.byProvider).map(([provider, v]) => ({ provider, ...v }))}
            />
            <div className="rpt-subheading">Failed / Cancelled Attempts</div>
            <SimpleTable
              columns={[{ key: 'provider', label: 'Provider' }, { key: 'failed', label: 'Failed', align: 'right' }, { key: 'cancelled', label: 'Cancelled', align: 'right' }]}
              rows={Object.entries(report.payments.attempts).map(([provider, v]) => ({ provider, ...v }))}
            />
            <div className="rpt-stat-grid" style={{ marginTop: 14 }}>
              <StatTile label="Refunds" value={`${fmtInt(report.payments.refunds.count)} (${fmtR(report.payments.refunds.amount)})`} />
            </div>
          </Section>

          <Section title="Pre-orders">
            <div className="rpt-stat-grid">
              <StatTile label="Deposits Received" value={fmtR(report.preorders.depositsReceived.amount)} deltas={deltas} deltaKey="preorderDepositsReceived" />
              <StatTile label="Balances Received" value={fmtR(report.preorders.balancesReceived.amount)} deltas={deltas} deltaKey="preorderBalancesReceived" />
              <StatTile label="Outstanding At Period End" value={fmtR(report.preorders.outstandingAtPeriodEnd)} />
            </div>
            <SimpleTable
              columns={[
                { key: 'label', label: 'Status' },
                { key: 'count', label: 'Count', align: 'right' },
              ]}
              rows={Object.entries(report.preorders.counts).map(([label, count]) => ({ label, count }))}
            />
          </Section>

          <Section title="Lash Training">
            <div className="rpt-subheading">New Enrolments</div>
            <SimpleTable
              columns={[{ key: 'courseName', label: 'Course' }, { key: 'count', label: 'Enrolments', align: 'right' }]}
              rows={report.training.newEnrolments}
            />
            <div className="rpt-stat-grid" style={{ marginTop: 14 }}>
              <StatTile label="Tuition Online (Ozow)" value={fmtR(report.training.tuitionReceived.online.ozow)} />
              <StatTile label="Tuition Online (Payflex)" value={fmtR(report.training.tuitionReceived.online.payflex)} />
              <StatTile label="Tuition Manual (Cash/EFT)" value={fmtR(report.training.tuitionReceived.manual)} />
              <StatTile label="Outstanding At Period End" value={fmtR(report.training.outstandingAtPeriodEnd)} />
              <StatTile label="Finished" value={fmtInt(report.training.finished)} />
              <StatTile label="Certificates On Hold" value={fmtInt(report.training.certificatesOnHold)} />
            </div>
          </Section>

          <Section title="Stock">
            <div className="rpt-stat-grid">
              <StatTile label="Units Sold" value={fmtInt(report.stock.unitsSold)} />
              <StatTile label="Units Restocked" value={fmtInt(report.stock.restocked)} />
              <StatTile label="Adjustments" value={`${fmtInt(report.stock.adjustments.count)} (net ${report.stock.adjustments.netChange >= 0 ? '+' : ''}${report.stock.adjustments.netChange})`} />
              <StatTile label="Out Of Stock At Period End" value={fmtInt(report.stock.outOfStockAtPeriodEnd)} />
              <StatTile label="Low Stock At Period End" value={fmtInt(report.stock.lowStockAtPeriodEnd)} />
            </div>
          </Section>

          <Section title="Customers">
            <div className="rpt-stat-grid">
              <StatTile label="Unique Customers" value={fmtInt(report.customers.unique)} deltas={deltas} deltaKey="uniqueCustomers" />
              <StatTile label="New" value={fmtInt(report.customers.new)} />
              <StatTile label="Returning" value={fmtInt(report.customers.returning)} />
            </div>
          </Section>
        </>
      )}
    </div>
  )
}
