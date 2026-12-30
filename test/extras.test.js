import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto as crypto } from 'node:crypto';
import { startPush } from '../dev/push.js';
import { b64 } from '../supabase/functions/push/webpush.js';
import { day, mine, started } from './helpers.js';

const rich = (db) => db.q(`insert into coins (member_id, amount, reason) select id, 5000, 'test' from members`);

test('decorating: paid once, stays with the room, upstairs is private', async () => {
  const { db, as } = await started();
  await assert.rejects(as.blake('decorate', { room: 'kitchen', slot: 'ceiling', item: 'chandelier' }), /Not enough/);
  await rich(db);
  const before = (await as.rowan('app_state')).coins;
  await as.rowan('decorate', { room: 'bedroom', slot: 'wall', item: 'daisies' });
  let s = await as.jamie('app_state');
  assert.equal(s.rooms.find((r) => r.id === 'bedroom').decor.wall, 'daisies');
  assert.equal(before - (await as.rowan('app_state')).coins, 140);
  await as.jamie('decorate', { room: 'bedroom', slot: 'wall', item: null });
  await as.jamie('decorate', { room: 'bedroom', slot: 'wall', item: 'daisies' });
  assert.equal((await as.jamie('app_state')).coins, s.coins); // the room already has it
  const blake = JSON.stringify(await as.blake('app_state'));
  assert.ok(!/bedroom/i.test(blake) && !blake.includes('Daisies for'));
  await assert.rejects(as.blake('decorate', { room: 'bedroom', slot: 'wall', item: 'polka' }), /Pick a room/);
  await assert.rejects(as.blake('decorate', { room: 'kitchen', slot: 'floor', item: 'polka' }), /not in the shop/);
  s = await as.blake('app_state');
  assert.deepEqual(s.rooms.find((r) => r.id === 'kitchen').decor, {});
});

test('trades swap both things at once, and take them off whoever gave them', async () => {
  const { db, as } = await started();
  await rich(db);
  await as.rowan('buy_item', { item: 'cap' }); await as.blake('buy_item', { item: 'frog' });
  await as.rowan('save_avatar', { avatar: { hat: 'cap' } });
  await assert.rejects(as.jamie('offer_trade', { to_member: 'blake', give: 'cap', want: 'frog' }), /changed hands/);
  await as.rowan('offer_trade', { to_member: 'blake', give: 'cap', want: 'frog' });
  assert.equal((await as.jamie('app_state')).trades.length, 0);
  const [t] = (await as.blake('app_state')).trades;
  await assert.rejects(as.rowan('answer_trade', { trade_id: t.id, accept: true }), /up to them/);
  await assert.rejects(as.jamie('answer_trade', { trade_id: t.id, accept: true }), /sorted/);
  await as.blake('answer_trade', { trade_id: t.id, accept: true });
  const k = await as.rowan('app_state'), c = await as.blake('app_state');
  assert.ok(k.owned.includes('frog') && !k.owned.includes('cap') && c.owned.includes('cap') && !c.owned.includes('frog'));
  assert.equal(k.members.find((m) => m.id === 'rowan').avatar.hat, 'none');
  await assert.rejects(as.blake('answer_trade', { trade_id: t.id, accept: true }), /sorted/);
  // If one of the things is gone by the time they answer, nothing happens.
  await as.rowan('offer_trade', { to_member: 'blake', give: 'frog', want: 'cap' });
  await db.q(`delete from owned where member_id = 'rowan' and item_id = 'frog'`);
  assert.equal((await as.blake('app_state')).trades.length, 0);
});

test('events are a secret until they start, and leave when the next one does', async () => {
  const { db, as } = await started();
  await rich(db);
  const all = await db.q('select id, event, name from items where event is not null union all select id, event, name from decor where event is not null');
  const events = await db.q('select e.*, private.event_start(e, 2027)::text as from_day from events e');
  const quiet = JSON.stringify(await as.rowan('app_state'));
  const [{ last }] = await db.q('select private.shelf_on(private.today()) as last'); // the one that's just been
  for (const x of all) assert.equal(quiet.includes(`"${x.id}"`), x.event === last, x.id);
  for (const e of events) { assert.ok(!quiet.includes(e.blurb), e.id); if (e.id !== last) assert.ok(!quiet.includes(e.name), e.id); }
  await assert.rejects(as.rowan('buy_item', { item: (await db.q('select id from items where not private.on_sale(event) limit 1'))[0].id }), /not in the shop/);
  await db.q(`update settings set started_on = null`); // so jumping about the year doesn't replay a rota for each week
  const plus = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  for (const e of events) {
    const things = all.filter((x) => x.event === e.id);
    assert.ok(things.length > 0, e.id);
    assert.notEqual((await db.q('select private.event_on($1) as e', [plus(e.from_day, e.days)]))[0].e, e.id, `${e.id} ends`);
    assert.notEqual((await db.q('select private.event_on($1) as e', [plus(e.from_day, -1)]))[0].e, e.id, `${e.id} starts`);
    for (let i = 0; i < e.days; i++) assert.equal((await db.q('select private.event_on($1) as e', [plus(e.from_day, i)]))[0].e, e.id);
  }
  const e = events.find((x) => x.id === 'valentine'), item = (await db.q(`select id from items where event = 'valentine' order by price limit 1`))[0].id;
  await db.setToday(e.from_day);
  let s = await as.jamie('app_state');
  assert.equal(s.event.id, e.id);
  assert.equal(s.event.isNew, true);
  await as.jamie('saw_event');
  assert.equal((await as.jamie('app_state')).event.isNew, false);
  assert.equal((await as.rowan('app_state')).event.isNew, true);
  await as.jamie('buy_item', { item });
  await db.setToday(plus(e.from_day, e.days));
  s = await as.jamie('app_state');
  assert.equal(s.event, null);
  assert.ok(s.owned.includes(item) && s.items.some((i) => i.id === item));
  assert.equal(s.leftover.id, e.id);
  assert.ok(s.items.filter((i) => i.event).every((i) => i.event === e.id && i.price === i.full));
  const next = events.filter((x) => x.from_day > e.from_day).sort((a, b) => (a.from_day < b.from_day ? -1 : 1))[0];
  await db.setToday(plus(next.from_day, -1));
  assert.equal((await as.jamie('app_state')).leftover.id, e.id); // right up to the day before
  await db.setToday(next.from_day);
  s = await as.jamie('app_state');
  assert.equal(s.leftover, null);
  assert.deepEqual(s.items.filter((i) => i.event === e.id).map((i) => i.id), [item]); // only the one somebody has
  await db.setToday(plus(e.from_day, 365));
  assert.equal((await as.jamie('app_state')).event.isNew, true); // news again next year
});

