-- Oldmill Chores: the whole backend in one file.
-- Paste into Supabase → SQL Editor → Run. Safe to run again after an update: it never drops data.
--
-- How it's locked down: every table has row level security on and no policies, so the browser can't
-- touch tables at all. It can only call the functions in the "API" section, and each of those checks
-- who is signed in and what they're allowed to see.

create schema if not exists private;
revoke all on schema private from public;

-- ── Tables ──────────────────────────────────────────────────────────────────

create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  started_on date,
  rolled_on date,
  app_url text,
  version bigint not null default 1
);

create table if not exists public.members (
  id text primary key,
  name text not null,
  sort int not null default 0,
  theme text not null default 'mint',
  is_admin boolean not null default false,
  user_id uuid unique references auth.users(id) on delete set null,
  invite_code text unique,
  joined_on date,
  avatar jsonb not null default '{}',
  ntfy_topic text
);

-- `people` decides who can see a room, and who shares its workload.
create table if not exists public.rooms (
  id text primary key,
  name text not null,
  emoji text not null default '🏠',
  floor int not null default 0,
  sort int not null default 0,
  people text[] not null
);

create table if not exists public.chores (
  id bigint generated always as identity primary key,
  room_id text not null references public.rooms(id),
  name text not null,
  emoji text not null default '🧹',
  notes text not null default '',
  people text[] not null,            -- one person = always theirs; several = rotates
  times int not null default 1 check (times between 1 and 7),
  days int[],                        -- fixed weekdays, 1 = Monday … 7 = Sunday (overrides times)
  every_weeks int not null default 1 check (every_weeks between 1 and 12),
  anchor_week date not null,
  once_on date,                      -- set for one-off jobs
  points int not null default 3 check (points between 1 and 10),
  active boolean not null default true,
  created_by text references public.members(id)
);

create table if not exists public.votes (
  chore_id bigint references public.chores(id) on delete cascade,
  member_id text references public.members(id) on delete cascade,
  points int not null check (points between 1 and 10),
  primary key (chore_id, member_id)
);

create table if not exists public.weeks (
  week date primary key,
  final boolean not null default false,
  closed boolean not null default false
);

create table if not exists public.assignments (
  id bigint generated always as identity primary key,
  chore_id bigint not null references public.chores(id),
  week date not null,
  slot int not null,
  due date not null,
  points int not null,
  assignee text not null references public.members(id),
  original text not null references public.members(id),
  status text not null default 'open' check (status in ('open', 'done', 'missed')),
  done_by text references public.members(id),
  done_at timestamptz,
  pinned boolean not null default false, -- a person arranged this one, so the rota engine leaves it alone
  unique (chore_id, week, slot)
);
create index if not exists assignments_week on public.assignments (week);

-- One row per person, per workload group, per finished week. `balance` is the running total.
create table if not exists public.ledger (
  week date not null,
  pool text not null,
  member_id text not null references public.members(id),
  credit numeric not null,
  share numeric not null,
  balance numeric not null,
  primary key (week, pool, member_id)
);

create table if not exists public.requests (
  id bigint generated always as identity primary key,
  assignment_id bigint not null references public.assignments(id) on delete cascade,
  from_member text not null references public.members(id),
  note text not null default '',
  status text not null default 'open' check (status in ('open', 'taken', 'cancelled', 'expired')),
  taken_by text references public.members(id),
  created_at timestamptz not null default now()
);
create unique index if not exists requests_one_open on public.requests (assignment_id) where status = 'open';

create table if not exists public.offers (
  id bigint generated always as identity primary key,
  request_id bigint not null references public.requests(id) on delete cascade,
  member_id text not null references public.members(id),
  assignment_id bigint not null references public.assignments(id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'accepted', 'declined')),
  unique (request_id, assignment_id)
);

create table if not exists public.away (
  id bigint generated always as identity primary key,
  member_id text not null references public.members(id),
  from_date date not null,
  to_date date not null,
  note text not null default '',
  check (to_date >= from_date)
);

