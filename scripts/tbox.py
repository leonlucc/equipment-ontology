"""Strict YAML source mapping, type resolution and instance checks."""
from graphlib import TopologicalSorter, CycleError
from pathlib import Path
import json
import math
import re
import sys


RELATION_LABEL = re.compile('[A-Z][A-Z0-9]*(_[A-Z0-9]+)*')
DIRECTED_RELATIONS = ('CONTAINS', 'DETECTION')
BUILTIN_RELATIONS = set(DIRECTED_RELATIONS) | {
    'MECHANICAL', 'ELECTRICAL', 'FLUID', 'THERMAL', 'MAGNETIC', 'COMMUNICATION',
}
RESERVED_RELATIONS = {'IS_A', 'LOCATED_IN'}


class Invalid(ValueError):
    def __init__(self, reason, pos=0, obj=None, code=21):
        super().__init__(reason)
        self.pos, self.obj, self.code = pos, obj, code
        self.related_pos = None


def parse(text, number, numeric, *, version_only=False):
    import yaml
    from jsonschema import Draft202012Validator

    marks = {}

    class Loader(yaml.BaseLoader):
        def compose_node(self, parent, index):
            event = self.peek_event()
            if event.anchor or getattr(event, 'tag', None):
                raise Invalid('禁止锚点、别名及显式标签', event.start_mark.index)
            return super().compose_node(parent, index)

    def decode(node, path):
        pos = marks[path] = node.start_mark.index
        if isinstance(node, yaml.MappingNode):
            result = {}
            for key, value in node.value:
                name = decode(key, path + (None,))
                start = key.start_mark.index
                if not isinstance(name, str) or name == '<<':
                    raise Invalid('键必须是字符串且不能为合并键', start)
                if name in result:
                    raise Invalid(f'重复键 {name!r}', start)
                result[name] = decode(value, path + (name,))
                marks[path + (name,)] = start
            return result
        if isinstance(node, yaml.SequenceNode):
            return [decode(child, path + (i,)) for i, child in enumerate(node.value)]
        value = node.value
        if any(0xd800 <= ord(c) <= 0xdfff for c in value):
            raise Invalid('无效 Unicode 字符', pos)
        if node.style:
            return value
        if value in ('true', 'false'):
            return value == 'true'
        if numeric.fullmatch(value):
            result, error = number(value)
            if error:
                raise Invalid(error, pos, code=11)
            return result
        if (value in ('', '~', 'null', 'Null', 'NULL', 'True', 'False', 'TRUE', 'FALSE')
                or re.fullmatch(r'[+-]?(?:\.(?:inf|nan)|(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:e[+-]?[0-9]+)?|0o[0-7]+|0x[0-9a-f]+)', value, re.I)):
            raise Invalid(f'不允许的标量 {value!r}，字符串请加引号', pos)
        return value

    try:
        root = yaml.compose(text, Loader=Loader)
        if root is None:
            raise Invalid('空 YAML 文档')
        if version_only:
            # Only trust a unique top-level scalar in a fully composed document.
            if not isinstance(root, yaml.MappingNode):
                return None
            versions = [v for k, v in root.value if isinstance(k, yaml.ScalarNode) and k.value == 'version']
            if len(versions) != 1 or not isinstance(versions[0], yaml.ScalarNode):
                return None
            data = versions[0].value
        else:
            data = decode(root, ())
    except yaml.YAMLError as exc:
        mark = getattr(exc, 'problem_mark', None)
        raise Invalid(str(exc), mark.index if mark else 0) from exc
    schema = Path(__file__).resolve().parents[1] / 'assets/tbox.schema.json'
    definition = json.loads(schema.read_text(encoding='utf-8'))
    if version_only:
        return data if Draft202012Validator(definition['properties']['version']).is_valid(data) else None
    validator = Draft202012Validator(definition)
    error = next(validator.iter_errors(data), None)
    if error:
        path = tuple(error.absolute_path)
        if (error.validator in ('pattern', 'not') and isinstance(error.instance, str)
                and path + (error.instance,) in marks):
            path += (error.instance,)
        raise Invalid(f'{".".join(map(str, path)) or "TBox"}: {error.message}',
                      marks.get(path, 0), path[1] if len(path) > 1 else None, 22)
    return data, marks


