import test from 'node:test';
import assert from 'node:assert/strict';
import { started } from './helpers.js';

test('voting on everything at once: hidden and removed chores are skipped, bad votes stop the lot', async () => {
  const { db, as } = await started();
  const seen = (await as.caleb('app_state')).chores.filter((c) => c.active), up = (await as.kamil('app_state')).chores.find((c) => c.room === 'bathroom');
  const votes = Object.fromEntries(seen.map((c) => [c.id, 7]));
  assert.equal(await as.caleb('vote_all', { votes: { ...votes, [up.id]: 1, 999999: 4 } }), seen.length);
  const after = await as.caleb('app_state');
  assert.ok(after.chores.filter((c) => c.active).every((c) => c.myVote === 7));
  assert.equal((await db.q('select count(*)::int as n from votes where chore_id = $1 and member_id = $2', [up.id, 'caleb']))[0].n, 0);
  for (const bad of [0, 11, 2.5, 'x', null]) await assert.rejects(as.caleb('vote_all', { votes: { ...Object.fromEntries(seen.map((c) => [c.id, 3])), [seen[1].id]: bad } }), /1 to 10/);
  await assert.rejects(as.caleb('vote_all', { votes: [1, 2] }), /1 to 10/);
  await assert.rejects(as.caleb('vote_all', { votes: null }), /1 to 10/);
  assert.ok((await as.caleb('app_state')).chores.filter((c) => c.active).every((c) => c.myVote === 7)); // nothing half saved
});

test('saving up: only for things on sale, only in rooms you share, and only you know', async () => {
  const { db, as } = await started();
  await as.chloe('aim_for', { kind: 'decor', item: 'arcade', room: 'bedroom' });
  assert.deepEqual((await as.chloe('app_state')).aim, { kind: 'decor', id: 'arcade', room: 'bedroom' });
  assert.equal((await as.kamil('app_state')).aim, null);
  assert.ok(!JSON.stringify(await as.caleb('app_state')).includes('bedroom'));
  await assert.rejects(as.caleb('aim_for', { kind: 'decor', item: 'arcade', room: 'bedroom' }), /not in the shop/);
  await assert.rejects(as.caleb('aim_for', { kind: 'decor', item: 'arcade', room: null }), /not in the shop/);
  await assert.rejects(as.caleb('aim_for', { kind: 'other', item: 'arcade', room: null }), /not in the shop/);
  const s = await as.kamil('app_state'), fine = s.items.find((i) => i.price > 0 && !i.boxOnly && !i.event);
  await assert.rejects(as.kamil('aim_for', { kind: 'item', item: s.items.find((i) => i.boxOnly).id, room: null }), /not in the shop/);
  const [hidden] = await db.q('select id from items where event is not null and not private.on_sale(event) limit 1');
  await assert.rejects(as.kamil('aim_for', { kind: 'item', item: hidden.id, room: null }), /not in the shop/); // same answer as something made up
  await as.kamil('aim_for', { kind: 'item', item: fine.id, room: 'bedroom' });
  assert.deepEqual((await as.kamil('app_state')).aim, { kind: 'item', id: fine.id });
  await as.kamil('aim_for', { kind: null, item: null, room: null });
  assert.equal((await as.kamil('app_state')).aim, null);
});
