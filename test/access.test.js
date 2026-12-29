import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from '../dev/db.js';
import { MON, started, view, mine } from './helpers.js';

test('strangers see and do nothing', async () => {
  const db = await createDb({ today: MON });
  const stranger = await db.addUser('x@example.test');
  await assert.rejects(db.rpc(stranger, 'app_state'), /not_a_member/);
  await assert.rejects(db.rpc(stranger, 'join_home', { code: 'nope' }), /invite code/);
  await assert.rejects(db.rpc(stranger, 'join_home', { code: null }), /invite code/);
  await assert.rejects(db.rpc(null, 'app_state'), /permission denied/);
  for (const role of ['anon', 'authenticated']) {
    for (const { tablename } of await db.q(`select tablename from pg_tables where schemaname = 'public'`)) {
      await assert.rejects(db.pg.transaction(async (tx) => { await tx.exec(`set local role ${role}`); await tx.query(`select * from public.${tablename}`); }), /permission denied/, tablename);
    }
  }
  const open = await db.q(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public','private') and has_function_privilege('anon', p.oid, 'execute')`);
  assert.deepEqual(open.map((x) => x.proname), ['alert_done']); // the Done button on alerts, which needs a one-time code
  await assert.rejects(db.rpc(null, 'alert_done', { code: 'guess' }), /expired/);
  await assert.rejects(db.rpc(null, 'alert_done', { code: null }), /expired/);
  const leaky = await db.q(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname <> 'today' and has_function_privilege('authenticated', p.oid, 'execute')`);
  assert.deepEqual(leaky, []);
});

test('setup can be re-run without losing anything', async () => {
  const { db, as } = await started();
  const before = await as.kamil('app_state');
  await db.setup();
  await db.pg.exec(`create or replace function private.today() returns date language sql stable as $$ select d from private.clock $$`);
  const after = await as.kamil('app_state');
  assert.deepEqual(after.assignments, before.assignments);
  assert.equal(after.chores.length, before.chores.length);
});

test('Caleb never receives anything about upstairs', async () => {
  const { as } = await started();
  const kam = await as.kamil('app_state');
  const up = kam.rooms.find((r) => r.id === 'bathroom');
  const upChore = kam.chores.find((c) => c.room === 'bathroom');
  const upJob = mine(kam, 'kamil').concat(mine(kam, 'chloe')).find((a) => view(kam).pool(a) === up.pool);
  await as[upJob.assignee]('ask_cover', { assignment: upJob.id, note: 'secret' });
  await as[upJob.assignee]('complete_chore', { assignment: upJob.id });
  await as.chloe('say', { body: 'just us', audience: ['kamil'] });
  const text = JSON.stringify(await as.caleb('app_state'));
  for (const word of ['athroom', 'edroom', 'anding', 'secret', 'just us', 'shower', '"chloe,kamil"']) {
    assert.ok(!text.replace(/"items".*?\]/, '').includes(word), word);
  }
  await assert.rejects(as.caleb('complete_chore', { assignment: upJob.id }), /isn't on the rota/);
  await assert.rejects(as.caleb('vote', { chore: upChore.id, pts: 1 }), /gone/);
  await assert.rejects(as.caleb('save_chore', { c: { id: upChore.id, room: 'kitchen', name: 'x', people: ['caleb'] } }), /gone/);
  assert.ok(!JSON.stringify(await as.kamil('app_state')).includes("Caleb's room"));
});

test('login reset keeps the person, only the admin can do it', async () => {
  const { db, as } = await started();
  await assert.rejects(as.caleb('reset_login', { member: 'chloe' }), /set this up/);
  const code = await as.kamil('reset_login', { member: 'caleb' });
  await assert.rejects(as.caleb('app_state'), /not_a_member/);
  const uid = await db.addUser('caleb@example.test');
  await db.rpc(uid, 'join_home', { code: code.toLowerCase() });
  assert.equal((await db.rpc(uid, 'app_state')).coins, 150);
});