create table if not exists public.posts (
  id bigint generated always as identity primary key,
  member_id text references public.members(id),
  audience text[] not null,
  kind text not null,
  body text not null,
  assignment_id bigint,
  cheers text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists public.items (
  id text primary key,
  slot text not null,
  name text not null,
  price int not null,
  sort int not null default 0
);

create table if not exists public.owned (
  member_id text references public.members(id) on delete cascade,
  item_id text references public.items(id),
  primary key (member_id, item_id)
);

create table if not exists public.coins (
  id bigint generated always as identity primary key,
  member_id text not null references public.members(id),
  amount int not null,
  reason text not null,
  assignment_id bigint,
  created_at timestamptz not null default now()
);

do $$ declare t text; begin
  foreach t in array array['settings','members','rooms','chores','votes','weeks','assignments','ledger',
                           'requests','offers','away','posts','items','owned','coins'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ── Helpers (not reachable from the browser) ────────────────────────────────

create or replace function private.today() returns date language sql stable as
$$ select (now() at time zone 'Europe/Dublin')::date $$;

create or replace function private.monday(d date) returns date language sql immutable as
$$ select d - (extract(isodow from d)::int - 1) $$;

create or replace function private.pool_key(people text[]) returns text language sql immutable as
$$ select string_agg(p, ',' order by p) from unnest(people) p $$;

create or replace function private.me() returns public.members language plpgsql stable
set search_path = public, private, pg_temp as $$
declare m public.members;
begin
  select * into m from members where user_id = auth.uid();
  if m.id is null then raise exception 'not_a_member'; end if;
  return m;
end $$;

create or replace function private.name_of(m text) returns text language sql stable
set search_path = public, private, pg_temp as $$ select name from members where id = m $$;

-- Every change goes through here first: one at a time, and other phones see a new version number.
create or replace function private.touch() returns void language plpgsql
set search_path = public, private, pg_temp as $$
begin
  perform pg_advisory_xact_lock(4242);
  update settings set version = version + 1 where id = 1;
end $$;

create or replace function private.post(aud text[], who text, k text, txt text, assignment bigint default null)
returns void language sql set search_path = public, private, pg_temp as
$$ insert into posts (audience, member_id, kind, body, assignment_id) values (aud, who, k, txt, assignment) $$;

-- Phone alerts through ntfy.sh. Quietly does nothing if pg_net isn't available.
create or replace function private.notify(who text[], title text, msg text) returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare r record; url text;
begin
  if to_regnamespace('net') is null then return; end if;
  select app_url into url from settings;
  for r in select ntfy_topic from members where id = any(who) and ntfy_topic is not null loop
    begin
      execute 'select net.http_post(url := $1, body := $2)' using 'https://ntfy.sh/',
        jsonb_strip_nulls(jsonb_build_object('topic', r.ntfy_topic, 'title', title, 'message', msg, 'click', url));
    exception when others then raise notice 'ntfy: %', sqlerrm;
    end;
  end loop;
end $$;

-- Who shares a workload in a given week: people who had joined by the time it began.
create or replace function private.participants(people text[], w date) returns text[] language sql stable
set search_path = public, private, pg_temp as $$
  select coalesce(array_agg(m.id order by m.sort), '{}') from members m, settings s
  where m.id = any(people) and m.user_id is not null and m.joined_on <= greatest(w, s.started_on)
$$;

create or replace function private.is_away(m text, d date) returns boolean language sql stable
set search_path = public, private, pg_temp as
$$ select exists (select 1 from away where member_id = m and d between from_date and to_date) $$;

-- ── The rota engine ─────────────────────────────────────────────────────────
-- Adds whatever chores are missing from week `w` and shares them out. For each group of people who
-- share rooms (the whole flat, or just upstairs) it works out a points target per person:
--     an equal share of the week, minus what they're ahead by, plus what they owe
-- then assigns chores to land as close to those targets as it can, while rotating who does what
-- and avoiding days people are away.

create or replace function private.fill_week(w date) returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare
  first_day date := greatest(w, private.today());
  room_people text[]; key text; parts text[]; n int; m int;
  chore bigint[]; slot int[]; pts int[]; due date[]; can text[];
  who int[]; pen numeric[]; loads numeric[]; target numeric[]; bal numeric[]; last date[];
  total numeric; share numeric; mean numeric; best numeric; cost numeric; v numeric; v2 numeric;
  pick int; i int; j int; k int; a int; b int; pass int; improved boolean; d date; best_day date; rank int;
begin
  if first_day > w + 6 then return; end if;

  for room_people in select distinct r.people from rooms r loop
    key := private.pool_key(room_people);
    parts := private.participants(room_people, w);
    n := cardinality(parts);
    continue when n = 0;

    -- 1. What's missing from this week?
    select array_agg(x.id order by x.points desc, x.h), array_agg(x.slot order by x.points desc, x.h),
           array_agg(x.points order by x.points desc, x.h), array_agg(x.due order by x.points desc, x.h),
           array_agg(x.can order by x.points desc, x.h)
      into chore, slot, pts, due, can
    from (
      select c.id, s.slot, c.points, s.due, array_to_string(c.people, ',') as can,
             md5(c.id || ':' || s.slot || ':' || w) as h
      from chores c
      join rooms r on r.id = c.room_id and r.people = room_people
      cross join lateral (
        select 0 as slot, c.once_on as due where c.once_on between w and w + 6
        union all
        select 10 + x, w + x - 1 from unnest(c.days) x where c.once_on is null and cardinality(c.days) > 0
        union all
        select g, case when c.times > 1 then w + floor((g - 0.5) * 7 / c.times)::int end
        from generate_series(1, c.times) g where c.once_on is null and coalesce(cardinality(c.days), 0) = 0
      ) s
      where c.active and c.people && parts
        and (c.once_on is not null or ((w - c.anchor_week) / 7) % c.every_weeks = 0)
        and (s.due is null or s.due >= first_day)
        and not exists (select 1 from assignments z where z.chore_id = c.id and z.week = w and z.slot = s.slot)
    ) x;
    m := coalesce(cardinality(chore), 0);
    continue when m = 0;

    -- 2. Points target for each person.
    loads := array_fill(0::numeric, array[n]); target := loads; bal := loads;
    for i in 1..n loop
      select coalesce(sum(z.points), 0) into v
      from assignments z join chores c on c.id = z.chore_id join rooms r on r.id = c.room_id
      where z.week = w and r.people = room_people and coalesce(z.done_by, z.assignee) = parts[i];
      loads[i] := v;

      select coalesce((select l.balance from ledger l where l.pool = key and l.member_id = parts[i] and l.week < w
                       order by l.week desc limit 1), 0) into v2;
      -- Planning ahead: assume everyone finishes what's on their list this week.
      select v2 + coalesce(sum(z.points) filter (where coalesce(z.done_by, z.assignee) = parts[i]), 0)
                    - coalesce(sum(z.points), 0) / n into v
      from assignments z join chores c on c.id = z.chore_id join rooms r on r.id = c.room_id
      where z.week = w - 7 and r.people = room_people
        and not exists (select 1 from weeks k2 where k2.week = z.week and k2.closed);
      bal[i] := v;
    end loop;
    total := (select sum(x) from unnest(loads) x) + (select sum(x) from unnest(pts) x);
    share := total / n;
    mean := (select avg(x) from unnest(bal) x);
    for i in 1..n loop -- catch up by at most half a share a week, so nobody comes home to a mountain
      target[i] := share - greatest(-share / 2, least(share / 2, bal[i] - mean));
    end loop;

    -- 3. How much we'd rather not give chore j to person i.
    pen := array_fill(0::numeric, array[m * n]);
    for j in 1..m loop
      last := array_fill(null::date, array[n]);
      for i in 1..n loop
        select max(z.due) into d from assignments z
        where z.chore_id = chore[j] and z.week < w and z.status <> 'missed' and coalesce(z.done_by, z.assignee) = parts[i];
        last[i] := d;
      end loop;
      for i in 1..n loop
        k := (j - 1) * n + i;
        if not parts[i] = any(string_to_array(can[j], ',')) then pen[k] := 1e9; continue; end if;
        if last[i] is not null then
          rank := (select count(*) from unnest(last) x where x > last[i]);
          pen[k] := case rank when 0 then 5 when 1 then 1.5 else 0 end;
        end if;
        if due[j] is not null then
          if private.is_away(parts[i], due[j]) then pen[k] := pen[k] + 400; end if;
        elsif not exists (select 1 from generate_series(0, w + 6 - first_day) g
                          where not private.is_away(parts[i], first_day + g)) then
          pen[k] := pen[k] + 400;
        end if;
      end loop;
    end loop;

    -- 4. Hand out the biggest jobs first, each to whoever it suits best.
    who := array_fill(0, array[m]);
    for j in 1..m loop
      best := null;
      for i in 1..n loop
        cost := power(loads[i] + pts[j] - target[i], 2) - power(loads[i] - target[i], 2) + pen[(j - 1) * n + i];
        for k in 1..j - 1 loop
          if chore[k] = chore[j] and who[k] = i then cost := cost + 4; end if;
        end loop;
        if best is null or cost < best then best := cost; pick := i; end if;
      end loop;
      who[j] := pick;
      loads[pick] := loads[pick] + pts[j];
    end loop;

    -- 5. Then keep moving or trading single chores while that makes the week fairer.
    for pass in 1..8 loop
      improved := false;
      for j in 1..m loop
        for b in 1..n loop
          a := who[j];
          continue when a = b;
          v := power(loads[a] - pts[j] - target[a], 2) - power(loads[a] - target[a], 2)
             + power(loads[b] + pts[j] - target[b], 2) - power(loads[b] - target[b], 2)
             + pen[(j - 1) * n + b] - pen[(j - 1) * n + a];
          for k in 1..m loop
            if k <> j and chore[k] = chore[j] then
              v := v + case who[k] when b then 4 when a then -4 else 0 end;
            end if;
          end loop;
          if v < -0.01 then
            who[j] := b; loads[a] := loads[a] - pts[j]; loads[b] := loads[b] + pts[j]; improved := true;
          end if;
        end loop;
        for k in j + 1..m loop
          a := who[j]; b := who[k];
          continue when a = b or chore[j] = chore[k];
          v2 := pts[k] - pts[j];
          v := power(loads[a] + v2 - target[a], 2) - power(loads[a] - target[a], 2)
             + power(loads[b] - v2 - target[b], 2) - power(loads[b] - target[b], 2)
             + pen[(j - 1) * n + b] - pen[(j - 1) * n + a] + pen[(k - 1) * n + a] - pen[(k - 1) * n + b];
          for i in 1..m loop
            if i <> j and chore[i] = chore[j] then v := v + case who[i] when b then 4 when a then -4 else 0 end; end if;
            if i <> k and chore[i] = chore[k] then v := v + case who[i] when a then 4 when b then -4 else 0 end; end if;
          end loop;
          if v < -0.01 then
            who[j] := b; who[k] := a; loads[a] := loads[a] + v2; loads[b] := loads[b] - v2; improved := true;
          end if;
        end loop;
      end loop;
      exit when not improved;
    end loop;

    -- 6. Pick a day for anything flexible: a quiet day they're home, weekends for the big jobs.
    for j in 1..m loop
      if due[j] is null then
        best := null;
        for i in 0..w + 6 - first_day loop
          d := first_day + i;
          select coalesce(sum(z.points), 0) into cost from assignments z where z.due = d and z.assignee = parts[who[j]];
          cost := cost * 2 + case when private.is_away(parts[who[j]], d) then 500 else 0 end
                + case when pts[j] >= 4 and extract(isodow from d) < 6 then 3 else 0 end
                + ('x' || substr(md5(chore[j] || ':' || d), 1, 4))::bit(16)::int / 65536.0;
          if best is null or cost < best then best := cost; best_day := d; end if;
        end loop;
        due[j] := best_day;
      end if;
      insert into assignments (chore_id, week, slot, due, points, assignee, original)
      values (chore[j], w, slot[j], due[j], pts[j], parts[who[j]], parts[who[j]]);
    end loop;
  end loop;
end $$;

-- Start a week's sharing-out again, keeping anything done or arranged by hand.
create or replace function private.rebuild_week(w date) returns void language plpgsql
set search_path = public, private, pg_temp as $$
begin
  delete from assignments where week = w and status = 'open' and not pinned;
  insert into weeks (week) values (w) on conflict do nothing;
  perform private.fill_week(w);
end $$;

-- Next week is a draft until Monday, so it can absorb votes, new chores and away days.
create or replace function private.redraft() returns void language plpgsql
set search_path = public, private, pg_temp as $$
begin
  if (select started_on from settings) is not null then
    perform private.rebuild_week(private.monday(private.today()) + 7);
  end if;
end $$;

create or replace function private.close_week(w date) returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare room_people text[]; key text; parts text[]; n int; total numeric; share numeric; cap numeric; mean numeric; line text; r record;
begin
  update requests q set status = 'expired' from assignments z
   where q.assignment_id = z.id and z.week = w and q.status = 'open';
  update assignments set status = 'missed' where week = w and status = 'open';

  for room_people in select distinct people from rooms loop
    key := private.pool_key(room_people);
    parts := private.participants(room_people, w);
    n := cardinality(parts);
    select coalesce(sum(z.points), 0) into total
    from assignments z join chores c on c.id = z.chore_id join rooms r2 on r2.id = c.room_id
    where z.week = w and r2.people = room_people;
    continue when n = 0 or total = 0;
    share := total / n;

    insert into ledger (week, pool, member_id, credit, share, balance)
    select w, key, x.id, x.credit, x.share, x.prev + x.credit - x.share from (
      select m.id, case when m.id = any(parts) then share else 0 end as share,
        coalesce((select sum(z.points) from assignments z join chores c on c.id = z.chore_id join rooms r3 on r3.id = c.room_id
                  where z.week = w and r3.people = room_people and z.status = 'done' and z.done_by = m.id), 0) as credit,
        coalesce((select l.balance from ledger l where l.pool = key and l.member_id = m.id and l.week < w
                  order by l.week desc limit 1), 0) as prev
      from members m where m.id = any(room_people) and m.user_id is not null) x
    on conflict do nothing;

    -- Only the gap between people matters, and debts stop growing at about a week and a half of chores.
    cap := greatest(share * 1.5, 10);
    select avg(balance) into mean from ledger where week = w and pool = key;
    update ledger set balance = greatest(-cap, least(cap, balance - mean)) where week = w and pool = key;

    if n > 1 then
      select string_agg(m.name || ' ' || round(l.credit), ', ' order by l.credit desc) into line
      from ledger l join members m on m.id = l.member_id where l.week = w and l.pool = key;
      perform private.post(room_people, null, 'week', 'Last week''s points: ' || line);
    end if;
  end loop;

  for r in select z.assignee from assignments z where z.week = w group by z.assignee
           having bool_and(z.status = 'done') loop
    insert into coins (member_id, amount, reason) values (r.assignee, 40, 'Clean sweep: nothing missed all week');
  end loop;
  insert into weeks (week, final, closed) values (w, true, true) on conflict (week) do update set final = true, closed = true;
end $$;

-- Runs on the first visit of the day (and from the nightly job): closes old weeks, opens the new one.
create or replace function private.roll() returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare cur date := private.monday(private.today()); w date; s settings;
begin
  select * into s from settings;
  if s.started_on is null or s.rolled_on = private.today() then return; end if;
  perform private.touch();
  select * into s from settings;
  if s.rolled_on = private.today() then return; end if; -- someone else got here first
  for w in select week from weeks where week < cur and not closed order by week loop
    perform private.close_week(w);
  end loop;
  if not exists (select 1 from weeks where week = cur and final) then
    perform private.rebuild_week(cur);
    update weeks set final = true where week = cur;
  end if;
  perform private.rebuild_week(cur + 7);
  delete from away where to_date < private.today() - 60;
  delete from posts where created_at < now() - interval '120 days';
  update settings set rolled_on = private.today() where id = 1;
end $$;

create or replace function private.remind(evening boolean) returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare r record; monday boolean := extract(isodow from private.today()) = 1;
begin
  perform private.roll();
  for r in select z.assignee, count(*) as n, string_agg(c.emoji || ' ' || c.name, E'\n' order by z.due, c.name) as list
           from assignments z join chores c on c.id = z.chore_id
           where z.status = 'open' and z.week = private.monday(private.today()) and z.due <= private.today()
             and not private.is_away(z.assignee, private.today())
           group by z.assignee loop
    perform private.notify(array[r.assignee],
      case when evening then 'Still on your list today' when monday then 'New week, first up' else 'Today''s chores' end, r.list);
  end loop;
end $$;

-- Pays out for a finished chore. Doing someone else's earns 20% extra coins.
create or replace function private.pay(a public.assignments, who text) returns void language sql
set search_path = public, private, pg_temp as $$
  insert into coins (member_id, amount, reason, assignment_id)
  select who, a.points * 10 + case when a.original <> who then a.points * 2 else 0 end,
         c.name || case when a.original <> who then ' (helping ' || private.name_of(a.original) || ')' else '' end, a.id
  from chores c where c.id = a.chore_id
$$;

create or replace function private.balance_of(who text) returns int language sql stable
set search_path = public, private, pg_temp as
$$ select coalesce(sum(amount), 0)::int from coins where member_id = who $$;

-- Fetch an assignment the signed-in person is allowed to see, or fail.
create or replace function private.visible_assignment(aid bigint, who text,
  out a public.assignments, out chore public.chores, out audience text[]) language plpgsql stable
set search_path = public, private, pg_temp as $$
begin
  select z.* into a from assignments z join chores c on c.id = z.chore_id join rooms r on r.id = c.room_id
   where z.id = aid and who = any(r.people);
  if a.id is null then raise exception 'That chore isn''t on the rota any more'; end if;
  select * into chore from chores where id = a.chore_id;
  select people into audience from rooms where id = chore.room_id;
end $$;

create or replace function private.others(aud text[], who text) returns text[] language sql immutable as
$$ select array_remove(aud, who) $$;

create or replace function private.nice_day(d date) returns text language sql stable as
$$ select trim(to_char(d, 'Dy')) || ' ' || extract(day from d)::int || ' ' || to_char(d, 'Mon') $$;

-- ── API: everything the app can do ──────────────────────────────────────────

create or replace function public.join_home(code text) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare m members;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from members where user_id = auth.uid()) then return; end if;
  perform private.touch();
  select * into m from members where user_id is null
     and invite_code = upper(regexp_replace(coalesce(code, ''), '[^0-9a-zA-Z]', '', 'g'));
  if m.id is null then raise exception 'That invite code isn''t right, or has already been used'; end if;
  update members set user_id = auth.uid(), invite_code = null, joined_on = coalesce(joined_on, private.today()) where id = m.id;
  if not exists (select 1 from coins where member_id = m.id) then
    insert into coins (member_id, amount, reason) values (m.id, 150, 'Welcome home');
  end if;
  perform private.post((select array_agg(id) from members), m.id, 'join', 'joined Oldmill Chores');
  perform private.redraft();
end $$;

create or replace function public.app_version() returns text language plpgsql stable security definer
set search_path = public, private, pg_temp as $$
begin
  perform private.me();
  return (select version || ':' || private.today() from settings);
end $$;

create or replace function public.app_state() returns jsonb language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); cur date; res jsonb;
begin
  perform private.roll();
  cur := private.monday(private.today());
  select jsonb_build_object(
    'version', s.version || ':' || private.today(),
    'today', private.today(), 'week', cur, 'startedOn', s.started_on,
    'me', me.id, 'isAdmin', me.is_admin, 'ntfyTopic', me.ntfy_topic,
    'coins', private.balance_of(me.id),
    'members', (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'theme', theme, 'avatar', avatar,
        'joined', user_id is not null, 'invite', case when me.is_admin then invite_code end) order by sort) from members),
    'rooms', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'emoji', emoji, 'floor', floor,
        'people', people, 'pool', private.pool_key(people)) order by sort, name) from rooms where me.id = any(people)), '[]'),
    'chores', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'room', c.room_id, 'name', c.name, 'emoji', c.emoji,
        'notes', c.notes, 'people', c.people, 'times', c.times, 'days', c.days, 'everyWeeks', c.every_weeks, 'onceOn', c.once_on,
        'points', c.points, 'active', c.active,
        'myVote', (select points from votes v where v.chore_id = c.id and v.member_id = me.id),
        'voteCount', (select count(*) from votes v where v.chore_id = c.id),
        -- other people's votes stay hidden until you've cast yours
        'votes', case when exists (select 1 from votes v where v.chore_id = c.id and v.member_id = me.id)
                 then (select jsonb_object_agg(v.member_id, v.points) from votes v where v.chore_id = c.id) end) order by c.id)
        from chores c join rooms r on r.id = c.room_id where me.id = any(r.people)), '[]'),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('id', z.id, 'chore', z.chore_id, 'week', z.week, 'due', z.due,
        'points', z.points, 'assignee', z.assignee, 'original', z.original, 'status', z.status, 'doneBy', z.done_by,
        'doneAt', z.done_at) order by z.due, z.id)
        from assignments z join chores c on c.id = z.chore_id join rooms r on r.id = c.room_id
        where z.week between cur - 7 and cur + 7 and me.id = any(r.people)), '[]'),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'assignment', q.assignment_id, 'from', q.from_member,
        'note', q.note, 'at', q.created_at,
        'offers', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'from', o.member_id, 'assignment', o.assignment_id))
            from offers o join assignments oz on oz.id = o.assignment_id
            where o.request_id = q.id and o.status = 'open' and oz.status = 'open' and oz.assignee = o.member_id
              and me.id in (q.from_member, o.member_id)), '[]')) order by z.due)
        from requests q join assignments z on z.id = q.assignment_id join chores c on c.id = z.chore_id join rooms r on r.id = c.room_id
        where q.status = 'open' and z.status = 'open' and me.id = any(r.people)), '[]'),
    'away', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'member', member_id, 'from', from_date, 'to', to_date, 'note', note)
        order by from_date) from away where to_date >= cur), '[]'),
    'posts', coalesce((select jsonb_agg(to_jsonb(p) order by p.id desc) from (
        select id, member_id as member, audience, kind, body, cheers, created_at as at from posts
        where me.id = any(audience) order by id desc limit 80) p), '[]'),
    'balances', coalesce((select jsonb_agg(jsonb_build_object('pool', b.pool, 'member', b.member_id, 'balance', b.balance)) from (
        select distinct on (l.pool, l.member_id) l.pool, l.member_id, l.balance from ledger l
        where me.id = any(string_to_array(l.pool, ',')) order by l.pool, l.member_id, l.week desc) b), '[]'),
    'history', coalesce((select jsonb_agg(jsonb_build_object('week', l.week, 'pool', l.pool, 'member', l.member_id,
        'credit', l.credit, 'share', l.share) order by l.week) from ledger l
        where me.id = any(string_to_array(l.pool, ',')) and l.week >= cur - 56), '[]'),
    'items', (select jsonb_agg(jsonb_build_object('id', id, 'slot', slot, 'name', name, 'price', price) order by price, sort) from items),
    'owned', coalesce((select jsonb_agg(item_id) from owned where member_id = me.id), '[]'),
    'coinLog', coalesce((select jsonb_agg(to_jsonb(x)) from (select amount, reason, created_at as at from coins
        where member_id = me.id order by id desc limit 25) x), '[]')
  ) into res from settings s;
  return res;