def accepts(field, value):
    if 'enum' in field and value not in field['enum']:
        return False
    limits = field.get('range', {})
    return (('min' not in limits or value > limits['min']
             or (value == limits['min'] and limits.get('min_inclusive', True)))
            and ('max' not in limits or value < limits['max']
                 or (value == limits['max'] and limits.get('max_inclusive', True))))


def combine_values(fields):
    first = fields[0]
    if first['data_type'] == 'string' and any(
            not re.fullmatch(r'[a-z][a-z0-9]*(_[a-z0-9]+)*', value)
            for field in fields if field['data_type'] == 'string' for value in field.get('enum', [])):
        raise ValueError('字符串枚举值应采用 snake_case')
    result = {'data_type': first['data_type']}
    for key, default in [('data_type', None), ('unit', None), ('multiple', False)]:
        if any(f.get(key, default) != first.get(key, default) for f in fields):
            raise ValueError(f'{key} 不一致')
        if key in first:
            result[key] = first[key]
    ranges = [field['range'] for field in fields if 'range' in field]
    if ranges:
        limits = result['range'] = {}
        for side, select in [('min', max), ('max', min)]:
            endpoints = [r for r in ranges if side in r]
            if endpoints:
                bound = limits[side] = select(r[side] for r in endpoints)
                inclusive = f'{side}_inclusive'
                if any(not r.get(inclusive, True) for r in endpoints if r[side] == bound):
                    limits[inclusive] = False
    if any(f.get('required') for f in fields):
        result['required'] = True
    enums = [f['enum'] for f in fields if 'enum' in f]
    if enums:
        result['enum'] = [v for v in enums[0] if all(accepts(f, v) for f in fields)]
        if not result['enum']:
            raise ValueError('枚举与值域交集为空')
    if ranges and not enums:
        lower = limits.get('min', -sys.float_info.max)
        if not limits.get('min_inclusive', True):
            lower = math.nextafter(lower, math.inf)
        if not math.isfinite(lower) or not accepts(result, lower):
            raise ValueError('数值区间交集为空')
    return result


GROUPS = ('attributes', 'variables', 'operations')


def display_metadata(fields, owners, ancestry):
    """Keep the most specific text for each field, independent of parent order."""
    result = {}
    for key in ('name', 'description'):
        texts = {owner: field[key].strip() for owner, field in zip(owners, fields)
                 if field.get(key, '').strip()}
        if texts:
            values = [value for owner, value in texts.items()
                      if not any(owner != other and owner in ancestry[other] for other in texts)]
            result[key] = ' / '.join(dict.fromkeys(values))
    return result


def merge(types, lineage, ancestry, binding_template):
    declarations = {}
    for owner in sorted(lineage):
        for group in GROUPS:
            for name, spec in types[owner].get(group, {}).items():
                declarations.setdefault(name, []).append((owner, group, spec))
    effective = {key: {} for key in GROUPS}
    for name, entries in declarations.items():
        owners, groups, fields = zip(*entries)
        try:
            if len(set(groups)) != 1:
                raise ValueError('跨类别重名')
            group = groups[0]
            if group == 'operations':
                merged = {}
                for direction in ('inputs', 'outputs'):
                    params = [f.get(direction, {}) for f in fields]
                    if any(p.keys() != params[0].keys() for p in params):
                        raise ValueError(f'{direction} 参数名不同')
                    merged[direction] = {}
                    for key in params[0]:
                        try:
                            values = [p[key] for p in params]
                            merged[direction][key] = combine_values(values)
                            merged[direction][key].update(display_metadata(values, owners, ancestry))
                        except ValueError as exc:
                            raise ValueError(f'{direction}.{key}: {exc}') from exc
            else:
                merged = combine_values(fields)
            if group == 'variables':
                for key in ('role', 'binding_template'):
                    declared = {f[key] for f in fields if key in f}
                    if len(declared) > 1:
                        raise ValueError(f'{key} 不一致')
                    if declared:
                        merged[key] = declared.pop()
                if binding_template is not None:
                    merged.setdefault('binding_template', binding_template)
            merged.update(display_metadata(fields, owners, ancestry))
            effective[group][name] = merged
        except ValueError as exc:
            raise ValueError(f'{name} ({", ".join(owners)}): {exc}') from exc
    return effective


