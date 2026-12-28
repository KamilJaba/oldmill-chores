// The cutaway of the apartment. Rooms get grubbier as their chores go overdue, and whoever has
// something to do there today is standing in it.
import { avatarOf, avatarSvg } from './avatar.js';
import { esc, plural } from './util.js';

const WALLS = { hall: ['#f3dfb8', '#c98f55'], caleb: ['#bfe0cf', '#8d6a4b'], sitting: ['#f4c9b4', '#a8703a'], kitchen: ['#cfe3f2', '#e9e4da'], landing: ['#e6dcf5', '#b98a5e'], bathroom: ['#bfe6e6', '#f3f6f7'], bedroom: ['#f7ccd9', '#b98a5e'] };
const SPARE = [['#e8e2c4', '#a8703a'], ['#d6dcf2', '#8d6a4b'], ['#f0d3e6', '#b98a5e']];
const FURNITURE = {
  hall: '<rect x="30" y="22" width="34" height="58" rx="2" fill="#2f7a5a"/><rect x="35" y="28" width="24" height="18" rx="2" fill="#a9dcec"/><circle cx="58" cy="54" r="2.200" fill="#f2c14b"/><rect x="26" y="78" width="42" height="4" rx="2" fill="#8a5829"/>',
  caleb: '<rect x="12" y="46" width="60" height="5" rx="2" fill="#8a5829"/><path d="M17 51v29M67 51v29" stroke="#8a5829" stroke-width="4"/><rect x="26" y="22" width="32" height="20" rx="3" fill="#2e2f36"/><rect x="29" y="25" width="26" height="14" fill="#6fd0a4"/><path d="M42 42v4" stroke="#2e2f36" stroke-width="4"/>',
  sitting: '<rect x="18" y="12" width="26" height="18" rx="2" fill="#fff6e3"/><circle cx="31" cy="21" r="5" fill="#f2c14b"/><rect x="10" y="48" width="66" height="22" rx="8" fill="#3f8f7a"/><rect x="6" y="56" width="14" height="22" rx="6" fill="#347a68"/><rect x="66" y="56" width="14" height="22" rx="6" fill="#347a68"/><rect x="18" y="62" width="50" height="14" rx="4" fill="#4fa38d"/>',
  kitchen: '<rect x="10" y="10" width="34" height="22" rx="2" fill="#fff"/><path d="M27 10v22" stroke="#d5dbe0" stroke-width="2"/><rect x="8" y="48" width="66" height="5" rx="1" fill="#6b5a4a"/><rect x="10" y="53" width="32" height="27" fill="#fff"/><rect x="42" y="53" width="30" height="27" fill="#d5dbe0"/><rect x="47" y="60" width="20" height="14" rx="2" fill="#3b4048"/><path d="M50 47h14" stroke="#2e2f36" stroke-width="3"/><rect x="51" y="37" width="13" height="9" rx="2" fill="#e4574c"/>',
  landing: '<path d="M8 80h12V68h12V56h12V44h12V32h12V80z" fill="#a8703a"/><path d="M10 58 66 12" stroke="#6b4a2c" stroke-width="4" stroke-linecap="round"/><path d="M14 68V56M38 46V36M62 30V16" stroke="#6b4a2c" stroke-width="3"/>',
  bathroom: '<circle cx="24" cy="24" r="11" fill="#fff"/><circle cx="24" cy="24" r="8" fill="#dff3f8"/><path d="M12 56h62q0 20-14 20H26Q12 76 12 56z" fill="#fff"/><rect x="8" y="52" width="70" height="6" rx="3" fill="#e4eaee"/><path d="M66 52V34h-9" fill="none" stroke="#9aa6ae" stroke-width="4" stroke-linecap="round"/><circle cx="30" cy="49" r="5" fill="#fff" opacity=".9"/><circle cx="39" cy="46" r="6" fill="#fff" opacity=".9"/><circle cx="48" cy="50" r="4" fill="#fff" opacity=".9"/>',
  bedroom: '<rect x="24" y="8" width="26" height="20" rx="2" fill="#8fc6ea"/><path d="M37 8v20M24 18h26" stroke="#fff" stroke-width="2"/><rect x="8" y="38" width="6" height="42" rx="3" fill="#8a5829"/><rect x="12" y="56" width="66" height="18" rx="4" fill="#fff"/><path d="M34 54h40q5 0 5 6v14H34z" fill="#8d6cc9"/><rect x="15" y="50" width="18" height="10" rx="4" fill="#fff" stroke="#e6dcf5"/><path d="M76 74v7" stroke="#8a5829" stroke-width="4"/>',
};
const GRIME = {
  clean: '<g fill="#fff"><path d="M84 14l2.500 6 6 2.500-6 2.500-2.500 6-2.500-6-6-2.500 6-2.500z"/><path d="M12 34l1.700 4 4 1.700-4 1.700-1.700 4-1.700-4-4-1.700 4-1.700z"/></g>',
  ok: '',
  grubby: '<g fill="#6d5a3a" opacity=".5"><ellipse cx="70" cy="84" rx="15" ry="3"/><circle cx="84" cy="30" r="4"/><circle cx="88" cy="38" r="2.500"/></g><path d="M22 82q3-9 9-3 6-3 6 4z" fill="#b9a47c"/>',
  grim: '<g fill="#5d4c2f" opacity=".55"><ellipse cx="62" cy="84" rx="26" ry="4"/><circle cx="82" cy="24" r="6"/><circle cx="88" cy="36" r="4"/><circle cx="12" cy="40" r="5"/><circle cx="20" cy="50" r="3"/></g><path d="M14 84q3-15 12-7 9-6 12 7z" fill="#a08c62"/><path d="M0 0q16 2 20 18M0 10q9 1 13 9M8 0q3 12-8 20" fill="none" stroke="#fff" stroke-width="1.300" opacity=".85"/><g fill="#2e2f36"><circle cx="30" cy="62" r="1.500"/><circle cx="38" cy="56" r="1.500"/><circle cx="24" cy="54" r="1.500"/></g>',
};
export const MOOD = { clean: 'Sparkling', ok: 'Fine for now', grubby: 'Getting grubby', grim: 'Grim' };

