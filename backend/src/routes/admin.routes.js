// backend/src/routes/admin.routes.js
// Every /api/admin/... address. The two lines below protect ALL of
// them: you must be logged in AND be an admin.

const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const validate = require('../middleware/validate');
const categoryRules = require('../validators/category.validators');
const categories = require('../controllers/category.controller');

const router = express.Router();
router.use(requireAuth, requireRole('admin'));

// Categories (Module 4)
router.get('/categories',       categories.adminList);
router.post('/categories',      categoryRules.create, validate, categories.create);
router.patch('/categories/:id', categoryRules.update, validate, categories.update);

// Coming later: providers (approve/reject/suspend), reviews, audit log

module.exports = router;
