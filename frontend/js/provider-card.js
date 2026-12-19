// frontend/js/provider-card.js
// One provider in a list (home page "Top providers" and the search results).
// serviceParent: service name -> main category name, so the right category icon is shown.

import { esc, icon, initials, rupees, categoryIcon } from './ui.js';

export const AVATAR_COLOURS = ['#0B5D3B', '#B45309', '#2563EB', '#7C3AED', '#DB2777', '#0891B2', '#DC2626', '#4F46E5'];

export function stars(avg) {
  const full = Math.round(avg);
  return Array.from({ length: 5 }, (_, i) => icon(i < full ? 'star-solid' : 'star', i < full ? 'on' : 'off')).join('');
}

export function providerCard(p, serviceParent = new Map()) {
  const demo = /\(demo\)/i.test(p.full_name);
  const name = p.full_name.replace(/\s*\(demo\)\s*/i, '').trim();
  const colour = AVATAR_COLOURS[p.provider_id % AVATAR_COLOURS.length];
  const avatar = p.photo_url
    ? `<img class="pro-avatar" src="${esc(p.photo_url)}" alt="" width="64" height="64" loading="lazy">`
    : `<span class="pro-avatar" style="--av:${colour}" aria-hidden="true">${esc(initials(name))}</span>`;
  const others = (p.service_areas || []).filter(c => c !== p.city);
  const rating = p.review_count > 0
    ? `<span class="pro-stars" aria-label="Rated ${p.avg_rating} out of 5">${stars(p.avg_rating)}</span><b>${Number(p.avg_rating).toFixed(1)}</b><span class="muted">(${p.review_count})</span>`
    : `<span class="pro-new">${icon('sparkles')}New</span><span class="muted">No reviews yet</span>`;
  return `
    <li>
      <article class="pro-card">
        <div class="pro-top">
          ${avatar}
          <span class="pro-approved">${icon('badge-check')}Approved</span>
        </div>
        <h3 class="pro-name">${esc(name)}${demo ? ' <span class="pro-demo" title="Sample data for the demo">Demo</span>' : ''}</h3>
        <p class="pro-service" data-service="${esc(p.primary_service || '')}"><span class="pro-service-icon">${icon(categoryIcon(serviceParent.get(p.primary_service)))}</span>${esc(p.primary_service || 'Service provider')}</p>
        <ul class="pro-facts">
          <li>${icon('map-pin')}${esc(p.city)}${others.length ? `<span class="muted"> · also ${esc(others.join(', '))}</span>` : ''}</li>
          <li>${icon('briefcase')}${p.experience_years} ${p.experience_years === 1 ? 'year' : 'years'} experience</li>
          <li class="pro-rating">${rating}</li>
        </ul>
        <div class="pro-foot">
          <span class="pro-price">${p.price_from != null ? `From <b>${esc(rupees(p.price_from))}</b>` : 'Price on request'}</span>
          <a class="btn btn-primary btn-sm" href="/provider.html?id=${p.provider_id}" aria-label="View profile of ${esc(name)}">View profile</a>
        </div>
      </article>
    </li>`;
}

export const joinCard = `
  <li>
    <a class="pro-card pro-join" href="/register.html?role=provider">
      <span class="pro-join-icon">${icon('heart-handshake')}</span>
      <h3>Your name here?</h3>
      <p>Electrician, tutor, beautician or any skilled worker? Join PakServe and get bookings in your city.</p>
      <p class="urdu" lang="ur">اپنے ہنر سے کمائیں</p>
      <span class="pro-join-go">Join as a provider ${icon('arrow-right')}</span>
    </a>
  </li>`;
