import { changePassword, configured, rpc as call, signIn, signOut, signUp, signedIn, SignedOut } from './api.js';
import { ART, avatarOf, avatarSvg, BG_COLOURS, COLOURS, DEFAULTS, EXTRAS, EYES, HAIR, HAIR_COLOURS, HAIR_GROUPS, MOUTHS, SKIN } from './avatar.js';
import { fadeIn, glide, morph, slideAway, still } from './draw.js';
import { bare, CHECKLISTS, crate, FOODS, medal, pizza, RARITIES, reelItems, shrink, spin, TIER_ODDS, TIERS } from './fun.js';
import { DECOR, DECOR_SLOTS } from './decor.js';
import { canPaint, house, MOOD, resting, roomMood, scene } from './house.js';
import { canPush, checkForUpdate, currentSub, installed, isApple, permission, subscribe } from './push.js';
import { play, setSounds, soundsOn, wake } from './sound.js';
import { $, $$, about, addDays, ago, clock, dayNum, dayOf, DAYS, daysBetween, esc, frequency, mins, niceDate, plural, range, relDay, shortDay, until, weekday } from './util.js';

let truth = null;           // exactly what the server last said
let S = null;               // the same, plus changes still on their way there. This is what gets drawn
const ui = { week: 0, only: false, slot: 'hair', look: null, audience: null, authMode: 'in', pending: new Set(), me: 'profile', shop: 'outfits', board: 'feed', filter: 'all', who: null, older: [], found: null, photos: null, hoped: new Map(), more: false, past: false, compose: false, filters: false, votes: {}, reply: null, shot: null, newFrom: null, unfolded: new Set(), at: {}, offline: false, updated: false };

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
/** The same head, but tapping it opens that person's profile. */
const faceLink = (id, size = '') => `<button type="button" class="face-link" data-act="profile" data-v="${esc(id)}" aria-label="${id === S.me ? 'Your profile' : `${esc(member(id).name)}’s profile`}">${face(id, size)}</button>`;
const nameLink = (id, text) => `<button type="button" class="name-link" data-act="profile" data-v="${esc(id)}">${esc(text)}</button>`;
const everyone = (r) => r.people.length === S.members.length;
const onNow = (x) => !x.event || x.event === onShelf()?.id;
/** An event's things are half price while it's on. Everything else has one price. */
const priceTag = (x) => `<span class="price num">${x.full > x.price ? `<s aria-hidden="true">${x.full}</s> ` : ''}${x.price} coins</span>`;
const onShelf = () => S.event ?? S.leftover; // the event whose things are in the shop
const saleEnds = () => (S.event.ends === S.today ? 'today only' : `until ${weekday(S.event.ends)}`);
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
  truth = next;
  try { localStorage.setItem('state', JSON.stringify(truth)); localStorage.setItem('state-at', new Date().toISOString()); } catch { /* storage full or blocked: fine */ }
  show();
  if (filtered()) loadFeed();
}
/** What the server said, with everything still on its way there laid on top. */
function show() {
  S = structuredClone(truth);
  S.members.forEach((m, i) => { m.place = i; });
  for (const hope of ui.hoped.values()) hope(S);
  const { theme } = member(S.me);
  if (document.documentElement.dataset.theme !== theme || !show.once) {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('theme', theme); } catch { /* fine */ }
    $('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    show.once = true;
  }
}
/** For replies that can arrive out of order: an older one adds nothing. */
function take(next) { if (!truth) return; if (newer(next)) setState(next); else show(); }
let saves = 0; // so a refresh that was asked for before a save can't undo it on screen
async function refresh() { const n = saves, next = await rpc('app_state'); if (n === saves || !truth) setState(next); else take(next); render(); }

/** Every call to the server goes through here, so the app notices when the connection comes and goes. */
let misses = 0;
async function rpc(fn, args) {
  try { const out = await call(fn, args); misses = 0; connected(true); return out; }
  catch (err) { if (err.offline) { misses += 1; if (misses > 1 || !navigator.onLine) connected(false); } else if (err.status) { misses = 0; connected(true); } throw err; }
}
/** Does something and gets the new state back in the same trip. */
const act = (fn, args = {}) => rpc('act', { fn, args });
function connected(yes) {
  const changed = ui.offline === yes;
  ui.offline = !yes;
  if (changed) { netBar(); if (yes) setTimeout(flush); }
}
function netBar() {
  const el = $('#net'), n = waiting.filter((w) => !held4undo(w)).length, at = localStorage.getItem('state-at');
  el.hidden = !S || (!ui.offline && !n);
  if (!el.hidden) el.textContent = [ui.offline ? `Offline. ${at ? `Showing ${dayOf(at) === dayOf(new Date()) ? '' : `${niceDate(dayOf(at))}, `}${clock(at)}.` : ''}` : 'Sending…', n ? `${plural(n, 'change')} will send when you’re back.` : ''].filter(Boolean).join(' ');
}

async function poll() {
  if (document.hidden || !S || !signedIn() || ui.pending.size) return;
  try { if ((await rpc('app_version')) !== truth?.version && !ui.pending.size) await refresh(); if (waiting.length) await flush(); } catch (err) { if (err instanceof SignedOut) boot(); }
  freshen();
}
// Every 5 seconds while someone's using it, every 15 once they've put it down.
let touched = 0;
const beat = () => setTimeout(async () => { await poll(); beat(); }, Date.now() - touched < 120_000 ? 5000 : 15_000);
beat();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { flush(true); freshen(); return; }
  touched = Date.now();
  if (S?.unread) render();
  poll(); checkForUpdate();
});
window.addEventListener('focus', poll);
window.addEventListener('online', poll);
window.addEventListener('offline', () => connected(false));

// ── Changes waiting to be sent ──────────────────────────────────────────────
// Ticks and shopping can be done without a connection. They're kept on the phone, shown as done, and sent as soon as it's back.
// Deleting waits here too, for the few seconds you can still undo it. Only things that are safe to send twice belong here,
// because a lost reply looks exactly like a lost request.
const HOPES = {
  complete_chore: ({ assignment }, by, at) => (s) => { const a = s.assignments.find((x) => x.id === assignment); if (a && a.status !== 'done') Object.assign(a, { status: 'done', doneBy: by, doneAt: at }); },
  got_shopping: ({ item_id, got }, by) => (s) => { const x = s.shopping.find((i) => i.id === item_id); if (x) x.got = got ? x.got ?? by : null; },
  delete_post: ({ post }) => (s) => { s.posts = s.posts.filter((p) => p.id !== post); for (const p of s.posts) if (p.replyTo === post) p.quote = null; },
  delete_photo: () => () => {},
};
let waiting = [];
const held4undo = (w) => w.until > Date.now();
const going = (fn, id) => waiting.some((w) => w.fn === fn && Object.values(w.args)[0] === id);
function keepWaiting() { try { if (waiting.length) localStorage.setItem(`waiting-${S.me}`, JSON.stringify(waiting)); else localStorage.removeItem(`waiting-${S.me}`); } catch { /* still sent if the app stays open */ } netBar(); }
function loadWaiting() {
  try { waiting = (JSON.parse(localStorage.getItem(`waiting-${truth.me}`)) ?? []).filter((w) => HOPES[w.fn]); } catch { waiting = []; }
  for (const w of waiting) { delete w.until; ui.hoped.set(w.key, HOPES[w.fn](w.args, truth.me, w.at)); }
}
function wait(w) {
  w.at ??= new Date().toISOString();
  waiting = [...waiting.filter((x) => x.key !== w.key), w];
  ui.hoped.set(w.key, HOPES[w.fn](w.args, S.me, w.at));
  keepWaiting();
}
function drop(w) { if (!waiting.includes(w)) return; waiting = waiting.filter((x) => x !== w); ui.hoped.delete(w.key); keepWaiting(); }
let flushing = null;
/** Sends what's waiting, oldest first. `all` includes things that could still be undone, for when the app is closing. */
function flush(all) {
  if (flushing) return flushing;
  const list = waiting.filter((w) => all || !held4undo(w));
  if (!S || !list.length || (ui.offline && !navigator.onLine)) return null;
  flushing = (async () => {
    let sent = 0;
    for (const w of list) {
      if (!waiting.includes(w)) continue; // taken back in the meantime
      w.sending = true; ui.pending.add(w.key);
      try {
        const { state } = await act(w.fn, w.args);
        saves += 1; drop(w); take(state); sent += 1;
        forget(w);
      } catch (err) {
        if (err instanceof SignedOut) { boot(); return; } // still kept, for when they sign back in
        if (err.offline) return;
        drop(w);
        try { setState(await rpc('app_state')); } catch { if (truth) show(); }
        const a = w.fn === 'complete_chore' && job(w.args.assignment);
        if (a && a.status === 'done' && a.doneBy === S.me) sent += 1; // it had got through the first time
        else if (w.fn === 'complete_chore') toast(`${a ? choreOf(a).name : 'A chore you ticked'} didn’t save. ${err.message}`);
      } finally { delete w.sending; ui.pending.delete(w.key); }
    }
    if (sent && list.some((w) => w.fn === 'complete_chore')) toast('Back online. Your ticks are saved.');
  })().finally(() => { flushing = null; if (S) { netBar(); render(); } });
  return flushing;
}
/** A deleted message or photo also has to go from lists the server state doesn't cover. */
function forget(w) {
  if (w.fn === 'delete_post') { ui.older = ui.older.filter((p) => p.id !== w.args.post); if (ui.found) ui.found = ui.found.filter((p) => p.id !== w.args.post); pics.delete(w.args.post); }
  if (w.fn === 'delete_photo' && ui.photos) ui.photos = ui.photos.filter((p) => p.id !== w.args.photo);
}
/** Do it in a few seconds, unless they change their mind. */
function unlessUndone(w, said) {
  wait({ ...w, until: Date.now() + 6000 });
  closeSheet(); show(); render(true);
  toast(said, w.key);
  setTimeout(flush, 6100);
}

// ── A newer version of the app ──────────────────────────────────────────────
// The background script has a complete new copy ready. Move to it when nobody would notice; the next opening uses it anyway.
const opened = Date.now();
function freshen() {
  if (!ui.updated || ui.pending.size || flushing || $('#sheet-root .scrim') || $('#ask-root').firstChild || ui.look || ui.shot || $('#say')?.value || $('#shop')?.value) return;
  const last = +sessionStorage.getItem('moved') || 0;
  if (Date.now() - last < 60_000) return;
  if (document.hidden || (!touched && Date.now() - opened < 6000) || Date.now() - Math.max(touched, opened) > 60_000) { sessionStorage.setItem('moved', Date.now()); location.reload(); }
}

function toast(msg, undo) {
  const t = $('#toast');
  $('#snack').hidden = true;
  t.textContent = msg; t.hidden = false;
  if (undo) t.insertAdjacentHTML('beforeend', `<button data-act="undo-gone" data-v="${esc(undo)}">Undo</button>`);
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, undo ? 6000 : 3400);
}

/** Do something on the server. With a `hope` (how the state will look), it shows straight away and is put back if saving fails;
    without one, the button that was pressed shows it's busy. Returns false (and says why) if it failed. */
let pressed = null;
const line = new Map(); // quick taps on the same thing are sent in order
async function send(fn, args, { done, key = fn, keepSheet, hope } = {}) {
  if (!hope && ui.pending.has(key)) return false;
  const before = line.get(key), button = pressed;
  let finish; const mine = new Promise((r) => { finish = r; });
  line.set(key, mine); ui.pending.add(key);
  const busy = hope ? null : setTimeout(() => button?.setAttribute('aria-busy', 'true'), 120);
  const said = (out) => { if (done) toast(typeof done === 'function' ? done(out) : done); };
  if (hope) { ui.hoped.set(key, hope); show(); if (!keepSheet) closeSheet(); render(true); said(); }
  try {
    await before;
    const { out, state } = await act(fn, args);
    saves += 1;
    if (ui.hoped.get(key) === hope) ui.hoped.delete(key);
    take(state);
    if (!hope && S) { if (!keepSheet) closeSheet(); said(out); }
    return true;
  } catch (err) {
    if (ui.hoped.get(key) === hope) ui.hoped.delete(key);
    if (err instanceof SignedOut) { boot(); return false; }
    if (truth) show();
    toast(hope ? `That didn’t save. ${err.message}` : err.message);
    if (!err.offline) { try { setState(await rpc('app_state')); } catch { /* keep what we have */ } }
    return false;
  } finally {
    clearTimeout(busy); button?.removeAttribute('aria-busy');
    if (line.get(key) === mine) { line.delete(key); ui.pending.delete(key); }
    finish(); render(!hope);
  }
}

function confetti(from) {
  if (still()) return;
  const b = from?.getBoundingClientRect() ?? { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
  for (let i = 0; i < 22; i++) {
    const el = Object.assign(document.createElement('i'), { className: 'confetti' });
    Object.assign(el.style, { left: `${b.left + b.width / 2}px`, top: `${b.top + b.height / 2}px`, background: COLOURS[i % 9] });
    document.body.append(el);
    const x = (Math.random() - 0.5) * 260, y = -60 - Math.random() * 170;
    el.animate([{ transform: 'none' }, { transform: `translate(${x}px, ${y}px) rotate(${x * 2}deg)`, offset: 0.4 }, { transform: `translate(${x * 1.3}px, ${y + 380}px) rotate(${x * 5}deg)`, opacity: 0 }], { duration: 1100 + Math.random() * 400, easing: 'ease-out' }).onfinish = () => el.remove();
  }
}

/** A small receipt after a tick. Tap it for the photo, the supplies, or to take it back. */
function snack(id, html) {
  const t = $('#snack');
  $('#toast').hidden = true;
  t.innerHTML = `<button data-act="job" data-id="${id}">${html}</button>`;
  t.hidden = false;
  clearTimeout(snack.timer);
  snack.timer = setTimeout(() => { t.hidden = true; }, 6000);
}
function coinsUp(box, n) {
  const el = Object.assign(document.createElement('b'), { className: 'coins-up num', textContent: `+${n}` });
  Object.assign(el.style, { left: `${box.left + box.width / 2}px`, top: `${box.top}px` });
  document.body.append(el);
  setTimeout(() => el.remove(), 1100);
}

// ── Sheets ──────────────────────────────────────────────────────────────────
let lastFocus = null;
function openSheet(title, html) {
  if (!$('#sheet-root .scrim')) lastFocus = document.activeElement;
  $('#snack').hidden = true;
  const again = $('#sheet-root .sheet')?.getAttribute('aria-label') === title; // redrawn in place
  const inside = `<div class="scrim" data-act="scrim"><div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}" tabindex="-1">
    <div class="sheet-top"><i class="grip" aria-hidden="true"></i><h2>${esc(title)}</h2><button class="close" data-act="close" aria-label="Close">×</button></div>${html}</div></div>`;
  if (again) return morph($('#sheet-root'), inside);
  $('#sheet-root').innerHTML = inside;
  document.body.style.overflow = 'hidden';
  $('#sheet-root .sheet').focus({ preventScroll: true });
}
function closeSheet() {
  if (!$('#sheet-root .scrim')) return;
  slideAway($('#sheet-root .scrim'));
  document.body.style.overflow = '';
  if (lastFocus?.isConnected) lastFocus.focus({ preventScroll: true });
}
/** "Are you sure?", for things that can't be undone. */
let answer = null;
function ask(title, text, yes, no = 'Not now') {
  answer?.(false);
  const from = document.activeElement;
  $('#ask-root').innerHTML = `<div class="ask-back"><div class="ask" role="alertdialog" aria-modal="true" aria-labelledby="ask-title" aria-describedby="ask-text" tabindex="-1"><h2 id="ask-title">${esc(title)}</h2><p id="ask-text">${esc(text)}</p>
    <div class="btns"><button class="btn quiet" data-act="ask-no">${esc(no)}</button><button class="btn" data-act="ask-yes">${esc(yes)}</button></div></div></div>`;
  $('.ask').focus({ preventScroll: true });
  return new Promise((r) => { answer = (x) => { answer = null; $('#ask-root').innerHTML = ''; if (from?.isConnected) from.focus({ preventScroll: true }); r(x); }; });
}
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') { if (answer) answer(false); else closeSheet(); }
  const box = $('.ask') ?? $('#sheet-root .sheet');
  if (ev.key === 'Tab' && box) { // keep the keyboard inside the sheet
    const f = $$('button, input, select, textarea, a[href], summary', box).filter((x) => !x.disabled && x.offsetParent);
    if (ev.shiftKey && (document.activeElement === f[0] || document.activeElement === box)) { ev.preventDefault(); f.at(-1).focus(); }
    else if (!ev.shiftKey && document.activeElement === f.at(-1)) { ev.preventDefault(); f[0].focus(); }
  }
});

// ── Pieces ──────────────────────────────────────────────────────────────────
function jobRow(a, { showWho } = {}) {
  const c = choreOf(a), done = a.status === 'done', open = a.status === 'open', late = !done && a.due < S.today;
  const asked = S.requests.some((q) => q.assignment === a.id);
  const when = going('complete_chore', a.id) ? 'Done, waiting to send' : done ? `Done by ${nameOf(a.doneBy)}` : a.status === 'missed' ? 'Last week' : relDay(a.due, S.today);
  const pokes = open && a.assignee === S.me ? [...new Set(S.posts.filter((p) => p.kind === 'nudge' && p.assignment === a.id && p.member !== S.me && Date.now() - new Date(p.at) < 864e5).map((p) => member(p.member).name))] : [];
  const swipe = open && a.assignee === S.me && a.week === S.week ? `data-swipe="${a.id}" ${canSnooze(a) ? 'data-snooze' : ''}` : '';
  return `<div class="row ${done ? 'done' : ''}" data-key="job${a.id}" ${swipe}><button class="row-main" data-act="job" data-id="${a.id}"><span class="emoji">${esc(c.emoji)}</span>
    <span class="grow"><b>${esc(c.name)}</b><span class="small muted"><span class="${late && a.status === 'open' ? 'late' : ''}">${when}</span>, ${esc(roomOf(a).name)}${showWho && !done ? `, ${esc(nameOf(a.assignee))}` : ''}${asked ? ', cover wanted' : ''}${pokes.length ? `<span class="poke">👉 ${esc(pokes.join(' and '))} poked you</span>` : ''}</span></span>
    <span class="pts num">${a.points} pt${a.points === 1 ? '' : 's'}</span></button>
    ${showWho && a.assignee !== S.me && !done ? faceLink(a.assignee) : `<button class="tick" ${done ? 'data-done' : ''} data-act="${done ? 'undo' : 'tick'}" data-id="${a.id}" aria-label="${done ? 'Undo' : 'Mark done'}: ${esc(c.name)}" ${done && ![a.doneBy, a.tickedBy].includes(S.me) ? 'disabled' : ''}>${TICK}</button>`}</div>`;
}

