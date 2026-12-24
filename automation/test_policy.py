"""Acceptance tests for the autonomous release policy (written before implementation)."""
import unittest
from datetime import datetime
from zoneinfo import ZoneInfo
from policy import add_months, release_slots, eligible, validate_changes, red_is_behavioral, can_publish

TZ = ZoneInfo('Asia/Shanghai')

class PolicyTests(unittest.TestCase):
    def test_two_calendar_months_cross_year_and_clamp_month_end(self):
        self.assertEqual(add_months(datetime(2026,12,24,tzinfo=TZ),2), datetime(2027,2,24,tzinfo=TZ))
        self.assertEqual(add_months(datetime(2027,1,31,tzinfo=TZ),1).day,28)

    def test_release_cadence_is_three_days_and_minor_every_twelve(self):
        start=datetime(2026,12,24,tzinfo=TZ)
        slots=release_slots(start,add_months(start,2))
        self.assertEqual(len(slots),20)
        self.assertEqual(slots[0]['version'],'0.1.1')
        self.assertEqual(slots[3]['version'],'0.2.0')
        self.assertEqual(slots[-1]['version'],'0.6.0')
        self.assertTrue(all((b['due']-a['due']).days==3 for a,b in zip(slots,slots[1:])))
        self.assertTrue(all(s['due'].hour==16 for s in slots))
        self.assertLess(slots[-1]['due'],add_months(start,2))

    def test_paused_expired_and_not_started_campaign_does_not_run(self):
        start=datetime(2026,12,24,tzinfo=TZ);end=add_months(start,2)
        self.assertTrue(eligible(start,start,end,False))
        self.assertFalse(eligible(end,start,end,False))
        self.assertFalse(eligible(start,start,end,True))
        self.assertFalse(eligible(datetime(2026,12,23,tzinfo=TZ),start,end,False))

    def test_red_only_allows_ticket_tests_and_no_deletions(self):
        filename='tests/iteration-0_1_1.test.ts'
        validate_changes([filename],phase='red',test_file=filename)
        with self.assertRaises(ValueError): validate_changes([filename,'server/app.ts'],phase='red',test_file=filename)
        with self.assertRaises(ValueError): validate_changes(['tests/core.test.ts'],phase='red',test_file=filename)
        with self.assertRaises(ValueError): validate_changes(['../escape'],phase='green',test_file=filename)

    def test_green_cannot_change_tests_scheduler_dependencies_or_workflows(self):
        filename='tests/iteration-0_1_1.test.ts'
        validate_changes(['server/app.ts','shared/types.ts','web/src.tsx','docs/features.md'],phase='green',test_file=filename)
        for path in [filename,'tests/core.test.ts','automation/runner.py','scripts/service.sh','.github/workflows/ci.yml','package.json','package-lock.json','AGENTS.md','.env','.codex/config.toml','docs/tdd/fake.json','docs/06-autonomous-iterations.zh-CN.md']:
            with self.subTest(path=path):
                with self.assertRaises(ValueError): validate_changes([path],phase='green',test_file=filename)

    def test_red_requires_behavioral_failure_not_import_or_syntax_errors(self):
        self.assertTrue(red_is_behavioral(1,'not ok 1 - baseline persists\nerror: expected 200 "OK", got 404 "Not Found"'))
        self.assertTrue(red_is_behavioral(1,'not ok 1 - metadata\ncode: ERR_ASSERTION'))
        for code,log in [(0,'ok 1'),(1,'ERR_MODULE_NOT_FOUND\nnot ok 1\nERR_ASSERTION'),(1,'SyntaxError\nnot ok 1\nERR_ASSERTION'),(124,'not ok 1\nERR_ASSERTION'),(1,'not ok 1\nReferenceError: missingVar')]:
            with self.subTest(log=log):self.assertFalse(red_is_behavioral(code,log))

    def test_publish_requires_due_time_all_gates_clean_base_and_spacing(self):
        due=datetime(2026,12,27,16,tzinfo=TZ)
        args=dict(now=due,due=due,last_release=None,ready=True,gates=True,base_matches=True)
        self.assertTrue(can_publish(**args))
        for key,value in [('ready',False),('gates',False),('base_matches',False),('now',datetime(2026,12,27,15,tzinfo=TZ)),('last_release',datetime(2026,12,26,16,tzinfo=TZ))]:
            with self.subTest(key=key):self.assertFalse(can_publish(**(args|{key:value})))

if __name__=='__main__':unittest.main()
