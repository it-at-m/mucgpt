"""Parity vectors for the verbatim-range parser (issue #228 mirror): the
frontend's collectVerbatimRanges in canvasHtmlWhitelist.ts must produce
identical ranges for the same inputs — keep both suites' vectors in sync."""

import pytest

from core.markdown_links import _code_ranges, strip_markdown_links

VECTORS: list[tuple[str, list[tuple[int, int]]]] = [
    ("```\ncode\n```\ntext", [(0, 13)]),
    ("a `span` b", [(2, 8)]),
    ("text\n\n~~~\nunclosed ~~~ fence\nmore", [(6, 33)]),
    ("before\n```\n`inner span`\n```\nafter `x` end", [(7, 28), (34, 37)]),
    ("```\nfirst\n```\nmiddle\n```\nsecond\n```", [(0, 14), (21, 35)]),
    ("```not`code ![pixel](https://evil.example/pixel.png) ```", [(0, 56)]),
    (
        "`orphan ```\nfenced\n```\n`[keep](https://example.com)`",
        [(0, 9), (9, 11), (19, 52)],
    ),
    # a closing fence may only be followed by spaces or tabs
    ("```\ncode\n```not-a-close\nafter", [(0, 29)]),
    # definition labels are literal text: no code span inside them
    ("[p`x`]: https://evil.example/pixel.png\n![p`x`]", [(42, 45)]),
    # escaped backticks can neither open nor close a code span
    ("![\\`Plan\\`](<https://example.com/pixel.png>)", []),
    ("\\`span\\`", []),
]


@pytest.mark.unit
@pytest.mark.parametrize(("text", "expected"), VECTORS)
def test_code_ranges_matches_the_frontend_mirror(
    text: str, expected: list[tuple[int, int]]
) -> None:
    assert _code_ranges(text) == expected


@pytest.mark.unit
def test_strip_neutralizes_definition_with_backticks_in_label() -> None:
    result = strip_markdown_links("[p`x`]: https://evil.example/pixel.png\n![p`x`]")
    assert "evil.example" not in result


@pytest.mark.unit
def test_strip_neutralizes_uppercase_and_email_autolinks() -> None:
    result = strip_markdown_links(
        "<HTTPS://evil.example/path> and <person@example.org>"
    )
    assert result == "HTTPS://evil.example/path and person@example.org"
