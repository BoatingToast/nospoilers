"""Extract film facts from Wikidata. Every batch is cached, so a run resumes."""

import csv
import hashlib
import http.client
import io
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import unquote

import pandas as pd

from .config import PROPERTIES, RAW, SPARQL, USER_AGENT

ENTITY = "http://www.wikidata.org/entity/"
CACHE = RAW / "wikidata"
WORKERS = 4  # The public endpoint allows five parallel queries per client.


def _read(request: urllib.request.Request, deadline: float = 75) -> str:
    """Read a response under one overall deadline; a socket timeout alone lets a trickle hang."""
    started = time.monotonic()
    chunks = []
    with urllib.request.urlopen(request, timeout=65) as response:
        while chunk := response.read1(1 << 16):
            chunks.append(chunk)
            if time.monotonic() - started > deadline:
                raise TimeoutError("response exceeded its deadline")
    return b"".join(chunks).decode("utf-8")


def query(sparql: str, attempts: int = 6) -> list[dict]:
    """Run one query, honouring the endpoint's back-off instructions."""
    CACHE.mkdir(parents=True, exist_ok=True)
    cached = CACHE / f"{hashlib.sha256(sparql.encode()).hexdigest()[:24]}.csv"
    if cached.exists():
        return list(csv.DictReader(io.StringIO(cached.read_text(encoding="utf-8"))))
    body = urllib.parse.urlencode({"query": sparql}).encode()
    for attempt in range(attempts):
        request = urllib.request.Request(SPARQL, body, {"Accept": "text/csv", "User-Agent": USER_AGENT})
        try:
            text = _read(request)
            # A query that times out midway returns 200 with a Java stack trace.
            if "java.util.concurrent" in text or "TimeoutException" in text:
                raise TimeoutError("query timed out on the server")
            temporary = cached.with_suffix(".part")
            temporary.write_text(text, encoding="utf-8")
            temporary.rename(cached)
            return list(csv.DictReader(io.StringIO(text)))
        except (http.client.HTTPException, OSError) as error:
            if attempt == attempts - 1:
                raise
            wait = getattr(error, "headers", None) and error.headers.get("Retry-After")
            time.sleep(min(120, int(wait) if wait and wait.isdigit() else 3 * 2**attempt))
    raise RuntimeError("unreachable")


def _batches(items: list[str], size: int):
    for start in range(0, len(items), size):
        yield items[start : start + size]


def _parallel(queries: list[str], label: str) -> list[dict]:
    rows: list[dict] = []
    with ThreadPoolExecutor(WORKERS) as pool:
        for index, result in enumerate(pool.map(query, queries), 1):
            rows.extend(result)
            if index % 25 == 0 or index == len(queries):
                print(f"  {label}: {index}/{len(queries)} batches, {len(rows):,} rows", flush=True)
    return rows


def fetch_index() -> pd.DataFrame:
    """Every item with a TMDb film ID and an English Wikipedia article."""
    # Split by the last digit of the ID so no single query nears the time limit.
    rows = _parallel([
        f"""SELECT ?f ?tmdb ?article ?links WHERE {{
          ?f wdt:P4947 ?tmdb ; wikibase:sitelinks ?links .
          FILTER(STRENDS(?tmdb, "{digit}"))
          ?article schema:about ?f ; schema:isPartOf <https://en.wikipedia.org/> .
        }}""" for digit in range(10)
    ], "index")
    frame = pd.DataFrame(rows)
    return pd.DataFrame({
        "qid": frame.f.str.removeprefix(ENTITY),
        "tmdb": frame.tmdb,
        "article": frame.article.str.removeprefix("https://en.wikipedia.org/wiki/").map(unquote),
        "sitelinks": frame.links.astype(int),
    })


def fetch_facts(qids: list[str]) -> pd.DataFrame:
    """Long table of (film, property, value). Values are QIDs or literals.

    Films are requested in the order given, so pass the most viewed first.
    """
    properties = " ".join(f"wdt:{code}" for code in PROPERTIES)
    rows = _parallel([
        f"SELECT ?f ?p ?o WHERE {{ VALUES ?f {{ {' '.join('wd:' + q for q in batch)} }} "
        f"VALUES ?p {{ {properties} }} ?f ?p ?o }}"
        for batch in _batches(qids, 400)
    ], "facts")
    frame = pd.DataFrame(rows)
    return pd.DataFrame({
        "qid": frame.f.str.removeprefix(ENTITY),
        "property": frame.p.str.rsplit("/", n=1).str[-1].map(lambda code: PROPERTIES[code][0]),
        "value": frame.o.str.removeprefix(ENTITY),
    }).drop_duplicates()


def fetch_labels(qids: list[str]) -> dict[str, str]:
    rows = _parallel([
        f"SELECT ?x ?l WHERE {{ VALUES ?x {{ {' '.join('wd:' + q for q in batch)} }} "
        "?x rdfs:label ?l . FILTER(LANG(?l) = 'en') }"
        for batch in _batches(sorted(qids), 1500)
    ], "labels")
    return {row["x"].removeprefix(ENTITY): row["l"] for row in rows}
