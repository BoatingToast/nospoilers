"""Build, check, and export the film graph.

    python -m film_graph.build --months 2026-09 2026-10 2026-11
"""

import argparse
import gzip
import hashlib
import json

import numpy as np
import pandas as pd

from . import clean, clickstream, graph, wikidata
from .config import ARTIFACT, CLEAN, LICENCES, PROPERTIES

FORMAT = 1
MAX_FILMS = 40_000  # Neighbours are stored as 16-bit rows, so stay below 65,536.
CANDIDATES = 60_000  # Films whose facts are fetched, most viewed first.


def export(films: pd.DataFrame, built: dict, quality: dict, months: list[str]) -> dict:
    """Write one compressed binary and a manifest that describes and signs it."""
    payload = b"".join([
        films.tmdb.to_numpy("<u4").tobytes(),
        built["neighbours"].astype("<u2").tobytes(),
        built["weights"].tobytes(),
        built["flags"].tobytes(),
    ])
    manifest = {
        "format": FORMAT,
        "version": f"{months[-1]}-{hashlib.sha256(payload).hexdigest()[:8]}",
        "films": len(films),
        "neighbours": built["neighbours"].shape[1],
        "scale": round(built["scale"], 6),
        "sha256": hashlib.sha256(payload).hexdigest(),
        "sources": LICENCES,
        "quality": quality,
    }
    ARTIFACT.mkdir(parents=True, exist_ok=True)
    # A fixed timestamp keeps identical builds byte-for-byte identical.
    (ARTIFACT / "graph.bin.gz").write_bytes(gzip.compress(payload, 9, mtime=0))
    (ARTIFACT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--months", nargs="+", required=True, help="clickstream months, oldest first")
    months = sorted(parser.parse_args().months)

    print("1/5 film index", flush=True)
    index = wikidata.fetch_index()
    print("2/5 reader behaviour", flush=True)
    edges, views, read = clickstream.extract(months, set(index.article))
    popular = views.groupby("article").views.sum()
    known, identity = clean.resolve(index)
    known["order"] = known.article.map(popular).fillna(0)
    known = known.sort_values(["order", "qid"], ascending=[False, True]).head(CANDIDATES)
    print("3/5 film facts", flush=True)
    facts = wikidata.fetch_facts(list(known.qid))

    print("4/5 cleaning and quality checks", flush=True)
    films, facts, notes = clean.assemble(index[index.qid.isin(set(known.qid))], facts, views)
    films = films.sort_values(["views", "qid"], ascending=[False, True]).head(MAX_FILMS)
    films = films.sort_values("tmdb").reset_index(drop=True)
    facts = facts[facts.qid.isin(set(films.qid))].reset_index(drop=True)
    edges = edges[edges.article.isin(set(films.article))].reset_index(drop=True)
    quality = clean.report(films, facts, edges, {**notes, **identity, **read})
    problems = clean.check(quality)
    if problems:
        raise SystemExit("Build rejected:\n  " + "\n  ".join(problems))

    print("5/5 graph", flush=True)
    built = graph.build(films, edges, facts)
    quality["linked_films"] = round(float((built["weights"][:, 0] > 0).mean()), 4)
    CLEAN.mkdir(parents=True, exist_ok=True)
    films.to_parquet(CLEAN / "films.parquet")
    edges.to_parquet(CLEAN / "behaviour.parquet")
    reveals = {name for name, hidden in PROPERTIES.values() if hidden}
    facts.assign(may_reveal_plot=facts.property.isin(reveals)).to_parquet(CLEAN / "facts.parquet")
    manifest = export(films, built, quality, months)
    print(json.dumps({key: value for key, value in manifest.items() if key != "sources"}, indent=2))


if __name__ == "__main__":
    main()
