import test from 'node:test';
import assert from 'node:assert/strict';
import { day, HOUSE, started, view, mine } from './helpers.js';

test('cover: ask, take, points move to the helper', async () => {
  const { as } = await started();
  const job = mine(await as.caleb('app_state'), 'caleb')[0];
  await as.caleb('ask_cover', { assignment: job.id, note: 'at my parents' });
  let s = await as.kamil('app_state');
  assert.equal(s.requests.length, 1);
  await assert.rejects(as.caleb('take_ask', { request: s.requests[0].id }), /your own/);
  await as.kamil('take_ask', { request: s.requests[0].id });
  await assert.rejects(as.chloe('take_ask', { request: s.requests[0].id }), /already sorted/);
  const before = s.coins;
  await as.kamil('complete_chore', { assignment: job.id });
  s = await as.kamil('app_state');
  assert.equal(s.coins - before, job.points * 12);
  assert.equal(s.requests.length, 0);
  await assert.rejects(as.chloe('complete_chore', { assignment: job.id }), /already did/);
  await as.kamil('undo_chore', { assignment: job.id });
  assert.equal((await as.kamil('app_state')).coins, before);
});

test('swap: only happens if both agree, and private rooms stay private', async () => {
  const { as } = await started();
  const s = await as.kamil('app_state'), v = view(s);
  const theirs = mine(s, 'caleb')[0];
  const up = mine(s, 'kamil').find((a) => v.pool(a) === 'chloe,kamil');
  const down = mine(s, 'kamil').find((a) => v.pool(a) === HOUSE);
  await as.caleb('ask_cover', { assignment: theirs.id, note: '' });
  const [q] = (await as.kamil('app_state')).requests;
  await assert.rejects(as.kamil('offer_swap', { request: q.id, assignment: up.id }), /isn't shared/);
  await as.kamil('offer_swap', { request: q.id, assignment: down.id });
  assert.equal((await as.chloe('app_state')).requests[0].offers.length, 0);
  const [o] = (await as.caleb('app_state')).requests[0].offers;
  await assert.rejects(as.chloe('answer_swap', { offer: o.id, accept: true }), /already sorted/);
  await as.caleb('answer_swap', { offer: o.id, accept: true });
  const after = (await as.kamil('app_state')).assignments;
  assert.equal(after.find((a) => a.id === theirs.id).assignee, 'kamil');
  assert.equal(after.find((a) => a.id === down.id).assignee, 'caleb');
});

test('away days: next week plans around them, this week asks for cover', async () => {
  const { as } = await started();
  const n = await as.caleb('add_away', { from_day: day(2), to_day: day(9), note: 'home for a bit', ask: true });
  const s = await as.kamil('app_state');
  assert.equal(s.requests.length, n);
  assert.ok(n > 0);
  const next = mine(s, 'caleb', day(7));
  assert.ok(next.length > 0);
  assert.ok(next.every((a) => a.due > day(9)), JSON.stringify(next));
});
