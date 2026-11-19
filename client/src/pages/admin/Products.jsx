import { useEffect, useState } from 'react'
import api from '../../api/client'

// The server's error message, or a fallback if there isn't one.
const errorMessage = (err, fallback) => err.response?.data?.error || fallback

const EMPTY_FORM = {
  name: '',
  category: 'Hardwood',
  manufacturer: '',
  style: '',
  color: '',
  unit_price: '',
  pricing_unit: 'sq ft',
  dimensions: '',
  coverage_per_box: '',
  description: '',
}

export default function Products() {
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const [modalOpen, setModalOpen] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [formError, setFormError] = useState('')

  // 1. Load all products from the database
  useEffect(() => {
    api
      .get('/admin/products')
      .then(({ data }) => setProducts(data))
      .catch((err) => setError(errorMessage(err, 'Failed to load products')))
      .finally(() => setLoading(false))
  }, [])

  // Open modal for creating a new product
  function handleOpenAdd() {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setFormError('')
    setModalOpen(true)
  }

  // Open modal pre-filled with the selected row's values for updating
  function handleOpenEdit(product) {
    setEditingId(product.product_id)
    setForm({
      name: product.name || '',
      category: product.category || 'Hardwood',
      manufacturer: product.manufacturer || '',
      style: product.style || '',
      color: product.color || '',
      unit_price: product.unit_price ?? '',
      pricing_unit: product.pricing_unit || 'sq ft',
      dimensions: product.dimensions || '',
      coverage_per_box: product.coverage_per_box ?? '',
      description: product.description || '',
    })
    setFormError('')
    setModalOpen(true)
  }

  // 2. CREATE or UPDATE product in the SQL table
  async function handleSubmit(e) {
    e.preventDefault()
    setSaving(true)
    setFormError('')

    const payload = {
      name: form.name.trim(),
      category: form.category,
      manufacturer: form.manufacturer.trim(),
      style: form.style.trim(),
      color: form.color.trim(),
      unit_price: parseFloat(form.unit_price),
      pricing_unit: form.pricing_unit,
      dimensions: form.dimensions.trim() || null,
      coverage_per_box: form.coverage_per_box !== '' ? parseFloat(form.coverage_per_box) : null,
      description: form.description.trim() || null,
    }

    try {
      const { data: savedProduct } = editingId
        ? await api.put(`/admin/products/${editingId}`, payload)
        : await api.post('/admin/products', payload)

      if (editingId) {
        // Update row immediately in UI state
        setProducts((prev) =>
          prev.map((item) => (item.product_id === editingId ? savedProduct : item))
        )
      } else {
        // Append new row immediately in UI state
        setProducts((prev) => [...prev, savedProduct])
      }

      setModalOpen(false)
    } catch (err) {
      setFormError(errorMessage(err, editingId ? 'Failed to update product' : 'Failed to add product'))
    } finally {
      setSaving(false)
    }
  }

  // 3. DELETE product from the SQL table
  async function handleDelete(productId, productName) {
    if (!window.confirm(`Remove "${productName}" from the catalog?`)) return

    try {
      await api.delete(`/admin/products/${productId}`)

      // Remove row immediately from UI state
      setProducts((prev) => prev.filter((item) => item.product_id !== productId))
    } catch (err) {
      setError(errorMessage(err, 'Failed to delete product'))
    }
  }

  function formatSizeCoverage(p) {
    const parts = []
    if (p.dimensions) parts.push(p.dimensions)
    if (p.coverage_per_box) parts.push(`${Number(p.coverage_per_box)} sq ft/box`)
    return parts.length > 0 ? parts.join(' · ') : '—'
  }

  return (
    <div>
      {/* Header */}
      <div className="mb-7 flex items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-4xl font-medium text-ink">Flooring catalog</h1>
          <p className="mt-1 text-sm text-muted">Products and prices clients can choose from.</p>
        </div>
        <button
          onClick={handleOpenAdd}
          className="cursor-pointer rounded-md bg-espresso px-4 py-2.5 text-sm font-medium text-cream transition hover:bg-espresso-dark"
        >
          Add product
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Products Table */}
      <div className="overflow-x-auto rounded-xl border border-line bg-white/75">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-line bg-sand/60 text-[11px] font-semibold tracking-wider text-muted uppercase">
              <th className="px-5 py-3.5">Product</th>
              <th className="px-5 py-3.5">Category</th>
              <th className="px-5 py-3.5">Brand / Style</th>
              <th className="px-5 py-3.5">Color</th>
              <th className="px-5 py-3.5">Price</th>
              <th className="px-5 py-3.5">Size / Coverage</th>
              <th className="px-5 py-3.5 text-right"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line text-sm">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-5 py-8 text-center text-muted">
                  Loading products...
                </td>
              </tr>
            ) : products.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-5 py-8 text-center text-muted">
                  No products found. Click "Add product" to create one.
                </td>
              </tr>
            ) : (
              products.map((p) => (
                <tr key={p.product_id} className="align-top transition hover:bg-sand/25">
                  <td className="px-5 py-4">
                    <div className="font-medium text-ink">{p.name}</div>
                    {p.description && (
                      <div className="mt-1 max-w-[200px] text-xs leading-relaxed text-muted">
                        {p.description}
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-4 text-ink">{p.category}</td>
                  <td className="px-5 py-4 text-ink">
                    {p.manufacturer} · {p.style}
                  </td>
                  <td className="px-5 py-4 text-ink">{p.color}</td>
                  <td className="px-5 py-4 whitespace-nowrap text-ink">
                    ${Number(p.unit_price).toFixed(2)}/{p.pricing_unit}
                  </td>
                  <td className="px-5 py-4 text-ink">{formatSizeCoverage(p)}</td>
                  <td className="px-5 py-4">
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => handleOpenEdit(p)}
                        className="cursor-pointer rounded-md border border-line bg-cream px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-sand"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleDelete(p.product_id, p.name)}
                        className="cursor-pointer rounded-md border border-red-200 bg-cream px-3 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-50"
                      >
                        Remove
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-line bg-cream p-6 shadow-xl">
            <h2 className="mb-4 font-serif text-xl font-semibold text-ink">
              {editingId ? 'Edit product' : 'Add product'}
            </h2>

            {formError && (
              <p role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {formError}
              </p>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5 text-sm">
              <div>
                <label htmlFor="product-name" className="mb-1 block text-xs font-medium text-muted">Product Name *</label>
                <input
                  id="product-name"
                  type="text"
                  required
                  maxLength={100}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g., Solid oak hardwood"
                  className="w-full rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="product-category" className="mb-1 block text-xs font-medium text-muted">Category / Type *</label>
                  <select
                    id="product-category"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none"
                  >
                    <option value="Hardwood">Hardwood</option>
                    <option value="Engineered wood">Engineered wood</option>
                    <option value="Vinyl plank">Vinyl plank</option>
                    <option value="Porcelain tile">Porcelain tile</option>
                    <option value="Ceramic tile">Ceramic tile</option>
                    <option value="Laminate">Laminate</option>
                    <option value="Carpet">Carpet</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="product-color" className="mb-1 block text-xs font-medium text-muted">Color *</label>
                  <input
                    id="product-color"
                    type="text"
                    required
                    maxLength={50}
                    value={form.color}
                    onChange={(e) => setForm({ ...form, color: e.target.value })}
                    placeholder="e.g., Natural"
                    className="w-full rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="product-manufacturer" className="mb-1 block text-xs font-medium text-muted">Manufacturer / Brand *</label>
                  <input
                    id="product-manufacturer"
                    type="text"
                    required
                    maxLength={100}
                    value={form.manufacturer}
                    onChange={(e) => setForm({ ...form, manufacturer: e.target.value })}
                    placeholder="e.g., Bruce"
                    className="w-full rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="product-style" className="mb-1 block text-xs font-medium text-muted">Material / Style *</label>
                  <input
                    id="product-style"
                    type="text"
                    required
                    maxLength={100}
                    value={form.style}
                    onChange={(e) => setForm({ ...form, style: e.target.value })}
                    placeholder='e.g., Plank 3¼"'
                    className="w-full rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="product-unit_price" className="mb-1 block text-xs font-medium text-muted">Unit Price ($) *</label>
                  <input
                    id="product-unit_price"
                    type="number"
                    step="0.01"
                    min="0"
                    max="99999999.99"
                    required
                    value={form.unit_price}
                    onChange={(e) => setForm({ ...form, unit_price: e.target.value })}
                    placeholder="7.50"
                    className="w-full rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="product-pricing_unit" className="mb-1 block text-xs font-medium text-muted">Pricing Unit *</label>
                  <select
                    id="product-pricing_unit"
                    value={form.pricing_unit}
                    onChange={(e) => setForm({ ...form, pricing_unit: e.target.value })}
                    className="w-full rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none"
                  >
                    <option value="sq ft">per sq ft</option>
                    <option value="box">per box</option>
                    <option value="piece">per piece</option>
                    <option value="roll">per roll</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="product-dimensions" className="mb-1 block text-xs font-medium text-muted">Dimensions (optional)</label>
                  <input
                    id="product-dimensions"
                    type="text"
                    maxLength={50}
                    value={form.dimensions}
                    onChange={(e) => setForm({ ...form, dimensions: e.target.value })}
                    placeholder='e.g., 12" × 24" or 12&apos; roll'
                    className="w-full rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="product-coverage_per_box" className="mb-1 block text-xs font-medium text-muted">Sq. Ft. / Box (optional)</label>
                  <input
                    id="product-coverage_per_box"
                    type="number"
                    step="0.01"
                    min="0"
                    max="999999.99"
                    value={form.coverage_per_box}
                    onChange={(e) => setForm({ ...form, coverage_per_box: e.target.value })}
                    placeholder="22.0"
                    className="w-full rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="product-description" className="mb-1 block text-xs font-medium text-muted">Description (optional)</label>
                <textarea
                  id="product-description"
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="e.g., Classic solid oak, refinishable."
                  className="w-full rounded-md border border-line bg-white px-3 py-2 text-ink focus:border-espresso focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="cursor-pointer rounded-md border border-line bg-cream px-4 py-2 font-medium text-ink hover:bg-sand"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="cursor-pointer rounded-md bg-espresso px-4 py-2 font-medium text-cream hover:bg-espresso-dark disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingId ? 'Update product' : 'Save product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}