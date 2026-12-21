"""Rule diagnostics must resolve ABox IDs without guessing across namespaces."""
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import validate as v


class EdgeLocationTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.model = Path(tmp.name) / 'hydraulic-hoist'
        shutil.copytree(v.ROOT / 'assets/examples/hydraulic-hoist', self.model)
        self.abox = self.model / 'abox.pg'

    @unittest.skipUnless(shutil.which('souffle'), 'Soufflé is not installed')
    def test_relationship_warning(self):
        with (self.model / 'tbox.dl').open('a', encoding='utf-8') as rules:
            rules.write('\nwarning("CHECK_EDGE",R) :- relationship(R,A,B,C,D), R = "R007".\n')
        report = v.validate(self.model)
        self.assertEqual(report['status'], 'passed', report)
        diag, = [d for d in report['diagnostics'] if d['constraint_id'] == 'CHECK_EDGE']
        self.assertEqual(diag['file'], str(self.abox))
        self.assertEqual((diag['object_id'], diag['object_kind']), ('R007', 'edge'))
        self.assertEqual((diag['line'], diag['column']), (15, 1))

    def test_node_edge_collision_and_unknown_id(self):
        text = self.abox.read_text(encoding='utf-8').replace('R007:', 'P01:')
        self.abox.write_text(text, encoding='utf-8')
        expected = {'M01': ('node', 3, 1), 'R015': ('edge', 17, 1),
                    'P01': (None, None, None), 'unknown': (None, None, None)}
        results = [(29, obj, 'CHECK_ID', 'warning') for obj in expected]
        with patch.object(v, 'evaluate', return_value=(True, results)):
            report = v.validate(self.model)
        actual = {d['object_id']: (d.get('object_kind'), d['line'], d['column'])
                  for d in report['diagnostics'] if d['constraint_id'] == 'CHECK_ID'}
        self.assertEqual(actual, expected)
