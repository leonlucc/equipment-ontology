"""Offline viewer conversion, source fidelity, failure handling and Datalog display tests."""
import hashlib
from html.parser import HTMLParser
import io
import json
from pathlib import Path
import tempfile
import unittest
from contextlib import redirect_stdout, redirect_stderr
from unittest.mock import patch

from scripts import visualize as v
from scripts.rule_view import parse_rules


class ScriptReader(HTMLParser):
    def __init__(self):
        super().__init__()
        self.types = []
        self.data = ''
        self.active = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'script':
            self.types.append(attrs.get('type', 'javascript'))
            self.active = attrs.get('id') == 'model-data'

    def handle_endtag(self, tag):
        if tag == 'script':
            self.active = False

    def handle_data(self, data):
        if self.active:
            self.data += data


class ViewerTests(unittest.TestCase):
    def test_pg_line_breaks_in_values_and_source_positions(self):
        graph = v.graph('# header\rA :Motor text:"a\rb\r\nc"\r\nB :Motor', 'abox.pg')
        a, b = graph['nodes']
        self.assertEqual(a['properties'][0]['values'][0]['value'], 'a\rb\r\nc')
        self.assertEqual((a['source']['line'], b['source']['line']), (2, 5))

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name)
        self.write('M :Motor name:"电动机"\nP :Motor name:"泵"\n'
                   'E: M -- P :FLUID port_a:"A" port_b:"B"\n')

    def write(self, abox):
        (self.path / 'abox.pg').write_text(abox, encoding='utf-8')
        (self.path / 'tbox.yaml').write_text('''types:
  Equipment:
    name: 设备
    attributes:
      name: {data_type: string}
  Motor:
    name: 电动机
    attributes:
      raw: {data_type: number}
      precise: {data_type: number}
      enabled: {data_type: boolean}
      values: {data_type: string, multiple: true}
relations:
  RELATIONSHIP: {name: 关系}
  FLUID:
    attributes:
      port_a: {data_type: string}
      port_b: {data_type: string}
''', encoding='utf-8')

    def generate(self, **kwargs):
        return v.generate(self.path, engine='__missing_souffle__', **kwargs)

    def test_example_counts_properties_and_parallel_edges(self):
        model = v.ROOT / 'assets/examples/hydraulic-hoist'
        inputs = v.snapshot(model)
        data = v.build_data(model, inputs, v.validator.validate(model, engine='__missing_souffle__'))
        self.assertEqual(data['counts'], dict(equipment=7, relationships=10, types=10, rules=2))
        self.assertEqual(data['model']['name'], '液压启闭机')
        self.assertNotIn('H01', [n['id'] for n in data['abox']['nodes']])
        self.assertFalse(any('CONTAINS' in e['labels'] for e in data['abox']['edges']))
        groups = {g['id']: g for g in data['abox']['groups']}
        self.assertEqual(set(v.property_values(groups['SP01'], 'members')), {'M01','P01','V01','T01'})
        self.assertEqual(data['tbox']['group_types']['SpaceGroup']['max_groups_per_equipment'], 1)
        self.assertFalse(any(v.property_values(n, 'members') for n in data['abox']['nodes']))
        fluid = [e for e in data['abox']['edges'] if {e['a'], e['b']} == {'C01', 'V01'}]
        self.assertEqual([e['id'] for e in fluid], ['R009', 'R010'])
        self.assertEqual([v.property_values(e, 'port_a') for e in fluid], [['A'], ['B']])
        connections = [e for e in data['abox']['edges'] if v.property_values(e, 'line_id') == ['L01']]
        self.assertEqual([(e['a'], e['b'], e['labels']) for e in connections], [
            ('K01', 'S01', ['ELECTRICAL']), ('K01', 'S01', ['COMMUNICATION']),
        ])
        detection = [e for e in data['abox']['edges'] if e['labels'] == ['DETECTION']]
        self.assertEqual([(e['a'], e['b'], e['directed']) for e in detection], [('S01', 'C01', True)])
        tank_lines = [e for e in data['abox']['edges'] if e['labels'] == ['FLUID'] and 'T01' in (e['a'], e['b'])]
        self.assertEqual([(e['a'], v.property_values(e, 'port_a'),
                           e['b'], v.property_values(e, 'port_b')) for e in tank_lines], [
            ('T01', ['SUCTION'], 'P01', ['IN']), ('V01', ['T'], 'T01', ['RETURN']),
        ])
        pump = next(n for n in data['abox']['nodes'] if n['id'] == 'P01')
        self.assertEqual(v.property_values(pump, 'source_ref'), ['设备清册:第3页', '技术手册:第12页'])

    def test_declared_connections_without_instances(self):
        self.write('')
        with (self.path / 'tbox.yaml').open('a') as f:
            f.write('''  DETECTION:
    endpoints: [{a: [Motor], b: [Equipment]}]
  LINK:
    name: 联接
    direction: undirected
    endpoints:
      - {a: [Motor, Equipment], b: [Motor, Equipment]}
      - {a: [Equipment], b: [Motor]}
''')
        _, data = self.generate()
        graph = data['tbox']
        self.assertEqual(data['abox']['edges'], [])
        self.assertEqual([e['labels'] for e in graph['edges']], [['IS_A']])
        self.assertEqual(graph['relations']['LINK']['name'], '联接')
        self.assertIn('FLUID', graph['relations'])
        edges = graph['connections']
        self.assertEqual(len({e['key'] for e in edges}), 4)
        self.assertEqual([(e['id'], e['a'], e['b'], e['directed']) for e in edges], [
            ('DETECTION', 'Motor', 'Equipment', True),
            ('LINK', 'Motor', 'Motor', False),
            ('LINK', 'Motor', 'Equipment', False),
            ('LINK', 'Equipment', 'Equipment', False)])
        lines = (self.path / 'tbox.yaml').read_text().splitlines()
        self.assertIn('a: [Motor]', lines[edges[0]['source']['line'] - 1])

    def test_self_contained_output_and_readonly_inputs(self):
        before = v.snapshot(self.path)
        output, data = self.generate()
        self.assertEqual(before, v.snapshot(self.path))
        self.assertTrue((output.parent / 'validation.json').exists())
        self.assertEqual(json.loads((output.parent / 'graph.json').read_text()), data)
        reader = ScriptReader()
        html = output.read_text()
        reader.feed(html)
        self.assertEqual(len(reader.types), 3)
        self.assertEqual(json.loads(reader.data), data)
        self.assertNotIn('<script src=', html)
        self.assertNotIn('加载本体模型', html)
        self.assertNotIn('导出本体模型', html)
        self.assertIn('3.35.1', html)

    def test_node_edge_and_scope_namespaces_never_collide(self):
        self.write('Equipment :Motor\nEquipment: Equipment -- Equipment :FLUID\n')
        _, data = self.generate()
        keys = [item['key'] for scope in ['abox', 'tbox'] for kind in ['nodes', 'edges'] for item in data[scope][kind]]
        self.assertEqual(len(keys), len(set(keys)))
        self.assertEqual(data['abox']['edges'][0]['id'], 'Equipment')
        # Frontend JSON.stringify uses compact separators, including in endpoint keys.
        endpoint_key = json.dumps(['abox.pg', 'node', 'Equipment'], ensure_ascii=False, separators=(',', ':'))
        self.assertEqual(data['abox']['nodes'][0]['key'], endpoint_key)

    def test_raw_numeric_boolean_and_multivalue_fidelity(self):
        self.write('M :Motor raw:9007199254740993 precise:1.2300 enabled:true values:"A","B"\n')
        _, data = self.generate()
        n = data['abox']['nodes'][0]
        self.assertEqual(v.property_values(n, 'raw'), ['9007199254740993'])
        self.assertEqual(v.property_values(n, 'precise'), ['1.2300'])
        self.assertEqual(v.property_values(n, 'enabled'), ['true'])
        self.assertEqual(v.property_values(n, 'values'), ['A', 'B'])
        self.assertEqual(data['validation']['status'], 'failed')

    def test_hostile_text_cannot_end_embedded_script_or_expand_template(self):
        value = '</script><script>alert(1)</script>&@@APP@@\u2028'
        self.write('M :Motor name:' + json.dumps(value, ensure_ascii=False) + '\n')
        output, _ = self.generate()
        reader = ScriptReader()
        reader.feed(output.read_text())
        self.assertEqual(len(reader.types), 3)
        data = json.loads(reader.data)
        self.assertEqual(v.property_values(data['abox']['nodes'][0], 'name'), [value])
        self.assertNotIn('</script>', reader.data)

    def test_invalid_structure_gets_diagnostic_page_not_partial_graph(self):
        self.write('M :Equipment\nR: M -- Missing :FLUID\n')
        output, data = self.generate()
        self.assertTrue(output.exists())
        self.assertFalse(data['graph_available'])
        self.assertEqual(data['abox']['nodes'], [])
        self.assertIsNone(data['counts']['equipment'])
        self.assertEqual(data['validation']['status'], 'failed')

    def test_missing_file_gets_incomplete_diagnostic_page(self):
        (self.path / 'abox.pg').unlink()
        output, data = self.generate()
        self.assertTrue(output.exists())
        self.assertEqual(data['validation']['status'], 'incomplete')
        self.assertFalse(data['graph_available'])

    def test_changed_input_does_not_overwrite_old_page(self):
        output = self.path / 'previous.html'
        output.write_text('previous')
        report = v.validator.validate(self.path, engine='__missing_souffle__')
        def changed(*args, **kwargs):
            (self.path / 'abox.pg').write_text('X :Equipment\n')
            return report
        with patch.object(v.validator, 'validate', side_effect=changed):
            with self.assertRaisesRegex(ValueError, '发生变化'):
                self.generate(output=output)
        self.assertEqual(output.read_text(), 'previous')

    def test_prepare_failure_preserves_existing_page_and_cleans_temporary_files(self):
        output = self.path / 'page.html'
        output.write_text('previous')
        original = v.tempfile.NamedTemporaryFile
        calls = []
        def fail_second(*args, **kwargs):
            calls.append(1)
            if len(calls) == 2:
                raise OSError('disk full')
            return original(*args, **kwargs)
        with patch.object(v.tempfile, 'NamedTemporaryFile', side_effect=fail_second):
            with self.assertRaises(OSError):
                self.generate(output=output)
        self.assertEqual(output.read_text(), 'previous')
        self.assertEqual(list(self.path.glob('.*.json.*')), [])

    def test_vendor_integrity_failure_is_explicit(self):
        with patch.object(v.hashlib, 'sha256') as sha:
            sha.return_value.hexdigest.return_value = 'invalid'
            with self.assertRaisesRegex(ValueError, '摘要不匹配'):
                v.render({})

    def test_exit_codes_and_open(self):
        for status, result in [('passed', 0), ('failed', 1), ('incomplete', 2)]:
            data = {'validation': {'status': status, 'diagnostics': [], 'checks': {}}, 'counts': {}}
            with self.subTest(status=status), patch.object(v, 'generate', return_value=(self.path / 'page.html', data)), patch.object(v.webbrowser, 'open', return_value=True) as opened, redirect_stdout(io.StringIO()):
                self.assertEqual(v.main([str(self.path), '--open']), result)
                opened.assert_called_once()
        with redirect_stderr(io.StringIO()):
            self.assertEqual(v.main([str(self.path), '--output', str(self.path / 'abox.pg')]), 3)

    def test_verify_comments_are_review_notes_not_facts(self):
        self.write('# [VERIFY] 需要复核设备名称\nM :Motor name:"电动机"\n')
        yaml = self.path / 'tbox.yaml'
        yaml.write_text('# [VERIFY] 核实电机类型\n' + yaml.read_text())
        (self.path / 'tbox.dl').write_text('// [VERIFY] 核实电机约束的适用范围\n')
        _, data = self.generate()
        self.assertEqual(data['counts']['equipment'], 1)
        self.assertEqual(data['validation']['limitations'], [])
        self.assertCountEqual([(n['file'], n['line']) for n in data['review_notes']],
                              [('abox.pg', 1), ('tbox.yaml', 1), ('tbox.dl', 1)])


