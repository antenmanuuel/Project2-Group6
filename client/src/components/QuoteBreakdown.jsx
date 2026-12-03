// One quote version: its line items, then the material, labor and other subtotals the spec asks for,
// then the total. Used on the client's request page and on Anna's Quotes and request pages.
import { LINE_LABELS, subtotals } from '../quoteLines'

const money = (value) =>
  Number(value ?? 0).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })

function QuoteBreakdown({ version }) {
  const items = version.items ?? []
  const sums = subtotals(items)
  return (
    <div className="mt-3 rounded-lg bg-sand/55 p-4 text-sm">
      <div className="space-y-1.5">
        {items.map((item) => (
          <div key={item.item_id} className="flex items-baseline justify-between gap-4 text-muted">
            <span>
              <span className="mr-1.5 text-[11px] font-semibold tracking-wide text-copper uppercase">
                {LINE_LABELS[item.category] ?? 'Other'}
              </span>
              {item.description}
              {item.quantity != null && <span className="text-xs"> · qty {Number(item.quantity)}</span>}
            </span>
            <span className="whitespace-nowrap text-ink">{money(item.amount)}</span>
          </div>
        ))}
      </div>

      <dl className="mt-3 space-y-1 border-t border-line pt-2.5 text-muted">
        <div className="flex justify-between">
          <dt>Estimated material cost</dt>
          <dd className="text-ink">{money(sums.material)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Estimated labor cost</dt>
          <dd className="text-ink">{money(sums.labor)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Other charges and discounts</dt>
          <dd className="text-ink">{money(sums.other)}</dd>
        </div>
      </dl>

      <div className="mt-2 flex items-baseline justify-between border-t border-line pt-2.5 font-semibold text-ink">
        <span>Total quoted price</span>
        <span>{money(version.total_amount)}</span>
      </div>
      <p className="mt-1.5 text-xs text-muted">
        {[
          version.waste_pct != null ? `${Number(version.waste_pct)}% waste` : null,
          version.estimated_window ? `Install: ${version.estimated_window}` : null,
          `Quoted ${new Date(version.created_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </div>
  )
}

export default QuoteBreakdown
