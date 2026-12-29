import { changePassword, configured, rpc, signIn, signOut, signUp, signedIn, SignedOut } from './api.js';
import { ART, avatarOf, avatarSvg, BG_COLOURS, COLOURS, DEFAULTS, EXTRAS, EYES, HAIR, HAIR_COLOURS, HAIR_GROUPS, MOUTHS, SKIN } from './avatar.js';
import { bare, CHECKLISTS, crate, FOODS, medal, pizza, RARITIES, reelItems, shrink, spin, TIER_ODDS, TIERS } from './fun.js';
import { DECOR, DECOR_SLOTS } from './decor.js';
import { canPaint, house, MOOD, roomMood, scene } from './house.js';
import { canPush, currentSub, installed, isApple, permission, subscribe } from './push.js';
import { $, $$, addDays, ago, clock, dayNum, dayOf, DAYS, esc, frequency, mins, niceDate, plural, range, relDay, shortDay, until, weekday } from './util.js';

let S = null;               // everything the server lets this person see
const ui = { week: 0, only: false, slot: 'hair', look: null, audience: null, authMode: 'in', pending: new Set(), me: 'avatar', board: 'feed', filter: 'all', who: null, older: [], found: null, photos: null, badgesOf: null };

// ── Looking things up ───────────────────────────────────────────────────────
const member = (id) => S.members.find((m) => m.id === id) ?? { id, name: '?' };
const choreOf = (a) => S.chores.find((c) => c.id === a.chore);
const roomById = (id) => S.rooms.find((r) => r.id === id);
const roomOf = (a) => roomById(choreOf(a).room);
const job = (id) => S.assignments.find((a) => a.id === id);
const inWeek = (w) => S.assignments.filter((a) => a.week === w);
const nameOf = (id) => (id === S.me ? 'you' : member(id).name);
const isAre = (id) => (id === S.me ? 'You’re' : `${member(id).name}’s`);
const face = (id, size = '') => `<span class="face ${size}">${avatarSvg(avatarOf(member(id)), { view: 'head', label: esc(member(id).name) })}</span>`;
const everyone = (r) => r.people.length === S.members.length;
const onNow = (x) => !x.event || x.event === S.event?.id;
const pools = () => [...new Map(S.rooms.filter((r) => r.people.length > 1).map((r) => [r.pool, r.people])).entries()].sort((a, b) => b[1].length - a[1].length);
const poolName = (people) => (people.length === S.members.length ? 'Whole apartment' : `Just ${listNames(people)}`);
const listNames = (ids) => { const n = [...ids].sort((a, b) => (b === S.me) - (a === S.me)).map(nameOf); return n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n.at(-1)}`; };
const unvoted = () => S.chores.filter((c) => c.active && !c.onceOn && c.myVote == null && c.people.length > 1);
const othersAsks = () => S.requests.filter((q) => q.from !== S.me);
const myOffers = () => S.requests.filter((q) => q.from === S.me).flatMap((q) => q.offers.map((o) => ({ ...o, q })));
const cap = (s) => s[0].toUpperCase() + s.slice(1);

const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.500 5 5L19.500 7"/></svg>';

// ── Loading and saving ──────────────────────────────────────────────────────
function setState(next) {
  S = next;
  try { localStorage.setItem('state', JSON.stringify(S)); } catch { /* storage full or blocked: fine */ }
  const theme = member(S.me).theme;
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('theme', theme); } catch { /* fine */ }
  if (filtered()) loadFeed();
  $('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
}
async function refresh() { setState(await rpc('app_state')); render(); }

async function poll() {
  if (document.hidden || !S || !signedIn() || ui.pending.size) return;
  try { if ((await rpc('app_version')) !== S.version && !ui.pending.size) await refresh(); } catch (err) { if (err instanceof SignedOut) boot(); }
}
setInterval(poll, 15000);
document.addEventListener('visibilitychange', poll);
window.addEventListener('focus', poll);

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 3400);
}

/** Run a server action, then reload. Returns false (and says why) if it failed. */
async function send(fn, args, { done, key = fn, keepSheet } = {}) {
  if (ui.pending.has(key)) return false;
  ui.pending.add(key);
  try {
    const out = await rpc(fn, args);
    setState(await rpc('app_state'));
    if (!keepSheet) closeSheet();
    if (done) toast(typeof done === 'function' ? done(out) : done);
    return true;
  } catch (err) {
    if (err instanceof SignedOut) { boot(); return false; }
    toast(err.message);
    try { setState(await rpc('app_state')); } catch { /* keep what we have */ }
    return false;
  } finally { ui.pending.delete(key); render(); }
}

function confetti(from) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const b = from?.getBoundingClientRect() ?? { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
  for (let i = 0; i < 22; i++) {
    const el = Object.assign(document.createElement('i'), { className: 'confetti' });
    Object.assign(el.style, { left: `${b.left + b.width / 2}px`, top: `${b.top + b.height / 2}px`, background: COLOURS[i % 9] });
    document.body.append(el);
    const x = (Math.random() - 0.5) * 260, y = -60 - Math.random() * 170;
    el.animate([{ transform: 'none' }, { transform: `translate(${x}px, ${y}px) rotate(${x * 2}deg)`, offset: 0.4 }, { transform: `translate(${x * 1.3}px, ${y + 380}px) rotate(${x * 5}deg)`, opacity: 0 }], { duration: 1100 + Math.random() * 400, easing: 'ease-out' }).onfinish = () => el.remove();
  }
}

// ── Sheets ──────────────────────────────────────────────────────────────────
let lastFocus = null;
function openSheet(title, html) {
  if (!$('.scrim')) lastFocus = document.activeElement;
  const at = $('.sheet')?.getAttribute('aria-label') === title ? [$('.sheet').scrollTop, ...$$('.sheet .slots, .sheet .strip').map((x) => x.scrollLeft)] : null; // redrawn in place
  $('#sheet-root').innerHTML = `<div class="scrim" data-act="scrim"><div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}" tabindex="-1">
    <div class="sheet-top"><h2>${esc(title)}</h2><button class="close" data-act="close" aria-label="Close">×</button></div>${html}</div></div>`;
  document.body.style.overflow = 'hidden';
  $('.sheet').focus({ preventScroll: true });
  if (at) { $('.sheet').style.animation = 'none'; $('.sheet').scrollTop = at[0]; $$('.sheet .slots, .sheet .strip').forEach((x, i) => { x.scrollLeft = at[i + 1] ?? 0; }); }
}
function closeSheet() {
  if (!$('.scrim')) return;
  $('#sheet-root').innerHTML = '';
  document.body.style.overflow = '';
  if (lastFocus?.isConnected) lastFocus.focus({ preventScroll: true });
}
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') closeSheet();
  if (ev.key === 'Tab' && $('.sheet')) { // keep the keyboard inside the sheet
    const f = $$('button, input, select, textarea, a[href]', $('.sheet')).filter((x) => !x.disabled && x.offsetParent);
    if (ev.shiftKey && (document.activeElement === f[0] || document.activeElement === $('.sheet'))) { ev.preventDefault(); f.at(-1).focus(); }
    else if (!ev.shiftKey && document.activeElement === f.at(-1)) { ev.preventDefault(); f[0].focus(); }
  }
});

// ── Pieces ──────────────────────────────────────────────────────────────────
function jobRow(a, { showWho } = {}) {
  const c = choreOf(a), done = a.status === 'done', late = a.status !== 'done' && a.due < S.today;
  const asked = S.requests.some((q) => q.assignment === a.id);
  const when = done ? `Done by ${nameOf(a.doneBy)}` : a.status === 'missed' ? 'Last week' : relDay(a.due, S.today);
  return `<div class="row ${done ? 'done' : ''}"><button class="row-main" data-act="job" data-id="${a.id}"><span class="emoji">${esc(c.emoji)}</span>
    <span class="grow"><b>${esc(c.name)}</b><span class="small muted"><span class="${late && a.status === 'open' ? 'late' : ''}">${when}</span>, ${esc(roomOf(a).name)}${showWho && !done ? `, ${esc(nameOf(a.assignee))}` : ''}${asked ? ', cover wanted' : ''}</span></span>
    <span class="pts num">${a.points} pt${a.points === 1 ? '' : 's'}</span></button>
    ${showWho && a.assignee !== S.me && !done ? face(a.assignee) : `<button class="tick" ${done ? 'data-done' : ''} data-act="${done ? 'undo' : 'tick'}" data-id="${a.id}" aria-label="${done ? 'Undo' : 'Mark done'}: ${esc(c.name)}" ${done && a.doneBy !== S.me ? 'disabled' : ''}>${TICK}</button>`}</div>`;
}

function askCard(q) {
  const a = job(q.assignment);
  if (!a) return '';
  const c = choreOf(a), mineToSwap = swappable(q).length;
  return `<div class="card loud"><div class="row-main">${face(q.from)}<span class="grow"><b>${esc(member(q.from).name)} needs cover for ${esc(c.name.toLowerCase())}</b>
    <span class="small">${esc(niceDate(a.due))}, worth ${plural(a.points, 'point')}${q.note ? `. “${esc(q.note)}”` : ''}</span></span></div>
    <div class="btns"><button class="btn" data-act="take" data-id="${q.id}">I’ll do it</button>${mineToSwap ? `<button class="btn quiet" data-act="swap" data-id="${q.id}">${q.offers.some((o) => o.from === S.me) ? 'Swap offered' : 'Offer a swap'}</button>` : ''}</div></div>`;
}
const swappable = (q) => S.assignments.filter((a) => a.assignee === S.me && a.status === 'open' && roomOf(a).people.includes(q.from));

function offerCard(o) {
  const theirs = job(o.assignment), yours = job(o.q.assignment);
  if (!theirs || !yours) return '';
  return `<div class="card loud"><div class="row-main">${face(o.from)}<span class="grow"><b>${esc(member(o.from).name)} will swap with you</b>
    <span class="small">They do ${esc(choreOf(yours).name.toLowerCase())} (${plural(yours.points, 'pt')}). You do ${esc(choreOf(theirs).name.toLowerCase())}, ${esc(niceDate(theirs.due))} (${plural(theirs.points, 'pt')}).</span></span></div>
    <div class="btns"><button class="btn" data-act="answer" data-id="${o.id}" data-yes="1">Swap</button><button class="btn quiet" data-act="answer" data-id="${o.id}">No thanks</button></div></div>`;
}

const card = (emoji, title, text, buttons = '') => `<div class="card"><div class="row-main">${emoji.startsWith('<') ? emoji : `<span class="emoji">${emoji}</span>`}<span class="grow"><b>${title}</b><span class="small muted">${text}</span></span></div>${buttons ? `<div class="btns">${buttons}</div>` : ''}</div>`;
const itemOf = (id) => S.items.find((i) => i.id === id);
const incoming = () => S.trades.filter((t) => t.to === S.me && itemOf(t.give) && itemOf(t.want));
const tradeCard = (t) => `<div class="card"><div class="row-main">${face(t.from)}<span class="grow"><b>${esc(member(t.from).name)} wants to trade</b><span class="small muted">You’d get ${esc(itemOf(t.give).name.toLowerCase())}, for your ${esc(itemOf(t.want).name.toLowerCase())}.</span></span></div>
  <div class="trade"><span class="pic">${alone(itemOf(t.give))}</span><span aria-hidden="true">⇄</span><span class="pic">${alone(itemOf(t.want))}</span></div>
  <div class="btns"><button class="btn" data-act="trade-answer" data-id="${t.id}" data-yes="1">Trade</button><button class="btn quiet" data-act="trade-answer" data-id="${t.id}">No thanks</button></div></div>`;
function cleanupCard() {
  const k = S.cleanup;
  if (!k) return '';
  const inIt = k.joined.includes(S.me), d = dayOf(k.at), now = new Date(k.at) <= Date.now();
  return card('🧼', now ? 'Clean together, right now' : `Clean together ${d === S.today ? 'today' : esc(weekday(d))} at ${clock(k.at)}`, `${k.mins} minutes. ${esc(cap(listNames(k.joined)))} ${k.joined.length > 1 || inIt ? 'are' : 'is'} in. Do a chore during it for 15 bonus coins each.`,
    inIt ? `<button class="btn quiet" data-act="join-cleanup" data-id="${k.id}">${k.by === S.me ? 'Call it off' : 'Can’t make it'}</button>` : `<button class="btn" data-act="join-cleanup" data-id="${k.id}" data-yes="1">I’m in</button>`);
}
const timerCard = (t) => card('⏲️', esc(t.body), new Date(t.at) <= Date.now() ? 'Now' : until(t.at), `<button class="btn quiet" data-act="clear-timer" data-id="${t.assignment}">Done</button>`);

function shares(week) {
  return pools().map(([pool, people]) => {
    const jobs = inWeek(week).filter((a) => roomOf(a).pool === pool);
    if (!jobs.length) return '';
    const rows = people.map((id) => ({ id, done: sum(jobs.filter((a) => a.doneBy === id)), todo: sum(jobs.filter((a) => a.status === 'open' && a.assignee === id)), bal: Number(S.balances.find((b) => b.pool === pool && b.member === id)?.balance ?? 0) }));
    const most = Math.max(...rows.map((r) => r.done + r.todo), 1), mean = rows.reduce((n, r) => n + r.bal, 0) / rows.length;
    return `<div class="card"><h3>${esc(poolName(people))}</h3>${rows.sort((a, b) => (b.id === S.me) - (a.id === S.me)).map((r) => {
      const gap = Math.round(r.bal - mean);
      const note = gap <= -1 ? `owes ${-gap}, so gets more` : gap >= 1 ? `${gap} ahead, so gets less` : '';
      return `<div class="share">${face(r.id, 's')}<span><b>${esc(cap(nameOf(r.id)))}</b> ${note ? `<span class="small muted">${note}</span>` : ''}</span><span class="small num">${r.done} of ${r.done + r.todo}</span>
        <span class="bar"><i style="width:${(r.done / most) * 100}%"></i><i class="todo" style="width:${(r.todo / most) * 100}%"></i></span></div>`;
    }).join('')}</div>`;
  }).join('');
}
const sum = (jobs) => jobs.reduce((n, a) => n + a.points, 0);

// ── Screens ─────────────────────────────────────────────────────────────────
function homeView() {
  if (!S.startedOn) return setupView();
  const week = inWeek(S.week), mine = week.filter((a) => (a.status === 'open' ? a.assignee === S.me : a.doneBy === S.me));
  const now = mine.filter((a) => a.status === 'open' && a.due <= S.today), later = mine.filter((a) => a.status === 'open' && a.due > S.today), done = mine.filter((a) => a.status === 'done');
  const forgot = S.today <= addDays(S.week, 1) ? inWeek(addDays(S.week, -7)).filter((a) => a.status === 'missed' && a.assignee === S.me) : [];
  const pokes = S.posts.filter((p) => p.kind === 'nudge' && p.member !== S.me && Date.now() - new Date(p.at) < 864e5 && job(p.assignment)?.assignee === S.me && job(p.assignment).status === 'open');
  const nudges = pokes.filter((p, i) => pokes.findIndex((x) => x.member === p.member && x.assignment === p.assignment) === i);
  const toBuy = S.shopping.filter((x) => !x.got), recap = weekday(S.today) === 'Sunday' ? S.week : S.today <= addDays(S.week, 1) && inWeek(addDays(S.week, -7)).length ? addDays(S.week, -7) : null;
  const headline = now.length ? `${plural(now.length, 'chore')} for you today` : later.length ? 'Nothing due today' : mine.length ? 'You’re done for the week' : 'Nothing on your list';
  const visit = S.guests.find((g) => g.on <= addDays(S.week, 6)), stack = [S.event?.isNew ? card(S.event.emoji, esc(S.event.name), esc(S.event.blurb), '<button class="btn" data-act="event">Have a look</button><button class="btn quiet" data-act="event-seen">Later</button>') : '',
    ...S.timers.map(timerCard), cleanupCard(), ...incoming().map(tradeCard)].join('');
  return `<h1>${headline}</h1><p class="muted">${esc(weekday(S.today))}. ${week.filter((a) => a.status === 'done').length} of ${week.length} chores done this week.${S.streak ? ` <b>🔥 ${plural(S.streak, 'clean week')} in a row.</b>` : ''}${visit ? ` People over ${visit.on === S.today ? 'today' : esc(weekday(visit.on))}.` : ''}</p>
    ${house(S, (id) => week.filter((a) => choreOf(a).room === id), member)}
    <div class="stack section" ${othersAsks().length + myOffers().length + nudges.length || stack ? '' : 'hidden'}>${stack}
      ${nudges.map((p) => `<div class="card"><div class="row-main">${face(p.member)}<span class="grow">${esc(member(p.member).name)} ${esc(p.body.replace(member(S.me).name, 'you'))}</span></div></div>`).join('')}
      ${myOffers().map(offerCard).join('')}${othersAsks().map(askCard).join('')}</div>
    ${canPush && installed() && S.pushKey && permission() === 'default' && !localStorage.getItem('alerts-later') ? `<div class="card section"><b>Get alerts on this phone?</b><p class="small muted">Today’s chores, pokes and cover requests.</p><div class="btns">${turnOnButton()}<button class="btn quiet" data-act="alerts-later">Not now</button></div></div>` : ''}
    ${S.boxes || recap ? `<div class="stack section">${S.boxes ? `<button class="card tap" data-act="boxes">${crate()}<span class="grow"><b>${S.boxes === 1 ? 'You have a mystery box' : `You have ${S.boxes} mystery boxes`}</b><span class="small muted">See what’s inside</span></span></button>` : ''}
      ${recap ? `<button class="card tap" data-act="recap" data-w="${recap}"><span class="emoji">📰</span><span class="grow"><b>${recap === S.week ? 'The Sunday recap' : 'Last week’s recap'}</b><span class="small muted">Who did what, and what’s coming</span></span></button>` : ''}</div>` : ''}
    ${unvoted().length ? `<div class="card section"><div class="row-main"><span class="grow"><b>${plural(unvoted().length, 'chore')} need${unvoted().length === 1 ? 's' : ''} your vote</b><span class="small muted">Say how much each one is worth, so shares stay fair.</span></span><button class="btn" data-act="vote-next">Vote</button></div></div>` : ''}
    ${now.length ? `<section class="section"><div class="head"><h2>To do now</h2></div><div class="list">${now.map((a) => jobRow(a)).join('')}</div></section>` : ''}
    <button class="btn soft block section" data-act="ten">⏱️ I’ve got 10 minutes</button>
    ${forgot.length ? `<section class="section"><div class="head"><h2>Forgot to tick?</h2></div><p class="small muted" style="margin-bottom:10px">These were marked missed on Sunday. If you did them, tick them by the end of Tuesday.</p><div class="list">${forgot.map((a) => jobRow(a)).join('')}</div></section>` : ''}
    ${later.length ? `<section class="section"><div class="head"><h2>Later this week</h2><button class="btn soft" data-act="plans">Change of plan…</button></div><div class="list">${later.map((a) => jobRow(a)).join('')}</div></section>` : ''}
    ${done.length ? `<section class="section"><div class="head"><h2>Done</h2><span class="pts num">${sum(done)} points</span></div><div class="list">${done.map((a) => jobRow(a)).join('')}</div></section>` : ''}
    <section class="section"><div class="head"><h2>Takeaway fund</h2></div>${goalCard()}</section>
    <section class="section"><div class="head"><h2>Shopping list</h2><button class="btn quiet" data-act="shopping">${toBuy.length ? 'Open' : 'Add something'}</button></div>${toBuy.length ? `<p class="muted">${esc(toBuy.slice(0, 5).map((x) => x.name).join(', '))}${toBuy.length > 5 ? ` and ${toBuy.length - 5} more` : ''}</p>` : '<p class="muted">Nothing needed right now.</p>'}</section>
    <section class="section"><div class="head"><h2>Fair shares</h2>${S.history.length ? '<button class="btn quiet" data-act="fair">Over time</button>' : ''}</div><div class="stack">${shares(S.week)}</div></section>`;
}

// The shared bar: chores in rooms everyone uses fill it, and a full one means a takeaway.
function cravings() {
  const n = {};
  for (const f of Object.values(S.goal.picks)) n[f] = (n[f] ?? 0) + 1;
  const top = Math.max(0, ...Object.values(n));
  return FOODS.filter(([id]) => n[id]).map(([id, emoji, name]) => ({ id, emoji, name, n: n[id], top: n[id] === top })).sort((a, b) => b.n - a.n);
}
function goalCard() {
  const g = S.goal;
  if (!g) return '';
  const want = cravings(), best = want.filter((x) => x.top), left = Math.max(0, g.target - g.points);
  return `<div class="card ${g.reached ? 'loud' : ''}"><button class="row-main goal" data-act="goal">${pizza(g.reached ? 1 : g.points / g.target)}<span class="grow"><b>${g.reached ? 'Takeaway earned!' : `${plural(left, 'point')} to a takeaway`}</b>
    <span class="small ${g.reached ? '' : 'muted'}">${g.reached ? (best.length ? `${best.length > 1 ? 'It’s a tie: ' : 'Most wanted: '}${best.map((x) => `${x.emoji} ${x.name}`).join(' or ')}` : 'What’ll it be? Tap to pick.') : `${g.points} of ${g.target}, from chores in the rooms we all share${best.length ? `. Craving ${best.map((x) => x.emoji).join('')}` : ''}`}</span></span></button>
    ${g.reached ? '<div class="btns"><button class="btn" data-act="claim">We’ve had it</button></div>' : ''}</div>`;
}
function goalSheet() {
  const g = S.goal, want = cravings();
  openSheet('Takeaway fund', `<div style="width:150px;margin:0 auto 10px">${pizza(g.reached ? 1 : g.points / g.target)}</div><p style="text-align:center"><b>${g.reached ? 'It’s full!' : `${g.points} of ${g.target} points`}</b>${g.earned ? `<br><span class="small muted">${plural(g.earned, 'takeaway')} earned so far</span>` : ''}</p>
    <div class="label">What are you craving?</div><div class="chips">${FOODS.map(([id, emoji, name]) => `<button class="chip" data-act="crave" data-v="${id}" aria-pressed="${g.picks[S.me] === id}">${emoji} ${name}</button>`).join('')}</div>
    ${want.length ? `<div class="section">${want.map((x) => `<div class="share">${x.emoji}<b>${x.name}</b><span class="picks">${Object.entries(g.picks).filter(([, f]) => f === x.id).map(([m]) => face(m, 's')).join('')}</span></div>`).join('')}</div>` : ''}
    ${g.reached ? '<button class="btn block section" data-act="claim">We’ve had it, start the next one</button>' : `<form data-form="goal"><label for="g-points">Points for a takeaway</label><div class="inline"><input type="number" id="g-points" min="20" max="1000" step="5" value="${g.target}" required><button class="btn quiet">Change</button></div><p class="small muted" style="margin-top:8px">The shared rooms come to about ${sharedPerWeek()} points a week, so that’s roughly ${plural(Math.max(1, Math.round(g.target / Math.max(1, sharedPerWeek()))), 'week')}.</p></form>`}`);
}
const sharedPerWeek = () => Math.round(S.chores.filter((c) => c.active && !c.onceOn && roomById(c.room).people.length === S.members.length).reduce((n, c) => n + c.points * (c.everyDays ? 7 / c.everyDays : (c.days?.length || c.times) / c.everyWeeks), 0));

function recapSheet(week) {
  const jobs = inWeek(week), now = week === S.week, done = jobs.filter((a) => a.status === 'done'), next = inWeek(addDays(week, 7)).filter((a) => a.assignee === S.me && a.status === 'open');
  const by = (f) => S.members.map((m) => [m.id, done.filter((a) => a.doneBy === m.id && f(a)).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
  const helped = by((a) => a.original !== a.doneBy), left = jobs.filter((a) => a.status !== 'done'), snoozes = jobs.reduce((n, a) => n + a.snoozes, 0), big = [...done].sort((a, b) => b.points - a.points)[0];
  const people = (l, unit) => l.map(([id, n]) => `${esc(cap(nameOf(id)))} ${plural(n, unit)}`).join(', ');
  openSheet(now ? 'The Sunday recap' : 'Last week', `<p class="muted">${esc(range(week, addDays(week, 6)))}</p>
    <div class="facts section"><div><b class="num">${done.length}</b><span class="small">of ${jobs.length} chores done</span></div><div><b class="num">${sum(done)}</b><span class="small">points between us</span></div></div>
    <div class="list section">${[['🧽', 'Who did what', people(by(() => true), 'chore') || 'Nobody did anything. Impressive.'], ['🦸', 'Helped out', people(helped, 'extra chore') || 'Everyone stuck to their own'],
      big ? ['🏋️', 'Biggest job', `${esc(choreOf(big).name)}, by ${esc(nameOf(big.doneBy))}`] : null, ['😴', 'Snoozes', snoozes ? plural(snoozes, 'snooze') : 'None at all'],
      [now ? '⏳' : '🫣', now ? 'Still to do today' : 'Missed', left.length ? left.map((a) => `${esc(choreOf(a).name)} (${esc(member(a.assignee).name)})`).join(', ') : 'Nothing!']].filter(Boolean).map(([e, t, x]) => `<div class="row"><span class="emoji">${e}</span><span class="grow"><b>${t}</b><span class="small muted" style="display:block">${x}</span></span></div>`).join('')}</div>
    <div class="stack section">${shares(week)}</div>
    <h3 class="section">Yours ${now ? 'next week' : 'this week'}</h3><div class="list" style="margin-top:10px">${next.map((a) => `<div class="row"><span class="emoji">${esc(choreOf(a).emoji)}</span><span class="grow"><b>${esc(choreOf(a).name)}</b> <span class="small muted">${esc(weekday(a.due))}</span></span><span class="pts num">${a.points}</span></div>`).join('') || '<p class="empty">Nothing left on your list.</p>'}</div>`);
}

// One small job you could do right now: yours first, then anything someone wants covered or has let slip.
function tenMinutes() {
  const open = inWeek(S.week).filter((a) => a.status === 'open' && a.points <= 3), asked = new Set(othersAsks().map((q) => q.assignment));
  const ranked = [...open.filter((a) => a.assignee === S.me && a.due <= S.today).map((a) => [a, 'It’s on your list today']), ...open.filter((a) => a.assignee === S.me && a.due > S.today).map((a) => [a, `Get ahead: it’s not due until ${weekday(a.due)}`]),
    ...open.filter((a) => asked.has(a.id)).map((a) => [a, `${member(a.assignee).name} wants cover, so it pays extra`]), ...open.filter((a) => a.assignee !== S.me && a.due < S.today && !asked.has(a.id)).map((a) => [a, `${member(a.assignee).name} is running late on this`])];
  const together = S.cleanup ? '' : '<button class="btn danger block" style="color:var(--brand)" data-act="together">Get the others to join in…</button>';
  if (!ranked.length) return openSheet('10 minutes', `<p class="empty">Nothing small left this week. Put the kettle on.</p>${together}`);
  const n = ui.ten = ((ui.ten ?? -1) + 1) % ranked.length, [a, why] = ranked[n], c = choreOf(a);
  openSheet('10 minutes', `<div class="hero"><span>${esc(c.emoji)}</span><h2>${esc(c.name)}</h2><p class="muted">${esc(roomOf(a).name)}, ${plural(a.points, 'point')}</p><p>${esc(why)}.</p></div>
    ${c.steps.length ? `<ul class="plain">${c.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : c.notes ? `<p class="card">${esc(c.notes)}</p>` : ''}
    <div class="stack section"><button class="btn block" data-act="tick" data-id="${a.id}">Done it</button>${ranked.length > 1 ? '<button class="btn quiet block" data-act="ten">Something else</button>' : ''}${together}</div>`);
}
function togetherSheet() {
  const soon = new Date(Date.now() + 36e5), at = `${clock(soon).slice(0, 2)}:00`;
  openSheet('Clean together', `<p>Pick a time and everyone gets an alert. Whoever joins and gets a chore done during it earns 15 bonus coins.</p><form data-form="together"><div class="two"><div><label for="t-day">Day</label><input type="date" id="t-day" value="${dayOf(soon)}" min="${S.today}" max="${addDays(S.today, 13)}" required></div><div><label for="t-at">Time</label><input type="time" id="t-at" value="${at}" required></div></div>
    <label for="t-mins">For</label><select id="t-mins">${[15, 20, 30, 45, 60].map((n) => `<option value="${n}" ${n === 30 ? 'selected' : ''}>${n} minutes</option>`).join('')}</select><button class="btn block" style="margin-top:16px">Ask the others</button></form>`);
}

