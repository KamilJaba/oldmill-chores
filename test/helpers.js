import { createHousehold } from '../dev/db.js';

export const MON = '2027-01-04';
export const day = (n) => new Date(Date.UTC(2027, 0, 4 + n)).toISOString().slice(0, 10);
export const HOUSE = 'caleb,chloe,kamil';
export const PEOPLE = ['kamil', 'chloe', 'caleb'];

export async function started() {
  const h = await createHousehold({ today: MON });
  await h.as.kamil('start_rota', { url: 'https://example.test/' });
  return h;
}
export const view = (s) => {
  const room = Object.fromEntries(s.rooms.map((r) => [r.id, r]));
  const chore = Object.fromEntries(s.chores.map((c) => [c.id, c]));
  return { chore, pool: (a) => room[chore[a.chore].room].pool };
};
export function loads(s, week, pool) {
  const v = view(s), out = {};
  for (const a of s.assignments) if (a.week === week && v.pool(a) === pool) out[a.assignee] = (out[a.assignee] ?? 0) + a.points;
  return out;
}
export const mine = (s, who, week = s.week) => s.assignments.filter((a) => a.assignee === who && a.week === week && a.status === 'open');
export async function doAll(as, who, skip = []) {
  for (const p of who) for (const a of mine(await as[p]('app_state'), p)) if (!skip.includes(a.id)) await as[p]('complete_chore', { assignment: a.id });
}

