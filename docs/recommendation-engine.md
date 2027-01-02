# Recommendation engine and Movie Night

One scorer, `lib/recommender/engine.ts`, sits behind every recommendation
surface: the For You shelves, saved recommendations, rating picks, themes,
hidden gems, friend picks and Movie Night. `services/taste-engine.ts` loads a
member's history, collects candidates from TMDb and calls it.

## How a film is scored for one person

| Signal | Question it answers | Weight |
|---|---|---|
| Connections | Do films they loved lead here on TMDb, in either direction? | 1 |
| Readers | What does our own [film graph](film-graph.md) add to that? | 1 |
| Genres | How do they rate its genres compared with their own average? | 1 |
| Quality | Is it well regarded, trusting small vote counts less? | 0.2 |
| Content | Does it share directors, cast, or themes with loved films? | 0.15 |
| Familiarity | Is it widely known? (small bonus) | 0.07 |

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
After everyone finishes, equal top vote scores trigger a private runoff.
Group fit and then ballot position determine the top two seeds. Each member
gets one locked choice. An even split goes to the first seed.

Privacy: a private rating or watchlist is never sent to a friend's planner. A
film seen privately looks like any other boundary. Notes in live rooms name
nobody, because people there may not know each other.

## How it learns

1. Every film sent to a member is recorded with its place and the signals that
   ranked it (`RecommendationExposure`). The browser confirms which were on
   screen for a second. The rest are deleted.
2. Each night, films seen at least three days ago are joined to what the member
   did next. A save, like, or high rating counts fully, opening the film counts a
   little, and ignoring it is faint evidence against it.
3. A Bayesian model estimates a correction to each signal, starting from no
   change. It accounts for position, so first place earns no credit by itself.
4. It is used only if it predicts the newest outcomes better than the shipped
   weights do. A later run that fails switches it off.
5. One member in ten always keeps the shipped ranking. `/admin/learning` compares
   the two groups.

Training needs 400 outcomes from 25 members, 60 of them positive. Until then the
shipped ranking is used unchanged. Members who turn usage analytics off, or whose
browser sends a privacy signal, are never recorded.

## The December 27 rebuild, measured

The production scoring code replayed the histories of 3,000 people who played no
part in tuning. Accuracy is NDCG@10. Discovery is the same, but finding a
little-known favourite earns more than finding a famous one. Ranges are 95%.

| Ratings known | Accuracy | Change | Discovery | Change |
|---|---|---|---|---|
| 5 | 0.322 to 0.356 | +10.6% (±1.0) | 0.071 to 0.077 | +7.6% (±1.4) |
| 20 | 0.331 to 0.362 | +9.6% (±1.1) | 0.079 to 0.084 | +5.8% (±1.7) |
| 50 | 0.327 to 0.351 | +7.5% (±1.2) | 0.074 to 0.077 | +3.6% (±1.9) |

- Most of the accuracy gain comes from the new weights, above all no longer
  penalising well-known films. The film graph itself adds 1.3% to 4.5% discovery
  and does not clearly change accuracy.
- Among picks people had rated, the share they liked fell slightly, by about half
  a point. Fewer distinct films are recommended across everyone (2,809 to 1,810
  with 20 ratings).
- MovieLens members rate famous films more often, so this test favours them. The
  familiarity bonus was set below its best-scoring value for that reason.
- TMDb's "similar" lists, stated preferences, moods, and shelf variety were not
  part of this test. Movie Night uses the same engine but was not measured again.
- This is a replay, not proof that members are happier. Only the live comparison
  in `/admin/learning` can show that.

To repeat it, see `ml/film_graph/benchmark.py` and `scripts/eval-recommender.ts`.

## How the first version was measured (December 26)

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


## Lumi and daily Radar

Lumi retrieves candidates from the film graph, evidence neighbors, active saved recommendations,
genre listings and trending movies. Round-robin selection gives each source a chance before
hydrating up to 24 candidates. Watchlist searches instead rank the full eligible queue and
enrich the best 12. Both passes use the same shared member scorer, plus Taste Lab evidence,
current constraints and saved Lumi preferences. A missing runtime fails the final runtime
check. The shortlist uses the same diversity pass as the saved shelf.

The shared scorer bounds saved preference adjustments at ±0.85. A new More like this or
Less like this vote supplies genre evidence and a TMDb connection anchor. A personal
rating still takes priority. Filmmaker reporting has its own opt-in and is never a source
of an individual's ranking. These are changes to the ranking pipeline, not a new benchmark
result. The historical replay metrics above describe their original configurations.

Members may save up to three structured searches. The authenticated Vercel job
`/api/cron/lumi-radar` runs at 09:00 UTC with `CRON_SECRET`. Discover also supports
a manual check when due. Results and in-app alerts commit atomically, with a maximum
of three new matches per rule per run and a rolling 350-film history. Pausing keeps
the rule. Deleting removes it. Recommendation alerts follow notification preferences.
