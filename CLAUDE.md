# CLAUDE.md

Old Mill Chores: chore rota for one shared home (two people upstairs, one downstairs). Static site on GitHub Pages, Supabase for logins and data. Plain JS modules, no framework, no build step. This repo is public: keep real names and household details out of every file and commit message. Tests, dev data and the starting data use made-up people (Rowan, Jamie upstairs; Blake downstairs), and the live ids differ, so never hard-code a person's id. The full fairness rules and setup notes are in PRIVATE.md (git-ignored).

## Commands

```sh
npm test       # runs the real setup.sql in PGlite (in-process Postgres); files run in parallel
npm run dev    # :3010, pretend Supabase + pretend data (--fresh, --unstarted, --today=YYYY-MM-DD)
```

## Layout

- `supabase/setup.sql`: tables, rota engine (`private.fill_week`), week close, API functions, starting data. One file, pasted into Supabase by hand, and must stay **safe to re-run**: new columns need `alter table … add column if not exists`.
- `supabase/functions/push/`: Edge Function that sends phone alerts (plain Web Push, no libraries). Deployed by hand, separately from the site.
- `site/`: what gets deployed. `js/app.js` (screens and actions), `js/house.js` (apartment cutaway, mess), `js/decor.js` (room decorations), `js/avatar.js` (SVG art), `js/fun.js` (badges, boxes, takeaway bar, photo shrinking), `js/api.js` (tiny Supabase client), `config.js` (URL + publishable key only).
- `dev/`: PGlite harness, a stand-in for pg_net (`push.js`), the dev server, and `files.js` (makes `site/files.json`, run by the deploy). Never deployed.

## Rules

- **Privacy is enforced in SQL, not the UI.** Tables have RLS on with no policies; the browser only calls the `public.*` functions. `rooms.people` decides who sees a room and everything in it. The person downstairs must never receive data about upstairs. New API functions need: `security definer`, `set search_path`, `private.me()` first, a visibility check, and an entry in the "Lock the doors" list.
- **Every mutation calls `private.touch()`** (lock + version bump), or other phones won't notice the change.
- Points balance separately per group of people who share rooms ("pool"). Don't merge shared and upstairs points.
- This week's rota is fixed once Monday comes; only next week is redrafted. `pinned` assignments were arranged by people, so leave them alone.
- A shop item needs a row in `setup.sql` **and** artwork in `avatar.js`; a decoration needs a row **and** artwork in `decor.js` (tested).
- **Events are a surprise to the owner too.** Never name an event, its dates or its items in chat, commit messages, the README or screenshots you show them. The server must not mention one before it starts: everything event-related goes through `private.on_sale` / `private.event_on`. An event's things are half price while it's on (`private.price_now`), then full price until the next one starts. `items.price` is always the full price, which also sets rarity.
- `every_days` chores count from `anchor_day` and ignore `times`, `days` and `every_weeks`.
- A busy week only lowers that person's target in `fill_week`. The ledger share stays equal, which is what makes them catch up.
- `alert_done` is the only function that works signed out. It takes a one-time code from `alert_codes`, which either finishes a chore or accepts a cover request; don't add others.
- The Board (`posts`) is also the activity log. Add entries with `private.post()`, never delete them when something is undone, and set the audience to the room's people.
- Badges, photos, shopping items and feed entries carry an audience. Upstairs ones must never reach the person downstairs, including indirectly (badge names, the takeaway total). The takeaway bar counts only rooms everyone shares.
- Never call a `random()` function inside a `where`: it re-rolls for every row. Draw into a variable first.
- One badge roll per finished chore; undo sets `void` so ticking again can't re-roll.
- `box_only` items can't be bought. Rarity comes from price (`private.rarity`); the odds shown in `js/fun.js` must match `private.draw_item` and `private.badge_tier`.
- Only alert when someone wrote to you or needs an answer, or it's about your own chores or the new rota. Anything else goes on the Board. One action sends one alert per person, and nothing at midnight.
- Every `private.notify()` call passes a topic (`messages, reactions, cover, chores, extras`) so people can switch it off, and is held during their quiet hours. No topic means it always goes through: only for things they set a time for themselves. The topic list is in `set_alerts` and `TOPICS` in `app.js`.
- A reply always goes to exactly the original message's audience. People can delete their own messages (`say`), never log entries.
- Message photos load one at a time through `post_photo`; never put photo data in `app_state`.
- `members.voted` only counts chores the viewer can see too, so it can't hint at upstairs.
- Reactions live in `posts.reacts`. The list of emojis is in both `public.react` and `REACTIONS` in `app.js` (tested).
- Alerts go through `private.notify()` → `pg_net` → the `push` function. The signing keys and shared secret live in `push_keys`: never return them from an API function, log them or commit them. Changing the keys silently kills alerts on every phone.
- Ticks show before the server answers, and a failure puts the chore back. Older replies are dropped by `version`.
- Home shows chores first and one extra card at a time (`extras()`). New prompts go in that list, not on Home directly.
- Only a rare badge, a full takeaway fund or the last chore of the day opens a pop-up. Everything else is the small receipt (`snack`).
- `members.aim` (what someone is saving for) is private to them.
- `site/sw.js` handles alerts and the offline copy of the app. A copy is always complete: files are checked against `files.json` (made by `dev/files.js` when publishing) and it switches only once every file matches. Never keep anything from the database in it, never touch caches that don't start with `oldmill-`, and never unregister it (that ends alerts). Publishing without `files.json` turns offline copies off on every phone.
- `index.html` throws the copy away if the app doesn't set `window.booted`. Keep that script inline and simple. Add new JS files to its `modulepreload` list (tested).
- Client state: `truth` is what the server last said, `S` is `truth` plus every `ui.hoped` change. Never edit `S` directly; use `send(fn, args, { hope })`, or leave out `hope` when the result can't be known in advance (prices, rota changes, draws).
- `public.act` runs one function and returns the new state with it. It can only run what that person could call themselves; keep it that way.
- Only actions that are safe to send twice may wait offline (`HOPES` in `app.js`): a lost reply looks the same as a lost request.
- Redraw with `morph()` (`js/draw.js`), and give list rows a `data-key` so they glide. Ask with `ask()`, never `confirm()`; offer Undo for deleting messages and photos.
- Escape all user text with `esc()`. Avatar values are only ever looked up in tables.
- "Today" is always Dublin time, from `private.today()`.
