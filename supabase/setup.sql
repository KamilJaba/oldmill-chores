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
  avatar jsonb not null default '{}'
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

-- Added later. `add column if not exists` keeps this file safe to run again.
alter table public.members add column if not exists nudge_at time default '19:00'; -- Dublin time; null = off
alter table public.members add column if not exists nudged_on date;
alter table public.members drop column if exists ntfy_topic; -- alerts used to go through ntfy.sh
alter table public.chores add column if not exists steps text[] not null default '{}';
alter table public.assignments add column if not exists snoozes int not null default 0;
alter table public.assignments add column if not exists checked text[] not null default '{}';
alter table public.posts add column if not exists note text not null default '';
alter table public.posts add column if not exists reacts jsonb not null default '{}'; -- {"❤️": ["id", …]}; `cheers` mirrors the 👏 ones for older apps
alter table public.posts add column if not exists reacted text[] not null default '{}'; -- who has already set off an alert here, so toggling can't spam
update public.posts set reacts = reacts || jsonb_build_object('👏', to_jsonb(cheers)) where cardinality(cheers) > 0 and not reacts ? '👏';
alter table public.posts add column if not exists reply_to bigint; -- no foreign key: a reply outlives the message it answered
alter table public.assignments add column if not exists ticked_by text references public.members(id); -- set when someone else said it was done
alter table public.members add column if not exists seen_post bigint;                  -- how far down the Board they've read
update public.members set seen_post = (select coalesce(max(id), 0) from public.posts) where seen_post is null and joined_on is not null;
alter table public.members add column if not exists morning_at time default '07:30';   -- Dublin time; null = off
alter table public.members add column if not exists morning_on date;
alter table public.members add column if not exists quiet_from time;                   -- alerts wait until quiet_to; null = never quiet
alter table public.members add column if not exists quiet_to time;
alter table public.members add column if not exists mute text[] not null default '{}'; -- topics they don't want: see private.notify
alter table public.items add column if not exists box_only boolean not null default false;
alter table public.items add column if not exists event text;                          -- sold from that event until the next one starts
alter table public.members add column if not exists seen_event text;                   -- the last event they were told about
alter table public.members add column if not exists aim jsonb;                          -- what they're saving up for: {kind, id, room}
alter table public.chores add column if not exists every_days int check (every_days between 2 and 90); -- "every 10 days", counted from anchor_day
alter table public.chores add column if not exists anchor_day date;
alter table public.chores add column if not exists supplies text[] not null default '{}';
alter table public.chores add column if not exists then_text text not null default '';  -- what to be reminded of afterwards
alter table public.chores add column if not exists then_mins int check (then_mins between 5 and 1440);
alter table public.rooms add column if not exists dirty_by text references public.members(id); -- flagged, until someone does something in there
alter table public.rooms add column if not exists dirty_on date;
alter table public.rooms add column if not exists decor jsonb not null default '{}';    -- what's up now, by slot
alter table public.rooms add column if not exists decor_owned text[] not null default '{}';

-- "Now hang it up": started by ticking a chore, or by hand when the machine goes on.
create table if not exists public.timers (
  assignment_id bigint primary key references public.assignments(id) on delete cascade,
  member_id text not null references public.members(id),
  body text not null,
  at timestamptz not null,
  by_hand boolean not null,
  sent boolean not null default false,
  done boolean not null default false
);

-- A busy week: about half the usual share, made up over the following weeks.
create table if not exists public.busy (
  week date not null,
  member_id text not null references public.members(id),
  primary key (week, member_id)
);

create table if not exists public.guests (
  id bigint generated always as identity primary key,
  on_date date not null,
  note text not null default '',
  added_by text not null references public.members(id)
);

create table if not exists public.cleanups (
  id bigint generated always as identity primary key,
  starts timestamptz not null,
  mins int not null check (mins between 10 and 120),
  by_member text not null references public.members(id),
  joined text[] not null,
  paid text[] not null default '{}',
  sent boolean not null default false
);

