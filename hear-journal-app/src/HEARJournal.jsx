import React, { useEffect, useMemo, useState } from 'react';
import {
  CHALLENGES, challengeById, defaultChallenge, numberedWeeks, weekByNumber,
  weekForDate as weekOf, currentWeekNumber, statusLabel, challengeStatus, bookFor,
} from './challenges';

// ---------------------------------------------------------------------------
// Bible.com (YouVersion) links
// ---------------------------------------------------------------------------
const TRANSLATIONS = {
  ESV: 59,
  NIV: 111,
  NLT: 116,
  NKJV: 114,
  CSB: 1713,
  KJV: 1,
};

const BOOKS = {
  genesis: 'GEN', exodus: 'EXO', leviticus: 'LEV', numbers: 'NUM', deuteronomy: 'DEU', joshua: 'JOS', judges: 'JDG', ruth: 'RUT',
  '1 samuel': '1SA', '2 samuel': '2SA', '1 kings': '1KI', '2 kings': '2KI', '1 chronicles': '1CH', '2 chronicles': '2CH',
  ezra: 'EZR', nehemiah: 'NEH', esther: 'EST', job: 'JOB', psalm: 'PSA', psalms: 'PSA', proverbs: 'PRO', ecclesiastes: 'ECC',
  'song of solomon': 'SNG', 'song of songs': 'SNG', isaiah: 'ISA', jeremiah: 'JER', lamentations: 'LAM', ezekiel: 'EZK', daniel: 'DAN',
  hosea: 'HOS', joel: 'JOL', amos: 'AMO', obadiah: 'OBA', jonah: 'JON', micah: 'MIC', nahum: 'NAM', habakkuk: 'HAB',
  zephaniah: 'ZEP', haggai: 'HAG', zechariah: 'ZEC', malachi: 'MAL', matthew: 'MAT', mark: 'MRK', luke: 'LUK', john: 'JHN',
  acts: 'ACT', romans: 'ROM', '1 corinthians': '1CO', '2 corinthians': '2CO', galatians: 'GAL', ephesians: 'EPH',
  philippians: 'PHP', colossians: 'COL', '1 thessalonians': '1TH', '2 thessalonians': '2TH', '1 timothy': '1TI', '2 timothy': '2TI',
  titus: 'TIT', philemon: 'PHM', hebrews: 'HEB', james: 'JAS', '1 peter': '1PE', '2 peter': '2PE', '1 john': '1JN',
  '2 john': '2JN', '3 john': '3JN', jude: 'JUD', revelation: 'REV',
};

function bibleUrl(bookCode, chapter, translation) {
  const id = TRANSLATIONS[translation] || TRANSLATIONS.ESV;
  return `https://www.bible.com/bible/${id}/${bookCode}.${chapter}.${translation}`;
}

// Turns "James 1:2-8", "Romans 8", or "James 1-2" into chapter links.
function parsePassage(text) {
  if (!text) return null;
  const m = text.trim().match(/^([1-3]?\s*[A-Za-z][A-Za-z ]*?)\s+(\d+)(?::[\d\s,–-]+)?(?:\s*[–-]\s*(\d+))?/);
  if (!m) return null;
  const name = m[1].toLowerCase().replace(/\s+/g, ' ').replace(/^([1-3])\s*/, '$1 ').trim();
  const code = BOOKS[name];
  if (!code) return null;
  const first = parseInt(m[2], 10);
  const last = m[3] ? parseInt(m[3], 10) : first;
  const chapters = [];
  for (let c = first; c <= Math.min(last, first + 10); c += 1) chapters.push(c);
  const bookLabel = name.replace(/\b\w/g, (ch) => ch.toUpperCase());
  return { code, bookLabel, chapters };
}

// The four roles the app acts on, as they're shown on screen. A man's role
// comes back lowercased from the server; anything we don't know shows nothing
// rather than guessing at a label.
const ROLE_LABELS = {
  pastor: 'Pastor', admin: 'Admin', leader: 'Leader', facilitator: 'Facilitator',
};
function roleLabel(role) {
  return ROLE_LABELS[String(role || '').toLowerCase()] || '';
}

// ---------------------------------------------------------------------------
// Dates (local time, never UTC)
// ---------------------------------------------------------------------------
function todayLocal() {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function parseLocal(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function formatDate(ymd, opts = { weekday: 'short', month: 'short', day: 'numeric' }) {
  if (!ymd) return '';
  return parseLocal(ymd).toLocaleDateString(undefined, opts);
}

// How many entries a week asks for. James's Field Guide check-in asks "did you
// journal at least twice?"; Jonah's Solo Guide asks for one. A week with no
// reading takes a single reflection.
const goalFor = (ch, w) => {
  if (!w || w.pause) return 0;
  if (!w.chapters || !w.chapters.length) return 1;
  return ch && ch.goal ? ch.goal : 2;
};

// An entry belongs to the challenge it was written in. Entries saved before
// challenges existed carry none, and belong to James.
const entryChallenge = (e) => (e.challenge || 'james-2026');

function entriesForWeek(entries, w, challengeId) {
  if (!w || w.pause) return [];
  return entries.filter((e) => entryChallenge(e) === challengeId
    && (e.week ? Number(e.week) === w.week : e.date >= w.start && e.date <= w.end));
}

function weekStatus(entries, w, today, ch) {
  const count = entriesForWeek(entries, w, ch.id).length;
  if (count >= goalFor(ch, w)) return { key: 'done', count };
  if (today >= w.start && today <= w.end) return { key: 'current', count };
  if (w.start > today) return { key: 'upcoming', count };
  return { key: count ? 'partial' : 'missed', count };
}

// ---------------------------------------------------------------------------
// Storage: entries are kept per email, so signing out never erases them
// ---------------------------------------------------------------------------
const USER_KEY = 'hear:user';
const entriesKey = (email) => `hear:entries:${email.trim().toLowerCase()}`;

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    return false;
  }
}

function loadEntries(email) {
  let list = readJSON(entriesKey(email), []);
  // One-time move of entries saved by the first version of the app
  const legacy = readJSON('hearEntries', null);
  if (Array.isArray(legacy) && legacy.length) {
    const ids = new Set(list.map((e) => e.id));
    list = [...list, ...legacy.filter((e) => !ids.has(e.id))];
    writeJSON(entriesKey(email), list);
    localStorage.removeItem('hearEntries');
  }
  return list;
}

const blankEntry = (weekNum, ch) => {
  const date = todayLocal();
  const wk = weekByNumber(ch, weekNum) || weekOf(ch, date);
  const onPlan = wk && !wk.pause;
  return {
    id: '',
    date,
    challenge: ch.id,
    week: onPlan ? wk.week : '',
    passage: onPlan ? wk.passage : '',
    highlight: '',
    explain: '',
    apply: '',
    respond: '',
  };
};

const STEPS = [
  { key: 'highlight', letter: 'H', name: 'Highlight', prompt: 'Write down the verse(s) that stood out.', placeholder: 'Copy the verse that grabbed you, with its reference.' },
  { key: 'explain', letter: 'E', name: 'Explain', prompt: 'What does it mean in context? What’s happening here? Who’s involved?', placeholder: 'Summarize what the passage is saying, and why.' },
  { key: 'apply', letter: 'A', name: 'Apply', prompt: 'How does this change how I live as a man? How does it shape my faith, work, family, and relationships?', placeholder: 'Be specific. What will you do differently this week?' },
  { key: 'respond', letter: 'R', name: 'Respond', prompt: 'Write a prayer or commitment to God based on what you learned.', placeholder: 'Lord, …' },
];

// ---------------------------------------------------------------------------
// Add to Home Screen
// ---------------------------------------------------------------------------
// Android/Chrome offers a real install prompt. It fires once, early, so catch it here.
let deferredInstall = null;
const installListeners = new Set();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    installListeners.forEach((fn) => fn(true));
  });
  window.addEventListener('appinstalled', () => {
    deferredInstall = null;
    installListeners.forEach((fn) => fn(false));
  });
}