end $$;

create or replace function public.start_rota(url text) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); cur date := private.monday(private.today());
begin
  if not me.is_admin then raise exception 'Only the person who set this up can start the rota'; end if;
  perform private.touch();
  if (select started_on from settings) is not null then return; end if;
  update settings set started_on = private.today(), rolled_on = private.today(),
    app_url = case when url ~ '^https://' then left(url, 200) end where id = 1;
  perform private.rebuild_week(cur);
  update weeks set final = true where week = cur;
  perform private.rebuild_week(cur + 7);
  perform private.post((select array_agg(id) from members), me.id, 'start', 'started the rota. Here we go!');
  perform private.notify((select array_agg(id) from members where id <> me.id), 'The rota has started', 'Open the app to see your chores.');
end $$;

create or replace function public.complete_chore(assignment bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); v record; a assignments; cur date := private.monday(private.today());
begin
  perform private.roll();
  perform private.touch();
  select * into v from private.visible_assignment(assignment, me.id);
  a := v.a;
  if a.status = 'done' then raise exception '% already did that one', private.name_of(a.done_by); end if;
  if a.week > cur then raise exception 'That one''s for next week'; end if;
  if a.status = 'missed' then
    -- Forgot to tick it on Sunday night? Last week can still be ticked on Monday and Tuesday.
    if a.week <> cur - 7 or private.today() > cur + 1 then raise exception 'Too late to tick that one'; end if;
    update ledger set credit = credit + a.points, balance = balance + a.points
     where week = a.week and pool = private.pool_key(v.audience) and member_id = me.id;
  end if;
  update assignments set status = 'done', done_by = me.id, done_at = now() where id = a.id;
  perform private.pay(a, me.id);
  update requests set status = 'taken', taken_by = me.id where assignment_id = a.id and status = 'open';
  perform private.post(v.audience, me.id, 'done', 'did ' || (v.chore).emoji || ' ' || (v.chore).name
    || case when a.assignee <> me.id then ' for ' || private.name_of(a.assignee) else '' end, a.id);
  if a.assignee <> me.id then
    perform private.notify(array[a.assignee], me.name || ' did one of yours', (v.chore).name || ' is done. The points go to ' || me.name || '.');
  end if;
  if a.week < cur or a.assignee <> me.id then perform private.redraft(); end if;
