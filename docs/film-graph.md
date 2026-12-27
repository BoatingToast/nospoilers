# Film graph

A dataset NoSpoilers owns: 40,000 films and how they lead to one another, built
from open data. It needs no API key, and both sources are CC0, so it can be used
in a paid product, published, or licensed.

| Source | What it gives | Licence |
|---|---|---|
| Wikidata | Makers, cast, genre, source, series, setting, dates, and the TMDb ID that joins everything | CC0 |
| Wikipedia clickstream | How many readers moved from one article to another each month | CC0 |

Wikimedia removes clickstream pairs seen fewer than ten times, so no reader can
be identified. TMDb and MovieLens data must never enter this dataset: the first
limits storage, the second is non-commercial.

## Current release

`data/film-graph/manifest.json` holds the version, checksum, and full quality
report. The first release covers September to November 2026: 95 million
clickstream rows, 977 million reader clicks around films, and 962,000 facts.

## Cleaning rules

Nothing is guessed. A bad value is dropped and counted in the manifest.

- An item must be stated to be a film. TMDb files wrestling events and series
  episodes under film IDs, and an early build let hundreds of them in.
- An item needs a release date. Undated ones are mostly unreleased.
- An item with two TMDb IDs is dropped. When two items claim one film, the better
  documented one wins.
- Views use the median month, so one television broadcast cannot distort them.
- A build stops if director, genre, year, or behaviour coverage is too low.

Subject, setting, and period can give a plot away. They may shape links, but are
marked `may_reveal_plot` and must never be shown to members.

## How links are made

| View | Meaning | Weight |
|---|---|---|
| Readers | The same other articles are read around both films | 0.6 |
| Clicks | Readers move directly between the two | 0.3 |
| Facts | Shared makers, source, series, genre, subject | 0.15 |

Each film keeps its 24 strongest links. More did not help. Facts ranked poorly
alone, and learned embeddings were less accurate than this simpler graph.

## Rebuilding each month

A new clickstream month appears early in the following month.

```sh
cd ml
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m unittest discover -s tests
.venv/bin/python -m film_graph.build --months 2026-10 2026-11 2026-12
```

Use the latest three months. Downloads are about 450 MB a month and are cached,
as are Wikidata answers: delete `ml/.data/raw/wikidata` to refresh facts. If the
main download server is slow, fetch the same file from a mirror listed at
dumps.wikimedia.org/mirrors.html into `ml/.data/raw/clickstream`. Commit the two
files in `data/film-graph`. The cleaned tables in `ml/.data/clean` are the full
dataset and stay out of git.
