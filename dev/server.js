// `npm run dev`: the app on http://localhost:3010 with a pretend Supabase behind it.
// Three ready-made accounts: rowan@example.test, jamie@example.test, blake@example.test (password chores123).
// Nothing here is deployed, and the data vanishes when you stop it.
//   --fresh     start before anyone has joined (prints invite codes)
//   --unstarted everyone has joined but the rota hasn't started
//   --today=2027-01-06  pretend it's another day (or POST /dev/today {"date": "..."} while it runs)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb, createHousehold } from './db.js';
import { fileList } from './files.js';
import { startPush } from './push.js';

const PORT = Number(process.env.PORT ?? 3010);
const SITE = process.env.SITE ?? fileURLToPath(new URL('../site/', import.meta.url)); // must end with a slash
const CONFIG = `export const SUPABASE_URL = location.origin; export const SUPABASE_KEY = 'dev';`;
const has = (f) => process.argv.includes(f);
const today = process.argv.find((a) => a.startsWith('--today='))?.slice(8);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

let db;
if (has('--fresh')) {
  db = await createDb({ today });
  console.table(await db.q('select name, invite_code from members order by sort'));
} else {
  const h = await createHousehold({ today });
  db = h.db;
  if (!has('--unstarted')) await h.as.rowan('start_rota', { url: 'http://localhost' });
}

// Alerts really arrive here too, if you allow notifications for localhost.
const deliver = await startPush(db);
let busy = false;
setInterval(async () => {
  if (busy) return;
  busy = true;
  try { for (const x of await deliver()) console.log('alert', JSON.stringify(x)); } catch (err) { console.log('alert failed:', err.message); } finally { busy = false; }
}, 1000).unref();

const tokens = new Map(); // access or refresh token → user id
function session(user) {
  const access_token = randomUUID(), refresh_token = randomUUID();
  tokens.set(access_token, user.id).set(refresh_token, user.id);
  return { access_token, refresh_token, expires_in: 3600, token_type: 'bearer', user: { id: user.id, email: user.email } };
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body ?? null)); };
  try {
    let body = {};
    if (req.method === 'POST' || req.method === 'PUT') { let raw = ''; for await (const ch of req) raw += ch; body = raw ? JSON.parse(raw) : {}; }
    if (url.pathname === '/dev/today') { await db.setToday(body.date); return send(200, body); }
    if (url.pathname === '/auth/v1/signup') {
      if ((await db.q('select 1 from auth.users where email = $1', [body.email])).length) return send(422, { msg: 'User already registered' });
      return send(200, session({ id: await db.addUser(body.email, body.password), email: body.email }));
    }
    if (url.pathname === '/auth/v1/logout') return send(200, {});
    if (url.pathname === '/auth/v1/user') {
      const uid = tokens.get((req.headers.authorization ?? '').replace('Bearer ', ''));
      if (!uid) return send(401, { msg: 'Invalid token' });
      if (req.method === 'PUT') await db.q('update auth.users set password = $1 where id = $2', [body.password, uid]);
      return send(200, (await db.q('select id, email from auth.users where id = $1', [uid]))[0]);
    }
    if (url.pathname === '/auth/v1/token') {
      const [u] = url.searchParams.get('grant_type') === 'password'
        ? await db.q('select id, email from auth.users where email = $1 and password = $2', [body.email, body.password])
        : await db.q('select id, email from auth.users where id = $1', [tokens.get(body.refresh_token) ?? null]);
      return u ? send(200, session(u)) : send(400, { msg: 'Invalid login credentials' });
    }
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const uid = tokens.get((req.headers.authorization ?? '').replace('Bearer ', ''));
      if (!uid && url.pathname !== '/rest/v1/rpc/alert_done') return send(401, { message: 'JWT expired' });
      try { return send(200, await db.rpc(uid ?? null, url.pathname.slice(13), body)); }
      catch (err) { return send(400, { message: err.message }); }
    }
    if (url.pathname === '/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(CONFIG); }
    if (url.pathname === '/files.json') return send(200, await fileList(SITE, { 'config.js': CONFIG }));
    const file = normalize(join(SITE, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!file.startsWith(SITE)) return send(404);
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  } catch (err) { send(err.code === 'ENOENT' ? 404 : 500, { message: err.message }); }
}).listen(PORT, '127.0.0.1', () => console.log(`Oldmill Chores (pretend data) → http://localhost:${PORT}`));
