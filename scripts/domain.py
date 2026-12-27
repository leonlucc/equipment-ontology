"""Recognize a finite, function-free fragment before sending rules to Soufflé."""
import json
import re

if __package__:
    from .rule_view import lex
else:
    from rule_view import lex


def prepare(source, core, reserved):
    public = set(re.findall(r'^\.decl\s+(\w+)', core, re.M))
    declared, outputs, constraints, lines = set(), set(), {}, []
    heads, predicates, rules = [], [], []
    tokens = iter(lex(source))
    token = next(tokens, None)

    def peek():
        return token[0] if token else None

    def take(expected=None, kinds=None):
        nonlocal token
        if not token or (expected and peek() != expected) or (kinds and token[3] not in kinds):
            raise ValueError(f'Expected {expected or kinds}, got {peek()}')
        value = peek()
        token = next(tokens, None)
        return value

    def ident():
        return take(kinds=('id',))

    def term():
        value = take(kinds=('id', 'number', 'string'))
        if value.startswith('"') and ('\\' in value or not value.isprintable()):
            raise ValueError('Unsupported escaped or multiline symbol')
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
                kind = ident()
                if kind not in ('symbol', 'number', 'unsigned', 'float'):
                    raise ValueError(f'Unsupported domain type {kind} in {name}')
                values.append(name + ':' + kind)
            else:
                values.append(term())
        take(')')
        return values

    def condition():
        neg = take('!') if peek() == '!' else ''
        left = term()
        if peek() == '(':
            predicates.append(left)
            return neg + left + '(' + ','.join(args()) + ')'
        if neg or peek() not in ('=', '!=', '<', '<=', '>', '>='):
            raise ValueError('Expected a predicate or simple comparison')
        return left + ' ' + take() + ' ' + term()

    while token:
        if peek() == '.':
            take('.')
            directive, name = ident(), ident()
            if directive == 'decl' and name not in public | declared:
                declared.add(name)
                lines.append(f'.decl {name}(' + ','.join(args(True)) + ')')
            elif directive == 'output':
                outputs.add(name)
            else:
                raise ValueError(f'Unsupported or reserved directive .{directive} {name}')
            continue
        name = ident()
        fields = args()
        if name in ('violation', 'warning'):
            if len(fields) != 2 or not fields[0].startswith('"'):
                raise ValueError('A literal constraint ID is required')
            cid = json.loads(fields[0])
            if not cid.strip() or cid in reserved or constraints.setdefault(cid, name) != name:
                raise ValueError(f'Invalid or conflicting constraint ID {cid}')
        else:
            heads.append(name)
        take(':-')
        body = [condition()]
        while peek() == ',':
            take(',')
            body.append(condition())
        take('.')
        rules.append(name + '(' + ','.join(fields) + ') :- ' + ', '.join(body) + '.')
    # Resolve references only after parsing all declarations, then emit them first.
    for name in heads:
        if name not in declared:
            raise ValueError(f'Cannot define {name}')
    allowed_body = (public | declared) - {'violation', 'warning'}
    for name in predicates:
        if name not in allowed_body:
            raise ValueError(f'Invalid body predicate {name}')
    public_outputs = {'instance_of', 'subtype', 'part_of', 'connection', 'direct_contains',
                      'group_instance', 'group_type_of', 'member_of'}
    lines.extend(rules)
    for name in sorted(outputs):
        if name not in declared and name not in public_outputs:
            raise ValueError(f'Unsupported or reserved directive .output {name}')
        lines.append('.output ' + name)
    return '\n'.join(lines), constraints, sorted(outputs)
