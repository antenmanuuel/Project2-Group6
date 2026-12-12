// Sets up the database on macOS, Windows or Linux:
//   1. deletes the database named in server/.env (DB_NAME) if it exists, and creates it again
//   2. creates the tables from sql/schema.sql
//   3. creates the admin account (Anna) with her full details
//   4. then `npm run db:setup` runs scripts/seed-demo.js to add the demo products and clients
//
// Run from the project root:   npm run db:setup
// or from the server folder:   npm run db:setup
//
// Every run starts from an empty database, so there are never duplicate keys and schema
// changes always apply. This DELETES ALL LOCAL DATA.

import 'dotenv/config'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import bcrypt from 'bcryptjs'
import mysql from 'mysql2/promise'

const ADMIN = {
  firstName: 'Anna',
  lastName: 'Johnson',
  email: process.env.ADMIN_EMAIL || 'annajohnson@flooring.com',
  password: process.env.ADMIN_PASSWORD || 'Anna@12345',
  address: '500 Woodward Ave',
  city: 'Detroit',
  state: 'MI',
  zipCode: '48226',
  country: 'United States',
  phone: '(313) 555-0142',
}

const envPath = fileURLToPath(new URL('../.env', import.meta.url))
const schemaPath = fileURLToPath(new URL('../sql/schema.sql', import.meta.url))

const config = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
}
const dbName = process.env.DB_NAME || 'anna_flooring_db'

const step = (msg) => console.log(`  • ${msg}`)

function fail(message, hint) {
  console.error(`\n✖ ${message}`)
  if (hint) console.error(`  ${hint}`)
  process.exit(1)
}

async function main() {
  console.log('\nSetting up the Anna Johnson Flooring database\n')

  if (!existsSync(envPath)) {
    fail(
      'server/.env not found.',
      'Copy server/.env.example to server/.env and fill in your MySQL password, then run this again.',
    )
  }
  if (!/^\w+$/.test(dbName)) fail(`DB_NAME "${dbName}" may only contain letters, numbers and underscores.`)

  let connection
  try {
    connection = await mysql.createConnection({ ...config, multipleStatements: true })
  } catch (err) {
    if (err.code === 'ER_ACCESS_DENIED_ERROR') {
      fail(
        `MySQL rejected the login for user "${config.user}".`,
        'Check DB_USER and DB_PASSWORD in server/.env.',
      )
    }
    if (err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND') {
      fail(
        `Could not reach MySQL at ${config.host}:${config.port}.`,
        'Make sure MySQL is installed and running (macOS: `brew services start mysql`; Windows: start the "MySQL" service), and check DB_HOST/DB_PORT in server/.env.',
      )
    }
    throw err
  }

  try {
    await connection.query(`DROP DATABASE IF EXISTS \`${dbName}\``)
    await connection.query(`CREATE DATABASE \`${dbName}\``)
    await connection.query(`USE \`${dbName}\``)
    step(`Database "${dbName}" deleted and created again`)

    await connection.query(readFileSync(schemaPath, 'utf8'))
    step('Tables created')

    const passwordHash = await bcrypt.hash(ADMIN.password, 10)
    await connection.execute(
      `INSERT INTO Client (first_name, last_name, email, address, city, state, zip_code, country, phone,
         password_hash, role, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'admin', 'active')`,
      [
        ADMIN.firstName,
        ADMIN.lastName,
        ADMIN.email.toLowerCase(),
        ADMIN.address,
        ADMIN.city,
        ADMIN.state,
        ADMIN.zipCode,
        ADMIN.country,
        ADMIN.phone,
        passwordHash,
      ],
    )
    step('Admin account created')
  } finally {
    await connection.end()
  }

  console.log('\n✔ Done. Log in as the admin with:')
  console.log(`    Email:    ${ADMIN.email}`)
  console.log(`    Password: ${ADMIN.password}\n`)
}

main().catch((err) => fail(`Setup failed: ${err.message}`))
