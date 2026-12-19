// backend/src/controllers/search.controller.js

const { matchedData } = require('express-validator');
const searchService = require('../services/search.service');
const categoryService = require('../services/category.service');
const reportService = require('../services/report.service');
const { sendSuccess } = require('../utils/response');

async function search(req, res) {
  // matchedData = the values AFTER validation and conversion ("2" -> 2).
  // In Express 5, req.query is read fresh from the URL every time, so
  // conversions made by the validator are not kept there.
  const { category, city, q, sort, page, limit } = matchedData(req, { locations: ['query'] });
  sendSuccess(res, await searchService.search({
    category: category || null,
    city: city || null,
    q: q || null,
    sort: sort || 'rating',
    page: page || 1,
    limit: limit || 12
  }));
}

async function provider(req, res) {
  sendSuccess(res, await searchService.getPublicProvider(req.params.id));
}

// Ready-made skills per main category: /api/skills or /api/skills?category_id=2
async function skills(req, res) {
  const { category_id } = matchedData(req, { locations: ['query'] });
  sendSuccess(res, await categoryService.listSkills(category_id || null));
}

// "Report this profile" (logged-in users)
async function report(req, res) {
  const result = await reportService.create(req.user, req.params.id, req.body.reason, req.body.details);
  sendSuccess(res, result, 201, 'Thank you. Our team will look into this profile.');
}

module.exports = { search, provider, skills, report };
