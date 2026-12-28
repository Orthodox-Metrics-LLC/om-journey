"""Exercise the merge updater with disposable release links and no live services."""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch


SCRIPT = Path(__file__).resolve().parents[1] / 'deployment' / 'auto_deploy.py'
spec = importlib.util.spec_from_file_location('auto_deploy', SCRIPT)
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)

OLD = 'a' * 40
NEW = 'b' * 40
LATER = 'c' * 40
REPO = 'Orthodox-Metrics-LLC/om-journey'


def merged(**changes):
    return {
        'number': 42, 'state': 'closed', 'merged_at': '2026-12-01T10:00:00Z',
        'merge_commit_sha': NEW, 'base': {'ref': 'main', 'repo': {'full_name': REPO}},
        **changes,
    }


class MergeGate(unittest.TestCase):
    def test_exact_merge_can_follow_unrelated_results(self):
        rows = [merged(number=41, merge_commit_sha=OLD), merged()]
        self.assertEqual(deploy.merge_number(NEW, rows), 42)

    def test_direct_push_or_unverified_pull_request_is_not_a_release(self):
        for rows in (
            [], [merged(state='open')], [merged(merged_at=None)],
            [merged(merge_commit_sha=OLD)],
            [merged(base={'ref': 'staging', 'repo': {'full_name': REPO}})],
            [merged(base={'ref': 'main', 'repo': {'full_name': 'other/om-journey'}})],
            [merged(base={})], [merged(number=0)], [merged(number=-1)],
            [merged(number=True)], [merged(number='42')],
        ):
            with self.subTest(rows=rows):
                self.assertIsNone(deploy.merge_number(NEW, rows))


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name).resolve()
        releases = root / 'releases'
        self.old, self.new = releases / OLD, releases / NEW
        self.old.mkdir(parents=True)
        self.new.mkdir()
        self.current = root / 'current'
        self.previous = root / 'previous'
        self.pending = root / 'pending'
        self.current.symlink_to(self.old)
        self.events = []
        self.service = Mock(side_effect=lambda action: self.record(action))
        self.healthy = Mock(side_effect=self.check_health)
        self.backup = Mock(side_effect=lambda: self.record('backup'))
        self.main_sha = Mock(return_value=NEW)
        self.merged_pr = Mock(return_value=42)
        self.build = Mock(return_value=self.new)
        (root / 'backups').mkdir()
        (root / 'data').mkdir()
        self.store = root / 'data/chms-demo.json'
        self.store.write_text(json.dumps(dict(schemaVersion=1, tenantId='1', revision=12,
                                              settings={'demo': True}, collections={}, audit=[], receipts={})))
        settings = patch.multiple(
            deploy, ROOT=root, RELEASES=releases, LEGACY=root / 'legacy',
            STORE=root / 'data', BACKUPS=root / 'backups',
            service=self.service, healthy=self.healthy, backup=self.backup,
            main_sha=self.main_sha, merged_pr=self.merged_pr, build=self.build,
        )
        settings.start()
        self.addCleanup(settings.stop)
        for name in ('subprocess.Popen', 'socket.create_connection'):
            guard = patch(name, side_effect=AssertionError('Unexpected external call: ' + name))
            guard.start()
            self.addCleanup(guard.stop)

    def record(self, step):
        self.assertEqual(self.pending.read_text().strip(), str(self.old))
        self.events.append((step, self.current.resolve(strict=True)))

    def check_health(self, target):
        if self.events:  # update also checks the running release before building
            self.record('health')
        self.assertEqual(self.current.resolve(strict=True), target)

    def assert_current(self, target):
        self.assertTrue(self.current.is_symlink())
        self.assertEqual(self.current.resolve(strict=True), target)
        self.assertFalse(self.pending.exists())

    def test_switch_journals_before_stop_and_backs_up_before_selection(self):
        earlier = self.old.parent / LATER
        earlier.mkdir()
        self.previous.symlink_to(earlier)
        deploy.switch(self.new)
        self.assertEqual(self.events, [
            ('stop', self.old), ('backup', self.old),
            ('start', self.new), ('health', self.new),
        ])
        self.assert_current(self.new)
        self.assertTrue(self.previous.is_symlink())
        self.assertEqual(self.previous.resolve(strict=True), self.old)

    def test_unhealthy_release_rolls_back_and_reports_the_failure(self):
        def fail_new(target):
            self.check_health(target)
            if target == self.new:
                raise RuntimeError('unhealthy build')

        self.healthy.side_effect = fail_new
        with self.assertRaisesRegex(RuntimeError, 'unhealthy build'):
            deploy.switch(self.new)
        self.assert_current(self.old)
        self.assertIn(('health', self.new), self.events)
        self.assertIn(('start', self.old), self.events)
        self.backup.assert_called_once_with()

    def test_interrupted_switch_recovers_once(self):
        self.pending.write_text(str(self.old) + '\n')
        self.current.unlink()
        self.current.symlink_to(self.new)
        deploy.recover()
        self.assert_current(self.old)
        self.assertIn(('start', self.old), self.events)
        self.service.reset_mock()
        deploy.recover()
        self.service.assert_not_called()

    def test_missing_or_corrupt_data_never_stops_the_writer(self):
        self.store.unlink()
        with self.assertRaises(FileNotFoundError):
            deploy.switch(self.new)
        self.store.write_text('{}')
        with self.assertRaises(RuntimeError):
            deploy.switch(self.new)
        self.service.assert_not_called()
        self.assert_current(self.old)

    def test_failed_backup_reselects_original_and_keeps_data(self):
        before = self.store.read_bytes()
        self.backup.side_effect = OSError('disk full')
        with self.assertRaises(OSError):
            deploy.switch(self.new)
        self.assert_current(self.old)
        self.assertEqual(self.store.read_bytes(), before)
        self.assertNotIn(('start', self.new), self.events)

    def test_failed_proxy_check_does_not_cycle_restored_code(self):
        self.pending.write_text(str(self.old))
        self.healthy.side_effect = RuntimeError('proxy down')
        for _ in range(2):
            with self.assertRaises(RuntimeError):
                deploy.recover()
        self.assertNotIn(('stop', self.old), self.events)
        self.assertTrue(self.pending.exists())

    def test_failed_build_backs_off_and_leaves_writer_running(self):
        self.build.side_effect = RuntimeError('failed checks')
        with self.assertRaises(RuntimeError):
            deploy.update()
        deploy.update()
        self.build.assert_called_once()
        self.service.assert_not_called()
        self.assert_current(self.old)

    def test_current_revision_skips_build(self):
        self.main_sha.return_value = OLD
        deploy.update()
        self.build.assert_not_called()
        self.service.assert_not_called()
        self.assert_current(self.old)

    def test_direct_push_skips_build(self):
        self.merged_pr.return_value = None
        deploy.update()
        self.merged_pr.assert_called_once_with(NEW)
        self.build.assert_not_called()
        self.service.assert_not_called()
        self.assert_current(self.old)

    def test_superseded_build_leaves_service_untouched(self):
        def build(*args):
            self.main_sha.return_value = LATER
            return self.new

        self.build.side_effect = build
        deploy.update()
        self.build.assert_called_once_with(NEW, 42, OLD)
        self.service.assert_not_called()
        self.assert_current(self.old)

    def test_verified_merge_switches_to_built_revision(self):
        deploy.update()
        self.build.assert_called_once_with(NEW, 42, OLD)
        self.assert_current(self.new)
        self.assertEqual(self.previous.resolve(strict=True), self.old)


if __name__ == '__main__':
    unittest.main()
