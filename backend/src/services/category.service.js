// backend/src/services/category.service.js
// Categories have two levels: parents (parent_id NULL) and their
// subcategories. The public sees only active ones. Admins can add,
// rename, and switch categories on or off. Categories are never
// deleted, because providers and listings may point to them (D1).

const pool = require('../config/db');
const AppError = require('../utils/AppError');
const { logAdminAction } = require('../utils/audit');

// Groups flat rows into parents with a "subcategories" list
function nest(rows) {
  const parents = rows.filter(r => r.parent_id === null).map(p => ({ ...p, subcategories: [] }));
  const byId = new Map(parents.map(p => [p.category_id, p]));
  for (const row of rows) {
    if (row.parent_id !== null && byId.has(row.parent_id)) byId.get(row.parent_id).subcategories.push(row);
  }
  for (const p of parents) {
    delete p.parent_id;
    for (const s of p.subcategories) delete s.parent_id;
  }
  return parents;
}

// --- Public -------------------------------------------------------------

// Active parents with their active subcategories, A to Z
async function listPublic() {
  const [rows] = await pool.query(
    `SELECT c.category_id, c.parent_id, c.name, c.icon
     FROM categories c
     LEFT JOIN categories p ON p.category_id = c.parent_id
     WHERE c.is_active = TRUE AND (c.parent_id IS NULL OR p.is_active = TRUE)
     ORDER BY c.name`
  );
  return nest(rows);
}

// One active category. A parent comes with its subcategories;
// a subcategory comes with its parent's id and name.
async function getPublic(id) {
  const [rows] = await pool.query(
    `SELECT c.category_id, c.parent_id, c.name, c.icon, p.name AS parent_name
     FROM categories c
     LEFT JOIN categories p ON p.category_id = c.parent_id
     WHERE c.category_id = ? AND c.is_active = TRUE AND (c.parent_id IS NULL OR p.is_active = TRUE)`,
    [id]
  );
  const category = rows[0];
  if (!category) throw new AppError(404, 'NOT_FOUND', 'Category not found.');

  if (category.parent_id === null) {
    const [subs] = await pool.query(
      'SELECT category_id, name, icon FROM categories WHERE parent_id = ? AND is_active = TRUE ORDER BY name', [id]);
    delete category.parent_id; delete category.parent_name;
    category.subcategories = subs;
  }
  return category;
}

// --- Admin --------------------------------------------------------------

// Every category, active or not, with how many providers and listings use it
async function listAll() {
  const [rows] = await pool.query(
    `SELECT c.category_id, c.parent_id, c.name, c.icon, c.is_active,
            (SELECT COUNT(*) FROM provider_categories pc WHERE pc.category_id = c.category_id) AS providers,
            (SELECT COUNT(*) FROM service_listings sl WHERE sl.category_id = c.category_id) AS listings
     FROM categories c
     ORDER BY c.name`
  );
  return nest(rows);
}

async function findById(conn, id) {
  const [rows] = await conn.query('SELECT category_id, parent_id, name, icon, is_active FROM categories WHERE category_id = ?', [id]);
  return rows[0] || null;
}

// The database stops duplicate subcategory names under one parent, but
// NULL parents are never "equal" in a UNIQUE index, so two parents with
// the same name must be checked here.
async function assertNameFree(conn, name, parentId, exceptId = 0) {
  const [rows] = await conn.query(
    `SELECT category_id FROM categories
     WHERE name = ? AND parent_id <=> ? AND category_id <> ?`,
    [name, parentId, exceptId]
  );
  if (rows.length) {
    throw new AppError(409, 'CATEGORY_EXISTS', 'A category with this name already exists here.', { name: 'Name already used' });
  }
}

async function create(adminId, { name, parent_id = null, icon = null }) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    if (parent_id !== null) {
      const parent = await findById(conn, parent_id);
      if (!parent) throw new AppError(400, 'VALIDATION_ERROR', 'Some fields need attention.', { parent_id: 'Parent category not found' });
      if (parent.parent_id !== null) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Some fields need attention.', { parent_id: 'Only two levels are allowed: choose a main category as the parent' });
      }
    }
    await assertNameFree(conn, name, parent_id);
    const [result] = await conn.query('INSERT INTO categories (parent_id, name, icon) VALUES (?, ?, ?)', [parent_id, name, icon]);
    await logAdminAction(conn, { adminId, action: 'create_category', targetType: 'category', targetId: result.insertId });
    await conn.commit();
    return { category_id: result.insertId, parent_id, name, icon, is_active: 1 };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// Rename, change the icon, or switch on/off (any of these)
async function update(adminId, id, changes) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const current = await findById(conn, id);
    if (!current) throw new AppError(404, 'NOT_FOUND', 'Category not found.');

    const next = {
      name: changes.name ?? current.name,
      icon: changes.icon !== undefined ? changes.icon : current.icon,
      is_active: changes.is_active !== undefined ? changes.is_active : Boolean(current.is_active)
    };
    if (next.name !== current.name) await assertNameFree(conn, next.name, current.parent_id, id);

    await conn.query('UPDATE categories SET name = ?, icon = ?, is_active = ? WHERE category_id = ?',
      [next.name, next.icon, next.is_active, id]);

    // One audit line per kind of change
    if (next.name !== current.name || next.icon !== current.icon) {
      await logAdminAction(conn, { adminId, action: 'update_category', targetType: 'category', targetId: id,
        reason: next.name !== current.name ? `Renamed from "${current.name}"` : null });
    }
    if (next.is_active !== Boolean(current.is_active)) {
      await logAdminAction(conn, { adminId, action: next.is_active ? 'activate_category' : 'deactivate_category',
        targetType: 'category', targetId: id, reason: changes.reason || null });
    }
    await conn.commit();
    return { category_id: Number(id), parent_id: current.parent_id, ...next, is_active: next.is_active ? 1 : 0 };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// Ready-made skills, grouped by main category (for the provider's tick-boxes)
async function listSkills(categoryId) {
  const [rows] = await pool.query(
    `SELECT cs.skill_id, cs.name, c.category_id, c.name AS category_name
     FROM category_skills cs JOIN categories c ON c.category_id = cs.category_id
     WHERE c.is_active = TRUE ${categoryId ? 'AND c.category_id = ?' : ''}
     ORDER BY c.name, cs.sort_order`, categoryId ? [categoryId] : []);
  const groups = new Map();
  for (const r of rows) {
    if (!groups.has(r.category_id)) groups.set(r.category_id, { category_id: r.category_id, name: r.category_name, skills: [] });
    groups.get(r.category_id).skills.push({ skill_id: r.skill_id, name: r.name });
  }
  return [...groups.values()];
}

module.exports = { listPublic, getPublic, listAll, create, update, listSkills };
