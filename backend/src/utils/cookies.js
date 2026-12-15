// backend/src/utils/cookies.js
// Reads the Cookie header ("a=1; b=2") into an object { a: '1', b: '2' }.
// Small enough that we do not need an extra package for it.

function parseCookies(header = '') {
  const cookies = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 1) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
  }
  return cookies;
}

module.exports = { parseCookies };