end $$;

create or replace function public.undo_chore(assignment bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); a assignments;
begin
  perform private.roll();
  perform private.touch();
  select * into a from assignments where id = assignment and done_by = me.id and status = 'done';
  if a.id is null then raise exception 'Only the person who ticked it can undo it'; end if;
  if a.week <> private.monday(private.today()) then raise exception 'That week is already finished'; end if;
  update assignments set status = 'open', done_by = null, done_at = null where id = a.id;
  delete from coins where assignment_id = a.id;
  delete from posts where assignment_id = a.id and kind = 'done';
  perform private.redraft();
end $$;

create or replace function public.move_chore(assignment bigint, to_day date) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); a assignments;
begin
  perform private.roll();
  perform private.touch();
  select * into a from assignments where id = assignment and assignee = me.id and status = 'open';
  if a.id is null then raise exception 'You can only move your own chores'; end if;
  if to_day is null or to_day < private.today() or to_day not between a.week and a.week + 6 then
    raise exception 'Pick a day that''s still to come in the same week'; end if;
  update assignments set due = to_day, pinned = true where id = a.id;
end $$;

create or replace function public.ask_cover(assignment bigint, note text) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); v record;
begin
  perform private.roll();
  perform private.touch();
  select * into v from private.visible_assignment(assignment, me.id);
  if (v.a).assignee <> me.id or (v.a).status <> 'open' then raise exception 'You can only ask about your own open chores'; end if;
  if cardinality(v.audience) < 2 then raise exception 'Nobody else shares that room'; end if;
  if exists (select 1 from requests q where q.assignment_id = (v.a).id and q.status = 'open') then return; end if;
  insert into requests (assignment_id, from_member, note) values ((v.a).id, me.id, left(coalesce(trim(note), ''), 300));
  update assignments set pinned = true where id = (v.a).id;
  perform private.post(v.audience, me.id, 'ask', 'needs cover for ' || (v.chore).emoji || ' ' || (v.chore).name || ' on '
    || private.nice_day((v.a).due) || case when coalesce(trim(note), '') <> '' then ': “' || left(trim(note), 300) || '”' else '' end, (v.a).id);
  perform private.notify(private.others(v.audience, me.id), me.name || ' needs cover',
    (v.chore).name || ', ' || private.nice_day((v.a).due) || ' (' || (v.a).points || ' pts)');
