import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import QuoteBreakdown from '../../components/QuoteBreakdown'
import { LINE_TYPES, subtotals } from '../../quoteLines'

const API_URL = '/api/admin/quotes'

const STATUS_LABELS = {
  pending_review: 'Pending review',
  quote_ready: 'Quoted',
  accepted: 'Accepted',
  completed: 'Completed',
  declined: 'Declined',
  rejected: 'Rejected',
}

const STATUS_STYLES = {
  pending_review: 'bg-amber-100/80 text-amber-900 border-amber-200',
  quote_ready: 'bg-sand text-ink border-line',
  accepted: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  completed: 'bg-sand text-muted border-line',
  declined: 'bg-red-50 text-red-700 border-red-200',
  rejected: 'bg-red-50 text-red-700 border-red-200',
}

const emptyItem = (category = 'material') => ({ category, description: '', quantity: '', amount: '' })

export default function Quotes() {
  const [quotes, setQuotes] = useState([])
  const [showClosed, setShowClosed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Modal state for sending a new/revised quote
  const [activeQuote, setActiveQuote] = useState(null)
  const [note, setNote] = useState('')
  const [estimatedWindow, setEstimatedWindow] = useState('')
  const [wastePct, setWastePct] = useState('10')
  const [items, setItems] = useState([emptyItem()])
  const [rooms, setRooms] = useState([]) // the request's rooms, for "Fill in material from rooms"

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
    setWastePct('10')
    // Pre-fill line items from the latest admin version if one exists
    const lastAdminVersion = [...(quote.timeline || [])]
      .reverse()
      .find((v) => v.sender_role === 'admin')
    if (lastAdminVersion && lastAdminVersion.items?.length > 0) {
      setItems(
        lastAdminVersion.items.map((i) => ({
          category: i.category,
          description: i.description,
          quantity: i.quantity == null ? '' : String(Number(i.quantity)),
          amount: String(Number(i.amount)),
        })),
      )
      setEstimatedWindow(lastAdminVersion.estimated_window || '')
      if (lastAdminVersion.waste_pct != null) setWastePct(String(Number(lastAdminVersion.waste_pct)))
    } else {
      setItems([emptyItem()])
    }
    setRooms([])
    fetch(`/api/admin/requests/${quote.quote_id}`, { credentials: 'include' })
      .then((res) => res.json())
      .then((data) => setRooms(data.rooms ?? []))
      .catch(() => {})
  }

  // Material lines from the request's rooms: area x (1 + waste %) at the product's price per sq ft,
  // e.g. 500 sq ft with 10% waste = 550 sq ft x $4.00 = $2,200.00. Plus a removal line where asked for.
  function fillFromRooms() {
    const waste = Number(wastePct) || 0
    const lines = []
    for (const room of rooms) {
      const area = Number(room.total_area)
      const quantity = Math.ceil(area * (1 + waste / 100))
      const price = Number(room.unit_price)
      lines.push({
        category: 'material',
        description: `${room.flooring_label}, ${room.room_name}: ${area} sq ft + ${waste}% waste`,
        quantity: String(quantity),
        amount: Number.isFinite(price) ? (quantity * price).toFixed(2) : '',
      })
      if (room.removal_required) {
        lines.push({
          category: 'removal',
          description: `Remove existing ${room.current_flooring || 'floor'}, ${room.room_name}`,
          quantity: String(area),
          amount: '',
        })
      }
    }
    setItems((prev) => [...lines, ...prev.filter((item) => item.category !== 'material' && item.description.trim())])
  }

  function handleItemChange(index, field, value) {
    setItems((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item)),
    )
  }

  function addItemRow() {
    setItems((prev) => [...prev, emptyItem('labor')])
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
          waste_pct: wastePct === '' ? 0 : Number(wastePct),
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
    : quotes.filter((q) => !['accepted', 'completed', 'declined', 'rejected'].includes(q.status))

  const modalTotal = items.reduce((sum, i) => sum + (Number(i.amount) || 0), 0)
  const modalSums = subtotals(items.map((i) => ({ ...i, amount: Number(i.amount) || 0 })))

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
                              <div className="max-w-xl">
                                <QuoteBreakdown version={v} />
                              </div>
                            )}
                          </div>
                        )
                      })
                    )}
                  </div>

                  {/* Action Column */}
                  <div className="flex flex-col items-start gap-2 lg:items-end">
                    {['pending_review', 'quote_ready'].includes(q.status) && (
                      <button
                        onClick={() => openQuoteModal(q)}
                        className="cursor-pointer rounded-md bg-espresso px-5 py-2.5 text-sm font-medium text-cream transition hover:bg-espresso-dark"
                      >
                        {hasVersions ? 'Send revised quote' : 'Send quote'}
                      </button>
                    )}
                    <Link to={`/admin/requests/${q.quote_id}`} className="text-sm text-muted hover:text-ink hover:underline">
                      View request details →
                    </Link>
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
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-line bg-cream p-6 shadow-xl">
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
                <label className="mb-1 block text-xs font-medium text-muted">Waste % (extra material for cutting)</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  value={wastePct}
                  onChange={(e) => setWastePct(e.target.value)}
                  className="w-32 rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none"
                />
                {activeQuote.total_area != null && (
                  <span className="ml-3 text-xs text-muted">
                    {Number(activeQuote.total_area)} sq ft × {1 + (Number(wastePct) || 0) / 100} ={' '}
                    {Math.ceil(Number(activeQuote.total_area) * (1 + (Number(wastePct) || 0) / 100))} sq ft of material
                  </span>
                )}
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

                {rooms.length > 0 && (
                  <button
                    type="button"
                    onClick={fillFromRooms}
                    className="mb-2 cursor-pointer rounded-md border border-line bg-white px-3 py-1.5 text-xs font-medium text-ink hover:bg-sand"
                  >
                    Fill in material from the {rooms.length === 1 ? 'room' : `${rooms.length} rooms`} (uses the waste %)
                  </button>
                )}

                <div className="space-y-2">
                  {items.map((item, idx) => (
                    <div key={idx} className="grid grid-cols-[8.5rem_1fr_4.5rem_6.5rem_auto] gap-2">
                      <select
                        aria-label="Type"
                        value={item.category}
                        onChange={(e) => handleItemChange(idx, 'category', e.target.value)}
                        className="rounded-md border border-line bg-white px-2 py-2 text-ink focus:border-espresso focus:outline-none"
                      >
                        {LINE_TYPES.map((type) => (
                          <option key={type.value} value={type.value}>
                            {type.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        required
                        aria-label="Description"
                        value={item.description}
                        onChange={(e) => handleItemChange(idx, 'description', e.target.value)}
                        placeholder="Description"
                        className="min-w-0 rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none"
                      />
                      <input
                        type="number"
                        step="any"
                        min="0"
                        aria-label="Quantity"
                        value={item.quantity}
                        onChange={(e) => handleItemChange(idx, 'quantity', e.target.value)}
                        placeholder="Qty"
                        className="min-w-0 rounded-md border border-line bg-white px-2 py-2 text-right text-ink focus:border-espresso focus:outline-none"
                      />
                      <input
                        type="number"
                        step="0.01"
                        min={item.category === 'discount' ? undefined : '0'}
                        max={item.category === 'discount' ? '0' : undefined}
                        required
                        aria-label="Amount"
                        value={item.amount}
                        onChange={(e) => handleItemChange(idx, 'amount', e.target.value)}
                        placeholder={item.category === 'discount' ? '-0.00' : '0.00'}
                        className="min-w-0 rounded-md border border-line bg-white px-2 py-2 text-right text-ink focus:border-espresso focus:outline-none"
                      />
                      {items.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => removeItemRow(idx)}
                          aria-label="Remove line"
                          className="cursor-pointer rounded-md border border-line px-2.5 text-xs text-muted hover:bg-sand"
                        >
                          ✕
                        </button>
                      ) : (
                        <span />
                      )}
                    </div>
                  ))}
                </div>
                <p className="mt-1.5 text-xs text-muted">Discounts are entered as negative amounts.</p>

                <dl className="mt-3 space-y-1 border-t border-line pt-2 text-xs text-muted">
                  <div className="flex justify-between">
                    <dt>Estimated material cost</dt>
                    <dd>{formatCurrency(modalSums.material)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Estimated labor cost</dt>
                    <dd>{formatCurrency(modalSums.labor)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Other charges and discounts</dt>
                    <dd>{formatCurrency(modalSums.other)}</dd>
                  </div>
                </dl>

                <div className="mt-3 flex justify-between border-t border-line pt-2 font-semibold text-ink">
                  <span>Total quoted price</span>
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