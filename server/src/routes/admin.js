import { Router } from 'express'
import pool from '../db.js'
import { requireAdmin, requireAuth } from '../auth.js'
import { deleteProductImage, productImageUrl, uploadProductImage } from '../upload.js'

const router = Router()

// Every admin route needs a logged-in admin.
router.use(requireAuth, requireAdmin)

// GET /api/admin/overview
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

// DELETE /api/admin/clients/:id
router.delete('/clients/:id', async (req, res) => {
  const [result] = await pool.execute("DELETE FROM Client WHERE client_id = ? AND role = 'client'", [
    req.params.id,
  ])
  if (result.affectedRows === 0) return res.status(404).json({ error: 'Client not found.' })
  res.status(204).end()
})

// GET /api/admin/requests
router.get('/requests', async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT 
         q.quote_id AS request_id,
         CONCAT('R-', 1000 + q.quote_id) AS request_code,
         q.created_at,
         CONCAT(c.first_name, ' ', c.last_name) AS client_name,
         GROUP_CONCAT(r.room_name ORDER BY r.room_id SEPARATOR ', ') AS rooms,
         COALESCE(SUM(r.total_area), 0) AS total_area,
         q.budget,
         q.preferred_date,
         q.status
       FROM QuoteRequest q
       JOIN Client c ON q.client_id = c.client_id
       LEFT JOIN QuoteRoom r ON q.quote_id = r.quote_id
       GROUP BY 
         q.quote_id,
         q.created_at,
         c.first_name,
         c.last_name,
         q.budget,
         q.preferred_date,
         q.status
       ORDER BY q.quote_id DESC`
    )
    res.json(rows)
  } catch (err) {
    next(err)
  }
})


// GET /api/admin/quotes — list all quote requests with their version timeline & line items
router.get('/quotes', async (req, res, next) => {
  try {
    const [requests] = await pool.execute(
      `SELECT 
         q.quote_id,
         CONCAT('R-', 1000 + q.quote_id) AS request_code,
         CONCAT(c.first_name, ' ', c.last_name) AS client_name,
         q.budget,
         q.quoted_amount,
         q.status,
         q.created_at
       FROM QuoteRequest q
       JOIN Client c ON q.client_id = c.client_id
       ORDER BY q.quote_id DESC`,
    )

    const [versions] = await pool.execute(
      `SELECT * FROM QuoteVersion ORDER BY version_id ASC`,
    )

    const [items] = await pool.execute(
      `SELECT * FROM QuoteLineItem ORDER BY item_id ASC`,
    )

    const itemsByVersion = new Map()
    for (const item of items) {
      if (!itemsByVersion.has(item.version_id)) itemsByVersion.set(item.version_id, [])
      itemsByVersion.get(item.version_id).push(item)
    }

    const versionsByQuote = new Map()
    for (const v of versions) {
      if (!versionsByQuote.has(v.quote_id)) versionsByQuote.set(v.quote_id, [])
      versionsByQuote.get(v.quote_id).push({
        ...v,
        items: itemsByVersion.get(v.version_id) || [],
      })
    }

    const result = requests.map((q) => ({
      ...q,
      timeline: versionsByQuote.get(q.quote_id) || [],
    }))

    res.json(result)
  } catch (err) {
    next(err)
  }
})

// POST /api/admin/quotes/:id/versions — send a new or revised quote
router.post('/quotes/:id/versions', async (req, res, next) => {
  const quoteId = req.params.id
  const { note, estimated_window, items = [] } = req.body

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'At least one line item is required.' })
  }

  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()

    const [adminRows] = await conn.execute(
      'SELECT first_name FROM Client WHERE client_id = ?',
      [req.client.client_id],
    )
    const senderName = adminRows[0]?.first_name || 'Admin'

    const [countRows] = await conn.execute(
      `SELECT COUNT(*) AS cnt FROM QuoteVersion WHERE quote_id = ? AND sender_role = 'admin'`,
      [quoteId],
    )
    const versionNumber = Number(countRows[0].cnt) + 1

    const totalAmount = items.reduce((sum, item) => sum + Number(item.amount || 0), 0)

    const [vResult] = await conn.execute(
      `INSERT INTO QuoteVersion (quote_id, version_number, sender_role, sender_name, note, estimated_window, total_amount)
       VALUES (?, ?, 'admin', ?, ?, ?, ?)`,
      [quoteId, versionNumber, senderName, note || null, estimated_window || null, totalAmount],
    )

    for (const item of items) {
      await conn.execute(
        `INSERT INTO QuoteLineItem (version_id, description, amount) VALUES (?, ?, ?)`,
        [vResult.insertId, item.description.trim(), Number(item.amount)],
      )
    }

    await conn.execute(
      `UPDATE QuoteRequest SET status = 'quote_ready', quoted_amount = ? WHERE quote_id = ?`,
      [totalAmount, quoteId],
    )

    await conn.commit()
    res.status(201).json({ message: 'Quote sent', version_id: vResult.insertId })
  } catch (err) {
    await conn.rollback()
    next(err)
  } finally {
    conn.release()
  }
})

// PATCH /api/admin/quotes/:id/status — update status (e.g. accepted, declined)
router.patch('/quotes/:id/status', async (req, res, next) => {
  const { status } = req.body
  const allowed = ['pending_review', 'quote_ready', 'accepted', 'completed', 'declined']
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: 'Invalid status.' })
  }

  try {
    await pool.execute('UPDATE QuoteRequest SET status = ? WHERE quote_id = ?', [
      status,
      req.params.id,
    ])
    res.json({ quote_id: Number(req.params.id), status })
  } catch (err) {
    next(err)
  }
})

// GET /api/admin/orders — list all installation orders with room, material, quote window & bill info
router.get('/orders', async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT 
         o.order_id,
         CONCAT('O-', 1000 + o.order_id) AS order_code,
         o.quote_id,
         CONCAT('R-', 1000 + o.quote_id) AS request_code,
         CONCAT(c.first_name, ' ', c.last_name) AS client_name,
         o.scheduled_date,
         o.status,
         o.used_sqft,
         o.started_at,
         o.completed_at,
         o.created_at AS accepted_at,
         q.quoted_amount AS agreed_amount,
         COALESCE(SUM(r.total_area), 0) AS total_sqft,
         GROUP_CONCAT(DISTINCT r.flooring_label ORDER BY r.room_id SEPARATOR ', ') AS materials,
         (
           SELECT v.estimated_window
           FROM QuoteVersion v
           WHERE v.quote_id = o.quote_id AND v.sender_role = 'admin'
           ORDER BY v.version_id DESC
           LIMIT 1
         ) AS scheduled_window,
         (
           SELECT CONCAT('B-', 1000 + b.bill_id)
           FROM Bill b
           WHERE b.quote_id = o.quote_id
           ORDER BY b.bill_id DESC
           LIMIT 1
         ) AS bill_code,
         (
           SELECT b.status
           FROM Bill b
           WHERE b.quote_id = o.quote_id
           ORDER BY b.bill_id DESC
           LIMIT 1
         ) AS bill_status
       FROM InstallOrder o
       JOIN Client c ON o.client_id = c.client_id
       JOIN QuoteRequest q ON o.quote_id = q.quote_id
       LEFT JOIN QuoteRoom r ON o.quote_id = r.quote_id
       GROUP BY 
         o.order_id,
         o.quote_id,
         c.first_name,
         c.last_name,
         o.scheduled_date,
         o.status,
         o.used_sqft,
         o.started_at,
         o.completed_at,
         o.created_at,
         q.quoted_amount
       ORDER BY o.order_id DESC`,
    )
    res.json(rows)
  } catch (err) {
    next(err)
  }
})

