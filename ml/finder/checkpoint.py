"""Publish local, tested index checkpoints as the independent article importer works."""
import argparse
import json
import os
import subprocess
import sys
import time

from .build import STORE, ROOT, OUTPUT
from .refresh import CACHE


def validate(artifact):
    result = subprocess.run(["node", "--experimental-strip-types", "ml/finder/eval.mjs", artifact.name],
                            cwd=ROOT, check=True, text=True, capture_output=True)
    summary = result.stdout.strip().splitlines()[-1]
    return json.loads(summary)


def update():
    # Never replace the active catalog with an interrupted or lower-coverage build.
    candidate = OUTPUT / "candidate.gz"
    env = dict(os.environ, FINDER_OUTPUT=candidate.name, VECLIB_MAXIMUM_THREADS="1")
    subprocess.run([sys.executable, "-m", "finder.build"], env=env, check=True)
    live = OUTPUT / "scenes.gz"
    before = validate(live)
    after = validate(candidate)
    report = dict(timestamp=int(time.time()), previous=before, candidate=after)
    if (after["indexed"] > before["indexed"] and after["films"] == before["films"]
            and after["top6"] >= before["top6"] and after["first"] >= before["first"]):
        candidate.replace(live)
        report["accepted"] = True
    else:
        report["accepted"] = False
        candidate.unlink()
    with (STORE / "checkpoints.jsonl").open("a") as log:
        print(json.dumps(report), file=log)
    print(report, flush=True)


def monitor(hours, step):
    until = time.monotonic()+hours*3600
    seen = 0
    while True:
        count = len(list(CACHE.glob("*.json")))
        final = time.monotonic() >= until
        if count-seen >= step or (final and count>seen):
            update()
            seen = count
        if final:
            return
        time.sleep(min(60, max(0, until-time.monotonic())))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--hours", type=float, default=0)
    parser.add_argument("--step", type=int, default=200)
    args = parser.parse_args()
    monitor(args.hours, args.step)
