import test from 'node:test';
import assert from 'node:assert/strict';
import { startPush } from '../dev/push.js';
import { MON, PEOPLE, day, mine, started } from './helpers.js';

const JPEG = `/9j/${'A'.repeat(200)}`;
async function home() {
  const h = await started();
  await startPush(h.db, async () => new Response('', { status: 201 }));
  for (const p of PEOPLE) await h.db.q(`insert into push_subs (member_id, endpoint, p256dh, auth) values ($1, $2, 'x', 'x')`, [p, `https://web.push.apple.com/${p}`]);
  const sent = async () => (await h.db.q('delete from net.queue returning id, body')).sort((a, b) => a.id - b.id).map((r) => ({ ...r.body, to: r.body.to.join() }));
  const clock = (hhmm) => h.db.q(`create or replace function private.minute() returns int language sql stable as $$ select ${+hhmm.slice(0, 2) * 60 + +hhmm.slice(3)} $$`);
  const state = (who) => h.as[who]('app_state');
  const post = async (who, body) => (await state(who)).posts.find((p) => p.body === body);
  await clock('12:00'); await sent();
  return { ...h, sent, clock, state, post };
}
const prefs = (over) => ({ morning: '07:30', quiet_from: null, quiet_to: null, mute: [], ...over });

test('unread messages count until the Board is opened, and only other people\'s', async () => {
  const { as, state } = await home();
  const unread = async (who) => (await state(who)).unread;
  await as.jamie('seen_board', { post: 1e9 });
  await as.rowan('say', { body: 'One', audience: PEOPLE }); await as.rowan('say', { body: 'Two', audience: ['jamie'] });
  await as.blake('complete_chore', { assignment: mine(await state('blake'), 'blake')[0].id });
  assert.deepEqual([await unread('rowan'), await unread('jamie'), await unread('blake')], [0, 2, 1]);
  const s = await state('jamie');
  await as.jamie('seen_board', { post: s.posts[0].id }); await as.jamie('seen_board', { post: 1 }); // never goes backwards
  assert.deepEqual([await unread('jamie'), (await state('jamie')).seenPost], [0, s.posts[0].id]);
  await as.rowan('say', { body: 'Three', audience: PEOPLE }); // a silly number can't hide later messages
  assert.equal(await unread('jamie'), 1);
});

test('only your own messages can be deleted, and the log stays', async () => {
  const { as, state, post } = await home();
  await as.jamie('say', { body: 'Oops', audience: PEOPLE, photo: JPEG });
  const { id } = await post('rowan', 'Oops');
  await assert.rejects(as.rowan('delete_post', { post: id }), /only delete your own/);
  await as.rowan('say', { body: 'What?', audience: [], reply_to: id });
  await as.jamie('delete_post', { post: id });
  const s = await state('rowan'), reply = s.posts.find((p) => p.body === 'What?');
  assert.ok(!s.posts.some((p) => p.id === id));
  assert.deepEqual([reply.replyTo, reply.quote], [id, null]);
  assert.equal(await as.rowan('post_photo', { post: id }), null);
  await as.jamie('complete_chore', { assignment: mine(await state('jamie'), 'jamie')[0].id });
  const log = (await state('jamie')).posts.find((p) => p.kind === 'done');
  await assert.rejects(as.jamie('delete_post', { post: log.id }), /only delete your own/);
  await assert.rejects(as.rowan('say', { body: 'Late', audience: [], reply_to: id }), /deleted/);
});

test('a reply goes to exactly the people who saw the message', async () => {
  const { as, state, post, sent } = await home();
  await as.jamie('say', { body: 'Upstairs only', audience: ['rowan'] });
  const { id } = await post('rowan', 'Upstairs only'); await sent();
  await as.rowan('say', { body: 'Agreed', audience: PEOPLE, reply_to: id }); // the audience asked for is ignored
  const reply = await post('jamie', 'Agreed');
  assert.deepEqual([reply.audience.sort(), reply.quote], [['jamie', 'rowan'], { member: 'jamie', body: 'Upstairs only', photo: false }]);
  assert.deepEqual((await sent()).map((x) => [x.to, x.title]), [['jamie', 'Rowan replied to you']]);
  await assert.rejects(as.blake('say', { body: 'Hm', audience: PEOPLE, reply_to: id }), /deleted/);
  assert.ok(!JSON.stringify(await state('blake')).includes('Upstairs only') && !JSON.stringify(await state('blake')).includes('Agreed'));
  await as.blake('say', { body: 'Shared', audience: PEOPLE }); await sent();
  await as.rowan('say', { body: 'Yes', audience: [], reply_to: (await post('rowan', 'Shared')).id });
  assert.deepEqual((await sent()).map((x) => [x.to, x.title]), [['blake', 'Rowan replied to you'], ['jamie', 'Rowan']]);
  const done = await as.jamie('app_state'); // the activity log can't be replied to
  await assert.rejects(as.jamie('say', { body: 'x', audience: [], reply_to: done.posts.find((p) => p.kind !== 'say').id }), /deleted/);
});