function detectPlatform() {
  const ua = navigator.userAgent || '';
  const iOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (iOS) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

function isInstalled() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

const ShareIcon = () => (
  <svg width="18" height="22" viewBox="0 0 18 22" aria-hidden="true" style={{ display: 'inline-block', verticalAlign: '-4px', margin: '0 3px' }}>
    <path d="M9 1v13M5 5l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6 9H3a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V10a1 1 0 0 0-1-1h-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);
const DotsIcon = () => (
  <svg width="6" height="20" viewBox="0 0 6 20" aria-hidden="true" style={{ display: 'inline-block', verticalAlign: '-4px', margin: '0 5px' }}>
    <circle cx="3" cy="3" r="2" fill="currentColor" /><circle cx="3" cy="10" r="2" fill="currentColor" /><circle cx="3" cy="17" r="2" fill="currentColor" />
  </svg>
);

const INSTALL_STEPS = {
  ios: [
    <>Open this page in <b>Safari</b>.</>,
    <>Tap the Share button <ShareIcon /> at the bottom of the screen. On iPad it’s at the top.</>,
    <>Scroll down and tap <b>Add to Home Screen</b>.</>,
    <>Tap <b>Add</b>. The HB icon appears on your home screen.</>,
  ],
  android: [
    <>Open this page in <b>Chrome</b>.</>,
    <>Tap the menu <DotsIcon /> in the top-right corner.</>,
    <>Tap <b>Add to Home screen</b> or <b>Install app</b>.</>,
    <>Tap <b>Install</b> or <b>Add</b>. The HB icon appears on your home screen.</>,
  ],
};

function InstallGuide({ onClose }) {
  const detected = detectPlatform();
  const [tab, setTab] = useState(detected === 'android' ? 'android' : 'ios');
  const [canPrompt, setCanPrompt] = useState(!!deferredInstall);
  const installed = isInstalled();

  useEffect(() => {
    installListeners.add(setCanPrompt);
    return () => installListeners.delete(setCanPrompt);
  }, []);

  const promptInstall = async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    await deferredInstall.userChoice.catch(() => null);
    deferredInstall = null;
    setCanPrompt(false);
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="install-title"
      style={{ position: 'fixed', inset: 0, zIndex: 30, background: 'rgba(8,8,7,0.8)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}
      onClick={onClose}>
      <div className="panel" onClick={(e) => e.stopPropagation()}
        style={{ width: '100%', maxWidth: 560, borderRadius: '10px 10px 0 0', padding: '22px 20px calc(env(safe-area-inset-bottom) + 24px)', maxHeight: '90vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
          <h2 id="install-title" className="display" style={{ fontSize: 32 }}>Put it on your home screen</h2>
          <button className="btn btn-ghost btn-small" onClick={onClose} aria-label="Close">Close</button>
        </div>

        {installed ? (
          <p style={{ margin: '8px 0 4px' }}>You’re already using the home screen app. You’re all set.</p>
        ) : (
          <>
            <p className="muted" style={{ fontSize: 15, marginBottom: 16 }}>Opens full screen like an app, one tap from your home screen. Nothing to download from an app store.</p>

            {canPrompt && (
              <div style={{ marginBottom: 18 }}>
                <button className="btn btn-primary" onClick={promptInstall}>Install H.E.A.R. Journal</button>
                <p className="muted" style={{ fontSize: 14, marginTop: 8, textAlign: 'center' }}>Or follow the steps below.</p>
              </div>
            )}

            <div role="tablist" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 16 }}>
              {[['ios', 'iPhone / iPad'], ['android', 'Android']].map(([key, label]) => (
                <button key={key} role="tab" aria-selected={tab === key} className="btn btn-small"
                  style={{ background: tab === key ? 'var(--rust)' : 'transparent', color: tab === key ? '#fbf6ef' : 'var(--stone)', borderColor: tab === key ? '#b86a3e' : 'var(--line)' }}
                  onClick={() => setTab(key)}>{label}</button>
              ))}
            </div>

            <ol style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 12 }}>
              {INSTALL_STEPS[tab].map((step, i) => (
                // eslint-disable-next-line react/no-array-index-key
                <li key={i} style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                  <span className="letter" style={{ width: 32, height: 32, fontSize: 22 }} aria-hidden="true">{i + 1}</span>
                  <span style={{ paddingTop: 4 }}>{step}</span>
                </li>
              ))}
            </ol>

            {tab === 'ios' && detected === 'ios' && (
              <p className="muted" style={{ fontSize: 14, marginTop: 16 }}>In Chrome or another browser on iPhone, the Share button is in the address bar instead. Safari is the most reliable.</p>
            )}
            <p className="muted" style={{ fontSize: 14, marginTop: 16 }}>The first time you open it from your home screen, sign in once with your email and PIN. Your entries will be there.</p>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Small pieces
// ---------------------------------------------------------------------------
function Logo({ size = 56 }) {
  return <img src="/logo.png" alt="Heritage Brotherhood" width={size} height={Math.round(size * 0.9)} style={{ display: 'block' }} />;
}

function ReadLinks({ bookCode = 'JAS', bookLabel = 'James', chapters, translation }) {
  if (!chapters || !chapters.length) return null;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {chapters.map((c) => (
        <a key={c} className="chip" href={bibleUrl(bookCode, c, translation)} target="_blank" rel="noopener noreferrer">
          Read {bookLabel} {c}
        </a>
      ))}
    </div>
  );
}

function TranslationPicker({ value, onChange }) {
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <span className="label muted" style={{ fontSize: 14 }}>Bible version</span>
      <select className="field" style={{ width: 'auto', padding: '6px 34px 6px 10px', fontSize: 15 }} value={value} onChange={(e) => onChange(e.target.value)}>
        {Object.keys(TRANSLATIONS).map((t) => (
          <option key={t} value={t}>{t}</option>
        ))}
      </select>
    </label>
  );
}

function Tally({ count, goal }) {
  const boxes = [];
  for (let i = 0; i < goal; i += 1) boxes.push(<span key={i} className={`tally ${count > i ? 'on' : ''}`} />);
  let text = `${count} of ${goal} ${goal === 1 ? 'entry' : 'entries'}`;
  if (count >= goal) text = `${count} ${count === 1 ? 'entry' : 'entries'}. Goal met.`;
  return <span style={{ fontSize: 15 }}>{boxes}{text}</span>;
}

function WeekCard({ ch, w, count, isCurrent, translation, onJournal, step, onStep }) {
  const weeks = numberedWeeks(ch);
  const has = (b) => ch.blocks.includes(b);
  const book = bookFor(ch, w);

  if (w.pause) {
    return (
      <section className="panel" style={{ padding: 20, marginBottom: 20, textAlign: 'center' }}>
        <div className="ruled tracked" style={{ fontSize: 13 }}>{isCurrent ? 'This week' : 'Break'}</div>
        <h2 className="display" style={{ fontSize: 40, margin: '12px 0 2px' }}>{w.theme}</h2>
        <p className="muted" style={{ fontSize: 15, margin: '4px 0 0' }}>
          {formatDate(w.start, { month: 'short', day: 'numeric' })} – {formatDate(w.end, { month: 'short', day: 'numeric' })}
        </p>
        {w.note && <p style={{ marginTop: 12 }}>{w.note}</p>}
      </section>
    );
  }

  return (
    <section className="panel" style={{ padding: 20, marginBottom: 20 }}>
      <div className="ruled tracked" style={{ fontSize: 13 }}>
        Week {w.week} of {weeks.length}{w.optional ? ' · Optional' : ''}{isCurrent ? ' · This week' : ''}
      </div>
      <h2 className="display" style={{ fontSize: 50, textAlign: 'center', margin: '12px 0 2px' }}>{w.passage}</h2>
      <p className="display display-rust" style={{ fontSize: 28, textAlign: 'center' }}>{w.theme}</p>
      <p className="muted" style={{ textAlign: 'center', fontSize: 15, margin: '4px 0 16px' }}>
        {formatDate(w.start, { month: 'short', day: 'numeric' })} – {formatDate(w.end, { month: 'short', day: 'numeric' })}{w.phase ? ` · ${w.phase}` : ''}
      </p>

      {has('focus') && w.focus && (
        <div className="panel-framed" style={{ padding: '12px 14px', marginBottom: 16 }}>
          <div className="label copper">H.E.A.R. focus</div>
          <p>{w.focus}</p>
        </div>
      )}

      {w.chapters && w.chapters.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <ReadLinks bookCode={book.code} bookLabel={book.label} chapters={w.chapters} translation={translation} />
        </div>
      )}

      {/* On a phone iOS hands any RightNow Media content link to their app —
          every content path is claimed, so there is no way to keep a man in the
          browser. The link therefore goes straight to the session, which is
          right whenever their app is working, and the note below covers the two
          ways it fails: no Heritage access at all, or an app that can't see it. */}
      {has('video') && w.video && (
        <div style={{ marginBottom: 16 }}>
          <a className="btn btn-ghost" href={w.video.url} target="_blank" rel="noreferrer"
            style={{ display: 'block', textAlign: 'center', textDecoration: 'none' }}>
            ▶ Watch {w.video.label}
          </a>
          <p className="muted" style={{ fontSize: 13, marginTop: 7, lineHeight: 1.45 }}>
            {/* the path is not a link — only the Heritage link below is copper */}
            Won’t play? In the RightNow Media app, <strong style={{ color: 'var(--paper)', fontWeight: 600 }}>Profile → Accounts</strong> should
            list Heritage Church.{ch.rnmInvite ? ' ' : ''}
            {ch.rnmInvite && (
              <a className="copper" href={ch.rnmInvite} target="_blank" rel="noreferrer">
                Set up your free Heritage access
              </a>
            )}
          </p>
        </div>
      )}

      {has('step') && w.step && (
        <div className="panel-framed" style={{ padding: '12px 14px', marginBottom: 16 }}>
          <div className="label copper">{ch.stepPrompt || 'Take one step'}</div>
          <p style={{ margin: '4px 0 10px' }}>{w.step}</p>
          <StepMark ch={ch} week={w.week} step={step} onStep={onStep} />
        </div>
      )}

      <p style={{ marginBottom: 16 }}><Tally count={count} goal={goalFor(ch, w)} /></p>
      <button className="btn btn-primary" onClick={onJournal}>
        {w.chapters && w.chapters.length ? 'Journal this reading' : 'Write a reflection'}
      </button>
    </section>
  );
}

// The take-one-step checkmark, with an optional note behind it.
function StepMark({ ch, week, step, onStep }) {
  const done = !!(step && step.done);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState((step && step.note) || '');
  useEffect(() => { setNote((step && step.note) || ''); }, [step]);

  return (
    <div>
      <button className="btn btn-small"
        style={{ width: 'auto', display: 'inline-flex', alignItems: 'center', gap: 9,
          background: done ? 'var(--rust)' : 'transparent', color: done ? '#fbf6ef' : 'var(--stone)',
          borderColor: done ? '#b86a3e' : 'var(--line)' }}
        aria-pressed={done}
        onClick={() => onStep({ challenge: ch.id, week, done: !done, note })}>
        <span aria-hidden="true" style={{ fontFamily: 'var(--display)', fontSize: 16 }}>{done ? '✓' : '○'}</span>
        {done ? 'Step taken' : 'Mark this step done'}
      </button>
      {' '}
      <button className="link" style={{ background: 'none', border: 0, padding: 0, font: 'inherit', fontSize: 14 }}
        onClick={() => setOpen(!open)}>
        {open ? 'Hide note' : (note ? 'Edit note' : 'Add a note')}
      </button>
      {open && (
        <div style={{ marginTop: 10 }}>
          <label className="label" htmlFor={`stepnote-${week}`}>{ch.stepNoteLabel || 'Notes (optional)'}</label>
          <textarea id={`stepnote-${week}`} className="field" rows={3} style={{ marginTop: 6 }}
            value={note} onChange={(e) => setNote(e.target.value)}
            placeholder="Just for you. Who, what happened, what you noticed." />
          <button className="btn btn-ghost btn-small" style={{ marginTop: 8 }}
            onClick={() => { onStep({ challenge: ch.id, week, done, note }); setOpen(false); }}>Save note</button>
        </div>
      )}
      {!open && note && <p className="muted" style={{ fontSize: 14, marginTop: 8, whiteSpace: 'pre-wrap' }}>{note}</p>}
    </div>
  );
}

function ProgressBar({ entries, today, ch, compact }) {
  const weeks = numberedWeeks(ch);
  const done = weeks.filter((w) => weekStatus(entries, w, today, ch).key === 'done').length;
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${weeks.length}, 1fr)`, gap: 4 }} aria-hidden="true">
        {weeks.map((w) => {
          const st = weekStatus(entries, w, today, ch).key;
          const bg = st === 'done' ? 'var(--copper)' : st === 'current' ? 'rgba(207,129,80,0.35)' : 'var(--char)';
          return <span key={w.week} style={{ height: 8, borderRadius: 1, background: bg, border: st === 'current' ? '1px solid var(--copper)' : '1px solid var(--line)' }} />;
        })}
      </div>
      {!compact && <p className="muted" style={{ fontSize: 14, marginTop: 6 }}>{done} of {weeks.length} weeks complete</p>}
    </div>
  );
}

const STATUS_LABEL = { done: 'Complete', current: 'This week', upcoming: 'Upcoming', partial: 'Started', missed: 'Not journaled' };

// ---------------------------------------------------------------------------
// Weekly group board
// ---------------------------------------------------------------------------
const TileIcon = ({ d, size = 26 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d.map((p, i) => <path key={i} d={p} />)}
  </svg>
);
const ICON_PEN = ['M4 3h10l4 4v3', 'M4 3v18h7', 'M14 3v4h4', 'M20.5 13.5 15 19l-2.5.6.6-2.5 5.5-5.5a1.3 1.3 0 0 1 1.9 1.9Z'];
const ICON_CAL = ['M3 6.5a1.5 1.5 0 0 1 1.5-1.5h15A1.5 1.5 0 0 1 21 6.5v13a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19.5Z', 'M3 10h18', 'M8 3v4', 'M16 3v4'];
const ICON_STACK = ['M3 7h13a3 3 0 0 1 3 3v10H6a3 3 0 0 1-3-3Z', 'M6 4h13a3 3 0 0 1 3 3v10'];
const ICON_OUT = ['M10 21H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5', 'M16 16l4-4-4-4', 'M20 12H10'];
const ICON_PEOPLE = ['M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z', 'M2.5 20.5a6.5 6.5 0 0 1 13 0', 'M16.5 11.5a3 3 0 1 0 0-6', 'M17 14.5a5.5 5.5 0 0 1 4.5 6'];

const MegaphoneIcon = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true" style={{ flex: 'none' }}>
    <path d="M3 8.5v3a1.5 1.5 0 0 0 1.5 1.5H6l9 4V3L6 7H4.5A1.5 1.5 0 0 0 3 8.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M6 13v3.5a1 1 0 0 0 1 1h1.2a1 1 0 0 0 1-1V14" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
  </svg>
);

const NewDot = () => (
  <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: '50%', background: 'var(--copper)', boxShadow: '0 0 0 3px rgba(207,129,80,0.25)', display: 'inline-block', flex: 'none' }} />
);

// What the man has already seen on the board, per week, on this device
const seenKey = (email, week, chId) => `hear:seen:${String(email).toLowerCase()}:${chId}:${week}`;

function youTubeId(url) {
  const m = String(url).match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/);
  return m ? m[1] : null;
}

function VideoBlock({ url }) {
  const yt = youTubeId(url);
  if (yt) {
    return (
      <div style={{ position: 'relative', paddingTop: '56.25%', marginTop: 10, borderRadius: 6, overflow: 'hidden', border: '1px solid var(--line)' }}>
        <iframe title="Video" src={`https://www.youtube-nocookie.com/embed/${yt}`} allow="accelerometer; clipboard-write; encrypted-media; picture-in-picture" allowFullScreen
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }} />
      </div>
    );
  }
  let host = url;
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch (e) { /* keep raw */ }
  return <a className="chip" style={{ marginTop: 10 }} href={url} target="_blank" rel="noopener noreferrer">▶ Watch on {host}</a>;
}

