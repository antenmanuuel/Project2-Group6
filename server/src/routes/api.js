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

export default router
