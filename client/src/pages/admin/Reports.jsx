import { useEffect, useState } from 'react'
import api from '../../api/client'

// Anna's report dashboard. Everything comes from GET /api/admin/reports, which runs the 10 spec
// queries (sql.txt section 8) plus the monthly totals behind the sales chart.
// Which card shows which query: 1 Best customers, 2 Window shoppers, 3 Accepted quotes for the month,
// 4 Inactive clients, 5 Largest project, 6 Popular flooring, 7 Material cost analysis,
// 8 Overdue bills, 9 Problem customers, 10 Excellent customers.

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const moneyShort = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const number = (value) => Number(value).toLocaleString('en-US')
const sqft = (value) => `${number(value)} sq ft`
const date = (value) =>
  value ? new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'
const billCode = (id) => `B-${1000 + Number(id)}`
const orderCode = (id) => `O-${1000 + Number(id)}`
const requestCode = (id) => `R-${1000 + Number(id)}`

// Colors for the flooring share bar, in a fixed order (checked for color-blind readers).
// They're light on the cream card, so the legend always prints each name and share.
const SHARE_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac']
const OTHER_COLOR = '#b9ada0'

function monthKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
function monthLabel(key, style = 'long') {
  const [year, month] = key.split('-').map(Number)
  return new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: style, year: 'numeric' })
}
// The last 12 months, oldest first, as "YYYY-MM".
function lastTwelveMonths() {
  const today = new Date()
  return Array.from({ length: 12 }, (_, i) => monthKey(new Date(today.getFullYear(), today.getMonth() - 11 + i, 1)))
}

// ---------- Small icons for the headline cards ----------

const ICONS = {
  sales: 'M12 3v18M16.5 7.5c0-1.7-2-3-4.5-3s-4.5 1.3-4.5 3 2 2.6 4.5 3 4.5 1.3 4.5 3-2 3-4.5 3-4.5-1.3-4.5-3',
  overdue: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  problem: 'M12 9v4m0 4h.01M10.3 3.9 2.4 17.6A2 2 0 0 0 4.1 20.6h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z',
  excellent: 'm12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z',
}

function Icon({ name }) {
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sand text-espresso" aria-hidden="true">
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={ICONS[name]} />
      </svg>
    </span>
  )
}

// ---------- Building blocks ----------

