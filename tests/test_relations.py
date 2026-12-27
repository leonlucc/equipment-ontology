"""TBox relationship declarations and PG edge diagnostics."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from scripts import validate as v

BASE = """version: "0.1.0"
types:
  Equipment:
    name: 设备
    attributes: {name: {data_type: string}}
  Controller: {name: 控制器}
  Actuator: {name: 执行器}
  Cylinder: {name: 液压缸, extends: [Actuator]}
  Pump: {name: 泵}
"""
SPEC = """relations:
  RELATIONSHIP:
    name: 关系
    attributes:
      line_id: {data_type: string}
  INTERLOCK:
    name: 联锁
    direction: directed
    endpoints:
      - {a: [Controller], b: [Actuator]}
      - {a: [Pump], b: [Controller]}
    attributes:
      signal_id: {data_type: string, required: true}
      pressure: {data_type: number, range: {min: 0, min_inclusive: false}}
      flags: {data_type: boolean, multiple: true}
      mode: {data_type: string, enum: [local, remote]}
"""
NODES = 'K :Controller\nC :Cylinder\n'
EDGE = 'R: K -> C :INTERLOCK signal_id:"IL-001"'
MODEL = BASE + SPEC


class Relations(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def write(self, model, pg):
        (self.root / 'tbox.yaml').write_text(model, encoding='utf-8')
        (self.root / 'abox.pg').write_text(pg + '\n', encoding='utf-8')

    def check(self, edge=EDGE, model=MODEL, nodes=NODES):
        self.write(model, nodes + edge)
        with patch.object(v, 'evaluate', return_value=(True, [])):
            return v.validate(self.root)['diagnostics']

    def test_removed_policy_is_rejected(self):
        for mode in ('compatible', 'strict'):
            d, = self.check(model=MODEL + f'relation_policy: {mode}\n')
            self.assertEqual(d['id'], 'EO-022')

    def test_endpoint_duplicates_compare_ordered_lists(self):
        first = '{a: [Controller, Pump], b: [Actuator]}'
        for second, expected in [
            ('{b: [Actuator], a: [Controller, Pump]}', ['EO-022']),
            ('{a: [Pump, Controller], b: [Actuator]}', []),
            ('{a: [Actuator], b: [Controller, Pump]}', []),
        ]:
            with self.subTest(second=second):
                model = MODEL + f"""  FLUID:
    direction: undirected
    endpoints: [{first}, {second}]
"""
                self.assertEqual([d['id'] for d in self.check(model=model)], expected)

    def test_definition_errors(self):
        for old, new, code in [
            ('INTERLOCK', 'bad', 22),
            ('INTERLOCK', 'IS_A', 34), ('INTERLOCK', 'LOCATED_IN', 34),
            ('[Controller]', '[Unknown]', 34), ('[Actuator]', '[]', 22),
            ('signal_id', 'relationship_id', 22),
            ('string, required', 'integer, required', 22),
            ('min: 0', 'min: 2, max: 1', 34), ('local', 'Bad', 34),
            ('directed', 'both', 22), ('direction:', 'name: 重复\n    direction:', 21),
        ]:
            with self.subTest(new=new):
                model = BASE + SPEC.replace(old, new, 1)
                d, = self.check(model=model)
                self.assertEqual(d['id'], f'EO-{code:03d}')
                self.assertTrue(d['file'].endswith('tbox.yaml'))
                self.assertGreater(d['line'], len(BASE.splitlines()))
                if new == '[Unknown]':
                    self.assertEqual(model.splitlines()[d['line']-1][d['column']-1:][:7], 'Unknown')

    def test_abstract_root_and_no_explicit_parents(self):
        for model in [
            BASE + 'relations: {FLUID: {}}',
            BASE + 'relations: {RELATIONSHIP: {}}',
            MODEL.replace('name: 关系', 'name: 关系\n    direction: directed'),
            MODEL.replace('name: 关系', 'name: 关系\n    endpoints: [{a: [Pump], b: [Pump]}]'),
            MODEL + '  CUSTOM: {}',
            MODEL + '  FLUID: {extends: [RELATIONSHIP]}',
            MODEL + '  FLUID: {extends: [INTERLOCK]}',
            MODEL + '  FLUID: {extends: [RELATIONSHIP, INTERLOCK]}',
        ]:
            with self.subTest(model=model):
                d, = self.check(model=model)
                self.assertEqual(d['id'], 'EO-022')
        d, = self.check('R: K -> C :RELATIONSHIP')
        self.assertEqual(d['reason_code'], 'ABSTRACT_RELATION')

    def test_closed_attributes_and_implicit_inheritance(self):
        model = BASE + """relations:
  CONTAINS: {}
  FLUID:
    attributes:
      x: {data_type: number, range: {max: 3}, required: false}
  RELATIONSHIP:
    name: 关系
    attributes:
      x: {data_type: number, multiple: true, required: true, range: {min: 0}}
