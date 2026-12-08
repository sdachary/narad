"""Notion exporter plugin (KAN-271).

Turns a nisha workflow output dict into a Notion block tree, using a Jinja2
template for the content and a schema for the contract. CPU only, and the
default path makes **no network calls at all**: `dry_run=True` renders the block
JSON so a template can be reviewed and snapshotted without a Notion token or an
account.

Why the strictness: Notion rejects a whole page for one malformed block, and its
error names the block index, not the field. So the schema is validated first
(fail with the path of the bad field) and the block tree is structurally checked
before it is returned (every block has object:"block" and a known type).

The Notion client is a thin httpx wrapper, not the notion SDK: two endpoints and
one header do not justify a dependency.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import httpx

from .base import BasePlugin, CheckResult, CheckStatus, RunContext

NOTION_VERSION = "2022-06-28"
API_ROOT = "https://api.notion.com/v1"
TEMPLATE_DIR = Path(__file__).parent / "notion_templates"
SCHEMA_DIR = TEMPLATE_DIR / "schema"


# ---------------------------------------------------------------- validation

class SchemaError(ValueError):
    """Input does not match the template's contract, with the field path."""


_TYPES = {
    "object": dict,
    "array": list,
    "string": str,
    "number": (int, float),
    "boolean": bool,
}


def validate(payload: Any, schema: dict, *, path: str = "$") -> None:
    """A small JSON-Schema subset: type, required, properties, items, enum,
    pattern, min/max length, min/max items, minimum, additionalProperties.

    Hand-rolled on purpose: narad has no jsonschema dependency, and the contract
    here needs a handful of keywords, not the whole specification.
    """
    expected = schema.get("type")
    if expected:
        python_type = _TYPES[expected]
        # bool is an int in Python; a boolean must not satisfy "number"
        if expected != "boolean" and isinstance(payload, bool):
            raise SchemaError(f"{path}: expected {expected}, got boolean")
        if not isinstance(payload, python_type):
            raise SchemaError(f"{path}: expected {expected}, got {type(payload).__name__}")

    if "enum" in schema and payload not in schema["enum"]:
        raise SchemaError(f"{path}: {payload!r} is not one of {schema['enum']}")

    if isinstance(payload, str):
        if "minLength" in schema and len(payload) < schema["minLength"]:
            raise SchemaError(f"{path}: shorter than {schema['minLength']}")
        if "maxLength" in schema and len(payload) > schema["maxLength"]:
            raise SchemaError(f"{path}: longer than {schema['maxLength']}")
        if "pattern" in schema and not re.search(schema["pattern"], payload):
            raise SchemaError(f"{path}: {payload!r} does not match {schema['pattern']}")

    if isinstance(payload, (int, float)) and not isinstance(payload, bool):
        if "minimum" in schema and payload < schema["minimum"]:
            raise SchemaError(f"{path}: {payload} is below {schema['minimum']}")

    if isinstance(payload, dict):
        for key in schema.get("required", []):
            if key not in payload:
                raise SchemaError(f"{path}: missing required field {key!r}")
        properties = schema.get("properties", {})
        if schema.get("additionalProperties") is False:
            extra = sorted(set(payload) - set(properties))
            if extra:
                raise SchemaError(f"{path}: unexpected field(s) {', '.join(extra)}")
        for key, value in payload.items():
            if key in properties:
                validate(value, properties[key], path=f"{path}.{key}")

    if isinstance(payload, list):
        if "maxItems" in schema and len(payload) > schema["maxItems"]:
            raise SchemaError(f"{path}: more than {schema['maxItems']} items")
        if "items" in schema:
            for index, item in enumerate(payload):
                validate(item, schema["items"], path=f"{path}[{index}]")


# ---------------------------------------------------------------- blocks

def _rich_text(text: str) -> list[dict]:
    return [{"type": "text", "text": {"content": str(text)[:2000]}}]


def heading_1(text: str) -> dict:
    return {"object": "block", "type": "heading_1", "heading_1": {"rich_text": _rich_text(text)}}


def heading_2(text: str) -> dict:
    return {"object": "block", "type": "heading_2", "heading_2": {"rich_text": _rich_text(text)}}


def paragraph(text: str) -> dict:
    return {"object": "block", "type": "paragraph", "paragraph": {"rich_text": _rich_text(text)}}


