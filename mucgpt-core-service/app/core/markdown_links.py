"""Markdown link/image neutralization for generated draft fields.

Drafts can be shared and their description and system prompt are rendered
as markdown in other users' browsers. Rendered links and images can
exfiltrate data on display (issue #228). Unlike the chat/canvas render
policy, drafts keep no clickable links at all: the fields are metadata
seen outside an active conversation's approval context, so the strictest
form is the safe one. The verbatim-range parser mirrors the frontend's
collectVerbatimRanges in utils/canvasHtmlWhitelist.ts.
"""

import re

_FENCE_OPEN = re.compile(r"^ {0,3}(`{3,}|~{3,})")
_LINK_TITLE = r"[ \t]*(?:\"[^\"]*\"|'[^']*'|\([^)]*\))?[ \t]*"

# Reference definitions `[label]: destination` with a URL-like destination;
# never `[Policy]: text`. Their labels are literal text per CommonMark, so
# code spans must not be recognized inside them.
DEFINITION_LINE_RE = re.compile(
    r"^ {0,3}\[[^\]]*\]:[ \t]*(?:<[^\s>]*>|[a-z][a-z0-9+.-]*:(?://)?\S+|/\S*|\.{1,2}/\S*)",
    re.IGNORECASE,
)

# CommonMark autolinks: `<scheme:rest>` with any scheme, plus email forms.
AUTOLINK_RE = re.compile(
    r"<((?:[a-zA-Z][a-zA-Z0-9+.-]*:[^\s<>]*)|"
    r"(?:[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@"
    r"[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?"
    r"(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*))>"
)

_CLOSING_FENCE_REST = re.compile(r"[ \t]*")


def _is_escaped(text: str, index: int) -> bool:
    backslashes = 0
    scan = index - 1
    while scan >= 0 and text[scan] == "\\":
        backslashes += 1
        scan -= 1
    return backslashes % 2 == 1


def _closing_fence(line: str, fence: str) -> bool:
    indent = line[: len(line) - len(line.lstrip(" "))]
    if not re.fullmatch(r" {0,3}", indent):
        return False
    if not line.startswith(f"{indent}{fence}"):
        return False
    run_end = len(indent) + len(fence)
    while run_end < len(line) and line[run_end] == fence[0]:
        run_end += 1
    # CommonMark: only spaces or tabs may follow a closing fence.
    return _CLOSING_FENCE_REST.fullmatch(line[run_end:]) is not None


def _inline_code_spans(segment: str, offset: int) -> list[tuple[int, int]]:
    """Inline code spans inside one fence-free segment, mirroring the previous
    regex pairing: the longest backtick run pairs with the next occurrence of
    the same run, retrying with shorter runs when no closer exists.
    Backslash-escaped backticks can neither open nor close a span (mirrors
    the frontend collectCodeSpanRanges)."""
    spans: list[tuple[int, int]] = []
    index = 0
    while index < len(segment):
        if segment[index] != "`" or _is_escaped(segment, index):
            index += 1
            continue
        run_end = index + 1
        while run_end < len(segment) and segment[run_end] == "`":
            run_end += 1
        closer = -1
        for length in range(run_end - index, 0, -1):
            opener = segment[index : index + length]
            cursor = index + length
            while True:
                close = segment.find(opener, cursor)
                if close == -1:
                    break
                if _is_escaped(segment, close):
                    cursor = close + 1
                    continue
                closer = close
                break
            if closer != -1:
                spans.append((offset + index, offset + closer + length))
                index = closer + length
                break
        if closer == -1:
            index = run_end
    return spans


