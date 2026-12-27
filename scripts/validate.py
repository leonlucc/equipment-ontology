#!/usr/bin/env python3
"""Validate equipment ontology models with tbox.yaml and abox.pg."""
import argparse
import csv
from decimal import Decimal, InvalidOperation
import json
import math
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import tempfile
import sys

if __package__:
    from . import tbox as types_model, domain
else:
    import tbox as types_model
    import domain

ROOT = Path(__file__).resolve().parents[1]
CATALOG = [
    ('FILE_READ_ERROR', 'Model file could not be read.'),
    ('INVALID_ENCODING', 'Model file must use UTF-8 encoding.'),
    ('PG_SYNTAX_ERROR', 'Invalid PG syntax.'),
    ('DUPLICATE_NODE_ID', 'Node ID must be unique within the model.'),
    ('DUPLICATE_EDGE_ID', 'Edge ID must be unique within the model.'),
    ('UNDECLARED_ENDPOINT', 'Relationship endpoint must be explicitly declared.'),
    ('MISSING_EDGE_ID', 'ABox relationship ID is required.'),
    ('DUPLICATE_LABEL', 'Label must not be declared more than once.'),
    ('DUPLICATE_PROPERTY_KEY', 'Property key must not be declared more than once.'),
    ('INVALID_MODEL_STRUCTURE', 'Model structure does not conform to the specification.'),
    ('NUMBER_MAPPING_ERROR', 'Numeric value cannot be mapped to binary64.'),
    ('MISSING_ROOT', 'Root equipment type is missing.'),
    ('TYPE_CYCLE', 'Type inheritance contains a cycle.'),
    ('TYPE_ROOT', 'Equipment type must inherit from Equipment.'),
    ('INVALID_TYPE', 'Equipment references an undeclared type.'),
    ('CONTAINS_CYCLE', 'Physical composition contains a cycle.'),
    ('MULTIPLE_PARENTS', 'Equipment has multiple direct composition parents.'),
    ('ENGINE_UNAVAILABLE', 'Required rule engine is unavailable.'),
    ('ENGINE_EXECUTION_FAILED', 'Rule engine execution failed.'),
    ('EVALUATION_TIMEOUT', 'Rule evaluation exceeded the time limit.'),
    ('INVALID_YAML', 'Invalid YAML syntax or scalar.'),
    ('INVALID_SCHEMA', 'Invalid TBox structure.'),
    ('UNKNOWN_PARENT', 'Unknown parent type.'),
    ('MEMBER_CONFLICT', 'Incompatible member definitions.'),
    ('INVALID_ATTRIBUTE', 'Invalid instance property or label.'),
    ('INVALID_BINDING', 'Invalid variable binding.'),
    ('DEPENDENCY_ERROR', 'Install requirements.txt or restore schema.'),
    ('UNSUPPORTED_RULE', 'Domain rules could not be verified.'),
    ('DOMAIN_CONSTRAINT', 'Domain constraint triggered.'),
    ('ISOLATED_EQUIPMENT', 'Equipment has no relationship with another equipment node.'),
    ('DISCONNECTED_COMPONENT', 'Equipment component is disconnected from the rest of the ABox.'),
    ('INVALID_MODEL_REFERENCE', 'Invalid use of an external model type.'),
    ('MISSING_MODEL_VERSION', 'Model version is not specified.'),
    ('INVALID_RELATION_DEFINITION', 'Invalid relationship type definition.'),
    ('UNDECLARED_RELATION', 'Relationship type is not declared.'),
    ('INVALID_RELATION', 'Relationship violates its type declaration.'),
]
NUM = re.compile(r'-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?\Z')


class ParseError(ValueError):
    def __init__(self, message, pos):
        super().__init__(message)
        self.pos = pos


