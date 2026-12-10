// Real Manhood: Built to Last — the Book of James, Fall 2026.
// Taken from the printed Field Guide. This challenge is closed but stays fully
// usable: men can keep journaling in it and keep using its board.

const james = {
  id: 'james-2026',
  title: 'James',
  season: 'Fall 2026',
  label: 'James · Fall 2026',
  tagline: 'Real Manhood: Built to Last.',
  blurb: 'Eleven weeks through James with the Brotherhood. Each entry starts on the week’s reading and focus.',
  bookCode: 'JAS',
  bookLabel: 'James',
  verse: null,
  cover: '/cover.jpg',
  tile: '/james-tile.jpg', // the artwork on its home-screen tile
  accent: null, // uses the default copper
  start: '2026-09-20',
  end: '2026-12-04',
  // Which blocks a week of this challenge carries. Drives what the week card shows.
  blocks: ['passage', 'theme', 'focus'],
  goal: 2, // the Field Guide check-in asks: did you journal at least twice?
  // The gathering that closes the challenge, shown at the foot of the challenge screen.
  closing: {
    when: 'Saturday, Dec 5',
    note: 'Final Brotherhood Challenge gathering. Celebrate, and encourage one another with the theme that shaped you most.',
  },
  weeks: [
    { week: 1, start: '2026-09-20', end: '2026-09-26', phase: 'Big Picture Pass', passage: 'James 1–5', chapters: [1, 2, 3, 4, 5], theme: 'Faith that Works', focus: 'Identify what real, active faith looks like in your life.' },
    { week: 2, start: '2026-09-27', end: '2026-10-03', phase: 'Chapter by Chapter', passage: 'James 1', chapters: [1], theme: 'Trials & Discipline', focus: 'How God builds strength through pressure.' },
    { week: 3, start: '2026-10-04', end: '2026-10-10', phase: 'Chapter by Chapter', passage: 'James 2', chapters: [2], theme: 'Faith in Action', focus: 'Living out belief through actions.' },
    { week: 4, start: '2026-10-11', end: '2026-10-17', phase: 'Chapter by Chapter', passage: 'James 3', chapters: [3], theme: 'Words & Wisdom', focus: 'Controlling Speech and choosing wisdom.' },
    { week: 5, start: '2026-10-18', end: '2026-10-24', phase: 'Chapter by Chapter', passage: 'James 4', chapters: [4], theme: 'Humility & Surrender', focus: 'Letting go of pride and submitting to God.' },
    { week: 6, start: '2026-10-25', end: '2026-10-31', phase: 'Chapter by Chapter', passage: 'James 5', chapters: [5], theme: 'Endurance & Prayer', focus: 'Staying steady and relying on prayer.' },
    { week: 7, start: '2026-11-01', end: '2026-11-07', phase: 'Identifying & Living Out Themes', passage: 'James 1–2', chapters: [1, 2], theme: 'Integrity in Faith', focus: 'Aligning belief with behavior.' },
    { week: 8, start: '2026-11-08', end: '2026-11-14', phase: 'Identifying & Living Out Themes', passage: 'James 3–4', chapters: [3, 4], theme: 'Mature Manhood', focus: 'Wisdom, humility, and perseverance.' },
    { week: 9, start: '2026-11-15', end: '2026-11-21', phase: 'Identifying & Living Out Themes', passage: 'James 5', chapters: [5], theme: 'Finishing Strong', focus: 'What does endurance, patience, and faithful prayer look like in your daily life.' },
    { week: 10, start: '2026-11-22', end: '2026-11-28', phase: 'Identifying & Living Out Themes', passage: 'No reading', chapters: [], theme: 'Thanksgiving Break', focus: 'Pause, reflect, and practice gratitude.' },
    { week: 11, start: '2026-11-29', end: '2026-12-04', phase: 'Identifying & Living Out Themes', passage: 'James 1–5', chapters: [1, 2, 3, 4, 5], theme: 'Final Immersion', focus: 'Read the full book again; focus on what stands out most and apply it daily.' },
  ],
  phaseNotes: {
    'Big Picture Pass': 'Read all of James in one sitting; note the big themes.',
    'Chapter by Chapter': 'One chapter a week, slow and close.',
    'Identifying & Living Out Themes': 'Re-read James, highlight & apply manhood themes.',
  },
};

export default james;
