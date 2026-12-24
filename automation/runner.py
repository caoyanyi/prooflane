#!/usr/bin/env python3
"""Bounded serial Codex development, TDD evidence and scheduled Git releases.

The model edits an isolated worktree. This controller owns commits and release gates.
Only the controller can advance a ticket, and dates never override failed tests.
"""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import time
from datetime import datetime
from zoneinfo import ZoneInfo
from policy import release_slots, eligible, validate_changes, red_is_behavioral, can_publish

REPO = Path(os.environ.get('PROOFLANE_REPO', Path(__file__).resolve().parents[1])).resolve()
STATE = Path(os.environ.get('PROOFLANE_AUTOMATION_DIR', '/data/prooflane-automation')).resolve()
TZ = ZoneInfo('Asia/Shanghai')


def now():
    return datetime.now(TZ)


def read_json(path, default=None):
    return json.loads(path.read_text()) if path.exists() else default


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n')
    os.chmod(temporary, 0o600)
    temporary.replace(path)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def git(cwd, *args):
    return subprocess.check_output(['git', '-C', str(cwd), *args], text=True, stderr=subprocess.STDOUT).strip()


def changed(cwd):
    names = git(cwd, 'diff', 'HEAD', '--name-only', '-z').split('\0')
    names += git(cwd, 'ls-files', '--others', '--exclude-standard', '-z').split('\0')
    paths = sorted(set(p for p in names if p))
    if any((cwd / p).is_symlink() for p in paths):
        raise RuntimeError('Changed symlinks are not allowed in automated tickets')
    return paths


