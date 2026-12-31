"""Long-running, restartable model comparison. Never changes the live model."""
import json
from itertools import combinations

import numpy as np
import pyarrow.parquet as pq

from .blend import CLEAN, differences, evaluate, fit, pairs, targets

OUTPUT = CLEAN.parent / "blend-audit"


def transform(x, variant):
    if variant == "linear":
        return x
    if variant == "no_popularity":
        return x[:, :-1]
    # Fit conjunctions, e.g. shared cast AND genre, on hard negatives.
    interactions = [x[:, i]*x[:, j] for i, j in combinations([0, 1, 2, 6, 10, 13, 14, 15], 2)]
    return np.column_stack([x, *interactions])


def audit():
    OUTPUT.mkdir(exist_ok=True)
    films = pq.read_table(CLEAN / "films.parquet").to_pydict()
    a, b, features = pairs(films)
    truth = targets(films, a, b)
    # Keep every title out of training once per repetition. No test film
    # participates in a training example, on either side of the pair.
    for repeat in range(10):
        fold = np.random.default_rng(1000+repeat).integers(0, 5, len(films["tmdb"]))
        for k in range(5):
            train = (fold[a] != k) & (fold[b] != k)
            test = fold[a] == k
            for variant in ("linear", "no_popularity", "interactions"):
                file = OUTPUT / f"{repeat}-{k}-{variant}.json"
                if file.exists():
                    continue
                x = transform(features, variant)
                rng = np.random.default_rng(1000+repeat*5+k)
                results = []
                for draws in (1, 4, 12):
                    samples = np.vstack([differences(a, truth, x, train, rng) for _ in range(draws)])
                    for penalty in (1, 10, 100, 1000):
                        w = fit(samples, penalty*draws)
                        scores = x @ w.astype(np.float32)
                        non_series = test & ~(features[:, 10:13] > 0).any(axis=1)
                        results.append(dict(draws=draws, penalty=penalty,
                                            recall=evaluate(a, truth, scores, test),
                                            outside_series=evaluate(a, truth, scores, non_series)))
                    del samples
                del x
                tmp = file.with_suffix(".tmp")
                tmp.write_text(json.dumps(results, indent=2))
                tmp.replace(file)
                print(file.name, max(results, key=lambda r: r["recall"]), flush=True)
        summarize()


def summarize():
    rows = {}
    for file in OUTPUT.glob("*.json"):
        if file.name == "summary.json":
            continue
        variant = file.stem.split("-")[-1]
        for result in json.loads(file.read_text()):
            key = f'{variant} draws={result["draws"]} penalty={result["penalty"]}'
            rows.setdefault(key, []).append([result["recall"], result["outside_series"]])
    summary = {key: dict(folds=len(values), mean_recall=np.mean(values, axis=0).tolist(),
                         std=np.std(values, axis=0).tolist()) for key, values in rows.items()}
    (OUTPUT / "summary.json").write_text(json.dumps(summary, indent=2))


if __name__ == "__main__":
    audit()
