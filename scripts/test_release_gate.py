#!/usr/bin/env python3
"""python3 scripts/test_release_gate.py"""

import json
import unittest

from probe_map_files import FIRST_READ, MAP, sampled, tile_ranges, wrong
from release_gate import DESIGNATED, HELD_UP, finished, held_up, missing


def report(**status: str) -> dict:
    specs = [
        {"title": t, "tests": [{"projectName": "phone", "status": s}]} for t, s in status.items()
    ]
    return {"suites": [{"specs": [], "suites": [{"specs": specs}]}]}


class ReleaseGate(unittest.TestCase):
    def test_open_only_when_every_designated_test_passed(self):
        self.assertEqual(missing(report(a="expected", b="flaky"), ["phone › a", "phone › b"]), [])
        for status in ("unexpected", "skipped"):
            self.assertEqual(len(missing(report(a=status), ["phone › a"])), 1)

    def test_a_renamed_test_or_an_empty_run_does_not_pass(self):
        self.assertIn("did not run", missing(report(b="expected"), ["phone › a"])[0])
        self.assertEqual(len(missing({"suites": []}, ["phone › a"])), 1)
        self.assertEqual(missing(report(a="expected"), []), ["no test is designated"])

    def test_only_failures_the_firewall_explains_are_held_up(self):
        def ran(*tests: tuple[str, str, bool]) -> dict:
            return {
                "suites": [
                    {
                        "specs": [
                            {
                                "title": title,
                                "tests": [
                                    {
                                        "projectName": "phone",
                                        "status": status,
                                        "results": [{"annotations": [{"type": HELD_UP}] * held}],
                                    }
                                ],
                            }
                            for title, status, held in tests
                        ]
                    }
                ]
            }

        blocked, broken = ("a", "unexpected", True), ("b", "unexpected", False)
        self.assertTrue(held_up(ran(blocked, ("b", "expected", False)), ["phone › a", "phone › b"]))
        self.assertFalse(held_up(ran(blocked, broken), ["phone › a"]))  # one real failure
        self.assertFalse(held_up(ran(broken), ["phone › b"]))
        self.assertFalse(held_up(ran(blocked), ["phone › a", "phone › c"]))  # c never ran
        self.assertFalse(held_up(ran(("a", "expected", True)), ["phone › a"]))  # passed anyway

    def test_both_gates_name_tests(self):
        gates = json.loads(DESIGNATED.read_text())
        self.assertEqual(set(gates), {"staged", "after-deploy"})
        self.assertTrue(all(gates.values()))

    def test_the_record_says_what_became_of_the_release(self):
        for job, rollback, want in (
            ("success", "skipped", "released"),
            ("failure", "success", "rolled back"),
            ("failure", "failure", "failed"),
            ("failure", "skipped", "failed"),
        ):
            self.assertEqual(finished({}, job, "dpl_old", rollback)["outcome"], want)


class MapFiles(unittest.TestCase):
    def test_every_committed_tile_lies_inside_its_file(self):
        for file in MAP.glob("*.pmtiles"):
            data = file.read_bytes()
            ranges = tile_ranges(data)
            for at, n in ranges:  # WebP, so the directory was read right
                self.assertEqual((data[at : at + 4], data[at + 8 : at + 12]), (b"RIFF", b"WEBP"))
                self.assertLessEqual(at + n, len(data))
            self.assertEqual(len(sampled(ranges)), 3)

    def test_an_answer_must_be_that_part_of_the_file(self):
        data = bytes(range(256)) * 100
        part, good = data[:FIRST_READ], f"bytes 0-{FIRST_READ - 1}/{len(data)}"
        self.assertEqual(wrong(206, good, part, data, 0, FIRST_READ), "")
        self.assertIn("HTTP 200", wrong(200, None, data, data, 0, FIRST_READ))
        self.assertIn("Content-Range", wrong(206, "bytes 0-1/2", part, data, 0, FIRST_READ))
        self.assertIn("other bytes", wrong(206, good, part[::-1], data, 0, FIRST_READ))


if __name__ == "__main__":
    unittest.main()
