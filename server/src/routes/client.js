import { Router } from 'express'
import PDFDocument from 'pdfkit'
import pool from '../db.js'
import { requireAuth } from '../auth.js'
import { MAX_REQUEST_PHOTOS, deleteRequestFiles, requestPhotoUrl, uploadRequestPhotos } from '../upload.js'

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
         (SELECT r1.room_name FROM QuoteRoom r1 WHERE r1.quote_id = q.quote_id ORDER BY r1.room_id LIMIT 1) AS primary_room,
         (SELECT r1.flooring_label FROM QuoteRoom r1 WHERE r1.quote_id = q.quote_id ORDER BY r1.room_id LIMIT 1) AS primary_material,
         (SELECT p.image_url FROM QuoteRoom r1 JOIN Product p ON p.product_id = r1.product_id WHERE r1.quote_id = q.quote_id ORDER BY r1.room_id LIMIT 1) AS primary_image,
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
         (SELECT r1.room_name FROM QuoteRoom r1 WHERE r1.quote_id = o.quote_id ORDER BY r1.room_id LIMIT 1) AS room_name,
         (SELECT r1.flooring_label FROM QuoteRoom r1 WHERE r1.quote_id = o.quote_id ORDER BY r1.room_id LIMIT 1) AS flooring_label,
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
         b.card_brand,
         b.card_last4,
         b.created_at,
         (SELECT r1.room_name FROM QuoteRoom r1 WHERE r1.quote_id = b.quote_id ORDER BY r1.room_id LIMIT 1) AS room_name
       FROM Bill b
       LEFT JOIN QuoteRoom r ON r.quote_id = b.quote_id
       WHERE b.client_id = ?
       GROUP BY b.bill_id
       ORDER BY b.created_at DESC`,
      [clientId],
    )

    // Every bill event (issued, revised, Anna's replies, disputes, payment), oldest first.
    const [billEvents] = await pool.execute(
      `SELECT e.bill_id, e.event_type, e.amount, e.actor_role, e.note, e.created_at
       FROM BillEvent e
       JOIN Bill b ON b.bill_id = e.bill_id
       WHERE b.client_id = ?
       ORDER BY e.event_id`,
      [clientId],
    )

    const projects = quoteRows.map((row) => ({
      id: row.quote_id,
      code: `R-${1000 + row.quote_id}`,
      room: row.room_count > 1 ? `${row.primary_room} (+${row.room_count - 1} more)` : row.primary_room || 'Project',
      material: row.primary_material || 'Flooring',
      image: row.primary_image, // photo of the first room's floor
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
        code: `B-${1000 + b.bill_id}`,
        quoteCode: `R-${1000 + b.quote_id}`,
        room: b.room_name || 'Project',
        amount: Number(b.amount),
        status: b.status,
        paidAt: b.paid_at,
        card: b.card_last4 ? `${b.card_brand} ending ${b.card_last4}` : null,
        history: billEvents
          .filter((e) => e.bill_id === b.bill_id)
          .map((e) => ({
            type: e.event_type,
            amount: e.amount !== null ? Number(e.amount) : null,
            by: e.actor_role,
            note: e.note,
            at: e.created_at,
          })),
      })),
    })
  } catch (err) {
    next(err)
  }
})

// POST /api/client/quotes — submit a new quote request with 1+ rooms
router.post('/quotes', async (req, res, next) => {
  const clientId = req.client.client_id
  const { serviceAddress, preferredDate, preferredDateEnd, budget, notes, rooms } = req.body || {}

  if (!serviceAddress?.trim() || !Array.isArray(rooms) || rooms.length === 0) {
    return res.status(400).json({ error: 'Service address and at least one room are required.' })
  }
  const now = new Date()
  const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10) // local date
  if (preferredDate && preferredDate < today) {
    return res.status(400).json({ error: 'The preferred installation date cannot be in the past.' })
  }
  if (preferredDateEnd && (!preferredDate || preferredDateEnd < preferredDate)) {
    return res.status(400).json({ error: 'The end of the date range must be on or after its start.' })
  }
  if (!preferredDate) {
    return res.status(400).json({ error: 'A preferred installation date is required.' })
  }
  if (!(Number(budget) > 0)) {
    return res.status(400).json({ error: 'Budget must be a positive amount.' })
  }

  // Every room must name a product from Anna's catalog and a positive area.
  const [catalog] = await pool.query('SELECT product_id, name FROM Product')
  const productNames = new Map(catalog.map((p) => [p.product_id, p.name]))
  for (const room of rooms) {
    if (!room?.roomName?.trim() || !(Number(room.totalArea) > 0) || !productNames.has(Number(room.productId))) {
      return res.status(400).json({ error: 'Every room needs a name, a flooring product and a total area.' })
    }
  }

  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()

    const [quoteRes] = await conn.execute(
      `INSERT INTO QuoteRequest (client_id, service_address, preferred_date, preferred_date_end, budget, notes, status)
       VALUES (?, ?, ?, ?, ?, ?, 'pending_review')`,
      [
        clientId,
        serviceAddress.trim(),
        preferredDate || null,
        preferredDateEnd || null,
        budget === '' || budget == null ? null : Number(budget),
        notes?.trim() || null,
      ],
    )
    const quoteId = quoteRes.insertId

    for (const room of rooms) {
      await conn.execute(
        `INSERT INTO QuoteRoom
           (quote_id, room_name, product_id, flooring_label, length_ft, width_ft, total_area,
            current_flooring, removal_required, pattern, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          quoteId,
          room.roomName.trim(),
          Number(room.productId),
          productNames.get(Number(room.productId)),
          room.length || null,
          room.width || null,
          Number(room.totalArea),
          room.currentFlooring?.trim() || null,
          Boolean(room.removalRequired),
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

// POST /api/client/requests/:id/photos — add photos to the client's own request (up to 5 in total)
router.post('/requests/:id/photos', uploadRequestPhotos, async (req, res, next) => {
  const files = req.files ?? []
  const quoteId = resolveQuoteId(req.params.id)
  try {
    const [rows] = await pool.execute(
      `SELECT q.quote_id, (SELECT COUNT(*) FROM RequestPhoto p WHERE p.quote_id = q.quote_id) AS photos
       FROM QuoteRequest q WHERE q.quote_id = ? AND q.client_id = ?`,
      [quoteId, req.client.client_id],
    )
    if (!rows[0]) {
      await deleteRequestFiles(files)
      return res.status(404).json({ error: 'Request not found.' })
    }
    if (files.length === 0) return res.status(400).json({ error: 'Choose at least one photo.' })
    if (Number(rows[0].photos) + files.length > MAX_REQUEST_PHOTOS) {
      await deleteRequestFiles(files)
      return res.status(400).json({ error: `A request can have up to ${MAX_REQUEST_PHOTOS} photos.` })
    }
    for (const file of files) {
      await pool.execute('INSERT INTO RequestPhoto (quote_id, image_url) VALUES (?, ?)', [quoteId, requestPhotoUrl(file)])
    }
    res.status(201).json({ added: files.length })
  } catch (err) {
    await deleteRequestFiles(files)
    next(err)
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
         q.preferred_date_end,
         q.budget,
         q.notes,
         q.status,
         q.quoted_amount,
         q.rejection_reason,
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

    const [photos] = await pool.execute(
      'SELECT photo_id, image_url FROM RequestPhoto WHERE quote_id = ? ORDER BY photo_id',
      [quoteId],
    )

    res.json({
      ...request,
      total_area: totalArea,
      rooms,
      photos,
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
      `SELECT q.quote_id, q.status, c.first_name
       FROM QuoteRequest q
       JOIN Client c ON q.client_id = c.client_id
       WHERE q.quote_id = ? AND q.client_id = ?`,
      [quoteId, req.client.client_id],
    )
    if (!reqRows[0]) return res.status(404).json({ error: 'Request not found.' })
    if (reqRows[0].status !== 'quote_ready') {
      return res.status(409).json({ error: 'There is no quote waiting for your reply.' })
    }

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
    if (quote.status !== 'quote_ready') {
      await conn.rollback()
      return res.status(409).json({ error: 'There is no quote waiting for your reply.' })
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
      `UPDATE QuoteRequest SET status = 'declined'
       WHERE quote_id = ? AND client_id = ? AND status IN ('pending_review', 'quote_ready')`,
      [quoteId, req.client.client_id],
    )
    if (result.affectedRows === 0) {
      return res.status(409).json({ error: 'This request is already closed and can no longer be changed.' })
    }
    res.json({ message: 'Request updated.' })
  } catch (err) {
    next(err)
  }
})

// Loads one of this client's bills, or null if it isn't theirs.
async function findClientBill(conn, billId, clientId) {
  const [rows] = await conn.execute(
    `SELECT b.bill_id, b.amount, b.status, CONCAT(c.first_name, ' ', c.last_name) AS client_name
     FROM Bill b
     JOIN Client c ON c.client_id = b.client_id
     WHERE b.bill_id = ? AND b.client_id = ?`,
    [billId, clientId],
  )
  return rows[0] || null
}

// Card checks for the Pay bill form. Returns { errors, card }; card holds only what we keep.
function checkCard(body = {}) {
  const text = (value) => (typeof value === 'string' ? value.trim() : '')
  const name = text(body.cardName)
  const number = text(body.cardNumber).replace(/[\s-]/g, '')
  const expiry = text(body.expiry)
  const cvv = text(body.cvv)
  const errors = {}

  if (!name) errors.cardName = 'Name on card is required.'
  else if (name.length > 100) errors.cardName = 'Name must be 100 characters or fewer.'

  if (!/^\d{13,19}$/.test(number) || !passesLuhn(number)) errors.cardNumber = 'Enter a valid card number.'

  const match = expiry.match(/^(\d{2})\/(\d{2})$/)
  const month = match ? Number(match[1]) : 0
  if (!match || month < 1 || month > 12) {
    errors.expiry = 'Use MM/YY, e.g. 08/28.'
  } else {
    // A card works until the end of its expiry month.
    const endOfMonth = new Date(2000 + Number(match[2]), month, 1)
    if (endOfMonth <= new Date()) errors.expiry = 'This card has expired.'
  }

  if (!/^\d{3,4}$/.test(cvv)) errors.cvv = 'CVV is 3 or 4 digits.'

  return { errors, card: { name, brand: cardBrand(number), last4: number.slice(-4) } }
}

// The Luhn checksum every real card number passes; it catches typos.
function passesLuhn(number) {
  let sum = 0
  for (let i = 0; i < number.length; i++) {
    let digit = Number(number[number.length - 1 - i])
    if (i % 2 === 1) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
  }
  return sum % 10 === 0
}

function cardBrand(number) {
  if (/^4/.test(number)) return 'Visa'
  if (/^(5[1-5]|2[2-7])/.test(number)) return 'Mastercard'
  if (/^3[47]/.test(number)) return 'American Express'
  if (/^6(011|5)/.test(number)) return 'Discover'
  return 'Card'
}

// POST /api/client/bills/:id/pay — the client pays a bill in full (an unpaid or disputed one) by card.
// Body: { cardName, cardNumber, expiry: 'MM/YY', cvv }. Only the name, brand and last 4 digits are saved.
router.post('/bills/:id/pay', async (req, res, next) => {
  const { errors, card } = checkCard(req.body)
  if (Object.keys(errors).length > 0) {
    return res.status(400).json({ error: 'Please fix the card details.', fields: errors })
  }

  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()
    const bill = await findClientBill(conn, req.params.id, req.client.client_id)
    if (!bill) {
      await conn.rollback()
      return res.status(404).json({ error: 'Bill not found.' })
    }
    if (bill.status === 'paid') {
      await conn.rollback()
      return res.status(409).json({ error: 'This bill is already paid.' })
    }

    await conn.execute(
      `UPDATE Bill
       SET status = 'paid', paid_at = NOW(), card_name = ?, card_brand = ?, card_last4 = ?
       WHERE bill_id = ?`,
      [card.name, card.brand, card.last4, bill.bill_id],
    )
    await conn.execute(
      `INSERT INTO BillEvent (bill_id, event_type, amount, actor_role, actor_name, note)
       VALUES (?, 'paid', ?, 'client', ?, ?)`,
      [bill.bill_id, bill.amount, bill.client_name, `Paid in full with ${card.brand} ending ${card.last4}.`],
    )
    await conn.commit()
    res.json({ message: 'Bill paid.' })
  } catch (err) {
    await conn.rollback()
    next(err)
  } finally {
    conn.release()
  }
})

// POST /api/client/bills/:id/dispute — the client disputes an unpaid bill and says why
router.post('/bills/:id/dispute', async (req, res, next) => {
  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : ''
  if (!note) return res.status(400).json({ error: 'Please tell Anna why you are disputing this bill.' })

  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()
    const bill = await findClientBill(conn, req.params.id, req.client.client_id)
    if (!bill) {
      await conn.rollback()
      return res.status(404).json({ error: 'Bill not found.' })
    }
    if (bill.status !== 'unpaid') {
      await conn.rollback()
      return res.status(409).json({ error: 'Only an unpaid bill can be disputed.' })
    }

    await conn.execute(`UPDATE Bill SET status = 'disputed' WHERE bill_id = ?`, [bill.bill_id])
    await conn.execute(
      `INSERT INTO BillEvent (bill_id, event_type, actor_role, actor_name, note)
       VALUES (?, 'disputed', 'client', ?, ?)`,
      [bill.bill_id, bill.client_name, note],
    )
    await conn.commit()
    res.json({ message: 'Dispute sent.' })
  } catch (err) {
    await conn.rollback()
    next(err)
  } finally {
    conn.release()
  }
})

