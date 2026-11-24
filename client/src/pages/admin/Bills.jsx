import { useEffect, useState } from 'react'
import api from '../../api/client'

const STATUS_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'unpaid', label: 'Unpaid' },
  { key: 'disputed', label: 'Disputed' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'paid', label: 'Paid' },
]

const STATUS_LABELS = {
  unpaid: 'Unpaid',
  disputed: 'Disputed',
  paid: 'Paid',
}

const STATUS_STYLES = {
  unpaid: 'bg-sand text-ink border-line',
  disputed: 'bg-red-50 text-red-700 border-red-200',
  paid: 'bg-emerald-50 text-emerald-800 border-emerald-200',
}

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export default function Bills() {
  const [bills, setBills] = useState([])
  const [filter, setFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  // Reply modal state
  const [replyTarget, setReplyTarget] = useState(null)
  const [replyNote, setReplyNote] = useState('')

  // Revise / credit modal state
  const [reviseTarget, setReviseTarget] = useState(null)
  const [reviseAmount, setReviseAmount] = useState('')
  const [reviseNote, setReviseNote] = useState('')

  async function fetchBills() {
    setLoading(true)
    setError('')
    try {
      const { data } = await api.get('/admin/bills')
      setBills(Array.isArray(data) ? data : [])
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load bills.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchBills()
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

  async function handleReplySubmit(e) {
    e.preventDefault()
    if (!replyTarget || !replyNote.trim()) return
    setSaving(true)
    setError('')
    try {
      await api.post(`/admin/bills/${replyTarget.bill_id}/reply`, {
        note: replyNote.trim(),
      })
      setReplyTarget(null)
      setReplyNote('')
      await fetchBills()
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to post reply.')
    } finally {
      setSaving(false)
    }
  }

  function openReviseModal(bill) {
    setReviseTarget(bill)
    setReviseAmount(String(bill.amount ?? ''))
    setReviseNote('')
  }

  async function handleReviseSubmit(e) {
    e.preventDefault()
    if (!reviseTarget) return
    setSaving(true)
    setError('')
    try {
      await api.post(`/admin/bills/${reviseTarget.bill_id}/revise`, {
        amount: Number(reviseAmount),
        note: reviseNote.trim() || null,
      })
      setReviseTarget(null)
      setReviseAmount('')
      setReviseNote('')
      await fetchBills()
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to revise bill.')
    } finally {
      setSaving(false)
    }
  }

  async function handleSimulateClient(bill, nextStatus) {
    let note = ''
    if (nextStatus === 'disputed') {
      const input = window.prompt(
        `Enter dispute reason for ${bill.bill_code} (${bill.client_name}):`,
        'The additional labor charge was never approved.',
      )
      if (input === null) return
      note = input.trim()
    } else if (!window.confirm(`Mark ${bill.bill_code} (${money.format(bill.amount)}) as paid?`)) {
      return
    }

    setSaving(true)
    setError('')
    try {
      await api.patch(`/admin/bills/${bill.bill_id}/status`, {
        status: nextStatus,
        note: note || undefined,
      })
      await fetchBills()
    } catch (err) {
      setError(err.response?.data?.error || 'Could not update bill status.')
    } finally {
      setSaving(false)
    }
  }

  const visibleBills = bills.filter((b) => {
    if (filter === 'all') return true
    if (filter === 'overdue') return Boolean(b.is_overdue)
    return b.status === filter
  })

  return (
    <div className="p-8 md:p-10">
      {/* Header */}
      <div className="mb-6">
        <h1 className="font-serif text-3xl font-semibold text-ink">Bills & payments</h1>
        <p className="mt-1 text-sm text-muted">
          Every bill version and reply is kept in the history.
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
          Loading bills...
        </div>
      ) : visibleBills.length === 0 ? (
        <div className="rounded-xl border border-line bg-white/75 p-8 text-center text-sm text-muted">
          No bills found.
        </div>
      ) : (
        <div className="space-y-5">
          {visibleBills.map((bill) => {
            const badgeClass = STATUS_STYLES[bill.status] || 'bg-sand text-ink border-line'
            return (
              <div
                key={bill.bill_id}
                className="rounded-xl border border-line bg-white/75 p-6 shadow-xs"
              >
                {/* Top Row: Code + Client + Status | Total Amount */}
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="font-serif text-xl font-semibold text-ink">
                        {bill.bill_code} · {bill.client_name}
                      </h2>
                      <span
                        className={`rounded-full border px-3 py-0.5 text-xs font-medium ${badgeClass}`}
                      >
                        {STATUS_LABELS[bill.status] || bill.status}
                      </span>
                      {bill.is_overdue && (
                        <span className="rounded-full border border-red-200 bg-red-50 px-3 py-0.5 text-xs font-medium text-red-700">
                          Overdue
                        </span>
                      )}
                    </div>

                    <p className="mt-1 text-sm text-muted">
                      {[
                        bill.order_code ? `Order ${bill.order_code}` : null,
                        `issued ${formatDate(bill.created_at)}`,
                        bill.status === 'paid'
                          ? `paid ${formatDate(bill.paid_at)}`
                          : `${bill.days_outstanding} ${bill.days_outstanding === 1 ? 'day' : 'days'} outstanding`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>

                  <div className="text-right">
                    <div className="font-serif text-2xl font-semibold text-ink">
                      {money.format(Number(bill.amount || 0))}
                    </div>

                    {bill.status !== 'paid' && (
                      <div className="mt-2.5 flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setReplyTarget(bill)
                            setReplyNote('')
                          }}
                          className="cursor-pointer rounded-md border border-line bg-white px-3.5 py-1.5 text-xs font-medium text-ink transition hover:bg-sand/50"
                        >
                          Reply
                        </button>
                        <button
                          type="button"
                          onClick={() => openReviseModal(bill)}
                          className="cursor-pointer rounded-md border border-line bg-white px-3.5 py-1.5 text-xs font-medium text-ink transition hover:bg-sand/50"
                        >
                          Revise bill / credit
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* History Timeline */}
                <div className="mt-5 space-y-2 border-l-2 border-line pl-4 text-sm">
                  {(bill.timeline || []).map((ev) => {
                    let heading = ''
                    if (ev.event_type === 'issued') {
                      heading = `Bill issued v${ev.version_number || 1} — ${money.format(Number(ev.amount || 0))}`
                    } else if (ev.event_type === 'revised') {
                      heading = `Revised bill v${ev.version_number || 2} — ${money.format(Number(ev.amount || 0))}`
                    } else if (ev.event_type === 'disputed') {
                      heading = 'Client disputed'
                    } else if (ev.event_type === 'paid') {
                      heading = `Client paid — ${money.format(Number(ev.amount || 0))}`
                    } else {
                      heading = `${ev.actor_name || 'Admin'} replied`
                    }

                    return (
                      <div key={ev.event_id} className="leading-relaxed">
                        <span className="font-medium text-ink">{heading}</span>{' '}
                        <span className="text-muted">
                          {formatDate(ev.created_at)}
                          {ev.note ? ` · “${ev.note}”` : ''}
                        </span>
                      </div>
                    )
                  })}
                </div>

                {/* Simulate Client Box */}
                {bill.status !== 'paid' && (
                  <div className="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-line bg-cream/60 px-4 py-3 text-xs text-muted">
                    <span>Simulate client:</span>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSimulateClient(bill, 'paid')}
                      className="cursor-pointer rounded-md border border-line bg-white px-3 py-1.5 font-medium text-ink transition hover:bg-sand/50 disabled:opacity-50"
                    >
                      Pay bill
                    </button>
                    {bill.status !== 'disputed' && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleSimulateClient(bill, 'disputed')}
                        className="cursor-pointer rounded-md border border-line bg-white px-3 py-1.5 font-medium text-ink transition hover:bg-sand/50 disabled:opacity-50"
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

      {/* Admin Reply Modal */}
      {replyTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4">
          <div className="w-full max-w-md rounded-xl border border-line bg-cream p-6 shadow-xl">
            <h2 className="mb-1 font-serif text-xl font-semibold text-ink">
              Reply — {replyTarget.bill_code}
            </h2>
            <p className="mb-4 text-xs text-muted">Client: {replyTarget.client_name}</p>

            <form onSubmit={handleReplySubmit} className="space-y-4 text-sm">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Message *</label>
                <textarea
                  rows={3}
                  required
                  value={replyNote}
                  onChange={(e) => setReplyNote(e.target.value)}
                  placeholder="Write a message for the client..."
                  className="w-full rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReplyTarget(null)}
                  className="cursor-pointer rounded-md border border-line bg-cream px-4 py-2 font-medium text-ink hover:bg-sand"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="cursor-pointer rounded-md bg-espresso px-4 py-2 font-medium text-cream hover:bg-espresso-dark disabled:opacity-50"
                >
                  {saving ? 'Sending...' : 'Send reply'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Revise Bill / Credit Modal */}
      {reviseTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4">
          <div className="w-full max-w-md rounded-xl border border-line bg-cream p-6 shadow-xl">
            <h2 className="mb-1 font-serif text-xl font-semibold text-ink">
              Revise bill / apply credit — {reviseTarget.bill_code}
            </h2>
            <p className="mb-4 text-xs text-muted">
              Current amount: {money.format(Number(reviseTarget.amount || 0))} ·{' '}
              {reviseTarget.client_name}
            </p>

            <form onSubmit={handleReviseSubmit} className="space-y-4 text-sm">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  New Bill Total ($) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={reviseAmount}
                  onChange={(e) => setReviseAmount(e.target.value)}
                  className="w-full rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  Reason / Credit Note
                </label>
                <input
                  type="text"
                  value={reviseNote}
                  onChange={(e) => setReviseNote(e.target.value)}
                  placeholder="e.g., Credited $350 for unapproved extra labor."
                  className="w-full rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviseTarget(null)}
                  className="cursor-pointer rounded-md border border-line bg-cream px-4 py-2 font-medium text-ink hover:bg-sand"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="cursor-pointer rounded-md bg-espresso px-4 py-2 font-medium text-cream hover:bg-espresso-dark disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Issue revised bill'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}