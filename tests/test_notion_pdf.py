"""Tests for the PDF preview renderer (KAN-274).

The renderer shells out to headless Chrome, so the PDF assertions skip rather than
fail when the binary is absent: that is an environment gap, not a code defect.
The HTML conversion and the page-count parse are pure and always run.
"""

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from daemon.plugins import notion_exporter as ne  # noqa: E402
from daemon.plugins.notion_export import pdf as pdfmod  # noqa: E402

FIXTURES = ROOT / "tests" / "fixtures" / "notion"
TEMPLATES = ("finance_dashboard", "gst_compliance", "career_tracker")


def blocks_for(name: str) -> list[dict]:
    return json.loads((FIXTURES / f"{name}.expected.json").read_text())


def chrome_available() -> bool:
    try:
        pdfmod.chrome_binary()
        return True
    except pdfmod.RenderError:
        return False


class HtmlConversionTest(unittest.TestCase):
    def test_html_has_a_cover_a_contents_and_one_part_per_section(self):
        blocks = blocks_for("gst_compliance")
        document = pdfmod.blocks_to_html(blocks, title="Sample GST", subtitle="period 2026-11")
        self.assertIn('class="cover"', document)
        self.assertIn('class="toc"', document)
        self.assertIn("Contents", document)
        headings = [b["heading_2"]["rich_text"][0]["text"]["content"]
                    for b in blocks if b["type"] == "heading_2"]
        for heading in headings:
            self.assertEqual(document.count(f"<h2>{heading}</h2>"), 1, heading)

    def test_tables_become_html_tables_with_a_header_row(self):
        document = pdfmod.blocks_to_html(blocks_for("gst_compliance"), title="t")
        self.assertIn("<table>", document)
        self.assertIn("<th>Invoice</th>", document)
        self.assertIn("<td>", document)
        self.assertIn("<thead>", document)

    def test_bullets_group_into_one_list(self):
        document = pdfmod.blocks_to_html(blocks_for("finance_dashboard"), title="t")
        self.assertEqual(document.count("<ul>"), document.count("</ul>"))
        self.assertIn("<li>", document)

    def test_text_is_escaped(self):
        """Customer text reaches a browser: it must not be markup."""
        hostile = [{"object": "block", "type": "paragraph",
                    "paragraph": {"rich_text": [
                        {"type": "text", "text": {"content": "<script>alert(1)</script>"}}]}}]
        document = pdfmod.blocks_to_html(hostile, title="x")
        self.assertNotIn("<script>alert(1)</script>", document)
        self.assertIn("&lt;script&gt;", document)

    def test_the_cover_title_is_not_repeated_as_a_body_heading(self):
        """The block tree's heading_1 is the cover, so it appears once."""
        blocks = blocks_for("career_tracker")
        document = pdfmod.blocks_to_html(blocks, title="Career tracker")
        self.assertEqual(document.count('<h1 class="cover-title">'), 1)
        self.assertEqual(document.count("<h1"), 1, "the cover title appears twice")

    def test_an_empty_tree_is_refused(self):
        with self.assertRaises(pdfmod.RenderError):
            pdfmod.render_pdf([], title="nothing")


class PageCountTest(unittest.TestCase):
    def test_a_non_pdf_is_refused(self):
        with self.assertRaises(pdfmod.RenderError):
            pdfmod.page_count(b"hello")

    def test_the_count_is_read_from_the_page_tree(self):
        fake = b"%PDF-1.4\n1 0 obj<</Type /Pages /Count 3>>endobj\n"
        self.assertEqual(pdfmod.page_count(fake), 3)


@unittest.skipUnless(chrome_available(), "no headless Chrome on this box")
class RenderTest(unittest.TestCase):
    def test_a_fixture_produces_a_non_empty_multi_page_pdf(self):
        blocks = blocks_for("gst_compliance")
        data = pdfmod.render_pdf(blocks, title="Sample GST", subtitle="period 2026-11")
        self.assertTrue(data.startswith(b"%PDF"))
        self.assertGreater(len(data), 1000)
        # cover + contents + at least one section page
        self.assertGreaterEqual(pdfmod.page_count(data), 3)

    def test_every_template_renders(self):
        for name in TEMPLATES:
            with self.subTest(template=name):
                data = pdfmod.render_pdf(blocks_for(name), title=name)
                self.assertTrue(data.startswith(b"%PDF"))
                self.assertGreaterEqual(pdfmod.page_count(data), 2)

    def test_rendering_is_deterministic_for_a_fixture(self):
        """Two renders of the same blocks must produce identical bytes."""
        blocks = blocks_for("career_tracker")
        first = pdfmod.render_pdf(blocks, title="Career tracker", subtitle="sample")
        second = pdfmod.render_pdf(blocks, title="Career tracker", subtitle="sample")
        self.assertEqual(first, second, "the preview changed between identical renders")

    def test_a_preview_image_is_produced(self):
        """A marketing image, from the same document as the PDF so they cannot drift."""
        blocks = blocks_for("gst_compliance")
        png = pdfmod.render_png(blocks, title="Sample GST", subtitle="period 2026-11")
        self.assertTrue(png.startswith(b"\x89PNG"))
        self.assertGreater(len(png), 5000)
        # PNG IHDR carries width and height as big-endian ints at bytes 16..24
        width = int.from_bytes(png[16:20], "big")
        height = int.from_bytes(png[20:24], "big")
        self.assertEqual((width, height), pdfmod.COVER_SIZE)

    def test_the_image_is_deterministic_too(self):
        blocks = blocks_for("career_tracker")
        first = pdfmod.render_png(blocks, title="Career tracker", subtitle="sample")
        second = pdfmod.render_png(blocks, title="Career tracker", subtitle="sample")
        self.assertEqual(first, second)

    def test_write_preview_creates_the_artifacts(self):
        blocks = blocks_for("finance_dashboard")
        with tempfile.TemporaryDirectory() as tmp:
            result = pdfmod.write_preview(blocks, tmp, title="Sample finance")
            self.assertTrue(os.path.exists(result["pdf"]))
            self.assertGreater(result["bytes"], 1000)
            self.assertGreaterEqual(result["pages"], 3)
            self.assertTrue(os.path.exists(Path(tmp) / "preview.html"))
            self.assertTrue(os.path.exists(result["cover"]))
            self.assertGreater(result["cover_bytes"], 5000)


class NoNotionCallTest(unittest.TestCase):
    def test_the_renderer_never_reaches_for_the_api(self):
        """Guardrail: render from block JSON, no live API."""
        source = (ROOT / "daemon" / "plugins" / "notion_export" / "pdf.py").read_text()
        self.assertNotIn("api.notion.com", source)
        self.assertNotIn("httpx", source)
        self.assertNotIn("NotionClient", source)

    def test_exporter_output_renders_without_a_client(self):
        """The real path: exporter output straight into the renderer."""
        payload = json.loads((FIXTURES / "finance_dashboard.input.json").read_text())
        blocks = ne.NotionExporter().export(payload, "finance_dashboard", dry_run=True)["blocks"]
        document = pdfmod.blocks_to_html(blocks, title="Sample finance")
        self.assertIn("Accounts", document)
        self.assertIn("Sample finance", document)


if __name__ == "__main__":
    unittest.main()
