# CLAUDE.md

Oldmill Chores: chore rota for one apartment (Kamil, Chloe, Caleb). Static site on GitHub Pages, Supabase for logins and data. Plain JS modules, no framework, no build step. See README.md for the rules of fairness and setup.

## Commands

```sh
npm test       # runs the real setup.sql in PGlite (in-process Postgres); files run in parallel
npm run dev    # :3010, pretend Supabase + pretend data (--fresh, --unstarted, --today=YYYY-MM-DD)
```

## Layout

- `supabase/setup.sql`: tables, rota engine (`private.fill_week`), week close, API functions, starting data. One file, pasted into Supabase by hand, and must stay **safe to re-run**: new columns need `alter table … add column if not exists`.
- `site/`: what gets deployed. `js/app.js` (screens and actions), `js/house.js` (apartment cutaway), `js/avatar.js` (SVG art), `js/api.js` (tiny Supabase client), `config.js` (URL + publishable key only).
- `dev/`: PGlite harness and dev server. Never deployed.

## Rules

- **Privacy is enforced in SQL, not the UI.** Tables have RLS on with no policies; the browser only calls the `public.*` functions. `rooms.people` decides who sees a room and everything in it. Caleb must never receive data about upstairs. New API functions need: `security definer`, `set search_path`, `private.me()` first, a visibility check, and an entry in the "Lock the doors" list.
- **Every mutation calls `private.touch()`** (lock + version bump), or other phones won't notice the change.
- Points balance separately per group of people who share rooms ("pool"). Don't merge shared and upstairs points.
- This week's rota is fixed once Monday comes; only next week is redrafted. `pinned` assignments were arranged by people, so leave them alone.
- A shop item needs a row in `setup.sql` **and** artwork in `avatar.js` (tested).
- Escape all user text with `esc()`. Avatar values are only ever looked up in tables.
- "Today" is always Dublin time, from `private.today()`.
