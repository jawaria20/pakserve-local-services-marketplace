// backend/src/services/search.service.js
// Public search and public provider profiles.
//
// A provider is PUBLIC only when ALL of these are true:
//   - provider status is 'approved'      (pending/rejected are hidden)
//   - the user account is active         (suspended are hidden)
//   - the email is verified
//   - they have at least one active listing in an active category
// Location uses SERVICE AREAS (where they work), not their home city.
// EXISTS (...) checks are used instead of JOINs, so a provider with
// many listings or many cities still appears only ONCE.

const pool = require('../config/db');
const AppError = require('../utils/AppError');
const { openStatus, normalise } = require('../utils/hours');

// A provider counts as online if they used the app in the last few minutes (and allow it to be shown)
const ONLINE_MINUTES = 5;

const PUBLIC_PROVIDER = `
  pp.status = 'approved' AND u.is_active = TRUE AND u.is_verified = TRUE`;

// Active listings in active categories (whose parent is active too)
const ACTIVE_LISTING = `
  sl.provider_id = pp.provider_id AND sl.is_active = TRUE
  AND EXISTS (SELECT 1 FROM categories lc JOIN categories lp ON lp.category_id = lc.parent_id
              WHERE lc.category_id = sl.category_id AND lc.is_active = TRUE AND lp.is_active = TRUE)`;

// "50%" typed by a user must mean the characters 5, 0, %: not "anything"
const escapeLike = (text) => text.replace(/[\\%_]/g, (ch) => `\\${ch}`);

const SORTS = {
  rating: 'pp.avg_rating DESC, pp.review_count DESC, u.full_name',
  experience: 'pp.experience_years DESC, u.full_name',
  price_low: 'price_from ASC, u.full_name',
  newest: 'pp.created_at DESC'
};

