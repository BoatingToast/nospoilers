"""Fit a pairwise reranker on noisy, title-free memory fragments and hard negatives."""
import csv
import gzip
import json
import os
import re
from urllib.parse import unquote

import numpy as np
from scipy.optimize import minimize
from scipy.special import expit
import scipy.sparse as sp

from .build import STORE, OUTPUT, encoder, key


def training_examples(docs):
    # Synthetic probes share vocabulary with the corpus. Evaluate real queries separately.
    pages = {row[1].lower(): row[0] for row in docs['sources'] if row[2] == 0}
    targets = {row[0]: i for i, row in enumerate(docs["movies"]) if row[5]}
    rng = np.random.default_rng(939)
    with open(STORE / "wiki.csv", encoding="utf-8-sig") as data:
        for row in csv.DictReader(data):
            page = unquote(row["Wiki Page"].split("/wiki/")[-1]).replace("_", " ").lower()
            movie = pages.get(page)
            if movie not in targets or not row["PlotSummary"]:
                continue
            # Simulate scattered details instead of copying complete sentences.
            text = row["PlotSummary"]
            clues = [word for word in re.findall(r"[a-zA-Z]+", text) if word.islower() and len(word) > 3]
            if len(clues) < 6:
                continue
            positions = sorted(rng.choice(len(clues), min(len(clues), rng.integers(5, 15)), replace=False))
            yield targets[movie], " ".join(clues[i] for i in positions)


def matrices(meta):
    rows, cols, values = [], [], []
    for i, doc in enumerate(meta["movies"]):
        scores = {}
        for term in doc[8]:
            scores[term] = .55
        for term in doc[7]:
            scores[term] = 1.3
        for code in doc[6]:
            term, tf = divmod(code, 16)
            scores[term] = max(scores.get(term, 0), 1.8*tf/(.8 + tf + len(doc[6])/160))
        for term, score in scores.items():
            rows.append(i)
            cols.append(term)
            values.append(score)
    x = sp.csr_matrix((np.asarray(values, np.float32), (rows, cols)), shape=(len(meta['movies']), len(meta['terms'])))
    idf = np.clip(np.log((x.shape[0]+1)/(1+x.getnnz(axis=0))), .5, 6)
    return x.multiply(idf.astype(np.float32)).tocsc(), x.astype(bool).tocsc()


def sample(meta, scenes, limit):
    vocabulary = {term: i for i, term in enumerate(meta["terms"])}
    index, mask = matrices(meta)
    movies = meta["movies"]
    popularity = np.minimum(1, np.log1p([doc[3] for doc in movies])/14)
    counts = np.array([doc[5] for doc in movies])
    starts = np.cumsum(counts)-counts
    embed = encoder()
    queries = list(training_examples(meta))
    rng = np.random.default_rng(908)
    rng.shuffle(queries)
    # Query films in the last fold are held out from the weight fit.
    queries = queries[:limit]
    for start in range(0, len(queries), 32):
        chunk = queries[start:start+32]
        enc = embed([text for _, text in chunk]).astype(np.float32)/127
        sim = enc @ scenes.T
        maximum = np.maximum.reduceat(sim, starts[counts>0], axis=1)
        for i, (target, text) in enumerate(chunk):
            tokens = list({vocabulary[w] for w in key(text).split() if w in vocabulary})
            if not tokens:
                continue
            sparse = index[:, tokens].sum(axis=1).A1 / np.sqrt(len(tokens))
            hits = mask[:, tokens].sum(axis=1).A1 / len(tokens)
            dense = np.zeros_like(sparse)
            dense[counts>0] = maximum[i]
            # Mix extreme negatives from both retrieval paths.
            negative = np.unique(np.r_[np.argpartition(-sparse, 20)[:20], np.argpartition(-dense, 20)[:20]])
            chosen = np.r_[target, negative[negative != target]]
            features = np.stack([sparse[chosen], np.maximum(0,dense[chosen]-.2)*18,
                                 hits[chosen], popularity[chosen]], axis=1)
            yield target, features[0] - features[1:]
        if start % 512 == 0:
            print("training examples", start, flush=True)


def train():
    with gzip.open(OUTPUT / "scenes.gz") as stream:
        meta = json.loads(stream.read(int.from_bytes(stream.read(4), 'little')))
        scenes = np.frombuffer(stream.read(), np.int8).reshape(-1, 384).astype(np.float32)/127
    limit = int(os.getenv("FINDER_TRAIN_LIMIT", "16000"))
    cache = STORE / f'pairs-{len(scenes)}-{limit}.npz'
    if not cache.exists():
        samples = list(sample(meta, scenes, limit))
        np.savez(cache, keys=[m for m, _ in samples], lengths=[len(x) for _, x in samples],
                 differences=np.vstack([x for _, x in samples]))
    data = np.load(cache)
    held = data["keys"] % 5 == 0
    rows = data["differences"]
    fit = rows[~np.repeat(held, data["lengths"])]
    test = rows[np.repeat(held, data["lengths"])]
    groups = np.r_[0, np.cumsum(data["lengths"][held])[:-1]]

    def loss(weights):
        z = fit @ weights
        return np.logaddexp(0, -z).sum()+10*weights@weights, fit.T@(expit(z)-1)+20*weights

    def recall(weights):
        ranks = np.add.reduceat((test @ weights <= 0).astype(int), groups)+1
        return [round(float((ranks<=k).mean()), 4) for k in (1, 6)]

    result = minimize(loss, np.ones(4), jac=True, method="L-BFGS-B", bounds=[(0, None)]*4)
    if not result.success:
        raise ValueError(result.message)
    report = dict(queries=len(held), evaluation=int(held.sum()), frozen=recall([1, 1, 2, 1]),
                  fitted=recall(result.x), weights=result.x.tolist())
    (STORE / "reranker.json").write_text(json.dumps(report, indent=2))
    print(report)


if __name__ == "__main__":
    train()
