import { useState } from 'react'

// "Mark complete" for an installation order. Anna records what actually happened (spec section 3)
// and generates the final bill, which starts at the agreed price but can differ (section 4).

// Dates as YYYY-MM-DD in the local time zone (toISOString alone would use UTC).
const localDate = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const today = () => localDate(new Date())
const toDateInput = (value) => (value ? localDate(new Date(value)) : '')
const money = (value) => Number(value ?? 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' })

function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  )
}

const inputClass =
  'w-full rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none'

function CompleteOrderDialog({ order, busy, onConfirm, onCancel }) {
  const waste = Number(order.waste_pct ?? 10)
  const estimate = Math.round(Number(order.total_sqft || 0) * (1 + waste / 100))
  const [form, setForm] = useState({
    installed_on: toDateInput(order.started_at) || today(),
    completed_on: today(),
    used_sqft: '',
    completion_notes: '',
    bill_amount: order.agreed_amount != null ? String(Number(order.agreed_amount)) : '',
    bill_note: '',
  })
  const set = (name) => (event) => setForm((prev) => ({ ...prev, [name]: event.target.value }))

  function handleSubmit(event) {
    event.preventDefault()
    onConfirm(form)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="complete-order-title"
      onKeyDown={(event) => event.key === 'Escape' && onCancel()}
    >
      <form
        onSubmit={handleSubmit}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-line bg-cream p-6 text-sm shadow-xl"
      >
        <h2 id="complete-order-title" className="font-serif text-xl font-semibold text-ink">
          Complete {order.order_code}
        </h2>
        <p className="mt-1 text-muted">
          {order.client_name} · {order.materials}
        </p>

        <div className="mt-5 grid grid-cols-2 gap-4">
          <Field label="Actual installation date">
            <input type="date" required max={today()} value={form.installed_on} onChange={set('installed_on')} disabled={Boolean(order.started_at)} className={inputClass} />
          </Field>
          <Field label="Completion date">
            <input type="date" required min={form.installed_on} max={today()} value={form.completed_on} onChange={set('completed_on')} className={inputClass} />
          </Field>
        </div>

        <div className="mt-4">
          <Field label="Actual material used (sq ft)" hint={`Estimated with ${waste}% waste: ${estimate} sq ft`}>
            <input type="number" min="0" step="any" value={form.used_sqft} onChange={set('used_sqft')} className={inputClass} />
          </Field>
        </div>

        <div className="mt-4">
          <Field label="Completion notes (optional)">
            <textarea rows={2} value={form.completion_notes} onChange={set('completion_notes')} placeholder="e.g. Replaced a section of subfloor in the kitchen." className={inputClass} />
          </Field>
        </div>

        <h3 className="mt-6 font-serif text-lg font-medium text-ink">Final bill</h3>
        <div className="mt-2 grid grid-cols-[10rem_1fr] gap-4">
          <Field label="Amount" hint={`Agreed price: ${money(order.agreed_amount)}`}>
            <input type="number" required min="0" step="0.01" value={form.bill_amount} onChange={set('bill_amount')} className={inputClass} />
          </Field>
          <Field label="Note to the client (optional)" hint="Explain any change, discount or credit.">
            <input type="text" value={form.bill_note} onChange={set('bill_note')} placeholder="e.g. Includes the approved subfloor repair." className={inputClass} />
          </Field>
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="cursor-pointer rounded-md border border-line bg-cream px-4 py-2 font-medium text-ink hover:bg-sand">
            Go back
          </button>
          <button type="submit" disabled={busy} className="cursor-pointer rounded-md bg-espresso px-4 py-2 font-medium text-cream hover:bg-espresso-dark disabled:opacity-50">
            {busy ? 'Saving...' : 'Complete and send bill'}
          </button>
        </div>
      </form>
    </div>
  )
}

export default CompleteOrderDialog