// Points per week for everyone, apart for the shared rooms and for upstairs. Touch the chart to read a week.
const colourOf = (id) => `var(--p${S.members.findIndex((m) => m.id === id) % 3})`;
function fairData(pool, people) {
  const weeks = [...new Set(S.history.filter((h) => h.pool === pool).map((h) => h.week))].sort().slice(-12);
  return { weeks, rows: [...people].sort((a, b) => (b === S.me) - (a === S.me)).map((id) => ({ id, pts: weeks.map((w) => Math.round(S.history.find((h) => h.pool === pool && h.week === w && h.member === id)?.credit ?? 0)) })) };
}
function fairSheet() {
  openSheet('Fair shares over time', pools().map(([pool, people]) => {
    const { weeks, rows } = fairData(pool, people);
    if (!weeks.length) return '';
    const total = (r) => r.pts.reduce((a, b) => a + b, 0), most = Math.max(...rows.map(total), 1), gap = Math.max(...rows.map(total)) - Math.min(...rows.map(total));
    const name = (r) => esc(cap(nameOf(r.id)));
    return `<div class="card" style="margin-top:14px"><h3>${esc(poolName(people))}</h3><p class="small muted">${gap <= Math.max(4, most * 0.05) ? 'Pretty much even' : `${plural(gap, 'point')} between the most and the least`} over ${plural(weeks.length, 'week')}.</p>
      ${rows.map((r) => `<div class="share">${face(r.id, 's')}<b>${name(r)}</b><span class="small num">${plural(total(r), 'point')}</span><span class="bar"><i style="width:${(total(r) / most) * 100}%;background:${colourOf(r.id)}"></i></span></div>`).join('')}
      ${weeks.length > 1 ? `${fairChart(pool, weeks, rows)}<div class="key small" data-key="${esc(pool)}"></div>` : ''}
      <details><summary>Week by week</summary><table><thead><tr><th>Week of</th>${rows.map((r) => `<th>${name(r)}</th>`).join('')}</tr></thead><tbody>${[...weeks.keys()].reverse().map((i) => `<tr><td>${esc(niceDate(weeks[i]))}</td>${rows.map((r) => `<td class="num">${r.pts[i]}</td>`).join('')}</tr>`).join('')}</tbody></table></details></div>`;
  }).join('') + '<p class="small muted" style="margin-top:14px">A quiet week, a busy week or days away show up as a dip. The rota evens it out over the weeks after.</p>');
  $$('.chart').forEach((c) => readWeek(c, -1));
}
const CH = { w: 340, h: 132, l: 24, r: 10, t: 10, b: 22 };
function fairChart(pool, weeks, rows) {
  const step = Math.max(5, Math.ceil(Math.max(...rows.flatMap((r) => r.pts), 1) / 10) * 5), top = step * 2;
  const x = (i) => CH.l + (i / (weeks.length - 1)) * (CH.w - CH.l - CH.r), y = (v) => CH.h - CH.b - (v / top) * (CH.h - CH.t - CH.b);
  return `<svg class="chart" data-pool="${esc(pool)}" viewBox="0 0 ${CH.w} ${CH.h}" role="img" aria-label="Points each week. The numbers are in the table below.">
    ${[0, step, top].map((v) => `<line class="grid" x1="${CH.l}" x2="${CH.w - CH.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${CH.l - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
    <text x="${CH.l}" y="${CH.h - 5}">${esc(niceDate(weeks[0]).replace(/^\w+,? /, ''))}</text><text x="${CH.w - CH.r}" y="${CH.h - 5}" text-anchor="end">${esc(niceDate(weeks.at(-1)).replace(/^\w+,? /, ''))}</text>
    <line class="cross" y1="${CH.t}" y2="${CH.h - CH.b}"/>${rows.map((r) => `<path style="stroke:${colourOf(r.id)}" d="M${r.pts.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('L')}"/>`).join('')}
    ${rows.map((r) => `<circle r="4.500" style="fill:${colourOf(r.id)}" data-ys="${r.pts.map((v) => y(v).toFixed(1)).join()}"/>`).join('')}</svg>`;
}
function readWeek(svg, at) {
  const pool = svg.dataset.pool, { weeks, rows } = fairData(pool, pools().find(([p]) => p === pool)[1]), i = at < 0 ? weeks.length - 1 : at, x = CH.l + (i / (weeks.length - 1)) * (CH.w - CH.l - CH.r);
  $('.cross', svg).setAttribute('x1', x); $('.cross', svg).setAttribute('x2', x);
  $$('circle', svg).forEach((c) => { c.setAttribute('cx', x); c.setAttribute('cy', c.dataset.ys.split(',')[i]); });
  $(`[data-key="${CSS.escape(pool)}"]`).innerHTML = `<span class="muted">Week of ${esc(niceDate(weeks[i]))}</span>${rows.map((r) => `<span><i style="background:${colourOf(r.id)}"></i>${esc(cap(nameOf(r.id)))} <b class="num">${r.pts[i]}</b></span>`).join('')}`;
}
for (const type of ['pointerdown', 'pointermove']) document.addEventListener(type, (ev) => {
  const svg = ev.target.closest?.('.chart');
  if (!svg) return;
  const b = svg.getBoundingClientRect(), n = $('circle', svg).dataset.ys.split(',').length, px = ((ev.clientX - b.left) / b.width) * CH.w;
  readWeek(svg, Math.max(0, Math.min(n - 1, Math.round(((px - CH.l) / (CH.w - CH.l - CH.r)) * (n - 1)))));
});

function setupView() {
  const left = unvoted().length, joined = S.members.filter((m) => m.joined);
  return `<h1>Before the first week</h1><p class="muted">Vote on what each chore is worth, then ${S.isAdmin ? 'start the rota' : 'Kamil can start the rota'}.</p>
    ${house(S, () => [], member)}
    <div class="stack section"><div class="card"><h3>1. Vote on the chores</h3><p class="small muted">${left ? `${plural(left, 'chore')} left. The middle vote decides, and you can change yours any time.` : 'You’ve voted on everything.'}</p>
      <div class="btns">${left ? '<button class="btn" data-act="vote-next">Start voting</button>' : ''}<a class="btn quiet" href="#chores">See or change the list</a></div></div>
    <div class="card"><h3>2. Everyone joins</h3>${S.members.map((m) => `<div class="share">${face(m.id, 's')}<b>${esc(m.name)}</b><span class="small muted">${m.joined ? 'In' : 'Not yet'}</span></div>${m.invite ? `<button class="btn quiet block" data-act="invite" data-id="${m.id}">Send ${esc(m.name)}’s invite</button>` : ''}`).join('')}</div>
    <div class="card"><h3>3. Dress up</h3><p class="small muted">You start with ${S.coins} coins to spend.</p><div class="btns"><a class="btn quiet" href="#me">Make your avatar</a></div></div>
    ${S.isAdmin ? `<button class="btn block" data-act="start">Start the rota</button>${joined.length < S.members.length ? `<p class="small muted">Only people who’ve joined get chores. Anyone who joins later starts the Monday after.</p>` : ''}` : ''}</div>`;
}

function rotaView() {
  if (!S.startedOn) return `<h1>Rota</h1><p class="card section">The rota appears here once it’s been started from Home.</p>`;
  const w = addDays(S.week, ui.week * 7);
  const jobs = inWeek(w).filter((a) => !ui.only || (a.doneBy ?? a.assignee) === S.me);
  const days = [...Array(7).keys()].map((i) => addDays(w, i));
  const away = S.away.filter((x) => x.from <= days[6] && x.to >= days[0]), plan = (who, text, act, id) => `<div class="row">${face(who)}<span class="grow">${text}</span>${who === S.me ? `<button class="btn quiet" data-act="${act}" data-id="${id}">Remove</button>` : ''}</div>`;
  const other = S.busy.filter((x) => x.week === w).map((x) => plan(x.member, `${x.member === S.me ? 'You have' : `${esc(member(x.member).name)} has`} a busy week`, 'unbusy', w)).join('')
    + S.guests.filter((g) => g.on >= days[0] && g.on <= days[6]).map((g) => plan(g.by, `People over ${esc(weekday(g.on))}${g.note ? `<span class="small muted"> (${esc(g.note)})</span>` : ''}`, 'unguest', g.id)).join('');
  return `<h1>Rota</h1><div class="seg"><button data-act="week" data-w="0" aria-pressed="${ui.week === 0}">This week</button><button data-act="week" data-w="1" aria-pressed="${ui.week === 1}">Next week</button></div>
    ${ui.week ? '<p class="small muted" style="margin-bottom:12px">A draft until Monday. It shifts if someone misses a chore, covers for someone, or adds days away.</p>' : ''}
    <div class="chips"><button class="chip" data-act="only" aria-pressed="${ui.only}">Only mine</button><button class="chip" data-act="plans">Change of plan…</button></div>
    ${away.length || other ? `<div class="list section">${other}${away.map((x) => `<div class="row">${face(x.member)}<span class="grow">${esc(isAre(x.member))} away ${esc(range(x.from, x.to))}${x.note ? `<span class="small muted"> (${esc(x.note)})</span>` : ''}</span>${x.member === S.me ? `<button class="btn quiet" data-act="unaway" data-id="${x.id}">Remove</button>` : ''}</div>`).join('')}</div>` : ''}
    <div class="section">${days.map((d) => { const js = jobs.filter((a) => a.due === d); return `<div class="day ${d === S.today ? 'today' : ''}"><div class="day-label"><span class="small">${shortDay(d)}</span><b class="num">${dayNum(d)}</b></div><div>${js.map((a) => {
      const c = choreOf(a), who = a.doneBy ?? a.assignee;
      return `<button class="slot ${who === S.me ? 'mine' : ''} ${a.status === 'done' ? 'done' : ''}" data-act="job" data-id="${a.id}">${face(who, 's')}<span class="grow"><b>${esc(c.name)}</b><span class="small ${a.status === 'open' && a.due < S.today ? 'late' : 'muted'}"> ${a.status === 'done' ? 'done' : a.status === 'open' && a.due < S.today ? 'late' : ''}</span></span><span class="pts num">${a.points}</span></button>`;
    }).join('') || '<p class="small muted" style="padding:12px 0">Nothing</p>'}</div></div>`; }).join('')}</div>
    <section class="section"><div class="head"><h2>Fair shares</h2></div><div class="stack">${shares(w)}</div>${S.history.length ? '<button class="btn quiet block" style="margin-top:12px" data-act="fair">How it’s evened out over time</button>' : ''}${inWeek(addDays(S.week, -7)).length ? `<button class="btn quiet block" style="margin-top:12px" data-act="recap" data-w="${addDays(S.week, -7)}">Last week’s recap</button>` : ''}</section>`;
}

function choresView() {
  const live = S.chores.filter((c) => c.active);
  return `<div class="head"><h1>Chores</h1><button class="btn" data-act="new-chore">Add a chore</button></div>
    ${unvoted().length ? `<div class="card loud"><div class="row-main"><span class="grow"><b>${plural(unvoted().length, 'vote')} to cast</b></span><button class="btn" data-act="vote-next">Vote</button></div></div>` : ''}
    ${S.rooms.map((r) => { const cs = live.filter((c) => c.room === r.id); return `<section class="section"><div class="head"><h2>${esc(r.name)}</h2><span class="small muted">${r.people.length === 1 ? 'Only you can see this' : r.people.length < S.members.length ? `Only ${esc(listNames(r.people))}` : ''}</span></div>
      <div class="list">${cs.map((c) => `<div class="row"><button class="row-main" data-act="chore" data-id="${c.id}"><span class="emoji">${esc(c.emoji)}</span><span class="grow"><b>${esc(c.name)}</b><span class="small muted">${esc(frequency(c))}${c.people.length === 1 && r.people.length > 1 ? `, always ${esc(nameOf(c.people[0]))}` : ''}</span></span></button>
        <button class="btn ${c.myVote == null && c.people.length > 1 ? '' : 'quiet'} num" data-act="vote" data-id="${c.id}" aria-label="Vote on ${esc(c.name)}, now ${plural(c.points, 'point')}">${c.points} pt${c.points === 1 ? '' : 's'}</button></div>`).join('') || `<p class="empty">No chores in here yet.</p>`}</div></section>`; }).join('')}
    <button class="btn quiet block section" data-act="new-room">Add a room</button>`;
}

// The Board: messages and everything people do, in one feed.
const FILTERS = [['all', 'Everything', null], ['say', 'Messages', ['say']], ['done', 'Done', ['done', 'undo', 'photo', 'badge']], ['snooze', 'Snoozed', ['snooze', 'move', 'nudge', 'dirty']],
  ['cover', 'Cover', ['ask', 'cover', 'swap', 'away', 'guests', 'together']], ['change', 'Changes', ['chore', 'shop', 'goal', 'box', 'trade', 'decor', 'join', 'start', 'week']]];
const ICON = { done: '✅', undo: '↩️', photo: '📸', badge: '🏅', snooze: '😴', move: '📅', nudge: '👉', ask: '🙋', cover: '🦸', swap: '🔁', away: '🧳', dirty: '🫧', guests: '🥂', together: '🧼', decor: '🪴', trade: '🤝', chore: '✏️', shop: '🛒', goal: '🍕', box: '🎁', join: '👋', start: '🏁', week: '📊' };
const filtered = () => ui.filter !== 'all' || Boolean(ui.who);
async function loadFeed(more) {
  const kinds = FILTERS.find(([k]) => k === ui.filter)[2], who = ui.who, asked = `${ui.filter}${who}`;
  const have = filtered() ? ui.found ?? [] : [...S.posts, ...ui.older];
  try {
    const rows = await rpc('feed', { before_id: more ? have.at(-1)?.id ?? null : null, kinds, who });
    if (asked !== `${ui.filter}${ui.who}`) return;
    ui.end = rows.length < 40;
    if (filtered()) ui.found = more ? [...have, ...rows] : rows; else ui.older.push(...rows);
    if (currentTab()[0] === 'board') render();
  } catch (err) { if (err instanceof SignedOut) boot(); else toast(err.message); }
}
const audiences = () => [S.members.map((m) => m.id), ...pools().map(([, p]) => p).filter((p) => p.length < S.members.length)];
const audienceNow = () => audiences().find((t) => t.join() === ui.audience) ?? audiences()[0];
const audienceChips = () => (audiences().length > 1 ? `<div class="chips" style="margin-top:10px">${audiences().map((t) => `<button type="button" class="chip" data-act="audience" data-a="${esc(t.join())}" aria-pressed="${t.join() === audienceNow().join()}">${t.length === S.members.length ? 'Everyone' : esc(cap(listNames(t.filter((x) => x !== S.me)))) + ' only'}</button>`).join('')}</div>` : '');

function boardView() {
  return `<h1>Board</h1><div class="seg">${[['feed', 'Feed'], ['shopping', 'Shopping'], ['photos', 'Photos']].map(([k, l]) => `<button data-act="board" data-v="${k}" aria-pressed="${ui.board === k}">${l}</button>`).join('')}</div>${{ feed: feedView, shopping: shoppingView, photos: photosView }[ui.board]()}`;
}
function feedView() {
  const seen = new Set(), rows = (filtered() ? ui.found ?? [] : [...S.posts, ...ui.older]).filter((p) => !seen.has(p.id) && seen.add(p.id));
  let day = '';
  const line = (p) => {
    const d = dayOf(p.at), head = d !== day ? `<h3 class="feed-day">${d === S.today ? 'Today' : d === addDays(S.today, -1) ? 'Yesterday' : esc(niceDate(d))}</h3>` : '';
    day = d;
    const cheered = p.cheers.includes(S.me), few = p.audience.length < S.members.length && p.audience.length > 1 ? `, only ${esc(listNames(p.audience))}` : '';
    const clap = (p.member && p.member !== S.me && !['undo', 'snooze', 'move', 'nudge', 'dirty'].includes(p.kind)) || p.cheers.length ? `<button class="cheer" data-act="cheer" data-id="${p.id}" aria-pressed="${cheered}" aria-label="Clap${p.cheers.length ? `, ${p.cheers.length} so far` : ''}">👏${p.cheers.length ? ` ${p.cheers.length}` : ''}</button>` : '';
    return head + (p.kind === 'say' ? `<div class="msg">${face(p.member)}<div class="grow"><b>${esc(cap(nameOf(p.member)))}</b> <span class="small muted">${clock(p.at)}${few}</span><div class="say">${esc(p.body)}</div></div>${clap}</div>`
      : `<div class="msg log"><span class="ico" aria-hidden="true">${ICON[p.kind] ?? '🏠'}</span><div class="grow">${p.member ? `<b>${esc(member(p.member).name)}</b> ` : ''}${esc(p.body)}${p.note ? `<div class="why">“${esc(p.note)}”</div>` : ''}<div class="small muted">${clock(p.at)}${few}</div></div>${clap}</div>`);
  };
  return `<form class="card" data-form="say"><label for="say" class="sr">Write a message</label><textarea id="say" maxlength="500" placeholder="Write a message"></textarea>${audienceChips()}<button class="btn block" style="margin-top:12px">Post</button></form>
    <div class="stack section">${myOffers().map(offerCard).join('')}${othersAsks().map(askCard).join('')}</div>
    <div class="slots section" style="margin-bottom:0">${FILTERS.map(([k, l]) => `<button class="chip" data-act="filter" data-v="${k}" aria-pressed="${ui.filter === k}">${l}</button>`).join('')}</div>
    <div class="chips who" style="margin-top:8px">${S.members.map((m) => `<button class="chip" data-act="who" data-v="${m.id}" aria-pressed="${ui.who === m.id}">${face(m.id, 's')}${esc(cap(nameOf(m.id)))}</button>`).join('')}</div>
    <div>${rows.map(line).join('') || `<p class="empty">${filtered() && !ui.found ? 'Looking…' : filtered() ? 'Nothing like that yet.' : 'Messages and everything people do show up here.'}</p>`}</div>
    ${rows.length >= 40 && !ui.end ? '<button class="btn quiet block" data-act="older">Show older</button>' : ''}`;
}
function shoppingView() {
  const list = [...S.shopping].sort((a, b) => Boolean(a.got) - Boolean(b.got));
  return `<form class="card" data-form="shop"><label for="shop" style="margin-top:0">What do we need?</label><div class="inline"><input type="text" id="shop" maxlength="80" placeholder="Bin bags" autocomplete="off" required><button class="btn">Add</button></div>${audienceChips()}</form>
    <div class="list section">${list.map((x) => `<div class="row ${x.got ? 'done' : ''}"><span class="grow"><b>${esc(x.name)}</b><span class="small muted" style="display:block">${x.got ? `${esc(cap(nameOf(x.got)))} got it` : `Added by ${esc(nameOf(x.by))}`}${x.audience.length < S.members.length ? `, only ${esc(listNames(x.audience))} can see it` : ''}</span></span><button class="tick" ${x.got ? 'data-done' : ''} data-act="got" data-id="${x.id}" ${x.got ? '' : 'data-on="1"'} aria-label="${x.got ? 'Put back' : 'Got it'}: ${esc(x.name)}">${TICK}</button></div>`).join('') || '<p class="empty">Nothing needed. Lovely.</p>'}</div>`;
}
function photosView() {
  if (!ui.photos) { loadPhotos(); return '<p class="empty">Developing…</p>'; }
  return ui.photos.length ? `<div class="collage">${ui.photos.map((p) => `<button data-act="photo" data-id="${p.id}" aria-label="${esc(p.name)}, by ${esc(member(p.member).name)}"><img src="data:image/jpeg;base64,${esc(p.data)}" alt="" loading="lazy">${face(p.member, 's')}</button>`).join('')}</div>${ui.photosEnd ? '' : '<button class="btn quiet block section" data-act="more-photos">Show more</button>'}`
    : '<p class="empty">No photos yet. After you tick something off, you can add a photo of how it looks for 5 coins.</p>';
}
async function loadPhotos(more) {
  try {
    const rows = await rpc('photos_of', { assignment: null, before_id: more ? ui.photos.at(-1).id : null });
    ui.photosEnd = rows.length < 12;
    ui.photos = more ? [...ui.photos, ...rows] : rows;
    if (currentTab()[0] === 'board' && ui.board === 'photos') render();
  } catch (err) { if (err instanceof SignedOut) boot(); else toast(err.message); }
}

const SLOTS = [['hair', 'Hair'], ['face', 'Face'], ['top', 'Tops'], ['bottom', 'Bottoms'], ['shoes', 'Shoes'], ['hat', 'Hats'], ['glasses', 'Glasses'], ['held', 'In hand'], ['back', 'On your back'], ['pet', 'Pets'], ['effect', 'Effects'], ['bg', 'Scenes']];
const COLOUR_OF = { hair: ['hairColour', HAIR_COLOURS], top: ['topColour', COLOURS], bottom: ['bottomColour', COLOURS], bg: ['bgColour', BG_COLOURS] };
const look = () => ({ ...avatarOf(member(S.me)), ...(ui.look ?? {}) });
const owns = (it) => it.price === 0 || S.owned.includes(it.id);

function meView() {
  const m = member(S.me), tabs = `<div class="seg">${[['avatar', 'Avatar'], ['badges', 'Badges'], ['boxes', `Boxes${S.boxes ? ` (${S.boxes})` : ''}`], ['settings', 'Settings']].map(([k, l]) => `<button data-act="me" data-v="${k}" aria-pressed="${ui.me === k}">${l}</button>`).join('')}</div>`;
  return tabs + { avatar: avatarView, badges: badgesView, boxes: boxesView, settings: settingsView }[ui.me](m);
}

const bestOf = (who) => { const out = {}; for (const d of S.drops) if (d.member === who) { const x = out[d.badge] ??= { best: 0, n: [0, 0, 0, 0] }; x.n[d.tier] += 1; x.best = Math.max(x.best, d.tier); } return out; };
function badgesView() {
  const who = ui.badgesOf ?? S.me, mine = bestOf(who), next = Math.floor(S.streak / 4) * 4 + 4;
  const list = S.badges.filter((b) => mine[b.id]).sort((a, b) => mine[b.id].best - mine[a.id].best), rest = who === S.me ? S.badges.filter((b) => !mine[b.id]) : [];
  return `<div class="card row-main" style="margin-bottom:14px"><span class="emoji" style="font-size:32px;width:44px">🔥</span><span class="grow"><b>${S.streak ? `${plural(S.streak, 'clean week')} in a row` : 'No streak yet'}</b><span class="small muted">Miss nothing until week ${next} for ${next === 4 ? 100 : next === 8 ? 250 : 500} bonus coins</span></span></div>
    <div class="chips" style="margin-bottom:14px">${S.members.map((m) => `<button class="chip" data-act="badges-of" data-v="${m.id}" aria-pressed="${who === m.id}">${face(m.id, 's')}${esc(cap(nameOf(m.id)))}</button>`).join('')}</div>
    ${list.length ? '' : `<p class="empty">${who === S.me ? 'Every chore you finish drops a badge, with a chance of a rarer version.' : 'No badges yet.'}</p>`}
    <div class="medals">${[...list, ...rest].map((b) => `<button data-act="badge" data-v="${b.id}">${medal(b, mine[b.id]?.best ?? 0, { locked: !mine[b.id] })}<b>${esc(b.name)}</b><span class="small muted">${mine[b.id] ? `${mine[b.id].best ? `${TIERS[mine[b.id].best]}, ` : ''}×${mine[b.id].n.reduce((x, y) => x + y)}` : 'Not yet'}</span></button>`).join('')}</div>`;
}
function badgeSheet(id) {
  const who = ui.badgesOf ?? S.me, b = S.badges.find((x) => x.id === id), got = bestOf(who)[id];
  openSheet(b.name, `<div class="hero">${medal(b, got?.best ?? 0, { size: 'l', locked: !got })}<p>${esc(b.blurb)}</p></div>
    <div class="list section">${TIERS.map((t, i) => `<div class="row">${medal(b, i, { size: 's', locked: !got?.n[i] })}<span class="grow"><b>${t}</b> <span class="small muted">${TIER_ODDS[i]} chance each time</span></span><b class="num">×${got?.n[i] ?? 0}</b></div>`).reverse().join('')}</div>`);
}

const BOX_PRICE = 250;
const itemPic = (i, a = avatarOf(member(S.me))) => avatarSvg({ ...a, [i.slot]: i.id }, { view: i.slot === 'glasses' ? 'head' : 'full' });
const alone = (i) => itemPic(i, { ...avatarOf(member(S.me)), ...Object.fromEntries(['hat', 'glasses', 'held', 'pet', 'back', 'effect'].map((k) => [k, 'none'])) }); // with nothing else on, so it's clear what's being traded
const known = (i) => ART[i.slot]?.includes(i.id);
function boxesView() {
  const special = S.items.filter((i) => i.boxOnly && known(i)), found = special.filter(owns).length, sent = S.trades.filter((t) => t.from === S.me).length;
  return `<div class="hero">${crate()}<h1>${S.boxes ? plural(S.boxes, 'box', 'boxes') + ' to open' : 'No boxes right now'}</h1><p class="muted">Miss nothing all week and you get one free.</p></div>
    <div class="stack" style="margin-top:16px">${S.boxes ? '<button class="btn block" data-act="open-box">Open one</button>' : ''}<button class="btn ${S.boxes ? 'quiet' : ''} block" data-act="buy-box" ${S.coins < BOX_PRICE ? 'disabled' : ''}>${S.coins < BOX_PRICE ? `${BOX_PRICE - S.coins} coins short of buying one` : `Buy one for ${BOX_PRICE} coins`}</button><button class="btn quiet block" data-act="trade">Trade with a housemate${sent ? ` (${sent} waiting)` : ''}</button></div>
    <section class="section"><div class="head"><h2>The odds</h2></div><div class="list">${RARITIES.map((x) => `<div class="row" style="min-height:44px"><span class="dot" style="background:${x.colour}"></span><b class="grow">${x.name}</b><span class="num">${x.odds}%</span></div>`).join('')}</div><p class="small muted" style="margin-top:8px">Rarity goes by price in the shop. You’ll never get something you already own.</p></section>
    <section class="section"><div class="head"><h2>Only in boxes</h2><span class="small muted num">${found} of ${special.length}</span></div><div class="items">${special.map((i) => `<button class="item rar" style="--rar:${RARITIES[i.rarity].colour}" data-act="try-on" data-v="${i.id}"><span class="pic">${itemPic(i)}</span>${esc(i.name)}<span class="got">${owns(i) ? 'Yours' : RARITIES[i.rarity].name}</span></button>`).join('')}</div></section>`;
}
async function openBox() {
  if (ui.pending.has('box')) return;
  ui.pending.add('box');
  try {
    const got = await rpc('open_box'), won = S.items.find((i) => i.id === got.item);
    if (won) {
      openSheet('Mystery box', `<div class="reel-window"><div class="reel">${reelItems(S.items.filter((i) => known(i) && onNow(i)), won).map((i) => `<div class="reel-tile rar" style="--rar:${RARITIES[i.rarity].colour}">${itemPic(i, {})}</div>`).join('')}</div></div><div id="won"><p class="small muted" style="text-align:center">Tap to skip</p></div>`);
      const box = $('.reel-window');
      await spin($('.reel'));
      const x = RARITIES[won.rarity];
      if (box.isConnected) {
        $('#won').innerHTML = `<div class="hero won" style="--rar:${x.colour}"><span class="rarity">${x.name}</span><div class="stage">${itemPic(won)}</div><h2>${esc(won.name)}</h2></div><div class="btns"><button class="btn" data-act="wear-won" data-v="${won.id}">Wear it</button><button class="btn quiet" data-act="${S.boxes > 1 ? 'open-box' : 'close'}">${S.boxes > 1 ? 'Open another' : 'Keep it for later'}</button></div>`;
        if (won.rarity >= 2) confetti($('#won .stage'));
      }
    } else openSheet('Mystery box', `<div class="hero">${crate()}<h2>${got.coins} coins</h2><p>You already own everything there is!</p></div>`);
    setState(await rpc('app_state'));
  } catch (err) { if (err instanceof SignedOut) boot(); else toast(err.message); } finally { ui.pending.delete('box'); render(); }
}

// One of yours for one of theirs. Only things the other person doesn't already have.
const paidFor = (id) => { const i = itemOf(id); return i && known(i) && i.price > 0 ? i : null; };
function tradeSheet() {
  const t = ui.trade ??= { who: S.members.find((m) => m.id !== S.me && m.joined)?.id }, theirs = (S.shelf[t.who] ?? []).map(paidFor).filter((i) => i && !S.owned.includes(i.id)), yours = S.owned.map(paidFor).filter((i) => i && !(S.shelf[t.who] ?? []).includes(i.id));
  const strip = (list, key) => `<div class="strip">${list.sort((a, b) => b.price - a.price).map((i) => `<button class="item rar" style="--rar:${RARITIES[i.rarity].colour}" data-act="trade-pick" data-k="${key}" data-v="${i.id}" aria-pressed="${t[key] === i.id}"><span class="pic">${alone(i)}</span>${esc(i.name)}</button>`).join('')}</div>`;
  const sent = S.trades.filter((x) => x.from === S.me && itemOf(x.give) && itemOf(x.want)), them = esc(member(t.who).name);
  openSheet('Trade', `${incoming().map(tradeCard).join('')}<div class="chips">${S.members.filter((m) => m.id !== S.me && m.joined).map((m) => `<button class="chip" data-act="trade-who" data-v="${m.id}" aria-pressed="${t.who === m.id}">${face(m.id, 's')}${esc(m.name)}</button>`).join('')}</div>
    <div class="label">${them}’s things you don’t have</div>${theirs.length ? strip(theirs, 'want') : `<p class="muted">Nothing yet.</p>`}<div class="label">Yours to give</div>${yours.length ? strip(yours, 'give') : `<p class="muted">You’ve nothing ${them} doesn’t have already.</p>`}
    <button class="btn block" style="margin-top:14px" ${theirs.length && yours.length ? '' : 'hidden'} data-act="trade-offer" ${t.give && t.want ? '' : 'disabled'}>${t.give && t.want ? `Offer ${esc(itemOf(t.give).name.toLowerCase())} for ${esc(itemOf(t.want).name.toLowerCase())}` : 'Pick one from each'}</button>
    ${sent.length ? `<div class="list section">${sent.map((x) => `<div class="row">${face(x.to)}<span class="grow">Your ${esc(itemOf(x.give).name.toLowerCase())} for ${esc(itemOf(x.want).name.toLowerCase())}<span class="small muted" style="display:block">Waiting for ${esc(member(x.to).name)}</span></span><button class="btn quiet" data-act="trade-answer" data-id="${x.id}" data-mine="1">Cancel</button></div>`).join('')}</div>` : ''}`);
}

// Decorating: try things in the room first, then buy. What's bought belongs to the room.
function decorSheet() {
  const x = ui.dec, r = roomById(x.room), look = { ...r.decor, ...(x.pick ? { [x.slot]: x.pick } : {}) }, spare = S.rooms.indexOf(r);
  const slots = DECOR_SLOTS.filter(([k]) => k !== 'paint' || canPaint(r.id)), has = (d) => r.decorOwned.includes(d.id), up = r.decor[x.slot];
  const list = S.decor.filter((d) => d.slot === x.slot && DECOR[x.slot][d.id] && (has(d) || onNow(d))), d = S.decor.find((i) => i.id === x.pick);
  openSheet(`Decorate: ${r.name}`, `<div class="preview">${scene(r, { decor: look, spare })}</div>
    <div class="btns">${!d || up === d.id ? `<p class="grow small muted" style="align-self:center">${S.coins} coins to spend.${everyone(r) ? ' Everyone sees this room.' : ''}</p>${up ? '<button class="btn quiet" data-act="decor-off">Take it down</button>' : ''}` : `<button class="btn" data-act="decor-buy" ${!has(d) && S.coins < d.price ? 'disabled' : ''}>${has(d) ? 'Put it up' : S.coins < d.price ? `${d.price - S.coins} coins short` : `Buy for ${d.price} coins`}</button>`}</div>
    <div class="slots">${slots.map(([k, l]) => `<button class="chip" data-act="decor-slot" data-v="${k}" aria-pressed="${k === x.slot}">${l}</button>`).join('')}</div>
    <div class="items">${list.map((i) => `<button class="item" data-act="decor-pick" data-v="${i.id}" aria-pressed="${look[x.slot] === i.id}"><span class="pic">${scene(r, { decor: { ...look, [x.slot]: i.id }, spare })}</span>${esc(i.name)}${has(i) ? `<span class="got">${up === i.id ? 'Up now' : 'Yours'}</span>` : `<span class="price num">${i.price} coins</span>`}</button>`).join('')}</div>`);
}

// Whatever's on right now. The server only mentions an event once it has started.
function eventSheet() {
  const ev = S.event, its = S.items.filter((i) => i.event === ev.id && known(i)), dec = S.decor.filter((d) => d.event === ev.id && DECOR[d.slot]?.[d.id]), r = S.rooms.find(everyone) ?? S.rooms[0];
  openSheet(`${ev.emoji} ${ev.name}`, `<p>In the shop until ${esc(weekday(ev.ends))}. Buy it and it’s yours for good.</p><div class="items section">${its.map((i) => `<button class="item" data-act="try-on" data-v="${i.id}"><span class="pic">${itemPic(i)}</span>${esc(i.name)}<span class="${owns(i) ? 'got' : 'price num'}">${owns(i) ? 'Yours' : `${i.price} coins`}</span></button>`).join('')}
    ${dec.map((d) => `<button class="item" data-act="decor-event" data-v="${d.id}"><span class="pic">${scene(r, { decor: { [d.slot]: d.id } })}</span>${esc(d.name)}<span class="price num">${d.price} coins</span></button>`).join('')}</div>`);
}

function avatarView(m) {
  const a = look(), s = ui.slot;
  const swatches = (key, list) => `<div class="swatches">${list.map((k, i) => `<button class="swatch" style="background:${k}" data-act="wear" data-k="${key}" data-v="${i}" aria-pressed="${String(a[key]) === String(i)}" aria-label="Colour ${i + 1}"></button>`).join('')}</div>`;
  const tile = (key, v, label, extra = '') => `<button class="item" data-act="wear" data-k="${key}" data-v="${v}" aria-pressed="${(a[key] ?? 'none') === v}"><span class="pic">${avatarSvg({ ...a, ...(key === 'hair' ? { hat: 'none' } : ['eyes', 'mouth', 'extra'].includes(key) ? { glasses: 'none' } : {}), [key]: v }, { view: ['hair', 'eyes', 'mouth', 'extra', 'glasses'].includes(key) ? 'head' : 'full' })}</span>${esc(label)}${extra}</button>`;
  let body;
  if (s === 'hair') body = swatches('hairColour', HAIR_COLOURS) + HAIR_GROUPS.map(([title, styles]) => `<h3 style="margin:18px 0 8px">${title}</h3><div class="items">${styles.map(([id, name]) => tile('hair', id, name)).join('')}</div>`).join('');
  else if (s === 'face') body = swatches('skin', SKIN) + [['eyes', EYES], ['mouth', MOUTHS], ['extra', EXTRAS]].map(([k, l]) => `<h3 style="margin:18px 0 8px">${{ eyes: 'Eyes', mouth: 'Mouth', extra: 'Extras' }[k]}</h3><div class="items">${l.map((v) => tile(k, v, cap(v))).join('')}</div>`).join('');
  else {
    const its = S.items.filter((i) => i.slot === s && ART[s].includes(i.id) && (owns(i) || onNow(i)));
    body = (COLOUR_OF[s] ? swatches(...COLOUR_OF[s]) : '') + `<div class="items">${['hat', 'glasses', 'held', 'pet', 'back', 'effect'].includes(s) ? tile(s, 'none', 'None') : ''}${its.map((i) => tile(s, i.id, i.name, owns(i) ? (i.price ? '<span class="got">Yours</span>' : '') : i.boxOnly ? '<span class="price">Box only</span>' : `<span class="price num">${i.price} coins</span>`)).join('')}</div>`;
  }
  const want = S.items.filter((i) => a[i.slot] === i.id && !owns(i)), cost = want.reduce((n, i) => n + i.price, 0);
  return `<div class="studio"><div class="stage">${avatarSvg(a, { label: 'Your avatar' })}</div><div class="grow"><h1>${esc(m.name)}</h1><p class="num" style="color:var(--coin);font-weight:750">${S.coins} coins</p>
      ${ui.look ? (want.some((i) => i.boxOnly) ? '<button class="btn block" disabled>Only in boxes</button>' : want.length ? `<button class="btn block" data-act="buy" ${cost > S.coins ? 'disabled' : ''}>${cost > S.coins ? `${cost - S.coins} coins short` : `Buy for ${cost}`}</button>` : '<button class="btn block" data-act="save-look">Save look</button>') + '<button class="btn danger block" data-act="reset-look">Undo</button>' : '<p class="small muted">Tap anything to try it on. Chores pay 10 coins a point.</p>'}<button class="btn soft block" data-act="surprise" style="margin-top:6px">Surprise me</button></div></div>
    <div class="slots">${SLOTS.map(([k, l]) => `<button class="chip" data-act="slot" data-s="${k}" aria-pressed="${s === k}">${l}</button>`).join('')}</div>${body}
    <section class="section"><div class="head"><h2>Coins</h2></div><div class="list">${S.coinLog.slice(0, 8).map((x) => `<div class="row"><span class="grow">${esc(x.reason)}<span class="small muted"> ${ago(x.at)}</span></span><b class="num">${x.amount > 0 ? '+' : ''}${x.amount}</b></div>`).join('')}</div></section>`;
}

// Alerts are per phone: this one is on if the server knows its address.
const alertsOn = () => Boolean(ui.endpoint && S.pushTo?.includes(ui.endpoint));
const HOME_STEPS = 'Open this page in Safari, tap Share, then <b>Add to Home Screen</b>. Open Oldmill from there, sign in, and turn alerts on here.';
const turnOnButton = () => (ui.pending.has('alerts') ? '<button class="btn" disabled>Setting it up. Up to a minute…</button>' : '<button class="btn" data-act="alerts-on">Turn on</button>');
function alertsCard() {
  const on = alertsOn(), blocked = permission() === 'denied';
  const [text, buttons] = on ? ['On for this phone.', '<button class="btn quiet" data-act="test-alert">Send a test</button><button class="btn danger" data-act="alerts-off">Turn off</button>']
    : isApple && !installed() ? [`iPhones only allow alerts from the home screen. ${HOME_STEPS}`, '']
      : !canPush ? ['This browser can’t get alerts. On iPhone you need iOS 16.4 or later. On Android, use Chrome.', '']
        : blocked ? [`Notifications are blocked for Oldmill. ${isApple ? 'Open iPhone Settings, then Notifications, then Oldmill, and allow them.' : 'Allow them in your phone’s settings for this app or site.'}`, '']
          : !S.pushKey ? ['Alerts aren’t set up yet.', ''] : ['Today’s chores, pokes, cover requests and your evening nudge, even when the app is closed.', turnOnButton()];
  return `<div class="card"><h3>Phone alerts</h3><p class="small muted">${text}</p>${buttons ? `<div class="btns">${buttons}</div>` : ''}</div>`;
}
/** On opening: remember this phone's address, and sign it up again if the phone or the server lost it. */
async function syncAlerts() {
  if (!canPush) return;
  try {
    let sub = (await currentSub())?.toJSON();
    if (localStorage.getItem('alerts') === S.me && permission() === 'granted' && S.pushKey && !(sub && S.pushTo.includes(sub.endpoint))) {
      sub = await subscribe(S.pushKey);
      await rpc('save_push', sub);
      setState(await rpc('app_state'));
    }
    ui.endpoint = sub?.endpoint ?? null;
    render();
  } catch { /* try again next time */ }
}

function settingsView(m) {
  return `<div class="stack">
      <div class="card"><h3>Evening nudge</h3><p class="small muted">${S.nudgeAt ? 'If you still have something to do today, you’ll get an alert at:' : 'Off. Turn it on to get an alert when you still have something to do.'}</p>
        <div class="btns">${S.nudgeAt ? `<input type="time" id="nudge-at" value="${esc(S.nudgeAt)}" aria-label="Nudge time" style="flex:1 1 130px;width:auto"><button class="btn danger" data-act="nudge-at">Turn off</button>` : '<button class="btn quiet" data-act="nudge-at" data-v="19:00">Turn on</button>'}</div>${S.nudgeAt && !alertsOn() && !S.pushTo?.length ? '<p class="small late" style="margin-top:8px">Phone alerts are off, so it can’t reach you yet. Turn them on below.</p>' : ''}</div>
      ${alertsCard()}
      <div class="card"><h3>Colours</h3><div class="chips" style="margin-top:10px">${['navy', 'pink', 'mint', 'butter', 'lilac'].map((t) => `<button class="chip" data-act="theme" data-t="${t}" aria-pressed="${m.theme === t}">${cap(t)}</button>`).join('')}</div></div>
      ${S.isAdmin ? `<div class="card"><h3>Housemates</h3>${S.members.filter((x) => x.id !== S.me).map((x) => `<div class="row" style="padding:8px 0">${face(x.id)}<b class="grow">${esc(x.name)}</b>${x.joined ? `<button class="btn quiet" data-act="reset-login" data-id="${x.id}">Forgot password</button>` : `<button class="btn quiet" data-act="invite" data-id="${x.id}">Invite</button>`}</div>`).join('')}</div>` : ''}
      <form class="card" data-form="password"><h3>Change password</h3><label for="p-old">Current password</label><input type="password" id="p-old" autocomplete="current-password" required><label for="p-new">New password</label><input type="password" id="p-new" minlength="8" autocomplete="new-password" required><button class="btn quiet block" style="margin-top:12px">Change it</button></form>
      <div class="card"><h3>Put it on your home screen</h3><p class="small muted">iPhone: open this in Safari, tap Share, then Add to Home Screen. Android: use the browser menu, then Add to Home screen.</p></div>
      <button class="btn quiet block" data-act="sign-out">Sign out</button></div>`;
}

// ── Signed out ──────────────────────────────────────────────────────────────
const trio = () => `<div class="trio" aria-hidden="true">${['kamil', 'chloe', 'caleb'].map((id, i) => avatarSvg({ ...DEFAULTS[id], held: ['plunger', 'duster', 'mop'][i] }, { view: 'body' })).join('')}</div>`;
const inviteFromUrl = () => new URLSearchParams(location.hash.slice(1)).get('join') ?? '';

function authView() {
  if (!configured) return `<div class="welcome">${trio()}<h1>Nearly there</h1><p class="section" style="margin-top:12px">The app isn’t connected to its database yet. Follow “Set it up” in the README, then fill in <b>site/config.js</b>.</p></div>`;
  const code = ui.code ||= inviteFromUrl();
  const up = ui.authMode === 'up';
  return `<div class="welcome">${trio()}<h1>${up ? 'Join the household' : 'Oldmill Chores'}</h1><p class="muted">${up ? 'Pick your own email and password, and add your invite code.' : 'Sign in to see what’s yours this week.'}</p>
    <form data-form="${up ? 'signup' : 'signin'}">${up ? `<label for="code">Invite code</label><input type="text" id="code" value="${esc(code)}" autocapitalize="characters" autocomplete="off" required>` : ''}
      <label for="email">Email</label><input type="email" id="email" autocomplete="email" required><label for="password">Password</label><input type="password" id="password" minlength="8" autocomplete="${up ? 'new-password' : 'current-password'}" required>
      <p class="err" role="alert" hidden></p><button class="btn block" style="margin-top:18px">${up ? 'Create my account' : 'Sign in'}</button></form>
    <button class="btn danger block" style="margin-top:6px;color:var(--brand)" data-act="auth-mode">${up ? 'I already have an account' : 'I have an invite code'}</button>${up ? '' : '<p class="small muted" style="text-align:center">Forgot your password? Ask Kamil for a new invite code.</p>'}</div>`;
}
function joinView() {
  return `<div class="welcome">${trio()}<h1>One more thing</h1><p class="muted">You’re signed in, but not part of the household yet.</p><form data-form="join"><label for="code">Invite code</label><input type="text" id="code" value="${esc(ui.code || inviteFromUrl())}" autocapitalize="characters" autocomplete="off" required><p class="err" role="alert" hidden></p><button class="btn block" style="margin-top:18px">Join</button></form><button class="btn quiet block" style="margin-top:8px" data-act="sign-out">Sign out</button></div>`;
}

// ── Sheets' contents ────────────────────────────────────────────────────────
function jobSheet(id) {
  const a = job(id);
  if (!a) return;
  const c = choreOf(a), r = roomOf(a), mine = a.assignee === S.me, open = a.status === 'open', thisWeek = a.week === S.week, q = S.requests.find((x) => x.assignment === id);
  const tickable = (open && thisWeek) || (a.status === 'missed' && S.today <= addDays(S.week, 1) && a.week === addDays(S.week, -7));
  const days = [...Array(7).keys()].map((i) => addDays(a.week, i)).filter((d) => d >= S.today);
  openSheet(`${c.emoji} ${c.name}`, `<p>${esc(r.name)}, ${esc(niceDate(a.due))}, ${plural(a.points, 'point')}</p>${c.notes ? `<p class="card" style="margin-top:12px">${esc(c.notes)}</p>` : ''}
    <div class="row" style="padding:12px 0">${face(a.doneBy ?? a.assignee)}<span class="grow">${a.status === 'done' ? `Done by ${esc(nameOf(a.doneBy))}` : a.status === 'missed' ? `${esc(cap(nameOf(a.assignee)))} missed this one` : `${esc(isAre(a.assignee))} on this one`}${a.original !== (a.doneBy ?? a.assignee) ? ` <span class="small muted">instead of ${esc(nameOf(a.original))}</span>` : ''}</span></div>
    ${c.steps.length && open ? `<div class="card steps" style="margin-bottom:14px"><h3>Checklist <span class="small muted" style="font-weight:400">optional</span></h3>${c.steps.map((x) => `<label class="check" style="margin:0"><input type="checkbox" data-step="${esc(x)}" data-id="${id}" ${a.checked.includes(x) ? 'checked' : ''}> ${esc(x)}</label>`).join('')}</div>` : ''}
    <div class="stack">${tickable ? `<button class="btn block" data-act="tick" data-id="${id}">${mine ? 'Done' : 'I did this one'}</button>${mine ? '' : `<p class="small muted">You get the ${plural(a.points, 'point')}, and ${esc(member(a.assignee).name)} gets more next week.</p>`}` : ''}
      ${open && mine && thisWeek && c.thenMins && !S.timers.some((t) => t.assignment === id) ? `<button class="btn soft block" data-act="start-timer" data-id="${id}">⏲️ Just started it: remind me in ${mins(c.thenMins)}</button>` : ''}
      ${a.status === 'done' && a.doneBy === S.me && thisWeek ? `<button class="btn quiet block" data-act="undo" data-id="${id}">Not done after all</button>` : ''}
      ${open && !mine && a.due <= S.today ? `<button class="btn quiet block" data-act="nudge" data-id="${id}">👉 Poke ${esc(member(a.assignee).name)}</button>` : ''}
      ${(open && mine && thisWeek && !a.photos.before) ? photoButton(id, 'before', 'Add a before photo') : ''}${a.status === 'done' && a.doneBy === S.me ? photoButton(id, 'after', a.photos.after ? 'Replace the after photo' : 'Add an after photo, +5 coins') : ''}
      ${q && !mine ? `<button class="btn soft block" data-act="take" data-id="${q.id}">Take it off ${esc(member(a.assignee).name)}’s hands</button>` : ''}</div>${open ? supplyChips(c) : ''}
    <div class="shots" ${a.photos.before || a.photos.after ? '' : 'hidden'}></div>
    ${open && mine && thisWeek && a.due <= S.today ? (a.snoozes >= 2 ? '<p class="small muted section">Snoozed twice already, so it can’t wait any longer.</p>' : S.today >= addDays(a.week, 6) ? '<p class="small muted section">The week ends today, so this one can’t be snoozed.</p>'
      : `<form data-form="snooze" data-id="${id}"><label for="why">Not today? <span class="muted" style="font-weight:400">You can say why. Everyone sees it on the Board</span></label><input type="text" id="why" maxlength="300" placeholder="Working late"><button class="btn soft block" style="margin-top:10px">😴 Snooze to tomorrow (${2 - a.snoozes} left)</button></form>`) : ''}
    ${open && mine ? `${a.due > S.today || !thisWeek ? `<div class="label">Do it another day</div><div class="chips">${days.map((d) => `<button class="chip" data-act="move" data-id="${id}" data-d="${d}" aria-pressed="${d === a.due}">${shortDay(d)} ${dayNum(d)}</button>`).join('')}</div>` : ''}
      ${r.people.length > 1 ? (q ? `<button class="btn quiet block section" data-act="cancel-ask" data-id="${q.id}">I can do it after all, stop asking</button>` : `<form data-form="ask" data-id="${id}"><label for="note">Can’t do it?</label><input type="text" id="note" maxlength="300" placeholder="Not home Thursday, can someone take it?"><button class="btn soft block" style="margin-top:10px">Ask someone to cover</button></form>`) : ''}` : ''}`);
  if (a.photos.before || a.photos.after) showShots(id);
}
// Tap what's nearly gone and it's on the shopping list for whoever shares the room.
const supplyChips = (c) => (c.supplies.length ? `<div class="label">Running low?</div><div class="chips">${c.supplies.map((x) => { const on = S.shopping.some((i) => !i.got && i.name.toLowerCase() === x.toLowerCase()); return `<button class="chip" data-act="low" data-chore="${c.id}" data-v="${esc(x)}" aria-pressed="${on}" ${on ? 'disabled' : ''}>${on ? '🛒 ' : ''}${esc(x)}</button>`; }).join('')}</div>` : '');
const photoButton = (id, kind, label) => `<label class="btn quiet block file">📸 ${label}<input type="file" accept="image/*" data-photo="${kind}" data-id="${id}"></label>`;
async function showShots(id) {
  try {
    const rows = await rpc('photos_of', { assignment: id, before_id: null }), at = $('.shots');
    if (at) at.innerHTML = rows.sort((x, y) => (y.kind === 'before') - (x.kind === 'before')).map((p) => `<figure><img src="data:image/jpeg;base64,${esc(p.data)}" alt="${cap(p.kind)}"><figcaption class="small">${cap(p.kind)}${p.member === S.me ? ` <button class="link" data-act="delete-photo" data-id="${p.id}">Delete</button>` : ''}</figcaption></figure>`).join('');
  } catch { /* the photos just don't show */ }
}
// After a tick: what you earned, and a chance to show it off.
function doneSheet(id, coins, drops) {
  const a = job(id), c = choreOf(a);
  openSheet('Done!', `<div class="hero">${drops.map((d) => { const b = S.badges.find((x) => x.id === d.badge); return b ? `<div class="drop">${medal(b, d.tier, { size: 'l' })}<b>${d.tier ? `${TIERS[d.tier]} ` : ''}${esc(b.name)}</b></div>` : ''; }).join('')}<h2>+${coins} coins</h2><p class="muted">${esc(c.name)}</p></div>${supplyChips(c)}
    <div class="stack section">${a.photos.after ? '' : photoButton(id, 'after', 'Show it off, +5 coins')}<button class="btn block" data-act="close">Nice</button></div>`);
}

function roomSheet(id) {
  const r = roomById(id), jobs = inWeek(S.week).filter((a) => choreOf(a).room === id);
  openSheet(`${r.emoji} ${r.name}`, `<p class="muted">${S.startedOn ? (r.dirty ? `${esc(cap(nameOf(r.dirty)))} said it needs doing` : MOOD[roomMood(jobs, S.today)]) : 'The rota hasn’t started yet'}</p><div class="list section" style="margin-top:14px">${jobs.map((a) => jobRow(a, { showWho: true })).join('') || '<p class="empty">Nothing on in here this week.</p>'}</div><div class="btns">${S.startedOn && r.people.length > 1 ? `<button class="btn soft" data-act="flag" data-id="${esc(id)}" ${r.flagged ? 'disabled' : ''}>${r.flagged ? 'Flagged today' : 'It’s dirty'}</button>` : ''}<button class="btn quiet" data-act="decorate" data-id="${esc(id)}">Decorate</button><button class="btn quiet" data-act="new-chore" data-room="${esc(id)}">Add a chore</button></div>`);
}

function voteSheet(id, chain) {
  const c = S.chores.find((x) => x.id === id);
  ui.chain = chain;
  const votes = c.votes ? Object.entries(c.votes) : [];
  openSheet(`${c.emoji} ${c.name}`, `<p class="muted">${esc(roomById(c.room).name)}, ${esc(frequency(c).toLowerCase())}</p>${c.notes ? `<p style="margin-top:8px">${esc(c.notes)}</p>` : ''}
    ${c.people.length > 1 && c.people.includes(S.me) ? `<div class="label">Do you mind doing it?</div><div class="chips">${[[1, '😍 Like it'], [0, '😐 It’s fine'], [-1, '😖 Hate it']].map(([v, l]) => `<button class="chip" data-act="feel" data-id="${id}" data-v="${v}" aria-pressed="${c.myFeeling === v}">${l}</button>`).join('')}</div><p class="small muted" style="margin-top:6px">Only you see this. The rota leans your way when it can, and points stay even.</p>` : ''}
    <div class="label">How much is it worth each time?</div><div class="votes">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<button class="num" data-act="cast" data-id="${id}" data-n="${n}" aria-pressed="${c.myVote === n}">${n}</button>`).join('')}</div>
    <div class="scale small muted"><span>Two minutes</span><span>An hour of misery</span></div>
    <p class="small section">${votes.length ? `Votes: ${votes.map(([m, n]) => `${esc(cap(nameOf(m)))} ${n}`).join(', ')}. The middle one counts: ${plural(c.points, 'point')}.` : c.voteCount ? `${plural(c.voteCount, 'vote')} in already. You’ll see ${c.voteCount === 1 ? 'it' : 'them'} once you’ve voted.` : `Set to ${plural(c.points, 'point')} until someone votes.`}</p>
    ${chain ? `<p class="small muted">${unvoted().length} left</p>` : ''}`);
}

