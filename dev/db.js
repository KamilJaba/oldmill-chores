// A throwaway Postgres (PGlite) that looks enough like Supabase to run supabase/setup.sql for real:
// same roles, same auth.uid(), same "API functions only" permissions. Used by tests and `npm run dev`.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const SETUP = readFileSync(new URL('../supabase/setup.sql', import.meta.url), 'utf8');

export async function createDb({ today } = {}) {
  const pg = new PGlite();
  await pg.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin;
    create schema auth;
    create table auth.users (id uuid primary key, email text unique, password text);
    create function auth.uid() returns uuid language sql stable as
      $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid $$;
    grant usage on schema public, auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on functions to anon, authenticated;
  `);
  await pg.exec(SETUP);
  // A clock tests can move. Real installs use Dublin time.
  await pg.exec(`
    create table private.clock (d date);
    create or replace function private.today() returns date language sql stable as
      $$ select coalesce((select d from private.clock), (now() at time zone 'Europe/Dublin')::date) $$;`);

  const db = {
    pg,
    setup: () => pg.exec(SETUP),
    q: async (sql, params) => (await pg.query(sql, params)).rows,
    async setToday(d) {
      await pg.query('delete from private.clock');
      if (d) await pg.query('insert into private.clock values ($1)', [d]);
    },
    async addUser(email, password = 'x') {
      const id = randomUUID();
      await pg.query('insert into auth.users values ($1, $2, $3)', [id, email, password]);
      return id;
    },
    // Call an API function the way PostgREST does: as the anon/authenticated role, with named arguments.
    async rpc(userId, fn, args = {}) {
      if (!/^[a-z_]+$/.test(fn) || !Object.keys(args).every((k) => /^[a-z0-9_]+$/.test(k))) throw new Error('bad name');
      const types = (await pg.query(
        `select unnest(p.proargnames) as name, format_type(unnest(p.proargtypes::oid[]), null) as type
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1`, [fn])).rows;
      const keys = Object.keys(args);
      const list = keys.map((k, i) => `${k} => $${i + 1}::${types.find((t) => t.name === k)?.type ?? 'text'}`).join(', ');
      return pg.transaction(async (tx) => {
        await tx.query(`select set_config('request.jwt.claims', $1, true)`, [userId ? JSON.stringify({ sub: userId }) : '']);
        await tx.exec(`set local role ${userId ? 'authenticated' : 'anon'}`);
        return (await tx.query(`select public.${fn}(${list}) as r`, keys.map((k) => args[k]))).rows[0].r;
      });
    },
  };
  if (today) await db.setToday(today);
  return db;
}

// The household, all signed up and joined.
export async function createHousehold(opts) {
  const db = await createDb(opts);
  const as = {};
  for (const id of ['rowan', 'jamie', 'blake']) {
    const uid = await db.addUser(`${id}@example.test`, 'chores123');
    const [{ invite_code }] = await db.q('select invite_code from members where id = $1', [id]);
    as[id] = (fn, args) => db.rpc(uid, fn, args);
    await as[id]('join_home', { code: invite_code });
  }
  return { db, as };
}
