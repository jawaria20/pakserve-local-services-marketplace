// backend/src/services/provider.service.js
// A provider managing their OWN business details: profile, categories,
// service areas, listings and portfolio photos. Every query includes
// provider_id, so one provider can never touch another's data.
// Pending (and rejected) providers can set all of this up; only approved
// and active providers appear in public search (Module 6).

const pool = require('../config/db');
const AppError = require('../utils/AppError');
const { saveImage, removeImage } = require('../middleware/upload');

const MAX_CATEGORIES = 10;
const MAX_LISTINGS = 20;
const MAX_PHOTOS = 10; // D3: enforced here, not in the database

const fieldError = (field, message) =>
  new AppError(400, 'VALIDATION_ERROR', 'Some fields need attention.', { [field]: message });

// Runs fn(conn) inside a transaction: all saved, or nothing
async function inTransaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// --- Profile -------------------------------------------------------------

async function getProfile(providerId) {
  const [[profile]] = await pool.query(
    `SELECT pp.provider_id, u.full_name, u.email, u.phone, u.city, pp.cnic, pp.experience_years,
            pp.description, pp.availability, pp.status, pp.rejection_reason, pp.reviewed_at,
            pp.avg_rating, pp.review_count, pp.created_at
     FROM provider_profiles pp JOIN users u ON u.user_id = pp.user_id
     WHERE pp.provider_id = ?`, [providerId]);

  const [categories] = await pool.query(
    `SELECT c.category_id, c.name, p.name AS parent_name, pc.is_primary
     FROM provider_categories pc
     JOIN categories c ON c.category_id = pc.category_id
     JOIN categories p ON p.category_id = c.parent_id
     WHERE pc.provider_id = ?
     ORDER BY pc.is_primary DESC, c.name`, [providerId]);
  const [areas] = await pool.query(
    'SELECT city FROM provider_service_areas WHERE provider_id = ? ORDER BY city', [providerId]);

  profile.categories = categories.map(c => ({ ...c, is_primary: Boolean(c.is_primary) }));
  profile.service_areas = areas.map(a => a.city);
  profile.listings = await listListings(providerId);
  profile.portfolio = await listPhotos(providerId);
  profile.avg_rating = Number(profile.avg_rating);
  return profile;
}

// Only these fields can be changed here. CNIC and status cannot:
// identity changes go through support, status through the admin.
async function updateProfile(providerId, changes) {
  const fields = ['experience_years', 'description', 'availability'].filter(f => changes[f] !== undefined);
  if (fields.length) {
    await pool.query(
      `UPDATE provider_profiles SET ${fields.map(f => `${f} = ?`).join(', ')} WHERE provider_id = ?`,
      [...fields.map(f => changes[f] === '' ? null : changes[f]), providerId]);
  }
  return getProfile(providerId);
}

// A rejected provider who fixed their details asks for a new review
async function resubmit(providerId) {
  const [result] = await pool.query(
    `UPDATE provider_profiles SET status = 'pending', rejection_reason = NULL, reviewed_at = NULL, approved_by = NULL
     WHERE provider_id = ? AND status = 'rejected'`, [providerId]);
  if (result.affectedRows !== 1) {
    throw new AppError(409, 'NOT_REJECTED', 'Only a rejected profile can be sent for review again.');
  }
}

// --- Categories (several subcategories, exactly one primary: D2) ---------

async function setCategories(providerId, categoryIds, primaryId) {
  const ids = [...new Set(categoryIds)];
  if (ids.length < 1 || ids.length > MAX_CATEGORIES) throw fieldError('category_ids', `Choose 1 to ${MAX_CATEGORIES} services`);
  if (!ids.includes(primaryId)) throw fieldError('primary_id', 'The primary service must be one of the chosen services');

  return inTransaction(async (conn) => {
    // Every id must be an ACTIVE SUBcategory whose parent is active too
    const [valid] = await conn.query(
      `SELECT c.category_id FROM categories c JOIN categories p ON p.category_id = c.parent_id
       WHERE c.category_id IN (?) AND c.is_active = TRUE AND p.is_active = TRUE`, [ids]);
    if (valid.length !== ids.length) throw fieldError('category_ids', 'Choose services from the list (subcategories only)');

    // A category that still has active listings cannot be removed
    const [inUse] = await conn.query(
      `SELECT DISTINCT c.name FROM service_listings sl JOIN categories c ON c.category_id = sl.category_id
       WHERE sl.provider_id = ? AND sl.is_active = TRUE AND sl.category_id NOT IN (?)`, [providerId, ids]);
    if (inUse.length) {
      throw new AppError(409, 'CATEGORY_IN_USE',
        `Switch off your listings in ${inUse.map(r => r.name).join(', ')} before removing that service.`);
    }

    await conn.query('DELETE FROM provider_categories WHERE provider_id = ?', [providerId]);
    await conn.query('INSERT INTO provider_categories (provider_id, category_id, is_primary) VALUES ?',
      [ids.map(id => [providerId, id, id === primaryId])]);
  });
}

// --- Service areas (cities from the approved list: D4) --------------------

async function setServiceAreas(providerId, cities) {
  const unique = [...new Set(cities)];
  return inTransaction(async (conn) => {
    await conn.query('DELETE FROM provider_service_areas WHERE provider_id = ?', [providerId]);
    await conn.query('INSERT INTO provider_service_areas (provider_id, city) VALUES ?',
      [unique.map(city => [providerId, city])]);
  });
}

// --- Listings --------------------------------------------------------------

