// frontend/js/layout.js
// Draws the SAME header and footer on every page, from one place.
// A page only needs:  <div id="site-header"></div> ... <div id="site-footer"></div>
// and:  <script type="module" src="/js/<page>.js"></script>  (which imports this file)

import { api, getMe } from './api.js';
import { esc, icon, initials, toast } from './ui.js';

const NAV = [
  { href: '/search.html', label: 'Find services', icon: 'search' },
  { href: '/#how-it-works', label: 'How it works', icon: 'info' },
  { href: '/register.html?role=provider', label: 'Become a provider', icon: 'briefcase' }
];

const ROLE_LABEL = { consumer: 'Customer', provider: 'Service provider', admin: 'Administrator' };

function isCurrent(href) {
  const page = location.pathname === '/' ? '/index.html' : location.pathname;
  return href.split('?')[0].split('#')[0] === page;
}

function headerHTML() {
  const links = NAV.map(n => `
    <a href="${n.href}" class="nav-link"${isCurrent(n.href) ? ' aria-current="page"' : ''}>${icon(n.icon)}<span>${n.label}</span></a>`).join('');
  return `
  <a class="skip-link" href="#main">Skip to main content</a>
  <header class="site-header" data-header>
    <div class="container header-inner">
      <a class="brand" href="/" aria-label="PakServe home">
        <img class="brand-logo brand-logo-light" src="/assets/img/brand/logo-full.svg" alt="PakServe" width="158" height="46">
        <img class="brand-logo brand-logo-dark" src="/assets/img/brand/logo-full-dark.svg" alt="" width="158" height="46">
      </a>
      <nav class="main-nav" aria-label="Main">${links}</nav>
      <div class="header-actions" data-actions>
        <span class="skeleton header-skeleton" aria-hidden="true"></span>
      </div>
      <button class="btn btn-ghost btn-icon menu-toggle" type="button" aria-expanded="false" aria-controls="mobile-menu" aria-label="Open menu" data-menu-toggle>
        ${icon('menu')}
      </button>
    </div>
    <div class="mobile-menu" id="mobile-menu" hidden data-mobile-menu>
      <nav class="container mobile-nav" aria-label="Mobile">${links}</nav>
      <div class="container mobile-actions" data-mobile-actions></div>
    </div>
  </header>`;
}

function guestActions() {
  return `
    <a class="btn btn-ghost" href="/login.html">${icon('login')}<span>Log in</span></a>
    <a class="btn btn-gold" href="/register.html">Sign up</a>`;
}

function userActions(me) {
  const first = esc(String(me.full_name).replace(/\(.*?\)/g, '').trim().split(' ')[0]);
  return `
    <div class="dropdown" data-dropdown>
      <button class="btn btn-ghost btn-icon bell" type="button" aria-haspopup="true" aria-expanded="false" aria-label="Notifications" data-bell>
        ${icon('bell')}<span class="bell-count" hidden data-bell-count></span>
      </button>
      <div class="dropdown-panel notif-panel" hidden data-notif-panel>
        <div class="notif-head"><strong>Notifications</strong><button class="btn btn-ghost btn-sm" type="button" data-read-all>Mark all read</button></div>
        <div class="notif-list" data-notif-list><div class="notif-empty"><span class="spinner"></span></div></div>
      </div>
    </div>
    <div class="dropdown" data-dropdown>
      <button class="user-button" type="button" aria-haspopup="true" aria-expanded="false" data-user-button>
        <span class="avatar avatar-sm">${esc(initials(me.full_name))}</span>
        <span class="user-name hide-mobile">${first}</span>${icon('chevron-down', 'icon-sm hide-mobile')}
      </button>
      <div class="dropdown-panel user-panel" hidden>
        <div class="user-panel-head">
          <strong>${esc(me.full_name)}</strong>
          <span class="badge badge-gold">${ROLE_LABEL[me.role] || me.role}</span>
        </div>
        <a class="menu-item" href="/dashboard.html">${icon('dashboard')}<span>My dashboard</span></a>
        <a class="menu-item" href="/account.html">${icon('user')}<span>My account</span></a>
        <button class="menu-item" type="button" data-logout>${icon('logout')}<span>Log out</span></button>
      </div>
    </div>`;
}

function mobileActions(me) {
  return me
    ? `<a class="btn btn-outline btn-block" href="/dashboard.html">${icon('dashboard')}My dashboard</a>
       <a class="btn btn-ghost btn-block" href="/account.html">${icon('user')}My account</a>
       <button class="btn btn-ghost btn-block" type="button" data-logout>${icon('logout')}Log out</button>`
    : `<a class="btn btn-outline btn-block" href="/login.html">${icon('login')}Log in</a>
       <a class="btn btn-gold btn-block" href="/register.html">Sign up free</a>`;
}

