import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startPush } from '../dev/push.js';
import { MON, PEOPLE, day, doAll, mine, started } from './helpers.js';

async function home() {
  const h = await started();
  await startPush(h.db, async () => new Response('', { status: 201 }));
  for (const p of PEOPLE) await h.db.q(`insert into push_subs (member_id, endpoint, p256dh, auth) values ($1, $2, 'x', 'x')`, [p, `https://web.push.apple.com/${p}`]);
  /** What has been sent since last time, as [{ to, title, message, open }]. */
  const sent = async () => (await h.db.q('delete from net.queue returning body')).map((r) => r.body);
  return { ...h, sent };
}
const post = (s, body) => s.posts.find((p) => p.body === body);

test('tapping a reaction adds yours, tapping again takes it back', async () => {
  const { as } = await home();
  await as.jamie('say', { body: 'Kettle is on', audience: PEOPLE });
  const { id } = post(await as.rowan('app_state'), 'Kettle is on');
  await as.rowan('react', { post: id, emoji: '❤️' }); await as.blake('react', { post: id, emoji: '❤️' }); await as.blake('react', { post: id, emoji: '😂' });
  assert.deepEqual(post(await as.jamie('app_state'), 'Kettle is on').reacts, { '❤️': ['rowan', 'blake'], '😂': ['blake'] });
  assert.deepEqual((await as.rowan('feed', { before_id: null, kinds: ['say'], who: null }))[0].reacts['❤️'], ['rowan', 'blake']);
  await as.blake('react', { post: id, emoji: '❤️' }); await as.blake('react', { post: id, emoji: '😂' });
  assert.deepEqual(post(await as.jamie('app_state'), 'Kettle is on').reacts, { '❤️': ['rowan'] });
  await as.blake('cheer', { post: id }); // an app that hasn't updated yet
  const p = post(await as.jamie('app_state'), 'Kettle is on');
  assert.deepEqual([p.reacts['👏'], p.cheers], [['blake'], ['blake']]);
  for (const emoji of ['<b>', 'x', null]) await assert.rejects(as.rowan('react', { post: id, emoji }), /Pick one/);
});

test('the app and the server know the same reactions', async () => {
  const { as } = await home(), src = await readFile(new URL('../site/js/app.js', import.meta.url), 'utf8');
  const list = [...src.match(/const REACTIONS = \{(.+?)\};/)[1].matchAll(/'([^']+)': '/g)].map((m) => m[1]);
  assert.equal(list.length, 10);
  await as.jamie('say', { body: 'Hi', audience: PEOPLE });
  const { id } = post(await as.rowan('app_state'), 'Hi');
  for (const emoji of list) await as.rowan('react', { post: id, emoji });
  assert.equal(Object.keys(post(await as.rowan('app_state'), 'Hi').reacts).length, list.length);
});

test('old claps carry over, and re-running setup changes nothing after that', async () => {
  const { db, as } = await home();
  await as.jamie('say', { body: 'Old one', audience: PEOPLE });
  await db.q(`update posts set cheers = '{rowan,blake}', reacts = '{}' where body = 'Old one'`);
  await db.setup();
  const { id, reacts } = post(await as.jamie('app_state'), 'Old one');
  assert.deepEqual(reacts, { '👏': ['rowan', 'blake'] });
  await as.rowan('react', { post: id, emoji: '👏' }); await as.blake('react', { post: id, emoji: '👏' });
  await db.setup();
  assert.deepEqual(post(await as.jamie('app_state'), 'Old one').reacts, {});
});

test('messages reach the people they were for, and only them', async () => {
  const { as, sent } = await home(); await sent();
  await as.rowan('say', { body: 'Pizza?', audience: PEOPLE });
  assert.deepEqual((await sent()).map((x) => [x.to, x.title, x.message, x.open]), ['jamie', 'blake'].map((x) => [[x], 'Rowan', 'Pizza?', 'board']));
  await as.rowan('say', { body: 'Just us', audience: ['jamie'] });
  assert.deepEqual((await sent()).map((x) => x.to), [['jamie']]);
  const { id } = post(await as.jamie('app_state'), 'Just us');
  await as.blake('react', { post: id, emoji: '👍' }); // Blake can't see it, so nothing happens
  assert.deepEqual([await sent(), post(await as.jamie('app_state'), 'Just us').reacts], [[], {}]);
});

