"""Render a Notion block tree to a PDF preview (KAN-274).

The preview a buyer sees must be the product, not a marketing approximation, so
this renders **from the block tree** rather than from the source data: whatever
the exporter produced is what the PDF shows. No Notion API call, no network.

Renderer: the headless Chrome that Playwright already put on this box
(`chromium_headless_shell-*`). WeasyPrint and reportlab would both be new
dependencies for something Chrome does natively, and Chrome gets the CSS right
(paged breaks, repeating table headers) without fighting it.

Deterministic for a fixture: fixed print CSS, no timestamp in the body, no
external fonts or images. Two runs from the same blocks produce the same bytes,
which the test asserts rather than assumes.
"""

from __future__ import annotations

import glob
import html
import os
import re
import subprocess
import tempfile
from pathlib import Path
from typing import Any

# A4 with a page-number footer. Nothing in the body depends on the clock: a
# preview that changes every time it is regenerated is not a fixture.
PRINT_CSS = """
@page {
  size: A4;
  margin: 18mm 16mm 20mm 16mm;
  @bottom-center { content: counter(page) " / " counter(pages);
                   font-size: 8pt; color: #888; }
}
body { font-family: "DejaVu Sans", Helvetica, Arial, sans-serif; color: #1a1a1a;
       font-size: 10.5pt; line-height: 1.45; }
h1 { font-size: 30pt; margin: 0 0 4mm 0; color: #111; }
h1.cover-title { margin-top: 62mm; }
p.subtitle { color: #555; font-size: 11.5pt; margin: 0 0 8mm 0; }
h2 { font-size: 15pt; margin: 9mm 0 3mm 0; padding-bottom: 1.5mm;
     border-bottom: 0.4mm solid #d8d8d8; page-break-after: avoid; }
.callout { background: #f6f7f9; border-left: 1.2mm solid #7a8ca6;
           padding: 3mm 4mm; margin: 0 0 4mm 0; border-radius: 1mm; }
ul { margin: 0 0 4mm 0; padding-left: 6mm; }
li { margin-bottom: 1.5mm; }
table { width: 100%; border-collapse: collapse; margin: 0 0 5mm 0; }
thead { display: table-header-group; }
tr { page-break-inside: avoid; }
th, td { text-align: left; padding: 2mm 2.5mm; font-size: 9.5pt;
         border-bottom: 0.25mm solid #e2e2e2; }
th { background: #f0f2f5; font-weight: 600; }
.cover { page-break-after: always; }
.toc { page-break-after: always; }
.toc ol { padding-left: 8mm; }
.toc li { margin-bottom: 2.5mm; font-size: 11pt; }
.muted { color: #777; }
/* Screen only: a storefront preview image is a card, not a printed page. */
@media screen {
  html, body { margin: 0; padding: 0; background: #ffffff; }
  .cover-card { box-sizing: border-box; width: 100vw; height: 100vh;
                padding: 16mm 14mm; display: flex; flex-direction: column;
                justify-content: center; border-top: 6mm solid #7a8ca6; }
  .cover-card h1 { font-size: 46pt; margin: 0 0 6mm 0; }
  .cover-card p.subtitle { font-size: 16pt; }
  .cover-card .sections { margin-top: 12mm; color: #444; font-size: 13pt; }
  .cover-card .sections li { margin-bottom: 3mm; }
}
"""


class RenderError(RuntimeError):
    """The PDF could not be produced."""


def _rich_text_text(block: dict, key: str) -> str:
    """The plain text of a block's rich_text array.

    Notion stores text as annotated spans; a preview only needs the characters,
    so join them rather than printing the JSON at the reader.
    """
    parts = block.get(key, {}).get("rich_text", [])
    return "".join(span.get("text", {}).get("content", "") for span in parts)


def _table_html(payload: dict) -> str:
    rows = payload.get("children", [])
    if not rows:
        return ""
    out = ["<table>"]
    header = bool(payload.get("has_column_header"))
    if header:
        out.append("<thead>")
    for index, row in enumerate(rows):
        cells = ["".join(span.get("text", {}).get("content", "") for span in cell)
                 for cell in row.get("table_row", {}).get("cells", [])]
        tag = "th" if header and index == 0 else "td"
        out.append("<tr>" + "".join(f"<{tag}>{html.escape(c)}</{tag}>" for c in cells) + "</tr>")
        if header and index == 0:
            out.append("</thead><tbody>")
    if header:
        out.append("</tbody>")
    out.append("</table>")
    return "".join(out)


