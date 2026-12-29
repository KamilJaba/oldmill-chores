// The cutaway of the apartment. Rooms get grubbier as their chores go overdue, and whoever has
// something to do there today is standing in it.
import { avatarOf, avatarSvg } from './avatar.js';
import { drawn } from './decor.js';
import { daysBetween, esc, plural } from './util.js';

const WALLS = { hall: ['#f3dfb8', '#c98f55'], study: ['#bfe0cf', '#8d6a4b'], sitting: ['#f4c9b4', '#a8703a'], kitchen: ['#cfe3f2', '#e9e4da'], landing: ['#e6dcf5', '#b98a5e'], bathroom: ['#bfe6e6', '#f3f6f7'], bedroom: ['#f7ccd9', '#b98a5e'] };
const SPARE = [['#e8e2c4', '#a8703a'], ['#d6dcf2', '#8d6a4b'], ['#f0d3e6', '#b98a5e']];
// {a}, {b} and {c} are the main piece's colour, a darker one and a lighter one, so it can be repainted.
const FURNITURE = {
  hall: '<rect x="30" y="22" width="34" height="58" rx="2" fill="{a}"/><rect x="35" y="28" width="24" height="18" rx="2" fill="#a9dcec"/><circle cx="58" cy="54" r="2.200" fill="#f2c14b"/><rect x="26" y="78" width="42" height="4" rx="2" fill="#8a5829"/>',
  study: '<rect x="12" y="46" width="60" height="5" rx="2" fill="{a}"/><path d="M17 51v29M67 51v29" stroke="{a}" stroke-width="4"/><rect x="26" y="22" width="32" height="20" rx="3" fill="#2e2f36"/><rect x="29" y="25" width="26" height="14" fill="#6fd0a4"/><path d="M42 42v4" stroke="#2e2f36" stroke-width="4"/>',
  sitting: '<rect x="18" y="12" width="26" height="18" rx="2" fill="#fff6e3"/><circle cx="31" cy="21" r="5" fill="#f2c14b"/><rect x="10" y="48" width="66" height="22" rx="8" fill="{a}"/><rect x="6" y="56" width="14" height="22" rx="6" fill="{b}"/><rect x="66" y="56" width="14" height="22" rx="6" fill="{b}"/><rect x="18" y="62" width="50" height="14" rx="4" fill="{c}"/>',
  kitchen: '<rect x="10" y="10" width="34" height="22" rx="2" fill="{a}"/><path d="M27 10v22" stroke="{b}" stroke-width="2"/><rect x="8" y="48" width="66" height="5" rx="1" fill="#6b5a4a"/><rect x="10" y="53" width="32" height="27" fill="{a}"/><rect x="42" y="53" width="30" height="27" fill="#d5dbe0"/><rect x="47" y="60" width="20" height="14" rx="2" fill="#3b4048"/><path d="M50 47h14" stroke="#2e2f36" stroke-width="3"/><rect x="51" y="37" width="13" height="9" rx="2" fill="#e4574c"/>',
  landing: '<path d="M8 80h12V68h12V56h12V44h12V32h12V80z" fill="{a}"/><path d="M10 58 66 12" stroke="#6b4a2c" stroke-width="4" stroke-linecap="round"/><path d="M14 68V56M38 46V36M62 30V16" stroke="#6b4a2c" stroke-width="3"/>',
  bathroom: '<circle cx="24" cy="24" r="11" fill="#fff"/><circle cx="24" cy="24" r="8" fill="#dff3f8"/><path d="M12 56h62q0 20-14 20H26Q12 76 12 56z" fill="{a}"/><rect x="8" y="52" width="70" height="6" rx="3" fill="#e4eaee"/><path d="M66 52V34h-9" fill="none" stroke="#9aa6ae" stroke-width="4" stroke-linecap="round"/><circle cx="30" cy="49" r="5" fill="#fff" opacity=".9"/><circle cx="39" cy="46" r="6" fill="#fff" opacity=".9"/><circle cx="48" cy="50" r="4" fill="#fff" opacity=".9"/>',
  bedroom: '<rect x="24" y="8" width="26" height="20" rx="2" fill="#8fc6ea"/><path d="M37 8v20M24 18h26" stroke="#fff" stroke-width="2"/><rect x="8" y="38" width="6" height="42" rx="3" fill="#8a5829"/><rect x="12" y="56" width="66" height="18" rx="4" fill="#fff"/><path d="M34 54h40q5 0 5 6v14H34z" fill="{a}"/><rect x="15" y="50" width="18" height="10" rx="4" fill="#fff" stroke="#e6dcf5"/><path d="M76 74v7" stroke="#8a5829" stroke-width="4"/>',
};
const PAINT = { hall: '#2f7a5a', study: '#8a5829', sitting: '#3f8f7a', kitchen: '#ffffff', landing: '#a8703a', bathroom: '#ffffff', bedroom: '#8d6cc9' };
const shade = (hex, k) => '#' + [1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k)).toString(16).padStart(2, '0')).join('');
const furniture = (id, paint) => { const a = paint || PAINT[id]; return (FURNITURE[id] ?? '').replace(/\{a\}/g, a).replace(/\{b\}/g, shade(a, 0.86)).replace(/\{c\}/g, shade(a, 1.15)); };
// Someone's own room gets a desk, whatever it's called.
const art = (r) => (!Object.hasOwn(FURNITURE, r.id) && r.people?.length === 1 ? 'study' : r.id);
export const canPaint = (r) => Object.hasOwn(FURNITURE, art(r));