class RuleDisplayTests(unittest.TestCase):
    def test_decimal_strings_comments_and_directives(self):
        source = '.decl p(x:float)\n// 原始注释\np(V) :- q(V,"period. // text"), V <= 0.05.\n.output p\n'
        data = parse_rules(source)
        self.assertTrue(data['supported'])
        self.assertEqual(data['count'], 1)
        self.assertEqual(data['groups'][0]['caption'], '原始注释')
        self.assertEqual(data['groups'][0]['clauses'][0]['body']['children'][1]['right'], '0.05')
        self.assertIn('period. // text', data['groups'][0]['clauses'][0]['source'])

    def test_nested_and_or_negation_preserve_precedence(self):
        data = parse_rules('p(X) :- (a(X); b(X)), !c(X), X >= 1.2.\n')
        self.assertTrue(data['supported'])
        body = data['groups'][0]['clauses'][0]['body']
        self.assertEqual(body['kind'], 'and')
        self.assertEqual([x['kind'] for x in body['children']], ['or', 'not', 'compare'])

    def test_multiple_clauses_group_without_losing_heads(self):
        data = parse_rules('violation("A",X) :- a(X).\nviolation("A",Y) :- b(Y).\nwarning("A",X) :- a(X).\n')
        self.assertEqual(data['count'], 3)
        self.assertEqual(len(data['groups']), 2)
        self.assertEqual(len(data['groups'][0]['clauses']), 2)
        self.assertEqual(data['groups'][0]['clauses'][1]['head']['args'][1], 'Y')

    def test_unsupported_syntax_falls_back_to_entire_original_source(self):
        for source in ['a(X);b(X) :- c(X).', 'p(X) :- 未支持(X).', 'p(X) :- a(X)', 'p("fact").']:
            with self.subTest(source=source):
                data = parse_rules(source)
                self.assertFalse(data['supported'])
                self.assertEqual(data['source'], source)
                self.assertIsNone(data['count'])

    def test_empty_and_directive_only(self):
        for source in ['', '// comment only\n', '.output p\n', '.decl p(\n x:symbol,\n y:number\n)\n']:
            with self.subTest(source=source):
                data = parse_rules(source)
                self.assertTrue(data['supported'])
                self.assertEqual(data['count'], 0)


if __name__ == '__main__':
    unittest.main()
