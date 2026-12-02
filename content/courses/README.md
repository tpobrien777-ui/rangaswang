# RangaSwang daily courses

These files feed the game at rangaswang.com. Every day is one file in `days/`, named for its date: `days/2026-12-01.json`.
`reserve.json` holds spare holes. The game uses them only if a day's file is missing.

## How a day is played

Three holes, one question each, and **everyone plays the same three holes**. A guess is a shot. Too low lands short of the pin, too high lands long. How close it finishes depends on how far off the guess was:

| Zone | Numbers | Years |
|---|---|---|
| Cup (holed) | within 3% | within a year |
| Green | within 10% | within 3 years |
| Fairway | within 35% | within 10 years |
| Rough | within double or half | within 30 years |
| Water | further off | further off |

The cup is a little forgiving on purpose, like a gimme: a guess that's basically right drops. On the green the game tells players whether they're within 5% (or 2 to 3 years), so the putt is very makeable.

Players keep guessing until they hole out. A hole closes at triple bogey (par + 3).

## Format

```json
{
 "date": "2026-12-01",
 "theme": "Space Race",
 "holes": [ HOLE, HOLE, HOLE ]
}
```

Each HOLE is a question plus its par:

```json
{
 "id": "a7k2m9qx1",
 "par": 4,
 "cat": "geo",
 "q": "How many Earth days does it take Mars to orbit the Sun once?",
 "a": 687,
 "type": "number",
 "unit": "days",
 "fact": "A Martian year is almost twice as long as ours, so you'd be about half your age there.",
 "src": "https://…",
 "by": "owner"
}
```

| Field | Meaning |
|---|---|
| `id` | Unique across **all** of `content/` (these courses and the retired classic questions), never reused. `a` + 8 random lowercase letters or digits. |
| `par` | 3, 4 or 5. See "Setting par" below. |
| `cat` | `history`, `pop`, `geo`, `sports` or `news` |
| `q`, `a`, `type`, `unit`, `src`, `by` | Same as the classic game (see `content/README.md`). |
| `fact` | The payoff line shown after the hole. Make it surprising. |
| `theme` | A short course name, 1 to 3 words ("Space Race", "Money Talks"). It's the course title and tomorrow's teaser. |

## The usual shape of a day

- **Hole 1, par 4: the news hole.** A number from the last day or two of real headlines, with `src`. Days further out can hold an evergreen par 4 here; the morning update swaps in news the day before.
- **Hole 2, par 5: the big one.** The widest range of plausible answers.
- **Hole 3, par 3: the finisher.** Something most people can get close to off the tee, so a hole-in-one is possible.

Pars can vary (a day can be par 11 or 13) when the questions call for it.

## The week has a shape

Like a newspaper crossword, the course gets harder as the week goes on, and the weekly tour leaderboard runs Monday to Sunday:

- **Monday and Tuesday: friendly.** Familiar subjects where most people land on the fairway or green off the tee.
- **Wednesday and Thursday: medium.**
- **Friday and Saturday: tough.** Wider ranges, more surprising answers.
- **Sunday: the major.** A themed course with a big-occasion feel ("The Sunday Major", "Masters of Space").

Give every day a theme that ties at least holes 2 and 3 together, and make it sound fun in a teaser: "Tomorrow: Money Talks".

## Writing rules (these matter more than in the classic game)

- **Guessable from scratch.** Someone who has never heard the fact should be able to reason to a ballpark. "How tall would a stack of a million $1 bills be?" is great. "How many strings on a ukulele?" isn't: you know it or you don't.
- **Room to land in between.** Number answers of 20 or more, so a guess can be short, long, or on the green. Years should be guessable within a few decades.
- **Surprise beats obscurity.** The best holes are the ones where most people miss in the same direction, so the answer and fact land with a "no way."
- **Setting par.** Par 3: most adults get within about 25% (or 10 years) off the tee. Par 4: within about half (or 20 years). Par 5: almost anything goes.
- **One topic per hole.** The same no-repeat rule as the classic game: search all of `content/` (courses and classic) for the key name and number first. Don't reuse a person, team, show, franchise or landmark.
- **U.S. units only.** Answers are whole numbers. Say "to the nearest…" when rounding.
- **Fresh news.** Never the same story two days running.

Check your work with `node tools/validate.mjs` from the repository root.
