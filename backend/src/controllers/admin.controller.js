// backend/src/controllers/admin.controller.js

const { matchedData } = require('express-validator');
const admin = require('../services/admin.service');
const { sendSuccess } = require('../utils/response');

async function listProviders(req, res) {
  const { status, q, page, limit } = matchedData(req, { locations: ['query'] }); // converted values
  sendSuccess(res, await admin.listProviders({ status: status || null, q: q || null, page: page || 1, limit: limit || 20 }));
}

async function getProvider(req, res) { sendSuccess(res, await admin.getProvider(req.params.id)); }

async function approve(req, res) {
  await admin.decideProvider(req.user.user_id, req.params.id, 'approve');
  sendSuccess(res, await admin.getProvider(req.params.id), 200, 'Provider approved.');
}

async function reject(req, res) {
  await admin.decideProvider(req.user.user_id, req.params.id, 'reject', req.body.reason);
  sendSuccess(res, await admin.getProvider(req.params.id), 200, 'Provider rejected.');
}

async function listUsers(req, res) {
  const { role, active, q, page, limit } = matchedData(req, { locations: ['query'] });
  sendSuccess(res, await admin.listUsers({
    role: role || null, active: active ? active === 'true' : undefined, q: q || null, page: page || 1, limit: limit || 20 }));
}

async function suspend(req, res) {
  await admin.setUserActive(req.user.user_id, req.params.id, false, req.body.reason);
  sendSuccess(res, null, 200, 'Account suspended.');
}

async function reactivate(req, res) {
  await admin.setUserActive(req.user.user_id, req.params.id, true, req.body && req.body.reason);
  sendSuccess(res, null, 200, 'Account reactivated.');
}

module.exports = { listProviders, getProvider, approve, reject, listUsers, suspend, reactivate };
