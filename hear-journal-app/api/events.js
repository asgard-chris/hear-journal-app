// GET /api/events -> { events, configured, site }
//
// Men's events, read straight from the church's Planning Center / Church Center
// iCal feed. Nothing is stored: the feed is fetched, parsed and cached in memory
// for a few minutes so a busy Sunday doesn't hammer Planning Center.
//
// The feed is already filtered to Event Type = Men on the Planning Center side.
// Which site an event belongs to is read off the front of its title — the church
// names them "BA Brotherhood Breakfast", "RLB Men's Wings and a War Movie".
const { httpError, readToken, handler } = require('./_lib');

const SITE_PREFIX = {
  BA: 'Barrington',
  LZ: 'Lake Zurich',
  RLB: 'Round Lake',
  RL: 'Round Lake',
};

const CACHE_MS = 5 * 60 * 1000;
const WINDOW_DAYS = 400; // how far ahead to look
const GRACE_HOURS = 6;   // keep an event on the list while it is happening
let cache = { at: 0, events: null };

// ---------------------------------------------------------------------------
// iCalendar parsing. Only the parts a church calendar actually uses.
// ---------------------------------------------------------------------------

// Long lines are folded onto continuation lines beginning with a space or tab.
function unfold(text) {
  return String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '');
}

function unescapeText(v) {
  return String(v)
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

// "DTSTART;TZID=America/Chicago:20270207T080000" -> name, params, value
function splitLine(line) {
  const colon = line.indexOf(':');
  if (colon === -1) return null;
  const left = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const parts = left.split(';');
  const params = {};
  parts.slice(1).forEach((p) => {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  });
  return { name: parts[0].toUpperCase(), params, value };
}

const pad = (n) => String(n).padStart(2, '0');

// A UTC stamp rendered as wall-clock time in the church's zone.
function toChicagoParts(ms) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const got = {};
  f.formatToParts(new Date(ms)).forEach((p) => { got[p.type] = p.value; });
  return {
    date: `${got.year}-${got.month}-${got.day}`,
    time: `${got.hour === '24' ? '00' : got.hour}:${got.minute}`,
  };
}

