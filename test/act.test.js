import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { fileList } from '../dev/files.js';
import { PEOPLE, mine, started } from './helpers.js';

test('act does one thing and sends the new state back with it', async () => {
  const { as } = await started(), before = await as.rowan('app_state'), a = mine(before, 'rowan')[0];
  const done = await as.rowan('act', { fn: 'complete_chore', args: { assignment: a.id } });
  assert.equal(done.out, null);
  assert.equal(done.state.assignments.find((x) => x.id === a.id).status, 'done');
  assert.ok(done.state.coins > before.coins);
  assert.equal(+done.state.version.split(':')[0], +before.version.split(':')[0] + 1);
  const { version, ...state } = done.state;
  const { version: _, ...asked } = await as.rowan('app_state');
  assert.deepEqual(state, asked); // the same thing app_state would have said
});

test('act passes every kind of value along, and leaves defaults alone', async () => {
  const { as } = await started();
  let { state } = await as.jamie('act', { fn: 'say', args: { body: 'It’s “quoted” \'; drop table posts; --', audience: PEOPLE } }); // text and lists, two left out
  assert.equal(state.posts[0].body, 'It’s “quoted” \'; drop table posts; --');
  const id = state.posts[0].id;
  ({ state } = await as.rowan('act', { fn: 'say', args: { body: 'Hm', audience: [], reply_to: id, photo: null } }));
  assert.equal(state.posts[0].replyTo, id);
  const chore = state.chores.find((c) => c.people.length === 3).id;
  ({ state } = await as.rowan('act', { fn: 'vote_all', args: { votes: { [chore]: 7 } } })); // json
  assert.equal(state.chores.find((c) => c.id === chore).myVote, 7);
  ({ state } = await as.rowan('act', { fn: 'set_nudge', args: { at_time: null } }));
  assert.equal(state.nudgeAt, null);
  const away = await as.rowan('act', { fn: 'add_away', args: { from_day: state.today, to_day: state.today, note: '', ask: false } }); // dates and yes/no
  assert.equal(typeof away.out, 'number');
  assert.equal(away.state.away.length, 1);
});

test('act can only do what that person could do anyway', async () => {
  const { db, as } = await started(), s = await as.rowan('app_state');
  await assert.rejects(db.rpc(null, 'act', { fn: 'say', args: {} }));
  for (const fn of ['act', 'app_state', 'pg_sleep', 'nope', 'say(); --']) await assert.rejects(as.rowan('act', { fn, args: {} }), /newer version/, fn);
  const up = s.assignments.find((x) => x.status === 'open' && s.rooms.find((r) => r.id === s.chores.find((c) => c.id === x.chore).room).people.length === 2);
  await assert.rejects(as.blake('act', { fn: 'complete_chore', args: { assignment: up.id } }), /isn't on the rota/);
  const { state } = await as.blake('act', { fn: 'say', args: { body: 'Hi', audience: PEOPLE } });
  assert.deepEqual(state, { ...(await as.blake('app_state')) });
  assert.ok(!JSON.stringify(state).match(/bathroom|bedroom|landing/i));
  await assert.rejects(as.blake('act', { fn: 'say', args: { body: ' ', audience: PEOPLE } }), /Write something first/); // and says why in the same words
});

test('everything the app does through act exists', async () => {
  const { db } = await started(), src = await readFile(new URL('../site/js/app.js', import.meta.url), 'utf8');
  const used = new Set([...src.matchAll(/\b(?:send|act)\('([a-z_]+)'/g)].map((m) => m[1]));
  const have = new Set((await db.q(`select proname from pg_proc where pronamespace = 'public'::regnamespace and provolatile = 'v' and has_function_privilege('authenticated', oid, 'execute')`)).map((r) => r.proname));
  assert.ok(used.size > 40);
  assert.deepEqual([...used].filter((f) => !have.has(f)), []);
});

test('the list of files covers the whole app, and changes when a file does', async () => {
  const site = new URL('../site/', import.meta.url), one = await fileList(), two = await fileList(undefined, { 'style.css': 'x' });
  const html = await readFile(new URL('index.html', site), 'utf8'), js = (await readdir(new URL('js/', site))).map((f) => `js/${f}`);
  for (const f of ['index.html', 'style.css', 'config.js', ...js]) assert.match(one.files[f], /^[0-9a-f]{64}$/, f);
  assert.ok(!one.files['sw.js'] && !one.files['files.json']);
  assert.notEqual(one.version, two.version);
  for (const f of js.filter((x) => x !== 'js/app.js')) assert.ok(html.includes(`<link rel="modulepreload" href="${f}">`), `${f} isn't loaded ahead`);
});
