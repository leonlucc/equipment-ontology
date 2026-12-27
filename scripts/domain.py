"""Recognize a finite, function-free fragment before sending rules to Soufflé."""
import json
import re

if __package__:
    from .rule_view import Unsupported, lex
else:
    from rule_view import Unsupported, lex


def prepare(source, core, reserved):
    arities = {name: fields.count(':') for name, fields in
               re.findall(r'^\.decl\s+(\w+)\(([^)]*)\)', core, re.M)}
    public = set(arities)
    declared, outputs, constraints, lines = set(), {}, {}, []
    heads, predicates, rules = [], [], []
    tokens = iter(lex(source))
    token = next(tokens, None)

    def peek():
        return token[0] if token else None

    def position():
        return token[1] if token else len(source)

    def take(expected=None, kinds=None):
        nonlocal token
        if not token or (expected and peek() != expected) or (kinds and token[3] not in kinds):
            raise Unsupported(f'Expected {expected or kinds}, got {peek()!r}', position())
        value = peek()
        token = next(tokens, None)
        return value

    def ident():
        return take(kinds=('id',))

    def term():
        start = position()
        value = take(kinds=('id', 'number', 'string'))
        if value.startswith('"') and ('\\' in value or not value.isprintable()):
            raise Unsupported('Unsupported escaped or multiline symbol', start)
        return value

    def args(decl=False):
        take('(')
        values = []
        while peek() != ')':
            if values:
                take(',')
            if decl:
                name = ident()
                take(':')
                start = position()
                kind = ident()
                if kind not in ('symbol', 'number', 'unsigned', 'float'):
                    raise Unsupported(f'Unsupported domain type {kind} in {name}', start)
                values.append(name + ':' + kind)
            else:
                values.append(term())
        take(')')
        return values

    def condition():
        neg = take('!') if peek() == '!' else ''
        start = position()
        left = term()
        if peek() == '(':
            predicates.append((left, start))
            return neg + left + '(' + ','.join(args()) + ')'
        if neg or peek() not in ('=', '!=', '<', '<=', '>', '>='):
            raise Unsupported(f'Expected a predicate or simple comparison, got {peek()!r}', position())
        return left + ' ' + take() + ' ' + term()

    while token:
        start = position()
        if peek() == '.':
            take('.')
            directive, name = ident(), ident()
            if directive == 'decl' and name not in public | declared:
                declared.add(name)
                params = args(True)
                arities[name] = len(params)
                lines.append(f'.decl {name}(' + ','.join(params) + ')')
            elif directive == 'output':
                outputs.setdefault(name, start)
            else:
                raise Unsupported(f'Unsupported or reserved directive .{directive} {name}', start)
            continue
        name = ident()
        fields = args()
        if name in ('violation', 'warning'):
            if len(fields) != 2 or not fields[0].startswith('"'):
                raise Unsupported('A literal constraint ID is required', start)
            cid = json.loads(fields[0])
            if not cid.strip() or cid in reserved or constraints.setdefault(cid, name) != name:
                raise Unsupported(f'Invalid or conflicting constraint ID {cid}', start)
        else:
            heads.append((name, start))
        take(':-')
        body = [condition()]
        while peek() == ',':
            take(',')
            body.append(condition())
        take('.')
        rules.append(name + '(' + ','.join(fields) + ') :- ' + ', '.join(body) + '.')
    # Resolve references only after parsing all declarations, then emit them first.
    for name, start in heads:
        if name not in declared:
            raise Unsupported(f'Cannot define {name}', start)
    allowed_body = (public | declared) - {'violation', 'warning'}
    for name, start in predicates:
        if name not in allowed_body:
            raise Unsupported(f'Invalid body predicate {name}', start)
    public_outputs = {'instance_of', 'subtype', 'part_of', 'connection', 'direct_contains',
                      'group_instance', 'group_type_of', 'member_of'}
    lines.extend(rules)
    for name in sorted(outputs):
        if name not in declared and name not in public_outputs:
            raise Unsupported(f'Unsupported or reserved directive .output {name}', outputs[name])
        lines.append(f'.output {name}(rfc4180=true)')
    return '\n'.join(lines), constraints, {name: arities[name] for name in sorted(outputs)}
