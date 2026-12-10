// POST /api/auth
//   { action: 'check', email }                      -> { exists, hasPin }
//   { action: 'signin', email, pin, name? }         -> { token, user }
const {
  MAX_ATTEMPTS, LOCK_MINUTES, httpError, notion, queryAll, toRich, readProp,
  schema, hashPin, checkPin, signToken, handler, newMemberKey, canModerate, readToken,
  loadRoster, isFacilitator, touchLastSeen, OPEN_GROUP,
} = require('./_lib');

// What the app needs to know about a man beyond his name.
// `group` is the group he belongs to, resolved against the live list of
// facilitators: null when nobody has put him in one yet. A group whose
// facilitator has lost the role simply stops existing, and he reads as
// unassigned without anything having to be tidied up in Notion.
function profileOf(s, page, name, email, roster) {
  const roleRaw = String((s.user.role && readProp(page, s.user.role))
    || (page && page.properties.Role && page.properties.Role.select && page.properties.Role.select.name) || '');
  const role = roleRaw.toLowerCase();
  const groupKey = String((page ? readProp(page, 'Small Group') : '') || '').trim();
  const groups = (roster && roster.groups) || [];
  const mine = groupKey ? groups.find((g) => g.key === groupKey) : null;
  const leads = isFacilitator({ role }) ? groups.find((g) => g.key === (readProp(page, 'Member Key') || '').trim()) : null;
  const shown = leads || mine;
  const siteRaw = String((page ? readProp(page, 'Site') : '') || '').trim();
  const site = SITES.includes(siteRaw) ? siteRaw : '';
  return {
    name,
    email,
    role,
    site,
    canModerate: canModerate({ role }),
    leadsGroup: !!leads,
    group: shown
      ? { key: shown.key, name: shown.name, meets: shown.meets, facilitator: shown.facilitator, size: shown.members.length }
      : null,
    rooms: [{ id: OPEN_GROUP, name: OPEN_GROUP }].concat(mine ? [{ id: mine.key, name: mine.name }] : []),
    sites: SITES,
  };
}

// The church sites. Blank means the man hasn't been asked yet, which is what
// makes the app prompt him at sign-in.
const SITES = ['Barrington', 'Lake Zurich', 'Round Lake', 'n/a'];

const cleanEmail = (e) => String(e || '').trim().toLowerCase();

async function findUser(s, email) {
  const rows = await queryAll(s.usersId, { property: s.user.email, email: { equals: email } });
  return rows[0] || null;
}

