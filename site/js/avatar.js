// Avatars, drawn as layered SVG on a 200×240 canvas. Head centre (100, 82).
// Every value from the server is looked up in these tables, never written into the markup.

export const SKIN = ['#ffe0c7', '#f7cba6', '#e8ac7f', '#cf8d5e', '#a8693f', '#7c4a2c', '#57321f'];
export const HAIR_COLOURS = ['#2b211d', '#4d3222', '#7a4b2a', '#a8703a', '#dcae5c', '#f3dc9b', '#b5482a', '#9a9aa3', '#e58bb0', '#5d7fd6', '#58a77e'];
export const COLOURS = ['#e4574c', '#f08a3c', '#f2c14b', '#5fae74', '#2f8f88', '#4a86d8', '#33406b', '#8d6cc9', '#ea8fb2', '#f5efe4', '#8a8f98', '#2e2f36'];
export const BG_COLOURS = ['#cfe6f5', '#d9ecd2', '#fbe3a8', '#f9d0da', '#ddd3f3', '#f6cdb3', '#d5d9de', '#31456b'];

export const HAIR = ['short', 'crop', 'curls', 'afro', 'bob', 'long', 'wavy', 'bun', 'ponytail', 'plaits', 'quiff', 'bald'];
export const EYES = ['dots', 'lashes', 'happy', 'sleepy', 'wink', 'wide'];
export const MOUTHS = ['smile', 'grin', 'smirk', 'tongue', 'calm', 'ooh'];
export const EXTRAS = ['none', 'blush', 'freckles', 'stubble', 'beard', 'moustache'];

export const DEFAULTS = {
  kamil: { skin: '1', hair: 'short', hairColour: '1', eyes: 'dots', mouth: 'smile', extra: 'none', top: 'tee', topColour: '6', bottom: 'jeans', bottomColour: '5', shoes: 'trainers', bg: 'plain', bgColour: '0' },
  chloe: { skin: '1', hair: 'long', hairColour: '2', eyes: 'lashes', mouth: 'smile', extra: 'blush', top: 'stripes', topColour: '8', bottom: 'jeans', bottomColour: '6', shoes: 'trainers', bg: 'plain', bgColour: '3' },
  caleb: { skin: '1', hair: 'crop', hairColour: '3', eyes: 'dots', mouth: 'grin', extra: 'none', top: 'tee', topColour: '3', bottom: 'shorts', bottomColour: '10', shoes: 'trainers', bg: 'plain', bgColour: '1' },
};
export const avatarOf = (member) => ({ ...(DEFAULTS[member.id] ?? DEFAULTS.kamil), ...(member.avatar ?? {}) });

