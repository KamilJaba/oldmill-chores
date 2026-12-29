export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Dates are plain YYYY-MM-DD strings, so they compare with < and >.
const d = (s) => new Date(`${s}T12:00:00Z`);
export const addDays = (s, n) => new Date(d(s).getTime() + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((d(b) - d(a)) / 864e5);
const fmt = (s, o) => d(s).toLocaleDateString('en-IE', { timeZone: 'UTC', ...o });
export const weekday = (s) => fmt(s, { weekday: 'long' });
export const shortDay = (s) => fmt(s, { weekday: 'short' });
export const dayNum = (s) => fmt(s, { day: 'numeric' });
export const niceDate = (s) => fmt(s, { weekday: 'short', day: 'numeric', month: 'short' });
export const range = (a, b) => (a === b ? niceDate(a) : `${niceDate(a)} to ${niceDate(b)}`);
export function relDay(s, today) {
  const n = daysBetween(today, s);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  return n < 0 ? `${-n} days late` : weekday(s);
}
// Points were voted from two minutes to an hour of misery, so this is only ever a rough guess.
const TAKES = [0, 3, 6, 10, 15, 20, 25, 30, 40, 50, 60];
export const about = (points) => { const m = points.reduce((n, p) => n + (TAKES[p] ?? 15), 0); return m < 60 ? `about ${m < 5 ? m : Math.round(m / 5) * 5} minutes` : m < 80 ? 'about an hour' : `about ${(Math.round(m / 30) / 2)} hours`; };
export const mins = (n) => (n < 60 ? `${n} minutes` : n === 1440 ? 'a day' : n === 60 ? 'an hour' : `${n / 60} hours`);
export const until = (iso) => { const m = Math.round((new Date(iso) - Date.now()) / 6e4); return m <= 0 ? 'Now' : m < 60 ? `In ${m} min` : `At ${clock(iso)}`; };
export function ago(iso) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 6e4));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return plural(Math.round(m / 1440), 'day') + ' ago';
}
export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export function frequency(ch) {
  if (ch.onceOn) return `One-off, ${niceDate(ch.onceOn)}`;
  if (ch.everyDays) return `Every ${ch.everyDays} days`;
  const wk = ch.everyWeeks === 1 ? 'a week' : `every ${ch.everyWeeks} weeks`;
  if (ch.days?.length) return ch.days.length === 7 ? 'Every day' : `${ch.days.map((x) => DAYS[x - 1]).join(', ')}${ch.everyWeeks > 1 ? `, ${wk}` : ''}`;
  if (ch.times === 7 && ch.everyWeeks === 1) return 'Every day';
  const n = ch.times === 1 ? 'Once' : ch.times === 2 ? 'Twice' : `${ch.times} times`;
  return ch.times === 1 && ch.everyWeeks > 1 ? `Every ${ch.everyWeeks} weeks` : `${n} ${wk}`;
}
// Server timestamps, shown in Dublin time wherever the phone is.
const local = (iso, o) => new Date(iso).toLocaleString('en-IE', { timeZone: 'Europe/Dublin', ...o });
export const clock = (iso) => local(iso, { hour: '2-digit', minute: '2-digit', hour12: false });
export const dayOf = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Europe/Dublin' });