const SPARKLE = '<g fill="#fff"><path d="M84 14l2.500 6 6 2.500-6 2.500-2.500 6-2.500-6-6-2.500 6-2.500z"/><path d="M12 34l1.700 4 4 1.700-4 1.700-1.700 4-1.700-4-4-1.700 4-1.700z"/></g>';
const FLIES = '<g class="flies" fill="#2e2f36"><circle cx="30" cy="42" r="1.500"/><circle cx="40" cy="36" r="1.500"/><circle cx="62" cy="44" r="1.500"/><circle cx="54" cy="34" r="1.300"/></g>';
// What each kind of chore leaves behind when nobody does it, drawn around (0, 0) on the floor.
const cup = (x, k) => `<path d="M${x} -7h6l-1 7h-4z" fill="${k}"/><path d="M${x + 6} -5q3 0 2.500 2.500t-3 1.500" fill="none" stroke="${k}"/>`;
const MESS = {
  '🗑': '<path d="M-10 0C-14 -14 -8 -18 -2 -18S10 -14 8 0Z" fill="#3a3d47"/><path d="M-4 -17-2 -22 1 -17Z" fill="#3a3d47"/><path d="M8 -1h9l-2 -5-3 2-3-3z" fill="#d9a35c"/><path d="M-9 -8q4 3 3 7" stroke="#5a5e6c" fill="none"/>',
  '♻': '<path d="M-10 0v-9q0-2 1-3v-3h3v3q1 1 1 3v9z" fill="#7cc4e8"/><path d="M-3 0v-10h6v10z" fill="#e4574c"/><path d="M-3 -7h6v3h-6z" fill="#fff"/><path d="M6 0h12v-3q0-1.500-2-2h-8q-2 .5-2 2z" fill="#9adbb2"/><path d="M-20 0h8v-5h-8z" fill="#c9ccd4"/>',
  '🍾': '<path d="M-10 0v-10l2-3v-5h3v5l2 3v10z" fill="#3f7a4b"/><path d="M0 0v-9h7v9z" fill="#cfe6ea"/><path d="M0 -10h7v2H0z" fill="#d9a130"/><path d="M10 0h15l3-1.500v-3L25 -6H10z" fill="#5fae74"/>',
  '🧽': '<g><ellipse cx="0" cy="-1.500" rx="11" ry="2.200" fill="#fff"/><ellipse cx="1" cy="-4.500" rx="9.500" ry="2" fill="#e8ecf1"/><ellipse cx="-1" cy="-7.500" rx="8" ry="1.900" fill="#fff"/><path d="M-6 -9q6-3 11 0z" fill="#a85a3a"/></g>' + cup(12, '#8d6cc9'),
  '🍽': '<ellipse cx="0" cy="-1.500" rx="11" ry="2.200" fill="#fff"/><ellipse cx="1" cy="-4.500" rx="9.500" ry="2" fill="#e8ecf1"/><ellipse cx="-1" cy="-7.500" rx="8" ry="1.900" fill="#fff"/>',
  '🪣': '<ellipse cx="0" cy="0" rx="17" ry="3" fill="#8a6a45" opacity=".6"/><ellipse cx="10" cy="3" rx="8" ry="1.800" fill="#8a6a45" opacity=".5"/><g fill="#6b5030" opacity=".75"><ellipse cx="-9" cy="-1" rx="2.600" ry="1.300"/><ellipse cx="-3" cy="1" rx="2.600" ry="1.300"/><ellipse cx="4" cy="-1" rx="2.600" ry="1.300"/></g>',
  '🧊': '<path d="M-9 0v-12h10v12z" fill="#f5efe4"/><path d="M-9 -12l5-4 5 4z" fill="#cfe0ea"/><path d="M4 0q-2-8 5-8t6 8z" fill="#8fae4a"/><path d="M-5 -19q-3-3 0-6t0-6M3 -18q-3-3 0-6t0-6" fill="none" stroke="#9ab84c" stroke-width="1.600"/>',
  '🔥': '<ellipse cx="0" cy="0" rx="13" ry="2.600" fill="#3a2a20" opacity=".7"/><path d="M-6 -4q-4-5 0-9t0-9M4 -4q-4-5 0-9t0-9" fill="none" stroke="#8a8f98" stroke-width="2.200" opacity=".6"/>',
  '🛋': '<path d="M-14 0q0-7 8-6t10 0q5 1 4 6z" fill="#d98a5a"/>' + cup(10, '#fff') + '<path d="M-22 0l4-7 5 7z" fill="#f2c14b"/>',
  '🧹': '<g fill="#9a948a"><circle cx="-6" cy="-3" r="4"/><circle cx="0" cy="-4" r="5"/><circle cx="6" cy="-2.500" r="3.500"/><circle cx="17" cy="-2" r="2.600"/><circle cx="-18" cy="-1.800" r="2.200"/></g><g fill="#33343c"><circle cx="-1.500" cy="-5" r=".8"/><circle cx="2" cy="-5" r=".8"/></g>',
  '🪶': '<g fill="#a9a49c" opacity=".85"><ellipse cx="0" cy="-1.500" rx="12" ry="2.600"/><circle cx="-5" cy="-3.500" r="2.600"/><circle cx="4" cy="-3.500" r="3"/></g>',
  '👟': '<path d="M-14 0v-5q4 0 6 2t7 1v2z" fill="#e4574c"/><path d="M3 -1l2-5q4 1 5 4l6 1-1 3z" fill="#4a86d8"/><path d="M-3 1v-4q3 0 5 2l5 .5v1.500z" fill="#5fae74"/>',
  '🚿': '<ellipse cx="0" cy="0" rx="18" ry="2.800" fill="#7fc4de" opacity=".75"/><g fill="#5f7a4a" opacity=".65"><circle cx="-10" cy="-3" r="2"/><circle cx="-6" cy="-5" r="1.500"/><circle cx="12" cy="-3" r="2.200"/></g><path d="M-2 -4q3-3 6 0t6-1" fill="none" stroke="#4d3222"/>',
  '🚽': '<circle cx="-4" cy="-4" r="4.500" fill="#fff" stroke="#d5dbe0"/><circle cx="-4" cy="-4" r="1.500" fill="#c8a878"/><path d="M0 -1q8-3 12 1t12-1v2H0z" fill="#fff"/>',
  '🛏': '<path d="M-14 0q-2-7 6-7 2-5 8-3t8 3q8 1 5 7z" fill="#fff"/><path d="M-8 -2q5-4 9-1t8-1" fill="none" stroke="#cfc6de" stroke-width="1.500"/>',
  '🧺': '<path d="M-15 0q0-9 9-9 4-7 11-3 9 2 9 12z" fill="#7f9ed6"/><path d="M-12 0q1-6 8-5l2 5z" fill="#e4574c"/><path d="M4 0q-1-7 6-7t5 7z" fill="#f2c14b"/><path d="M-3 -8q4-2 8 0" stroke="#5a78ae" fill="none" stroke-width="1.400"/>',
};
const PLAIN = '<ellipse cx="0" cy="0" rx="13" ry="2.600" fill="#6d5a3a" opacity=".6"/><path d="M-7 0q2-8 8-3 6-3 7 3z" fill="#b9a47c"/>';
const SPOTS = [[24, 86], [74, 87], [50, 88], [10, 84], [90, 85]];
/** One pile per overdue chore, and each grows the longer it's left. */
const mess = (jobs, today) => jobs.filter((a) => a.status === 'open' && a.due < today).slice(0, 5).map((a, i) => {
  const k = (0.85 + Math.min(4, daysBetween(a.due, today)) * 0.15).toFixed(2), [x, y] = SPOTS[i];
  return `<g transform="translate(${x} ${y}) scale(${k})">${MESS[a.emoji.replace(/\uFE0F/g, '')] ?? PLAIN}</g>`;
}).join('');export const MOOD = { clean: 'Sparkling', ok: 'Fine for now', grubby: 'Getting grubby', grim: 'Grim' };