// PATCH /api/admin/orders/:id/status — transition order between scheduled, in_progress, completed, canceled
router.patch('/orders/:id/status', async (req, res, next) => {
  const { status, used_sqft } = req.body ?? {}
  const allowed = ['scheduled', 'in_progress', 'completed', 'canceled']
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: 'Invalid order status.' })
  }

  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()

    const [rows] = await conn.execute(
      `SELECT o.order_id, o.quote_id, o.client_id, q.quoted_amount
       FROM InstallOrder o
       JOIN QuoteRequest q ON o.quote_id = q.quote_id
       WHERE o.order_id = ?`,
      [req.params.id],
    )
    const order = rows[0]
    if (!order) {
      await conn.rollback()
      return res.status(404).json({ error: 'Order not found.' })
    }

    if (status === 'in_progress') {
      await conn.execute(
        `UPDATE InstallOrder
         SET status = 'in_progress', started_at = COALESCE(started_at, NOW())
         WHERE order_id = ?`,
        [order.order_id],
      )
    } else if (status === 'completed') {
      const usedVal = used_sqft !== undefined && used_sqft !== '' && used_sqft !== null ? Number(used_sqft) : null
      await conn.execute(
        `UPDATE InstallOrder
         SET status = 'completed',
             started_at = COALESCE(started_at, NOW()),
             completed_at = NOW(),
             used_sqft = COALESCE(?, used_sqft)
         WHERE order_id = ?`,
        [usedVal, order.order_id],
      )
      await conn.execute(
        `UPDATE QuoteRequest SET status = 'completed' WHERE quote_id = ?`,
        [order.quote_id],
      )

      // Automatically generate an unpaid Bill if one doesn't exist yet for this quote
      const [existingBills] = await conn.execute(
        `SELECT bill_id FROM Bill WHERE quote_id = ? LIMIT 1`,
        [order.quote_id],
      )
      if (existingBills.length === 0 && order.quoted_amount != null) {
        await conn.execute(
          `INSERT INTO Bill (quote_id, client_id, amount, status) VALUES (?, ?, ?, 'unpaid')`,
          [order.quote_id, order.client_id, order.quoted_amount],
        )
      }
    } else if (status === 'canceled') {
      await conn.execute(
        `UPDATE InstallOrder SET status = 'canceled' WHERE order_id = ?`,
        [order.order_id],
      )
    } else {
      await conn.execute(
        `UPDATE InstallOrder SET status = 'scheduled' WHERE order_id = ?`,
        [order.order_id],
      )
    }

    await conn.commit()
    res.json({ order_id: order.order_id, status })
  } catch (err) {
    await conn.rollback()
    next(err)
  } finally {
    conn.release()
  }
})

