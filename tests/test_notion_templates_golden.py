"""Golden snapshot tests for all three Notion templates (KAN-273).

Each template renders a committed input fixture and must reproduce a committed
block tree exactly. A template edit that changes output therefore shows up as a
reviewable diff in the fixture, not as silent drift in a customer's workspace.

The fixtures are synthetic on purpose: no real customer names, no real GSTIN.
The GSTIN in the fixture uses the documented pattern but is invented.
"""

import json
import os
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from daemon.plugins import notion_exporter as ne  # noqa: E402

FIXTURES = ROOT / "tests" / "fixtures" / "notion"
TEMPLATES = ("finance_dashboard", "gst_compliance", "career_tracker")


class GoldenSnapshotTest(unittest.TestCase):
    def test_every_template_has_a_committed_fixture(self):
        for name in TEMPLATES:
            self.assertTrue((FIXTURES / f"{name}.input.json").exists(), name)
            self.assertTrue((FIXTURES / f"{name}.expected.json").exists(), name)

    def test_each_template_reproduces_its_golden_tree_exactly(self):
        exporter = ne.NotionExporter()
        for name in TEMPLATES:
            with self.subTest(template=name):
                payload = json.loads((FIXTURES / f"{name}.input.json").read_text())
                expected = json.loads((FIXTURES / f"{name}.expected.json").read_text())
                actual = exporter.export(payload, name, dry_run=True)["blocks"]
                self.assertEqual(actual, expected, f"{name} drifted from its golden tree")

    def test_every_golden_tree_is_structurally_valid(self):
        for name in TEMPLATES:
            with self.subTest(template=name):
                expected = json.loads((FIXTURES / f"{name}.expected.json").read_text())
                ne.validate_blocks(expected)

    def test_every_fixture_passes_its_own_schema(self):
        exporter = ne.NotionExporter()
        for name in TEMPLATES:
            with self.subTest(template=name):
                payload = json.loads((FIXTURES / f"{name}.input.json").read_text())
                ne.validate(payload, exporter.schema_for(name))

    def test_gst_template_covers_the_fields_the_issue_names(self):
        """Invoice register, GSTIN, tax slabs and a monthly summary."""
        blocks = json.loads((FIXTURES / "gst_compliance.expected.json").read_text())
        headings = [b["heading_2"]["rich_text"][0]["text"]["content"]
                    for b in blocks if b["type"] == "heading_2"]
        self.assertIn("Invoice register", headings)
        self.assertIn("Tax by slab", headings)
        self.assertIn("Monthly summary", headings)
        text = json.dumps(blocks)
        self.assertIn("GSTIN", text)
        self.assertIn("Net payable", text)
        tables = [b for b in blocks if b["type"] == "table"]
        self.assertEqual(tables[0]["table"]["table_width"], 6, "invoice register columns")

    def test_career_template_covers_the_sections_the_issue_names(self):
        """Applications, pipeline, skill matrix, goal tracker."""
        blocks = json.loads((FIXTURES / "career_tracker.expected.json").read_text())
        headings = [b["heading_2"]["rich_text"][0]["text"]["content"]
                    for b in blocks if b["type"] == "heading_2"]
        for heading in ("Applications", "Interview pipeline", "Skill matrix", "Goals"):
            self.assertIn(heading, headings)

    def test_fixtures_contain_no_real_looking_identifiers(self):
        """Guardrail: no PII in fixtures. Names are 'Sample ...' on purpose."""
        import re
        gstin = re.compile(r"\b\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z][A-Z][0-9A-Z]\b")
        pan = re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b")
        email = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")
        phone = re.compile(r"\b(?:\+91[\s-]?)?[6-9]\d{9}\b")
        for name in TEMPLATES:
            text = (FIXTURES / f"{name}.input.json").read_text()
            # the fixture GSTIN is invented but still matches the pattern, so
            # assert on the *other* shapes and on the sample-name convention
            for pattern, label in ((pan, "PAN"), (email, "e-mail"), (phone, "phone")):
                self.assertIsNone(pattern.search(text), f"{label} in {name} fixture")
            self.assertNotIn("@", text, f"e-mail-shaped text in {name} fixture")
        self.assertTrue(gstin.search((FIXTURES / "gst_compliance.input.json").read_text()))

    def test_a_missing_section_does_not_leave_a_stray_heading(self):
        """Removing notes must remove the heading, not leave a blank paragraph."""
        exporter = ne.NotionExporter()
        payload = json.loads((FIXTURES / "finance_dashboard.input.json").read_text())
        payload["notes"] = []
        blocks = exporter.export(payload, "finance_dashboard", dry_run=True)["blocks"]
        headings = [b["heading_2"]["rich_text"][0]["text"]["content"]
                    for b in blocks if b["type"] == "heading_2"]
        self.assertNotIn("Notes", headings)
        for block in blocks:
            if block["type"] == "paragraph":
                content = block["paragraph"]["rich_text"][0]["text"]["content"]
                self.assertTrue(content.strip(), "blank paragraph in the tree")

    def test_all_three_templates_export_through_the_same_path(self):
        """The smoke run the issue asks for, without a workspace: every template
        renders and validates in one pass."""
        exporter = ne.NotionExporter()
        for name in TEMPLATES:
            with self.subTest(template=name):
                payload = json.loads((FIXTURES / f"{name}.input.json").read_text())
                result = exporter.export(payload, name, dry_run=True)
                self.assertGreater(result["count"], 3)
                self.assertEqual(result["template"], name)


if __name__ == "__main__":
    unittest.main()