function timeAgo(ms) {
  const mins = Math.round((Date.now() - ms) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  return days === 1 ? 'yesterday' : `${days}d ago`;
}

function Composer({ placeholder, initialBody = '', initialVideo = '', submitLabel, onSubmit, onCancel, busy }) {
  const [body, setBody] = useState(initialBody);
  const [video, setVideo] = useState(initialVideo);
  const [showVideo, setShowVideo] = useState(!!initialVideo);
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <textarea className="field" style={{ minHeight: 90 }} placeholder={placeholder} value={body} onChange={(e) => setBody(e.target.value)} />
      {showVideo ? (
        <input className="field" style={{ fontSize: 15 }} placeholder="Paste a YouTube, Instagram, Loom, Vimeo, Drive, or Dropbox link" value={video} onChange={(e) => setVideo(e.target.value)} />
      ) : (
        <button className="link" style={{ background: 'none', border: 0, padding: 0, font: 'inherit', justifySelf: 'start', fontSize: 14 }} onClick={() => setShowVideo(true)}>+ Add a video link</button>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn btn-primary btn-small" style={{ width: 'auto' }} disabled={busy} onClick={() => onSubmit(body, video, () => { setBody(''); setVideo(''); setShowVideo(false); })}>{busy ? 'Posting…' : submitLabel}</button>
        {onCancel && <button className="btn btn-ghost btn-small" onClick={onCancel}>Cancel</button>}
      </div>
    </div>
  );
}

function Post({ post, me, replies = [], onAction, depth = 0, room }) {
  const [replying, setReplying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const mine = post.memberKey === me.key;
  const removed = post.status === 'Removed';
  const liked = (post.likedBy || []).includes(me.key);
  const canReply = depth === 0 && (!post.announcement || post.allowReplies);

  const act = async (action, body, video, done) => {
    setBusy(true);
    await onAction({ action, id: post.id, body, videoUrl: video, parentId: action === 'create' ? post.id : undefined, week: post.week, room });
    setBusy(false);
    setReplying(false);
    setEditing(false);
    if (done) done();
  };

  return (
    <div style={{ marginLeft: depth ? 18 : 0, borderLeft: depth ? '1px solid var(--line)' : 'none', paddingLeft: depth ? 14 : 0 }}>
      <div className={post.announcement ? 'panel panel-framed' : 'panel'} style={{ padding: '14px 16px', marginBottom: 10, opacity: removed ? 0.6 : 1 }}>
        {post.announcement && (
          <div className="label copper" style={{ fontSize: 12, letterSpacing: '0.16em', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 7 }}>
            <MegaphoneIcon /> FROM {post.author.toUpperCase()}
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline' }}>
          <span className="label" style={{ fontSize: 15 }}>{post.author}{mine ? ' (you)' : ''}</span>
          <span className="muted" style={{ fontSize: 13 }}>{timeAgo(post.created)}{post.editedAt ? ' · edited' : ''}</span>
        </div>

        {removed ? (
          <p className="muted" style={{ fontStyle: 'italic', marginTop: 6 }}>Removed by a facilitator{post.moderatedBy ? ` · ${post.moderatedBy}` : ''}.</p>
        ) : editing ? (
          <div style={{ marginTop: 10 }}>
            <Composer initialBody={post.body} initialVideo={post.videoUrl} submitLabel="Save" busy={busy}
              onSubmit={(b, v) => act('edit', b, v)} onCancel={() => setEditing(false)} placeholder="Edit your post" />
          </div>
        ) : (
          <>
            {post.body && <p style={{ whiteSpace: 'pre-wrap', marginTop: 6 }}>{post.body}</p>}
            {post.videoUrl && <VideoBlock url={post.videoUrl} />}
          </>
        )}

        {post.status === 'Flagged' && me.canModerate && (
          <p className="copper" style={{ fontSize: 13, marginTop: 8 }}>Flagged for review ({post.flags})</p>
        )}

        {!editing && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
            {!removed && (
              <button className="btn btn-ghost btn-small" disabled={busy} aria-pressed={liked} onClick={() => act('like')}
                style={{ color: liked ? 'var(--copper)' : undefined, borderColor: liked ? 'var(--rust)' : undefined }}>
                {liked ? '★' : '☆'} {post.likes || 0}
              </button>
            )}
            {!removed && canReply && <button className="btn btn-ghost btn-small" onClick={() => setReplying(!replying)}>Reply</button>}
            {!removed && (mine || me.canModerate) && <button className="btn btn-ghost btn-small" onClick={() => setEditing(true)}>Edit</button>}
            {!removed && (mine || me.canModerate) && <button className="btn btn-ghost btn-small btn-danger" disabled={busy} onClick={() => { if (window.confirm(mine ? 'Remove your post?' : 'Remove this post? The man who wrote it will see that a facilitator removed it.')) act('remove'); }}>Remove</button>}
            {removed && me.canModerate && <button className="btn btn-ghost btn-small" disabled={busy} onClick={() => act('restore')}>Restore</button>}
            {!removed && !mine && !me.canModerate && <button className="btn btn-ghost btn-small" disabled={busy} onClick={() => { if (window.confirm('Flag this post for your facilitator to review?')) act('flag'); }}>Flag</button>}
          </div>
        )}
      </div>

      {replying && (
        <div style={{ marginLeft: 18, marginBottom: 12 }}>
          <Composer placeholder={`Reply to ${post.author}…`} submitLabel="Post reply" busy={busy}
            onSubmit={(b, v, done) => act('create', b, v, done)} onCancel={() => setReplying(false)} />
        </div>
      )}

      {replies.map((r) => <Post key={r.id} post={r} me={me} onAction={onAction} depth={depth + 1} room={room} />)}
    </div>
  );
}

function GroupBoard({ challengeId, week, token, onAuthFail, room, setRoom, onSeen }) {
  const [state, setState] = useState({ loading: true, posts: [], me: null, error: '' });
  const [busy, setBusy] = useState(false);
  const [announce, setAnnounce] = useState(false);
  const [allowReplies, setAllowReplies] = useState(false);

  const load = async () => {
    try {
      const data = await api(`posts?week=${week}&challenge=${encodeURIComponent(challengeId)}&room=${encodeURIComponent(room)}`, { token });
      setState({ loading: false, posts: data.posts, me: data.me, error: '' });
      if (onSeen) onSeen();
    } catch (e) {
      if (e.status === 401) { onAuthFail(); return; }
      setState({ loading: false, posts: [], me: null, error: e.offline ? 'You’re offline. The board needs a connection.' : e.message });
    }
  };

  useEffect(() => {
    setState((prev) => ({ ...prev, loading: true }));
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [week, token, room]);

  const onAction = async (payload) => {
    setBusy(true);
    try {
      await api('posts', { method: 'POST', body: { room, challenge: challengeId, ...payload, week: payload.week || week }, token });
      await load();
    } catch (e) {
      if (e.status === 401) { onAuthFail(); return; }
      window.alert(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (state.loading) return <p className="muted" style={{ fontSize: 15 }}>Loading your group…</p>;
  if (state.error) return <div className="panel" style={{ padding: 16 }}><p className="muted">{state.error}</p></div>;

  const top = state.posts.filter((p) => !p.parentId);
  const repliesFor = (id) => state.posts.filter((p) => p.parentId === id);

  const rooms = (state.me.rooms && state.me.rooms.length ? state.me.rooms : [{ id: room, name: room }]);
  const roomName = (rooms.find((r) => r.id === room) || {}).name || room;
  const pinned = top.filter((p) => p.announcement);
  const rest = top.filter((p) => !p.announcement);

  return (
    <section>
      {rooms.length > 1 && (
        <div role="tablist" style={{ display: 'grid', gridTemplateColumns: `repeat(${rooms.length}, 1fr)`, gap: 8, marginBottom: 14 }}>
          {rooms.map((r) => (
            <button key={r.id} role="tab" aria-selected={r.id === room} className="btn btn-small"
              style={{ background: r.id === room ? 'var(--rust)' : 'transparent', color: r.id === room ? '#fbf6ef' : 'var(--stone)', borderColor: r.id === room ? '#b86a3e' : 'var(--line)' }}
              onClick={() => setRoom(r.id)}>{r.name}</button>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', margin: '8px 0 6px' }}>
        <h2 className="display" style={{ fontSize: 30 }}>{roomName}</h2>
        {state.me.canModerate && (
          <span className="label copper" style={{ fontSize: 13 }}>
            {roleLabel(state.me.role) || (state.me.isAdmin ? 'Admin' : 'Facilitator')}
          </span>
        )}
      </div>
      <p className="muted" style={{ fontSize: 14, marginBottom: 14 }}>One verse you highlighted, one action you took. Week {week}.</p>

      <div className="panel" style={{ padding: 16, marginBottom: 18 }}>
        <Composer placeholder={announce ? 'Write to every group…' : `Share with ${roomName}…`} submitLabel={announce ? 'Post to every group' : 'Post'} busy={busy}
          onSubmit={(b, v, done) => onAction({ action: 'create', body: b, videoUrl: v, announcement: announce, allowReplies }).then(done)} />
        {state.me.isAdmin && (
          <div style={{ marginTop: 12, display: 'grid', gap: 8 }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 15 }}>
              <input type="checkbox" checked={announce} onChange={(e) => setAnnounce(e.target.checked)} /> Post to every group
            </label>
            {announce && (
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 15 }}>
                <input type="checkbox" checked={allowReplies} onChange={(e) => setAllowReplies(e.target.checked)} /> Let men reply in their own group
              </label>
            )}
          </div>
        )}
      </div>

      {pinned.map((p) => <Post key={p.id} post={p} me={state.me} replies={repliesFor(p.id)} onAction={onAction} room={room} />)}

      {rest.length === 0
        ? <div className="panel" style={{ padding: 18 }}><p className="muted">No posts yet this week. Be the first.</p></div>
        : rest.map((p) => <Post key={p.id} post={p} me={state.me} replies={repliesFor(p.id)} onAction={onAction} room={room} />)}
    </section>
  );
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Server sync
// ---------------------------------------------------------------------------
const isServerId = (id) => /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(id || ''));
const deletesKey = (email) => `hear:deletes:${email.trim().toLowerCase()}`;

async function api(path, { method = 'GET', body, token } = {}) {
  let res;
  try {
    res = await fetch(`/api/${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    const err = new Error('You appear to be offline.');
    err.offline = true;
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Something went wrong. Try again.');
    err.status = res.status;
    throw err;
  }
  return data;
}

export default function HEARJournal() {
  const [user, setUser] = useState(() => readJSON(USER_KEY, null));
  const [entries, setEntries] = useState(() => {
    const u = readJSON(USER_KEY, null);
    return u ? loadEntries(u.email) : [];
  });
  const [view, setView] = useState(() => {
    const u = readJSON(USER_KEY, null);
    if (!u || !u.token) return 'welcome';
    return 'home';
  });
  const [draft, setDraft] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [weekNum, setWeekNum] = useState(null);
  const [notice, setNotice] = useState('');
  const [syncState, setSyncState] = useState('idle'); // idle | syncing | synced | offline
  const [showInstall, setShowInstall] = useState(false);
  const [weekTab, setWeekTab] = useState('journal');
  const [room, setRoom] = useState('');
  const [installTip, setInstallTip] = useState(() => !isInstalled() && !readJSON('hear:installTipDismissed', false));
  const [alert, setAlert] = useState(null); // { fromKip, by, newPosts }
  const [steps, setSteps] = useState([]);
  const [events, setEvents] = useState({ configured: false, list: [], loaded: false });
  const [groupNews, setGroupNews] = useState('');

  const translation = (user && user.translation) || 'ESV';
  const boardOn = !!(user && user.board);
  // Who sees the Leaders tile: a facilitator (his own group), or a leader,
  // pastor or admin (all of them, plus the men nobody has placed yet).
  // Same test the roster endpoint uses. Gating the tile on the group resolving
  // meant a facilitator could end up with no tile and no explanation.
  const LEADERS_TILE_ROLES = ['facilitator', 'leader', 'pastor', 'admin'];
  const leadsAnything = !!(user && LEADERS_TILE_ROLES.includes(user.role));
  const today = todayLocal();
  // Which challenge the man is looking at. Defaults to whatever is running,
  // or the next one coming up, and he can switch to any of them.
  const challenge = challengeById(user && user.challengeId) || defaultChallenge(today);
  const thisWeek = weekOf(challenge, today);
  const thisWeekNo = currentWeekNumber(challenge, today);
  // Jonah is the default from the day James ends, two months before it starts.
  // Everything is readable; nothing should look like it is under way.
  const notStarted = challengeStatus(challenge, today) === 'upcoming';
  const stepFor = (chId, weekNo) => steps.find((x) => x.challenge === chId && Number(x.week) === Number(weekNo)) || null;
  const token = user && user.token;
  const email = user && user.email;

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(''), 3200);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

  // Two things were asked for after these men signed up: their site, and a
  // fuller name. The original form asked only for a first name, which is why
  // the roster is full of men called Chris. Ask each man once, together.
  useEffect(() => {
    if (!user || !user.token) return;
    const needsSite = !user.site && Array.isArray(user.sites) && user.sites.length > 0;
    const needsName = !String(user.name || '').trim().includes(' ');
    if (!needsSite && !needsName) return;
    const slot = `hear:profileAsked:${String(user.email).toLowerCase()}`;
    if (readJSON(slot, false)) return;
    writeJSON(slot, true);
    setView('needSite');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user && user.site, user && user.sites, user && user.name]);

  // A man doesn't put himself in a group — a facilitator does, without his
  // involvement. So the first time the app sees him in a different group, it
  // says so once, and never again.
  useEffect(() => {
    if (!user || !user.token || !user.email) return;
    const slot = `hear:groupKnown:${String(user.email).toLowerCase()}`;
    const now = (user.group && user.group.key) || '';
    const known = readJSON(slot, null);
    if (known === null) { writeJSON(slot, now); return; } // first run: nothing to announce
    if (known === now) return;
    writeJSON(slot, now);
    if (now) {
      const g = user.group;
      setGroupNews(`You’ve been added to ${g.name}${g.facilitator && !user.leadsGroup ? ` — led by ${g.facilitator}` : ''}.`);
    } else {
      setGroupNews('You’re no longer in a small group. Open Discussion is still open to you.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user && user.group && user.group.key, user && user.email]);

  const sorted = useMemo(
    () => [...entries].sort((a, b) => (b.date === a.date ? (b.created || 0) - (a.created || 0) : b.date.localeCompare(a.date))),
    [entries]
  );

  const doneWeeks = numberedWeeks(challenge).filter((w) => weekStatus(entries, w, today, challenge).key === 'done').length;
  const pendingCount = entries.filter((e) => !isServerId(e.id) || e.pending).length;

  const saveUser = (next) => {
    setUser(next);
    if (next) writeJSON(USER_KEY, next);
  };

  const cache = (list, forEmail = email) => {
    if (forEmail) writeJSON(entriesKey(forEmail), list);
  };

  const expireSession = () => {
    const u = readJSON(USER_KEY, null);
    if (u) writeJSON(USER_KEY, { ...u, token: null });
    setUser((prev) => (prev ? { ...prev, token: null } : prev));
    setView('welcome');
    setNotice('Please sign in again.');
  };

  // Push anything saved offline, apply offline deletes, then pull the server copy.
  const sync = async (tok, forEmail, localList) => {
    setSyncState('syncing');
    try {
      const deletes = readJSON(deletesKey(forEmail), []);
      for (const id of deletes) {
        // eslint-disable-next-line no-await-in-loop
        await api(`entries?id=${encodeURIComponent(id)}`, { method: 'DELETE', token: tok }).catch((e) => {
          if (e.offline || e.status === 401) throw e;
        });
      }
      writeJSON(deletesKey(forEmail), []);

      let working = [...localList];
      for (const e of localList.filter((x) => !isServerId(x.id) || x.pending)) {
        const body = { ...e, id: isServerId(e.id) ? e.id : undefined };
        // eslint-disable-next-line no-await-in-loop
        const { entry } = await api('entries', { method: 'POST', body: { entry: body }, token: tok });
        working = working.map((x) => (x.id === e.id ? entry : x));
        cache(working, forEmail); // record each upload so a dropped connection can't duplicate it
      }

      const { entries: server, steps: serverSteps } = await api('entries', { token: tok });
      setEntries(server);
      setSteps(serverSteps || []);
      cache(server, forEmail);
      setSyncState('synced');
    } catch (e) {
      if (e.status === 401) { expireSession(); return; }
      setSyncState(e.offline ? 'offline' : 'idle');
      if (!e.offline) setNotice(e.message);
    }
  };

  // Keep group, role, and board access current — a leader may change them in Notion any time
  // The church calendar. Read once when the app opens; it changes slowly.
  const loadEvents = async (tok) => {
    try {
      const r = await api('events', { token: tok });
      setEvents({ configured: !!r.configured, list: r.events || [], error: r.error || '', loaded: true });
    } catch (e) {
      if (e.status === 401) { expireSession(); return; }
      // Reachable but unhappy: still show the tile, and say so on the screen.
      setEvents({ configured: true, list: [], error: e.offline ? 'You’re offline.' : (e.message || 'Could not reach the church calendar.'), loaded: true });
    }
  };

  // Take-one-step: mark done/undone, or save the note behind it.
  const saveStep = async (next) => {
    setSteps((cur) => {
      const rest = cur.filter((x) => !(x.challenge === next.challenge && Number(x.week) === Number(next.week)));
      return [...rest, { ...next, id: (stepFor(next.challenge, next.week) || {}).id || '' }];
    });
    try {
      const { step } = await api('entries', { method: 'POST', body: { step: next }, token });
      setSteps((cur) => {
        const rest = cur.filter((x) => !(x.challenge === step.challenge && Number(x.week) === Number(step.week)));
        return [...rest, step];
      });
    } catch (e) {
      if (e.status === 401) { expireSession(); return; }
      setNotice(e.offline ? 'Saved here. It’ll sync when you’re back online.' : e.message);
    }
  };

  const refreshProfile = async (tok) => {
    try {
      const r = await api('auth', { method: 'POST', body: { action: 'me' }, token: tok });
      setUser((prev) => {
        if (!prev) return prev;
        const next = { ...prev, name: r.user.name || prev.name, group: r.user.group || null, rooms: r.user.rooms || prev.rooms || [], leadsGroup: !!r.user.leadsGroup, site: r.user.site || '', sites: r.user.sites || prev.sites || [], role: r.user.role || '', canModerate: !!r.user.canModerate, board: !!r.board };
        writeJSON(USER_KEY, next);
        return next;
      });
    } catch (e) {
      if (e.status === 401) expireSession();
    }
  };

  // Has anything new landed on the board — especially a message from a pastor?
  const checkBoard = async (tok, forEmail, week) => {
    try {
      const sum = await api(`posts?week=${week}&challenge=${encodeURIComponent(challenge.id)}&summary=1`, { token: tok });
      const seen = readJSON(seenKey(forEmail, week, challenge.id), 0);
      setAlert({
        fromKip: sum.latestAnnouncement > seen,
        by: sum.announcementBy || '',
        newPosts: sum.latestPost > seen ? sum.posts : 0,
      });
    } catch (e) {
      if (e.status === 401) expireSession();
      // offline or board off: no alert, nothing to say
    }
  };

  const markBoardSeen = (week) => {
    writeJSON(seenKey(email, week, challenge.id), Date.now());
    setAlert(null);
  };

  useEffect(() => {
    if (!token || !boardOn) return;
    if (thisWeekNo) checkBoard(token, email, thisWeekNo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, email, boardOn, thisWeekNo, challenge.id]);

  // Sync when the app opens and whenever the phone comes back online
  useEffect(() => {
    if (!token) return undefined;
    refreshProfile(token);
    loadEvents(token);
    sync(token, email, readJSON(entriesKey(email), []));
    const onOnline = () => sync(token, email, readJSON(entriesKey(email), []));
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, email]);

  // ---- actions
  const startNew = (num) => {
    setDraft(blankEntry(typeof num === 'number' ? num : undefined, challenge));
    setView('form');
  };

  const startEdit = (entry) => {
    setDraft({ ...entry });
    setView('form');
  };

  const saveDraft = async () => {
    if (!draft.passage.trim()) {
      setNotice('Add the passage you read.');
      return;
    }
    if (!STEPS.some((s) => draft[s.key].trim())) {
      setNotice('Write at least one part of H.E.A.R. before saving.');
      return;
    }
    const localId = draft.id || `local-${Date.now()}`;
    const record = { ...draft, id: localId, created: draft.created || Date.now(), pending: true };
    const optimistic = draft.id ? entries.map((e) => (e.id === draft.id ? record : e)) : [...entries, record];
    setEntries(optimistic);
    cache(optimistic);
    setDraft(null);
    setView(weekNum ? 'week' : 'home');

    try {
      const body = { ...record, id: isServerId(localId) ? localId : undefined };
      const { entry } = await api('entries', { method: 'POST', body: { entry: body }, token });
      setEntries((cur) => {
        const next = cur.map((e) => (e.id === localId ? entry : e));
        cache(next);
        return next;
      });
      setSyncState('synced');
      setNotice('Entry saved.');
    } catch (e) {
      if (e.status === 401) { expireSession(); return; }
      setSyncState(e.offline ? 'offline' : 'idle');
      setNotice(e.offline ? 'Saved on this phone. It will sync when you’re back online.' : `Saved on this phone, but not synced yet: ${e.message}`);
    }
  };

  const deleteEntry = async (id) => {
    if (!window.confirm('Delete this entry? This can’t be undone.')) return;
    const next = entries.filter((e) => e.id !== id);
    setEntries(next);
    cache(next);
    setOpenId(null);
    setView(weekNum ? 'week' : 'home');
    if (!isServerId(id)) { setNotice('Entry deleted.'); return; }
    try {
      await api(`entries?id=${encodeURIComponent(id)}`, { method: 'DELETE', token });
      setNotice('Entry deleted.');
    } catch (e) {
      if (e.status === 401) { expireSession(); return; }
      writeJSON(deletesKey(email), [...readJSON(deletesKey(email), []), id]);
      setNotice('Deleted here. It will be removed everywhere when you’re back online.');
    }
  };

  const signOut = () => {
    const warn = pendingCount
      ? `You have ${pendingCount} ${pendingCount === 1 ? 'entry' : 'entries'} not synced yet. Signing out now will lose ${pendingCount === 1 ? 'it' : 'them'}. Sign out anyway?`
      : 'Sign out of this device? Your entries are safe and will be here when you sign back in.';
    if (!window.confirm(warn)) return;
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(entriesKey(email));
    localStorage.removeItem(deletesKey(email));
    setUser(null);
    setEntries([]);
    setSyncState('idle');
    setView('welcome');
  };

  const downloadJournal = () => {
    const lines = [`H.E.A.R. JOURNAL — ${user.name}`, 'Real Manhood: Built to Last · The Book of James', ''];
    [...sorted].reverse().forEach((e) => {
      lines.push('========================================');
      lines.push(`${formatDate(e.date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}  |  ${e.passage}`);
      lines.push('');
      STEPS.forEach((s) => {
        if (e[s.key]) {
          lines.push(`${s.letter} — ${s.name.toUpperCase()}`);
          lines.push(e[s.key]);
          lines.push('');
        }
      });
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `HEAR-Journal-${today}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toast = notice ? (
    <div role="status" style={{ position: 'fixed', left: 16, right: 16, bottom: 'calc(env(safe-area-inset-bottom) + 16px)', zIndex: 20, display: 'flex', justifyContent: 'center' }}>
      <div className="panel" style={{ padding: '12px 16px', borderColor: 'var(--rust)', maxWidth: 520 }}>{notice}</div>
    </div>
  ) : null;

  // =========================================================================
  // WELCOME / SIGN IN
  // =========================================================================
  if (view === 'welcome' || !user || !user.token) {
    return (
      <Welcome
        initialEmail={(user && user.email) || ''}
        onSignedIn={(serverUser, tok, boardEnabled) => {
          const prior = readJSON(USER_KEY, null);
          const keep = prior && prior.email === serverUser.email ? prior : {};
          const u = { translation: 'ESV', ...keep, name: serverUser.name, email: serverUser.email, token: tok, group: serverUser.group || null, rooms: serverUser.rooms || [], leadsGroup: !!serverUser.leadsGroup, site: serverUser.site || '', sites: serverUser.sites || [], role: serverUser.role || '', canModerate: !!serverUser.canModerate, board: boardEnabled };
          saveUser(u);
          setEntries(loadEntries(u.email));
          setView('home');
        }}
      />
    );
  }

  // =========================================================================
  // FORM (new + edit)
  // =========================================================================
  if (view === 'form' && draft) {
    const wk = draft.week ? weekByNumber(challenge, draft.week) : null;
    const parsed = draft.week ? null : parsePassage(draft.passage);
    const set = (patch) => setDraft({ ...draft, ...patch });

    return (
      <div className="shell">
        {toast}
        <button className="btn btn-ghost btn-small" onClick={() => { setDraft(null); setView(weekNum ? 'week' : 'home'); }}>Back</button>

        <h1 className="display" style={{ fontSize: 44, margin: '22px 0 4px' }}>{draft.id ? 'Edit entry' : 'New entry'}</h1>
        <p className="muted" style={{ marginBottom: 24 }}>Read it. Journal it. Apply it.</p>

        <div style={{ marginBottom: 18 }}>
          <label className="label" htmlFor="week">Reading</label>
          <select id="week" className="field" style={{ marginTop: 6 }} value={draft.week}
            onChange={(e) => {
              const w = weekByNumber(challenge, e.target.value);
              set({ week: w ? w.week : '', passage: w ? w.passage : '', challenge: w ? challenge.id : '' });
            }}>
            {numberedWeeks(challenge).map((w) => (
              <option key={w.week} value={w.week}>Week {w.week}: {w.passage} ({w.theme})</option>
            ))}
            <option value="">A passage of my own</option>
          </select>
        </div>

        {!draft.week && (
          <div style={{ marginBottom: 18 }}>
            <label className="label" htmlFor="passage">Passage</label>
            <input id="passage" className="field" style={{ marginTop: 6 }} placeholder="e.g. Psalm 23" value={draft.passage} onChange={(e) => set({ passage: e.target.value })} />
            <span className="muted" style={{ fontSize: 14 }}>Any book of the Bible. We’ll link it for you.</span>
          </div>
        )}

        {wk && (
          <div className="panel" style={{ padding: 16, marginBottom: 18 }}>
            {wk.focus ? (
              <>
                <div className="label copper">H.E.A.R. focus</div>
                <p style={{ margin: '4px 0 12px' }}>{wk.focus}</p>
              </>
            ) : (
              <div className="label copper" style={{ marginBottom: 10 }}>{wk.theme || 'This week’s reading'}</div>
            )}
            <ReadLinks bookCode={bookFor(challenge, wk).code} bookLabel={bookFor(challenge, wk).label} chapters={wk.chapters} translation={translation} />
          </div>
        )}
        {parsed && (
          <div style={{ marginBottom: 18 }}>
            <ReadLinks bookCode={parsed.code} bookLabel={parsed.bookLabel} chapters={parsed.chapters} translation={translation} />
          </div>
        )}

        <div style={{ marginBottom: 28 }}>
          <label className="label" htmlFor="date">Date</label>
          <input id="date" type="date" className="field" style={{ marginTop: 6 }} value={draft.date} onChange={(e) => set({ date: e.target.value })} />
        </div>

        {STEPS.map((s) => (
          <section key={s.key} style={{ marginBottom: 26 }}>
            <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', marginBottom: 10 }}>
              <div className="letter" aria-hidden="true">{s.letter}</div>
              <div>
                <label htmlFor={s.key} className="display" style={{ fontSize: 28, display: 'block' }}>{s.name}</label>
                <p className="muted" style={{ fontSize: 15, lineHeight: 1.4 }}>{s.prompt}</p>
              </div>
            </div>
            <textarea id={s.key} className="field" placeholder={s.placeholder} value={draft[s.key]} onChange={(e) => set({ [s.key]: e.target.value })} />
          </section>
        ))}

        <button className="btn btn-primary" onClick={saveDraft}>Save entry</button>
      </div>
    );
  }

  // =========================================================================
  // SINGLE ENTRY
  // =========================================================================
  const opened = view === 'entry' ? entries.find((x) => x.id === openId) : null;
  if (opened) {
    const e = opened;
    const wk = e.week ? weekByNumber(challengeById(entryChallenge(e)) || challenge, e.week) : null;
    const parsed = wk ? null : parsePassage(e.passage);
    return (
      <div className="shell">
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <button className="btn btn-ghost btn-small" onClick={() => setView(weekNum ? 'week' : 'home')}>Back</button>
          <button className="btn btn-ghost btn-small" onClick={() => startEdit(e)}>Edit</button>
        </div>

        <p className="label muted" style={{ marginTop: 24 }}>{formatDate(e.date, { weekday: 'long', month: 'long', day: 'numeric' })}{wk ? ` · Week ${wk.week}` : ''}</p>
        <h1 className="display" style={{ fontSize: 52, margin: '4px 0 14px' }}>{e.passage}</h1>
        {wk ? <ReadLinks chapters={wk.chapters} translation={translation} /> : parsed && <ReadLinks bookCode={parsed.code} bookLabel={parsed.bookLabel} chapters={parsed.chapters} translation={translation} />}

        <div style={{ height: 1, background: 'var(--line)', margin: '26px 0' }} />

        {STEPS.filter((s) => e[s.key]).map((s) => (
          <section key={s.key} style={{ marginBottom: 28 }}>
            <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginBottom: 8 }}>
              <div className="letter" aria-hidden="true">{s.letter}</div>
              <h2 className="display" style={{ fontSize: 28 }}>{s.name}</h2>
            </div>
            <p style={{ whiteSpace: 'pre-wrap', fontSize: 18, lineHeight: 1.6 }}>{e[s.key]}</p>
          </section>
        ))}

        <button className="btn btn-ghost btn-danger btn-small" style={{ marginTop: 12 }} onClick={() => deleteEntry(e.id)}>Delete entry</button>
      </div>
    );
  }

  const entryList = (list) => (
    <div style={{ display: 'grid', gap: 10 }}>
      {list.map((e) => (
        <button key={e.id} className="panel entry-card" onClick={() => { setOpenId(e.id); setView('entry'); }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <span className="label muted" style={{ fontSize: 14 }}>{formatDate(e.date)}</span>
            {e.week ? <span className="label copper" style={{ fontSize: 14 }}>Week {e.week}</span> : null}
          </div>
          <div className="display" style={{ fontSize: 26, marginTop: 2 }}>{e.passage}</div>
          {e.highlight && (
            <p className="muted" style={{ fontSize: 15, marginTop: 4, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
              {e.highlight}
            </p>
          )}
        </button>
      ))}
    </div>
  );

  const openWeek = (num) => { setWeekNum(num); setView('week'); };
  const goHome = () => { setWeekNum(null); setView('home'); };

  // =========================================================================
  // PROFILE — display name and small group
  // =========================================================================
  if (view === 'profile' || view === 'needSite') {
    return <ProfileScreen user={user} token={token} askSite={view === 'needSite'} onDone={(updated) => {
      if (updated) {
        const next = { ...user, name: updated.name, group: updated.group || null, rooms: updated.rooms || [], leadsGroup: !!updated.leadsGroup, site: updated.site || '', role: updated.role, canModerate: !!updated.canModerate };
        saveUser(next);
      }
      setView('home');
    }} />;
  }

  // =========================================================================
  // THE PLAN (all 11 weeks)
  // =========================================================================
  if (view === 'plan') {
    let lastPhase = '';
    const notStartedPlan = challengeStatus(challenge, today) === 'upcoming';
    return (
      <div className="shell">
        <button className="btn btn-ghost btn-small" onClick={goHome}>Back</button>
        <h1 className="display" style={{ fontSize: 48, margin: '22px 0 4px' }}>{challenge.title}</h1>
        <p className="muted" style={{ marginBottom: 4 }}>{challenge.label} · {statusLabel(challenge, today, formatDate)}</p>
        <p className="muted" style={{ marginBottom: 16 }}>
          A week is checked off when you journal {goalFor(challenge, numberedWeeks(challenge)[0]) > 1 ? 'at least twice' : 'at least once'}.
        </p>
        <div style={{ marginBottom: 18 }}><ProgressBar entries={entries} today={today} ch={challenge} /></div>

        {challenge.rnmInvite && (
          <div className="panel-framed" style={{ padding: '14px 16px', marginBottom: 16 }}>
            <div className="display display-rust" style={{ fontSize: 22 }}>
              {notStartedPlan ? 'Before we start' : 'Watching the videos'}
            </div>
            <p style={{ fontSize: 15, marginTop: 4 }}>
              Every week of {challenge.title} has a short video on RightNow Media. Every Heritage man
              gets it free through the church{notStartedPlan ? ' — worth setting up now so you’re ready.' : '.'}
            </p>
            <a className="btn btn-ghost btn-small" href={challenge.rnmInvite} target="_blank" rel="noreferrer"
              style={{ width: 'auto', marginTop: 10, display: 'inline-block', textDecoration: 'none' }}>
              Set up your Heritage access
            </a>
          </div>
        )}

        <GroupStrip user={user}
          onManage={() => setView('leaders')}
          onOpenBoard={() => { if (thisWeekNo) { setWeekTab('board'); setRoom((user.group && user.group.key) || 'Open Discussion'); openWeek(thisWeekNo); } else { setView('plan'); } }} />

        {challenge.weeks.map((w) => {
          if (w.pause) {
            return (
              <div key={`pause-${w.start}`} style={{ margin: '18px 0 10px', textAlign: 'center' }}>
                <div className="ruled tracked" style={{ fontSize: 12 }}>{w.theme}</div>
                <p className="muted" style={{ fontSize: 14, marginTop: 6 }}>
                  {formatDate(w.start, { month: 'short', day: 'numeric' })} – {formatDate(w.end, { month: 'short', day: 'numeric' })}{w.note ? ` · ${w.note}` : ''}
                </p>
              </div>
            );
          }
          const st = weekStatus(entries, w, today, challenge);
          const header = w.phase && w.phase !== lastPhase ? w.phase : null;
          lastPhase = w.phase || lastPhase;
          const done = st.key === 'done';
          const current = today >= w.start && today <= w.end;
          return (
            <React.Fragment key={w.week}>
              {header && (
                <div style={{ margin: '22px 0 10px' }}>
                  <div className="ruled tracked" style={{ fontSize: 12 }}>{header}</div>
                  <p className="muted" style={{ fontSize: 14, textAlign: 'center', marginTop: 6 }}>{(challenge.phaseNotes || {})[header]}</p>
                </div>
              )}
              <button className="panel entry-card" style={{ marginBottom: 8, display: 'flex', gap: 14, alignItems: 'center', borderColor: current ? 'var(--copper)' : undefined }}
                onClick={() => openWeek(w.week)} aria-label={`Week ${w.week}, ${w.passage}, ${STATUS_LABEL[st.key]}`}>
                <span aria-hidden="true" style={{ width: 30, height: 30, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--rust)', borderRadius: 2, background: done ? 'var(--rust)' : 'transparent', color: done ? '#fbf6ef' : 'var(--copper)', fontFamily: 'var(--display)', fontSize: 20, paddingTop: 2 }}>
                  {done ? '✓' : w.week}
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span className="display" style={{ fontSize: 24, display: 'block' }}>{w.passage} <span className="display-rust" style={{ fontSize: 20 }}>{w.theme}</span></span>
                  <span className="muted" style={{ fontSize: 14 }}>
                    {formatDate(w.start, { month: 'short', day: 'numeric' })} – {formatDate(w.end, { month: 'short', day: 'numeric' })} · {STATUS_LABEL[st.key]}{st.count && !done ? ` (${st.count} of ${goalFor(challenge, w)})` : ''}
                  </span>
                </span>
              </button>
            </React.Fragment>
          );
        })}

        {challenge.closing && (
          <div className="panel-framed" style={{ padding: '14px 16px', marginTop: 18 }}>
            <div className="display display-rust" style={{ fontSize: 24 }}>{challenge.closing.when}</div>
            <p>{challenge.closing.note}</p>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // MEN'S EVENTS / ANNOUNCEMENTS
  // =========================================================================
  if (view === 'events') return <EventsScreen events={events} onBack={goHome} />;

  if (view === 'leaders') {
    return <LeadersScreen token={token} onBack={goHome} onAuthFail={expireSession} onChanged={() => refreshProfile(token)} />;
  }

  if (view === 'announcements') {
    return <AnnouncementsScreen challengeId={challenge.id} token={token} onBack={goHome} onAuthFail={expireSession}
      onOpenWeek={(wk) => { setWeekTab('board'); markBoardSeen(wk); openWeek(wk); }} />;
  }

  // =========================================================================
  // ALL CHALLENGES
  // =========================================================================
  if (view === 'challenges') {
    return (
      <div className="shell">
        {toast}
        <button className="btn btn-ghost btn-small" onClick={goHome}>Back</button>
        <h1 className="display" style={{ fontSize: 48, margin: '22px 0 4px' }}>Challenges</h1>
        <p className="muted" style={{ marginBottom: 20 }}>Every challenge the Brotherhood has walked through, and the one coming up. They all stay open — keep journaling in any of them.</p>
        {CHALLENGES.map((c) => {
          const weeks = numberedWeeks(c);
          const done = weeks.filter((w) => weekStatus(entries, w, today, c).key === 'done').length;
          const mine = entries.filter((e) => entryChallenge(e) === c.id).length;
          const here = c.id === challenge.id;
          return (
            <button key={c.id} className="panel entry-card"
              style={{ marginBottom: 12, padding: 18, borderColor: here ? 'var(--copper)' : undefined }}
              onClick={() => { saveUser({ ...user, challengeId: c.id }); setWeekNum(null); setView('home'); }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
                <span className="display display-rust" style={{ fontSize: 28 }}>{c.title}</span>
                <span className="label copper" style={{ fontSize: 13 }}>{statusLabel(c, today, formatDate)}</span>
              </div>
              <p className="muted" style={{ fontSize: 14, margin: '2px 0 8px' }}>{c.season} · {c.tagline}</p>
              <p style={{ fontSize: 15, marginBottom: 10 }}>{c.blurb}</p>
              <div style={{ marginBottom: 8 }}><ProgressBar entries={entries} today={today} ch={c} /></div>
              <span className="muted" style={{ fontSize: 14 }}>
                {mine} {mine === 1 ? 'entry' : 'entries'} · {done} of {weeks.length} weeks complete{here ? ' · open now' : ''}
              </span>
            </button>
          );
        })}
        <button className="btn btn-ghost btn-small" style={{ marginTop: 16 }} onClick={goHome}>Home</button>
      </div>
    );
  }

  // =========================================================================
  // ONE WEEK
  // =========================================================================
  if (view === 'week' && weekNum) {
    const w = weekByNumber(challenge, weekNum);
    if (!w) return <div className="shell"><button className="btn btn-ghost btn-small" onClick={goHome}>Home</button></div>;
    const list = sorted.filter((e) => entriesForWeek([e], w, challenge.id).length);
    const nums = numberedWeeks(challenge);
    const at = nums.findIndex((x) => x.week === weekNum);
    const prev = at > 0 ? nums[at - 1] : null;
    const next = at >= 0 && at < nums.length - 1 ? nums[at + 1] : null;
    return (
      <div className="shell">
        {toast}
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 18 }}>
          <button className="btn btn-ghost btn-small" onClick={() => setView('plan')}>All weeks</button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-ghost btn-small" disabled={!prev} style={{ opacity: prev ? 1 : 0.35 }} onClick={() => prev && setWeekNum(prev.week)} aria-label="Previous week">‹ Wk {prev ? prev.week : ''}</button>
            <button className="btn btn-ghost btn-small" disabled={!next} style={{ opacity: next ? 1 : 0.35 }} onClick={() => next && setWeekNum(next.week)} aria-label="Next week">Wk {next ? next.week : ''} ›</button>
          </div>
        </div>
        <WeekCard ch={challenge} w={w} count={list.length} isCurrent={today >= w.start && today <= w.end} translation={translation}
          onJournal={() => startNew(w.week)} step={stepFor(challenge.id, w.week)} onStep={saveStep} />
        <div role="tablist" style={{ display: 'grid', gridTemplateColumns: boardOn ? '1fr 1fr' : '1fr', gap: 8, margin: '10px 0 16px' }}>
          <button role="tab" aria-selected={weekTab === 'journal'} className="btn btn-small"
            style={{ background: weekTab === 'journal' ? 'var(--rust)' : 'transparent', color: weekTab === 'journal' ? '#fbf6ef' : 'var(--stone)', borderColor: weekTab === 'journal' ? '#b86a3e' : 'var(--line)' }}
            onClick={() => setWeekTab('journal')}>My entries</button>
          {boardOn && (
            <button role="tab" aria-selected={weekTab === 'board'} className="btn btn-small"
              style={{ background: weekTab === 'board' ? 'var(--rust)' : 'transparent', color: weekTab === 'board' ? '#fbf6ef' : 'var(--stone)', borderColor: weekTab === 'board' ? '#b86a3e' : 'var(--line)' }}
              onClick={() => setWeekTab('board')}>
              Group board{alert && (alert.fromKip || alert.newPosts > 0) && w.week === thisWeekNo ? ' •' : ''}
            </button>
          )}
        </div>

        {weekTab === 'board' && boardOn ? (
          <GroupBoard challengeId={challenge.id} week={w.week} token={token} onAuthFail={expireSession} room={room || (user.group && user.group.key) || 'Open Discussion'} setRoom={setRoom}
            onSeen={() => markBoardSeen(w.week)} />
        ) : (
          <>
            <h2 className="display" style={{ fontSize: 30, margin: '8px 0 12px' }}>Week {w.week} entries</h2>
            {list.length ? entryList(list) : <div className="panel" style={{ padding: 20 }}><p>No entries for this week yet.</p></div>}
          </>
        )}
        <button className="btn btn-ghost btn-small" style={{ marginTop: 20 }} onClick={goHome}>Home</button>
      </div>
    );
  }

  // =========================================================================
  // HOME
  // =========================================================================
  return (
    <div className="shell">
      {toast}
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
          <Logo size={42} />
          <div style={{ minWidth: 0 }}>
            <div className="display" style={{ fontSize: 23, lineHeight: 1 }}>Heritage Brotherhood</div>
            <button className="muted" style={{ fontSize: 14, background: 'none', border: 0, padding: 0, font: 'inherit', textAlign: 'left', cursor: 'pointer' }}
              onClick={() => setView('profile')}>{user.name}{user.site ? ` · ${user.site}` : ''} ✎</button>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 'none' }}>
          {boardOn && (
            <button className="btn btn-ghost btn-small" aria-label={alert && alert.fromKip ? 'Announcements, new message' : 'Announcements'}
              style={{ position: 'relative', width: 40, height: 40, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', borderColor: alert && alert.fromKip ? 'var(--rust)' : 'var(--line)' }}
              onClick={() => setView('announcements')}>
              <span className="copper" style={{ display: 'flex' }}><MegaphoneIcon size={19} /></span>
              {alert && alert.fromKip && (
                <span aria-hidden="true" style={{ position: 'absolute', top: -4, right: -4, width: 11, height: 11, borderRadius: '50%', background: 'var(--copper)', border: '2px solid var(--ink)' }} />
              )}
            </button>
          )}
          <button className="btn btn-ghost btn-small" aria-label="Sign out"
            style={{ width: 40, height: 40, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={signOut}>
            <span style={{ display: 'flex', color: 'var(--muted)' }}><TileIcon d={ICON_OUT} size={19} /></span>
          </button>
        </div>
      </header>

      {showInstall && <InstallGuide onClose={() => setShowInstall(false)} />}

      {groupNews && (
        <div className="panel-framed" style={{ padding: '12px 14px', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 12 }}>
          <span aria-hidden="true" className="copper" style={{ display: 'flex', flex: 'none' }}><TileIcon d={ICON_PEOPLE} size={20} /></span>
          <p style={{ flex: 1, fontSize: 15 }}>{groupNews}</p>
          <button className="btn btn-ghost btn-small" style={{ width: 'auto' }} aria-label="Dismiss" onClick={() => setGroupNews('')}>✕</button>
        </div>
      )}

      {installTip && (
        <div className="panel-framed" style={{ padding: '12px 14px', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 12 }}>
          <p style={{ flex: 1, fontSize: 15 }}>Put the Brotherhood app on your home screen so it’s one tap away.</p>
          <button className="btn btn-primary btn-small" style={{ width: 'auto' }} onClick={() => setShowInstall(true)}>Show me</button>
          <button className="btn btn-ghost btn-small" aria-label="Dismiss" onClick={() => { setInstallTip(false); writeJSON('hear:installTipDismissed', true); }}>✕</button>
        </div>
      )}

      <>
          {/* The band: where he is this week, and one tap into today's entry.
              A challenge that hasn't started yet says so instead — men can read
              every week of it, but nothing here pretends it is running. */}
          <div className="panel" style={{ padding: '13px 14px', marginBottom: 14 }}>
            {notStarted ? (
              <>
                <button style={{ width: '100%', background: 'none', border: 0, padding: 0, font: 'inherit', textAlign: 'left', cursor: 'pointer' }}
                  onClick={() => setView('plan')}>
                  <span className="label copper" style={{ fontSize: 13, display: 'block', marginBottom: 4 }}>
                    Coming up · {challenge.title}
                  </span>
                  <span className="display" style={{ fontSize: 22, display: 'block', lineHeight: 1.05 }}>
                    Starts {formatDate(challenge.start, { month: 'long', day: 'numeric' })}
                  </span>
                  <span className="muted" style={{ fontSize: 13 }}>
                    {numberedWeeks(challenge).length} weeks · read any of them now
                  </span>
                </button>
                <button className="btn btn-ghost" style={{ marginTop: 11 }} onClick={() => setView('plan')}>Look inside</button>
              </>
            ) : (
              <>
                <button style={{ width: '100%', background: 'none', border: 0, padding: 0, font: 'inherit', textAlign: 'left', cursor: 'pointer' }}
                  onClick={() => (thisWeekNo ? openWeek(thisWeekNo) : setView('plan'))}>
                  <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: 7 }}>
                    <span className="label copper" style={{ fontSize: 13 }}>
                      {thisWeek && thisWeek.pause ? thisWeek.theme : `Week ${thisWeek.week} · ${thisWeek.passage}`}
                    </span>
                    <span className="muted" style={{ fontSize: 13 }}>{doneWeeks} of {numberedWeeks(challenge).length} done</span>
                  </span>
                  <ProgressBar entries={entries} today={today} ch={challenge} compact />
                </button>
                {thisWeek && !thisWeek.pause && (
                  <button className="btn btn-primary" style={{ marginTop: 11 }} onClick={() => startNew(thisWeek.week)}>Write today’s entry</button>
                )}
              </>
            )}
          </div>

          {/* The launcher */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 22 }}>

            <button className="panel" style={{ position: 'relative', padding: 0, height: 140, overflow: 'hidden', border: '1px solid var(--rust)', textAlign: 'left', cursor: 'pointer' }}
              onClick={() => setView('plan')}>
              {challenge.tile && <img src={challenge.tile} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />}
              <span aria-hidden="true" style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, rgba(18,17,16,0.93) 34%, rgba(18,17,16,0.12) 100%)' }} />
              <span className="display" style={{ position: 'absolute', left: 15, right: 15, bottom: 13, fontSize: 23, lineHeight: 0.98, color: 'var(--bone)' }}>
                {challenge.title}<br />Challenge
              </span>
            </button>

            <button className="panel" style={{ padding: 15, height: 140, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'flex-start', textAlign: 'left', cursor: 'pointer' }}
              onClick={() => startNew(!notStarted && thisWeek && !thisWeek.pause ? thisWeek.week : undefined)}>
              <span className="copper" style={{ display: 'flex' }}><TileIcon d={ICON_PEN} /></span>
              <span className="display" style={{ fontSize: 23, lineHeight: 0.98 }}>H.E.A.R.<br />Journal</span>
            </button>

            {events.configured && (
              <button className="panel" style={{ padding: 15, height: 140, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'flex-start', textAlign: 'left', cursor: 'pointer' }}
                onClick={() => setView('events')}>
                <span className="copper" style={{ display: 'flex' }}><TileIcon d={ICON_CAL} /></span>
                <span>
                  <span className="display" style={{ fontSize: 23, lineHeight: 0.98, display: 'block' }}>Men’s<br />Events</span>
                  {events.error
                    ? <span className="muted" style={{ fontSize: 13 }}>Not loading</span>
                    : events.list.length > 0 && <span className="muted" style={{ fontSize: 13 }}>{events.list.length} coming up</span>}
                </span>
              </button>
            )}

            {CHALLENGES.length > 1 && (
              <button className="panel" style={{ padding: 15, height: 140, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'flex-start', textAlign: 'left', cursor: 'pointer' }}
                onClick={() => setView('challenges')}>
                <span className="copper" style={{ display: 'flex' }}><TileIcon d={ICON_STACK} /></span>
                <span className="display" style={{ fontSize: 23, lineHeight: 0.98 }}>All<br />Challenges</span>
              </button>
            )}

            {leadsAnything && (
              <button className="panel" style={{ padding: 15, height: 140, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'flex-start', textAlign: 'left', cursor: 'pointer' }}
                onClick={() => setView('leaders')}>
                <span className="copper" style={{ display: 'flex' }}><TileIcon d={ICON_PEOPLE} /></span>
                <span>
                  <span className="display" style={{ fontSize: 23, lineHeight: 0.98, display: 'block' }}>Leaders</span>
                  <span className="muted" style={{ fontSize: 13 }}>
                    {user.leadsGroup && user.group ? `${user.group.size} ${user.group.size === 1 ? 'man' : 'men'} in your group` : 'Groups and assignments'}
                  </span>
                </span>
              </button>
            )}

          </div>

          {boardOn && (
            <button className="panel entry-card" style={{ marginBottom: 20, padding: '14px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}
              onClick={() => { setWeekTab('board'); openWeek(thisWeekNo); }}>
              <span>
                <span className="display" style={{ fontSize: 22, display: 'flex', alignItems: 'center', gap: 9 }}>
                  Group board
                  {alert && (alert.fromKip || alert.newPosts > 0) && <NewDot />}
                </span>
                <span className="muted" style={{ fontSize: 14 }}>
                  {alert && alert.newPosts > 0 ? `${alert.newPosts} new ${alert.newPosts === 1 ? 'post' : 'posts'} this week` : 'This week’s group conversation'}
                </span>
              </span>
              <span className="label copper" style={{ fontSize: 14 }}>Open ›</span>
            </button>
          )}
      </>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '8px 0 12px' }}>
        <h2 className="display" style={{ fontSize: 30 }}>Your entries</h2>
        <span className="muted" style={{ fontSize: 15 }}>{entries.length}</span>
      </div>

      {sorted.length === 0 ? (
        <div className="panel" style={{ padding: 20 }}>
          <p>Nothing here yet. Read this week’s passage, then write your first H.E.A.R. entry.</p>
        </div>
      ) : entryList(sorted)}

      <footer style={{ marginTop: 36, display: 'grid', gap: 16 }}>
        <TranslationPicker value={translation} onChange={(t) => saveUser({ ...user, translation: t })} />
        {!isInstalled() && (
          <p style={{ fontSize: 14 }}>
            <button className="link" style={{ background: 'none', border: 0, padding: 0, font: 'inherit' }} onClick={() => setShowInstall(true)}>Add the Brotherhood app to your home screen</button>
          </p>
        )}
        <p className="muted" style={{ fontSize: 14 }}>
          {syncState === 'syncing' && 'Syncing… '}
          {syncState !== 'syncing' && pendingCount > 0 && `${pendingCount} ${pendingCount === 1 ? 'entry' : 'entries'} waiting to sync. `}
          {syncState !== 'syncing' && pendingCount === 0 && 'Synced to your account. Sign in on any device to see your entries. '}
          <button className="link" style={{ background: 'none', border: 0, padding: 0, font: 'inherit' }} onClick={downloadJournal}>Download a copy</button>
        </p>
      </footer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Profile: how your name shows on the board, and which group you're in
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Men's events, mirrored from the church calendar
// ---------------------------------------------------------------------------
function eventDay(ymd) {
  const d = parseLocal(ymd);
  return { dow: d.toLocaleDateString(undefined, { weekday: 'short' }), day: d.getDate(), mon: d.toLocaleDateString(undefined, { month: 'short' }) };
}

function clockLabel(hhmm) {
  if (!hhmm) return 'All day';
  const [h, m] = hhmm.split(':').map(Number);
  const ampm = h < 12 ? 'AM' : 'PM';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, '0')} ${ampm}`;
}

function EventsScreen({ events, onBack }) {
  const list = events.list || [];
  return (
    <div className="shell">
      <button className="btn btn-ghost btn-small" onClick={onBack}>Back</button>
      <h1 className="display" style={{ fontSize: 44, margin: '22px 0 4px' }}>Men’s Events</h1>
      <p className="muted" style={{ marginBottom: 20 }}>Straight from the church calendar. Updates on its own.</p>

      {!events.loaded && <div className="panel" style={{ padding: 20 }}><p className="muted">Loading…</p></div>}

      {events.loaded && !events.configured && (
        <div className="panel" style={{ padding: 20 }}>
          <p>The calendar isn’t connected yet.</p>
          <p className="muted" style={{ fontSize: 14, marginTop: 8 }}>Once the church calendar feed is added, Men’s events show up here on their own.</p>
        </div>
      )}

      {events.loaded && events.configured && events.error && (
        <div className="panel panel-framed" style={{ padding: 20 }}>
          <div className="label copper" style={{ fontSize: 13, marginBottom: 6 }}>The calendar didn’t load</div>
          <p>{events.error}</p>
          <p className="muted" style={{ fontSize: 14, marginTop: 8 }}>Your events are safe in Church Center — this is only the link into them.</p>
        </div>
      )}

      {events.loaded && events.configured && !events.error && list.length === 0 && (
        <div className="panel" style={{ padding: 20 }}>
          <p>Nothing on the calendar yet.</p>
          <p className="muted" style={{ fontSize: 14, marginTop: 8 }}>New Men’s events appear here as they’re scheduled.</p>
        </div>
      )}

      {list.map((e) => {
        const d = eventDay(e.date);
        return (
          <div key={e.id} className="panel" style={{ padding: 14, marginBottom: 10, display: 'flex', gap: 14 }}>
            <div style={{ flex: 'none', width: 54, textAlign: 'center', borderRight: '1px solid var(--line)', paddingRight: 12 }}>
              <div className="label copper" style={{ fontSize: 12, letterSpacing: '0.16em', textTransform: 'uppercase' }}>{d.dow}</div>
              <div className="display" style={{ fontSize: 32, lineHeight: 1 }}>{d.day}</div>
              <div className="label" style={{ fontSize: 12, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--muted)' }}>{d.mon}</div>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="display" style={{ fontSize: 25, lineHeight: 1, color: 'var(--bone)' }}>{e.title}</div>
              <div className="muted" style={{ fontSize: 14, marginTop: 5 }}>
                {clockLabel(e.time)}{e.location ? ` · ${e.location}` : ''}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                {e.site && (
                  <span className="label copper" style={{ border: '1px solid var(--line)', borderRadius: 2, fontSize: 12, letterSpacing: '0.1em', textTransform: 'uppercase', padding: '3px 7px' }}>{e.site}</span>
                )}
                {e.url && (
                  <a className="btn btn-ghost btn-small" href={e.url} target="_blank" rel="noreferrer"
                    style={{ width: 'auto', textDecoration: 'none', padding: '6px 12px' }}>
                    {e.linkLabel || 'Details'} ↗
                  </a>
                )}
              </div>
            </div>
          </div>
        );
      })}

      <button className="btn btn-ghost btn-small" style={{ marginTop: 16 }} onClick={onBack}>Home</button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Announcements: the church-wide posts, gathered out of the board
// ---------------------------------------------------------------------------
function AnnouncementsScreen({ challengeId, token, onBack, onAuthFail, onOpenWeek }) {
  const [state, setState] = useState({ loading: true, list: [], error: '' });
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const r = await api(`posts?challenge=${encodeURIComponent(challengeId)}&announcements=1`, { token });
        if (live) setState({ loading: false, list: r.announcements || [], error: '' });
      } catch (e) {
        if (e.status === 401) { onAuthFail(); return; }
        if (live) setState({ loading: false, list: [], error: e.offline ? 'You’re offline.' : e.message });
      }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [challengeId, token]);

  return (
    <div className="shell">
      <button className="btn btn-ghost btn-small" onClick={onBack}>Back</button>
      <h1 className="display" style={{ fontSize: 44, margin: '22px 0 4px' }}>Announcements</h1>
      <p className="muted" style={{ marginBottom: 20 }}>From the pastor and the leaders. Newest first.</p>

      {state.loading && <div className="panel" style={{ padding: 20 }}><p className="muted">Loading…</p></div>}
      {state.error && <div className="panel" style={{ padding: 20 }}><p className="copper">{state.error}</p></div>}

      {!state.loading && !state.error && state.list.length === 0 && (
        <div className="panel" style={{ padding: 20 }}><p>Nothing posted yet.</p></div>
      )}

      {state.list.map((a) => (
        <div key={a.id} className="panel" style={{ padding: 16, marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 8 }}>
            <span className="copper" style={{ display: 'flex' }}><MegaphoneIcon size={16} /></span>
            <span className="label copper" style={{ flex: 1, fontSize: 13 }}>{a.author} · Week {a.week}</span>
            <span className="muted" style={{ fontSize: 13 }}>{timeAgo(a.created)}</span>
          </div>
          {a.body && <p style={{ whiteSpace: 'pre-wrap', lineHeight: 1.45 }}>{a.body}</p>}
          {a.videoUrl && <div style={{ marginTop: 10 }}><VideoBlock url={a.videoUrl} /></div>}
          <button className="btn btn-ghost btn-small" style={{ marginTop: 12 }} onClick={() => onOpenWeek(a.week)}>
            {a.allowReplies ? 'Reply on the board' : 'Open the board'}
          </button>
        </div>
      ))}

      <button className="btn btn-ghost btn-small" style={{ marginTop: 16 }} onClick={onBack}>Home</button>
    </div>
  );
}

// Which group a man is in, stated plainly and always on screen during a challenge.
// A man never puts himself in a group, so if the app doesn't tell him, nothing does.
function GroupStrip({ user, onOpenBoard, onManage }) {
  const g = user.group || null;
  return (
    <div className="panel" style={{ padding: '12px 14px', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 12 }}>
      <span aria-hidden="true" className="copper" style={{ display: 'flex', flex: 'none' }}><TileIcon d={ICON_PEOPLE} size={20} /></span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="label copper" style={{ fontSize: 12, display: 'block' }}>Your group</span>
        {g ? (
          <>
            <span className="display" style={{ fontSize: 20, display: 'block', lineHeight: 1.05 }}>{g.name}</span>
            <span className="muted" style={{ fontSize: 13 }}>
              {user.leadsGroup
                ? `You lead it · ${g.size} ${g.size === 1 ? 'man' : 'men'}`
                : `Led by ${g.facilitator || 'your facilitator'}`}
              {g.meets ? ` · ${g.meets}` : ''}
            </span>
          </>
        ) : (
          <>
            <span className="display" style={{ fontSize: 20, display: 'block', lineHeight: 1.05 }}>Not in a group yet</span>
            <span className="muted" style={{ fontSize: 13 }}>Ask a facilitator to add you. Open Discussion is open to every man.</span>
          </>
        )}
      </span>
      {user.leadsGroup && onManage
        ? <button className="btn btn-ghost btn-small" style={{ width: 'auto', flex: 'none' }} onClick={onManage}>Manage</button>
        : g && onOpenBoard && <button className="btn btn-ghost btn-small" style={{ width: 'auto', flex: 'none' }} onClick={onOpenBoard}>Board</button>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// LEADERS — a facilitator's roster, and for a pastor or admin, every group
// plus the men nobody has picked up yet.
//
// Names and sites only. Nothing here reaches any man's journal.
// ---------------------------------------------------------------------------
// "3 days ago" reads faster than a date when you're scanning for who's drifting.
function seenLabel(ymd) {
  if (!ymd) return 'not seen yet';
  const d = Math.round((Date.parse(`${todayLocal()}T00:00:00`) - Date.parse(`${ymd}T00:00:00`)) / 86400000);
  if (Number.isNaN(d)) return 'not seen yet';
  if (d <= 0) return 'today';
  if (d === 1) return 'yesterday';
  if (d < 7) return `${d} days ago`;
  if (d < 14) return 'last week';
  if (d < 60) return `${Math.round(d / 7)} weeks ago`;
  return `${Math.round(d / 30)} months ago`;
}

// Men who have drifted are the ones worth noticing, so say so in copper.
function SeenTag({ ymd }) {
  const stale = !ymd || (Date.parse(`${todayLocal()}T00:00:00`) - Date.parse(`${ymd}T00:00:00`)) / 86400000 >= 14;
  return <span className={stale ? 'copper' : 'muted'} style={{ fontSize: 13 }}>{seenLabel(ymd)}</span>;
}

function LeadersScreen({ token, onBack, onAuthFail, onChanged }) {
  const [state, setState] = useState({ loading: true, error: '', data: null });
  const [picking, setPicking] = useState(null); // groupKey we're adding to
  const [filter, setFilter] = useState('');
  const [busyKey, setBusyKey] = useState('');
  const [labelDraft, setLabelDraft] = useState(null);
  const [flash, setFlash] = useState('');

  const load = async () => {
    try {
      const d = await api('roster', { token });
      setState({ loading: false, error: '', data: d });
      setLabelDraft(null);
    } catch (e) {
      if (e.status === 401) { onAuthFail(); return; }
      setState({ loading: false, error: e.message || 'Could not load the roster.', data: null });
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const assign = async (memberKey, groupKey, name, fromName) => {
    if (fromName && groupKey) {
      // Moving a man out of someone else's group is never silent.
      if (!window.confirm(`${name} is in ${fromName}. Move him?`)) return;
    }
    setBusyKey(memberKey);
    try {
      const r = await api('roster', { method: 'POST', body: { action: 'assign', memberKey, groupKey }, token });
      setFlash(groupKey ? `${r.name || name} added to ${r.groupName}.` : `${r.name || name} removed from the group.`);
      setPicking(null);
      setFilter('');
      await load();
      if (onChanged) onChanged();
    } catch (e) {
      if (e.status === 401) { onAuthFail(); return; }
      setFlash(e.message);
    } finally {
      setBusyKey('');
    }
  };

  const saveLabel = async (groupKey, name, meets) => {
    setBusyKey(`label:${groupKey}`);
    try {
      await api('roster', { method: 'POST', body: { action: 'label', groupKey, name, meets }, token });
      setFlash('Group details saved.');
      await load();
      if (onChanged) onChanged();
    } catch (e) {
      if (e.status === 401) { onAuthFail(); return; }
      setFlash(e.message);
    } finally {
      setBusyKey('');
    }
  };

  if (state.loading) {
    return <div className="shell"><button className="btn btn-ghost btn-small" onClick={onBack}>Back</button><p className="muted" style={{ marginTop: 24 }}>Loading the roster…</p></div>;
  }
  if (state.error || !state.data) {
    return (
      <div className="shell">
        <button className="btn btn-ghost btn-small" onClick={onBack}>Back</button>
        <p className="muted" style={{ marginTop: 24 }}>{state.error}</p>
      </div>
    );
  }

  const { me, groups, men, unassigned } = state.data;
  const mine = me.isFacilitator ? groups.find((g) => g.key === me.myGroupKey) : null;
  const shown = me.isAdmin ? groups : (mine ? [mine] : []);

  const picker = (groupKey) => {
    const q = filter.trim().toLowerCase();
    const list = men
      .filter((m) => !m.leads && m.groupKey !== groupKey)
      .filter((m) => !q || m.name.toLowerCase().includes(q));
    return (
      <div className="panel" style={{ padding: 14, marginTop: 10 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
          <input className="field" style={{ flex: 1 }} value={filter} autoFocus
            onChange={(e) => setFilter(e.target.value)} placeholder="Find a man by name…" />
          <button className="btn btn-ghost btn-small" style={{ width: 'auto' }} onClick={() => { setPicking(null); setFilter(''); }}>Done</button>
        </div>
        {list.length === 0 && <p className="muted" style={{ fontSize: 14 }}>Nobody left to add.</p>}
        <div style={{ display: 'grid', gap: 6, maxHeight: 340, overflowY: 'auto' }}>
          {list.map((m) => (
            <button key={m.key} className="panel entry-card" style={{ padding: '11px 13px', textAlign: 'left' }}
              disabled={busyKey === m.key} onClick={() => assign(m.key, groupKey, m.name, m.groupName)}>
              <span style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline' }}>
                <span>
                  {m.name || m.key}{m.site ? <span className="muted" style={{ fontSize: 13 }}> · {m.site}</span> : null}
                  <br /><SeenTag ymd={m.lastSeen} />
                </span>
                {m.groupName
                  ? <span className="muted" style={{ fontSize: 13 }}>in {m.groupName}</span>
                  : <span className="copper" style={{ fontSize: 13 }}>Add</span>}
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="shell">
      <button className="btn btn-ghost btn-small" onClick={onBack}>Back</button>
      <h1 className="display" style={{ fontSize: 44, margin: '22px 0 4px' }}>Leaders</h1>
      <p className="muted" style={{ marginBottom: 20 }}>
        Who’s in which group. You can see names here — never anyone’s journal.
      </p>

      {flash && (
        <div className="panel-framed" style={{ padding: '11px 13px', marginBottom: 16, display: 'flex', gap: 10, alignItems: 'center' }}>
          <p style={{ flex: 1, fontSize: 15 }}>{flash}</p>
          <button className="btn btn-ghost btn-small" style={{ width: 'auto' }} aria-label="Dismiss" onClick={() => setFlash('')}>✕</button>
        </div>
      )}

      {me.isAdmin && unassigned && (
        <div className="panel-framed" style={{ padding: '14px 16px', marginBottom: 22 }}>
          <div className="display display-rust" style={{ fontSize: 22 }}>Not in a group ({unassigned.length})</div>
          {unassigned.length === 0
            ? <p style={{ fontSize: 15, marginTop: 4 }}>Every man is in a group.</p>
            : (
              <>
                <p className="muted" style={{ fontSize: 14, margin: '4px 0 10px' }}>These men will drift if nobody picks them up.</p>
                <div style={{ display: 'grid', gap: 7 }}>
                  {unassigned.map((m) => (
                    <div key={m.key} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline', fontSize: 15 }}>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        {m.name || m.key}{m.site ? <span className="muted" style={{ fontSize: 13 }}> · {m.site}</span> : null}
                      </span>
                      <SeenTag ymd={m.lastSeen} />
                    </div>
                  ))}
                </div>
              </>
            )}
        </div>
      )}

      {shown.length === 0 && (
        <p className="muted">No groups yet. A group starts when a pastor or admin gives a man the Facilitator role in Notion.</p>
      )}

      {shown.map((g) => {
        const isMine = g.key === me.myGroupKey;
        const canEdit = me.isAdmin || isMine;
        const editing = labelDraft && labelDraft.key === g.key;
        const lim = g.limits || { name: 30, meets: 50 };
        return (
          <div key={g.key} style={{ marginBottom: 26 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
              <h2 className="display" style={{ fontSize: 28 }}>{g.name}</h2>
              <span className="muted" style={{ fontSize: 13, flex: 'none' }}>{g.members.length} {g.members.length === 1 ? 'man' : 'men'}</span>
            </div>
            <p className="muted" style={{ fontSize: 14, marginBottom: g.meets ? 2 : 10 }}>
              Led by {g.facilitator}{isMine ? ' (you)' : ''}
            </p>
            {g.meets && <p className="copper" style={{ fontSize: 14, marginBottom: 10 }}>{g.meets}</p>}

            {canEdit && (editing ? (
              <div style={{ display: 'grid', gap: 8, marginBottom: 12 }}>
                <label>
                  <span className="label" style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Group name</span>
                    <span className="muted" style={{ fontSize: 12 }}>{labelDraft.name.length}/{lim.name}</span>
                  </span>
                  <input className="field" style={{ marginTop: 4 }} maxLength={lim.name} value={labelDraft.name} autoFocus
                    onChange={(e) => setLabelDraft({ ...labelDraft, name: e.target.value })}
                    placeholder={`${g.facilitator}’s group`} />
                </label>
                <label>
                  <span className="label" style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>When and where you meet</span>
                    <span className="muted" style={{ fontSize: 12 }}>{labelDraft.meets.length}/{lim.meets}</span>
                  </span>
                  <input className="field" style={{ marginTop: 4 }} maxLength={lim.meets} value={labelDraft.meets}
                    onChange={(e) => setLabelDraft({ ...labelDraft, meets: e.target.value })}
                    placeholder="Tuesdays 6:30pm · my place" />
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn btn-primary btn-small" style={{ width: 'auto' }} disabled={busyKey === `label:${g.key}`}
                    onClick={() => saveLabel(g.key, labelDraft.name, labelDraft.meets)}>Save</button>
                  <button className="btn btn-ghost btn-small" style={{ width: 'auto' }} onClick={() => setLabelDraft(null)}>Cancel</button>
                </div>
              </div>
            ) : (
              <button className="btn btn-ghost btn-small" style={{ width: 'auto', marginBottom: 12 }}
                onClick={() => setLabelDraft({ key: g.key, name: g.groupName || '', meets: g.meets || '' })}>
                {g.groupName || g.meets ? 'Edit name and meeting details' : 'Name this group and say when you meet'}
              </button>
            ))}

            <div style={{ display: 'grid', gap: 6 }}>
              {g.members.length === 0 && <p className="muted" style={{ fontSize: 14 }}>Nobody in this group yet.</p>}
              {g.members.map((m) => (
                <div key={m.key} className="panel" style={{ padding: '11px 13px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <span style={{ flex: 1, minWidth: 0, fontSize: 15 }}>
                    {m.name || m.key}{m.site ? <span className="muted" style={{ fontSize: 13 }}> · {m.site}</span> : null}
                    <br /><SeenTag ymd={m.lastSeen} />
                  </span>
                  {canEdit && (
                    <button className="btn btn-ghost btn-small btn-danger" style={{ width: 'auto', flex: 'none' }} disabled={busyKey === m.key}
                      onClick={() => { if (window.confirm(`Remove ${m.name || 'him'} from ${g.name}? He stays in Open Discussion.`)) assign(m.key, '', m.name, ''); }}>
                      Remove
                    </button>
                  )}
                </div>
              ))}
            </div>

            {canEdit && (picking === g.key
              ? picker(g.key)
              : <button className="btn btn-ghost btn-small" style={{ marginTop: 10 }} onClick={() => { setPicking(g.key); setFilter(''); }}>Add men</button>)}
          </div>
        );
      })}

      <button className="btn btn-ghost btn-small" style={{ marginTop: 10 }} onClick={onBack}>Home</button>
    </div>
  );
}

function ProfileScreen({ user, token, onDone, askSite }) {
  const [name, setName] = useState(user.name || '');
  const [site, setSite] = useState(user.site || '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const group = user.group || null;
  const needsName = !String(user.name || '').trim().includes(' ');
  const needsSite = !user.site;
  const asks = (needsName ? 1 : 0) + (needsSite ? 1 : 0);
  const sites = user.sites && user.sites.length ? user.sites : ['Barrington', 'Lake Zurich', 'Round Lake', 'n/a'];

  const save = async () => {
    if (!name.trim()) { setError('Enter the name you want on your posts.'); return; }
    setBusy(true);
    setError('');
    try {
      const r = await api('auth', { method: 'POST', body: { action: 'profile', name: name.trim(), site }, token });
      onDone(r.user);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <div className="shell">
      <button className="btn btn-ghost btn-small" onClick={() => onDone(null)}>Back</button>
      <h1 className="display" style={{ fontSize: 44, margin: '22px 0 4px' }}>{askSite ? (asks > 1 ? 'Two quick things' : 'One quick thing') : 'Your details'}</h1>
      <p className="muted" style={{ marginBottom: 24 }}>
        {askSite
          ? [
            needsName && 'Adding your last initial helps your facilitator find you in the list.',
            needsSite && 'Your site means you see the Men’s events near you.',
          ].filter(Boolean).join(' ')
          : 'Your journal stays private either way. This is only how you appear on the group board.'}
      </p>

      <div style={{ display: 'grid', gap: 18 }}>
        <label>
          <span className="label">Name on your posts</span>
          <input className="field" style={{ marginTop: 6 }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Chris G." />
          <span className="muted" style={{ fontSize: 14 }}>First name and last initial — there’s more than one Mike, and it’s how your facilitator finds you in the list.</span>
        </label>

        <div>
          <span className="label">Your group</span>
          {group ? (
            <div className="panel" style={{ padding: '14px 16px', marginTop: 8 }}>
              <p className="display" style={{ fontSize: 22 }}>{group.name}</p>
              {user.leadsGroup
                ? <p className="muted" style={{ fontSize: 14, marginTop: 4 }}>You lead this group — {group.size} {group.size === 1 ? 'man' : 'men'}. Manage it from Leaders on the home screen.</p>
                : <p className="muted" style={{ fontSize: 14, marginTop: 4 }}>Led by {group.facilitator || 'your facilitator'}. You can post here and in Open Discussion.</p>}
              {group.meets && <p className="copper" style={{ fontSize: 14, marginTop: 4 }}>{group.meets}</p>}
            </div>
          ) : (
            <p className="muted" style={{ fontSize: 14, marginTop: 8 }}>
              You’re not in a small group yet — you can still post in Open Discussion. Ask a facilitator to add you.
            </p>
          )}
        </div>

        <div>
          <span className="label">Your church site</span>
          <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
            {sites.map((x) => (
              <button key={x} className="panel entry-card" style={{ padding: '14px 16px', borderColor: x === site ? 'var(--copper)' : undefined }} onClick={() => setSite(x)}>
                <span style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                  <span>{x === 'n/a' ? 'None of these' : x}</span>
                  {x === site && <span className="copper">✓</span>}
                </span>
              </button>
            ))}
          </div>
        </div>

        {error && <p role="alert" className="copper" style={{ fontSize: 15 }}>{error}</p>}
        <button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Welcome + sign in: the Brotherhood logo is the hero
// ---------------------------------------------------------------------------
function PinInput({ id, value, onChange, autoFocus }) {
  return (
    <input
      id={id}
      className="field"
      style={{ marginTop: 6, letterSpacing: '0.6em', fontSize: 26, textAlign: 'center', fontFamily: 'var(--display)' }}
      type="password"
      inputMode="numeric"
      pattern="[0-9]*"
      autoComplete="off"
      maxLength={4}
      autoFocus={autoFocus}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 4))}
    />
  );
}

function Welcome({ initialEmail, onSignedIn }) {
  const [step, setStep] = useState('email'); // email | pin | create
  const [email, setEmail] = useState(initialEmail || '');
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (fn) => {
    setBusy(true);
    setError('');
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  const submitEmail = (ev) => {
    ev.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setError('Enter a valid email.'); return; }
    run(async () => {
      const r = await api('auth', { method: 'POST', body: { action: 'check', email } });
      setPin('');
      setPin2('');
      if (r.exists && r.hasPin) setStep('pin');
      else { setName(r.name || ''); setStep('create'); }
    });
  };

  const submitPin = (ev) => {
    ev.preventDefault();
    if (pin.length !== 4) { setError('Enter your 4-digit PIN.'); return; }
    run(async () => {
      const r = await api('auth', { method: 'POST', body: { action: 'signin', email, pin } });
      onSignedIn(r.user, r.token, r.board);
    });
  };

  const submitCreate = (ev) => {
    ev.preventDefault();
    if (!name.trim()) { setError('Enter your name.'); return; }
    if (pin.length !== 4) { setError('Choose a 4-digit PIN.'); return; }
    if (pin !== pin2) { setError('The two PINs don’t match.'); return; }
    run(async () => {
      const r = await api('auth', { method: 'POST', body: { action: 'signin', email, pin, name } });
      onSignedIn(r.user, r.token, r.board);
    });
  };

  return (
    <div style={{ minHeight: '100vh' }}>
      {/* The Brotherhood, not whichever challenge happens to be running. */}
      <div style={{ maxWidth: 520, margin: '0 auto', display: 'flex', justifyContent: 'center', padding: '56px 24px 20px' }}>
        <Logo size={150} />
      </div>
      <div className="shell" style={{ paddingTop: 8, maxWidth: 520 }}>
        <div className="ruled tracked" style={{ fontSize: 14, marginBottom: 18 }}>Heritage Brotherhood</div>

        {step === 'email' && (
          <form onSubmit={submitEmail} noValidate style={{ display: 'grid', gap: 14 }}>
            <label>
              <span className="label">Email</span>
              <input className="field" style={{ marginTop: 6 }} type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            {error && <p role="alert" className="copper" style={{ fontSize: 15 }}>{error}</p>}
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Checking…' : 'Continue'}</button>
          </form>
        )}

        {step === 'pin' && (
          <form onSubmit={submitPin} noValidate style={{ display: 'grid', gap: 14 }}>
            <p className="muted" style={{ fontSize: 15 }}>{email}</p>
            <label htmlFor="pin">
              <span className="label">Your 4-digit PIN</span>
              <PinInput id="pin" value={pin} onChange={setPin} autoFocus />
            </label>
            {error && <p role="alert" className="copper" style={{ fontSize: 15 }}>{error}</p>}
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
            <p className="muted" style={{ fontSize: 14 }}>Forgot your PIN? Ask a Brotherhood leader to reset it, then sign in and choose a new one.</p>
            <button type="button" className="link" style={{ background: 'none', border: 0, padding: 0, font: 'inherit', justifySelf: 'start' }} onClick={() => { setStep('email'); setError(''); }}>Use a different email</button>
          </form>
        )}

        {step === 'create' && (
          <form onSubmit={submitCreate} noValidate style={{ display: 'grid', gap: 14 }}>
            <p className="muted" style={{ fontSize: 15 }}>Setting up {email}</p>
            <label>
              <span className="label">Your name</span>
              <input className="field" style={{ marginTop: 6 }} autoComplete="name" placeholder="Chris G." value={name} onChange={(e) => setName(e.target.value)} />
              <span className="muted" style={{ fontSize: 14 }}>First name and last initial — there’s more than one Mike, and it’s how your facilitator finds you.</span>
            </label>
            <label htmlFor="newpin">
              <span className="label">Choose a 4-digit PIN</span>
              <PinInput id="newpin" value={pin} onChange={setPin} />
            </label>
            <label htmlFor="newpin2">
              <span className="label">Enter it again</span>
              <PinInput id="newpin2" value={pin2} onChange={setPin2} />
            </label>
            {error && <p role="alert" className="copper" style={{ fontSize: 15 }}>{error}</p>}
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Setting up…' : 'Start journaling'}</button>
            <p className="muted" style={{ fontSize: 14 }}>You’ll use this email and PIN to see your journal on any phone or computer. Your entries are encrypted and stored under an anonymous member key, so no one browsing the Brotherhood’s records can read them or tell they’re yours.</p>
            <button type="button" className="link" style={{ background: 'none', border: 0, padding: 0, font: 'inherit', justifySelf: 'start' }} onClick={() => { setStep('email'); setError(''); }}>Use a different email</button>
          </form>
        )}

      </div>
    </div>
  );
}
