from io import BytesIO
from urllib.parse import urlparse

from weasyprint import CSS, HTML, URLFetcher
from weasyprint.urls import URLFetcherResponse

from export.image_fetcher import FetchFailure, fetch_allowed_image

# WeasyPrint's UA stylesheet has no rule for anchors: without this, exported
# links look like body text (the click annotation still exists). The color
# matches the DOCX converter's hyperlink styling. Images render at natural
# size without the max-width rule, overflowing the page; the rule scales
# them to the page content width and only shrinks.
_BASE_CSS = (
    "a { color: #0563C1; text-decoration: underline; }"
    "img { max-width: 100%; height: auto; }"
)


class ExportURLFetcher(URLFetcher):
    """data:image/* URIs via the base fetcher plus images hosted on the
    deployment's allowed_link_domains, fetched server-side (the browser export
    cannot read those responses because of CORS). Everything else degrades
    silently; any base scheme other than data:image/* stays forbidden.
    Unfetchable allowlisted-host images are counted, with their reason, into
    the per-render collector handed to convert_pdf."""

    def __init__(self, image_failures: dict[str, int] | None = None):
        super().__init__(allowed_protocols={"data"})
        self._image_failures = image_failures if image_failures is not None else {}

    def fetch(self, url, headers=None):
        parsed = urlparse(url)
        if parsed.scheme in {"http", "https"}:
            fetched = fetch_allowed_image(url)
            if isinstance(fetched, FetchFailure):
                reason = fetched.reason
                self._image_failures[reason] = self._image_failures.get(reason, 0) + 1
                raise ValueError(f"Image URL is not allowlisted or unfetchable: {url}")
            data, content_type = fetched
            return URLFetcherResponse(
                url, BytesIO(data), {"Content-Type": content_type}, 200
            )
        if parsed.scheme == "data" and not url.lower().startswith("data:image/"):
            raise ValueError(f"Only image data URIs are supported: {url[:64]}")
        return super().fetch(url, headers)


def convert_pdf(html: str, image_failures: dict[str, int] | None = None) -> bytes:
    # The input is normalized once in convert_export (script/style stripped,
    # canvas image spans materialized, link schemes enforced). A fresh fetcher
    # per render keeps the failure counters per request even under concurrent
    # exports.
    return HTML(string=html, url_fetcher=ExportURLFetcher(image_failures)).write_pdf(
        stylesheets=[CSS(string=_BASE_CSS)]
    )