def blocks_to_html(blocks: list[dict], *, title: str = "Preview",
                   subtitle: str = "", cover_only: bool = False) -> str:
    """Block tree -> printable HTML: a cover, a contents page, then the sections.

    cover_only=True emits just the cover card. That is what a marketing image
    wants: a hero for the listing, not a photograph of the whole document.
    """
    headings: list[str] = []
    body: list[str] = []
    pending_bullets: list[str] = []

    def flush_bullets() -> None:
        if pending_bullets:
            body.append("<ul>" + "".join(f"<li>{b}</li>" for b in pending_bullets) + "</ul>")
            pending_bullets.clear()

    for block in blocks:
        kind = block.get("type")
        if kind == "heading_1":
            continue  # the page title is the cover
        if kind == "heading_2":
            flush_bullets()
            text = html.escape(_rich_text_text(block, "heading_2"))
            headings.append(text)
            body.append(f'<div class="section"><h2>{text}</h2></div>')
        elif kind == "paragraph":
            flush_bullets()
            text = _rich_text_text(block, "paragraph")
            if text.strip():
                body.append(f"<p>{html.escape(text)}</p>")
        elif kind == "callout":
            flush_bullets()
            text = _rich_text_text(block, "callout")
            if text.strip():
                body.append(f'<div class="callout">{html.escape(text)}</div>')
        elif kind == "bulleted_list_item":
            pending_bullets.append(html.escape(_rich_text_text(block, "bulleted_list_item")))
        elif kind == "table":
            flush_bullets()
            body.append(_table_html(block.get("table", {})))
    flush_bullets()

    contents = "".join(f"<li>{h}</li>" for h in headings) or "<li class='muted'>No sections</li>"

    if cover_only:
        listing = "".join(f"<li>{h}</li>" for h in headings)
        return f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>{html.escape(title)}</title>
<style>{PRINT_CSS}</style></head>
<body>
<div class="cover-card">
  <h1>{html.escape(title)}</h1>
  <p class="subtitle">{html.escape(subtitle)}</p>
  <ul class="sections">{listing}</ul>
</div>
</body></html>
"""

    return f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>{html.escape(title)}</title>
<style>{PRINT_CSS}</style></head>
<body>
<div class="cover">
  <h1 class="cover-title">{html.escape(title)}</h1>
  <p class="subtitle">{html.escape(subtitle)}</p>
</div>
<div class="toc">
  <h2>Contents</h2>
  <ol>{contents}</ol>
</div>
{''.join(body)}
</body></html>
"""


def _which(name: str) -> str | None:
    for directory in os.environ.get("PATH", "").split(os.pathsep):
        candidate = os.path.join(directory, name)
        if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    return None


def chrome_binary() -> str:
    """The headless Chrome on this box, preferring the headless shell.

    Playwright unpacks it under a versioned directory, so the path is discovered
    rather than pinned; NARAD_CHROME overrides it for an unusual install.
    """
    override = os.environ.get("NARAD_CHROME")
    if override and os.path.exists(override):
        return override
    patterns = [
        os.path.expanduser("~/.cache/ms-playwright/chromium_headless_shell-*/"
                           "chrome-headless-shell-linux64/chrome-headless-shell"),
        os.path.expanduser("~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome"),
    ]
    for pattern in patterns:
        found = sorted(glob.glob(pattern))
        if found:
            return found[-1]
    for name in ("chromium", "chromium-browser", "google-chrome"):
        path = _which(name)
        if path:
            return path
    raise RenderError("no headless Chrome found; set NARAD_CHROME to its path")


def render_pdf(blocks: list[dict], *, title: str = "Preview", subtitle: str = "",
               timeout: float = 60.0) -> bytes:
    """Block tree -> PDF bytes. No Notion call, no network."""
    if not blocks:
        raise RenderError("no blocks to render")
    document = blocks_to_html(blocks, title=title, subtitle=subtitle)
    binary = chrome_binary()

    with tempfile.TemporaryDirectory(prefix="narad-pdf-") as tmp:
        source = Path(tmp) / "preview.html"
        target = Path(tmp) / "preview.pdf"
        source.write_text(document, encoding="utf-8")
        # --no-sandbox: the daemon runs in a container without user namespaces.
        # --disable-dev-shm-usage: /dev/shm is small in containers and Chrome dies
        # on a multi-page print without this.
        # --virtual-time-budget: let layout settle before printing.
        command = [
            binary,
            "--headless",
            "--no-sandbox",
            "--disable-gpu",
            "--disable-dev-shm-usage",
            "--virtual-time-budget=2000",
            "--run-all-compositor-stages-before-draw",
            f"--print-to-pdf={target}",
            "--no-pdf-header-footer",
            source.as_uri(),
        ]
        try:
            result = subprocess.run(command, capture_output=True, text=True, timeout=timeout)
        except subprocess.TimeoutExpired as error:
            raise RenderError(f"Chrome timed out after {timeout}s") from error
        if not target.exists() or target.stat().st_size == 0:
            raise RenderError(
                f"Chrome produced no PDF (rc={result.returncode}): "
                f"{(result.stderr or result.stdout)[-400:]}")
        return normalise(target.read_bytes())


