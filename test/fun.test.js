import test from 'node:test';
import assert from 'node:assert/strict';
import { day, doAll, mine, PEOPLE, started, view, HOUSE } from './helpers.js';

const due = async (as, who) => { const s = await as[who]('app_state'); return mine(s, who).find((a) => a.due <= s.today); };

test('snooze: tomorrow, twice at most, with a reason on the Board', async () => {
  const { db, as } = await started();
  const job = mine(await as.blake('app_state'), 'blake')[0];
  await db.q('update assignments set due = $1 where id = $2', [day(0), job.id]);
  await assert.rejects(as.rowan('snooze', { assignment: job.id, note: '' }), /your own/);
  await as.blake('snooze', { assignment: job.id, note: 'working late' });
  let s = await as.rowan('app_state');
  assert.equal(s.assignments.find((a) => a.id === job.id).due, day(1));
  const p = s.posts.find((x) => x.kind === 'snooze');
  assert.equal(p.note, 'working late');
  assert.equal(p.member, 'blake');
  await assert.rejects(as.blake('snooze', { assignment: job.id, note: '' }), /isn't due yet/);
  await db.setToday(day(1));
  // moving a due chore is the same thing as snoozing it, so it counts
  await as.blake('move_chore', { assignment: job.id, to_day: day(3) });
  await db.setToday(day(3));
  await assert.rejects(as.blake('snooze', { assignment: job.id, note: '' }), /twice already/);
  await assert.rejects(as.blake('move_chore', { assignment: job.id, to_day: day(5) }), /twice already/);
  await db.q('update assignments set due = $1, snoozes = 0 where id = $2', [day(6), job.id]);
  await db.setToday(day(6));
  await assert.rejects(as.blake('snooze', { assignment: job.id, note: '' }), /week ends today/);
});

test('the Board records what people did, keeps undone things, and pages back', async () => {
  const { as } = await started();
  const job = mine(await as.blake('app_state'), 'blake')[0];
  await as.blake('complete_chore', { assignment: job.id });
  await as.blake('undo_chore', { assignment: job.id });
  await as.jamie('say', { body: 'hello', audience: PEOPLE });
  const kinds = (await as.rowan('feed', { before_id: null, kinds: null, who: 'blake' })).map((p) => p.kind);
  assert.deepEqual(kinds.filter((k) => k !== 'badge').slice(0, 2), ['undo', 'done']);
  const only = await as.rowan('feed', { before_id: null, kinds: ['say'], who: null });
  assert.deepEqual(only.map((p) => p.body), ['hello']);
  assert.ok((await as.rowan('feed', { before_id: only[0].id, kinds: null, who: null })).every((p) => p.id < only[0].id));
});

test('poke: once every ten minutes per person', async () => {
  const { db, as } = await started();
  const [a, b] = mine(await as.blake('app_state'), 'blake');
  await db.q('update assignments set due = $1 where id = any($2)', [day(0), [a.id, b.id]]);
  await as.rowan('nudge', { assignment: a.id });
  await assert.rejects(as.rowan('nudge', { assignment: b.id }), /10 minutes/);
  await as.jamie('nudge', { assignment: a.id });
  await db.q(`update posts set created_at = created_at - interval '11 minutes' where kind = 'nudge'`);
  await as.rowan('nudge', { assignment: b.id });
});

test('evening nudge: at your own time, once, and only if something is left', async () => {
  const { db, as } = await started();
  const run = async (m) => (await db.q('select private.evening_nudge($1) as n', [m]))[0].n;
  await db.q('update assignments set due = $1 where week = $1', [day(0)]);
  await as.rowan('set_nudge', { at_time: '20:30' });
  await as.jamie('set_nudge', { at_time: null });
  await assert.rejects(as.jamie('set_nudge', { at_time: '25:00' }), /Pick a time/);
  assert.equal((await as.rowan('app_state')).nudgeAt, '20:30');
  assert.equal((await as.jamie('app_state')).nudgeAt, null);
  assert.equal(await run(19 * 60 + 2), 1); // Blake, on the default
  assert.equal(await run(19 * 60 + 5), 0); // not twice
  assert.equal(await run(20 * 60 + 25), 0);
  assert.equal(await run(20 * 60 + 30), 1);
  await db.setToday(day(1));
  await doAll(as, ['blake']);
  assert.equal(await run(19 * 60), 0); // all done, so silence
  assert.equal(await run(20 * 60 + 45), 0); // too late to be the evening nudge
});

test('clean weeks: a box, a streak, a bonus every fourth, and late ticks still count', async () => {
  const { db, as } = await started();
  const boxes = async (p) => (await as[p]('app_state')).boxes;
  assert.equal(await boxes('rowan'), 1);
  for (let w = 0; w < 4; w++) {
    await db.setToday(day(w * 7 + 6));
    const skip = w === 3 ? [mine(await as.jamie('app_state'), 'jamie')[0].id] : [];
    await doAll(as, ['rowan', 'jamie'], skip);
  }
  await db.setToday(day(28));
  const k = await as.rowan('app_state');
  assert.equal(k.streak, 4);
  assert.equal(k.boxes, 5);
  assert.ok(k.coinLog.some((x) => x.amount === 100 && /4 clean weeks/.test(x.reason)));
  assert.equal((await as.blake('app_state')).streak, 0);
  assert.equal((await as.blake('app_state')).boxes, 1);
  let c = await as.jamie('app_state');
  assert.equal(c.streak, 0);
  await as.jamie('complete_chore', { assignment: c.assignments.find((a) => a.status === 'missed' && a.assignee === 'jamie').id });
  c = await as.jamie('app_state');
  assert.equal(c.streak, 4);
  assert.equal(c.boxes, 5);
});

test('takeaway bar: shared rooms only, fills once, and carries on after it is claimed', async () => {
  const { as } = await started();
  await as.rowan('set_goal', { points: 20 });
  let s = await as.rowan('app_state');
  const v = view(s);
  const up = s.assignments.filter((a) => a.week === s.week && v.pool(a) !== HOUSE);
  for (const a of up) await as.rowan('complete_chore', { assignment: a.id });
  assert.equal((await as.blake('app_state')).goal.points, 0);
  await assert.rejects(as.rowan('claim_goal'), /isn't full/);
  await as.blake('pick_takeaway', { food: 'pizza' });
  for (const a of s.assignments.filter((x) => x.week === s.week && v.pool(x) === HOUSE)) await as.rowan('complete_chore', { assignment: a.id });
  s = await as.blake('app_state');
  assert.ok(s.goal.reached);
  assert.deepEqual(s.goal.picks, { blake: 'pizza' });
  assert.equal(s.posts.filter((p) => /Takeaway earned/.test(p.body)).length, 1);
  await assert.rejects(as.jamie('set_goal', { points: 500 }), /already full/);
  await as.jamie('claim_goal');
  s = await as.blake('app_state');
  assert.equal(s.goal.reached, false);
  assert.equal(s.goal.earned, 1);
  assert.ok(s.goal.points < 20 && s.goal.points > 0);
  assert.deepEqual(s.goal.picks, {});
});
