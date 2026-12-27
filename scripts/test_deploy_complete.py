#!/usr/bin/env python3
"""python3 scripts/test_deploy_complete.py"""

import unittest

from deploy_complete import reasons_incomplete

STAGED = {"id": "dpl_new", "readyState": "READY"}
HEALTH = {"buildId": "abc", "snapshotVersion": "hakubavalley:7"}


class DeployComplete(unittest.TestCase):
    def why(self, staged=STAGED, domain=STAGED, reads=(HEALTH, HEALTH), snapshot="hakubavalley:7"):
        return reasons_incomplete(staged, domain, list(reads), "abc", snapshot)

    def test_all_three_conditions_hold(self):
        self.assertEqual(self.why(), [])

    def test_a_build_still_in_progress_is_not_complete(self):
        self.assertIn("BUILDING", self.why(staged=STAGED | {"readyState": "BUILDING"})[0])

    def test_the_domain_still_on_the_old_deployment_is_not_complete(self):
        self.assertIn("dpl_old", self.why(domain={"id": "dpl_old"})[0])

    def test_one_stale_read_is_not_complete(self):
        for stale in ({"buildId": "old"}, {"snapshotVersion": "hakubavalley:6"}):
            for reads in ((HEALTH | stale, HEALTH), (HEALTH, HEALTH | stale)):
                self.assertEqual(len(self.why(reads=reads)), 1)

    def test_one_read_is_not_two(self):
        self.assertEqual(len(self.why(reads=(HEALTH,))), 1)

    def test_a_missing_field_never_passes(self):
        # an old build has no snapshotVersion: absent is not the same as an expected null
        self.assertEqual(len(self.why(reads=({"status": "ok"},) * 2, snapshot=None)), 4)
        self.assertEqual(len(self.why(staged={}, domain={})), 2)

    def test_no_snapshot_store_yet_is_stated_not_assumed(self):
        none = HEALTH | {"snapshotVersion": None}
        self.assertEqual(self.why(reads=(none, none), snapshot=None), [])
        self.assertEqual(len(self.why(reads=(none, none))), 2)


if __name__ == "__main__":
    unittest.main()