create table if not exists public.trades (
  id bigint generated always as identity primary key,
  from_member text not null references public.members(id),
  to_member text not null references public.members(id),
  give text not null references public.items(id),
  want text not null references public.items(id),
  status text not null default 'open' check (status in ('open', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  check (from_member <> to_member)
);

-- Wallpaper, rugs and so on. Bought for a room and shared by everyone who shares that room.
create table if not exists public.decor (
  id text primary key,
  slot text not null,
  name text not null,
  price int not null,
  sort int not null default 0,
  event text
);

-- Surprises. `starts` is MM-DD, or days from Easter. The app only ever hears about the one that's on now.
create table if not exists public.events (
  id text primary key,
  name text not null,
  emoji text not null,
  blurb text not null,
  starts text not null,
  days int not null
);

-- One-time codes behind the Done buttons on phone alerts. Each works for one person, one chore, one day.
create table if not exists public.alert_codes (
  code text primary key,
  member_id text not null references public.members(id) on delete cascade,
  assignment_id bigint not null references public.assignments(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.alert_codes add column if not exists request_id bigint references public.requests(id) on delete cascade; -- set on an "I'll do it" button

-- Alerts that arrived during someone's quiet hours.
create table if not exists public.held (
  id bigint generated always as identity primary key,
  member_id text not null references public.members(id) on delete cascade,
  title text not null,
  msg text not null,
  jobs bigint[],
  open text,
  ask bigint,
  post bigint,
  created_at timestamptz not null default now()
);

-- A photo sent with a message. Kept apart from `posts` so the Board stays quick to load.
create table if not exists public.post_photos (
  post_id bigint primary key references public.posts(id) on delete cascade,
  data text not null
);

-- Weeks where someone missed nothing. Streaks are counted from these.
create table if not exists public.clean_weeks (
  week date not null,
  member_id text not null references public.members(id),
  primary key (week, member_id)
);

create table if not exists public.badges (
  id text primary key,
  name text not null,
  emoji text not null,
  blurb text not null,
  sort int not null default 0
);

-- One roll per finished chore. Undoing sets `void`, and ticking again brings the same roll back,
-- so nobody can tick and untick their way to a rarer one.
create table if not exists public.badge_drops (
  id bigint generated always as identity primary key,
  member_id text not null references public.members(id),
  badge_id text not null references public.badges(id),
  tier int not null check (tier between 0 and 3),
  audience text[] not null,          -- who shares the room it came from
  assignment_id bigint references public.assignments(id) on delete set null,
  void boolean not null default false,
  created_at timestamptz not null default now(),
  unique (assignment_id, member_id, badge_id)
);

create table if not exists public.boxes (
  id bigint generated always as identity primary key,
  member_id text not null references public.members(id),
  reason text not null,
  created_at timestamptz not null default now(),
  opened_at timestamptz,
  item_id text references public.items(id),
  coins int
);

-- The shared takeaway bar. Only chores in rooms everyone shares count towards it.
create table if not exists public.goals (
  id bigint generated always as identity primary key,
  target int not null check (target between 20 and 1000),
  started_at timestamptz not null default now(),
  reached_at timestamptz,
  claimed_at timestamptz
);
create table if not exists public.goal_picks (
  member_id text primary key references public.members(id),
  food text not null
);

create table if not exists public.shopping (
  id bigint generated always as identity primary key,
  name text not null,
  audience text[] not null,
  added_by text not null references public.members(id),
  added_at timestamptz not null default now(),
  got_by text references public.members(id),
  got_at timestamptz
);

-- Small JPEGs (the phone shrinks them first), kept in the database so the same visibility rules apply.
create table if not exists public.photos (
  id bigint generated always as identity primary key,
  assignment_id bigint not null references public.assignments(id) on delete cascade,
  member_id text not null references public.members(id),
  kind text not null check (kind in ('before', 'after')),
  data text not null,
  created_at timestamptz not null default now(),
  unique (assignment_id, kind)
);

-- 1 = likes it, -1 = hates it. Only ever shown to the person themselves.
create table if not exists public.prefs (
  chore_id bigint references public.chores(id) on delete cascade,
  member_id text references public.members(id) on delete cascade,
  feeling int not null check (feeling in (-1, 1)),
  primary key (chore_id, member_id)
);
-- Where to send each person's phone alerts: one row per phone or browser that turned them on.
create table if not exists public.push_subs (
  id bigint generated always as identity primary key,
  member_id text not null references public.members(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
-- One row. The sender (supabase/functions/push) makes its own signing keys and puts them here.
create table if not exists public.push_keys (
  id int primary key default 1 check (id = 1),
  url text,
  secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  public_key text,
  private_key jsonb
);

do $$ declare t text; begin
  foreach t in array array['held','post_photos','clean_weeks','badges','badge_drops','boxes','goals','goal_picks','shopping','photos','prefs','push_subs','push_keys','timers','busy','guests','cleanups','trades','decor','events','alert_codes','settings','members','rooms','chores','votes','weeks','assignments','ledger',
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

-- The Board: messages and a record of what everyone did, in one feed. Entries are never edited or
-- removed when something is undone; the undo gets its own entry.
drop function if exists private.post(text[], text, text, text, bigint);
create or replace function private.post(aud text[], who text, k text, txt text, assignment bigint default null, why text default '')
returns void language sql set search_path = public, private, pg_temp as
$$ insert into posts (audience, member_id, kind, body, assignment_id, note)
   values (aud, who, k, txt, assignment, left(coalesce(trim(why), ''), 300)) $$;

-- Minutes since midnight in Dublin.
create or replace function private.minute() returns int language sql stable as
$$ select extract(hour from t)::int * 60 + extract(minute from t)::int from (select now() at time zone 'Europe/Dublin' as t) x $$;

create or replace function private.is_quiet(m public.members, mins int) returns boolean language sql immutable as $$
  select case when m.quiet_from is null or m.quiet_to is null then false
    when m.quiet_from < m.quiet_to then mins >= f and mins < t else mins >= f or mins < t end
  from (select extract(epoch from m.quiet_from)::int / 60 as f, extract(epoch from m.quiet_to)::int / 60 as t) x $$;

-- Phone alerts, sent by the `push` Edge Function. Quietly does nothing until private.push_start has been run.
-- What's worth one: someone wrote to you or needs an answer from you, your own chores, and the week's rota. Everything else stays on the Board.
-- `topic` is what people can switch off (messages, reactions, cover, chores, extras) and what waits out quiet hours. No topic means they asked
-- for it at that time, so it always goes through. `open` is where a tap goes: board, rota, ask-<request>, or Home. `ask` adds an "I'll do it" button.
drop function if exists private.notify(text[], text, text);
drop function if exists private.notify(text[], text, text, bigint[]);
drop function if exists private.notify(text[], text, text, bigint[], text);
create or replace function private.notify(who text[], title text, msg text, jobs bigint[] default null, open text default null,
  topic text default null, ask bigint default null, post bigint default null) returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare m members;
begin
  for m in select * from members x where x.id = any(who) and exists (select 1 from push_subs p where p.member_id = x.id) order by x.sort loop
    continue when topic = any(m.mute);
    if topic is not null and private.is_quiet(m, private.minute()) then
      insert into held (member_id, title, msg, jobs, open, ask, post) values (m.id, notify.title, notify.msg, notify.jobs, notify.open, notify.ask, notify.post);
    else
      perform private.push(m.id, title, msg, jobs, open, ask);
    end if;
  end loop;
exception when others then raise notice 'alert: %', sqlerrm; -- a failed alert must never undo the chore
end $$;

create or replace function private.push(who text, title text, msg text, jobs bigint[], open text, ask bigint) returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare k push_keys; buttons jsonb; c text;
begin
  select * into k from push_keys;
  if k.url is null or to_regnamespace('net') is null then return; end if;
  if ask is not null then
    insert into alert_codes (code, member_id, assignment_id, request_id)
    select replace(gen_random_uuid()::text, '-', ''), who, q.assignment_id, q.id from requests q where q.id = ask and q.status = 'open' returning code into c;
    if c is not null then buttons := jsonb_build_array(jsonb_build_object('code', c, 'title', '🙋 I''ll do it')); end if;
  elsif cardinality(jobs) > 0 then -- up to two "Done" buttons, on phones that show them
    with picked as (select z.id, c.emoji || ' ' || c.name as name, o.ord from unnest(jobs) with ordinality o(id, ord)
                    join assignments z on z.id = o.id join chores c on c.id = z.chore_id order by o.ord limit 2),
    made as (insert into alert_codes (code, member_id, assignment_id)
             select replace(gen_random_uuid()::text, '-', ''), who, id from picked returning code, assignment_id)
    select jsonb_agg(jsonb_build_object('code', made.code, 'title', case when cardinality(jobs) = 1 then '✅ Done' else '✅ ' || left(picked.name, 22) end) order by picked.ord)
      into buttons from made join picked on picked.id = made.assignment_id;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 25000)' using k.url,
    jsonb_strip_nulls(jsonb_build_object('to', array[who], 'title', title, 'message', msg, 'buttons', buttons, 'open', open)),
    jsonb_build_object('content-type', 'application/json', 'x-push-secret', k.secret);
exception when others then raise notice 'alert: %', sqlerrm;
end $$;

-- Once someone's quiet hours are over: whatever still matters, in one alert.
create or replace function private.release_held() returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare m members; h held; n int; list text; board boolean;
begin
  if not exists (select 1 from held) then return; end if;
  delete from held x where x.created_at < now() - interval '1 day'
    or (x.ask is not null and not exists (select 1 from requests q where q.id = x.ask and q.status = 'open'))
    or (x.post is not null and not exists (select 1 from posts p where p.id = x.post))
    or (cardinality(x.jobs) > 0 and not exists (select 1 from assignments z where z.id = any(x.jobs) and z.status = 'open'));
  for m in select * from members x where exists (select 1 from held y where y.member_id = x.id) loop
    continue when private.is_quiet(m, private.minute());
    select count(*), string_agg(x.title || ': ' || left(replace(x.msg, E'\n', ', '), 80), E'\n' order by x.id) filter (where x.nth <= 5), bool_and(x.open is not distinct from 'board')
      into n, list, board from (select y.*, row_number() over (order by y.id) as nth from held y where y.member_id = m.id) x;
    if n = 1 then
      select * into h from held y where y.member_id = m.id;
      perform private.push(m.id, h.title, h.msg, h.jobs, h.open, h.ask);
    else
      perform private.push(m.id, n || ' things while it was quiet', list || case when n > 5 then E'\nand ' || n - 5 || ' more' else '' end, null, case when board then 'board' end, null);
    end if;
    delete from held y where y.member_id = m.id;
  end loop;
end $$;

-- Run once, after deploying the function: select private.push_start('https://<project>.supabase.co');
create or replace function private.push_start(project text) returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare k push_keys;
begin
  insert into push_keys (id) values (1) on conflict do nothing;
  update push_keys set url = rtrim(project, '/') || '/functions/v1/push' where id = 1 returning * into k;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 25000)' using
    k.url, '{}'::jsonb, jsonb_build_object('content-type', 'application/json', 'x-push-secret', k.secret);
  perform private.touch();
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
        select 10 + x, w + x - 1 from unnest(c.days) x where c.once_on is null and c.every_days is null and cardinality(c.days) > 0
        union all
        select g, case when c.times > 1 then w + floor((g - 0.5) * 7 / c.times)::int end
        from generate_series(1, c.times) g where c.once_on is null and coalesce(cardinality(c.days), 0) = 0 and c.every_days is null
        union all
        select 20 + g, w + g from generate_series(0, 6) g
        where c.once_on is null and c.every_days is not null and w + g >= c.anchor_day and (w + g - c.anchor_day) % c.every_days = 0
      ) s
      where c.active and c.people && parts
        and (c.once_on is not null or c.every_days is not null or ((w - c.anchor_week) / 7) % c.every_weeks = 0)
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
    -- A busy week halves what someone gets. The others pick it up now, and get it back through the balance.
    k := (select count(*) from busy y where y.week = w and y.member_id = any(parts));
    if k between 1 and n - 1 then
      v := 0;
      for i in 1..n loop
        if exists (select 1 from busy y where y.week = w and y.member_id = parts[i]) then
          v := v + greatest(target[i], 0) / 2; target[i] := target[i] - greatest(target[i], 0) / 2;
        end if;
      end loop;
      for i in 1..n loop
        if not exists (select 1 from busy y where y.week = w and y.member_id = parts[i]) then target[i] := target[i] + v / (n - k); end if;
      end loop;
    end if;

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
        -- Likes and hates, measured against how that person feels about the whole list, so hating
        -- everything changes nothing.
        pen[k] := pen[k] - 3 * (coalesce((select feeling from prefs where chore_id = chore[j] and member_id = parts[i]), 0)
          - (select coalesce(sum(p.feeling), 0)::numeric / m from unnest(chore) x join prefs p on p.chore_id = x and p.member_id = parts[i]));
        if last[i] is not null then
          rank := (select count(*) from unnest(last) x where x > last[i]);
          pen[k] := pen[k] + case rank when 0 then 5 when 1 then 1.5 else 0 end;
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
  perform private.ready_for_guests(w);
end $$;

-- People coming over? Bring the shared rooms' flexible chores forward to the two days before. Nobody gets
-- more to do, it just happens sooner. Chores already due in those days are left alone, so this can run twice.
create or replace function private.ready_for_guests(w date) returns int language plpgsql
set search_path = public, private, pg_temp as $$
declare g record; r record; first_day date; last_day date; best date; moved int := 0;
begin
  for g in select distinct on_date from guests where on_date between w and w + 6 and on_date >= private.today() order by on_date loop
    first_day := greatest(w, private.today(), g.on_date - 2);
    last_day := greatest(first_day, g.on_date - 1);
    for r in select distinct on (c.id) z.id, z.assignee from assignments z join chores c on c.id = z.chore_id join rooms m on m.id = c.room_id
             where z.week = w and z.status = 'open' and z.due > last_day and z.due >= g.on_date and not z.pinned
               and cardinality(m.people) = (select count(*) from members)
               and c.once_on is null and c.every_days is null and coalesce(cardinality(c.days), 0) = 0
               and not exists (select 1 from assignments x where x.chore_id = c.id and x.week = w and x.due between first_day and last_day)
             order by c.id, z.due loop
      select d::date into best from generate_series(first_day, last_day, interval '1 day') d
       where not private.is_away(r.assignee, d::date)
       order by (select coalesce(sum(x.points), 0) from assignments x where x.due = d::date and x.assignee = r.assignee), d desc limit 1;
      if best is not null then update assignments set due = best where id = r.id; moved := moved + 1; end if;
    end loop;
  end loop;
  return moved;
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

-- Clean weeks in a row, newest first. Weeks with nothing on someone's list don't count either way.
create or replace function private.streak_of(who text) returns int language plpgsql stable
set search_path = public, private, pg_temp as $$
declare w date; n int := 0;
begin
  for w in select distinct z.week from assignments z join weeks k on k.week = z.week and k.closed
           where z.assignee = who order by z.week desc loop
    exit when not exists (select 1 from clean_weeks c where c.week = w and c.member_id = who);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Missed nothing in a finished week: coins, a mystery box, a badge, and a bonus every fourth week running.
create or replace function private.reward_week(w date, who text) returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare n int; bonus int;
begin
  if exists (select 1 from clean_weeks where week = w and member_id = who)
     or not exists (select 1 from assignments where week = w and assignee = who)
     or exists (select 1 from assignments where week = w and assignee = who and status <> 'done') then return; end if;
  insert into clean_weeks (week, member_id) values (w, who);
  insert into coins (member_id, amount, reason) values (who, 40, 'Clean sweep: nothing missed all week');
  insert into boxes (member_id, reason) values (who, 'Clean week, ' || private.nice_day(w));
  perform private.drop_badge(who, 'sweep', array[who], null);
  n := private.streak_of(who);
  if n > 0 and n % 4 = 0 then
    bonus := case n when 4 then 100 when 8 then 250 else 500 end;
    insert into coins (member_id, amount, reason) values (who, bonus, n || ' clean weeks in a row');
    -- told on Monday morning, with the rota: weeks close just after midnight
  end if;
end $$;

-- Rarer versions of a badge: 80% normal, 15% shiny, 4% gold, 1% prismatic.
create or replace function private.badge_tier(roll double precision) returns int language sql immutable as
$$ select case when roll < 0.01 then 3 when roll < 0.05 then 2 when roll < 0.20 then 1 else 0 end $$;

create or replace function private.badge_for(emoji text) returns text language sql stable
set search_path = public, private, pg_temp as $$
  select coalesce((select b.id from badges b where b.sort < 90
    and replace(b.emoji, chr(65039), '') = replace(badge_for.emoji, chr(65039), '') limit 1), 'handy') $$;

create or replace function private.drop_badge(who text, badge text, aud text[], aid bigint) returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare d badge_drops;
begin
  update badge_drops set void = false where assignment_id = aid and member_id = who and badge_id = badge returning * into d;
  if d.id is not null then return; end if;
  insert into badge_drops (member_id, badge_id, tier, audience, assignment_id)
  values (who, badge, private.badge_tier(random()), aud, aid) returning * into d;
  if d.tier >= 2 then
    perform private.post(aud, who, 'badge', 'got a ' || case d.tier when 3 then 'Prismatic' else 'Gold' end || ' '
      || (select b.name || ' badge ' || b.emoji from badges b where b.id = badge), aid);
  end if;
end $$;

-- The goal everyone is working on, and how far along it is.
create or replace function private.goal_points(g public.goals) returns int language sql stable
set search_path = public, private, pg_temp as $$
  select coalesce(sum(z.points), 0)::int from assignments z join chores c on c.id = z.chore_id join rooms r on r.id = c.room_id
  where z.status = 'done' and z.done_at > g.started_at and cardinality(r.people) = (select count(*) from members) $$;

create or replace function private.check_goal() returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare g goals; everyone text[];
begin
  select * into g from goals where claimed_at is null order by id desc limit 1;
  if g.id is null or g.reached_at is not null or private.goal_points(g) < g.target then return; end if;
  update goals set reached_at = now() where id = g.id;
  select array_agg(id) into everyone from members;
  perform private.post(everyone, null, 'goal', 'Takeaway earned! The bar is full, so somebody order.');
  perform private.notify(everyone, 'Takeaway earned! 🍕', 'The bar is full. Open the app to see what everyone''s craving.', topic => 'extras');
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

  insert into weeks (week, final, closed) values (w, true, true) on conflict (week) do update set final = true, closed = true;
  for r in select distinct assignee from assignments where week = w loop
    perform private.reward_week(w, r.assignee);
  end loop;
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
  delete from posts where created_at < now() - interval '1 year';
  delete from shopping where got_at < now() - interval '30 days';
  delete from timers where at < now() - interval '2 days';
  delete from alert_codes where created_at < now() - interval '8 days';
  delete from guests where on_date < private.today() - 7;
  delete from cleanups where starts < now() - interval '7 days';
  delete from photos where id <= coalesce((select id from photos order by id desc offset 1000 limit 1), 0); -- about 100 MB
  delete from post_photos where post_id <= coalesce((select post_id from post_photos order by post_id desc offset 500 limit 1), 0);
  update settings set rolled_on = private.today() where id = 1;
end $$;

drop function if exists private.remind(boolean);
drop function if exists private.remind();
-- Runs every five minutes. Each person picks their own time.
create or replace function private.morning(at_minute int default null) returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare m members; mins int := coalesce(at_minute, private.minute());
begin
  if not exists (select 1 from members where user_id is not null and morning_on is distinct from private.today()
                 and mins - extract(epoch from morning_at)::int / 60 between 0 and 14) then return; end if;
  perform private.roll();
  for m in select * from members where user_id is not null and morning_on is distinct from private.today()
           and mins - extract(epoch from morning_at)::int / 60 between 0 and 14 order by sort loop
    update members set morning_on = private.today() where id = m.id;
    perform private.morning_for(m.id);
  end loop;
end $$;

create or replace function private.morning_for(who text) returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare d record; ev events; n int; pts int; streak int := 0;
begin
  select * into d from private.due_lists() l where l.who = morning_for.who;
  if extract(isodow from private.today()) = 1 and (select started_on from settings) is not null then
    -- The new rota, once, with today's chores in the same alert.
    if not private.is_away(who, private.today()) then
      select count(*), sum(points) into n, pts from assignments where week = private.today() and assignee = who and status = 'open';
      if exists (select 1 from clean_weeks where week = private.today() - 7 and member_id = who) then streak := private.streak_of(who); end if;
      perform private.notify(array[who], 'This week''s rota is out 🗓️',
        case when n = 0 then 'Nothing for you this week. Enjoy it!' else n || case when n = 1 then ' chore, ' else ' chores, ' end || pts || ' points.' end
        || case when streak > 0 and streak % 4 = 0 then ' ' || streak || ' clean weeks in a row, so bonus coins too!' else '' end
        || coalesce(E'\nToday:\n' || d.list, ''), d.jobs, 'rota');
    end if;
  elsif d.list is not null then
    perform private.notify(array[who], 'Today''s chores', d.list, d.jobs);
  end if;
  -- A new event is news on its first morning only.
  select e.* into ev from events e where e.id = private.event_on(private.today()) and e.id is distinct from private.event_on(private.today() - 1);
  if ev.id is not null then perform private.notify(array[who], ev.emoji || ' ' || ev.name,
    ev.blurb || case when ev.days = 1 then ' Half price today only.' else ' Half price until ' || to_char(private.today() + ev.days - 1, 'FMDay') || '.' end, topic => 'extras'); end if;
end $$;

-- Everyone who still has something to do today, with the list.
drop function if exists private.due_lists();
create or replace function private.due_lists() returns table (who text, list text, jobs bigint[]) language sql stable
set search_path = public, private, pg_temp as $$
  select z.assignee, string_agg(c.emoji || ' ' || c.name, E'\n' order by z.due, c.name), array_agg(z.id order by z.due, c.name)
  from assignments z join chores c on c.id = z.chore_id
  where z.status = 'open' and z.week = private.monday(private.today()) and z.due <= private.today()
    and not private.is_away(z.assignee, private.today())
  group by z.assignee $$;

-- Runs every five minutes. Each person picks their own time, and hears nothing if they're finished.
create or replace function private.evening_nudge(at_minute int default null) returns int language plpgsql
set search_path = public, private, pg_temp as $$
declare r record; sent int := 0; local_now timestamp := now() at time zone 'Europe/Dublin';
        mins int := coalesce(at_minute, extract(hour from local_now)::int * 60 + extract(minute from local_now)::int);
begin
  if not exists (select 1 from members where nudge_at is not null and nudged_on is distinct from private.today()
                 and mins - extract(epoch from nudge_at)::int / 60 between 0 and 14) then return 0; end if;
  perform private.roll();
  for r in select m.id, l.list, l.jobs from members m left join private.due_lists() l on l.who = m.id
           where m.nudge_at is not null and m.nudged_on is distinct from private.today()
             and mins - extract(epoch from m.nudge_at)::int / 60 between 0 and 14 loop
    update members set nudged_on = private.today() where id = r.id;
    if r.list is not null then
      perform private.notify(array[r.id], 'Still on your list today', r.list, r.jobs);
      sent := sent + 1;
    end if;
  end loop;
  return sent;
end $$;

-- Every five minutes: "hang up the washing", and "we said six o'clock".
create or replace function private.tick() returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare r record;
begin
  perform private.release_held();
  for r in update timers set sent = true where not sent and not done and at <= now() returning * loop
    if r.at > now() - interval '1 hour' then perform private.notify(array[r.member_id], '⏲️ ' || r.body, 'You asked for a reminder.'); end if;
  end loop;
  for r in update cleanups set sent = true where not sent and starts <= now() returning * loop
    if r.starts > now() - interval '15 minutes' then
      perform private.notify(r.joined, 'Clean together starts now 🧼', r.mins || ' minutes, one chore each, bonus coins for everyone who joins in.');
    end if;
  end loop;
end $$;

drop function if exists private.recap(); -- the Sunday recap is a card on Home, not an alert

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

create or replace function private.rarity(price int) returns int language sql immutable as
$$ select case when price >= 1000 then 4 when price >= 600 then 3 when price >= 300 then 2 when price >= 150 then 1 else 0 end $$;

create or replace function private.nice_day(d date) returns text language sql stable as
$$ select trim(to_char(d, 'Dy')) || ' ' || extract(day from d)::int || ' ' || to_char(d, 'Mon') $$;

-- Easter Sunday (the usual Gregorian sums), for the events that move with it.
create or replace function private.easter(y int) returns date language plpgsql immutable as $$
declare a int := y % 19; b int := y / 100; c int := y % 100; h int; l int; m int; n int;
begin
  h := (19 * a + b - b / 4 - (b - (b + 8) / 25 + 1) / 3 + 15) % 30;
  l := (32 + 2 * (b % 4) + 2 * (c / 4) - h - c % 4) % 7;
  m := (a + 11 * h + 22 * l) / 451;
  n := h + l - 7 * m + 114;
  return make_date(y, n / 31, n % 31 + 1);
end $$;

create or replace function private.event_start(e public.events, y int) returns date language sql immutable
set search_path = public, private, pg_temp as $$
  select case when e.starts like 'easter%' then private.easter(y) + substr(e.starts, 7)::int
    else make_date(y, left(e.starts, 2)::int, right(e.starts, 2)::int) end $$;

-- What's on that day, if anything. If two overlap, the one that started last.
create or replace function private.event_on(d date) returns text language sql stable
set search_path = public, private, pg_temp as $$
  select e.id from events e, generate_series(extract(year from d)::int - 1, extract(year from d)::int) y
  where d between private.event_start(e, y) and private.event_start(e, y) + e.days - 1
  order by private.event_start(e, y) desc, e.id limit 1 $$;

-- Whose things are in the shop: the event that's on, or else the last one to finish. They're half price while it's on,
-- full price after, and leave when the next one starts.
create or replace function private.shelf_on(d date) returns text language sql stable
set search_path = public, private, pg_temp as $$
  select coalesce(private.event_on(d), (select e.id from events e, generate_series(extract(year from d)::int - 1, extract(year from d)::int) y
    where private.event_start(e, y) + e.days <= d order by private.event_start(e, y) + e.days desc, private.event_start(e, y) desc, e.id limit 1)) $$;

create or replace function private.on_sale(event text) returns boolean language sql stable
set search_path = public, private, pg_temp as $$ select event is null or event is not distinct from private.shelf_on(private.today()) $$;

create or replace function private.price_now(price int, event text) returns int language sql stable
set search_path = public, private, pg_temp as $$
  select case when event is not null and event is not distinct from private.event_on(private.today()) then (price + 1) / 2 else price end $$;

-- Ask the others to take a chore. Used by days away and busy weeks, which then send one alert for the lot.
create or replace function private.put_up(aid bigint, who text, note text) returns void language plpgsql
set search_path = public, private, pg_temp as $$
begin
  perform private.visible_assignment(aid, who);
  insert into requests (assignment_id, from_member, note) values (aid, who, note);
  update assignments set pinned = true where id = aid;
end $$;

-- One alert each, and only about the rooms that person shares.
create or replace function private.tell_cover(who text, ids bigint[]) returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare r record;
begin
  for r in select m.id, count(*) as n, string_agg(c.name, ', ' order by z.due, c.name) as list,
             max((select q.id from requests q where q.assignment_id = z.id and q.status = 'open')) as ask
           from members m join rooms k on m.id = any(k.people) join chores c on c.room_id = k.id join assignments z on z.chore_id = c.id
           where z.id = any(ids) and m.id <> who group by m.id loop
    perform private.notify(array[r.id], private.name_of(who) || ' needs cover', case when r.n > 1 then r.n || ' chores: ' else '' end || r.list,
      topic => 'cover', open => case when r.n = 1 then 'ask-' || r.ask end, ask => case when r.n = 1 then r.ask end);
  end loop;
end $$;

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
  if not exists (select 1 from boxes where member_id = m.id) then
    insert into boxes (member_id, reason) values (m.id, 'Welcome home');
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

-- Does one thing and sends back the new state with it, so a tap needs one trip instead of two. It can only run what the person
-- could call themselves, and those functions do their own checks.
create or replace function public.act(fn text, args jsonb default '{}') returns jsonb language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); f record; list text; res jsonb;
begin
  select p.oid, p.pronargs, p.proargnames, p.proargtypes::oid[] as types, p.prorettype into f from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = act.fn and p.prosecdef and p.provolatile = 'v' and p.proname not in ('act', 'app_state')
     and p.proowner = (select o.proowner from pg_proc o where o.oid = 'public.act(text, jsonb)'::regprocedure)
     and has_function_privilege('authenticated', p.oid, 'execute');
  if f.oid is null then raise exception 'That needs a newer version of the app. Close it and open it again.'; end if;
  select string_agg(format('%I => ', a.name) || case a.type
      when 'jsonb'::regtype then format('$1 -> %L', a.name)
      when 'text[]'::regtype then format('case when jsonb_typeof($1 -> %1$L) = ''array'' then array(select jsonb_array_elements_text($1 -> %1$L)) end', a.name)
      else format('($1 ->> %L)::%s', a.name, a.type::regtype) end, ', ') into list
    from unnest(f.proargnames[1:f.pronargs], f.types) as a(name, type) where act.args ? a.name;
  if f.prorettype = 'void'::regtype then execute format('select public.%I(%s)', act.fn, coalesce(list, '')) using act.args;
  else execute format('select to_jsonb(public.%I(%s))', act.fn, coalesce(list, '')) into res using act.args; end if;
  return jsonb_build_object('out', res, 'state', public.app_state());
end $$;

create or replace function public.app_state() returns jsonb language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); cur date; res jsonb;
        ev_on text := private.event_on(private.today()); shelf text := private.shelf_on(private.today()); -- looked up once, not per item
begin
  perform private.roll();
  cur := private.monday(private.today());
  select jsonb_build_object(
    'version', s.version || ':' || private.today(),
    'today', private.today(), 'week', cur, 'startedOn', s.started_on,
    'me', me.id, 'isAdmin', me.is_admin, 'pushKey', (select public_key from push_keys),
    'pushTo', coalesce((select jsonb_agg(endpoint order by id) from push_subs where member_id = me.id), '[]'),
    'coins', private.balance_of(me.id), 'aim', me.aim,
    'timers', coalesce((select jsonb_agg(jsonb_build_object('assignment', assignment_id, 'body', body, 'at', at) order by at) from timers
        where member_id = me.id and not done and at > now() - interval '12 hours'), '[]'),
    'busy', coalesce((select jsonb_agg(jsonb_build_object('week', week, 'member', member_id)) from busy where week >= cur), '[]'),
    'guests', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'on', on_date, 'note', note, 'by', added_by) order by on_date) from guests where on_date >= private.today()), '[]'),
    'cleanup', (select jsonb_build_object('id', id, 'at', starts, 'mins', mins, 'by', by_member, 'joined', joined) from cleanups
        where starts + make_interval(mins => mins) > now() order by id desc limit 1),
    -- which box and shop items everyone has, so there's something to trade
    'shelf', coalesce((select jsonb_object_agg(x.member_id, x.ids) from (select o.member_id, jsonb_agg(o.item_id) as ids from owned o where o.member_id <> me.id group by 1) x), '{}'),
    'trades', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'from', t.from_member, 'to', t.to_member, 'give', t.give, 'want', t.want) order by t.id)
        from trades t where t.status = 'open' and me.id in (t.from_member, t.to_member)
          and exists (select 1 from owned o where o.member_id = t.from_member and o.item_id = t.give)
          and exists (select 1 from owned o where o.member_id = t.to_member and o.item_id = t.want)), '[]'),
    'event', (select jsonb_build_object('id', e.id, 'name', e.name, 'emoji', e.emoji, 'blurb', e.blurb, 'ends', x.d + e.days - 1, 'isNew', me.seen_event is distinct from e.id || x.d)
        from events e, lateral (select max(private.event_start(e, y)) as d from generate_series(extract(year from cur)::int - 1, extract(year from cur)::int + 1) y
          where private.event_start(e, y) <= private.today()) x where e.id = ev_on),
    -- the last event's things, back at full price
    'leftover', (select jsonb_build_object('id', e.id, 'name', e.name, 'emoji', e.emoji) from events e where ev_on is null and e.id = shelf),
    'decor', (select jsonb_agg(jsonb_build_object('id', d.id, 'slot', d.slot, 'name', d.name, 'price', case when d.event = ev_on then (d.price + 1) / 2 else d.price end, 'full', d.price, 'event', d.event) order by d.event nulls last, d.price, d.sort) from decor d
        where (d.event is null or d.event = shelf) or exists (select 1 from rooms r where me.id = any(r.people) and d.id = any(r.decor_owned))),
    'alertPrefs', jsonb_build_object('morning', to_char(me.morning_at, 'HH24:MI'), 'quietFrom', to_char(me.quiet_from, 'HH24:MI'), 'quietTo', to_char(me.quiet_to, 'HH24:MI'), 'mute', me.mute),
    'seenPost', coalesce(me.seen_post, 0), 'unread', (select count(*) from posts p where p.id > coalesce(me.seen_post, 0) and p.kind = 'say' and me.id = any(p.audience) and p.member_id <> me.id),
    'nudgeAt', to_char(me.nudge_at, 'HH24:MI'), 'streak', private.streak_of(me.id),
    'boxes', (select count(*) from boxes where member_id = me.id and opened_at is null),
    'goal', (select jsonb_build_object('target', g.target, 'points', private.goal_points(g), 'reached', g.reached_at is not null,
        'earned', (select count(*) from goals where claimed_at is not null),
        'picks', coalesce((select jsonb_object_agg(member_id, food) from goal_picks), '{}'))
        from goals g where g.claimed_at is null order by g.id desc limit 1),
    'shopping', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'audience', audience, 'by', added_by, 'got', got_by) order by id)
        from shopping where me.id = any(audience) and (got_at is null or got_at > now() - interval '12 hours')), '[]'),
    'badges', (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'emoji', emoji, 'blurb', blurb) order by sort) from badges b
        where sort >= 90 or exists (select 1 from badge_drops d where d.badge_id = b.id and not d.void and me.id = any(d.audience))
          or exists (select 1 from chores c join rooms r on r.id = c.room_id where c.active and me.id = any(r.people) and private.badge_for(c.emoji) = b.id)),
    -- a badge from a private room would give away what happens in it, so it only shows to people who share it
    'drops', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'member', d.member_id, 'badge', d.badge_id, 'tier', d.tier, 'assignment', d.assignment_id) order by d.id)
        from badge_drops d where not d.void and me.id = any(d.audience)), '[]'),
    'members', (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'theme', theme, 'avatar', avatar,
        'joined', user_id is not null, 'alerts', exists (select 1 from push_subs s where s.member_id = members.id),
        'voted', not exists (select 1 from chores c join rooms r on r.id = c.room_id where c.active and c.once_on is null and cardinality(c.people) > 1
          and me.id = any(r.people) and members.id = any(r.people) and not exists (select 1 from votes v where v.chore_id = c.id and v.member_id = members.id)), 'invite', case when me.is_admin then invite_code end) order by sort) from members),
    'rooms', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'emoji', emoji, 'floor', floor,
        'people', people, 'pool', private.pool_key(people), 'dirty', dirty_by, 'flagged', dirty_on = private.today(), 'decor', decor, 'decorOwned', decor_owned) order by sort, name) from rooms where me.id = any(people)), '[]'),
    'chores', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'room', c.room_id, 'name', c.name, 'emoji', c.emoji,
        'notes', c.notes, 'people', c.people, 'times', c.times, 'days', c.days, 'everyWeeks', c.every_weeks, 'onceOn', c.once_on,
        'points', c.points, 'active', c.active, 'steps', c.steps, 'supplies', c.supplies, 'thenText', c.then_text, 'thenMins', c.then_mins,
        'everyDays', c.every_days, 'nextOn', case when c.every_days is not null then c.anchor_day + greatest(0, (private.today() - c.anchor_day + c.every_days - 1) / c.every_days) * c.every_days end,
        'myFeeling', coalesce((select feeling from prefs p where p.chore_id = c.id and p.member_id = me.id), 0),
        'myVote', (select points from votes v where v.chore_id = c.id and v.member_id = me.id),
        'voteCount', (select count(*) from votes v where v.chore_id = c.id),
        -- other people's votes stay hidden until you've cast yours
        'votes', case when exists (select 1 from votes v where v.chore_id = c.id and v.member_id = me.id)
                 then (select jsonb_object_agg(v.member_id, v.points) from votes v where v.chore_id = c.id) end) order by c.id)
        from chores c join rooms r on r.id = c.room_id where me.id = any(r.people)), '[]'),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('id', z.id, 'chore', z.chore_id, 'week', z.week, 'due', z.due,
        'points', z.points, 'assignee', z.assignee, 'original', z.original, 'status', z.status, 'doneBy', z.done_by,
        'doneAt', z.done_at, 'tickedBy', z.ticked_by, 'covered', z.pinned and z.assignee <> z.original,
        'lastBy', (select y.done_by from assignments y where y.chore_id = z.chore_id and y.week < z.week and y.status = 'done' order by y.due desc, y.id desc limit 1), 'snoozes', z.snoozes, 'checked', z.checked,
        'photos', coalesce((select jsonb_object_agg(p.kind, p.id) from photos p where p.assignment_id = z.id), '{}')) order by z.due, z.id)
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
    'posts', coalesce((select jsonb_agg(private.post_json(p, me.id) order by p.id desc) from posts p
        where p.id in (select id from posts where me.id = any(audience) order by id desc limit 60)), '[]'),
    'balances', coalesce((select jsonb_agg(jsonb_build_object('pool', b.pool, 'member', b.member_id, 'balance', b.balance)) from (
        select distinct on (l.pool, l.member_id) l.pool, l.member_id, l.balance from ledger l
        where me.id = any(string_to_array(l.pool, ',')) order by l.pool, l.member_id, l.week desc) b), '[]'),
    'history', coalesce((select jsonb_agg(jsonb_build_object('week', l.week, 'pool', l.pool, 'member', l.member_id,
        'credit', l.credit, 'share', l.share) order by l.week) from ledger l
        where me.id = any(string_to_array(l.pool, ',')) and l.week >= cur - 84), '[]'),
    'items', (select jsonb_agg(jsonb_build_object('id', id, 'slot', slot, 'name', name, 'price', case when event = ev_on then (price + 1) / 2 else price end, 'full', price,
        'boxOnly', box_only, 'rarity', private.rarity(price), 'event', event) order by event nulls last, price, sort) from items i
        -- nobody hears about an event's items before it starts, or after unless someone has one
        where (event is null or event = shelf) or exists (select 1 from owned o where o.item_id = i.id)),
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
begin perform private.complete(private.me(), assignment); end $$;