def check_value(field, key, values, pos, obj, issue, *, device=False):
    if len(values) > 1 and not field.get('multiple'):
        issue(25, key, pos, obj, 'SINGLE_VALUE_REQUIRED')
    for kind, raw, start in values:
        if kind != field['data_type']:
            issue(25, f"{key}: expected {field['data_type']}", start, obj, 'TYPE_MISMATCH')
            continue
        value = float(raw) if kind == 'number' else raw == 'true' if kind == 'boolean' else raw
        if device and key == 'name' and not raw.strip():
            issue(25, key, start, obj, 'BLANK_NAME')
        elif not accepts(field, value):
            issue(25, f'{key}: {raw}', start, obj, 'OUT_OF_RANGE')


class Model:
    def __init__(self, text, number, numeric):
        data, marks = parse(text, number, numeric)
        self.name = data.get('name')
        self.version = data.get('version')
        self.types = data['types']
        self.group_types = data.get('group_types', {})
        self.references = {name: spec['model_ref'] for name, spec in self.types.items()
                           if 'model_ref' in spec}
        self.binding_template = data.get('binding_template')
        self.marks, self.lineage, self.effective = marks, {}, {}
        self.parents = {}
        for name, spec in self.types.items():
            path = ('types', name)
            pos = marks[path]
            self.parents[name] = spec.get('extends', [] if name == 'Equipment' else ['Equipment'])
            for i, parent in enumerate(self.parents[name]):
                start = marks.get(path + ('extends', i), pos)
                if parent not in self.types:
                    raise Invalid(f'{name} 引用未声明父类型 {parent}', start, name, 23)
                if parent in self.references:
                    raise Invalid(f'{name} 不能继承外部引用类型 {parent}', start, name, 32)
        try:
            for name in TopologicalSorter(self.parents).static_order():
                lineage = {name}.union(*(self.lineage[p] for p in self.parents[name]))
                self.lineage[name] = lineage
                if name in self.references:
                    attributes = self.effective['Equipment']['attributes']
                    self.effective[name] = {
                        'attributes': {k: attributes[k] for k in ('name', 'source_ref') if k in attributes},
                        'variables': {},
                        'operations': {},
                    }
                    continue
                try:
                    self.effective[name] = merge(self.types, lineage, self.lineage, self.binding_template)
                except ValueError as exc:
                    raise Invalid(str(exc), marks['types', name], name, 24) from exc
        except CycleError as exc:
            name = exc.args[1][0]
            raise Invalid(' -> '.join(exc.args[1]), marks['types', name], name, 13) from exc

        self.relation_root = data.get('relations', {}).get('RELATIONSHIP')
        self.relations = {}
        if self.relation_root is not None:
            self.resolve_relations(data['relations'])

    def resolve_relations(self, declarations):
        """Build concrete definitions independently of YAML declaration order."""
        common = self.relation_attributes('RELATIONSHIP', self.relation_root, {})
        for label, spec in declarations.items():
            if label == 'RELATIONSHIP':
                continue
            path = ('relations', label)
            if label in RESERVED_RELATIONS:
                raise Invalid(f'{label} 不能声明为设备关系', self.marks[path], label, 34)
            effective = dict(spec)
            if label in DIRECTED_RELATIONS and effective.setdefault('direction', 'directed') != 'directed':
                raise Invalid(f'{label} 必须有向', self.marks[path + ('direction',)], label, 34)
            for i, pair in enumerate(spec.get('endpoints', [])):
                for side, names in pair.items():
                    for j, name in enumerate(names):
                        if name not in self.types:
                            pos = self.marks[path + ('endpoints', i, side, j)]
                            raise Invalid(f'{label} 引用未声明端点类型 {name}', pos, label, 34)
            effective['attributes'] = self.relation_attributes(label, spec, common)
            if label == 'DETECTION' and 'connection_type' in effective['attributes']:
                field = effective['attributes']['connection_type']
                if field['data_type'] != 'string' or field.get('multiple'):
                    owner = label if 'connection_type' in spec.get('attributes', {}) else 'RELATIONSHIP'
                    pos = self.marks['relations', owner, 'attributes', 'connection_type']
                    raise Invalid('检测连接形式必须是单值字符串', pos, label, 34)
            self.relations[label] = effective

    def relation_attributes(self, label, spec, common):
        attrs = common.copy()
        for key, field in spec.get('attributes', {}).items():
            parent = common.get(key, {})
            try:
                # A refinement can only narrow the inherited value set.
                if parent:
                    field = {**{k: parent[k] for k in ('unit', 'multiple') if k in parent}, **field}
                fields = [parent, field] if parent else [field]
                constraints = combine_values(fields)
            except ValueError as exc:
                pos = self.marks['relations', label, 'attributes', key]
                origin = f' 与 RELATIONSHIP.{key}' if parent else ''
                error = Invalid(f'{label}.{key}{origin}: {exc}', pos, label, 34)
                if parent:
                    error.related_pos = self.marks['relations', 'RELATIONSHIP', 'attributes', key]
                raise error from exc
            attrs[key] = {**parent, **field, **constraints}
        return attrs

    def resolve(self, labels):
        references = self.references.keys() & labels
        if references:
            if len(set(labels) - {'Equipment'}) != 1:
                raise ValueError('外部引用类型不能与其他具体类型组合')
            return self.effective[next(iter(references))]
        if len(labels) == 1:
            return self.effective[labels[0]]
        lineage = set().union(*(self.lineage[t] for t in labels))
        return merge(self.types, lineage, self.lineage, self.binding_template)

    def check(self, rows, text, issue):
        external = {row['id'] for row in rows if not row['direction']
                    and any(label in self.references for label, _ in row['labels'])}
        for row in rows:
            obj = row['id']
            for key, values, pos in row['properties']:
                if row['direction'] and key == 'relationship_id':
                    issue(25, key, pos, obj, 'RESERVED_EDGE_KEY')
                if not re.fullmatch('[a-z][a-z0-9]*(_[a-z0-9]+)*', key):
                    issue(25, key, pos, obj, 'INVALID_KEY')
                for kind, raw, start in values:
                    if kind == 'string' and text[start] != '"':
                        issue(25, key, start, obj, 'DOUBLE_QUOTES_REQUIRED')
                if len({v[0] for v in values}) > 1:
                    issue(25, key, pos, obj, 'MIXED_TYPES')
            if row['direction']:
                if row['a'] in external and any(t == 'CONTAINS' for t, _ in row['labels']):
                    issue(32, f"外部引用设备 {row['a']} 不能包含本地部件", row['pos'], obj)
                if row['labels'] and not RELATION_LABEL.fullmatch(row['labels'][0][0]):
                    issue(25, '关系标签应采用 UPPER_SNAKE_CASE', row['pos'], obj)
                continue
            if any(t in self.group_types for t, _ in row['labels']):
                continue  # Group fields and references are checked by inspect_abox.
            labels = [t for t, _ in row['labels']]
            if not labels:
                continue  # Missing labels are reported by inspect_abox.
            unknown = set(labels) - self.types.keys()
            if unknown:
                issue(15, ', '.join(sorted(unknown)), row['pos'], obj)
                continue
            for t, pos in row['labels']:
                if any(t != u and t in self.lineage[u] for u in labels):
                    issue(25, t, pos, obj, 'REDUNDANT_TYPE')
            try:
                effective = self.resolve(labels)
            except ValueError as exc:
                issue(32 if obj in external else 24, str(exc), row['pos'], obj)
                continue
            attrs = effective['attributes']
            seen = set()
            for key, values, pos in row['properties']:
                seen.add(key)
                if key.startswith('binding_'):
                    variable = key[8:]
                    field = effective['variables'].get(variable)
                    if field is None:
                        issue(26, key, pos, obj, 'UNKNOWN_VARIABLE')
                    elif len(values) != 1 or values[0][0] != 'string' or not values[0][1].strip():
                        issue(26, key, pos, obj, 'INVALID_BINDING')
                    else:
                        template = field.get('binding_template')
                        if template is not None:
                            expected = template.format(id=obj, variable=variable)
                            if values[0][1] != expected:
                                issue(26, f'{key}: expected {expected!r}', values[0][2],
                                      obj, 'BINDING_TEMPLATE_MISMATCH')
                    continue
                if key not in attrs:
                    reason = 'VARIABLE_VALUE' if key in effective['variables'] else 'UNDECLARED_ATTRIBUTE'
                    issue(25, key, pos, obj, reason)
                    continue
                check_value(attrs[key], key, values, pos, obj, issue, device=True)
            for key, field in attrs.items():
                if field.get('required') and key not in seen:
                    issue(25, key, row['pos'], obj, 'MISSING_REQUIRED')
