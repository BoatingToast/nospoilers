# Movie finder

Open `/find` to identify a film by description. Entry points include the landing page, Discover, Search and the search modal. Wrong guesses are removed locally and sent as excluded IDs when searching again. The optional release year influences ordering. The movie link and the handoff to `/blend?a=<id>` carry only the film ID.

## Serving

The checked-in model and index run in a Node route with ONNX Runtime Web on CPU. You can run the app using its existing setup. No paid model key or Python process is required at request time. Keep the ONNX weights, vocabulary, WASM runtime and compressed catalog in the deployment. The catalog is lazily read once per revision. A warm worker checks for a newer file when a request arrives. Use a new deployment to change hosted artifacts.

The retrieval index combines normalized term matches from plots, credits and related topics with the closest of up to six MiniLM passages per film. A pairwise logistic model weights word rarity, semantic similarity and clue coverage. Training pairs each title with high-scoring incorrect matches. Its score is interpolated with a semantic score, popularity prior and optional date. The ranking returns existing catalog IDs only. Title, year, art, words from the viewer and attribution links are allowed. Do not return source passages. Search descriptions use a bounded POST body and are excluded from analytics. The poster lookup receives only IDs.

## Offline pipeline

Run in `ml` with the cleaned tables described in [the film graph guide](film-graph.md). Create a virtual environment and install `finder/requirements.txt`. Place the source CSV as `.data/finder/wiki.csv` and the HF tokenizer JSON and ONNX export as `.data/finder/tokenizer.json` and `.data/finder/minilm.onnx`. See the [artifact provenance](../data/finder/README.md). Preserve the model/vocabulary pair and invalidate cached vectors if the encoder or windowing changes.

```sh
.venv/bin/python -m finder.build
.venv/bin/python -m finder.train
```

The builder joins English article names, then uses an unambiguous normalized title within a year. Each string becomes sparse counts and up to six 384-dimensional signed-byte vectors. The model fit writes a local candidate report to `ml/.data/finder/reranker.json`. It compares four inputs against hard negatives using title-free fragments sampled from summaries. These are synthetic probes sharing vocabulary with indexed documents. The serving coefficients in `lib/finder.ts` include an adjustment for paraphrases and should be reviewed separately.

Run `node --experimental-strip-types ml/finder/eval.mjs` from the repo root. It compares full-catalog retrieval with the encoder switched on and off. The 65 cases are hand-authored development prompts. Multiple prompts may refer to the same title. The first forty helped tune the scorer, so these are regression measurements, not an estimate of real-user accuracy. Keep a separate evaluation set for release decisions.

To extend coverage, run the following in separate terminals from `ml`. The importer processes only English Wikipedia movie articles from the existing film catalog and backs off on rate limits. It saves completed records under `.data/finder/wikipedia`. The monitor rebuilds from the local cache and publishes with an atomic rename after comparing the candidate with the current catalog. It writes one decision per line to `.data/finder/checkpoints.jsonl`. Restarting reuses existing files.

```sh
.venv/bin/python -m finder.refresh --limit 2500
.venv/bin/python -m finder.checkpoint --hours 8 --step 125
```

## Film Blend

The two-title layer combines Wikipedia navigation links with a separate trained pairwise model. Run `.venv/bin/python -m film_graph.blend` from `ml` to rebuild the neighbor list in `data/film-graph/blend.json.gz`. Its features include shared plot-safe credits, franchise IDs, date distance, duration and readership. The model predicts navigation, a proxy for relatedness. The user-facing blend rewards matches to both titles, penalizes redundant suggestions and respects the release, runtime, series and skip controls. The optional `film_graph.blend_audit` command compares variants across repeated splits and writes local reports without replacing the shipped model.