-- "The bins are out already": credits whoever did it.
create or replace function public.complete_for(assignment bigint, who text) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); m members;
begin
  perform private.visible_assignment(assignment, me.id);
  select * into m from members where id = complete_for.who and user_id is not null;
  if m.id is null then raise exception 'They haven''t joined yet'; end if;
  perform private.complete(m, assignment, nullif(me.id, m.id)); -- checks that they share the room
end $$;

-- `by_who` is set when someone else says that `me` did it.
drop function if exists private.complete(public.members, bigint);
create or replace function private.complete(me public.members, assignment bigint, by_who text default null) returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare v record; a assignments; cur date := private.monday(private.today()); party cleanups;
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
  update assignments set status = 'done', done_by = me.id, done_at = now(), ticked_by = by_who where id = a.id;
  perform private.pay(a, me.id);
  perform private.drop_badge(me.id, private.badge_for((v.chore).emoji), v.audience, a.id);
  if a.original <> me.id then perform private.drop_badge(me.id, 'helper', v.audience, a.id); end if;
  update requests set status = 'taken', taken_by = me.id where assignment_id = a.id and status = 'open';
  update rooms set dirty_by = null where id = (v.chore).room_id;
  if (v.chore).then_mins is not null and a.week = cur then -- unless the timer was already started by hand
    insert into timers (assignment_id, member_id, body, at, by_hand)
    values (a.id, me.id, (v.chore).then_text, now() + make_interval(mins => (v.chore).then_mins), false) on conflict do nothing;
  end if;
  update cleanups k set paid = array_append(paid, me.id) where me.id = any(joined) and not me.id = any(paid) and cardinality(joined) > 1
    and now() between starts and starts + make_interval(mins => mins) returning * into party;
  if party.id is not null then insert into coins (member_id, amount, reason) values (me.id, 15, 'Cleaned together'); end if;
  perform private.post(v.audience, me.id, 'done', 'did ' || (v.chore).emoji || ' ' || (v.chore).name
    || case when a.assignee <> me.id then ' for ' || private.name_of(a.assignee) else '' end, a.id, coalesce('Ticked by ' || private.name_of(by_who), ''));
  if by_who is not null then
    perform private.notify(array[me.id], private.name_of(by_who) || ' ticked one off for you', (v.chore).name || ' is done, and the points are yours.', topic => 'chores');
  end if;
  if a.assignee <> me.id and a.assignee is distinct from by_who then
    perform private.notify(array[a.assignee], me.name || ' did one of yours', (v.chore).name || ' is done. The points go to ' || me.name || '.', topic => 'chores');
  end if;
  if a.week < cur then perform private.reward_week(a.week, a.assignee); end if;
  perform private.check_goal();
  if a.week < cur or a.assignee <> me.id then perform private.redraft(); end if;