const QUICK = ['🧹', '🧽', '🗑️', '♻️', '🧺', '🚿', '🚽', '🍽️', '🪣', '🪴', '🛒', '🔧'];
function choreSheet(c, room) {
  const f = ui.form = { id: c?.id, emoji: c?.emoji ?? '🧹', room: c?.room ?? room ?? S.rooms.find((r) => r.people.length === S.members.length)?.id ?? S.rooms[0].id, people: null, days: [...(c?.days ?? [])], kind: c?.onceOn ? 'once' : 'repeat', points: 3 };
  f.people = c?.people ?? roomById(f.room).people;
  openSheet(c ? 'Edit chore' : 'Add a chore', `<form data-form="chore"><label for="c-name">What needs doing?</label><input type="text" id="c-name" maxlength="60" value="${esc(c?.name)}" placeholder="Clean the windows" required>
    <div class="chips" style="margin-top:10px">${[...new Set([f.emoji, ...QUICK])].map((x) => `<button type="button" class="chip" data-act="f-emoji" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div>
    <label for="c-room">Where?</label><select id="c-room">${S.rooms.map((r) => `<option value="${esc(r.id)}" ${r.id === f.room ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select>
    <div class="label">Who?</div><div id="f-people"></div>
    <div class="label">How often?</div><div class="chips"><button type="button" class="chip" data-act="f-kind" data-v="repeat">Regularly</button><button type="button" class="chip" data-act="f-kind" data-v="once">Just once</button></div>
    <div id="f-repeat"><div class="two"><div><label for="c-times">Times</label><select id="c-times">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<option value="${n}" ${n === (c?.times ?? 1) ? 'selected' : ''}>${n === 1 ? 'Once' : n === 2 ? 'Twice' : `${n} times`}</option>`).join('')}</select></div>
      <div><label for="c-every">Every</label><select id="c-every">${[1, 2, 3, 4, 6, 8, 12].map((n) => `<option value="${n}" ${!c?.everyDays && n === (c?.everyWeeks ?? 1) ? 'selected' : ''}>${n === 1 ? 'week' : `${n} weeks`}</option>`).join('')}${[...new Set([2, 3, 5, 10, 20, c?.everyDays].filter(Boolean))].sort((a, b) => a - b).map((n) => `<option value="d${n}" ${n === c?.everyDays ? 'selected' : ''}>${n} days</option>`).join('')}</select></div></div>
      <div id="f-next"><label for="c-next">Next one on</label><input type="date" id="c-next" value="${c?.nextOn ?? S.today}"></div>
      <div id="f-set"><div class="label">On set days? <span class="muted" style="font-weight:400">Leave blank and the rota picks</span></div><div class="chips">${DAYS.map((d, i) => `<button type="button" class="chip" data-act="f-day" data-v="${i + 1}">${d}</button>`).join('')}</div></div></div>
    <div id="f-once"><label for="c-once">Which day?</label><input type="date" id="c-once" value="${c?.onceOn ?? S.today}" min="${S.today}"></div>
    ${c ? '' : `<div class="label">Your vote on points</div><div class="votes">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<button type="button" class="num" data-act="f-points" data-v="${n}">${n}</button>`).join('')}</div>`}
    <label for="c-notes">What counts as done? <span class="muted" style="font-weight:400">Optional</span></label><textarea id="c-notes" maxlength="500">${esc(c?.notes)}</textarea>
    <label for="c-steps">Checklist <span class="muted" style="font-weight:400">Optional, one step per line</span></label><textarea id="c-steps" maxlength="900" placeholder="Sweep first&#10;Mop&#10;Rinse the bucket">${esc((c?.steps ?? []).join('\n'))}</textarea><button type="button" class="btn quiet" style="margin-top:8px" data-act="suggest-steps">Suggest one</button>
    <details style="margin-top:12px" ${c?.supplies.length || c?.thenMins ? 'open' : ''}><summary>Supplies and a reminder</summary><label for="c-supplies" style="margin-top:4px">What does it use up? <span class="muted" style="font-weight:400">Separate with commas</span></label><input type="text" id="c-supplies" maxlength="300" value="${esc((c?.supplies ?? []).join(', '))}" placeholder="Bin bags, sponges">
      <label for="c-then">Remind them of something after?</label><input type="text" id="c-then" maxlength="60" value="${esc(c?.thenText)}" placeholder="Hang the washing up"><label for="c-mins" class="sr">How long after</label><select id="c-mins" style="margin-top:8px">${[...new Set([10, 20, 30, 45, 60, 90, 120, 180, 1440, c?.thenMins].filter(Boolean))].sort((a, b) => a - b).map((n) => `<option value="${n}" ${n === (c?.thenMins ?? 60) ? 'selected' : ''}>After ${mins(n)}</option>`).join('')}</select></details>
    <button class="btn block" style="margin-top:16px">${c ? 'Save' : 'Add chore'}</button></form>${c ? `<button class="btn danger block" data-act="remove-chore" data-id="${c.id}">Remove this chore</button>` : ''}`);
  syncForm();
}
function syncForm() {
  const f = ui.form, r = roomById(f.room);
  f.people = f.people.filter((p) => r.people.includes(p));
  if (!f.people.length) f.people = [...r.people];
  $('#f-people').innerHTML = `<div class="chips">${r.people.map((p) => `<button type="button" class="chip" data-act="f-person" data-v="${p}" aria-pressed="${f.people.includes(p)}">${face(p, 's')}${esc(cap(nameOf(p)))}</button>`).join('')}</div>
    <p class="small muted" style="margin-top:8px">${f.people.length === 1 ? `Always ${esc(nameOf(f.people[0]))}.` : `${esc(cap(listNames(f.people)))} take turns.`} ${r.people.length === 1 ? 'Only you can see this room.' : r.people.length < S.members.length ? `Only ${esc(listNames(r.people))} can see it.` : ''}</p>`;
  const press = (act, on) => $$(`[data-act="${act}"]`).forEach((b) => b.setAttribute('aria-pressed', on(b.dataset.v)));
  press('f-emoji', (v) => v === f.emoji); press('f-kind', (v) => v === f.kind); press('f-day', (v) => f.days.includes(+v)); press('f-points', (v) => +v === f.points);
  $('#f-repeat').hidden = f.kind === 'once'; $('#f-once').hidden = f.kind !== 'once'; const byDay = $('#c-every').value.startsWith('d');
  $('#f-next').hidden = !byDay; $('#f-set').hidden = byDay; $('#c-times').disabled = byDay || f.days.length > 0; if (byDay) $('#c-times').value = '1';
}

