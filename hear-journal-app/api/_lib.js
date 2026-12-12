// Shared helpers for the H.E.A.R. Journal API (files starting with _ are not routes on Vercel)
const crypto = require('crypto');

const NOTION_VERSION = '2022-06-28';

// The rooms. OPEN_GROUP is where every man starts and nobody is ever removed from.
const OPEN_GROUP = 'Open Discussion';
// A small group IS a facilitator. Give a man the Facilitator role and he has a group;
// take it away and the group goes with it. So a group's id is the facilitator's member
// key, which is stable even if he changes his display name or his group's label.
const GROUPS = [OPEN_GROUP]; // kept for the open room; real groups are read from the Users table
const ALL_GROUPS = 'ALL'; // church-wide announcements from a pastor or admin
const FACILITATOR_ROLES = ['facilitator']; // roles that own a group of their own
const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const SESSION_DAYS = 180;

function env(name) {
  const v = process.env[name];
  if (!v) throw httpError(500, `Server setup incomplete: missing ${name} in Vercel environment variables.`);
  return v;
}

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

async function notion(path, method = 'GET', body) {
  const res = await fetch(`https://api.notion.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env('NOTION_TOKEN')}`,
      'Notion-Version': NOTION_VERSION,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data && data.message ? data.message : `Notion error ${res.status}`;
    const e = httpError(res.status === 404 ? 502 : 502, `Notion: ${msg}`);
    e.notionStatus = res.status;
    throw e;
  }
  return data;
}

async function queryAll(dbId, filter) {
  const out = [];
  let cursor;
  do {
    const body = { page_size: 100 };
    if (filter) body.filter = filter;
    if (cursor) body.start_cursor = cursor;
    // eslint-disable-next-line no-await-in-loop
    const data = await notion(`/databases/${dbId}/query`, 'POST', body);
    out.push(...data.results);
    cursor = data.has_more ? data.next_cursor : null;
  } while (cursor);
  return out;
}

// ---------- rich text in/out (Notion caps each text chunk at 2000 chars)
function toRich(text) {
  const s = String(text || '');
  if (!s) return [];
  const chunks = [];
  for (let i = 0; i < s.length && chunks.length < 100; i += 1900) {
    chunks.push({ type: 'text', text: { content: s.slice(i, i + 1900) } });
  }
  return chunks;
}
const fromRich = (arr) => (arr || []).map((t) => t.plain_text || (t.text && t.text.content) || '').join('');

function readProp(page, name) {
  const p = page.properties[name];
  if (!p) return undefined;
  switch (p.type) {
    case 'title': return fromRich(p.title);
    case 'rich_text': return fromRich(p.rich_text);
    case 'number': return p.number;
    case 'checkbox': return p.checkbox;
    case 'url': return p.url;
    case 'email': return p.email;
    case 'date': return p.date ? p.date.start : null;
    case 'relation': return (p.relation || []).map((r) => r.id);
    // Notion's three "pick from a list" types. Without these a Role select read
    // back as undefined, and a man with a role got none — silently, with no error.
    case 'select': return p.select ? p.select.name : '';
    case 'status': return p.status ? p.status.name : '';
    case 'multi_select': return (p.multi_select || []).map((o) => o.name).join(', ');
    default: return undefined;
  }
}

// ---------- schema discovery + self-setup
let schemaCache = null;

function findProp(props, test) {
  return Object.keys(props).find((k) => test(k, props[k]));
}

