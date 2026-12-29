import test from 'node:test';
import assert from 'node:assert/strict';
import { startPush } from '../dev/push.js';
import { day, HOUSE, started, view, loads, mine, doAll, PEOPLE } from './helpers.js';

const save = (as, c, more) => as.kamil('save_chore', { c: { ...c, ...more } });

test('every 10 days means every 10 days, whatever week it lands in', async () => {
  const { db, as } = await started();
  let s = await as.kamil('app_state');
  const c = s.chores.find((x) => x.everyDays === 10), seen = new Set(), first = c.nextOn;
  for (let w = 0; w < 6; w++) { await db.setToday(day(w * 7)); s = await as.kamil('app_state'); for (const a of s.assignments) if (a.chore === c.id) seen.add(a.due); await doAll(as, PEOPLE); }
  assert.deepEqual([...seen].sort().slice(0, 5), [0, 10, 20, 30, 40].map((n) => new Date(Date.parse(first) + n * 864e5).toISOString().slice(0, 10)).slice(0, seen.size));
  assert.ok(seen.size >= 4);
  // Saving without changing the rhythm keeps it. Picking another day restarts it from there.
  s = await as.kamil('app_state');
  const now = s.chores.find((x) => x.id === c.id);
  await save(as, now);
  assert.equal((await as.kamil('app_state')).chores.find((x) => x.id === c.id).nextOn, now.nextOn);
  await save(as, now, { nextOn: day(43) });
  assert.equal((await as.kamil('app_state')).assignments.find((a) => a.chore === c.id && a.week === day(42)).due, day(43));
  await assert.rejects(save(as, now, { everyDays: 1 }), /every 2/);
  await save(as, now, { everyDays: null, everyWeeks: 2 });
  assert.equal((await as.kamil('app_state')).chores.find((x) => x.id === c.id).everyDays, null);
});

test('a chore can lead to a reminder, started by hand or by ticking it', async () => {
  const { db, as } = await started();
  const sent = [];
  const deliver = await startPush(db, async () => new Response('', { status: 201 }));
  let s = await as.kamil('app_state');
  const a = mine(s, 'kamil')[0], c = s.chores.find((x) => x.id === a.chore);
  await assert.rejects(as.kamil('start_timer', { assignment: a.id }), /no reminder/);
  await save(as, c, { thenText: 'Hang it up', thenMins: 60 });
  await as.kamil('start_timer', { assignment: a.id });
  s = await as.kamil('app_state');
  assert.equal(s.timers[0].body, 'Hang it up');
  assert.equal((await as.caleb('app_state')).timers.length, 0);
  await db.q(`update timers set at = now() - interval '1 minute'`);
  await db.q('select private.tick()');
  await db.q('select private.tick()');
  assert.deepEqual((await db.q('select sent from timers')), [{ sent: true }]);
  await as.kamil('complete_chore', { assignment: a.id }); // already running, so ticking doesn't start another
  assert.equal((await db.q('select * from timers')).length, 1);
  await as.kamil('clear_timer', { assignment: a.id });
  assert.equal((await as.kamil('app_state')).timers.length, 0);
  // Ticking starts one too, and undoing the tick calls it off.
  const b = mine(await as.chloe('app_state'), 'chloe').find((x) => x.chore !== a.chore), d = (await as.chloe('app_state')).chores.find((x) => x.id === b.chore);
  await as.chloe('save_chore', { c: { ...d, thenText: 'Turn it off', thenMins: 30 } });
  await as.chloe('complete_chore', { assignment: b.id });
  assert.equal((await as.chloe('app_state')).timers.length, 1);
  await as.chloe('undo_chore', { assignment: b.id });
  assert.equal((await as.chloe('app_state')).timers.length, 0);
  assert.ok(deliver && sent);
});

test('supplies are saved with the chore, and go on the list only once', async () => {
  const { as } = await started();
  const s = await as.kamil('app_state'), c = s.chores.find((x) => x.room === 'kitchen');
  await save(as, c, { supplies: [' Bin bags ', 'bin bags', '', 'Bleach'] });
  assert.deepEqual((await as.caleb('app_state')).chores.find((x) => x.id === c.id).supplies, ['Bin bags', 'Bleach']);
  const people = s.rooms.find((r) => r.id === 'kitchen').people;
  await as.kamil('add_shopping', { item: 'Bleach', audience: people });
  await as.caleb('add_shopping', { item: 'bleach', audience: people });
  assert.equal((await as.chloe('app_state')).shopping.length, 1);
});

