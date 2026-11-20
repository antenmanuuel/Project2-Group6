import { Router } from 'express'
import pool from '../db.js'
import { requireAdmin, requireAuth } from '../auth.js'
import { deleteProductImage, productImageUrl, uploadProductImage } from '../upload.js'

const router = Router()

// Every admin route needs a logged-in admin.
router.use(requireAuth, requireAdmin)

// GET /api/admin/overview
// The greeting and first name both come from MySQL: the time of day from the database
// clock, the name from the admin's row in Client. Also lists sign-ups waiting for approval.
router.get('/overview', async (req, res) => {
  const [rows] = await pool.execute(
    `SELECT
       CASE
         WHEN HOUR(NOW()) < 12 THEN 'Good morning'
         WHEN HOUR(NOW()) < 18 THEN 'Good afternoon'
         ELSE 'Good evening'
       END AS greeting,
       first_name
     FROM Client
     WHERE client_id = ?`,
    [req.client.client_id],
  )

  const [pending] = await pool.execute(
    `SELECT client_id, CONCAT(first_name, ' ', last_name) AS full_name FROM Client
     WHERE role = 'client' AND status = 'pending'
     ORDER BY created_at`,
  )

  res.json({
    greeting: rows[0].greeting,
    firstName: rows[0].first_name,
    // There are no requests, quotes, orders or bills tables yet, so these are all 0.
    // Each one becomes a COUNT/SUM query when its table is added.
    stats: { newRequests: 0, openQuotes: 0, activeOrders: 0, unpaidBills: 0 },
    pendingSignups: pending.map((row) => ({ id: row.client_id, fullName: row.full_name })),
  })
})

// GET /api/admin/clients — every client account (admins are left out).
router.get('/clients', async (req, res) => {
  const [rows] = await pool.execute(
    `SELECT client_id, CONCAT(first_name, ' ', last_name) AS full_name,
            email, phone, address, city, state, status, created_at
     FROM Client
     WHERE role = 'client'
     ORDER BY client_id`,
  )
  res.json({
    clients: rows.map((row) => ({
      id: row.client_id,
      fullName: row.full_name,
      email: row.email,
      phone: row.phone,
      address: row.address,
      city: row.city,
      state: row.state,
      status: row.status,
      createdAt: row.created_at,
    })),
  })
})

// GET /api/admin/clients/:id — one client's full details.
router.get('/clients/:id', async (req, res) => {
  const [rows] = await pool.execute(
    `SELECT client_id, CONCAT(first_name, ' ', last_name) AS full_name,
            email, phone, address, city, state, zip_code, country, status, created_at
     FROM Client
     WHERE client_id = ? AND role = 'client'`,
    [req.params.id],
  )
  const row = rows[0]
  if (!row) return res.status(404).json({ error: 'Client not found.' })

  res.json({
    client: {
      id: row.client_id,
      fullName: row.full_name,
      email: row.email,
      phone: row.phone,
      address: row.address,
      city: row.city,
      state: row.state,
      zipCode: row.zip_code,
      country: row.country,
      status: row.status,
      createdAt: row.created_at,
    },
  })
})

// PATCH /api/admin/clients/:id/status
// Body: { status: 'active' | 'disabled' }. Used for Approve, Disable and Re-enable.
router.patch('/clients/:id/status', async (req, res) => {
  const { status } = req.body ?? {}
  if (status !== 'active' && status !== 'disabled') {
    return res.status(400).json({ error: "Status must be 'active' or 'disabled'." })
  }

  const [result] = await pool.execute(
    "UPDATE Client SET status = ? WHERE client_id = ? AND role = 'client'",
    [status, req.params.id],
  )
  if (result.affectedRows === 0) return res.status(404).json({ error: 'Client not found.' })
  res.json({ id: Number(req.params.id), status })
})

// DELETE /api/admin/clients/:id — used for Delete, and Decline on a pending sign-up.
router.delete('/clients/:id', async (req, res) => {
  const [result] = await pool.execute("DELETE FROM Client WHERE client_id = ? AND role = 'client'", [
    req.params.id,
  ])
  if (result.affectedRows === 0) return res.status(404).json({ error: 'Client not found.' })
  res.status(204).end()
})


const PRICING_UNITS = ['sq ft', 'box', 'piece', 'roll']
const MAX_PRICE = 99999999.99 // largest value DECIMAL(10,2) can hold
// A plain number with at most 2 decimal places, e.g. 7, 7.5 or 7.50 (so nothing gets rounded when saved).
const MONEY_PATTERN = /^\d+(\.\d{1,2})?$/