test('message photos follow the message\'s audience', async () => {
  const { as, state, sent } = await home();
  await as.jamie('say', { body: '', audience: ['rowan'], photo: JPEG });
  const p = (await state('rowan')).posts[0];
  assert.deepEqual([p.kind, p.body, p.photo], ['say', '', true]);
  assert.deepEqual((await sent()).map((x) => [x.to, x.message]), [['rowan', '📷 Photo']]);
  assert.equal(await as.rowan('post_photo', { post: p.id }), JPEG);
  assert.equal(await as.blake('post_photo', { post: p.id }), null);
  assert.ok(!JSON.stringify(await state('rowan')).includes(JPEG)); // loaded separately, so the Board stays quick
  for (const photo of ['<svg>', 'A'.repeat(300), `/9j/${'A'.repeat(500000)}`]) await assert.rejects(as.jamie('say', { body: 'x', audience: PEOPLE, photo }), /didn't work/);
  await assert.rejects(as.jamie('say', { body: ' ', audience: PEOPLE }), /Write something/);
});

test('people can switch off kinds of alert', async () => {
  const { as, sent, state, post } = await home();
  await as.jamie('set_alerts', prefs({ mute: ['messages', 'nonsense'] }));
  assert.deepEqual((await state('jamie')).alertPrefs, { morning: '07:30', quietFrom: null, quietTo: null, mute: ['messages'] });
  assert.ok(!('mute' in (await state('rowan')).members.find((m) => m.id === 'jamie')));
  await as.rowan('say', { body: 'Hello', audience: PEOPLE });
  assert.deepEqual((await sent()).map((x) => x.to), ['blake']);
  await as.jamie('say', { body: 'Mine', audience: PEOPLE }); await sent();
  await as.rowan('react', { post: (await post('rowan', 'Mine')).id, emoji: '👍' });
  assert.deepEqual((await sent()).map((x) => x.to), ['jamie']);
  for (const bad of [{ morning: '25:00' }, { quiet_from: '22:00' }, { quiet_from: '22:00', quiet_to: '22:00' }]) await assert.rejects(as.jamie('set_alerts', prefs(bad)));
});

test('quiet hours hold alerts back, then send what still matters as one', async () => {
  const { db, as, sent, clock, post, state } = await home();
  await as.jamie('set_alerts', prefs({ quiet_from: '22:30', quiet_to: '07:30' }));
  await clock('23:10');
  await as.rowan('say', { body: 'Awake?', audience: ['jamie'] }); await as.rowan('say', { body: 'Never mind', audience: ['jamie'] }); await as.rowan('say', { body: 'Night', audience: PEOPLE });
  assert.deepEqual((await sent()).map((x) => x.to), ['blake']);
  await as.rowan('delete_post', { post: (await post('rowan', 'Never mind')).id });
  for (const t of ['03:00', '07:29']) { await clock(t); await db.q('select private.tick()'); assert.deepEqual(await sent(), []); }
  await clock('07:30'); await db.q('select private.tick()');
  assert.deepEqual((await sent()).map((x) => [x.to, x.title, x.message, x.open]), [['jamie', '2 things while it was quiet', 'Rowan: Awake?\nRowan: Night', 'board']]);
  await db.q('select private.tick()'); assert.deepEqual(await sent(), []);
  // one on its own arrives as it was, button and all; a request someone else took isn't mentioned
  await clock('23:00');
  const [a, b] = mine(await state('blake'), 'blake');
  await as.blake('ask_cover', { assignment: a.id, note: '' }); await as.blake('ask_cover', { assignment: b.id, note: '' });
  const q = (await state('rowan')).requests; await as.rowan('take_ask', { request: q.find((x) => x.assignment === a.id).id }); await sent();
  await clock('08:00'); await db.q('select private.tick()');
  const [x, ...more] = await sent();
  assert.deepEqual([more.length, x.to, x.title, x.buttons[0].title, x.open], [0, 'jamie', 'Blake needs cover', '🙋 I\'ll do it', `ask-${q.find((y) => y.assignment === b.id).id}`]);
  // what they asked for at a set time isn't held
  await clock('23:00'); await as.jamie('test_alert'); assert.equal((await sent()).length, 1);
});

test('the morning list comes at each person\'s own time, once', async () => {
  const { db, as, sent } = await home();
  await db.setToday(day(6)); await db.q(`update members set morning_on = null`);
  await as.jamie('set_alerts', prefs({ morning: '09:00' })); await as.blake('set_alerts', prefs({ morning: null }));
  const at = async (m) => { await db.q('select private.morning($1)', [m]); return (await sent()).map((x) => x.to); };
  assert.deepEqual([await at(449), await at(450), await at(455), await at(540), await at(545), await at(720)], [[], ['rowan'], [], ['jamie'], [], []]);
});

test('"I\'ll do it" works from the alert, once, and only while it\'s needed', async () => {
  const { db, as, sent, state } = await home();
  const [a] = mine(await state('blake'), 'blake');
  await as.blake('ask_cover', { assignment: a.id, note: '' });
  const out = await sent(), code = (who) => out.find((x) => x.to === who).buttons[0].code;
  assert.notEqual(code('rowan'), code('jamie'));
  await db.q(`update alert_codes set created_at = now() - interval '3 days'`);
  assert.match(await db.rpc(null, 'alert_done', { code: code('jamie') }), /is yours, /);
  assert.equal((await state('rowan')).assignments.find((x) => x.id === a.id).assignee, 'jamie');
  assert.deepEqual((await sent()).map((x) => [x.to, x.title]), [['blake', 'Jamie has you covered']]);
  await assert.rejects(db.rpc(null, 'alert_done', { code: code('jamie') }), /expired/);
  await assert.rejects(db.rpc(null, 'alert_done', { code: code('rowan') }), /already sorted/);
});

test('saying someone else did it gives them the points, and either can undo it', async () => {
  const { as, sent, state } = await home();
  const s = await state('rowan'), a = mine(await state('blake'), 'blake')[0], before = (await state('blake')).coins, me = s.coins;
  await as.rowan('complete_for', { assignment: a.id, who: 'blake' });
  const now = (await state('rowan')).assignments.find((x) => x.id === a.id);
  assert.deepEqual([now.status, now.doneBy, now.tickedBy], ['done', 'blake', 'rowan']);
  assert.ok((await state('blake')).coins > before); assert.equal((await state('rowan')).coins, me);
  assert.deepEqual((await sent()).map((x) => [x.to, x.title]), [['blake', 'Rowan ticked one off for you']]);
  await assert.rejects(as.jamie('undo_chore', { assignment: a.id }), /Only the person/);
  await as.rowan('undo_chore', { assignment: a.id });
  assert.equal((await state('blake')).coins, before);
  // a third person did it: whoever it belonged to hears as well
  await as.rowan('complete_for', { assignment: a.id, who: 'jamie' });
  assert.deepEqual((await sent()).map((x) => x.to).sort(), ['blake', 'jamie']);
  // not across the stairs, in either direction
  const v = s.assignments.find((x) => x.status === 'open' && s.rooms.find((r) => r.id === s.chores.find((c) => c.id === x.chore).room).people.length === 2);
  await assert.rejects(as.blake('complete_for', { assignment: v.id, who: 'jamie' }), /isn't on the rota/);
  await assert.rejects(as.rowan('complete_for', { assignment: v.id, who: 'blake' }), /isn't on the rota/);
});

test('who has voted is judged only on rooms you both share', async () => {
  const { as, state } = await home();
  const voted = async (who) => Object.fromEntries((await state(who)).members.map((m) => [m.id, m.voted]));
  const shared = (await state('blake')).chores.filter((c) => c.people.length > 1);
  for (const c of shared) await as.jamie('vote', { chore: c.id, pts: 3 });
  assert.equal((await voted('blake')).jamie, true); assert.equal((await voted('rowan')).jamie, false); // still has upstairs to do, which Blake isn't told
});

test('last time\'s person shows on a chore', async () => {
  const { db, as, state } = await home();
  const a = mine(await state('rowan'), 'rowan').find((x) => x.due >= MON);
  await as.rowan('complete_chore', { assignment: a.id });
  await db.setToday(day(7));
  const next = (await state('rowan')).assignments.filter((x) => x.chore === a.chore && x.week === day(7));
  for (const x of next) assert.equal(x.lastBy, 'rowan');
});
