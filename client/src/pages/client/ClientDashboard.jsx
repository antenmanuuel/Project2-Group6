import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import api from '../../api/client'
import { useAuth } from '../../auth/AuthContext'
import MaterialSwatch from '../../components/MaterialSwatch'
import { materials } from '../../data/materials'

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

const STATUS_META = {
  pending_review: { label: 'Pending review', pill: 'bg-sand text-ink' },
  quote_ready: { label: 'Quote ready', pill: 'bg-copper/15 text-copper' },
  accepted: { label: 'Accepted', pill: 'bg-emerald-50 text-emerald-800' },
  completed: { label: 'Completed', pill: 'bg-emerald-50 text-emerald-800' },
  declined: { label: 'Declined', pill: 'bg-red-50 text-red-700' },
}

function getSwatchForMaterial(label = '') {
  const lower = label.toLowerCase()
  const match = materials.find((m) => lower.includes(m.name.toLowerCase()))
  return match || materials[3] // defaults to Luxury vinyl plank swatch
}

function formatDate(value) {
  if (!value) return ''
  return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function ClientDashboard() {
  const { client, loading, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const [dashboard, setDashboard] = useState(null)
  const [activeTab, setActiveTab] = useState('projects')
  const [statusFilter, setStatusFilter] = useState('all')

  useEffect(() => {
    if (!client || client.role !== 'client') return
    api.get('/client/dashboard').then(({ data }) => setDashboard(data))
  }, [client])

  if (loading) return null
  if (!client) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (client.role === 'admin') return <Navigate to="/admin" replace />

  async function handleLogout() {
    await logout()
    navigate('/')
  }

  const stats = dashboard?.stats || {
    quotesToReview: 0,
    upcomingInstallations: 0,
    balanceDue: 0,
    completedProjects: 0,
  }
  const projects = dashboard?.projects || []
  const orders = dashboard?.orders || []
  const bills = dashboard?.bills || []

  const attentionItems = projects.filter((p) => p.status === 'quote_ready')
  const filteredProjects = projects.filter((p) => statusFilter === 'all' || p.status === statusFilter)

  return (
    <div className="min-h-screen bg-cream text-ink">
      {/* Top Bar */}
      <header className="border-b border-line bg-cream">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-8">
          <Link to="/" className="font-serif text-xl font-medium tracking-tight">
            Anna Johnson <span className="text-copper">Flooring</span>
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium text-ink hover:text-copper"
          >
            <span aria-hidden="true">↪</span> Log out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-8">
        {/* Welcome Header */}
        <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <p className="text-xs font-semibold tracking-[0.12em] text-copper uppercase">Client dashboard</p>
            <h1 className="mt-2 font-serif text-4xl font-medium tracking-tight">
              Welcome back, {client.firstName}
            </h1>
            <p className="mt-1 text-sm text-muted">Your home. Your projects.</p>
          </div>

          <Link
            to="/request-quote"
            className="inline-flex items-center justify-center rounded-md bg-espresso px-5 py-2.5 text-sm font-medium text-white hover:bg-espresso-dark"
          >
            + Request a quote
          </Link>
        </section>

        {/* 4 Summary Metrics */}
        <section className="mt-8 grid grid-cols-2 gap-6 border-y border-line py-6 lg:grid-cols-4">
          <div>
            <p className="text-xs text-muted sm:text-sm">📋 Quotes to review</p>
            <p className="mt-2 font-serif text-3xl font-medium">{stats.quotesToReview}</p>
          </div>
          <div>
            <p className="text-xs text-muted sm:text-sm">📅 Upcoming installations</p>
            <p className="mt-2 font-serif text-3xl font-medium">{stats.upcomingInstallations}</p>
          </div>
          <div>
            <p className="text-xs text-muted sm:text-sm">🧾 Balance due</p>
            <p className="mt-2 font-serif text-3xl font-medium">{money.format(stats.balanceDue)}</p>
          </div>
          <div>
            <p className="text-xs text-muted sm:text-sm">✓ Completed projects</p>
            <p className="mt-2 font-serif text-3xl font-medium">{stats.completedProjects}</p>
          </div>
        </section>

        {/* Needs Your Attention */}
        {attentionItems.length > 0 && (
          <section className="mt-10">
            <h2 className="font-serif text-2xl font-medium">Needs your attention</h2>
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              {attentionItems.map((item) => (
                <Link
                  key={item.id}
                  to={`/account/requests/${item.code}`}
                  className="flex items-center justify-between gap-4 rounded-xl border border-line bg-white/80 p-4 transition hover:border-espresso/40 hover:bg-white"
                >
                  <div className="flex items-center gap-4">
                    <div className="h-16 w-16 shrink-0 rounded-lg bg-gradient-to-br from-amber-900 via-stone-700 to-stone-900" />
                    <div>
                      <div className="text-xs text-muted">
                        Quote ready · {item.code}
                      </div>
                      <div className="mt-0.5 font-serif text-lg font-semibold text-ink">
                        {item.room}
                      </div>
                      <div className="mt-0.5 text-sm text-ink">
                        {item.amount !== null ? money.format(item.amount) : 'Pending'}
                      </div>
                    </div>
                  </div>
                  <span className="text-sm text-muted">↗</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Tabs Bar */}
        <div className="mt-10 flex gap-2 border-b border-line pb-4">
          {['projects', 'orders', 'bills'].map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`rounded-md px-4 py-2 text-sm font-medium capitalize ${
                activeTab === tab ? 'bg-sand text-ink' : 'text-muted hover:text-ink'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Projects Tab */}
        {activeTab === 'projects' && (
          <section className="mt-6">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-serif text-2xl font-medium">Your projects</h2>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-md border border-line bg-[#fffcf7] px-3.5 py-2 text-sm focus:border-copper focus:outline-none"
              >
                <option value="all">All projects</option>
                <option value="quote_ready">Quote ready</option>
                <option value="pending_review">Pending review</option>
                <option value="completed">Completed</option>
              </select>
            </div>

            {filteredProjects.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-line bg-[#fffcf7] p-8 text-center text-sm text-muted">
                No projects yet. Click <strong>+ Request a quote</strong> to get started.
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {filteredProjects.map((proj) => {
                  const swatch = getSwatchForMaterial(proj.material)
                  const badge = STATUS_META[proj.status] || STATUS_META.pending_review
                  return (
                    <div
                      key={proj.id}
                      className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-[#fffcf7] p-4"
                    >
                      <div className="flex items-center gap-4">
                        <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg">
                          <MaterialSwatch texture={swatch.texture} seed={proj.code} label={proj.material} />
                        </div>
                        <div>
                          <p className="text-xs text-muted">
                            {proj.code} · {proj.material} ({proj.totalSqFt} sq ft)
                          </p>
                          <p className="mt-0.5 font-semibold">{proj.room}</p>
                          <p className="mt-0.5 text-sm text-muted">
                            {proj.amount !== null ? money.format(proj.amount) : 'Awaiting estimate'}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1.5">
                        <span className={`rounded-full px-3 py-1 text-xs font-medium ${badge.pill}`}>
                          {badge.label}
                        </span>
                        <span className="text-xs text-muted">{formatDate(proj.createdAt)}</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        )}

        {/* Orders Tab */}
        {activeTab === 'orders' && (
          <section className="mt-6">
            <h2 className="font-serif text-2xl font-medium">Your orders</h2>
            {orders.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-line bg-[#fffcf7] p-8 text-center text-sm text-muted">
                No installation orders yet.
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {orders.map((order) => (
                  <div
                    key={order.id}
                    className="flex items-center justify-between rounded-xl border border-line bg-[#fffcf7] p-4"
                  >
                    <div>
                      <p className="text-xs text-muted">
                        {order.code} · Project {order.quoteCode}
                      </p>
                      <p className="mt-0.5 font-semibold">{order.room}</p>
                      <p className="mt-0.5 text-sm text-muted">
                        {order.material} ({order.totalSqFt} sq ft)
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 capitalize">
                        {order.status.replace('_', ' ')}
                      </span>
                      {order.scheduledDate && (
                        <p className="mt-1.5 text-xs text-muted">Install: {formatDate(order.scheduledDate)}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Bills Tab */}
        {activeTab === 'bills' && (
          <section className="mt-6">
            <h2 className="font-serif text-2xl font-medium">Bills &amp; invoices</h2>
            {bills.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-line bg-[#fffcf7] p-8 text-center text-sm text-muted">
                No bills issued yet.
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {bills.map((bill) => (
                  <div
                    key={bill.id}
                    className="flex items-center justify-between rounded-xl border border-line bg-[#fffcf7] p-4"
                  >
                    <div>
                      <p className="text-xs text-muted">
                        {bill.code} · Project {bill.quoteCode}
                      </p>
                      <p className="mt-0.5 font-semibold">{bill.room}</p>
                      <p className="mt-0.5 text-sm text-muted">{money.format(bill.amount)}</p>
                    </div>
                    <div className="text-right">
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-medium capitalize ${
                          bill.status === 'paid'
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-copper/15 text-copper'
                        }`}
                      >
                        {bill.status}
                      </span>
                      <p className="mt-1.5 text-xs text-muted">
                        {bill.paidAt ? `Paid ${formatDate(bill.paidAt)}` : 'Due upon completion'}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  )
}

export default ClientDashboard