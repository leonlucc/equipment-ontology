"""Regression tests for parser, numeric mapping, diagnostics and execution boundaries."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from scripts import validate as v

TBOX = '''version: "0.1.0"
relations:
  RELATIONSHIP: {name: 关系}
  FLUID:
    attributes:
      port_a: {data_type: string}
  CONTAINS: {}
  ELECTRICAL: {}
  COMMUNICATION: {}
  MECHANICAL: {}
types:
  Equipment:
    name: 设备
    attributes:
      name: {data_type: string}
      value: {data_type: number}
      text: {data_type: string}
      flag: {data_type: boolean}
  Motor:
    name: 电动机
'''


class ValidatorTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.write()

    def write(self, tbox=TBOX, abox='M :Motor\n'):
        (self.root / 'tbox.yaml').write_text(tbox, encoding='utf-8')
        (self.root / 'abox.pg').write_text(abox, encoding='utf-8')

    def report(self):
        return v.validate(self.root, engine='__missing_souffle__')

    def diagnostic(self, report, code):
        return next(d for d in report['diagnostics'] if d['id'] == code)

    def test_file_and_encoding(self):
        (self.root / 'abox.pg').unlink()
        self.diagnostic(self.report(), 'EO-001')
        (self.root / 'abox.pg').write_bytes(b'\xff')
        self.diagnostic(self.report(), 'EO-002')

    def test_syntax_error_position(self):
        self.write(abox='M :Equipment\nR: M ->\n')
        d = self.diagnostic(self.report(), 'EO-003')
        self.assertEqual(d['line'], 2)
        self.assertEqual(self.report()['status'], 'failed')

    def test_duplicates_endpoints_and_missing_id(self):
        self.write(abox='M :Equipment :Equipment k:1 k:2\nM :Equipment\nR: M -- X :FLUID\nR: M -- M :FLUID\nM -- M :FLUID\n')
        report = self.report()
        for i in range(4, 10):
            self.diagnostic(report, f'EO-{i:03}')
        self.assertEqual(report['status'], 'failed')
        self.assertEqual(report['checks']['public_rules'], 'not_run')

    def test_node_and_edge_id_namespaces_are_separate(self):
        self.write(abox='M :Equipment\nM: M -- M :FLUID\n')
        self.assertEqual([d['id'] for d in self.report()['diagnostics']], ['EO-018'])

    def test_structure_reasons(self):
        cases = [
            ('M :EquipmentType\n', 'INVALID_ABOX_DECLARATION'),
            ('M\n', 'MISSING_TYPE_LABEL'),
            ('M :Equipment :Motor\n', 'REDUNDANT_TYPE'),
            ('M :Motor :Equipment\n', 'REDUNDANT_TYPE'),
            ('M :Equipment\nR: M -- M\n', 'INVALID_RELATION_LABEL_COUNT'),
            ('M :Equipment\nR: M -- M :CONTAINS\n', 'INVALID_RELATION_DIRECTION'),
            ('M :Equipment\nR: M -> M :IS_A\n', 'INVALID_ABOX_DECLARATION'),
        ]
        for abox, reason in cases:
            with self.subTest(reason=reason):
                self.write(abox=abox)
                report = self.report()
                self.assertEqual(report['status'], 'failed')
                self.assertIn(reason, [d['reason_code'] for d in report['diagnostics']])

    def test_space_constraints(self):
        base = 'A :Equipment\nB :Equipment\nS :Space name:"泵站"\n'
        for extra, code in [
            ('X :Space', 'INVALID_SPACE'),
            ('X :Space name:"  "', 'INVALID_SPACE'),
            ('X :Space :Equipment name:"X"', 'INVALID_SPACE'),
            ('X :Space name:"X" binding_x:"p"', 'INVALID_SPACE'),
            ('R: A -> S :LOCATED_IN', 'INVALID_ABOX_DECLARATION'),
            ('R: A -> B :LOCATED_IN', 'INVALID_ABOX_DECLARATION'),
            ('X :Equipment space_id:"B"', 'INVALID_SPACE_REFERENCE'),
            ('X :Equipment space_id:"missing"', 'INVALID_SPACE_REFERENCE'),
            ('X :Equipment space_id:""', 'INVALID_SPACE_REFERENCE'),
            ('X :Equipment space_id:"S","S"', 'INVALID_SPACE_REFERENCE'),
            ('X :Equipment space_id:42', 'INVALID_SPACE_REFERENCE'),
            ('R: A -> S :CONTAINS', 'INVALID_SPACE_ENDPOINT'),
            ('R: S -- B :FLUID', 'INVALID_SPACE_ENDPOINT'),
        ]:
            with self.subTest(extra=extra):
                self.write(abox=base + extra + '\n')
                self.assertEqual(self.diagnostic(self.report(), 'EO-010')['reason_code'], code)

    def test_reserved_space_reference(self):
        self.write(tbox=TBOX.replace('text:', 'space_id:'))
        self.diagnostic(self.report(), 'EO-022')
        self.write(abox='A :Equipment space_id:"S" space_id:"S"\nS :Space name:"Room"\n')
        self.diagnostic(self.report(), 'EO-009')
        self.write(abox='A :Equipment\nB :Equipment\nR: A -- B :FLUID space_id:"S"\n')
        self.assertEqual(self.diagnostic(self.report(), 'EO-025')['reason_code'], 'RESERVED_EDGE_KEY')

    def test_no_public_location_output(self):
        (self.root / 'tbox.dl').write_text('.output located_in\n')
        self.diagnostic(self.report(), 'EO-028')

    @unittest.skipUnless(v.shutil.which('souffle'), 'Soufflé is not installed')
    def test_membership_does_not_connect_equipment(self):
        self.write(tbox=TBOX+'  Pump: {name: 泵, model_ref: ../pump}\n',
                   abox='A :Pump space_id:"S"\nB :Equipment space_id:"S"\nS :Space name:"泵站"\n')
        (self.root / 'tbox.dl').write_text(
            '.decl places(e:symbol,s:symbol)\n'
            'places(E,S) :- equipment_property_string(E,"space_id",S), space(S,_).\n'
            '.output places\n.output connection\n.output part_of\n.output instance_of\n')
        report = v.validate(self.root)
        self.assertEqual(report['status'], 'passed', report)
        self.assertEqual([d['id'] for d in report['diagnostics']], ['EO-030', 'EO-030'])
        results = report['derived']
        self.assertEqual(sorted(results['places']), [['A', 'S'], ['B', 'S']])
        self.assertEqual(results['connection'], [])
        self.assertEqual(results['part_of'], [])
        self.assertEqual(sorted(results['instance_of']), [['A', 'Equipment'], ['A', 'Pump'], ['B', 'Equipment']])

    def test_numeric_boundaries(self):
        for raw, reason in [('9007199254740993', 'INTEGER_PRECISION_LOSS'),
                            ('9007199254740993.0', 'INTEGER_PRECISION_LOSS'),
                            ('1e309', 'NUMBER_OVERFLOW'), ('1e-999', 'NUMBER_UNDERFLOW')]:
            with self.subTest(raw=raw):
                self.write(abox=f'M :Equipment value:{raw}\n')
                d = self.diagnostic(self.report(), 'EO-011')
                self.assertEqual(d['reason_code'], reason)
                self.assertEqual(d['column'], 20)
        for raw in ['9007199254740994', '1e20', '-0', '0.1', '5e-324']:
            self.assertIsNone(v.number(raw)[1], raw)
        self.assertEqual(v.number('NaN')[1], 'NON_FINITE_NUMBER')

    def test_parser_folding_quoted_ids_and_values(self):
        text = '''"node id" :Equipment
  :Motor x: 1,
  2 text:"hello,# world" flag:true
R:: "node id" -- "node id" :FLUID "a:b":false
'''
        rows = v.Parser(text).parse()
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[1]['id'], 'R:')
        self.assertEqual(rows[0]['properties'][0][1][1][1], '2')
        self.assertEqual(rows[0]['properties'][1][1][0][1], 'hello,# world')
        self.assertEqual(rows[1]['properties'][0][0], 'a:b')

    def test_parser_colons_comments_and_unicode(self):
        rows = v.Parser('http://x :Equipment key:a:b # comment\n"😀" :Equipment text:"\\uD83D\\uDE00"\n').parse()
        self.assertEqual(rows[0]['id'], 'http://x')
        self.assertEqual(rows[0]['properties'][0][1][0][1], 'a:b')
        self.assertEqual(rows[1]['id'], rows[1]['properties'][0][1][0][1])
        self.assertEqual(v.Parser('a :Equipment a:b: value\n').parse()[0]['properties'][0][0], 'a:b')

    def test_invalid_syntax(self):
        for text in ['"a"-> b', 'a ->b', 'a->b', 'a :Equipment k:',
                     'a :Equipment k:"\\q"', 'a :Equipment "":1', 'a :Equipment k:1,',
                     'a :Equipment k:"unterminated', '"" :Equipment']:
            with self.subTest(text=text):
                with self.assertRaises(v.ParseError):
                    v.Parser(text).parse()

    def test_fact_mapping_preserves_types_and_endpoint_order(self):
        self.write(abox='A :Equipment value:30 flag:true text:"30"\nB :Equipment\nR: B -- A :FLUID port_a:"OUT"\n')
        tbox = v.types_model.Model(TBOX, v.number, v.NUM)
        abox, _ = v.load(self.root / 'abox.pg', [])
        data = v.facts(tbox, abox)
        self.assertIn('equipment_property_number("A","value",30.0).', data)
        self.assertIn('equipment_property_boolean("A","flag",1).', data)
        self.assertIn('equipment_property_string("A","text","30").', data)
        self.assertIn('relationship("R","B","A","FLUID","undirected").', data)
        self.assertNotIn('relationship("R","A","B"', data)
        self.assertIn('relationship_property_string("R","port_a","OUT").', data)

    def fake_process(self, violations='', warnings='', probe='1\n', returncode=0):
        def run(command, timeout, cwd):
            cwd = Path(cwd)
            if str(command[-1]).endswith('probe.dl'):
                (cwd / 'probe.csv').write_text(probe)
            else:
                self.assertNotIn('UNTRUSTED', (cwd / 'model.dl').read_text())
                (cwd / 'violation.csv').write_text(violations)
                (cwd / 'warning.csv').write_text(warnings)
            return returncode, ''
        return run

    def engine_report(self, **kwargs):
        with patch.object(v.shutil, 'which', return_value='/fake/souffle'), \
             patch.object(v, 'run_process', side_effect=self.fake_process(**kwargs)):
            return self.report()

    def test_engine_missing_and_configuration_probe(self):
        self.diagnostic(self.report(), 'EO-018')
        self.diagnostic(self.engine_report(probe=''), 'EO-018')

    def test_topology_reports_all_components_and_isolated_equipment(self):
        self.write(abox='A :Equipment\nB :Equipment\nC :Equipment\n'
                        'D :Equipment\nE :Equipment\nF :Equipment\nG :Equipment\n'
                        'R1: A -> B :CONTAINS\nR2: C -- B :FLUID\n'
                        'R3: E -> D :ELECTRICAL\nR4: F -> F :MECHANICAL\n')
        report = self.engine_report()
        self.assertEqual(report['status'], 'passed')
        self.assertEqual(report['checks']['topology'], 'completed')
        self.assertEqual(report['checks']['public_rules'], 'completed')
        self.assertEqual(
            [(d['id'], d['severity'], d['object_id'], d['line'], d.get('member_ids'))
             for d in report['diagnostics']],
            [('EO-031', 'warning', 'A', 1, ['A', 'B', 'C']),
             ('EO-031', 'warning', 'D', 4, ['D', 'E']),
             ('EO-030', 'warning', 'F', 6, None),
             ('EO-030', 'warning', 'G', 7, None)],
        )
        self.assertEqual([d['id'] for d in self.report()['diagnostics']],
                         ['EO-031', 'EO-031', 'EO-030', 'EO-030', 'EO-018'])

    def test_topology_accepts_a_single_device_or_connected_graph(self):
        for abox in ('', 'A :Equipment\n', 'A :Equipment\nB :Equipment\nC :Equipment\n'
                     'R1: B -> A :CONTAINS\nR2: B -- C :COMMUNICATION\n'):
            with self.subTest(abox=abox):
                self.write(abox=abox)
                report = self.engine_report()
                self.assertEqual(report['checks']['topology'], 'completed')
                self.assertEqual(report['diagnostics'], [])
                self.assertEqual(report['status'], 'passed')

    def test_topology_is_skipped_for_undeclared_endpoints(self):
        self.write(abox='A :Equipment\nB :Equipment\nR: A -- C :FLUID\n')
        report = self.report()
        self.assertEqual(report['checks']['topology'], 'not_run')
        self.assertEqual([d['id'] for d in report['diagnostics']], ['EO-006'])

    def test_public_rules_and_warning(self):
        rows = ''.join(f'{v.CATALOG[i-1][0]}\tM\n' for i in range(12, 17))
        report = self.engine_report(violations=rows, warnings='MULTIPLE_PARENTS\tM\n')
        for i in range(12, 18):
            self.diagnostic(report, f'EO-{i:03}')
        self.assertEqual(report['status'], 'failed')
        warning = self.engine_report(warnings='MULTIPLE_PARENTS\tM\n')
        self.assertEqual(warning['status'], 'passed')
        self.assertEqual(warning['diagnostics'][0]['severity'], 'warning')

    def test_engine_malformed_output_discards_partial_results(self):
        report = self.engine_report(violations='TYPE_CYCLE\tM\nBAD\n')
        self.assertEqual([d['id'] for d in report['diagnostics']], ['EO-019'])
        self.assertEqual(report['status'], 'incomplete')

    def test_unsupported_domain_rules_never_executed(self):
        (self.root / 'tbox.dl').write_text('UNTRUSTED .input equipment')
        report = self.engine_report()
        self.assertEqual(report['status'], 'incomplete')
        self.assertEqual(report['checks']['domain_rules'], 'not_supported')
        self.assertTrue(report['limitations'])

    def test_engine_runtime_failure_and_timeout(self):
        for behavior, code in [(OSError('cannot launch'), 'EO-019'),
                               (subprocess.TimeoutExpired('souffle', 1), 'EO-020')]:
            with patch.object(v.shutil, 'which', return_value='/fake/souffle'), \
                 patch.object(v, 'run_process', side_effect=behavior):
                self.diagnostic(self.report(), code)
        with patch.object(v.shutil, 'which', return_value='/fake/souffle'):
            fake = self.fake_process()
            def run(command, timeout, cwd):
                if command[-1].endswith('model.dl'):
                    return 1, 'type check failed'
                return fake(command, timeout, cwd)
            with patch.object(v, 'run_process', side_effect=run):
                self.diagnostic(self.report(), 'EO-019')

    def test_real_process_timeout(self):
        with self.assertRaises(subprocess.TimeoutExpired):
            v.run_process([sys.executable, '-c', 'import time; time.sleep(10)'], 0.05, self.root)

    def test_cli_exit_and_json(self):
        self.write(abox='M :Equipment\nM :Equipment\n')
        command = [sys.executable, str(v.ROOT / 'scripts/validate.py'), str(self.root)]
        result = subprocess.run(command, capture_output=True, text=True)
        self.assertEqual(result.returncode, 1)
        report = json.loads(result.stdout)
        self.assertEqual(report['status'], 'failed')
        self.assertEqual(report['skill_version'], v.read_skill_version(v.ROOT / 'SKILL.md'))
        result = subprocess.run(command + ['--format', 'text'], capture_output=True, text=True)
        self.assertIn(f"Skill version: {report['skill_version']}", result.stdout)

    def test_skill_version_is_read_from_skill_metadata(self):
        skill = self.root / 'SKILL.md'
        skill.write_text('---\nmetadata:\n  version: "9.8.7"\n---\n# Test skill\n')
        with patch.object(v, 'ROOT', self.root):
            self.assertEqual(self.report()['skill_version'], '9.8.7')
            skill.unlink()
            report = self.report()
        self.assertEqual(report['status'], 'incomplete')
        self.assertIsNone(report['skill_version'])
        self.assertEqual(self.diagnostic(report, 'EO-027')['file'], str(skill))

    def test_model_version(self):
        self.assertEqual(self.report()['model_version'], '0.1.0')
        legacy = TBOX.split('\n', 1)[1]
        self.write(tbox=legacy)
        report = self.engine_report()
        self.assertEqual(report['status'], 'passed')
        self.assertIsNone(report['model_version'])
        self.assertEqual(self.diagnostic(report, 'EO-033')['severity'], 'warning')
        for invalid in ('1.0', '"01.0.0"', '"v1.2.3"', '"1.2.3\\n"'):
            with self.subTest(version=invalid):
                self.write(tbox=legacy + f'version: {invalid}\n')
                self.diagnostic(self.report(), 'EO-022')

    @unittest.skipUnless(v.shutil.which('souffle'), 'Soufflé is not installed')
    def test_real_souffle_public_rules(self):
        self.assertEqual(v.validate(self.root)['status'], 'passed')
        self.write(tbox=TBOX + '    extends: [Motor]\n')
        self.diagnostic(v.validate(self.root), 'EO-013')
        self.write(abox='M :Unknown\n')
        self.diagnostic(v.validate(self.root), 'EO-015')
        self.write(abox='M :Equipment\nR: M -> M :CONTAINS\n')
        self.diagnostic(v.validate(self.root), 'EO-016')
        self.write(tbox='types: {Motor: {name: 电动机}}\n')
        self.diagnostic(v.validate(self.root), 'EO-022')
        self.write(abox='A :Equipment\nB :Equipment\nC :Equipment\n'
                         'R1: A -> C :CONTAINS\nR2: B -> C :CONTAINS\n')
        report = v.validate(self.root)
        self.assertEqual(report['status'], 'passed')
        self.diagnostic(report, 'EO-017')

    def test_example(self):
        report = v.validate(v.ROOT / 'assets/examples/hydraulic-hoist', engine='__missing_souffle__')
        self.assertEqual([d['id'] for d in report['diagnostics']], ['EO-018'])
        self.assertEqual(report['checks']['structure'], 'completed')


if __name__ == '__main__':
    unittest.main()
