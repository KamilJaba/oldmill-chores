// Badges, mystery boxes, the takeaway bar and photos: the bits that don't need to know about the app's state.
import { esc } from './util.js';

export const TIERS = ['Normal', 'Shiny', 'Gold', 'Prismatic'];
export const TIER_ODDS = ['80%', '15%', '4%', '1%'];
export const RARITIES = [
  { name: 'Common', colour: '#4b84e8', odds: 55 }, { name: 'Uncommon', colour: '#8a55e6', odds: 25 }, { name: 'Rare', colour: '#d63fc0', odds: 13 },
  { name: 'Epic', colour: '#e3413b', odds: 5 }, { name: 'Legendary', colour: '#b07a00', odds: 2 },
];
export const FOODS = [['pizza', '🍕', 'Pizza'], ['chinese', '🥡', 'Chinese'], ['indian', '🍛', 'Indian'], ['chipper', '🍟', 'Chipper'], ['burger', '🍔', 'Burgers'],
  ['mexican', '🌯', 'Burritos'], ['thai', '🍜', 'Thai'], ['sushi', '🍣', 'Sushi'], ['kebab', '🥙', 'Kebab'], ['wings', '🍗', 'Wings']];

// Starting points for "Suggest one" in the chore form.
export const CHECKLISTS = {
  '🗑': ['Tie up and take out the bag', 'New bag in', 'Wipe the lid'], '♻': ['Rinse anything sticky', 'Flatten the boxes', 'Take it all out'],
  '🧽': ['Clear everything off', 'Wipe the counters', 'Wipe the hob and splashback', 'Rinse out the sink'], '🪣': ['Sweep first', 'Mop, corners too', 'Empty and rinse the bucket'],
  '🧊': ['Bin what’s gone off', 'Wipe the shelves', 'Check the drawers'], '🔥': ['Take out the racks', 'Spray and leave it', 'Wipe it down', 'Do the microwave'],
  '🛋': ['Cups and plates to the kitchen', 'Fold the blankets', 'Fix the cushions', 'Clear the table'], '🧹': ['Pick things up off the floor', 'Do the edges', 'Get under the furniture', 'Empty the hoover'],
  '🪶': ['Shelves', 'Telly and stand', 'Window sills'], '👟': ['Line up the shoes', 'Hang up the coats', 'Sweep the floor'],
  '🚿': ['Tiles and screen', 'Bath or tray', 'Taps', 'Clear the plughole'], '🚽': ['Inside the bowl', 'Seat and outside', 'Sink and taps', 'Mirror'],
  '🛏': ['Strip the bed', 'Wash the sheets', 'Fresh ones on'], '🧺': ['Wash', 'Dry', 'Fold and put away'], '🍽': ['Wash', 'Dry', 'Put away', 'Wipe the sink'],
};
export const bare = (emoji) => String(emoji).replace(/\uFE0F/g, '');

export const medal = (b, tier, { size = '', locked = false } = {}) => `<span class="medal t${tier} ${size} ${locked ? 'locked' : ''}" aria-hidden="true"><i></i><span>${esc(b.emoji)}</span></span>`;

/** A pizza that fills in slice by slice. */
export function pizza(share) {
  const n = 8, on = Math.floor(Math.min(1, share) * n + 1e-6), at = (deg, q) => `${(50 + q * Math.sin(deg / 57.2958)).toFixed(1)} ${(50 - q * Math.cos(deg / 57.2958)).toFixed(1)}`;
  return `<svg class="pizza" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48" fill="var(--surface-2)"/>${[...Array(n).keys()].map((i) => {
    const a = i * 45 + 2, b = a + 41, m = (a + b) / 2;
    if (i >= on) return `<path d="M${at(m, 3)}L${at(a, 42)}A42 42 0 0 1 ${at(b, 42)}Z" fill="var(--bg)" stroke="var(--line)" stroke-width="1.500" stroke-dasharray="3 3"/>`;
    const [p, q, r] = [at(m - 9, 31), at(m + 9, 25), at(m - 2, 15)].map((x) => x.split(' '));
    return `<path d="M${at(m, 3)}L${at(a, 44)}A44 44 0 0 1 ${at(b, 44)}Z" fill="#c98a45"/><path d="M${at(m, 4)}L${at(a + 1, 38)}A38 38 0 0 1 ${at(b - 1, 38)}Z" fill="#f7cf62"/>${[p, q, r].map(([x, y], k) => `<circle cx="${x}" cy="${y}" r="${k === 2 ? 2.4 : 3.8}" fill="${k === 2 ? '#5fae74' : '#d6453b'}"/>`).join('')}`;
  }).join('')}</svg>`;
}