const pick = (list, i, d = 0) => list[Number(i)] ?? list[d];
const INK = '#3a2a2a';
const shade = (hex, k) => '#' + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, '0')).join('');
const p = (d, fill, more = '') => `<path d="${d}" fill="${fill}" ${more}/>`;
const line = (d, w = 3, c = INK) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const c = (x, y, r, fill, more = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${more}/>`;
const e = (x, y, rx, ry, fill, more = '') => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" ${more}/>`;
const r = (x, y, w, h, rx, fill, more = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" ${more}/>`;

// ── Hair: `back` sits behind the head, `front` on top; `up` is dropped under hats that cover the head.
const CAP = 'M57 86C50 46 74 32 101 32S151 47 143 86C141 74 137 67 130 61 112 66 88 65 72 59 63 67 59 76 57 86Z';
const HAIR_ART = {
  bald: () => ({}),
  crop: (h) => ({ front: p('M58 78C54 48 76 36 100 36S146 48 142 78C138 64 128 55 100 55S62 64 58 78Z', h) }),
  short: (h) => ({ front: p('M57 84C48 46 74 31 104 32 134 32 151 52 143 84 140 72 135 66 128 60 118 66 104 62 98 56 92 66 76 68 68 64 61 70 59 76 57 84Z', h) }),
  quiff: (h) => ({ front: p('M58 82C54 66 58 56 64 52 60 34 84 22 110 26 134 28 146 42 141 56 145 64 144 74 142 82 139 70 134 64 128 60 108 62 84 62 70 58 63 64 60 72 58 82Z', h), }),
  curls: (h) => ({ front: [[62, 66, 13], [70, 50, 15], [87, 40, 15], [106, 38, 15], [124, 44, 15], [137, 58, 14], [141, 74, 9], [59, 78, 9], [84, 54, 11], [104, 54, 12], [122, 57, 10]].map(([x, y, q]) => c(x, y, q, h)).join('') }),
  afro: (h) => ({ up: c(100, 66, 58, h), front: p(CAP, h) }),
  bob: (h) => ({ back: p('M54 78C48 40 76 28 100 28S152 40 146 78L148 112C148 120 134 122 126 118H74C66 122 52 120 52 112Z', h), front: p('M57 84C52 46 76 32 100 32S148 46 143 84C142 74 140 70 137 66H63C60 70 58 74 57 84Z', h) }),
  long: (h) => ({ back: p('M54 78C48 40 76 28 100 28S152 40 146 78C146 110 150 134 146 156 138 164 124 160 118 156H82C76 160 62 164 54 156 50 134 54 110 54 78Z', h), front: p('M57 88C50 46 76 32 100 32S150 46 143 88C141 70 126 62 104 50 92 64 66 68 57 88Z', h) }),
  wavy: (h) => ({ back: p('M54 74C50 40 76 28 100 28S150 40 146 74C156 88 144 98 152 112 158 126 146 134 146 144 132 152 122 146 116 140H84C78 146 68 152 54 144 54 134 42 126 48 112 56 98 44 88 54 74Z', h), front: p('M57 88C50 46 74 32 100 32S150 46 143 88C140 72 130 64 120 56 108 66 78 64 57 88Z', h) }),
  bun: (h) => ({ up: c(100, 26, 17, h) + line('M88 22Q100 14 112 24', 2, shade(h, 0.8)), front: p(CAP, h) }),
  ponytail: (h) => ({ back: p('M128 44C160 36 172 62 164 88 160 106 166 116 158 126 146 122 142 100 142 84Z', h), front: p(CAP, h) }),
  plaits: (h) => ({ back: [58, 142].map((x) => c(x, 108, 9, h) + c(x - Math.sign(100 - x) * 2, 122, 9, h) + c(x - Math.sign(100 - x) * 3, 136, 8, h) + r(x - Math.sign(100 - x) * 3 - 5, 142, 10, 5, 2, '#e4574c') + c(x - Math.sign(100 - x) * 3, 151, 6, h)).join(''), front: p('M57 90C50 46 76 32 100 32S150 46 143 90C140 70 122 62 100 48 78 62 60 70 57 90Z', h) }),
};

const EYE_ART = {
  dots: () => c(84, 88, 4.5, INK) + c(116, 88, 4.5, INK) + c(85.5, 86.5, 1.4, '#fff') + c(117.5, 86.5, 1.4, '#fff'),
  wide: () => [84, 116].map((x) => c(x, 88, 8, '#fff') + c(x, 88, 4.6, INK) + c(x + 1.6, 86.4, 1.5, '#fff')).join(''),
  lashes: () => EYE_ART.dots() + line('M78 84 74 81M80 81 77 77M122 84 126 81M120 81 123 77', 2.2),
  happy: () => line('M77 90Q84 81 91 90M109 90Q116 81 123 90'),
  sleepy: () => line('M77 87Q84 93 91 87M109 87Q116 93 123 87'),
  wink: () => c(84, 88, 4.5, INK) + c(85.5, 86.5, 1.4, '#fff') + line('M109 89Q116 82 123 89'),
};
const MOUTH_ART = {
  smile: () => line('M88 102Q100 112 112 102'),
  grin: () => p('M86 101H114Q112 115 100 115T86 101Z', '#7d2f36') + p('M88 101H112V105H88Z', '#fff'),
  smirk: () => line('M92 106Q104 108 113 101'),
  tongue: () => line('M88 102Q100 110 112 102') + p('M99 107H110Q111 117 104.500 117T99 107Z', '#ef7f8d'),
  calm: () => line('M91 105H109'),
  ooh: () => e(100, 106, 5, 6, '#7d2f36'),
};
const EXTRA_ART = {
  none: () => '',
  blush: () => e(73, 99, 7, 4.5, '#ef7f8d', 'opacity=".45"') + e(127, 99, 7, 4.5, '#ef7f8d', 'opacity=".45"'),
  freckles: (h, s) => [[72, 97], [78, 100], [74, 103], [122, 100], [128, 97], [126, 103]].map(([x, y]) => c(x, y, 1.6, shade(s, 0.72))).join(''),
  stubble: (h) => p('M62 94C64 116 80 124 100 124S136 116 138 94C132 104 122 97 100 97S68 104 62 94Z', h, 'opacity=".22"'),
  beard: (h) => p('M59 86C58 118 78 132 100 132S142 118 141 86C136 102 124 97 112 96H88C76 97 64 102 59 86Z', h),
  moustache: (h) => p('M100 97C92 92 82 95 78 103 88 106 96 104 100 101 104 104 112 106 122 103 118 95 108 92 100 97Z', h),
};

// ── Clothes. Tops return { back, body, sleeve (colour), long (sleeve length), over }.
const TORSO = 'M76 126Q100 134 124 126 136 128 138 140L134 184Q100 190 66 184L62 140Q64 128 76 126Z';
const TOPS = {
  tee: (k) => ({ body: p(TORSO, k) + line('M88 128Q100 137 112 128', 2.5, shade(k, 0.82)), sleeve: k }),
  stripes: (k) => ({ body: p(TORSO, '#fbf6ec') + [142, 156, 170].map((y) => p(`M${63 + (y - 142) * 0.08} ${y}Q100 ${y + 6} ${137 - (y - 142) * 0.08} ${y}V${y + 6}Q100 ${y + 12} ${63 + (y - 142) * 0.08} ${y + 6}Z`, k)).join(''), sleeve: '#fbf6ec', long: true, cuff: k }),
  hoodie: (k) => ({ back: e(100, 124, 36, 14, shade(k, 0.8)), body: p(TORSO, k) + p('M78 162H122L128 182H72Z', shade(k, 0.88)) + p('M80 126Q100 144 120 126 112 136 100 137T80 126Z', shade(k, 0.72)) + line('M93 136V150M107 136V150', 2.4, '#fff'), sleeve: k, long: true }),
  jumper: (k) => ({ body: p(TORSO, k) + r(86, 122, 28, 10, 5, shade(k, 0.85)) + p('M66 178Q100 185 134 178V184Q100 190 66 184Z', shade(k, 0.82)) + p('M100 170C84 158 86 146 94 146 98 146 100 150 100 150S102 146 106 146C114 146 116 158 100 170Z', '#fff'), sleeve: k, long: true, cuff: shade(k, 0.82) }),
  dress: (k) => ({ over: p('M76 126Q100 136 124 126L132 132 126 158 146 206Q100 216 54 206L74 158 68 132Z', k) + p('M74 156Q100 162 126 156V162Q100 168 74 162Z', '#fff', 'opacity=".85"') + [[78, 178], [98, 184], [120, 178], [70, 196], [90, 200], [110, 198], [130, 196], [92, 144], [110, 146]].map(([x, y]) => c(x, y, 2.8, '#fff', 'opacity=".85"')).join(''), sleeve: null }),
  dungarees: (k) => ({ body: p(TORSO, '#fbf6ec'), over: p('M80 146H120V168H136L134 188H66L64 168H80Z', k) + line('M83 148 78 129M117 148 122 129', 6, k) + c(84, 150, 2.8, '#f2c14b') + c(116, 150, 2.8, '#f2c14b') + r(91, 154, 18, 13, 3, shade(k, 0.85)), legs: k, sleeve: '#fbf6ec' }),
  jersey: (k) => ({ body: p(TORSO, k) + p('M64 152Q100 160 136 152V166Q100 174 64.500 166Z', '#fff') + p('M88 127 100 141 112 127 106 126 100 132 94 126Z', '#fff'), sleeve: k, cuff: '#fff' }),
  raincoat: () => ({ back: e(100, 122, 38, 16, '#d9a312'), body: p('M76 126Q100 134 124 126 138 128 140 142L142 196Q100 204 58 196L60 142Q62 128 76 126Z', '#f6c22e') + line('M100 132V199', 2.4, '#d9a312') + c(107, 148, 3, '#fff') + c(107, 166, 3, '#fff') + c(107, 184, 3, '#fff'), sleeve: '#f6c22e', long: true, tall: true }),
  tux: () => ({ body: p(TORSO, '#24252d') + p('M86 127 100 172 114 127Q100 133 86 127Z', '#fff') + p('M86 127 78 136 100 176 88 142ZM114 127 122 136 100 176 112 142Z', '#3b3d49') + p('M100 136 89 130V143ZM100 136 111 130V143Z', '#e4574c') + c(100, 152, 1.8, '#24252d') + c(100, 160, 1.8, '#24252d'), sleeve: '#24252d', long: true, cuff: '#fff' }),
  robe: (k) => ({ body: p('M76 126Q100 134 124 126 138 128 140 142L144 206Q100 214 56 206L60 142Q62 128 76 126Z', k) + p('M84 126 104 168 100 176 74 130ZM116 126 100 160 106 172 126 130Z', '#fff', 'opacity=".9"') + p('M61 166Q100 174 140 166V175Q100 183 60 175Z', shade(k, 0.75)) + line('M94 176 88 194M100 177 102 196', 4, shade(k, 0.75)), sleeve: k, long: true, cuff: '#fff', tall: true }),
  cape: (k) => ({ back: p('M72 126C52 150 44 190 38 214 62 206 78 218 100 210 122 218 138 206 162 214 156 190 148 150 128 126Z', '#d63d3a'), body: p(TORSO, k) + p('M100 142 114 148Q113 164 100 171 87 164 86 148Z', '#f2c14b') + p('M103 147 93 158H100L97 167 107 155H100Z', '#d63d3a'), sleeve: k, long: true }),
};
const leg = (x, y2, col, w = 18) => r(x - w / 2, 176, w, y2 - 176, 6, col);
const BOTTOMS = {
  jeans: (k) => leg(86, 220, k) + leg(114, 220, k) + r(68, 176, 64, 16, 6, k) + line('M100 184V194', 2, shade(k, 0.8)),
  shorts: (k) => leg(86, 201, k, 25) + leg(114, 201, k, 25) + r(68, 176, 64, 15, 6, k),
  joggers: (k) => leg(86, 214, k, 22) + leg(114, 214, k, 22) + r(68, 176, 64, 16, 6, k) + r(77, 211, 18, 7, 3, shade(k, 0.8)) + r(105, 211, 18, 7, 3, shade(k, 0.8)),
  pjs: (k) => leg(86, 220, k, 24) + leg(114, 220, k, 24) + r(68, 176, 64, 16, 6, k) + [[82, 196], [91, 206], [81, 214], [110, 197], [119, 207], [109, 215]].map(([x, y]) => c(x, y, 2.4, '#fff')).join(''),
  skirt: (k) => p('M70 176H130L142 206Q100 214 58 206Z', k) + line('M84 182 78 207M100 182V210M116 182 122 207', 2, shade(k, 0.84)),
  tutu: (k) => e(100, 194, 50, 11, k, 'opacity=".55"') + e(100, 189, 46, 10, k, 'opacity=".7"') + e(100, 184, 38, 9, k),
};
const SHOES = {
  trainers: () => [80, 120].map((x, i) => p(`M${x - 13 + i * 2} 230V222Q${x - 12} 214 ${x} 214T${x + 12} 224V230Z`, '#fff') + r(x - 13, 227, 26, 5, 2.5, '#c9ccd4') + line(`M${x - 4} 219H${x + 5}`, 2, '#e4574c')).join(''),
  slippers: () => [80, 120].map((x) => e(x, 225, 16, 9, '#f3a7c0') + [-9, -3, 3, 9].map((d) => c(x + d, 219, 5, '#fbd3e0')).join('')).join(''),
  wellies: () => [84, 116].map((x, i) => r(x - 11, 198, 21, 30, 4, '#3f8f5b') + e(x + (i ? 4 : -5), 226, 15, 7, '#3f8f5b') + r(x - 12, 198, 23, 6, 3, '#2f7046')).join(''),
  boots: () => [84, 116].map((x, i) => r(x - 11, 204, 21, 24, 4, '#4a3329') + e(x + (i ? 4 : -5), 224, 15, 8, '#4a3329') + r(x - 17 + (i ? 7 : 0), 227, 28, 6, 2, '#1f1714') + line(`M${x - 5} 211H${x + 5}M${x - 5} 217H${x + 5}`, 2, '#e9d8b4')).join(''),
  skates: () => [82, 118].map((x) => r(x - 11, 202, 21, 18, 4, '#fff') + p(`M${x - 12} 224V216H${x + 13}V224Z`, '#fff') + r(x - 13, 221, 27, 4, 2, '#e4574c') + c(x - 8, 229, 4.5, '#f2c14b') + c(x + 9, 229, 4.5, '#f2c14b')).join(''),
};
const COVERS = ['cap', 'beanie', 'bucket', 'shower', 'chef', 'cowboy'];
const HATS = {
  party: () => p('M80 42 104 -2 124 40Q102 48 80 42Z', '#8d6cc9') + line('M86 31 119 28M92 20 113 16', 4, '#f2c14b') + c(104, 0, 7, '#f08a3c'),
  cap: () => p('M55 62C54 34 76 24 100 24S146 34 145 62Q100 50 55 62Z', '#4a86d8') + p('M96 55C124 50 158 58 170 68 160 74 118 70 96 64Z', '#33659f') + c(100, 25, 4, '#33659f'),
  beanie: () => p('M55 58C54 28 78 18 100 18S146 28 145 58Z', '#e4574c') + r(52, 52, 96, 15, 7, '#bd4038') + c(100, 14, 10, '#fff'),
  bucket: () => p('M66 26Q100 16 134 26L142 54H58Z', '#5fae74') + p('M58 50Q100 42 142 50L158 70Q100 54 42 70Z', '#4b9160'),
  shower: () => p('M50 60C44 24 74 10 100 10S156 24 150 60Q100 72 50 60Z', '#a9dcec') + [[74, 34], [100, 26], [126, 34], [86, 48], [114, 48]].map(([x, y]) => c(x, y, 4, '#fff')).join('') + line('M50 60Q56 68 62 61 68 69 75 63 82 71 89 65 96 71 102 65 110 71 116 64 123 70 129 63 136 69 141 61 146 66 150 60', 4, '#7cc0d6'),
  chef: () => c(74, 24, 20, '#fff') + c(100, 14, 23, '#fff') + c(127, 24, 20, '#fff') + r(64, 28, 72, 32, 5, '#fff') + line('M66 50H134', 2, '#d9dde3') + line('M84 30V44M100 26V44M116 30V44', 2, '#e4e7ec'),
  headphones: () => line('M54 84C48 14 152 14 146 84', 8, '#2e2f36') + r(46, 72, 15, 28, 7, '#e4574c') + r(139, 72, 15, 28, 7, '#e4574c'),
  flowers: () => line('M58 60Q100 34 142 60', 5, '#4b9160') + [[62, 58, '#ea8fb2'], [80, 48, '#fff'], [100, 44, '#f2c14b'], [120, 48, '#ea8fb2'], [138, 58, '#fff']].map(([x, y, k]) => [0, 72, 144, 216, 288].map((a) => c(+(x + 6 * Math.cos(a / 57.3)).toFixed(1), +(y + 6 * Math.sin(a / 57.3)).toFixed(1), 5, k)).join('') + c(x, y, 4, k === '#f2c14b' ? '#f08a3c' : '#f2c14b')).join(''),
  bunny: () => [[80, -8], [120, 8]].map(([x, a]) => `<g transform="rotate(${a} ${x} 40)">` + e(x, 14, 11, 30, '#fff') + e(x, 16, 5.5, 21, '#f7bccd') + '</g>').join('') + line('M60 58Q100 28 140 58', 6, '#fff'),
  cowboy: () => p('M70 48C68 16 84 14 100 22 116 14 132 16 130 48Z', '#a8703a') + p('M30 44C52 60 148 60 170 44 164 68 134 66 100 66S36 68 30 44Z', '#8a5829') + line('M70 47Q100 54 130 47', 5, '#4d3222'),
  halo: () => `<ellipse cx="100" cy="14" rx="34" ry="9" fill="none" stroke="#f9d65c" stroke-width="7"/><ellipse cx="100" cy="13" rx="34" ry="9" fill="none" stroke="#fff3b8" stroke-width="2"/>`,
  crown: () => p('M62 52 56 14 78 30 100 6 122 30 144 14 138 52Q100 42 62 52Z', '#f5c542') + p('M62 52Q100 42 138 52L137 60Q100 50 63 60Z', '#d99e1f') + c(100, 32, 5, '#e4574c') + c(78, 38, 3.5, '#4a86d8') + c(122, 38, 3.5, '#4a86d8') + c(56, 13, 4, '#f5c542') + c(100, 5, 4, '#f5c542') + c(144, 13, 4, '#f5c542'),
};
const GLASSES = {
  round: () => [84, 116].map((x) => `<circle cx="${x}" cy="88" r="12" fill="#fff" fill-opacity=".25" stroke="${INK}" stroke-width="3"/>`).join('') + line('M96 87Q100 84 104 87M72 86 61 83M128 86 139 83', 3),
  shades: () => p('M69 80H97Q98 99 84 99T69 80ZM103 80H131Q130 99 116 99T103 80Z', '#24252d') + line('M96 82H104M70 82 60 80M130 82 140 80', 4, '#24252d') + line('M75 85 81 92M109 85 115 92', 2.5, '#7d8399'),
  hearts: () => [84, 116].map((x) => p(`M${x} 102C${x - 20} 90 ${x - 14} 75 ${x - 6} 77 ${x - 1} 78 ${x} 83 ${x} 83S${x + 1} 78 ${x + 6} 77C${x + 14} 75 ${x + 20} 90 ${x} 102Z`, '#e4476a')).join('') + line('M97 83H103M70 83 60 81M130 83 140 81', 3.5, '#e4476a'),
  goggles: () => `<rect x="66" y="74" width="68" height="28" rx="13" fill="#a9e0f2" fill-opacity=".75" stroke="#f08a3c" stroke-width="5"/>` + line('M66 86 57 83M134 86 143 83', 6, '#2e2f36') + line('M76 82 86 80', 3, '#fff') + line('M146 40V98Q146 112 128 112', 7, '#f08a3c'),
};
// Held things are drawn around the right hand at (148, 172).
const HELD = {
  sponge: () => r(134, 158, 32, 20, 5, '#f7d24b') + r(134, 158, 32, 7, 3, '#5fae74') + [[142, 171], [152, 173], [159, 170]].map(([x, y]) => c(x, y, 1.8, '#d9a92b')).join(''),
  mug: () => r(136, 152, 24, 26, 4, '#fff') + `<path d="M160 158q11 0 11 7t-11 7" fill="none" stroke="#fff" stroke-width="5"/>` + r(139, 152, 18, 4, 2, '#a8703a') + line('M143 146Q140 141 144 136M152 146Q149 141 153 136', 2.5, '#b9bec8') + p('M148 172C140 166 141 160 145 160 147 160 148 162 148 162S149 160 151 160C155 160 156 166 148 172Z', '#e4574c'),
  duster: () => line('M147 184 152 140', 5, '#a8703a') + [[152, 132, 13], [143, 122, 11], [160, 120, 12], [151, 108, 12], [162, 106, 8], [142, 106, 8]].map(([x, y, q], i) => c(x, y, q, i % 2 ? '#c5b3ea' : '#a78bdc')).join(''),
  duck: () => e(150, 170, 18, 12, '#f7d24b') + c(158, 154, 11, '#f7d24b') + p('M167 153 178 156 167 160Z', '#f08a3c') + c(161, 152, 2, INK) + line('M143 168Q149 175 156 168', 2.5, '#d9a92b'),
  plunger: () => line('M148 190V126', 6, '#c99557') + p('M130 126C130 104 166 104 166 126Z', '#d0453d') + r(127, 122, 42, 7, 3, '#a93730'),
  boba: () => p('M134 144H164L159 184H139Z', '#f0d2b4') + r(131, 139, 36, 7, 3, '#fff') + line('M152 142 158 118', 5, '#ea8fb2') + [[143, 178], [150, 180], [156, 177], [146, 171], [153, 172]].map(([x, y]) => c(x, y, 3.2, '#3d2620')).join(''),
  bouquet: () => line('M148 176 140 142M148 176 150 138M148 176 162 144', 3, '#4b9160') + p('M136 150H164L152 186H146Z', '#f5efe4') + [[136, 140, '#e4574c'], [150, 130, '#f2c14b'], [164, 140, '#ea8fb2'], [143, 147, '#fff'], [157, 148, '#8d6cc9']].map(([x, y, k]) => c(x, y, 8, k) + c(x, y, 3, shade(k, 0.75))).join(''),
  mop: () => line('M150 212 146 104', 5, '#c99557') + [138, 144, 150, 156, 162].map((x) => line(`M150 206Q${x} 212 ${x - 1 + (x - 150) * 0.5} 230`, 6, x % 4 ? '#e8ecf1' : '#cfd6df')).join('') + r(140, 202, 20, 8, 3, '#4a86d8'),
  goldbrush: () => line('M147 188 151 134', 6, '#e0a92a') + r(141, 104, 21, 32, 9, '#f7d766') + line('M146 110H157M146 117H157M146 124H157', 2, '#d99e1f') + line('M170 104V114M165 109H175M134 122V130M130 126H138', 2.5, '#f9d65c'),
};
const BGS = {
  plain: (k) => r(0, 0, 200, 240, 0, k) + e(100, 246, 150, 34, shade(k, 0.9)),
  sunset: () => r(0, 0, 200, 240, 0, '#f9b48a') + r(0, 70, 200, 60, 0, '#f79a86') + r(0, 125, 200, 60, 0, '#e27d92') + c(100, 128, 56, '#ffe08a') + r(0, 182, 200, 60, 0, '#7a5b9c') + line('M20 196H70M120 204H176M50 216H110', 3, '#a783c4'),
  bubbles: () => r(0, 0, 200, 240, 0, '#bfe6ee') + [[24, 40, 16], [176, 60, 20], [36, 120, 10], [170, 130, 12], [20, 180, 18], [184, 196, 14], [150, 20, 10], [64, 16, 8]].map(([x, y, q]) => `<circle cx="${x}" cy="${y}" r="${q}" fill="#fff" fill-opacity=".35" stroke="#fff" stroke-width="2"/>` + c(x - q / 3, y - q / 3, q / 5, '#fff')).join(''),
  forest: () => r(0, 0, 200, 240, 0, '#cfe8d0') + [[24, 60, '#8fc29a'], [70, 40, '#a5d0ab'], [140, 44, '#a5d0ab'], [182, 64, '#8fc29a']].map(([x, y, k]) => r(x - 4, 180, 8, 40, 0, '#8b6a4c') + p(`M${x} ${y}L${x + 34} ${y + 70}H${x + 16}L${x + 40} ${y + 130}H${x - 40}L${x - 16} ${y + 70}H${x - 34}Z`, k)).join('') + e(100, 240, 150, 34, '#6fa877'),
  night: () => r(0, 0, 200, 240, 0, '#24305a') + c(160, 40, 20, '#fdf0b8') + c(152, 35, 18, '#24305a') + [[20, 30], [50, 18], [30, 80], [110, 16], [182, 96], [14, 130], [186, 150], [172, 190], [24, 180]].map(([x, y], i) => c(x, y, i % 3 ? 1.8 : 3, '#fff3c4')).join('') + e(100, 246, 150, 34, '#182142'),
  rainbow: () => r(0, 0, 200, 240, 0, '#d8effa') + ['#e4574c', '#f08a3c', '#f2c14b', '#5fae74', '#4a86d8', '#8d6cc9'].map((k, i) => `<circle cx="100" cy="190" r="${150 - i * 11}" fill="none" stroke="${k}" stroke-width="11.500" opacity=".85"/>`).join('') + [[16, 200], [40, 208], [184, 200], [160, 210], [100, 226]].map(([x, y]) => c(x, y, 26, '#fff')).join(''),
  disco: () => r(0, 0, 200, 240, 0, '#3b2459') + p('M60 0 0 170V240H40Z', '#e4476a', 'opacity=".35"') + p('M140 0 200 170V240H160Z', '#4ac0d8', 'opacity=".35"') + p('M90 0 60 240H140L110 0Z', '#f2c14b', 'opacity=".2"') + [[22, 60], [178, 50], [30, 140], [172, 150], [60, 24], [140, 22]].map(([x, y], i) => r(x - 4, y - 4, 8, 8, 1, ['#f2c14b', '#ea8fb2', '#4ac0d8'][i % 3], `transform="rotate(45 ${x} ${y})"`)).join('') + e(100, 240, 140, 26, '#5b3a86'),
};
// Pets sit at the person's right foot (left of the picture).
const PETS = {
  goldfish: () => c(36, 206, 23, '#d6f0f8', 'fill-opacity=".85" stroke="#fff" stroke-width="3"') + p('M15 200Q36 194 57 200A23 23 0 0 1 15 200Z', '#8fd0e6') + e(35, 210, 10, 6, '#f08a3c') + p('M44 210 54 203V217Z', '#f08a3c') + c(30, 208, 1.6, INK) + r(24, 180, 24, 5, 2, '#fff'),
  frog: () => e(36, 216, 21, 15, '#6fbf5f') + c(26, 200, 8, '#6fbf5f') + c(46, 200, 8, '#6fbf5f') + c(26, 199, 4.5, '#fff') + c(46, 199, 4.5, '#fff') + c(27, 199, 2.4, INK) + c(47, 199, 2.4, INK) + line('M26 214Q36 221 46 214', 2.5) + e(20, 229, 9, 4, '#58a34b') + e(52, 229, 9, 4, '#58a34b'),
  roomba: () => e(36, 224, 29, 10, '#2e2f36') + e(36, 219, 29, 10, '#4b4f5c') + e(36, 218, 12, 4, '#2e2f36') + c(36, 217, 2.4, '#6fe08a') + [28, 44].map((x) => c(x, 206, 5, '#fff') + c(x, 206, 2.4, INK)).join('') + line('M28 211V214M44 211V214', 2),
  cat: () => line('M14 222C2 208 10 192 16 198', 6, '#f0a04b') + p('M20 232C16 208 24 196 36 196S58 208 54 232Z', '#f0a04b') + p('M20 188 20 166 31 176ZM54 188 54 166 43 176Z', '#f0a04b') + c(37, 186, 17, '#f0a04b') + line('M31 173V179M37 171V178M43 173V179', 2.5, '#cc7b29') + c(31, 186, 2.6, INK) + c(43, 186, 2.6, INK) + p('M35 190H39L37 193Z', '#e4476a') + line('M37 193Q34 197 31 195M37 193Q40 197 43 195', 1.8) + e(37, 220, 9, 11, '#fbdcb6'),
  dog: () => line('M56 218Q68 208 66 198', 6, '#a8703a') + p('M18 232C14 208 24 198 37 198S60 208 56 232Z', '#c78e54') + c(37, 184, 18, '#c78e54') + e(20, 184, 7, 14, '#8a5829') + e(54, 184, 7, 14, '#8a5829') + e(37, 192, 10, 8, '#f7e3c8') + c(30, 182, 2.6, INK) + c(44, 182, 2.6, INK) + e(37, 188, 4, 3, INK) + p('M34 195H40Q41 203 37 203T34 195Z', '#ef7f8d') + r(25, 200, 24, 5, 2.5, '#e4574c') + c(37, 206, 3.5, '#f2c14b'),
};

const art = (table, key, ...args) => (Object.hasOwn(table, key ?? '') ? table[key](...args) : null);

/** view: 'full' (whole body with background), 'body' (no background), 'head' (portrait with background). */
export function avatarSvg(a, { view = 'full', label = '' } = {}) {
  const skin = pick(SKIN, a.skin, 1), hairC = pick(HAIR_COLOURS, a.hairColour);
  const hair = art(HAIR_ART, a.hair, hairC) ?? {};
  const top = art(TOPS, a.top, pick(COLOURS, a.topColour)) ?? TOPS.tee(COLOURS[5]);
  const covered = COVERS.includes(a.hat);
  const armL = 'M71 140Q60 152 55 170', armR = 'M129 140Q142 152 148 170';
  const short = { L: 'M72 138Q67 144 64 151', R: 'M128 138Q133 144 137 151' };
  const sleeve = top.sleeve ? line(top.long ? armL.replace('55 170', '57 163') : short.L, 19, top.sleeve) + line(top.long ? armR.replace('148 170', '145 163') : short.R, 19, top.sleeve) : '';
  const cuff = top.cuff ? (top.long ? line('M50 162 64 166M138 166 152 162', 5, top.cuff) : line('M56 149 71 156M130 156 145 149', 4, top.cuff)) : '';
  const legs = [86, 114].map((x) => r(x - 7, 180, 14, 42, 6, skin)).join('');
  const bottom = a.top === 'dress' ? '' : a.top === 'dungarees' ? BOTTOMS.jeans(top.legs) : art(BOTTOMS, a.bottom, pick(COLOURS, a.bottomColour)) ?? BOTTOMS.jeans(COLOURS[6]);
  const body = [
    e(100, 231, 44, 6, '#000', 'opacity=".12"'),
    top.back ?? '', hair.back ?? '', covered ? '' : hair.up ?? '',
    legs, bottom, art(SHOES, a.shoes) ?? SHOES.trainers(),
    line(armL, 14, skin) + line(armR, 14, skin), c(55, 171, 8, skin), c(148, 171, 8, skin),
    r(91, 114, 18, 20, 8, shade(skin, 0.9)), top.sleeve === null ? p('M76 127Q100 136 124 127L126 140H74Z', skin) : '',
    sleeve, cuff, top.body ?? '', top.over ?? '',
    c(58, 88, 8, skin) + c(142, 88, 8, skin), e(100, 82, 43, 41, skin),
    e(100, 95, 3.5, 2.5, shade(skin, 0.82)), art(EXTRA_ART, a.extra, hairC, skin) ?? '', art(MOUTH_ART, a.mouth) ?? MOUTH_ART.smile(), art(EYE_ART, a.eyes) ?? EYE_ART.dots(),
    hair.front ?? '', art(GLASSES, a.glasses) ?? '', art(HATS, a.hat) ?? '',
    art(HELD, a.held) ? art(HELD, a.held) + c(148, 175, 7, skin) : '',
  ].join('');
  const bg = art(BGS, a.bg, pick(BG_COLOURS, a.bgColour)) ?? BGS.plain(BG_COLOURS[0]);
  const box = { full: '0 -12 200 252', body: '20 -12 160 252', head: '30 4 140 140' }[view];
  const inner = view === 'body' ? body : (view === 'full' ? `<g transform="translate(0 -12) scale(1 1.05)">${bg}</g>` : bg) + (view === 'full' ? art(PETS, a.pet) ?? '' : '') + body;
  return `<svg class="av av-${view}" viewBox="${box}" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}>${inner}</svg>`;
}

/** Everything the shop can sell must exist here (checked in tests). */
export const ART = { top: Object.keys(TOPS), bottom: Object.keys(BOTTOMS), shoes: Object.keys(SHOES), hat: Object.keys(HATS), glasses: Object.keys(GLASSES), held: Object.keys(HELD), bg: Object.keys(BGS), pet: Object.keys(PETS) };
