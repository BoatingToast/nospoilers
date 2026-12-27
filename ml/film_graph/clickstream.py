"""Turn Wikipedia's monthly clickstream into film behaviour data.

Each row says how many readers moved from one article to another in a month.
Wikimedia removes pairs seen fewer than ten times, so no reader is identifiable.
"""

import gzip
import hashlib
import json
import urllib.request
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import pandas as pd

from .config import CLICKSTREAM, RAW, USER_AGENT


def download(month: str) -> Path:
    target = RAW / "clickstream" / f"clickstream-enwiki-{month}.tsv.gz"
    if not target.exists():
        target.parent.mkdir(parents=True, exist_ok=True)
        partial = target.with_suffix(".part")
        request = urllib.request.Request(CLICKSTREAM.format(month=month), headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(request, timeout=120) as response, partial.open("wb") as out:
            while chunk := response.read(1 << 20):
                out.write(chunk)
        partial.rename(target)
    return target


def parse_line(line: str) -> tuple[str, str, str, int] | None:
    parts = line.rstrip("\n").split("\t")
    if len(parts) != 4 or not parts[3].isdigit():
        return None
    return parts[0], parts[1], parts[2], int(parts[3])


def extract_month(month: str, films: frozenset[str]) -> tuple[pd.DataFrame, pd.DataFrame, dict]:
    """(film, article, direction, clicks) edges and film views for one month.

    The result is cached with a fingerprint of the film list, so adding a month
    or rerunning a build only reads the files that changed.
    """
    digest = hashlib.sha256("\n".join(sorted(films)).encode()).hexdigest()[:12]
    cache = RAW / "clickstream" / f"{month}-{digest}"
    if (cache / "stats.json").exists():
        stats = json.loads((cache / "stats.json").read_text())
        return pd.read_parquet(cache / "edges.parquet"), pd.read_parquet(cache / "views.parquet"), stats

    edges: dict[tuple[str, str, bool], int] = defaultdict(int)
    views: dict[str, int] = defaultdict(int)
    stats = {"month": month, "rows": 0, "malformed": 0}
    with gzip.open(download(month), "rt", encoding="utf-8", errors="replace") as lines:
        for line in lines:
            stats["rows"] += 1
            row = parse_line(line)
            if row is None:
                stats["malformed"] += 1
                continue
            source, target, kind, count = row
            if target in films:
                views[target] += count
            # "other" covers moves made through search or redirects: the reader
            # still chose that article next.
            if kind == "external" or source.startswith("other-") or source == target:
                continue
            if source in films:
                edges[source, target, True] += count
            if target in films:
                edges[target, source, False] += count
    edge_frame = pd.DataFrame(
        ((film, other, out, clicks) for (film, other, out), clicks in edges.items()),
        columns=["article", "other", "outgoing", "clicks"],
    )
    view_frame = pd.DataFrame(views.items(), columns=["article", "views"]).assign(month=month)
    cache.mkdir(parents=True, exist_ok=True)
    edge_frame.to_parquet(cache / "edges.parquet")
    view_frame.to_parquet(cache / "views.parquet")
    (cache / "stats.json").write_text(json.dumps(stats))  # Written last: marks the cache complete.
    return edge_frame, view_frame, stats


def extract(months: list[str], films: set[str], workers: int = 3) -> tuple[pd.DataFrame, pd.DataFrame, dict]:
    """Read every month in its own process and add the results together."""
    names = frozenset(films)
    with ProcessPoolExecutor(min(workers, len(months))) as pool:
        parts = list(pool.map(extract_month, months, [names] * len(months)))
    edges = pd.concat([part[0] for part in parts])
    edges = edges.groupby(["article", "other", "outgoing"], as_index=False, sort=True).clicks.sum()
    return edges, pd.concat([part[1] for part in parts], ignore_index=True), {
        "clickstream_rows": sum(part[2]["rows"] for part in parts),
        "clickstream_malformed": sum(part[2]["malformed"] for part in parts),
        "months": months,
    }
