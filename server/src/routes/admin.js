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

  const [[stats]] = await pool.execute(
    `SELECT
       (SELECT COUNT(*) FROM QuoteRequest WHERE status = 'pending_review') AS new_requests,
       (SELECT COUNT(*) FROM QuoteRequest WHERE status = 'quote_ready') AS open_quotes,
       (SELECT COUNT(*) FROM InstallOrder WHERE status IN ('scheduled', 'in_progress')) AS active_orders,
       (SELECT COUNT(*) FROM Bill WHERE status IN ('unpaid', 'disputed')) AS unpaid_bills,
       (SELECT COALESCE(SUM(amount), 0) FROM Bill WHERE status IN ('unpaid', 'disputed')) AS amount_due`,
  )

  // Requests waiting on Anna: new ones, and ones where the client sent a counter-offer.
  const [waiting] = await pool.execute(
    `SELECT q.quote_id, CONCAT(c.first_name, ' ', c.last_name) AS full_name,
       EXISTS (SELECT 1 FROM QuoteVersion v WHERE v.quote_id = q.quote_id AND v.sender_role = 'client') AS countered
     FROM QuoteRequest q
     JOIN Client c ON c.client_id = q.client_id
     WHERE q.status = 'pending_review'
     ORDER BY q.updated_at`,
  )

  // Quotes the client accepted: the order is scheduled but the installation hasn't started yet.
  const [accepted] = await pool.execute(
    `SELECT o.order_id, o.quote_id, o.scheduled_date, CONCAT(c.first_name, ' ', c.last_name) AS full_name
     FROM InstallOrder o
     JOIN Client c ON c.client_id = o.client_id
     WHERE o.status = 'scheduled'
     ORDER BY o.created_at`,
  )

  // Requests the client rejected or cancelled in the last 7 days (quoted_amount is set once Anna sent a quote).
  const [declined] = await pool.execute(
    `SELECT q.quote_id, q.quoted_amount, CONCAT(c.first_name, ' ', c.last_name) AS full_name
     FROM QuoteRequest q
     JOIN Client c ON c.client_id = q.client_id
     WHERE q.status = 'declined' AND q.updated_at >= NOW() - INTERVAL 7 DAY
     ORDER BY q.updated_at DESC`,
  )

  // Bills to know about: disputed, waiting for payment, or paid in the last 7 days.
  const [bills] = await pool.execute(
    `SELECT b.bill_id, b.quote_id, b.status, b.amount, CONCAT(c.first_name, ' ', c.last_name) AS full_name,
       DATEDIFF(NOW(), b.created_at) AS days_outstanding
     FROM Bill b
     JOIN Client c ON c.client_id = b.client_id
     WHERE b.status IN ('disputed', 'unpaid')
        OR (b.status = 'paid' AND b.paid_at >= NOW() - INTERVAL 7 DAY)
     ORDER BY b.created_at`,
  )

  res.json({
    greeting: rows[0].greeting,
    firstName: rows[0].first_name,
    stats: {
      newRequests: Number(stats.new_requests),
      openQuotes: Number(stats.open_quotes),
      activeOrders: Number(stats.active_orders),
      unpaidBills: Number(stats.unpaid_bills),
      amountDue: Number(stats.amount_due),
    },
    pendingSignups: pending.map((row) => ({ id: row.client_id, fullName: row.full_name })),
    waitingRequests: waiting.map((row) => ({
      id: row.quote_id,
      code: `R-${1000 + row.quote_id}`,
      fullName: row.full_name,
      countered: Boolean(row.countered),
    })),
    acceptedOrders: accepted.map((row) => ({
      id: row.order_id,
      requestCode: `R-${1000 + row.quote_id}`,
      fullName: row.full_name,
      scheduledDate: row.scheduled_date,
    })),
    declinedRequests: declined.map((row) => ({
      id: row.quote_id,
      code: `R-${1000 + row.quote_id}`,
      fullName: row.full_name,
      wasQuoted: row.quoted_amount !== null,
    })),
    bills: bills.map((row) => ({
      id: row.bill_id,
      code: `B-${1000 + row.bill_id}`,
      requestCode: `R-${1000 + row.quote_id}`,
      fullName: row.full_name,
      status: row.status,
      amount: Number(row.amount),
      overdue: row.status !== 'paid' && Number(row.days_outstanding) > 7,
    })),
  })
})