end $$;

create or replace function public.undo_chore(assignment bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); a assignments; v record;
begin
  perform private.roll();
  perform private.touch();
  select * into a from assignments where id = assignment and me.id in (done_by, ticked_by) and status = 'done';
  if a.id is null then raise exception 'Only the person who ticked it can undo it'; end if;
  if a.week <> private.monday(private.today()) then raise exception 'That week is already finished'; end if;
  update assignments set status = 'open', done_by = null, done_at = null, ticked_by = null where id = a.id;
  delete from coins where assignment_id = a.id;
  delete from timers where assignment_id = a.id and not by_hand;
  update badge_drops set void = true where assignment_id = a.id;
  select * into v from private.visible_assignment(a.id, me.id);
  perform private.post(v.audience, me.id, 'undo', 'un-ticked ' || (v.chore).emoji || ' ' || (v.chore).name, a.id);
  perform private.redraft();
end $$;

-- Putting off something that's already due is a snooze: at most twice per chore, and everyone can see it.
create or replace function private.put_off(a public.assignments, who text, to_day date, why text) returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare v record; snoozing boolean := a.due <= private.today() and to_day > private.today();
begin
  if snoozing and a.snoozes >= 2 then raise exception 'That one''s been snoozed twice already. Ask someone to cover it instead?'; end if;
  update assignments set due = to_day, pinned = true, snoozes = snoozes + snoozing::int where id = a.id;
  select * into v from private.visible_assignment(a.id, who);
  perform private.post(v.audience, who, case when snoozing then 'snooze' else 'move' end,
    case when snoozing then 'snoozed ' else 'moved ' end || (v.chore).emoji || ' ' || (v.chore).name || ' to ' || private.nice_day(to_day)
    || case when snoozing and a.snoozes = 1 then ' (last snooze)' else '' end, a.id, why);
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
  if to_day <> a.due then perform private.put_off(a, me.id, to_day, ''); end if;
end $$;

create or replace function public.snooze(assignment bigint, note text) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); a assignments;
begin
  perform private.roll();
  perform private.touch();
  select * into a from assignments where id = assignment and assignee = me.id and status = 'open';
  if a.id is null then raise exception 'You can only snooze your own chores'; end if;
  if a.due > private.today() then raise exception 'That one isn''t due yet'; end if;
  if private.today() >= a.week + 6 then raise exception 'The week ends today, so this can''t wait. Ask someone to cover it instead?'; end if;
  perform private.put_off(a, me.id, private.today() + 1, snooze.note);
end $$;

create or replace function public.check_step(assignment bigint, step text, done boolean) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); v record;
begin
  perform private.touch();
  select * into v from private.visible_assignment(assignment, me.id);
  if not step = any((v.chore).steps) then raise exception 'That step has changed'; end if;
  update assignments set checked = case when done then array_append(array_remove(checked, step), step) else array_remove(checked, step) end
   where id = (v.a).id;
end $$;

create or replace function public.ask_cover(assignment bigint, note text) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); v record; q bigint;
begin
  perform private.roll();
  perform private.touch();
  select * into v from private.visible_assignment(assignment, me.id);
  if (v.a).assignee <> me.id or (v.a).status <> 'open' then raise exception 'You can only ask about your own open chores'; end if;
  if cardinality(v.audience) < 2 then raise exception 'Nobody else shares that room'; end if;
  if exists (select 1 from requests q where q.assignment_id = (v.a).id and q.status = 'open') then return; end if;
  insert into requests (assignment_id, from_member, note) values ((v.a).id, me.id, left(coalesce(trim(note), ''), 300)) returning id into q;
  update assignments set pinned = true where id = (v.a).id;
  perform private.post(v.audience, me.id, 'ask', 'needs cover for ' || (v.chore).emoji || ' ' || (v.chore).name || ' on '
    || private.nice_day((v.a).due), (v.a).id, note);
  perform private.notify(private.others(v.audience, me.id), me.name || ' needs cover',
    (v.chore).name || ', ' || private.nice_day((v.a).due) || ' (' || (v.a).points || ' pts)', null, 'ask-' || q, 'cover', q);
end $$;

create or replace function public.cancel_ask(request bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); aid bigint; v record;
begin
  perform private.touch();
  update requests set status = 'cancelled' where id = request and from_member = me.id and status = 'open' returning assignment_id into aid;
  if aid is null then raise exception 'That request is already sorted'; end if;
  select * into v from private.visible_assignment(aid, me.id);
  perform private.post(v.audience, me.id, 'ask', 'no longer needs cover for ' || (v.chore).emoji || ' ' || (v.chore).name, aid);
end $$;

create or replace function private.take(me public.members, request bigint) returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare q requests; v record;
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
  perform private.notify(array[q.from_member], me.name || ' has you covered', (v.chore).name || ', ' || private.nice_day((v.a).due), topic => 'cover');
  perform private.redraft();
end $$;

create or replace function public.take_ask(request bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
begin perform private.take(private.me(), request); end $$;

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
    'They''ll do ' || (theirs.chore).name || ' if you do ' || (mine.chore).name || '.', topic => 'cover');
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
    perform private.notify(array[o.member_id], me.name || ' passed on the swap', 'Your chores stay as they were.', topic => 'cover');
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
  perform private.notify(array[o.member_id], me.name || ' accepted your swap', 'You''re now on ' || (theirs.chore).name || ', ' || private.nice_day(x.due), topic => 'cover');
  perform private.redraft();
end $$;

create or replace function public.nudge(assignment bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); v record;
begin
  perform private.touch();
  select * into v from private.visible_assignment(assignment, me.id);
  if (v.a).assignee = me.id or (v.a).status <> 'open' or (v.a).due > private.today() then raise exception 'Nothing to nudge about yet'; end if;
  if exists (select 1 from posts p join assignments z on z.id = p.assignment_id where p.kind = 'nudge' and p.member_id = me.id
             and z.assignee = (v.a).assignee and p.created_at > now() - interval '10 minutes') then
    raise exception 'You''ve just poked them. Give it 10 minutes.'; end if;
  perform private.post(v.audience, me.id, 'nudge', 'poked ' || private.name_of((v.a).assignee) || ' about ' || (v.chore).emoji || ' ' || (v.chore).name, (v.a).id);
  perform private.notify(array[(v.a).assignee], me.name || ' poked you 👉', (v.chore).emoji || ' ' || (v.chore).name, array[(v.a).id], topic => 'chores');
end $$;

create or replace function public.add_away(from_day date, to_day date, note text, ask boolean) returns int language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); r record; cnt int := 0; clean text := left(coalesce(trim(note), ''), 200); everyone text[]; put bigint[] := '{}';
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
    , null, clean);
  if ask then
    for r in select z.id, z.points, r2.people, c.name from assignments z join chores c on c.id = z.chore_id join rooms r2 on r2.id = c.room_id
             where z.assignee = me.id and z.status = 'open' and z.due between greatest(from_day, private.today()) and to_day
               and cardinality(r2.people) > 1
               and not exists (select 1 from requests q where q.assignment_id = z.id and q.status = 'open') loop
      perform private.put_up(r.id, me.id, coalesce(nullif(clean, ''), 'Away that day'));
      cnt := cnt + 1; put := put || r.id;
    end loop;
    perform private.tell_cover(me.id, put);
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

-- Several votes at once: {"chore id": points}. All of them count or none do.
create or replace function public.vote_all(votes jsonb) returns int language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); r record; n int := 0;
begin
  perform private.touch();
  if jsonb_typeof(vote_all.votes) is distinct from 'object' then raise exception 'Votes go from 1 to 10'; end if;
  for r in select key, value from jsonb_each_text(vote_all.votes) loop
    if r.key !~ '^[0-9]{1,15}$' or coalesce(r.value, '') !~ '^([1-9]|10)$' then raise exception 'Votes go from 1 to 10'; end if;
    -- a chore someone removed in the meantime is skipped, and one you can't see looks the same as that
    continue when not exists (select 1 from chores c join rooms m on m.id = c.room_id where c.id = r.key::bigint and c.active and me.id = any(m.people));
    insert into votes as v (chore_id, member_id, points) values (r.key::bigint, me.id, r.value::int)
      on conflict (chore_id, member_id) do update set points = excluded.points;
    perform private.apply_points(r.key::bigint);
    n := n + 1;
  end loop;
  if n > 0 then perform private.redraft(); end if;
  return n;
end $$;

-- Pick one thing to save up for. No kind clears it.
create or replace function public.aim_for(kind text, item text, room text) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); fine boolean := false;
begin
  perform private.touch();
  if aim_for.kind is null then update members set aim = null where id = me.id; return; end if;
  if aim_for.kind = 'item' then
    fine := exists (select 1 from items i where i.id = aim_for.item and i.price > 0 and not i.box_only and private.on_sale(i.event));
  elsif aim_for.kind = 'decor' then
    fine := exists (select 1 from decor d where d.id = aim_for.item and private.on_sale(d.event)) and exists (select 1 from rooms r where r.id = aim_for.room and me.id = any(r.people));
  end if;
  if not fine then raise exception 'That''s not in the shop'; end if;
  update members set aim = jsonb_strip_nulls(jsonb_build_object('kind', aim_for.kind, 'id', aim_for.item, 'room', case when aim_for.kind = 'decor' then aim_for.room end)) where id = me.id;
end $$;

