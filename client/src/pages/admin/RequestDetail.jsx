import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import api from '../../api/client'
import ActionDialog from '../../components/ActionDialog'
import QuoteBreakdown from '../../components/QuoteBreakdown'

// Anna's view of one flooring request: who asked, every room, the photos, and the full quote history.
// From here she can go quote it, or reject it with an explanation.

const STATUS = {
  pending_review: ['Pending review', 'bg-amber-100/80 text-amber-900 border-amber-200'],
  quote_ready: ['Quoted', 'bg-sand text-ink border-line'],
  accepted: ['Accepted', 'bg-emerald-50 text-emerald-800 border-emerald-200'],
  completed: ['Completed', 'bg-sand text-muted border-line'],
  declined: ['Declined by client', 'bg-red-50 text-red-700 border-red-200'],
  rejected: ['Rejected', 'bg-red-50 text-red-700 border-red-200'],
}

const money = (value) =>
  value == null ? '—' : Number(value).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
const date = (value) =>
  value ? new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'

function Fact({ label, children }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium text-ink">{children}</dd>
    </div>
  )
}

function RequestDetail() {
  const { id } = useParams()
  const [request, setRequest] = useState(null)
  const [error, setError] = useState('')
  const [rejecting, setRejecting] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(() => {
    api
      .get(`/admin/requests/${id}`)
      .then(({ data }) => setRequest(data))
      .catch((err) => setError(err.response?.data?.error || 'Could not load this request.'))
  }, [id])

  useEffect(load, [load])

  async function reject(reason) {
    setSaving(true)
    setError('')
    try {
      await api.post(`/admin/requests/${id}/reject`, { reason })
      setRejecting(false)
      load()
    } catch (err) {
      setError(err.response?.data?.error || 'Could not reject the request.')
      setRejecting(false)
    } finally {
      setSaving(false)
    }
  }

  if (!request) {
    return error ? (
      <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>
    ) : null
  }

  const [statusLabel, statusClass] = STATUS[request.status] ?? [request.status, 'bg-sand text-ink border-line']
  const isOpen = ['pending_review', 'quote_ready'].includes(request.status)

  return (
    <>
      <Link to="/admin/requests" className="text-sm text-muted hover:text-ink">
        ← All requests
      </Link>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium tracking-wider text-muted uppercase">
            {request.request_code} · submitted {date(request.created_at)}
          </p>
          <h1 className="mt-1 font-serif text-3xl font-medium">{request.client_name}</h1>
          <p className="mt-1 text-sm text-muted">
            {request.email}
            {request.phone ? ` · ${request.phone}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full border px-3 py-1 text-xs font-medium ${statusClass}`}>{statusLabel}</span>
          {isOpen && (
            <>
              <Link
                to="/admin/quotes"
                className="rounded-md bg-espresso px-4 py-2 text-sm font-medium text-cream hover:bg-espresso-dark"
              >
                {request.timeline.length > 0 ? 'Send revised quote' : 'Send quote'}
              </Link>
              <button
                type="button"
                onClick={() => setRejecting(true)}
                className="cursor-pointer rounded-md border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
              >
                Reject request
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>
      )}
      {request.status === 'rejected' && (
        <p className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span className="font-semibold">Rejected:</span> {request.rejection_reason}
        </p>
      )}

      <dl className="mt-6 grid grid-cols-2 gap-5 rounded-lg border border-line bg-cream p-5 sm:grid-cols-4">
        <Fact label="Service address">{request.service_address}</Fact>
        <Fact label="Preferred date">
          {date(request.preferred_date)}
          {request.preferred_date_end ? ` to ${date(request.preferred_date_end)}` : ''}
        </Fact>
        <Fact label="Budget">{money(request.budget)}</Fact>
        <Fact label="Total area">{Number(request.total_area).toLocaleString('en-US')} sq ft</Fact>
      </dl>

      {request.notes && (
        <p className="mt-4 rounded-lg bg-sand/60 px-4 py-3 text-sm text-ink">
          <span className="font-medium">Client’s notes:</span> “{request.notes}”
        </p>
      )}

      <div className="mt-8 grid gap-8 lg:grid-cols-[1.2fr_1fr]">
        <section>
          <h2 className="font-serif text-xl font-medium">Rooms</h2>
          <div className="mt-3 overflow-x-auto rounded-lg border border-line bg-cream">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-muted">
                  <th className="px-4 py-2.5 font-medium">Room</th>
                  <th className="px-4 py-2.5 font-medium">Flooring</th>
                  <th className="px-4 py-2.5 text-right font-medium">Area</th>
                  <th className="px-4 py-2.5 font-medium">Current floor</th>
                  <th className="px-4 py-2.5 font-medium">Pattern</th>
                </tr>
              </thead>
              <tbody>
                {request.rooms.map((room) => (
                  <tr key={room.room_id} className="border-b border-line align-top last:border-b-0">
                    <td className="px-4 py-3">
                      <span className="font-medium">{room.room_name}</span>
                      {room.notes && <span className="block text-xs text-muted">“{room.notes}”</span>}
                    </td>
                    <td className="px-4 py-3">
                      {room.flooring_label}
                      {room.unit_price != null && (
                        <span className="block text-xs text-muted">
                          ${Number(room.unit_price).toFixed(2)} / {room.pricing_unit}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {Number(room.total_area)} sq ft
                      {room.length_ft && room.width_ft && (
                        <span className="block text-xs text-muted">
                          {Number(room.length_ft)} × {Number(room.width_ft)} ft
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {room.current_flooring || '—'}
                      {room.removal_required ? (
                        <span className="block text-xs font-medium text-copper">Remove existing floor</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">{room.pattern}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2 className="mt-8 font-serif text-xl font-medium">Photos</h2>
          {request.photos.length === 0 ? (
            <p className="mt-3 text-sm text-muted">No photos were added.</p>
          ) : (
            <div className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-5">
              {request.photos.map((photo) => (
                <a key={photo.photo_id} href={photo.image_url} target="_blank" rel="noreferrer">
                  <img src={photo.image_url} alt="Client's photo of the space" className="aspect-square w-full rounded-md object-cover" />
                </a>
              ))}
            </div>
          )}
        </section>

        <section>
          <h2 className="font-serif text-xl font-medium">Quotes and replies</h2>
          {request.timeline.length === 0 ? (
            <p className="mt-3 text-sm text-muted">No quote has been sent yet.</p>
          ) : (
            <div className="mt-3 space-y-6">
              {request.timeline.map((version) => (
                <div key={version.version_id}>
                  <p className="text-sm">
                    <span className="font-semibold">
                      {version.sender_role === 'admin' ? `Quote v${version.version_number}` : 'Client’s counter-offer'}
                    </span>{' '}
                    <span className="text-muted">· {date(version.created_at)}</span>
                  </p>
                  {version.note && <p className="mt-1 text-sm text-muted">“{version.note}”</p>}
                  {version.sender_role === 'admin' && <QuoteBreakdown version={version} />}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {rejecting && (
        <ActionDialog
          title={`Reject ${request.request_code}?`}
          message={`${request.client_name} will see your explanation on their request.`}
          inputLabel="Explanation"
          confirmLabel="Reject request"
          danger
          busy={saving}
          onConfirm={reject}
          onCancel={() => setRejecting(false)}
        />
      )}
    </>
  )
}

export default RequestDetail