// Days away, a busy week and visitors all live in here, so the screens only need one button.
function plansSheet() {
  const kind = ui.plan ??= 'away', busy = (w) => S.busy.some((x) => x.member === S.me && x.week === w), next = addDays(S.week, 7), row = (w, title, text) => `<div class="row"><span class="grow"><b>${title}</b><span class="small muted" style="display:block">${text}</span></span><button class="btn ${busy(w) ? 'quiet' : ''}" data-act="${busy(w) ? 'unbusy' : 'busy'}" data-id="${w}">${busy(w) ? 'Undo' : 'Set'}</button></div>`;
  openSheet('Change of plan', `<div class="seg" style="margin-top:4px">${[['away', 'I’m away'], ['busy', 'Busy week'], ['guests', 'People over']].map(([k, l]) => `<button data-act="plan" data-v="${k}" aria-pressed="${kind === k}">${l}</button>`).join('')}</div>${{ away: awayForm, guests: guestForm,
    busy: () => `<p>You get about half your usual share, and make it up over the weeks after.</p><div class="list" style="margin-top:14px">${row(S.week, 'This week', 'It’s already shared out, so this asks for cover on about half of what you have left.')}${row(next, 'Next week', 'The rota gives you less to begin with.')}</div>` }[kind]()}`);
}
const guestForm = () => `<p>The flexible chores in the rooms we all share move to the two days before. Nobody gets extra.</p><form data-form="guests"><label for="g-on">Which day?</label><input type="date" id="g-on" value="${addDays(S.week, S.today > addDays(S.week, 5) ? 12 : 5)}" min="${S.today}" max="${addDays(S.today, 60)}" required>
  <label for="g-note">Note <span class="muted" style="font-weight:400">Optional, everyone sees it</span></label><input type="text" id="g-note" maxlength="100" placeholder="Dinner, about six of us"><button class="btn block" style="margin-top:14px">Save</button></form>`;