const canSnooze = (a) => a.status === 'open' && a.assignee === S.me && a.week === S.week && a.due <= S.today && a.snoozes < 2 && S.today < addDays(a.week, 6);

function askCard(q) {
  const a = job(q.assignment);
  if (!a) return '';
  const c = choreOf(a), mineToSwap = swappable(q).length;
  return `<div class="card loud"><div class="row-main">${faceLink(q.from)}<span class="grow"><b>${esc(member(q.from).name)} needs cover for ${esc(c.name.toLowerCase())}</b>
    <span class="small">${esc(niceDate(a.due))}, worth ${plural(a.points, 'point')}${q.note ? `. “${esc(q.note)}”` : ''}</span></span></div>
    <div class="btns"><button class="btn" data-act="take" data-id="${q.id}">I’ll do it</button>${mineToSwap ? `<button class="btn quiet" data-act="swap" data-id="${q.id}">${q.offers.some((o) => o.from === S.me) ? 'Swap offered' : 'Offer a swap'}</button>` : ''}</div></div>`;
}
const swappable = (q) => S.assignments.filter((a) => a.assignee === S.me && a.status === 'open' && roomOf(a).people.includes(q.from));

function offerCard(o) {
  const theirs = job(o.assignment), yours = job(o.q.assignment);
  if (!theirs || !yours) return '';
  return `<div class="card loud"><div class="row-main">${faceLink(o.from)}<span class="grow"><b>${esc(member(o.from).name)} will swap with you</b>
    <span class="small">They do ${esc(choreOf(yours).name.toLowerCase())} (${plural(yours.points, 'pt')}). You do ${esc(choreOf(theirs).name.toLowerCase())}, ${esc(niceDate(theirs.due))} (${plural(theirs.points, 'pt')}).</span></span></div>
    <div class="btns"><button class="btn" data-act="answer" data-id="${o.id}" data-yes="1">Swap</button><button class="btn quiet" data-act="answer" data-id="${o.id}">No thanks</button></div></div>`;
}

const card = (emoji, title, text, buttons = '') => `<div class="card"><div class="row-main">${emoji.startsWith('<') ? emoji : `<span class="emoji">${emoji}</span>`}<span class="grow"><b>${title}</b><span class="small muted">${text}</span></span></div>${buttons ? `<div class="btns">${buttons}</div>` : ''}</div>`;
const itemOf = (id) => S.items.find((i) => i.id === id);
const incoming = () => S.trades.filter((t) => t.to === S.me && itemOf(t.give) && itemOf(t.want));
const tradeCard = (t) => `<div class="card"><div class="row-main">${faceLink(t.from)}<span class="grow"><b>${esc(member(t.from).name)} wants to trade</b><span class="small muted">You’d get ${esc(itemOf(t.give).name.toLowerCase())}, for your ${esc(itemOf(t.want).name.toLowerCase())}.</span></span></div>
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
      return `<div class="share">${faceLink(r.id, 's')}<span><b>${esc(cap(nameOf(r.id)))}</b> ${note ? `<span class="small muted">${note}</span>` : ''}</span><span class="small num">${r.done} of ${r.done + r.todo}</span>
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
  const toBuy = S.shopping.filter((x) => !x.got), visit = S.guests.find((g) => g.on <= addDays(S.week, 6)), today = done.filter((a) => doneToday(a));
  const headline = now.length ? `${plural(now.length, 'chore')} to go today` : today.length ? 'You’re done for today' : later.length ? 'Nothing due today' : mine.length ? 'You’re done for the week' : 'Nothing on your list';
  const line = [now.length ? `${cap(about(now.map((a) => a.points)))}.` : `${week.filter((a) => a.status === 'done').length} of ${week.length} chores done between you this week.`,
    S.streak ? `<b>🔥 ${plural(S.streak, 'clean week')} in a row.</b>` : '', visit ? `People over ${visit.on === S.today ? 'today' : esc(weekday(visit.on))}.` : ''].filter(Boolean).join(' ');
  const [urgent, rest] = extras();
  return `<h1>${headline}</h1><p class="muted">${line}</p>
    ${S.timers.length ? `<div class="stack" style="margin-top:14px">${S.timers.map(timerCard).join('')}</div>` : ''}
    ${now.length ? `<div class="list todo">${now.map((a) => jobRow(a)).join('')}</div>` : today.length ? restCard(today) : ''}
    ${urgent.length ? `<div class="stack" style="margin-top:14px">${urgent.join('')}</div>` : ''}
    ${house(S, (id) => week.filter((a) => choreOf(a).room === id), member, ui.shine)}
    ${latestLine()}
    ${rest.length ? `<div class="stack extra">${(ui.more ? rest : rest.slice(0, 1)).join('')}${rest.length > 1 ? `<button class="link more" data-act="more" aria-expanded="${ui.more}">${ui.more ? 'Show less' : `${rest.length - 1} more`}</button>` : ''}</div>` : ''}
    ${forgot.length ? `<section class="section"><div class="head"><h2>Forgot to tick?</h2></div><p class="small muted" style="margin-bottom:10px">These were marked missed on Sunday. If you did them, tick them by the end of Tuesday.</p><div class="list">${forgot.map((a) => jobRow(a)).join('')}</div></section>` : ''}
    <section class="section"><div class="head"><h2>${later.length ? 'Later this week' : 'The rest of the week'}</h2><button class="btn soft" data-act="plans">Change plans</button></div>${later.length ? `<div class="list">${later.map((a) => jobRow(a)).join('')}</div>` : '<p class="muted">Nothing else for you.</p>'}
      <div class="btns"><button class="btn soft" data-act="ten">⏱️ I’ve got 10 minutes</button><button class="btn soft" data-act="already">✅ Already done</button></div></section>
    <section class="section stack">${aimCard()}${goalCard()}
      <button class="card tap" data-act="shopping"><span class="emoji">🛒</span><span class="grow"><b>Shopping list</b><span class="small muted">${toBuy.length ? `${esc(toBuy.slice(0, 5).map((x) => x.name).join(', '))}${toBuy.length > 5 ? ` and ${toBuy.length - 5} more` : ''}` : 'Nothing needed right now'}</span></span></button></section>
    ${done.length ? `<section class="section"><div class="head"><h2>Done this week</h2><span class="pts num">${sum(done)} points</span></div><div class="list">${done.map((a) => jobRow(a)).join('')}</div></section>` : ''}`;
}
const doneToday = (a) => a.doneAt && dayOf(a.doneAt) === S.today;

/** Everything else that could sit on Home. First what someone is waiting on, then the rest, most useful first. */
function extras() {
  const recap = weekday(S.today) === 'Sunday' ? S.week : S.today <= addDays(S.week, 1) && inWeek(addDays(S.week, -7)).length ? addDays(S.week, -7) : null, left = unvoted().length;
  return [[...myOffers().map(offerCard), ...othersAsks().map(askCard), cleanupCard(), ...incoming().map(tradeCard)].filter(Boolean),
    [S.event?.isNew ? card(S.event.emoji, esc(S.event.name), esc(S.event.blurb), '<button class="btn" data-act="event">Have a look</button><button class="btn quiet" data-act="event-seen">Later</button>') : '',
      S.boxes ? `<button class="card tap" data-act="boxes">${crate()}<span class="grow"><b>${S.boxes === 1 ? 'You have a mystery box' : `You have ${S.boxes} mystery boxes`}</b><span class="small muted">See what’s inside</span></span></button>` : '',
      recap ? `<button class="card tap" data-act="recap" data-w="${recap}"><span class="emoji">📰</span><span class="grow"><b>${recap === S.week ? 'The Sunday recap' : 'Last week’s recap'}</b><span class="small muted">Who did what, and what’s coming</span></span></button>` : '',
      canPush && installed() && S.pushKey && permission() === 'default' && !localStorage.getItem('alerts-later') ? `<div class="card"><b>Get alerts on this phone?</b><p class="small muted">Your chores, messages, and when someone needs you.</p><div class="btns">${turnOnButton()}<button class="btn quiet" data-act="alerts-later">Not now</button></div></div>` : '',
      left ? `<button class="card tap" data-act="votes"><span class="emoji">🗳️</span><span class="grow"><b>${plural(left, 'chore')} need${left === 1 ? 's' : ''} your vote</b><span class="small muted">Check the points look fair. One screen, one save.</span></span></button>` : ''].filter(Boolean)];
}

// Reactions. Tap one to add yours or take it back, press and hold the message to pick another.
const REACTIONS = { '👏': 'Clap', '👍': 'Thumbs up', '❤️': 'Love', '😂': 'Funny', '🔥': 'Fire', '🎉': 'Party', '😮': 'Wow', '😢': 'Sad', '💀': 'Dead', '🧼': 'Squeaky clean' };
const reactsOf = (p) => Object.keys(REACTIONS).filter((e) => p.reacts?.[e]?.length).map((e) => [e, p.reacts[e]]);
const canReact = (p) => Boolean(p.member) && !['undo', 'snooze', 'move', 'nudge', 'dirty'].includes(p.kind);
const postsBy = (id) => [...S.posts, ...ui.older, ...(ui.found ?? [])].filter((p) => p.id === id);
const reactButton = (p, e, who = []) => `<button class="react" data-act="react" data-id="${p.id}" data-e="${e}" aria-pressed="${who.includes(S.me)}" aria-label="${REACTIONS[e]}${who.length ? `, ${esc(listNames(who))}` : ''}">${e}${who.length ? ` <b class="num">${who.length}</b>` : ''}</button>`;
const REPLY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 5 4 11l6 6M4.500 11H14a6 6 0 0 1 6 6v2"/></svg>';
function reactRow(p) {
  const given = reactsOf(p), can = canReact(p);
  if (!given.length && (!can || p.member === S.me)) return '';
  return `<div class="reacts">${given.map(([e, who]) => reactButton(p, e, who)).join('') || reactButton(p, '👏')}${can ? `<button class="react add" data-act="react-pick" data-id="${p.id}" aria-label="Pick a reaction"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8.500 8.500 0 1 1-7-7M8 14.500c1.800 2.500 5.200 2.500 7 0M8.700 9.500v.1M14.300 9.500v.1M19 2v6M16 5h6"/></svg></button>` : ''}${p.kind === 'say' && p.member !== S.me ? `<button class="react add" data-act="reply" data-id="${p.id}" aria-label="Reply to ${esc(member(p.member).name)}">${REPLY}</button>` : ''}</div>`;
}
function reactSheet(id) {
  const [p] = postsBy(id);
  if (!p) return;
  const given = reactsOf(p), say = p.kind === 'say';
  openSheet(say ? 'Message' : 'Pick a reaction', `<p class="small muted quote">${esc(cap(nameOf(p.member)))}: ${gist(p)}</p>
    <div class="react-grid">${Object.keys(REACTIONS).map((e) => `<button data-act="react" data-id="${id}" data-e="${e}" aria-label="${REACTIONS[e]}" aria-pressed="${Boolean(p.reacts?.[e]?.includes(S.me))}">${e}</button>`).join('')}</div>
    ${given.length ? `<div class="list section">${given.map(([e, who]) => `<div class="row"><span class="emoji">${e}</span><span class="grow">${esc(cap(listNames(who)))}</span></div>`).join('')}</div>` : ''}
    ${say ? `<div class="stack section"><button class="btn soft block" data-act="reply" data-id="${id}">Reply</button>${p.body ? `<button class="btn quiet block" data-act="copy-post" data-id="${id}">Copy the message</button>` : ''}
      ${p.member === S.me ? `<button class="btn danger block" data-act="delete-post" data-id="${id}">Delete for everyone</button>` : ''}</div>` : ''}`);
}
/** One line about a message, for quotes. */
const gist = (p) => (p.photo ? '📷 ' : '') + esc(p.body || 'Photo');

// Photos in messages load on their own, as they come into view, and are kept until the app closes.
const pics = new Map();
const picture = (p) => `<button class="pic-msg" data-act="see-pic" data-id="${p.id}" aria-label="Open ${p.member === S.me ? 'your' : `${esc(member(p.member).name)}’s`} photo"><img data-pic="${p.id}" alt="" ${pics.get(p.id) ? `src="${pics.get(p.id)}"` : ''}></button>`;
async function loadPic(img) {
  const id = +img.dataset.pic;
  if (pics.has(id)) return; // here already, or on its way
  pics.set(id, null);
  try {
    const data = await rpc('post_photo', { post: id });
    if (!data) return;
    pics.set(id, `data:image/jpeg;base64,${data}`);
    $$(`[data-pic="${id}"]`).forEach((x) => { x.src = pics.get(id); });
  } catch { pics.delete(id); } // tried again next time it's drawn
}
const watcher = new IntersectionObserver((seen) => seen.forEach((x) => { if (x.isIntersecting) { watcher.unobserve(x.target); loadPic(x.target); } }), { rootMargin: '300px' });

/** Opening the Board counts as reading it. `ui.newFrom` remembers where they'd got to, for the line in the feed. */
function markSeen() {
  if (document.hidden || !S.unread || ui.pending.has('seen')) return;
  const last = Math.max(...truth.posts.map((p) => p.id)), seen = (s) => { s.unread = 0; s.seenPost = Math.max(s.seenPost, last); };
  ui.newFrom ??= S.seenPost;
  ui.pending.add('seen'); ui.hoped.set('seen', seen); seen(S);
  rpc('seen_board', { post: last }).then(() => { if (truth) seen(truth); }).catch(() => {}).finally(() => { ui.pending.delete('seen'); ui.hoped.delete('seen'); });
}

/** The last thing a housemate did, with a reaction one tap away. */
function latestLine() {
  const p = S.posts.find((x) => x.member && x.member !== S.me && ['done', 'photo'].includes(x.kind) && Date.now() - new Date(x.at) < 1728e5);
  if (!p) return '';
  const given = reactsOf(p), [e, by] = given.find(([, x]) => x.includes(S.me)) ?? given[0] ?? ['👏', []];
  return `<div class="latest" data-hold="${p.id}">${faceLink(p.member, 's')}<span class="grow small"><b>${esc(member(p.member).name)}</b> ${esc(p.body)} <span class="muted">${ago(p.at)}</span></span>${reactButton(p, e, by)}</div>`;
}

const sofa = () => S.rooms.find((r) => r.id === 'sitting') ?? S.rooms.find(everyone) ?? S.rooms[0];
const restCard = (jobs) => `<div class="card rest">${resting(sofa(), avatarOf(member(S.me)))}<div class="rest-text"><b>Feet up, ${esc(member(S.me).name)}</b><span class="small muted">${plural(jobs.length, 'chore')} and ${plural(sum(jobs), 'point')} today</span></div></div>`;
function finishSheet(coins, drops) {
  const jobs = inWeek(S.week).filter((a) => a.doneBy === S.me && doneToday(a)), next = inWeek(S.week).filter((a) => a.assignee === S.me && a.status === 'open')[0];
  openSheet('That’s today done', `<div class="rest big">${resting(sofa(), avatarOf(member(S.me)))}</div><div class="drops">${dropsRow(drops, '')}</div>
    <div class="facts section" style="margin-top:14px"><div><b class="num">${jobs.length}</b><span class="small">${jobs.length === 1 ? 'chore' : 'chores'} today</span></div><div><b class="num">${sum(jobs)}</b><span class="small">${sum(jobs) === 1 ? 'point' : 'points'}</span></div></div>
    <p class="section" style="margin-top:14px;text-align:center">+${coins} coins for that last one. ${next ? `Next up: ${esc(choreOf(next).name.toLowerCase())}, ${esc(relDay(next.due, S.today).toLowerCase() === 'tomorrow' ? 'tomorrow' : weekday(next.due))}.` : 'Nothing else for you this week.'}</p>
    <button class="btn block" style="margin-top:16px" data-act="close">Feet up</button>`);
}

