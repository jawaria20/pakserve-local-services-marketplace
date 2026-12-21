// frontend/js/assistant.js
// The "Not sure which service you need?" box on the home page (Module 16).
// Sends the customer's words to /api/assistant and shows the suggested
// service with a link to matching providers. All answer text is put in
// with textContent (never as HTML).

import { api } from './api.js';
import { icon } from './ui.js';

export function mountAssistant(root) {
  const form = root.querySelector('[data-assist-form]');
  if (!form) return;
  const box = form.message;
  const err = form.querySelector('[data-assist-err]');
  const out = form.querySelector('[data-assist-answer]');
  const go = form.querySelector('[data-assist-go]');
  const label = go.querySelector('span');

  root.querySelectorAll('[data-assist-example]').forEach(b => b.addEventListener('click', () => {
    box.value = b.textContent; box.focus(); form.requestSubmit();
  }));
  box.addEventListener('input', () => { err.textContent = ''; });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const message = box.value.trim();
    if (message.length < 3) { err.textContent = 'Tell us a little more about the job'; box.focus(); return; }
    go.disabled = true; label.textContent = 'Thinking…';
    try {
      const d = await api('/api/assistant', { method: 'POST', body: { message } });
      out.hidden = false;
      out.replaceChildren();
      if (!d.found) {
        const p = document.createElement('p');
        p.textContent = d.message;
        const a = document.createElement('a');
        a.className = 'btn btn-outline btn-sm'; a.href = '/services'; a.textContent = 'Browse all services';
        out.append(p, a);
        return;
      }
      const head = document.createElement('p');
      head.className = 'assist-pick';
      head.innerHTML = icon('check-circle');
      const b = document.createElement('b');
      b.textContent = d.subcategory ? `${d.subcategory.name}` : d.category.name;
      const small = document.createElement('small');
      small.textContent = `${d.subcategory ? `${d.category.name} · ` : ''}${d.city ? d.city : 'any city'}`;
      head.append(b, small);
      out.append(head);
      if (d.tip) {
        const tip = document.createElement('p');
        tip.className = 'assist-tip';
        tip.textContent = `Tip: ${d.tip}`;
        out.append(tip);
      }
      const a = document.createElement('a');
      a.className = 'btn btn-primary'; a.href = d.search_url;
      a.textContent = d.city ? `See approved providers in ${d.city}` : 'See approved providers';
      out.append(a);
    } catch (er) {
      err.textContent = er.status === 429 ? 'You asked many questions. Please wait a little and try again.' : er.message;
    } finally {
      go.disabled = false; label.textContent = 'Find the right service';
    }
  });
}
