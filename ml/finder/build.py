"""Build a spoiler-safe, scene-level retrieval artifact. Raw sources stay local."""
import csv
import gzip
import hashlib
import json
import os
import re
import unicodedata
from collections import Counter, defaultdict
from urllib.parse import unquote

import numpy as np
import pyarrow.parquet as pq

from film_graph.config import CLEAN, ROOT

STORE = CLEAN.parent / "finder"
OUTPUT = ROOT / "data" / "finder"


def key(text):
    return " ".join(re.findall("[a-z0-9]+", unicodedata.normalize("NFKD", text).lower()))


def plots(films):
    pages = {f["article"].replace("_", " ").lower(): f["tmdb"] for f in films}
    names = defaultdict(list)
    for film in films:
        names[key(film["title"])].append(film)
    records = {}
    aliases = {key("Star Wars Episode IV: A New Hope (aka Star Wars)"): 11,
               key("Blues Brothers, The"): 525}

    with (STORE / "wiki.csv").open(encoding="utf-8-sig") as source:
        reader = csv.DictReader(source)
        for row in reader:
            if not row.get("Plot"):
                continue
            page = unquote(row["Wiki Page"].split("/wiki/")[-1]).replace("_", " ")
            movie = pages.get(page.lower()) or aliases.get(key(row["Title"]))
            if not movie:
                matches = [f for f in names[key(row["Title"])] if abs(f["year"]-int(row["Release Year"])) <= 1]
                if len(matches) != 1:
                    continue
                movie = matches[0]["tmdb"]
            credits = " ".join(row[k] or "" for k in ("Cast", "Director", "Genre", "Origin/Ethnicity"))
            records[movie] = (page, 0, row["Plot"], credits)
    for file in sorted((STORE / "wikipedia").glob("*.json")):
        item = json.loads(file.read_text())
        if item.get("plot"):
            movie = int(file.stem)
            records[movie] = (item["page"], item["revision"], item["plot"], records.get(movie, [""])[-1])
    # Original concise scene notes supplement recent titles while public pages refresh.
    with (ROOT / "ml" / "finder" / "memories.tsv").open() as notes:
        for line in notes:
            if line.startswith("#") or not line.strip():
                continue
            year, title, note = line.rstrip().split("\t")
            candidates = [film for film in names[key(title)] if abs(film["year"] - int(year)) <= 1]
            if len(candidates) > 1:
                candidates = [film for film in candidates if film["year"] == int(year)]
            if len(candidates) != 1:
                raise ValueError(f"Check the index for {title} ({year})")
            movie = candidates[0]["tmdb"]
            if movie not in records:
                records[movie] = ("", 0, note, "")
    return records


def encoder():
    import onnxruntime as ort
    vocab = json.loads((STORE / "tokenizer.json").read_text())["model"]["vocab"]

    def encode(text):
        ids = [101]
        plain = "".join(c for c in unicodedata.normalize("NFD", text.lower()) if not unicodedata.combining(c))
        for word in re.findall(r"[^\W_]+|[^\w\s]|_", plain):
            start, pieces = 0, []
            while start < len(word):
                for end in range(len(word), start, -1):
                    piece = ("##" if start else "") + word[start:end]
                    if piece in vocab:
                        pieces.append(vocab[piece])
                        start = end
                        break
                else:
                    pieces = [100]
                    break
            ids.extend(pieces)
            if len(ids) >= 127:
                break
        return ids[:127]+[102]

    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 2
    opts.inter_op_num_threads = 1
    model = ort.InferenceSession(str(STORE / "minilm.onnx"), opts, providers=["CPUExecutionProvider"])

    def embed(batch):
        encoded = [encode(item) for item in batch]
        ids = np.zeros((len(batch), max(map(len, encoded))), dtype=np.int64)
        for i, seq in enumerate(encoded):
            ids[i, :len(seq)] = seq
        data = {"input_ids": ids, "attention_mask": (ids != 0).astype(np.int64),
                "token_type_ids": np.zeros_like(ids)}
        output = model.run(None, data)[0]
        vectors = (output * data["attention_mask"][:, :, None]).sum(axis=1)
        vectors /= np.maximum(1e-9, np.linalg.norm(vectors, axis=1, keepdims=True))
        return np.round(vectors*127).astype(np.int8)
    return embed


