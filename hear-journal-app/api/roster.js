// GET  /api/roster                                  -> the brotherhood roster, groups, and (for pastors/admins) who isn't in one
// POST /api/roster { action:'assign', memberKey, groupKey }  -> put a man in a group, or clear him ('' removes)
// POST /api/roster { action:'label', label, groupKey? }      -> a facilitator describes when and where his group meets
//
// A group IS a facilitator: the group's id is his member key. There is no group
// table to keep in step — give a man the Facilitator role and he has a group.
//
// This endpoint deliberately carries names and sites only. No email addresses,
// no entry counts, nothing from any man's journal. Leadership can see who is in
// which group; it cannot see what any man wrote.
const {
  httpError, notion, toRich, readToken, handler,
  loadUser, loadRoster, bustRoster, isAdmin, isFacilitator,
} = require('./_lib');

const MAX_LABEL = 80;

function publicGroup(g) {
  return {
    key: g.key, name: g.name, label: g.label, facilitator: g.facilitator, members: g.members,
  };
}

module.exports = handler(async (req) => {
  const { uid } = readToken(req);
  const me = await loadUser(uid);
  const admin = isAdmin(me);
  const facilitator = isFacilitator(me);
  if (!admin && !facilitator) throw httpError(403, 'The Leaders screen is for facilitators, pastors and admins.');

  const roster = await loadRoster();
  const groupByKey = (k) => roster.groups.find((g) => g.key === k) || null;

  if (req.method === 'GET') {
    // Every man, with the group he's in now, so a leader never moves someone blindly.
    const men = roster.men
      .map((m) => {
        const g = groupByKey(m.groupKey);
        return {
          key: m.key,
          name: m.name,
          site: m.site,
          groupKey: g ? g.key : '',
          groupName: g ? g.name : '',
          leads: isFacilitator(m) ? (groupByKey(m.key) || {}).name || '' : '',
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const mine = facilitator ? groupByKey(me.key) : null;
    return {
      me: {
        key: me.key,
        name: me.name,
        role: me.role,
        isAdmin: admin,
        isFacilitator: facilitator,
        myGroupKey: mine ? mine.key : '',
        myGroupLabel: mine ? mine.label : '',
      },
      groups: roster.groups.map(publicGroup),
      men,
      // Only pastors and admins get the gap list — it's the whole point of the screen for them.
      unassigned: admin
        ? men.filter((m) => !m.groupKey && !m.leads).map((m) => ({ key: m.key, name: m.name, site: m.site }))
        : null,
    };
  }

  if (req.method !== 'POST') throw httpError(405, 'Use GET or POST.');
  const action = String((req.body && req.body.action) || '');

  // ---------- a facilitator describes his group
  if (action === 'label') {
    const label = String((req.body && req.body.label) || '').trim().slice(0, MAX_LABEL);
    const wantKey = String((req.body && req.body.groupKey) || me.key).trim();
    if (!admin && wantKey !== me.key) throw httpError(403, 'You can only rename your own group.');
    const target = groupByKey(wantKey);
    if (!target) throw httpError(404, 'That group no longer exists.');
    const row = roster.men.find((m) => m.key === target.key);
    await notion(`/pages/${row.id}`, 'PATCH', { properties: { 'Group Label': { rich_text: toRich(label) } } });
    bustRoster();
    return { ok: true, group: { key: target.key, label, name: label || `${target.facilitator}’s group` } };
  }

  // ---------- put a man in a group, or take him out of one
  if (action === 'assign') {
    const memberKey = String((req.body && req.body.memberKey) || '').trim();
    const groupKey = String((req.body && req.body.groupKey) || '').trim();
    const man = roster.men.find((m) => m.key === memberKey);
    if (!man) throw httpError(404, 'No man with that member key.');
    if (isFacilitator(man)) throw httpError(400, `${man.name || 'He'} leads a group of his own, so he can’t be a member of another.`);

    const from = groupByKey(man.groupKey);
    let to = null;
    if (groupKey) {
      to = groupByKey(groupKey);
      if (!to) throw httpError(404, 'That group no longer exists.');
    }

    // A facilitator may only add to his own group, and only remove from his own.
    if (!admin) {
      if (to && to.key !== me.key) throw httpError(403, 'You can only add men to your own group.');
      if (!to && (!from || from.key !== me.key)) throw httpError(403, 'You can only remove men from your own group.');
    }

    if ((from ? from.key : '') === (to ? to.key : '')) {
      return { ok: true, unchanged: true, memberKey, groupKey: to ? to.key : '' };
    }

    await notion(`/pages/${man.id}`, 'PATCH', {
      properties: { 'Small Group': { rich_text: toRich(to ? to.key : '') } },
    });
    bustRoster();
    return {
      ok: true,
      memberKey,
      name: man.name,
      groupKey: to ? to.key : '',
      groupName: to ? to.name : '',
      movedFrom: from && to ? from.name : '',
    };
  }

  throw httpError(400, 'Unknown action.');
});