async function schema() {
  if (schemaCache) return schemaCache;
  const usersId = env('NOTION_USERS_DB');
  const entriesId = env('NOTION_ENTRIES_DB');

  let users = await notion(`/databases/${usersId}`);
  let entries = await notion(`/databases/${entriesId}`);

  // Add the fields the app needs if they aren't there yet. Never changes existing fields.
  const addUsers = {};
  if (!users.properties['PIN Hash']) addUsers['PIN Hash'] = { rich_text: {} };
  if (!users.properties['Failed PIN Attempts']) addUsers['Failed PIN Attempts'] = { number: {} };
  if (!users.properties['PIN Locked Until']) addUsers['PIN Locked Until'] = { date: {} };
  if (!findProp(users.properties, (k, p) => p.type === 'email')) addUsers.Email = { email: {} };
  if (!users.properties['Member Key']) addUsers['Member Key'] = { rich_text: {} };
  if (Object.keys(addUsers).length) users = await notion(`/databases/${usersId}`, 'PATCH', { properties: addUsers });

  const addEntries = {};
  if (!entries.properties['Member Key']) addEntries['Member Key'] = { rich_text: {} };
  if (!entries.properties.Week) addEntries.Week = { number: {} };
  if (!entries.properties.Passage) addEntries.Passage = { rich_text: {} };
  // Which challenge a row belongs to. Rows written before challenges existed
  // have no value and are read as James — see LEGACY_CHALLENGE in entries.js.
  if (!entries.properties.Challenge) addEntries.Challenge = { rich_text: {} };
  // 'entry' (a H.E.A.R. entry) or 'step' (a take-one-step checkmark and note).
  // Blank means 'entry', so nothing already in the table has to be touched.
  if (!entries.properties.Kind) addEntries.Kind = { rich_text: {} };
  if (!entries.properties['Step Done']) addEntries['Step Done'] = { checkbox: {} };
  if (!entries.properties['Step Note']) addEntries['Step Note'] = { rich_text: {} };
  if (!findProp(entries.properties, (k, p) => p.type === 'date')) addEntries['Date Created'] = { date: {} };
  const heard = { Highlight: 'Highlight (H)', Explain: 'Explain (E)', Apply: 'Apply (A)', Respond: 'Respond (R)' };
  Object.entries(heard).forEach(([word, full]) => {
    if (!findProp(entries.properties, (k) => k.toLowerCase().startsWith(word.toLowerCase()))) addEntries[full] = { rich_text: {} };
  });
  if (Object.keys(addEntries).length) entries = await notion(`/databases/${entriesId}`, 'PATCH', { properties: addEntries });

  // Users also carry small-group assignment (set by hand in Notion) and the
  // church site the man attends (chosen by him at sign-up).
  const addUsers2 = {};
  // Small Group holds the member key of the man's facilitator (blank = not in a group yet).
  if (!users.properties['Small Group']) addUsers2['Small Group'] = { rich_text: {} };
  if (!users.properties.Site) addUsers2.Site = { rich_text: {} };
  // A facilitator names his own group and says when and where it meets. Both
  // edited in the app. 'Group Label' is the older single field, read as a
  // fallback for the name so nothing set earlier is lost.
  if (!users.properties['Group Name']) addUsers2['Group Name'] = { rich_text: {} };
  if (!users.properties['Group Meets']) addUsers2['Group Meets'] = { rich_text: {} };
  // The last day a man opened the app. Written at most once a day, so a leader
  // can see who is drifting without this becoming a write on every page load.
  if (!users.properties['Last Seen']) addUsers2['Last Seen'] = { date: {} };
  if (Object.keys(addUsers2).length) users = await notion(`/databases/${usersId}`, 'PATCH', { properties: addUsers2 });

  // Message board is optional: it only exists when NOTION_POSTS_DB is configured
  const postsId = process.env.NOTION_POSTS_DB || null;
  let postsTitle = null;
  if (postsId) {
    let posts = await notion(`/databases/${postsId}`);
    const addPosts = {};
    const want = {
      'Member Key': { rich_text: {} },
      'Display Name': { rich_text: {} },
      Group: { rich_text: {} },
      Challenge: { rich_text: {} },
      Week: { number: {} },
      Body: { rich_text: {} },
      'Video URL': { url: {} },
      'Parent Post': { rich_text: {} },
      Status: { rich_text: {} },
      Flags: { number: {} },
      Likes: { number: {} },
      'Liked By': { rich_text: {} },
      'Allow Replies': { rich_text: {} },
      'Moderated By': { rich_text: {} },
      'Edited At': { date: {} },
    };
    Object.entries(want).forEach(([k, v]) => { if (!posts.properties[k]) addPosts[k] = v; });
    if (Object.keys(addPosts).length) posts = await notion(`/databases/${postsId}`, 'PATCH', { properties: addPosts });
    postsTitle = findProp(posts.properties, (k, pr) => pr.type === 'title');
  }

  const up = users.properties;
  const ep = entries.properties;
  const startsWith = (w) => findProp(ep, (k) => k.toLowerCase().startsWith(w));

  schemaCache = {
    usersId,
    entriesId,
    postsId,
    postsTitle,
    user: {
      title: findProp(up, (k, p) => p.type === 'title'),
      role: findProp(up, (k) => /^role$/i.test(k)),
      email: findProp(up, (k, p) => p.type === 'email'),
      joined: findProp(up, (k, p) => p.type === 'date' && /join/i.test(k)),
    },
    entry: {
      title: findProp(ep, (k, p) => p.type === 'title'),
      date: findProp(ep, (k, p) => p.type === 'date' && /date/i.test(k)) || findProp(ep, (k, p) => p.type === 'date'),
      highlight: startsWith('highlight'),
      explain: startsWith('explain'),
      apply: startsWith('apply'),
      respond: startsWith('respond'),
    },
  };
  return schemaCache;
}