async function listListings(providerId) {
  const [rows] = await pool.query(
    `SELECT sl.listing_id, sl.category_id, c.name AS category_name, sl.title, sl.description,
            sl.price_min, sl.price_max, sl.duration_estimate, sl.is_active, sl.created_at
     FROM service_listings sl JOIN categories c ON c.category_id = sl.category_id
     WHERE sl.provider_id = ? ORDER BY sl.is_active DESC, sl.created_at DESC`, [providerId]);
  return rows.map(r => ({ ...r, price_min: Number(r.price_min), price_max: Number(r.price_max), is_active: Boolean(r.is_active) }));
}

async function getListing(conn, providerId, listingId) {
  const [rows] = await conn.query(
    'SELECT * FROM service_listings WHERE listing_id = ? AND provider_id = ?', [listingId, providerId]);
  // Someone else's listing looks exactly like a missing one
  if (!rows.length) throw new AppError(404, 'NOT_FOUND', 'Listing not found.');
  return rows[0];
}

async function assertOwnCategory(conn, providerId, categoryId) {
  const [rows] = await conn.query(
    'SELECT 1 FROM provider_categories WHERE provider_id = ? AND category_id = ?', [providerId, categoryId]);
  if (!rows.length) throw fieldError('category_id', 'Add this service to your categories first');
}

function assertPrices(min, max) {
  if (max < min) throw fieldError('price_max', 'Maximum price cannot be lower than the minimum price');
}

async function createListing(providerId, data) {
  return inTransaction(async (conn) => {
    await assertOwnCategory(conn, providerId, data.category_id);
    assertPrices(data.price_min, data.price_max);
    const [[count]] = await conn.query('SELECT COUNT(*) AS n FROM service_listings WHERE provider_id = ?', [providerId]);
    if (count.n >= MAX_LISTINGS) throw new AppError(409, 'LIMIT_REACHED', `You can have up to ${MAX_LISTINGS} listings.`);
    const [result] = await conn.query(
      `INSERT INTO service_listings (provider_id, category_id, title, description, price_min, price_max, duration_estimate)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [providerId, data.category_id, data.title, data.description || null, data.price_min, data.price_max, data.duration_estimate || null]);
    return result.insertId;
  });
}

async function updateListing(providerId, listingId, changes) {
  return inTransaction(async (conn) => {
    const current = await getListing(conn, providerId, listingId);
    const next = {
      category_id: changes.category_id ?? current.category_id,
      title: changes.title ?? current.title,
      description: changes.description !== undefined ? (changes.description || null) : current.description,
      price_min: changes.price_min ?? Number(current.price_min),
      price_max: changes.price_max ?? Number(current.price_max),
      duration_estimate: changes.duration_estimate !== undefined ? (changes.duration_estimate || null) : current.duration_estimate,
      is_active: changes.is_active ?? Boolean(current.is_active)
    };
    if (changes.category_id !== undefined) await assertOwnCategory(conn, providerId, next.category_id);
    assertPrices(next.price_min, next.price_max);
    await conn.query(
      `UPDATE service_listings SET category_id = ?, title = ?, description = ?, price_min = ?, price_max = ?,
              duration_estimate = ?, is_active = ? WHERE listing_id = ? AND provider_id = ?`,
      [next.category_id, next.title, next.description, next.price_min, next.price_max,
       next.duration_estimate, next.is_active, listingId, providerId]);
  });
}

// --- Portfolio photos (max 10: D3) --------------------------------------------

async function listPhotos(providerId) {
  const [rows] = await pool.query(
    'SELECT image_id, file_path, caption, created_at FROM provider_portfolio WHERE provider_id = ? ORDER BY created_at, image_id',
    [providerId]);
  return rows.map(r => ({ ...r, url: `/uploads/${r.file_path}` }));
}

async function addPhoto(providerId, file, caption) {
  const filePath = saveImage(file); // checks the real file type first
  try {
    return await inTransaction(async (conn) => {
      // Lock this provider's row so two uploads at the same moment
      // cannot both pass the "fewer than 10" check
      await conn.query('SELECT provider_id FROM provider_profiles WHERE provider_id = ? FOR UPDATE', [providerId]);
      const [[count]] = await conn.query('SELECT COUNT(*) AS n FROM provider_portfolio WHERE provider_id = ?', [providerId]);
      if (count.n >= MAX_PHOTOS) {
        throw new AppError(409, 'LIMIT_REACHED', `You can upload up to ${MAX_PHOTOS} portfolio photos. Delete one first.`);
      }
      const [result] = await conn.query(
        'INSERT INTO provider_portfolio (provider_id, file_path, caption) VALUES (?, ?, ?)',
        [providerId, filePath, caption || null]);
      return { image_id: result.insertId, file_path: filePath, caption: caption || null, url: `/uploads/${filePath}` };
    });
  } catch (err) {
    removeImage(filePath); // the database refused, so do not keep the file
    throw err;
  }
}

async function deletePhoto(providerId, imageId) {
  const [rows] = await pool.query(
    'SELECT file_path FROM provider_portfolio WHERE image_id = ? AND provider_id = ?', [imageId, providerId]);
  if (!rows.length) throw new AppError(404, 'NOT_FOUND', 'Photo not found.');
  await pool.query('DELETE FROM provider_portfolio WHERE image_id = ? AND provider_id = ?', [imageId, providerId]);
  removeImage(rows[0].file_path);
}

module.exports = {
  getProfile, updateProfile, resubmit, setCategories, setServiceAreas,
  listListings, createListing, updateListing, listPhotos, addPhoto, deletePhoto,
  MAX_PHOTOS
};
