// backend/src/controllers/search.controller.js

const { matchedData } = require('express-validator');
const searchService = require('../services/search.service');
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

module.exports = { search, provider };
