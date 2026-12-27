import unittest

import numpy as np
import pandas as pd

from film_graph import benchmark, clean, graph
from film_graph.clickstream import parse_line


def index(*rows):
    return pd.DataFrame(rows, columns=["qid", "tmdb", "article", "sitelinks"])


def facts(*rows):
    return pd.DataFrame(rows, columns=["qid", "property", "value"])


class Cleaning(unittest.TestCase):
    def test_duplicate_claims_keep_the_better_documented_item(self):
        films, notes = clean.resolve(index(("Q1", "10", "A", 3), ("Q2", "10", "B", 40)))
        self.assertEqual(list(films.qid), ["Q2"])
        self.assertEqual(notes["duplicate_claims"], 1)

    def test_an_item_with_two_ids_is_dropped_not_guessed(self):
        films, notes = clean.resolve(index(("Q1", "10", "A", 3), ("Q1", "11", "A", 3), ("Q2", "12", "B", 1)))
        self.assertEqual(list(films.qid), ["Q2"])
        self.assertEqual(notes["ambiguous_items"], 1)

    def test_invalid_ids_are_counted(self):
        films, notes = clean.resolve(index(("Q1", "0", "A", 3), ("Q2", "12", "B", 1), ("Q3", "x9", "C", 1)))
        self.assertEqual((len(films), notes["invalid_ids"]), (1, 2))

    def test_malformed_values_are_dropped_and_accounted_for(self):
        rows = facts(
            ("Q1", "director", "Q5"), ("Q1", "director", "http://www.wikidata.org/.well-known/genid/1"),
            ("Q1", "released", "1994-05-01T00:00:00Z"), ("Q1", "released", "0194-01-01T00:00:00Z"),
            ("Q1", "minutes", "142"), ("Q1", "minutes", "-3"), ("Q1", "imdb", "tt0111161"), ("Q1", "imdb", "nm1"),
        )
        kept, notes = clean.validate(rows)
        self.assertEqual(len(kept), 4)
        self.assertEqual(len(kept) + sum(notes["dropped_values"].values()), len(rows))

    def test_only_dated_films_survive_and_views_use_the_median_month(self):
        views = pd.DataFrame(
            [("A_(1994_film)", m, v) for m, v in (("1", 10), ("2", 9000), ("3", 12))], columns=["article", "month", "views"],
        )
        films, _, notes = clean.assemble(
            index(("Q1", "10", "A_(1994_film)", 3), ("Q2", "11", "Wrestling", 3), ("Q3", "12", "Unreleased", 3), ("Q4", "13", "Untyped", 3)),
            facts(
                ("Q1", "type", "Q11424"), ("Q1", "released", "1994-05-01T00:00:00Z"),
                ("Q2", "type", "Q11424"), ("Q2", "type", "Q17317604"), ("Q2", "released", "1999-05-01T00:00:00Z"),
                ("Q3", "type", "Q11424"), ("Q4", "released", "2001-05-01T00:00:00Z"),
            ), views,
        )
        self.assertEqual((list(films.title), list(films.views), list(films.year)), (["A"], [12], [1994]))
        self.assertEqual((notes["not_a_film"], notes["undated"]), (2, 1))

    def test_clickstream_lines(self):
        self.assertEqual(parse_line("A\tB\tlink\t12\n"), ("A", "B", "link", 12))
        self.assertIsNone(parse_line("A\tB\tlink\n"))


class Graph(unittest.TestCase):
    films = pd.DataFrame({"article": list("ABCD"), "qid": ["Q1", "Q2", "Q3", "Q4"]})
    edges = pd.DataFrame(
        [("A", "x", True, 50), ("B", "x", True, 60), ("C", "y", True, 50), ("D", "y", True, 40),
         ("A", "w", True, 5), ("C", "w", True, 5), ("A", "B", True, 30), ("B", "A", False, 30)],
        columns=["article", "other", "outgoing", "clicks"],
    )
    facts = facts(("Q3", "director", "Q9"), ("Q4", "director", "Q9"), ("Q1", "genre", "Q8"), ("Q2", "genre", "Q8"))

    def test_films_read_together_are_the_strongest_neighbours(self):
        built = graph.build(self.films, self.edges, self.facts, keep=2)
        self.assertEqual(list(built["neighbours"][:, 0]), [1, 0, 3, 2])
        self.assertEqual(built["flags"][0, 0], 1 | 2 | 4)
        self.assertEqual(built["flags"][2, 0] & 1, 0)  # C and D were never clicked between.

    def test_a_film_is_never_its_own_neighbour(self):
        built = graph.build(self.films, self.edges, self.facts, keep=3)
        for index in range(4):
            self.assertNotIn(index, built["neighbours"][index][built["weights"][index] > 0])

    def test_builds_are_reproducible(self):
        first, second = (graph.build(self.films, self.edges, self.facts, keep=3) for _ in range(2))
        for name in ("neighbours", "weights", "flags"):
            np.testing.assert_array_equal(first[name], second[name])


class Benchmarking(unittest.TestCase):
    def test_tuning_and_reporting_groups_never_overlap(self):
        sizes = pd.DataFrame({"size": [50] * 30 + [5], "last": [100] * 31}, index=range(31))
        groups = benchmark.sample(sizes, 10, 15, since=50)
        self.assertEqual(sorted(groups.values()), ["dev"] * 10 + ["test"] * 15)
        self.assertNotIn(30, groups)
        self.assertEqual(groups, benchmark.sample(sizes, 10, 15, since=50))

    def test_histories_are_in_time_order_without_repeats(self):
        rows = pd.DataFrame({
            "userId": 1, "movieId": [1, 2, 3], "tmdb": [11, 12, 11], "rating": [5.0, 0.5, 1.0], "timestamp": [9, 3, 20],
        })
        self.assertEqual(list(benchmark.histories(rows, {1: "dev"})), [{"group": "dev", "ratings": [[12, 10], [11, 100]]}])


if __name__ == "__main__":
    unittest.main()
