import { Router } from 'express'

const router = Router()

router.get('/health', (req, res) => {
  res.json({ status: 'ok', message: 'Hello from the Express server!' })
})

export default router
