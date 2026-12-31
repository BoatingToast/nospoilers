"""Learn plot-free film affinities from aggregate navigation, with film-disjoint evaluation."""
import gzip
import json
from collections import defaultdict

import numpy as np
import pyarrow.parquet as pq
import scipy.sparse as sp
from scipy.optimize import minimize
from scipy.special import expit

from .config import CLEAN, ARTIFACT

FIELDS = ["director", "writer", "cast", "composer", "cinematographer", "editor",
          "genre", "studio", "language", "country", "series", "franchise", "universe"]


def pairs(films):
    index = {qid: i for i, qid in enumerate(films["qid"])}
    groups = defaultdict(list)
    facts = pq.read_table(CLEAN / "facts.parquet", columns=["qid", "property", "value"]).to_pydict()
    for qid, prop, value in zip(*facts.values()):
        if prop in FIELDS:
            groups[prop].append((index[qid], value))
    matrices = []
    n = len(index)
    for prop in FIELDS:
        codes = {}
        rows, cols = [], []
        for row, val in groups[prop]:
            rows.append(row)
            cols.append(codes.setdefault(val, len(codes)))
        matrix = sp.csr_matrix((np.ones(len(rows), np.float32), (rows, cols)), shape=(n, len(codes)))
        matrix.data.fill(1)
        freq = matrix.sum(axis=0).A1
        matrices.append(matrix.multiply(np.log(n / freq)).tocsr())
    # Retrieve candidates via rare shared credits or genres, then measure every field.
    index_matrix = sp.hstack(matrices, format="csr")
    rare = index_matrix[:, index_matrix.getnnz(axis=0) <= 1200]
    blocks = []
    for start in range(0, n, 500):
        scores = (rare[start:start+500] @ rare.T).toarray()
        scores[np.arange(len(scores)), start + np.arange(len(scores))] = 0
        best = np.argpartition(-scores, 96, axis=1)[:, :96]
        row, col = np.nonzero(np.take_along_axis(scores, best, axis=1))
        blocks.append((row + start, best[row, col]))
    a, b = map(np.concatenate, zip(*blocks))
    features = []
    for matrix in matrices:
        overlap = matrix[a].multiply(matrix[b]).sum(axis=1).A1
        features.append(np.sqrt(overlap))
    year = np.asarray(films["year"])
    minutes = np.array(films["minutes"], float)
    features.extend([np.exp(-abs(year[a]-year[b])/tau) for tau in (2, 15)])
    features.append(np.nan_to_num(np.exp(-abs(minutes[a]-minutes[b])/30)))
    features.append(np.minimum(1, np.log1p(np.asarray(films["views"])[b])/14))
    return a, b, np.column_stack(features).astype(np.float32)


def targets(films, a, b):
    index = {name: i for i, name in enumerate(films["article"])}
    n = len(index)
    edges = pq.read_table(CLEAN / "behaviour.parquet", filters=[("outgoing", "=", True)],
                          columns=["article", "other"]).to_pydict()
    keys = [index[x]*n + index[y] for x, y in zip(*edges.values()) if x in index and y in index]
    return np.isin(a*n+b, keys) | np.isin(b*n+a, keys)


def fit(x, penalty):
    # Condition on the source film. Pair each observed connection with a
    # competing title retrieved for that same film (hard negative sampling).
    def objective(w):
        z = x @ w
        loss = np.logaddexp(0, -z).sum() + penalty * (w @ w)
        return loss, x.T @ (expit(z)-1) + 2*penalty*w
    result = minimize(objective, np.zeros(x.shape[1]), jac=True, method="L-BFGS-B",
                      bounds=[(0, None)]*x.shape[1])
    if not result.success:
        raise RuntimeError(result.message)
    return result.x


def differences(a, y, features, mask, rng):
    positive = np.flatnonzero(mask & y)
    negative = np.flatnonzero(mask & ~y)
    starts = np.searchsorted(a[negative], a[positive])
    ends = np.searchsorted(a[negative], a[positive], side="right")
    ok = ends > starts
    rivals = negative[rng.integers(starts[ok], ends[ok])]
    return (features[positive[ok]] - features[rivals]).astype(float)


def evaluate(a, y, scores, mask):
    rows = a[mask]
    truth = y[mask]
    order = np.lexsort((-scores[mask], rows))
    starts = np.flatnonzero(np.diff(rows, prepend=-1))
    sizes = np.diff(np.append(starts, len(rows)))
    hits = truth[order] & (np.arange(len(rows)) - np.repeat(starts, sizes) < 10)
    relevant = np.add.reduceat(truth, starts)
    return round(float(np.mean((np.add.reduceat(hits, starts)/np.maximum(1, relevant))[relevant>0])), 5)


def build():
    films = pq.read_table(CLEAN / "films.parquet").to_pydict()
    a, b, x = pairs(films)
    y = targets(films, a, b)
    rng = np.random.default_rng(42)
    fold = rng.integers(0, 5, len(films["tmdb"]))
    train = (fold[a] != 0) & (fold[b] != 0)
    test = fold[a] == 0
    weights = fit(differences(a, y, x, train, rng), 100)
    report = dict(candidates=len(a), positives=int(y.sum()), test_sources=int(len(np.unique(a[test & y]))),
                  baseline=evaluate(a, y, (x[:, :len(FIELDS)]**2).sum(axis=1), test),
                  learned=evaluate(a, y, x @ weights, test))
    print(report, flush=True)
    weights = fit(differences(a, y, x, np.ones(len(y), bool), rng), 100)
    scores = x @ weights
    masks = (x[:, :len(FIELDS)] > 0).astype(np.int32) @ (1 << np.arange(len(FIELDS)))
    order = np.lexsort((b, -scores, a))
    offsets = np.searchsorted(a, np.arange(len(films["tmdb"])+1))
    # Retain only plot-safe identifiers for cross-checking both sides at request time.
    by_film = defaultdict(list)
    facts = pq.read_table(CLEAN / "facts.parquet", columns=["qid", "property", "value"]).to_pydict()
    for qid, prop, value in zip(*facts.values()):
        if prop in FIELDS:
            by_film[qid].append(int(value[1:]) * 16 + FIELDS.index(prop))
    rows = []
    for i, movie in enumerate(films["tmdb"]):
        top = order[offsets[i]:min(offsets[i]+48, offsets[i+1])]
        links = np.column_stack((b[top], np.round(scores[top]*100).astype(int), masks[top])).ravel().tolist()
        rows.append([movie, films["title"][i], films["year"][i], films["minutes"][i], films["views"][i], links, sorted(set(by_film[films["qid"][i]]))])
    with gzip.GzipFile(ARTIFACT / "blend.json.gz", "wb", mtime=0) as out:
        out.write(json.dumps(rows, separators=(",", ":"), ensure_ascii=False).encode())
    print(weights)


if __name__ == "__main__":
    build()