class Campaign:
    def __init__(self):
        os.umask(0o077)
        STATE.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.plan = read_json(REPO / 'automation/campaign.json')
        self.start = datetime.fromisoformat(self.plan['start'])
        self.end = datetime.fromisoformat(self.plan['end'])
        self.state = read_json(STATE / 'state.json', {'tickets': {}, 'last_release': None})
        self.deadline = min(time.time() + self.plan['session_minutes'] * 60, self.end.timestamp())
        self.logdir = STATE / 'logs' / now().strftime('%Y%m%d-%H%M%S')
        self.logdir.mkdir(parents=True, exist_ok=True)
        self.counter = 0

    def save(self):
        self.state['updated_at'] = now().isoformat()
        write_json(STATE / 'state.json', self.state)

    def paused(self):
        return read_json(STATE / 'control.json', {}).get('paused', False)

    def guard(self):
        if not eligible(now(), self.start, self.end, self.paused()):
            raise RuntimeError('Campaign is paused, outside its date range, or expired')
        if time.time() >= self.deadline:
            raise RuntimeError('Session runtime limit reached; work preserved for next session')

    def command(self, args, cwd=REPO, timeout=600, prompt=None, label='command'):
        self.guard()
        self.counter += 1
        logfile = self.logdir / f'{self.counter:02d}-{label}.log'
        inputfile = self.logdir / f'{self.counter:02d}-{label}.input'
        if prompt is not None:
            inputfile.write_text(prompt)
        env = os.environ.copy()
        env.update({'GIT_SSH_COMMAND': 'ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=15',
                    'PROOFLANE_PREVIEW_PATH': 'test-results/preview.png'})
        limit = min(time.time() + timeout, self.deadline)
        with logfile.open('w') as output, (inputfile.open() if prompt is not None else open(os.devnull)) as stdin:
            process = subprocess.Popen(args, cwd=cwd, env=env, stdin=stdin, stdout=output, stderr=subprocess.STDOUT, start_new_session=True)
            try:
                while process.poll() is None:
                    if time.time() >= limit or self.paused() or now() >= self.end or logfile.stat().st_size > 30_000_000:
                        raise RuntimeError(f'{label}: time/pause/log limit reached')
                    time.sleep(1)
            except BaseException:
                try:
                    os.killpg(process.pid, signal.SIGTERM)
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.wait()
                except ProcessLookupError:
                    pass
                raise
        result = {'command': args, 'code': process.returncode, 'log': str(logfile), 'sha256': digest(logfile), 'at': now().isoformat()}
        if prompt is not None:
            inputfile.unlink(missing_ok=True)
        return result

    def checked(self, args, cwd=REPO, timeout=600, label='check'):
        result = self.command(args, cwd, timeout=timeout, label=label)
        if result['code']:
            raise RuntimeError(f'{label} failed with exit {result["code"]}; see {result["log"]}')
        return result

    def agent(self, cwd, prompt, phase, timeout):
        summary = self.logdir / f'{phase}-summary.txt'
        args = ['codex', '-a', 'never', '-s', 'read-only' if phase == 'review' else 'workspace-write',
                '-c', 'sandbox_workspace_write.network_access=true', 'exec', '--ephemeral', '--color', 'never',
                '-C', str(cwd), '-o', str(summary)]
        if phase == 'review':
            args.extend(['--output-schema', str(REPO / 'automation/review.schema.json')])
        args.append('-')
        result = self.command(args, cwd, timeout=timeout, prompt=prompt, label=phase)
        if result['code']:
            raise RuntimeError(f'Codex {phase} failed; see {result["log"]}')
        return summary.read_text() if summary.exists() else ''

    def sync(self):
        if git(REPO, 'branch', '--show-current') != 'main' or git(REPO, 'status', '--porcelain'):
            raise RuntimeError('Main checkout must be clean and on main; owner changes preserved')
        if git(REPO, 'remote', 'get-url', 'origin') != self.plan['remote']:
            raise RuntimeError('Origin differs from the owner-authorized repository')
        self.checked(['git', 'fetch', 'origin', 'main', '--tags'], label='fetch')
        local, remote = git(REPO, 'rev-parse', 'main'), git(REPO, 'rev-parse', 'origin/main')
        # A push may have failed after local publication. Only the recorded candidate may differ.
        publishing = next((t for t in self.state['tickets'].values() if t.get('phase') == 'publishing'), None)
        if local != remote and not (publishing and local == publishing.get('candidate')):
            self.checked(['git', 'merge', '--ff-only', 'origin/main'], label='sync-main')
            if git(REPO, 'rev-parse', 'main') != remote:
                raise RuntimeError('Local main has unpublished owner commits; stopping for review')

    def ticket(self):
        slots = release_slots(self.start, self.end)
        if len(slots) != len(self.plan['tickets']):
            raise RuntimeError('Release calendar and ticket count differ')
        for spec, slot in zip(self.plan['tickets'], slots):
            if spec['version'] != slot['version']:
                raise RuntimeError('Ticket version does not match release calendar')
            state = self.state['tickets'].setdefault(spec['version'], {'phase': 'pending', 'failures': 0})
            if state['phase'] != 'published':
                return spec | slot, state
        return None, None

    def commit(self, cwd, paths, message):
        self.checked(['git', 'add', '--', *paths], cwd, label='stage')
        self.checked(['git', '-c', 'user.name=Prooflane Automation', '-c', 'user.email=prooflane@localhost', 'commit', '-m', message], cwd, label='commit')
        return git(cwd, 'rev-parse', 'HEAD')

    def setup(self, spec, state):
        version = spec['version']
        worktree = STATE / 'worktrees' / version
        branch = f'auto/v{version}'
        if state['phase'] == 'pending':
            if worktree.exists():
                raise RuntimeError('Unrecorded worktree exists; inspect before retrying')
            worktree.parent.mkdir(parents=True, exist_ok=True)
            self.checked(['git', 'worktree', 'add', '-b', branch, str(worktree), 'main'], label='worktree')
            state.update({'phase': 'red', 'base': git(REPO, 'rev-parse', 'main'), 'worktree': str(worktree), 'branch': branch})
            self.save()
        worktree = Path(state['worktree'])
        modules = worktree / 'node_modules'
        if not modules.exists():
            modules.symlink_to(REPO / 'node_modules', target_is_directory=True)
        if not (REPO / 'node_modules/.bin/tsx').exists():
            raise RuntimeError('Dependencies missing: run npm ci in the main checkout')
        return worktree

    def instructions(self, spec, state):
        return (f"Owner-authorized TDD ticket v{spec['version']}: {spec['title']}\n"
                f"Acceptance criteria:\n" + '\n'.join('- ' + s for s in spec['acceptance']) +
                f"\nWork only in this assigned worktree. Base commit: {state['base']}. Read AGENTS.md. "
                "Never modify the live checkout or scheduler. Do not use other agents. No git commits, pushes, version bumps, dependency changes, workflow changes or edits to existing tests. "
                "Never call paid model APIs or inspect credentials. No system service changes. Keep source code readable. "
                f"\nPrior attempt: {state.get('last_error', 'none')}.\n")

    def red(self, spec, state, cwd):
        test_file = f"tests/iteration-{spec['version'].replace('.', '_')}.test.ts"
        state['test_file'] = test_file
        if not state.get('baseline_checked'):
            state['baseline_test'] = self.checked(['npm', 'test'], cwd, label='baseline-tests')
            state['baseline_checked'] = True
            self.save()
        head = git(cwd, 'rev-parse', 'HEAD')
        prompt = self.instructions(spec, state) + (
            f"\nRED PHASE ONLY. Create {test_file}; it is the ONLY file you may change. Write meaningful node:test/supertest tests covering the ticket through existing public boundaries. "
            "Do not create production modules, stubs or scratch files. Avoid importing missing new modules; exercise existing API/functions so the failure is an intended assertion, not an import or syntax error. "
            "At least one real acceptance expectation must fail on current code. No skip/todo/only, dummy assertions or tests that simply mirror implementation. "
            "Use local protocol fixtures where needed. Save the file and explain why it fails; the controller will independently execute it.")
        self.agent(cwd, prompt, 'red', 1200)
        if git(cwd, 'rev-parse', 'HEAD') != head:
            raise RuntimeError('Agent changed Git history in red phase')
        paths = changed(cwd)
        validate_changes(paths, phase='red', test_file=test_file)
        path = cwd / test_file
        if not path.is_file() or re.search(r'\b(?:it|test|describe)\.(?:skip|todo|only)\b', path.read_text()):
            raise RuntimeError('Required red test missing or disabled')
        result = self.command(['node_modules/.bin/tsx', '--test', '--test-reporter=tap', test_file], cwd, timeout=180, label='red-test')
        if not red_is_behavioral(result['code'], Path(result['log']).read_text()):
            raise RuntimeError(f'Red phase is not a confirmed behavioral assertion failure; see {result["log"]}')
        state.update({'red': result, 'test_sha256': digest(path)})
        state['red_commit'] = self.commit(cwd, [test_file], f"test: specify v{spec['version']} acceptance before implementation")
        state['phase'] = 'green'
        self.save()

    def frozen_tests(self, state, cwd):
        if digest(cwd / state['test_file']) != state['test_sha256']:
            raise RuntimeError('Frozen red-phase acceptance tests changed; gate rejected')

    def full_checks(self, cwd, state, prefix):
        self.frozen_tests(state, cwd)
        results = [self.checked(['npm', 'run', 'check'], cwd, timeout=600, label=prefix + '-check'),
                   self.checked(['npm', 'run', 'test:e2e'], cwd, timeout=600, label=prefix + '-browser')]
        self.frozen_tests(state, cwd)
        return results

    def green(self, spec, state, cwd):
        self.frozen_tests(state, cwd)
        head = git(cwd, 'rev-parse', 'HEAD')
        prompt = self.instructions(spec, state) + (
            f"\nGREEN PHASE. The controller independently observed the red failure. Frozen test: {state['test_file']}; do not edit it or any other tests. "
            f"Read red log {state['red']['log']} and previous failure logs if needed. "
            "Implement all criteria with the smallest coherent change. Allowed files: server/, shared/, web/, cli/, ordinary feature docs/ and README.md/README.zh-CN.md. "
            "Do not change package.json, package-lock.json, automation/, scripts/, AGENTS.md, workflows, docs/tdd/, docs/releases/ or campaign documentation. "
            "Use existing dependencies only. Current package version is read from package.json; the controller will bump it later, so never hardcode the ticket version. "
            "Run focused tests and refactor once green. The controller also runs all existing tests, types, build and browser checks. "
            "New UI flows must work with current browser tests. If a protected scope blocks a necessary change, explain the blocker instead of bypassing it. "
            "Finish with user-visible changes, verification commands and known limitations.")
        summary = self.agent(cwd, prompt, 'green', 2100)
        if git(cwd, 'rev-parse', 'HEAD') != head:
            raise RuntimeError('Agent changed Git history in green phase')
        self.frozen_tests(state, cwd)
        validate_changes(changed(cwd), phase='green', test_file=state['test_file'])
        state['green_checks'] = self.full_checks(cwd, state, 'green')
        review_prompt = self.instructions(spec, state) + (
            f"\nREAD-ONLY REVIEW. Inspect git diff {state['base']} and the uncommitted implementation. "
            "Check every acceptance criterion, correctness, backward compatibility, secret handling and honest cost/Demo semantics. "
            "Do not modify files or run model APIs. Return the supplied JSON schema. approved=true only when no material blockers remain; blockers must be concrete. "
            "Do not approve missing behavior just because tests pass. The controller already ran full checks.\nImplementation summary:\n" + summary)
        before = changed(cwd)
        before_diff = git(cwd, 'diff', 'HEAD')
        review = json.loads(self.agent(cwd, review_prompt, 'review', 600))
        if changed(cwd) != before or git(cwd, 'diff', 'HEAD') != before_diff or git(cwd, 'rev-parse', 'HEAD') != head:
            raise RuntimeError('Read-only review modified the candidate')
        if review.get('approved') is not True or review.get('blockers'):
            raise RuntimeError('Review rejected: ' + json.dumps(review, ensure_ascii=False))
        state['review'] = review
        state['summary'] = summary[-18000:]
        evidence = {'ticket': spec['version'], 'title': spec['title'], 'base': state['base'],
                    'red_commit': state['red_commit'], 'red': state['red'], 'frozen_test_sha256': state['test_sha256'],
                    'green': state['green_checks'], 'review': review, 'recorded_at': now().isoformat()}
        # Public evidence uses log basenames; full local paths/log contents stay in the private state directory.
        public = json.loads(json.dumps(evidence))
        for item in [public['red'], *public['green']]:
            item['log'] = Path(item['log']).name
        evidence_path = f"docs/tdd/v{spec['version']}.json"
        target = cwd / evidence_path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(public, ensure_ascii=False, indent=2) + '\n')
        state['green_commit'] = self.commit(cwd, changed(cwd), f"feat: {spec['title']} (v{spec['version']} TDD green)")
        state['phase'] = 'version'
        self.save()

    def version(self, spec, state, cwd):
        # Only version fields may be changed by npm, never dependency declarations.
        before_package = json.loads(git(cwd, 'show', f"{state['green_commit']}:package.json"))
        before_lock = json.loads(git(cwd, 'show', f"{state['green_commit']}:package-lock.json"))
        current = read_json(cwd / 'package.json')
        if current['version'] != spec['version']:
            self.checked(['npm', 'version', spec['version'], '--no-git-tag-version', '--ignore-scripts'], cwd, label='version')
        after_package, after_lock = read_json(cwd / 'package.json'), read_json(cwd / 'package-lock.json')
        before_package['version'] = spec['version']
        before_lock['version'] = spec['version']
        before_lock['packages']['']['version'] = spec['version']
        if before_package != after_package or before_lock != after_lock:
            raise RuntimeError('Version preparation changed dependencies or other package metadata')
        state['release_checks'] = self.full_checks(cwd, state, 'release')
        notes = (f"# v{spec['version']} — {spec['title']}\n\n"
                 f"Target: {spec['due'].isoformat()}. Ready: {now().isoformat()}.\n\n" +
                 '\n'.join('- ' + a for a in spec['acceptance']) +
                 f"\n\nTDD evidence: [v{spec['version']}](../tdd/v{spec['version']}.json). "
                 "Automated local checks passed; remote CI must be checked separately. No paid model calls were used.\n\n" +
                 '## Implementation notes\n\n' + state['summary'] + '\n')
        note_path = cwd / f"docs/releases/v{spec['version']}.md"
        note_path.parent.mkdir(parents=True, exist_ok=True)
        note_path.write_text(notes)
        changelog = cwd / 'CHANGELOG.md'
        marker = f"## {spec['version']} —"
        if marker not in changelog.read_text():
            changelog.write_text(changelog.read_text().replace('# Changelog\n',
                f"# Changelog\n\n{marker} {spec['title']}\n\nSee [release notes](docs/releases/v{spec['version']}.md) and TDD evidence.\n", 1))
        state['candidate'] = self.commit(cwd, ['package.json', 'package-lock.json', 'CHANGELOG.md', str(note_path.relative_to(cwd))], f"chore(release): prepare v{spec['version']}")
        if git(cwd, 'status', '--porcelain'):
            raise RuntimeError('Candidate worktree has unexpected changes after release checks')
        state.update({'phase': 'ready', 'gates': True, 'ready_at': now().isoformat(), 'failures': 0})
        self.save()

    def publish(self, spec, state, cwd):
        if not state.get('gates'):
            raise RuntimeError('Candidate has no completed verification gates')
        if not state.get('branch_pushed'):
            self.checked(['git', 'push', 'origin', state['branch']], cwd, label='push-candidate')
            state['branch_pushed'] = True
            self.save()
        if state['phase'] == 'ready':
            last = datetime.fromisoformat(self.state['last_release']) if self.state['last_release'] else None
            if not can_publish(now=now(), due=spec['due'], last_release=last, ready=True, gates=state.get('gates', False), base_matches=git(REPO,'rev-parse','main') == state['base']):
                if git(REPO,'rev-parse','main') != state['base']:
                    raise RuntimeError('Main advanced since ticket base; candidate preserved for revalidation')
                self.state['status'] = f"ready: v{spec['version']} waiting for release date or 48-hour minimum interval"
                self.save()
                return
            if git(cwd, 'rev-parse', 'HEAD') != state['candidate'] or git(cwd, 'status', '--porcelain'):
                raise RuntimeError('Candidate changed after verification')
            state['phase'] = 'publishing'
            self.save()
        self.checked(['git', 'merge', '--ff-only', state['branch']], label='merge-release')
        tag = f"v{spec['version']}"
        tags = git(REPO, 'tag', '--list', tag)
        if tags:
            if git(REPO, 'rev-list', '-n', '1', tag) != state['candidate']:
                raise RuntimeError('Existing release tag points at a different commit')
        else:
            self.checked(['git', '-c', 'user.name=Prooflane Automation', '-c', 'user.email=prooflane@localhost',
                          'tag', '-a', tag, '-m', spec['title']], label='tag-release')
        self.checked(['git', 'push', '--atomic', 'origin', 'main', f'refs/tags/{tag}'], label='push-release')
        refs = self.checked(['git', 'ls-remote', 'origin', 'refs/heads/main', f'refs/tags/{tag}^{{}}'], label='verify-remote')
        lines = Path(refs['log']).read_text().splitlines()
        actual = dict(line.split()[::-1] for line in lines if len(line.split()) == 2 and re.fullmatch(r'[0-9a-f]{40,64}', line.split()[0]))
        if actual.get('refs/heads/main') != state['candidate'] or actual.get(f'refs/tags/{tag}^{{}}') != state['candidate']:
            raise RuntimeError('Remote release refs did not match the tested candidate')
        state.update({'phase': 'published', 'published_at': now().isoformat(), 'failures': 0})
        self.state['last_release'] = state['published_at']
        self.state['status'] = f'published {tag}'
        self.save()

    def tick(self):
        if now() >= self.end:
            self.state['status'] = 'expired: two-month campaign completed; no further model calls'
            self.save()
            subprocess.run(['systemctl', 'disable', '--now', 'prooflane-iterate.timer'], capture_output=True)
            return
        if not eligible(now(), self.start, self.end, self.paused()):
            self.state['status'] = 'paused or not started'
            self.save()
            return
        spec, state = self.ticket()
        if not spec:
            self.state['status'] = 'all planned releases published; waiting for campaign expiry'
            self.save()
            return
        if state['failures'] >= self.plan['max_consecutive_failures']:
            self.state['status'] = f"blocked v{spec['version']}: three failed sessions; inspect logs and resume explicitly"
            self.save()
            return
        try:
            self.state['status'] = f"running v{spec['version']} / {state['phase']}"
            self.save()
            self.sync()
            cwd = self.setup(spec, state)
            if state['phase'] == 'red':
                self.red(spec, state, cwd)
            if state['phase'] == 'green':
                self.green(spec, state, cwd)
            if state['phase'] == 'version':
                self.version(spec, state, cwd)
            if state['phase'] in ('ready', 'publishing'):
                self.publish(spec, state, cwd)
        except Exception as error:
            state['failures'] += 1
            state['last_error'] = str(error)[-4000:]
            state['last_log_dir'] = str(self.logdir)
            self.state['status'] = f"failed v{spec['version']} ({state['failures']}/3): {state['last_error']}"
            self.save()
            print(self.state['status'], flush=True)
            raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['tick', 'status', 'calendar', 'pause', 'resume'])
    args = parser.parse_args()
    campaign = Campaign()
    if args.action == 'calendar':
        for ticket, slot in zip(campaign.plan['tickets'], release_slots(campaign.start, campaign.end)):
            print(f"{slot['due'].strftime('%Y-%m-%d %H:%M %Z')}  v{slot['version']}  {ticket['title']}")
    elif args.action == 'status':
        print(json.dumps({'control': read_json(STATE / 'control.json', {}), 'end': campaign.plan['end'], **campaign.state}, ensure_ascii=False, indent=2))
    elif args.action in ('pause', 'resume'):
        write_json(STATE / 'control.json', {'paused': args.action == 'pause', 'at': now().isoformat()})
        if args.action == 'resume':
            lock = (STATE / 'campaign.lock').open('a')
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            for ticket in campaign.state['tickets'].values():
                if ticket['phase'] != 'published':
                    ticket['failures'] = 0
            campaign.save()
        print('paused' if args.action == 'pause' else 'resumed; next scheduled session will run')
    else:
        lock = (STATE / 'campaign.lock').open('a')
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print('Another iteration session is active; skipped')
            return
        campaign.tick()


if __name__ == '__main__':
    main()
