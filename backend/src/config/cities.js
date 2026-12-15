// backend/src/config/cities.js
// The cities PakServe serves (decision D4: a config list, not a table).
// Used to validate registration, service areas and search.
// To add a city, add it here and restart the server.

const CITIES = Object.freeze([
  'Bahawalpur',
  'Multan',
  'Lahore',
  'Karachi',
  'Islamabad',
  'Rawalpindi',
  'Faisalabad',
  'Rahim Yar Khan',
  'Bahawalnagar',
  'Lodhran'
]);

function isValidCity(city) {
  return CITIES.includes(city);
}

module.exports = { CITIES, isValidCity };
