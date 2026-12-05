# Light Before Dark

A daily maze game for Reddit, built on Devvit with Phaser 3, Hono and Redis.

You are a mouse in the middle of a dark maze. Get out before the sun sets. The
sky over the maze is the clock: the sun sinks toward the mountain while you
search, and how far it has gone when you get out decides your stars.

| Time out     | Stars | What the sky shows                         |
| ------------ | ----- | ------------------------------------------ |
| under 1:00   | 3     | Sun still above the mountain               |
| 1:00 to 2:00 | 2     | Sun half set behind the ridge              |
| 2:00 to 3:00 | 1     | No sun, just the last light over the ridge |
| 3:00         | 0     | Night. The run is over                     |

One try per day, like Wordle. The clock is kept on the server, so leaving and
coming back does not stop the sun.

## Puzzle types

A new maze is posted every day at about 7:30 AM US Eastern. The type depends on
the day of the week:

| Day       | Type         | Size  | Rules                                                                            |
| --------- | ------------ | ----- | -------------------------------------------------------------------------------- |
| Monday    | Lantern Glow | 9x9   | Light reaches two steps around you                                               |
| Tuesday   | Long Hall    | 9x9   | You see down each hall to the end wall, not the side passages                    |
| Wednesday | Crosswise    | 9x9   | Facing up/down shows all walls that run across; left/right shows the rest        |
| Thursday  | Whiskers     | 9x9   | You only feel walls beside you, but they stay on your map                        |
| Friday    | The Cat      | 9x9   | Long Hall vision plus a cat that chases you when it sees you                     |
| Saturday  | The Owl      | 9x9   | The owl's gaze sweeps line by line, showing walls. Move in it and you are caught |
| Sunday    | Long Night   | 11x11 | Small lantern, a cat and an owl                                                  |

Getting caught sends you back to the middle. The clock keeps running.

Tune everything in `src/shared/modes.ts` (types, sizes, loops) and
`src/shared/scoring.ts` (star times, nightfall).

## How the daily post works

- `devvit.json` runs the `daily-post` task at 11:30 and 12:30 UTC. One of those
  is 7:30 AM Eastern depending on daylight saving, and only that one posts
  (`POST_HOUR_EASTERN` in `src/server/core/puzzles.ts`).
- Each maze is generated from a seed of the date and saved in Redis, so every
  player gets the same maze and the server can check runs.
- Installing the app posts today's maze right away.
- Mod menu items: "post today's maze" (if the scheduler missed it) and "post a
  test maze", which lets you try any type in its own post. Test posts have their
  own leaderboard and do not count toward streaks.

## Fair play

The client sends its move log when you finish. The server replays it against the
maze, rejects paths through walls, and uses its own start time for the clock
(with a few seconds of slack for network delay).

## Commands

- `npm run dev`: playtest on your dev subreddit
- `npm run build`: build client and server
- `npm run test:unit`: maze, vision, cat, owl, scoring and date tests
- `npm run test:types` / `npm run lint`
- `npm run deploy` / `npm run launch`
