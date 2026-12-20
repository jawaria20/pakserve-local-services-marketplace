// frontend/js/image-upload.js
// Phone photos are often 3–8 MB, but the server accepts at most 2 MB.
// So before uploading, the browser makes the photo smaller (max 1600 px,
// JPEG). The user does not have to do anything.

import { ApiError } from './api.js';

const MAX_SIDE = 1600;
const MAX_BYTES = 2 * 1024 * 1024;
const OK_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export function checkImageFile(file) {
  if (!file) return 'Choose a photo';
  if (!OK_TYPES.includes(file.type)) return 'Choose a JPG, PNG or WEBP photo';
  if (file.size > 25 * 1024 * 1024) return 'This photo is too big. Choose one under 25 MB';
  return '';
}

// createImageBitmap reads the photo without a blob: URL (the site's
// security policy blocks blob: images). It also turns phone photos the
// right way up (EXIF rotation).
async function loadImage(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { source: bmp, width: bmp.width, height: bmp.height, done: () => bmp.close() };
  } catch {
    throw new Error('This photo cannot be opened. Try another one.');
  }
}

// Returns a Blob that is at most 1600 px on its longest side and under 2 MB
export async function shrinkImage(file) {
  const img = await loadImage(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  if (scale === 1 && file.size <= MAX_BYTES) { img.done(); return file; }   // already fine
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';                                          // PNG see-through parts become white
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img.source, 0, 0, canvas.width, canvas.height);
  img.done();
  for (const quality of [0.86, 0.78, 0.68, 0.58]) {
    const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', quality));
    if (blob && blob.size <= MAX_BYTES) return blob;
  }
  throw new Error('This photo is too big even after making it smaller. Try another one.');
}

// Sends one image (+ text fields) as a form, like api() does for JSON
export async function uploadImage(path, file, fields = {}) {
  const problem = checkImageFile(file);
  if (problem) throw new ApiError(400, 'VALIDATION_ERROR', problem, { image: problem });
  let blob;
  try { blob = await shrinkImage(file); } catch (e) { throw new ApiError(400, 'VALIDATION_ERROR', e.message, { image: e.message }); }

  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null && v !== '') form.append(k, v);
  form.append('image', blob, blob === file ? file.name : 'photo.jpg');

  let res;
  try {
    res = await fetch(path, { method: 'POST', body: form, credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach PakServe. Check your internet connection and try again.');
  }
  let json = null;
  try { json = await res.json(); } catch { /* not JSON */ }
  if (!res.ok || !json || json.success === false) {
    const e = (json && json.error) || {};
    throw new ApiError(res.status, e.code || 'ERROR', e.message || 'Upload failed. Please try again.', e.details);
  }
  return json.data;
}