end $$;

create or replace function public.cancel_ask(request bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); aid bigint;
begin
  perform private.touch();
  update requests set status = 'cancelled' where id = request and from_member = me.id and status = 'open' returning assignment_id into aid;
  if aid is null then raise exception 'That request is already sorted'; end if;
  delete from posts where assignment_id = aid and kind = 'ask' and member_id = me.id;
end $$;

create or replace function public.take_ask(request bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); q requests; v record;
begin
  perform private.roll();
  perform private.touch();
  select * into q from requests where id = request and status = 'open';
  if q.id is null then raise exception 'That one''s already sorted'; end if;
  select * into v from private.visible_assignment(q.assignment_id, me.id);
  if q.from_member = me.id then raise exception 'That''s your own request'; end if;
  if (v.a).status <> 'open' then raise exception 'That one''s already done'; end if;
  update requests set status = 'taken', taken_by = me.id where id = q.id;
  update assignments set assignee = me.id, pinned = true where id = q.assignment_id;
  perform private.post(v.audience, me.id, 'cover', 'is covering ' || (v.chore).emoji || ' ' || (v.chore).name || ' for ' || private.name_of(q.from_member), (v.a).id);
  perform private.notify(array[q.from_member], me.name || ' has you covered', (v.chore).name || ', ' || private.nice_day((v.a).due));
  perform private.redraft();
end $$;

create or replace function public.offer_swap(request bigint, assignment bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); q requests; mine record; theirs record;
begin
  perform private.roll();
  perform private.touch();
  select * into q from requests where id = request and status = 'open';
  if q.id is null or q.from_member = me.id then raise exception 'That one''s already sorted'; end if;
  select * into theirs from private.visible_assignment(q.assignment_id, me.id);
  select * into mine from private.visible_assignment(assignment, me.id);
  if (mine.a).assignee <> me.id or (mine.a).status <> 'open' then raise exception 'Offer one of your own open chores'; end if;
  if not q.from_member = any(mine.audience) then raise exception 'That room isn''t shared with them'; end if;
  insert into offers (request_id, member_id, assignment_id) values (q.id, me.id, (mine.a).id)
    on conflict (request_id, assignment_id) do update set status = 'open', member_id = excluded.member_id;
  update assignments set pinned = true where id = (mine.a).id;
  perform private.notify(array[q.from_member], me.name || ' offered a swap',
    'They''ll do ' || (theirs.chore).name || ' if you do ' || (mine.chore).name || '.');
end $$;

create or replace function public.answer_swap(offer bigint, accept boolean) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); o offers; q requests; x assignments; y assignments; theirs record;
begin
  perform private.roll();
  perform private.touch();
  select * into o from offers where id = offer and status = 'open';
  select * into q from requests where id = o.request_id and status = 'open' and from_member = me.id;
  if q.id is null then raise exception 'That offer is already sorted'; end if;
  if not accept then
    update offers set status = 'declined' where id = o.id;
    perform private.notify(array[o.member_id], me.name || ' passed on the swap', 'Your chores stay as they were.');
    return;
  end if;
  select * into x from assignments where id = q.assignment_id;
  select * into y from assignments where id = o.assignment_id;
  if x.status <> 'open' or y.status <> 'open' or x.assignee <> me.id or y.assignee <> o.member_id then
    raise exception 'One of those chores has changed since. Ask again?'; end if;
  update assignments set assignee = o.member_id, original = o.member_id, pinned = true where id = x.id;
  update assignments set assignee = me.id, original = me.id, pinned = true where id = y.id;
  update offers set status = 'accepted' where id = o.id;
  update requests set status = 'taken', taken_by = o.member_id where id = q.id;
  -- The chore just received may have been up for cover itself; that request belonged to its old owner.
  update requests set status = 'cancelled' where assignment_id = y.id and status = 'open';
  select * into theirs from private.visible_assignment(x.id, me.id);
  perform private.post(theirs.audience, me.id, 'swap', 'swapped ' || (theirs.chore).emoji || ' ' || (theirs.chore).name || ' with ' || private.name_of(o.member_id), x.id);
  perform private.notify(array[o.member_id], me.name || ' accepted your swap', 'You''re now on ' || (theirs.chore).name || ', ' || private.nice_day(x.due));
  perform private.redraft();
end $$;

create or replace function public.nudge(assignment bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); v record;
begin
  perform private.touch();
  select * into v from private.visible_assignment(assignment, me.id);
  if (v.a).assignee = me.id or (v.a).status <> 'open' or (v.a).due > private.today() then raise exception 'Nothing to nudge about yet'; end if;
  if exists (select 1 from posts p where p.kind = 'nudge' and p.assignment_id = (v.a).id
             and (p.created_at at time zone 'Europe/Dublin')::date = private.today()) then
    raise exception 'They''ve already had a nudge about that today'; end if;
  perform private.post(array[me.id, (v.a).assignee], me.id, 'nudge', 'nudged ' || private.name_of((v.a).assignee) || ' about ' || (v.chore).emoji || ' ' || (v.chore).name, (v.a).id);
  perform private.notify(array[(v.a).assignee], 'A little nudge from ' || me.name, (v.chore).emoji || ' ' || (v.chore).name);
end $$;