def _code_ranges(text: str) -> list[tuple[int, int]]:
    """Ranges that must stay verbatim: fenced blocks (CommonMark opener and
    closing rules, unterminated fences run to the end) and inline code spans
    with equal-length backtick runs, scanned only outside the fences so
    backticks never pair across a fence. Code spans inside reference
    definition lines are not recognized: definition labels are literal
    text per CommonMark. Mirrors the frontend's collectVerbatimRanges in
    canvasHtmlWhitelist.ts."""
    ranges: list[tuple[int, int]] = []
    lines = text.split("\n")
    offset = 0
    index = 0
    while index < len(lines):
        open_match = _FENCE_OPEN.match(lines[index])
        # CommonMark: a backtick fence's info string must not contain backticks.
        opens_fence = open_match is not None and not (
            open_match.group(1)[0] == "`"
            and lines[index].find("`", open_match.end()) != -1
        )
        if not opens_fence:
            offset += len(lines[index]) + 1
            index += 1
            continue
        fence = open_match.group(1)
        end_line = len(lines) - 1
        for scan in range(index + 1, len(lines)):
            if _closing_fence(lines[scan], fence):
                end_line = scan
                break
        start = offset
        end = min(
            offset + sum(len(line) + 1 for line in lines[index : end_line + 1]),
            len(text),
        )
        ranges.append((start, end))
        offset = end
        index = end_line + 1
    free_segments: list[tuple[int, int]] = []
    cursor = 0
    for start, end in ranges:
        if cursor < start:
            free_segments.append((cursor, start))
        cursor = max(cursor, end)
    if cursor < len(text):
        free_segments.append((cursor, len(text)))
    spans: list[tuple[int, int]] = []
    for segment_start, segment_end in free_segments:
        spans.extend(_inline_code_spans(text[segment_start:segment_end], segment_start))
    # Definition labels are literal text: drop code spans inside them so the
    # strip passes below see the whole definition line and remove it.
    definition_lines = [
        (match.start(), match.end()) for match in DEFINITION_LINE_RE.finditer(text)
    ]
    spans = [
        (start, end)
        for start, end in spans
        if not any(
            start < d_end and end > d_start for d_start, d_end in definition_lines
        )
    ]
    ranges.extend(spans)
    ranges.sort()
    return ranges


def strip_markdown_links(value: str) -> str:
    """Neutralize markdown link/image syntax in generated draft fields.

    Drafts can be shared and their description and system prompt are rendered
    as markdown in other users' browsers. Rendered links and images can
    exfiltrate data on display (issue #228). Unlike the chat/canvas render
    policy, drafts keep no clickable links at all: the fields are metadata
    seen outside an active conversation's approval context, so the strictest
    form is the safe one. Labels allow balanced brackets one level deep.
    Fenced and inline code stays untouched.
    """

    stripped: list[str] = []
    position = 0
    for range_start, range_end in _code_ranges(value):
        if position > range_start:  # already covered (code span inside a fence)
            continue
        if position < range_start:
            stripped.append(
                strip_markdown_links_outside_code(value[position:range_start])
            )
        stripped.append(value[range_start:range_end])
        position = range_end
    if position < len(value):
        stripped.append(strip_markdown_links_outside_code(value[position:]))
    return "".join(stripped)


def strip_markdown_links_outside_code(value: str) -> str:
    value = re.sub(
        rf"!\[((?:[^\[\]]|\[[^\[\]]*\])*)\]\([ \t]*(?:<[^>]*>|(?:[^()\s]|\([^()]*\))+)(?:{_LINK_TITLE})?\)",
        r"\1",
        value,
    )  # images
    value = re.sub(
        rf"\[((?:[^\[\]]|\[[^\[\]]*\])*)\]\([ \t]*(?:<[^>]*>|(?:[^()\s]|\([^()]*\))+)(?:{_LINK_TITLE})?\)",
        r"\1",
        value,
    )  # inline links
    value = re.sub(r"\[([^\]]+)\]\[[^\]]*\]", r"\1", value)  # reference links
    value = AUTOLINK_RE.sub(r"\1", value)  # autolinks (URI + email forms)
    value = re.sub(
        r"^\s*\[[^\]]+\]:[ \t]*(?:<[^\s>]*>|(?:[a-z][a-z0-9+.-]*:(?://)?\S+|/\S*|\.{1,2}/\S*)).*$",
        "",
        value,
        flags=re.MULTILINE | re.IGNORECASE,
    )  # link definitions (URL-like destinations only, never `[Policy]: text`)
    value = value.replace("](", "] ")  # no link adjacency must survive conversion
    return value
