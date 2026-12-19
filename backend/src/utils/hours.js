// backend/src/utils/hours.js
// Weekly opening hours -> "Open now", "closes 8 pm", "opens Mon 9 am".
// Always in Pakistan time (Asia/Karachi), whatever time zone the server runs in.
// Days: 1 = Monday ... 7 = Sunday. A day with no row is a day off.

const ZONE = 'Asia/Karachi';
const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SHORT = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

// "09:00:00" or "09:00" -> minutes after midnight
const toMinutes = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
const hhmm = (t) => String(t).slice(0, 5);

// Day (1-7) and minutes after midnight in Pakistan for a given moment
function pakistanNow(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: ZONE, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(now).map(p => [p.type, p.value]));
  return { day: SHORT[parts.weekday], minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

// rows: [{ day_of_week, open_time, close_time }] -> sorted [{ day, open: '09:00', close: '20:00' }]
function normalise(rows) {
  return rows
    .map(r => ({ day: Number(r.day_of_week ?? r.day), open: hhmm(r.open_time ?? r.open), close: hhmm(r.close_time ?? r.close) }))
    .sort((a, b) => a.day - b.day);
}

// { open_now, closes_at, opens_next: { day, day_name, time } }
// With no hours at all, open_now is null (unknown), so the page can say nothing.
function openStatus(rows, now = new Date()) {
  const hours = normalise(rows);
  if (!hours.length) return { open_now: null, closes_at: null, opens_next: null };
  const { day, minutes } = pakistanNow(now);
  const today = hours.find(h => h.day === day);

  if (today && minutes >= toMinutes(today.open) && minutes < toMinutes(today.close)) {
    return { open_now: true, closes_at: today.close, opens_next: null };
  }
  // Closed: find the next opening, later today or on a following day (up to a week ahead)
  for (let i = 0; i <= 7; i++) {
    const d = ((day - 1 + i) % 7) + 1;
    const h = hours.find(x => x.day === d);
    if (!h) continue;
    if (i === 0 && minutes >= toMinutes(h.open)) continue;   // today's opening has passed
    return {
      open_now: false,
      closes_at: null,
      opens_next: { day: d, day_name: i === 0 ? 'today' : i === 1 ? 'tomorrow' : DAY_NAMES[d], time: h.open }
    };
  }
  return { open_now: false, closes_at: null, opens_next: null };
}

module.exports = { openStatus, normalise, pakistanNow, toMinutes, DAY_NAMES, ZONE };
