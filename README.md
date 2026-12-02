# RangaSwang

Play at **https://rangaswang.com**

Daily trivia golf. Three holes, one question each, and everyone plays the same course. Your guess is your shot: too low lands short of the pin, too high flies long, and the closer you are, the closer it finishes. Keep swinging until you hole out. A new course opens every day at midnight.

## What's where

| Path | What it is |
|---|---|
| `index.html`, `js/` | The game (`js/scene.js` draws the course and Rusty, `js/game.js` runs everything else) |
| `config.js` | Site settings: web address, launch date, Supabase keys, GitHub repo |
| `content/courses/days/` | One course per day: a theme and three holes. See `content/courses/README.md` |
| `content/courses/reserve.json` | Spare holes, used only if a day has no course |
| `studio/` | The Question Studio, a private editor for the courses |
| `supabase/next.sql` | Creates the live stats tables: leaderboards, weekly tour, crowd charts, clubhouses. Safe to run again |
| `classic/` | The original game (a new question every shot), kept playable at `/classic/` |
| `content/days/`, `content/reserve.json`, `supabase/setup.sql` | The classic game's questions and stats. Retired: nothing new is added |
| `next/` | Redirects old `/next/` links to the main page |
| `assets/` | Link preview image and app icons |
| `tools/validate.mjs` | Checks every content file: `node tools/validate.mjs` |

## Editing courses

Any of these works. Edits go live about a minute after saving.

1. **Question Studio:** open `/studio/` on the site. The first time, it walks you through making a GitHub access key.
2. **GitHub:** open a file in `content/courses/days/` on github.com, click the pencil, edit, then commit.
3. **Ask Claude.**

Each morning a scheduled Claude task writes tomorrow's news hole, keeps about ten days of courses ready, checks them, and saves them here. It never changes or removes a question you wrote or edited (those carry `"by": "owner"`).

## What players get

- **Same three holes for everyone,** with a challenge link in the share text so friends can try to beat your round.
- **After each hole:** the answer, a payoff fact, and a chart of where everyone's tee shots landed.
- **Streaks** with mulligans (one earned every 7 days in a row; it covers a missed day) and new outfits for Rusty at 3, 7, 14, 30, 50 and 100 days.
- **Handicap:** the average of your best rounds against par from your last 20, like a real handicap index, with a chart over time. Classic rounds count too.
- **Leaderboards:** today's, the weekly tour (Monday to Sunday; a skipped day counts as 3 over), and **clubhouses**: private leaderboards for a group chat, joined through an invite link.
- **A daily reminder** that adds a repeating event to the player's calendar, plus "Add to home screen."

## Live stats

When `supabaseUrl` and `supabaseKey` are set in `config.js` and `supabase/next.sql` has been run, the game records each guess and finished round. Players are identified only by a random code made by their browser.

- How it's doing: Supabase → SQL Editor → `select * from next_daily_activity;`
- Pull a name off the leaderboards: Table Editor → `next_rounds` → set `hidden` to true. Rude names are hidden automatically.

If Supabase is down or not set up, the game still works; it just skips the boards and charts.

## Hosting

The site is static files served by GitHub Pages. Players' rounds, streaks and handicaps are saved in their own browsers.

Before running ads, move hosting to Cloudflare Pages or Netlify (both free, and both allow commercial sites). Connect the same repository and point the domain at the new host. Nothing in the game needs to change.
