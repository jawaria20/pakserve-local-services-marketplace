// backend/src/controllers/provider.controller.js
// req.provider (set by loadProvider) is always the logged-in provider.

const provider = require('../services/provider.service');
const { sendSuccess } = require('../utils/response');

const id = (req) => req.provider.provider_id;

async function getProfile(req, res) { sendSuccess(res, await provider.getProfile(id(req))); }

async function updateProfile(req, res) {
  sendSuccess(res, await provider.updateProfile(id(req), req.body), 200, 'Profile saved.');
}

async function resubmit(req, res) {
  await provider.resubmit(id(req));
  sendSuccess(res, { status: 'pending' }, 200, 'Sent for review. An admin will check your profile again.');
}

async function setCategories(req, res) {
  await provider.setCategories(id(req), req.body.category_ids, req.body.primary_id);
  sendSuccess(res, (await provider.getProfile(id(req))).categories, 200, 'Services saved.');
}

async function setServiceAreas(req, res) {
  await provider.setServiceAreas(id(req), req.body.cities);
  sendSuccess(res, (await provider.getProfile(id(req))).service_areas, 200, 'Service areas saved.');
}

async function listListings(req, res) { sendSuccess(res, await provider.listListings(id(req))); }

async function createListing(req, res) {
  const listingId = await provider.createListing(id(req), req.body);
  const listing = (await provider.listListings(id(req))).find(l => l.listing_id === listingId);
  sendSuccess(res, listing, 201, 'Listing created.');
}

async function updateListing(req, res) {
  await provider.updateListing(id(req), req.params.id, req.body);
  const listing = (await provider.listListings(id(req))).find(l => l.listing_id === req.params.id);
  sendSuccess(res, listing, 200, 'Listing saved.');
}

async function listPhotos(req, res) { sendSuccess(res, await provider.listPhotos(id(req))); }

async function addPhoto(req, res) {
  sendSuccess(res, await provider.addPhoto(id(req), req.file, req.body.caption), 201, 'Photo added.');
}

async function deletePhoto(req, res) {
  await provider.deletePhoto(id(req), req.params.id);
  sendSuccess(res, null, 200, 'Photo deleted.');
}

module.exports = {
  getProfile, updateProfile, resubmit, setCategories, setServiceAreas,
  listListings, createListing, updateListing, listPhotos, addPhoto, deletePhoto
};
