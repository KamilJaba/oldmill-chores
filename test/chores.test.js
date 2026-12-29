import test from 'node:test';
import assert from 'node:assert/strict';
import { day, PEOPLE, started } from './helpers.js';

test('votes: hidden until you vote, middle one wins, flows into the rota', async () => {
  const { as } = await started();
  const c = (await as.rowan('app_state')).chores.find((c) => c.name.startsWith('Mop the kitchen'));
  await as.rowan('vote', { chore: c.id, pts: 5 });
  const hidden = (await as.jamie('app_state')).chores.find((x) => x.id === c.id);
  assert.equal(hidden.votes, null);
  assert.equal(hidden.voteCount, 1);
  await as.jamie('vote', { chore: c.id, pts: 6 });
  await as.blake('vote', { chore: c.id, pts: 10 });
  const s = await as.blake('app_state');
  assert.equal(s.chores.find((x) => x.id === c.id).points, 6);
  assert.ok(s.assignments.filter((a) => a.chore === c.id && a.status === 'open').every((a) => a.points === 6));
  await assert.rejects(as.blake('vote', { chore: c.id, pts: 11 }), /1 to 10/);
});

test('adding, fixing to one person, one-offs, removing', async () => {
  const { as } = await started();
  const id = await as.jamie('save_chore', { c: { room: 'kitchen', name: 'Water the plants', emoji: '🪴', people: ['jamie'], days: [2, 5], points: 1 } });
  let s = await as.rowan('app_state');
  let rows = s.assignments.filter((a) => a.chore === id && a.week === s.week);
  assert.deepEqual(rows.map((a) => [a.due, a.assignee]), [[day(1), 'jamie'], [day(4), 'jamie']]);
  const once = await as.rowan('save_chore', { c: { room: 'hall', name: 'Fix the light', people: PEOPLE, onceOn: day(3), points: 2 } });
  s = await as.rowan('app_state');
  assert.deepEqual(s.assignments.filter((a) => a.chore === once).map((a) => a.due), [day(3)]);
  await as.rowan('remove_chore', { chore: once });
  s = await as.rowan('app_state');
  assert.equal(s.assignments.filter((a) => a.chore === once).length, 0);
  await assert.rejects(as.blake('save_chore', { c: { room: 'bathroom', name: 'x', people: ['blake'] } }), /Pick a room/);
  await assert.rejects(as.blake('save_chore', { c: { room: 'study', name: 'x', people: ['rowan'] } }), /at least one person/);
});

test('editing an overdue chore does not make it vanish', async () => {
  const { db, as } = await started();
  const s = await as.rowan('app_state');
  const c = s.chores.find((c) => c.name.startsWith('Empty the rubbish'));
  const first = s.assignments.find((a) => a.chore === c.id && a.week === s.week);
  await db.setToday(day(3));
  await as[first.assignee]('save_chore', { c: { ...c, days: [6] } });
  const after = await as.rowan('app_state');
  assert.equal(after.assignments.find((a) => a.id === first.id)?.status, 'open');
});

test('coins, shop and avatars are enforced on the server', async () => {
  const { as } = await started();
  await assert.rejects(as.jamie('buy_item', { item: 'crown' }), /Not enough/);
  await assert.rejects(as.jamie('save_avatar', { avatar: { hat: 'crown' } }), /don't own/);
  for (const look of [{ back: 'angel' }, { effect: 'fire' }]) await assert.rejects(as.jamie('save_avatar', { avatar: look }), /don't own/);
  await as.jamie('buy_item', { item: 'bucket' });
  await as.jamie('buy_item', { item: 'bucket' });
  assert.equal((await as.jamie('app_state')).coins, 20);
  await as.jamie('save_avatar', { avatar: { hat: 'bucket', skin: '2' } });
  await assert.rejects(as.jamie('save_avatar', { avatar: { hat: '<svg>' } }), /Bad avatar/);
  await assert.rejects(as.jamie('save_avatar', { avatar: { skin: '"><script>' } }), /Bad avatar/);
});
