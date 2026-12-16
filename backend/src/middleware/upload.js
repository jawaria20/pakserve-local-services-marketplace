// backend/src/middleware/upload.js
// Safe image uploads for the portfolio.
//  1. multer keeps the file in memory (max 2 MB, one file).
//  2. We look at the file's first bytes ("magic numbers") to see what
//     it REALLY is. The name and the type the browser claims are not
//     trusted: "photo.jpg" could be a program.
//  3. Only real JPEG, PNG or WebP images are saved, under a new random
//     name we choose (never the uploader's name).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const AppError = require('../utils/AppError');

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const UPLOAD_ROOT = path.join(__dirname, '..', '..', 'uploads');
const PORTFOLIO_DIR = path.join(UPLOAD_ROOT, 'portfolio');

const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1, fields: 5 }
});

// What the first bytes of each allowed image type look like
function detectImageType(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

// Middleware: accept one file from the form field "image"
const singleImage = memoryUpload.single('image');

// Checks the file and writes it to uploads/portfolio/<random>.<type>.
// Returns the path saved in the database, e.g. "portfolio/3f2c….jpg".
function saveImage(file) {
  if (!file) throw new AppError(400, 'VALIDATION_ERROR', 'Some fields need attention.', { image: 'Choose an image to upload' });
  const type = detectImageType(file.buffer);
  if (!type) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Some fields need attention.', { image: 'Only JPG, PNG or WebP images are allowed' });
  }
  fs.mkdirSync(PORTFOLIO_DIR, { recursive: true });
  const name = `${crypto.randomUUID()}.${type}`;
  fs.writeFileSync(path.join(PORTFOLIO_DIR, name), file.buffer);
  return `portfolio/${name}`;
}

// Removes a saved file (used when the database step fails, or on delete)
function removeImage(relativePath) {
  if (!relativePath || !/^portfolio\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(relativePath)) return;
  fs.rm(path.join(UPLOAD_ROOT, relativePath), { force: true }, () => {});
}

module.exports = { singleImage, saveImage, removeImage, UPLOAD_ROOT, MAX_BYTES };