export function roomMood(jobs, today) {
  const late = jobs.filter((a) => a.status === 'open' && a.due < today).length;
  if (late >= 2) return 'grim';
  if (late) return 'grubby';
  return jobs.some((a) => a.status === 'done') && !jobs.some((a) => a.status === 'open' && a.due <= today) ? 'clean' : 'ok';
}

export function house(s, jobsIn, memberOf) {
  const floors = [1, 0].map((f) => s.rooms.filter((r) => r.floor === f)).filter((rs) => rs.length);
  const room = (r, i) => {
    const jobs = jobsIn(r.id);
    const mood = s.startedOn ? roomMood(jobs, s.today) : 'ok';
    const due = jobs.filter((a) => a.status === 'open' && a.due <= s.today);
    const people = [...new Set(due.map((a) => a.assignee))];
    const [wall, floor] = WALLS[r.id] ?? SPARE[i % SPARE.length];
    return `<button class="room mood-${mood}" data-act="room" data-id="${esc(r.id)}" aria-label="${esc(r.name)}: ${MOOD[mood]}${due.length ? `, ${plural(due.length, 'chore')} to do` : ''}">
      <svg class="scene" viewBox="0 0 100 90" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><path fill="${wall}" d="M-60 0h220v90H-60z"/><path fill="${floor}" d="M-60 78h220v12H-60z"/>${FURNITURE[r.id] ?? ''}${GRIME[mood]}</svg>
      ${FURNITURE[r.id] ? '' : `<span class="room-emoji">${esc(r.emoji)}</span>`}
      <span class="room-people">${people.map((p) => avatarSvg(avatarOf(memberOf(p)), { view: 'body' })).join('')}</span>
      <span class="room-name">${esc(r.name)}</span>${due.length ? `<b class="room-count">${due.length}</b>` : ''}
    </button>`;
  };
  return `<section class="house" aria-label="The apartment"><svg class="roof" viewBox="0 0 400 46" preserveAspectRatio="none" aria-hidden="true"><path d="M0 46 34 8H366L400 46Z" fill="var(--roof)"/><path d="M20 24H380M8 37H392" stroke="#000" stroke-opacity=".1" stroke-width="3"/></svg>
    <div class="floors">${floors.map((rs) => `<div class="floor">${rs.map(room).join('')}</div>`).join('')}</div></section>`;
}