create or replace function public.add_away(from_day date, to_day date, note text, ask boolean) returns int language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); r record; cnt int := 0; clean text := left(coalesce(trim(note), ''), 200); everyone text[];
begin
  perform private.roll();
  perform private.touch();
  if from_day is null or to_day is null or to_day < from_day or to_day < private.today() or to_day > from_day + 90 then
    raise exception 'Check those dates'; end if;
  insert into away (member_id, from_date, to_date, note) values (me.id, from_day, to_day, clean);
  perform private.redraft(); -- next week can simply plan around it
  select array_agg(id) into everyone from members;
  perform private.post(everyone, me.id, 'away', 'is away ' || private.nice_day(from_day)
    || case when to_day > from_day then ' to ' || private.nice_day(to_day) else '' end
    || case when clean <> '' then ': “' || clean || '”' else '' end);
  if ask then
    for r in select z.id, z.points, r2.people, c.name from assignments z join chores c on c.id = z.chore_id join rooms r2 on r2.id = c.room_id
             where z.assignee = me.id and z.status = 'open' and z.due between greatest(from_day, private.today()) and to_day
               and cardinality(r2.people) > 1
               and not exists (select 1 from requests q where q.assignment_id = z.id and q.status = 'open') loop
      insert into requests (assignment_id, from_member, note) values (r.id, me.id, coalesce(nullif(clean, ''), 'Away that day'));
      update assignments set pinned = true where id = r.id;
      perform private.notify(private.others(r.people, me.id), me.name || ' needs cover', r.name || ' (' || r.points || ' pts)');
      cnt := cnt + 1;
    end loop;
  end if;
  return cnt;
end $$;

create or replace function public.remove_away(away_id bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  perform private.touch();
  delete from away where id = away_id and member_id = me.id;
  perform private.redraft();
end $$;

create or replace function private.apply_points(cid bigint) returns void language plpgsql
set search_path = public, private, pg_temp as $$
begin
  -- The middle vote, so one cheeky 10 can't swing it.
  update chores set points = coalesce((select round(percentile_cont(0.5) within group (order by v.points))::int
                                       from votes v where v.chore_id = cid), points) where id = cid;
  update assignments z set points = c.points from chores c
   where c.id = cid and z.chore_id = cid and z.status = 'open';
end $$;

create or replace function public.vote(chore bigint, pts int) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  perform private.touch();
  if not exists (select 1 from chores c join rooms r on r.id = c.room_id where c.id = chore and c.active and me.id = any(r.people)) then
    raise exception 'That chore has gone'; end if;
  if pts is null or pts not between 1 and 10 then raise exception 'Votes go from 1 to 10'; end if;
  insert into votes (chore_id, member_id, points) values (chore, me.id, pts)
    on conflict (chore_id, member_id) do update set points = excluded.points;
  perform private.apply_points(chore);
  perform private.redraft();
end $$;

create or replace function public.save_chore(c jsonb) returns bigint language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare
  me members := private.me(); old chores; cid bigint := (c->>'id')::bigint; room rooms; ppl text[]; dys int[];
  nm text := left(trim(c->>'name'), 60); once date := (c->>'onceOn')::date; cur date := private.monday(private.today());
  tms int := coalesce((c->>'times')::int, 1); ev int := coalesce((c->>'everyWeeks')::int, 1); replan boolean;
begin
  perform private.roll();
  perform private.touch();
  select * into room from rooms where id = c->>'room' and me.id = any(people);
  if room.id is null then raise exception 'Pick a room'; end if;
  if coalesce(nm, '') = '' then raise exception 'Give the chore a name'; end if;
  select array_agg(distinct x order by x) into ppl from jsonb_array_elements_text(c->'people') x where x = any(room.people);
  if ppl is null then raise exception 'Pick at least one person'; end if;
  if jsonb_typeof(c->'days') = 'array' then
    select array_agg(distinct x::int order by x::int) into dys from jsonb_array_elements_text(c->'days') x where x::int between 1 and 7;
  end if;
  if once is not null and once < private.today() and cid is null then raise exception 'That day has already gone'; end if;

  if cid is null then
    insert into chores (room_id, name, emoji, notes, people, times, days, every_weeks, anchor_week, once_on, points, created_by)
    values (room.id, nm, left(coalesce(nullif(c->>'emoji', ''), '🧹'), 8), left(coalesce(c->>'notes', ''), 500), ppl, tms, dys, ev, cur, once,
            greatest(1, least(10, coalesce((c->>'points')::int, 3))), me.id) returning id into cid;
    insert into votes (chore_id, member_id, points) select cid, me.id, points from chores where id = cid;
    perform private.post(room.people, me.id, 'chore', 'added ' || left(coalesce(nullif(c->>'emoji', ''), '🧹'), 8) || ' ' || nm);
    replan := true;
  else
    select x.* into old from chores x join rooms r on r.id = x.room_id where x.id = cid and x.active and me.id = any(r.people);
    if old.id is null then raise exception 'That chore has gone'; end if;
    -- Moving a chore between shared and private rooms would rewrite history, so make a new one instead.
    if (select r.people from rooms r where r.id = old.room_id) <> room.people then
      raise exception 'Those rooms are shared by different people. Remove this chore and add it to the other room.'; end if;
    update chores set room_id = room.id, name = nm, emoji = left(coalesce(nullif(c->>'emoji', ''), '🧹'), 8),
      notes = left(coalesce(c->>'notes', ''), 500), people = ppl, times = tms, days = dys, every_weeks = ev, once_on = once where id = cid;
    replan := old.people <> ppl or old.times <> tms or old.every_weeks <> ev or old.days is distinct from dys or old.once_on is distinct from once;
    -- Anything overdue stays put: editing a chore isn't a way out of it.
    if replan then
      delete from assignments where chore_id = cid and status = 'open' and not pinned and week = cur and due >= private.today();
    end if;
  end if;
  if replan and (select started_on from settings) is not null then perform private.fill_week(cur); end if;
  perform private.redraft();
  return cid;
end $$;

create or replace function public.remove_chore(chore bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); c chores; aud text[];
begin
  perform private.touch();
  select x.* into c from chores x join rooms r on r.id = x.room_id where x.id = chore and x.active and me.id = any(r.people);
  if c.id is null then return; end if;
  select people into aud from rooms where id = c.room_id;
  update chores set active = false where id = chore;
  delete from assignments where chore_id = chore and status = 'open';
  perform private.post(aud, me.id, 'chore', 'removed ' || c.emoji || ' ' || c.name);
  perform private.redraft();
end $$;

create or replace function public.add_room(name text, emoji text, floor int, people text[]) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); ppl text[]; nm text := left(trim(add_room.name), 40);
begin
  perform private.touch();
  select array_agg(m.id order by m.id) into ppl from members m where m.id = any(add_room.people || me.id);
  if coalesce(nm, '') = '' then raise exception 'Give the room a name'; end if;
  insert into rooms (id, name, emoji, floor, sort, people)
  values ('room-' || substr(md5(gen_random_uuid()::text), 1, 8), nm, left(coalesce(nullif(add_room.emoji, ''), '🏠'), 8),
          case when add_room.floor = 1 then 1 else 0 end, 50, ppl);
end $$;

create or replace function public.say(body text, audience text[]) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); aud text[]; txt text := left(trim(say.body), 500);
begin
  if coalesce(txt, '') = '' then raise exception 'Write something first'; end if;
  perform private.touch();
  select array_agg(id order by id) into aud from members where id = any(say.audience || me.id);
  perform private.post(aud, me.id, 'say', txt);
  perform private.notify(private.others(aud, me.id), me.name, txt);
end $$;

create or replace function public.cheer(post bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  perform private.touch();
  update posts set cheers = case when me.id = any(cheers) then array_remove(cheers, me.id) else cheers || me.id end
   where id = post and me.id = any(audience);
end $$;

create or replace function public.buy_item(item text) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); i items;
begin
  perform private.touch();
  select * into i from items where id = item;
  if i.id is null then raise exception 'That''s not in the shop'; end if;
  if exists (select 1 from owned where member_id = me.id and item_id = item) then return; end if;
  if private.balance_of(me.id) < i.price then raise exception 'Not enough coins yet'; end if;
  insert into owned (member_id, item_id) values (me.id, item);
  insert into coins (member_id, amount, reason) values (me.id, -i.price, 'Bought ' || i.name);
end $$;