class Parser:
    """Cursor parser preserving declarations, numeric lexemes and source positions."""
    def __init__(self, text):
        self.s = text
        self.i = 0

    def fail(self, message):
        raise ParseError(message, self.i)

    def peek(self):
        return self.s[self.i:self.i + 1]

    def line_break(self):
        if self.peek() not in ('\r', '\n'):
            return False
        self.i += 2 if self.s.startswith('\r\n', self.i) else 1
        return True

    def empty(self):
        while self.peek() and self.peek() in ' \t':
            self.i += 1
        if self.peek() == '#':
            while self.peek() and self.peek() not in '\r\n':
                self.i += 1

    def dws(self):
        start = self.i
        while True:
            spaces = self.i
            while self.peek() and self.peek() in ' \t':
                self.i += 1
            had_spaces = self.i > spaces
            if self.peek() == '#':
                while self.peek() and self.peek() not in '\r\n':
                    self.i += 1
            if self.line_break():
                continue
            if had_spaces:
                return True
            self.i = start
            return False

    def quoted(self):
        quote = self.peek()
        self.i += 1
        out = []
        escapes = {'n': '\n', 'r': '\r', 't': '\t', 'b': '\b', 'f': '\f',
                   '"': '"', "'": "'", '\\': '\\', '/': '/'}
        while self.peek() and self.peek() != quote:
            c = self.peek()
            self.i += 1
            if c == '\\':
                c = self.peek()
                self.i += 1
                if c == 'u':
                    h = self.s[self.i:self.i + 4]
                    if not re.fullmatch('[0-9a-fA-F]{4}', h):
                        self.fail('Invalid Unicode escape.')
                    out.append(chr(int(h, 16)))
                    self.i += 4
                elif c in escapes:
                    out.append(escapes[c])
                else:
                    self.fail('Invalid string escape.')
            elif ord(c) < 32 and c not in '\n\r\t':
                self.fail('Invalid control character in string.')
            else:
                out.append(c)
        if not self.peek():
            self.fail('Unterminated quoted string.')
        self.i += 1
        value = ''.join(out)
        # Normalize escaped surrogate pairs to the same Unicode string as literal text.
        try:
            return value.encode('utf-16', 'surrogatepass').decode('utf-16')
        except UnicodeError:
            self.fail('Invalid Unicode surrogate sequence.')

    def identifier(self, value=False):
        if self.peek() and self.peek() in '\"\'':
            result = self.quoted()
            if not value and not result:
                self.fail('Identifier must not be empty.')
            return result
        start = self.i
        if not self.peek() or self.peek() in ':,#-\'"':
            self.fail('Expected an identifier.')
        while self.peek():
            c = self.peek()
            if ord(c) <= 32 or c in '<>"{}|^`\\' or (value and c == ','):
                break
            self.i += 1
        if self.i == start:
            self.fail('Expected an identifier.')
        return self.s[start:self.i]

    def value(self):
        pos = self.i
        if self.peek() and self.peek() in '\"\'':
            return ('string', self.quoted(), pos)
        if self.peek() == '-':
            start = self.i
            while self.peek() and self.peek() not in ' \t\r\n,':
                self.i += 1
            raw = self.s[start:self.i]
            if not NUM.fullmatch(raw):
                self.fail('Invalid negative number.')
        else:
            raw = self.identifier(value=True)
        kind = 'number' if NUM.fullmatch(raw) else 'boolean' if raw in ('true', 'false') else 'string'
        return (kind, raw, pos)

    def property(self):
        pos = self.i
        if self.peek() and self.peek() in '\"\'':
            key = self.identifier()
            if self.peek() != ':':
                self.fail('Expected a colon after property key.')
            self.i += 1
        else:
            token = self.identifier()
            # A key containing colons requires whitespace after its final colon.
            split = token.rfind(':') if token.endswith(':') else token.find(':')
            if split < 1:
                self.fail('Expected a property key followed by a colon.')
            key = token[:split]
            self.i -= len(token) - split - 1
        self.dws()
        values = [self.value()]
        while True:
            save = self.i
            self.dws()
            if self.peek() != ',':
                self.i = save
                break
            self.i += 1
            self.dws()
            values.append(self.value())
        return (key, values, pos)

    def statement(self):
        pos = self.i
        first = self.identifier()
        after_first = self.i
        edge_id = None
        # Try an ID-prefixed edge before the node/unidentified-edge alternatives.
        if self.peek() == ':' or (self.s[pos:pos + 1] not in '\"\'' and first.endswith(':')):
            if self.peek() == ':':
                self.i += 1
                candidate = first
            else:
                candidate = first[:-1]
            try:
                if not candidate or not self.dws():
                    self.fail('Expected edge endpoints.')
                a = self.identifier()
                if not self.dws() or self.s[self.i:self.i + 2] not in ('->', '--'):
                    self.fail('Expected an edge direction.')
                edge_id = candidate
            except ParseError:
                self.i = after_first
        has_direction = edge_id is not None
        if edge_id is None:
            a = first
            save = self.i
            if not self.dws() or self.s[self.i:self.i + 2] not in ('->', '--'):
                self.i = save
            else:
                has_direction = True
        direction = None
        b = None
        if has_direction:
            direction = self.s[self.i:self.i + 2]
            self.i += 2
            if not self.dws():
                self.fail('Expected whitespace before target endpoint.')
            b = self.identifier()
        labels, props = [], []
        while True:
            save = self.i
            if not self.dws() or not self.peek():
                self.i = save
                break
            if self.peek() == ':' and not props:
                self.i += 1
                while self.peek() and self.peek() in ' \t':
                    self.i += 1
                label_pos = self.i
                labels.append((self.identifier(), label_pos))
            else:
                props.append(self.property())
        self.empty()
        if self.peek() not in ('', '\r', '\n'):
            self.fail('Unexpected content after statement.')
        return {'id': edge_id if direction else first, 'a': a, 'b': b,
                'direction': direction, 'labels': labels, 'properties': props, 'pos': pos}

    def parse(self):
        result = []
        while self.i < len(self.s):
            self.empty()
            if not self.line_break() and self.peek():
                result.append(self.statement())
        return result


