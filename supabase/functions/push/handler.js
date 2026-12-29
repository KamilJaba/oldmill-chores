// Sends phone alerts. Only the database calls this (private.notify), with a secret that only the two of them know.
// The signing keys are made here the first time it runs and stay in the push_keys table.
import { authorization, encrypt, newKeys } from './webpush.js';

const same = (a, b) => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i % b.length); return d === 0; };
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export async function handle(req, env, fetch = globalThis.fetch) {
  const secret = req.headers.get('x-push-secret') ?? '';
  if (req.method !== 'POST' || !/^[0-9a-f]{64}$/.test(secret)) return reply(401, { error: 'no' });

  const modern = env.SUPABASE_SECRET_KEYS && JSON.parse(env.SUPABASE_SECRET_KEYS).default;
  const auth = modern ? { apikey: modern } : { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` };
  const db = async (path, method = 'GET', body) => {
    const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, { method, headers: { ...auth, 'content-type': 'application/json', prefer: 'return=representation' }, body: body && JSON.stringify(body) });
    if (!res.ok) throw new Error(`database said ${res.status}`);
    return res.json();
  };

  let [keys] = await db('push_keys?select=*');
  if (!keys || !same(secret, keys.secret)) return reply(401, { error: 'no' });
  if (!keys.public_key) {
    await db('push_keys?id=eq.1&public_key=is.null', 'PATCH', await newKeys()); // if two calls race, the first one wins
    [keys] = await db('push_keys?select=*');
  }

  const { to = [], title, message, buttons, open } = await req.json();
  const who = to.filter((id) => /^[a-z]+$/.test(id));
  if (!who.length) return reply(200, { ready: true });
  const subs = await db(`push_subs?select=*&member_id=in.(${who.join(',')})`);
  const results = await Promise.all(subs.map(async (sub) => {
    try {
      const go = async () => fetch(sub.endpoint, {
        method: 'POST', body: await encrypt(JSON.stringify({ title, message, buttons, open }), sub), signal: AbortSignal.timeout(8000),
        headers: { authorization: await authorization(sub.endpoint, keys, env.SUPABASE_URL), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '43200', urgency: 'high' },
      });
      let res = await go();
      if (res.status === 429 || res.status >= 500) { await new Promise((r) => setTimeout(r, 1500)); res = await go(); }
      return { id: sub.id, status: res.status, why: res.ok ? undefined : (await res.text()).slice(0, 200) };
    } catch (err) { return { id: sub.id, status: 0, why: err.message }; }
  }));
  const gone = results.filter((x) => x.status === 404 || x.status === 410).map((x) => x.id); // app deleted, or alerts blocked
  if (gone.length) await db(`push_subs?id=in.(${gone.join(',')})`, 'DELETE');
  return reply(200, { sent: results.filter((x) => x.status >= 200 && x.status < 300).length, gone: gone.length, failed: results.filter((x) => x.why && !gone.includes(x.id)) });
}
