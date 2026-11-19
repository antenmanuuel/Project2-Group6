import { unlink } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import multer from 'multer'

// Product photos are saved in server/uploads/products and served at /api/uploads/products/<file>.
export const UPLOADS_DIR = fileURLToPath(new URL('../uploads', import.meta.url))
const PRODUCTS_DIR = path.join(UPLOADS_DIR, 'products')
const PRODUCTS_URL = '/api/uploads/products'

// Allowed image types and the extension each one is saved with.
const IMAGE_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' }

const upload = multer({
  storage: multer.diskStorage({
    destination: PRODUCTS_DIR, // multer creates the folder if it's missing
    // A unique name, so two photos called "floor.jpg" don't overwrite each other.
    filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${IMAGE_TYPES[file.mimetype]}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (req, file, cb) => {
    if (IMAGE_TYPES[file.mimetype]) cb(null, true)
    else cb(new Error('Image must be a JPG, PNG or WebP file.'))
  },
})

// Reads the form (multipart/form-data) and saves the optional "image" file.
// Upload problems come back as a 400 on the image field, like the other form errors.
export function uploadProductImage(req, res, next) {
  upload.single('image')(req, res, (err) => {
    if (!err) return next()
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'Image must be 5 MB or smaller.' : err.message
    res.status(400).json({ error: message, fields: { image: message } })
  })
}

// The URL saved in Product.image_url for an uploaded file.
export const productImageUrl = (file) => `${PRODUCTS_URL}/${file.filename}`

// Deletes a product photo from disk. Does nothing for an empty URL or a file that's already gone.
export async function deleteProductImage(imageUrl) {
  if (!imageUrl) return
  await unlink(path.join(PRODUCTS_DIR, path.basename(imageUrl))).catch(() => {})
}