// GET /api/client/bills/:id/receipt — a PDF receipt for one of this client's paid bills
router.get('/bills/:id/receipt', async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT b.bill_id, b.quote_id, b.amount, b.paid_at, b.card_name, b.card_brand, b.card_last4,
         c.first_name, c.last_name, c.email, q.service_address,
         (SELECT o.completed_at FROM InstallOrder o WHERE o.quote_id = b.quote_id ORDER BY o.order_id DESC LIMIT 1) AS completed_at
       FROM Bill b
       JOIN Client c ON c.client_id = b.client_id
       JOIN QuoteRequest q ON q.quote_id = b.quote_id
       WHERE b.bill_id = ? AND b.client_id = ? AND b.status = 'paid'`,
      [req.params.id, req.client.client_id],
    )
    const bill = rows[0]
    if (!bill) return res.status(404).json({ error: 'No paid bill found.' })

    // Line items from the last quote Anna sent (the one the client accepted).
    const [items] = await pool.execute(
      `SELECT i.description, i.amount
       FROM QuoteLineItem i
       WHERE i.version_id = (
         SELECT v.version_id FROM QuoteVersion v
         WHERE v.quote_id = ? AND v.sender_role = 'admin'
         ORDER BY v.version_id DESC LIMIT 1
       )
       ORDER BY i.item_id`,
      [bill.quote_id],
    )

    const money = (value) =>
      Number(value).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
    const day = (value) =>
      value ? new Date(value).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '-'
    const billCode = `B-${1000 + bill.bill_id}`

    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `inline; filename="receipt-${billCode}.pdf"`)

    const doc = new PDFDocument({ size: 'LETTER', margin: 56 })
    doc.pipe(res)
    const left = 56
    const right = doc.page.width - 56

    // Header
    doc.font('Helvetica-Bold').fontSize(20).text('Anna Johnson Flooring', left, 56)
    doc.font('Helvetica').fontSize(10).fillColor('#6b5e55').text('Flooring sales and installation')
    doc.fillColor('#000').font('Helvetica-Bold').fontSize(16).text('RECEIPT', left, 56, { align: 'right' })
    doc.font('Helvetica').fontSize(10).text(`Receipt for bill ${billCode}`, { align: 'right' })
    doc.text(`Paid ${day(bill.paid_at)}`, { align: 'right' })

    // Billed to / project
    doc.moveTo(left, 130).lineTo(right, 130).strokeColor('#d9cfc4').stroke()
    doc.font('Helvetica-Bold').fontSize(10).text('Billed to', left, 145)
    doc.font('Helvetica').text(`${bill.first_name} ${bill.last_name}`).text(bill.email)
    doc.font('Helvetica-Bold').text('Project', 320, 145)
    doc.font('Helvetica')
      .text(`Request R-${1000 + bill.quote_id}`, 320)
      .text(bill.service_address, 320, undefined, { width: right - 320 })
      .text(`Installation completed ${day(bill.completed_at)}`, 320)

    // Line items
    let y = 235
    doc.font('Helvetica-Bold').text('Description', left, y).text('Amount', left, y, { align: 'right' })
    y += 18
    doc.moveTo(left, y).lineTo(right, y).stroke()
    y += 8
    doc.font('Helvetica')
    let itemsTotal = 0
    for (const item of items) {
      const height = doc.heightOfString(item.description, { width: 380 })
      doc.text(item.description, left, y, { width: 380 })
      doc.text(money(item.amount), left, y, { align: 'right' })
      y += height + 8
      itemsTotal += Number(item.amount)
    }
    // If Anna revised the bill after the quote, show the difference as its own line.
    const adjustment = Number(bill.amount) - itemsTotal
    if (items.length > 0 && Math.abs(adjustment) >= 0.01) {
      doc.text(adjustment < 0 ? 'Credit (revised bill)' : 'Adjustment (revised bill)', left, y)
      doc.text(money(adjustment), left, y, { align: 'right' })
      y += 22
    }

    // Total and payment
    doc.moveTo(left, y).lineTo(right, y).stroke()
    y += 10
    doc.font('Helvetica-Bold').fontSize(12).text('Total paid', left, y).text(money(bill.amount), left, y, { align: 'right' })
    y += 30
    doc.font('Helvetica').fontSize(10)
    if (bill.card_last4) {
      doc.text(`Paid with ${bill.card_brand} ending ${bill.card_last4} (${bill.card_name})`, left, y)
    }
    doc.fillColor('#6b5e55').text('Thank you for choosing Anna Johnson Flooring.', left, y + 30)

    doc.end()
  } catch (err) {
    next(err)
  }
})

export default router
