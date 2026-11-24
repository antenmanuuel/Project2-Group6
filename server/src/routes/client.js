import { Router } from 'express'
import pool from '../db.js'
import { requireAuth } from '../auth.js'

const router = Router()
router.use(requireAuth)

function resolveQuoteId(rawId) {
  const num = Number(String(rawId).replace(/^R-/i, ''))
  if (!Number.isInteger(num) || num <= 0) return null
  return num > 1000 ? num - 1000 : num
}

// GET /api/client/dashboard — summary metrics, attention items, projects, orders & bills
router.get('/dashboard', async (req, res, next) => {
  try {
    const clientId = req.client.client_id

    const [clientRows] = await pool.execute(
      'SELECT client_id, first_name, last_name, email, address, city, state, zip_code FROM Client WHERE client_id = ?',
      [clientId],
    )

    const [quoteRows] = await pool.execute(
      `SELECT
         q.quote_id,
         q.service_address,
         q.preferred_date,
         q.budget,
         q.status,
         q.quoted_amount,
         q.created_at,
         MIN(r.room_name) AS primary_room,
         MIN(r.flooring_label) AS primary_material,
         SUM(r.total_area) AS total_sqft,
         COUNT(r.room_id) AS room_count
       FROM QuoteRequest q
       LEFT JOIN QuoteRoom r ON r.quote_id = q.quote_id
       WHERE q.client_id = ?
       GROUP BY q.quote_id
       ORDER BY q.created_at DESC`,
      [clientId],
    )

    const [orders] = await pool.execute(
      `SELECT
         o.order_id,
         o.quote_id,
         o.scheduled_date,
         o.status,
         MIN(r.room_name) AS room_name,
         MIN(r.flooring_label) AS flooring_label,
         SUM(r.total_area) AS total_sqft
       FROM InstallOrder o
       LEFT JOIN QuoteRoom r ON r.quote_id = o.quote_id
       WHERE o.client_id = ?
       GROUP BY o.order_id
       ORDER BY o.created_at DESC`,
      [clientId],
    )

    const [bills] = await pool.execute(
      `SELECT
         b.bill_id,
         b.quote_id,
         b.amount,
         b.status,
         b.paid_at,
         b.created_at,
         MIN(r.room_name) AS room_name
       FROM Bill b
       LEFT JOIN QuoteRoom r ON r.quote_id = b.quote_id
       WHERE b.client_id = ?
       GROUP BY b.bill_id
       ORDER BY b.created_at DESC`,
      [clientId],
    )

    const projects = quoteRows.map((row) => ({
      id: row.quote_id,
      code: `R-${1000 + row.quote_id}`,
      room: row.room_count > 1 ? `${row.primary_room} (+${row.room_count - 1} more)` : row.primary_room || 'Project',
      material: row.primary_material || 'Flooring',
      totalSqFt: Number(row.total_sqft || 0),
      status: row.status,
      amount: row.quoted_amount !== null ? Number(row.quoted_amount) : null,
      createdAt: row.created_at,
    }))

    const stats = {
      quotesToReview: projects.filter((p) => p.status === 'quote_ready').length,
      upcomingInstallations: orders.filter((o) => o.status !== 'completed').length,
      balanceDue: bills
        .filter((b) => b.status === 'unpaid')
        .reduce((sum, b) => sum + Number(b.amount || 0), 0),
      completedProjects: projects.filter((p) => p.status === 'completed').length,
    }

    res.json({
      profile: clientRows[0],
      stats,
      projects,
      orders: orders.map((o) => ({
        id: o.order_id,
        code: `ORD-${500 + o.order_id}`,
        quoteCode: `R-${1000 + o.quote_id}`,
        room: o.room_name || 'Project',
        material: o.flooring_label || 'Flooring',
        totalSqFt: Number(o.total_sqft || 0),
        scheduledDate: o.scheduled_date,
        status: o.status,
      })),
      bills: bills.map((b) => ({
        id: b.bill_id,
        code: `INV-${900 + b.bill_id}`,
        quoteCode: `R-${1000 + b.quote_id}`,
        room: b.room_name || 'Project',
        amount: Number(b.amount),
        status: b.status,
        paidAt: b.paid_at,
      })),
    })
  } catch (err) {
    next(err)
  }
})

