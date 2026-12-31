"""Refresh missing plot sections for popular catalog films, one request at a time."""
import argparse
import gzip
import json
import re
import time
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

import pyarrow.parquet as pq

from film_graph.config import CLEAN, USER_AGENT

FOLDER = CLEAN.parent / "finder"
CACHE = FOLDER / "wikipedia"


def fetch(article):
    query = urlencode(dict(action="query", format="json", formatversion=2, titles=article,
                           prop="extracts|info", explaintext=1, exsectionformat="wiki", redirects=1,
                           maxlag=5))
    request = Request("https://en.wikipedia.org/w/api.php?" + query,
                      headers={"User-Agent": USER_AGENT, "Accept-Encoding": "gzip"})
    with urlopen(request, timeout=25) as response:
        raw = response.read(4000000)
        if response.headers.get("Content-Encoding") == "gzip":
            raw = gzip.decompress(raw)
    body = json.loads(raw)
    if "error" in body:
        raise ValueError(body["error"]["code"])
    page = body["query"]["pages"][0]
    sections = re.split(r"(?m)^==\s*([^=\n]+?)\s*==\s*$", page.get("extract", ""))
    for heading, text in zip(sections[1::2], sections[2::2]):
        if heading.strip().lower() in {"plot", "synopsis", "plot summary", "premise", "story", "plot synopsis"}:
            return dict(page=page["title"], revision=page["lastrevid"], plot=text.strip()[:16000])
    return {}


def refresh(limit):
    CACHE.mkdir(exist_ok=True, parents=True)
    films = pq.read_table(CLEAN / "films.parquet").to_pylist()
    films.sort(key=lambda film: -film["views"])
    count = failures = 0
    if limit <= 0:
        return
    for film in films:
        file = CACHE / f'{film["tmdb"]}.json'
        if file.exists() or film["year"] > 2026:
            continue
        try:
            result = fetch(film["article"])
            tmp = file.with_suffix(".tmp")
            tmp.write_text(json.dumps(result))
            tmp.replace(file)
            print(film["tmdb"], len(result.get("plot", "")), flush=True)
            failures = 0
        except (OSError, ValueError, KeyError) as exc:
            failures += 1
            print(type(exc).__name__, getattr(exc, "code", ""), flush=True)
            if isinstance(exc, HTTPError) and exc.code in (401, 403):
                break
            if failures >= 5:
                break
            retry = exc.headers.get("Retry-After", "") if isinstance(exc, HTTPError) else ""
            time.sleep(max(60, int(retry) if retry.isnumeric() else 60))
        count += 1
        if count >= limit:
            break
        time.sleep(10)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=5000)
    refresh(parser.parse_args().limit)