function Card({ title, subtitle, className = '', children }) {
  return (
    <section className={`flex min-w-0 flex-col rounded-lg border border-line bg-cream p-5 sm:p-6 ${className}`}>
      <h2 className="font-serif text-xl font-medium">{title}</h2>
      {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
      <div className="mt-4 flex-1">{children}</div>
    </section>
  )
}

function Empty({ children = 'Nothing to show.' }) {
  return <p className="rounded-md border border-dashed border-line px-4 py-6 text-center text-sm text-muted">{children}</p>
}

function KpiCard({ icon, label, value, detail }) {
  return (
    <div className="flex items-start gap-4 rounded-lg border border-line bg-cream p-5">
      <Icon name={icon} />
      <div className="min-w-0">
        <p className="text-sm text-muted">{label}</p>
        <p className="mt-1 font-serif text-3xl font-medium">{value}</p>
        {detail && <p className="mt-0.5 text-xs text-muted">{detail}</p>}
      </div>
    </div>
  )
}

// Column chart of the last 12 months. Hover a column for its figures; click it to pick that month.
function SalesChart({ rows, selected, onSelect }) {
  const totals = new Map(rows.map((row) => [row.month, row]))
  const months = lastTwelveMonths().map((key) => ({
    key,
    total: Number(totals.get(key)?.total ?? 0),
    quotes: Number(totals.get(key)?.quotes ?? 0),
  }))
  const max = Math.max(...months.map((m) => m.total), 1)
  // Round the top of the scale up to a tidy number for the gridlines.
  const step = 10 ** Math.floor(Math.log10(max))
  const top = Math.ceil(max / step) * step
  const gridlines = [top, top / 2, 0]

  return (
    <div>
      <div className="relative h-56">
        {gridlines.map((value) => (
          <div key={value} className="absolute right-0 left-12 border-t border-line" style={{ bottom: `${(value / top) * 100}%` }}>
            <span className="absolute -top-2 -left-12 w-10 text-right text-[11px] text-muted">{moneyShort.format(value)}</span>
          </div>
        ))}
        <div className="absolute inset-0 left-12 flex items-end gap-1.5">
          {months.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => onSelect(m.key)}
              aria-label={`${monthLabel(m.key)}: ${money.format(m.total)} from ${m.quotes} accepted quotes`}
              className="group relative flex h-full flex-1 cursor-pointer items-end"
            >
              <span
                className={`w-full rounded-t ${m.key === selected ? 'bg-espresso' : 'bg-copper group-hover:bg-espresso/80'}`}
                style={{ height: `${(m.total / top) * 100}%`, minHeight: m.total > 0 ? 3 : 0 }}
              />
              <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-md bg-ink px-2.5 py-1.5 text-left text-xs whitespace-nowrap text-cream group-hover:block">
                <span className="block font-medium">{monthLabel(m.key)}</span>
                {money.format(m.total)} · {m.quotes} {m.quotes === 1 ? 'quote' : 'quotes'}
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="mt-2 ml-12 flex gap-1.5">
        {months.map((m) => (
          <span key={m.key} className={`flex-1 text-center text-[11px] ${m.key === selected ? 'font-semibold text-ink' : 'text-muted'}`}>
            {monthLabel(m.key, 'short').split(' ')[0]}
          </span>
        ))}
      </div>
    </div>
  )
}

// Horizontal bars, one per row, scaled to the largest value.
function BarList({ rows, label, value, format, detail }) {
  const max = Math.max(...rows.map((row) => Number(row[value])), 0)
  return (
    <ul className="space-y-3">
      {rows.map((row, index) => {
        const amount = Number(row[value])
        const width = max > 0 ? Math.max((amount / max) * 100, amount > 0 ? 1.5 : 0) : 0
        return (
          <li key={index} title={`${row[label]}: ${format(amount)}`}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate font-medium text-ink">{row[label]}</span>
              <span className="shrink-0 text-ink tabular-nums">{amount > 0 ? format(amount) : 'Not installed yet'}</span>
            </div>
            <div className="mt-1.5 h-2 rounded-full bg-sand">
              <div className="h-2 rounded-full bg-copper" style={{ width: `${width}%` }} />
            </div>
            {detail && <p className="mt-1 text-xs text-muted">{detail(row)}</p>}
          </li>
        )
      })}
    </ul>
  )
}

// One bar split into each product's share of installed square feet (top 5, the rest as "Other").
function ShareBar({ rows }) {
  const installed = rows.filter((row) => Number(row.installed_sqft) > 0)
  const total = installed.reduce((sum, row) => sum + Number(row.installed_sqft), 0)
  if (total === 0) return null
  const top = installed.slice(0, 5).map((row, i) => ({ name: row.name, value: Number(row.installed_sqft), color: SHARE_COLORS[i] }))
  const rest = installed.slice(5).reduce((sum, row) => sum + Number(row.installed_sqft), 0)
  const parts = rest > 0 ? [...top, { name: 'Other', value: rest, color: OTHER_COLOR }] : top
  const share = (value) => `${Math.round((value / total) * 100)}%`

  return (
    <div className="mb-5">
      <div className="flex h-4 gap-0.5 overflow-hidden rounded">
        {parts.map((part) => (
          <span
            key={part.name}
            title={`${part.name}: ${sqft(part.value)} (${share(part.value)})`}
            style={{ width: `${(part.value / total) * 100}%`, backgroundColor: part.color }}
          />
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-ink">
        {parts.map((part) => (
          <li key={part.name} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: part.color }} aria-hidden="true" />
            {part.name} <span className="text-muted">{share(part.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// A compact table. `columns` is a list of [heading, (row) => cell, align?].
function Table({ rows, columns }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-line text-xs text-muted">
            {columns.map(([heading, , align]) => (
              <th key={heading} className={`py-2 pr-4 font-medium whitespace-nowrap ${align === 'right' ? 'text-right' : ''}`}>
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className="border-b border-line last:border-b-0">
              {columns.map(([heading, cell, align]) => (
                <td key={heading} className={`py-2.5 pr-4 whitespace-nowrap ${align === 'right' ? 'text-right tabular-nums' : ''}`}>
                  {cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function StatusPill({ status }) {
  const disputed = status === 'disputed'
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${
        disputed ? 'border-red-200 bg-red-50 text-red-700' : 'border-amber-200 bg-amber-50 text-amber-900'
      }`}
    >
      <span aria-hidden="true">{disputed ? '!' : '●'}</span>
      {disputed ? 'Disputed' : 'Unpaid'}
    </span>
  )
}

// ---------- The page ----------

function Reports() {
  const [month, setMonth] = useState(() => monthKey(new Date()))
  const [data, setData] = useState(null)
  const [error, setError] = useState(false)

  // Runs every report; runs again when Anna picks another month.
  useEffect(() => {
    api
      .get('/admin/reports', { params: { month } })
      .then(({ data: reports }) => {
        setData(reports)
        setError(false)
      })
      .catch(() => setError(true))
  }, [month])

  const r = data
  const monthSales = r?.monthSales ?? []
  const overdue = r?.overdueBills ?? []
  const salesTotal = monthSales.reduce((sum, row) => sum + Number(row.quoted_amount || 0), 0)
  const overdueTotal = overdue.reduce((sum, row) => sum + Number(row.amount_due || 0), 0)

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-4xl font-medium">Reports</h1>
          <p className="mt-1 text-muted">Sales, customers, materials and billing at a glance.</p>
        </div>
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-muted">Month</span>
          <input
            type="month"
            value={month}
            onChange={(event) => event.target.value && setMonth(event.target.value)}
            className="rounded-md border border-line bg-white px-3 py-2 focus:border-copper focus:outline-none"
          />
        </label>
      </div>

      {error && (
        <p role="alert" className="mt-6 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Could not load the reports. Please refresh the page.
        </p>
      )}

      {r && (
        <>
          {/* Headline numbers */}
          <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              icon="sales"
              label={`Sales, ${monthLabel(month)}`}
              value={moneyShort.format(salesTotal)}
              detail={`${monthSales.length} accepted ${monthSales.length === 1 ? 'quote' : 'quotes'}`}
            />
            <KpiCard icon="overdue" label="Overdue bills" value={overdue.length} detail={`${moneyShort.format(overdueTotal)} owed`} />
            <KpiCard icon="problem" label="Problem customers" value={r.problemCustomers.length} detail="Repeatedly late payers" />
            <KpiCard icon="excellent" label="Excellent customers" value={r.excellentCustomers.length} detail="Always pay within 24 hours" />
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            {/* Sales */}
            <Card title="Sales by month" subtitle="Accepted quotes, last 12 months. Click a month to see its quotes below." className="lg:col-span-2">
              <SalesChart rows={r.salesByMonth} selected={month} onSelect={setMonth} />
            </Card>

            <Card title="Largest project" subtitle="Completed project(s) with the most square feet installed.">
              {r.largestProject.length === 0 ? (
                <Empty>No completed projects yet.</Empty>
              ) : (
                <div className="space-y-5">
                  {r.largestProject.map((row) => (
                    <div key={row.order_id}>
                      <p className="font-serif text-5xl font-medium">{number(row.total_sqft)}</p>
                      <p className="text-sm text-muted">square feet</p>
                      <dl className="mt-4 space-y-1.5 text-sm">
                        {[
                          ['Client', row.client_name],
                          ['Order', orderCode(row.order_id)],
                          ['Completed', date(row.completed_at)],
                          ['Total price', money.format(row.total_price)],
                        ].map(([term, value]) => (
                          <div key={term} className="flex justify-between gap-3 border-b border-line pb-1.5 last:border-b-0">
                            <dt className="text-muted">{term}</dt>
                            <dd>{value}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card
              title={`Accepted quotes, ${monthLabel(month)}`}
              subtitle={monthSales.length > 0 ? `${money.format(salesTotal)} in total` : undefined}
              className="lg:col-span-3"
            >
              {monthSales.length === 0 ? (
                <Empty>No quotes were accepted in {monthLabel(month)}.</Empty>
              ) : (
                <Table
                  rows={monthSales}
                  columns={[
                    ['Client', (row) => row.client_name],
                    ['Project', (row) => `${requestCode(row.quote_id)} · ${row.rooms ?? ''}`],
                    ['Accepted', (row) => date(row.accepted_at)],
                    ['Scheduled install', (row) => date(row.scheduled_date)],
                    ['Quoted amount', (row) => money.format(row.quoted_amount), 'right'],
                  ]}
                />
              )}
            </Card>

            {/* Customers and materials */}
            <Card title="Best customers" subtitle="Most paid on completed projects.">
              {r.bestCustomers.length === 0 ? (
                <Empty />
              ) : (
                <BarList
                  rows={r.bestCustomers}
                  label="client_name"
                  value="total_paid"
                  format={(amount) => money.format(amount)}
                  detail={(row) => `${row.completed_projects} completed ${row.completed_projects === 1 ? 'project' : 'projects'}`}
                />
              )}
            </Card>

            <Card title="Popular flooring" subtitle="Square feet installed per product." className="lg:col-span-2">
              {r.popularMaterials.length === 0 ? (
                <Empty>No products in the catalog.</Empty>
              ) : (
                <>
                  <ShareBar rows={r.popularMaterials} />
                  <BarList rows={r.popularMaterials} label="name" value="installed_sqft" format={sqft} />
                </>
              )}
            </Card>

            {/* Billing */}
            <Card
              title="Overdue bills"
              subtitle={overdue.length > 0 ? `Unpaid for more than 7 days · ${money.format(overdueTotal)} owed` : 'Unpaid for more than 7 days.'}
              className="lg:col-span-3"
            >
              {overdue.length === 0 ? (
                <Empty>No overdue bills.</Empty>
              ) : (
                <Table
                  rows={overdue}
                  columns={[
                    ['Client', (row) => row.client_name],
                    ['Bill', (row) => billCode(row.bill_id)],
                    ['Bill date', (row) => date(row.bill_date)],
                    ['Status', (row) => <StatusPill status={row.status} />],
                    ['Days outstanding', (row) => number(row.days_outstanding), 'right'],
                    ['Amount due', (row) => money.format(row.amount_due), 'right'],
                  ]}
                />
              )}
            </Card>

            <Card
              title="Material cost analysis"
              subtitle="Completed projects that used at least 10% more material than estimated."
              className="lg:col-span-3"
            >
              {r.materialOverrun.length === 0 ? (
                <Empty>No projects went over their material estimate.</Empty>
              ) : (
                <Table
                  rows={r.materialOverrun}
                  columns={[
                    ['Client', (row) => row.client_name],
                    ['Order', (row) => orderCode(row.order_id)],
                    ['Product', (row) => row.products],
                    ['Estimated', (row) => sqft(row.estimated_sqft), 'right'],
                    ['Used', (row) => sqft(row.used_sqft), 'right'],
                    ['Over', (row) => `+${row.pct_over}%`, 'right'],
                    ['Additional cost', (row) => money.format(row.extra_cost), 'right'],
                  ]}
                />
              )}
            </Card>
          </div>

          {/* Customer lists */}
          <h2 className="mt-10 font-serif text-2xl font-medium">Customer lists</h2>
          <div className="mt-4 grid gap-6 lg:grid-cols-2">
            <Card title="Problem customers" subtitle="2+ overdue bills, never paid within 7 days of becoming overdue.">
              {r.problemCustomers.length === 0 ? (
                <Empty />
              ) : (
                <Table
                  rows={r.problemCustomers}
                  columns={[
                    ['Client', (row) => row.client_name],
                    ['Email', (row) => row.email],
                    ['Overdue bills', (row) => row.overdue_bills, 'right'],
                    ['Still unpaid', (row) => row.still_unpaid, 'right'],
                  ]}
                />
              )}
            </Card>

            <Card title="Excellent customers" subtitle="Paid every bill within 24 hours.">
              {r.excellentCustomers.length === 0 ? (
                <Empty />
              ) : (
                <Table
                  rows={r.excellentCustomers}
                  columns={[
                    ['Client', (row) => row.client_name],
                    ['Bills', (row) => row.bills, 'right'],
                    ['Total paid', (row) => money.format(row.total_paid), 'right'],
                    ['Avg. time to pay', (row) => `${row.avg_hours_to_pay} h`, 'right'],
                  ]}
                />
              )}
            </Card>

            <Card title="Window shoppers" subtitle="3+ requests, never accepted a quote.">
              {r.windowShoppers.length === 0 ? (
                <Empty />
              ) : (
                <Table
                  rows={r.windowShoppers}
                  columns={[
                    ['Client', (row) => row.client_name],
                    ['Email', (row) => row.email],
                    ['Requests', (row) => row.requests, 'right'],
                    ['Last request', (row) => date(row.last_request), 'right'],
                  ]}
                />
              )}
            </Card>

            <Card title="Inactive clients" subtitle="Registered, never submitted a request.">
              {r.inactiveClients.length === 0 ? (
                <Empty />
              ) : (
                <Table
                  rows={r.inactiveClients}
                  columns={[
                    ['Client', (row) => row.client_name],
                    ['Email', (row) => row.email],
                    ['Registered', (row) => date(row.registered), 'right'],
                  ]}
                />
              )}
            </Card>
          </div>
        </>
      )}
    </>
  )
}

export default Reports
