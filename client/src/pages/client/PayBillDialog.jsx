import { useState } from 'react'
import api from '../../api/client'
import FormField from '../../components/FormField'

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

// Same checks as the server, so mistakes show before the form is sent.
function validate(form) {
  const errors = {}
  const digits = form.cardNumber.replace(/[\s-]/g, '')
  if (!form.cardName.trim()) errors.cardName = 'Name on card is required.'
  if (!/^\d{13,19}$/.test(digits)) errors.cardNumber = 'Enter a valid card number.'
  if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(form.expiry.trim())) errors.expiry = 'Use MM/YY, e.g. 08/28.'
  if (!/^\d{3,4}$/.test(form.cvv.trim())) errors.cvv = 'CVV is 3 or 4 digits.'
  return errors
}

// Shows the number in groups of 4 while typing, e.g. "4242 4242 4242 4242".
function formatCardNumber(value) {
  return value
    .replace(/\D/g, '')
    .slice(0, 19)
    .replace(/(\d{4})(?=\d)/g, '$1 ')
}

// Adds the slash after the month while typing, e.g. "0828" becomes "08/28".
function formatExpiry(value) {
  const digits = value.replace(/\D/g, '').slice(0, 4)
  return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits
}

// Card form for paying a bill. The card number and CVV are sent once and never stored.
function PayBillDialog({ bill, onPaid, onCancel }) {
  const [form, setForm] = useState({ cardName: '', cardNumber: '', expiry: '', cvv: '' })
  const [touched, setTouched] = useState({})
  const [serverErrors, setServerErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [paying, setPaying] = useState(false)

  const errors = validate(form)
  const errorFor = (name) => (touched[name] ? errors[name] : undefined) || serverErrors[name]

  function handleChange(event) {
    const { name } = event.target
    let { value } = event.target
    if (name === 'cardNumber') value = formatCardNumber(value)
    if (name === 'expiry') value = formatExpiry(value)
    if (name === 'cvv') value = value.replace(/\D/g, '').slice(0, 4)
    setForm((prev) => ({ ...prev, [name]: value }))
    setServerErrors((prev) => ({ ...prev, [name]: undefined }))
    setFormError('')
  }

  function handleBlur(event) {
    const { name, value } = event.target
    if (value) setTouched((prev) => ({ ...prev, [name]: true }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setTouched({ cardName: true, cardNumber: true, expiry: true, cvv: true })
    if (Object.keys(errors).length > 0) return

    setPaying(true)
    setFormError('')
    try {
      await api.post(`/client/bills/${bill.id}/pay`, form)
      onPaid()
    } catch (err) {
      const body = err.response?.data
      if (body?.fields) setServerErrors(body.fields)
      setFormError(body?.error || 'Payment failed. Please try again.')
      setPaying(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pay-bill-title"
      onKeyDown={(event) => event.key === 'Escape' && onCancel()}
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl border border-line bg-[#fffcf7] p-6 shadow-xl"
      >
        <h2 id="pay-bill-title" className="font-serif text-2xl font-medium">
          Pay {bill.code}
        </h2>
        <p className="mt-1 text-sm text-muted">
          Project {bill.quoteCode} · <span className="font-medium text-ink">{money.format(bill.amount)}</span>
        </p>

        {formError && (
          <p role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {formError}
          </p>
        )}

        <div className="mt-5 space-y-4">
          <FormField
            label="Name on card"
            name="cardName"
            autoComplete="cc-name"
            value={form.cardName}
            error={errorFor('cardName')}
            onChange={handleChange}
            onBlur={handleBlur}
            autoFocus
          />
          <FormField
            label="Card number"
            name="cardNumber"
            inputMode="numeric"
            autoComplete="cc-number"
            placeholder="1234 5678 9012 3456"
            value={form.cardNumber}
            error={errorFor('cardNumber')}
            onChange={handleChange}
            onBlur={handleBlur}
          />
          <div className="grid grid-cols-2 gap-4">
            <FormField
              label="Expiry"
              name="expiry"
              inputMode="numeric"
              autoComplete="cc-exp"
              placeholder="MM/YY"
              value={form.expiry}
              error={errorFor('expiry')}
              onChange={handleChange}
              onBlur={handleBlur}
            />
            <FormField
              label="CVV"
              name="cvv"
              inputMode="numeric"
              autoComplete="cc-csc"
              placeholder="123"
              value={form.cvv}
              error={errorFor('cvv')}
              onChange={handleChange}
              onBlur={handleBlur}
            />
          </div>
        </div>

        <p className="mt-4 text-xs text-muted">Only the last 4 digits of your card are saved.</p>

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="cursor-pointer rounded-md border border-line bg-cream px-4 py-2 text-sm font-medium text-ink hover:bg-sand"
          >
            Go back
          </button>
          <button
            type="submit"
            disabled={paying}
            className="cursor-pointer rounded-md bg-espresso px-4 py-2 text-sm font-medium text-cream hover:bg-espresso-dark disabled:opacity-50"
          >
            {paying ? 'Paying...' : `Pay ${money.format(bill.amount)}`}
          </button>
        </div>
      </form>
    </div>
  )
}

export default PayBillDialog
