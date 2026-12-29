// Pretends to be pg_net and Supabase's REST API, so the real sender (supabase/functions/push) runs in tests and `npm run dev`.
import { handle } from '../supabase/functions/push/handler.js';

const ENV = { SUPABASE_URL: 'https://dev.example.test', SUPABASE_SECRET_KEYS: '{"default":"dev"}' };

export async function startPush(db, outside = fetch) {
  await db.pg.exec(`
    create schema if not exists net;
    create table if not exists net.queue (id bigint generated always as identity primary key, url text, body jsonb, headers jsonb);
    create or replace function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int) returns bigint language sql as
      $$ insert into net.queue (url, body, headers) values ($1, $2, $3) returning id $$;`);
  const rest = async (path, { method, body }) => {
    const u = new URL(path, 'http://x'), table = u.pathname.slice(1);
    if (!['push_keys', 'push_subs'].includes(table)) throw new Error(path);
    const where = [...u.searchParams].filter(([k]) => k !== 'select').map(([k, v]) => (v === 'is.null' ? `${k} is null` : v.startsWith('eq.') ? `${k}::text = '${v.slice(3)}'` : `${k}::text in (${v.slice(4, -1).split(',').map((x) => `'${x}'`)})`)).join(' and ') || 'true';
    if (method === 'GET') return db.q(`select * from ${table} where ${where}`);
    if (method === 'DELETE') return db.q(`delete from ${table} where ${where} returning *`);
    const b = JSON.parse(body);
    return db.q(`update ${table} set public_key = $1, private_key = $2 where ${where} returning *`, [b.public_key, b.private_key]);
  };
  const fetcher = async (url, opts) => (url.startsWith(ENV.SUPABASE_URL) ? Response.json(await rest(url.split('/rest/v1/')[1], opts)) : outside(url, opts));
  /** Sends whatever has been queued, and returns what the sender said about each. */
  const deliver = async () => {
    const out = [];
    for (const r of await db.q('delete from net.queue returning *')) out.push(await (await handle(new Request(r.url, { method: 'POST', headers: r.headers, body: JSON.stringify(r.body) }), ENV, fetcher)).json());
    return out;
  };
  await db.q('select private.push_start($1)', [ENV.SUPABASE_URL]);
  await deliver();
  return deliver;
}
