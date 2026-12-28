import test from 'node:test';
import assert from 'node:assert/strict';
import { day, PEOPLE, started } from './helpers.js';

test('votes: hidden until you vote, middle one wins, flows into the rota', async () => {
  const { as } = await started();
  const c = (await as.kamil('app_state')).chores.find((c) => c.name.startsWith('Mop the kitchen'));
  await as.kamil('vote', { chore: c.id, pts: 5 });
  const hidden = (await as.chloe('app_state')).chores.find((x) => x.id === c.id);
  assert.equal(hidden.votes, null);
  assert.equal(hidden.voteCount, 1);
  await as.chloe('vote', { chore: c.id, pts: 6 });
  await as.caleb('vote', { chore: c.id, pts: 10 });
  const s = await as.caleb('app_state');
  assert.equal(s.chores.find((x) => x.id === c.id).points, 6);
  assert.ok(s.assignments.filter((a) => a.chore === c.id && a.status === 'open').every((a) => a.points === 6));
  await assert.rejects(as.caleb('vote', { chore: c.id, pts: 11 }), /1 to 10/);
});

test('adding, fixing to one person, one-offs, removing', async () => {
  const { as } = await started();
  const id = await as.chloe('save_chore', { c: { room: 'kitchen', name: 'Water the plants', emoji: '🪴', people: ['chloe'], days: [2, 5], points: 1 } });
  let s = await as.kamil('app_state');
  let rows = s.assignments.filter((a) => a.chore === id && a.week === s.week);
  assert.deepEqual(rows.map((a) => [a.due, a.assignee]), [[day(1), 'chloe'], [day(4), 'chloe']]);
  const once = await as.kamil('save_chore', { c: { room: 'hall', name: 'Fix the light', people: PEOPLE, onceOn: day(3), points: 2 } });
  s = await as.kamil('app_state');
  assert.deepEqual(s.assignments.filter((a) => a.chore === once).map((a) => a.due), [day(3)]);
  await as.kamil('remove_chore', { chore: once });
  s = await as.kamil('app_state');
  assert.equal(s.assignments.filter((a) => a.chore === once).length, 0);
  await assert.rejects(as.caleb('save_chore', { c: { room: 'bathroom', name: 'x', people: ['caleb'] } }), /Pick a room/);
  await assert.rejects(as.caleb('save_chore', { c: { room: 'caleb', name: 'x', people: ['kamil'] } }), /at least one person/);
});

test('editing an overdue chore does not make it vanish', async () => {
  const { db, as } = await started();
  const s = await as.kamil('app_state');
  const c = s.chores.find((c) => c.name.startsWith('Empty the rubbish'));
  const first = s.assignments.find((a) => a.chore === c.id && a.week === s.week);
  await db.setToday(day(3));
  await as[first.assignee]('save_chore', { c: { ...c, days: [6] } });
  const after = await as.kamil('app_state');
  assert.equal(after.assignments.find((a) => a.id === first.id)?.status, 'open');
});

test('coins, shop and avatars are enforced on the server', async () => {
  const { as } = await started();
  await assert.rejects(as.chloe('buy_item', { item: 'crown' }), /Not enough/);
  await assert.rejects(as.chloe('save_avatar', { avatar: { hat: 'crown' } }), /don't own/);
  for (const look of [{ back: 'angel' }, { effect: 'fire' }]) await assert.rejects(as.chloe('save_avatar', { avatar: look }), /don't own/);
  await as.chloe('buy_item', { item: 'bucket' });
  await as.chloe('buy_item', { item: 'bucket' });
  assert.equal((await as.chloe('app_state')).coins, 20);
  await as.chloe('save_avatar', { avatar: { hat: 'bucket', skin: '2' } });
  await assert.rejects(as.chloe('save_avatar', { avatar: { hat: '<svg>' } }), /Bad avatar/);
  await assert.rejects(as.chloe('save_avatar', { avatar: { skin: '"><script>' } }), /Bad avatar/);
});
