"""Conservative Datalog syntax adapter for display only; never executes rules."""
import json
import re


TOKEN = re.compile(
    r'(?P<space>\s+)|(?P<comment>//[^\n]*|/\*[\s\S]*?\*/)'
    r'|(?P<string>"(?:\\.|[^"\\])*")'
    r'|(?P<number>[+-]?(?:\d+(?:\.\d+)?)(?:[eE][+-]?\d+)?)'
    r'|(?P<id>[A-Za-z_][A-Za-z_0-9]*)'
    r'|(?P<op>:-|!=|<=|>=|[()\[\]{},;.!<>=+*/%?:|&^-])')


class Unsupported(ValueError):
    def __init__(self, message, pos=None):
        super().__init__(message)
        self.pos = pos


def lex(source):
    tokens = []
    cursor = 0
    while cursor < len(source):
        match = TOKEN.match(source, cursor)
        if not match:
            raise Unsupported(f'不支持的字符 {source[cursor]!r} (U+{ord(source[cursor]):04X})', cursor)
        if match.lastgroup not in ('space', 'comment'):
            tokens.append((match.group(), match.start(), match.end(), match.lastgroup))
        cursor = match.end()
    return tokens


def split_top(tokens, delimiter):
    parts, start, stack = [], 0, []
    pairs = {')': '(', ']': '[', '}': '{'}
    for i, token in enumerate(tokens):
        value = token[0]
        if value in ('(', '[', '{'):
            stack.append(value)
        elif value in pairs:
            if not stack or stack.pop() != pairs[value]:
                raise Unsupported('括号不匹配。')
        elif value == delimiter and not stack:
            parts.append(tokens[start:i])
            start = i + 1
    if stack:
        raise Unsupported('括号未闭合。')
    parts.append(tokens[start:])
    return parts


def text_of(tokens, source):
    if not tokens:
        raise Unsupported('缺少表达式。')
    return source[tokens[0][1]:tokens[-1][2]]


def call(tokens, source):
    if len(tokens) < 3 or tokens[0][3] != 'id' or tokens[1][0] != '(' or tokens[-1][0] != ')':
        raise Unsupported('仅支持单一谓词规则头及可识别的条件表达式。')
    # Validate that the closing parenthesis belongs to the initial call.
    depth = 0
    for i, token in enumerate(tokens[1:], 1):
        depth += (token[0] == '(') - (token[0] == ')')
        if depth == 0 and i != len(tokens) - 1:
            raise Unsupported('表达式包含未支持的规则结构。')
    args = split_top(tokens[2:-1], ',') if tokens[2:-1] else []
    return {'kind': 'call', 'predicate': tokens[0][0],
            'args': [text_of(arg, source) for arg in args], 'text': text_of(tokens, source)}


def expression(tokens, source):
    raw = text_of(tokens, source)
    for delimiter, kind in [(';', 'or'), (',', 'and')]:
        parts = split_top(tokens, delimiter)
        if len(parts) > 1:
            return {'kind': kind, 'children': [expression(p, source) for p in parts], 'text': raw}
    if tokens[0][0] == '(' and tokens[-1][0] == ')':
        # A fully enclosing group has no trailing top-level tokens.
        depth, enclosing = 0, True
        for i, t in enumerate(tokens):
            depth += (t[0] == '(') - (t[0] == ')')
            if depth == 0 and i < len(tokens) - 1:
                enclosing = False
        if enclosing:
            return expression(tokens[1:-1], source)
    if tokens[0][0] == '!':
        return {'kind': 'not', 'child': expression(tokens[1:], source), 'text': raw}
    depth = 0
    for i, t in enumerate(tokens):
        depth += (t[0] in ('(', '[', '{')) - (t[0] in (')', ']', '}'))
        if not depth and t[0] in ('=', '!=', '<=', '>=', '<', '>'):
            return {'kind': 'compare', 'operator': t[0], 'left': text_of(tokens[:i], source),
                    'right': text_of(tokens[i + 1:], source), 'text': raw}
    return call(tokens, source)


def parse_rules(source):
    """Return an AST or a lossless raw fallback, never guessed rule semantics."""
    if not source.strip():
        return {'groups': [], 'count': 0, 'source': source, 'supported': True}
    try:
        tokens = lex(source)
        statements, i = [], 0
        while i < len(tokens):
            # Directives are not rule clauses. Respect multiline parameter lists.
            if tokens[i][0] == '.':
                if i + 1 == len(tokens) or tokens[i + 1][3] != 'id':
                    raise Unsupported('无法识别指令。')
                line_end = source.find('\n', tokens[i][1])
                line_end = len(source) if line_end < 0 else line_end
                depth = 0
                while i < len(tokens):
                    if tokens[i][1] > line_end and depth == 0:
                        break
                    depth += (tokens[i][0] in ('(', '[', '{')) - (tokens[i][0] in (')', ']', '}'))
                    if depth < 0:
                        raise Unsupported('指令括号不匹配。')
                    if tokens[i][1] > line_end:
                        line_end = source.find('\n', tokens[i][1])
                        line_end = len(source) if line_end < 0 else line_end
                    i += 1
                if depth:
                    raise Unsupported('指令未闭合。')
                continue
            start, depth = i, 0
            while i < len(tokens):
                t = tokens[i][0]
                depth += (t in ('(', '[', '{')) - (t in (')', ']', '}'))
                if depth < 0:
                    raise Unsupported('规则括号不匹配。')
                if t == '.' and depth == 0:
                    break
                i += 1
            if i == len(tokens):
                raise Unsupported('规则缺少结束句点。')
            statements.append(tokens[start:i])
            i += 1
        groups = {}
        for stmt in statements:
            parts = split_top(stmt, ':-')
            if len(parts) != 2:
                raise Unsupported('包含事实声明或未支持的规则形式，保留原文。')
            head = call(parts[0], source)
            body = expression(parts[1], source)
            constraint = None
            if head['predicate'] in ('violation', 'warning') and head['args']:
                try:
                    constraint = json.loads(head['args'][0])
                except (ValueError, TypeError):
                    pass
            if not isinstance(constraint, str):
                constraint = None
            key = json.dumps([head['predicate'], constraint], ensure_ascii=False)
            if key not in groups:
                # A directly preceding source comment is a caption, not an invented name.
                before = source[:stmt[0][1]].rstrip().splitlines()
                caption = before[-1].lstrip()[2:].strip() if before and before[-1].lstrip().startswith('//') else ''
                groups[key] = {'key': key, 'id': constraint or head['predicate'],
                               'predicate': head['predicate'], 'caption': caption, 'clauses': []}
            groups[key]['clauses'].append({'head': head, 'body': body,
                'source': source[stmt[0][1]:stmt[-1][2]] + '.',
                'line': source.count('\n', 0, stmt[0][1]) + 1})
        return {'groups': list(groups.values()), 'count': len(statements), 'source': source, 'supported': True}
    except (Unsupported, RecursionError) as exc:
        return {'groups': [], 'count': None, 'source': source, 'supported': False, 'reason': str(exc)}
