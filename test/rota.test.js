import test from 'node:test';
import assert from 'node:assert/strict';
import { day, HOUSE, PEOPLE, started, loads, mine, doAll } from './helpers.js';

test('each week is shared out evenly, and chores rotate', async () => {
  const { db, as } = await started();
  const doers = {};
  for (let w = 0; w < 6; w++) {
    await db.setToday(day(w * 7));
    const s = await as.rowan('app_state');
    for (const [pool, n] of [[HOUSE, 3], ['jamie,rowan', 2]]) {
      const l = Object.values(loads(s, s.week, pool));
      assert.equal(l.length, n);
      assert.ok(Math.max(...l) - Math.min(...l) <= 4, `week ${w} ${pool}: ${l}`);
    }
    for (const a of s.assignments.filter((a) => a.week === s.week)) (doers[a.chore] ??= new Set()).add(a.assignee);
    await doAll(as, PEOPLE);
  }
  const s = await as.rowan('app_state');
  for (const c of s.chores.filter((c) => c.everyWeeks === 1 && !c.everyDays)) assert.equal(doers[c.id].size, c.people.length, `${c.name} rotates`);
  const bal = s.balances.map((b) => +b.balance);
  assert.ok(Math.max(...bal.map(Math.abs)) <= 3, `stays level over time: ${bal}`);
});

test('missed chores come back as a bigger week; whoever covered gets a lighter one', async () => {
  const { db, as } = await started();
  const s = await as.blake('app_state');
  const his = mine(s, 'blake');
  const lost = his.reduce((n, a) => n + a.points, 0);
  // Jamie does all of Blake's, for the points.
  await doAll(as, ['rowan', 'jamie']);
  for (const a of his) await as.jamie('complete_chore', { assignment: a.id });
  await db.setToday(day(7));
  const next = await as.blake('app_state');
  const l = loads(next, next.week, HOUSE);
  assert.ok(lost > 5);
  assert.ok(l.blake > l.rowan && l.rowan > l.jamie, JSON.stringify(l));
  // Everyone does their bit from here on, so things level out again.
  for (let w = 1; w < 5; w++) { await db.setToday(day(w * 7)); await doAll(as, PEOPLE); }
  await db.setToday(day(35));
  const end = (await as.blake('app_state')).balances.map((b) => +b.balance);
  assert.ok(Math.max(...end) - Math.min(...end) <= 5, `levelled out: ${end}`);
});

test('forgot to tick on Sunday: Monday still counts, Wednesday does not', async () => {
  const { db, as } = await started();
  const jobs = mine(await as.blake('app_state'), 'blake');
  await db.setToday(day(7));
  await as.blake('app_state');
  const bal = async () => +(await as.blake('app_state')).balances.find((b) => b.member === 'blake' && b.pool === HOUSE).balance;
  const before = await bal();
  await as.blake('complete_chore', { assignment: jobs[0].id });
  assert.equal(await bal() - before, jobs[0].points);
  await db.setToday(day(9));
  await assert.rejects(as.blake('complete_chore', { assignment: jobs[1].id }), /Too late/);
});

test('a few weeks with nobody opening the app does not break it', async () => {
  const { db, as } = await started();
  await db.setToday(day(30));
  const s = await as.rowan('app_state');
  assert.equal(s.week, day(28));
  assert.ok(mine(s, 'rowan').length > 0);
  assert.ok(s.assignments.filter((a) => a.week === s.week).every((a) => a.due >= day(30)));
});