// POST /api/client/quotes — submit a new quote request with 1+ rooms
router.post('/quotes', async (req, res, next) => {
  const clientId = req.client.client_id
  const { serviceAddress, preferredDate, budget, rooms } = req.body || {}

  if (!serviceAddress?.trim() || !Array.isArray(rooms) || rooms.length === 0) {
    return res.status(400).json({ error: 'Service address and at least one room are required.' })
  }

  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()

    const [quoteRes] = await conn.execute(
      `INSERT INTO QuoteRequest (client_id, service_address, preferred_date, budget, status)
       VALUES (?, ?, ?, ?, 'pending_review')`,
      [clientId, serviceAddress.trim(), preferredDate || null, budget || null],
    )
    const quoteId = quoteRes.insertId

    for (const room of rooms) {
      await conn.execute(
        `INSERT INTO QuoteRoom
           (quote_id, room_name, flooring_label, length_ft, width_ft, total_area, current_flooring, pattern, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          quoteId,
          room.roomName.trim(),
          room.flooringProduct,
          room.length || null,
          room.width || null,
          Number(room.totalArea),
          room.currentFlooring?.trim() || null,
          room.pattern || 'Straight',
          room.notes?.trim() || null,
        ],
      )
    }

    await conn.commit()
    res.status(201).json({ quoteId, code: `R-${1000 + quoteId}` })
  } catch (err) {
    await conn.rollback()
    next(err)
  } finally {
    conn.release()
  }
})

// GET /api/client/requests/:id — full details, rooms, and quote timeline for one request
router.get('/requests/:id', async (req, res, next) => {
  const quoteId = resolveQuoteId(req.params.id)
  if (!quoteId) return res.status(400).json({ error: 'Invalid request ID.' })

  try {
    const [requests] = await pool.execute(
      `SELECT 
         q.quote_id,
         CONCAT('R-', 1000 + q.quote_id) AS request_code,
         q.service_address,
         q.preferred_date,
         q.budget,
         q.status,
         q.quoted_amount,
         q.created_at
       FROM QuoteRequest q
       WHERE q.quote_id = ? AND q.client_id = ?`,
      [quoteId, req.client.client_id],
    )

    const request = requests[0]
    if (!request) {
      return res.status(404).json({ error: 'Request not found.' })
    }

    const [rooms] = await pool.execute(
      `SELECT * FROM QuoteRoom WHERE quote_id = ? ORDER BY room_id ASC`,
      [quoteId],
    )

    const [versions] = await pool.execute(
      `SELECT * FROM QuoteVersion WHERE quote_id = ? ORDER BY version_id ASC`,
      [quoteId],
    )

    const [items] = await pool.execute(
      `SELECT li.* 
       FROM QuoteLineItem li
       JOIN QuoteVersion v ON li.version_id = v.version_id
       WHERE v.quote_id = ?
       ORDER BY li.item_id ASC`,
      [quoteId],
    )

    const itemsByVersion = new Map()
    for (const item of items) {
      if (!itemsByVersion.has(item.version_id)) itemsByVersion.set(item.version_id, [])
      itemsByVersion.get(item.version_id).push(item)
    }

    const timeline = versions.map((v) => ({
      ...v,
      items: itemsByVersion.get(v.version_id) || [],
    }))

    const totalArea = rooms.reduce((sum, r) => sum + Number(r.total_area || 0), 0)

    res.json({
      ...request,
      total_area: totalArea,
      rooms,
      timeline,
    })
  } catch (err) {
    next(err)
  }
})

// POST /api/client/requests/:id/counterproposal — client replies with a counterproposal note
router.post('/requests/:id/counterproposal', async (req, res, next) => {
  const quoteId = resolveQuoteId(req.params.id)
  if (!quoteId) return res.status(400).json({ error: 'Invalid request ID.' })

  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : ''
  if (!note) {
    return res.status(400).json({ error: 'Please enter a message for your counterproposal.' })
  }

  try {
    const [reqRows] = await pool.execute(
      `SELECT q.quote_id, c.first_name
       FROM QuoteRequest q
       JOIN Client c ON q.client_id = c.client_id
       WHERE q.quote_id = ? AND q.client_id = ?`,
      [quoteId, req.client.client_id],
    )
    if (!reqRows[0]) return res.status(404).json({ error: 'Request not found.' })

    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS cnt FROM QuoteVersion WHERE quote_id = ? AND sender_role = 'client'`,
      [quoteId],
    )
    const versionNumber = Number(countRows[0].cnt) + 1

    await pool.execute(
      `INSERT INTO QuoteVersion (quote_id, version_number, sender_role, sender_name, note)
       VALUES (?, ?, 'client', ?, ?)`,
      [quoteId, versionNumber, reqRows[0].first_name || 'Client', note],
    )

    await pool.execute(
      `UPDATE QuoteRequest SET status = 'pending_review' WHERE quote_id = ?`,
      [quoteId],
    )

    res.status(201).json({ message: 'Counterproposal sent.' })
  } catch (err) {
    next(err)
  }
})

// POST /api/client/requests/:id/accept — client accepts the quote and creates an InstallOrder
router.post('/requests/:id/accept', async (req, res, next) => {
  const quoteId = resolveQuoteId(req.params.id)
  if (!quoteId) return res.status(400).json({ error: 'Invalid request ID.' })

  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()

    const [rows] = await conn.execute(
      `SELECT quote_id, preferred_date, status
       FROM QuoteRequest
       WHERE quote_id = ? AND client_id = ?`,
      [quoteId, req.client.client_id],
    )
    const quote = rows[0]
    if (!quote) {
      await conn.rollback()
      return res.status(404).json({ error: 'Request not found.' })
    }

    await conn.execute(
      `UPDATE QuoteRequest SET status = 'accepted' WHERE quote_id = ?`,
      [quote.quote_id],
    )

    await conn.execute(
      `INSERT INTO InstallOrder (quote_id, client_id, scheduled_date, status)
       VALUES (?, ?, ?, 'scheduled')`,
      [quote.quote_id, req.client.client_id, quote.preferred_date || null],
    )

    await conn.commit()
    res.json({ message: 'Quote accepted.' })
  } catch (err) {
    await conn.rollback()
    next(err)
  } finally {
    conn.release()
  }
})

// PATCH /api/client/requests/:id/decline — client rejects quote or cancels request
router.patch('/requests/:id/decline', async (req, res, next) => {
  const quoteId = resolveQuoteId(req.params.id)
  if (!quoteId) return res.status(400).json({ error: 'Invalid request ID.' })

  try {
    const [result] = await pool.execute(
      `UPDATE QuoteRequest SET status = 'declined' WHERE quote_id = ? AND client_id = ?`,
      [quoteId, req.client.client_id],
    )
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Request not found.' })
    res.json({ message: 'Request updated.' })
  } catch (err) {
    next(err)
  }
})

export default router