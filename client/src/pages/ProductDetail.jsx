import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import api from '../api/client'
import { useAuth } from '../auth/AuthContext'
import SiteFooter from '../components/SiteFooter'
import SiteHeader from '../components/SiteHeader'

// Public page for one material, opened from "Materials we install" on the home page.

const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const mainButton = 'inline-block rounded-md bg-espresso px-5 py-3 text-sm font-medium text-white hover:bg-espresso-dark'

function ProductDetail() {
  const { id } = useParams()
  const { client, loading: authLoading } = useAuth()
  const [product, setProduct] = useState(null)
  const [status, setStatus] = useState('loading') // loading, ready, missing, error

  useEffect(() => {
    window.scrollTo(0, 0)
    api
      .get(`/products/${id}`)
      .then(({ data }) => {
        setProduct(data)
        setStatus('ready')
      })
      .catch((err) => setStatus(err.response?.status === 404 ? 'missing' : 'error'))
  }, [id])

  // Only show the details Anna filled in.
  const details = product
    ? [
        ['Type', product.category],
        ['Brand', product.manufacturer],
        ['Material / style', product.style],
        ['Color', product.color],
        ['Dimensions', product.dimensions],
        ['Coverage per box', product.coverage_per_box != null ? `${Number(product.coverage_per_box)} sq ft` : null],
      ].filter(([, value]) => value)
    : []

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-6 pb-20 sm:px-6">
        <Link to="/#materials" className="text-sm text-muted hover:text-ink">
          ← All materials
        </Link>

        {status === 'loading' && <p className="mt-10 text-sm text-muted">Loading material...</p>}
        {status === 'missing' && <p className="mt-10 text-sm text-muted">This material is no longer in our catalog.</p>}
        {status === 'error' && (
          <p className="mt-10 text-sm text-muted">We couldn't load this material right now. Please try again later.</p>
        )}

        {status === 'ready' && (
          <div className="mt-6 grid gap-10 md:grid-cols-2">
            <div className="aspect-square overflow-hidden rounded-lg bg-sand shadow-lg shadow-espresso/10">
              {product.image_url ? (
                <img src={product.image_url} alt={product.name} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-muted">Photo coming soon</div>
              )}
            </div>

            <div>
              <p className="text-xs font-semibold tracking-[0.14em] text-copper uppercase">{product.category}</p>
              <h1 className="mt-2 font-serif text-4xl font-medium tracking-tight">{product.name}</h1>
              <p className="mt-4 text-sm text-muted">
                <span className="text-3xl font-semibold text-ink">{price.format(product.unit_price)}</span> /{' '}
                {product.pricing_unit}
              </p>
              <p className="mt-1 text-xs text-muted">Material price before installation.</p>

              {product.description && (
                <p className="mt-6 leading-relaxed whitespace-pre-line text-ink/80">{product.description}</p>
              )}

              <dl className="mt-8 divide-y divide-line border-y border-line text-sm">
                {details.map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-4 py-3">
                    <dt className="text-muted">{label}</dt>
                    <dd className="text-right font-medium">{value}</dd>
                  </div>
                ))}
              </dl>

              {/* Next step depends on who is looking: visitors register, clients request a quote. */}
              <div className="mt-8">
                {!authLoading && !client && (
                  <Link to="/register" className={mainButton}>
                    Register to request a quote
                  </Link>
                )}
                {client?.role === 'client' && (
                  <Link to={`/request-quote?product=${product.product_id}`} className={mainButton}>
                    Request a quote with this floor
                  </Link>
                )}
                {client?.role === 'admin' && (
                  <Link to="/admin/products" className={mainButton}>
                    Edit in Products
                  </Link>
                )}
              </div>
              <p className="mt-3 text-xs text-muted">
                Your quote includes exact quantities, installation and any removal of the old floor.
              </p>
            </div>
          </div>
        )}
      </main>

      <SiteFooter />
    </div>
  )
}

export default ProductDetail