export function roomMood(jobs, today, flagged) {
  const late = jobs.filter((a) => a.status === 'open' && a.due < today).length + (flagged ? 1 : 0);
  if (late >= 2) return 'grim';
  if (late) return 'grubby';
  return jobs.some((a) => a.status === 'done') && !jobs.some((a) => a.status === 'open' && a.due <= today) ? 'clean' : 'ok';
}

/** The room itself: paint, furniture, decorations, and whatever's been left lying about. */
export function scene(r, { decor = r.decor ?? {}, mood = 'ok', jobs = [], today = '', spare = 0 } = {}) {
  const [wall, floor] = WALLS[art(r)] ?? SPARE[spare % SPARE.length], d = (slot) => drawn(slot, decor[slot]);
  return `<svg class="scene" viewBox="0 0 100 90" aria-hidden="true">${d('wall') || `<path fill="${wall}" d="M-60 0h220v90H-60z"/>`}${d('floor') || `<path fill="${floor}" d="M-60 78h220v12H-60z"/>`}${d('ceiling')}${d('picture')}${furniture(art(r), d('paint'))}${d('rug')}${d('corner')}${mess(jobs, today)}${mood === 'grim' ? FLIES : mood === 'clean' ? SPARKLE : ''}</svg>`;
}

/** Someone with nothing left to do: on the sofa, under a blanket. */
export const resting = (r, look) => `<div class="resting" aria-hidden="true">${scene({ ...r, id: 'sitting', decor: r.id === 'sitting' ? r.decor : {} }, { mood: 'clean' })}<div class="sitter">${avatarSvg({ ...look, eyes: 'happy', held: 'none' }, { view: 'body' })}</div>
  <svg class="blanket" viewBox="0 0 100 90"><path d="M22 66q4-9 21-9t21 9l3 13q-24 5-48 0z" fill="#e9785f"/><path d="M29 60l-3 20M43 57v24M57 60l3 20M21 71q22 5 45 0" fill="none" stroke="#fff" stroke-width="1.800" opacity=".55"/></svg></div>`;

