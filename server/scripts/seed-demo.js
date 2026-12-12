// Demo data so every dashboard query (Reports page) has results.
// Runs automatically as the last step of `npm run db:setup`, right after scripts/setup-db.js.
//
// What it does:
//   1. adds the catalog products below if a product with that name doesn't exist yet, and gives each
//      one a photo from scripts/demo-images/ if it has none (a photo Anna uploaded is never replaced);
//   2. deletes the demo clients listed below (and everything they own) and creates them again,
//      with requests, quotes, orders and bills dated in the past.
// Anna, John and any other account are never touched. Safe to run again: it always ends in the same state.
// Every demo client logs in with the password Demo@12345.

import 'dotenv/config'
import { copyFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import bcrypt from 'bcryptjs'
import mysql from 'mysql2/promise'

const DEMO_PASSWORD = 'Demo@12345'
const LABOR_PER_SQFT = 2.5
const REMOVAL_PER_SQFT = 1.25

// [name, category, brand, material/style, color, price per sq ft, dimensions, sq ft per box, photo in scripts/demo-images]
const PRODUCTS = [
  ['Solid oak hardwood', 'Hardwood', 'Bruce', 'Solid oak, 3/4"', 'Natural', 7.5, '3.25" x 3/4"', 22, 'solid-oak-hardwood.jpg'],
  ['Engineered oak', 'Engineered wood', 'Shaw', 'Engineered oak', 'Honey', 5.25, '7" wide plank', 24, 'engineered-oak.jpg'],
  ['Classic oak laminate', 'Laminate', 'Pergo', 'Laminate, 12 mm', 'Light oak', 2.95, '7.5" x 47"', 19.6, 'classic-oak-laminate.jpg'],
  ['Luxury vinyl plank', 'Vinyl plank', 'LifeProof', 'Waterproof vinyl plank', 'Gray oak', 4.25, '8.7" x 47.6"', 20, 'luxury-vinyl-plank.jpg'],
  ['Ceramic tile 12" x 12"', 'Ceramic tile', 'Daltile', 'Glazed ceramic', 'White', 2.75, '12" x 12"', 15, 'ceramic-tile.jpg'],
  ['Porcelain tile 12" x 24"', 'Porcelain tile', 'Marazzi', 'Matte porcelain', 'Charcoal', 3.95, '12" x 24"', 16, 'porcelain-tile.jpg'],
  ['Plush carpet', 'Carpet', 'Mohawk', 'Plush nylon', 'Beige', 3.25, '12 ft roll', null, 'plush-carpet.jpg'],
  ['Strand bamboo', 'Bamboo', 'Cali', 'Strand-woven bamboo', 'Mocha', 6.0, '5.4" x 72"', 23.3, 'strand-bamboo.jpg'],
]
// Shown on each material's page on the website.
const DESCRIPTIONS = {
  'Solid oak hardwood':
    'Classic 3/4" solid oak with a natural finish. It can be sanded and refinished many times, so it lasts for decades. Best for living rooms, bedrooms and hallways on or above ground level.',
  'Engineered oak':
    'A real oak top layer over a stable plywood core, so it handles changes in humidity better than solid wood. A good choice for basements, over concrete and with radiant heat.',
  'Classic oak laminate':
    'A durable 12 mm laminate with a realistic light oak look. Scratch resistant and easy to clean, which makes it a budget friendly choice for busy homes with kids and pets.',
  'Luxury vinyl plank':
    '100% waterproof vinyl plank with a gray oak look. Quiet and comfortable underfoot, and ideal for kitchens, bathrooms, laundry rooms and basements.',
  'Ceramic tile 12" x 12"':
    'Glazed white ceramic tile that resists water and stains. A classic, easy to clean choice for bathrooms, kitchens and entryways.',
  'Porcelain tile 12" x 24"':
    'Dense, matte charcoal porcelain in a modern large format. Harder and less porous than ceramic, so it works in high traffic areas, wet rooms and around fireplaces.',
  'Plush carpet':
    'Soft, stain resistant nylon carpet in a warm beige. Adds comfort and quiet to bedrooms, family rooms and stairs. Sold by the square foot from a 12 ft roll.',
  'Strand bamboo':
    'Strand-woven bamboo that is harder than most hardwoods and made from a fast growing, renewable plant. A durable, eco friendly choice for living areas and bedrooms.',
}
const IMAGES_DIR = fileURLToPath(new URL('./demo-images/', import.meta.url))
const UPLOADS_DIR = fileURLToPath(new URL('../uploads/products/', import.meta.url))

// Each demo client and the story their data tells on the Reports page.
// `jobs` are flooring requests; `at` values are days before today (0 = today).
// A room is [name, product, sq ft, remove the existing floor?].
const CLIENTS = [
  {
    // Query 1 best customer, Query 5 largest project, Query 10 excellent customer.
    first: 'Maria', last: 'Garcia', email: 'maria.garcia@demo.com', joined: 120,
    jobs: [
      { at: 95, rooms: [['Basement', 'Luxury vinyl plank', 900, true]], waste: 10,
        notes: 'Need waterproof flooring because this is a basement.', range: 14,
        accepted: 90, completed: 75, used: 985, completionNotes: 'Leveled a low spot near the sump pump.',
        bill: { paidHours: 3 } },
      { at: 50, rooms: [['Living room', 'Solid oak hardwood', 420], ['Hallway', 'Solid oak hardwood', 80]], waste: 10,
        accepted: 45, completed: 30, used: 548, bill: { paidHours: 6 } },
    ],
  },
  {
    // Query 1, Query 3 (accepted this month). Has a fresh unpaid bill, so not yet an excellent
    // customer: paying it on the website moves him into Query 10.
    first: 'David', last: 'Kim', email: 'david.kim@demo.com', joined: 80,
    jobs: [
      { at: 60, rooms: [['Kitchen', 'Porcelain tile 12" x 24"', 220]], waste: 15,
        accepted: 55, completed: 40, used: 252, bill: { paidHours: 5 } },
      { at: 20, rooms: [['Bedroom', 'Plush carpet', 180]], waste: 5,
        accepted: 15, completed: 0.2, used: 189, bill: { paidHours: null } },
      { at: 4, rooms: [['Bathroom', 'Ceramic tile 12" x 12"', 60]], waste: 15,
        accepted: 'thisMonth', scheduledIn: 10 },
    ],
  },
  {
    // Query 2 window shopper: 3 requests, never accepted. Accepting the open quote removes her
    // and adds the job to Query 3.
    first: 'Priya', last: 'Patel', email: 'priya.patel@demo.com', joined: 70,
    jobs: [
      { at: 65, rooms: [['Kitchen', 'Luxury vinyl plank', 200]], waste: 10, status: 'declined' },
      { at: 40, rooms: [['Living room', 'Engineered oak', 350]], status: 'rejected',
        rejection: 'Sorry, we are fully booked for the dates you asked for.' },
      { at: 6, rooms: [['Bedroom', 'Classic oak laminate', 160]], waste: 10, status: 'quote_ready' },
    ],
  },
  {
    // Not yet a window shopper (2 requests). Submitting a 3rd request on the website adds him to Query 2.
    first: 'Tom', last: 'Becker', email: 'tom.becker@demo.com', joined: 50,
    jobs: [
      { at: 30, rooms: [['Office', 'Strand bamboo', 140]], waste: 10, status: 'declined' },
      { at: 8, rooms: [['Den', 'Plush carpet', 210]], status: 'pending_review' },
    ],
  },
  {
    // Query 4: registered, never submitted a request. Submitting one removes her.
    first: 'Lisa', last: 'Chen', email: 'lisa.chen@demo.com', joined: 25, jobs: [],
  },
  {
    // Query 4 as well (a second inactive client, so the list isn't empty after Lisa's request).
    first: 'Kevin', last: 'Wright', email: 'kevin.wright@demo.com', joined: 12, jobs: [],
  },
  {
    // Query 7 (used 15% more material than estimated), Query 8 (bill unpaid 10 days),
    // Query 9 (2 overdue bills, the first paid 26 days late). Paying the 10-day bill now
    // removes him from Query 8 and Query 9.
    first: 'Robert', last: 'Brown', email: 'robert.brown@demo.com', joined: 110,
    jobs: [
      { at: 85, rooms: [['Family room', 'Solid oak hardwood', 300, true]], waste: 10, notes: 'I have two dogs.',
        accepted: 80, completed: 60, used: 380, completionNotes: 'Extra boards needed after damaged planks were found.',
        bill: { paidHours: 26 * 24 } },
      { at: 30, rooms: [['Bedroom', 'Classic oak laminate', 250]], waste: 10,
        accepted: 25, completed: 10, used: 270, bill: { paidHours: null } },
    ],
  },
  {
    // Query 8: a disputed bill outstanding for 20 days (only 1 overdue bill, so not in Query 9).
    first: 'Emily', last: 'Davis', email: 'emily.davis@demo.com', joined: 90,
    jobs: [
      { at: 45, rooms: [['Kitchen', 'Ceramic tile 12" x 12"', 180], ['Mudroom', 'Ceramic tile 12" x 12"', 40]], waste: 10,
        accepted: 40, completed: 20, used: 240, bill: { paidHours: null, dispute: 'The billed square footage is incorrect.' } },
    ],
  },
  {
    // An installation in progress (accepted last month). Marking it complete on the website with
    // 1,150 sq ft used makes it the largest project (Query 5), adds it to Query 7 and changes Query 6.
    first: 'James', last: 'Wilson', email: 'james.wilson@demo.com', joined: 60,
    jobs: [
      { at: 40, rooms: [['Main floor', 'Engineered oak', 760], ['Stairs', 'Engineered oak', 180]], waste: 10,
        accepted: 35, inProgress: 3 },
    ],
  },
]

const config = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'anna_flooring_db',
}