// Today's date where the Brotherhood actually is, not wherever the function ran.
function todayChicago() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
}

function readDate(page, name) {
  const p = page.properties[name];
  return (p && p.date && p.date.start) ? String(p.date.start).slice(0, 10) : '';
}

// Record that a man opened the app, but only once a day — this runs on every
// profile refresh, and a write per page load would be absurd.
async function touchLastSeen(page) {
  const today = todayChicago();
  if (readDate(page, 'Last Seen') === today) return;
  try {
    await notion(`/pages/${page.id}`, 'PATCH', { properties: { 'Last Seen': { date: { start: today } } } });
    bustRoster();
  } catch (e) {
    // Never let a bookkeeping write stop a man signing in.
  }
}

// Roles the app acts on, strongest first. A man carrying more than one
// (a multi-select) is treated as the strongest he holds.
// Strongest first: the three oversight roles outrank a facilitator, who sees
// only his own group.
const KNOWN_ROLES = ['pastor', 'admin', 'leader', 'facilitator'];

function roleOf(page, s) {
  if (!page || !page.properties) return '';
  const raw = String(
    (s && s.user && s.user.role && readProp(page, s.user.role))
    // Named exactly 'Role' and a select: the old path, kept so nothing that
    // worked before can stop working.
    || (page.properties.Role && page.properties.Role.select && page.properties.Role.select.name)
    || '',
  ).toLowerCase();
  // A multi-select arrives as 'admin, facilitator'. Take the strongest role
  // present rather than the first one Notion happens to list.
  const parts = raw.split(',').map((t) => t.trim()).filter(Boolean);
  if (parts.length < 2) return parts[0] || '';
  return KNOWN_ROLES.find((r) => parts.includes(r)) || parts[0];
}

// Who is this signed-in man? Read fresh so group and role changes take effect right away.
async function loadUser(uid) {
  const s = await schema();
  const page = await notion(`/pages/${uid}`);
  return {
    id: page.id,
    key: readProp(page, 'Member Key') || '',
    name: readProp(page, s.user.title) || '',
    // The facilitator's member key, or '' if he hasn't been put in a group yet.
    groupKey: (readProp(page, 'Small Group') || '').trim(),
    role: roleOf(page, s),
  };
}

const canModerate = (u) => u.role === 'facilitator' || u.role === 'admin' || u.role === 'leader' || u.role === 'pastor';
// Church-wide oversight: every group, plus the men nobody has placed yet.
// A facilitator sees only his own group — see isFacilitator.
const OVERSIGHT_ROLES = ['pastor', 'admin', 'leader'];
const isAdmin = (u) => OVERSIGHT_ROLES.includes(u.role);
const isFacilitator = (u) => FACILITATOR_ROLES.includes(u.role);

// ---------- the brotherhood roster
// One read of the Users table serves both the Leaders screen and room resolution.
// Short-lived cache: an assignment busts it, and a stale read self-corrects in 30s.
let rosterCache = null;
let rosterAt = 0;
const ROSTER_TTL_MS = 30 * 1000;

function bustRoster() { rosterCache = null; rosterAt = 0; }

