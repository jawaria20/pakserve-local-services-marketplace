// backend/src/routes/provider.routes.js
// Every /api/provider/... address: the logged-in provider's OWN
// business. The first line protects all of them.

const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const { loadProvider } = require('../middleware/provider');
const { singleImage } = require('../middleware/upload');
const validate = require('../middleware/validate');
const rules = require('../validators/provider.validators');
const c = require('../controllers/provider.controller');

const router = express.Router();
router.use(requireAuth, requireRole('provider'), loadProvider);

router.get('/profile',             c.getProfile);
router.patch('/profile',           rules.updateProfile, validate, c.updateProfile);
router.post('/profile/resubmit',   c.resubmit);

router.put('/categories',          rules.setCategories, validate, c.setCategories);
router.put('/service-areas',       rules.setServiceAreas, validate, c.setServiceAreas);

router.get('/listings',            c.listListings);
router.post('/listings',           rules.createListing, validate, c.createListing);
router.patch('/listings/:id',      rules.updateListing, validate, c.updateListing);

router.get('/portfolio',           c.listPhotos);
router.post('/portfolio',          singleImage, rules.photoCaption, validate, c.addPhoto);
router.delete('/portfolio/:id',    rules.photoId, validate, c.deletePhoto);

module.exports = router;
