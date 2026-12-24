"""Controller tests use temporary state and never call GitHub or a model."""
import json
from datetime import datetime
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from zoneinfo import ZoneInfo
import runner

TZ = ZoneInfo('Asia/Shanghai')


class RunnerTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.state_patch = patch.object(runner, 'STATE', Path(self.directory.name))
        self.state_patch.start()
        self.addCleanup(self.state_patch.stop)
        self.clock = patch.object(runner, 'now', return_value=datetime(2026,12,24,16,tzinfo=TZ))
        self.clock.start()
        self.addCleanup(self.clock.stop)

    def test_first_ticket_has_expected_branch_target_and_calendar(self):
        campaign = runner.Campaign()
        spec, state = campaign.ticket()
        self.assertEqual(spec['version'], '0.1.1')
        self.assertEqual(spec['due'], datetime(2026, 12, 27, 16, tzinfo=TZ))
        self.assertEqual(state['phase'], 'pending')

    def test_paused_tick_does_not_sync_or_call_model(self):
        campaign = runner.Campaign()
        runner.write_json(runner.STATE / 'control.json', {'paused': True})
        with patch.object(campaign, 'sync') as sync, patch.object(campaign, 'agent') as agent:
            campaign.tick()
            sync.assert_not_called()
            agent.assert_not_called()
        self.assertIn('paused', campaign.state['status'])

    def test_expiry_disables_timer_without_model_or_git_calls(self):
        campaign = runner.Campaign()
        with patch.object(runner, 'now', return_value=campaign.end), patch.object(campaign, 'sync') as sync, patch.object(campaign, 'agent') as agent, patch('runner.subprocess.run') as systemctl:
            campaign.tick()
            sync.assert_not_called()
            agent.assert_not_called()
            self.assertEqual(systemctl.call_args.args[0], ['systemctl', 'disable', '--now', 'prooflane-iterate.timer'])
        self.assertIn('expired', campaign.state['status'])

    def test_three_failed_sessions_stop_repeated_model_spend(self):
        campaign = runner.Campaign()
        _, state = campaign.ticket()
        state['failures'] = 3
        with patch.object(campaign, 'sync') as sync, patch.object(campaign, 'agent') as agent:
            campaign.tick()
            sync.assert_not_called()
            agent.assert_not_called()
        self.assertIn('blocked', campaign.state['status'])

    def test_failed_session_preserves_phase_and_error(self):
        campaign = runner.Campaign()
        with patch.object(campaign, 'sync', side_effect=RuntimeError('offline')):
            with self.assertRaisesRegex(RuntimeError, 'offline'):
                campaign.tick()
        state = json.loads((runner.STATE / 'state.json').read_text())
        self.assertEqual(state['tickets']['0.1.1']['phase'], 'pending')
        self.assertEqual(state['tickets']['0.1.1']['failures'], 1)

    def test_frozen_red_tests_cannot_be_weakened(self):
        campaign = runner.Campaign()
        directory = runner.STATE / 'workspace'
        directory.mkdir()
        test = directory / 'acceptance.ts'
        test.write_text('meaningful assertion')
        state = {'test_file': 'acceptance.ts', 'test_sha256': runner.digest(test)}
        campaign.frozen_tests(state, directory)
        test.write_text('assert.ok(true)')
        with self.assertRaisesRegex(RuntimeError, 'Frozen'):
            campaign.frozen_tests(state, directory)

    def test_ready_candidate_is_not_published_before_due(self):
        campaign = runner.Campaign()
        spec, state = campaign.ticket()
        state.update({'phase':'ready','base':'abc','branch_pushed':True,'gates':True})
        with patch.object(runner, 'git', return_value='abc'), patch.object(campaign,'checked') as command:
            campaign.publish(spec,state,Path(self.directory.name))
            command.assert_not_called()
        self.assertEqual(state['phase'],'ready')
        self.assertIn('waiting',campaign.state['status'])

    def test_ready_candidate_on_stale_base_is_never_force_merged(self):
        campaign = runner.Campaign()
        spec, state = campaign.ticket()
        state.update({'phase':'ready','base':'old','branch_pushed':True,'gates':True})
        with patch.object(runner, 'git', return_value='new'), patch.object(campaign,'checked') as command:
            with self.assertRaisesRegex(RuntimeError,'Main advanced'):
                campaign.publish(spec,state,Path(self.directory.name))
            command.assert_not_called()

    def test_claimed_ready_without_gates_is_rejected_not_waited_forever(self):
        campaign = runner.Campaign()
        spec, state = campaign.ticket()
        state.update({'phase':'ready','base':'abc','branch_pushed':True,'gates':False})
        with patch.object(runner,'git',return_value='abc'):
            with self.assertRaisesRegex(RuntimeError,'verification gates'):
                campaign.publish(spec,state,Path(self.directory.name))


if __name__ == '__main__':
    unittest.main()