create or replace function public.save_avatar(avatar jsonb) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); r record;
begin
  perform private.touch();
  if jsonb_typeof(save_avatar.avatar) <> 'object' or length(save_avatar.avatar::text) > 1500 then raise exception 'Bad avatar'; end if;
  for r in select key, value from jsonb_each_text(save_avatar.avatar) loop
    if r.key !~ '^[a-zA-Z]{1,20}$' or r.value !~ '^[a-z0-9-]{0,24}$' then raise exception 'Bad avatar'; end if;
    if r.key in ('top', 'bottom', 'shoes', 'hat', 'glasses', 'held', 'bg', 'pet', 'back', 'effect') and r.value not in ('', 'none') and not exists (
      select 1 from items i where i.id = r.value and i.slot = r.key
        and (i.price = 0 or exists (select 1 from owned o where o.member_id = me.id and o.item_id = i.id))) then
      raise exception 'You don''t own that yet';
    end if;
  end loop;
  update members set avatar = save_avatar.avatar where id = me.id;
end $$;

create or replace function public.save_theme(theme text) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  if save_theme.theme not in ('navy', 'pink', 'mint', 'butter', 'lilac') then raise exception 'Unknown theme'; end if;
  perform private.touch();
  update members set theme = save_theme.theme where id = me.id;
end $$;

create or replace function public.set_alerts(enabled boolean) returns text language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); t text;
begin
  perform private.touch();
  if enabled then t := coalesce(me.ntfy_topic, 'oldmill-' || replace(gen_random_uuid()::text, '-', '')); end if;
  update members set ntfy_topic = t where id = me.id;
  return t;
end $$;

create or replace function public.test_alert() returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin perform private.notify(array[me.id], 'It works!', 'Chore alerts will land here.'); end $$;

-- Forgotten password: wipes that person's sign-in and hands back a fresh invite code. Their chores,
-- points and avatar stay.
create or replace function public.reset_login(member text) returns text language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); uid uuid; code text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
begin
  if not me.is_admin or member = me.id then raise exception 'Only the person who set this up can reset someone else''s login'; end if;
  perform private.touch();
  select user_id into uid from members where id = member;
  update members set user_id = null, invite_code = code where id = member;
  if uid is not null then delete from auth.users where id = uid; end if;
  return code;
end $$;