def number(raw):
    """Return (binary64 value, error reason); never round before checking."""
    try:
        exact = Decimal(raw)
        converted = float(exact)
        if not exact.is_finite():
            return None, 'NON_FINITE_NUMBER'
        if not math.isfinite(converted):
            return None, 'NUMBER_OVERFLOW'
        if exact != 0 and converted == 0:
            return None, 'NUMBER_UNDERFLOW'
        if exact == exact.to_integral_value() and Decimal.from_float(converted) != exact:
            return None, 'INTEGER_PRECISION_LOSS'
        return converted, None
    except (InvalidOperation, OverflowError, ValueError):
        return None, 'NUMBER_OVERFLOW'


def source_line(text, pos):
    """Count CRLF as one line break without changing quoted PG content."""
    return 1 + text.count('\n', 0, pos) + text.count('\r', 0, pos) - text.count('\r\n', 0, pos)


def emit(diags, n, reason, path=None, text='', pos=None, obj=None, reason_code=None):
    code, message = CATALOG[n - 1]
    line = source_line(text, pos) if pos is not None else None
    column = pos - max(text.rfind('\n', 0, pos), text.rfind('\r', 0, pos)) if pos is not None else None
    diags.append(dict(id=f'EO-{n:03d}', code=code, message=message,
                      severity='warning' if n in (17, 30, 31, 33) else 'error', reason=reason,
                      reason_code=reason_code, file=str(path) if path else None,
                      line=line, column=column, object_id=obj,
                      constraint_id=code if 12 <= n <= 17 else None))


def load(path, diags):
    try:
        raw = path.read_bytes()
    except OSError as exc:
        emit(diags, 1, str(exc), path)
        return None, ''
    try:
        text = raw.decode('utf-8')
    except UnicodeDecodeError as exc:
        emit(diags, 2, str(exc), path)
        return None, ''
    parser = Parser(text)
    try:
        return parser.parse(), parser.s
    except ParseError as exc:
        emit(diags, 3, str(exc), path, parser.s, exc.pos)
        return None, parser.s


