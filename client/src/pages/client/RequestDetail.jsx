import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import Icon from '../../components/Icon'
import QuoteBreakdown from '../../components/QuoteBreakdown'

const STATUS_LABELS = {
  pending_review: 'Pending review',
  quote_ready: 'Quote ready',
  accepted: 'Accepted',
  completed: 'Completed',
  declined: 'Declined',
  rejected: 'Rejected by Anna',
}

const STATUS_STYLES = {
  pending_review: 'bg-amber-100/80 text-amber-900 border-amber-200',
  quote_ready: 'bg-sand text-ink border-line',
  accepted: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  completed: 'bg-sand text-muted border-line',
  declined: 'bg-red-50 text-red-700 border-red-200',
  rejected: 'bg-red-50 text-red-700 border-red-200',
}

export default function RequestDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const encodedId = encodeURIComponent(id || '')

  const [request, setRequest] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const [showCounterForm, setShowCounterForm] = useState(false)
  const [counterNote, setCounterNote] = useState('')

  async function fetchRequest() {
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`/api/client/requests/${encodedId}`, {
        credentials: 'include',
      })
      if (res.status === 401) {
        navigate('/login')
        return
      }
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || `Error ${res.status}: Failed to load request`)
      }
      setRequest(data)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchRequest()
  }, [encodedId])

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {})
    navigate('/login')
  }

  function formatDate(dateVal, upper = false) {
    if (!dateVal) return '—'
    const d = new Date(dateVal)
    if (Number.isNaN(d.getTime())) return dateVal
    const formatted = d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
    return upper ? formatted.toUpperCase() : formatted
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

  async function handleAccept() {
    setSubmitting(true)
    setError('')
    try {
      const res = await fetch(`/api/client/requests/${encodedId}/accept`, {
        method: 'POST',
        credentials: 'include',
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed to accept quote')
      await fetchRequest()
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleCounterSubmit(e) {
    e.preventDefault()
    if (!counterNote.trim()) return
    setSubmitting(true)
    setError('')
    try {
      const res = await fetch(`/api/client/requests/${encodedId}/counterproposal`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: counterNote.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed to send counterproposal')
      setCounterNote('')
      setShowCounterForm(false)
      await fetchRequest()
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDecline(confirmMsg) {
    if (!window.confirm(confirmMsg)) return
    setSubmitting(true)
    setError('')
    try {
      const res = await fetch(`/api/client/requests/${encodedId}/decline`, {
        method: 'PATCH',
        credentials: 'include',
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed to update request')
      await fetchRequest()
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  const roomHeading =
    request?.rooms?.length > 0
      ? request.rooms.map((r) => r.room_name).join(', ')
      : request?.request_code

  const isClosed = request && ['accepted', 'completed', 'declined', 'rejected'].includes(request.status)
  const hasQuote = request?.status === 'quote_ready' && request?.quoted_amount != null
  const badgeClass = (request && STATUS_STYLES[request.status]) || 'bg-sand text-ink border-line'

  return (
    <div className="min-h-screen bg-cream text-ink">
      {/* Top Navbar */}
      <header className="border-b border-line bg-cream">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
          <Link to="/" className="font-serif text-xl font-semibold text-ink">
            Anna Johnson <span className="text-amber-800">Flooring</span>
          </Link>

          <button
            onClick={handleLogout}
            className="inline-flex cursor-pointer items-center gap-2 text-sm text-muted transition hover:text-ink"
          >
            <Icon name="logout" />
            Log out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-10">
        {/* Back link */}
        <Link to="/account" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
          ← My dashboard
        </Link>

        {loading ? (
          <div className="mt-8 text-sm text-muted">Loading request details...</div>
        ) : error && !request ? (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        ) : (
          request && (
            <>
              {/* Top Title & Status */}
              <div className="mt-6 flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-[11px] font-medium tracking-wider text-muted uppercase">
                    {request.request_code} · SUBMITTED {formatDate(request.created_at, true)}
                  </p>
                  <h1 className="mt-1 font-serif text-3xl font-semibold text-ink">{roomHeading}</h1>
                  <p className="mt-1 text-sm text-muted">{request.service_address}</p>
                </div>

                <span className={`rounded-full border px-3.5 py-1 text-xs font-medium ${badgeClass}`}>
                  {STATUS_LABELS[request.status] || request.status}
                </span>
              </div>

              {/* Summary Metrics Strip */}
              <div className="mt-6 grid grid-cols-2 gap-6 border-y border-line py-5 sm:grid-cols-4">
                <div>
                  <div className="text-xs text-muted">Requested area</div>
                  <div className="mt-1 text-sm font-semibold text-ink">
                    {Number(request.total_area) > 0 ? `${Number(request.total_area)} sq ft` : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted">Budget</div>
                  <div className="mt-1 text-sm font-semibold text-ink">
                    {formatCurrency(request.budget)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted">Preferred date</div>
                  <div className="mt-1 text-sm font-semibold text-ink">
                    {formatDate(request.preferred_date)}
                    {request.preferred_date_end ? ` to ${formatDate(request.preferred_date_end)}` : ''}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted">Latest quote</div>
                  <div className="mt-1 text-sm font-semibold text-ink">
                    {formatCurrency(request.quoted_amount)}
                  </div>
                </div>
              </div>

              {error && (
                <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {error}
                </div>
              )}

              {request.status === 'rejected' && (
                <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                  <span className="font-semibold">Anna rejected this request.</span> {request.rejection_reason}
                </div>
              )}

              {/* Action Buttons */}
              {!isClosed && (
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  {hasQuote && (
                    <>
                      <button
                        onClick={handleAccept}
                        disabled={submitting}
                        className="inline-flex items-center gap-1.5 cursor-pointer rounded-md bg-espresso px-4 py-2 text-sm font-medium text-cream transition hover:bg-espresso-dark disabled:opacity-50"
                      >
                        <Icon name="check" />
                        Accept quote
                      </button>
                      <button
                        onClick={() => setShowCounterForm((prev) => !prev)}
                        disabled={submitting}
                        className="inline-flex items-center gap-1.5 cursor-pointer rounded-md border border-line bg-white px-4 py-2 text-sm font-medium text-ink transition hover:bg-sand/50 disabled:opacity-50"
                      >
                        <Icon name="message" />
                        Counterproposal
                      </button>
                      <button
                        onClick={() => handleDecline('Are you sure you want to reject this quote?')}
                        disabled={submitting}
                        className="cursor-pointer rounded-md border border-line bg-white px-4 py-2 text-sm font-medium text-ink transition hover:bg-sand/50 disabled:opacity-50"
                      >
                        Reject quote
                      </button>
                    </>
                  )}

                  <button
                    onClick={() => handleDecline('Are you sure you want to cancel this request?')}
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 cursor-pointer px-2 py-2 text-sm text-muted transition hover:text-ink disabled:opacity-50"
                  >
                    <Icon name="close" />
                    Cancel request
                  </button>
                </div>
              )}

              {/* Counterproposal Input Form */}
              {showCounterForm && (
                <form
                  onSubmit={handleCounterSubmit}
                  className="mt-4 max-w-xl rounded-xl border border-line bg-white/80 p-4"
                >
                  <label className="mb-1.5 block text-xs font-medium text-ink">
                    Your counterproposal or question
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={counterNote}
                    onChange={(e) => setCounterNote(e.target.value)}
                    placeholder="e.g., Can we keep the total under $5,000?"
                    className="w-full rounded-md border border-line bg-white px-3 py-2 text-sm text-ink focus:border-espresso focus:outline-none"
                  />
                  <div className="mt-3 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowCounterForm(false)}
                      className="cursor-pointer rounded-md border border-line px-3.5 py-1.5 text-xs font-medium text-ink hover:bg-sand"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="cursor-pointer rounded-md bg-espresso px-4 py-1.5 text-xs font-medium text-cream hover:bg-espresso-dark disabled:opacity-50"
                    >
                      {submitting ? 'Sending...' : 'Send reply'}
                    </button>
                  </div>
                </form>
              )}

              {/* Bottom 2-Column Content: Quotes & replies + Your request */}
              <div className="mt-10 grid grid-cols-1 gap-10 lg:grid-cols-[1.5fr_1fr]">
                {/* Left: Quotes & replies */}
                <div>
                  <h2 className="mb-5 font-serif text-xl font-semibold text-ink">Quotes & replies</h2>

                  {!request.timeline || request.timeline.length === 0 ? (
                    <div className="rounded-xl border border-line bg-white/65 p-6 text-sm text-muted">
                      No quotes sent yet. Our team is reviewing your request.
                    </div>
                  ) : (
                    <div className="relative space-y-6 pl-6 before:absolute before:top-2 before:bottom-2 before:left-[5px] before:w-[1.5px] before:bg-line">
                      {request.timeline.map((v) => {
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

                            {v.note && <p className="mt-1 text-sm text-muted">“{v.note}”</p>}

                            {isAdmin && v.items && v.items.length > 0 && <QuoteBreakdown version={v} />}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>

                {/* Right: Your request */}
                <div>
                  <h2 className="mb-5 font-serif text-xl font-semibold text-ink">Your request</h2>

                  {request.notes && (
                    <p className="mb-5 rounded-lg bg-sand/55 p-3 text-sm text-muted">“{request.notes}”</p>
                  )}

                  {request.photos?.length > 0 && (
                    <div className="mb-5 grid grid-cols-3 gap-2">
                      {request.photos.map((photo) => (
                        <a key={photo.photo_id} href={photo.image_url} target="_blank" rel="noreferrer">
                          <img src={photo.image_url} alt="Photo of the space" className="aspect-square w-full rounded-md object-cover" />
                        </a>
                      ))}
                    </div>
                  )}

                  <div className="space-y-5">
                    {request.rooms?.map((room) => (
                      <div key={room.room_id} className="border-b border-line pb-4 last:border-b-0">
                        <div className="text-sm font-semibold text-ink">
                          {room.room_name} · {Number(room.total_area)} sq ft
                        </div>
                        <div className="mt-0.5 text-sm text-muted">{room.flooring_label}</div>
                        <div className="mt-0.5 text-xs text-muted">
                          {[
                            room.current_flooring ? `Currently ${room.current_flooring}` : null,
                            room.removal_required ? 'Remove existing floor' : null,
                            room.pattern,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                        {room.notes && <p className="mt-2.5 text-xs text-muted">{room.notes}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )
        )}
      </main>
    </div>
  )
}