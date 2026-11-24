import { useEffect, useState } from 'react'

const API_URL = '/api/admin/quotes'

const STATUS_LABELS = {
  pending_review: 'Pending review',
  quote_ready: 'Quoted',
  accepted: 'Accepted',
  completed: 'Completed',
  declined: 'Declined',
}

const STATUS_STYLES = {
  pending_review: 'bg-amber-100/80 text-amber-900 border-amber-200',
  quote_ready: 'bg-sand text-ink border-line',
  accepted: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  completed: 'bg-sand text-muted border-line',
  declined: 'bg-red-50 text-red-700 border-red-200',
}

export default function Quotes() {
  const [quotes, setQuotes] = useState([])
  const [showClosed, setShowClosed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Modal state for sending a new/revised quote
  const [activeQuote, setActiveQuote] = useState(null)
  const [note, setNote] = useState('')
  const [estimatedWindow, setEstimatedWindow] = useState('')
  const [items, setItems] = useState([{ description: '', amount: '' }])
  const [saving, setSaving] = useState(false)

  async function fetchQuotes() {
    setLoading(true)
    setError('')
    try {
      const res = await fetch(API_URL, { credentials: 'include' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || `Error ${res.status}: Failed to fetch quotes`)
      }
      setQuotes(Array.isArray(data) ? data : [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchQuotes()
  }, [])

  function formatDate(dateVal) {
    if (!dateVal) return ''
    const d = new Date(dateVal)
    if (Number.isNaN(d.getTime())) return dateVal
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  }

  function formatCurrency(val) {
    if (val === null || val === undefined || val === '') return '—'
    const num = Number(val)
    if (Number.isNaN(num)) return val
    return num.toLocaleString('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
    })
  }

  function openQuoteModal(quote) {
    setActiveQuote(quote)
    setNote('')
    setEstimatedWindow('')
    // Pre-fill line items from the latest admin version if one exists
    const lastAdminVersion = [...(quote.timeline || [])]
      .reverse()
      .find((v) => v.sender_role === 'admin')
    if (lastAdminVersion && lastAdminVersion.items?.length > 0) {
      setItems(
        lastAdminVersion.items.map((i) => ({
          description: i.description,
          amount: String(i.amount),
        })),
      )
      setEstimatedWindow(lastAdminVersion.estimated_window || '')
    } else {
      setItems([{ description: '', amount: '' }])
    }
  }

  function handleItemChange(index, field, value) {
    setItems((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item)),
    )
  }

  function addItemRow() {
    setItems((prev) => [...prev, { description: '', amount: '' }])
  }

  function removeItemRow(index) {
    setItems((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== index) : prev))
  }

  async function handleSendQuote(e) {
    e.preventDefault()
    if (!activeQuote) return
    setSaving(true)
    setError('')

    const validItems = items.filter((i) => i.description.trim() && i.amount !== '')
    try {
      const res = await fetch(`${API_URL}/${activeQuote.quote_id}/versions`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          note: note.trim() || null,
          estimated_window: estimatedWindow.trim() || null,
          items: validItems,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || `Error ${res.status}: Failed to send quote`)
      }
      setActiveQuote(null)
      await fetchQuotes()
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const visibleQuotes = showClosed
    ? quotes
    : quotes.filter((q) => !['accepted', 'completed', 'declined'].includes(q.status))

  const modalTotal = items.reduce((sum, i) => sum + (Number(i.amount) || 0), 0)

  return (
    <div className="p-8 md:p-10">
      {/* Header */}
      <div className="mb-7 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-ink">Quotes & negotiation</h1>
          <p className="mt-1 text-sm text-muted">
            Every quote version and client reply is kept.
          </p>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-sm text-muted select-none">
          <input
            type="checkbox"
            checked={showClosed}
            onChange={(e) => setShowClosed(e.target.checked)}
            className="h-4 w-4 rounded border-line accent-espresso"
          />
          Show accepted & closed
        </label>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-line bg-white/75 p-8 text-center text-sm text-muted">
          Loading quotes...
        </div>
      ) : visibleQuotes.length === 0 ? (
        <div className="rounded-xl border border-line bg-white/75 p-8 text-center text-sm text-muted">
          No open quotes found.
        </div>
      ) : (
        <div className="space-y-6">
          {visibleQuotes.map((q) => {
            const badgeClass = STATUS_STYLES[q.status] || 'bg-sand text-ink border-line'
            const hasVersions = q.timeline && q.timeline.length > 0

            return (
              <div
                key={q.quote_id}
                className="rounded-xl border border-line bg-white/75 p-6 shadow-xs"
              >
                {/* Card Header */}
                <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <h2 className="font-serif text-xl font-semibold text-ink">
                      {q.request_code} · {q.client_name}
                    </h2>
                    <span
                      className={`rounded-full border px-3 py-0.5 text-xs font-medium ${badgeClass}`}
                    >
                      {STATUS_LABELS[q.status] || q.status}
                    </span>
                  </div>

                  <div className="text-sm text-muted">
                    {q.quoted_amount != null && (
                      <>
                        Latest:{' '}
                        <span className="font-semibold text-ink">
                          {formatCurrency(q.quoted_amount)}
                        </span>
                        {' · '}
                      </>
                    )}
                    budget {formatCurrency(q.budget)}
                  </div>
                </div>

                {/* Card Body: Timeline + Action Button */}
                <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_auto]">
                  {/* Timeline */}
                  <div className="relative space-y-6 pl-6 before:absolute before:top-2 before:bottom-2 before:left-[5px] before:w-[1.5px] before:bg-line">
                    {!hasVersions ? (
                      <div className="relative text-sm text-muted">
                        <span className="absolute top-1.5 -left-6 h-3 w-3 rounded-full bg-amber-600" />
                        Awaiting initial quote from admin.
                      </div>
                    ) : (
                      q.timeline.map((v) => {
                        const isAdmin = v.sender_role === 'admin'
                        return (
                          <div key={v.version_id} className="relative">
                            <span
                              className={`absolute top-1.5 -left-6 h-3 w-3 rounded-full ${
                                isAdmin ? 'bg-espresso' : 'bg-amber-600'
                              }`}
                            />

                            <div className="text-sm">
                              <span className="font-semibold text-ink">
                                {isAdmin ? `Quote v${v.version_number}` : 'Counterproposal'}
                              </span>{' '}
                              <span className="text-muted">
                                {v.sender_name} · {formatDate(v.created_at)}
                              </span>
                            </div>

                            {v.note && (
                              <p className="mt-1 text-sm text-muted">“{v.note}”</p>
                            )}

                            {isAdmin && v.items && v.items.length > 0 && (
                              <div className="mt-3 max-w-xl rounded-lg bg-sand/55 p-4 text-sm">
                                <div className="space-y-1.5">
                                  {v.items.map((item) => (
                                    <div
                                      key={item.item_id}
                                      className="flex items-baseline justify-between gap-4 text-muted"
                                    >
                                      <span>{item.description}</span>
                                      <span className="whitespace-nowrap text-ink">
                                        {formatCurrency(item.amount)}
                                      </span>
                                    </div>
                                  ))}
                                </div>

                                <div className="mt-3 flex items-baseline justify-between border-t border-line pt-2.5 font-semibold text-ink">
                                  <span>
                                    Total
                                    {v.estimated_window ? ` · ${v.estimated_window}` : ''}
                                  </span>
                                  <span>{formatCurrency(v.total_amount)}</span>
                                </div>
                              </div>
                            )}
                          </div>
                        )
                      })
                    )}
                  </div>

                  {/* Action Column */}
                  <div className="flex flex-col items-start lg:items-end">
                    <button
                      onClick={() => openQuoteModal(q)}
                      className="cursor-pointer rounded-md bg-espresso px-5 py-2.5 text-sm font-medium text-cream transition hover:bg-espresso-dark"
                    >
                      {hasVersions ? 'Send revised quote' : 'Send quote'}
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Send / Revise Quote Modal */}
      {activeQuote && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-line bg-cream p-6 shadow-xl">
            <h2 className="mb-1 font-serif text-xl font-semibold text-ink">
              {activeQuote.timeline?.length > 0 ? 'Send revised quote' : 'Send quote'} —{' '}
              {activeQuote.request_code}
            </h2>
            <p className="mb-4 text-xs text-muted">
              Client: {activeQuote.client_name} · Budget: {formatCurrency(activeQuote.budget)}
            </p>

            <form onSubmit={handleSendQuote} className="space-y-4 text-sm">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  Message / Revision Note (optional)
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g., Revised with standard straight-pattern installation to fit your budget."
                  className="w-full rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  Estimated Installation Window (optional)
                </label>
                <input
                  type="text"
                  value={estimatedWindow}
                  onChange={(e) => setEstimatedWindow(e.target.value)}
                  placeholder="e.g., Week of Nov 25, 2026"
                  className="w-full rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none"
                />
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-medium text-muted">Line Items *</label>
                  <button
                    type="button"
                    onClick={addItemRow}
                    className="cursor-pointer text-xs font-medium text-espresso hover:underline"
                  >
                    + Add line item
                  </button>
                </div>

                <div className="space-y-2">
                  {items.map((item, idx) => (
                    <div key={idx} className="flex gap-2">
                      <input
                        type="text"
                        required
                        value={item.description}
                        onChange={(e) => handleItemChange(idx, 'description', e.target.value)}
                        placeholder='e.g., Porcelain tile 12" × 24" — 275 sq ft (10% waste)'
                        className="flex-1 rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none"
                      />
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        value={item.amount}
                        onChange={(e) => handleItemChange(idx, 'amount', e.target.value)}
                        placeholder="0.00"
                        className="w-28 rounded-md border border-line bg-white px-3 py-2 text-right text-ink focus:border-espresso focus:outline-none"
                      />
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeItemRow(idx)}
                          className="cursor-pointer rounded-md border border-line px-2.5 text-xs text-muted hover:bg-sand"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="mt-3 flex justify-between border-t border-line pt-2 font-semibold text-ink">
                  <span>Calculated Total</span>
                  <span>{formatCurrency(modalTotal)}</span>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveQuote(null)}
                  className="cursor-pointer rounded-md border border-line bg-cream px-4 py-2 font-medium text-ink hover:bg-sand"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="cursor-pointer rounded-md bg-espresso px-4 py-2 font-medium text-cream hover:bg-espresso-dark disabled:opacity-50"
                >
                  {saving ? 'Sending...' : 'Send quote'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}