// GET /api/admin/reports?month=YYYY-MM — Anna's 10 dashboard queries (Part 3 of the spec).
// Admin rows are always left out (role = 'client'). The same SQL is in sql.txt, labeled Query 1 to 10.
// A bill's date is Bill.created_at. A bill is overdue once it has been unpaid for more than 7 days.
const REPORT_QUERIES = {
  // Query 1. Best customers: the 5 clients who paid the most on completed, paid projects.
  bestCustomers: `
    SELECT c.client_id, CONCAT(c.first_name, ' ', c.last_name) AS client_name,
      COUNT(DISTINCT o.order_id) AS completed_projects, SUM(b.amount) AS total_paid
    FROM Client c
    JOIN Bill b ON b.client_id = c.client_id AND b.status = 'paid'
    JOIN InstallOrder o ON o.quote_id = b.quote_id AND o.status = 'completed'
    WHERE c.role = 'client'
    GROUP BY c.client_id
    ORDER BY total_paid DESC
    LIMIT 5`,

  // Query 2. Window shoppers: 3 or more requests, and never accepted a quote.
  windowShoppers: `
    SELECT c.client_id, CONCAT(c.first_name, ' ', c.last_name) AS client_name, c.email,
      COUNT(*) AS requests, MAX(q.created_at) AS last_request
    FROM Client c
    JOIN QuoteRequest q ON q.client_id = c.client_id
    WHERE c.role = 'client'
    GROUP BY c.client_id
    HAVING COUNT(*) >= 3 AND SUM(q.status IN ('accepted', 'completed')) = 0
    ORDER BY requests DESC`,

  // Query 3 (monthSales) takes the month as a parameter, so it is in MONTH_SALES_QUERY below.

  // Query 4. Registered but inactive: clients who never submitted a request.
  inactiveClients: `
    SELECT c.client_id, CONCAT(c.first_name, ' ', c.last_name) AS client_name, c.email, c.status,
      c.created_at AS registered
    FROM Client c
    WHERE c.role = 'client'
      AND NOT EXISTS (SELECT 1 FROM QuoteRequest q WHERE q.client_id = c.client_id)
    ORDER BY c.created_at`,

  // Query 5. Largest flooring project: the completed project(s) with the most installed sq ft (ties included).
  largestProject: `
    SELECT o.order_id, o.quote_id, CONCAT(c.first_name, ' ', c.last_name) AS client_name,
      SUM(r.total_area) AS total_sqft, o.completed_at,
      COALESCE((SELECT b.amount FROM Bill b WHERE b.quote_id = o.quote_id ORDER BY b.bill_id DESC LIMIT 1),
               q.quoted_amount) AS total_price
    FROM InstallOrder o
    JOIN QuoteRequest q ON q.quote_id = o.quote_id
    JOIN Client c ON c.client_id = o.client_id
    JOIN QuoteRoom r ON r.quote_id = o.quote_id
    WHERE o.status = 'completed'
    GROUP BY o.order_id
    HAVING total_sqft = (
      SELECT MAX(area) FROM (
        SELECT SUM(r2.total_area) AS area
        FROM InstallOrder o2
        JOIN QuoteRoom r2 ON r2.quote_id = o2.quote_id
        WHERE o2.status = 'completed'
        GROUP BY o2.order_id
      ) AS areas
    )`,

  // Query 6. Most popular flooring: installed sq ft per product, most to least.
  //          Products never installed are still listed, with 0.
  popularMaterials: `
    SELECT p.product_id, p.name, p.category,
      COALESCE(SUM(r.total_area), 0) AS installed_sqft, COUNT(DISTINCT o.order_id) AS projects
    FROM Product p
    LEFT JOIN (QuoteRoom r JOIN InstallOrder o ON o.quote_id = r.quote_id AND o.status = 'completed')
      ON r.product_id = p.product_id
    GROUP BY p.product_id
    ORDER BY installed_sqft DESC, p.name`,

  // Query 7. Material cost analysis: completed projects that used at least 10% more material than estimated.
  //          Estimated quantity = rooms' area x (1 + the accepted quote's waste %).
  //          Additional cost = extra sq ft x the projects' average price per sq ft.
  materialOverrun: `
    SELECT order_id, quote_id, client_name, products,
      ROUND(estimated_sqft, 2) AS estimated_sqft, used_sqft,
      ROUND((used_sqft / estimated_sqft - 1) * 100, 1) AS pct_over,
      ROUND((used_sqft - estimated_sqft) * avg_price, 2) AS extra_cost
    FROM (
      SELECT o.order_id, o.quote_id, CONCAT(c.first_name, ' ', c.last_name) AS client_name,
        GROUP_CONCAT(DISTINCT r.flooring_label ORDER BY r.room_id SEPARATOR ', ') AS products,
        SUM(r.total_area) * (1 + COALESCE((
          SELECT v.waste_pct FROM QuoteVersion v
          WHERE v.quote_id = o.quote_id AND v.sender_role = 'admin'
          ORDER BY v.version_id DESC LIMIT 1
        ), 0) / 100) AS estimated_sqft,
        o.used_sqft,
        SUM(r.total_area * p.unit_price) / SUM(r.total_area) AS avg_price
      FROM InstallOrder o
      JOIN Client c ON c.client_id = o.client_id
      JOIN QuoteRoom r ON r.quote_id = o.quote_id
      LEFT JOIN Product p ON p.product_id = r.product_id
      WHERE o.status = 'completed' AND o.used_sqft IS NOT NULL
      GROUP BY o.order_id
    ) AS projects
    WHERE used_sqft >= estimated_sqft * 1.10
    ORDER BY pct_over DESC`,

  // Query 8. Overdue bills: unpaid (or disputed) bills outstanding for more than 7 days.
  overdueBills: `
    SELECT b.bill_id, CONCAT(c.first_name, ' ', c.last_name) AS client_name, b.created_at AS bill_date,
      b.amount AS amount_due, b.status, DATEDIFF(NOW(), b.created_at) AS days_outstanding
    FROM Bill b
    JOIN Client c ON c.client_id = b.client_id
    WHERE c.role = 'client' AND b.status IN ('unpaid', 'disputed')
      AND b.created_at < NOW() - INTERVAL 7 DAY
    ORDER BY days_outstanding DESC`,

  // Query 9. Problem customers: at least 2 overdue bills, and never paid an overdue bill within
  //          7 days after it became overdue (that is, within 14 days of the bill date).
  problemCustomers: `
    SELECT c.client_id, CONCAT(c.first_name, ' ', c.last_name) AS client_name, c.email,
      SUM(b.paid_at > b.created_at + INTERVAL 7 DAY
          OR (b.paid_at IS NULL AND b.created_at < NOW() - INTERVAL 7 DAY)) AS overdue_bills,
      SUM(b.status <> 'paid' AND b.created_at < NOW() - INTERVAL 7 DAY) AS still_unpaid
    FROM Client c
    JOIN Bill b ON b.client_id = c.client_id
    WHERE c.role = 'client'
    GROUP BY c.client_id
    HAVING overdue_bills >= 2
      AND SUM(b.paid_at > b.created_at + INTERVAL 7 DAY AND b.paid_at <= b.created_at + INTERVAL 14 DAY) = 0
    ORDER BY overdue_bills DESC`,

  // Query 10. Excellent customers: every bill paid within 24 hours of the bill date, at least 1 paid bill.
  excellentCustomers: `
    SELECT c.client_id, CONCAT(c.first_name, ' ', c.last_name) AS client_name,
      COUNT(*) AS bills, SUM(b.amount) AS total_paid,
      ROUND(AVG(TIMESTAMPDIFF(MINUTE, b.created_at, b.paid_at)) / 60, 1) AS avg_hours_to_pay
    FROM Client c
    JOIN Bill b ON b.client_id = c.client_id
    WHERE c.role = 'client'
    GROUP BY c.client_id
    HAVING SUM(b.status = 'paid') >= 1
      AND SUM(b.status = 'paid' AND b.paid_at <= b.created_at + INTERVAL 24 HOUR) = COUNT(*)
    ORDER BY avg_hours_to_pay`,
}

