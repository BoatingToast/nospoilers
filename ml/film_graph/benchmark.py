"""Prepare real viewing histories for scripts/eval-recommender.ts.

    python -m film_graph.benchmark --movielens path/to/ml-32m --out people.ndjson

MovieLens is licensed for research, not commercial use. It is read here only to
measure the engine. Keep its files, and this output, out of the repository, and
never use them to fit anything that ships.
"""

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd


def sample(sizes: pd.DataFrame, dev: int, test: int, since: float, seed: int = 2026) -> dict[int, str]:
    """Choose recent, active people. The two groups never overlap."""
    active = sizes[sizes["size"].between(40, 1000) & (sizes["last"] > since)]
    people = np.sort(active.index.to_numpy()).copy()
    np.random.default_rng(seed).shuffle(people)
    return {int(person): "dev" if place < dev else "test" for place, person in enumerate(people[: dev + test])}


def histories(ratings: pd.DataFrame, groups: dict[int, str]):
    """One record per person, oldest rating first, on the app's 1-100 scale."""
    chosen = ratings[ratings.userId.isin(groups)].sort_values(["userId", "timestamp", "movieId"])
    chosen = chosen.drop_duplicates(["userId", "tmdb"])
    for person, rows in chosen.groupby("userId"):
        yield {
            "group": groups[int(person)],
            "ratings": [[int(film), int(round(score * 20))] for film, score in zip(rows.tmdb, rows.rating)],
        }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--movielens", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--dev", type=int, default=1500)
    parser.add_argument("--test", type=int, default=3000)
    parser.add_argument("--since", default="2018-06-01", help="only people active after this day")
    options = parser.parse_args()

    links = pd.read_csv(options.movielens / "links.csv").dropna(subset=["tmdbId"]).set_index("movieId").tmdbId.astype(int)
    ratings = pd.read_csv(options.movielens / "ratings.csv")
    ratings["tmdb"] = ratings.movieId.map(links)
    ratings = ratings.dropna(subset=["tmdb"])
    sizes = ratings.groupby("userId").timestamp.agg(size="size", last="max")
    groups = sample(sizes, options.dev, options.test, pd.Timestamp(options.since).timestamp())
    with options.out.open("w") as out:
        # How widely rated each film is, from people outside both groups.
        fame = ratings[~ratings.userId.isin(groups)].tmdb.astype(int).value_counts()
        out.write(json.dumps({"fame": [[int(film), int(count)] for film, count in fame.items()]}) + "\n")
        for person in histories(ratings, groups):
            out.write(json.dumps(person) + "\n")


if __name__ == "__main__":
    main()