create or replace function public.save_chore(c jsonb) returns bigint language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare
  me members := private.me(); old chores; cid bigint := (c->>'id')::bigint; room rooms; ppl text[]; dys int[];
  nm text := left(trim(c->>'name'), 60); once date := (c->>'onceOn')::date; cur date := private.monday(private.today());
  tms int := coalesce((c->>'times')::int, 1); ev int := coalesce((c->>'everyWeeks')::int, 1); replan boolean; stp text[]; changed text;
  dy int := (c->>'everyDays')::int; nxt date := coalesce((c->>'nextOn')::date, private.today()); sup text[]; tt text := left(trim(coalesce(c->>'thenText', '')), 60); tm int := (c->>'thenMins')::int;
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
  if jsonb_typeof(c->'steps') = 'array' then
    select coalesce(array_agg(t order by o), '{}') into stp from (
      select left(trim(x), 80) as t, min(ord) as o from jsonb_array_elements_text(c->'steps') with ordinality y(x, ord)
      where trim(x) <> '' group by 1 order by 2 limit 12) z;
  end if;
  if jsonb_typeof(c->'supplies') = 'array' then
    select coalesce(array_agg(t order by o), '{}') into sup from (
      select min(left(trim(x), 40)) as t, min(ord) as o from jsonb_array_elements_text(c->'supplies') with ordinality y(x, ord)
      where trim(x) <> '' group by lower(trim(x)) order by 2 limit 8) z;
  end if;
  if dy is not null then
    if dy not between 2 and 90 then raise exception 'Pick something from every 2 to every 90 days'; end if;
    tms := 1; ev := 1; dys := null; once := null;
  end if;
  if tt = '' or tm is null then tt := ''; tm := null; elsif tm not between 5 and 1440 then raise exception 'Pick a reminder from 5 minutes to a day'; end if;
  if once is not null and once < private.today() and cid is null then raise exception 'That day has already gone'; end if;

  if cid is null then
    insert into chores (room_id, name, emoji, notes, people, times, days, every_weeks, anchor_week, once_on, points, steps, created_by, every_days, anchor_day, supplies, then_text, then_mins)
    values (room.id, nm, left(coalesce(nullif(c->>'emoji', ''), '🧹'), 8), left(coalesce(c->>'notes', ''), 500), ppl, tms, dys, ev, cur, once,
            greatest(1, least(10, coalesce((c->>'points')::int, 3))), coalesce(stp, '{}'), me.id,
            dy, case when dy is not null then nxt end, coalesce(sup, '{}'), tt, tm) returning id into cid;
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
      notes = left(coalesce(c->>'notes', ''), 500), people = ppl, times = tms, days = dys, every_weeks = ev, once_on = once,
      steps = coalesce(stp, steps), supplies = coalesce(sup, supplies), every_days = dy,
      -- the same day it was already due keeps its rhythm; another day starts a new one
      anchor_day = case when dy is null then null when every_days = dy and nxt >= anchor_day and (nxt - anchor_day) % dy = 0 then anchor_day else nxt end,
      then_text = case when c ? 'thenText' then tt else then_text end, then_mins = case when c ? 'thenText' then tm else then_mins end where id = cid returning anchor_day into nxt;
    changed := concat_ws(', ', case when old.name <> nm then 'was “' || old.name || '”' end,
      case when old.times <> tms or old.every_weeks <> ev or old.days is distinct from dys or old.once_on is distinct from once or old.every_days is distinct from dy or old.anchor_day is distinct from nxt and dy is not null then 'how often' end,
      case when old.people <> ppl then 'who does it' end, case when old.room_id <> room.id then 'room' end,
      case when old.notes <> left(coalesce(c->>'notes', ''), 500) then 'notes' end, case when old.steps <> coalesce(stp, old.steps) then 'checklist' end, case when old.supplies <> coalesce(sup, old.supplies) then 'supplies' end,
      case when c ? 'thenText' and (old.then_text, coalesce(old.then_mins, 0)) <> (tt, coalesce(tm, 0)) then 'reminder' end);
    if changed <> '' then
      perform private.post(room.people, me.id, 'chore', 'changed ' || left(coalesce(nullif(c->>'emoji', ''), '🧹'), 8) || ' ' || nm || ' (' || changed || ')');
    end if;
    replan := old.people <> ppl or old.times <> tms or old.every_weeks <> ev or old.days is distinct from dys or old.once_on is distinct from once
      or old.every_days is distinct from dy or (dy is not null and old.anchor_day is distinct from nxt);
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

drop function if exists public.say(text, text[]);
create or replace function public.say(body text, audience text[], reply_to bigint default null, photo text default null) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); q posts; aud text[]; txt text := left(trim(coalesce(say.body, '')), 500); alert text; new_id bigint;
begin
  if txt = '' and say.photo is null then raise exception 'Write something first'; end if;
  if say.photo is not null then perform private.check_photo(say.photo); end if;
  perform private.touch();
  if say.reply_to is null then
    select array_agg(m.id order by m.id) into aud from members m where m.id = any(say.audience || me.id);
  else -- a reply goes to exactly the people who can see the message
    select * into q from posts p where p.id = say.reply_to and p.kind = 'say' and me.id = any(p.audience);
    if q.id is null then raise exception 'That message has been deleted'; end if;
    aud := q.audience;
  end if;
  insert into posts (audience, member_id, kind, body, reply_to) values (aud, me.id, 'say', txt, q.id) returning id into new_id;
  if say.photo is not null then insert into post_photos values (new_id, say.photo); end if;
  alert := case when say.photo is null then txt else trim('📷 ' || coalesce(nullif(txt, ''), 'Photo')) end;
  if q.member_id <> me.id then
    perform private.notify(array[q.member_id], me.name || ' replied to you', alert, null, 'board', 'messages', null, new_id);
  end if;
  perform private.notify(array_remove(private.others(aud, me.id), q.member_id), me.name, alert, null, 'board', 'messages', null, new_id);
end $$;

create or replace function private.check_photo(data text) returns void language plpgsql immutable as $$
begin
  if coalesce(length(data), 0) not between 100 and 400000 or data !~ '^/9j/[A-Za-z0-9+/]+=*$' then
    raise exception 'That photo didn''t work. Try another one.'; end if;
end $$;

create or replace function public.post_photo(post bigint) returns text language plpgsql stable security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  return (select f.data from post_photos f join posts p on p.id = f.post_id where p.id = post_photo.post and me.id = any(p.audience));
end $$;

-- Only messages, and only your own. The activity log stays.
create or replace function public.delete_post(post bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  perform private.touch();
  delete from posts where id = delete_post.post and member_id = me.id and kind = 'say';
  if not found then raise exception 'You can only delete your own messages'; end if;
end $$;

create or replace function public.seen_board(post bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  perform private.touch();
  update members set seen_post = greatest(coalesce(seen_post, 0), least(seen_board.post, (select max(id) from posts))) where id = me.id;
end $$;

-- One Board entry, as `who` is allowed to see it.
create or replace function private.post_json(p public.posts, who text) returns jsonb language sql stable
set search_path = public, private, pg_temp as $$
  select jsonb_build_object('id', p.id, 'member', p.member_id, 'audience', p.audience, 'kind', p.kind, 'body', p.body, 'note', p.note, 'cheers', p.cheers,
    'reacts', p.reacts, 'assignment', p.assignment_id, 'at', p.created_at, 'photo', exists (select 1 from post_photos f where f.post_id = p.id), 'replyTo', p.reply_to,
    'quote', (select jsonb_build_object('member', q.member_id, 'body', left(q.body, 120), 'photo', exists (select 1 from post_photos f where f.post_id = q.id))
              from posts q where q.id = p.reply_to and who = any(q.audience))) $$;

create or replace function public.cheer(post bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
begin perform public.react(post, '👏'); end $$; -- what older apps call

-- Tap to add yours, tap again to take it back. Only a reaction to something someone wrote sends an alert, once per person.
create or replace function public.react(post bigint, emoji text) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); p posts; who text[]; adding boolean;
begin
  if react.emoji is null or not react.emoji = any(array['👏','👍','❤️','😂','🔥','🎉','😮','😢','💀','🧼']) then raise exception 'Pick one of the reactions'; end if;
  perform private.touch();
  select * into p from posts where id = react.post and me.id = any(audience);
  if p.id is null then return; end if;
  who := array(select jsonb_array_elements_text(coalesce(p.reacts -> react.emoji, '[]')));
  adding := not me.id = any(who);
  who := case when adding then who || me.id else array_remove(who, me.id) end;
  update posts set reacts = case when cardinality(who) = 0 then reacts - react.emoji else reacts || jsonb_build_object(react.emoji, to_jsonb(who)) end,
    cheers = case when react.emoji = '👏' then who else cheers end where id = p.id;
  if adding and p.kind = 'say' and p.member_id <> me.id and not me.id = any(p.reacted) then
    update posts set reacted = reacted || me.id where id = p.id;
    perform private.notify(array[p.member_id], me.name || ' reacted ' || react.emoji, coalesce(nullif(left(p.body, 120), ''), '📷 Your photo'), null, 'board', 'reactions', null, p.id);
  end if;
end $$;

-- `price` is what the screen said, so nobody pays full price for something they saw at half.
drop function if exists public.buy_item(text);
create or replace function public.buy_item(item text, price int default null) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); i items; cost int;
begin
  perform private.touch();
  select * into i from items where id = item;
  if i.id is null then raise exception 'That''s not in the shop'; end if;
  if not private.on_sale(i.event) then raise exception 'That''s not in the shop'; end if;
  if i.box_only then raise exception 'That one only comes out of mystery boxes'; end if;
  if exists (select 1 from owned where member_id = me.id and item_id = item) then return; end if;
  cost := private.price_now(i.price, i.event);
  if cost > buy_item.price then raise exception 'The sale just ended, so that''s % coins now', cost; end if;
  if private.balance_of(me.id) < cost then raise exception 'Not enough coins yet'; end if;
  insert into owned (member_id, item_id) values (me.id, item);
  insert into coins (member_id, amount, reason) values (me.id, -cost, 'Bought ' || i.name);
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

drop function if exists public.set_alerts(boolean);
create or replace function public.save_push(endpoint text, p256dh text, auth text) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  -- the server will send to this address, so only the real push services are allowed
  if save_push.endpoint !~ '^https://([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)/' or length(save_push.endpoint) > 1000
     or save_push.p256dh !~ '^[A-Za-z0-9_-]{87}$' or save_push.auth !~ '^[A-Za-z0-9_-]{22}$' then raise exception 'This browser can''t get alerts'; end if;
  perform private.touch();
  delete from push_subs s where s.endpoint = save_push.endpoint; -- someone else may have used this phone before
  insert into push_subs (member_id, endpoint, p256dh, auth) values (me.id, save_push.endpoint, save_push.p256dh, save_push.auth);
  delete from push_subs s where s.member_id = me.id and s.id not in (select x.id from push_subs x where x.member_id = me.id order by x.id desc limit 10);
end $$;

create or replace function public.remove_push(endpoint text) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  perform private.touch();
  delete from push_subs s where s.endpoint = remove_push.endpoint and s.member_id = me.id;
end $$;

create or replace function public.set_nudge(at_time text) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  if at_time is not null and at_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Pick a time'; end if;
  perform private.touch();
  update members set nudge_at = at_time::time, nudged_on = null where id = me.id;
end $$;

create or replace function public.set_alerts(morning text, quiet_from text, quiet_to text, mute text[]) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); t text;
begin
  foreach t in array array[morning, set_alerts.quiet_from, set_alerts.quiet_to] loop
    if t is not null and t !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Pick a time'; end if;
  end loop;
  if (set_alerts.quiet_from is null) <> (set_alerts.quiet_to is null) then raise exception 'Pick a start and an end'; end if;
  if set_alerts.quiet_from = set_alerts.quiet_to then raise exception 'Pick two different times'; end if;
  perform private.touch();
  update members set morning_at = set_alerts.morning::time, quiet_from = set_alerts.quiet_from::time, quiet_to = set_alerts.quiet_to::time,
    mute = array(select x from unnest(array['messages','reactions','cover','chores','extras']) x where x = any(set_alerts.mute)) where id = me.id;
end $$;

-- Older Board entries, or just some kinds, or just one person's.
create or replace function public.feed(before_id bigint, kinds text[], who text) returns jsonb language plpgsql stable security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  return coalesce((select jsonb_agg(private.post_json(p, me.id) order by p.id desc) from posts p where p.id in (
    select id from posts where me.id = any(audience) and (before_id is null or id < before_id) and (feed.kinds is null or kind = any(feed.kinds))
      and (feed.who is null or member_id = feed.who) order by id desc limit 40)), '[]');
end $$;

create or replace function public.set_feeling(chore bigint, feeling int) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  perform private.touch();
  if not exists (select 1 from chores c join rooms r on r.id = c.room_id where c.id = set_feeling.chore and c.active and me.id = any(r.people)) then
    raise exception 'That chore has gone'; end if;
  delete from prefs where chore_id = set_feeling.chore and member_id = me.id;
  if set_feeling.feeling in (-1, 1) then insert into prefs (chore_id, member_id, feeling) values (set_feeling.chore, me.id, set_feeling.feeling); end if;
  perform private.redraft();
end $$;

create or replace function public.pick_takeaway(food text) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  if pick_takeaway.food !~ '^[a-z]{2,20}$' then raise exception 'Pick a takeaway'; end if;
  perform private.touch();
  insert into goal_picks (member_id, food) values (me.id, pick_takeaway.food) on conflict (member_id) do update set food = excluded.food;
end $$;

create or replace function public.set_goal(points int) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  if set_goal.points is null or set_goal.points not between 20 and 1000 then raise exception 'Pick something from 20 to 1000 points'; end if;
  perform private.touch();
  update goals set target = set_goal.points where claimed_at is null and reached_at is null;
  if not found then raise exception 'This one''s already full. Enjoy it first!'; end if;
  perform private.post((select array_agg(id) from members), me.id, 'goal', 'set the takeaway bar to ' || set_goal.points || ' points');
  perform private.check_goal();
end $$;

create or replace function public.claim_goal() returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); g goals;
begin
  perform private.touch();
  update goals set claimed_at = now() where claimed_at is null and reached_at is not null returning * into g;
  if g.id is null then raise exception 'The bar isn''t full yet'; end if;
  insert into goals (target, started_at) values (g.target, g.reached_at); -- chores done since it filled count towards the next one
  delete from goal_picks where true;
  perform private.post((select array_agg(id) from members), me.id, 'goal', 'says the takeaway is sorted. On to the next one! 🥡');
