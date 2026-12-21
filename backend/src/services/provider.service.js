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
const MAX_SHOP_PHOTOS = 3;
const LANGUAGES = ['Urdu', 'English', 'Punjabi', 'Saraiki', 'Sindhi', 'Pashto', 'Balochi'];
const { normalise } = require('../utils/hours');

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
            pp.avg_rating, pp.review_count, pp.created_at, u.profile_photo,
            pp.show_online, pp.service_mode, pp.has_shop, pp.shop_name, pp.shop_area, pp.visit_fee,
            pp.warranty_days, pp.emergency_service, pp.languages, pp.other_skills, pp.price_negotiable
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
  profile.photo_url = profile.profile_photo ? `/uploads/${profile.profile_photo}` : null;
  delete profile.profile_photo;
  for (const f of ['show_online', 'has_shop', 'emergency_service', 'price_negotiable']) profile[f] = Boolean(profile[f]);
  profile.visit_fee = profile.visit_fee === null ? null : Number(profile.visit_fee);
  profile.languages = profile.languages ? profile.languages.split(',') : [];
  profile.hours = await getHours(providerId);
  profile.skills = await getSkills(providerId);
  profile.completeness = completeness(profile);
  return profile;
}

// --- Profile completeness: what is still missing before customers see a full profile ---
// (Approval by the admin does not depend on this; it guides the provider.)
function completeness(p) {
  const steps = [
    { key: 'photo', label: 'Add your photo', done: Boolean(p.photo_url) },
    { key: 'about', label: 'Write about your work (at least 30 characters)', done: (p.description || '').trim().length >= 30 },
    { key: 'services', label: 'Choose your services', done: p.categories.length > 0 },
    { key: 'skills', label: 'Tick the skills you have', done: p.skills.length > 0 || Boolean(p.other_skills) },
    { key: 'areas', label: 'Choose the cities you work in', done: p.service_areas.length > 0 },
    { key: 'prices', label: 'Add at least one service with a price range', done: p.listings.some(l => l.is_active) },
    { key: 'hours', label: 'Set your working hours', done: p.hours.length > 0 },
    { key: 'languages', label: 'Choose the languages you speak', done: p.languages.length > 0 },
    { key: 'work_photos', label: 'Upload photos of your work', done: p.portfolio.some(x => x.photo_type === 'work') }
  ];
  if (p.has_shop) steps.push({ key: 'shop_photos', label: 'Upload photos of your shop', done: p.portfolio.some(x => x.photo_type === 'shop') });
  const done = steps.filter(x => x.done).length;
  return { percent: Math.round((done / steps.length) * 100), missing: steps.filter(x => !x.done).map(({ key, label }) => ({ key, label })) };
}

// --- Weekly hours (1 = Monday ... 7 = Sunday; a missing day = day off) ---
async function getHours(providerId, conn = pool) {
  const [rows] = await conn.query(
    'SELECT day_of_week, open_time, close_time FROM provider_hours WHERE provider_id = ? ORDER BY day_of_week', [providerId]);
  return normalise(rows);
}

async function setHours(providerId, hours) {
  const days = new Set();
  for (const h of hours) {
    if (days.has(h.day)) throw fieldError('hours', `Day ${h.day} appears twice.`);
    days.add(h.day);
    if (h.open >= h.close) throw fieldError('hours', 'Closing time must be after opening time.');
  }
  await inTransaction(async (conn) => {
    await conn.query('DELETE FROM provider_hours WHERE provider_id = ?', [providerId]);
    if (hours.length) {
      await conn.query('INSERT INTO provider_hours (provider_id, day_of_week, open_time, close_time) VALUES ?',
        [hours.map(h => [providerId, h.day, h.open, h.close])]);
    }
  });
  return getHours(providerId);
}

// --- Skills: only from the main categories of the provider's chosen services ---
async function getSkills(providerId, conn = pool) {
  const [rows] = await conn.query(
    `SELECT cs.skill_id, cs.name, cs.category_id FROM provider_skills ps
     JOIN category_skills cs ON cs.skill_id = ps.skill_id
     WHERE ps.provider_id = ? ORDER BY cs.category_id, cs.sort_order`, [providerId]);
  return rows;
}

async function setSkills(providerId, skillIds) {
  const ids = [...new Set(skillIds)];
  return inTransaction(async (conn) => {
    if (ids.length) {
      const [allowed] = await conn.query(
        `SELECT cs.skill_id FROM category_skills cs
         WHERE cs.skill_id IN (?) AND cs.category_id IN (
           SELECT c.parent_id FROM provider_categories pc JOIN categories c ON c.category_id = pc.category_id
           WHERE pc.provider_id = ?)`, [ids, providerId]);
      if (allowed.length !== ids.length) {
        throw fieldError('skill_ids', 'Choose skills that belong to your services. Set your services first.');
      }
    }
    await conn.query('DELETE FROM provider_skills WHERE provider_id = ?', [providerId]);
    if (ids.length) await conn.query('INSERT INTO provider_skills (provider_id, skill_id) VALUES ?', [ids.map(id => [providerId, id])]);
    return getSkills(providerId, conn);
  });
}

