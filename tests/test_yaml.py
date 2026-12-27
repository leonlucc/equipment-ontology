from pathlib import Path
import shutil
import tempfile
import unittest
from urllib.parse import urljoin

from scripts import validate as v, visualize


class YamlTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name)
        self.yaml = self.path / 'tbox.yaml'
        self.pg = self.path / 'abox.pg'
        self.dl = self.path / 'tbox.dl'
        self.pg.write_text('x :Child name:"X" speed:5 binding_actual:"plc1"\n')
        self.base = '''types:
  Equipment:
    name: 设备
    attributes:
      name: {data_type: string, required: true}
  Motor:
    name: 电机
    attributes:
      speed: {data_type: number, unit: rpm, range: {min: 0, min_inclusive: false}}
    variables:
      actual: {data_type: number, unit: rpm}
  Child:
    name: 子类
    extends: [Motor]
    attributes:
      speed: {data_type: number, unit: rpm, range: {max: 10}}
'''
        self.yaml.write_text(self.base)

    def report(self):
        return v.validate(self.path, engine='__missing__')

    def expect(self, code):
        report = self.report()
        self.assertIn(code, [d['code'] for d in report['diagnostics']], report)

    def test_type_id_rejects_trailing_newline(self):
        self.yaml.write_text(self.base + '  "Pump\\n": {name: 泵}\n')
        self.expect('INVALID_SCHEMA')

    def test_model_reference_control_characters(self):
        for code in (0x00, 0x1f, 0x7f, 0x80, 0x85, 0x9f):
            with self.subTest(code=code):
                self.yaml.write_text(self.base + f'  Pump: {{name: 泵, model_ref: "a\\u{code:04x}b"}}\n')
                self.expect('INVALID_SCHEMA')

    def test_model_reference_schema(self):
        base = self.base + '  Pump: {name: 泵, model_ref: ../pump%s}\n'
        for extra in ('extends: [Equipment]', 'attributes: {}', 'variables: {}', 'operations: {}'):
            with self.subTest(extra=extra):
                self.yaml.write_text(base % (', ' + extra))
                self.expect('INVALID_SCHEMA')
        for path in ('""', '" "', '/pump', '//host/pump', 'https://host', "'C:\\pump'", "'..\\pump'", '42'):
            with self.subTest(path=path):
                self.yaml.write_text((base % '').replace('../pump', path))
                self.expect('INVALID_SCHEMA')
        self.yaml.write_text(self.base.replace('name: 设备', 'name: 设备\n    model_ref: ../pump'))
        self.expect('INVALID_SCHEMA')
        self.yaml.write_text(base % '' + '  Module: {name: 组件, extends: [Pump]}\n')
        self.expect('INVALID_MODEL_REFERENCE')

    def test_model_reference_boundary(self):
        self.yaml.write_text('''types:
  Equipment:
    name: 设备
    attributes:
      name: {data_type: string, required: true}
      source_ref: {data_type: string, multiple: true}
      speed: {data_type: number, required: true}
    variables:
      actual: {data_type: number}
    operations:
      start: {}
  Pump: {name: 泵, model_ref: "./液压 #1/"}
  Motor: {name: 电机}
  Valve: {name: 阀, model_ref: ../valve}
relations:
  RELATIONSHIP: {name: 关系}
  CONTAINS: {}
  MECHANICAL: {}
''')
        device = 'p :Pump name:"P" source_ref:"a","b"'
        local = 'm :Motor name:"M" speed:5\n'
        for invalid, code in [
            (device + ' speed:1', 'INVALID_ATTRIBUTE'),
            (device + ' binding_actual:"plc"', 'INVALID_BINDING'),
            (device.replace(':Pump', ':Pump :Motor'), 'INVALID_MODEL_REFERENCE'),
            (device.replace(':Pump', ':Pump :Valve'), 'INVALID_MODEL_REFERENCE'),
            ('r: p -> m :CONTAINS\n' + device, 'INVALID_MODEL_REFERENCE'),
        ]:
            with self.subTest(invalid=invalid):
                self.pg.write_text(local + invalid)
                self.expect(code)
        self.pg.write_text(local + device + '\nr: m -> p :CONTAINS\ns: p -- m :MECHANICAL')
        output = self.path / 'pages' / 'nested' / 'index.html'
        _, data = visualize.generate(self.path, output, engine='__missing__')
        self.assertEqual([d['code'] for d in data['validation']['diagnostics']], ['ENGINE_UNAVAILABLE', 'MISSING_MODEL_VERSION'])
        pump = next(t for t in data['tbox']['nodes'] if t['id'] == 'Pump')
        self.assertEqual(set(pump['effective']['attributes']), {'name', 'source_ref'})
        self.assertFalse(pump['effective']['variables'])
        self.assertFalse(pump['effective']['operations'])
        link = pump['model_link']
        self.assertEqual(link, data['abox']['nodes'][1]['model_link'])
        self.assertNotIn('model_link', data['abox']['nodes'][0])
        self.assertFalse(link['available'])
        self.assertIn('%20%231', link['href'])
        target = self.path / '液压 #1' / 'visualization' / 'topology.html'
        target.parent.mkdir(parents=True)
        target.touch()
        (target.parent.parent / 'tbox.yaml').write_text('malformed: [')
        _, data = visualize.generate(self.path, output, engine='__missing__')
        self.assertEqual(urljoin(output.as_uri(), link['href']), target.as_uri())
        self.assertTrue(data['abox']['nodes'][1]['model_link']['available'])

    def test_yaml_profile(self):
        for line in ['foo: 2', 'foo: null', 'foo: &id x', 'foo: *x', 'foo: !!str 1',
                     'foo: 01', 'foo: .NaN', 'foo: True', 'types: {}', '---\n{}', '<<: {}',
                     '42: foo', 'foo: 9007199254740993']:
            with self.subTest(line=line):
                self.yaml.write_text(self.base + line)
                self.assertIn(self.report()['diagnostics'][0]['code'],
                              ['INVALID_SCHEMA'] if line == 'foo: 2' else
                              ['NUMBER_MAPPING_ERROR'] if '9007' in line else ['INVALID_YAML'])

    def test_schema_and_types(self):
        for old, new, code in [
            ('[Motor]', '[Absent]', 'UNKNOWN_PARENT'),
            ('[Motor]', '[Child]', 'TYPE_CYCLE'),
            ('[Motor]', '[]', 'INVALID_SCHEMA'),
            ('range: {max: 10}', 'range: {max: 0}', 'MEMBER_CONFLICT'),
            ('range: {max: 10}', 'enum: [-1, 0]', 'MEMBER_CONFLICT'),
            ('range: {max: 10}', 'enum: [false]', 'INVALID_SCHEMA'),
            ('rpm, range: {max: 10}', 'Hz, range: {max: 10}', 'MEMBER_CONFLICT'),
            ('actual:', 'speed:', 'MEMBER_CONFLICT'),
            ('actual:', 'binding_speed:', 'INVALID_SCHEMA'),
            ('max: 10', 'maximun: 10', 'INVALID_SCHEMA'),
            ('name: 设备', 'extends: [Motor]\n    name: 设备', 'INVALID_SCHEMA')]:
            with self.subTest(new=new):
                self.yaml.write_text(self.base.replace(old, new))
                self.expect(code)

    def test_range_boundaries_and_schema(self):
        for bounds, code in [
            ('{}', 'INVALID_SCHEMA'),
            ('{max: 10, min_inclusive: false}', 'INVALID_SCHEMA'),
            ('{min: 11, max: 10}', 'MEMBER_CONFLICT'),
            ('{min: 1, max: 1.0000000000000002, min_inclusive: false, max_inclusive: false}',
             'MEMBER_CONFLICT'),
        ]:
            with self.subTest(bounds=bounds):
                self.yaml.write_text(self.base.replace('{max: 10}', bounds))
                self.expect(code)
        for old, new in [
            ('range: {max: 10}', 'maximum: 10'),
            ('data_type: string, required: true', 'data_type: string, range: {min: 0}'),
        ]:
            self.yaml.write_text(self.base.replace(old, new))
            self.expect('INVALID_SCHEMA')
        self.yaml.write_text(self.base.replace('{max: 10}', '{min: 0, max: 10}'))
        self.pg.write_text('x :Child name:"X" speed:0')
        self.expect('INVALID_ATTRIBUTE')
        self.pg.write_text('x :Child name:"X" speed:10')
        self.expect('ENGINE_UNAVAILABLE')
        self.yaml.write_text(self.base.replace('{max: 10}', '{max: 10, max_inclusive: false}'))
        self.expect('INVALID_ATTRIBUTE')

    def test_status_role(self):
        source = self.base.replace('  Child:', """      fully_open: {data_type: boolean, role: status}
      operating_mode: {data_type: string, enum: [local, remote], role: status}
  Child:""")
        self.yaml.write_text(source)
        self.expect('ENGINE_UNAVAILABLE')
        variables = v.types_model.Model(source, v.number, v.NUM).effective['Child']['variables']
        for name in ('fully_open', 'operating_mode'):
            self.assertEqual(variables[name]['role'], 'status')

    def test_binding_without_role_or_template(self):
        self.yaml.write_text('version: "0.1.0"\n' + self.base)
        self.pg.write_text('x :Child name:"X" binding_actual:"Free.Tag"')
        self.assertEqual([d['id'] for d in self.report()['diagnostics']], ['EO-018'])
        self.pg.write_text('x :Child name:"X" binding_actual:"  "')
        self.expect('INVALID_BINDING')

    def test_role_and_template_inheritance(self):
        source = self.base.replace('types:', 'binding_template: "plc.{id}.{variable}"\ntypes:', 1)
        source = source.replace('actual: {data_type: number, unit: rpm}',
                                'actual: {data_type: number, unit: rpm, role: measured}')
        source += '''
    variables:
      actual: {data_type: number, unit: rpm}
'''
        for declaration, expected in [
            ('', 'plc.x.actual'),
            (', binding_template: "{id}.pv"', 'x.pv'),
        ]:
            variant = source.replace('actual: {data_type: number, unit: rpm}',
                                     f'actual: {{data_type: number, unit: rpm{declaration}}}')
            self.yaml.write_text(variant)
            schema = v.types_model.Model(variant, v.number, v.NUM)
            self.assertEqual(schema.effective['Child']['variables']['actual']['role'], 'measured')
            self.pg.write_text(f'x :Child name:"X" binding_actual:"{expected}"')
            self.expect('ENGINE_UNAVAILABLE')
            self.pg.write_text(f'x :Child name:"X" binding_actual:"{expected.upper()}"')
            diagnostic = self.report()['diagnostics'][0]
            self.assertEqual(diagnostic['reason_code'], 'BINDING_TEMPLATE_MISMATCH')
            self.assertIn(expected, diagnostic['reason'])
            self.pg.write_text('x :Child name:"X"')
            self.expect('ENGINE_UNAVAILABLE')

        for old, new, code in [
            ('role: measured', 'role: actual', 'INVALID_SCHEMA'),
            ('role: measured', 'role: measuring', 'INVALID_SCHEMA'),
            ('role: measured', 'role: feedback', 'INVALID_SCHEMA'),
            ('{id}.{variable}', '{type}', 'INVALID_SCHEMA'),
            ('{id}.{variable}', '{id}{', 'INVALID_SCHEMA'),
            ('data_type: string, required: true', 'data_type: string, role: measured', 'INVALID_SCHEMA'),
            ('data_type: string, required: true', 'data_type: string, binding_template: "{id}"',
             'INVALID_SCHEMA'),
            ('actual: {data_type: number, unit: rpm}', 'actual: {data_type: number, unit: rpm, role: alarm}',
             'MEMBER_CONFLICT'),
        ]:
            self.yaml.write_text(source.replace(old, new))
            self.expect(code)
        self.yaml.write_text(source.replace('role: measured', 'role: measured, binding_template: "{id}.pv"')
                             .replace('actual: {data_type: number, unit: rpm}',
                                      'actual: {data_type: number, unit: rpm, binding_template: "{id}.cv"}'))
        self.expect('MEMBER_CONFLICT')

    def test_attributes_and_bindings(self):
        for prop, reason in [('speed:0', 'OUT_OF_RANGE'), ('speed:11', 'OUT_OF_RANGE'),
                             ('speed:"5"', 'TYPE_MISMATCH'), ('speed:5,7', 'SINGLE_VALUE_REQUIRED'),
                             ('unknown:1', 'UNDECLARED_ATTRIBUTE'), ('actual:5', 'VARIABLE_VALUE'),
                             ('binding_speed:"x"', 'UNKNOWN_VARIABLE'), ('binding_actual:4', 'INVALID_BINDING'),
                             ('binding_actual:" "', 'INVALID_BINDING'), ('binding_actual:"a","b"', 'INVALID_BINDING'),
                             ("binding_actual:'a'", 'DOUBLE_QUOTES_REQUIRED')]:
            self.pg.write_text('x :Child name:"X" ' + prop)
            self.assertIn(reason, [d['reason_code'] for d in self.report()['diagnostics']], prop)
        self.pg.write_text('x :Equipment')
        self.expect('INVALID_ATTRIBUTE')
        self.pg.write_text('x :Equipment name:"X"')
        self.expect('ENGINE_UNAVAILABLE')
        self.pg.write_text('x :Equipment name:"X"\ne: x -- x')
        self.expect('INVALID_MODEL_STRUCTURE')

    def test_instance_name_and_verify(self):
        for value in ('', '  ', '　'):
            self.pg.write_text(f'x :Equipment name:"{value}"')
            self.assertEqual(self.report()['diagnostics'][0]['reason_code'], 'BLANK_NAME')
        self.pg.write_text('x :Equipment # [VERIFY] x name unknown')
        self.assertEqual(self.report()['diagnostics'][0]['reason_code'], 'MISSING_REQUIRED')
        self.yaml.write_text(self.base.replace(', required: true', ''))
        self.assertEqual([d['code'] for d in self.report()['diagnostics']], ['ENGINE_UNAVAILABLE', 'MISSING_MODEL_VERSION'])

    def test_relationship_properties(self):
        self.yaml.write_text(self.base + """
relations:
  RELATIONSHIP: {name: 关系}
  MECHANICAL:
    attributes:
      x: {data_type: number, multiple: true}
""")
        prefix = 'x :Equipment name:"X"\ny :Equipment name:"Y"\ne: x -- y :'
        for suffix, reason in [('IS_A', 'INVALID_ABOX_DECLARATION'),
                               ('MECHANICAL relationship_id:"e"', 'RESERVED_EDGE_KEY'),
                               ('MECHANICAL x:1,"a"', 'MIXED_TYPES')]:
            self.pg.write_text(prefix + suffix)
            self.assertEqual(self.report()['diagnostics'][0]['reason_code'], reason)
        self.pg.write_text(prefix + 'MECHANICAL x:1,1.0,2')
        self.assertEqual([d['code'] for d in self.report()['diagnostics']], ['ENGINE_UNAVAILABLE', 'MISSING_MODEL_VERSION'])
        schema = v.types_model.Model(self.yaml.read_text(), v.number, v.NUM)
        facts = v.facts(schema, v.Parser(self.pg.read_text()).parse())
        self.assertEqual(facts.count('relationship_property_number('), 2)

    def test_unused_enum_and_display_order(self):
        self.yaml.write_text(self.base + """
  Unused:
    name: U
    attributes:
      code: {data_type: string, enum: [BadCode]}
""")
        self.expect('MEMBER_CONFLICT')
        source = self.base.replace('range: {max: 10}', 'name: 甲, range: {max: 10}') + """
  Other:
    name: B
    attributes:
      speed: {name: 乙, data_type: number, unit: rpm}
"""
        for parents in ('Child, Other', 'Other, Child'):
            text = source + '  Both: {name: C, extends: [' + parents + ']}'
            schema = v.types_model.Model(text, v.number, v.NUM)
            speed = schema.effective['Both']['attributes']['speed']
            self.assertEqual((speed['name'], speed['range']['max']), ('甲 / 乙', 10))

    def test_unsupported_type_reports_feature(self):
        self.dl.write_text('.type Pair = [a:symbol, b:symbol]\n.decl pair(p:Pair)')
        report = self.report()
        self.assertEqual(report['status'], 'incomplete')
        self.assertIn('.type Pair', report['limitations'][0])
        self.assertEqual(report['checks']['public_rules'], 'not_run')

    def test_diamond_and_combined_types(self):
        extra = '''  Other:
    name: B
    extends: [Motor]
    attributes:
      speed: {data_type: number, unit: rpm, required: true, enum: [5, 15]}
'''
        self.yaml.write_text(self.base + extra + '  Both: {name: C, extends: [Child, Other]}\n')
        for tags in [':Both', ':Other :Child', ':Child :Other']:
            self.pg.write_text(f'x {tags} name:"X" speed:5')
            self.expect('ENGINE_UNAVAILABLE')
            self.pg.write_text(f'x {tags} name:"X" speed:15')
            self.expect('INVALID_ATTRIBUTE')
            self.pg.write_text(f'x {tags} name:"X"')
            self.expect('INVALID_ATTRIBUTE')
        self.yaml.write_text(self.base + extra.replace('[5, 15]', '[15]'))
        self.expect('MEMBER_CONFLICT')

    def test_operation_inheritance(self):
        operation = '''
    operations:
      move:
        inputs:
          angle: {data_type: number, unit: deg, required: true}
'''
        model = self.base.replace('  Child:', operation + '  Child:')
        self.yaml.write_text(model + operation.replace('required: true', 'range: {min: 0}'))
        schema = v.types_model.Model(self.yaml.read_text(), v.number, v.NUM)
        angle = schema.effective['Child']['operations']['move']['inputs']['angle']
        self.assertTrue(angle['required'])
        self.assertEqual(angle['range']['min'], 0)
        for old, new in [('angle:', 'length:'), ('deg', 'rad'), ('inputs:', 'outputs:')]:
            self.yaml.write_text(model + operation.replace(old, new))
            self.expect('MEMBER_CONFLICT')

    def test_member_labels_and_descriptions(self):
        source = self.base.replace('unit: rpm, range', 'name: 转速, unit: rpm, range')
        source = source.replace('range: {max: 10}', 'description: 主轴转速, range: {max: 10}')
        source = source.replace('actual: {', 'actual: {name: 实测转速, ')
        self.yaml.write_text(source)
        _, data = visualize.generate(self.path, engine='__missing__')
        speed = data['tbox']['nodes'][2]['effective']['attributes']['speed']
        self.assertEqual((speed['name'], speed['description']), ('转速', '主轴转速'))
        props = data['abox']['nodes'][0]['properties']
        self.assertEqual([p.get('name') for p in props], [None, '转速', '实测转速'])
        self.yaml.write_text(source.replace('name: 实测转速', 'name: false'))
        self.expect('INVALID_SCHEMA')

    def test_operation_and_parameter_labels(self):
        example = v.ROOT / 'assets/examples/stepper-motor/tbox.yaml'
        model = v.types_model.Model(example.read_text(), v.number, v.NUM)
        move = model.effective['StepperMotor']['operations']['move_relative']
        self.assertEqual(move['name'], '相对运动')
        self.assertEqual(move['inputs']['angle']['name'], '相对转角')
        self.assertIn('当前轴位置', move['description'])

    def test_required_type_file(self):
        self.yaml.unlink()
        report = self.report()
        self.assertEqual(report['status'], 'incomplete')
        self.assertEqual(report['diagnostics'][0]['file'], str(self.yaml))
        self.assertEqual(report['checks']['public_rules'], 'not_run')

    def test_string_enum_and_multiple(self):
        self.yaml.write_text(self.base + '''
      tags: {data_type: string, multiple: true, enum: [open, closed]}
''')
        self.pg.write_text('x :Child name:"X" tags:"closed","open"')
        self.expect('ENGINE_UNAVAILABLE')
        self.pg.write_text('x :Child name:"X" tags:"closed","bad"')
        self.expect('INVALID_ATTRIBUTE')

    def test_binding_is_not_a_fact(self):
        schema = v.types_model.Model(self.base, v.number, v.NUM)
        facts = v.facts(schema, v.Parser(self.pg.read_text()).parse())
        self.assertNotIn('binding_', facts)
        self.assertIn('is_a("Motor","Equipment")', facts)
        self.assertIn('has_type("x","Child")', facts)
        self.assertNotIn('has_type("x","Equipment")', facts)
        self.assertNotIn('has_type("x","Motor")', facts)

    def test_unsafe_or_unsupported_rules(self):
        for source in ['.input equipment', '.include "file"', '.output instance_of(IO=file)',
                       'equipment(X) :- equipment(X).', '.decl a(x:number)\na(X+1) :- a(X).',
                       'violation("TYPE_ROOT",X) :- equipment(X).', 'warning("W",X) :- violation("V",X).']:
            self.dl.write_text(source)
            self.expect('UNSUPPORTED_RULE')
            self.assertEqual(self.report()['checks']['public_rules'], 'not_run')

    def test_viewer(self):
        _, data = visualize.generate(self.path, engine='__missing__')
        props = data['abox']['nodes'][0]['properties']
        self.assertEqual(props[1]['unit'], 'rpm')
        self.assertEqual(props[2]['variable'], 'actual')
        self.assertEqual([e['implicit'] for e in data['tbox']['edges']], [True, False])
        self.assertEqual(data['tbox']['nodes'][1]['source']['line'], 6)
        self.yaml.write_text('types: {}')
        _, data = visualize.generate(self.path)
        self.assertFalse(data['graph_available'])

    @unittest.skipUnless(shutil.which('souffle'), 'requires Soufflé')
    def test_domain_rule(self):
        src = v.ROOT / 'assets/examples/hydraulic-hoist'
        for name in ['tbox.yaml', 'abox.pg', 'tbox.dl']:
            shutil.copy(src / name, self.path)
        report = v.validate(self.path)
        self.assertEqual(report['status'], 'passed', report)
        self.assertIn(['C01', 'Actuator'], report['derived']['instance_of'])
        self.assertEqual({node for node, t in report['derived']['instance_of'] if t == 'Equipment'},
                         {'M01', 'P01', 'V01', 'C01', 'K01', 'S01', 'T01'})
        # Allow the generic actuator in this fixture so the domain rule can run.
        self.yaml.write_text(self.yaml.read_text().replace('[HydraulicCylinder, HydraulicTank]',
                                                           '[Actuator, HydraulicTank]'))
        self.pg.write_text(self.pg.read_text().replace(':HydraulicCylinder', ':Actuator')
                           .replace(' stroke:4000', ''))
        report = v.validate(self.path)
        self.assertEqual(report['status'], 'failed')
        self.assertEqual(report['diagnostics'][0]['constraint_id'], 'HOIST_MISSING_CYLINDER')
        self.dl.write_text(self.dl.read_text().replace('violation(', 'warning('))
        report = v.validate(self.path)
        self.assertEqual(report['status'], 'passed')
        self.assertEqual(report['diagnostics'][0]['severity'], 'warning')