export function house(s, jobsIn, memberOf, shine) {
  const floors = [1, 0].map((f) => s.rooms.filter((r) => r.floor === f)).filter((rs) => rs.length);
  const room = (r, i) => {
    const jobs = jobsIn(r.id);
    const mood = s.startedOn ? roomMood(jobs, s.today, r.dirty) : 'ok';
    const due = jobs.filter((a) => a.status === 'open' && a.due <= s.today);
    const people = [...new Set(due.map((a) => a.assignee))];
    return `<button class="room mood-${mood} ${shine === r.id ? 'shine' : ''}" data-act="room" data-id="${esc(r.id)}" aria-label="${esc(r.name)}: ${MOOD[mood]}${due.length ? `, ${plural(due.length, 'chore')} to do` : ''}">
      ${scene(r, { mood, jobs: jobs.map((a) => ({ ...a, emoji: s.chores.find((c) => c.id === a.chore).emoji })), today: s.today, spare: i })}
      ${FURNITURE[art(r)] ? '' : `<span class="room-emoji">${esc(r.emoji)}</span>`}
      <span class="room-people">${people.map((p) => { const next = due.find((a) => a.assignee === p), c = s.chores.find((x) => x.id === next.chore); return `<span class="person" data-hop="${esc(p === s.me ? `${c.emoji} Me next!` : `${c.emoji} On it soon`)}">${avatarSvg(avatarOf(memberOf(p)), { view: 'body' })}</span>`; }).join('')}</span>
      <span class="room-name">${esc(r.name)}</span>${due.length ? `<b class="room-count">${due.length}</b>` : ''}
    </button>`;
  };
  return `<section class="house" aria-label="The apartment"><svg class="roof" viewBox="0 0 400 46" preserveAspectRatio="none" aria-hidden="true"><path d="M0 46 34 8H366L400 46Z" fill="var(--roof)"/><path d="M20 24H380M8 37H392" stroke="#000" stroke-opacity=".1" stroke-width="3"/></svg>
    <div class="floors">${floors.map((rs) => `<div class="floor">${rs.map(room).join('')}</div>`).join('')}</div></section>`;
}