// Query 3. This month's flooring sales: quotes accepted in the chosen month (an order is created on acceptance).
const MONTH_SALES_QUERY = `
  SELECT o.order_id, q.quote_id, CONCAT(c.first_name, ' ', c.last_name) AS client_name,
    GROUP_CONCAT(r.room_name ORDER BY r.room_id SEPARATOR ', ') AS rooms,
    o.created_at AS accepted_at, q.quoted_amount, o.scheduled_date
  FROM InstallOrder o
  JOIN QuoteRequest q ON q.quote_id = o.quote_id
  JOIN Client c ON c.client_id = o.client_id
  LEFT JOIN QuoteRoom r ON r.quote_id = o.quote_id
  WHERE YEAR(o.created_at) = ? AND MONTH(o.created_at) = ?
  GROUP BY o.order_id
  ORDER BY o.created_at`

// For the dashboard's sales chart: accepted quotes per month over the last 12 months
// (the same sales as Query 3, grouped by month).
const SALES_BY_MONTH_QUERY = `
  SELECT DATE_FORMAT(o.created_at, '%Y-%m') AS month, COUNT(*) AS quotes, SUM(q.quoted_amount) AS total
  FROM InstallOrder o
  JOIN QuoteRequest q ON q.quote_id = o.quote_id
  WHERE o.created_at >= DATE_FORMAT(CURDATE() - INTERVAL 11 MONTH, '%Y-%m-01')
  GROUP BY month
  ORDER BY month`