function footerHTML() {
  const services = ['Electrician', 'Plumber', 'AC Installation', 'Home Tutor', 'Home Deep Cleaning', 'Laptop & PC Repair'];
  const cities = ['Bahawalpur', 'Multan', 'Lahore', 'Karachi', 'Islamabad', 'Faisalabad'];
  return `
  <footer class="site-footer">
    <div class="container footer-grid">
      <div class="footer-brand">
        <a class="brand brand-light" href="/" aria-label="PakServe home">
          <img class="brand-logo-footer" src="/assets/img/brand/logo-full-dark.svg" alt="PakServe" width="200" height="58">
        </a>
        <p>Trusted local services, one search away. Find approved electricians, plumbers, tutors and more across Pakistan.</p>
        <p class="urdu footer-urdu" lang="ur">بھروسے مند مقامی خدمات، بس ایک تلاش کی دوری پر</p>
        <p class="footer-note">${icon('wallet', 'icon-sm')} You pay after the job is done: online or in cash.</p>
      </div>
      <div>
        <h4>Popular services</h4>
        <ul>${services.map(s => `<li><a href="/search.html?q=${encodeURIComponent(s)}">${esc(s)}</a></li>`).join('')}</ul>
      </div>
      <div>
        <h4>Cities</h4>
        <ul>${cities.map(c => `<li><a href="/search.html?city=${encodeURIComponent(c)}">${icon('map-pin', 'icon-sm')}${c}</a></li>`).join('')}</ul>
      </div>
      <div>
        <h4>PakServe</h4>
        <ul>
          <li><a href="/services">All services</a></li>
          <li><a href="/about.html">About PakServe</a></li>
          <li><a href="/#how-it-works">How it works</a></li>
          <li><a href="/register.html?role=provider">Become a provider</a></li>
          <li><a href="/contact.html">${icon('mail', 'icon-sm')}Contact us</a></li>
        </ul>
      </div>
    </div>
    <div class="footer-bottom">
      <div class="container flex between flex-wrap">
        <span>© ${new Date().getFullYear()} PakServe. All rights reserved. · <a href="/privacy.html">Privacy</a> · <a href="/terms.html">Terms</a></span>
        <span class="muted-light">Every provider is reviewed by our team before appearing in search.</span>
      </div>
    </div>
  </footer>`;
}

// --- behaviour ----------------------------------------------------------
function closeAll(except) {
  document.querySelectorAll('[data-dropdown]').forEach(d => {
    if (d === except) return;
    d.querySelector('.dropdown-panel').hidden = true;
    d.querySelector('[aria-expanded]').setAttribute('aria-expanded', 'false');
  });
}

async function loadNotifications(root) {
  const list = root.querySelector('[data-notif-list]');
  const count = root.querySelector('[data-bell-count]');
  try {
    const data = await api('/api/notifications?limit=6');
    count.hidden = data.unread_count === 0;
    count.textContent = data.unread_count > 9 ? '9+' : String(data.unread_count);
    list.innerHTML = data.results.length
      ? data.results.map(n => `
          <div class="notif-item${n.is_read ? '' : ' unread'}">
            <span class="notif-dot" aria-hidden="true"></span>
            <div><p>${esc(n.message)}</p><time>${esc(new Date(n.created_at.replace(' ', 'T')).toLocaleString('en-PK', { dateStyle: 'medium', timeStyle: 'short' }))}</time></div>
          </div>`).join('')
      : `<div class="notif-empty">${icon('bell')}<p>No notifications yet.</p></div>`;
  } catch {
    list.innerHTML = '<div class="notif-empty"><p>Could not load notifications.</p></div>';
  }
}

function wire(root, me) {
  const header = root.querySelector('[data-header]');
  const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 8);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  // Mobile menu
  const toggle = root.querySelector('[data-menu-toggle]');
  const menu = root.querySelector('[data-mobile-menu]');
  toggle.addEventListener('click', () => {
    const open = menu.hidden;
    menu.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    toggle.innerHTML = icon(open ? 'close' : 'menu');
  });

  // Dropdowns (bell and user menu)
  root.querySelectorAll('[data-dropdown]').forEach(d => {
    const button = d.querySelector('[aria-expanded]');
    const panel = d.querySelector('.dropdown-panel');
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = panel.hidden;
      closeAll(d);
      panel.hidden = !open;
      button.setAttribute('aria-expanded', String(open));
    });
    panel.addEventListener('click', (e) => e.stopPropagation());
  });
  document.addEventListener('click', () => closeAll());
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(); });

  // Log out (desktop and mobile buttons)
  root.querySelectorAll('[data-logout]').forEach(b => b.addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    location.href = '/';
  }));

  if (me) {
    loadNotifications(root);
    root.querySelector('[data-read-all]').addEventListener('click', async () => {
      try {
        await api('/api/notifications/read-all', { method: 'POST' });
        await loadNotifications(root);
        toast('All notifications marked as read.');
      } catch (err) { toast(err.message, 'danger'); }
    });
  }
}

export async function renderLayout() {
  const headerSlot = document.getElementById('site-header');
  const footerSlot = document.getElementById('site-footer');
  if (headerSlot) headerSlot.outerHTML = headerHTML();
  if (footerSlot) footerSlot.outerHTML = footerHTML();

  const me = await getMe();
  document.querySelector('[data-actions]').innerHTML = me ? userActions(me) : guestActions();
  document.querySelector('[data-mobile-actions]').innerHTML = mobileActions(me);
  wire(document, me);
  return me;
}
