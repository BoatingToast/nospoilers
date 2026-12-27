"""Resolve identities, validate values, and measure the quality of the graph.

Rules never guess. A value that fails validation is dropped and counted, so the
quality report always accounts for the difference between raw and clean rows.
"""

import re

import numpy as np
import pandas as pd

from .config import PROPERTIES

QID = re.compile(r"Q\d+")
IMDB = re.compile(r"tt\d{7,9}")
LITERALS = {"released", "minutes", "imdb"}
# TMDb files events, concerts, and series episodes under film IDs. An item must
# be stated to be one of these to enter the graph.
FILM_TYPES = {
    "Q11424": "film", "Q506240": "television film", "Q202866": "animated film",
    "Q17517379": "animated short film", "Q24862": "short film", "Q20650540": "anime film",
    "Q98807719": "animated television film", "Q98701476": "two-part television film",
    "Q20667187": "silent short film", "Q112158242": "Tom and Jerry film",
    "Q117209498": "anime short film", "Q220898": "original video animation",
    "Q1261214": "television special", "Q123126551": "animated television special",
    "Q31235": "remake", "Q7751682": "serial film",
}
# These are excluded even when an editor has also called them a film.
NEVER_FILMS = {
    "Q24856": "film series", "Q18011172": "film project", "Q18011171": "abandoned film project",
    "Q17317604": "professional wrestling event", "Q21156425": "wrestling event",
    "Q4737503": "WWE pay-per-view event", "Q114609228": "sporting event edition",
}
FIRST_YEAR, LAST_YEAR = 1888, 2032

# A release is rejected when it falls below these. See `check`.
GATES = {
    "films": 35_000,
    "director_coverage": 0.90,
    "year_coverage": 1.0,
    "genre_coverage": 0.85,
    "behaviour_coverage": 0.95,
}


def resolve(index: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """One row per film: one Wikidata item, one TMDb ID, one article."""
    valid = index[index.tmdb.str.fullmatch(r"[1-9]\d{0,8}") & index.qid.str.fullmatch(QID)].copy()
    valid["tmdb"] = valid.tmdb.astype(int)
    # When two records claim the same film, keep the better documented one. The
    # QID tie-break keeps builds reproducible.
    valid["order"] = valid.qid.str[1:].astype(int)
    valid = valid.sort_values(["sitelinks", "order"], ascending=[False, True])
    # An item with several IDs is ambiguous: we cannot tell which one is right.
    ambiguous = valid.groupby("qid").tmdb.transform("nunique") > 1
    single = valid[~ambiguous]
    films = single.drop_duplicates("tmdb").drop_duplicates("qid").drop_duplicates("article")
    return films.drop(columns="order").sort_values("tmdb").reset_index(drop=True), {
        "raw_rows": len(index),
        "invalid_ids": len(index) - len(valid),
        "ambiguous_items": int(valid[ambiguous].qid.nunique()),
        "duplicate_claims": len(single) - len(films),
    }


def validate(facts: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """Keep well-formed values only; Wikidata "unknown value" nodes are not facts."""
    literal = facts.property.isin(LITERALS)
    ok = pd.Series(False, index=facts.index)
    ok[~literal] = facts.value[~literal].str.fullmatch(QID)
    released = facts.property == "released"
    year = pd.to_numeric(facts.value[released].str.extract(r"^(\d{4})-")[0], errors="coerce")
    ok[released] = year.between(FIRST_YEAR, LAST_YEAR)
    minutes = facts.property == "minutes"
    ok[minutes] = pd.to_numeric(facts.value[minutes], errors="coerce").between(1, 900)
    imdb = facts.property == "imdb"
    ok[imdb] = facts.value[imdb].str.fullmatch(IMDB)
    dropped = facts[~ok].groupby("property").size()
    return facts[ok].reset_index(drop=True), {"dropped_values": {k: int(v) for k, v in dropped.items()}}


def assemble(index: pd.DataFrame, facts: pd.DataFrame, views: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame, dict]:
    films, identity = resolve(index)
    facts = facts[facts.qid.isin(set(films.qid))]
    clean, dropped = validate(facts)

    types = clean[clean.property == "type"]
    is_film = set(types.qid[types.value.isin(FILM_TYPES)]) - set(types.qid[types.value.isin(NEVER_FILMS)])
    wrong_type = ~films.qid.isin(is_film)
    # No release date means unreleased or unverifiable, so not recommendable.
    undated = ~films.qid.isin(set(clean.qid[clean.property == "released"])) & ~wrong_type
    films = films[~wrong_type & ~undated].reset_index(drop=True)
    clean = clean[clean.qid.isin(set(films.qid))].reset_index(drop=True)

    released = clean[clean.property == "released"]
    years = released.value.str[:4].astype(int).groupby(released.qid).min()
    runtime = clean[clean.property == "minutes"]
    minutes = runtime.value.astype(float).groupby(runtime.qid).median()
    films["year"] = films.qid.map(years).astype("Int64")
    films["minutes"] = films.qid.map(minutes).round().astype("Int64")
    # The median month resists one-off spikes such as a television broadcast.
    months = views.month.nunique()
    table = views.pivot_table(index="article", columns="month", values="views", aggfunc="sum", fill_value=0)
    films["views"] = films.article.map(table.median(axis=1)).fillna(0).astype(int)
    films["title"] = (
        films.article.str.replace("_", " ").str.replace(r" \((?:[^()]*\b)?film(?: series)?\)$", "", regex=True)
    )
    return films, clean, {
        **identity, **dropped, "not_a_film": int(wrong_type.sum()), "undated": int(undated.sum()), "clickstream_months": months,
    }


def report(films: pd.DataFrame, facts: pd.DataFrame, edges: pd.DataFrame, notes: dict) -> dict:
    """Coverage overall, and weighted by how often people look a film up."""
    weight = films.views / max(films.views.sum(), 1)

    def coverage(qids) -> dict:
        present = films.qid.isin(set(qids))
        return {"films": round(float(present.mean()), 4), "views": round(float(weight[present].sum()), 4)}

    fields = {name: coverage(facts.qid[facts.property == name]) for name, _ in PROPERTIES.values()}
    behaviour = films.article.isin(set(edges.article))
    return {
        "films": len(films),
        "facts": len(facts),
        "behaviour_edges": len(edges),
        "clicks": int(edges.clicks.sum()),
        "coverage": {
            **fields,
            "behaviour": {
                "films": round(float(behaviour.mean()), 4), "views": round(float(weight[behaviour].sum()), 4),
            },
        },
        "years": {"first": int(films.year.min()), "last": int(films.year.max())},
        **notes,
    }


def check(quality: dict) -> list[str]:
    """Return the reasons this build must not be released."""
    cover = quality["coverage"]
    measured = {
        "films": quality["films"],
        "director_coverage": cover["director"]["films"],
        "year_coverage": cover["released"]["films"],
        "genre_coverage": cover["genre"]["films"],
        "behaviour_coverage": cover["behaviour"]["films"],
    }
    return [
        f"{name} is {measured[name]}, below the required {minimum}"
        for name, minimum in GATES.items() if not np.greater_equal(measured[name], minimum)
    ]