test('a dirty room brings its next chore forward, once a day, and never shows upstairs to Caleb', async () => {
  const { as } = await started();
  let s = await as.kamil('app_state');
  const who = await as.kamil('flag_room', { room: 'bathroom' });
  assert.ok(['kamil', 'chloe'].includes(who));
  s = await as.chloe('app_state');
  assert.ok(s.assignments.some((a) => view(s).chore[a.chore].room === 'bathroom' && a.due === day(0) && a.week === day(0)));
  assert.equal(s.rooms.find((r) => r.id === 'bathroom').dirty, 'kamil');
  assert.ok(!/bathroom/i.test(JSON.stringify(await as.caleb('app_state'))));
  await assert.rejects(as.chloe('flag_room', { room: 'bathroom' }), /flagged today/);
  await assert.rejects(as.caleb('flag_room', { room: 'bedroom' }), /Pick a room/);
  const job = s.assignments.find((a) => view(s).chore[a.chore].room === 'bathroom' && a.status === 'open' && a.week === day(0));
  await as.chloe('complete_chore', { assignment: job.id });
  assert.equal((await as.chloe('app_state')).rooms.find((r) => r.id === 'bathroom').dirty, null);
  // Nothing left in there this week? Someone gets a quick tidy, and nobody else's list moves.
  const before = await as.kamil('app_state');
  for (const a of before.assignments.filter((x) => x.week === day(0) && x.status === 'open' && view(before).chore[x.chore].room === 'hall')) await as.kamil('complete_chore', { assignment: a.id });
  await as.caleb('flag_room', { room: 'hall' });
  s = await as.kamil('app_state');
  const extra = s.assignments.filter((a) => a.week === day(0) && a.status === 'open' && view(s).chore[a.chore].room === 'hall');
  assert.equal(extra.length, 1);
  assert.equal(extra[0].due, day(0));
});

test('a busy week: less next week, owed and made up later, and cover now', async () => {
  const { db, as } = await started();
  const normal = loads(await as.kamil('app_state'), day(7), HOUSE);
  await as.caleb('set_busy', { next_week: true, is_on: true });
  const light = loads(await as.kamil('app_state'), day(7), HOUSE);
  assert.ok(light.caleb <= normal.caleb * 0.65, JSON.stringify([normal, light]));
  await as.caleb('set_busy', { next_week: true, is_on: false });
  assert.deepEqual(Object.values(loads(await as.kamil('app_state'), day(7), HOUSE)).reduce((a, b) => a + b), Object.values(normal).reduce((a, b) => a + b));
  await as.caleb('set_busy', { next_week: true, is_on: true });
  await doAll(as, PEOPLE); await db.setToday(day(7)); await doAll(as, PEOPLE); await db.setToday(day(14));
  const later = loads(await as.kamil('app_state'), day(14), HOUSE);
  assert.ok(later.caleb > later.kamil && later.caleb > later.chloe, `makes it up: ${JSON.stringify(later)}`);
  // This week is already shared out, so it asks for cover on about half.
  const open = mine(await as.chloe('app_state'), 'chloe', day(14)), n = await as.chloe('set_busy', { next_week: false, is_on: true });
  assert.ok(n > 0 && n < open.length);
  const s = await as.caleb('app_state');
  assert.ok(s.requests.every((q) => s.assignments.some((a) => a.id === q.assignment)));
  assert.equal(await as.chloe('set_busy', { next_week: false, is_on: true }), 0);
});

test('people over: shared chores move up, upstairs stays put, nobody gets extra', async () => {
  const { as } = await started();
  const before = await as.kamil('app_state');
  const moved = await as.caleb('add_guests', { on_day: day(3), note: 'Pizza' });
  const s = await as.kamil('app_state'), v = view(s);
  assert.ok(moved > 0);
  assert.deepEqual(loads(s, day(0), HOUSE), loads(before, day(0), HOUSE));
  for (const a of s.assignments.filter((x) => x.week === day(0))) {
    const was = before.assignments.find((x) => x.id === a.id);
    if (v.pool(a) !== HOUSE) assert.equal(a.due, was.due);
    else if (a.due !== was.due) assert.ok(was.due >= day(3) && a.due < day(3));
  }
  assert.equal(s.guests[0].note, 'Pizza');
  await assert.rejects(as.kamil('add_guests', { on_day: day(3), note: '' }), /already/);
  await as.kamil('remove_guests', { guest_id: s.guests[0].id }); // not Kamil's to remove
  assert.equal((await as.caleb('app_state')).guests.length, 1);
  await as.caleb('add_guests', { on_day: day(12), note: '' });
  const next = await as.kamil('app_state');
  await as.caleb('remove_guests', { guest_id: next.guests[1].id });
  assert.equal((await as.caleb('app_state')).guests.length, 1);
});

test('clean together: optional, one bonus each, only for those who joined', async () => {
  const { db, as } = await started();
  const soon = new Date(Date.now() + 36e5), on_day = soon.toLocaleDateString('en-CA', { timeZone: 'Europe/Dublin' }), at_time = soon.toLocaleTimeString('en-GB', { timeZone: 'Europe/Dublin', hour: '2-digit', minute: '2-digit' });
  await as.kamil('plan_cleanup', { on_day, at_time, mins: 30 });
  await assert.rejects(as.chloe('plan_cleanup', { on_day, at_time, mins: 30 }), /already one/);
  const { cleanup } = await as.chloe('app_state');
  await as.chloe('join_cleanup', { cleanup_id: cleanup.id, going: true });
  await db.q(`update cleanups set starts = now() - interval '1 minute'`);
  const earn = async (who, i) => { const s = await as[who]('app_state'), a = mine(s, who)[i]; await as[who]('complete_chore', { assignment: a.id }); return (await as[who]('app_state')).coins - s.coins - a.points * 10; };
  assert.equal(await earn('kamil', 0), 15);
  assert.equal(await earn('kamil', 0), 0);
  assert.equal(await earn('caleb', 0), 0);
  await as.kamil('join_cleanup', { cleanup_id: cleanup.id, going: false });
  assert.equal((await as.chloe('app_state')).cleanup, null);
});