def inspect_abox(rows, text, path, diags, tbox):
    group_types = tbox.group_types if tbox else {}
    groups = {}
    nodes, edges = {}, {}
    for row in rows:
        obj, pos = row['id'], row['pos']
        def issue(n, reason, sub=None, at=pos):
            emit(diags, n, reason, path, text, at, obj, sub)
        is_edge = row['direction'] is not None
        if is_edge:
            if obj is None:
                issue(7, 'ABox relationship has no native PG edge ID.')
            if obj is not None:
                if obj in edges:
                    issue(5, f'Edge ID {obj!r} is declared more than once.')
                edges[obj] = row
        else:
            if obj in nodes:
                issue(4, f'Node ID {obj!r} is declared more than once.')
            nodes[obj] = row
        labels = [label for label, _ in row['labels']]
        if len(set(labels)) != len(labels):
            issue(8, 'The declaration contains repeated labels.')
        keys = [key for key, _, _ in row['properties']]
        if len(set(keys)) != len(keys):
            issue(9, 'The declaration contains repeated property keys.')
        if is_edge:
            if len(labels) != 1:
                issue(10, 'Relationship must have exactly one semantic label.', 'INVALID_RELATION_LABEL_COUNT')
            if 'IS_A' in labels:
                issue(10, 'ABox must not declare inheritance.', 'INVALID_ABOX_DECLARATION')
            if 'LOCATED_IN' in labels:
                issue(10, 'Declare membership on the group instead of LOCATED_IN.', 'INVALID_ABOX_DECLARATION')
            for label in types_model.DIRECTED_RELATIONS:
                if label in labels and row['direction'] != '->':
                    issue(10, f'{label} must be directed.', 'INVALID_RELATION_DIRECTION')
        else:
            if 'EquipmentType' in labels:
                issue(10, 'ABox must not declare type nodes.', 'INVALID_ABOX_DECLARATION')
            group = next((t for t in labels if t in group_types), None)
            if group:
                groups[obj] = group
                names = next((v for k, v, _ in row['properties'] if k == 'name'), [])
                if (len(labels) != 1 or set(keys) - {'name', 'members'} or len(names) != 1
                        or names[0][0] != 'string' or not names[0][1].strip()):
                    issue(10, 'Group requires one group type, a nonblank name and optional members.',
                          'INVALID_GROUP')
            elif any(t.endswith('Group') for t in labels) and tbox:
                issue(10, 'Expected a concrete type declared in group_types.', 'UNKNOWN_GROUP_TYPE')
            elif not labels:
                issue(10, 'Equipment node requires at least one type label.', 'MISSING_TYPE_LABEL')
        for key, values, _ in row['properties']:
            for kind, raw, value_pos in values:
                if kind == 'number':
                    _, error = number(raw)
                    if error:
                        issue(11, f'Property {key!r} value {raw!r} cannot be mapped: {error}.', error, value_pos)
    # Resolve forward references only after collecting the entire node namespace.
    equipment = {obj for obj, node in nodes.items() if tbox and node['labels']
                 and all(t in tbox.types for t, _ in node['labels'])}
    counts = {}
    for row in rows:
        obj = row['id']
        if row['direction']:
            for endpoint in (row['a'], row['b']):
                if endpoint not in nodes:
                    emit(diags, 6, f'Endpoint {endpoint!r} is not explicitly declared.', path,
                         text, row['pos'], obj)
                elif endpoint in groups:
                    emit(diags, 10, 'Relationship endpoints must be equipment.',
                         path, text, row['pos'], obj, 'INVALID_GROUP_ENDPOINT')
        elif obj in groups:
            group_type = groups[obj]
            limit = group_types[group_type].get('max_groups_per_equipment')
            members = next((v for k, v, _ in row['properties'] if k == 'members'), [])
            seen = set()
            for kind, member, pos in members:
                if kind != 'string' or member not in equipment:
                    emit(diags, 10, f'{member!r} must reference a declared equipment node.',
                         path, text, pos, obj, 'INVALID_GROUP_MEMBER')
                elif member in seen:
                    emit(diags, 10, f'Duplicate member {member!r}.',
                         path, text, pos, obj, 'DUPLICATE_GROUP_MEMBER')
                elif limit is not None:
                    pair = (group_type, member)
                    counts[pair] = counts.get(pair, 0) + 1
                    if counts[pair] > limit:
                        emit(diags, 10, f'{member!r} exceeds {group_type} limit {int(limit)}.',
                             path, text, pos, obj, 'GROUP_LIMIT_EXCEEDED')
                seen.add(member)
    return nodes, edges