// One thing to save up for, with how far off it is in chores rather than coins.
function aim() {
  const x = S.aim;
  if (!x) return null;
  const it = x.kind === 'item' ? S.items.find((i) => i.id === x.id && known(i)) : S.decor.find((d) => d.id === x.id && DECOR[d.slot]?.[d.id]), r = x.kind === 'decor' ? roomById(x.room) : null;
  if (!it || !onNow(it) || (x.kind === 'item' ? S.owned.includes(it.id) : !r || r.decorOwned.includes(it.id))) return null;
  return { ...x, it, r, left: Math.max(0, it.price - S.coins) };
}
function choresUntil(left) {
  const ahead = [S.week, addDays(S.week, 7)].flatMap(inWeek).filter((a) => a.assignee === S.me && a.status === 'open').sort((a, b) => (a.due < b.due ? -1 : 1));
  let n = 0, got = 0;
  while (got < left && n < ahead.length) got += ahead[n++].points * 10;
  return got < left ? null : n;
}
function aimCard() {
  const x = aim();
  if (!x) return `<button class="card tap" data-act="go-shop"><span class="emoji">🎯</span><span class="grow"><b>Save up for something</b><span class="small muted">Pick it in the shop and see how many chores away it is</span></span></button>`;
  const n = choresUntil(x.left), pic = x.kind === 'item' ? itemPic(x.it) : scene(x.r, { decor: { ...x.r.decor, [x.it.slot]: x.it.id } });
  return `<button class="card tap aim" data-act="aim-open"><span class="pic">${pic}</span><span class="grow"><b>${esc(x.it.name)}${x.r ? ` for the ${esc(x.r.name.toLowerCase())}` : ''}</b><span class="small muted">${x.left ? `${x.left} coins to go${n ? `, about ${plural(n, 'more chore')}` : ''}` : 'You can afford it. Tap to get it!'}</span>
    <span class="meter"><i style="width:${Math.min(100, (S.coins / x.it.price) * 100)}%"></i></span></span></button>`;
}
/** Shown beside "coins short" when trying something on. */
const aimButton = (kind, id, room = '') => (aim()?.id === id && (!room || S.aim.room === room) ? '<button class="btn danger" data-act="aim-off">Stop saving for this</button>' : `<button class="btn soft" data-act="aim" data-kind="${kind}" data-v="${id}" data-room="${esc(room)}">🎯 Save up for this</button>`);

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
      ${rows.map((r) => `<div class="share">${faceLink(r.id, 's')}<b>${name(r)}</b><span class="small num">${plural(total(r), 'point')}</span><span class="bar"><i style="width:${(total(r) / most) * 100}%;background:${colourOf(r.id)}"></i></span></div>`).join('')}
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
  const left = unvoted().length, m = member(S.me), waiting = S.members.filter((x) => !x.joined || !x.voted);
  const step = (ok, title, text, act, extra = '') => `<button class="row-main setup-step" data-act="${act}" ${extra}><span class="tick" ${ok ? 'data-done' : ''} aria-hidden="true">${TICK}</span><span class="grow"><b>${title}</b><span class="small muted">${text}</span></span><span aria-hidden="true">›</span></button>`;
  const status = (x) => (x.joined ? `<span class="small muted">${x.voted ? 'Voted' : 'Still to vote'}</span> ${bell(x, true)}` : '<span class="small muted">Hasn’t joined yet</span>');
  return `<h1>Before the first week</h1><p class="muted">${waiting.length ? `Waiting on ${esc(listNames(waiting.map((x) => x.id)))}.` : `Everyone’s ready. ${S.isAdmin ? 'Start whenever you like.' : `${esc(S.members[0].name)} can start the rota.`}`}</p>
    <div class="stack" style="margin-top:16px"><div class="card"><h3>Your part</h3>
      ${step(!left, 'Vote on the chores', left ? `${plural(left, 'chore')} left, all on one screen` : 'Done. You can change yours any time.', left ? 'votes' : 'go-chores')}
      ${step(m.alerts, 'Turn on phone alerts', m.alerts ? 'On' : 'So you hear when it starts', 'go-settings')}
      ${step(Object.keys(m.avatar).length > 0, 'Make your avatar', `You have ${S.coins} coins to spend`, 'go-shop')}
      <button class="btn quiet block" style="margin-top:10px" data-act="go-chores">See or change the chores</button></div>
    <div class="card"><h3>Who’s ready</h3>${S.members.map((x) => `<div class="ready">${faceLink(x.id, 's')}<b class="grow">${esc(cap(nameOf(x.id)))}</b><span class="status">${status(x)}</span></div>${x.invite ? `<button class="btn quiet block" data-act="invite" data-id="${x.id}">Send ${esc(x.name)}’s invite</button>` : ''}`).join('')}</div>
    ${S.isAdmin ? `<button class="btn block" data-act="start">Start the rota</button>${waiting.length ? `<p class="small muted">You can start without them. ${waiting.some((x) => !x.joined) ? 'Anyone who joins later gets chores from the Monday after.' : 'Votes still count after the start.'}</p>` : ''}` : ''}</div>
    ${house(S, () => [], member)}`;
}

function rotaView() {
  if (!S.startedOn) return `<h1>Rota</h1><p class="card section">The rota appears here once it’s been started from Home.</p>`;
  const w = addDays(S.week, ui.week * 7);
  const jobs = inWeek(w).filter((a) => !ui.only || (a.doneBy ?? a.assignee) === S.me);
  const days = [...Array(7).keys()].map((i) => addDays(w, i));
  const earlier = ui.week ? [] : days.filter((d) => d < S.today), before = jobs.filter((a) => earlier.includes(a.due)), late = before.filter((a) => a.status === 'open').length;
  const away = S.away.filter((x) => x.from <= days[6] && x.to >= days[0]), plan = (id_, text, act, id) => `<div class="row">${faceLink(id_)}<span class="grow">${text}</span>${id_ === S.me ? `<button class="btn quiet" data-act="${act}" data-id="${id}">Remove</button>` : ''}</div>`;
  const other = S.busy.filter((x) => x.week === w).map((x) => plan(x.member, `${x.member === S.me ? 'You have' : `${esc(member(x.member).name)} has`} a busy week`, 'unbusy', w)).join('')
    + S.guests.filter((g) => g.on >= days[0] && g.on <= days[6]).map((g) => plan(g.by, `People over ${esc(weekday(g.on))}${g.note ? `<span class="small muted"> (${esc(g.note)})</span>` : ''}`, 'unguest', g.id)).join('');
  return `<h1>Rota</h1><div class="seg"><button data-act="week" data-w="0" aria-pressed="${ui.week === 0}">This week</button><button data-act="week" data-w="1" aria-pressed="${ui.week === 1}">Next week</button></div>
    ${ui.week ? '<p class="small muted" style="margin-bottom:12px">A draft until Monday. It shifts if someone misses a chore, covers for someone, or adds days away.</p>' : ''}
    <div class="chips"><button class="chip" data-act="only" aria-pressed="${ui.only}">Only mine</button><button class="chip" data-act="plans">Change plans</button><button class="chip" data-act="go-chores">Edit chores</button></div>
    ${away.length || other ? `<div class="list section">${other}${away.map((x) => `<div class="row">${faceLink(x.member)}<span class="grow">${esc(isAre(x.member))} away ${esc(range(x.from, x.to))}${x.note ? `<span class="small muted"> (${esc(x.note)})</span>` : ''}</span>${x.member === S.me ? `<button class="btn quiet" data-act="unaway" data-id="${x.id}">Remove</button>` : ''}</div>`).join('')}</div>` : ''}
    <div class="section">${before.length ? `<button class="earlier" data-act="past" aria-expanded="${ui.past}"><b>Earlier this week</b><span class="small ${late ? 'late' : 'muted'}">${late ? `${late} late` : `${before.filter((a) => a.status === 'done').length} done`}</span></button>` : ''}${days.filter((d) => (ui.past && before.length) || !earlier.includes(d)).map((d) => { const js = jobs.filter((a) => a.due === d); return `<div class="day ${d === S.today ? 'today' : ''}"><div class="day-label"><span class="small">${shortDay(d)}</span><b class="num">${dayNum(d)}</b></div><div>${js.map((a) => {
      const c = choreOf(a), who = a.doneBy ?? a.assignee;
      return `<button class="slot ${who === S.me ? 'mine' : ''} ${a.status === 'done' ? 'done' : ''}" data-act="job" data-id="${a.id}">${face(who, 's')}<span class="grow"><b>${esc(c.name)}</b><span class="small ${a.status === 'open' && a.due < S.today ? 'late' : 'muted'}"> ${a.status === 'done' ? 'done' : a.status === 'open' && a.due < S.today ? 'late' : ''}</span></span><span class="pts num">${a.points}</span></button>`;
    }).join('') || '<p class="small muted" style="padding:12px 0">Nothing</p>'}</div></div>`; }).join('')}</div>
    <section class="section"><div class="head"><h2>Fair shares</h2></div><div class="stack">${shares(w)}</div>${S.history.length ? '<button class="btn quiet block" style="margin-top:12px" data-act="fair">How it’s evened out over time</button>' : ''}${inWeek(addDays(S.week, -7)).length ? `<button class="btn quiet block" style="margin-top:12px" data-act="recap" data-w="${addDays(S.week, -7)}">Last week’s recap</button>` : ''}</section>`;
}

