import { useEffect, useState } from 'react'
import api from '../../api/client'
import ActionDialog from '../../components/ActionDialog'
import CompleteOrderDialog from './CompleteOrderDialog'

const STATUS_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'scheduled', label: 'Scheduled' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'completed', label: 'Completed' },
  { key: 'canceled', label: 'Canceled' },
]

const STATUS_LABELS = {
  scheduled: 'Scheduled',
  in_progress: 'In Progress',
  completed: 'Completed',
  canceled: 'Canceled',
}

const STATUS_STYLES = {
  scheduled: 'bg-sand text-ink border-line',
  in_progress: 'bg-amber-100/80 text-amber-900 border-amber-200',
  completed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  canceled: 'bg-sand/70 text-muted border-line',
}

const BILL_STYLES = {
  unpaid: 'bg-amber-100/80 text-amber-900 border-amber-200',
  paid: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  disputed: 'bg-red-50 text-red-700 border-red-200',
}

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export default function Orders() {
  const [orders, setOrders] = useState([])
  const [filter, setFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [updatingId, setUpdatingId] = useState(null)
  const [cancelTarget, setCancelTarget] = useState(null) // order waiting for the "Cancel order?" dialog
  const [completeTarget, setCompleteTarget] = useState(null) // order waiting for the "Mark complete" dialog
  const [startTarget, setStartTarget] = useState(null) // order waiting for the "Start installation" dialog

  async function fetchOrders() {
    setLoading(true)
    setError('')
    try {
      const { data } = await api.get('/admin/orders')
      setOrders(Array.isArray(data) ? data : [])
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load installation orders.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchOrders()
  }, [])

  function formatDate(val) {
    if (!val) return '—'
    const d = new Date(val)
    if (Number.isNaN(d.getTime())) return val
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  }

  // `details` carries the dates, material, notes and bill amount Anna entered in the dialog.
  async function updateOrderStatus(order, nextStatus, details = {}) {
    setUpdatingId(order.order_id)
    setError('')
    try {
      await api.patch(`/admin/orders/${order.order_id}/status`, { status: nextStatus, ...details })
      setCancelTarget(null)
      setCompleteTarget(null)
      setStartTarget(null)
      await fetchOrders()
    } catch (err) {
      setError(err.response?.data?.error || 'Could not update order status.')
    } finally {
      setUpdatingId(null)
    }
  }

  const visibleOrders =
    filter === 'all' ? orders : orders.filter((o) => o.status === filter)

  return (
    <div className="p-8 md:p-10">
      {/* Header */}
      <div className="mb-6">
        <h1 className="font-serif text-3xl font-semibold text-ink">Orders & installation</h1>
        <p className="mt-1 text-sm text-muted">
          Created automatically when a client accepts a quote.
        </p>
      </div>

      {/* Status Filter Pills */}
      <div className="mb-6 flex flex-wrap gap-2">
        {STATUS_FILTERS.map(({ key, label }) => {
          const isActive = filter === key
          return (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`cursor-pointer rounded-full px-4 py-1.5 text-xs font-medium transition ${
                isActive ? 'bg-espresso text-cream' : 'bg-sand/80 text-ink hover:bg-sand'
              }`}
            >
              {label}
            </button>
          )
        })}
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-line bg-white/75 p-8 text-center text-sm text-muted">
          Loading orders...
        </div>
      ) : visibleOrders.length === 0 ? (
        <div className="rounded-xl border border-line bg-white/75 p-8 text-center text-sm text-muted">
          No installation orders found.
        </div>
      ) : (
        <div className="space-y-4">
          {visibleOrders.map((order) => {
            const totalSqft = Number(order.total_sqft || 0)
            const estWithWaste = Math.round(totalSqft * (1 + Number(order.waste_pct ?? 10) / 100))
            const badgeClass = STATUS_STYLES[order.status] || 'bg-sand text-ink border-line'
            const scheduleLabel =
              order.scheduled_window ||
              (order.scheduled_date ? formatDate(order.scheduled_date) : null)

            return (
              <div
                key={order.order_id}
                className="flex flex-wrap items-center justify-between gap-6 rounded-xl border border-line bg-white/75 p-6 shadow-xs"
              >
                {/* Left Details */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <h2 className="font-serif text-xl font-semibold text-ink">
                      {order.order_code} · {order.client_name}
                    </h2>
                    <span
                      className={`rounded-full border px-3 py-0.5 text-xs font-medium ${badgeClass}`}
                    >
                      {STATUS_LABELS[order.status] || order.status}
                    </span>
                  </div>

                  <p className="text-sm text-muted">
                    {[
                      `Accepted ${formatDate(order.accepted_at)}`,
                      totalSqft > 0 ? `${totalSqft} sq ft` : null,
                      order.agreed_amount != null
                        ? `agreed ${money.format(Number(order.agreed_amount))}`
                        : null,
                      scheduleLabel ? `scheduled ${scheduleLabel}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>

                  {order.materials && (
                    <p className="text-sm text-muted">
                      {order.materials}: est. {estWithWaste} sq ft
                      {order.used_sqft != null ? ` · used ${Number(order.used_sqft)} sq ft` : ''}
                    </p>
                  )}

                  {(order.started_at || order.completed_at) && (
                    <p className="text-xs text-muted">
                      {[
                        order.started_at ? `Installed ${formatDate(order.started_at)}` : null,
                        order.completed_at ? `completed ${formatDate(order.completed_at)}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {order.completion_notes && (
                    <p className="text-xs text-muted">Notes: “{order.completion_notes}”</p>
                  )}
                </div>

                {/* Right Action Buttons / Bill Badge */}
                <div className="flex flex-wrap items-center gap-2">
                  {order.status === 'scheduled' && (
                    <>
                      <button
                        type="button"
                        disabled={updatingId === order.order_id}
                        onClick={() => {
                          const now = new Date()
                          const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
                          setStartTarget({ order, today })
                        }}
                        className="cursor-pointer rounded-md border border-line bg-white px-3.5 py-2 text-xs font-medium text-ink transition hover:bg-sand/50 disabled:opacity-50"
                      >
                        Start installation
                      </button>
                      <button
                        type="button"
                        disabled={updatingId === order.order_id}
                        onClick={() => setCompleteTarget(order)}
                        className="cursor-pointer rounded-md bg-espresso px-3.5 py-2 text-xs font-medium text-cream transition hover:bg-espresso-dark disabled:opacity-50"
                      >
                        Mark complete
                      </button>
                      <button
                        type="button"
                        disabled={updatingId === order.order_id}
                        onClick={() => setCancelTarget(order)}
                        className="cursor-pointer rounded-md border border-red-200 bg-white px-3.5 py-2 text-xs font-medium text-red-700 transition hover:bg-red-50 disabled:opacity-50"
                      >
                        Cancel
                      </button>
                    </>
                  )}

                  {order.status === 'in_progress' && (
                    <>
                      <button
                        type="button"
                        disabled={updatingId === order.order_id}
                        onClick={() => setCompleteTarget(order)}
                        className="cursor-pointer rounded-md bg-espresso px-3.5 py-2 text-xs font-medium text-cream transition hover:bg-espresso-dark disabled:opacity-50"
                      >
                        Mark complete
                      </button>
                      <button
                        type="button"
                        disabled={updatingId === order.order_id}
                        onClick={() => setCancelTarget(order)}
                        className="cursor-pointer rounded-md border border-red-200 bg-white px-3.5 py-2 text-xs font-medium text-red-700 transition hover:bg-red-50 disabled:opacity-50"
                      >
                        Cancel
                      </button>
                    </>
                  )}

                  {order.status === 'completed' && order.bill_code && (
                    <div className="flex items-center gap-2 text-xs text-muted">
                      <span>Bill {order.bill_code} ·</span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 font-medium capitalize ${
                          BILL_STYLES[order.bill_status] || 'bg-sand text-ink border-line'
                        }`}
                      >
                        {order.bill_status}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {completeTarget && (
        <CompleteOrderDialog
          order={completeTarget}
          busy={updatingId === completeTarget.order_id}
          onConfirm={(details) => updateOrderStatus(completeTarget, 'completed', details)}
          onCancel={() => setCompleteTarget(null)}
        />
      )}

      {startTarget && (
        <ActionDialog
          title={`Start ${startTarget.order.order_code}?`}
          message={`Record the day installation started for ${startTarget.order.client_name}.`}
          inputLabel="Actual installation date"
          inputType="date"
          defaultValue={startTarget.today}
          confirmLabel="Start installation"
          busy={updatingId === startTarget.order.order_id}
          onConfirm={(installedOn) => updateOrderStatus(startTarget.order, 'in_progress', { installed_on: installedOn })}
          onCancel={() => setStartTarget(null)}
        />
      )}

      {cancelTarget && (
        <ActionDialog
          title={`Cancel ${cancelTarget.order_code}?`}
          message={`The installation for ${cancelTarget.client_name} will be canceled.`}
          confirmLabel="Cancel order"
          danger
          busy={updatingId === cancelTarget.order_id}
          onConfirm={() => updateOrderStatus(cancelTarget, 'canceled')}
          onCancel={() => setCancelTarget(null)}
        />
      )}
    </div>
  )
}