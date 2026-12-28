import test from 'node:test';
import assert from 'node:assert/strict';
import { day, HOUSE, loads, mine, PEOPLE, started, view } from './helpers.js';

test('badges: one roll per chore, no re-rolls, and the advertised odds', async () => {
  const { db, as } = await started();
  const job = mine(await as.caleb('app_state'), 'caleb')[0];
  await as.caleb('complete_chore', { assignment: job.id });
  const [first] = (await as.caleb('app_state')).drops;
  await db.q('update badge_drops set tier = 1');
  for (let i = 0; i < 5; i++) { await as.caleb('undo_chore', { assignment: job.id }); assert.equal((await as.caleb('app_state')).drops.length, 0); await as.caleb('complete_chore', { assignment: job.id }); }
  const { drops } = await as.caleb('app_state');
  assert.deepEqual([drops.length, drops[0].id, drops[0].tier], [1, first.id, 1]);
  const odds = await db.q('select private.badge_tier(g / 10000.0) as t, count(*)::int as n from generate_series(0, 9999) g group by 1 order by 1');
  assert.deepEqual(odds.map((o) => o.n), [8000, 1500, 400, 100]);
});

test('badges and photos from upstairs never reach Caleb', async () => {
  const { as } = await started();
  const s = await as.kamil('app_state'), v = view(s);
  const up = mine(s, 'kamil').find((a) => v.pool(a) !== HOUSE), down = mine(s, 'kamil').find((a) => v.pool(a) === HOUSE);
  const jpeg = '/9j/' + 'A'.repeat(400);
  await assert.rejects(as.kamil('add_photo', { assignment: up.id, kind: 'after', data: jpeg }), /Tick it off first/);
  for (const a of [up, down]) { await as.kamil('add_photo', { assignment: a.id, kind: 'before', data: jpeg }); await as.kamil('complete_chore', { assignment: a.id }); }
  const before = (await as.kamil('app_state')).coins;
  for (const a of [up, down, up]) await as.kamil('add_photo', { assignment: a.id, kind: 'after', data: jpeg });
  assert.equal((await as.kamil('app_state')).coins - before, 10); // 5 each, and not twice for a retake
  await assert.rejects(as.chloe('add_photo', { assignment: up.id, kind: 'after', data: jpeg }), /doing it/);
  await assert.rejects(as.kamil('add_photo', { assignment: up.id, kind: 'after', data: '/9j/"><script>' + 'A'.repeat(200) }), /didn't work/);
  const all = await as.caleb('photos_of', { assignment: null, before_id: null });
  assert.deepEqual(all.map((p) => p.assignment), [down.id]);
  assert.equal(all[0].hasBefore, true);
  assert.deepEqual(await as.caleb('photos_of', { assignment: up.id, before_id: null }), []);
  assert.equal((await as.chloe('photos_of', { assignment: up.id, before_id: null })).length, 2);
  await assert.rejects(as.caleb('delete_photo', { photo: all[0].id }), /your own/);
  assert.ok((await as.caleb('app_state')).drops.every((d) => d.assignment === down.id));
});

test('mystery boxes: advertised odds, never a repeat, and the best things are box-only', async () => {
  const { db, as } = await started();
  const rows = await db.q(`select private.rarity(i.price) as tier, count(*)::int as n from
    (select private.draw_item('kamil', g / 1000.0) as id from generate_series(0, 999) g offset 0) d join items i on i.id = d.id group by 1 order by 1`);
  assert.deepEqual(rows.map((r) => r.n), [550, 250, 130, 50, 20]);
  const { items } = await as.kamil('app_state');
  const special = items.filter((i) => i.boxOnly);
  assert.equal(special.length, 68);
  for (const tier of [0, 1, 2, 3, 4]) assert.ok(special.some((i) => i.rarity === tier), `no box-only item in tier ${tier}`);
  assert.ok(items.filter((i) => i.rarity === 4).every((i) => i.boxOnly)); // legendaries can't be bought
  await db.q(`insert into coins (member_id, amount, reason) values ('kamil', 9999, 'test')`);
  await assert.rejects(as.kamil('buy_item', { item: special[0].id }), /mystery boxes/);
  await assert.rejects(as.kamil('save_avatar', { avatar: { [special[0].slot]: special[0].id } }), /don't own/);
  await as.kamil('buy_box');
  for (let i = 0; i < 2; i++) await as.kamil('open_box');
  assert.equal((await as.kamil('app_state')).owned.length, 2);
  await assert.rejects(as.kamil('open_box'), /No boxes/);
  await db.q(`insert into boxes (member_id, reason) select 'chloe', 'test' from generate_series(1, 60)`);
  for (let i = 0; i < 61; i++) assert.ok((await as.chloe('open_box')).item, `box ${i} was empty`);
  assert.equal((await as.chloe('app_state')).owned.length, 61);
  await db.q(`insert into owned select 'kamil', id from items on conflict do nothing`);
  await as.kamil('buy_box');
  assert.deepEqual(await as.kamil('open_box'), { coins: 300 });
});

test('checklists are optional, shared, and survive an edit from an older app', async () => {
  const { as } = await started();
  const c = (await as.caleb('app_state')).chores[0];
  await as.caleb('save_chore', { c: { ...c, steps: [' Sweep ', '', 'Mop', 'Sweep'] } });
  let s = await as.kamil('app_state');
  assert.deepEqual(s.chores.find((x) => x.id === c.id).steps, ['Sweep', 'Mop']);
  assert.match(s.posts[0].body, /changed .*checklist/);
  const a = s.assignments.find((x) => x.chore === c.id);
  await as.caleb('check_step', { assignment: a.id, step: 'Mop', done: true });
  assert.deepEqual((await as.kamil('app_state')).assignments.find((x) => x.id === a.id).checked, ['Mop']);
  await assert.rejects(as.caleb('check_step', { assignment: a.id, step: 'Dance', done: true }), /changed/);
  const { steps, ...old } = c;
  await as.caleb('save_chore', { c: old });
  s = await as.kamil('app_state');
  assert.deepEqual(s.chores.find((x) => x.id === c.id).steps, ['Sweep', 'Mop']);
});

test('likes and hates steer who gets what without tilting the points', async () => {
  const { db, as } = await started();
  let s = await as.caleb('app_state');
  const v = view(s), shared = s.chores.filter((c) => c.people.length === 3);
  const count = async (id) => { let n = 0; for (let w = 1; w <= 8; w++) { await db.setToday(day(w * 7)); s = await as.caleb('app_state'); n += s.assignments.filter((a) => a.week === s.week && a.chore === id && a.assignee === 'caleb').length; } return n; };
  const recycling = shared.find((c) => /recycling/i.test(c.name)).id, mop = shared.find((c) => /mop/i.test(c.name)).id;
  await as.caleb('set_feeling', { chore: recycling, feeling: 1 });
  await as.caleb('set_feeling', { chore: mop, feeling: -1 });
  assert.equal((await as.kamil('app_state')).chores.find((c) => c.id === mop).myFeeling, 0); // private
  const loved = await count(recycling);
  const hated = (await db.q(`select count(*)::int as n from assignments where chore_id = $1 and assignee = 'caleb' and week > $2`, [mop, day(0)]))[0].n;
  assert.ok(loved > hated, `loved ${loved}, hated ${hated}`);
  const [r] = await db.q(`select max(t) - min(t) as gap from (select z.assignee, sum(z.points) as t from assignments z join chores c on c.id = z.chore_id
    join rooms r on r.id = c.room_id where cardinality(r.people) = 3 and z.week between $1 and $2 group by 1) x`, [day(7), day(56)]);
  assert.ok(Number(r.gap) <= 12, `gap over 8 weeks: ${r.gap}`);
  assert.ok(v);
});

test('hating everything changes nothing', async () => {
  const a = await started(), b = await started();
  for (const c of (await b.as.caleb('app_state')).chores) await b.as.caleb('set_feeling', { chore: c.id, feeling: -1 });
  assert.deepEqual(loads(await a.as.kamil('app_state'), day(7), HOUSE), loads(await b.as.kamil('app_state'), day(7), HOUSE));
});

test('shopping list: shared, or just the two upstairs', async () => {
  const { as } = await started();
  await as.caleb('add_shopping', { item: 'Bin bags', audience: PEOPLE });
  await as.chloe('add_shopping', { item: 'Bath bomb', audience: ['kamil'] });
  assert.deepEqual((await as.caleb('app_state')).shopping.map((x) => x.name), ['Bin bags']);
  const list = (await as.kamil('app_state')).shopping;
  assert.equal(list.length, 2);
  await as.caleb('got_shopping', { item_id: list[1].id, got: true }); // can't touch what he can't see
  await as.kamil('got_shopping', { item_id: list[0].id, got: true });
  assert.deepEqual((await as.kamil('app_state')).shopping.map((x) => x.got), ['kamil', null]);
  assert.ok(!JSON.stringify(await as.caleb('app_state')).includes('Bath bomb'));
  await as.kamil('got_shopping', { item_id: list[0].id, got: false });
  assert.equal((await as.kamil('app_state')).shopping[0].got, null);
});