def bulleted_list_item(text: str) -> dict:
    return {"object": "block", "type": "bulleted_list_item",
            "bulleted_list_item": {"rich_text": _rich_text(text)}}


def callout(text: str, *, emoji: str = "ℹ️") -> dict:
    return {"object": "block", "type": "callout",
            "callout": {"rich_text": _rich_text(text), "icon": {"type": "emoji", "emoji": emoji}}}


def database(title: str, columns: list[str], rows: list[list[Any]]) -> dict:
    """A table block: a header row plus one row per record, rendered as cells.

    Deferred: this is a child_page-free representation, so a real Notion table
    database (schema + rows via /databases) is KAN-272's job. A block tree that
    renders and validates is what this task promises.
    """
    header = {"object": "block", "type": "table_row",
              "table_row": {"cells": [_rich_text(c) for c in columns]}}
    body = [{"object": "block", "type": "table_row",
             "table_row": {"cells": [_rich_text(cell) for cell in row]}} for row in rows]
    return {
        "object": "block",
        "type": "table",
        "table": {
            "table_width": len(columns),
            "has_column_header": True,
            "has_row_header": False,
            "children": [header, *body],
        },
    }


class NotionExporterError(RuntimeError):
    """A template rendered to something Notion would reject."""


_VALID_TYPES = {
    "heading_1", "heading_2", "heading_3", "paragraph", "bulleted_list_item",
    "numbered_list_item", "to_do", "toggle", "callout", "quote", "divider",
    "code", "table", "table_row", "child_page", "bookmark", "image",
}


def validate_blocks(blocks: list[dict], *, path: str = "$.blocks") -> None:
    """Structural check: what Notion itself would reject, named precisely."""
    if not isinstance(blocks, list) or not blocks:
        raise NotionExporterError(f"{path}: expected a non-empty list of blocks")
    for index, block in enumerate(blocks):
        here = f"{path}[{index}]"
        if not isinstance(block, dict):
            raise NotionExporterError(f"{here}: not an object")
        if block.get("object") != "block":
            raise NotionExporterError(f"{here}: object must be 'block'")
        block_type = block.get("type")
        if block_type not in _VALID_TYPES:
            raise NotionExporterError(f"{here}: unknown type {block_type!r}")
        if block_type not in block:
            raise NotionExporterError(f"{here}: missing payload for {block_type!r}")
        payload = block[block_type]
        if block_type == "table":
            if not isinstance(payload.get("table_width"), int):
                raise NotionExporterError(f"{here}: table needs a table_width")
            children = payload.get("children", [])
            validate_blocks(children, path=f"{here}.children")
            for row_index, row in enumerate(children):
                cells = row.get("table_row", {}).get("cells", [])
                if len(cells) != payload["table_width"]:
                    raise NotionExporterError(
                        f"{here}.children[{row_index}]: {len(cells)} cells "
                        f"for table_width {payload['table_width']}")


# ---------------------------------------------------------------- rendering

