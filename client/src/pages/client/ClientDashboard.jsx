import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import api from '../../api/client'
import { useAuth } from '../../auth/AuthContext'
import Icon from '../../components/Icon'
import ActionDialog from '../../components/ActionDialog'
import PayBillDialog from './PayBillDialog'

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

const BILL_STATUS = {
  unpaid: { label: 'Unpaid', pill: 'bg-copper/15 text-copper' },
  disputed: { label: 'Disputed', pill: 'bg-red-50 text-red-700' },
  paid: { label: 'Paid', pill: 'bg-emerald-50 text-emerald-800' },
}

// One line of a bill's history, e.g. "Anna revised the bill to $4,500.00".
function describeBillEvent(event) {
  const amount = event.amount !== null ? money.format(event.amount) : ''
  if (event.type === 'issued') return `Bill issued for ${amount}`
  if (event.type === 'revised') return `Anna revised the bill to ${amount}`
  if (event.type === 'reply') return event.by === 'admin' ? 'Anna replied' : 'You replied'
  if (event.type === 'disputed') return 'You disputed this bill'
  if (event.type === 'paid') return `You paid ${amount}`
  return event.type
}

const STATUS_META = {
  pending_review: { label: 'Pending review', pill: 'bg-sand text-ink' },
  quote_ready: { label: 'Quote ready', pill: 'bg-copper/15 text-copper' },
  accepted: { label: 'Accepted', pill: 'bg-emerald-50 text-emerald-800' },
  completed: { label: 'Completed', pill: 'bg-emerald-50 text-emerald-800' },
  declined: { label: 'Declined', pill: 'bg-red-50 text-red-700' },
  rejected: { label: 'Rejected by Anna', pill: 'bg-red-50 text-red-700' },
}


