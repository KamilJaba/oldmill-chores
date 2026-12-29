# Old Mill Chores

A shared chore rota for Kamil, Chloe and Caleb. It works on any phone, anywhere, with a login each.

- **Home:** what's yours today, then a cutaway of the apartment. Rooms get messy when chores run late, and people stand where they have a job. Tap a room to decorate it or say it's dirty.
- **Rota:** this week from today on, a draft of next week, and how the points are split.
- **Board:** notes, what's been done, the shopping list and photos.
- **Shop:** outfits, mystery boxes and room decorations. Short of coins? Save up for something and Home shows how many chores away it is.
- **Me:** badges, the chore list (add, edit, vote on points), alerts and colours.

Tap the circle to tick a chore, or swipe it right. Swipe left to snooze it. Pop-ups drag down to close.

## How it stays fair

- **Points:** everyone votes 1 to 10 on each chore and the middle vote counts. Votes can change any time.
- **Two separate pots:** shared rooms are split three ways, upstairs is split between Kamil and Chloe. Caleb never gets extra shared chores because the other two clean their own bathroom, and his phone is never sent anything about upstairs.
- **Points go to whoever does the chore.** Miss one and you owe it; cover one and you're ahead. The next week's split evens it out, by at most half a normal week extra at a time. Debts are capped at about a week and a half of chores, so a long trip doesn't bury anyone.
- **Chores rotate,** so the same person doesn't get the oven twice running, and the rota plans around days away.
- **Can't do one?** Move it to another day, ask for cover, or accept a swap. Adding days away can ask for cover on everything at once.
- **Forgot to tick on Sunday?** You have until the end of Tuesday.
- **Can't do it today?** Snooze to tomorrow, twice at most per chore, with an optional reason everyone sees on the Board. Pokes are limited to one per person every 10 minutes.
- **Busy week?** Under "Change plans". Next week you get about half your share. This week is already shared out, so it asks for cover on about half instead. Either way you make it up over the weeks after. Two a month at most.
- **People over?** Same place. Flexible chores in the shared rooms move to the two days before. Nobody gets extra.
- **A room's dirty?** Flag it, once a day per room, and its next chore is due today.
- **Fair shares over time:** points per person each week, with shared rooms and upstairs apart.
- **Likes and hates** steer who gets which chore, never how many points they get.
- **Clean week** (nothing missed): 40 coins, a mystery box and a step on your streak. Every fourth week running pays a bonus: 100, 250, then 500.
- **Takeaway fund:** points from the shared rooms fill it. Upstairs chores don't count, so it's fair on Caleb.
- **Photos:** 5 coins for an "after" shot. The newest 1,000 are kept.
- **Coins:** 10 a point, 12 a point when you're helping someone out, 40 for a week with nothing missed. They only buy avatar things and room decorations, and never affect the rota. Decorations belong to the room.

## Extras

- **Each chore can have** supplies (tap one when it's running low and it goes on the shopping list) and a follow-up reminder, such as "hang the washing up" an hour later. Both are in the chore's edit screen.
- **Clean together:** from "I've got 10 minutes". Pick a time, and whoever joins and finishes a chore during it gets 15 coins.
- **Trading:** Shop → Boxes. One thing for one thing, and only if both agree.
- **Alerts about a chore** have a Done button on Android. iPhones don't show buttons on web app alerts, so tap the alert instead.
- **Surprises** turn up in the shop now and then. If you live here, don't go looking through the code for them.

## Set it up

You need a free [Supabase](https://supabase.com) project (logins and data) and GitHub Pages (the app). About 10 minutes.

**Already done for this household:** steps 1, 2 and 4 (project `oldmill-chores`, Ireland). The full list is here in case it ever needs rebuilding.

1. **Create a Supabase project.** Pick an EU region.
2. **Create the database.** SQL Editor → paste all of [supabase/setup.sql](supabase/setup.sql) → Run. If it warns about destructive operations, that's the `revoke` and `delete` lines; carry on. The result shows three **invite codes**. Keep them private.
3. **Turn off "Confirm email"** in the Authentication settings, under the Email provider. Supabase's built-in email is too limited to rely on, and the invite codes already decide who gets in.
4. **Connect the app.** Copy the project URL and the **publishable** key (Project Settings → API Keys) into [site/config.js](site/config.js). That key is made to be public. Never put the secret key there.
5. **Turn on Pages.** On GitHub: Settings → Pages → Source: GitHub Actions, then push to `main`. On a free GitHub plan the repo has to be public for this.
6. **Join.** Open the site, choose "I have an invite code" and use Kamil's. Home then shows invite links to send Chloe and Caleb.
7. **Vote, then start the rota** from Home. Starting on a Monday gives the cleanest first week.
8. **Switch on phone alerts.** Deploy [supabase/functions/push](supabase/functions/push) as an Edge Function called `push`, with JWT verification off (it checks its own secret). Then run this in the SQL Editor with your project's URL. The function makes its own signing keys, so there's nothing to copy.

   ```sql
   select private.push_start('https://<project>.supabase.co');
   ```

**Alerts:** Me → Settings → Phone alerts → Turn on, on each phone. You get the day's chores each morning, your evening nudge, cover requests, pokes and the Sunday recap. iPhones need iOS 16.4 or later, and the app must be opened from the home screen, not Safari. Me → Settings → How to set up your phone has the steps for both.

**If the app stops loading after a quiet spell:** Supabase pauses free projects after about a week without use. Open its dashboard and press Restore. Nothing is lost.

**Forgotten password:** Me → Settings → Housemates → Forgot password gives that person a new invite. If Kamil forgets his, run this in the SQL Editor and join again with the code:

```sql
with gone as (select user_id from members where id = 'kamil'),
     code as (update members set user_id = null, invite_code = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)) where id = 'kamil' returning invite_code),
     del as (delete from auth.users where id in (select user_id from gone))
select invite_code from code;
```

## Working on it

```sh
npm install
npm run dev     # http://localhost:3010 with pretend data, no Supabase needed
npm test
```

Sign in to the pretend version as `kamil@example.test`, `chloe@example.test` or `caleb@example.test`, password `chores123`. Add `-- --today=2027-01-07` to jump to another day.

After changing `supabase/setup.sql`, paste the whole file into the SQL Editor again. It updates the functions and keeps all your data.
