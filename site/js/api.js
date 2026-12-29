// A tiny Supabase client: email + password sign-in, and calls to the functions in supabase/setup.sql.
import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';

export const configured = Boolean(SUPABASE_URL && SUPABASE_KEY);
const base = SUPABASE_URL.replace(/\/+$/, '');
const KEY = 'session';

let session = null;
const load = () => { try { session = JSON.parse(localStorage.getItem(KEY)); } catch { session = null; } };
load();
function save(s) {
  session = s && { access: s.access_token, refresh: s.refresh_token, until: Date.now() + (s.expires_in ?? 3600) * 1000 };
  if (session) localStorage.setItem(KEY, JSON.stringify(session)); else localStorage.removeItem(KEY);
}
export const signedIn = () => Boolean(session);

export class SignedOut extends Error {}
/** Couldn't reach the server, as opposed to the server saying no. */
const lost = () => Object.assign(new Error('No connection. Check your internet and try again.'), { offline: true });

async function post(path, body, token, method = 'POST') {
  let res;
  const raw = JSON.stringify(body ?? {});
  try {
    res = await fetch(base + path, {
      method,
      signal: AbortSignal.timeout?.(raw.length > 50_000 ? 90_000 : 20_000), // bad signal can hang for good
      keepalive: document.hidden && raw.length < 50_000, // finish even if the app is being closed
      headers: { 'content-type': 'application/json', apikey: SUPABASE_KEY, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(method === 'GET' ? {} : { body: raw }),
    });
  } catch { throw lost(); }
  if (res.status >= 502 && res.status <= 504) throw lost(); // the server's front door is there, but nobody's in
  const text = await res.text().catch(() => { throw lost(); });
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) throw Object.assign(new Error(data?.message || data?.msg || data?.error_description || `Something went wrong (${res.status})`), { status: res.status });
  return data;
}

export async function signIn(email, password) {
  save(await post('/auth/v1/token?grant_type=password', { email, password }));
}
export async function signUp(email, password) {
  const s = await post('/auth/v1/signup', { email, password });
  if (!s?.access_token) throw new Error('Account made, but Supabase wants the email confirmed. Turn off “Confirm email” in Supabase (see the README), or tap the link it sent and then sign in.');
  save(s);
}
/** Checks the current password by signing in with it again, then sets the new one. */
export async function changePassword(current, next) {
  if (!session) throw new SignedOut();
  if (session.until < Date.now() + 60_000) await refresh(session.access);
  const { email } = await post('/auth/v1/user', null, session.access, 'GET');
  try { await signIn(email, current); } catch (err) { throw err.status === 400 ? new Error('Your current password isn’t right.') : err; }
  await post('/auth/v1/user', { password: next, current_password: current }, session.access, 'PUT');
}
export async function signOut() {
  const token = session?.access;
  save(null);
  if (token) await post('/auth/v1/logout?scope=local', {}, token).catch(() => {});
}

let refreshing = null;
function refresh(stale) {
  refreshing ??= (async () => {
    const go = async () => {
      load(); // another tab may have refreshed already
      if (!session) throw new SignedOut();
      if (session.access !== stale) return;
      try { save(await post('/auth/v1/token?grant_type=refresh_token', { refresh_token: session.refresh })); }
      catch (err) {
        if (err.status >= 400 && err.status < 500 && err.status !== 429) { save(null); throw new SignedOut(); }
        throw err;
      }
    };
    await (navigator.locks ? navigator.locks.request('oldmill-refresh', go) : go());
  })().finally(() => { refreshing = null; });
  return refreshing;
}

export async function rpc(fn, args) {
  if (!session) throw new SignedOut();
  if (session.until < Date.now() + 60_000) await refresh(session.access);
  const used = session.access;
  try { return await post(`/rest/v1/rpc/${fn}`, args, used); }
  catch (err) {
    if (err.status !== 401) throw err;
    await refresh(used);
    return post(`/rest/v1/rpc/${fn}`, args, session.access);
  }
}