// --- Profile photo (the provider's own face; stored on the user) ---
async function setProfilePhoto(providerId, file) {
  const filePath = saveImage(file);
  try {
    const old = await inTransaction(async (conn) => {
      const [[row]] = await conn.query(
        `SELECT u.user_id, u.profile_photo FROM users u JOIN provider_profiles pp ON pp.user_id = u.user_id
         WHERE pp.provider_id = ? FOR UPDATE`, [providerId]);
      await conn.query('UPDATE users SET profile_photo = ? WHERE user_id = ?', [filePath, row.user_id]);
      return row.profile_photo;
    });
    if (old) removeImage(old);
    return { photo_url: `/uploads/${filePath}` };
  } catch (err) {
    removeImage(filePath);
    throw err;
  }
}

async function removeProfilePhoto(providerId) {
  const [[row]] = await pool.query(
    'SELECT u.user_id, u.profile_photo FROM users u JOIN provider_profiles pp ON pp.user_id = u.user_id WHERE pp.provider_id = ?', [providerId]);
  if (!row.profile_photo) throw new AppError(404, 'NOT_FOUND', 'You have no profile photo.');
  await pool.query('UPDATE users SET profile_photo = NULL WHERE user_id = ?', [row.user_id]);
  removeImage(row.profile_photo);
}

// Only these fields can be changed here. CNIC and status cannot:
// identity changes go through support, status through the admin.
const PROFILE_FIELDS = ['experience_years', 'description', 'availability', 'show_online', 'service_mode', 'has_shop',
  'shop_name', 'shop_area', 'visit_fee', 'warranty_days', 'emergency_service', 'languages', 'other_skills', 'price_negotiable'];

async function updateProfile(providerId, changes) {
  const c = { ...changes };
  if (Array.isArray(c.languages)) c.languages = [...new Set(c.languages)].join(',');
  for (const f of ['description', 'availability', 'shop_name', 'shop_area', 'other_skills', 'languages']) {
    if (c[f] === '') c[f] = null;
  }

  await inTransaction(async (conn) => {
    const [[now]] = await conn.query(
      'SELECT has_shop, service_mode FROM provider_profiles WHERE provider_id = ? FOR UPDATE', [providerId]);
    const hasShop = c.has_shop !== undefined ? c.has_shop : Boolean(now.has_shop);
    // No shop: the shop name and area are cleared, and work is at the customer's home
    if (!hasShop) {
      if ((c.shop_name || c.shop_area)) throw fieldError('has_shop', 'Turn on "I have a shop" to add a shop name or area.');
      if (c.service_mode && c.service_mode !== 'home') throw fieldError('service_mode', 'Without a shop you can only work at the customer\'s home.');
      c.shop_name = null; c.shop_area = null; c.service_mode = 'home';
    }
    const fields = PROFILE_FIELDS.filter(f => c[f] !== undefined);
    if (fields.length) {
      await conn.query(`UPDATE provider_profiles SET ${fields.map(f => `${f} = ?`).join(', ')} WHERE provider_id = ?`,
        [...fields.map(f => c[f]), providerId]);
    }
  });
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
            sl.price_min, sl.price_max, sl.duration_estimate, sl.is_active, sl.admin_hidden, sl.admin_hidden_reason, sl.created_at
     FROM service_listings sl JOIN categories c ON c.category_id = sl.category_id
     WHERE sl.provider_id = ? ORDER BY sl.is_active DESC, sl.created_at DESC`, [providerId]);
  return rows.map(r => ({ ...r, price_min: Number(r.price_min), price_max: Number(r.price_max), is_active: Boolean(r.is_active), admin_hidden: Boolean(r.admin_hidden) }));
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
    // A listing taken down by an admin stays off until the admin shows it again (FR-ADMIN-04)
    if (current.admin_hidden && next.is_active) {
      throw new AppError(409, 'HIDDEN_BY_ADMIN', `An admin took this service off the site: ${current.admin_hidden_reason || 'no reason given'}. Please contact PakServe support.`);
    }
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
    'SELECT image_id, file_path, caption, photo_type, created_at FROM provider_portfolio WHERE provider_id = ? ORDER BY created_at, image_id',
    [providerId]);
  return rows.map(r => ({ ...r, url: `/uploads/${r.file_path}` }));
}

async function addPhoto(providerId, file, caption, photoType = 'work') {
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
      if (photoType === 'shop') {
        const [[p]] = await conn.query('SELECT has_shop FROM provider_profiles WHERE provider_id = ?', [providerId]);
        if (!p.has_shop) throw fieldError('photo_type', 'Turn on "I have a shop" before adding shop photos.');
        const [[shop]] = await conn.query(
          "SELECT COUNT(*) AS n FROM provider_portfolio WHERE provider_id = ? AND photo_type = 'shop'", [providerId]);
        if (shop.n >= MAX_SHOP_PHOTOS) {
          throw new AppError(409, 'LIMIT_REACHED', `You can upload up to ${MAX_SHOP_PHOTOS} shop photos. Delete one first.`);
        }
      }
      const [result] = await conn.query(
        'INSERT INTO provider_portfolio (provider_id, file_path, caption, photo_type) VALUES (?, ?, ?, ?)',
        [providerId, filePath, caption || null, photoType]);
      return { image_id: result.insertId, file_path: filePath, caption: caption || null, photo_type: photoType, url: `/uploads/${filePath}` };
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
  setHours, setSkills, setProfilePhoto, removeProfilePhoto, completeness,
  MAX_PHOTOS, MAX_SHOP_PHOTOS, LANGUAGES
};