function awayForm() {
  return `<form data-form="away"><div class="two"><div><label for="a-from">From</label><input type="date" id="a-from" value="${S.today}" min="${S.today}" required></div><div><label for="a-to">To</label><input type="date" id="a-to" value="${S.today}" min="${S.today}" required></div></div>
    <label for="a-note">Note <span class="muted" style="font-weight:400">Optional, everyone sees it</span></label><input type="text" id="a-note" maxlength="200" placeholder="At my parents’">
    <label class="check"><input type="checkbox" id="a-ask" checked> Ask the others to cover my chores on those days</label>
    <p class="small muted">Next week’s rota works around it. You still catch up on your points later, at most half a week’s worth extra at a time.</p><button class="btn block" style="margin-top:14px">Save</button></form>`;
}

function inviteSheet(m) {
  const url = `${location.origin}${location.pathname}#join=${m.invite}`;
  openSheet(`Invite ${m.name}`, `<p>Send this only to ${esc(m.name)}. It works once, and whoever uses it becomes ${esc(m.name)}.</p><p class="card section" style="overflow-wrap:anywhere">${esc(url)}</p><div class="btns">${navigator.share ? `<button class="btn" data-act="share" data-v="${esc(url)}">Share</button>` : ''}<button class="btn ${navigator.share ? 'quiet' : ''}" data-act="copy" data-v="${esc(url)}">Copy link</button></div>`);
}