test('a reaction alerts whoever wrote the message, once', async () => {
  const { as, sent } = await home();
  await as.jamie('say', { body: 'New bins', audience: PEOPLE });
  const { id } = post(await as.rowan('app_state'), 'New bins'); await sent();
  await as.rowan('react', { post: id, emoji: '🔥' });
  assert.deepEqual((await sent()).map((x) => [x.to, x.title, x.message, x.open]), [[['jamie'], 'Rowan reacted 🔥', 'New bins', 'board']]);
  for (const emoji of ['🔥', '🔥', '😂', '👏']) await as.rowan('react', { post: id, emoji });
  await as.jamie('react', { post: id, emoji: '👍' });
  assert.deepEqual(await sent(), []);
  await as.blake('react', { post: id, emoji: '👍' });
  assert.equal((await sent()).length, 1);
  await doAll(as, ['jamie']); await sent(); // reacting to a finished chore is only for the Board
  const done = (await as.rowan('app_state')).posts.find((p) => p.kind === 'done' && p.member === 'jamie');
  await as.rowan('react', { post: done.id, emoji: '🎉' });
  assert.deepEqual(await sent(), []);
});

test('Monday brings one alert about the new rota, other days just the chores', async () => {
  const { db, as, sent } = await home();
  await db.setToday(day(2)); await db.q('select private.morning(450)');
  for (const x of await sent()) assert.equal(x.title, 'Today\'s chores');
  await db.setToday(day(7)); await db.q('select private.roll()');
  assert.deepEqual(await sent(), []); // the week turns over at midnight, quietly
  await as.blake('add_away', { from_day: day(7), to_day: day(9), note: '', ask: false }); await sent();
  await db.q('select private.morning(450)');
  const out = await sent(), s = await as.jamie('app_state');
  assert.deepEqual(out.map((x) => x.to[0]).sort(), ['jamie', 'rowan']); // Blake's away
  for (const x of out) {
    const jobs = mine(s, x.to[0]);
    assert.match(x.title, /rota is out/); assert.equal(x.open, 'rota');
    assert.ok(x.message.startsWith(`${jobs.length} chore`) && x.message.includes(`${jobs.reduce((n, a) => n + a.points, 0)} points`), x.message);
    assert.equal(x.message.includes('Today:'), jobs.some((a) => a.due === day(7)));
  }
});

test('asking for cover on many chores is one alert each, without upstairs leaking', async () => {
  const { as, sent } = await home(); await sent();
  const n = await as.jamie('add_away', { from_day: MON, to_day: day(6), note: 'Family', ask: true });
  const s = await as.jamie('app_state'), out = await sent();
  assert.ok(n > 2);
  assert.deepEqual(out.map((x) => x.to[0]).sort(), ['blake', 'rowan']);
  const shared = new Set((await as.blake('app_state')).chores.map((c) => c.name)), hers = s.requests.map((q) => s.chores.find((c) => c.id === s.assignments.find((a) => a.id === q.assignment).chore).name);
  const toBlake = out.find((x) => x.to[0] === 'blake').message;
  assert.ok(hers.some((x) => !shared.has(x)));
  for (const name of hers) assert.equal(toBlake.includes(name), shared.has(name), name);
});

test('things that are only news stay on the Board', async () => {
  const { as, sent } = await home(); await sent();
  await as.rowan('add_guests', { on_day: day(4), note: 'Film night' });
  await as.jamie('add_away', { from_day: day(8), to_day: day(9), note: '', ask: false });
  await as.jamie('add_shopping', { item: 'Sponges', audience: PEOPLE });
  await as.jamie('complete_chore', { assignment: mine(await as.jamie('app_state'), 'jamie')[0].id });
  assert.deepEqual(await sent(), []);
});

test('everyone can see whose alerts are on, but not where they go', async () => {
  const { db, as } = await started(), p = { endpoint: 'https://web.push.apple.com/secret-address', p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) };
  const bells = async (who) => (await as[who]('app_state')).members.filter((m) => m.alerts).map((m) => m.id);
  assert.deepEqual(await bells('blake'), []);
  const was = await as.blake('app_version');
  await as.jamie('save_push', p);
  assert.notEqual(await as.blake('app_version'), was); // other phones notice
  for (const who of PEOPLE) assert.deepEqual(await bells(who), ['jamie']);
  assert.ok(!JSON.stringify(await as.blake('app_state')).includes('secret-address'));
  await as.jamie('remove_push', { endpoint: p.endpoint });
  assert.deepEqual(await bells('blake'), []);
});
