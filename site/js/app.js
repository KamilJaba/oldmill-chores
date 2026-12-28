import { configured, rpc, signIn, signOut, signUp, signedIn, SignedOut } from './api.js';
import { ART, avatarOf, avatarSvg, BG_COLOURS, COLOURS, DEFAULTS, EXTRAS, EYES, HAIR, HAIR_COLOURS, HAIR_GROUPS, MOUTHS, SKIN } from './avatar.js';
import { house, MOOD, roomMood } from './house.js';
import { $, $$, addDays, ago, dayNum, DAYS, esc, frequency, niceDate, plural, range, relDay, shortDay, weekday } from './util.js';

let S = null;               // everything the server lets this person see
const ui = { week: 0, only: false, slot: 'hair', look: null, audience: null, authMode: 'in', pending: new Set() };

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
  $('#sheet-root').innerHTML = `<div class="scrim" data-act="scrim"><div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}" tabindex="-1">
    <div class="sheet-top"><h2>${esc(title)}</h2><button class="close" data-act="close" aria-label="Close">×</button></div>${html}</div></div>`;
  document.body.style.overflow = 'hidden';
  $('.sheet').focus({ preventScroll: true });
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
  const nudges = S.posts.filter((p) => p.kind === 'nudge' && p.member !== S.me && Date.now() - new Date(p.at) < 864e5);
  const headline = now.length ? `${plural(now.length, 'chore')} for you today` : later.length ? 'Nothing due today' : mine.length ? 'You’re done for the week' : 'Nothing on your list';
  return `<h1>${headline}</h1><p class="muted">${esc(weekday(S.today))}. ${week.filter((a) => a.status === 'done').length} of ${week.length} chores done this week.</p>
    ${house(S, (id) => week.filter((a) => choreOf(a).room === id), member)}
    <div class="stack section" ${othersAsks().length + myOffers().length + nudges.length ? '' : 'hidden'}>
      ${nudges.map((p) => `<div class="card"><div class="row-main">${face(p.member)}<span class="grow">${esc(member(p.member).name)} ${esc(p.body.replace(member(S.me).name, 'you'))}</span></div></div>`).join('')}
      ${myOffers().map(offerCard).join('')}${othersAsks().map(askCard).join('')}</div>
    ${unvoted().length ? `<div class="card section"><div class="row-main"><span class="grow"><b>${plural(unvoted().length, 'chore')} need${unvoted().length === 1 ? 's' : ''} your vote</b><span class="small muted">Say how much each one is worth, so shares stay fair.</span></span><button class="btn" data-act="vote-next">Vote</button></div></div>` : ''}
    ${now.length ? `<section class="section"><div class="head"><h2>To do now</h2></div><div class="list">${now.map((a) => jobRow(a)).join('')}</div></section>` : ''}
    ${forgot.length ? `<section class="section"><div class="head"><h2>Forgot to tick?</h2></div><p class="small muted" style="margin-bottom:10px">These were marked missed on Sunday. If you did them, tick them by the end of Tuesday.</p><div class="list">${forgot.map((a) => jobRow(a)).join('')}</div></section>` : ''}
    ${later.length ? `<section class="section"><div class="head"><h2>Later this week</h2><button class="btn soft" data-act="away">I’m away…</button></div><div class="list">${later.map((a) => jobRow(a)).join('')}</div></section>` : ''}
    ${done.length ? `<section class="section"><div class="head"><h2>Done</h2><span class="pts num">${sum(done)} points</span></div><div class="list">${done.map((a) => jobRow(a)).join('')}</div></section>` : ''}
    <section class="section"><div class="head"><h2>Fair shares</h2></div><div class="stack">${shares(S.week)}</div></section>`;
}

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
  const away = S.away.filter((x) => x.from <= days[6] && x.to >= days[0]);
  return `<h1>Rota</h1><div class="seg"><button data-act="week" data-w="0" aria-pressed="${ui.week === 0}">This week</button><button data-act="week" data-w="1" aria-pressed="${ui.week === 1}">Next week</button></div>
    ${ui.week ? '<p class="small muted" style="margin-bottom:12px">A draft until Monday. It shifts if someone misses a chore, covers for someone, or adds days away.</p>' : ''}
    <div class="chips"><button class="chip" data-act="only" aria-pressed="${ui.only}">Only mine</button><button class="chip" data-act="away">I’m away…</button></div>
    ${away.length ? `<div class="list section">${away.map((x) => `<div class="row">${face(x.member)}<span class="grow">${esc(isAre(x.member))} away ${esc(range(x.from, x.to))}${x.note ? `<span class="small muted"> (${esc(x.note)})</span>` : ''}</span>${x.member === S.me ? `<button class="btn quiet" data-act="unaway" data-id="${x.id}">Remove</button>` : ''}</div>`).join('')}</div>` : ''}
    <div class="section">${days.map((d) => { const js = jobs.filter((a) => a.due === d); return `<div class="day ${d === S.today ? 'today' : ''}"><div class="day-label"><span class="small">${shortDay(d)}</span><b class="num">${dayNum(d)}</b></div><div>${js.map((a) => {
      const c = choreOf(a), who = a.doneBy ?? a.assignee;
      return `<button class="slot ${who === S.me ? 'mine' : ''} ${a.status === 'done' ? 'done' : ''}" data-act="job" data-id="${a.id}">${face(who, 's')}<span class="grow"><b>${esc(c.name)}</b><span class="small ${a.status === 'open' && a.due < S.today ? 'late' : 'muted'}"> ${a.status === 'done' ? 'done' : a.status === 'open' && a.due < S.today ? 'late' : ''}</span></span><span class="pts num">${a.points}</span></button>`;
    }).join('') || '<p class="small muted" style="padding:12px 0">Nothing</p>'}</div></div>`; }).join('')}</div>
    <section class="section"><div class="head"><h2>Fair shares</h2></div><div class="stack">${shares(w)}</div>${history()}</section>`;
}