// ── What buttons do ─────────────────────────────────────────────────────────
const ACT = {
  close: closeSheet,
  scrim: (el, ev) => { if (ev.target === el) closeSheet(); },
  room: (el) => roomSheet(el.dataset.id),
  job: (el) => jobSheet(+el.dataset.id),
  async tick(el) {
    const a = job(+el.dataset.id), before = S.coins, had = new Set(S.drops.map((d) => d.id)), full = S.goal?.reached;
    const box = el.getBoundingClientRect();
    if (!(await send('complete_chore', { assignment: a.id }, { key: `job${a.id}` }))) return;
    doneSheet(a.id, S.coins - before, S.drops.filter((d) => d.member === S.me && !had.has(d.id)));
    if (!full && S.goal?.reached) toast('That filled the takeaway fund! 🍕');
    confetti({ getBoundingClientRect: () => box });
  },
  ten: tenMinutes,
  together: togetherSheet,
  'join-cleanup': (el) => send('join_cleanup', { cleanup_id: +el.dataset.id, going: Boolean(el.dataset.yes) }, { done: el.dataset.yes ? 'You’re in' : 'No bother' }),
  'start-timer': (el) => send('start_timer', { assignment: +el.dataset.id }, { done: 'Timer’s on' }),
  'clear-timer': (el) => send('clear_timer', { assignment: +el.dataset.id }, { key: `timer${el.dataset.id}` }),
  async low(el) {
    const c = S.chores.find((x) => x.id === +el.dataset.chore), item = el.dataset.v;
    if (!(await send('add_shopping', { item, audience: roomById(c.room).people }, { keepSheet: true, done: `${item} added to the shopping list` }))) return;
    $$(`[data-act="low"]`).filter((b) => b.dataset.v === item).forEach((b) => { b.disabled = true; b.setAttribute('aria-pressed', 'true'); });
  },
  flag: (el) => { const r = roomById(el.dataset.id); return send('flag_room', { room: r.id }, { done: (who) => (who === S.me ? 'That one’s yours, and it’s due today' : `${member(who).name} has it on today’s list`) }); },
  fair: fairSheet,
  plans: () => { ui.plan = 'away'; plansSheet(); },
  plan: (el) => { ui.plan = el.dataset.v; plansSheet(); },
  busy: (el) => { const next = el.dataset.id !== S.week; return send('set_busy', { next_week: next, is_on: true }, { done: (n) => (next ? 'Next week’s lighter now' : n ? `Asked for cover on ${plural(n, 'chore')}` : 'Saved. Nothing left worth covering.') }); },
  unbusy: (el) => send('set_busy', { next_week: el.dataset.id !== S.week, is_on: false }, { done: 'Back to normal' }),
  unguest: (el) => send('remove_guests', { guest_id: +el.dataset.id }, { done: 'Removed' }),
  event: () => { rpc('saw_event').catch(() => {}); S.event.isNew = false; render(); eventSheet(); },
  'event-seen': () => send('saw_event', {}),
  'decor-event': (el) => { const d = S.decor.find((x) => x.id === el.dataset.v); ui.dec = { room: (S.rooms.find(everyone) ?? S.rooms[0]).id, slot: d.slot, pick: d.id }; decorSheet(); },
  decorate: (el) => { ui.dec = { room: el.dataset.id, slot: 'wall', pick: null }; decorSheet(); },
  'decor-slot': (el) => { Object.assign(ui.dec, { slot: el.dataset.v, pick: null }); decorSheet(); },
  'decor-pick': (el) => { ui.dec.pick = el.dataset.v; decorSheet(); },
  async 'decor-buy'() { const x = ui.dec; if (await send('decorate', { room: x.room, slot: x.slot, item: x.pick }, { keepSheet: true })) { x.pick = null; decorSheet(); } },
  async 'decor-off'() { const x = ui.dec; if (await send('decorate', { room: x.room, slot: x.slot, item: null }, { keepSheet: true })) { x.pick = null; decorSheet(); } },
  trade: () => { ui.trade = null; tradeSheet(); },
  'trade-who': (el) => { ui.trade = { who: el.dataset.v }; tradeSheet(); },
  'trade-pick': (el) => { ui.trade[el.dataset.k] = el.dataset.v; tradeSheet(); },
  async 'trade-offer'() { const t = ui.trade; if (await send('offer_trade', { to_member: t.who, give: t.give, want: t.want }, { keepSheet: true, done: 'Offer sent' })) { ui.trade = { who: t.who }; tradeSheet(); } },
  'trade-answer': (el) => send('answer_trade', { trade_id: +el.dataset.id, accept: Boolean(el.dataset.yes) }, { done: el.dataset.yes ? 'Traded!' : el.dataset.mine ? 'Cancelled' : 'Turned down' }),
  recap: (el) => recapSheet(el.dataset.w),
  goal: goalSheet,
  async crave(el) { if (await send('pick_takeaway', { food: el.dataset.v }, { keepSheet: true })) goalSheet(); },
  claim: () => { if (confirm('Had your takeaway? This empties the bar and starts the next one.')) send('claim_goal', {}, { done: 'Hope it was good. On to the next one!' }); },
  boxes: () => { ui.me = 'boxes'; location.hash = 'me'; },
  me: (el) => { ui.me = el.dataset.v; render(); scrollTo(0, 0); },
  'badges-of': (el) => { ui.badgesOf = el.dataset.v; render(); },
  badge: (el) => badgeSheet(el.dataset.v),
  'open-box': openBox,
  'buy-box': () => send('buy_box', {}, { done: 'Yours to open' }),
  'try-on': (el) => { const i = S.items.find((x) => x.id === el.dataset.v); ui.look = { ...(ui.look ?? {}), [i.slot]: i.id }; ui.slot = i.slot; ui.me = 'avatar'; closeSheet(); if (currentTab()[0] !== 'me') location.hash = 'me'; render(); scrollTo(0, 0); },
  async 'wear-won'(el) { const i = S.items.find((x) => x.id === el.dataset.v); if (await send('save_avatar', { avatar: { ...avatarOf(member(S.me)), [i.slot]: i.id } }, { done: 'Looking good' })) { ui.look = null; render(); } },
  board: (el) => { ui.board = el.dataset.v; if (ui.board === 'photos') ui.photos = null; render(); },
  shopping: () => { ui.board = 'shopping'; location.hash = 'board'; },
  got: (el) => send('got_shopping', { item_id: +el.dataset.id, got: Boolean(el.dataset.on) }, { key: `shop${el.dataset.id}` }),
  filter: (el) => { ui.filter = el.dataset.v; ui.found = null; ui.end = false; render(); if (filtered()) loadFeed(); },
  who: (el) => { ui.who = ui.who === el.dataset.v ? null : el.dataset.v; ui.found = null; ui.end = false; render(); if (filtered()) loadFeed(); },
  older: () => loadFeed(true),
  'more-photos': () => loadPhotos(true),
  photo: (el) => { const p = ui.photos.find((x) => x.id === +el.dataset.id); openSheet(`${p.emoji} ${p.name}`, `<p class="muted">${esc(cap(nameOf(p.member)))}, ${esc(niceDate(dayOf(p.at)))} at ${clock(p.at)}</p><div class="shots" style="margin-top:12px"><p class="empty">Developing…</p></div>`); showShots(p.assignment); },
  async 'delete-photo'(el) { if (confirm('Delete this photo for everyone? It can’t be brought back.') && await send('delete_photo', { photo: +el.dataset.id }, { done: 'Deleted' })) { ui.photos = null; render(); } },
  async feel(el) { const chain = ui.chain, id = +el.dataset.id; if (await send('set_feeling', { chore: id, feeling: +el.dataset.v }, { keepSheet: true })) voteSheet(id, chain); },
  'suggest-steps': () => { const l = CHECKLISTS[bare(ui.form.emoji)] ?? ['Clear the space', 'Do the job', 'Put everything back']; $('#c-steps').value = l.join('\n'); },
  'nudge-at': (el) => send('set_nudge', { at_time: el.dataset.v ?? null }, { done: el.dataset.v ? 'On' : 'Off' }),
  undo: (el) => send('undo_chore', { assignment: +el.dataset.id }, { key: `job${el.dataset.id}`, done: 'Back on the list' }),
  nudge: (el) => send('nudge', { assignment: +el.dataset.id }, { done: 'Poked. You can go again in 10 minutes.' }),
  move: (el) => send('move_chore', { assignment: +el.dataset.id, to_day: el.dataset.d }, { done: `Moved to ${weekday(el.dataset.d)}` }),
  take: (el) => send('take_ask', { request: +el.dataset.id }, { done: 'It’s on your list now' }),
  'cancel-ask': (el) => send('cancel_ask', { request: +el.dataset.id }, { done: 'Stopped asking' }),
  swap(el) {
    const q = S.requests.find((x) => x.id === +el.dataset.id), a = job(q.assignment);
    openSheet('Offer a swap', `<p>You do ${esc(choreOf(a).name.toLowerCase())} (${plural(a.points, 'pt')}). ${esc(member(q.from).name)} does one of these for you:</p><div class="list section">${swappable(q).map((x) => `<div class="row"><button class="row-main" data-act="offer" data-q="${q.id}" data-id="${x.id}"><span class="emoji">${esc(choreOf(x).emoji)}</span><span class="grow"><b>${esc(choreOf(x).name)}</b><span class="small muted">${esc(niceDate(x.due))}</span></span><span class="pts num">${plural(x.points, 'pt')}</span></button></div>`).join('')}</div>`);
  },
  offer: (el) => send('offer_swap', { request: +el.dataset.q, assignment: +el.dataset.id }, { done: 'Offer sent' }),
  answer: (el) => send('answer_swap', { offer: +el.dataset.id, accept: Boolean(el.dataset.yes) }, { done: el.dataset.yes ? 'Swapped' : 'Turned down' }),
  week: (el) => { ui.week = +el.dataset.w; render(); },
  only: () => { ui.only = !ui.only; render(); },
  unaway: (el) => send('remove_away', { away_id: +el.dataset.id }, { done: 'Removed' }),
  vote: (el) => voteSheet(+el.dataset.id, false),
  'vote-next': () => voteSheet(unvoted()[0].id, true),
  async cast(el) {
    const chain = ui.chain;
    if (!(await send('vote', { chore: +el.dataset.id, pts: +el.dataset.n }, { keepSheet: true }))) return;
    if (chain && unvoted().length) voteSheet(unvoted()[0].id, true);
    else if (chain) { closeSheet(); toast('All voted. Thanks!'); } else voteSheet(+el.dataset.id, false);
  },
  chore: (el) => choreSheet(S.chores.find((c) => c.id === +el.dataset.id)),
  'new-chore': (el) => choreSheet(null, el.dataset.room),
  'remove-chore': (el) => { if (confirm('Remove this chore from the rota for everyone?')) send('remove_chore', { chore: +el.dataset.id }, { done: 'Removed' }); },
  'f-emoji': (el) => { ui.form.emoji = el.dataset.v; syncForm(); },
  'f-kind': (el) => { ui.form.kind = el.dataset.v; syncForm(); },
  'f-points': (el) => { ui.form.points = +el.dataset.v; syncForm(); },
  'f-day': (el) => { const v = +el.dataset.v, d = ui.form.days; ui.form.days = d.includes(v) ? d.filter((x) => x !== v) : [...d, v].sort(); syncForm(); },
  'f-person': (el) => { const v = el.dataset.v, p = ui.form.people; ui.form.people = p.includes(v) ? (p.length > 1 ? p.filter((x) => x !== v) : p) : [...p, v]; syncForm(); },
  'new-room': () => openSheet('Add a room', `<form data-form="room"><label for="r-name">Name</label><input type="text" id="r-name" maxlength="40" required placeholder="Balcony"><label for="r-emoji">Emoji</label><input type="text" id="r-emoji" maxlength="4" value="🏠"><label for="r-floor">Floor</label><select id="r-floor"><option value="0">Ground floor</option><option value="1">Upstairs</option></select>
    <div class="label">Who shares it? <span class="muted" style="font-weight:400">Nobody else will see it</span></div>${S.members.map((m) => `<label class="check" style="margin:0"><input type="checkbox" name="r-people" value="${m.id}" ${m.id === S.me ? 'checked disabled' : 'checked'}> ${esc(cap(nameOf(m.id)))}</label>`).join('')}<button class="btn block" style="margin-top:14px">Add room</button></form>`),
  audience: (el) => { ui.audience = el.dataset.a; const id = $('#say') ? '#say' : '#shop', draft = $(id).value; render(); $(id).value = draft; },
  cheer: (el) => send('cheer', { post: +el.dataset.id }, { key: `cheer${el.dataset.id}` }),
  slot: (el) => { ui.slot = el.dataset.s; render(); },
  wear: (el) => { ui.look = { ...(ui.look ?? {}), [el.dataset.k]: el.dataset.v }; render(); },
  // A random outfit from what you already have, so it can always be saved.
  surprise: () => {
    const any = (l) => l[Math.floor(Math.random() * l.length)], n = (l) => String(Math.floor(Math.random() * l.length));
    const have = (slot) => S.items.filter((i) => i.slot === slot && ART[slot].includes(i.id) && owns(i)).map((i) => i.id), maybe = (slot) => any(['none', ...have(slot), ...have(slot)]);
    ui.look = { hair: any(HAIR), hairColour: n(HAIR_COLOURS), eyes: any(EYES), mouth: any(MOUTHS), extra: any(EXTRAS), topColour: n(COLOURS), bottomColour: n(COLOURS), bgColour: n(BG_COLOURS),
      ...Object.fromEntries(['top', 'bottom', 'shoes', 'bg'].map((k) => [k, any(have(k))])), ...Object.fromEntries(['hat', 'glasses', 'held', 'back', 'pet', 'effect'].map((k) => [k, maybe(k)])) };
    render();
  },
  'reset-look': () => { ui.look = null; render(); },
  async 'save-look'() { const avatar = look(); if (await send('save_avatar', { avatar }, { done: 'Looking good' })) { ui.look = null; render(); } },
  async buy(el) {
    const a = look();
    const box = el.getBoundingClientRect();
    for (const i of S.items.filter((x) => a[x.slot] === x.id && !owns(x))) if (!(await send('buy_item', { item: i.id }))) return;
    if (await send('save_avatar', { avatar: a }, { done: 'It’s yours' })) { ui.look = null; render(); confetti({ getBoundingClientRect: () => box }); }
  },
  theme: (el) => send('save_theme', { theme: el.dataset.t }),
  async 'alerts-on'() {
    if (ui.pending.has('alerts')) return;
    ui.pending.add('alerts');
    render();
    let sub;
    try { sub = await subscribe(S.pushKey); } catch (err) { toast(err.message); } finally { ui.pending.delete('alerts'); render(); }
    if (!sub || !(await send('save_push', sub, { done: 'Alerts are on' }))) return;
    ui.endpoint = sub.endpoint;
    localStorage.setItem('alerts', S.me);
    render();
  },
  async 'alerts-off'() {
    localStorage.removeItem('alerts');
    const endpoint = ui.endpoint;
    if (await send('remove_push', { endpoint }, { done: 'Alerts off for this phone' })) { (await currentSub())?.unsubscribe().catch(() => {}); ui.endpoint = null; render(); }
  },
  'alerts-later': () => { localStorage.setItem('alerts-later', '1'); render(); },
  'test-alert': () => send('test_alert', {}, { done: 'Sent. It can take a few seconds.' }),
  start: () => { const missing = S.members.filter((m) => !m.joined).map((m) => m.name); if (!missing.length || confirm(`${missing.join(' and ')} ${missing.length > 1 ? 'haven’t' : 'hasn’t'} joined yet and won’t get chores this week. Start anyway?`)) send('start_rota', { url: location.origin + location.pathname }, { done: 'And we’re off!' }); },
  invite: (el) => inviteSheet(member(el.dataset.id)),
  async 'reset-login'(el) { const m = member(el.dataset.id); if (confirm(`This signs ${m.name} out and deletes their old sign-in. They keep their points and avatar, and make a new password with a fresh invite. Go ahead?`) && await send('reset_login', { member: m.id })) inviteSheet(member(m.id)); },
  async copy(el) { try { await navigator.clipboard.writeText(el.dataset.v); toast('Copied'); } catch { toast('Couldn’t copy. Press and hold to select it.'); } },
  share: (el) => navigator.share({ title: 'Oldmill Chores', url: el.dataset.v }).catch(() => {}),
  async 'sign-out'() {
    localStorage.removeItem('alerts');
    if (alertsOn()) await rpc('remove_push', { endpoint: ui.endpoint }).catch(() => {}); // the next person here shouldn't get your alerts
    if (ui.endpoint) (await currentSub().catch(() => null))?.unsubscribe().catch(() => {});
    ui.endpoint = null; S = null; Object.assign(ui, { look: null, me: 'avatar', board: 'feed', filter: 'all', who: null, older: [], found: null, photos: null, badgesOf: null }); localStorage.removeItem('state'); await signOut(); location.hash = ''; boot(); },
  'auth-mode': () => { ui.authMode = ui.authMode === 'up' ? 'in' : 'up'; boot(); },
};
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (el && !el.disabled) ACT[el.dataset.act]?.(el, ev);
});

