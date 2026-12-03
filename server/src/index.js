import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import apiRouter from './routes/api.js'
import adminRouter from './routes/admin.js'
import authRouter from './routes/auth.js'
import clientRouter from './routes/client.js'
import { UPLOADS_DIR } from './upload.js'

const app = express()
const PORT = Number(process.env.PORT) || 5050

app.use(cors({origin: 'http://localhost:5173',credentials: true}))
app.use(express.json())
app.use(cookieParser())

// Uploaded photos (product images), e.g. /api/uploads/products/1716-123.jpg
app.use('/api/uploads', express.static(UPLOADS_DIR))
app.use('/api/auth', authRouter)
app.use('/api/admin', adminRouter)
app.use('/api/client', clientRouter)
app.use('/api', apiRouter)
// app.use('/api/client/requests',clientRouter)

// Fallback 404 for unknown API routes
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' })
})

// Centralized error handler (Express identifies it by its 4 arguments)
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  // Problems with the request itself (broken JSON, body too large) keep their 4xx status.
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: err.status === 413 ? 'Request is too large.' : 'Invalid request.' })
  }
  console.error(err)
  res.status(500).json({ error: 'Internal server error' })
})

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`)
})
