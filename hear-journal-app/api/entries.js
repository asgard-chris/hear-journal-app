// GET    /api/entries             -> { entries, steps }
// POST   /api/entries  {entry}    -> { entry }   (create, or update when entry.id is a Notion id)
// POST   /api/entries  {step}     -> { step }    (upsert the take-one-step mark for a week)
// DELETE /api/entries?id=...      -> { ok }
//
// Entries carry only the man's Member Key, never his name, email, or a link to Users.
// The four H.E.A.R. answers and the step note are encrypted when ENTRY_ENCRYPTION_KEY is set.
//
// Rows are either Kind 'entry' or Kind 'step'. Blank Kind means 'entry', so rows
// written before steps existed need no migration. Likewise a blank Challenge
// means James, the only challenge there was.
const { httpError, notion, queryAll, toRich, readProp, schema, readToken, handler, seal, unseal } = require('./_lib');

const NOTION_ID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const FIELDS = ['highlight', 'explain', 'apply', 'respond'];
const LEGACY_CHALLENGE = 'james-2026';

const challengeOf = (page) => (readProp(page, 'Challenge') || '').trim() || LEGACY_CHALLENGE;
const kindOf = (page) => ((readProp(page, 'Kind') || '').trim().toLowerCase() === 'step' ? 'step' : 'entry');

function toEntry(s, page) {
  const e = s.entry;
  const out = {
    id: page.id,
    date: readProp(page, e.date) || page.created_time.slice(0, 10),
    week: readProp(page, 'Week') || '',
    passage: readProp(page, 'Passage') || '',
    challenge: challengeOf(page),
    created: Date.parse(page.created_time),
  };
  FIELDS.forEach((f) => { out[f] = unseal(readProp(page, e[f]) || ''); });
  return out;
}

function toStep(page) {
  return {
    id: page.id,
    challenge: challengeOf(page),
    week: readProp(page, 'Week') || '',
    done: readProp(page, 'Step Done') === true,
    note: unseal(readProp(page, 'Step Note') || ''),
    updated: Date.parse(page.last_edited_time || page.created_time),
  };
}

function toProps(s, key, entry) {
  const e = s.entry;
  const passage = String(entry.passage || '').slice(0, 200);
  const challenge = String(entry.challenge || LEGACY_CHALLENGE).slice(0, 60);
  const props = {
    [e.title]: { title: toRich(`${key} · ${entry.date}`) },
    'Member Key': { rich_text: toRich(key) },
    [e.date]: { date: { start: entry.date } },
    Week: { number: entry.week ? Number(entry.week) : null },
    Passage: { rich_text: toRich(passage) },
    Challenge: { rich_text: toRich(challenge) },
    Kind: { rich_text: toRich('entry') },
  };
  FIELDS.forEach((f) => { props[e[f]] = { rich_text: toRich(seal(entry[f])) }; });
  return props;
}

function stepProps(s, key, step) {
  const challenge = String(step.challenge || LEGACY_CHALLENGE).slice(0, 60);
  return {
    [s.entry.title]: { title: toRich(`${key} · step · ${challenge} wk${step.week}`) },
    'Member Key': { rich_text: toRich(key) },
    Challenge: { rich_text: toRich(challenge) },
    Kind: { rich_text: toRich('step') },
    Week: { number: Number(step.week) },
    'Step Done': { checkbox: step.done === true },
    'Step Note': { rich_text: toRich(seal(String(step.note || '').slice(0, 2000))) },
  };
}

async function ownedPage(key, id) {
  if (!NOTION_ID.test(String(id || ''))) throw httpError(400, 'Unknown entry.');
  const page = await notion(`/pages/${id}`);
  if (page.archived || readProp(page, 'Member Key') !== key) throw httpError(404, 'Entry not found.');
  return page;
}

module.exports = handler(async (req) => {
  const { key } = readToken(req);
  if (!key) throw httpError(401, 'Please sign in again.');
  const s = await schema();

  if (req.method === 'GET') {
    const pages = await queryAll(s.entriesId, { property: 'Member Key', rich_text: { equals: key } });
    return {
      entries: pages.filter((p) => kindOf(p) === 'entry').map((p) => toEntry(s, p)),
      steps: pages.filter((p) => kindOf(p) === 'step').map(toStep),
    };
  }

  if (req.method === 'POST') {
    const body = req.body || {};

    // Take-one-step: one row per man, per challenge, per week.
    if (body.step) {
      const step = body.step;
      if (!step.week) throw httpError(400, 'A step needs a week.');
      const challenge = String(step.challenge || LEGACY_CHALLENGE);
      const existing = await queryAll(s.entriesId, {
        and: [
          { property: 'Member Key', rich_text: { equals: key } },
          { property: 'Kind', rich_text: { equals: 'step' } },
          { property: 'Challenge', rich_text: { equals: challenge } },
          { property: 'Week', number: { equals: Number(step.week) } },
        ],
      });
      if (existing.length) {
        const page = await notion(`/pages/${existing[0].id}`, 'PATCH', { properties: stepProps(s, key, step) });
        return { step: toStep(page) };
      }
      const page = await notion('/pages', 'POST', {
        parent: { database_id: s.entriesId },
        properties: stepProps(s, key, step),
      });
      return { step: toStep(page) };
    }

    const entry = body.entry || {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(entry.date || ''))) throw httpError(400, 'Entry needs a date.');
    if (entry.id && NOTION_ID.test(entry.id)) {
      await ownedPage(key, entry.id);
      const page = await notion(`/pages/${entry.id}`, 'PATCH', { properties: toProps(s, key, entry) });
      return { entry: toEntry(s, page) };
    }
    const page = await notion('/pages', 'POST', { parent: { database_id: s.entriesId }, properties: toProps(s, key, entry) });
    return { entry: toEntry(s, page) };
  }

  if (req.method === 'DELETE') {
    const id = req.query && req.query.id;
    await ownedPage(key, id);
    await notion(`/pages/${id}`, 'PATCH', { archived: true });
    return { ok: true };
  }

  throw httpError(405, 'Method not allowed.');
});