// GET /api/admin/bills — list all bills with order/client info, days outstanding & timeline events
router.get('/bills', async (req, res, next) => {
  try {
    const [bills] = await pool.execute(
      `SELECT 
         b.bill_id,
         CONCAT('B-', 1000 + b.bill_id) AS bill_code,
         b.quote_id,
         (
           SELECT CONCAT('O-', 1000 + o.order_id)
           FROM InstallOrder o
           WHERE o.quote_id = b.quote_id
           ORDER BY o.order_id DESC
           LIMIT 1
         ) AS order_code,
         CONCAT(c.first_name, ' ', c.last_name) AS client_name,
         b.amount,
         b.status,
         b.paid_at,
         b.created_at,
         DATEDIFF(NOW(), b.created_at) AS days_outstanding
       FROM Bill b
       JOIN Client c ON b.client_id = c.client_id
       ORDER BY b.bill_id DESC`,
    )

    const [events] = await pool.execute(
      `SELECT * FROM BillEvent ORDER BY event_id ASC`,
    )

    const eventsByBill = new Map()
    for (const ev of events) {
      if (!eventsByBill.has(ev.bill_id)) eventsByBill.set(ev.bill_id, [])
      eventsByBill.get(ev.bill_id).push(ev)
    }

    const result = bills.map((b) => {
      const timeline = eventsByBill.get(b.bill_id) || []
      // Fallback initial entry if a bill was inserted before BillEvent existed
      if (timeline.length === 0) {
        timeline.push({
          event_id: `init-${b.bill_id}`,
          bill_id: b.bill_id,
          event_type: 'issued',
          version_number: 1,
          amount: b.amount,
          actor_role: 'admin',
          actor_name: 'Admin',
          note: 'Final bill.',
          created_at: b.created_at,
        })
      }
      return {
        ...b,
        days_outstanding: Math.max(0, Number(b.days_outstanding || 0)),
        is_overdue: b.status !== 'paid' && Number(b.days_outstanding || 0) >= 7,
        timeline,
      }
    })

    res.json(result)
  } catch (err) {
    next(err)
  }
})

// POST /api/admin/bills/:id/reply — admin posts a reply note on a bill thread
router.post('/bills/:id/reply', async (req, res, next) => {
  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : ''
  if (!note) {
    return res.status(400).json({ error: 'Please enter a reply message.' })
  }

  try {
    const [adminRows] = await pool.execute(
      'SELECT first_name FROM Client WHERE client_id = ?',
      [req.client.client_id],
    )
    const actorName = adminRows[0]?.first_name || 'Admin'

    const [billRows] = await pool.execute('SELECT bill_id FROM Bill WHERE bill_id = ?', [
      req.params.id,
    ])
    if (!billRows[0]) return res.status(404).json({ error: 'Bill not found.' })

    await pool.execute(
      `INSERT INTO BillEvent (bill_id, event_type, actor_role, actor_name, note)
       VALUES (?, 'reply', 'admin', ?, ?)`,
      [req.params.id, actorName, note],
    )

    res.status(201).json({ message: 'Reply added.' })
  } catch (err) {
    next(err)
  }
})

