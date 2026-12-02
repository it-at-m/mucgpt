"""Server-side image fetching restricted to the deployment link allowlist.

The export converters embed allowlisted-host images that the browser cannot
inline (no CORS headers on the deployment's own image hosts). The fetcher
enforces https, glob-pattern matching against `allowed_link_domains` — the
same allowlist that makes those hosts' links clickable — validates every
redirect hop, requires image content types and bounds the response size.
"""

from functools import lru_cache
from re import compile as re_compile
from re import escape as re_escape
from time import monotonic
from urllib.parse import urlparse

import httpx

from config.settings import get_settings
from core.logtools import getLogger

logger = getLogger(__name__)

_MAX_IMAGE_BYTES = 5 * 1024 * 1024
_MAX_REDIRECTS = 3
_FETCH_TIMEOUT_SECONDS = 10.0
_STREAM_CHUNK_BYTES = 64 * 1024

# Image formats the export converters decode natively (python-docx header
# parsers / Pillow); data URIs and served content types outside this set
# degrade to alt text or are re-encoded. Mirrored by DOCX_DECODABLE_MIMES in
# the frontend (canvasImageExport.ts) — a parity test pins both sides.
IMAGE_DATA_MIMES = frozenset(
    {"image/png", "image/jpeg", "image/gif", "image/bmp", "image/tiff"}
)


@lru_cache(maxsize=1)
def _compiled_patterns(hosts: tuple[str, ...]) -> tuple:
    """Glob-to-regex translation of the allowlist: '*' becomes '.*', every
    other character is a literal (re.escape). The frontend runs the same
    translation with a full-match anchor on the URL hostname."""
    return tuple(
        re_compile(".*".join(re_escape(part) for part in host.split("*")))
        for host in hosts
    )


def _host_allowed(url: str, hosts: list[str]) -> bool:
    try:
        parsed = urlparse(url)
        hostname = parsed.hostname
        return (
            parsed.scheme == "https"
            and not parsed.username
            and not parsed.password
            and not parsed.port
            and hostname is not None
            and any(
                pattern.fullmatch(hostname)
                for pattern in _compiled_patterns(tuple(hosts))
            )
        )
    except ValueError:
        return False


def fetch_allowed_image(
    url: str,
    *,
    transport: httpx.BaseTransport | None = None,
) -> tuple[bytes, str] | None:
    """Fetch an image from an allowlisted host.

    Returns the response bytes and content type, or None when the URL is not
    allowlisted, does not respond as an image within limits, or the request
    fails. Every redirect hop must stay allowlisted; one elapsed-time deadline
    spans all hops and reads, and oversized bodies are rejected while
    streaming, not after a full download.
    """
    hosts = get_settings().allowed_link_domains
    if not _host_allowed(url, hosts):
        return None
    deadline = monotonic() + _FETCH_TIMEOUT_SECONDS
    current = url
    try:
        with httpx.Client(
            timeout=_FETCH_TIMEOUT_SECONDS, transport=transport
        ) as client:
            for hop in range(_MAX_REDIRECTS + 1):
                if monotonic() > deadline or not _host_allowed(current, hosts):
                    return None
                with client.stream("GET", current) as response:
                    if response.status_code in (301, 302, 303, 307, 308):
                        location = response.headers.get("location")
                        if location is None or hop == _MAX_REDIRECTS:
                            return None
                        current = str(response.url.join(location))
                        continue
                    if response.status_code != 200:
                        return None
                    content_type = (
                        response.headers.get("content-type", "")
                        .partition(";")[0]
                        .strip()
                        .lower()
                    )
                    if not content_type.startswith("image/"):
                        return None
                    data = bytearray()
                    for chunk in response.iter_bytes(chunk_size=_STREAM_CHUNK_BYTES):
                        data.extend(chunk)
                        if len(data) > _MAX_IMAGE_BYTES or monotonic() > deadline:
                            return None
                    return bytes(data), content_type
    except (httpx.HTTPError, httpx.InvalidURL):
        logger.info("Export image fetch failed for %s", url)
        return None