function formatDate(value) {
  if (!value) return ''
  return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

// Photo of the project's floor from the catalog; a plain tile when the product has no photo.
function FloorThumb({ src, className }) {
  return src ? (
    <img src={src} alt="" className={`${className} shrink-0 rounded-lg object-cover`} />
  ) : (
    <div className={`${className} shrink-0 rounded-lg border border-line bg-sand`} />
  )
}

function ClientDashboard() {
  const { client, loading, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const [dashboard, setDashboard] = useState(null)
  const [activeTab, setActiveTab] = useState('projects')
  const [statusFilter, setStatusFilter] = useState('all')
  const [billAction, setBillAction] = useState(null) // { bill, type: 'pay' | 'dispute' } while a dialog is open
  const [billError, setBillError] = useState('')
  const [billSaving, setBillSaving] = useState(false)

  useEffect(() => {
    if (!client || client.role !== 'client') return
    api.get('/client/dashboard').then(({ data }) => setDashboard(data))
  }, [client])

  async function submitBillAction(note) {
    const { bill, type } = billAction
    setBillSaving(true)
    setBillError('')
    try {
      await api.post(`/client/bills/${bill.id}/${type}`, { note })
      setBillAction(null)
      const { data } = await api.get('/client/dashboard')
      setDashboard(data)
    } catch (err) {
      setBillError(err.response?.data?.error || 'Something went wrong. Please try again.')
      setBillAction(null)
    } finally {
      setBillSaving(false)
    }
  }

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
  const billsDue = bills.filter((b) => b.status === 'unpaid')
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
            className="inline-flex cursor-pointer items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium text-ink hover:text-copper"
          >
            <Icon name="logout" />
            Log out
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
            className="inline-flex items-center justify-center gap-2 rounded-md bg-espresso px-5 py-2.5 text-sm font-medium text-white hover:bg-espresso-dark"
          >
            <Icon name="plus" />
            Request a quote
          </Link>
        </section>

        {/* 4 Summary Metrics */}
        <section className="mt-8 grid grid-cols-2 gap-6 border-y border-line py-6 lg:grid-cols-4">
          <div>
            <p className="flex items-center gap-1.5 text-xs text-muted sm:text-sm">
              <Icon name="quote" className="h-4 w-4 text-copper" />
              Quotes to review
            </p>
            <p className="mt-2 font-serif text-3xl font-medium">{stats.quotesToReview}</p>
          </div>
          <div>
            <p className="flex items-center gap-1.5 text-xs text-muted sm:text-sm">
              <Icon name="calendar" className="h-4 w-4 text-copper" />
              Upcoming installations
            </p>
            <p className="mt-2 font-serif text-3xl font-medium">{stats.upcomingInstallations}</p>
          </div>
          <div>
            <p className="flex items-center gap-1.5 text-xs text-muted sm:text-sm">
              <Icon name="receipt" className="h-4 w-4 text-copper" />
              Balance due
            </p>
            <p className="mt-2 font-serif text-3xl font-medium">{money.format(stats.balanceDue)}</p>
          </div>
          <div>
            <p className="flex items-center gap-1.5 text-xs text-muted sm:text-sm">
              <Icon name="done" className="h-4 w-4 text-copper" />
              Completed projects
            </p>
            <p className="mt-2 font-serif text-3xl font-medium">{stats.completedProjects}</p>
          </div>
        </section>

        {/* Needs Your Attention */}
        {(attentionItems.length > 0 || billsDue.length > 0) && (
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
                    <FloorThumb src={item.image} className="h-16 w-16" />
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
                  <span className="flex shrink-0 items-center gap-1 text-sm font-medium text-espresso">
                    Review quote
                    <Icon name="arrow" className="h-3.5 w-3.5" />
                  </span>
                </Link>
              ))}
              {billsDue.map((bill) => (
                <button
                  key={`bill-${bill.id}`}
                  type="button"
                  onClick={() => setActiveTab('bills')}
                  className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-line bg-white/80 p-4 text-left transition hover:border-espresso/40 hover:bg-white"
                >
                  <div>
                    <div className="text-xs text-muted">Bill due · {bill.code}</div>
                    <div className="mt-0.5 font-serif text-lg font-semibold text-ink">Project {bill.quoteCode}</div>
                    <div className="mt-0.5 text-sm text-ink">{money.format(bill.amount)}</div>
                  </div>
                  <span className="flex shrink-0 items-center gap-1 text-sm font-medium text-espresso">
                    Pay bill
                    <Icon name="arrow" className="h-3.5 w-3.5" />
                  </span>
                </button>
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
                No projects yet. Click <strong>Request a quote</strong> to get started.
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {filteredProjects.map((proj) => {
                  const badge = STATUS_META[proj.status] || STATUS_META.pending_review
                  return (
                    <Link
                      key={proj.id}
                      to={`/account/requests/${proj.code}`}
                      className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-[#fffcf7] p-4 transition hover:border-espresso/40"
                    >
                      <div className="flex items-center gap-4">
                        <FloorThumb src={proj.image} className="h-14 w-14" />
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
                    </Link>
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
            {billError && (
              <p role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                {billError}
              </p>
            )}
            {bills.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-line bg-[#fffcf7] p-8 text-center text-sm text-muted">
                No bills issued yet.
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {bills.map((bill) => {
                  const status = BILL_STATUS[bill.status] || BILL_STATUS.unpaid
                  return (
                    <div key={bill.id} className="rounded-xl border border-line bg-[#fffcf7] p-4">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                          <p className="text-xs text-muted">
                            {bill.code} · Project {bill.quoteCode}
                          </p>
                          <p className="mt-0.5 font-semibold">{bill.room}</p>
                          <p className="mt-0.5 font-serif text-2xl font-medium">{money.format(bill.amount)}</p>
                        </div>
                        <div className="text-right">
                          <span className={`rounded-full px-3 py-1 text-xs font-medium ${status.pill}`}>
                            {status.label}
                          </span>
                          <p className="mt-1.5 text-xs text-muted">
                            {bill.status === 'paid' && `Paid ${formatDate(bill.paidAt)}${bill.card ? ` · ${bill.card}` : ''}`}
                            {bill.status === 'unpaid' && 'Due now'}
                            {bill.status === 'disputed' && 'Waiting for Anna to respond'}
                          </p>
                        </div>
                      </div>

                      {bill.history.length > 0 && (
                        <ul className="mt-4 space-y-1.5 border-l-2 border-line pl-3 text-sm">
                          {bill.history.map((event, index) => (
                            <li key={index}>
                              <span className="font-medium text-ink">{describeBillEvent(event)}</span>
                              <span className="text-muted"> · {formatDate(event.at)}</span>
                              {event.note && <span className="text-muted"> · “{event.note}”</span>}
                            </li>
                          ))}
                        </ul>
                      )}

                      {bill.status === 'paid' && (
                        <a
                          href={`/api/client/bills/${bill.id}/receipt`}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-4 inline-block rounded-md border border-line bg-white px-4 py-2 text-sm font-medium text-ink hover:bg-sand/50"
                        >
                          View receipt (PDF)
                        </a>
                      )}

                      {bill.status !== 'paid' && (
                        <div className="mt-4 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setBillAction({ bill, type: 'pay' })}
                            className="cursor-pointer rounded-md bg-espresso px-4 py-2 text-sm font-medium text-cream hover:bg-espresso-dark"
                          >
                            Pay bill
                          </button>
                          {bill.status === 'unpaid' && (
                            <button
                              type="button"
                              onClick={() => setBillAction({ bill, type: 'dispute' })}
                              className="cursor-pointer rounded-md border border-line bg-white px-4 py-2 text-sm font-medium text-ink hover:bg-sand/50"
                            >
                              Dispute
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        )}

        {billAction?.type === 'pay' && (
          <PayBillDialog
            bill={billAction.bill}
            onPaid={async () => {
              setBillAction(null)
              const { data } = await api.get('/client/dashboard')
              setDashboard(data)
            }}
            onCancel={() => setBillAction(null)}
          />
        )}
        {billAction?.type === 'dispute' && (
          <ActionDialog
            title={`Dispute ${billAction.bill.code}`}
            message="Tell Anna what looks wrong. She can reply or send a revised bill."
            inputLabel="Reason"
            confirmLabel="Send dispute"
            busy={billSaving}
            onConfirm={(note) => submitBillAction(note)}
            onCancel={() => setBillAction(null)}
          />
        )}
      </main>
    </div>
  )
}

export default ClientDashboard