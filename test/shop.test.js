import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ART, avatarSvg, DEFAULTS } from '../site/js/avatar.js';

test('everything in the shop has artwork, and the other way round', () => {
  const sql = readFileSync(new URL('../supabase/setup.sql', import.meta.url), 'utf8');
  const sold = {};
  for (const [, id, slot] of sql.slice(sql.indexOf('insert into items')).matchAll(/\('([a-z]+)', '([a-z]+)', '/g)) (sold[slot] ??= []).push(id);
  for (const slot of Object.keys(ART)) assert.deepEqual([...sold[slot]].sort(), [...ART[slot]].sort(), slot);
});

test('junk avatar values never reach the markup', () => {
  const junk = '"><script>alert(1)</script>';
  const out = avatarSvg(Object.fromEntries(Object.keys(DEFAULTS.kamil).concat('hat', 'pet', 'held', 'glasses').map((k) => [k, junk])));
  assert.ok(!out.includes('script'));
  assert.ok(avatarSvg({ hat: 'constructor' }).startsWith('<svg'));
});