# Chrome stamps the wall clock into the document info. The content is identical
# between renders but the bytes were not, which makes "deterministic output"
# untestable and makes two previews of the same fixture differ in a diff. The
# timestamps carry no information a reader needs, so they are removed.
_TIMESTAMP_PATTERN = re.compile(rb"/(?:CreationDate|ModDate)\s*\(D:[^)]*\)")


def normalise(pdf: bytes) -> bytes:
    """Drop the render timestamps so the same blocks give the same bytes."""
    return _TIMESTAMP_PATTERN.sub(b"", pdf)


def page_count(pdf_bytes: bytes) -> int:
    """Page count from the page tree, without a PDF library.

    Counting `/Type /Page` entries is unreliable because Chrome writes objects
    into compressed streams. The page-tree `/Count N` is the number Chrome itself
    prints in the footer, so it is the one to trust.
    """
    import re

    if not pdf_bytes.startswith(b"%PDF"):
        raise RenderError("not a PDF")
    counts = [int(m) for m in re.findall(rb"/Type\s*/Pages[^>]*?/Count\s+(\d+)", pdf_bytes)]
    if not counts:
        counts = [int(m) for m in re.findall(rb"/Count\s+(\d+)", pdf_bytes)]
    if not counts:
        raise RenderError("PDF has no page count")
    return max(counts)


# Image geometry: a store-front preview is roughly a 3:4 card. 1200x1600 at
# deviceScaleFactor 1 is sharp enough for Gumroad/LemonSqueezy without a huge file.
COVER_SIZE = (1200, 1600)


def render_png(blocks: list[dict], *, title: str = "Preview", subtitle: str = "",
               size: tuple[int, int] = COVER_SIZE, timeout: float = 60.0) -> bytes:
    """Block tree -> PNG bytes, via the same Chrome and the same CSS as the PDF.

    A second rendering path (ImageMagick on the finished PDF) would be one more
    thing to keep in step; this uses the same document, so a preview image can
    never show something the PDF does not.
    """
    if not blocks:
        raise RenderError("no blocks to render")
    document = blocks_to_html(blocks, title=title, subtitle=subtitle, cover_only=True)
    binary = chrome_binary()
    width, height = size

    with tempfile.TemporaryDirectory(prefix="narad-png-") as tmp:
        source = Path(tmp) / "preview.html"
        target = Path(tmp) / "cover.png"
        source.write_text(document, encoding="utf-8")
        command = [
            binary,
            "--headless",
            "--no-sandbox",
            "--disable-gpu",
            "--disable-dev-shm-usage",
            "--hide-scrollbars",
            "--force-device-scale-factor=1",
            "--virtual-time-budget=2000",
            "--run-all-compositor-stages-before-draw",
            f"--window-size={width},{height}",
            f"--screenshot={target}",
            source.as_uri(),
        ]
        try:
            result = subprocess.run(command, capture_output=True, text=True, timeout=timeout)
        except subprocess.TimeoutExpired as error:
            raise RenderError(f"Chrome timed out after {timeout}s") from error
        if not target.exists() or target.stat().st_size == 0:
            raise RenderError(
                f"Chrome produced no PNG (rc={result.returncode}): "
                f"{(result.stderr or result.stdout)[-400:]}")
        return target.read_bytes()


def write_preview(blocks: list[dict], out_dir: str | Path, *, title: str = "Preview",
                  subtitle: str = "") -> dict[str, Any]:
    """Write `exports/<template>/<version>/preview.pdf` plus the HTML for inspection."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    pdf = render_pdf(blocks, title=title, subtitle=subtitle)
    (out / "preview.pdf").write_bytes(pdf)
    (out / "preview.html").write_text(blocks_to_html(blocks, title=title, subtitle=subtitle),
                                      encoding="utf-8")
    cover = render_png(blocks, title=title, subtitle=subtitle)
    (out / "cover.png").write_bytes(cover)
    return {"pdf": str(out / "preview.pdf"), "bytes": len(pdf),
            "pages": page_count(pdf), "html": str(out / "preview.html"),
            "cover": str(out / "cover.png"), "cover_bytes": len(cover)}