module.exports = handler(async (req) => {
  if (req.method !== 'POST') throw httpError(405, 'Use POST.');
  const { action, pin, name } = req.body || {};

  // Change display name or small group
  if (action === 'profile') {
    const { uid } = readToken(req);
    const s1 = await schema();
    const props = {};
    const newName = String((req.body && req.body.name) || '').trim().slice(0, 60);
    if (newName) props[s1.user.title] = { title: toRich(newName) };
    // Small groups are assigned by a facilitator or admin on the Leaders screen,
    // never chosen here, so a man can't move himself between groups.
    const newSite = String((req.body && req.body.site) || '').trim();
    if (newSite) {
      if (!SITES.includes(newSite)) throw httpError(400, 'Pick one of the listed sites.');
      props.Site = { rich_text: toRich(newSite) };
    }
    if (!Object.keys(props).length) throw httpError(400, 'Nothing to change.');
    const page = await notion(`/pages/${uid}`, 'PATCH', { properties: props });
    return { user: profileOf(s1, page, readProp(page, s1.user.title) || '', readProp(page, s1.user.email) || '', await loadRoster()), board: !!s1.postsId };
  }

  // Refresh a signed-in man's profile: group and role can change in Notion at any time
  if (action === 'me') {
    const { uid } = readToken(req);
    const s0 = await schema();
    const page = await notion(`/pages/${uid}`);
    await touchLastSeen(page);
    const displayName0 = readProp(page, s0.user.title) || '';
    return { user: profileOf(s0, page, displayName0, readProp(page, s0.user.email) || '', await loadRoster()), board: !!s0.postsId };
  }
  const email = cleanEmail(req.body && req.body.email);
  if (!/^\S+@\S+\.\S+$/.test(email)) throw httpError(400, 'Enter a valid email.');

  const s = await schema();
  const user = await findUser(s, email);

  if (action === 'check') {
    return { exists: !!user, hasPin: !!(user && readProp(user, 'PIN Hash')), name: user ? readProp(user, s.user.title) : null };
  }

  if (action !== 'signin') throw httpError(400, 'Unknown action.');
  if (!/^\d{4}$/.test(String(pin || ''))) throw httpError(400, 'Your PIN is 4 digits.');

  // New man: create his record with the PIN he chose
  if (!user) {
    const memberKey = newMemberKey();
    const first = String(name || '').trim();
    if (!first) throw httpError(400, 'Enter your first name.');
    const props = {
      [s.user.title]: { title: toRich(first) },
      [s.user.email]: { email },
      'PIN Hash': { rich_text: toRich(hashPin(pin)) },
      'Failed PIN Attempts': { number: 0 },
      'Member Key': { rich_text: toRich(memberKey) },
      'Small Group': { rich_text: toRich(OPEN_GROUP) },
    };
    if (s.user.joined) props[s.user.joined] = { date: { start: new Date().toISOString().slice(0, 10) } };
    const created = await notion('/pages', 'POST', { parent: { database_id: s.usersId }, properties: props });
    return { token: signToken({ uid: created.id, key: memberKey }), user: profileOf(s, created, first, email, await loadRoster()), board: !!s.postsId };
  }

  const displayName = readProp(user, s.user.title) || String(name || '').trim() || email;
  let memberKey = readProp(user, 'Member Key');
  if (!memberKey) {
    memberKey = newMemberKey();
    await notion(`/pages/${user.id}`, 'PATCH', { properties: { 'Member Key': { rich_text: toRich(memberKey) } } });
  }
  const stored = readProp(user, 'PIN Hash');

  // Existing record with no PIN yet (pre-added by a leader, or PIN reset): this PIN becomes his
  if (!stored) {
    await notion(`/pages/${user.id}`, 'PATCH', {
      properties: { 'PIN Hash': { rich_text: toRich(hashPin(pin)) }, 'Failed PIN Attempts': { number: 0 }, 'PIN Locked Until': { date: null } },
    });
    return { token: signToken({ uid: user.id, key: memberKey }), user: profileOf(s, user, displayName, email, await loadRoster()), board: !!s.postsId };
  }

  const lockedUntil = readProp(user, 'PIN Locked Until');
  if (lockedUntil && new Date(lockedUntil) > new Date()) {
    throw httpError(429, `Too many wrong tries. Try again after ${new Date(lockedUntil).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' })}.`);
  }

  if (!checkPin(pin, stored)) {
    const fails = (readProp(user, 'Failed PIN Attempts') || 0) + 1;
    const props = { 'Failed PIN Attempts': { number: fails >= MAX_ATTEMPTS ? 0 : fails } };
    if (fails >= MAX_ATTEMPTS) props['PIN Locked Until'] = { date: { start: new Date(Date.now() + LOCK_MINUTES * 60000).toISOString() } };
    await notion(`/pages/${user.id}`, 'PATCH', { properties: props });
    const left = MAX_ATTEMPTS - fails;
    throw httpError(401, left > 0 ? `That PIN doesn’t match. ${left} ${left === 1 ? 'try' : 'tries'} left.` : `Too many wrong tries. Wait ${LOCK_MINUTES} minutes and try again.`);
  }

  if (readProp(user, 'Failed PIN Attempts')) {
    await notion(`/pages/${user.id}`, 'PATCH', { properties: { 'Failed PIN Attempts': { number: 0 }, 'PIN Locked Until': { date: null } } });
  }
  return { token: signToken({ uid: user.id, key: memberKey }), user: profileOf(s, user, displayName, email, await loadRoster()), board: !!s.postsId };
});