// Checks a product from the Add/Edit form. Returns { errors, product }:
// errors maps field name -> message (empty when valid), product holds the cleaned values to save.
function validateProduct(body = {}) {
  const text = (value) => (typeof value === 'string' ? value.trim() : '')
  const errors = {}

  // Required text fields and the longest value each database column holds.
  const required = [
    ['name', 'Name', 100],
    ['category', 'Category', 50],
    ['manufacturer', 'Manufacturer', 100],
    ['style', 'Material / style', 100],
    ['color', 'Color', 50],
  ]
  for (const [field, label, max] of required) {
    const value = text(body[field])
    if (!value) errors[field] = `${label} is required.`
    else if (value.length > max) errors[field] = `${label} must be ${max} characters or fewer.`
  }

  const dimensions = text(body.dimensions)
  if (dimensions.length > 50) errors.dimensions = 'Dimensions must be 50 characters or fewer.'

  const priceText = String(body.unit_price ?? '').trim()
  const price = Number(priceText)
  if (priceText === '' || !Number.isFinite(price)) {
    errors.unit_price = 'Unit price is required.'
  } else if (price < 0) {
    errors.unit_price = "Unit price can't be negative."
  } else if (!MONEY_PATTERN.test(priceText)) {
    errors.unit_price = 'Enter a price like 7.50 (up to 2 decimal places).'
  } else if (price > MAX_PRICE) {
    errors.unit_price = 'Unit price is too large.'
  }

  const pricingUnit = text(body.pricing_unit) || 'sq ft'
  if (!PRICING_UNITS.includes(pricingUnit)) errors.pricing_unit = 'Choose a valid pricing unit.'

  let coverage = null
  if (body.coverage_per_box !== '' && body.coverage_per_box != null) {
    coverage = Number(body.coverage_per_box)
    if (!Number.isFinite(coverage) || coverage < 0 || coverage > 999999.99 || !MONEY_PATTERN.test(String(body.coverage_per_box).trim())) {
      errors.coverage_per_box = 'Coverage must be a number between 0 and 999,999.99, with up to 2 decimal places.'
    }
  }

  const product = {
    name: text(body.name),
    description: text(body.description) || null,
    category: text(body.category),
    manufacturer: text(body.manufacturer),
    style: text(body.style),
    color: text(body.color),
    unit_price: price,
    pricing_unit: pricingUnit,
    dimensions: dimensions || null,
    coverage_per_box: coverage,
  }
  return { errors, product }
}

// Sends 400 with the field errors when the form has problems. Returns true if it did.
function rejectInvalid(res, errors) {
  if (Object.keys(errors).length === 0) return false
  res.status(400).json({ error: Object.values(errors)[0], fields: errors })
  return true
}

const productValues = (p) => [
  p.name,
  p.description,
  p.category,
  p.manufacturer,
  p.style,
  p.color,
  p.unit_price,
  p.pricing_unit,
  p.dimensions,
  p.coverage_per_box,
  p.image_url,
]

const findProduct = async (id) => {
  const [rows] = await pool.execute('SELECT * FROM Product WHERE product_id = ?', [id])
  return rows[0]
}

// GET /api/admin/products — the whole catalog.
router.get('/products', async (req, res) => {
  const [rows] = await pool.execute('SELECT * FROM Product ORDER BY product_id ASC')
  res.json(rows)
})

// POST /api/admin/products — add a product. The form is sent as multipart/form-data
// so it can carry an optional "image" file.
router.post('/products', uploadProductImage, async (req, res) => {
  const { errors, product } = validateProduct(req.body)
  if (Object.keys(errors).length > 0) {
    await deleteProductImage(req.file && productImageUrl(req.file)) // don't keep a photo for a product that wasn't saved
    return rejectInvalid(res, errors)
  }
  product.image_url = req.file ? productImageUrl(req.file) : null

  const [result] = await pool.execute(
    `INSERT INTO Product
      (name, description, category, manufacturer, style, color, unit_price, pricing_unit, dimensions, coverage_per_box, image_url)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    productValues(product),
  )
  res.status(201).json(await findProduct(result.insertId))
})

// PUT /api/admin/products/:id — edit a product. A new "image" file replaces the old photo;
// remove_image = "true" clears it; otherwise the current photo stays.
router.put('/products/:id', uploadProductImage, async (req, res) => {
  const newImage = req.file ? productImageUrl(req.file) : null
  const existing = await findProduct(req.params.id)
  if (!existing) {
    await deleteProductImage(newImage)
    return res.status(404).json({ error: 'Product not found.' })
  }

  const { errors, product } = validateProduct(req.body)
  if (Object.keys(errors).length > 0) {
    await deleteProductImage(newImage)
    return rejectInvalid(res, errors)
  }

  if (newImage) product.image_url = newImage
  else if (req.body.remove_image === 'true') product.image_url = null
  else product.image_url = existing.image_url

  await pool.execute(
    `UPDATE Product SET
      name = ?, description = ?, category = ?, manufacturer = ?, style = ?,
      color = ?, unit_price = ?, pricing_unit = ?, dimensions = ?, coverage_per_box = ?, image_url = ?
     WHERE product_id = ?`,
    [...productValues(product), req.params.id],
  )
  // The old photo isn't used any more once it's replaced or removed.
  if (existing.image_url !== product.image_url) await deleteProductImage(existing.image_url)

  res.json(await findProduct(req.params.id))
})

// DELETE /api/admin/products/:id — remove a product and its photo.
router.delete('/products/:id', async (req, res) => {
  const existing = await findProduct(req.params.id)
  if (!existing) return res.status(404).json({ error: 'Product not found.' })

  await pool.execute('DELETE FROM Product WHERE product_id = ?', [req.params.id])
  await deleteProductImage(existing.image_url)
  res.status(204).end()
})

export default router