"""
        for label in ('CONTAINS', 'FLUID'):
            edge = 'R: K -> C :' + label
            self.assertEqual(self.check(edge + ' x:0,2', model), [])
            for suffix, reason in [('', 'MISSING_REQUIRED'), (' x:-1', 'OUT_OF_RANGE'),
                                   (' x:1 typo:2', 'UNDECLARED_ATTRIBUTE'), (' x:true', 'TYPE_MISMATCH')]:
                d, = self.check(edge + suffix, model)
                self.assertEqual((d['reason_code'], d['object_kind']), (reason, 'edge'))
        d, = self.check('R: K -- C :FLUID x:4', model)
        self.assertEqual(d['reason_code'], 'OUT_OF_RANGE')
        self.assertEqual(self.check('R: K -> C :CONTAINS x:4', model), [])
        for bad in (model.replace('max: 3', 'max: -1'),
                    model.replace('required: false', 'multiple: false'),
                    MODEL.replace('signal_id: {data_type: string', 'line_id: {data_type: number')):
            d, = self.check(model=bad)
            self.assertEqual(d['id'], 'EO-034')

    def test_conflict_locates_both_attribute_declarations(self):
        model = MODEL.replace('signal_id: {data_type: string', 'line_id: {data_type: number')
        d, = self.check(model=model)
        self.assertEqual(d['id'], 'EO-034')
        self.assertIn('INTERLOCK.line_id', d['reason'])
        self.assertIn('RELATIONSHIP.line_id', d['reason'])
        positions = [(i, line.index('line_id') + 1) for i, line in enumerate(model.splitlines(), 1)
                     if 'line_id:' in line]
        self.assertEqual([(loc['line'], loc['column']) for loc in (d['related_location'], d)], positions)

    def test_builtin_rules(self):
        for label in ('DETECTION', 'CONTAINS'):
            model = MODEL.replace('INTERLOCK', label)
            d, = self.check(model=model.replace('directed', 'undirected'))
            self.assertEqual(d['id'], 'EO-034')
            d, = self.check(edge=f'R: K -- C :{label} signal_id:"ok"', model=model)
            self.assertEqual(d['id'], 'EO-010')
        for label in sorted(v.types_model.BUILTIN_RELATIONS):
            edge = f'R: K -> C :{label}'
            d, = self.check(edge)
            self.assertEqual(d['id'], 'EO-035')
            self.assertEqual(self.check(edge, MODEL + f'  {label}: {{}}\n'), [])

    def test_inheritance_multi_type_and_direction(self):
        self.assertEqual(self.check(), [])
        self.assertEqual(self.check(nodes=NODES.replace(':Cylinder', ':Pump :Cylinder')), [])
        self.assertEqual(self.check(model=MODEL.replace('[Actuator]', '[Equipment]')), [])
        reverse = EDGE.replace('K -> C', 'C -- K')
        self.assertEqual(self.check(reverse, MODEL.replace('directed', 'undirected')), [])
        for edge, nodes, code in [
            (EDGE.replace('->', '--'), NODES, 'INVALID_RELATION_DIRECTION'),
            (EDGE.replace('K -> C', 'C -> K'), NODES, 'INVALID_RELATION_ENDPOINTS'),
            (EDGE, NODES.replace(':Controller', ':Pump'), 'INVALID_RELATION_ENDPOINTS'),
        ]:
            d, = self.check(edge, nodes=nodes)
            self.assertEqual((d['reason_code'], d['object_id'], d['object_kind'], d['line'], d['column']),
                             (code, 'R', 'edge', 3, 1))

    def test_attributes(self):
        self.assertEqual(self.check(EDGE + ' flags:true,false pressure:1 mode:"local" line_id:"L"'), [])
        for prop, reason in [('', 'MISSING_REQUIRED'), (' signal_id:42', 'TYPE_MISMATCH'),
                             (' signal_id:"a","b"', 'SINGLE_VALUE_REQUIRED'),
                             (' signal_id:"a" pressure:0', 'OUT_OF_RANGE'),
                             (' signal_id:"a" mode:"off"', 'OUT_OF_RANGE')]:
            d, = self.check('R: K -> C :INTERLOCK' + prop)
            self.assertEqual((d['reason_code'], d['line'], d['object_id']), (reason, 3, 'R'))

    def test_missing_endpoint_and_bad_type_do_not_cascade(self):
        d, = self.check('R: K -> X :TYPO')
        self.assertEqual(d['id'], 'EO-006')
        d, = self.check(nodes=NODES.replace(':Cylinder', ':Unknown'))
        self.assertEqual(d['id'], 'EO-015')

    @unittest.skipUnless(shutil.which('souffle'), 'requires Soufflé')
    def test_cli_labels_and_exit_status(self):
        for model, label, status in [(BASE, 'FLUID', 1), (BASE, 'TYPO', 1),
                                     (MODEL, 'INTERLOCK', 0), (MODEL, 'TYPO', 1)]:
            self.write(model, NODES + EDGE.replace('INTERLOCK', label))
            proc = subprocess.run([sys.executable, str(v.ROOT / 'scripts/validate.py'), str(self.root)],
                                  capture_output=True, text=True)
            self.assertEqual(proc.returncode, status, proc.stdout + proc.stderr)
            ds = json.loads(proc.stdout)['diagnostics']
            if status:
                d, = ds
                self.assertEqual((d['id'], d['severity'], d['line'], d['column']),
                                 ('EO-035', 'error', 3, 12))
            else:
                self.assertEqual(ds, [])