test('event things are half price while it is on, then full price', async () => {
  const { db, as } = await started();
  await rich(db);
  await db.q('update settings set started_on = null');
  await db.setToday('2027-02-14'); // the last day
  let s = await as.jamie('app_state');
  const its = s.items.filter((i) => i.event && !i.boxOnly), [a, b] = its, dec = s.decor.find((d) => d.event);
  for (const x of [...its, dec]) assert.equal(x.price, x.full / 2);
  assert.ok(s.items.filter((i) => !i.event).every((i) => i.price === i.full));
  const coins = async (who) => (await as[who]('app_state')).coins, had = await coins('jamie');
  await as.jamie('buy_item', { item: a.id, price: a.price });
  assert.equal(await coins('jamie'), had - a.full / 2);
  await db.setToday('2027-02-15');
  await assert.rejects(as.jamie('buy_item', { item: b.id, price: b.price }), new RegExp(`sale just ended, so that's ${b.full} coins`));
  await assert.rejects(as.jamie('decorate', { room: 'kitchen', slot: dec.slot, item: dec.id, price: dec.price }), /sale just ended/);
  const then = await coins('jamie');
  await as.jamie('buy_item', { item: b.id, price: b.full });
  await as.jamie('decorate', { room: 'kitchen', slot: dec.slot, item: dec.id, price: dec.full });
  assert.equal(await coins('jamie'), then - b.full - dec.full);
  s = await as.jamie('app_state');
  assert.equal(s.items.find((i) => i.id === a.id).rarity, its.find((i) => i.id === a.id).rarity); // a sale doesn't make it common
});

test('there is always one event on the shelf, for years to come', async () => {
  const { db } = await started();
  const rows = await db.q(`select d::date::text d, private.event_on(d::date) as on_, private.shelf_on(d::date) as shelf from generate_series('2026-12-28'::date, '2030-12-31', '1 day') d`);
  rows.forEach((r, i) => {
    assert.ok(r.shelf, r.d);
    if (r.on_) assert.equal(r.shelf, r.on_, r.d);
    else if (i && rows[i - 1].shelf) assert.equal(r.shelf, rows[i - 1].shelf, r.d); // things only change when something new starts
  });
  for (const [d, id] of [['2027-01-02', 'newyear'], ['2027-01-03', null], ['2027-02-14', 'valentine'], ['2027-03-17', 'patrick']]) assert.equal(rows.find((r) => r.d === d).on_, id, d);
});

test('Easter moves, and an event can run over New Year', async () => {
  const { db } = await started();
  const [r] = await db.q(`select private.easter(2024)::text a, private.easter(2025)::text b, private.easter(2026)::text c, private.easter(2027)::text d, private.easter(2038)::text e`);
  assert.deepEqual(Object.values(r), ['2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28', '2038-04-25']);
  assert.equal((await db.q(`select private.event_on('2028-01-01') as e`))[0].e, (await db.q(`select private.event_on('2027-12-31') as e`))[0].e);
});

test('the Done button works once, for that person and that chore, without signing in', async () => {
  const { db, as } = await started();
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  await startPush(db, async () => new Response('', { status: 201 }));
  await as.jamie('save_push', { endpoint: 'https://web.push.apple.com/c', p256dh: b64(await crypto.subtle.exportKey('raw', pair.publicKey)), auth: b64(crypto.getRandomValues(new Uint8Array(16))) });
  await db.setToday(day(6));
  await db.q('select private.morning(450)');
  const [{ body }] = await db.q(`delete from net.queue returning body`);
  assert.equal(body.to[0], 'jamie');
  assert.ok(body.buttons.length >= 1 && body.buttons.length <= 2);
  const before = await as.jamie('app_state'), late = mine(before, 'jamie').length;
  const said = await db.rpc(null, 'alert_done', { code: body.buttons[0].code });
  assert.match(said, /: \+\d+ coins$/);
  assert.equal(mine(await as.jamie('app_state'), 'jamie').length, late - 1);
  await assert.rejects(db.rpc(null, 'alert_done', { code: body.buttons[0].code }), /expired/);
  assert.ok(!JSON.stringify(await as.rowan('app_state')).includes(body.buttons.at(-1).code));
  if (body.buttons[1]) {
    await db.q(`update alert_codes set created_at = now() - interval '25 hours'`);
    await assert.rejects(db.rpc(null, 'alert_done', { code: body.buttons[1].code }), /expired/);
  }
});