const round2 = (value) => Math.round(value * 100) / 100
// A date `days` before now; fractions are allowed (0.2 days = about 5 hours ago).
const daysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000)
const plusHours = (date, hours) => new Date(date.getTime() + hours * 60 * 60 * 1000)

async function main() {
  const db = await mysql.createConnection(config)
  console.log('\nAdding demo data\n')

  // 1. Catalog products (added only if missing; Anna's own products are left alone).
  const productIds = new Map()
  mkdirSync(UPLOADS_DIR, { recursive: true })
  for (const [name, category, manufacturer, style, color, price, dimensions, coverage, photo] of PRODUCTS) {
    const [found] = await db.execute('SELECT product_id FROM Product WHERE name = ?', [name])
    let productId = found[0]?.product_id
    if (!productId) {
      const [result] = await db.execute(
        `INSERT INTO Product (name, category, manufacturer, style, color, unit_price, pricing_unit, dimensions, coverage_per_box, description)
         VALUES (?, ?, ?, ?, ?, ?, 'sq ft', ?, ?, ?)`,
        [name, category, manufacturer, style, color, price, dimensions, coverage, DESCRIPTIONS[name]],
      )
      productId = result.insertId
    }
    // Fill in the description if it's empty or still the old one-line placeholder; Anna's own text is kept.
    await db.execute('UPDATE Product SET description = ? WHERE product_id = ? AND (description IS NULL OR description = ?)', [
      DESCRIPTIONS[name],
      productId,
      `${style} from ${manufacturer}.`,
    ])
    if (photo) {
      // Served the same way as photos Anna uploads on the Products page.
      copyFileSync(IMAGES_DIR + photo, UPLOADS_DIR + `demo-${photo}`)
      await db.execute('UPDATE Product SET image_url = ? WHERE product_id = ? AND image_url IS NULL', [
        `/api/uploads/products/demo-${photo}`,
        productId,
      ])
    }
    productIds.set(name, { id: productId, price })
  }
  // Use the catalog's real prices (Anna may have changed them).
  const [prices] = await db.query('SELECT name, unit_price FROM Product')
  for (const row of prices) if (productIds.has(row.name)) productIds.get(row.name).price = Number(row.unit_price)
  console.log(`  • ${PRODUCTS.length} catalog products ready`)

  // 2. Demo clients: remove the old copies (their requests, orders and bills go with them).
  const emails = CLIENTS.map((client) => client.email)
  await db.query('DELETE FROM Client WHERE email IN (?) AND role = ?', [emails, 'client'])

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10)
  const today = new Date()
  const thisMonthDays = Math.min(2, today.getDate() - 1) // stays inside the current month

  for (const client of CLIENTS) {
    const [created] = await db.execute(
      `INSERT INTO Client (first_name, last_name, email, address, city, state, zip_code, country, phone,
         password_hash, status, created_at)
       VALUES (?, ?, ?, ?, 'Detroit', 'MI', '48201', 'United States', '(313) 555-0100', ?, 'active', ?)`,
      [client.first, client.last, client.email, `${100 + client.joined} Woodward Ave`, passwordHash, daysAgo(client.joined)],
    )
    const clientId = created.insertId
    const name = `${client.first} ${client.last}`

    for (const job of client.jobs) {
      const acceptedDays = job.accepted === 'thisMonth' ? thisMonthDays : job.accepted
      const status = job.status
        ?? (job.completed !== undefined ? 'completed' : acceptedDays !== undefined ? 'accepted' : 'pending_review')

      // The request and its rooms
      const [request] = await db.execute(
        `INSERT INTO QuoteRequest (client_id, service_address, preferred_date, preferred_date_end, budget, notes,
           status, rejection_reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          clientId,
          `${100 + client.joined} Woodward Ave, Detroit, MI 48201`,
          daysAgo(job.at - 21),
          job.range ? daysAgo(job.at - 21 - job.range) : null,
          null,
          job.notes ?? null,
          status,
          job.rejection ?? null,
          daysAgo(job.at),
        ],
      )
      const quoteId = request.insertId
      let area = 0
      const lines = []
      for (const [roomName, productName, roomArea, removal = false] of job.rooms) {
        const product = productIds.get(productName)
        await db.execute(
          `INSERT INTO QuoteRoom (quote_id, room_name, product_id, flooring_label, total_area, current_flooring,
             removal_required, pattern)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'Straight')`,
          [quoteId, roomName, product.id, productName, roomArea, removal ? 'Carpet' : null, removal],
        )
        area += roomArea
        if (job.waste !== undefined) {
          // [type, description, quantity, amount]
          const quantity = Math.ceil(roomArea * (1 + job.waste / 100))
          lines.push(['material', `${productName}, ${roomName}: ${roomArea} sq ft + ${job.waste}% waste`, quantity,
            round2(quantity * product.price)])
          if (removal) {
            lines.push(['removal', `Remove existing carpet, ${roomName}`, roomArea, round2(roomArea * REMOVAL_PER_SQFT)])
          }
        }
      }
      if (job.waste === undefined) continue // still waiting for Anna's quote

      // Anna's quote (2 days after the request)
      lines.push(['labor', `Installation labor @ $${LABOR_PER_SQFT.toFixed(2)} / sq ft`, area, round2(area * LABOR_PER_SQFT)])
      const total = round2(lines.reduce((sum, line) => sum + line[3], 0))
      const [version] = await db.execute(
        `INSERT INTO QuoteVersion (quote_id, version_number, sender_role, sender_name, note, waste_pct, total_amount, created_at)
         VALUES (?, 1, 'admin', 'Anna', ?, ?, ?, ?)`,
        [quoteId, 'Thanks for your request. Here is my quote.', job.waste, total, daysAgo(job.at - 2)],
      )
      for (const [category, description, quantity, amount] of lines) {
        await db.execute(
          'INSERT INTO QuoteLineItem (version_id, category, description, quantity, amount) VALUES (?, ?, ?, ?, ?)',
          [version.insertId, category, description, quantity, amount],
        )
      }
      await db.execute('UPDATE QuoteRequest SET quoted_amount = ? WHERE quote_id = ?', [total, quoteId])
      if (acceptedDays === undefined) continue

      // The order, created when the client accepted
      const orderStatus = job.completed !== undefined ? 'completed' : job.inProgress !== undefined ? 'in_progress' : 'scheduled'
      const startedDays = job.completed !== undefined ? job.completed + 2 : job.inProgress
      await db.execute(
        `INSERT INTO InstallOrder (quote_id, client_id, scheduled_date, status, used_sqft, started_at, completed_at,
           completion_notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          quoteId,
          clientId,
          job.scheduledIn ? daysAgo(-job.scheduledIn) : daysAgo(startedDays ?? acceptedDays - 7),
          orderStatus,
          job.used ?? null,
          startedDays !== undefined ? daysAgo(startedDays) : null,
          job.completed !== undefined ? daysAgo(job.completed) : null,
          job.completionNotes ?? null,
          daysAgo(acceptedDays),
        ],
      )
      if (!job.bill) continue

      // The bill, issued when the job was completed
      const issued = daysAgo(job.completed)
      const paidAt = job.bill.paidHours != null ? plusHours(issued, job.bill.paidHours) : null
      const billStatus = paidAt ? 'paid' : job.bill.dispute ? 'disputed' : 'unpaid'
      const [bill] = await db.execute(
        `INSERT INTO Bill (quote_id, client_id, amount, status, paid_at, card_name, card_brand, card_last4, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [quoteId, clientId, total, billStatus, paidAt, paidAt ? name : null, paidAt ? 'Visa' : null, paidAt ? '4242' : null, issued],
      )
      await db.execute(
        `INSERT INTO BillEvent (bill_id, event_type, version_number, amount, actor_role, actor_name, note, created_at)
         VALUES (?, 'issued', 1, ?, 'admin', 'Anna', 'Final bill.', ?)`,
        [bill.insertId, total, issued],
      )
      if (job.bill.dispute) {
        await db.execute(
          `INSERT INTO BillEvent (bill_id, event_type, actor_role, actor_name, note, created_at)
           VALUES (?, 'disputed', 'client', ?, ?, ?)`,
          [bill.insertId, name, job.bill.dispute, plusHours(issued, 30)],
        )
      }
      if (paidAt) {
        await db.execute(
          `INSERT INTO BillEvent (bill_id, event_type, amount, actor_role, actor_name, note, created_at)
           VALUES (?, 'paid', ?, 'client', ?, 'Paid in full with Visa ending 4242.', ?)`,
          [bill.insertId, total, name, paidAt],
        )
      }
    }
    console.log(`  • ${name} (${client.email})`)
  }

  await db.end()
  console.log(`\n✔ Done. Demo clients log in with the password ${DEMO_PASSWORD}\n`)
}

main().catch((err) => {
  console.error(`\n✖ Demo data failed: ${err.message}`)
  process.exit(1)
})
