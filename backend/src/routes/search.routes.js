// backend/src/routes/search.routes.js
// Public: /api/search and /api/providers/:id (no login needed)

const express = require('express');
const rules = require('../validators/search.validators');
const validate = require('../middleware/validate');
const c = require('../controllers/search.controller');

const router = express.Router();

router.get('/search',        rules.search, validate, c.search);
router.get('/providers/:id', rules.providerId, validate, c.provider);

module.exports = router;