function history() {
  const [pool, people] = pools()[0] ?? [];
  const weeks = [...new Set(S.history.filter((h) => h.pool === pool).map((h) => h.week))].slice(-6).reverse();
  if (!weeks.length) return '';
  return `<div class="card" style="margin-top:12px"><h3>Past weeks, whole apartment</h3><div class="share" style="grid-template-columns:1fr repeat(${people.length}, 44px)"><span></span>${people.map((p) => face(p, 's')).join('')}</div>
    ${weeks.map((w) => `<div class="share" style="grid-template-columns:1fr repeat(${people.length}, 44px)"><span class="small">${esc(niceDate(w))}</span>${people.map((p) => `<span class="num">${Math.round(S.history.find((h) => h.week === w && h.pool === pool && h.member === p)?.credit ?? 0)}</span>`).join('')}</div>`).join('')}</div>`;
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

function boardView() {
  const targets = [S.members.map((m) => m.id), ...pools().map(([, p]) => p).filter((p) => p.length < S.members.length)];
  const aud = targets.find((t) => t.join() === ui.audience) ?? targets[0];
  return `<h1>Board</h1><form class="card section" data-form="say"><label for="say" style="margin-top:0">Leave a note</label><textarea id="say" maxlength="500" placeholder="Bins go out early this week"></textarea>
      ${targets.length > 1 ? `<div class="chips" style="margin-top:10px">${targets.map((t) => `<button type="button" class="chip" data-act="audience" data-a="${esc(t.join())}" aria-pressed="${t === aud}">${t.length === S.members.length ? 'Everyone' : esc(cap(listNames(t.filter((x) => x !== S.me)))) + ' only'}</button>`).join('')}</div>` : ''}
      <button class="btn block" style="margin-top:12px">Post</button></form>
    <div class="stack section">${myOffers().map(offerCard).join('')}${othersAsks().map(askCard).join('')}</div>
    <div class="section">${S.posts.map((p) => { const cheered = p.cheers.includes(S.me); return `<div class="msg">${p.member ? face(p.member) : '<span class="emoji" style="width:40px">🏠</span>'}<div class="grow">${p.kind === 'say' ? `<b>${esc(cap(nameOf(p.member)))}</b> <span class="small muted">${ago(p.at)}${p.audience.length < S.members.length ? `, only ${esc(listNames(p.audience))}` : ''}</span><div class="say">${esc(p.body)}</div>`
      : `${p.member ? `<b>${esc(member(p.member).name)}</b> ` : ''}${esc(p.body)}<div class="small muted">${ago(p.at)}</div>`}</div>
      ${p.member && p.member !== S.me || p.cheers.length ? `<button class="cheer" data-act="cheer" data-id="${p.id}" aria-pressed="${cheered}" aria-label="Clap${p.cheers.length ? `, ${p.cheers.length} so far` : ''}">👏${p.cheers.length ? ` ${p.cheers.length}` : ''}</button>` : ''}</div>`; }).join('') || '<p class="empty">Notes and finished chores show up here.</p>'}</div>`;
}

const SLOTS = [['hair', 'Hair'], ['face', 'Face'], ['top', 'Tops'], ['bottom', 'Bottoms'], ['shoes', 'Shoes'], ['hat', 'Hats'], ['glasses', 'Glasses'], ['held', 'In hand'], ['back', 'On your back'], ['pet', 'Pets'], ['effect', 'Effects'], ['bg', 'Scenes']];
const COLOUR_OF = { hair: ['hairColour', HAIR_COLOURS], top: ['topColour', COLOURS], bottom: ['bottomColour', COLOURS], bg: ['bgColour', BG_COLOURS] };
const look = () => ({ ...avatarOf(member(S.me)), ...(ui.look ?? {}) });
const owns = (it) => it.price === 0 || S.owned.includes(it.id);

function meView() {
  const a = look(), s = ui.slot, m = member(S.me);
  const swatches = (key, list) => `<div class="swatches">${list.map((k, i) => `<button class="swatch" style="background:${k}" data-act="wear" data-k="${key}" data-v="${i}" aria-pressed="${String(a[key]) === String(i)}" aria-label="Colour ${i + 1}"></button>`).join('')}</div>`;
  const tile = (key, v, label, extra = '') => `<button class="item" data-act="wear" data-k="${key}" data-v="${v}" aria-pressed="${(a[key] ?? 'none') === v}"><span class="pic">${avatarSvg({ ...a, ...(key === 'hair' ? { hat: 'none' } : ['eyes', 'mouth', 'extra'].includes(key) ? { glasses: 'none' } : {}), [key]: v }, { view: ['hair', 'eyes', 'mouth', 'extra', 'glasses'].includes(key) ? 'head' : 'full' })}</span>${esc(label)}${extra}</button>`;
  let body;
  if (s === 'hair') body = swatches('hairColour', HAIR_COLOURS) + HAIR_GROUPS.map(([title, styles]) => `<h3 style="margin:18px 0 8px">${title}</h3><div class="items">${styles.map(([id, name]) => tile('hair', id, name)).join('')}</div>`).join('');
  else if (s === 'face') body = swatches('skin', SKIN) + [['eyes', EYES], ['mouth', MOUTHS], ['extra', EXTRAS]].map(([k, l]) => `<h3 style="margin:18px 0 8px">${{ eyes: 'Eyes', mouth: 'Mouth', extra: 'Extras' }[k]}</h3><div class="items">${l.map((v) => tile(k, v, cap(v))).join('')}</div>`).join('');
  else {
    const its = S.items.filter((i) => i.slot === s && ART[s].includes(i.id));
    body = (COLOUR_OF[s] ? swatches(...COLOUR_OF[s]) : '') + `<div class="items">${['hat', 'glasses', 'held', 'pet', 'back', 'effect'].includes(s) ? tile(s, 'none', 'None') : ''}${its.map((i) => tile(s, i.id, i.name, owns(i) ? (i.price ? '<span class="got">Yours</span>' : '') : `<span class="price num">${i.price} coins</span>`)).join('')}</div>`;
  }
  const want = S.items.filter((i) => a[i.slot] === i.id && !owns(i)), cost = want.reduce((n, i) => n + i.price, 0);
  return `<div class="studio"><div class="stage">${avatarSvg(a, { label: 'Your avatar' })}</div><div class="grow"><h1>${esc(m.name)}</h1><p class="num" style="color:var(--coin);font-weight:750">${S.coins} coins</p>
      ${ui.look ? (want.length ? `<button class="btn block" data-act="buy" ${cost > S.coins ? 'disabled' : ''}>${cost > S.coins ? `${cost - S.coins} coins short` : `Buy for ${cost}`}</button>` : '<button class="btn block" data-act="save-look">Save look</button>') + '<button class="btn danger block" data-act="reset-look">Undo</button>' : '<p class="small muted">Tap anything to try it on. Chores pay 10 coins a point.</p>'}<button class="btn soft block" data-act="surprise" style="margin-top:6px">Surprise me</button></div></div>
    <div class="slots">${SLOTS.map(([k, l]) => `<button class="chip" data-act="slot" data-s="${k}" aria-pressed="${s === k}">${l}</button>`).join('')}</div>${body}
    <section class="section"><div class="head"><h2>Coins</h2></div><div class="list">${S.coinLog.slice(0, 8).map((x) => `<div class="row"><span class="grow">${esc(x.reason)}<span class="small muted"> ${ago(x.at)}</span></span><b class="num">${x.amount > 0 ? '+' : ''}${x.amount}</b></div>`).join('')}</div></section>
    <section class="section"><div class="head"><h2>Settings</h2></div><div class="stack">
      <div class="card"><h3>Colours</h3><div class="chips" style="margin-top:10px">${['navy', 'pink', 'mint', 'butter', 'lilac'].map((t) => `<button class="chip" data-act="theme" data-t="${t}" aria-pressed="${m.theme === t}">${cap(t)}</button>`).join('')}</div></div>
      <div class="card"><h3>Phone alerts</h3><p class="small muted">${S.ntfyTopic ? 'On. In the free ntfy app, subscribe to this private topic:' : 'Get today’s chores, cover requests and nudges through the free ntfy app. Alerts pass through ntfy.sh, on a long random topic only you know.'}</p>
        ${S.ntfyTopic ? `<p style="overflow-wrap:anywhere;margin:8px 0"><b>${esc(S.ntfyTopic)}</b></p><div class="btns"><button class="btn quiet" data-act="copy" data-v="${esc(S.ntfyTopic)}">Copy</button><button class="btn quiet" data-act="test-alert">Send a test</button><button class="btn danger" data-act="alerts">Turn off</button></div>` : '<div class="btns"><button class="btn quiet" data-act="alerts" data-on="1">Turn on</button></div>'}</div>
      ${S.isAdmin ? `<div class="card"><h3>Housemates</h3>${S.members.filter((x) => x.id !== S.me).map((x) => `<div class="row" style="padding:8px 0">${face(x.id)}<b class="grow">${esc(x.name)}</b>${x.joined ? `<button class="btn quiet" data-act="reset-login" data-id="${x.id}">Forgot password</button>` : `<button class="btn quiet" data-act="invite" data-id="${x.id}">Invite</button>`}</div>`).join('')}</div>` : ''}
      <div class="card"><h3>Put it on your home screen</h3><p class="small muted">iPhone: open this in Safari, tap Share, then Add to Home Screen. Android: use the browser menu, then Add to Home screen.</p></div>
      <button class="btn quiet block" data-act="sign-out">Sign out</button></div></section>`;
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
    <div class="stack">${tickable ? `<button class="btn block" data-act="tick" data-id="${id}">${mine ? 'Done' : 'I did this one'}</button>${mine ? '' : `<p class="small muted">You get the ${plural(a.points, 'point')}, and ${esc(member(a.assignee).name)} gets more next week.</p>`}` : ''}
      ${a.status === 'done' && a.doneBy === S.me && thisWeek ? `<button class="btn quiet block" data-act="undo" data-id="${id}">Not done after all</button>` : ''}
      ${open && !mine && a.due <= S.today ? `<button class="btn quiet block" data-act="nudge" data-id="${id}">Nudge ${esc(member(a.assignee).name)}</button>` : ''}
      ${q && !mine ? `<button class="btn soft block" data-act="take" data-id="${q.id}">Take it off ${esc(member(a.assignee).name)}’s hands</button>` : ''}</div>
    ${open && mine ? `<div class="label">Do it another day</div><div class="chips">${days.map((d) => `<button class="chip" data-act="move" data-id="${id}" data-d="${d}" aria-pressed="${d === a.due}">${shortDay(d)} ${dayNum(d)}</button>`).join('')}</div>
      ${r.people.length > 1 ? (q ? `<button class="btn quiet block section" data-act="cancel-ask" data-id="${q.id}">I can do it after all, stop asking</button>` : `<form data-form="ask" data-id="${id}"><label for="note">Can’t do it?</label><input type="text" id="note" maxlength="300" placeholder="Not home Thursday, can someone take it?"><button class="btn soft block" style="margin-top:10px">Ask someone to cover</button></form>`) : ''}` : ''}`);
}

function roomSheet(id) {
  const r = roomById(id), jobs = inWeek(S.week).filter((a) => choreOf(a).room === id);
  openSheet(`${r.emoji} ${r.name}`, `<p class="muted">${S.startedOn ? MOOD[roomMood(jobs, S.today)] : 'The rota hasn’t started yet'}</p><div class="list section" style="margin-top:14px">${jobs.map((a) => jobRow(a, { showWho: true })).join('') || '<p class="empty">Nothing on in here this week.</p>'}</div><button class="btn quiet block" style="margin-top:14px" data-act="new-chore" data-room="${esc(id)}">Add a chore in here</button>`);
}

function voteSheet(id, chain) {
  const c = S.chores.find((x) => x.id === id);
  ui.chain = chain;
  const votes = c.votes ? Object.entries(c.votes) : [];
  openSheet(`${c.emoji} ${c.name}`, `<p class="muted">${esc(roomById(c.room).name)}, ${esc(frequency(c).toLowerCase())}</p>${c.notes ? `<p style="margin-top:8px">${esc(c.notes)}</p>` : ''}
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
      <div><label for="c-every">Every</label><select id="c-every">${[1, 2, 3, 4, 6, 8, 12].map((n) => `<option value="${n}" ${n === (c?.everyWeeks ?? 1) ? 'selected' : ''}>${n === 1 ? 'week' : `${n} weeks`}</option>`).join('')}</select></div></div>
      <div class="label">On set days? <span class="muted" style="font-weight:400">Leave blank and the rota picks</span></div><div class="chips">${DAYS.map((d, i) => `<button type="button" class="chip" data-act="f-day" data-v="${i + 1}">${d}</button>`).join('')}</div></div>
    <div id="f-once"><label for="c-once">Which day?</label><input type="date" id="c-once" value="${c?.onceOn ?? S.today}" min="${S.today}"></div>
    ${c ? '' : `<div class="label">Your vote on points</div><div class="votes">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<button type="button" class="num" data-act="f-points" data-v="${n}">${n}</button>`).join('')}</div>`}
    <label for="c-notes">What counts as done? <span class="muted" style="font-weight:400">Optional</span></label><textarea id="c-notes" maxlength="500">${esc(c?.notes)}</textarea>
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
  $('#f-repeat').hidden = f.kind === 'once'; $('#f-once').hidden = f.kind !== 'once'; $('#c-times').disabled = f.days.length > 0;
}

function awaySheet() {
  openSheet('Days away', `<form data-form="away"><div class="two"><div><label for="a-from">From</label><input type="date" id="a-from" value="${S.today}" min="${S.today}" required></div><div><label for="a-to">To</label><input type="date" id="a-to" value="${S.today}" min="${S.today}" required></div></div>
    <label for="a-note">Note <span class="muted" style="font-weight:400">Optional, everyone sees it</span></label><input type="text" id="a-note" maxlength="200" placeholder="At my parents’">
    <label class="check"><input type="checkbox" id="a-ask" checked> Ask the others to cover my chores on those days</label>
    <p class="small muted">Next week’s rota works around it. You still catch up on your points later, at most half a week’s worth extra at a time.</p><button class="btn block" style="margin-top:14px">Save</button></form>`);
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
    const a = job(+el.dataset.id), before = S.coins;
    const box = el.getBoundingClientRect();
    if (await send('complete_chore', { assignment: a.id }, { key: `job${a.id}`, done: () => `Done. ${S.coins - before} coins for you.` })) confetti({ getBoundingClientRect: () => box });
  },
  undo: (el) => send('undo_chore', { assignment: +el.dataset.id }, { key: `job${el.dataset.id}`, done: 'Back on the list' }),
  nudge: (el) => send('nudge', { assignment: +el.dataset.id }, { done: 'Nudged' }),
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
  away: awaySheet,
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
  audience: (el) => { ui.audience = el.dataset.a; const draft = $('#say').value; render(); $('#say').value = draft; },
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
  alerts: (el) => send('set_alerts', { enabled: Boolean(el.dataset.on) }, { done: el.dataset.on ? 'Alerts on. Now subscribe in the ntfy app.' : 'Alerts off' }),
  'test-alert': () => send('test_alert', {}, { done: 'Sent. It can take a few seconds.' }),
  start: () => { const missing = S.members.filter((m) => !m.joined).map((m) => m.name); if (!missing.length || confirm(`${missing.join(' and ')} ${missing.length > 1 ? 'haven’t' : 'hasn’t'} joined yet and won’t get chores this week. Start anyway?`)) send('start_rota', { url: location.origin + location.pathname }, { done: 'And we’re off!' }); },
  invite: (el) => inviteSheet(member(el.dataset.id)),
  async 'reset-login'(el) { const m = member(el.dataset.id); if (confirm(`This signs ${m.name} out and deletes their old sign-in. They keep their points and avatar, and make a new password with a fresh invite. Go ahead?`) && await send('reset_login', { member: m.id })) inviteSheet(member(m.id)); },
  async copy(el) { try { await navigator.clipboard.writeText(el.dataset.v); toast('Copied'); } catch { toast('Couldn’t copy. Press and hold to select it.'); } },
  share: (el) => navigator.share({ title: 'Oldmill Chores', url: el.dataset.v }).catch(() => {}),
  async 'sign-out'() { S = null; ui.look = null; localStorage.removeItem('state'); await signOut(); location.hash = ''; boot(); },
  'auth-mode': () => { ui.authMode = ui.authMode === 'up' ? 'in' : 'up'; boot(); },
};
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (el && !el.disabled) ACT[el.dataset.act]?.(el, ev);
});

const val = (id) => $(`#${id}`).value.trim();
const FORM = {
  ask: (f) => send('ask_cover', { assignment: +f.dataset.id, note: val('note') }, { done: 'Asked. You’ll see here when someone takes it.' }),
  say: async () => { const to = ui.audience?.split(',') ?? S.members.map((m) => m.id); const body = val('say'); if (body && await send('say', { body, audience: to })) $('#say').value = ''; },
  away: () => { const from = val('a-from'), to = val('a-to'); if (to < from) return toast('The end date is before the start'); return send('add_away', { from_day: from, to_day: to, note: val('a-note'), ask: $('#a-ask').checked }, { done: (n) => (n ? `Saved. Asked for cover on ${plural(n, 'chore')}.` : 'Saved') }); },
  chore: () => { const f = ui.form; return send('save_chore', { c: { id: f.id, emoji: f.emoji, room: f.room, people: f.people, points: f.points, name: val('c-name'), notes: val('c-notes'), times: +val('c-times'), everyWeeks: +val('c-every'), days: f.kind === 'repeat' && f.days.length ? f.days : null, onceOn: f.kind === 'once' ? val('c-once') || S.today : null } }, { done: f.id ? 'Saved' : 'Added to the rota' }); },
  room: () => send('add_room', { name: val('r-name'), emoji: val('r-emoji'), floor: +val('r-floor'), people: $$('[name="r-people"]:checked').map((x) => x.value) }, { done: 'Room added' }),
  signin: (f) => auth(f, () => signIn(val('email'), $('#password').value)),
  signup: (f) => auth(f, async () => { const code = ui.code = val('code'); await signUp(val('email'), $('#password').value); await rpc('join_home', { code }); }),
  join: (f) => auth(f, () => rpc('join_home', { code: val('code') })),
};
document.addEventListener('submit', (ev) => { ev.preventDefault(); FORM[ev.target.dataset.form]?.(ev.target); });
document.addEventListener('change', (ev) => { if (ev.target.id === 'c-room') { ui.form.room = ev.target.value; ui.form.people = [...roomById(ui.form.room).people]; syncForm(); } });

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
  const badge = { home: S.startedOn ? othersAsks().length + myOffers().length : 0, chores: unvoted().length };
  $('#tabs').innerHTML = TABS.map(([k, l, d]) => `<a href="#${k}" ${k === key ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>${l}${badge[k] ? `<b>${badge[k]}</b>` : ''}</a>`).join('');
  $('#view').innerHTML = view();
  if (drawn !== key) { scrollTo(0, 0); drawn = key; }
  else {
    if (draft && $('#say')) $('#say').value = draft;
    if (slotsAt && $('.slots')) $('.slots').scrollLeft = slotsAt;
    if (typing?.id && $(`#${typing.id}`)) { const t = $(`#${typing.id}`); t.focus({ preventScroll: true }); t.setSelectionRange?.(caret, caret); }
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
  try { await refresh(); }
  catch (err) {
    if (err instanceof SignedOut) { localStorage.removeItem('state'); return outside(authView()); }
    if (err.message === 'not_a_member') { localStorage.removeItem('state'); return outside(joinView()); }
    if (S) toast(err.message);
    else outside(`<div class="welcome">${trio()}<h1>Can’t reach the house</h1><p class="section" style="margin-top:12px">${esc(err.message)}</p><button class="btn block" style="margin-top:16px" onclick="location.reload()">Try again</button></div>`);
  }
}
boot();
