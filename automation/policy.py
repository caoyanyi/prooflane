"""Pure, testable scheduling and release gates. No model calls or credentials."""
from calendar import monthrange
from datetime import datetime, timedelta
from pathlib import PurePosixPath
import re


def add_months(value: datetime, count: int) -> datetime:
    year, month = divmod(value.year * 12 + value.month - 1 + count, 12)
    return value.replace(year=year, month=month + 1, day=min(value.day, monthrange(year, month + 1)[1]))


def release_slots(start: datetime, end: datetime) -> list[dict]:
    slots = []
    minor, patch = 1, 0
    for offset in range(3, 1000, 3):
        due = (start + timedelta(days=offset)).replace(hour=16, minute=0, second=0, microsecond=0)
        if due >= end:
            break
        if offset % 12 == 0:
            minor, patch = minor + 1, 0
        else:
            patch += 1
        slots.append({'version': f'0.{minor}.{patch}', 'due': due, 'kind': 'minor' if patch == 0 else 'patch'})
    return slots


def eligible(now: datetime, start: datetime, end: datetime, paused: bool) -> bool:
    return not paused and start <= now < end


def validate_changes(paths: list[str], *, phase: str, test_file: str) -> None:
    for path in paths:
        parts = PurePosixPath(path).parts
        if not parts or '..' in parts or path.startswith('/'):
            raise ValueError(f'Invalid changed path: {path}')
        if phase == 'red':
            allowed = path == test_file
        elif phase == 'green':
            allowed = (path.startswith(('server/', 'shared/', 'web/', 'cli/')) or path in ('README.md', 'README.zh-CN.md') or
                       path.startswith('docs/') and not path.startswith(('docs/tdd/', 'docs/releases/')) and path != 'docs/06-autonomous-iterations.zh-CN.md')
        else:
            raise ValueError('Unknown phase')
        if not allowed:
            raise ValueError(f'{phase} phase cannot change {path}')


def red_is_behavioral(code: int, output: str) -> bool:
    if code != 1 or not re.search(r'(?m)^not ok\s+\d+', output):
        return False
    if re.search(r'ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND|SyntaxError|ReferenceError|TransformError|Cannot find module|command not found|ETIMEDOUT|ECONNREFUSED', output):
        return False
    return bool(re.search(r'ERR_ASSERTION|AssertionError|expected .+got |Expected values', output, re.I))


def can_publish(*, now: datetime, due: datetime, last_release: datetime | None, ready: bool, gates: bool, base_matches: bool) -> bool:
    return (ready and gates and base_matches and now >= due and
            (last_release is None or now - last_release >= timedelta(hours=48)))
