import { Router } from 'express'
import pool from '../db.js'

const router = Router()

router.get('/health', (req, res) => {
  res.json({ status: 'ok', message: 'Hello from the Express server!' })
})

// GET /api/products — the catalog for the home page's "Materials we install" section.
// Public (no login), so it only returns what visitors should see.
router.get('/products', async (req, res) => {
  const [rows] = await pool.execute(
    `SELECT product_id, name, category, unit_price, pricing_unit, image_url
     FROM Product
     ORDER BY category ASC, unit_price ASC`,
  )
  res.json(rows)
})

// GET /api/products/:id — one material's full details for its page on the website (public).
router.get('/products/:id', async (req, res) => {
  const [rows] = await pool.execute(
    `SELECT product_id, name, description, category, manufacturer, style, color,
            unit_price, pricing_unit, dimensions, coverage_per_box, image_url
     FROM Product
     WHERE product_id = ?`,
    [req.params.id],
  )
  if (rows.length === 0) return res.status(404).json({ error: 'Material not found' })
  res.json(rows[0])
})

export default router
