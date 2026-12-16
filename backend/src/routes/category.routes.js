// backend/src/routes/category.routes.js
// Public category addresses: /api/categories

const express = require('express');
const rules = require('../validators/category.validators');
const validate = require('../middleware/validate');
const c = require('../controllers/category.controller');

const router = express.Router();

router.get('/', c.list);
router.get('/:id', rules.idParam, validate, c.getOne);

module.exports = router;