end $$;

create or replace function public.add_shopping(item text, audience text[]) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); aud text[]; nm text := left(trim(add_shopping.item), 80);
begin
  if coalesce(nm, '') = '' then raise exception 'What do we need?'; end if;
  perform private.touch();
  select array_agg(id order by id) into aud from members where id = any(add_shopping.audience || me.id);
  if exists (select 1 from shopping x where x.got_at is null and lower(x.name) = lower(nm) and x.audience = aud) then return; end if; -- already on it
  if (select count(*) from shopping where got_at is null) >= 200 then raise exception 'That list is long enough. Go shopping!'; end if;
  insert into shopping (name, audience, added_by) values (nm, aud, me.id);
  perform private.post(aud, me.id, 'shop', 'added “' || nm || '” to the shopping list');
end $$;

create or replace function public.got_shopping(item_id bigint, got boolean) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); x shopping;
begin
  perform private.touch();
  update shopping set got_by = case when got then me.id end, got_at = case when got then now() end
   where id = item_id and me.id = any(audience) and (got_at is null) = got returning * into x;
  if x.id is null then return; end if;
  perform private.post(x.audience, me.id, 'shop', case when got then 'got “' else 'put back “' end || x.name || case when got then '”' else '” on the shopping list' end);
end $$;

create or replace function public.add_photo(assignment bigint, kind text, data text) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); v record;
begin
  perform private.touch();
  select * into v from private.visible_assignment(add_photo.assignment, me.id);
  if add_photo.kind not in ('before', 'after') then raise exception 'Before or after?'; end if;
  perform private.check_photo(add_photo.data);
  if (v.a).status = 'done' and (v.a).done_by <> me.id or (v.a).status <> 'done' and (v.a).assignee <> me.id then
    raise exception 'Only whoever''s doing it can add photos'; end if;
  if add_photo.kind = 'after' and (v.a).status <> 'done' then raise exception 'Tick it off first, then add the after photo'; end if;
  delete from photos p where p.assignment_id = (v.a).id and p.kind = add_photo.kind;
  insert into photos (assignment_id, member_id, kind, data) values ((v.a).id, me.id, add_photo.kind, add_photo.data);
  if add_photo.kind = 'after' and not exists (select 1 from coins c where c.assignment_id = (v.a).id and c.member_id = me.id and c.reason like 'After photo%') then
    insert into coins (member_id, amount, reason, assignment_id) values (me.id, 5, 'After photo: ' || (v.chore).name, (v.a).id);
    perform private.post(v.audience, me.id, 'photo', 'added an after photo of ' || (v.chore).emoji || ' ' || (v.chore).name, (v.a).id);
  end if;
end $$;

-- One chore's photos, or a page of everyone's "after" shots for the collage.
create or replace function public.photos_of(assignment bigint, before_id bigint) returns jsonb language plpgsql stable security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.id desc) from (
    select p.id, p.kind, p.data, p.member_id as member, p.created_at as at, p.assignment_id as assignment, c.name, c.emoji,
      exists (select 1 from photos b where b.assignment_id = p.assignment_id and b.kind = 'before') as "hasBefore"
    from photos p join assignments z on z.id = p.assignment_id join chores c on c.id = z.chore_id join rooms r on r.id = c.room_id
    where me.id = any(r.people) and case when photos_of.assignment is not null then p.assignment_id = photos_of.assignment
      else p.kind = 'after' and (photos_of.before_id is null or p.id < photos_of.before_id) end
    order by p.id desc limit 12) x), '[]');
end $$;

create or replace function public.delete_photo(photo bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  perform private.touch();
  delete from photos where id = delete_photo.photo and member_id = me.id;
  if not found then raise exception 'You can only delete your own photos'; end if;
end $$;

create or replace function public.buy_box() returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  perform private.touch();
  if private.balance_of(me.id) < 250 then raise exception 'Not enough coins yet'; end if;
  insert into coins (member_id, amount, reason) values (me.id, -250, 'Mystery box');
  insert into boxes (member_id, reason) values (me.id, 'Bought');
end $$;

-- Odds by rarity: 55 / 25 / 13 / 5 / 2 percent. Never something you already own; if you own a whole
-- rarity, its share goes to the others.
create or replace function private.draw_item(who text, roll double precision) returns text language sql
set search_path = public, private, pg_temp as $$
  with pool as (select i.id, private.rarity(i.price) as tier from items i
                where i.price > 0 and private.on_sale(i.event) and not exists (select 1 from owned o where o.member_id = who and o.item_id = i.id)),
  odds as (select t.tier, (array[55, 25, 13, 5, 2])[t.tier + 1] as w from (select distinct tier from pool) t),
  picked as (select tier from (select tier, sum(w) over (order by tier) as upto, sum(w) over () as total from odds) x
             where roll * total < upto order by tier limit 1)
  select id from pool where tier = (select tier from picked) order by random() limit 1
$$;

create or replace function public.open_box() returns jsonb language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); b boxes; won items; drawn text;
begin
  perform private.touch();
  select * into b from boxes where member_id = me.id and opened_at is null order by id limit 1;
  if b.id is null then raise exception 'No boxes left to open'; end if;
  drawn := private.draw_item(me.id, random()); -- on its own line: inside the query below it would re-roll for every row
  select * into won from items where id = drawn;
  if won.id is null then -- owns everything there is
    update boxes set opened_at = now(), coins = 300 where id = b.id;
    insert into coins (member_id, amount, reason) values (me.id, 300, 'Mystery box: you already own everything!');
    return jsonb_build_object('coins', 300);
  end if;
  update boxes set opened_at = now(), item_id = won.id where id = b.id;
  insert into owned (member_id, item_id) values (me.id, won.id);
  perform private.post((select array_agg(id) from members), me.id, 'box', 'got ' || won.name || ' from a mystery box'
    || (array['', '', ' ✨', ' 🔥', '. LEGENDARY! 🏆'])[private.rarity(won.price) + 1]);
  return jsonb_build_object('item', won.id, 'rarity', private.rarity(won.price));
end $$;

create or replace function public.test_alert() returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin perform private.notify(array[me.id], 'It works! 🎉', 'Chore alerts will land here.'); end $$;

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
  delete from push_subs where member_id = member;
  delete from alert_codes where member_id = member;
  if uid is not null then delete from auth.users where id = uid; end if;
  return code;
end $$;

-- "Put a wash on": start the reminder now, before the chore is ticked.
create or replace function public.start_timer(assignment bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); v record;
begin
  perform private.touch();
  select * into v from private.visible_assignment(assignment, me.id);
  if (v.chore).then_mins is null or (v.a).status <> 'open' or (v.a).assignee <> me.id then raise exception 'There''s no reminder on that one'; end if;
  insert into timers (assignment_id, member_id, body, at, by_hand)
  values ((v.a).id, me.id, (v.chore).then_text, now() + make_interval(mins => (v.chore).then_mins), true)
  on conflict (assignment_id) do update set member_id = excluded.member_id, body = excluded.body, at = excluded.at, by_hand = true, sent = false, done = false;
end $$;

create or replace function public.clear_timer(assignment bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  perform private.touch();
  update timers set done = true where assignment_id = clear_timer.assignment and member_id = me.id;
end $$;

-- "This room's dirty": its next chore becomes due today. If nothing is left this week, someone gets a quick once-over.
create or replace function public.flag_room(room text) returns text language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); r rooms; z record; cid bigint;
begin
  perform private.roll();
  perform private.touch();
  select * into r from rooms where id = flag_room.room and me.id = any(people);
  if r.id is null then raise exception 'Pick a room'; end if;
  if (select started_on from settings) is null then raise exception 'The rota hasn''t started yet'; end if;
  if r.dirty_on = private.today() then raise exception 'That room''s been flagged today already'; end if;
  update rooms set dirty_by = me.id, dirty_on = private.today() where id = r.id;
  select a.id, a.assignee, a.due, c.name, c.emoji into z from assignments a join chores c on c.id = a.chore_id
   where c.room_id = r.id and a.status = 'open' and a.week = private.monday(private.today()) and not private.is_away(a.assignee, private.today())
   order by a.due, a.points limit 1;
  if z.id is null then
    insert into chores (room_id, name, emoji, notes, people, anchor_week, once_on, points, created_by)
    values (r.id, 'Quick tidy: ' || r.name, '🧹', 'Someone flagged it. Ten minutes is plenty.', r.people, private.monday(private.today()), private.today(), 2, me.id) returning id into cid;
    perform private.fill_week(private.monday(private.today()));
    select a.id, a.assignee, a.due, c.name, c.emoji into z from assignments a join chores c on c.id = a.chore_id where a.chore_id = cid;
  elsif z.due > private.today() then
    update assignments set due = private.today(), pinned = true where id = z.id;
  end if;
  perform private.post(r.people, me.id, 'dirty', 'says the ' || lower(r.name) || ' needs doing' || coalesce(', so ' || z.emoji || ' ' || z.name || ' is due today', ''), z.id);
  if z.assignee <> me.id then
    perform private.notify(array[z.assignee], r.emoji || ' ' || r.name || ' needs doing', z.emoji || ' ' || z.name || ' is due today.', array[z.id], topic => 'chores');
  end if;
  return z.assignee;
end $$;

-- This week's rota is already settled, so a busy week now means asking for cover on about half of what's left.
-- Next week is still a draft, so the rota simply gives them less.
create or replace function public.set_busy(next_week boolean, is_on boolean) returns int language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); w date; r record; cnt int := 0; total int; asked int := 0; put bigint[] := '{}';
begin
  perform private.roll();
  perform private.touch();
  w := private.monday(private.today()) + case when next_week then 7 else 0 end;
  if not is_on then
    delete from busy where week = w and member_id = me.id;
    if next_week then perform private.redraft(); end if;
    return 0;
  end if;
  if exists (select 1 from busy where week = w and member_id = me.id) then return 0; end if;
  if (select count(*) from busy where member_id = me.id and week between w - 21 and w + 21) >= 2 then
    raise exception 'That''d be your third busy week in a month. Try asking for cover on single chores instead.'; end if;
  insert into busy (week, member_id) values (w, me.id);
  perform private.post((select array_agg(id) from members), me.id, 'away', 'has a busy week ' || case when next_week then 'coming up' else 'this week' end);
  if not next_week then
    select coalesce(sum(points), 0) into total from assignments where week = w and assignee = me.id and status = 'open';
    for r in select z.id, z.points from assignments z join chores c on c.id = z.chore_id join rooms m on m.id = c.room_id
             where z.week = w and z.assignee = me.id and z.status = 'open' and z.due >= private.today() and cardinality(m.people) > 1
               and not exists (select 1 from requests q where q.assignment_id = z.id and q.status = 'open') order by z.points desc, z.due loop
      continue when asked + r.points > ceil(total / 2.0);
      perform private.put_up(r.id, me.id, 'Busy week');
      asked := asked + r.points; cnt := cnt + 1; put := put || r.id;
    end loop;
    perform private.tell_cover(me.id, put);
  end if;
  perform private.redraft();
  return cnt;
end $$;

create or replace function public.add_guests(on_day date, note text) returns int language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); moved int := 0; everyone text[]; clean text := left(coalesce(trim(note), ''), 100);
begin
  perform private.roll();
  perform private.touch();
  if on_day is null or on_day not between private.today() and private.today() + 60 then raise exception 'Pick a day in the next two months'; end if;
  if exists (select 1 from guests where on_date = on_day) then raise exception 'That day''s already down for visitors'; end if;
  insert into guests (on_date, note, added_by) values (on_day, clean, me.id);
  if (select started_on from settings) is not null then
    moved := private.ready_for_guests(private.monday(private.today()));
    perform private.redraft();
  end if;
  select array_agg(id) into everyone from members;
  perform private.post(everyone, me.id, 'guests', 'has people over ' || private.nice_day(on_day), null, clean);
  return moved;
end $$;

create or replace function public.remove_guests(guest_id bigint) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  perform private.touch();
  delete from guests where id = guest_id and added_by = me.id;
  perform private.redraft();
end $$;

create or replace function public.plan_cleanup(on_day date, at_time text, mins int) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); t timestamptz; everyone text[]; nice text;
begin
  perform private.touch();
  if at_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or on_day is null then raise exception 'Pick a time'; end if;
  t := (on_day + at_time::time) at time zone 'Europe/Dublin';
  if t < now() - interval '5 minutes' or t > now() + interval '14 days' then raise exception 'Pick a time in the next two weeks'; end if;
  if exists (select 1 from cleanups k where k.starts + make_interval(mins => k.mins) > now()) then raise exception 'There''s already one planned'; end if;
  if exists (select 1 from cleanups k where (k.starts at time zone 'Europe/Dublin')::date = on_day and cardinality(k.paid) > 0) then raise exception 'You''ve already done one that day'; end if;
  insert into cleanups (starts, mins, by_member, joined) values (t, plan_cleanup.mins, me.id, array[me.id]);
  select array_agg(id) into everyone from members;
  nice := case when on_day = private.today() then 'today' else private.nice_day(on_day) end || ' at ' || at_time;
  perform private.post(everyone, me.id, 'together', 'wants to clean together ' || nice || ', for ' || mins || ' minutes');
  perform private.notify(private.others(everyone, me.id), me.name || ' wants to clean together', cap || ', for ' || mins || ' minutes. Are you in?', topic => 'extras')
    from (select upper(left(nice, 1)) || substr(nice, 2) as cap) x;
end $$;