router.get('/reports', async (req, res, next) => {
  // The month for Query 3, e.g. "2026-03". Defaults to this month.
  const today = new Date()
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month ?? '')
    ? req.query.month
    : `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
  const [year, monthNumber] = month.split('-').map(Number)

  try {
    const reports = { month }
    for (const [name, sql] of Object.entries(REPORT_QUERIES)) {
      const [rows] = await pool.query(sql)
      reports[name] = rows
    }
    const [monthRows] = await pool.execute(MONTH_SALES_QUERY, [year, monthNumber])
    reports.monthSales = monthRows
    const [salesByMonth] = await pool.query(SALES_BY_MONTH_QUERY)
    reports.salesByMonth = salesByMonth
    res.json(reports)
  } catch (err) {
    next(err)
  }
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

// GET /api/admin/requests/:id — everything about one request: client, rooms, photos and every quote/reply
router.get('/requests/:id', async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT q.quote_id, CONCAT('R-', 1000 + q.quote_id) AS request_code, q.service_address,
         q.preferred_date, q.preferred_date_end, q.budget, q.notes, q.status, q.quoted_amount,
         q.rejection_reason, q.created_at,
         c.client_id, CONCAT(c.first_name, ' ', c.last_name) AS client_name, c.email, c.phone
       FROM QuoteRequest q
       JOIN Client c ON c.client_id = q.client_id
       WHERE q.quote_id = ?`,
      [req.params.id],
    )
    if (!rows[0]) return res.status(404).json({ error: 'Request not found.' })

    const [rooms] = await pool.execute(
      `SELECT r.*, p.unit_price, p.pricing_unit
       FROM QuoteRoom r
       LEFT JOIN Product p ON p.product_id = r.product_id
       WHERE r.quote_id = ?
       ORDER BY r.room_id`,
      [req.params.id],
    )
    const [photos] = await pool.execute(
      'SELECT photo_id, image_url FROM RequestPhoto WHERE quote_id = ? ORDER BY photo_id',
      [req.params.id],
    )
    const [versions] = await pool.execute('SELECT * FROM QuoteVersion WHERE quote_id = ? ORDER BY version_id', [
      req.params.id,
    ])
    const [items] = await pool.execute(
      `SELECT i.* FROM QuoteLineItem i JOIN QuoteVersion v ON v.version_id = i.version_id
       WHERE v.quote_id = ? ORDER BY i.item_id`,
      [req.params.id],
    )
    const timeline = versions.map((v) => ({ ...v, items: items.filter((i) => i.version_id === v.version_id) }))
    const totalArea = rooms.reduce((sum, r) => sum + Number(r.total_area), 0)

    res.json({ ...rows[0], total_area: totalArea, rooms, photos, timeline })
  } catch (err) {
    next(err)
  }
})

