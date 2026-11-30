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
_INLINE_CODE = re.compile(r"(`+)[\s\S]*?\1")
_LINK_TITLE = r"[ \t]*(?:\"[^\"]*\"|'[^']*'|\([^)]*\))?[ \t]*"


def _closing_fence(line: str, fence: str) -> bool:
    indent = line[: len(line) - len(line.lstrip(" "))]
    if not re.fullmatch(r" {0,3}", indent):
        return False
    if not line.startswith(f"{indent}{fence}"):
        return False
    run_end = len(indent) + len(fence)
    while run_end < len(line) and line[run_end] == fence[0]:
        run_end += 1
    rest = line[run_end:]
    if fence[0] == "~":
        return re.fullmatch(r"\s*", rest) is not None
    return "`" not in rest


def _code_ranges(text: str) -> list[tuple[int, int]]:
    """Ranges that must stay verbatim: fenced blocks (CommonMark opener and
    closing rules, unterminated fences run to the end) and inline code spans
    with equal-length backtick runs, scanned only outside the fences so
    backticks never pair across a fence. Mirrors the frontend's
    collectVerbatimRanges in canvasHtmlWhitelist.ts."""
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
    for segment_start, segment_end in free_segments:
        for inline in _INLINE_CODE.finditer(text[segment_start:segment_end]):
            ranges.append(
                (segment_start + inline.start(), segment_start + inline.end())
            )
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
    value = re.sub(r"<((?:https?|mailto|xmpp):[^>\s]+)>", r"\1", value)  # autolinks
    value = re.sub(
        r"^\s*\[[^\]]+\]:[ \t]*(?:<[^\s>]*>|(?:[a-z][a-z0-9+.-]*:(?://)?\S+|/\S*|\.{1,2}/\S*)).*$",
        "",
        value,
        flags=re.MULTILINE | re.IGNORECASE,
    )  # link definitions (URL-like destinations only, never `[Policy]: text`)
    value = value.replace("](", "] ")  # no link adjacency must survive conversion
    return value
