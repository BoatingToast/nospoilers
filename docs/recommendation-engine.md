# Recommendation engine and Movie Night

One scorer, `lib/recommender/engine.ts`, sits behind every recommendation
surface: the For You shelves, saved recommendations, rating picks, themes,
hidden gems, friend picks and Movie Night. `services/taste-engine.ts` loads a
member's history, collects candidates from TMDb and calls it.

## How a film is scored for one person

| Signal | Question it answers | Weight |
|---|---|---|
| Connections | Do films they loved lead here on TMDb, in either direction? | 1 |
| Genres | How do they rate its genres compared with their own average? | 0.5 |
| Familiarity | Is it so famous they have surely heard of it? (penalty) | 0.25 |
| Quality | Is it well regarded, trusting small vote counts less? | 0.2 |
| Content | Does it share directors, cast, or themes with loved films? | 0.15 |

Lookalikes of disliked films lose points. Ratings are read on each member's own
scale. Stated preferences and tonight's mood shift the result, and hard
boundaries remove a film. Shelves are then reordered lightly for variety.

**Match %** is a calibrated estimate of the chance the person likes the film.
Around 50% is a coin toss, and most good picks land between 55 and 80. Do not
stretch the numbers to look more impressive.

TMDb keywords can contain spoilers. They are used for scoring and must never be
shown or quoted in a reason.

## Movie Night

1. Collect a shared pool from everyone's loved and saved films.
2. Score **every film for every person** with their own taste model.
3. Group fit is half the average and half the least happy person.
4. Tonight's mood and saved films nudge the order. Films that are the opposite
   of the mood, break someone's boundary, or exceed a limit are held back.
5. The ballot gives slightly more weight to people it has not served yet.

When a live room starts, the ballot is rebuilt for the signed-in members who
actually joined. If that fails, the host's list is used. In voting, Watch is +2,
Maybe +1 and Pass -2. A unanimous Watch wins immediately.

Privacy: a private rating or watchlist is never sent to a friend's planner. A
film seen privately looks like any other boundary. Notes in live rooms name
nobody, because people there may not know each other.

## How it was measured

1,229 test accounts were built from real, anonymous MovieLens rating histories:
520 with five favorites only, 415 with 15 more ratings, 294 with 50 more. Part
of each history was hidden, and the engine was judged on whether it recommended
hidden films the person went on to rate highly. Weights were tuned on one half
of the people. The other half is reported here.

| 591 reporting accounts | Before | After |
|---|---|---|
| Top 8 picks that were hidden favorites | 22.2% | 29.1% |
| Accounts with at least one hit in the top 8 | 71.4% | 78.0% |
| Recommended films they had rated that they liked | 69.5% | 75.0% |

| 57 reporting groups of 2 to 5 | Before | After |
|---|---|---|
| Ballot films each member liked | 15.9% | 21.5% |
| Ballot films two or more members liked | 9.2% | 15.1% |
| Top pick liked, per member | 20.9% | 34.5% |
| Rated ballot films someone disliked | 9.5% | 5.1% |

Limits of this test:

- A film the person never rated counts as a miss, so absolute numbers are low.
  Compare columns, not the values themselves.
- Ratings end in 2018 and the TMDb snapshot in 2024. TMDb's "similar" lists
  were approximated.
- Simply counting TMDb connections scores 29.4% on the first row. The engine
  matches that and does better on films people actually like (75.0% against
  66.8%).
- The reporting groups were checked more than once during development, and 57 is
  a small number, so treat Movie Night gains as a direction, not a precise size.
- MovieLens data is licensed for research and non-commercial use. It is not in
  this repository and does not ship with the product. The rounded weights above
  were informed by it.