def inspect_relations(tbox, nodes, edges, issue):
    # Resolve once per node, including ancestors of every explicitly assigned type.
    types = {}
    for obj, node in nodes.items():
        labels = {label for label, _ in node['labels']}
        if labels and labels <= tbox.types.keys():
            types[obj] = set().union(*(tbox.lineage[t] for t in labels))

    for obj, edge in edges.items():
        left, right = types.get(edge['a']), types.get(edge['b'])
        if not left or not right or len(edge['labels']) != 1:
            continue
        label, label_pos = edge['labels'][0]
        if label == 'RELATIONSHIP':
            issue(36, label, label_pos, obj, 'ABSTRACT_RELATION')
            continue
        spec = tbox.relations.get(label)
        if spec is None:
            if (label not in types_model.RESERVED_RELATIONS
                    and types_model.RELATION_LABEL.fullmatch(label)):
                issue(35, label, label_pos, obj, 'UNKNOWN_RELATION')
            continue
        directed = edge['direction'] == '->'
        if 'direction' in spec and directed != (spec['direction'] == 'directed'):
            if label not in types_model.DIRECTED_RELATIONS:  # Already checked by inspect_abox.
                issue(36, label, edge['pos'], obj, 'INVALID_RELATION_DIRECTION')
            continue

        def matches(a, b):
            return any(not a.isdisjoint(pair['a']) and not b.isdisjoint(pair['b'])
                       for pair in spec['endpoints'])

        if 'endpoints' in spec and not matches(left, right) and (directed or not matches(right, left)):
            issue(36, f"{label}: {edge['a']}, {edge['b']}", edge['pos'], obj, 'INVALID_RELATION_ENDPOINTS')
        attrs = spec.get('attributes', {})
        seen = set()
        for key, values, pos in edge['properties']:
            seen.add(key)
            if key in attrs:
                types_model.check_value(attrs[key], key, values, pos, obj, issue)
            elif key != 'relationship_id':
                issue(25, key, pos, obj, 'UNDECLARED_ATTRIBUTE')
        for key, field in attrs.items():
            if field.get('required') and key not in seen:
                issue(25, key, edge['pos'], obj, 'MISSING_REQUIRED')


def inspect_topology(rows, nodes, text, path, diags):
    if len(nodes) < 2:
        return
    neighbors = {node: [] for node in nodes}
    for row in rows:
        if row['direction'] and row['a'] != row['b']:
            neighbors[row['a']].append(row['b'])
            neighbors[row['b']].append(row['a'])

    unseen = set(nodes)
    for node in nodes:
        if node not in unseen:
            continue
        unseen.remove(node)
        if not neighbors[node]:
            emit(diags, 30, f'Equipment {node!r} has no edge to another node.',
                 path, text, nodes[node]['pos'], node)
            continue

        members = [node]
        for member in members:
            for neighbor in neighbors[member]:
                if neighbor in unseen:
                    unseen.remove(neighbor)
                    members.append(neighbor)
        if len(members) < len(nodes):
            listing = ', '.join(repr(member) for member in members)
            emit(diags, 31, f'Component of {len(members)} devices: {listing}.',
                 path, text, nodes[node]['pos'], node)
            diags[-1]['member_ids'] = members


def atom(value):
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, float):
        # Soufflé 2.5 rejects exponents and subnormal literals. Scaling by
        # 2**52 makes even the smallest subnormal normal without rounding.
        if 0 < abs(value) < sys.float_info.min:
            return f'({atom(math.ldexp(value, 52))} / 4503599627370496.0)'
        literal = format(Decimal(repr(value)), 'f')
        return literal if '.' in literal else literal + '.0'
    return repr(value)