async function loadRoster() {
  if (rosterCache && Date.now() - rosterAt < ROSTER_TTL_MS) return rosterCache;
  const s = await schema();
  const pages = await queryAll(s.usersId);
  const men = pages.map((p) => ({
    id: p.id,
    key: (readProp(p, 'Member Key') || '').trim(),
    name: (readProp(p, s.user.title) || '').trim(),
    site: (readProp(p, 'Site') || '').trim(),
    groupKey: (readProp(p, 'Small Group') || '').trim(),
    groupName: ((readProp(p, 'Group Name') || readProp(p, 'Group Label') || '')).trim(),
    meets: (readProp(p, 'Group Meets') || '').trim(),
    lastSeen: readDate(p, 'Last Seen'),
    role: roleOf(p, s),
  })).filter((m) => m.key);
  const groups = men
    .filter((m) => isFacilitator(m))
    .map((f) => ({
      key: f.key,
      facilitator: f.name,
      groupName: f.groupName,
      meets: f.meets,
      name: f.groupName || (f.name ? `${f.name}’s group` : 'Small group'),
      members: men.filter((m) => m.groupKey === f.key)
        .map((m) => ({ key: m.key, name: m.name, site: m.site, lastSeen: m.lastSeen })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  rosterCache = { men, groups };
  rosterAt = Date.now();
  return rosterCache;
}

// The group a man belongs to, resolved against the live list of facilitators.
// A group whose facilitator lost the role simply stops existing, and the man
// falls back to the open room without anything having to be cleaned up.
function groupOf(u, roster) {
  if (!u.groupKey) return null;
  return (roster.groups || []).find((g) => g.key === u.groupKey) || null;
}

// Which rooms may this man post into? Open Discussion always, plus his own group.
// Pass the roster so this stays synchronous at the call sites.
function roomsFor(u, roster) {
  const rooms = [{ id: OPEN_GROUP, name: OPEN_GROUP }];
  const g = roster ? groupOf(u, roster) : null;
  if (g) rooms.push({ id: g.key, name: g.name });
  return rooms;
}

function roomIdsFor(u, roster) { return roomsFor(u, roster).map((r) => r.id); }

// ---------- member keys: random, not derived from name or email
const KEY_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
function newMemberKey() {
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i += 1) out += KEY_ALPHABET[bytes[i] % KEY_ALPHABET.length];
  return `HB-${out}`;
}

// ---------- entry encryption (AES-256-GCM). Stored as "enc1:<base64 iv|tag|ciphertext>"
function encKey() {
  const hex = process.env.ENTRY_ENCRYPTION_KEY;
  if (!hex) return null;
  const key = Buffer.from(hex, 'hex');
  if (key.length !== 32) throw httpError(500, 'Server setup: ENTRY_ENCRYPTION_KEY must be 64 hex characters.');
  return key;
}

function seal(text) {
  const s = String(text || '');
  const key = encKey();
  if (!s || !key) return s;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(s, 'utf8'), cipher.final()]);
  return `enc1:${Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64')}`;
}

function unseal(text) {
  const s = String(text || '');
  if (!s.startsWith('enc1:')) return s;
  const key = encKey();
  if (!key) throw httpError(500, 'Server setup: entries are encrypted but ENTRY_ENCRYPTION_KEY is missing.');
  const raw = Buffer.from(s.slice(5), 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  try {
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch (e) {
    throw httpError(500, 'Server setup: could not unlock an entry. ENTRY_ENCRYPTION_KEY may have changed.');
  }
}

// ---------- PIN hashing
function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

function checkPin(pin, stored) {
  const [, salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(String(pin), salt, 32);
  const want = Buffer.from(hash, 'hex');
  return want.length === test.length && crypto.timingSafeEqual(want, test);
}

// ---------- session tokens (signed, no database needed)
const b64 = (buf) => Buffer.from(buf).toString('base64url');

function signToken(payload) {
  const body = b64(JSON.stringify({ ...payload, exp: Date.now() + SESSION_DAYS * 864e5 }));
  const sig = b64(crypto.createHmac('sha256', env('SESSION_SECRET')).update(body).digest());
  return `${body}.${sig}`;
}

function readToken(req) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  const [body, sig] = token.split('.');
  if (!body || !sig) throw httpError(401, 'Please sign in again.');
  const want = b64(crypto.createHmac('sha256', env('SESSION_SECRET')).update(body).digest());
  if (want.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig))) throw httpError(401, 'Please sign in again.');
  let data;
  try { data = JSON.parse(Buffer.from(body, 'base64url').toString()); } catch (e) { throw httpError(401, 'Please sign in again.'); }
  if (!data.exp || data.exp < Date.now()) throw httpError(401, 'Your session expired. Please sign in again.');
  return data;
}

function handler(fn) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const out = await fn(req, res);
      if (res.headersSent || res.__sent) return; // handler already wrote its own response (e.g. the digest page)
      res.status(200).json(out);
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error(e);
      res.status(status).json({ error: e.message || 'Something went wrong.' });
    }
  };
}

module.exports = {
  MAX_ATTEMPTS, LOCK_MINUTES, env, httpError, notion, queryAll, toRich, fromRich, readProp,
  schema, hashPin, checkPin, signToken, readToken, handler, newMemberKey, seal, unseal, encKey,
  loadUser, canModerate, isAdmin, isFacilitator, roomsFor, roomIdsFor, fromRich,
  loadRoster, bustRoster, groupOf, roleOf, todayChicago, readDate, touchLastSeen,
  GROUPS, OPEN_GROUP, ALL_GROUPS, FACILITATOR_ROLES,
};
