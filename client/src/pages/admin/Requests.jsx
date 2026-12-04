import { useEffect, useState } from 'react'
import { Link } from 'react-router'

const API_URL = '/api/admin/requests'

const STATUS_FILTERS = [
  { key: 'All', label: 'All' },
  { key: 'pending_review', label: 'Pending review' },
  { key: 'quote_ready', label: 'Quote ready' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'completed', label: 'Completed' },
  { key: 'declined', label: 'Declined' },
  { key: 'rejected', label: 'Rejected' },
]

const STATUS_LABELS = {
  pending_review: 'Pending review',
  quote_ready: 'Quote ready',
  accepted: 'Accepted',
  completed: 'Completed',
  declined: 'Declined',
  rejected: 'Rejected',
}

const STATUS_STYLES = {
  pending_review: 'bg-amber-100/80 text-amber-900 border-amber-200',
  quote_ready: 'bg-blue-50 text-blue-800 border-blue-200',
  accepted: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  completed: 'bg-sand text-ink border-line',
  declined: 'bg-red-50 text-red-700 border-red-200',
  rejected: 'bg-red-50 text-red-700 border-red-200',
}

export default function Requests() {
  const [requests, setRequests] = useState([])
  const [activeFilter, setActiveFilter] = useState('All')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    async function fetchRequests() {
      setLoading(true)
      setError('')
      try {
        const res = await fetch(API_URL, { credentials: 'include' })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          throw new Error(data.error || `Error ${res.status}: Failed to fetch requests`)
        }
        setRequests(Array.isArray(data) ? data : [])
      } catch (err) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }

    fetchRequests()
  }, [])

  function formatDate(dateVal) {
    if (!dateVal) return '—'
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

  const filteredRequests =
    activeFilter === 'All'
      ? requests
      : requests.filter((r) => r.status?.toLowerCase() === activeFilter.toLowerCase())

  return (
    <div className="p-8 md:p-10">
      {/* Header */}
      <div className="mb-6">
        <h1 className="font-serif text-3xl font-semibold text-ink">Project requests</h1>
        <p className="mt-1 text-sm text-muted">Every request clients have submitted.</p>
      </div>

      {/* Status Filter Pills */}
      <div className="mb-6 flex flex-wrap gap-2">
        {STATUS_FILTERS.map(({ key, label }) => {
          const isActive = activeFilter === key
          return (
            <button
              key={key}
              onClick={() => setActiveFilter(key)}
              className={`cursor-pointer rounded-full px-4 py-1.5 text-xs font-medium transition ${
                isActive
                  ? 'bg-espresso text-cream'
                  : 'bg-sand/80 text-ink hover:bg-sand'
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

      {/* Requests Table */}
      <div className="overflow-x-auto rounded-xl border border-line bg-white/75">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-line bg-sand/60 text-[11px] font-semibold tracking-wider text-muted uppercase">
              <th className="px-5 py-3.5">Request</th>
              <th className="px-5 py-3.5">Client</th>
              <th className="px-5 py-3.5">Rooms</th>
              <th className="px-5 py-3.5">Total Area</th>
              <th className="px-5 py-3.5">Budget</th>
              <th className="px-5 py-3.5">Preferred Date</th>
              <th className="px-5 py-3.5">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line text-sm">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-5 py-8 text-center text-muted">
                  Loading requests...
                </td>
              </tr>
            ) : filteredRequests.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-5 py-8 text-center text-muted">
                  No project requests found
                  {activeFilter !== 'All'
                    ? ` with status "${STATUS_LABELS[activeFilter] || activeFilter}"`
                    : ''}
                  .
                </td>
              </tr>
            ) : (
              filteredRequests.map((r) => {
                const badgeClass =
                  STATUS_STYLES[r.status] || 'bg-sand text-muted border-line'
                return (
                  <tr key={r.request_id} className="align-middle transition hover:bg-sand/25">
                    <td className="px-5 py-4">
                      <Link to={`/admin/requests/${r.request_id}`} className="font-medium text-ink hover:text-copper hover:underline">
                        {r.request_code || `R-${r.request_id}`}
                      </Link>
                      <div className="mt-0.5 text-xs text-muted">
                        {formatDate(r.created_at)}
                      </div>
                    </td>
                    <td className="px-5 py-4 text-ink">{r.client_name}</td>
                    <td className="px-5 py-4 text-ink">{r.rooms || '—'}</td>
                    <td className="px-5 py-4 whitespace-nowrap text-ink">
                      {Number(r.total_area) > 0 ? `${Number(r.total_area)} sq ft` : '—'}
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap text-ink">
                      {formatCurrency(r.budget)}
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap text-ink">
                      {formatDate(r.preferred_date)}
                      {r.preferred_date_end && (
                        <span className="block text-xs text-muted">to {formatDate(r.preferred_date_end)}</span>
                      )}
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap">
                      <span
                        className={`inline-block rounded-full border px-3 py-1 text-xs font-medium ${badgeClass}`}
                      >
                        {STATUS_LABELS[r.status] || r.status}
                      </span>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}