// Returns { date: 'YYYY-MM-DD', time: 'HH:MM'|null, ms } where ms is only used
// for sorting and for deciding what has already happened.
function parseWhen(line) {
  const v = String(line.value || '').trim();
  const allDay = line.params.VALUE === 'DATE' || /^\d{8}$/.test(v);

  if (allDay) {
    const m = v.match(/^(\d{4})(\d{2})(\d{2})/);
    if (!m) return null;
    const date = `${m[1]}-${m[2]}-${m[3]}`;
    return { date, time: null, ms: Date.parse(`${date}T12:00:00Z`) };
  }

  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;

  if (z === 'Z') {
    const ms = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
    const p = toChicagoParts(ms);
    return { date: p.date, time: p.time, ms };
  }

  // A TZID or floating time is already the church's wall clock. Keep it as
  // written so an event never drifts an hour across a daylight-saving change.
  // The ms is approximate on purpose — it is only used for sorting.
  return {
    date: `${y}-${mo}-${d}`,
    time: `${h}:${mi}`,
    ms: Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`),
  };
}

// "BA Brotherhood Breakfast" -> { site: 'Barrington', title: 'Brotherhood Breakfast' }
function readSite(rawTitle) {
  const t = String(rawTitle || '').trim();
  const m = t.match(/^([A-Z]{2,3})\b[\s:·-]*(.*)$/);
  if (m && SITE_PREFIX[m[1]] && m[2].trim()) {
    return { site: SITE_PREFIX[m[1]], title: m[2].trim() };
  }
  // No prefix we know: show it to everyone rather than hiding it.
  return { site: '', title: t };
}

function parseIcs(text) {
  const lines = unfold(text).split('\n');
  const out = [];
  let cur = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') {
      if (cur && cur.start && cur.summary) out.push(cur);
      cur = null;
      continue;
    }
    if (!cur) continue;
    const p = splitLine(line);
    if (!p) continue;
    if (p.name === 'SUMMARY') cur.summary = unescapeText(p.value);
    else if (p.name === 'LOCATION') cur.location = unescapeText(p.value);
    else if (p.name === 'DESCRIPTION') cur.description = unescapeText(p.value);
    else if (p.name === 'UID') cur.uid = p.value.trim();
    else if (p.name === 'URL') cur.url = unescapeText(p.value);
    else if (p.name === 'DTSTART') cur.start = parseWhen(p);
    else if (p.name === 'DTEND') cur.end = parseWhen(p);
    else if (p.name === 'STATUS') cur.status = p.value.trim().toUpperCase();
  }
  return out;
}

// Only a plain https link from the feed, and never anything clever.
function cleanLink(raw) {
  const v = String(raw || '').trim();
  if (!v) return '';
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:') return '';
    return u.toString().slice(0, 500);
  } catch (err) {
    return '';
  }
}

function toEvent(e) {
  const { site, title } = readSite(e.summary);
  const url = cleanLink(e.url);
  return {
    id: e.uid || `${e.start.date}-${e.summary}`,
    title,
    site,
    rawTitle: e.summary,
    date: e.start.date,
    time: e.start.time,
    allDay: !e.start.time,
    endTime: e.end && e.end.date === e.start.date ? e.end.time : null,
    location: e.location || '',
    url,
    // Church Center registration pages get a clearer label than a bare link.
    linkLabel: /\/registrations?\//i.test(url) ? 'Register' : 'Details',
    ms: e.start.ms,
  };
}

async function loadFeed(url) {
  if (cache.events && Date.now() - cache.at < CACHE_MS) return cache.events;

  // Some calendar hosts refuse a request with no User-Agent, so send one.
  const res = await fetch(url, {
    headers: {
      Accept: 'text/calendar, text/plain, */*',
      'User-Agent': 'HeritageBrotherhood/1.0 (calendar reader)',
    },
    redirect: 'follow',
  });

  const text = await res.text().catch(() => '');
  if (!res.ok) {
    throw httpError(502, `The church calendar answered ${res.status}. Check the feed link in CALENDAR_ICS_URL.`);
  }
  if (!text.trim()) {
    throw httpError(502, 'The church calendar answered, but sent nothing back. The feed link may have been regenerated in Planning Center.');
  }
  if (!/BEGIN:VCALENDAR/i.test(text)) {
    const kind = (res.headers.get('content-type') || 'unknown type').split(';')[0];
    throw httpError(502, `That link returned ${kind}, not a calendar. It may be the Church Center page rather than the iCal feed.`);
  }

  const events = parseIcs(text).filter((e) => e.status !== 'CANCELLED').map(toEvent);
  cache = { at: Date.now(), events };
  return events;
}

module.exports = handler(async (req) => {
  const { key } = readToken(req);
  if (!key) throw httpError(401, 'Please sign in again.');

  const url = process.env.CALENDAR_ICS_URL || '';
  if (!url) return { configured: false, events: [] };

  let all;
  try {
    all = await loadFeed(url);
  } catch (e) {
    // Configured but unreachable: the screen says so instead of the tile vanishing.
    return { configured: true, events: [], error: e.message || 'Could not read the church calendar.' };
  }
  const now = Date.now();
  const from = now - GRACE_HOURS * 3600 * 1000;
  const until = now + WINDOW_DAYS * 86400 * 1000;

  const events = all
    .filter((e) => e.ms >= from && e.ms <= until)
    .sort((a, b) => a.ms - b.ms)
    .slice(0, 50)
    .map(({ ms, ...rest }) => rest);

  return { configured: true, events };
});

// exported for the tests
module.exports.parseIcs = parseIcs;
module.exports.readSite = readSite;
module.exports.toEvent = toEvent;
module.exports._resetCache = () => { cache = { at: 0, events: null }; };