// POST /api/admin/requests/:id/reject — Anna rejects a request and explains why. Body: { reason }
router.post('/requests/:id/reject', async (req, res, next) => {
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : ''
  if (!reason) return res.status(400).json({ error: 'Please explain why the request is rejected.' })
  try {
    const [result] = await pool.execute(
      `UPDATE QuoteRequest SET status = 'rejected', rejection_reason = ?
       WHERE quote_id = ? AND status IN ('pending_review', 'quote_ready')`,
      [reason, req.params.id],
    )
    if (result.affectedRows === 0) {
      return res.status(409).json({ error: 'This request is already closed.' })
    }
    res.json({ message: 'Request rejected.' })
  } catch (err) {
    next(err)
  }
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
         q.preferred_date_end,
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
         q.created_at,
         (SELECT COALESCE(SUM(r.total_area), 0) FROM QuoteRoom r WHERE r.quote_id = q.quote_id) AS total_area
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

const LINE_CATEGORIES = ['material', 'removal', 'labor', 'underlayment', 'trim', 'stairs', 'delivery', 'other', 'discount']

// POST /api/admin/quotes/:id/versions — send a new or revised quote
router.post('/quotes/:id/versions', async (req, res, next) => {
  const quoteId = req.params.id
  const { note, estimated_window, items = [] } = req.body
  const wastePct = Number(req.body?.waste_pct ?? 10)

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'At least one line item is required.' })
  }
  if (!Number.isFinite(wastePct) || wastePct < 0 || wastePct > 100) {
    return res.status(400).json({ error: 'Waste % must be between 0 and 100.' })
  }
  // Each line: a type, a description, an optional quantity and an amount (discounts are negative).
  for (const item of items) {
    const amount = Number(item?.amount)
    const quantity = item?.quantity === '' || item?.quantity == null ? null : Number(item.quantity)
    if (!LINE_CATEGORIES.includes(item?.category) || !item?.description?.trim() || !Number.isFinite(amount)) {
      return res.status(400).json({ error: 'Every line item needs a type, a description and an amount.' })
    }
    if (item.category === 'discount' ? amount > 0 : amount < 0) {
      return res.status(400).json({ error: 'Only a discount line can be negative.' })
    }
    if (quantity !== null && !(quantity >= 0)) {
      return res.status(400).json({ error: 'Quantity must be 0 or more.' })
    }
  }
  const totalAmount = Math.round(items.reduce((sum, item) => sum + Number(item.amount), 0) * 100) / 100
  if (totalAmount < 0) return res.status(400).json({ error: 'The quote total cannot be negative.' })

  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()

    const [adminRows] = await conn.execute(
      'SELECT first_name FROM Client WHERE client_id = ?',
      [req.client.client_id],
    )
    const senderName = adminRows[0]?.first_name || 'Admin'

    // Anna can quote a new request or answer a counter-offer, but not a closed one.
    const [requestRows] = await conn.execute('SELECT status FROM QuoteRequest WHERE quote_id = ?', [quoteId])
    if (!requestRows[0] || !['pending_review', 'quote_ready'].includes(requestRows[0].status)) {
      await conn.rollback()
      return res.status(409).json({ error: 'This request is closed and can no longer be quoted.' })
    }

    const [countRows] = await conn.execute(
      `SELECT COUNT(*) AS cnt FROM QuoteVersion WHERE quote_id = ? AND sender_role = 'admin'`,
      [quoteId],
    )
    const versionNumber = Number(countRows[0].cnt) + 1

    const [vResult] = await conn.execute(
      `INSERT INTO QuoteVersion (quote_id, version_number, sender_role, sender_name, note, estimated_window, waste_pct, total_amount)
       VALUES (?, ?, 'admin', ?, ?, ?, ?, ?)`,
      [quoteId, versionNumber, senderName, note || null, estimated_window || null, wastePct, totalAmount],
    )

    for (const item of items) {
      await conn.execute(
        `INSERT INTO QuoteLineItem (version_id, category, description, quantity, amount) VALUES (?, ?, ?, ?, ?)`,
        [
          vResult.insertId,
          item.category,
          item.description.trim(),
          item.quantity === '' || item.quantity == null ? null : Number(item.quantity),
          Number(item.amount),
        ],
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
         o.completion_notes,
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
           SELECT v.waste_pct
           FROM QuoteVersion v
           WHERE v.quote_id = o.quote_id AND v.sender_role = 'admin'
           ORDER BY v.version_id DESC
           LIMIT 1
         ) AS waste_pct,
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

// PATCH /api/admin/orders/:id/status — move an order along: scheduled -> in_progress -> completed, or canceled.
// Body: { status, installed_on?, completed_on?, used_sqft?, completion_notes?, bill_amount?, bill_note? }
//   in_progress: installed_on is the actual installation date (defaults to today).
//   completed:   completed_on (defaults to today), actual material used, optional notes, and the final bill.
//                The bill starts at the agreed price; Anna can change it for approved changes, discounts or credits.
router.patch('/orders/:id/status', async (req, res, next) => {
  const body = req.body ?? {}
  const { status } = body
  const allowed = ['in_progress', 'completed', 'canceled']
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: 'Invalid order status.' })
  }

  const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') && !Number.isNaN(Date.parse(value))
  const now = new Date()
  const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10) // local date
  const optionalNumber = (value) => (value === undefined || value === null || String(value).trim() === '' ? null : Number(value))

  const installedOn = body.installed_on || null
  const completedOn = body.completed_on || null
  const usedSqft = optionalNumber(body.used_sqft)
  const billAmount = optionalNumber(body.bill_amount)
  if (installedOn && !isDate(installedOn)) return res.status(400).json({ error: 'Installation date is not a valid date.' })
  if (completedOn && !isDate(completedOn)) return res.status(400).json({ error: 'Completion date is not a valid date.' })
  if ((installedOn && installedOn > today) || (completedOn && completedOn > today)) {
    return res.status(400).json({ error: 'Dates cannot be in the future.' })
  }
  if (usedSqft !== null && (!Number.isFinite(usedSqft) || usedSqft < 0 || usedSqft > 99999999.99)) {
    return res.status(400).json({ error: 'Material used must be a positive number of square feet.' })
  }
  if (billAmount !== null && (!Number.isFinite(billAmount) || billAmount < 0 || billAmount > 99999999.99)) {
    return res.status(400).json({ error: 'The bill amount must be 0 or more.' })
  }

  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()

    const [rows] = await conn.execute(
      `SELECT o.order_id, o.quote_id, o.client_id, o.status, DATE_FORMAT(o.started_at, '%Y-%m-%d') AS started_on,
         q.quoted_amount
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
    // Completed and canceled orders are final; an order can't start twice.
    const canMove =
      (order.status === 'scheduled' && allowed.includes(status)) ||
      (order.status === 'in_progress' && (status === 'completed' || status === 'canceled'))
    if (!canMove) {
      await conn.rollback()
      return res.status(409).json({ error: `This order is already ${order.status.replace('_', ' ')}.` })
    }

    if (status === 'in_progress') {
      await conn.execute(`UPDATE InstallOrder SET status = 'in_progress', started_at = ? WHERE order_id = ?`, [
        installedOn || today,
        order.order_id,
      ])
    } else if (status === 'completed') {
      const startedOn = order.started_on || installedOn || completedOn || today
      const finishedOn = completedOn || today
      if (finishedOn < startedOn) {
        await conn.rollback()
        return res.status(400).json({ error: 'The completion date must be on or after the installation date.' })
      }
      await conn.execute(
        `UPDATE InstallOrder
         SET status = 'completed', started_at = ?, completed_at = ?, used_sqft = ?, completion_notes = ?
         WHERE order_id = ?`,
        [startedOn, finishedOn, usedSqft, body.completion_notes?.trim() || null, order.order_id],
      )
      await conn.execute(`UPDATE QuoteRequest SET status = 'completed' WHERE quote_id = ?`, [order.quote_id])

      // Anna's final bill for the order (version 1). It may differ from the quote.
      const [existingBills] = await conn.execute('SELECT bill_id FROM Bill WHERE quote_id = ? LIMIT 1', [order.quote_id])
      const amount = billAmount ?? Number(order.quoted_amount ?? 0)
      if (existingBills.length === 0) {
        const [billResult] = await conn.execute(
          `INSERT INTO Bill (quote_id, client_id, amount, status) VALUES (?, ?, ?, 'unpaid')`,
          [order.quote_id, order.client_id, amount],
        )
        await conn.execute(
          `INSERT INTO BillEvent (bill_id, event_type, version_number, amount, actor_role, actor_name, note)
           VALUES (?, 'issued', 1, ?, 'admin', 'Anna', ?)`,
          [billResult.insertId, amount, body.bill_note?.trim() || 'Final bill.'],
        )
      }
    } else {
      await conn.execute(`UPDATE InstallOrder SET status = 'canceled' WHERE order_id = ?`, [order.order_id])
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

    const [billRows] = await conn.execute('SELECT bill_id, status FROM Bill WHERE bill_id = ?', [
      req.params.id,
    ])
    if (!billRows[0]) {
      await conn.rollback()
      return res.status(404).json({ error: 'Bill not found.' })
    }
    if (billRows[0].status === 'paid') {
      await conn.rollback()
      return res.status(409).json({ error: 'This bill is already paid and can no longer be revised.' })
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