const val = (id) => $(`#${id}`).value.trim();
const FORM = {
  ask: (f) => send('ask_cover', { assignment: +f.dataset.id, note: val('note') }, { done: 'Asked. You’ll see here when someone takes it.' }),
  snooze: (f) => send('snooze', { assignment: +f.dataset.id, note: val('why') }, { done: 'Snoozed until tomorrow' }),
  goal: () => send('set_goal', { points: +val('g-points') }, { done: 'Changed' }),
  shop: async () => { const item = val('shop'); if (item && await send('add_shopping', { item, audience: audienceNow() })) { $('#shop').value = ''; $('#shop').focus(); } },
  password: async (f) => {
    const btn = $('button', f);
    btn.disabled = true;
    try { await changePassword($('#p-old').value, $('#p-new').value); f.reset(); toast('Password changed'); }
    catch (err) { if (err instanceof SignedOut) boot(); else toast(err.message); } finally { btn.disabled = false; }
  },
  say: async () => { const to = audienceNow(); const body = val('say'); if (body && await send('say', { body, audience: to })) $('#say').value = ''; },
  away: () => { const from = val('a-from'), to = val('a-to'); if (to < from) return toast('The end date is before the start'); return send('add_away', { from_day: from, to_day: to, note: val('a-note'), ask: $('#a-ask').checked }, { done: (n) => (n ? `Saved. Asked for cover on ${plural(n, 'chore')}.` : 'Saved') }); },
  together: () => send('plan_cleanup', { on_day: val('t-day'), at_time: val('t-at'), mins: +val('t-mins') }, { done: 'Asked. You’re in already.' }),
  guests: () => send('add_guests', { on_day: val('g-on'), note: val('g-note') }, { done: (n) => (n ? `Saved. ${plural(n, 'chore')} moved up.` : 'Saved') }),
  chore: () => { const f = ui.form; return send('save_chore', { c: { id: f.id, emoji: f.emoji, room: f.room, people: f.people, points: f.points, name: val('c-name'), notes: val('c-notes'), steps: val('c-steps').split('\n'), times: +val('c-times'), everyWeeks: +val('c-every') || 1, everyDays: f.kind === 'repeat' && val('c-every')[0] === 'd' ? +val('c-every').slice(1) : null, nextOn: val('c-next') || null,
    supplies: val('c-supplies').split(','), thenText: val('c-then'), thenMins: val('c-then') ? +val('c-mins') : null, days: f.kind === 'repeat' && f.days.length ? f.days : null, onceOn: f.kind === 'once' ? val('c-once') || S.today : null } }, { done: f.id ? 'Saved' : 'Added to the rota' }); },
  room: () => send('add_room', { name: val('r-name'), emoji: val('r-emoji'), floor: +val('r-floor'), people: $$('[name="r-people"]:checked').map((x) => x.value) }, { done: 'Room added' }),
  signin: (f) => auth(f, () => signIn(val('email'), $('#password').value)),
  signup: (f) => auth(f, async () => { const code = ui.code = val('code'); await signUp(val('email'), $('#password').value); await rpc('join_home', { code }); }),
  join: (f) => auth(f, () => rpc('join_home', { code: val('code') })),
};
document.addEventListener('submit', (ev) => { ev.preventDefault(); FORM[ev.target.dataset.form]?.(ev.target); });
document.addEventListener('change', async (ev) => {
  const t = ev.target, id = +t.dataset.id;
  if (t.dataset.step !== undefined) { if (!(await send('check_step', { assignment: id, step: t.dataset.step, done: t.checked }, { keepSheet: true, key: `step${id}${t.dataset.step}` }))) t.checked = !t.checked; }
  if (t.id === 'nudge-at' && t.value) send('set_nudge', { at_time: t.value }, { done: `Set for ${t.value}` });
  if (t.dataset.photo && t.files[0]) {
    const label = t.closest('.file'), kind = t.dataset.photo;
    label.classList.add('busy');
    try { const data = await shrink(t.files[0]); if (await send('add_photo', { assignment: id, kind, data }, { keepSheet: true, done: kind === 'after' ? 'Lovely. It’s in the collage.' : 'Saved. Now make it shine.' })) { ui.photos = null; jobSheet(id); } }
    catch (err) { toast(err.message); } finally { label.classList.remove('busy'); }
  }
});
document.addEventListener('change', (ev) => { if (ev.target.id === 'c-every') syncForm(); if (ev.target.id === 'c-room') { ui.form.room = ev.target.value; ui.form.people = [...roomById(ui.form.room).people]; syncForm(); } });