create or replace function public.join_cleanup(cleanup_id bigint, going boolean) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); k cleanups;
begin
  perform private.touch();
  select * into k from cleanups where id = cleanup_id and starts + make_interval(mins => mins) > now();
  if k.id is null then raise exception 'That one''s over'; end if;
  if not going and k.by_member = me.id then delete from cleanups where id = k.id; return; end if; -- whoever planned it can call it off
  update cleanups set joined = case when going then array_append(array_remove(joined, me.id), me.id) else array_remove(joined, me.id) end where id = k.id;
end $$;

create or replace function public.saw_event() returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); e events;
begin
  perform private.touch();
  select * into e from events where id = private.event_on(private.today());
  if e.id is null then return; end if;
  update members set seen_event = e.id || (select max(private.event_start(e, y)) from generate_series(extract(year from private.today())::int - 1, extract(year from private.today())::int) y
    where private.event_start(e, y) <= private.today()) where id = me.id;
end $$;

-- Puts something up in a room you share, buying it first if the room doesn't have it yet. No item means take it down.
drop function if exists public.decorate(text, text, text);
create or replace function public.decorate(room text, slot text, item text, price int default null) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); r rooms; d decor; cost int;
begin
  perform private.touch();
  select * into r from rooms where id = decorate.room and me.id = any(people);
  if r.id is null then raise exception 'Pick a room'; end if;
  if decorate.item is null then update rooms x set decor = x.decor - decorate.slot where x.id = r.id; return; end if;
  select * into d from decor x where x.id = decorate.item and x.slot = decorate.slot;
  if d.id is null then raise exception 'That''s not in the shop'; end if;
  if not d.id = any(r.decor_owned) then
    if not private.on_sale(d.event) then raise exception 'That''s not in the shop'; end if;
    cost := private.price_now(d.price, d.event);
    if cost > decorate.price then raise exception 'The sale just ended, so that''s % coins now', cost; end if;
    if private.balance_of(me.id) < cost then raise exception 'Not enough coins yet'; end if;
    insert into coins (member_id, amount, reason) values (me.id, -cost, d.name || ' for the ' || lower(r.name));
    update rooms x set decor_owned = array_append(x.decor_owned, d.id) where x.id = r.id;
    perform private.post(r.people, me.id, 'decor', 'got ' || d.name || ' for the ' || lower(r.name));
  end if;
  update rooms x set decor = x.decor || jsonb_build_object(d.slot, d.id) where x.id = r.id;
end $$;

create or replace function public.offer_trade(to_member text, give text, want text) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me();
begin
  perform private.touch();
  perform private.can_trade(me.id, offer_trade.to_member, offer_trade.give, offer_trade.want);
  if (select count(*) from trades t where t.from_member = me.id and t.status = 'open') >= 5 then raise exception 'You''ve five offers waiting already'; end if;
  if exists (select 1 from trades t where t.status = 'open' and t.from_member = me.id and t.to_member = offer_trade.to_member and t.give = offer_trade.give and t.want = offer_trade.want) then return; end if;
  insert into trades (from_member, to_member, give, want) values (me.id, offer_trade.to_member, offer_trade.give, offer_trade.want);
  perform private.notify(array[offer_trade.to_member], me.name || ' wants to trade',
    (select i.name from items i where i.id = offer_trade.give) || ' for your ' || (select i.name from items i where i.id = offer_trade.want) || '?', topic => 'extras');
end $$;

create or replace function private.can_trade(a text, b text, give text, want text) returns void language plpgsql
set search_path = public, private, pg_temp as $$
begin
  if a = b or not exists (select 1 from owned o where o.member_id = a and o.item_id = give) or not exists (select 1 from owned o where o.member_id = b and o.item_id = want) then
    raise exception 'One of those has changed hands since'; end if;
  if exists (select 1 from owned o where o.member_id = b and o.item_id = give) or exists (select 1 from owned o where o.member_id = a and o.item_id = want) then
    raise exception 'One of you already has that'; end if;
end $$;

create or replace function private.hand_over(item text, from_who text, to_who text) returns void language plpgsql
set search_path = public, private, pg_temp as $$
declare s text := (select i.slot from items i where i.id = item);
begin
  update owned o set member_id = to_who where o.member_id = from_who and o.item_id = item;
  update members m set avatar = m.avatar || jsonb_build_object(s, coalesce((select i.id from items i where i.slot = s and i.price = 0 order by i.sort limit 1), 'none')) -- take it off
   where m.id = from_who and m.avatar->>s = item;
end $$;

