"""Paths, sources, and licence rules for the film graph."""

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = Path(os.environ.get("FILM_GRAPH_DATA", ROOT / "ml" / ".data"))
RAW = DATA / "raw"
CLEAN = DATA / "clean"
ARTIFACT = ROOT / "data" / "film-graph"

# Wikimedia asks automated clients to identify themselves. Keep this generic.
USER_AGENT = "film-graph-builder/1.0 (dataset script)"
SPARQL = "https://query.wikidata.org/sparql"
CLICKSTREAM = "https://dumps.wikimedia.org/other/clickstream/{month}/clickstream-enwiki-{month}.tsv.gz"

# Only sources listed here may reach a shipped artifact. MovieLens and TMDb are
# deliberately absent: the first is non-commercial, the second limits storage.
LICENCES = {
    "wikidata": "CC0-1.0",
    "wikipedia-clickstream": "CC0-1.0",
}

# Wikidata properties we extract. `reveals` marks facts that can give a plot
# away: they may train the model but are never exported as readable text.
PROPERTIES = {
    "P31": ("type", False),
    "P57": ("director", False),
    "P58": ("writer", False),
    "P161": ("cast", False),
    "P136": ("genre", False),
    "P144": ("based_on", False),
    "P941": ("inspired_by", False),
    "P179": ("series", False),
    "P8345": ("franchise", False),
    "P1434": ("universe", False),
    "P155": ("follows", False),
    "P156": ("followed_by", False),
    "P921": ("subject", True),
    "P840": ("setting", True),
    "P2408": ("period", True),
    "P86": ("composer", False),
    "P344": ("cinematographer", False),
    "P1040": ("editor", False),
    "P272": ("studio", False),
    "P495": ("country", False),
    "P364": ("language", False),
    "P166": ("award", False),
    "P1411": ("nomination", False),
    "P577": ("released", False),
    "P2047": ("minutes", False),
    "P345": ("imdb", False),
}