def scenes(text):
    # Cover the full timeline, including scenes a viewer saw near the end.
    words = text.split()
    count = min(6, max(1, int(np.ceil(len(words)/76))))
    for start in np.linspace(0, max(0, len(words)-84), count, dtype=int):
        yield " ".join(words[start:start+84])


def vectors(records):
    cache = STORE / "vectors"
    cache.mkdir(exist_ok=True)
    embed = None
    for i, (movie, (_, _, plot, _)) in enumerate(records.items()):
        digest = hashlib.sha256(plot.encode()).hexdigest()[:16]
        filename = cache / f"{movie}-{digest}.bin"
        if not filename.exists() and os.environ.get("FINDER_CACHED_ONLY"):
            continue
        if not filename.exists():
            if embed is None:
                embed = encoder()
            payload = embed(list(scenes(plot))).tobytes()
            tmp = filename.with_suffix(".tmp")
            tmp.write_bytes(payload)
            tmp.replace(filename)
        if i % 500 == 0:
            print(i, len(records), flush=True)
        yield movie, filename.read_bytes()


def build():
    films = pq.read_table(CLEAN / "films.parquet").to_pylist()
    records = plots(films)
    print("plot coverage", len(records), flush=True)
    # A restart uses completed vectors. Preview builds can index a popular prefix.
    priority = [film["tmdb"] for film in sorted(films, key=lambda f: -f["views"]) if film["tmdb"] in records]
    maximum = int(os.environ.get("FINDER_DENSE_LIMIT", len(priority)))
    dense = dict(vectors({movie: records[movie] for movie in priority[:maximum]}))
    credits = defaultdict(list)
    articles = {film["article"] for film in films}
    behaviour = pq.read_table(CLEAN / "behaviour.parquet", columns=["article", "other", "clicks"]).to_pydict()
    for article, other, count in zip(*behaviour.values()):
        if other not in articles and ":" not in other and not other.startswith("List_of_"):
            credits[article].append((count, other.split("_(")[0].replace("_", " ")))
    docs, vocabulary, provenance = [], {}, []
    payload = bytearray()
    for film in films:
        movie = film["tmdb"]
        page, revision, plot, cast = records.get(movie, ("", 0, "", ""))
        if page and plot:
            provenance.append([movie, page, revision])
        related = " ".join(name for _, name in sorted(credits[film["article"]], reverse=True)[:28])
        def tokens(text):
            return [vocabulary.setdefault(word, len(vocabulary)) for word in key(text).split() if len(word)>1]
        summary = Counter(tokens(plot))
        features = [term*16 + min(15, freq) for term, freq in sorted(summary.items())]
        offset = len(payload)//384
        payload.extend(dense.get(movie, b""))
        docs.append([movie, film["title"], film["year"], film["views"], offset, len(payload)//384-offset,
                     features, sorted(set(tokens(cast))), sorted(set(tokens(related)))])
    meta = dict(terms=list(vocabulary), movies=docs, sources=provenance)
    raw = json.dumps(meta, separators=(",", ":"), ensure_ascii=False).encode()
    artifact = OUTPUT / os.getenv("FINDER_OUTPUT", "scenes.gz")
    tmp = artifact.with_suffix(".tmp")
    with gzip.GzipFile(tmp, "wb", mtime=0, compresslevel=5) as out:
        out.write(len(raw).to_bytes(4, "little"))
        out.write(raw)
        out.write(payload)
    tmp.replace(artifact)
    print("indexed", len(docs), len(provenance), len(payload)//384, flush=True)


if __name__ == "__main__":
    build()