create or replace function public.answer_trade(trade_id bigint, accept boolean) returns void language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare me members := private.me(); t trades;
begin
  perform private.touch();
  select * into t from trades where id = trade_id and status = 'open' and me.id in (from_member, to_member);
  if t.id is null then raise exception 'That offer is already sorted'; end if;
  if not accept then
    update trades set status = case when me.id = t.from_member then 'cancelled' else 'declined' end where id = t.id;
    return;
  end if;
  if t.to_member <> me.id then raise exception 'It''s up to them now'; end if;
  perform private.can_trade(t.from_member, t.to_member, t.give, t.want);
  perform private.hand_over(t.give, t.from_member, t.to_member);
  perform private.hand_over(t.want, t.to_member, t.from_member);
  update trades set status = 'accepted' where id = t.id;
  perform private.post((select array_agg(id) from members), me.id, 'trade', 'traded ' || (select name from items where id = t.want) || ' for ' || private.name_of(t.from_member) || '''s ' || (select name from items where id = t.give));
  perform private.notify(array[t.from_member], me.name || ' said yes', (select name from items where id = t.want) || ' is yours.', topic => 'extras');
end $$;

-- The Done button on a phone alert. The app may be closed and nobody is signed in there, so the one-time code
-- says who it is. This is the only function that works signed out.
create or replace function public.alert_done(code text) returns text language plpgsql security definer
set search_path = public, private, pg_temp as $$
declare k alert_codes; m members; before int;
begin
  delete from alert_codes x where x.code = alert_done.code
    and x.created_at > now() - case when x.request_id is null then interval '1 day' else interval '7 days' end returning * into k;
  if k.code is null then raise exception 'That button has expired. Open the app to tick it off.'; end if;
  select * into m from members where id = k.member_id and user_id is not null;
  if m.id is null then raise exception 'That button has expired. Open the app to tick it off.'; end if;
  if k.request_id is not null then
    perform private.take(m, k.request_id);
    return (select c.name || ' is yours, ' || private.nice_day(z.due) from assignments z join chores c on c.id = z.chore_id where z.id = k.assignment_id);
  end if;
  before := private.balance_of(m.id);
  perform private.complete(m, k.assignment_id);
  return (select c.name from assignments z join chores c on c.id = z.chore_id where z.id = k.assignment_id) || ': +' || private.balance_of(m.id) - before || ' coins';
end $$;

-- Lock the doors: signed-in people can call the API functions, and nothing else.
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'private' or (n.nspname = 'public' and p.proname in (
             'join_home','act','app_version','app_state','start_rota','complete_chore','undo_chore','move_chore','ask_cover','cancel_ask',
             'take_ask','offer_swap','answer_swap','nudge','add_away','remove_away','vote','save_chore','remove_chore','add_room',
             'say','cheer','react','delete_post','post_photo','seen_board','set_alerts','complete_for','buy_item','save_avatar','save_theme','save_push','remove_push','test_alert','reset_login',
             'snooze','check_step','set_nudge','feed','set_feeling','pick_takeaway','set_goal','claim_goal','add_shopping','got_shopping',
             'add_photo','photos_of','delete_photo','buy_box','open_box','start_timer','clear_timer','flag_room','set_busy',
             'add_guests','remove_guests','plan_cleanup','join_cleanup','saw_event','decorate','offer_trade','answer_trade','vote_all','aim_for')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'public' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
grant execute on function public.alert_done(text) to anon, authenticated;
-- The sender signs in as service_role, and needs these two tables only.
grant select, update on public.push_keys to service_role;
grant select, delete on public.push_subs to service_role;

-- ── Starting data ───────────────────────────────────────────────────────────

insert into settings (id) values (1) on conflict do nothing;

insert into members (id, name, sort, theme, is_admin, invite_code)
select x.id, x.name, x.sort, x.theme, x.adm, upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
from (values ('rowan', 'Rowan', 1, 'navy', true), ('jamie', 'Jamie', 2, 'pink', false), ('blake', 'Blake', 3, 'mint', false)) x(id, name, sort, theme, adm)
where not exists (select 1 from members); -- made-up names: only ever used for a brand new household

insert into rooms (id, name, emoji, floor, sort, people)
select id, name, emoji, floor, sort, people::text[] from (values
  ('hall',     'Hallway',      '🚪', 0, 1, '{blake,jamie,rowan}'),
  ('study',    'Blake''s room','🎧', 0, 2, '{blake}'),
  ('sitting',  'Sitting room', '🛋️', 0, 3, '{blake,jamie,rowan}'),
  ('kitchen',  'Kitchen',      '🍳', 0, 4, '{blake,jamie,rowan}'),
  ('landing',  'Landing & stairs', '🪜', 1, 5, '{jamie,rowan}'),
  ('bathroom', 'Bathroom',     '🛁', 1, 6, '{jamie,rowan}'),
  ('bedroom',  'Bedroom',      '🛏️', 1, 7, '{jamie,rowan}')
) x(id, name, emoji, floor, sort, people)
where not exists (select 1 from rooms);

with fresh as (select not exists (select 1 from chores) as yes), bottles as (
  insert into chores (room_id, name, emoji, notes, people, anchor_week, points, every_days, anchor_day)
  select r.id, 'Return the bottles and cans', '♻️', 'Bring the bag to a shop with a Re-turn machine. Don''t crush them.', r.people, private.monday(private.today()), 3, 10, private.today() + 4
  from rooms r, fresh where fresh.yes and r.id = 'kitchen')
insert into chores (room_id, name, emoji, notes, people, times, every_weeks, anchor_week, points, supplies)
select x.room, x.name, x.emoji, x.notes, r.people, x.times, x.ev, private.monday(private.today()) + x.shift * 7, x.pts, coalesce(y.items, '{}')
from (values
  ('kitchen', 'Empty the rubbish bin', '🗑️', 'Bag out, new bag in, quick wipe of the lid.', 3, 1, 0, 1),
  ('kitchen', 'Empty the glass at the bottle bank', '🍾', 'Jars and bottles, lids off.', 1, 3, 1, 3),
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
left join (values ('🗑️', '{Bin bags}'::text[]), ('🧽', '{Kitchen spray,Sponges}'), ('🪣', '{Floor cleaner}'), ('🚿', '{Bathroom spray}'),
  ('🚽', '{Toilet cleaner,Toilet roll}'), ('🧺', '{Washing liquid}')) y(emoji, items) on y.emoji = x.emoji
where (select yes from fresh);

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

-- The good stuff: only ever found in mystery boxes.
insert into items (id, slot, name, price, sort, box_only) values
  ('pixelshades', 'glasses', 'Deal with it', 700, 50, true), ('lightning', 'effect', 'Thunderstorm', 800, 50, true),
  ('volcano', 'bg', 'Volcano lair', 850, 50, true), ('galaxy', 'top', 'Galaxy hoodie', 900, 50, true),
  ('jelly', 'pet', 'Space jellyfish', 950, 50, true), ('trident', 'held', 'Trident', 950, 50, true),
  ('robot', 'pet', 'Turbo hoover', 1000, 50, true), ('aurora', 'bg', 'Northern lights', 1100, 50, true),
  ('hoverboard', 'shoes', 'Hoverboard', 1200, 50, true), ('goldplunger', 'held', 'The Golden Plunger', 1300, 50, true),
  ('knight', 'top', 'Suit of armour', 1400, 50, true), ('samurai', 'hat', 'Samurai helmet', 1500, 50, true),
  ('firesword', 'held', 'Flaming sword', 1700, 50, true), ('unicorn', 'pet', 'Unicorn', 1900, 50, true),
  ('aura', 'effect', 'Final form', 2100, 50, true), ('cosmic', 'back', 'Cosmic wings', 2400, 50, true),
  ('goldsuit', 'top', 'Solid gold suit', 2700, 50, true), ('phoenix', 'pet', 'Phoenix', 3000, 50, true),
  -- in every rarity, because only 7% of boxes are epic or legendary
  ('baguette', 'held', 'Baguette', 60, 50, true), ('sock', 'pet', 'The missing sock', 60, 50, true),
  ('egg', 'hat', 'Fried egg', 70, 50, true), ('fish', 'held', 'A wet fish', 70, 50, true),
  ('cone', 'hat', 'Traffic cone', 80, 50, true), ('threed', 'glasses', '3D glasses', 80, 50, true),
  ('bubblewrap', 'top', 'Bubble wrap', 90, 50, true), ('disguise', 'glasses', 'Terrible disguise', 90, 50, true),
  ('bunnyslip', 'shoes', 'Bunny slippers', 100, 50, true), ('flippers', 'shoes', 'Flippers', 110, 50, true),
  ('cactus', 'pet', 'Cactus pal', 130, 50, true), ('burger', 'top', 'Burger costume', 140, 50, true),
  ('suds', 'effect', 'Soap bubbles', 140, 50, true), ('umbrella', 'held', 'Umbrella', 160, 50, true),
  ('avocado', 'top', 'Avocado costume', 190, 50, true), ('mushroom', 'hat', 'Toadstool', 210, 50, true),
  ('cake', 'hat', 'Birthday cake', 230, 50, true), ('floatie', 'bottom', 'Flamingo pool ring', 240, 50, true),
  ('antlers', 'hat', 'Fairy light antlers', 250, 50, true), ('lightups', 'shoes', 'Light-up trainers', 260, 50, true),
  ('butterflies', 'effect', 'Butterflies', 260, 50, true), ('fireflies', 'held', 'Jar of fireflies', 270, 50, true),
  ('skeleton', 'top', 'Skeleton suit', 280, 50, true), ('cherry', 'bg', 'Cherry blossom', 280, 50, true),
  ('fairy', 'back', 'Fairy wings', 280, 50, true), ('hedgehog', 'pet', 'Hedgehog', 290, 50, true),
  ('lava', 'bottom', 'Lava trousers', 380, 50, true), ('octohat', 'hat', 'Octopus hat', 400, 50, true),
  ('ninja', 'top', 'Ninja outfit', 420, 50, true), ('castle', 'bg', 'Castle', 420, 50, true),
  ('crystal', 'held', 'Crystal ball', 440, 50, true), ('clouds', 'shoes', 'Cloud walkers', 450, 50, true),
  ('swords', 'back', 'Crossed swords', 460, 50, true), ('vr', 'glasses', 'VR headset', 480, 50, true),
  ('synthwave', 'bg', 'Synthwave', 500, 50, true), ('axolotl', 'pet', 'Axolotl', 550, 50, true),
  ('tentacles', 'bottom', 'Octopus legs', 680, 50, true), ('neon', 'top', 'Neon tracksuit', 700, 50, true),
  ('scouter', 'glasses', 'Power scanner', 720, 50, true), ('shark', 'top', 'Shark onesie', 750, 50, true),
  ('orbit', 'effect', 'Tiny planets', 800, 50, true), ('pharaoh', 'hat', 'Pharaoh', 850, 50, true),
  ('redpanda', 'pet', 'Red panda', 900, 50, true), ('hammer', 'held', 'Thunder hammer', 950, 50, true),
  ('goldhoover', 'held', 'Golden hoover', 1500, 50, true), ('royal', 'top', 'Royal robes', 1600, 50, true),
  ('icecrown', 'hat', 'Ice crown', 1800, 50, true), ('blackhole', 'bg', 'Black hole', 2200, 50, true),
  ('mecha', 'back', 'Mech wings', 2500, 50, true), ('kitsune', 'pet', 'Nine-tailed fox', 2800, 50, true)
on conflict (id) do update set slot = excluded.slot, name = excluded.name, price = excluded.price, sort = excluded.sort, box_only = excluded.box_only;

-- Surprises. Don't spoil these for anyone in the apartment: the app never mentions one before it starts.
insert into items (id, slot, name, price, sort, event) values
  ('sparkler', 'held', 'Sparkler', 120, 60, 'newyear'), ('tophat', 'hat', 'Countdown top hat', 260, 60, 'newyear'), ('fireworks', 'bg', 'Fireworks', 380, 60, 'newyear'),
  ('loveletter', 'held', 'Love letter', 110, 60, 'valentine'), ('quiver', 'back', 'Cupid''s wings', 320, 60, 'valentine'), ('lovebird', 'pet', 'Lovebird', 360, 60, 'valentine'),
  ('leprechaun', 'hat', 'Leprechaun hat', 170, 60, 'patrick'), ('clover', 'effect', 'Lucky clovers', 240, 60, 'patrick'), ('potofgold', 'pet', 'Pot of gold', 400, 60, 'patrick'),
  ('fryingpan', 'held', 'Pancake pan', 100, 60, 'pancake'), ('pancakes', 'hat', 'Stack of pancakes', 220, 60, 'pancake'),
  ('basket', 'held', 'Egg basket', 120, 60, 'easter'), ('eggsuit', 'top', 'Painted egg suit', 280, 60, 'easter'), ('chick', 'pet', 'Chick', 320, 60, 'easter'),
  ('paperfish', 'back', 'Paper fish', 70, 60, 'fools'), ('jester', 'hat', 'Jester hat', 240, 60, 'fools'),
  ('sunhat', 'hat', 'Big straw hat', 160, 60, 'summer'), ('surfboard', 'back', 'Surfboard', 300, 60, 'summer'), ('lobster', 'pet', 'Lobster', 380, 60, 'summer'),
  ('moonboots', 'shoes', 'Moon boots', 220, 60, 'moon'), ('alien', 'pet', 'Little alien', 450, 60, 'moon'),
  ('catears', 'hat', 'Cat ears', 140, 60, 'catday'), ('cattail', 'back', 'Cat tail', 180, 60, 'catday'),
  ('hook', 'held', 'Pirate hook', 150, 60, 'pirate'), ('parrot', 'pet', 'Parrot', 420, 60, 'pirate'),
  ('pumpkin', 'hat', 'Pumpkin head', 260, 60, 'halloween'), ('mummy', 'top', 'Mummy wraps', 300, 60, 'halloween'), ('haunted', 'bg', 'Haunted house', 380, 60, 'halloween'),
  ('candycane', 'held', 'Candy cane', 110, 60, 'christmas'), ('elf', 'hat', 'Elf hat', 200, 60, 'christmas'), ('reindeer', 'pet', 'Reindeer', 480, 60, 'christmas')
on conflict (id) do update set slot = excluded.slot, name = excluded.name, price = excluded.price, sort = excluded.sort, event = excluded.event;

insert into events (id, name, emoji, blurb, starts, days) values
  ('newyear', 'Happy New Year', '🎆', 'New year, new outfits. A few sparkly things just landed in the shop.', '12-30', 4),
  ('valentine', 'Love is in the air', '💘', 'Oh hey, it''s Valentine''s. There''s something sweet in the shop.', '02-10', 5),
  ('patrick', 'Lá Fhéile Pádraig', '☘️', 'Something green and lucky turned up in the shop.', '03-14', 5),
  ('pancake', 'Pancake Tuesday', '🥞', 'Flip one. There''s fresh merch in the shop.', 'easter-48', 2),
  ('easter', 'Easter hunt', '🐣', 'Somebody hid new things in the shop.', 'easter-3', 5),
  ('fools', 'Totally normal day', '🤡', 'Nothing unusual in the shop today. Honest.', '04-01', 1),
  ('summer', 'Longest day', '🌞', 'Sun''s out. So is the summer range.', '06-19', 5),
  ('moon', 'One small step', '🚀', 'People landed on the Moon on this day. Some of their gear is in the shop.', '07-19', 3),
  ('catday', 'International Cat Day', '🐈', 'The cats have taken over a shelf in the shop.', '08-08', 2),
  ('pirate', 'Talk Like a Pirate Day', '🏴‍☠️', 'Arrr. Fresh plunder in the shop.', '09-18', 3),
  ('halloween', 'Spooky season', '🎃', 'Something crept into the shop overnight.', '10-27', 6),
  ('christmas', 'Christmas at Oldmill', '🎄', 'The festive range is in. Mind the tinsel.', '12-17', 11)
on conflict (id) do update set name = excluded.name, emoji = excluded.emoji, blurb = excluded.blurb, starts = excluded.starts, days = excluded.days;

insert into decor (id, slot, name, price, sort, event) values
  ('candystripe', 'wall', 'Candy stripes', 80, 1, null), ('polka', 'wall', 'Polka dots', 80, 2, null), ('panels', 'wall', 'Wood panelling', 120, 3, null), ('bricks', 'wall', 'Exposed brick', 140, 4, null),
  ('daisies', 'wall', 'Daisies', 140, 5, null), ('leafy', 'wall', 'Jungle leaves', 180, 6, null), ('cloudy', 'wall', 'Clouds', 180, 7, null), ('starry', 'wall', 'Night sky', 260, 8, null),
  ('carpet', 'floor', 'Pink carpet', 80, 1, null), ('parquet', 'floor', 'Parquet', 120, 2, null), ('checker', 'floor', 'Checkerboard', 140, 3, null), ('grass', 'floor', 'Indoor grass', 180, 4, null), ('marble', 'floor', 'Marble', 280, 5, null),
  ('clock', 'picture', 'Wall clock', 60, 1, null), ('landscape', 'picture', 'Mountain painting', 90, 2, null), ('mirror', 'picture', 'Round mirror', 110, 3, null), ('catportrait', 'picture', 'Portrait of a cat', 150, 4, null), ('neonsign', 'picture', 'Neon heart', 240, 5, null), ('goldframe', 'picture', 'Very important painting', 420, 6, null),
  ('cactuspot', 'corner', 'Potted cactus', 70, 1, null), ('monstera', 'corner', 'Swiss cheese plant', 110, 2, null), ('lamp', 'corner', 'Floor lamp', 130, 3, null), ('balloons', 'corner', 'Balloons', 150, 4, null), ('guitarstand', 'corner', 'Guitar on a stand', 220, 5, null), ('arcade', 'corner', 'Arcade machine', 480, 6, null),
  ('roundrug', 'rug', 'Round rug', 70, 1, null), ('stripyrug', 'rug', 'Stripy rug', 80, 2, null), ('sheepskin', 'rug', 'Sheepskin', 130, 3, null), ('rainbowrug', 'rug', 'Rainbow rug', 200, 4, null),
  ('bunting', 'ceiling', 'Bunting', 70, 1, null), ('festoon', 'ceiling', 'Festoon lights', 120, 2, null), ('lanterns', 'ceiling', 'Paper lanterns', 140, 3, null), ('hangingplants', 'ceiling', 'Hanging plants', 170, 4, null), ('chandelier', 'ceiling', 'Chandelier', 500, 5, null),
  ('cream', 'paint', 'Cream furniture', 60, 1, null), ('teal', 'paint', 'Teal furniture', 60, 2, null), ('blush', 'paint', 'Blush furniture', 60, 3, null), ('mustard', 'paint', 'Mustard furniture', 60, 4, null), ('midnight', 'paint', 'Midnight furniture', 100, 5, null),
  ('discoball', 'ceiling', 'Disco ball', 260, 60, 'newyear'), ('heartline', 'ceiling', 'String of hearts', 150, 60, 'valentine'), ('shamrocks', 'wall', 'Shamrock wallpaper', 180, 60, 'patrick'), ('bunnyrug', 'rug', 'Bunny rug', 180, 60, 'easter'),
  ('deckchair', 'corner', 'Deckchair', 160, 60, 'summer'), ('planets', 'ceiling', 'Planet mobile', 260, 60, 'moon'), ('scratchpost', 'corner', 'Scratching post', 170, 60, 'catday'), ('treasuremap', 'picture', 'Treasure map', 190, 60, 'pirate'),
  ('cobwebs', 'ceiling', 'Cobwebs, on purpose', 120, 60, 'halloween'), ('xmastree', 'corner', 'Christmas tree', 280, 60, 'christmas')
on conflict (id) do update set slot = excluded.slot, name = excluded.name, price = excluded.price, sort = excluded.sort, event = excluded.event;

insert into badges (id, name, emoji, blurb, sort) values
  ('bin', 'Bin Champion', '🗑️', 'Emptied the bin', 1), ('recycle', 'Return Ranger', '♻️', 'Brought the bottles back', 2),
  ('wipe', 'Wipe Wizard', '🧽', 'Wiped it all down', 3), ('mop', 'Mop Master', '🪣', 'Mopped a floor', 4),
  ('fridge', 'Fridge Explorer', '🧊', 'Faced the back of the fridge', 5), ('oven', 'Oven Slayer', '🔥', 'Beat the oven', 6),
  ('couch', 'Cushion Commander', '🛋️', 'Tidied the sitting room', 7), ('hoover', 'Dust Buster', '🧹', 'Hoovered or swept', 8),
  ('dust', 'Feather Duke', '🪶', 'Dusted the shelves', 9), ('shoes', 'Hall Monitor', '👟', 'Sorted the hallway', 10),
  ('shower', 'Shower Hero', '🚿', 'Scrubbed the shower', 11), ('toilet', 'Throne Keeper', '🚽', 'Someone had to', 12),
  ('bed', 'Sheet Boss', '🛏️', 'Changed the sheets', 13), ('laundry', 'Laundry Legend', '🧺', 'Washed, dried and put away', 14),
  ('dishes', 'Dish Dynamo', '🍽️', 'Did the dishes', 15), ('plants', 'Plant Parent', '🪴', 'Kept something alive', 16),
  ('shop', 'Supply Runner', '🛒', 'Did the shop', 17), ('fix', 'Fixer Upper', '🔧', 'Fixed something', 18), ('glass', 'Bottle Banker', '🍾', 'Smashed it at the bottle bank', 19),
  ('handy', 'All-Rounder', '🏅', 'Did something nobody else thought of', 90),
  ('helper', 'Saved the Day', '🦸', 'Did a chore for someone else', 91), ('sweep', 'Clean Sweep', '👑', 'Missed nothing all week', 92)
on conflict (id) do update set name = excluded.name, emoji = excluded.emoji, blurb = excluded.blurb, sort = excluded.sort;

insert into goals (target) select 100 where not exists (select 1 from goals);
-- One box on the house for people who joined before boxes existed, and credit for clean weeks already behind them.
insert into boxes (member_id, reason) select id, 'On the house' from members m where user_id is not null and not exists (select 1 from boxes b where b.member_id = m.id);
insert into clean_weeks (week, member_id) select z.week, z.assignee from assignments z join weeks k on k.week = z.week and k.closed
  group by z.week, z.assignee having bool_and(z.status = 'done') on conflict do nothing;

-- ── Reminders and the nightly rollover ──────────────────────────────────────
-- Times are UTC (Dublin is UTC, or UTC+1 in summer), so anything people see runs every five minutes and checks Dublin's clock itself.

do $$ begin
  create extension if not exists pg_net;
  create extension if not exists pg_cron;
  perform cron.schedule('oldmill-roll', '10 0,1 * * *', 'select private.roll()');
  perform cron.schedule('oldmill-morning', '*/5 * * * *', 'select private.morning()');
  perform cron.schedule('oldmill-evening', '*/5 * * * *', 'select private.evening_nudge()');
  perform cron.schedule('oldmill-tick', '*/5 * * * *', 'select private.tick()');
  perform cron.unschedule(jobid) from cron.job where jobname = 'oldmill-recap';
  perform cron.schedule('oldmill-tidy', '20 3 * * *', 'delete from cron.job_run_details where end_time < now() - interval ''7 days''');
exception when others then raise notice 'Reminders are off: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';

-- The result of the script: one invite code per person who hasn't joined yet.
select name, invite_code from members where invite_code is not null order by sort;
