// frontend/js/api.js
// One helper for every call to the PakServe API.
//   const data = await api('/api/search?city=Multan');
//   await api('/api/auth/login', { method: 'POST', body: { email, password } });
// On an error it throws ApiError with the server's code and message,
// so pages can show a friendly message.

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details || {};
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',          // send the login cookie
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach PakServe. Check your internet connection and try again.');
  }
  let json = null;
  try { json = await res.json(); } catch { /* empty or not JSON */ }
  if (!res.ok || !json || json.success === false) {
    const e = (json && json.error) || {};
    throw new ApiError(res.status, e.code || 'ERROR', e.message || 'Something went wrong. Please try again.', e.details);
  }
  return json.data;
}

// The logged-in user, or null for a guest. Asked once per page.
let mePromise;
export function getMe() {
  if (!mePromise) mePromise = api('/api/auth/session').then(d => d.user).catch(() => null);
  return mePromise;
}
