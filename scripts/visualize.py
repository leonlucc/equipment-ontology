#!/usr/bin/env python3
"""Generate an offline equipment ontology HTML viewer. Python 3.9+."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import tempfile
from urllib.parse import quote
import webbrowser

if __package__:
    from . import validate as validator
    from .rule_view import parse_rules
else:
    import validate as validator
    from rule_view import parse_rules

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'assets' / 'topology'
INPUTS = ('tbox.yaml', 'abox.pg', 'tbox.dl')
BLOCKING = {'EO-%03d' % n for n in range(1, 11)}


def snapshot(model):
    result = {}
    for name in INPUTS:
        try:
            result[name] = (model / name).read_bytes()
        except FileNotFoundError:
            result[name] = None
    return result


def graph(source, filename):
    parser = validator.Parser(source)
    rows = parser.parse()
    source = parser.s
    nodes, edges = [], []
    for index, row in enumerate(rows):
        item = {'id': row['id'], 'labels': [label for label, _ in row['labels']],
                'properties': [{'key': key, 'values': [{'type': kind, 'value': value}
                    for kind, value, _ in values]} for key, values, _ in row['properties']],
                'source': {'file': filename, 'line': source.count('\n', 0, row['pos']) + 1}}
        kind = 'edge' if row['direction'] else 'node'
        # Separate scopes and node/edge namespaces; never expose internal keys as PG IDs.
        item['key'] = json.dumps([filename, kind, row['id'] if row['id'] is not None else index], ensure_ascii=False, separators=(',', ':'))
        if kind == 'edge':
            item.update(a=row['a'], b=row['b'], directed=row['direction'] == '->')
            edges.append(item)
        else:
            nodes.append(item)
    return {'nodes': nodes, 'edges': edges}


def type_graph(schema, text):
    nodes, edges = [], []

    def source(pos):
        return {'file': 'tbox.yaml', 'line': text.count('\n', 0, pos) + 1}

    def key(kind, identifier):
        return json.dumps(['tbox.yaml', kind, identifier], separators=(',', ':'))

    for name, spec in schema.types.items():
        pos = schema.marks['types', name]
        properties = [{'key': k, 'values': [{'type': 'string', 'value': spec[k]}]}
                      for k in ('name', 'description') if k in spec]
        nodes.append(dict(id=name, key=key('node', name), labels=[], source=source(pos),
                          properties=properties, definition=spec, effective=schema.effective[name]))
        for i, parent in enumerate(schema.parents[name]):
            start = schema.marks.get(('types', name, 'extends', i), pos)
            edges.append(dict(id=None, key=key('edge', [name, parent]), labels=['IS_A'],
                              source=source(start), properties=[], a=name, b=parent,
                              directed=True, implicit='extends' not in spec))
    # Keep IS_A separate: the viewer traverses those edges as a hierarchy.
    connections = {}
    for label, relation in schema.relations.items():
        direction = relation.get('direction')
        for i, pair in enumerate(relation.get('endpoints', [])):
            origin = source(schema.marks['relations', label, 'endpoints', i])
            for a in pair['a']:
                for b in pair['b']:
                    ends = sorted((a, b)) if direction == 'undirected' else (a, b)
                    identity = (label, *ends)
                    if identity not in connections:
                        connections[identity] = dict(
                            id=label, key=key('connection', identity), labels=[label],
                            source=origin, properties=[], a=a, b=b, directed=direction == 'directed')
    return {'nodes': nodes, 'edges': edges, 'connections': list(connections.values()),
            'relations': schema.relations}


def property_values(item, key):
    return [v['value'] for prop in item['properties'] if prop['key'] == key for v in prop['values']]


def model_link(model, directory, reference):
    page = model / reference / 'visualization' / 'topology.html'
    try:
        relative = Path(os.path.relpath(page, directory)).as_posix()
    except ValueError:  # Separate Windows drives have no relative path.
        href = page.absolute().as_uri()
    else:
        href = './' + quote(relative)
    try:
        available = page.is_file()
    except OSError:
        available = False
    return {'path': reference, 'href': href, 'available': available}


def build_data(model, inputs, report, output_dir=None):
    notes = []
    safe = report['checks']['structure'] == 'completed' and not any(
        d['id'] in BLOCKING and d['severity'] == 'error' for d in report['diagnostics'])
    graphs = {name: {'nodes': [], 'edges': []} for name in ('abox', 'tbox')}
    if safe:
        graphs['abox'] = graph(inputs['abox.pg'].decode('utf-8'), 'abox.pg')
        abox = graphs['abox']
        abox['spaces'] = [n for n in abox['nodes'] if n['labels'] == ['Space']]
        abox['nodes'] = [n for n in abox['nodes'] if n['labels'] != ['Space']]
        text = inputs['tbox.yaml'].decode('utf-8').replace('\r\n', '\n').replace('\r', '\n')
        schema = validator.types_model.Model(text, validator.number, validator.NUM)
        graphs['tbox'] = type_graph(schema, text)
        directory = output_dir or model / 'visualization'
        links = {name: model_link(model, directory, ref) for name, ref in schema.references.items()}
        for item in graphs['tbox']['nodes']:
            if item['id'] in links:
                item['model_link'] = links[item['id']]
        for item in graphs['abox']['nodes']:
            try:
                fields = schema.resolve(item['labels'])
            except (KeyError, ValueError):
                continue  # Invalid combinations have diagnostics, not inferred units.
            for label in item['labels']:
                if label in links:
                    item['model_link'] = links[label]
            # Equipment is a mandatory label, not a second concrete type.
            concrete = set(item['labels']) - {'Equipment'} or {'Equipment'}
            own = {key for label in concrete for key in schema.types[label].get('attributes', {})}
            for prop in item['properties']:
                key = prop['key']
                if key.startswith('binding_'):
                    prop['variable'] = key[8:]
                    field = fields['variables'].get(key[8:], {})
                    for metadata in ('role', 'data_type'):
                        if metadata in field:
                            prop[metadata] = field[metadata]
                else:
                    field = fields['attributes'].get(key, {})
                    if key in fields['attributes'] and key not in own:
                        prop['inherited'] = True
                prop['unit'] = field.get('unit')
                for key in ('name', 'description'):
                    if key in field:
                        prop[key] = field[key]
    rules = parse_rules('')
    if inputs['tbox.dl'] is not None:
        try:
            rules = parse_rules(inputs['tbox.dl'].decode('utf-8'))
        except UnicodeError:
            rules = {'groups': [], 'count': None, 'source': '', 'supported': False,
                     'reason': 'tbox.dl 不是有效 UTF-8，无法展示原文。'}
    if not rules['supported']:
        notes.append(rules['reason'])
    incoming = {e['b'] for e in graphs['abox']['edges'] if e['labels'] == ['CONTAINS']}
    roots = [n for n in graphs['abox']['nodes'] if n['id'] not in incoming]
    title_values = property_values(roots[0], 'name') if len(roots) == 1 else []
    title = (schema.name if safe else None) or (title_values[0] if title_values else model.name)
    review_notes = []
    for name in INPUTS:
        if inputs[name] is not None:
            for index, line in enumerate(inputs[name].decode('utf-8', errors='replace').splitlines(), 1):
                if (name.endswith(('.pg', '.yaml')) and '# [VERIFY]' in line) or (name.endswith('.dl') and '// [VERIFY]' in line):
                    review_notes.append({'file': name, 'line': index, 'text': line})
    return {'schema_version': 1, 'model': {'name': title, 'directory': model.name,
                'generated_at': datetime.now(timezone.utc).isoformat(),
                'files': [{'name': name, 'sha256': hashlib.sha256(raw).hexdigest()}
                          for name, raw in inputs.items() if raw is not None]},
            **graphs, 'rules': rules, 'validation': report, 'graph_available': safe,
            'counts': {'equipment': len(graphs['abox']['nodes']) if safe else None,
                       'relationships': len(graphs['abox']['edges']) if safe else None,
                       'types': len(graphs['tbox']['nodes']) if safe else None, 'rules': rules['count']},
            'notes': notes, 'review_notes': review_notes}


def script_json(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).replace('&', '\\u0026').replace('<', '\\u003c').replace('>', '\\u003e').replace('\u2028', '\\u2028').replace('\u2029', '\\u2029')


def render(data):
    manifest = json.loads((ASSETS / 'vendor' / 'manifest.json').read_text(encoding='utf-8'))
    vendor = (ASSETS / 'vendor' / manifest['file']).read_bytes()
    if hashlib.sha256(vendor).hexdigest() != manifest['sha256']:
        raise ValueError('Cytoscape.js 文件摘要不匹配。')
    template = (ASSETS / 'viewer.html').read_text(encoding='utf-8')
    replacements = {'STYLE': (ASSETS / 'viewer.css').read_text(encoding='utf-8'),
                    'DATA': script_json(data), 'VENDOR': vendor.decode('utf-8'),
                    'APP': '\n'.join((ASSETS / file).read_text(encoding='utf-8')
                                     for file in ('layout.js', 'routing.js', 'aggregate.js', 'viewer.js'))}
    # One pass: input strings containing a template marker must remain literal model data.
    import re
    return re.sub(r'@@(STYLE|DATA|VENDOR|APP)@@', lambda m: replacements[m[1]], template)


def atomic_outputs(outputs):
    prepared = []
    try:
        for path, content in outputs:
            path.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', newline='\n',
                                             dir=path.parent, prefix='.' + path.name + '.', delete=False) as handle:
                prepared.append((Path(handle.name), path))
                handle.write(content)
                handle.flush()
                os.fsync(handle.fileno())
        # Sidecars first, HTML last; a failed prepare never replaces an existing viewer.
        for temporary, path in prepared:
            os.replace(temporary, path)
    finally:
        for temporary, _ in prepared:
            temporary.unlink(missing_ok=True)


def generate(model, output=None, engine='souffle', timeout=30):
    model = Path(model).resolve()
    output = Path(output).resolve() if output else model / 'visualization' / 'topology.html'
    if output.suffix.lower() != '.html':
        raise ValueError('--output 必须为 .html 文件。')
    inputs = snapshot(model)
    report = validator.validate(model, engine=engine, timeout=timeout)
    data = build_data(model, inputs, report, output.parent)
    html = render(data)
    if snapshot(model) != inputs:
        raise ValueError('生成期间模型文件发生变化，请重新执行。')
    atomic_outputs([(output.parent / 'graph.json', json.dumps(data, ensure_ascii=False, indent=2) + '\n'),
                    (output.parent / 'validation.json', json.dumps(report, ensure_ascii=False, indent=2) + '\n'),
                    (output, html)])
    return output, data


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('model', type=Path, help='包含 tbox.yaml、abox.pg 的模型目录')
    parser.add_argument('--output', type=Path, help='输出 HTML 的路径')
    parser.add_argument('--open', action='store_true', help='生成后在默认浏览器打开')
    parser.add_argument('--engine', default='souffle')
    parser.add_argument('--timeout', type=float, default=30)
    args = parser.parse_args(argv)
    if not 0 < args.timeout < float('inf'):
        parser.error('--timeout 必须是有限正数。')
    try:
        output, data = generate(args.model, args.output, args.engine, args.timeout)
    except (OSError, ValueError, UnicodeError) as exc:
        import sys
        print('页面生成失败：' + str(exc), file=sys.stderr)
        return 3
    report = data['validation']
    print(json.dumps({'html': str(output), 'status': report['status'], 'counts': data['counts'],
                      'errors': sum(d['severity'] == 'error' for d in report['diagnostics']),
                      'warnings': sum(d['severity'] == 'warning' for d in report['diagnostics']),
                      'checks': report['checks']}, ensure_ascii=False, indent=2))
    if args.open:
        try:
            if not webbrowser.open(output.as_uri()):
                print('页面已生成；请手动打开上述 HTML 文件。')
        except webbrowser.Error:
            print('页面已生成；请手动打开上述 HTML 文件。')
    return {'passed': 0, 'failed': 1, 'incomplete': 2}[report['status']]


if __name__ == '__main__':
    raise SystemExit(main())
