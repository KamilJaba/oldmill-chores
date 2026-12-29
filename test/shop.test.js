import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scene } from '../site/js/house.js';
import { DECOR } from '../site/js/decor.js';
import { ART, avatarSvg, DEFAULTS, HAIR } from '../site/js/avatar.js';

test('everything in the shop has artwork, and the other way round', () => {
  const sql = readFileSync(new URL('../supabase/setup.sql', import.meta.url), 'utf8');
  const sold = {};
  for (const [, id, slot] of sql.slice(sql.indexOf('insert into items')).matchAll(/\('([a-z]+)', '([a-z]+)', '/g)) (sold[slot] ??= []).push(id);
  for (const slot of Object.keys(DECOR)) assert.deepEqual([...sold[slot]].sort(), Object.keys(DECOR[slot]).sort(), slot);
  for (const slot of Object.keys(ART)) assert.deepEqual([...sold[slot]].sort(), [...ART[slot]].sort(), slot);
});

test('junk avatar values never reach the markup', () => {
  const junk = '"><script>alert(1)</script>';
  const out = avatarSvg(Object.fromEntries(Object.keys(DEFAULTS.kamil).concat('hat', 'pet', 'held', 'glasses').map((k) => [k, junk])));
  assert.ok(!out.includes('script'));
  assert.ok(avatarSvg({ hat: 'constructor' }).startsWith('<svg'));
});

test('every hairstyle is listed once and looks different', () => {
  assert.equal(new Set(HAIR).size, HAIR.length);
  assert.equal(new Set(HAIR.map((hair) => avatarSvg({ ...DEFAULTS.kamil, hair }))).size, HAIR.length);
  for (const { hair } of Object.values(DEFAULTS)) assert.ok(HAIR.includes(hair));
});

test('every drawing has complete path data', () => {
  const needs = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
  const looks = [...HAIR.map((hair) => ({ hair })), ...Object.entries(ART).flatMap(([slot, ids]) => ids.map((id) => ({ [slot]: id })))];
  for (const look of looks) {
    complete(avatarSvg({ ...DEFAULTS.kamil, ...look }, { view: 'full' }), JSON.stringify(look));
  }
  for (const [slot, l] of Object.entries(DECOR)) for (const id of Object.keys(l)) complete(scene({ id: 'kitchen' }, { decor: { [slot]: id } }), id);
  for (const emoji of ['🗑️', '♻️', '🍾', '🧽', '🪣', '🧊', '🔥', '🛋️', '🧹', '🪶', '👟', '🚿', '🚽', '🛏️', '🧺', '🎸']) complete(scene({ id: 'hall' }, { mood: 'grim', today: '2027-01-09', jobs: [{ status: 'open', due: '2027-01-04', emoji }] }), emoji);
  function complete(svg, label) {
    for (const [, d] of svg.matchAll(/ d="([^"]*)"/g)) {
      for (const [, cmd, args] of d.matchAll(/([a-z])([^a-z]*)/gi)) {
        const n = (args.match(/-?(\d+\.?\d*|\.\d+)/g) ?? []).length, need = needs[cmd.toUpperCase()];
        assert.ok(need ? n > 0 && n % need === 0 : need === 0 && n === 0, `${label}: ${cmd}${args} in ${d}`);
      }
    }
  }
});