function choresView() {
  const live = S.chores.filter((c) => c.active);
  return `<div class="head"><h1>Chores</h1><button class="btn" data-act="new-chore">Add a chore</button></div>
    ${unvoted().length ? `<div class="card loud"><div class="row-main"><span class="grow"><b>${plural(unvoted().length, 'vote')} to cast</b></span><button class="btn" data-act="votes">Vote</button></div></div>` : ''}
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
const logLine = (p) => `<div class="msg log" data-key="post${p.id}" ${canReact(p) ? `data-hold="${p.id}"` : ''}><span class="ico" aria-hidden="true">${ICON[p.kind] ?? '🏠'}</span><div class="grow">${p.member ? `${nameLink(p.member, member(p.member).name)} ` : ''}${esc(p.body)}${p.note ? `<div class="why">“${esc(p.note)}”</div>` : ''}<div class="small muted">${clock(p.at)}${fewSee(p)}</div>${reactsOf(p).length ? reactRow(p) : ''}</div>${reactsOf(p).length || !canReact(p) || p.member === S.me ? '' : reactButton(p, '👏')}</div>`;
const fewSee = (p) => (p.audience.length < S.members.length && p.audience.length > 1 ? `, only ${esc(listNames(p.audience))}` : '');
const messageLine = (p) => `<div class="msg ${p.sending ? 'sending' : ''}" data-key="post${p.id}" ${p.sending ? '' : `data-hold="${p.id}"`}>${faceLink(p.member)}<div class="grow"><div class="msg-top"><span class="grow">${nameLink(p.member, cap(nameOf(p.member)))} <span class="small muted">${p.sending ? 'Sending…' : clock(p.at)}${fewSee(p)}</span></span>${p.sending ? '' : `<button class="dots-btn" data-act="react-pick" data-id="${p.id}" aria-label="More for this message">⋯</button>`}</div>
  <div class="say">${p.replyTo ? `<span class="quoted">${p.quote ? `<b>${esc(cap(nameOf(p.quote.member)))}</b> ${gist(p.quote)}` : 'A deleted message'}</span>` : ''}${p.photo ? picture(p) : ''}${p.body ? `<span>${esc(p.body)}</span>` : ''}</div>${reactRow(p)}</div></div>`;
/** Everything that isn't a message, one line per day: "Jamie did 3 chores and Blake did 1, plus 2 other things". */
function dayLine(day, logs) {
  if (logs.length === 1) return logLine(logs[0]);
  const last = new Map(), count = {};
  for (const p of logs) if (['done', 'undo'].includes(p.kind) && !last.has(p.assignment)) last.set(p.assignment, p); // newest first, so un-ticked ones don't count
  for (const p of last.values()) if (p.kind === 'done') count[p.member] = (count[p.member] ?? 0) + 1;
  const who = Object.entries(count).sort((a, b) => b[1] - a[1]), rest = logs.filter((p) => !['done', 'undo'].includes(p.kind)).length;
  const parts = who.map(([id, n], i) => `${i ? nameOf(id) : cap(nameOf(id))} did ${i ? n : plural(n, 'chore')}`);
  const said = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0], more = `${rest} other ${rest === 1 ? 'thing' : 'things'}`;
  const open = ui.unfolded.has(day);
  return `<button class="day-line" data-act="unfold" data-d="${day}" aria-expanded="${open}"><span class="ico" aria-hidden="true">${who.length ? '✅' : '🏠'}</span><span class="grow">${esc(said ? (rest ? `${said}, plus ${more}` : said) : plural(logs.length, 'update'))}</span></button>${open ? `<div class="day-log">${logs.map(logLine).join('')}</div>` : ''}`;
}
/** Messages first, then the day's activity folded into one line. Filtering shows everything as a plain list. */
function feedRows(rows) {
  const days = Object.entries(Object.groupBy ? Object.groupBy(rows, (p) => dayOf(p.at)) : rows.reduce((o, p) => { (o[dayOf(p.at)] ??= []).push(p); return o; }, {})).sort(([a], [b]) => (a < b ? 1 : -1));
  const fresh = ui.newFrom == null ? [] : rows.filter((p) => p.kind === 'say' && p.member !== S.me && p.id > ui.newFrom), line = fresh.at(-1)?.id;
  return days.map(([d, list]) => {
    const head = `<h3 class="feed-day">${d === S.today ? 'Today' : d === addDays(S.today, -1) ? 'Yesterday' : esc(niceDate(d))}</h3>`;
    if (filtered()) return head + list.map((p) => (p.kind === 'say' ? messageLine(p) : logLine(p))).join('');
    const logs = list.filter((p) => p.kind !== 'say');
    return head + list.filter((p) => p.kind === 'say').map((p) => messageLine(p) + (p.id === line ? '<div class="new-line"><span>↑ New since you last looked</span></div>' : '')).join('') + (logs.length ? dayLine(d, logs) : '');
  }).join('');
}
function composer() {
  const [to] = ui.reply ? postsBy(ui.reply) : [];
  return `<form class="compose ${ui.compose ? 'open' : ''}" data-form="say">${to ? `<div class="replying"><span class="grow quote">Replying to <b>${esc(nameOf(to.member))}</b>: ${gist(to)}</span><button type="button" data-act="unreply" aria-label="Stop replying">×</button></div>` : ''}
    <label for="say" class="sr">Write a message</label><textarea id="say" maxlength="500" rows="1" placeholder="${to ? 'Write a reply' : 'Write a message'}"></textarea>
    ${ui.shot ? `<div class="attached"><img src="data:image/jpeg;base64,${ui.shot}" alt="Your photo"><button type="button" data-act="unshot" aria-label="Remove the photo">×</button></div>` : ''}
    <div class="compose-more">${to ? `<span class="small muted">${to.audience.length < S.members.length ? `Only ${esc(listNames(to.audience))} will see it` : 'Everyone will see it'}</span>` : audienceChips()}<span class="send"><label class="btn quiet file" aria-label="Add a photo">📷<input type="file" accept="image/*" data-shot></label><button class="btn">${to ? 'Reply' : 'Post'}</button></span></div></form>`;
}
function feedView() {
  const seen = new Set(), rows = (filtered() ? ui.found ?? [] : [...S.posts, ...ui.older]).filter((p) => !going('delete_post', p.id) && !seen.has(p.id) && seen.add(p.id));
  const on = [ui.filter !== 'all' ? FILTERS.find(([k]) => k === ui.filter)[1] : '', ui.who ? cap(nameOf(ui.who)) : ''].filter(Boolean).join(', ');
  return `${composer()}
    <div class="stack section">${myOffers().map(offerCard).join('')}${othersAsks().map(askCard).join('')}</div>
    <div class="filter-bar"><button class="chip" data-act="filters" aria-expanded="${ui.filters}">${on ? `Showing: ${esc(on)}` : 'Filter'}</button>${on ? '<button class="link" data-act="unfilter">Show everything</button>' : ''}</div>
    <div ${ui.filters ? '' : 'hidden'}><div class="slots" style="margin-bottom:0">${FILTERS.map(([k, l]) => `<button class="chip" data-act="filter" data-v="${k}" aria-pressed="${ui.filter === k}">${l}</button>`).join('')}</div>
    <div class="chips who" style="margin-top:8px">${S.members.map((m) => `<button class="chip" data-act="who" data-v="${m.id}" aria-pressed="${ui.who === m.id}">${face(m.id, 's')}${esc(cap(nameOf(m.id)))}</button>`).join('')}</div></div>
    <div>${feedRows(rows) || `<p class="empty">${filtered() && !ui.found ? 'Looking…' : filtered() ? 'Nothing like that yet.' : 'Messages and everything people do show up here.'}</p>`}</div>
    ${rows.length >= 40 && !ui.end ? '<button class="btn quiet block" data-act="older">Show older</button>' : ''}`;
}
function shoppingView() {
  const list = [...S.shopping].sort((a, b) => Boolean(a.got) - Boolean(b.got));
  return `<form class="card" data-form="shop"><label for="shop" style="margin-top:0">What do we need?</label><div class="inline"><input type="text" id="shop" maxlength="80" placeholder="Bin bags" autocomplete="off" required><button class="btn">Add</button></div>${audienceChips()}</form>
    <div class="list section">${list.map((x) => `<div class="row ${x.got ? 'done' : ''}" data-key="buy${x.id}"><span class="grow"><b>${esc(x.name)}</b><span class="small muted" style="display:block">${x.got ? `${esc(cap(nameOf(x.got)))} got it` : `Added by ${esc(nameOf(x.by))}`}${x.audience.length < S.members.length ? `, only ${esc(listNames(x.audience))} can see it` : ''}</span></span><button class="tick" ${x.got ? 'data-done' : ''} data-act="got" data-id="${x.id}" ${x.got ? '' : 'data-on="1"'} aria-label="${x.got ? 'Put back' : 'Got it'}: ${esc(x.name)}">${TICK}</button></div>`).join('') || '<p class="empty">Nothing needed. Lovely.</p>'}</div>`;
}
function photosView() {
  if (!ui.photos) { loadPhotos(); return '<p class="empty">Developing…</p>'; }
  return ui.photos.length ? `<div class="collage">${ui.photos.filter((p) => !going('delete_photo', p.id)).map((p) => `<button data-act="photo" data-id="${p.id}" aria-label="${esc(p.name)}, by ${esc(member(p.member).name)}"><img src="data:image/jpeg;base64,${esc(p.data)}" alt="" loading="lazy">${face(p.member, 's')}</button>`).join('')}</div>${ui.photosEnd ? '' : '<button class="btn quiet block section" data-act="more-photos">Show more</button>'}`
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

const seg = (act, now, list) => `<div class="seg">${list.map(([k, l]) => `<button data-act="${act}" data-v="${k}" aria-pressed="${now === k}">${l}</button>`).join('')}</div>`;
function meView() {
  return seg('me', ui.me, [['profile', 'Profile'], ['chores', 'Chores'], ['settings', 'Settings']]) + { profile: profileView, chores: choresView, settings: settingsView }[ui.me](member(S.me));
}
function shopView() {
  return seg('shop', ui.shop, [['outfits', 'Outfits'], ['boxes', `Boxes${S.boxes ? ` (${S.boxes})` : ''}`], ['rooms', 'Rooms']])
    + (onShelf() ? `<button class="card tap" style="margin-bottom:14px" data-act="event"><span class="emoji">${esc(onShelf().emoji)}</span><span class="grow"><b>${esc(onShelf().name)}</b><span class="small muted">${S.event ? `Half price ${saleEnds()}` : 'Still in the shop, at full price'}</span></span></button>` : '')
    + { outfits: avatarView, boxes: boxesView, rooms: roomsView }[ui.shop](member(S.me));
}
const roomsView = () => `<h1>Decorate a room</h1><p class="muted" style="margin-bottom:14px">${S.coins} coins to spend. Whatever you buy belongs to the room.</p><div class="room-cards">${S.rooms.map((r, i) => `<button class="card" data-act="decorate" data-id="${esc(r.id)}"><span class="preview">${scene(r, { spare: i })}</span><b>${esc(r.name)}</b><span class="small muted">${r.decorOwned.length ? `${plural(r.decorOwned.length, 'thing')} bought` : 'Nothing bought yet'}${r.people.length < S.members.length ? `, ${r.people.length === 1 ? 'only you see it' : `only ${esc(listNames(r.people))}`}` : ''}</span></button>`).join('')}</div>`;

const bestOf = (who) => { const out = {}; for (const d of S.drops) if (d.member === who) { const x = out[d.badge] ??= { best: 0, n: [0, 0, 0, 0] }; x.n[d.tier] += 1; x.best = Math.max(x.best, d.tier); } return out; };
/** Whose profile is open: #u-<id> for a housemate, otherwise yours. */
const profileOf = () => { const id = location.hash.startsWith('#u-') ? location.hash.slice(3) : ''; return S.members.some((m) => m.id === id) ? id : S.me; };
/** A small bell: does this person get alerts on any phone? */
const bell = (m, words) => (typeof m.alerts !== 'boolean' ? '' : `<span class="bell ${m.alerts ? 'on' : ''}" ${words ? '' : `role="img" aria-label="Alerts ${m.alerts ? 'on' : 'off'}" title="Alerts ${m.alerts ? 'on' : 'off'}"`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 10a6 6 0 0 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7M10 20.500h4${m.alerts ? '' : 'M4 3l16 18'}"/></svg>${words ? `Alerts ${m.alerts ? 'on' : 'off'}` : ''}</span>`);
function profileView() {
  const id = profileOf(), m = member(id), me = id === S.me, mine = bestOf(id), next = Math.floor(S.streak / 4) * 4 + 4;
  const list = S.badges.filter((b) => mine[b.id]).sort((a, b) => mine[b.id].best - mine[a.id].best), rest = me ? S.badges.filter((b) => !mine[b.id]) : [];
  const done = inWeek(S.week).filter((a) => a.doneBy === id), lately = S.posts.filter((p) => p.member === id && p.kind !== 'say').slice(0, 3);
  const line = !m.joined && !me ? 'Hasn’t joined yet' : done.length ? `${plural(done.length, 'chore')} and ${plural(sum(done), 'point')} this week` : S.startedOn ? 'Nothing ticked yet this week' : 'Ready for the first week';
  return `<div class="chips people">${S.members.map((x) => `<button class="chip" data-act="profile" data-v="${x.id}" data-swap aria-pressed="${x.id === id}">${face(x.id, 's')}${esc(cap(nameOf(x.id)))}${bell(x)}</button>`).join('')}</div>
    <div class="profile"><div class="stage">${avatarSvg(avatarOf(m), { label: me ? 'Your avatar' : `${esc(m.name)}’s avatar` })}</div><h1>${esc(m.name)}</h1><p class="muted">${line}${me ? `, <b class="num" style="color:var(--coin)">${S.coins} coins</b>` : ''}</p>${me && m.alerts === false ? `<button class="link" data-act="me" data-v="settings">${bell(m, true)}. Turn on</button>` : bell(m, true)}
      ${me ? '<button class="btn" data-act="go-shop">Customise me</button>' : ''}</div>
    ${me ? `<div class="card row-main"><span class="emoji" style="font-size:32px;width:44px">🔥</span><span class="grow"><b>${S.streak ? `${plural(S.streak, 'clean week')} in a row` : 'No streak yet'}</b><span class="small muted">Miss nothing until week ${next} for ${next === 4 ? 100 : next === 8 ? 250 : 500} bonus coins</span></span></div>` : ''}
    <section class="section"><div class="head"><h2>Badges</h2>${list.length ? `<span class="pts num">${list.length}${me ? ` of ${S.badges.length}` : ''}</span>` : ''}</div>
      ${list.length ? '' : `<p class="muted" style="margin-bottom:14px">${me ? 'Every chore you finish drops a badge, with a chance of a rarer version.' : 'No badges yet.'}</p>`}
      <div class="medals">${[...list, ...rest].map((b) => `<button data-act="badge" data-v="${b.id}">${medal(b, mine[b.id]?.best ?? 0, { locked: !mine[b.id] })}<b>${esc(b.name)}</b><span class="small muted">${mine[b.id] ? `${mine[b.id].best ? `${TIERS[mine[b.id].best]}, ` : ''}×${mine[b.id].n.reduce((x, y) => x + y)}` : 'Not yet'}</span></button>`).join('')}</div></section>
    ${lately.length && !me ? `<section class="section"><div class="head"><h2>Lately</h2></div><div class="list">${lately.map((p) => `<div class="row"><span class="emoji" aria-hidden="true">${ICON[p.kind] ?? '🏠'}</span><span class="grow">${esc(cap(p.body))}<span class="small muted" style="display:block">${ago(p.at)}</span></span></div>`).join('')}</div></section>` : ''}`;
}
const personView = () => `<button class="link back" data-act="back">‹ Back</button>${profileView()}`;
function badgeSheet(id) {
  const b = S.badges.find((x) => x.id === id), got = bestOf(profileOf())[id];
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
  ui.pending.add('box'); wake();
  try {
    const { out: got, state } = await act('open_box'), won = S.items.find((i) => i.id === got.item);
    if (won) {
      openSheet('Mystery box', `<div class="reel-window"><div class="reel">${reelItems(S.items.filter((i) => known(i) && onNow(i)), won).map((i) => `<div class="reel-tile rar" style="--rar:${RARITIES[i.rarity].colour}">${itemPic(i, {})}</div>`).join('')}</div></div><div id="won"><p class="small muted" style="text-align:center">Tap to skip</p></div>`);
      const box = $('.reel-window');
      await spin($('.reel'));
      const x = RARITIES[won.rarity];
      if (box.isConnected) {
        $('#won').innerHTML = `<div class="hero won" style="--rar:${x.colour}"><span class="rarity">${x.name}</span><div class="stage">${itemPic(won)}</div><h2>${esc(won.name)}</h2></div><div class="btns"><button class="btn" data-act="wear-won" data-v="${won.id}">Wear it</button><button class="btn quiet" data-act="${S.boxes > 1 ? 'open-box' : 'close'}">${S.boxes > 1 ? 'Open another' : 'Keep it for later'}</button></div>`;
        play(won.rarity >= 2 ? 'rare' : 'box');
        if (won.rarity >= 2) confetti($('#won .stage'));
      }
    } else openSheet('Mystery box', `<div class="hero">${crate()}<h2>${got.coins} coins</h2><p>You already own everything there is!</p></div>`);
    saves += 1; take(state);
  } catch (err) { if (err instanceof SignedOut) boot(); else toast(err.message); } finally { ui.pending.delete('box'); render(); }
}

// One of yours for one of theirs. Only things the other person doesn't already have.
const paidFor = (id) => { const i = itemOf(id); return i && known(i) && i.price > 0 ? i : null; };
function tradeSheet() {
  const t = ui.trade ??= { who: S.members.find((m) => m.id !== S.me && m.joined)?.id }, theirs = (S.shelf[t.who] ?? []).map(paidFor).filter((i) => i && !S.owned.includes(i.id)), yours = S.owned.map(paidFor).filter((i) => i && !(S.shelf[t.who] ?? []).includes(i.id));
  const strip = (list, key) => `<div class="strip">${list.sort((a, b) => b.full - a.full).map((i) => `<button class="item rar" style="--rar:${RARITIES[i.rarity].colour}" data-act="trade-pick" data-k="${key}" data-v="${i.id}" aria-pressed="${t[key] === i.id}"><span class="pic">${alone(i)}</span>${esc(i.name)}</button>`).join('')}</div>`;
  const sent = S.trades.filter((x) => x.from === S.me && itemOf(x.give) && itemOf(x.want)), them = esc(member(t.who).name);
  openSheet('Trade', `${incoming().map(tradeCard).join('')}<div class="chips">${S.members.filter((m) => m.id !== S.me && m.joined).map((m) => `<button class="chip" data-act="trade-who" data-v="${m.id}" aria-pressed="${t.who === m.id}">${face(m.id, 's')}${esc(m.name)}</button>`).join('')}</div>
    <div class="label">${them}’s things you don’t have</div>${theirs.length ? strip(theirs, 'want') : `<p class="muted">Nothing yet.</p>`}<div class="label">Yours to give</div>${yours.length ? strip(yours, 'give') : `<p class="muted">You’ve nothing ${them} doesn’t have already.</p>`}
    <button class="btn block" style="margin-top:14px" ${theirs.length && yours.length ? '' : 'hidden'} data-act="trade-offer" ${t.give && t.want ? '' : 'disabled'}>${t.give && t.want ? `Offer ${esc(itemOf(t.give).name.toLowerCase())} for ${esc(itemOf(t.want).name.toLowerCase())}` : 'Pick one from each'}</button>
    ${sent.length ? `<div class="list section">${sent.map((x) => `<div class="row">${face(x.to)}<span class="grow">Your ${esc(itemOf(x.give).name.toLowerCase())} for ${esc(itemOf(x.want).name.toLowerCase())}<span class="small muted" style="display:block">Waiting for ${esc(member(x.to).name)}</span></span><button class="btn quiet" data-act="trade-answer" data-id="${x.id}" data-mine="1">Cancel</button></div>`).join('')}</div>` : ''}`);
}

// Decorating: try things in the room first, then buy. What's bought belongs to the room.
function decorSheet() {
  const x = ui.dec, r = roomById(x.room), look = { ...r.decor, ...(x.pick ? { [x.slot]: x.pick } : {}) }, spare = S.rooms.indexOf(r);
  const slots = DECOR_SLOTS.filter(([k]) => k !== 'paint' || canPaint(r)), has = (d) => r.decorOwned.includes(d.id), up = r.decor[x.slot];
  const list = S.decor.filter((d) => d.slot === x.slot && DECOR[x.slot][d.id] && (has(d) || onNow(d))), d = S.decor.find((i) => i.id === x.pick);
  openSheet(`Decorate: ${r.name}`, `<div class="preview">${scene(r, { decor: look, spare })}</div>
    <div class="btns">${!d || up === d.id ? `<p class="grow small muted" style="align-self:center">${S.coins} coins to spend.${everyone(r) ? ' Everyone sees this room.' : ''}</p>${up ? '<button class="btn quiet" data-act="decor-off">Take it down</button>' : ''}` : (!has(d) && S.coins < d.price ? `<p class="small muted grow" style="align-self:center">${d.price - S.coins} coins short</p>${aimButton('decor', d.id, r.id)}` : `<button class="btn" data-act="decor-buy">${has(d) ? 'Put it up' : `Buy for ${d.price} coins`}</button>`)}</div>
    <div class="slots">${slots.map(([k, l]) => `<button class="chip" data-act="decor-slot" data-v="${k}" aria-pressed="${k === x.slot}">${l}</button>`).join('')}</div>
    <div class="items">${list.map((i) => `<button class="item" data-act="decor-pick" data-v="${i.id}" aria-pressed="${look[x.slot] === i.id}"><span class="pic">${scene(r, { decor: { ...look, [x.slot]: i.id }, spare })}</span>${esc(i.name)}${has(i) ? `<span class="got">${up === i.id ? 'Up now' : 'Yours'}</span>` : priceTag(i)}</button>`).join('')}</div>`);
}

// Whatever's on right now. The server only mentions an event once it has started.
function eventSheet() {
  const ev = onShelf(), its = S.items.filter((i) => i.event === ev.id && known(i)), dec = S.decor.filter((d) => d.event === ev.id && DECOR[d.slot]?.[d.id]), r = S.rooms.find(everyone) ?? S.rooms[0];
  openSheet(`${ev.emoji} ${ev.name}`, `<p>${S.event ? `Half price ${saleEnds()}, then full price until something new turns up.` : 'The sale’s over, but these are here until something new turns up.'} Buy it and it’s yours for good.</p><div class="items section">${its.map((i) => `<button class="item" data-act="try-on" data-v="${i.id}"><span class="pic">${itemPic(i)}</span>${esc(i.name)}${owns(i) ? '<span class="got">Yours</span>' : priceTag(i)}</button>`).join('')}
    ${dec.map((d) => `<button class="item" data-act="decor-event" data-v="${d.id}"><span class="pic">${scene(r, { decor: { [d.slot]: d.id } })}</span>${esc(d.name)}${priceTag(d)}</button>`).join('')}</div>`);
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
    body = (COLOUR_OF[s] ? swatches(...COLOUR_OF[s]) : '') + `<div class="items">${['hat', 'glasses', 'held', 'pet', 'back', 'effect'].includes(s) ? tile(s, 'none', 'None') : ''}${its.map((i) => tile(s, i.id, i.name, owns(i) ? (i.price ? '<span class="got">Yours</span>' : '') : i.boxOnly ? '<span class="price">Box only</span>' : priceTag(i))).join('')}</div>`;
  }
  const want = S.items.filter((i) => a[i.slot] === i.id && !owns(i)), cost = want.reduce((n, i) => n + i.price, 0);
  return `<div class="studio"><div class="stage">${avatarSvg(a, { label: 'Your avatar' })}</div><div class="grow"><h1>${esc(m.name)}</h1><p class="num" style="color:var(--coin);font-weight:750">${S.coins} coins</p>
      ${ui.look ? (want.some((i) => i.boxOnly) ? '<button class="btn block" disabled>Only in boxes</button>' : want.length ? (cost > S.coins ? `<p class="small muted">${cost - S.coins} coins short</p>${want.length === 1 ? aimButton('item', want[0].id) : ''}` : `<button class="btn block" data-act="buy">Buy for ${cost}</button>`) : '<button class="btn block" data-act="save-look">Save look</button>') + '<div class="btns pair"><button class="btn danger" data-act="reset-look">Undo</button><button class="btn quiet" data-act="surprise" aria-label="Surprise me again">🎲</button></div>' : '<p class="small muted">Tap anything to try it on. Chores pay 10 coins a point.</p><button class="btn soft block" data-act="surprise" style="margin-top:6px">Surprise me</button>'}</div></div>
    <div class="slots">${SLOTS.map(([k, l]) => `<button class="chip" data-act="slot" data-s="${k}" aria-pressed="${s === k}">${l}</button>`).join('')}</div>${body}
    <section class="section"><div class="head"><h2>Coins</h2></div><div class="list">${S.coinLog.slice(0, 8).map((x) => `<div class="row"><span class="grow">${esc(x.reason)}<span class="small muted"> ${ago(x.at)}</span></span><b class="num">${x.amount > 0 ? '+' : ''}${x.amount}</b></div>`).join('')}</div></section>`;
}

// Alerts are per phone: this one is on if the server knows its address.
const alertsOn = () => Boolean(ui.endpoint && S.pushTo?.includes(ui.endpoint));
// Getting the app and its alerts onto a phone. Opened from Settings, the alerts card and the welcome steps.
const GUIDE = {
  iphone: [['Open this page in Safari', 'Opened it from a chat or another browser? Copy the link and paste it into Safari.', true],
    ['Tap Share', 'The square with an arrow pointing up. If you can’t see it, tap ••• beside the address first.'],
    ['Tap Add to Home Screen', 'You may need to scroll down to find it. If there’s a switch for Open as Web App, leave it on. Then tap Add.'],
    ['Open Old Mill Chores from the new icon', 'Sign in again with the same email and password. The icon keeps its own login.'],
    ['Go to Me, Settings, Phone alerts and tap Turn on', 'When your iPhone asks about notifications, tap Allow.'],
    ['Tap Send a test', 'An alert should arrive in a few seconds.']],
  android: [['Open this page in Chrome', 'Opened it from a chat or another browser? Copy the link and paste it into Chrome.', true],
    ['Tap ⋮ at the top right', 'Then tap Add to Home screen, or Install app if you see that instead.'],
    ['Tap Install', 'It can take a minute for the icon to show up.'],
    ['Open Old Mill Chores from the new icon', 'Sign in if it asks.'],
    ['Go to Me, Settings, Phone alerts and tap Turn on', 'When your phone asks about notifications, tap Allow.'],
    ['Tap Send a test', 'An alert should arrive in a few seconds.']],
};
const GUIDE_HELP = {
  iphone: '<b>No Turn on button?</b> You’re probably still in Safari, so open it from the icon. Alerts also need iOS 16.4 or later.<br><b>Tapped Don’t Allow?</b> Open iPhone Settings, then Notifications, then Old Mill Chores, and allow them.',
  android: '<b>Tapped Don’t allow?</b> Press and hold the Old Mill Chores icon, tap App info, then Notifications, and allow them.<br><b>Alerts arrive late?</b> Battery saver can hold them back.',
};
function guideSheet(phone = /Android/.test(navigator.userAgent) ? 'android' : 'iphone') {
  openSheet('Set up your phone', `${seg('guide', phone, [['iphone', 'iPhone'], ['android', 'Android']])}
    <ol class="guide">${GUIDE[phone].map(([what, more, link]) => `<li><div><b>${what}</b><p class="small muted">${more}</p>${link ? '<button class="btn quiet" data-act="copy-link">Copy the link</button>' : ''}</div></li>`).join('')}</ol>
    <p class="small muted guide-help">${GUIDE_HELP[phone]}</p>`);
}
const guideButton = '<button class="btn" data-act="guide">Show me how</button>';
const turnOnButton = () => (ui.pending.has('alerts') ? '<button class="btn" disabled>Setting it up. Up to a minute…</button>' : '<button class="btn" data-act="alerts-on">Turn on</button>');
function alertsCard() {
  const on = alertsOn(), blocked = permission() === 'denied';
  const [text, buttons] = on ? ['On for this phone. Pick what you hear about below.', '<button class="btn quiet" data-act="test-alert">Send a test</button><button class="btn danger" data-act="alerts-off">Turn off</button>']
    : isApple && !installed() ? ['iPhones only allow alerts from the home screen, so add Old Mill Chores there first.', guideButton]
      : !canPush ? ['This browser can’t get alerts. On iPhone you need iOS 16.4 or later. On Android, use Chrome.', guideButton]
        : blocked ? [`Notifications are blocked for Old Mill Chores. ${isApple ? 'Open iPhone Settings, then Notifications, then Old Mill Chores, and allow them.' : 'Allow them in your phone’s settings for this app or site.'}`, '']
          : !S.pushKey ? ['Alerts aren’t set up yet.', ''] : ['Your chores, the new rota, messages, reactions to yours, and when someone wants cover or a trade.', turnOnButton()];
  return `<div class="card"><h3>Phone alerts</h3><p class="small muted">${text}</p>${buttons ? `<div class="btns">${buttons}</div>` : ''}</div>`;
}
/** On opening: remember this phone's address, and sign it up again if the phone or the server lost it. */
async function syncAlerts() {
  if (!canPush) return;
  try {
    let sub = (await currentSub())?.toJSON();
    if (localStorage.getItem('alerts') === S.me && permission() === 'granted' && S.pushKey && !(sub && S.pushTo.includes(sub.endpoint))) {
      sub = await subscribe(S.pushKey);
      await act('save_push', sub).then(({ state }) => take(state));
    }
    ui.endpoint = sub?.endpoint ?? null;
    render();
  } catch { /* try again next time */ }
}

const TOPICS = [['messages', 'Messages and replies', ''], ['reactions', 'Reactions to your messages', ''], ['cover', 'Cover and swaps', 'When someone asks, or answers you'], ['chores', 'Pokes and changes to your chores', ''], ['extras', 'Trades and extras', 'Trading items, cleaning together, the takeaway bar']];
function prefsCard() {
  const p = S.alertPrefs, off = !S.pushTo?.length;
  if (!p) return '';
  const time = (id, v, label) => `<input type="time" ${id === 'nudge-at' ? 'id="nudge-at"' : `id="${id}" data-pref="${id}"`} value="${esc(v)}" aria-label="${label}">`;
  const row = (title, text, on, inputs, turn) => `<div class="when"><span class="grow"><b>${title}</b><span class="small muted">${text}</span></span>${on && inputs ? `<span class="times">${inputs}</span>` : ''}<label class="toggle"><input type="checkbox" role="switch" ${turn} ${on ? 'checked' : ''} aria-label="${title}"><i></i></label></div>`;
  return `<div class="card"><h3>When and what</h3>${off ? '<p class="small late">Phone alerts are off, so none of these can reach you yet.</p>' : ''}
    ${row('Morning list', 'Today’s chores, and the new rota on Mondays', p.morning, time('morning', p.morning, 'Morning time'), 'data-pref="morning-on"')}
    ${row('Evening nudge', 'Only if something’s still on your list', S.nudgeAt, time('nudge-at', S.nudgeAt, 'Evening time'), 'data-pref="evening-on"')}
    ${row('Quiet hours', 'Other alerts wait until it’s over, then come as one', p.quietFrom, `${time('quiet-from', p.quietFrom, 'Quiet from')}<span>to</span>${time('quiet-to', p.quietTo, 'Quiet until')}`, 'data-pref="quiet-on"')}
    ${TOPICS.map(([k, title, text]) => row(title, text, !p.mute.includes(k), '', `data-pref="topic" data-v="${k}"`)).join('')}</div>`;
}
function savePrefs(what, el) {
  const p = { ...S.alertPrefs }, on = el.checked;
  if (what === 'evening-on') return send('set_nudge', { at_time: on ? '19:00' : null }, { done: on ? 'On' : 'Off', hope: (s) => { s.nudgeAt = on ? '19:00' : null; } });
  if (el.type === 'time' && !el.value) return render(); // cleared by mistake
  if (what === 'morning') p.morning = el.value; else if (what === 'morning-on') p.morning = on ? '07:30' : null;
  else if (what === 'quiet-from') p.quietFrom = el.value; else if (what === 'quiet-to') p.quietTo = el.value;
  else if (what === 'quiet-on') Object.assign(p, on ? { quietFrom: '22:30', quietTo: '07:30' } : { quietFrom: null, quietTo: null });
  else if (what === 'topic') p.mute = on ? p.mute.filter((x) => x !== el.dataset.v) : [...p.mute, el.dataset.v];
  return send('set_alerts', { morning: p.morning, quiet_from: p.quietFrom, quiet_to: p.quietTo, mute: p.mute }, { done: 'Saved', hope: (s) => { s.alertPrefs = p; } });
}
function settingsView(m) {
  return `<div class="stack">
      ${alertsCard()}
      ${prefsCard()}
      <button class="card tap" data-act="guide"><span class="emoji">📱</span><span class="grow"><b>How to set up your phone</b><span class="small muted">Home screen icon and alerts, for iPhone and Android</span></span></button>
      <div class="card"><h3>Colours</h3><div class="chips" style="margin-top:10px">${['navy', 'pink', 'mint', 'butter', 'lilac'].map((t) => `<button class="chip" data-act="theme" data-t="${t}" aria-pressed="${m.theme === t}">${cap(t)}</button>`).join('')}</div></div>
      ${S.isAdmin ? `<div class="card"><h3>Housemates</h3>${S.members.filter((x) => x.id !== S.me).map((x) => `<div class="row" style="padding:8px 0">${faceLink(x.id)}<b class="grow">${esc(x.name)} ${bell(x)}</b>${x.joined ? `<button class="btn quiet" data-act="reset-login" data-id="${x.id}">Forgot password</button>` : `<button class="btn quiet" data-act="invite" data-id="${x.id}">Invite</button>`}</div>`).join('')}</div>` : ''}
      <div class="card"><div class="when" style="border:0;padding:0"><span class="grow"><b>Sounds</b><span class="small muted">When you finish a chore or open a box. Only on this phone.</span></span><label class="toggle"><input type="checkbox" role="switch" data-act="sounds" ${soundsOn() ? 'checked' : ''} aria-label="Sounds"><i></i></label></div></div>
      <form class="card" data-form="password"><h3>Change password</h3><label for="p-old">Current password</label><input type="password" id="p-old" autocomplete="current-password" required><label for="p-new">New password</label><input type="password" id="p-new" minlength="8" autocomplete="new-password" required><button class="btn quiet block" style="margin-top:12px">Change it</button></form>
      <button class="btn quiet block" data-act="sign-out">Sign out</button></div>`;
}

// ── Signed out ──────────────────────────────────────────────────────────────
const trio = () => `<div class="trio" aria-hidden="true">${DEFAULTS.map((look, i) => avatarSvg({ ...look, held: ['plunger', 'duster', 'mop'][i] }, { view: 'body' })).join('')}</div>`;
const inviteFromUrl = () => new URLSearchParams(location.hash.slice(1)).get('join') ?? '';

function authView() {
  if (!configured) return `<div class="welcome">${trio()}<h1>Nearly there</h1><p class="section" style="margin-top:12px">The app isn’t connected to its database yet. Follow “Set it up” in the README, then fill in <b>site/config.js</b>.</p></div>`;
  const code = ui.code ||= inviteFromUrl();
  const up = ui.authMode === 'up';
  return `<div class="welcome">${trio()}<h1>${up ? 'Join the household' : 'Old Mill Chores'}</h1><p class="muted">${up ? 'Pick your own email and password, and add your invite code.' : 'Sign in to see what’s yours this week.'}</p>
    <form data-form="${up ? 'signup' : 'signin'}">${up ? `<label for="code">Invite code</label><input type="text" id="code" value="${esc(code)}" autocapitalize="characters" autocomplete="off" required>` : ''}
      <label for="email">Email</label><input type="email" id="email" autocomplete="email" required><label for="password">Password</label><input type="password" id="password" minlength="8" autocomplete="${up ? 'new-password' : 'current-password'}" required>
      <p class="err" role="alert" hidden></p><button class="btn block" style="margin-top:18px">${up ? 'Create my account' : 'Sign in'}</button></form>
    <button class="btn danger block" style="margin-top:6px;color:var(--brand)" data-act="auth-mode">${up ? 'I already have an account' : 'I have an invite code'}</button>${up ? '' : '<p class="small muted" style="text-align:center">Forgot your password? Ask whoever invited you for a new code.</p>'}</div>`;
}
function joinView() {
  return `<div class="welcome">${trio()}<h1>One more thing</h1><p class="muted">You’re signed in, but not part of the household yet.</p><form data-form="join"><label for="code">Invite code</label><input type="text" id="code" value="${esc(ui.code || inviteFromUrl())}" autocapitalize="characters" autocomplete="off" required><p class="err" role="alert" hidden></p><button class="btn block" style="margin-top:18px">Join</button></form><button class="btn quiet block" style="margin-top:8px" data-act="sign-out">Sign out</button></div>`;
}

// ── First few minutes ───────────────────────────────────────────────────────
// Only for someone who has just joined on this phone. Three steps, all skippable.
const welcomeStep = () => { try { return +localStorage.getItem('welcome') || 0; } catch { return 0; } };
const setWelcome = (n) => { try { if (n) localStorage.setItem('welcome', n); else localStorage.removeItem('welcome'); } catch { /* they just miss the tour */ } };
function welcomeView(step) {
  const a = look(), dots = `<div class="dots" role="img" aria-label="Step ${step} of 3">${[1, 2, 3].map((n) => `<i ${n === step ? 'data-on' : ''}></i>`).join('')}</div>`;
  const go = (label, act = 'welcome-next', cls = '') => `<button class="btn ${cls} block" data-act="${act}">${label}</button>`;
  if (step === 1) {
    const sw = (key, list) => `<div class="slots">${list.map((k, i) => `<button class="swatch" style="background:${k}" data-act="wear" data-k="${key}" data-v="${i}" aria-pressed="${String(a[key]) === String(i)}" aria-label="${key === 'skin' ? 'Skin' : 'Hair colour'} ${i + 1}"></button>`).join('')}</div>`;
    return `<div class="welcome tour">${dots}<h1>Hi ${esc(member(S.me).name)}, is this you?</h1><div class="stage">${avatarSvg(a, { label: 'Your avatar' })}</div>${sw('skin', SKIN)}${sw('hairColour', HAIR_COLOURS)}
      <div class="slots">${HAIR.map((h) => `<button class="item" data-act="wear" data-k="hair" data-v="${h}" aria-pressed="${a.hair === h}" aria-label="Hair: ${h}"><span class="pic">${avatarSvg({ ...a, hair: h, hat: 'none' }, { view: 'head' })}</span></button>`).join('')}</div>
      <div class="stack">${go('That’s me', 'welcome-look')}${go('Surprise me', 'surprise', 'quiet')}</div><p class="small muted" style="text-align:center;margin-top:10px">There’s much more in the Shop, and you have ${S.coins} coins.</p></div>`;
  }
  if (step === 2) return `<div class="welcome tour">${dots}<h1>Get a nudge when it’s your turn</h1><p class="muted" style="margin:8px 0 16px">Your chores, messages, and when someone wants cover or a trade. You can turn it off any time.</p>${alertsCard()}<div class="stack" style="margin-top:14px">${go(alertsOn() ? 'Next' : 'Not now', 'welcome-next', alertsOn() ? '' : 'quiet')}</div></div>`;
  const mine = [S.week, addDays(S.week, 7)].flatMap(inWeek).filter((x) => x.assignee === S.me && x.status === 'open').sort((x, y) => (x.due < y.due ? -1 : 1))[0];
  return `<div class="welcome tour">${dots}<h1>${mine ? 'Your first chore' : 'You’re all set'}</h1>${mine ? `<div class="list" style="margin:16px 0"><div class="row"><span class="emoji">${esc(choreOf(mine).emoji)}</span><span class="grow"><b>${esc(choreOf(mine).name)}</b><span class="small muted" style="display:block">${esc(mine.due <= S.today ? 'Today' : niceDate(mine.due))}, ${esc(roomOf(mine).name)}</span></span><span class="pts num">${plural(mine.points, 'pt')}</span></div></div>` : `<p class="muted" style="margin:8px 0 16px">${S.startedOn ? 'Your chores start on Monday. Until then, have a look around.' : `Chores show up here once ${esc(S.members[0].name)} starts the rota.`}</p>`}
    <ul class="plain"><li>Tap the circle when it’s done, or swipe the chore right.</li><li>Every chore pays coins for outfits and rooms.</li><li>Can’t do one? Open it to snooze it or ask for cover.</li></ul><div class="stack section">${go('Let’s go')}</div></div>`;
}

// ── Sheets' contents ────────────────────────────────────────────────────────
/** "The bins are out": tap whoever did it. */
const didIt = (a) => roomOf(a).people.filter((id) => member(id).joined);
function alreadySheet() {
  const list = inWeek(S.week).filter((a) => a.status === 'open' && roomOf(a).people.length > 1).sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  openSheet('Already done', `<p class="muted">Tap whoever did it. They get the points.</p>${list.length ? `<div class="list section">${list.map((a) => { const c = choreOf(a); return `<div class="row did"><span class="emoji">${esc(c.emoji)}</span><span class="grow"><b>${esc(c.name)}</b><span class="small muted">${relDay(a.due, S.today)}, ${esc(nameOf(a.assignee))}</span></span>${didIt(a).map((id) => `<button class="face-link" data-act="did" data-id="${a.id}" data-v="${id}" aria-label="${esc(cap(nameOf(id)))} did ${esc(c.name.toLowerCase())}">${face(id)}</button>`).join('')}</div>`; }).join('')}</div>` : '<p class="empty">Everything shared is done this week.</p>'}`);
}
/** One honest line on how a chore landed on someone. */
function why(a) {
  const c = choreOf(a), r = roomOf(a), id = a.assignee, me = id === S.me, name = member(id).name;
  if (r.people.length < 2 || a.status !== 'open') return '';
  if (c.people.length === 1) return `${me ? 'You always do' : `${name} always does`} this one.`;
  if (a.covered) return `${me ? 'You' : name} took it over from ${nameOf(a.original)}.`;
  const bal = (x) => Number(S.balances.find((b) => b.pool === r.pool && b.member === x)?.balance ?? 0), gap = Math.round(bal(id) - r.people.reduce((n, x) => n + bal(x), 0) / r.people.length);
  const busy = S.busy.filter((b) => b.week === a.week && b.member !== id && r.people.includes(b.member)).map((b) => member(b.member).name);
  const out = [];
  if (a.lastBy && a.lastBy !== id) out.push(`${cap(nameOf(a.lastBy))} did it last time.`);
  if (busy.length) out.push(`${busy.join(' and ')} ${busy.length > 1 ? 'have' : 'has'} a busy week.`);
  if (a.week === S.week && gap <= -1) out.push(`${me ? 'You’re' : `${name} is`} ${plural(-gap, 'point')} behind, so ${me ? 'you get' : 'gets'} a bit more this week.`);
  else if (a.week === S.week && gap >= 1) out.push(`${me ? 'You’re' : `${name} is`} ${plural(gap, 'point')} ahead, so ${me ? 'you have' : 'has'} less than usual this week.`);
  return out.slice(0, 2).join(' ') || 'It keeps the points even this week.';
}
function jobSheet(id) {
  const a = job(id);
  if (!a) return;
  const c = choreOf(a), r = roomOf(a), mine = a.assignee === S.me, open = a.status === 'open', thisWeek = a.week === S.week, q = S.requests.find((x) => x.assignment === id);
  const tickable = (open && thisWeek) || (a.status === 'missed' && S.today <= addDays(S.week, 1) && a.week === addDays(S.week, -7));
  const days = [...Array(7).keys()].map((i) => addDays(a.week, i)).filter((d) => d >= S.today);
  openSheet(`${c.emoji} ${c.name}`, `<p>${esc(r.name)}, ${esc(niceDate(a.due))}, ${plural(a.points, 'point')}</p>${c.notes ? `<p class="card" style="margin-top:12px">${esc(c.notes)}</p>` : ''}
    <div class="row" style="padding:12px 0">${faceLink(a.doneBy ?? a.assignee)}<span class="grow">${a.status === 'done' ? `Done by ${esc(nameOf(a.doneBy))}${a.tickedBy ? `<span class="small muted">, ticked by ${esc(nameOf(a.tickedBy))}</span>` : ''}` : a.status === 'missed' ? `${esc(cap(nameOf(a.assignee)))} missed this one` : `${esc(isAre(a.assignee))} on this one`}${a.original !== (a.doneBy ?? a.assignee) ? ` <span class="small muted">instead of ${esc(nameOf(a.original))}</span>` : ''}${why(a) ? `<span class="small muted because">${esc(why(a))}</span>` : ''}</span></div>
    ${c.steps.length && open ? `<div class="card steps" style="margin-bottom:14px"><h3>Checklist <span class="small muted" style="font-weight:400">optional</span></h3>${c.steps.map((x) => `<label class="check" style="margin:0"><input type="checkbox" data-step="${esc(x)}" data-id="${id}" ${a.checked.includes(x) ? 'checked' : ''}> ${esc(x)}</label>`).join('')}</div>` : ''}
    <div class="stack">${tickable ? `<button class="btn block" data-act="tick" data-id="${id}">${mine ? 'Done' : 'I did this one'}</button>${mine ? '' : `<p class="small muted">You get the ${plural(a.points, 'point')}, and ${esc(member(a.assignee).name)} gets more next week.</p>`}${didIt(a).some((x) => x !== S.me) && r.people.length > 1 ? `<div class="chips">${didIt(a).filter((x) => x !== S.me).map((x) => `<button class="chip" data-act="did" data-id="${id}" data-v="${x}">${face(x, 's')}${esc(member(x).name)} did it</button>`).join('')}</div>` : ''}` : ''}
      ${open && mine && thisWeek && c.thenMins && !S.timers.some((t) => t.assignment === id) ? `<button class="btn soft block" data-act="start-timer" data-id="${id}">⏲️ Just started it: remind me in ${mins(c.thenMins)}</button>` : ''}
      ${a.status === 'done' && a.doneBy === S.me ? photoButton(id, 'after', a.photos.after ? 'Replace the after photo' : 'Add an after photo, +5 coins') : ''}
      ${open && !mine && a.due <= S.today ? `<button class="btn quiet block" data-act="nudge" data-id="${id}">👉 Poke ${esc(member(a.assignee).name)}</button>` : ''}
      ${q && !mine ? `<button class="btn soft block" data-act="take" data-id="${q.id}">Take it off ${esc(member(a.assignee).name)}’s hands</button>` : ''}
      ${q && open && mine ? `<button class="btn quiet block" data-act="cancel-ask" data-id="${q.id}">I can do it after all, stop asking</button>` : ''}</div>
    ${a.status === 'done' && a.doneBy === S.me ? supplyChips(c) : ''}
    <div class="shots" ${a.photos.before || a.photos.after ? '' : 'hidden'}></div>
    ${open && mine ? cantDo(a, r, q, days) : ''}
    ${open && ((mine && thisWeek && !a.photos.before) || c.supplies.length) ? `<details class="fold"><summary>${mine && thisWeek && !a.photos.before ? (c.supplies.length ? 'Photo and supplies' : 'Before photo') : 'Supplies'}</summary><div>${mine && thisWeek && !a.photos.before ? photoButton(id, 'before', 'Add a before photo') : ''}${supplyChips(c)}</div></details>` : ''}
    ${a.status === 'done' && [a.doneBy, a.tickedBy].includes(S.me) && thisWeek ? `<button class="btn danger block" data-act="undo" data-id="${id}">Not done after all</button>` : ''}`);
  if (a.photos.before || a.photos.after) showShots(id);
}
/** Every way out of a chore in one place: tomorrow, another day, or someone else. */
function cantDo(a, r, q, days) {
  const thisWeek = a.week === S.week, due = thisWeek && a.due <= S.today, snooze = canSnooze(a), ask = r.people.length > 1 && !q;
  const stuck = due && !snooze ? (a.snoozes >= 2 ? 'Snoozed twice already, so it can’t wait any longer.' : 'The week ends today, so it can’t be snoozed.') : '';
  return `<details class="fold" ${ui.cant === a.id ? 'open' : ''}><summary>${due ? 'Can’t do it today?' : 'Can’t do it then?'}</summary><div>
    ${!due && days.length ? `<div class="label" style="margin-top:0">Do it another day</div><div class="chips">${days.map((d) => `<button class="chip" data-act="move" data-id="${a.id}" data-d="${d}" aria-pressed="${d === a.due}">${shortDay(d)} ${dayNum(d)}</button>`).join('')}</div>` : ''}
    ${snooze || ask ? `<form data-form="cant" data-id="${a.id}"><label for="why" ${due ? 'style="margin-top:0"' : ''}>Say why, if you like <span class="muted" style="font-weight:400">It goes on the Board</span></label><input type="text" id="why" maxlength="300" placeholder="Working late">
      <div class="btns">${snooze ? `<button class="btn soft" value="snooze">😴 Tomorrow (${2 - a.snoozes} left)</button>` : ''}${ask ? '<button class="btn soft" value="ask">🙋 Ask for cover</button>' : ''}</div></form>` : ''}
    ${stuck ? `<p class="small muted" style="margin-top:10px">${stuck}</p>` : ''}</div></details>`;
}
// Tap what's nearly gone and it's on the shopping list for whoever shares the room.
const supplyChips = (c) => (c.supplies.length ? `<div class="label">Running low?</div><div class="chips">${c.supplies.map((x) => { const on = S.shopping.some((i) => !i.got && i.name.toLowerCase() === x.toLowerCase()); return `<button class="chip" data-act="low" data-chore="${c.id}" data-v="${esc(x)}" aria-pressed="${on}" ${on ? 'disabled' : ''}>${on ? '🛒 ' : ''}${esc(x)}</button>`; }).join('')}</div>` : '');
const photoButton = (id, kind, label) => `<label class="btn quiet block file">📸 ${label}<input type="file" accept="image/*" data-photo="${kind}" data-id="${id}"></label>`;
async function showShots(id) {
  try {
    const rows = await rpc('photos_of', { assignment: id, before_id: null }), at = $('.shots');
    if (at) at.innerHTML = rows.filter((p) => !going('delete_photo', p.id)).sort((x, y) => (y.kind === 'before') - (x.kind === 'before')).map((p) => `<figure><img src="data:image/jpeg;base64,${esc(p.data)}" alt="${cap(p.kind)}"><figcaption class="small">${cap(p.kind)}${p.member === S.me ? ` <button class="link" data-act="delete-photo" data-id="${p.id}">Delete</button>` : ''}</figcaption></figure>`).join('');
  } catch { /* the photos just don't show */ }
}
const dropsRow = (drops, size = 'l') => drops.map((d) => { const b = S.badges.find((x) => x.id === d.badge); return b ? `<div class="drop">${medal(b, d.tier, { size })}<b>${d.tier ? `${TIERS[d.tier]} ` : ''}${esc(b.name)}</b></div>` : ''; }).join('');
// A rare badge or a full takeaway fund is worth stopping for. Everything else gets a small receipt.
function bigMoment(id, coins, drops, filled) {
  openSheet(filled ? 'Takeaway earned!' : 'Ooh, shiny', `<div class="hero">${filled ? `<div style="width:150px">${pizza(1)}</div><p>That one filled the takeaway fund.</p>` : ''}${dropsRow(drops)}<h2>+${coins} coins</h2><p class="muted">${esc(choreOf(job(id)).name)}</p></div>
    <div class="stack section">${filled ? '<button class="btn block" data-act="goal">Pick the food</button><button class="btn quiet block" data-act="close">Later</button>' : '<button class="btn block" data-act="close">Nice</button>'}</div>`);
}
function receipt(id, coins, drops) {
  const c = choreOf(job(id)), d = drops[0], b = d && S.badges.find((x) => x.id === d.badge);
  snack(id, `${b ? medal(b, d.tier, { size: 's' }) : `<span class="emoji">${esc(c.emoji)}</span>`}<span class="grow"><b>+${coins} coins${b ? `, ${d.tier ? `${TIERS[d.tier]} ` : ''}${esc(b.name)}` : ''}</b><span class="small">${c.supplies.length ? 'Photo, or running low on something?' : 'Add a photo for 5 more'}</span></span><span aria-hidden="true">›</span>`);
}

function roomSheet(id) {
  const r = roomById(id), jobs = inWeek(S.week).filter((a) => choreOf(a).room === id);
  openSheet(`${r.emoji} ${r.name}`, `<p class="muted">${S.startedOn ? (r.dirty ? `${esc(cap(nameOf(r.dirty)))} said it needs doing` : MOOD[roomMood(jobs, S.today)]) : 'The rota hasn’t started yet'}</p><div class="list section" style="margin-top:14px">${jobs.map((a) => jobRow(a, { showWho: true })).join('') || '<p class="empty">Nothing on in here this week.</p>'}</div><div class="btns">${S.startedOn && r.people.length > 1 ? `<button class="btn soft" data-act="flag" data-id="${esc(id)}" ${r.flagged ? 'disabled' : ''}>${r.flagged ? 'Flagged today' : 'It’s dirty'}</button>` : ''}<button class="btn quiet" data-act="decorate" data-id="${esc(id)}">Decorate</button><button class="btn quiet" data-act="new-chore" data-room="${esc(id)}">Add a chore</button></div>`);
}

function voteSheet(id) {
  const c = S.chores.find((x) => x.id === id);
  const votes = c.votes ? Object.entries(c.votes) : [];
  openSheet(`${c.emoji} ${c.name}`, `<p class="muted">${esc(roomById(c.room).name)}, ${esc(frequency(c).toLowerCase())}</p>${c.notes ? `<p style="margin-top:8px">${esc(c.notes)}</p>` : ''}
    ${c.people.length > 1 && c.people.includes(S.me) ? `<div class="label">Do you mind doing it?</div><div class="chips">${[[1, '😍 Like it'], [0, '😐 It’s fine'], [-1, '😖 Hate it']].map(([v, l]) => `<button class="chip" data-act="feel" data-id="${id}" data-v="${v}" aria-pressed="${c.myFeeling === v}">${l}</button>`).join('')}</div><p class="small muted" style="margin-top:6px">Only you see this. The rota leans your way when it can, and points stay even.</p>` : ''}
    <div class="label">How much is it worth each time?</div><div class="votes">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<button class="num" data-act="cast" data-id="${id}" data-n="${n}" aria-pressed="${c.myVote === n}">${n}</button>`).join('')}</div>
    <div class="scale small muted"><span>Two minutes</span><span>An hour of misery</span></div>
    <p class="small section">${votes.length ? `Votes: ${votes.map(([m, n]) => `${esc(cap(nameOf(m)))} ${n}`).join(', ')}. The middle one counts: ${plural(c.points, 'point')}.` : c.voteCount ? `${plural(c.voteCount, 'vote')} in already. You’ll see ${c.voteCount === 1 ? 'it' : 'them'} once you’ve voted.` : `Set to ${plural(c.points, 'point')} until someone votes.`}</p>`);
}
// Every vote you still owe on one screen, starting from what each chore is worth now.
function votesSheet() {
  const left = unvoted();
  openSheet('Look fair?', `<p class="muted">1 is two minutes, 10 is an hour of misery. Change the ones that look wrong, then save.</p>
    ${S.rooms.map((r) => { const cs = left.filter((c) => c.room === r.id); return cs.length ? `<h3 style="margin:18px 0 8px">${esc(r.name)}</h3><div class="list">${cs.map((c) => { const n = ui.votes[c.id] ??= c.points; return `<div class="row"><span class="emoji">${esc(c.emoji)}</span><span class="grow"><b>${esc(c.name)}</b><span class="small muted" style="display:block">${esc(frequency(c))}</span></span><span class="step"><button data-act="vote-step" data-id="${c.id}" data-by="-1" aria-label="Fewer points for ${esc(c.name)}" ${n <= 1 ? 'disabled' : ''}>−</button><b class="num" aria-live="polite">${n}</b><button data-act="vote-step" data-id="${c.id}" data-by="1" aria-label="More points for ${esc(c.name)}" ${n >= 10 ? 'disabled' : ''}>+</button></span></div>`; }).join('')}</div>` : ''; }).join('')}
    <div class="sticky-save"><button class="btn block" data-act="vote-save">Save ${left.length === 1 ? 'my vote' : `all ${left.length} votes`}</button></div>`);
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
  openSheet('Change plans', `<div class="seg" style="margin-top:4px">${[['away', 'I’m away'], ['busy', 'Busy week'], ['guests', 'People over']].map(([k, l]) => `<button data-act="plan" data-v="${k}" aria-pressed="${kind === k}">${l}</button>`).join('')}</div>${{ away: awayForm, guests: guestForm,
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
const again = (id) => { const c = S?.chores.find((x) => x.id === id); if (c && $('#sheet-root .votes') && $('#sheet-root .sheet').getAttribute('aria-label') === `${c.emoji} ${c.name}`) voteSheet(id); }; // the count changes once it's saved
function tryOn(i) { ui.look = { ...(ui.look ?? {}), [i.slot]: i.id }; ui.slot = i.slot; ui.shop = 'outfits'; closeSheet(); if (currentTab()[0] !== 'shop') location.hash = 'shop'; render(); scrollTo(0, 0); }
const by = (list, id) => (s) => s[list].find((x) => x.id === id) ?? {}; // the row to change, or nothing if it's gone
const newer = (next) => { const v = (x) => [x.version.split(':')[1], +x.version.split(':')[0]], [a, b] = [v(next), v(S)]; return a[0] > b[0] || (a[0] === b[0] && a[1] >= b[1]); }; // replies can arrive out of order
const ACT = {
  close: closeSheet,
  scrim: (el, ev) => { if (ev.target === el) closeSheet(); },
  room: (el) => roomSheet(el.dataset.id),
  job: (el) => { ui.cant = null; jobSheet(+el.dataset.id); },
  async tick(el) {
    const a = job(+el.dataset.id), key = `job${a?.id}`;
    if (!a || ui.pending.has(key)) return;
    const before = S.coins, had = new Set(S.drops.map((d) => d.id)), full = S.goal?.reached, box = el.getBoundingClientRect(), wasDue = a.status === 'open' && a.assignee === S.me && a.due <= S.today;
    const pays = a.points * 10 + (a.original !== S.me ? a.points * 2 : 0), w = { key, fn: 'complete_chore', args: { assignment: a.id }, at: new Date().toISOString() }, hope = HOPES.complete_chore(w.args, S.me, w.at);
    ui.pending.add(key); ui.hoped.set(key, hope); show(); // show it straight away, then tell the server
    ui.shine = choreOf(a).room; setTimeout(() => { ui.shine = null; }, 1300);
    closeSheet(); render(true);
    confetti({ getBoundingClientRect: () => box }); coinsUp(box, pays); navigator.vibrate?.(15); play('done');
    try {
      const { state } = await act('complete_chore', w.args);
      saves += 1; ui.hoped.delete(key); take(state);
    } catch (err) {
      if (err instanceof SignedOut) { ui.hoped.delete(key); boot(); return; }
      if (err.offline) { wait(w); toast('Saved on this phone. It’ll send when you’re back online.'); return; }
      ui.hoped.delete(key);
      try { setState(await rpc('app_state')); } catch { if (truth) show(); }
      if (job(a.id)?.doneBy !== S?.me) { toast(`That didn’t save. ${err.message}`); return; } // else it had got through, and only the reply was lost
    } finally { ui.pending.delete(key); render(); }
    if (!S) return;
    const coins = [...ui.pending].some((k) => k.startsWith('job')) ? pays : S.coins - before || pays, drops = S.drops.filter((d) => d.member === S.me && d.assignment === a.id && !had.has(d.id)), filled = !full && S.goal?.reached;
    const allDone = wasDue && !inWeek(S.week).some((x) => x.assignee === S.me && x.status === 'open' && x.due <= S.today);
    if ($('#sheet-root .scrim') || answer) return; // they've opened something else already
    if (filled || drops.some((d) => d.tier >= 2)) { play('rare'); bigMoment(a.id, coins, drops, filled); }
    else if (allDone) { play('finish'); finishSheet(coins, drops); }
    else receipt(a.id, coins, drops);
  },
  more: () => { ui.more = !ui.more; render(); },
  past: () => { ui.past = !ui.past; render(); },
  votes: votesSheet,
  'vote-step'(el) {
    const id = +el.dataset.id, n = ui.votes[id] = Math.min(10, Math.max(1, ui.votes[id] + +el.dataset.by)), [less, more] = $$('button', el.parentNode);
    $('b', el.parentNode).textContent = n; less.disabled = n <= 1; more.disabled = n >= 10;
  },
  'vote-save'() {
    const votes = Object.fromEntries(unvoted().map((c) => [c.id, ui.votes[c.id] ?? c.points]));
    send('vote_all', { votes }, { done: 'All voted. Thanks!', hope: (s) => { for (const c of s.chores) c.myVote ??= votes[c.id] ?? null; } }).then((ok) => { if (ok) ui.votes = {}; });
  },
  aim: (el) => send('aim_for', { kind: el.dataset.kind, item: el.dataset.v, room: el.dataset.room || null }, { keepSheet: true, done: 'Saving up. It’s on Home.' }).then(() => { if ($('#sheet-root .sheet .preview')) decorSheet(); }),
  'aim-off': () => send('aim_for', { kind: null, item: null, room: null }, { keepSheet: true, done: 'Stopped saving for it' }).then(() => { if ($('#sheet-root .sheet .preview')) decorSheet(); }),
  'aim-open'() { const x = aim(); if (x.kind === 'item') tryOn(x.it); else { ui.dec = { room: x.r.id, slot: x.it.slot, pick: x.it.id }; decorSheet(); } },
  'go-shop': () => { ui.shop = 'outfits'; location.hash = 'shop'; },
  'go-settings': () => { ui.me = 'settings'; location.hash = 'me'; },
  'go-chores': () => { ui.me = 'chores'; location.hash = 'me'; },
  shop: (el) => { ui.shop = el.dataset.v; render(); scrollTo(0, 0); },
  filters: () => { ui.filters = !ui.filters; render(); },
  unfilter: () => { Object.assign(ui, { filter: 'all', who: null, found: null, end: false, filters: false }); render(); },
  'welcome-next': () => { const n = welcomeStep(); setWelcome(n >= 3 ? 0 : n + 1); render(); scrollTo(0, 0); },
  async 'welcome-look'() { if (ui.look && !(await send('save_avatar', { avatar: look() }))) return; ui.look = null; ACT['welcome-next'](); },
  ten: tenMinutes,
  already: alreadySheet,
  async did(el) {
    const a = job(+el.dataset.id), who = el.dataset.v, list = $('#sheet-root .sheet .did');
    if (await send('complete_for', { assignment: a.id, who }, { keepSheet: Boolean(list), key: `job${a.id}`, done: who === S.me ? 'Done. The points are yours.' : `Done. The points go to ${member(who).name}.` }) && list && $('#sheet-root .sheet')) alreadySheet();
  },
  together: togetherSheet,
  'join-cleanup': (el) => send('join_cleanup', { cleanup_id: +el.dataset.id, going: Boolean(el.dataset.yes) }, { done: el.dataset.yes ? 'You’re in' : 'No bother' }),
  'start-timer': (el) => send('start_timer', { assignment: +el.dataset.id }, { done: 'Timer’s on' }),
  'clear-timer': (el) => send('clear_timer', { assignment: +el.dataset.id }, { key: `timer${el.dataset.id}`, hope: (s) => { s.timers = s.timers.filter((t) => t.assignment !== +el.dataset.id); } }),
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
  event: () => { if (S.event) rpc('saw_event').catch(() => {}); if (truth.event) truth.event.isNew = false; show(); render(); eventSheet(); },
  'event-seen': () => send('saw_event', {}),
  'decor-event': (el) => { const d = S.decor.find((x) => x.id === el.dataset.v); ui.dec = { room: (S.rooms.find(everyone) ?? S.rooms[0]).id, slot: d.slot, pick: d.id }; decorSheet(); },
  decorate: (el) => { ui.dec = { room: el.dataset.id, slot: 'wall', pick: null }; decorSheet(); },
  'decor-slot': (el) => { Object.assign(ui.dec, { slot: el.dataset.v, pick: null }); decorSheet(); },
  'decor-pick': (el) => { ui.dec.pick = el.dataset.v; decorSheet(); },
  async 'decor-buy'() { const x = ui.dec; if (await send('decorate', { room: x.room, slot: x.slot, item: x.pick, price: S.decor.find((d) => d.id === x.pick)?.price }, { keepSheet: true })) { x.pick = null; decorSheet(); } },
  async 'decor-off'() { const x = ui.dec; if (await send('decorate', { room: x.room, slot: x.slot, item: null }, { keepSheet: true })) { x.pick = null; decorSheet(); } },
  trade: () => { ui.trade = null; tradeSheet(); },
  'trade-who': (el) => { ui.trade = { who: el.dataset.v }; tradeSheet(); },
  'trade-pick': (el) => { ui.trade[el.dataset.k] = el.dataset.v; tradeSheet(); },
  async 'trade-offer'() { const t = ui.trade; if (await send('offer_trade', { to_member: t.who, give: t.give, want: t.want }, { keepSheet: true, done: 'Offer sent' })) { ui.trade = { who: t.who }; tradeSheet(); } },
  'trade-answer': (el) => send('answer_trade', { trade_id: +el.dataset.id, accept: Boolean(el.dataset.yes) }, { done: el.dataset.yes ? 'Traded!' : el.dataset.mine ? 'Cancelled' : 'Turned down' }),
  recap: (el) => recapSheet(el.dataset.w),
  goal: goalSheet,
  async crave(el) { if (await send('pick_takeaway', { food: el.dataset.v }, { keepSheet: true })) goalSheet(); },
  async claim() { if (await ask('Had your takeaway?', 'This empties the bar and starts the next one.', 'Yes, delicious')) send('claim_goal', {}, { done: 'Hope it was good. On to the next one!' }); },
  boxes: () => { ui.shop = 'boxes'; location.hash = 'shop'; },
  me: (el) => { ui.me = el.dataset.v; render(); scrollTo(0, 0); },
  // Opening someone from a list remembers where you were; switching between people inside profiles doesn't add steps to go back through.
  profile(el) {
    const id = el.dataset.v, to = id === S.me ? '#me' : `#u-${id}`;
    if ('swap' in el.dataset) { if (id === S.me) ui.me = 'profile'; if (location.hash !== to) location.replace(to); else render(); return; }
    ui.back = { key: currentTab()[0], y: scrollY }; if (id === S.me) ui.me = 'profile';
    closeSheet();
    if (location.hash === to) { render(); scrollTo(0, 0); } else location.hash = to;
    poll(); // they may have changed clothes since
  },
  back: () => { if (ui.back) window.history.back(); else location.hash = 'home'; },
  badge: (el) => badgeSheet(el.dataset.v),
  'open-box': openBox,
  'buy-box': () => send('buy_box', {}, { done: 'Yours to open' }),
  'try-on': (el) => tryOn(itemOf(el.dataset.v)),
  async 'wear-won'(el) { const i = S.items.find((x) => x.id === el.dataset.v); if (await send('save_avatar', { avatar: { ...avatarOf(member(S.me)), [i.slot]: i.id } }, { done: 'Looking good' })) { ui.look = null; render(); } },
  board: (el) => { ui.board = el.dataset.v; if (ui.board === 'photos') ui.photos = null; render(); },
  shopping: () => { ui.board = 'shopping'; location.hash = 'board'; },
  // Works without a connection too: shops are where the signal goes.
  async got(el) {
    const id = +el.dataset.id, got = Boolean(el.dataset.on), key = `shop${id}`, w = { key, fn: 'got_shopping', args: { item_id: id, got } }, hope = HOPES.got_shopping(w.args, S.me);
    if (ui.offline || going('got_shopping', id)) { wait(w); show(); render(true); flush(); return; }
    ui.pending.add(key); ui.hoped.set(key, hope); show(); render(true);
    try { const { state } = await act(w.fn, w.args); saves += 1; if (ui.hoped.get(key) === hope) ui.hoped.delete(key); take(state); }
    catch (err) {
      if (err instanceof SignedOut) { ui.hoped.delete(key); boot(); return; }
      if (err.offline) { if (ui.hoped.get(key) === hope) wait(w); } else { ui.hoped.delete(key); if (truth) show(); toast(`That didn’t save. ${err.message}`); }
    } finally { ui.pending.delete(key); render(); }
  },
  filter: (el) => { ui.filter = el.dataset.v; ui.found = null; ui.end = false; render(); if (filtered()) loadFeed(); },
  who: (el) => { ui.who = ui.who === el.dataset.v ? null : el.dataset.v; ui.found = null; ui.end = false; render(); if (filtered()) loadFeed(); },
  older: () => loadFeed(true),
  'more-photos': () => loadPhotos(true),
  photo: (el) => { const p = ui.photos.find((x) => x.id === +el.dataset.id); openSheet(`${p.emoji} ${p.name}`, `<p class="muted">${esc(cap(nameOf(p.member)))}, ${esc(niceDate(dayOf(p.at)))} at ${clock(p.at)}</p><div class="shots" style="margin-top:12px"><p class="empty">Developing…</p></div>`); showShots(p.assignment); },
  'delete-photo': (el) => unlessUndone({ key: `gone-photo${el.dataset.id}`, fn: 'delete_photo', args: { photo: +el.dataset.id } }, 'Photo deleted'),
  feel(el) { const id = +el.dataset.id, f = +el.dataset.v; send('set_feeling', { chore: id, feeling: f }, { keepSheet: true, key: `feel${id}`, hope: (s) => { by('chores', id)(s).myFeeling = f; } }).then((ok) => { if (!ok) again(id); }); voteSheet(id); },
  'suggest-steps': () => { const l = CHECKLISTS[bare(ui.form.emoji)] ?? ['Clear the space', 'Do the job', 'Put everything back']; $('#c-steps').value = l.join('\n'); },
  undo(el) {
    const id = +el.dataset.id, w = waiting.find((x) => x.key === `job${id}`);
    if (w && !w.sending) { drop(w); closeSheet(); show(); render(true); return toast('Back on the list'); } // never left the phone
    return send('undo_chore', { assignment: id }, { key: `job${id}`, done: 'Back on the list', hope: (s) => Object.assign(by('assignments', id)(s), { status: 'open', doneBy: null, doneAt: null, tickedBy: null }) });
  },
  nudge: (el) => send('nudge', { assignment: +el.dataset.id }, { done: 'Poked. You can go again in 10 minutes.' }),
  move: (el) => send('move_chore', { assignment: +el.dataset.id, to_day: el.dataset.d }, { done: `Moved to ${weekday(el.dataset.d)}`, hope: (s) => { by('assignments', +el.dataset.id)(s).due = el.dataset.d; } }),
  take: (el) => send('take_ask', { request: +el.dataset.id }, { done: 'It’s on your list now' }),
  'cancel-ask': (el) => send('cancel_ask', { request: +el.dataset.id }, { done: 'Stopped asking', hope: (s) => { s.requests = s.requests.filter((q) => q.id !== +el.dataset.id); } }),
  swap(el) {
    const q = S.requests.find((x) => x.id === +el.dataset.id), a = job(q.assignment);
    openSheet('Offer a swap', `<p>You do ${esc(choreOf(a).name.toLowerCase())} (${plural(a.points, 'pt')}). ${esc(member(q.from).name)} does one of these for you:</p><div class="list section">${swappable(q).map((x) => `<div class="row"><button class="row-main" data-act="offer" data-q="${q.id}" data-id="${x.id}"><span class="emoji">${esc(choreOf(x).emoji)}</span><span class="grow"><b>${esc(choreOf(x).name)}</b><span class="small muted">${esc(niceDate(x.due))}</span></span><span class="pts num">${plural(x.points, 'pt')}</span></button></div>`).join('')}</div>`);
  },
  offer: (el) => send('offer_swap', { request: +el.dataset.q, assignment: +el.dataset.id }, { done: 'Offer sent' }),
  answer: (el) => send('answer_swap', { offer: +el.dataset.id, accept: Boolean(el.dataset.yes) }, { done: el.dataset.yes ? 'Swapped' : 'Turned down' }),
  week: (el) => { ui.week = +el.dataset.w; render(); },
  only: () => { ui.only = !ui.only; render(); },
  unaway: (el) => send('remove_away', { away_id: +el.dataset.id }, { done: 'Removed', key: `away${el.dataset.id}`, hope: (s) => { s.away = s.away.filter((x) => x.id !== +el.dataset.id); } }),
  vote: (el) => voteSheet(+el.dataset.id),
  cast(el) { const id = +el.dataset.id, n = +el.dataset.n; send('vote', { chore: id, pts: n }, { keepSheet: true, key: `vote${id}`, hope: (s) => { by('chores', id)(s).myVote = n; } }).then(() => again(id)); voteSheet(id); },
  chore: (el) => choreSheet(S.chores.find((c) => c.id === +el.dataset.id)),
  'new-chore': (el) => choreSheet(null, el.dataset.room),
  async 'remove-chore'(el) { if (await ask('Remove this chore?', 'It comes off the rota for everyone.', 'Remove it', 'Keep it')) send('remove_chore', { chore: +el.dataset.id }, { done: 'Removed' }); },
  'f-emoji': (el) => { ui.form.emoji = el.dataset.v; syncForm(); },
  'f-kind': (el) => { ui.form.kind = el.dataset.v; syncForm(); },
  'f-points': (el) => { ui.form.points = +el.dataset.v; syncForm(); },
  'f-day': (el) => { const v = +el.dataset.v, d = ui.form.days; ui.form.days = d.includes(v) ? d.filter((x) => x !== v) : [...d, v].sort(); syncForm(); },
  'f-person': (el) => { const v = el.dataset.v, p = ui.form.people; ui.form.people = p.includes(v) ? (p.length > 1 ? p.filter((x) => x !== v) : p) : [...p, v]; syncForm(); },
  'new-room': () => openSheet('Add a room', `<form data-form="room"><label for="r-name">Name</label><input type="text" id="r-name" maxlength="40" required placeholder="Balcony"><label for="r-emoji">Emoji</label><input type="text" id="r-emoji" maxlength="4" value="🏠"><label for="r-floor">Floor</label><select id="r-floor"><option value="0">Ground floor</option><option value="1">Upstairs</option></select>
    <div class="label">Who shares it? <span class="muted" style="font-weight:400">Nobody else will see it</span></div>${S.members.map((m) => `<label class="check" style="margin:0"><input type="checkbox" name="r-people" value="${m.id}" ${m.id === S.me ? 'checked disabled' : 'checked'}> ${esc(cap(nameOf(m.id)))}</label>`).join('')}<button class="btn block" style="margin-top:14px">Add room</button></form>`),
  audience: (el) => { ui.audience = el.dataset.a; const id = $('#say') ? '#say' : '#shop', draft = $(id).value; render(); $(id).value = draft; },
  async react(el) {
    const id = +el.dataset.id, e = el.dataset.e, p = postsBy(id)[0], on = !p?.reacts?.[e]?.includes(S.me), me = S.me;
    if (!p) return;
    const set = (x, yes) => { const who = (x.reacts?.[e] ?? []).filter((m) => m !== me); x.reacts = { ...x.reacts, [e]: yes ? [...who, me] : who }; };
    const old = (yes) => { for (const x of [...ui.older, ...(ui.found ?? [])]) if (x.id === id) set(x, yes); }; // lists the server state doesn't cover
    old(on); navigator.vibrate?.(10);
    if (!(await send('react', { post: id, emoji: e }, { key: `react${id}${e}`, hope: (s) => { const x = s.posts.find((y) => y.id === id); if (x) set(x, on); } }))) { old(!on); render(); }
  },
  'react-pick': (el) => reactSheet(+el.dataset.id),
  reply(el) { Object.assign(ui, { reply: +el.dataset.id, compose: true }); closeSheet(); render(); $('#say').focus(); scrollTo(0, 0); },
  unreply: () => { ui.reply = null; render(); $('#say').focus(); },
  unshot: () => { ui.shot = null; render(); },
  unfold: (el) => { const d = el.dataset.d; if (!ui.unfolded.delete(d)) ui.unfolded.add(d); render(); },
  async 'see-pic'(el) {
    const id = +el.dataset.id, [p] = postsBy(id);
    await loadPic($('img', el));
    if (p && pics.get(id)) openSheet('Photo', `<p class="muted">${esc(cap(nameOf(p.member)))}, ${esc(niceDate(dayOf(p.at)))} at ${clock(p.at)}</p><img class="full" src="${pics.get(id)}" alt="Photo from ${esc(nameOf(p.member))}">${p.body ? `<p>${esc(p.body)}</p>` : ''}`);
  },
  'delete-post'(el) { if (ui.reply === +el.dataset.id) ui.reply = null; unlessUndone({ key: `gone${el.dataset.id}`, fn: 'delete_post', args: { post: +el.dataset.id } }, 'Message deleted'); },
  'undo-gone'(el) { const w = waiting.find((x) => x.key === el.dataset.v); $('#toast').hidden = true; if (!w || w.sending) return toast('Too late, that one’s gone'); drop(w); show(); render(true); toast('It’s back'); },
  'ask-yes': () => answer?.(true),
  'ask-no': () => answer?.(false),
  sounds: (el) => { setSounds(!soundsOn()); el.checked = soundsOn(); play('done'); },
  async 'copy-post'(el) { try { await navigator.clipboard.writeText(postsBy(+el.dataset.id)[0].body); closeSheet(); toast('Copied'); } catch { toast('Your phone didn’t allow that'); } },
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
  async 'save-look'() { const avatar = look(); ui.look = null; if (!(await send('save_avatar', { avatar }, { done: 'Looking good', hope: (s) => { by('members', s.me)(s).avatar = avatar; } }))) { ui.look ??= avatar; render(); } },
  async buy(el) {
    const a = look();
    const box = el.getBoundingClientRect();
    for (const i of S.items.filter((x) => a[x.slot] === x.id && !owns(x))) if (!(await send('buy_item', { item: i.id, price: i.price }))) return;
    if (await send('save_avatar', { avatar: a }, { done: 'It’s yours' })) { ui.look = null; render(); confetti({ getBoundingClientRect: () => box }); }
  },
  theme: (el) => send('save_theme', { theme: el.dataset.t }, { hope: (s) => { by('members', s.me)(s).theme = el.dataset.t; } }),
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
  guide: (el) => guideSheet(el.dataset.v),
  async 'copy-link'() { const url = location.origin + location.pathname; try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { prompt('Copy this link', url); } },
  'alerts-later': () => { localStorage.setItem('alerts-later', '1'); render(); },
  'test-alert': () => send('test_alert', {}, { done: 'Sent. It can take a few seconds.' }),
  async start() {
    const missing = S.members.filter((m) => !m.joined).map((m) => m.name);
    if (!missing.length || await ask('Start without everyone?', `${missing.join(' and ')} ${missing.length > 1 ? 'haven’t' : 'hasn’t'} joined yet and won’t get chores this week.`, 'Start anyway')) send('start_rota', { url: location.origin + location.pathname }, { done: 'And we’re off!' });
  },
  invite: (el) => inviteSheet(member(el.dataset.id)),
  async 'reset-login'(el) { const m = member(el.dataset.id); if (await ask(`Reset ${m.name}’s sign-in?`, `This signs ${m.name} out and deletes their old sign-in. They keep their points and avatar, and make a new password with a fresh invite.`, 'Reset it') && await send('reset_login', { member: m.id })) inviteSheet(member(m.id)); },
  async copy(el) { try { await navigator.clipboard.writeText(el.dataset.v); toast('Copied'); } catch { toast('Couldn’t copy. Press and hold to select it.'); } },
  share: (el) => navigator.share({ title: 'Old Mill Chores', url: el.dataset.v }).catch(() => {}),
  async 'sign-out'() {
    await flush(true);
    if (waiting.length && !(await ask('Sign out now?', `${plural(waiting.length, 'change')} on this phone ${waiting.length === 1 ? 'hasn’t' : 'haven’t'} been sent yet. ${waiting.length === 1 ? 'It' : 'They'} will only send if you sign in here again.`, 'Sign out'))) return;
    localStorage.removeItem('alerts');
    if (alertsOn()) await rpc('remove_push', { endpoint: ui.endpoint }).catch(() => {}); // the next person here shouldn't get your alerts
    if (ui.endpoint) (await currentSub().catch(() => null))?.unsubscribe().catch(() => {});
    ui.endpoint = null; S = truth = null; waiting = []; ui.hoped.clear(); setWelcome(0); Object.assign(ui, { look: null, me: 'profile', shop: 'outfits', votes: {}, more: false, compose: false, filters: false, board: 'feed', filter: 'all', who: null, older: [], found: null, photos: null, reply: null, shot: null, newFrom: null, unfolded: new Set(), at: {} }); pics.clear(); netBar(); localStorage.removeItem('state'); await signOut(); location.hash = ''; boot(); },
  'auth-mode': () => { ui.authMode = ui.authMode === 'up' ? 'in' : 'up'; boot(); },
};
document.addEventListener('pointerdown', () => { touched = Date.now(); }, { passive: true });
document.addEventListener('focusin', (ev) => { if (ev.target.id === 'say') { ui.compose = true; ev.target.closest('form').classList.add('open'); } });
document.addEventListener('click', (ev) => {
  if (Date.now() < swallow || held) { ev.preventDefault(); held = false; return; } // the end of a swipe or a hold isn't a tap
  const person = ev.target.closest('.person');
  if (person && !person.classList.contains('hop')) { // first tap says hello, the next one opens the room
    person.classList.add('hop'); person.insertAdjacentHTML('beforeend', `<span class="bubble">${esc(person.dataset.hop)}</span>`);
    setTimeout(() => { person.classList.remove('hop'); $('.bubble', person)?.remove(); }, 1600);
    return;
  }
  const tab = ev.target.closest('#tabs a');
  if (tab) { ui.viaTab = true; if (tab.hasAttribute('aria-current')) scrollTo({ top: 0, behavior: still() ? 'auto' : 'smooth' }); }
  const el = ev.target.closest('[data-act]');
  pressed = el;
  if (el && !el.disabled && !el.hasAttribute('aria-busy')) ACT[el.dataset.act]?.(el, ev);
});

const val = (id) => $(`#${id}`).value.trim();
// Swipe a chore right to tick it or left to snooze it, and drag a sheet down to close it.
let swallow = 0, drag = null;
document.addEventListener('touchstart', (ev) => {
  drag = null;
  if (ev.touches.length > 1) return;
  const t = ev.touches[0], sheet = ev.target.closest('.sheet'), row = ev.target.closest('[data-swipe]');
  if (sheet && !ev.target.closest('input, textarea, select, .slots, .strip, .chart') && (sheet.scrollTop <= 0 || ev.target.closest('.sheet-top'))) drag = { kind: 'sheet', el: sheet };
  else if (row && !sheet && t.clientX > 24) drag = { kind: 'row', el: row }; // the very edge belongs to the phone's back gesture
  else if (!sheet && scrollY <= 0 && S && !answer && !$('#sheet-root .scrim')) drag = { kind: 'pull', el: $('#pull') };
  if (drag) Object.assign(drag, { x: t.clientX, y: t.clientY, at: Date.now(), go: false, d: 0 });
}, { passive: true });
document.addEventListener('touchmove', (ev) => {
  if (!drag) return;
  const t = ev.touches[0], dx = t.clientX - drag.x, dy = t.clientY - drag.y, along = drag.kind === 'row' ? dx : dy, across = drag.kind === 'row' ? dy : dx;
  if (!drag.go) {
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
    if (drag.kind === 'row' && scrollY <= 0 && dy > Math.abs(dx)) Object.assign(drag, { kind: 'pull', el: $('#pull') });
    else if (Math.abs(across) >= Math.abs(along) || (drag.kind !== 'row' && dy < 0) || !drag.el.isConnected || (drag.kind === 'pull' && scrollY > 0)) { drag = null; return; }
    drag.go = true; drag.el.classList.add('dragging');
  }
  if (ev.cancelable) ev.preventDefault();
  drag.d = drag.kind === 'pull' ? Math.min(90, Math.max(0, dy - 10) * 0.5) : drag.kind === 'sheet' ? Math.max(0, dy) : dx < 0 && drag.el.dataset.snooze === undefined ? dx / 6 : dx;
  drag.el.style.setProperty('--d', `${drag.d}px`);
  if (drag.kind === 'row') { drag.el.dataset.dir = drag.d > 0 ? 'done' : 'later'; drag.el.toggleAttribute('data-far', Math.abs(drag.d) > drag.el.offsetWidth * 0.35); }
}, { passive: false });
for (const type of ['touchend', 'touchcancel']) document.addEventListener(type, () => {
  const g = drag; drag = null;
  if (!g?.go) return;
  swallow = Date.now() + 350;
  g.el.classList.remove('dragging');
  if (g.kind === 'pull') return pulled(type === 'touchend' && g.d > 50);
  const far = g.kind === 'sheet' ? g.d > 110 || (g.d > 40 && g.d / (Date.now() - g.at) > 0.6) : g.el.hasAttribute('data-far');
  if (g.kind === 'sheet' && far && type === 'touchend') return closeSheet(); // carries on from where the finger let go
  g.el.style.setProperty('--d', '0px');
  if (type === 'touchcancel' || !far) return;
  const id = +g.el.dataset.swipe;
  if (g.d > 0) ACT.tick($('.tick', g.el)); else if (g.el.dataset.snooze !== undefined) send('snooze', { assignment: id, note: '' }, { done: 'Snoozed until tomorrow' });
});

async function pulled(go) {
  const el = $('#pull');
  if (go) {
    el.classList.add('going'); el.style.setProperty('--d', '50px'); navigator.vibrate?.(8);
    const soon = new Promise((r) => { setTimeout(r, 500); });
    try { await refresh(); } catch (err) { if (err instanceof SignedOut) boot(); else toast(err.message); }
    checkForUpdate();
    await soon;
  }
  el.classList.remove('going'); el.style.setProperty('--d', '0px');
}

// Press and hold something on the Board to pick a reaction.
let hold = null, held = false;
const letGo = () => { clearTimeout(hold?.timer); hold = null; };
document.addEventListener('pointerdown', (ev) => {
  letGo(); held = false;
  const row = ev.target.closest('[data-hold]');
  if (!row || ev.button || !ev.isPrimary || (ev.pointerType === 'mouse' && !ev.target.closest('.react'))) return; // a mouse is for selecting text
  hold = { x: ev.clientX, y: ev.clientY, timer: setTimeout(() => { hold = null; held = true; navigator.vibrate?.(20); reactSheet(+row.dataset.hold); }, 450) };
});
document.addEventListener('pointermove', (ev) => { if (hold && Math.hypot(ev.clientX - hold.x, ev.clientY - hold.y) > 10) letGo(); });
for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => { letGo(); if (held) setTimeout(() => { held = false; }, 400); });
document.addEventListener('scroll', letGo, { passive: true });
document.addEventListener('contextmenu', (ev) => { if ((hold || held) && ev.target.closest('[data-hold], .scrim')) ev.preventDefault(); });

// A tapped alert brings you to the right place: a tab, or one cover request.
async function openFrom(where) {
  const ask = where.match(/^ask-(\d+)$/), tab = ask ? 'home' : where;
  if (!S || !['board', 'rota', 'home'].includes(tab)) return;
  if (tab === 'board') ui.board = 'feed'; else ui.week = 0;
  closeSheet();
  window.history.replaceState(null, '', `#${tab}`);
  render();
  if (!ask) return poll();
  try { await refresh(); } catch { /* go by what's here */ }
  const q = S.requests.find((x) => x.id === +ask[1]);
  if (q && q.from !== S.me && job(q.assignment)) openSheet('Can you help?', askCard(q)); else toast('That one’s already sorted');
}
navigator.serviceWorker?.addEventListener('message', (ev) => {
  if (typeof ev.data?.open === 'string') openFrom(ev.data.open);
  if (ev.data?.updated) { ui.updated = true; freshen(); }
});

const FORM = {
  cant: (f, by) => { const args = { assignment: +f.dataset.id, note: val('why') }; return (by?.value ?? $('button', f).value) === 'snooze' ? send('snooze', args, { done: 'Snoozed until tomorrow' }) : send('ask_cover', args, { done: 'Asked. You’ll see on Home when someone takes it.' }); },
  goal: () => send('set_goal', { points: +val('g-points') }, { done: 'Changed' }),
  shop: async () => {
    const item = val('shop'), audience = audienceNow(), id = `new${Date.now()}`;
    if (!item) return;
    $('#shop').value = ''; $('#shop').focus();
    if (!(await send('add_shopping', { item, audience }, { keepSheet: true, key: id, hope: (s) => { s.shopping.push({ id, name: item, by: s.me, audience: [...new Set([...audience, s.me])], got: null }); } })) && $('#shop') && !$('#shop').value) $('#shop').value = item;
  },
  password: async (f) => {
    const btn = $('button', f);
    btn.disabled = true;
    try { await changePassword($('#p-old').value, $('#p-new').value); f.reset(); toast('Password changed'); }
    catch (err) { if (err instanceof SignedOut) boot(); else toast(err.message); } finally { btn.disabled = false; }
  },
  say: async () => {
    const body = val('say'), photo = ui.shot, reply = ui.reply;
    if (!body && !photo) return;
    const id = Date.now() * 1000, audience = reply ? postsBy(reply)[0]?.audience ?? [S.me] : audienceNow(), to = postsBy(reply)[0], had = new Set(truth.posts.map((p) => p.id));
    if (photo) pics.set(id, `data:image/jpeg;base64,${photo}`);
    Object.assign(ui, { compose: false, reply: null, shot: null }); $('#say').value = ''; $('#say').blur();
    const mine = (p) => p.member === S.me && p.kind === 'say' && p.body === body && !had.has(p.id);
    const ok = await send('say', { body, audience, reply_to: reply, photo }, { key: `say${id}`, hope: (s) => {
      if (!s.posts.some(mine)) s.posts.unshift({ id, member: s.me, audience: [...new Set([...audience, s.me])], kind: 'say', body, note: '', cheers: [], reacts: {}, at: new Date().toISOString(), photo: Boolean(photo), replyTo: reply, quote: to ? { member: to.member, body: to.body, photo: to.photo } : null, sending: true });
    } });
    if (ok && photo) { const real = S?.posts.find(mine); if (real) { pics.set(real.id, pics.get(id)); render(); } }
    pics.delete(id);
    if (ok || !S || !$('#say') || $('#say').value) return;
    Object.assign(ui, { compose: true, reply, shot: photo }); render(); $('#say').value = body; // nothing they wrote gets lost
  },
  away: () => { const from = val('a-from'), to = val('a-to'); if (to < from) return toast('The end date is before the start'); return send('add_away', { from_day: from, to_day: to, note: val('a-note'), ask: $('#a-ask').checked }, { done: (n) => (n ? `Saved. Asked for cover on ${plural(n, 'chore')}.` : 'Saved') }); },
  together: () => send('plan_cleanup', { on_day: val('t-day'), at_time: val('t-at'), mins: +val('t-mins') }, { done: 'Asked. You’re in already.' }),
  guests: () => send('add_guests', { on_day: val('g-on'), note: val('g-note') }, { done: (n) => (n ? `Saved. ${plural(n, 'chore')} moved up.` : 'Saved') }),
  chore: () => { const f = ui.form; return send('save_chore', { c: { id: f.id, emoji: f.emoji, room: f.room, people: f.people, points: f.points, name: val('c-name'), notes: val('c-notes'), steps: val('c-steps').split('\n'), times: +val('c-times'), everyWeeks: +val('c-every') || 1, everyDays: f.kind === 'repeat' && val('c-every')[0] === 'd' ? +val('c-every').slice(1) : null, nextOn: val('c-next') || null,
    supplies: val('c-supplies').split(','), thenText: val('c-then'), thenMins: val('c-then') ? +val('c-mins') : null, days: f.kind === 'repeat' && f.days.length ? f.days : null, onceOn: f.kind === 'once' ? val('c-once') || S.today : null } }, { done: f.id ? 'Saved' : 'Added to the rota' }); },
  room: () => send('add_room', { name: val('r-name'), emoji: val('r-emoji'), floor: +val('r-floor'), people: $$('[name="r-people"]:checked').map((x) => x.value) }, { done: 'Room added' }),
  signin: (f) => auth(f, () => signIn(val('email'), $('#password').value)),
  signup: (f) => auth(f, async () => { const code = ui.code = val('code'); await signUp(val('email'), $('#password').value); await rpc('join_home', { code }); setWelcome(1); }),
  join: (f) => auth(f, async () => { await rpc('join_home', { code: val('code') }); setWelcome(1); }),
};
document.addEventListener('submit', (ev) => { ev.preventDefault(); pressed = ev.submitter; FORM[ev.target.dataset.form]?.(ev.target, ev.submitter); });
document.addEventListener('change', async (ev) => {
  const t = ev.target, id = +t.dataset.id;
  if (t.dataset.step !== undefined) {
    const { step } = t.dataset, done = t.checked;
    if (!(await send('check_step', { assignment: id, step, done }, { keepSheet: true, key: `step${id}${step}`, hope: (s) => { const a = by('assignments', id)(s); a.checked = [...(a.checked ?? []).filter((x) => x !== step), ...(done ? [step] : [])]; } }))) t.checked = !done;
  }
  if (t.id === 'nudge-at' && t.value) { const at = t.value; send('set_nudge', { at_time: at }, { done: `Set for ${at}`, hope: (s) => { s.nudgeAt = at; } }); }
  if (t.dataset.shot !== undefined && t.files[0]) { try { ui.shot = await shrink(t.files[0]); t.value = ''; ui.compose = true; render(); } catch (err) { toast(err.message); } }
  if (t.dataset.pref !== undefined) savePrefs(t.dataset.pref, t);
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
  ['board', 'Board', 'M4 5h16v11H11l-5 4v-4H4z', boardView], ['shop', 'Shop', 'M5 8h14l1 12H4zM8.500 8V7a3.500 3.500 0 0 1 7 0v1', shopView],
  ['me', 'Me', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0', meView],
];
const currentTab = () => {
  if (location.hash === '#chores') { ui.me = 'chores'; window.history.replaceState(null, '', '#me'); } // where the list used to be
  if (location.hash.startsWith('#u-') && profileOf() !== S.me) return [location.hash.slice(1), '', '', personView];
  return TABS.find(([k]) => k === location.hash.slice(1)) ?? TABS[0];
};
let drawn = null, screen = null; // which tab, and which part of it
window.history.scrollRestoration = 'manual';
/** `moved`: something they did themselves, so rows glide to their new places. */
function render(moved) {
  if (!S) return;
  const step = welcomeStep(), [key, , , view] = currentTab();
  if (step) {
    const at = $$('.tour .slots').map((x) => x.scrollLeft);
    $('#top').hidden = $('#tabs').hidden = true; drawn = screen = null;
    $('#view').innerHTML = welcomeView(step);
    $$('.tour .slots').forEach((x, i) => { x.scrollLeft = at[i] ?? 0; });
    return;
  }
  const typing = $('#view').contains(document.activeElement) && document.activeElement.matches('textarea, input') ? document.activeElement : null;
  const focus = document.activeElement?.dataset ? { ...document.activeElement.dataset } : null;
  const caret = typing?.selectionStart;
  $('#top').hidden = $('#tabs').hidden = false;
  morph($('#top'), `<a class="brand" href="#home">Old Mill Chores</a><a class="me-link num" href="#me" data-act="profile" data-v="${S.me}" aria-label="${S.coins} coins. Your profile">${S.coins} coins ${face(S.me)}</a>`);
  if (key !== 'board') Object.assign(ui, { newFrom: null, reply: null, shot: null }); else if (ui.board === 'feed') markSeen();
  const badge = { home: S.startedOn ? othersAsks().length + myOffers().length + incoming().length : 0, board: S.unread, shop: S.boxes, me: unvoted().length ? '•' : 0 };
  morph($('#tabs'), TABS.map(([k, l, d]) => `<a href="#${k}" ${k === key ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>${l}${badge[k] === '•' ? '<b class="dot-badge"><span class="sr">Votes to cast</span></b>' : badge[k] ? `<b>${badge[k]}</b>` : ''}</a>`).join(''));
  const now = [key, key === 'board' && ui.board, key === 'shop' && ui.shop, key === 'me' && ui.me].join(), box = $('#view');
  if (screen === now) { const settle = moved === true ? glide(box) : null; morph(box, view()); settle?.(); }
  else {
    if (drawn && drawn !== key) ui.at[drawn] = scrollY;
    box.innerHTML = view(); fadeIn(box); screen = now;
  }
  $$('[data-pic]:not([src])').forEach((x) => watcher.observe(x));
  if (drawn !== key) {
    const back = ui.back?.key === key;
    scrollTo(0, back ? ui.back.y : ui.viaTab && !(key === 'board' && ui.newFrom != null) ? ui.at[key] ?? 0 : 0); // tabs open where you left them, unless there's something new
    if (back) ui.back = null;
    if (drawn) Object.assign(ui, { compose: false, past: false });
    drawn = key;
  }
  ui.viaTab = false;
  if (typing?.id && !typing.isConnected && $(`#${typing.id}`)) { const t = $(`#${typing.id}`); t.focus({ preventScroll: true }); if (caret != null) t.setSelectionRange(caret, caret); }
  else if (focus?.act && document.activeElement === document.body && !$('#sheet-root .sheet')) $$('#view [data-act]').find((b) => JSON.stringify({ ...b.dataset }) === JSON.stringify(focus))?.focus({ preventScroll: true });
  netBar();
}
window.addEventListener('hashchange', () => { if (S) { closeSheet(); render(); } else if (inviteFromUrl()) boot(); });

function outside(html) {
  S = truth = null; drawn = screen = null; closeSheet(); netBar();
  $('#top').hidden = $('#tabs').hidden = true;
  $('#view').innerHTML = html;
}
/** Opened without a connection on a later day than it was saved: move "today" on, so yesterday's list doesn't pass for today's. */
function sinceThen(state, at) {
  const n = at ? daysBetween(dayOf(at), dayOf(new Date())) : 0;
  if (!(n > 0)) return state;
  state.today = addDays(state.today, n);
  const week = addDays(state.week, Math.floor(daysBetween(state.week, state.today) / 7) * 7);
  if (week !== state.week) { for (const a of state.assignments) if (a.week < week && a.status === 'open') a.status = 'missed'; state.week = week; }
  return state;
}
async function boot() {
  if (inviteFromUrl() && !signedIn()) { ui.code = inviteFromUrl(); ui.authMode = ui.bootedUp ? ui.authMode : 'up'; ui.bootedUp = true; }
  if (!configured || !signedIn()) return outside(authView());
  try {
    const cached = !S && JSON.parse(localStorage.getItem('state') ?? 'null');
    if (cached) { truth = sinceThen(cached, localStorage.getItem('state-at')); loadWaiting(); show(); render(); }
  } catch { S = truth = null; ui.hoped.clear(); waiting = []; localStorage.removeItem('state'); }
  try { const first = !truth; await refresh(); if (first) { loadWaiting(); show(); render(); } flush(); syncAlerts(); if (/^#ask-\d+$/.test(location.hash)) openFrom(location.hash.slice(1)); }
  catch (err) {
    if (err instanceof SignedOut) { localStorage.removeItem('state'); return outside(authView()); }
    if (err.message === 'not_a_member') { localStorage.removeItem('state'); return outside(joinView()); }
    if (S) { if (err.offline) connected(false); else toast(err.message); }
    else outside(`<div class="welcome">${trio()}<h1>Can’t reach the house</h1><p class="section" style="margin-top:12px">${esc(err.message)}</p><button class="btn block" style="margin-top:16px" onclick="location.reload()">Try again</button></div>`);
  }
}
boot();
window.booted = true; // index.html starts over with a fresh copy if this never happens
checkForUpdate();
