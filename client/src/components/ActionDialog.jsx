import { useState } from 'react'

// A small pop-up used instead of the browser's confirm() and prompt() boxes.
// Pass inputLabel to show one text or number field; its value is handed to onConfirm.
function ActionDialog({
  title,
  message,
  inputLabel,
  inputType = 'text',
  defaultValue = '',
  hint,
  inputRequired = true,
  confirmLabel = 'Confirm',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}) {
  const [value, setValue] = useState(defaultValue)

  function handleSubmit(event) {
    event.preventDefault()
    onConfirm(value)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="action-dialog-title"
      onKeyDown={(event) => event.key === 'Escape' && onCancel()}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-xl border border-line bg-cream p-6 text-sm shadow-xl"
      >
        <h2 id="action-dialog-title" className="font-serif text-xl font-semibold text-ink">
          {title}
        </h2>
        {message && <p className="mt-2 text-muted">{message}</p>}

        {inputLabel && (
          <label className="mt-4 block">
            <span className="mb-1 block text-xs font-medium text-muted">{inputLabel}</span>
            <input
              type={inputType}
              min={inputType === 'number' ? 0 : undefined}
              step={inputType === 'number' ? 'any' : undefined}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              required={inputRequired}
              autoFocus
              className="w-full rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none"
            />
            {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
          </label>
        )}

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            autoFocus={!inputLabel}
            className="cursor-pointer rounded-md border border-line bg-cream px-4 py-2 font-medium text-ink hover:bg-sand"
          >
            Go back
          </button>
          <button
            type="submit"
            disabled={busy}
            className={`cursor-pointer rounded-md px-4 py-2 font-medium text-cream disabled:opacity-50 ${
              danger ? 'bg-red-700 hover:bg-red-800' : 'bg-espresso hover:bg-espresso-dark'
            }`}
          >
            {busy ? 'Saving...' : confirmLabel}
          </button>
        </div>
      </form>
    </div>
  )
}

export default ActionDialog
