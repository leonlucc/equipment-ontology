"""Declaration order must not affect domain rule resolution."""
import shutil
import tempfile
import unittest
from pathlib import Path

from scripts import validate as v


class RuleOrderTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.model = Path(tmp.name) / 'stepper-motor'
        shutil.copytree(v.ROOT / 'assets/examples/stepper-motor', self.model)

    def validate(self, source):
        (self.model / 'tbox.dl').write_text(source, encoding='utf-8')
        return v.validate(self.model)

    @unittest.skipUnless(shutil.which('souffle'), 'Soufflé is not installed')
    def test_forward_references(self):
        decl = '.decl mine(x:symbol)'
        rule = 'mine(X) :- equipment(X).'
        output = '.output mine'
        for lines in [(decl, rule, output), (rule, decl, output),
                      (output, 'mine(X) :- local_motor(X).', decl,
                       '.decl local_motor(x:symbol)', 'local_motor(X) :- equipment(X).')]:
            with self.subTest(lines=lines):
                report = self.validate('\n'.join(lines))
                self.assertEqual(report['status'], 'passed', report)
                self.assertEqual(report['derived']['mine'], [['motor_001']])

    def test_invalid_references_and_directives(self):
        decl = '.decl mine(x:symbol)'
        for source in ('mine(X) :- equipment(X).',
                       'mine(X) :- missing(X).\n' + decl,
                       '.output missing', decl + '\n' + decl,
                       '.decl equipment(x:symbol)', 'equipment(X) :- equipment(X).',
                       '.input mine\n' + decl, '.output equipment',
                       '.output mine(IO=file)\n' + decl):
            with self.subTest(source=source):
                report = self.validate(source)
                self.assertIn('EO-028', [d['id'] for d in report['diagnostics']])