// POST /api/admin/bills/:id/revise — admin revises bill amount / applies credit and resets status to unpaid
router.post('/bills/:id/revise', async (req, res, next) => {
  const amount = Number(req.body?.amount)
  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : ''

  if (!Number.isFinite(amount) || amount < 0) {
    return res.status(400).json({ error: 'Please enter a valid non-negative bill amount.' })
  }

  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()

    const [billRows] = await conn.execute('SELECT bill_id FROM Bill WHERE bill_id = ?', [
      req.params.id,
    ])
    if (!billRows[0]) {
      await conn.rollback()
      return res.status(404).json({ error: 'Bill not found.' })
    }

    const [adminRows] = await conn.execute(
      'SELECT first_name FROM Client WHERE client_id = ?',
      [req.client.client_id],
    )
    const actorName = adminRows[0]?.first_name || 'Admin'

    const [verRows] = await conn.execute(
      `SELECT COUNT(*) AS cnt FROM BillEvent WHERE bill_id = ? AND event_type IN ('issued', 'revised')`,
      [req.params.id],
    )
    const versionNumber = Math.max(1, Number(verRows[0].cnt)) + 1

    await conn.execute(
      `UPDATE Bill SET amount = ?, status = 'unpaid', paid_at = NULL WHERE bill_id = ?`,
      [amount, req.params.id],
    )

    await conn.execute(
      `INSERT INTO BillEvent (bill_id, event_type, version_number, amount, actor_role, actor_name, note)
       VALUES (?, 'revised', ?, ?, 'admin', ?, ?)`,
      [req.params.id, versionNumber, amount, actorName, note || 'Revised bill issued.'],
    )

    await conn.commit()
    res.status(201).json({ message: 'Bill revised.' })
  } catch (err) {
    await conn.rollback()
    next(err)
  } finally {
    conn.release()
  }
})

// PATCH /api/admin/bills/:id/status — mark bill paid or disputed (supports client simulation controls)
router.patch('/bills/:id/status', async (req, res, next) => {
  const { status, note } = req.body ?? {}
  if (status !== 'paid' && status !== 'disputed') {
    return res.status(400).json({ error: "Status must be 'paid' or 'disputed'." })
  }

  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()

    const [rows] = await conn.execute(
      `SELECT b.bill_id, b.amount, CONCAT(c.first_name, ' ', c.last_name) AS client_name
       FROM Bill b
       JOIN Client c ON b.client_id = c.client_id
       WHERE b.bill_id = ?`,
      [req.params.id],
    )
    const bill = rows[0]
    if (!bill) {
      await conn.rollback()
      return res.status(404).json({ error: 'Bill not found.' })
    }

    if (status === 'paid') {
      await conn.execute(
        `UPDATE Bill SET status = 'paid', paid_at = NOW() WHERE bill_id = ?`,
        [bill.bill_id],
      )
      await conn.execute(
        `INSERT INTO BillEvent (bill_id, event_type, amount, actor_role, actor_name, note)
         VALUES (?, 'paid', ?, 'client', ?, ?)`,
        [bill.bill_id, bill.amount, bill.client_name, note?.trim() || 'Paid in full.'],
      )
    } else {
      await conn.execute(
        `UPDATE Bill SET status = 'disputed' WHERE bill_id = ?`,
        [bill.bill_id],
      )
      await conn.execute(
        `INSERT INTO BillEvent (bill_id, event_type, actor_role, actor_name, note)
         VALUES (?, 'disputed', 'client', ?, ?)`,
        [bill.bill_id, bill.client_name, note?.trim() || 'Client disputed this bill.'],
      )
    }

    await conn.commit()
    res.json({ bill_id: bill.bill_id, status })
  } catch (err) {
    await conn.rollback()
    next(err)
  } finally {
    conn.release()
  }
})
const PRICING_UNITS = ['sq ft', 'box', 'piece', 'roll']
const MAX_PRICE = 99999999.99 // largest value DECIMAL(10,2) can hold
// A plain number with at most 2 decimal places, e.g. 7, 7.5 or 7.50 (so nothing gets rounded when saved).
const MONEY_PATTERN = /^\d+(\.\d{1,2})?$/

function validateProduct(body = {}) {
  const text = (value) => (typeof value === 'string' ? value.trim() : '')
  const errors = {}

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

// GET /api/admin/products
const findProduct = async (id) => {
  const [rows] = await pool.execute('SELECT * FROM Product WHERE product_id = ?', [id])
  return rows[0]
}

// GET /api/admin/products — the whole catalog.
router.get('/products', async (req, res) => {
  const [rows] = await pool.execute('SELECT * FROM Product ORDER BY product_id ASC')
  res.json(rows)
})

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