def facts(tbox, abox):
    out = []
    def fact(name, *args):
        out.append(f'{name}({",".join(atom(a) for a in args)}).')
    for child, parents in tbox.parents.items():
        fact('equipment_type', child)
        for parent in parents:
            fact('is_a', child, parent)
    for row in abox:
        edge = row['direction'] is not None
        if edge:
            fact('relationship', row['id'], row['a'], row['b'], row['labels'][0][0],
                 'directed' if row['direction'] == '->' else 'undirected')
        elif row['labels'][0][0] in tbox.group_types:
            props = {key: values for key, values, _ in row['properties']}
            fact('group_instance', row['id'], props['name'][0][1])
            fact('group_type_of', row['id'], row['labels'][0][0])
            for _, member, _ in props.get('members', []):
                fact('member_of', member, row['id'])
            continue
        else:
            fact('equipment', row['id'])
            for label, _ in row['labels']:
                fact('has_type', row['id'], label)
        for key, values, _ in row['properties']:
            if not edge and key.startswith('binding_'):
                continue
            seen = set()
            for kind, raw, _ in values:
                value = number(raw)[0] if kind == 'number' else int(raw == 'true') if kind == 'boolean' else raw
                if (kind, value) in seen:
                    continue
                seen.add((kind, value))
                fact(('relationship' if edge else 'equipment') + '_property_' + kind,
                     row['id'], key, value)
    return '\n'.join(out) + '\n'