-- Lock the doors: signed-in people can call the API functions, and nothing else.
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'private' or (n.nspname = 'public' and p.proname in (
             'join_home','app_version','app_state','start_rota','complete_chore','undo_chore','move_chore','ask_cover','cancel_ask',
             'take_ask','offer_swap','answer_swap','nudge','add_away','remove_away','vote','save_chore','remove_chore','add_room',
             'say','cheer','buy_item','save_avatar','save_theme','set_alerts','test_alert','reset_login')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'public' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

-- ── Starting data ───────────────────────────────────────────────────────────

insert into settings (id) values (1) on conflict do nothing;

insert into members (id, name, sort, theme, is_admin, invite_code)
select x.id, x.name, x.sort, x.theme, x.adm, upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
from (values ('kamil', 'Kamil', 1, 'navy', true), ('chloe', 'Chloe', 2, 'pink', false), ('caleb', 'Caleb', 3, 'mint', false)) x(id, name, sort, theme, adm)
on conflict do nothing;

insert into rooms (id, name, emoji, floor, sort, people) values
  ('hall',     'Hallway',      '🚪', 0, 1, '{caleb,chloe,kamil}'),
  ('caleb',    'Caleb''s room','🎧', 0, 2, '{caleb}'),
  ('sitting',  'Sitting room', '🛋️', 0, 3, '{caleb,chloe,kamil}'),
  ('kitchen',  'Kitchen',      '🍳', 0, 4, '{caleb,chloe,kamil}'),
  ('landing',  'Landing & stairs', '🪜', 1, 5, '{chloe,kamil}'),
  ('bathroom', 'Bathroom',     '🛁', 1, 6, '{chloe,kamil}'),
  ('bedroom',  'Bedroom',      '🛏️', 1, 7, '{chloe,kamil}')
on conflict do nothing;

insert into chores (room_id, name, emoji, notes, people, times, every_weeks, anchor_week, points)
select x.room, x.name, x.emoji, x.notes, r.people, x.times, x.ev, private.monday(private.today()) + x.shift * 7, x.pts
from (values
  ('kitchen', 'Empty the rubbish bin', '🗑️', 'Bag out, new bag in, quick wipe of the lid.', 3, 1, 0, 1),
  ('kitchen', 'Take out the recycling', '♻️', 'Rinse anything sticky and flatten the boxes.', 1, 1, 0, 2),
  ('kitchen', 'Wipe counters and hob', '🧽', 'Counters, hob, splashback and the sink.', 3, 1, 0, 2),
  ('kitchen', 'Mop the kitchen floor', '🪣', 'Sweep first, then mop.', 1, 1, 0, 4),
  ('kitchen', 'Clear out the fridge', '🧊', 'Bin what''s gone off and wipe the shelves.', 1, 2, 0, 3),
  ('kitchen', 'Clean the oven and microwave', '🔥', '', 1, 4, 1, 6),
  ('sitting', 'Tidy the sitting room', '🛋️', 'Cups, blankets, cushions, anything lying about.', 2, 1, 0, 2),
  ('sitting', 'Hoover the sitting room', '🧹', 'Get under the couch too.', 1, 1, 0, 4),
  ('sitting', 'Dust the surfaces', '🪶', 'Telly, shelves and window sills.', 1, 2, 1, 2),
  ('hall', 'Sweep the hallway', '👟', 'Shoes in line and floor swept.', 1, 1, 0, 2),
  ('bathroom', 'Scrub the shower and bath', '🚿', 'Tiles, screen, taps and the plughole.', 1, 1, 0, 5),
  ('bathroom', 'Clean the toilet and sink', '🚽', 'Mirror as well.', 1, 1, 0, 4),
  ('bathroom', 'Mop the bathroom floor', '🪣', 'Wash the bath mat while you''re at it.', 1, 2, 0, 3),
  ('bedroom', 'Change the bed sheets', '🛏️', '', 1, 2, 1, 4),
  ('bedroom', 'Do a load of laundry', '🧺', 'Wash, dry and put away. All three count!', 2, 1, 0, 3),
  ('landing', 'Hoover the bedroom, landing and stairs', '🧹', '', 1, 1, 0, 4)
) x(room, name, emoji, notes, times, ev, shift, pts) join rooms r on r.id = x.room
where not exists (select 1 from chores);

insert into items (id, slot, name, price, sort) values
  ('tee', 'top', 'T-shirt', 0, 1), ('stripes', 'top', 'Stripy top', 0, 2), ('hoodie', 'top', 'Hoodie', 120, 3),
  ('jumper', 'top', 'Heart jumper', 150, 4), ('dress', 'top', 'Summer dress', 160, 5), ('dungarees', 'top', 'Dungarees', 180, 6),
  ('jersey', 'top', 'Match jersey', 200, 7), ('raincoat', 'top', 'Raincoat', 220, 8), ('tux', 'top', 'Tuxedo', 260, 9),
  ('robe', 'top', 'Bathrobe', 300, 10), ('cape', 'top', 'Hero cape', 450, 11),
  ('jeans', 'bottom', 'Jeans', 0, 1), ('shorts', 'bottom', 'Shorts', 0, 2), ('joggers', 'bottom', 'Joggers', 80, 3),
  ('skirt', 'bottom', 'Skirt', 100, 4), ('pjs', 'bottom', 'Pyjama bottoms', 120, 5), ('tutu', 'bottom', 'Tutu', 240, 6),
  ('trainers', 'shoes', 'Trainers', 0, 1), ('slippers', 'shoes', 'Fluffy slippers', 80, 2), ('wellies', 'shoes', 'Wellies', 120, 3),
  ('boots', 'shoes', 'Chunky boots', 140, 4), ('skates', 'shoes', 'Roller skates', 320, 5),
  ('party', 'hat', 'Party hat', 90, 1), ('cap', 'hat', 'Cap', 100, 2), ('beanie', 'hat', 'Beanie', 100, 3), ('bucket', 'hat', 'Bucket hat', 130, 4),
  ('shower', 'hat', 'Shower cap', 150, 5), ('chef', 'hat', 'Chef''s hat', 180, 6), ('headphones', 'hat', 'Headphones', 220, 7),
  ('flowers', 'hat', 'Flower crown', 240, 8), ('bunny', 'hat', 'Bunny ears', 280, 9), ('cowboy', 'hat', 'Cowboy hat', 300, 10),
  ('halo', 'hat', 'Halo', 600, 11), ('crown', 'hat', 'Crown', 800, 12),
  ('round', 'glasses', 'Round glasses', 80, 1), ('shades', 'glasses', 'Sunglasses', 120, 2), ('hearts', 'glasses', 'Heart glasses', 160, 3),
  ('goggles', 'glasses', 'Snorkel mask', 180, 4),
  ('sponge', 'held', 'Sponge', 60, 1), ('mug', 'held', 'Cup of tea', 90, 2), ('duster', 'held', 'Feather duster', 90, 3), ('duck', 'held', 'Rubber duck', 110, 4),
  ('plunger', 'held', 'Plunger', 130, 5), ('boba', 'held', 'Bubble tea', 140, 6), ('bouquet', 'held', 'Bouquet', 170, 7), ('mop', 'held', 'Trusty mop', 200, 8),
  ('goldbrush', 'held', 'Golden toilet brush', 700, 9),
  ('plain', 'bg', 'Plain', 0, 1), ('sunset', 'bg', 'Sunset', 120, 2), ('bubbles', 'bg', 'Bubbles', 140, 3), ('forest', 'bg', 'Forest', 200, 4),
  ('night', 'bg', 'Starry night', 220, 5), ('rainbow', 'bg', 'Rainbow', 300, 6), ('disco', 'bg', 'Disco', 350, 7),
  ('goldfish', 'pet', 'Goldfish', 250, 1), ('frog', 'pet', 'Frog', 350, 2), ('roomba', 'pet', 'Robot hoover', 400, 3),
  ('cat', 'pet', 'Cat', 500, 4), ('dog', 'pet', 'Dog', 500, 5),
  ('binbag', 'top', 'Bin bag dress', 60, 20),
  ('apron', 'top', 'Apron', 110, 21),
  ('hawaiian', 'top', 'Hawaiian shirt', 170, 22),
  ('leather', 'top', 'Leather jacket', 280, 23),
  ('bee', 'top', 'Bee costume', 320, 24),
  ('dino', 'top', 'Dinosaur onesie', 480, 25),
  ('astronaut', 'top', 'Spacesuit', 650, 26),
  ('leopard', 'bottom', 'Leopard leggings', 140, 20),
  ('flares', 'bottom', 'Flares', 150, 21),
  ('lederhosen', 'bottom', 'Lederhosen', 170, 22),
  ('kilt', 'bottom', 'Kilt', 180, 23),
  ('sliders', 'shoes', 'Socks and sliders', 60, 20),
  ('clogs', 'shoes', 'Rubber clogs', 90, 21),
  ('ducks', 'shoes', 'Duck slippers', 180, 22),
  ('rockets', 'shoes', 'Rocket boots', 450, 23),
  ('pail', 'hat', 'Bucket. An actual bucket', 70, 20),
  ('santa', 'hat', 'Santa hat', 110, 21),
  ('propeller', 'hat', 'Propeller cap', 190, 22),
  ('froggy', 'hat', 'Frog hat', 240, 23),
  ('pirate', 'hat', 'Pirate hat', 290, 24),
  ('viking', 'hat', 'Viking helmet', 320, 25),
  ('wizard', 'hat', 'Wizard hat', 380, 26),
  ('ufo', 'hat', 'Tiny UFO', 900, 27),
  ('eyepatch', 'glasses', 'Eyepatch', 70, 20),
  ('cateye', 'glasses', 'Cat-eye glasses', 110, 21),
  ('starry', 'glasses', 'Star glasses', 160, 22),
  ('monocle', 'glasses', 'Monocle', 200, 23),
  ('laser', 'glasses', 'Laser visor', 260, 24),
  ('loo', 'held', 'Loo roll', 50, 20),
  ('spray', 'held', 'Spray bottle', 80, 21),
  ('icecream', 'held', 'Ice cream', 100, 22),
  ('pizza', 'held', 'Slice of pizza', 110, 23),
  ('broom', 'held', 'Broom', 120, 24),
  ('balloon', 'held', 'Balloon', 130, 25),
  ('wand', 'held', 'Magic wand', 260, 26),
  ('guitar', 'held', 'Guitar', 360, 27),
  ('saber', 'held', 'Laser sword', 420, 28),
  ('messy', 'bg', 'The flat before', 50, 20),
  ('snow', 'bg', 'Snow day', 180, 21),
  ('beach', 'bg', 'Beach', 220, 22),
  ('candy', 'bg', 'Candy land', 260, 23),
  ('aquarium', 'bg', 'Under the sea', 300, 24),
  ('space', 'bg', 'Outer space', 400, 25),
  ('dustbunny', 'pet', 'Dust bunny', 80, 20),
  ('snail', 'pet', 'Snail', 140, 21),
  ('duckling', 'pet', 'Duckling', 280, 22),
  ('rabbit', 'pet', 'Rabbit', 340, 23),
  ('ghost', 'pet', 'Friendly ghost', 420, 24),
  ('penguin', 'pet', 'Penguin', 480, 25),
  ('dragon', 'pet', 'Baby dragon', 950, 26),
  ('backpack', 'back', 'Backpack', 100, 20),
  ('shell', 'back', 'Turtle shell', 240, 21),
  ('butterfly', 'back', 'Butterfly wings', 320, 22),
  ('bat', 'back', 'Bat wings', 340, 23),
  ('angel', 'back', 'Angel wings', 420, 24),
  ('jetpack', 'back', 'Jetpack', 600, 25),
  ('stink', 'effect', 'Smelly', 40, 20),
  ('rain', 'effect', 'Personal rain cloud', 120, 21),
  ('notes', 'effect', 'Music', 150, 22),
  ('love', 'effect', 'Hearts', 170, 23),
  ('sparkles', 'effect', 'Sparkles', 220, 24),
  ('confetti', 'effect', 'Confetti', 250, 25),
  ('fire', 'effect', 'On fire', 750, 26)
on conflict (id) do update set slot = excluded.slot, name = excluded.name, price = excluded.price, sort = excluded.sort;

-- ── Reminders and the nightly rollover ──────────────────────────────────────
-- Times are UTC (Dublin is UTC, or UTC+1 in summer).

do $$ begin
  create extension if not exists pg_net;
  create extension if not exists pg_cron;
  perform cron.schedule('oldmill-roll', '10 0,1 * * *', 'select private.roll()');
  perform cron.schedule('oldmill-morning', '30 7 * * *', 'select private.remind(false)');
  perform cron.schedule('oldmill-evening', '0 18 * * *', 'select private.remind(true)');
exception when others then raise notice 'Reminders are off: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';

-- The result of the script: one invite code per person who hasn't joined yet.
select name, invite_code from members where invite_code is not null order by sort;