class NotionExporter:
    """Renders a template, then builds the block tree. No Notion call in dry_run."""

    def __init__(self, template_dir: Path = TEMPLATE_DIR, schema_dir: Path = SCHEMA_DIR):
        self.template_dir = Path(template_dir)
        self.schema_dir = Path(schema_dir)

    def schema_for(self, template_type: str) -> dict:
        path = self.schema_dir / f"{template_type}.schema.json"
        if not path.exists():
            raise NotionExporterError(f"no schema for template {template_type!r}")
        return json.loads(path.read_text())

    def render(self, workflow_output: dict, template_type: str) -> dict:
        """Validated input -> the template's own view (the Jinja2 step)."""
        from jinja2 import Environment, FileSystemLoader, StrictUndefined

        validate(workflow_output, self.schema_for(template_type))
        path = self.template_dir / f"{template_type}.j2"
        if not path.exists():
            raise NotionExporterError(f"no template {template_type!r}")
        env = Environment(loader=FileSystemLoader(str(self.template_dir)),
                          undefined=StrictUndefined, autoescape=False, trim_blocks=True,
                          lstrip_blocks=True)
        # StrictUndefined: a typo in the template is a loud error, not an empty cell.
        rendered = env.get_template(f"{template_type}.j2").render(**workflow_output)
        try:
            return json.loads(rendered)
        except ValueError as error:
            raise NotionExporterError(f"{template_type}.j2 did not render valid JSON: {error}") from error

    def build_blocks(self, view: dict) -> list[dict]:
        """The template's view -> a Notion block tree."""
        blocks: list[dict] = [heading_1(view["title"]),
                              paragraph(f"As of {view['as_of']} · {view['currency']}")]
        blocks.append(callout(view["rollup"], emoji="💰"))

        blocks.append(heading_2("Accounts"))
        if view["accounts"]:
            blocks.append(database(
                "Accounts",
                ["Account", "Kind", "Balance"],
                [[a["name"], a["kind"], a["balance"]] for a in view["accounts"]],
            ))
        else:
            blocks.append(paragraph("No accounts recorded."))

        blocks.append(heading_2("Upcoming obligations"))
        if view["obligations"]:
            for obligation in view["obligations"]:
                blocks.append(bulleted_list_item(
                    f"{obligation['name']} · due {obligation['due']} · {obligation['amount']}"))
        else:
            blocks.append(paragraph("Nothing due."))

        if view["notes"]:
            blocks.append(heading_2("Notes"))
            blocks.extend(bulleted_list_item(note) for note in view["notes"])

        validate_blocks(blocks)
        return blocks

    def export(self, workflow_output: dict, template_type: str, *,
               dry_run: bool = True, client: "NotionClient | None" = None,
               parent_page_id: str | None = None) -> dict:
        """The one entry point.

        dry_run=True returns the block tree and makes zero HTTP calls, so a
        template can be reviewed without a Notion workspace.
        """
        view = self.render(workflow_output, template_type)
        blocks = self.build_blocks(view)
        if dry_run:
            return {"dry_run": True, "template": template_type,
                    "blocks": blocks, "count": len(blocks)}
        if client is None:
            raise NotionExporterError("a NotionClient is required when dry_run is False")
        if not parent_page_id:
            raise NotionExporterError("parent_page_id is required when dry_run is False")
        page = client.create_page(parent_page_id, view["title"], blocks)
        return {"dry_run": False, "template": template_type,
                "page_id": page.get("id"), "url": page.get("url"),
                "count": len(blocks)}


class NotionClient:
    """Two endpoints and one header. No SDK."""

    def __init__(self, token: str, *, timeout: float = 15.0,
                 transport: httpx.BaseTransport | None = None):
        if not token:
            raise NotionExporterError("NOTION_TOKEN is not configured")
        self._client = httpx.Client(
            base_url=API_ROOT, timeout=timeout, transport=transport,
            headers={"Authorization": f"Bearer {token}",
                     "Notion-Version": NOTION_VERSION,
                     "Content-Type": "application/json"},
        )

    def create_page(self, parent_page_id: str, title: str, blocks: list[dict]) -> dict:
        payload = {
            "parent": {"page_id": parent_page_id},
            "properties": {"title": {"title": _rich_text(title)}},
            "children": blocks[:100],  # Notion caps a create at 100 children
        }
        response = self._client.post("/pages", json=payload)
        if response.status_code >= 400:
            raise NotionExporterError(
                f"Notion rejected the page ({response.status_code}): {response.text[:300]}")
        return response.json()

    def close(self) -> None:
        self._client.close()


# ---------------------------------------------------------------- plugin

class NotionExporterPlugin(BasePlugin):
    """Registered automatically by daemon/plugins/__init__.py."""

    name = "notion_exporter"
    version = "1.0.0"
    poll_interval = 3600

    def __init__(self, config: dict[str, Any], state_manager):
        super().__init__(config, state_manager)
        self.exporter = NotionExporter()
        self.dry_run = config.get("dry_run", True)
        self.template_type = config.get("template_type", "finance_dashboard")

    async def check(self, context: RunContext) -> list[CheckResult]:
        """Report whether the exporter is usable, without calling Notion."""
        try:
            schema = self.exporter.schema_for(self.template_type)
            templates = sorted(p.name for p in TEMPLATE_DIR.glob("*.j2"))
        except NotionExporterError as error:
            return [CheckResult(plugin=self.name, check="templates",
                                status=CheckStatus.ERROR, message=str(error))]
        return [CheckResult(
            plugin=self.name,
            check="templates",
            status=CheckStatus.OK,
            message=f"{len(templates)} template(s); {self.template_type} schema present",
            details={"templates": templates, "dry_run": self.dry_run,
                     "required_fields": schema.get("required", [])},
        )]