def run_process(command, timeout, cwd):
    with tempfile.TemporaryFile() as stdout, tempfile.TemporaryFile() as stderr:
        if os.name == 'posix':
            # Set limits in a fresh interpreter, avoiding preexec_fn in threaded callers.
            command = [sys.executable, '-I', '-c',
                       'import os,resource,sys;'
                       'resource.setrlimit(resource.RLIMIT_FSIZE,(16777216,16777216));'
                       'sys.platform.startswith("linux") and resource.setrlimit(resource.RLIMIT_DATA,(268435456,268435456));'
                       'os.execvp(sys.argv[1],sys.argv[1:])', *command]
        process = subprocess.Popen(command, cwd=cwd, stdout=stdout, stderr=stderr,
                                   start_new_session=os.name == 'posix')
        try:
            process.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            if os.name == 'posix':
                try:
                    os.killpg(process.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
            else:
                process.kill()
            process.wait()
            raise
        stderr.seek(0)
        return process.returncode, stderr.read(8192).decode('utf-8', 'replace')


def output_rows(work, name, arity):
    with (work / f'{name}.csv').open(encoding='utf-8', newline='') as stream:
        for row in csv.reader(stream, strict=True):
            if arity == 0 and row == ['()']:
                row = []
            if len(row) != arity:
                raise ValueError(f'Invalid {name} output: expected {arity} columns, got {len(row)}.')
            # Soufflé 2.5 retains the escape before literal double quotes.
            yield [cell.replace('\\"', '"') for cell in row]


def evaluate(tbox, abox, engine, timeout, diags, program=None, derived=None):
    rules, constraints, outputs = program or ('', {}, {})
    executable = shutil.which(engine)
    if not executable:
        emit(diags, 18, f'Soufflé executable {engine!r} was not found.')
        return False, []
    executable = str(Path(executable).resolve())
    with tempfile.TemporaryDirectory(prefix='equipment-validator-') as directory:
        work = Path(directory)
        # Behavior probe distinguishes binary32 from binary64 without trusting version text.
        probe = '.decl probe(v:unsigned)\nprobe(1) :- 1.0000000000000002 != 1.0.\n.output probe\n'
        (work / 'probe.dl').write_text(probe)
        try:
            code, stderr = run_process([executable, '--no-preprocessor', '-D', str(work), str(work / 'probe.dl')], timeout, work)
            output = work / 'probe.csv'
            if code or not output.is_file() or output.read_text().strip() != '1':
                emit(diags, 18, 'Rule engine failed the binary64 numeric configuration probe. ' + stderr)
                return False, []
            core = (ROOT / 'assets/core.dl').read_text(encoding='utf-8')
            (work / 'model.dl').write_text(core + '\n' + facts(tbox, abox) + '\n' + rules, encoding='utf-8')
            code, stderr = run_process([executable, '--no-preprocessor', '-D', str(work), str(work / 'model.dl')], timeout, work)
            if code:
                emit(diags, 19, f'Rule engine exited with status {code}. {stderr}')
                return False, []
            results = []
            for name in ('violation', 'warning'):
                for constraint, obj in output_rows(work, name, 2):
                    index = next((i for i in range(12, 18) if CATALOG[i - 1][0] == constraint), None)
                    if index is None and constraints.get(constraint) == name:
                        results.append((29, obj, constraint, name))
                        continue
                    if index is None or (name == 'warning') != (index == 17):
                        raise ValueError(f'Unexpected constraint {constraint!r}.')
                    results.append((index, obj, constraint, name))
            tables = {name: list(output_rows(work, name, arity)) for name, arity in outputs.items()}
            if derived is not None:
                derived.update(tables)
            return True, sorted(set(results))
        except subprocess.TimeoutExpired:
            emit(diags, 20, f'Rule engine exceeded the {timeout:g}-second time limit.')
        except (OSError, ValueError, csv.Error) as exc:
            emit(diags, 19, f'Rule engine output or execution failed: {exc}')
        return False, []


def read_skill_version(path):
    import yaml

    source = path.read_text(encoding='utf-8')
    header, boundary, _ = source.removeprefix('---\n').partition('\n---\n')
    if not source.startswith('---\n') or not boundary:
        raise ValueError('Missing YAML front matter in SKILL.md.')
    try:
        version = yaml.safe_load(header)['metadata']['version']
    except (yaml.YAMLError, KeyError, TypeError) as exc:
        raise ValueError('Cannot read metadata.version in SKILL.md.') from exc
    if not isinstance(version, str) or not re.fullmatch(r'(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*)){2}', version):
        raise ValueError('SKILL.md metadata.version must be a MAJOR.MINOR.PATCH string.')
    return version


def validate(model, engine='souffle', timeout=30):
    model = Path(model)
    diags = []
    checks = {'structure': 'not_run', 'topology': 'not_run', 'mapping': 'not_run', 'public_rules': 'not_run',
              'domain_rules': 'not_applicable'}
    skill_path = ROOT / 'SKILL.md'
    skill_version = None
    try:
        skill_version = read_skill_version(skill_path)
    except (OSError, ValueError, ImportError) as exc:
        emit(diags, 27, str(exc), skill_path)
    yaml_path = model / 'tbox.yaml'
    domain_path = model / 'tbox.dl'
    present = os.path.lexists(domain_path)
    program, derived, limitations = None, {}, []
    tt, tbox, model_version = '', None, None
    try:
        tt = yaml_path.read_text(encoding='utf-8')
        tbox = types_model.Model(tt, number, NUM)
        model_version = tbox.version
    except types_model.Invalid as exc:
        emit(diags, exc.code, str(exc), yaml_path, tt, exc.pos, exc.obj,
             str(exc) if exc.code == 11 else None)
        if exc.related_pos is not None:
            pos = exc.related_pos
            diags[-1]['related_location'] = dict(file=str(yaml_path), line=source_line(tt, pos),
                                                 column=pos - tt.rfind('\n', 0, pos))
        try:
            model_version = types_model.parse(tt, number, NUM, version_only=True)
        except (OSError, ValueError, RecursionError):
            pass  # Preserve the original diagnostic if version recovery fails.
    except UnicodeError as exc:
        emit(diags, 2, str(exc), yaml_path)
    except OSError as exc:
        emit(diags, 1, str(exc), yaml_path)
    except ImportError as exc:
        emit(diags, 27, str(exc), yaml_path)
    except (ValueError, RecursionError) as exc:
        emit(diags, 21, str(exc), yaml_path)
    abox_path = model / 'abox.pg'
    abox, at = load(abox_path, diags)
    if abox is not None:
        first_abox_issue = len(diags)
        nodes, edges = inspect_abox(abox, at, abox_path, diags, tbox)
        if tbox and all(d['id'] == 'EO-011' for d in diags[first_abox_issue:]):
            devices = {k: n for k, n in nodes.items() if n['labels'][0][0] not in tbox.group_types}
            inspect_topology(abox, devices, at, abox_path, diags)
            checks['topology'] = 'completed'
    if present:
        checks['domain_rules'] = 'not_run'
        source = ''
        try:
            source = domain_path.read_text(encoding='utf-8')
            program = domain.prepare(source,
                                     (ROOT / 'assets/core.dl').read_text(encoding='utf-8'),
                                     {entry[0] for entry in CATALOG[11:17]})
        except (UnicodeError, OSError, ValueError, RecursionError) as exc:
            checks['domain_rules'] = 'not_supported'
            emit(diags, 28, str(exc), domain_path, source, getattr(exc, 'pos', None))
            diagnostic = diags[-1]
            location = f"tbox.dl:{diagnostic['line']}:{diagnostic['column']}: " if diagnostic['line'] else ''
            limitations.append(f'Domain rules were not checked or executed: {location}{exc}')
    if tbox is not None and abox is not None:
        def issue(n, reason, pos, obj, sub=None):
            emit(diags, n, f'{sub}: {reason}' if sub else reason, abox_path, at, pos, obj, sub)

        tbox.check(abox, at, issue)

        def edge_issue(*args):
            issue(*args)
            diags[-1]['object_kind'] = 'edge'

        inspect_relations(tbox, nodes, edges, edge_issue)
        checks['structure'] = 'completed'
        checks['mapping'] = 'completed'
    if not any(d['severity'] == 'error' for d in diags):
        complete, results = evaluate(tbox, abox, engine, timeout, diags, program, derived)
        checks['public_rules'] = 'completed' if complete else 'failed'
        if program:
            checks['domain_rules'] = checks['public_rules']
        for n, obj, constraint, kind in results:
            object_kind = None
            if n in (12, 13, 14):
                path, text, pos = yaml_path, tt, tbox.marks.get(('types', obj))
            else:
                path, text, pos = abox_path, at, None
                # Public ABox rules target nodes. Domain rules only supply an ID.
                if obj in nodes and (n != 29 or obj not in edges):
                    object_kind, pos = 'node', nodes[obj]['pos']
                elif n == 29 and obj in edges and obj not in nodes:
                    object_kind, pos = 'edge', edges[obj]['pos']
            emit(diags, n, f'Constraint {constraint} applies to object {obj!r}.',
                 path, text, pos, obj)
            if object_kind:
                diags[-1]['object_kind'] = object_kind
            if n == 29:
                diags[-1].update(constraint_id=constraint, severity='warning' if kind == 'warning' else 'error')
    if tbox is not None and model_version is None:
        emit(diags, 33, 'Add a top-level version string to tbox.yaml.', yaml_path)
    incomplete = bool(limitations) or any(d['id'] in ('EO-001', 'EO-002', 'EO-018', 'EO-019', 'EO-020', 'EO-027') for d in diags)
    status = 'incomplete' if incomplete else 'failed' if any(d['severity'] == 'error' for d in diags) else 'passed'
    return {'status': status, 'skill_version': skill_version,
            'model_version': model_version, 'diagnostics': diags, 'checks': checks,
            'derived': derived, 'limitations': limitations,
            'scope': 'TBox and ABox validation; external bindings and engineering facts require review.'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('model', type=Path, help='Directory containing tbox.yaml and abox.pg')
    parser.add_argument('--engine', default='souffle', help='Soufflé executable name or path')
    parser.add_argument('--timeout', type=float, default=30, help='Seconds per engine invocation (default: 30)')
    parser.add_argument('--format', choices=('json', 'text'), default='json')
    args = parser.parse_args()
    if not math.isfinite(args.timeout) or args.timeout <= 0:
        parser.error('--timeout must be a positive finite number')
    report = validate(args.model, args.engine, args.timeout)
    if args.format == 'json':
        print(json.dumps(report, ensure_ascii=True, indent=2))
    else:
        print('Status: ' + report['status'])
        print('Model version: ' + (report['model_version'] or 'unavailable'))
        print('Skill version: ' + (report['skill_version'] or 'unavailable'))
        for d in report['diagnostics']:
            print(f"{d['id']} {d['severity']} {d['file'] or '-'}:{d['line'] or '-'}:{d['column'] or '-'} {d['message']} {d['reason']}")
            if 'related_location' in d:
                related = d['related_location']
                print(f"  Related: {related['file']}:{related['line']}:{related['column']}")
        print('Checks: ' + json.dumps(report['checks']))
        for limitation in report['limitations']:
            print(limitation)
    return {'passed': 0, 'failed': 1, 'incomplete': 2}[report['status']]


if __name__ == '__main__':
    raise SystemExit(main())
