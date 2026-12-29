# Old Mill Chores

A shared chore rota for a household. It works on any phone, with a login each, and splits the work fairly.

- **Home:** what's yours today, and a little house that gets messy when chores run late.
- **Rota:** this week and a draft of the next.
- **Board:** messages, a shopping list and photos.
- **Shop:** spend the coins you earn on outfits and room decorations.
- **Me:** your profile and badges, the chore list and settings. Tap anyone's face to see theirs.

## How it works

Everyone votes on what each chore is worth, and the points are shared out evenly each week. If you do more than your share, you get less later. You can snooze a chore, move it, or ask someone to cover.

It's a plain JavaScript site with no build step, backed by [Supabase](https://supabase.com). Every read and write goes through database functions that check who is signed in, so people only get data for the rooms they share.

## Run it

```sh
npm install
npm run dev     # a local copy with made-up data, no accounts needed
npm test
```

To host your own, run [supabase/setup.sql](supabase/setup.sql) in a new Supabase project, put its URL and publishable key in [site/config.js](site/config.js), and serve the `site` folder. Never put a secret key in this repo.
