// Things to put up in a room. Everything is drawn in the room's 100 × 90 scene, which can be wider than that on
// screen, so walls and floors run from -60 to 160. The floor starts at y = 78.
const xs = (from, to, step) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
const grid = (dx, dy, y0, y1, f) => xs(y0, y1, dy).map((y, j) => xs(-60, 160, dx).map((x, i) => f(x + (j % 2 ? dx / 2 : 0), y, i + j)).join('')).join('');
const wall = (k) => `<path fill="${k}" d="M-60 0h220v78H-60z"/>`, floor = (k) => `<path fill="${k}" d="M-60 78h220v12H-60z"/>`;
const dot = (x, y, q, k, more = '') => `<circle cx="${x}" cy="${y}" r="${q}" fill="${k}" ${more}/>`;
const box = (x, y, w, h, k, q = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${q}" fill="${k}"/>`;
const path = (d, k) => `<path d="${d}" fill="${k}"/>`;
const line = (d, k, w = 1.5) => `<path d="${d}" fill="none" stroke="${k}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const heart = (x, y, q, k) => path(`M${x} ${y + q}C${x - 2 * q} ${y - q * 0.4} ${x - q} ${y - 1.6 * q} ${x} ${y - 0.5 * q}C${x + q} ${y - 1.6 * q} ${x + 2 * q} ${y - q * 0.4} ${x} ${y + q}Z`, k);
const clover = (x, y, q, k) => line(`M${x} ${y}V${y + q * 1.8}`, k, 1) + dot(x - q * 0.7, y, q * 0.75, k) + dot(x + q * 0.7, y, q * 0.75, k) + dot(x, y - q, q * 0.75, k);
const sag = (step, f, y = 3, dip = 7) => xs(-60, 140, step).map((x, i) => f(x, y, i, step, dip)).join('');

export const DECOR = {
  wall: {
    candystripe: () => wall('#fbe3ea') + xs(-60, 150, 14).map((x) => box(x, 0, 7, 78, '#f4b6c8')).join(''),
    polka: () => wall('#cfe8e4') + grid(14, 11, 6, 76, (x, y) => dot(x, y, 2.4, '#fff')),
    panels: () => wall('#e9ddc8') + `<path fill="#b98a5e" d="M-60 40h220v38H-60z"/><path fill="#a0744a" d="M-60 38h220v4H-60z"/>` + line(xs(-60, 160, 12).map((x) => `M${x} 43V78`).join(''), '#a0744a'),
    bricks: () => wall('#c4705a') + line(xs(8, 72, 8).map((y, j) => `M-60 ${y}H160` + xs(-60, 150, 16).map((x) => `M${x + (j % 2 ? 8 : 0)} ${y - 8}V${y}`).join('')).join(''), '#dda08c', 1.2),
    daisies: () => wall('#bcd9f0') + grid(20, 15, 10, 74, (x, y) => [[0, -3], [2.9, -0.9], [1.8, 2.4], [-1.8, 2.4], [-2.9, -0.9]].map(([a, b]) => dot(x + a, y + b, 1.9, '#fff')).join('') + dot(x, y, 1.6, '#f2c14b')),
    leafy: () => wall('#dcebd0') + grid(18, 13, 6, 76, (x, y, i) => `<g transform="rotate(${i % 2 ? 35 : -35} ${x} ${y})"><ellipse cx="${x}" cy="${y}" rx="3" ry="7" fill="${i % 3 ? '#7fb77e' : '#4f9560'}"/>${line(`M${x} ${y - 5}V${y + 6}`, '#dcebd0', 0.8)}</g>`),
    cloudy: () => wall('#a9d3f0') + grid(34, 20, 12, 74, (x, y) => dot(x - 5, y, 4, '#fff') + dot(x, y - 2, 5, '#fff') + dot(x + 6, y, 4, '#fff') + box(x - 8, y, 17, 4, '#fff', 2)),
    starry: () => wall('#232a55') + grid(16, 11, 5, 76, (x, y, i) => dot(x + (i % 3) * 2, y, i % 4 ? 0.9 : 1.8, i % 5 ? '#fff' : '#ffe08a')) + dot(80, 18, 8, '#ffe9b0') + dot(84, 15, 7, '#232a55'),
    shamrocks: () => wall('#d8f0d6') + grid(18, 14, 8, 74, (x, y) => clover(x, y, 3, '#5fae74')),
  },
  floor: {
    carpet: () => floor('#e79ab4') + xs(-60, 158, 6).map((x, i) => dot(x, 81 + (i % 3) * 3, 0.8, '#f6c2d2')).join(''),
    parquet: () => floor('#c08a50') + line(xs(-60, 156, 8).map((x, i) => `M${x} ${i % 2 ? 90 : 78}L${x + 8} ${i % 2 ? 78 : 90}`).join('') + 'M-60 84H160', '#9a6a38', 1),
    checker: () => floor('#f7f4ec') + xs(-60, 150, 12).map((x) => box(x, 78, 6, 6, '#33343c') + box(x + 6, 84, 6, 6, '#33343c')).join(''),
    grass: () => floor('#6fbf5f') + line(xs(-60, 158, 4).map((x, i) => `M${x} 79L${x + 1} ${75 - (i % 3)}`).join(''), '#58a34b', 1.4) + xs(-52, 150, 26).map((x) => dot(x, 84, 1.4, '#fff')).join(''),
    marble: () => floor('#f3f2f0') + line(xs(-60, 150, 30).map((x) => `M${x} 79Q${x + 10} 83 ${x + 8} 90M${x + 14} 78Q${x + 18} 85 ${x + 27} 86`).join(''), '#c6c3bd', 1),
  },
  paint: { cream: () => '#f2e6cf', teal: () => '#2f8f88', blush: () => '#e89aae', mustard: () => '#d9a130', midnight: () => '#2c3a66' },
  picture: {
    clock: () => dot(82, 27, 8, '#33343c') + dot(82, 27, 6.4, '#fff') + line('M82 27V22.500M82 27 85 28.500', '#33343c'),
    landscape: () => box(71, 18, 22, 17, '#8a5829', 1) + box(73, 20, 18, 13, '#bfe0f2') + path('M73 33 79 24 83 29 86 26 91 33Z', '#6f8fa8') + dot(87, 23, 1.8, '#ffd166'),
    mirror: () => dot(82, 27, 9, '#d9a130') + dot(82, 27, 7.2, '#dff1f6') + line('M78 28 83 22M81 31 87 24', '#fff'),
    catportrait: () => box(73, 16, 18, 21, '#5b3a8a', 1) + box(75, 18, 14, 17, '#f3dfb8') + path('M78 30V22L80.500 24.500H83.500L86 22V30Q82 34 78 30Z', '#f0a04b') + dot(80.5, 27.5, 0.8, '#33343c') + dot(83.5, 27.5, 0.8, '#33343c') + path('M75 35Q82 30 89 35Z', '#4a86d8'),
    neonsign: () => heart(82, 26, 7.5, 'rgba(255,79,140,.25)') + `<path d="M82 33C70 25 76 16 82 23C88 16 94 25 82 33Z" fill="none" stroke="#ff4f8c" stroke-width="2"/><path d="M82 33C70 25 76 16 82 23C88 16 94 25 82 33Z" fill="none" stroke="#ffd3e2" stroke-width=".8"/>`,
    goldframe: () => box(70, 14, 24, 25, '#d9a130', 2) + box(72, 16, 20, 21, '#f2c14b', 1) + box(74, 18, 16, 17, '#3d4a3a') + dot(82, 25, 4, '#f2c096') + path('M76 35Q82 27 88 35Z', '#7a2e3a') + path('M78 24Q82 17 86 24Q82 21 78 24Z', '#4d3222') + line('M80.500 27Q82 28 83.500 27', '#3a2a2a', 0.7),
    treasuremap: () => path('M71 18 78 16 85 18 93 16V34L85 36 78 34 71 36Z', '#ecd3a0') + `<path d="M74 31Q78 22 82 27T88 22" fill="none" stroke="#a8703a" stroke-width="1.200" stroke-dasharray="2 1.500"/>` + line('M87 19.500 90 22.500M90 19.500 87 22.500', '#d63d3a', 1.3),
  },
  corner: {
    cactuspot: () => box(85, 58, 7, 18, '#4f9b5a', 3.5) + line('M81 70V65M81 69H86M96 66V61M96 65H91', '#4f9b5a', 3.4) + path('M82 74H95L93 85H84Z', '#d0713f') + dot(88.5, 57.5, 2, '#ff7ab0'),
    monstera: () => line('M88 78V56M88 70 80 60M88 66 96 57M88 62 86 50', '#3f7a4b', 1.6) + [[79, 58, 7, -40], [97, 55, 7, 40], [86, 47, 7.5, -5]].map(([x, y, q, a]) => `<g transform="rotate(${a} ${x} ${y})"><ellipse cx="${x}" cy="${y}" rx="${q * 0.8}" ry="${q}" fill="#4f9b5a"/>${line(`M${x} ${y - q + 1}V${y + q}M${x - q * 0.8} ${y}H${x - 2}M${x + q * 0.8} ${y - 2}H${x + 2}`, '#dff0d8', 1)}</g>`).join('') + path('M81 74H95L93 86H83Z', '#f5efe4'),
    lamp: () => `<path d="M82 47 76 78H100L95 47Z" fill="#ffe9a8" opacity=".35"/>` + line('M88.500 46V84', '#6b5a4a', 2) + box(82, 83, 13, 3, '#6b5a4a', 1.5) + path('M83 34H94L98 47H79Z', '#f2c14b'),
    balloons: () => line('M88 84 82 50M88 84 94 46M88 84 88 38', '#8a8f98', 0.8) + [[81, 44, '#e4574c'], [96, 40, '#4a86d8'], [88, 31, '#f2c14b']].map(([x, y, k]) => `<ellipse cx="${x}" cy="${y}" rx="6" ry="7.500" fill="${k}"/>` + dot(x - 2, y - 3, 1.3, 'rgba(255,255,255,.7)')).join('') + box(85, 82, 6, 4, '#6b5a4a', 1),
    guitarstand: () => line('M82 86 88 72 95 86', '#33343c', 1.8) + line('M89 60 91 34', '#6b4a2c', 3) + dot(88, 74, 7, '#d0713f') + dot(89, 64, 5, '#d0713f') + dot(88.4, 71, 2, '#33343c') + box(88.6, 30, 5, 5, '#33343c', 1),
    arcade: () => path('M78 86V46L82 40H98V86Z', '#7b3fc4') + box(81, 43, 14, 5, '#ffd166', 1) + box(81, 50, 14, 11, '#10142a', 1) + dot(85, 55, 1.2, '#6fe08a') + dot(90, 57, 1.2, '#ff6fb5') + path('M79 64H98V69H77Z', '#33343c') + dot(83, 66, 1.4, '#e4574c') + dot(88, 66, 1.4, '#f2c14b') + dot(93, 66, 1.4, '#6fd3f0'),
    deckchair: () => line('M80 86 95 58M96 86 80 62M79 80H97', '#a8703a', 2.2) + path('M94 57 98 59 88 82 80 80Z', '#fff') + path('M95.500 57.500 97 58.500 86 81.500 83 81Z', '#e4574c'),
    scratchpost: () => box(80, 82, 18, 4, '#8d6cc9', 2) + box(86, 52, 6, 30, '#d9b98a') + line('M86 57H92M86 62H92M86 67H92M86 72H92M86 77H92', '#b8935f', 1) + box(80, 48, 18, 4, '#8d6cc9', 2) + path('M83 48V41L85 43H89L91 41V48Z', '#4b4f5c') + line('M91 47Q97 47 96 54', '#4b4f5c', 2),
    xmastree: () => box(86, 78, 5, 8, '#8a5829') + path('M88.500 34 98 52H93L101 66H95L103 80H74L82 66H76L84 52H79Z', '#2f8a4e') + [[84, 58, '#e4574c'], [93, 60, '#ffd166'], [82, 74, '#6fd3f0'], [90, 71, '#ff8fd8'], [97, 76, '#e4574c'], [88, 47, '#ffd166']].map(([x, y, k]) => dot(x, y, 1.7, k)).join('') + path('M88.500 28 90 32 94 32 91 34.500 92 38.500 88.500 36 85 38.500 86 34.500 83 32 87 32Z', '#ffd84a'),
  },
  rug: {
    roundrug: () => `<ellipse cx="48" cy="84" rx="30" ry="4.500" fill="#e4574c"/><ellipse cx="48" cy="84" rx="22" ry="3" fill="#fbe3a8"/><ellipse cx="48" cy="84" rx="12" ry="1.700" fill="#e4574c"/>`,
    stripyrug: () => path('M20 81H78L84 88H14Z', '#f5efe4') + ['#4a86d8', '#e4574c', '#4a86d8', '#e4574c'].map((k, i) => path(`M${26 + i * 14} 81h6l${0.6 + i * 0.4} 7h-7z`, k)).join(''),
    sheepskin: () => [[26, 84, 6], [36, 83, 7], [48, 84, 7], [60, 83, 7], [70, 84, 6]].map(([x, y, q]) => `<ellipse cx="${x}" cy="${y}" rx="${q * 1.3}" ry="4" fill="#fffaf0"/>`).join('') + line('M30 84h4M44 85h5M58 84h4', '#e2d8c4', 1),
    rainbowrug: () => ['#e4574c', '#f08a3c', '#ffd166', '#5fae74', '#4a86d8', '#8d6cc9'].map((k, i) => `<path d="M${12 + i * 5} 89A${36 - i * 5} ${11 - i * 1.5} 0 0 1 ${84 - i * 5} 89Z" fill="${k}"/>`).join(''),
    bunnyrug: () => `<ellipse cx="50" cy="85" rx="22" ry="4" fill="#fff"/><ellipse cx="22" cy="82" rx="9" ry="1.800" fill="#fff"/><ellipse cx="22" cy="87" rx="9" ry="1.800" fill="#fff"/><ellipse cx="22" cy="82" rx="6" ry=".8" fill="#f7a8bf"/><ellipse cx="22" cy="87" rx="6" ry=".8" fill="#f7a8bf"/>` + dot(38, 84, 1, '#33343c') + dot(38, 87, 1, '#33343c') + dot(72, 85, 3, '#fbd3e0'),
  },
  ceiling: {
    bunting: () => sag(50, (x, y, i, w, d) => line(`M${x} ${y}Q${x + w / 2} ${y + d * 1.6} ${x + w} ${y}`, '#8a8f98', 0.8) + [0.1, 0.3, 0.5, 0.7, 0.9].map((t, j) => { const bx = x + w * t, by = y + d * 3.2 * t * (1 - t); return path(`M${bx - 3.6} ${by}h7.200l-3.600 7z`, ['#e4574c', '#f2c14b', '#5fae74', '#4a86d8', '#ea8fb2'][(i + j) % 5]); }).join('')),
    festoon: () => sag(40, (x, y, i, w, d) => line(`M${x} ${y}Q${x + w / 2} ${y + d * 1.6} ${x + w} ${y}`, '#33343c', 0.8) + [0.15, 0.38, 0.62, 0.85].map((t) => { const bx = x + w * t, by = y + d * 3.2 * t * (1 - t) + 2; return dot(bx, by, 3.8, 'rgba(255,214,110,.35)') + dot(bx, by, 1.8, '#ffd84a'); }).join('')),
    lanterns: () => [[-34, 14, '#ea8fb2'], [16, 18, '#f08a3c'], [66, 11, '#ffd166'], [92, 17, '#8fd0e6'], [134, 13, '#ea8fb2']].map(([x, y, k]) => line(`M${x} 0V${y - 6}`, '#8a8f98', 0.8) + `<ellipse cx="${x}" cy="${y}" rx="7.500" ry="6.500" fill="${k}"/>` + line(`M${x - 6.5} ${y - 2.5}Q${x} ${y - 1} ${x + 6.5} ${y - 2.5}M${x - 7} ${y + 1.5}Q${x} ${y + 3.500} ${x + 7} ${y + 1.5}`, 'rgba(255,255,255,.7)', 0.8)).join(''),
    hangingplants: () => [[-30, 10], [20, 14], [84, 11], [126, 14]].map(([x, y]) => line(`M${x - 5} ${y}L${x} 0L${x + 5} ${y}`, '#b98a5e', 0.8) + line(`M${x - 4} ${y}Q${x - 9} ${y + 8} ${x - 7} ${y + 16}M${x + 4} ${y}Q${x + 9} ${y + 6} ${x + 7} ${y + 12}M${x} ${y}Q${x + 2} ${y + 10} ${x - 1} ${y + 19}`, '#5fae74', 2.4) + path(`M${x - 6} ${y - 1}h12l-2 6h-8z`, '#f5efe4')).join(''),
    chandelier: () => line('M50 0V8M36 14Q50 24 64 14M42 14Q50 20 58 14', '#d9a130', 1.6) + dot(50, 10, 2.6, '#d9a130') + [36, 43, 57, 64].map((x) => box(x - 1, 8, 2, 6, '#fff6e3') + `<ellipse cx="${x}" cy="6" rx="1.500" ry="2.400" fill="#ffc94a"/>`).join('') + [38, 44, 50, 56, 62].map((x, i) => dot(x, 20 + (2 - Math.abs(i - 2)) * 1.8, 1.4, '#bfe6f2')).join(''),
    discoball: () => line('M66 0V7', '#8a8f98', 1) + dot(66, 15, 8.5, '#c9d2de') + line('M58 12H74M57.500 16H74.500M59 20H73M62 7.500Q59 15 62 22.500M70 7.500Q73 15 70 22.500M66 6.500V23.500', '#8f9cb0', 0.7) + [[20, 30, '#ff8fd8'], [40, 44, '#6fd3f0'], [88, 36, '#ffe08a'], [80, 58, '#8dff9a'], [12, 54, '#c9a0f0'], [54, 34, '#ffe08a'], [-24, 40, '#6fd3f0'], [122, 46, '#ff8fd8']].map(([x, y, k]) => `<ellipse cx="${x}" cy="${y}" rx="3.500" ry="2.400" fill="${k}" opacity=".75"/>`).join('') + dot(63, 12, 1.5, '#fff'),
    heartline: () => sag(50, (x, y, i, w, d) => line(`M${x} ${y}Q${x + w / 2} ${y + d * 1.6} ${x + w} ${y}`, '#c9707f', 0.8) + [0.1, 0.3, 0.5, 0.7, 0.9].map((t, j) => heart(x + w * t, y + d * 3.2 * t * (1 - t) + 2.5, 3, j % 2 ? '#ff9ec4' : '#e4476a')).join('')),
    planets: () => [[-26, 12, 4, '#8fd0e6'], [14, 20, 3.5, '#e4574c'], [40, 12, 5, '#4a86d8'], [66, 20, 6, '#f2c078'], [90, 11, 3.5, '#c9a0f0'], [126, 16, 5, '#f08a3c']].map(([x, y, q, k]) => line(`M${x} 0V${y - q}`, '#8a8f98', 0.7) + dot(x, y, q, k) + (q === 6 ? line(`M${x - 9} ${y + 2}Q${x} ${y + 5} ${x + 9} ${y - 2}`, '#fff2d6', 1.4) : dot(x - q / 3, y - q / 3, q / 4, 'rgba(255,255,255,.6)'))).join(''),
    cobwebs: () => line('M100 26Q90 10 74 0M100 16Q93 7 84 0M100 0 78 14M100 0 88 24M0 26Q10 10 26 0M0 16Q7 7 16 0M0 0 22 14M0 0 12 24', '#fff', 1) + line('M70 0V20', '#fff', 0.7) + dot(70, 22, 3, '#33343c') + line('M67 21 63 19M67 23 63 25M73 21 77 19M73 23 77 25', '#33343c', 0.9),
  },
};
export const DECOR_SLOTS = [['wall', 'Walls'], ['floor', 'Floor'], ['paint', 'Furniture'], ['picture', 'Pictures'], ['corner', 'Corner'], ['rug', 'Rugs'], ['ceiling', 'Ceiling']];
export const drawn = (slot, id) => (Object.hasOwn(DECOR, slot) && Object.hasOwn(DECOR[slot], id ?? '') ? DECOR[slot][id]() : '');
