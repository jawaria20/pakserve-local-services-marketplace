// backend/src/controllers/category.controller.js

const categories = require('../services/category.service');
const { sendSuccess } = require('../utils/response');

// Public
async function list(req, res) { sendSuccess(res, await categories.listPublic()); }
async function getOne(req, res) { sendSuccess(res, await categories.getPublic(req.params.id)); }

// Admin
async function adminList(req, res) { sendSuccess(res, await categories.listAll()); }

async function create(req, res) {
  const created = await categories.create(req.user.user_id, req.body);
  sendSuccess(res, created, 201, 'Category created.');
}

async function update(req, res) {
  const updated = await categories.update(req.user.user_id, req.params.id, req.body);
  sendSuccess(res, updated, 200, 'Category updated.');
}

module.exports = { list, getOne, adminList, create, update };