async function search({ category, city, q, sort = 'rating', page = 1, limit = 12 }) {
  // Build the WHERE part step by step; values always go in "params"
  const listingConditions = [ACTIVE_LISTING];
  const listingParams = [];
  if (category) {
    // A main category matches all of its subcategories
    listingConditions.push('(sl.category_id = ? OR sl.category_id IN (SELECT category_id FROM categories WHERE parent_id = ?))');
    listingParams.push(category, category);
  }
  const matchingListing = `EXISTS (SELECT 1 FROM service_listings sl WHERE ${listingConditions.join(' AND ')})`;

  const where = [PUBLIC_PROVIDER, matchingListing];
  const params = [...listingParams];

  if (city) {
    where.push('EXISTS (SELECT 1 FROM provider_service_areas psa WHERE psa.provider_id = pp.provider_id AND psa.city = ?)');
    params.push(city);
  }
  if (q) {
    const like = `%${escapeLike(q)}%`;
    where.push(`(u.full_name LIKE ?
      OR EXISTS (SELECT 1 FROM service_listings sl JOIN categories c ON c.category_id = sl.category_id
                 WHERE ${ACTIVE_LISTING} AND (sl.title LIKE ? OR sl.description LIKE ? OR c.name LIKE ?)))`);
    params.push(like, like, like, like);
  }
  const whereSql = where.join(' AND ');

  // 1. How many providers match in total (for "Showing 24 results" and pages)
  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total FROM provider_profiles pp JOIN users u ON u.user_id = pp.user_id WHERE ${whereSql}`, params);

  // 2. One page of them
  const offset = (page - 1) * limit;
  const [rows] = await pool.query(
    `SELECT pp.provider_id, u.full_name, u.city, pp.experience_years, pp.avg_rating, pp.review_count,
            (SELECT c.name FROM provider_categories pc JOIN categories c ON c.category_id = pc.category_id
             WHERE pc.provider_id = pp.provider_id AND pc.is_primary = TRUE LIMIT 1) AS primary_service,
            (SELECT MIN(sl.price_min) FROM service_listings sl WHERE ${listingConditions.join(' AND ')}) AS price_from,
            (SELECT GROUP_CONCAT(psa.city ORDER BY psa.city SEPARATOR '|') FROM provider_service_areas psa
             WHERE psa.provider_id = pp.provider_id) AS service_areas,
            COALESCE(u.profile_photo, (SELECT file_path FROM provider_portfolio ph WHERE ph.provider_id = pp.provider_id
             ORDER BY ph.created_at, ph.image_id LIMIT 1)) AS photo,
            (pp.show_online AND u.last_seen_at >= NOW() - INTERVAL ${ONLINE_MINUTES} MINUTE) AS online
     FROM provider_profiles pp JOIN users u ON u.user_id = pp.user_id
     WHERE ${whereSql}
     ORDER BY ${SORTS[sort]}
     LIMIT ? OFFSET ?`,
    [...listingParams, ...params, limit, offset]);

  // Opening hours of the providers on this page, in one query (for "Open now")
  const hoursByProvider = new Map();
  if (rows.length) {
    const [hourRows] = await pool.query(
      'SELECT provider_id, day_of_week, open_time, close_time FROM provider_hours WHERE provider_id IN (?)',
      [rows.map(r => r.provider_id)]);
    for (const h of hourRows) {
      if (!hoursByProvider.has(h.provider_id)) hoursByProvider.set(h.provider_id, []);
      hoursByProvider.get(h.provider_id).push(h);
    }
  }

  return {
    results: rows.map(r => ({
      provider_id: r.provider_id,
      full_name: r.full_name,
      city: r.city,
      primary_service: r.primary_service,
      service_areas: r.service_areas ? r.service_areas.split('|') : [],
      experience_years: r.experience_years,
      avg_rating: Number(r.avg_rating),
      review_count: r.review_count,
      price_from: r.price_from === null ? null : Number(r.price_from),
      photo_url: r.photo ? `/uploads/${r.photo}` : null,
      online: Boolean(r.online),
      open_now: hoursByProvider.has(r.provider_id) ? openStatus(hoursByProvider.get(r.provider_id)).open_now : null
    })),
    total,
    page,
    limit,
    pages: Math.ceil(total / limit)
  };
}

// The public profile page. Never shows email, phone or CNIC:
// consumers contact providers through bookings.
async function getPublicProvider(providerId) {
  const [rows] = await pool.query(
    `SELECT pp.provider_id, u.full_name, u.city, pp.experience_years, pp.description, pp.availability,
            pp.avg_rating, pp.review_count, pp.created_at AS member_since, u.profile_photo,
            pp.service_mode, pp.has_shop, pp.shop_name, pp.shop_area, pp.visit_fee, pp.warranty_days,
            pp.emergency_service, pp.languages, pp.other_skills, pp.price_negotiable, pp.show_online,
            (pp.show_online AND u.last_seen_at >= NOW() - INTERVAL ${ONLINE_MINUTES} MINUTE) AS online,
            IF(pp.show_online, TIMESTAMPDIFF(MINUTE, u.last_seen_at, NOW()), NULL) AS last_seen_minutes
     FROM provider_profiles pp JOIN users u ON u.user_id = pp.user_id
     WHERE pp.provider_id = ? AND ${PUBLIC_PROVIDER}
       AND EXISTS (SELECT 1 FROM service_listings sl WHERE ${ACTIVE_LISTING})`, [providerId]);
  const provider = rows[0];
  if (!provider) throw new AppError(404, 'NOT_FOUND', 'Provider not found.');

  const [categories] = await pool.query(
    `SELECT c.category_id, c.name, pc.is_primary FROM provider_categories pc
     JOIN categories c ON c.category_id = pc.category_id
     WHERE pc.provider_id = ? AND c.is_active = TRUE ORDER BY pc.is_primary DESC, c.name`, [providerId]);
  const [areas] = await pool.query(
    'SELECT city FROM provider_service_areas WHERE provider_id = ? ORDER BY city', [providerId]);
  const [listings] = await pool.query(
    `SELECT sl.listing_id, sl.title, sl.description, sl.price_min, sl.price_max, sl.duration_estimate,
            c.category_id, c.name AS category_name
     FROM service_listings sl JOIN categories c ON c.category_id = sl.category_id
     JOIN provider_profiles pp ON pp.provider_id = sl.provider_id
     WHERE sl.provider_id = ? AND ${ACTIVE_LISTING}
     ORDER BY sl.price_min`, [providerId]);
  const [photos] = await pool.query(
    'SELECT image_id, file_path, caption, photo_type FROM provider_portfolio WHERE provider_id = ? ORDER BY photo_type, created_at, image_id', [providerId]);
  const [hourRows] = await pool.query(
    'SELECT day_of_week, open_time, close_time FROM provider_hours WHERE provider_id = ? ORDER BY day_of_week', [providerId]);
  const [skills] = await pool.query(
    `SELECT cs.name FROM provider_skills ps JOIN category_skills cs ON cs.skill_id = ps.skill_id
     WHERE ps.provider_id = ? ORDER BY cs.category_id, cs.sort_order`, [providerId]);
  // Real completed jobs, counted from bookings (cannot be typed in by the provider)
  const [[jobs]] = await pool.query(
    "SELECT COUNT(*) AS n FROM bookings WHERE provider_id = ? AND status = 'completed'", [providerId]);
  // Hidden reviews stay in the database (history) but are not shown
  const [reviews] = await pool.query(
    `SELECT r.review_id, r.rating, r.comment, r.provider_response, r.created_at,
            SUBSTRING_INDEX(u.full_name, ' ', 1) AS reviewer
     FROM reviews r JOIN users u ON u.user_id = r.consumer_id
     WHERE r.provider_id = ? AND r.is_hidden = FALSE ORDER BY r.created_at DESC LIMIT 20`, [providerId]);

  const { profile_photo, show_online, online, last_seen_minutes, has_shop, shop_name, shop_area, ...rest } = provider;
  return {
    ...rest,
    photo_url: profile_photo ? `/uploads/${profile_photo}` : null,
    online: Boolean(online),
    last_seen_minutes: show_online && last_seen_minutes !== null ? Number(last_seen_minutes) : null,   // hidden if the provider turned it off
    shop: has_shop ? { name: shop_name, area: shop_area } : null,
    visit_fee: provider.visit_fee === null ? null : Number(provider.visit_fee),
    emergency_service: Boolean(provider.emergency_service),
    price_negotiable: Boolean(provider.price_negotiable),
    languages: provider.languages ? provider.languages.split(',') : [],
    skills: skills.map(x => x.name),
    hours: normalise(hourRows),
    ...openStatus(hourRows),
    jobs_completed: jobs.n,
    avg_rating: Number(provider.avg_rating),
    categories: categories.map(c => ({ ...c, is_primary: Boolean(c.is_primary) })),
    service_areas: areas.map(a => a.city),
    listings: listings.map(l => ({ ...l, price_min: Number(l.price_min), price_max: Number(l.price_max) })),
    portfolio: photos.map(p => ({ image_id: p.image_id, caption: p.caption, photo_type: p.photo_type, url: `/uploads/${p.file_path}` })),
    reviews
  };
}

module.exports = { search, getPublicProvider, SORTS };
