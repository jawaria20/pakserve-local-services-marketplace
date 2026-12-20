// frontend/js/dashboard.js
// One dashboard address for everyone. It checks who is logged in and
// loads the right part: customer, provider or admin.

import { renderLayout } from './layout.js';
import { esc, icon } from './ui.js';

const PARTS = {
  provider: () => import('./dash-provider.js'),
  consumer: () => import('./dash-consumer.js'),
  admin: () => import('./dash-admin.js')
};

async function start() {
  const me = await renderLayout();
  if (!me) {
    location.replace(`/login.html?next=${encodeURIComponent('/dashboard.html' + location.hash)}`);
    return;
  }
  const gate = document.querySelector('[data-gate]');
  const root = document.querySelector('[data-dash]');
  try {
    const part = await PARTS[me.role]();
    await part.render(root, me);
    gate.hidden = true;
    root.hidden = false;
  } catch (err) {
    console.error(err);
    gate.innerHTML = `<div class="db-gate-box">${icon('alert')}<h1>Could not open your dashboard</h1>
      <p>${esc(err.message || 'Please try again.')}</p><button type="button" class="btn btn-primary" data-reload>Try again</button></div>`;
    gate.querySelector('[data-reload]').addEventListener('click', () => location.reload());
  }
}

start();
