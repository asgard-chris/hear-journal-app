// The challenge registry.
//
// A challenge is data, not code: to add one, drop a file beside this and list
// it below. Nothing in the app hardcodes a reading plan any more.
//
// Every week carries a `start` and `end` (Sunday to Saturday) and whichever
// blocks that challenge uses — see each challenge's `blocks`. A week with
// `pause: true` is a break: it has no number, takes no entry, and doesn't
// count toward progress.

import james from './james';
import jonah from './jonah';

export const CHALLENGES = [james, jonah];

// Entries and posts written before challenges existed belong to James.
export const LEGACY_CHALLENGE_ID = james.id;

export function challengeById(id) {
  return CHALLENGES.find((c) => c.id === id) || null;
}

// Weeks a man can journal against — pauses excluded.
export function numberedWeeks(ch) {
  return ch ? ch.weeks.filter((w) => !w.pause && w.week) : [];
}

export function weekByNumber(ch, n) {
  return numberedWeeks(ch).find((w) => w.week === Number(n)) || null;
}

// Where a date falls in a challenge. Before it starts, the first week;
// after it ends, the last numbered week; during a pause, the pause itself.
export function weekForDate(ch, ymd) {
  if (!ch) return null;
  const weeks = ch.weeks;
  if (!weeks.length) return null;
  if (ymd < weeks[0].start) return weeks[0];
  const found = weeks.find((w) => ymd >= w.start && ymd <= w.end);
  if (found) return found;
  const numbered = numberedWeeks(ch);
  return numbered[numbered.length - 1] || weeks[weeks.length - 1];
}

// Running, upcoming, or finished — as of a given day.
export function challengeStatus(ch, ymd) {
  if (!ch) return 'none';
  if (ymd < ch.start) return 'upcoming';
  if (ymd > ch.end) return 'ended';
  return 'running';
}

export function statusLabel(ch, ymd, formatDate) {
  const s = challengeStatus(ch, ymd);
  if (s === 'running') return 'In progress';
  if (s === 'upcoming') return `Starts ${formatDate(ch.start, { month: 'long', day: 'numeric' })}`;
  return `Ended ${formatDate(ch.end, { month: 'long', day: 'numeric' })}`;
}

// What to open by default: whatever is running; failing that the next one
// coming up; failing that the one that finished most recently.
export function defaultChallenge(ymd) {
  const running = CHALLENGES.find((c) => ymd >= c.start && ymd <= c.end);
  if (running) return running;
  const upcoming = CHALLENGES.filter((c) => ymd < c.start).sort((a, b) => a.start.localeCompare(b.start));
  if (upcoming.length) return upcoming[0];
  const past = CHALLENGES.filter((c) => ymd > c.end).sort((a, b) => b.end.localeCompare(a.end));
  return past[0] || CHALLENGES[0];
}

// A week's own book overrides the challenge's — Jonah week 10 is Colossians.
export function bookFor(ch, w) {
  return {
    code: (w && w.bookCode) || (ch && ch.bookCode) || 'JAS',
    label: (w && w.bookLabel) || (ch && ch.bookLabel) || 'James',
  };
}

// The numbered week a man is "on" today. During a pause, the last numbered
// week before it, so the board and alerts always have a week to point at.
export function currentWeekNumber(ch, ymd) {
  const numbered = numberedWeeks(ch);
  if (!numbered.length) return null;
  const exact = numbered.find((w) => ymd >= w.start && ymd <= w.end);
  if (exact) return exact.week;
  if (ymd < numbered[0].start) return numbered[0].week;
  const past = numbered.filter((w) => w.end < ymd);
  return past.length ? past[past.length - 1].week : numbered[0].week;
}
