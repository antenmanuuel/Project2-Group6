// Quote line-item types, shared by the quote form and every place a quote is shown.

// The line-item types Anna picks from, and which subtotal each one counts toward.
export const LINE_TYPES = [
  { value: 'material', label: 'Flooring material', group: 'material' },
  { value: 'underlayment', label: 'Underlayment', group: 'material' },
  { value: 'labor', label: 'Installation labor', group: 'labor' },
  { value: 'removal', label: 'Floor removal', group: 'labor' },
  { value: 'trim', label: 'Trim / baseboard', group: 'labor' },
  { value: 'stairs', label: 'Stairs', group: 'labor' },
  { value: 'delivery', label: 'Delivery', group: 'other' },
  { value: 'other', label: 'Other charge', group: 'other' },
  { value: 'discount', label: 'Discount', group: 'other' },
]
const GROUP_OF = Object.fromEntries(LINE_TYPES.map((t) => [t.value, t.group]))
export const LINE_LABELS = Object.fromEntries(LINE_TYPES.map((t) => [t.value, t.label]))

export function subtotals(items = []) {
  const sums = { material: 0, labor: 0, other: 0 }
  for (const item of items) sums[GROUP_OF[item.category] ?? 'other'] += Number(item.amount)
  return sums
}