async function auth(form, go) {
  const btn = $('button', form), err = $('.err', form);
  btn.disabled = true; err.hidden = true;
  try { await go(); ui.authMode = 'in'; ui.code = ''; if (location.hash.includes('join=')) history_replace(); await boot(); }
  catch (e) {
    if (signedIn() && form.dataset.form === 'signup') { await boot(); toast(e.message); return; }
    err.textContent = e.message === 'Invalid login credentials' ? 'That email and password don’t match.' : e.message; err.hidden = false; btn.disabled = false;
  }
}
const history_replace = () => window.history.replaceState(null, '', location.pathname);

// ── Drawing the page ────────────────────────────────────────────────────────
const TABS = [
  ['home', 'Home', 'M3 11.500 12 4l9 7.500V20h-6v-6H9v6H3z', homeView], ['rota', 'Rota', 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4', rotaView],
  ['chores', 'Chores', 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01', choresView], ['board', 'Board', 'M4 5h16v11H11l-5 4v-4H4z', boardView],
  ['me', 'Me', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0', meView],
];
const currentTab = () => TABS.find(([k]) => k === location.hash.slice(1)) ?? TABS[0];
let drawn = null;
function render() {
  if (!S) return;
  const [key, , , view] = currentTab();
  const typing = $('#view').contains(document.activeElement) && document.activeElement.matches('textarea, input') ? document.activeElement : null;
  const draft = $('#say')?.value, slotsAt = $('.slots')?.scrollLeft, focus = document.activeElement?.dataset ? { ...document.activeElement.dataset } : null;
  const caret = typing?.selectionStart;
  $('#top').hidden = $('#tabs').hidden = false;
  $('#top').innerHTML = `<a class="brand" href="#home">Oldmill Chores</a><a class="me-link num" href="#me" aria-label="${S.coins} coins. Your avatar and settings">${S.coins} coins ${face(S.me)}</a>`;
  const badge = { home: S.startedOn ? othersAsks().length + myOffers().length + incoming().length : 0, chores: unvoted().length, me: S.boxes };
  $('#tabs').innerHTML = TABS.map(([k, l, d]) => `<a href="#${k}" ${k === key ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>${l}${badge[k] ? `<b>${badge[k]}</b>` : ''}</a>`).join('');
  $('#view').innerHTML = view();
  if (drawn !== key) { scrollTo(0, 0); drawn = key; }
  else {
    if (draft && $('#say')) $('#say').value = draft;
    if (slotsAt && $('.slots')) $('.slots').scrollLeft = slotsAt;
    if (typing?.id && $(`#${typing.id}`)) { const t = $(`#${typing.id}`); t.focus({ preventScroll: true }); if (caret != null) t.setSelectionRange(caret, caret); }
    else if (focus?.act && !$('.sheet')) $$('#view [data-act]').find((b) => JSON.stringify({ ...b.dataset }) === JSON.stringify(focus))?.focus({ preventScroll: true });
  }
}
window.addEventListener('hashchange', () => { if (S) { closeSheet(); render(); } else if (inviteFromUrl()) boot(); });

function outside(html) {
  S = null; drawn = null; closeSheet();
  $('#top').hidden = $('#tabs').hidden = true;
  $('#view').innerHTML = html;
}
async function boot() {
  if (inviteFromUrl() && !signedIn()) { ui.code = inviteFromUrl(); ui.authMode = ui.bootedUp ? ui.authMode : 'up'; ui.bootedUp = true; }
  if (!configured || !signedIn()) return outside(authView());
  try {
    const cached = !S && JSON.parse(localStorage.getItem('state') ?? 'null');
    if (cached) { S = cached; render(); } else if (!S) $('#view').innerHTML = '<p class="empty" style="padding-top:40vh">Opening the door…</p>';
  } catch { S = null; localStorage.removeItem('state'); }
  try { await refresh(); syncAlerts(); }
  catch (err) {
    if (err instanceof SignedOut) { localStorage.removeItem('state'); return outside(authView()); }
    if (err.message === 'not_a_member') { localStorage.removeItem('state'); return outside(joinView()); }
    if (S) toast(err.message);
    else outside(`<div class="welcome">${trio()}<h1>Can’t reach the house</h1><p class="section" style="margin-top:12px">${esc(err.message)}</p><button class="btn block" style="margin-top:16px" onclick="location.reload()">Try again</button></div>`);
  }
}
boot();