export const crate = () => `<svg class="crate" viewBox="0 0 120 100" aria-hidden="true"><ellipse cx="60" cy="92" rx="48" ry="6" opacity=".15"/><path d="M14 42H106V84Q106 90 100 90H20Q14 90 14 84Z" fill="#6440b0"/><path d="M14 42H106V54H14Z" fill="#4a2e8a"/><path d="M10 26Q10 20 16 20H104Q110 20 110 26V44H10Z" fill="#8a63dc"/><path d="M50 20H70V90H50Z" fill="#f2c14b"/><path d="M44 36H76V60Q76 64 72 64H48Q44 64 44 60Z" fill="#ffe08a"/><path d="M60 42q-7 0-7 6h4q0-2.500 3-2.500t3 2q0 1.500-2.500 3-2.500 1.500-2.500 4h4q0-1.500 2.500-3 2.500-1.500 2.500-4.500 0-5-7-5z" fill="#6b4400"/><circle cx="60" cy="59.500" r="2.300" fill="#6b4400"/><path d="M60 20C44 20 34 14 38 7S56 6 60 20C64 6 78 0 82 7S76 20 60 20Z" fill="#f2c14b"/></svg>`;

/** Shrinks a photo on the phone, which also strips where it was taken. Returns base64 JPEG. */
export async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((yes, no) => { const i = new Image(); i.onload = () => yes(i); i.onerror = () => no(new Error('That photo didn’t open. Try another one.')); i.src = url; });
    for (const [max, q] of [[900, 0.72], [760, 0.6], [560, 0.5]]) {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = Object.assign(document.createElement('canvas'), { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
      const g = cv.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height);
      const data = cv.toDataURL('image/jpeg', q).split(',')[1];
      if (data.length < 380_000) return data;
    }
    throw new Error('That photo is too big. Try another one.');
  } finally { URL.revokeObjectURL(url); }
}

const REEL = 48, WIN = 42;
/** Which items fly past: random, using the real odds. The server has already decided what's at WIN. */
export function reelItems(items, won) {
  const pool = items.filter((i) => i.price > 0);
  return Array.from({ length: REEL }, (_, n) => {
    if (n === WIN) return won;
    let x = Math.random() * 100;
    const tier = RARITIES.findIndex((r) => (x -= r.odds) < 0);
    const same = pool.filter((i) => i.rarity === tier);
    return (same.length ? same : pool)[Math.floor(Math.random() * (same.length || pool.length))];
  });
}
/** Spins the reel and resolves when it stops. Tap to skip. */
export async function spin(reel) {
  const tile = reel.children[WIN], window_ = reel.parentElement;
  const stop = -(tile.offsetLeft + tile.offsetWidth * (0.2 + Math.random() * 0.6) - window_.clientWidth / 2);
  const settle = -(tile.offsetLeft + tile.offsetWidth / 2 - window_.clientWidth / 2);
  reel.style.transform = `translateX(${settle}px)`;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const go = async (frames, opts) => { const a = reel.animate(frames, opts); const skip = () => a.finish(); window_.addEventListener('click', skip, { once: true }); await Promise.race([a.finished.catch(() => {}), new Promise((r) => setTimeout(r, opts.duration + 400))]); };
  await go([{ transform: 'translateX(0)' }, { transform: `translateX(${stop}px)` }], { duration: 6200, easing: 'cubic-bezier(.08,.75,.12,1)' });
  await go([{ transform: `translateX(${stop}px)` }, { transform: `translateX(${settle}px)` }], { duration: 260, easing: 'ease-out' });
}
