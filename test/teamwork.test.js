import test from 'node:test';
import assert from 'node:assert/strict';
import { day, HOUSE, started, view, mine } from './helpers.js';

test('cover: ask, take, points move to the helper', async () => {
  const { as } = await started();
  const job = mine(await as.blake('app_state'), 'blake')[0];
  await as.blake('ask_cover', { assignment: job.id, note: 'at my parents' });
  let s = await as.rowan('app_state');
  assert.equal(s.requests.length, 1);
  await assert.rejects(as.blake('take_ask', { request: s.requests[0].id }), /your own/);
  await as.rowan('take_ask', { request: s.requests[0].id });
  await assert.rejects(as.jamie('take_ask', { request: s.requests[0].id }), /already sorted/);
  const before = s.coins;
  await as.rowan('complete_chore', { assignment: job.id });
  s = await as.rowan('app_state');
  assert.equal(s.coins - before, job.points * 12);
  assert.equal(s.requests.length, 0);
  await assert.rejects(as.jamie('complete_chore', { assignment: job.id }), /already did/);
  await as.rowan('undo_chore', { assignment: job.id });
  assert.equal((await as.rowan('app_state')).coins, before);
});

test('swap: only happens if both agree, and private rooms stay private', async () => {
  const { as } = await started();
  const s = await as.rowan('app_state'), v = view(s);
  const theirs = mine(s, 'blake')[0];
  const up = mine(s, 'rowan').find((a) => v.pool(a) === 'jamie,rowan');
  const down = mine(s, 'rowan').find((a) => v.pool(a) === HOUSE);
  await as.blake('ask_cover', { assignment: theirs.id, note: '' });
  const [q] = (await as.rowan('app_state')).requests;
  await assert.rejects(as.rowan('offer_swap', { request: q.id, assignment: up.id }), /isn't shared/);
  await as.rowan('offer_swap', { request: q.id, assignment: down.id });
  assert.equal((await as.jamie('app_state')).requests[0].offers.length, 0);
  const [o] = (await as.blake('app_state')).requests[0].offers;
  await assert.rejects(as.jamie('answer_swap', { offer: o.id, accept: true }), /already sorted/);
  await as.blake('answer_swap', { offer: o.id, accept: true });
  const after = (await as.rowan('app_state')).assignments;
  assert.equal(after.find((a) => a.id === theirs.id).assignee, 'rowan');
  assert.equal(after.find((a) => a.id === down.id).assignee, 'blake');
});

test('away days: next week plans around them, this week asks for cover', async () => {
  const { as } = await started();
  const n = await as.blake('add_away', { from_day: day(2), to_day: day(9), note: 'home for a bit', ask: true });
  const s = await as.rowan('app_state');
  assert.equal(s.requests.length, n);
  assert.ok(n > 0);
  const next = mine(s, 'blake', day(7));
  assert.ok(next.length > 0);
  assert.ok(next.every((a) => a.due > day(9)), JSON.stringify(next));
});
