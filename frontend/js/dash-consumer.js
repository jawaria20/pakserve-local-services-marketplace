// frontend/js/dash-consumer.js
// Placeholder until the consumer dashboard is built (next step).
import { esc, icon } from './ui.js';

export async function render(root, me) {
  root.innerHTML = `<section class="db-soon"><div class="container">${icon('dashboard')}
    <h1>Welcome, ${esc(String(me.full_name).split(/\s+/)[0])}</h1>
    <p>Your customer dashboard is coming in the next update.</p>
    <a class="btn btn-primary" href="/search.html">${icon('search')}Find services</a></div></section>`;
}
