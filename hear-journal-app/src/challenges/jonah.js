// Built to Last. Ready to Go. — the Book of Jonah, Spring 2027.
// Taken from the Solo Guide and the Group Outline. Each week pairs a passage
// with an Eric Mason video on RightNow Media and one concrete step to take.

// Heritage's RightNow Media sign-up / sign-in page. Handles both the man who
// has never used RNM and the man who already has an account.
export const RNM_INVITE = 'https://app.rightnowmedia.org/en/user/heritagechurch';

// The Book of Jonah, Eric Mason — the RightNow Media content id, and the
// session id of each video inside it. Read off the series page rather than
// guessed: they are nearly sequential but 237987 is skipped between weeks 7
// and 8, so a computed id would have sent two weeks to the wrong video.
export const RNM_SERIES_ID = '225914';
const SERIES = `https://app.rightnowmedia.org/en/content/details/${RNM_SERIES_ID}`;

// `watch` goes through our own page, which hands off to RightNow Media in the
// browser. Linking to app.rightnowmedia.org directly makes iOS give the tap to
// the RightNow Media app, and a man with no session there lands in a
// subscription sales funnel with no way back. `url` keeps the direct link for
// the men who do want the app.
const session = (id) => ({
  url: `${SERIES}?session=${id}`,
  watch: `/watch.html?c=${RNM_SERIES_ID}&s=${id}`,
});

// n is the session's number in the study; the trailer has none.
const video = (n, id, mins) => ({
  n,
  ...session(id),
  label: `Video ${n} · Eric Mason · ${mins} min`,
});

const trailer = (id, mins) => ({
  ...session(id),
  label: `the series trailer · ${mins} min`,
});

const jonah = {
  id: 'jonah-2027',
  title: 'Jonah',
  season: 'Spring 2027',
  label: 'Jonah · Spring 2027',
  tagline: 'Built to Last. Ready to Go.',
  blurb: 'Twelve weeks through Jonah. Choose one person you already know, pray for them by name, and take one step toward sharing the good news of Jesus.',
  rnmInvite: RNM_INVITE,
  bookCode: 'JON',
  bookLabel: 'Jonah',
  verse: { text: 'Salvation belongs to the LORD!', ref: 'Jonah 2:9', translation: 'ESV' },
  cover: '/jonah-cover.jpg',
  tile: '/jonah-tile.jpg', // the artwork on its home-screen tile
  accent: null, // same copper as James
  start: '2027-02-07',
  end: '2027-05-08',
  blocks: ['passage', 'theme', 'video', 'step'],
  goal: 1, // the Solo Guide asks for one HEAR response a week
  stepPrompt: 'Take one step',
  stepNoteLabel: 'What happened? (optional)',
  weeks: [
    {
      week: 1, start: '2027-02-07', end: '2027-02-13',
      passage: 'Jonah 1–4', chapters: [1, 2, 3, 4], video: trailer('237980', 2),
      theme: 'Kickoff',
      step: 'Choose one person you already know and begin praying for them by name.',
    },
    {
      week: 2, start: '2027-02-14', end: '2027-02-20',
      passage: 'Jonah 1:1–3', chapters: [1], video: video(1, '237981', 9),
      theme: 'Where are you running?',
      step: 'Send the text. Offer a specific time to catch up.',
    },
    {
      week: 3, start: '2027-02-21', end: '2027-02-27',
      passage: 'Jonah 1:4–6', chapters: [1], video: video(2, '237982', 8),
      theme: 'Pay attention',
      step: 'Ask how they’re really doing. Give them time to answer and ask a genuine follow-up.',
    },
    {
      week: 4, start: '2027-02-28', end: '2027-03-06',
      passage: 'Jonah 1:7–16', chapters: [1], video: video(3, '237983', 7),
      theme: 'Own your part',
      step: 'Make an overdue apology or take a concrete step to repair trust where you’ve caused harm. Give the person time to respond.',
    },
    {
      week: 5, start: '2027-03-07', end: '2027-03-13',
      passage: 'Jonah 1:17–2:10', chapters: [1, 2], video: video(4, '237984', 9),
      theme: 'Remember the mercy you needed',
      step: 'Put into everyday words what Jesus did for you and what changed. Pray for a chance to share it.',
    },
    {
      week: 6, start: '2027-03-14', end: '2027-03-20',
      passage: 'Jonah 3:1–5', chapters: [3], video: video(5, '237985', 8),
      theme: 'Take the opening',
      step: 'When faith comes up, ask, “Would you mind if I shared why Jesus matters to me?”',
    },
    {
      week: 7, start: '2027-03-21', end: '2027-03-27',
      passage: 'Jonah 3:6–10', chapters: [3], video: video(6, '237986', 9),
      theme: 'Give God room to work',
      step: 'Follow up on something they told you. If they’re open to it, ask how you can pray and offer to pray with them.',
    },
    {
      pause: true, start: '2027-03-28', end: '2027-04-03',
      theme: 'Easter pause',
      note: 'No reading this week. Celebrate the resurrection.',
    },
    {
      week: 8, start: '2027-04-04', end: '2027-04-10',
      passage: 'Jonah 4:1–4', chapters: [4], video: video(7, '237988', 9),
      theme: 'Get honest about resentment',
      step: 'Pray for someone you find hard to love and do one concrete thing for their good.',
    },
    {
      week: 9, start: '2027-04-11', end: '2027-04-17',
      passage: 'Jonah 4:5–11', chapters: [4], video: video(8, '237989', 6),
      theme: 'See who God sees',
      step: 'Invite someone to dinner, a game, a walk, or another ordinary part of your week.',
    },
    {
      week: 10, start: '2027-04-18', end: '2027-04-24',
      passage: 'Colossians 4:2–6', chapters: [4], bookCode: 'COL', bookLabel: 'Colossians',
      theme: 'Make the most of the opportunity',
      step: 'Pray for an opening and set up a time to reconnect. If they’re curious, offer to read a Gospel passage together.',
    },
    {
      week: 11, start: '2027-04-25', end: '2027-05-01',
      passage: 'Matthew 12:38–41', chapters: [12], bookCode: 'MAT', bookLabel: 'Matthew',
      theme: 'Tell the stories',
      step: 'Choose a step you’ll take in the next 30 days. Put a date on it and keep praying by name.',
    },
    {
      week: 12, start: '2027-05-02', end: '2027-05-08', optional: true,
      passage: '1 Peter 3:15–16', chapters: [3], bookCode: '1PE', bookLabel: '1 Peter',
      theme: 'Keep showing up',
      step: 'Follow up with the person you’ve been praying for and take the next step that fits the relationship.',
    },
  ],
};

export default jonah;
