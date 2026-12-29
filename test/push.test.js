import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto as crypto, createPublicKey, verify } from 'node:crypto';
import { startPush } from '../dev/push.js';
import { handle } from '../supabase/functions/push/handler.js';
import { b64, encrypt, unb64 } from '../supabase/functions/push/webpush.js';
import { day, mine, started } from './helpers.js';

test('encryption matches the worked example in RFC 8291', async () => {
  const pub = unb64('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
  const jwk = { kty: 'EC', crv: 'P-256', x: b64(pub.slice(1, 33)), y: b64(pub.slice(33)), d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' };
  const pair = { publicKey: await crypto.subtle.importKey('raw', pub, { name: 'ECDH', namedCurve: 'P-256' }, true, []), privateKey: await crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']) };
  const out = await encrypt('When I grow up, I want to be a watermelon', { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, { salt: unb64('DGv6ra1nlYgDCS1FRnbzlw'), pair });
  assert.equal(b64(out), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

const phone = async (n) => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  return { endpoint: `https://web.push.apple.com/${n}`, p256dh: b64(await crypto.subtle.exportKey('raw', pair.publicKey)), auth: b64(crypto.getRandomValues(new Uint8Array(16))) };
};

test('alerts reach the right phones, signed, and dead phones are forgotten', async () => {
  const { db, as } = await started();
  const sent = [], status = {};
  const deliver = await startPush(db, async (url, opts) => { sent.push({ url, ...opts }); return new Response('', { status: status[url] ?? 201 }); });
  const [k1, k2, c1] = await Promise.all(['kamil-phone', 'kamil-mac', 'chloe-phone'].map(phone));
  await as.kamil('save_push', k1); await as.kamil('save_push', k2); await as.chloe('save_push', c1);
  await as.kamil('test_alert');
  assert.deepEqual(await deliver(), [{ sent: 2, gone: 0, failed: [] }]);
  assert.deepEqual(sent.map((x) => x.url).sort(), [k1.endpoint, k2.endpoint].sort());

  const s = await as.kamil('app_state');
  const [, t, k] = sent[0].headers.authorization.match(/^vapid t=(.+), k=(.+)$/), [h, claims, sig] = t.split('.');
  assert.equal(k, s.pushKey);
  assert.equal(JSON.parse(Buffer.from(claims, 'base64url')).aud, 'https://web.push.apple.com');
  const raw = unb64(k), key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64(raw.slice(1, 33)), y: b64(raw.slice(33)) } });
  assert.ok(verify('sha256', Buffer.from(`${h}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));

  sent.length = 0; status[c1.endpoint] = 410;
  const job = mine(s, 'chloe')[0];
  await db.setToday(day(6));
  await as.kamil('nudge', { assignment: job.id });
  assert.deepEqual((await deliver()).map((x) => x.gone), [1]);
  assert.deepEqual(sent.map((x) => x.url), [c1.endpoint]);
  assert.deepEqual((await as.chloe('app_state')).pushTo, []);
});

test('alert addresses and keys stay private', async () => {
  const { db, as } = await started();
  await startPush(db);
  const p = await phone('shared');
  for (const endpoint of ['http://web.push.apple.com/x', 'https://evil.test/web.push.apple.com/', 'https://evilpush.apple.com/x', 'https://localhost/x'])
    await assert.rejects(as.kamil('save_push', { ...p, endpoint }), /can't get alerts/);
  await as.kamil('save_push', p);
  await as.chloe('remove_push', { endpoint: p.endpoint }); // not hers
  assert.deepEqual((await as.kamil('app_state')).pushTo, [p.endpoint]);
  const others = JSON.stringify(await as.chloe('app_state')), [keys] = await db.q('select * from push_keys');
  assert.ok(!others.includes(p.endpoint) && !others.includes(keys.secret) && !others.includes(keys.private_key.d));
  await as.chloe('save_push', p); // she signs in on that phone instead
  assert.deepEqual((await as.kamil('app_state')).pushTo, []);
  await as.kamil('reset_login', { member: 'chloe' });
  assert.equal((await db.q('select 1 from push_subs')).length, 0);
  // the sender refuses anyone who isn't the database
  const never = () => { throw new Error('should not get this far'); };
  assert.equal((await handle(new Request('https://x.test', { method: 'POST', body: '{}' }), {}, never)).status, 401);
  const env = { SUPABASE_URL: 'https://dev.test', SUPABASE_SECRET_KEYS: '{"default":"k"}' };
  assert.equal((await handle(new Request('https://x.test', { method: 'POST', body: '{"to":["kamil"]}', headers: { 'x-push-secret': 'a'.repeat(64) } }), env, async () => Response.json([keys]))).status, 401);
  // re-running setup keeps the keys, or every phone would have to sign up again
  await db.setup();
  assert.deepEqual((await db.q('select * from push_keys'))[0], keys);
});
