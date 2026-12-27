"""Turn reader behaviour and film facts into one film-to-film graph.

Three views of how films relate, strongest first:

  readers  the same other articles are read around both films
  clicks   readers move directly from one film to the other
  facts    shared makers, source, series, genre, or subject

Weights came from the benchmark in docs/film-graph.md. Facts alone rank poorly,
so they mostly serve films with few readers.
"""

from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pandas as pd
import scipy.sparse as sp

BLEND = {"readers": 0.6, "clicks": 0.3, "facts": 0.15}
FLAGS = {"clicks": 1, "readers": 2, "facts": 4}
FACT_WEIGHTS = {
    "director": 1.6, "writer": 1.0, "series": 1.6, "franchise": 1.2, "universe": 1.0,
    "based_on": 1.0, "inspired_by": 0.8, "genre": 1.4, "subject": 1.0, "cast": 0.6,
    "setting": 0.4, "period": 0.6, "composer": 0.5, "cinematographer": 0.5, "editor": 0.3,
    "studio": 0.5, "country": 0.5, "language": 0.5, "award": 0.7, "nomination": 0.7,
}


def click_matrix(films: pd.DataFrame, edges: pd.DataFrame) -> sp.csr_matrix:
    """Direct movement between two films, in either direction."""
    row = pd.Series(np.arange(len(films)), index=films.article)
    used = edges[edges.outgoing & edges.article.isin(row.index) & edges.other.isin(row.index)]
    matrix = sp.csr_matrix(
        (np.log1p(used.clicks.to_numpy(float)), (used.article.map(row), used.other.map(row))),
        shape=(len(films), len(films)),
    )
    return matrix.maximum(matrix.T).tocsr()


def reader_matrix(films: pd.DataFrame, edges: pd.DataFrame, smoothing: float = 0.75) -> sp.csr_matrix:
    """Film x article, weighted by how surprising the link is, not how busy the page is."""
    row = pd.Series(np.arange(len(films)), index=films.article)
    used = edges[edges.article.isin(row.index)].groupby(["article", "other"], as_index=False).clicks.sum()
    # An article seen around one film cannot connect it to another.
    used = used[used.other.map(used.other.value_counts()) >= 2]
    codes, names = pd.factorize(used.other, sort=True)
    counts = sp.csr_matrix(
        (np.log1p(used.clicks.to_numpy(float)), (used.article.map(row), codes)), shape=(len(films), len(names)),
    ).tocoo()
    rows = np.asarray(counts.sum(axis=1)).ravel()
    columns = np.asarray(counts.sum(axis=0)).ravel() ** smoothing
    surprise = np.log(counts.data * columns.sum() / (rows[counts.row] * columns[counts.col]))
    keep = surprise > 0
    return sp.csr_matrix((surprise[keep], (counts.row[keep], counts.col[keep])), shape=counts.shape)


def fact_matrix(films: pd.DataFrame, facts: pd.DataFrame) -> sp.csr_matrix:
    """Film x fact, where a rare shared fact counts for more than a common one."""
    row = pd.Series(np.arange(len(films)), index=films.qid)
    used = facts[facts.property.isin(FACT_WEIGHTS) & facts.qid.isin(row.index)]
    key = used.property + ":" + used.value
    count = key.map(key.value_counts())
    used, key, count = used[count >= 2], key[count >= 2], count[count >= 2]
    codes, names = pd.factorize(key, sort=True)
    weight = used.property.map(FACT_WEIGHTS).to_numpy(float) * np.log(len(films) / count.to_numpy(float))
    return sp.csr_matrix((weight, (used.qid.map(row), codes)), shape=(len(films), len(names)))


def strongest(matrix: sp.csr_matrix, keep: int, offset: int = 0) -> sp.csr_matrix:
    """Keep each row's largest values, ignoring the film itself. Ties break by column."""
    rows, columns, values = [], [], []
    for index in range(matrix.shape[0]):
        start, end = matrix.indptr[index], matrix.indptr[index + 1]
        value, column = matrix.data[start:end], matrix.indices[start:end]
        other = (column != index + offset) & (value > 0)
        value, column = value[other], column[other]
        order = np.lexsort((column, -value))[:keep]
        rows.append(np.full(len(order), index))
        columns.append(column[order])
        values.append(value[order])
    return sp.csr_matrix(
        (np.concatenate(values), (np.concatenate(rows), np.concatenate(columns))), shape=matrix.shape,
    )


def similarity(features: sp.csr_matrix, keep: int, chunk: int = 1500) -> sp.csr_matrix:
    """Cosine similarity between films, computed in slices to bound memory."""
    norm = np.sqrt(np.asarray(features.multiply(features).sum(axis=1)).ravel())
    unit = (sp.diags(1 / np.maximum(norm, 1e-9)) @ features).tocsr().astype(np.float32)
    other = unit.T.tocsr()
    return sp.vstack([
        strongest((unit[start : start + chunk] @ other).tocsr(), keep, start)
        for start in range(0, unit.shape[0], chunk)
    ]).tocsr()


def relative(matrix: sp.csr_matrix) -> sp.csr_matrix:
    """Scale each film's links so its strongest is 1."""
    top = np.asarray(matrix.max(axis=1).todense()).ravel()
    return (sp.diags(1 / np.maximum(top, 1e-9)) @ matrix).tocsr()


def build(films: pd.DataFrame, edges: pd.DataFrame, facts: pd.DataFrame, keep: int = 24, wide: int = 60) -> dict:
    """Blend the views and keep `keep` neighbours per film, as dense arrays.

    Returns neighbour rows, weights from 0 to 255, and flags naming the views
    that support each link. Unused slots have weight 0.
    """
    # Threads are enough: the sparse products release the interpreter lock.
    with ThreadPoolExecutor(2) as pool:
        readers = pool.submit(similarity, reader_matrix(films, edges), wide)
        shared = pool.submit(similarity, fact_matrix(films, facts), wide)
        views = {
            "clicks": relative(strongest(click_matrix(films, edges), 80)),
            "readers": relative(readers.result()),
            "facts": relative(shared.result()),
        }
    blended = strongest(sum(view * BLEND[name] for name, view in views.items()).tocsr(), keep)
    scale = float(blended.data.max())
    neighbours = np.zeros((len(films), keep), np.uint16)
    weights = np.zeros((len(films), keep), np.uint8)
    flags = np.zeros((len(films), keep), np.uint8)
    lookup = {name: view.tolil().rows for name, view in views.items()}
    for index in range(len(films)):
        start, end = blended.indptr[index], blended.indptr[index + 1]
        order = np.lexsort((blended.indices[start:end], -blended.data[start:end]))
        column = blended.indices[start:end][order]
        neighbours[index, : len(column)] = column
        weights[index, : len(column)] = np.maximum(1, np.round(blended.data[start:end][order] / scale * 255))
        for name, bit in FLAGS.items():
            flags[index, : len(column)] |= (np.isin(column, lookup[name][index]) * bit).astype(np.uint8)
    return {"neighbours": neighbours, "weights": weights, "flags": flags, "scale": scale}
