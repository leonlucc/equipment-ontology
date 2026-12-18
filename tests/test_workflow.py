"""Use two local clones, a bare origin and a fake GitHub API. No network."""
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
REPO = 'example/equipment'
URL = 'https://github.com/example/equipment/pull/12'


class WorkflowTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.origin = self.base / 'origin.git'
        self.a, self.b = self.base / 'alice', self.base / 'bob'
        self.addCleanup(os.chdir, Path.cwd())
        env = patch.dict(os.environ, GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM='1',
                         GIT_AUTHOR_NAME='Test', GIT_COMMITTER_NAME='Test',
                         GIT_AUTHOR_EMAIL='dev@example.org', GIT_COMMITTER_EMAIL='dev@example.org')
        env.start()
        self.addCleanup(env.stop)
        self.git('init', '--bare', '-b', 'main', self.origin)
        self.git('clone', self.origin, self.a)
        os.chdir(self.a)
        (self.a / 'ROADMAP.md').write_text(
            '| `bug/EO-T01` [Fix](#t01) | files | tests |\n'
            '| 分支与任务 | 依赖 | 验收 |\n'
            '| `feat/EO-T02` [Next](#t02) | EO-T01 | tests |\n', encoding='utf-8')
        self.git('add', 'ROADMAP.md')
        self.git('commit', '-m', 'base')
        self.git('push', 'origin', 'main')
        self.git('clone', self.origin, self.b)
        self.entry = runpy.run_path(str(ROOT / 'taskflow'))['main']
        self.ctx = self.entry.__globals__
        self.original = self.ctx['run']
        self.ctx.update(repository=lambda: REPO, run=self.fake_run, check=lambda: None)
        self.pulls = []
        self.writes = []

    def git(self, *args):
        return subprocess.run(['git', *args], capture_output=True, check=True, text=True).stdout.strip()

    def fake_run(self, *args, capture=False):
        if args[0] != 'gh':
            return self.original(*args, capture=capture)
        if '--paginate' in args:
            return '\n'.join(map(json.dumps, self.pulls))
        if 'POST' in args:
            self.git('--git-dir', self.origin, 'update-ref', args[-3][4:], args[-1][4:], '')
        elif 'create' in args:
            self.pulls.append([REPO, args[args.index('--head') + 1], 'open', None, URL])
            self.writes.append('create')
        elif 'PATCH' in args:
            self.assertIn('repos/example/equipment/pulls/12', args)
            self.writes.append('update')
        else:
            self.fail(str(args))

    def invoke(self, *args):
        self.ctx['ROOT'] = Path.cwd()
        with patch.object(sys, 'argv', ['taskflow', *args]):
            self.entry()

    def test_other_project(self):
        rows = self.ctx['tasks'](
            '| Task | Dependencies | Done |\n'
            '|---|---|---|\n'
            '| `feat/API-42` [API](#api) | - | test |\n'
            '| `bug/FIX7` [Fix](#fix) | API-42 | test |')
        self.assertEqual(rows['FIX7'], ('bug/FIX7', 'Fix', ['API-42']))

    def test_competing_claims(self):
        base = self.git('rev-parse', 'HEAD')
        with self.assertRaisesRegex(SystemExit, '等待 EO-T01'):
            self.invoke('claim', 'EO-T02')
        self.invoke('claim', 'EO-T01')
        os.chdir(self.b)
        with self.assertRaisesRegex(SystemExit, '已认领'):
            self.invoke('claim', 'EO-T01')
        # A second agent with stale availability still cannot create the same ref.
        with self.assertRaises(subprocess.CalledProcessError):
            self.ctx['claim'](REPO, base, 'bug/EO-T01')
        self.assertEqual(self.git('branch', '--show-current'), 'main')

    def test_submit_retry_and_unlock(self):
        self.invoke('claim', 'EO-T01')
        Path('fix').write_text('change')
        with self.assertRaisesRegex(SystemExit, '未暂存'):
            self.invoke('submit', 'fix')
        self.git('add', 'fix')
        with patch.dict(self.ctx, check=lambda: sys.exit('failed checks')):
            with self.assertRaisesRegex(SystemExit, 'failed checks'):
                self.invoke('submit', 'fix')
        self.assertEqual(self.git('rev-parse', 'HEAD'), self.git('rev-parse', 'main'))
        self.invoke('submit', 'fix')
        head = self.git('rev-parse', 'HEAD')
        self.invoke('submit', 'retry')
        self.assertEqual(self.writes, ['create', 'update'])
        self.assertEqual(self.git('--git-dir', self.origin, 'rev-parse', 'bug/EO-T01'), head)
        self.pulls[0][2:4] = ['closed', '2026-01-01']
        os.chdir(self.b)
        with self.assertRaisesRegex(SystemExit, '已合并'):
            self.invoke('claim', 'EO-T01')
        self.invoke('claim', 'EO-T02')
        self.assertEqual(self.git('branch', '--show-current'), 'feat/EO-T02')
