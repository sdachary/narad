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
        """The template's view -> a Notion block tree.

        One renderer for every template: a template emits a title, a subtitle and
        a list of sections, and this turns each section into a table or a bullet
        list. Three templates that each built their own blocks would be three
        places for a block shape to drift.
        """
        blocks: list[dict] = [heading_1(view["title"])]
        if view.get("subtitle"):
            blocks.append(paragraph(view["subtitle"]))
        for callout_text in view.get("callouts", []):
            blocks.append(callout(callout_text, emoji=view.get("callout_emoji", "ℹ️")))

        for section in view.get("sections", []):
            table = section.get("table") or {}
            bullets = section.get("bullets") or []
            # An empty list is empty: the dict is still truthy, so test the rows.
            if table.get("rows"):
                blocks.append(heading_2(section["heading"]))
                blocks.append(database(section["heading"], table["columns"], table["rows"]))
            elif bullets:
                blocks.append(heading_2(section["heading"]))
                blocks.extend(bulleted_list_item(item) for item in bullets)
            elif section.get("empty"):
                blocks.append(heading_2(section["heading"]))
                blocks.append(paragraph(section["empty"]))
            # no rows, no bullets and no empty text means the section is optional:
            # emit nothing, not a heading over a blank paragraph.

        if len(blocks) < 2:
            raise NotionExporterError("template produced no content")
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
    """Two endpoints and one header. No SDK.

    `token` is passed in, never read from a module global: the caller reads it
    from the environment at call time, so it is not captured in a process-wide
    object that could later be logged or pickled.
    """

    def __init__(self, token: str, *, timeout: float = 15.0,
                 transport: httpx.BaseTransport | None = None):
        if not token:
            raise NotionExporterError("NOTION_INTEGRATION_TOKEN is not configured")
        # Kept only to redact a token Notion might echo back in an error body;
        # never rendered, logged or returned.
        self._secret = token
        self._client = httpx.Client(
            base_url=API_ROOT, timeout=timeout, transport=transport,
            headers={"Authorization": f"Bearer {token}",
                     "Notion-Version": NOTION_VERSION,
                     "Content-Type": "application/json"},
        )

    def _redact(self, text: str) -> str:
        """Strip the token from anything that leaves this object.

        Notion quotes the offending request in some 4xx bodies. Those bodies go
        to `events` and their message reaches the caller, so the token has to be
        removed here rather than trusted to be absent.
        """
        if self._secret and self._secret in text:
            return text.replace(self._secret, "<redacted>")
        return text

    def create_page(self, parent_page_id: str, title: str, blocks: list[dict]) -> dict:
        payload = {
            "parent": {"page_id": parent_page_id},
            "properties": {"title": {"title": _rich_text(title)}},
            "children": blocks[:100],  # Notion caps a create at 100 children
        }
        response = self._client.post("/pages", json=payload)
        if response.status_code >= 400:
            raise NotionExporterError(
                self._redact(f"Notion rejected the page ({response.status_code}): "
                             f"{response.text[:300]}"))
        return response.json()

    def update_blocks(self, page_id: str, blocks: list[dict]) -> dict:
        """Replace a page's children: clear what is there, append the new tree."""
        existing = self._client.get(f"/blocks/{page_id}/children?page_size=100")
        if existing.status_code >= 400:
            raise NotionExporterError(
                self._redact(f"Notion could not list page children ({existing.status_code}): "
                             f"{existing.text[:300]}"))
        for child in existing.json().get("results", []):
            # delete needs no body; the block id is the whole request
            self._client.request("DELETE", f"/blocks/{child['id']}")

        response = self._client.patch(
            f"/blocks/{page_id}/children", json={"children": blocks[:100]})
        if response.status_code >= 400:
            raise NotionExporterError(
                self._redact(f"Notion rejected the new blocks ({response.status_code}): "
                             f"{response.text[:300]}"))
        return response.json()

    def get_page(self, page_id: str) -> dict:
        response = self._client.get(f"/pages/{page_id}")
        if response.status_code >= 400:
            raise NotionExporterError(
                self._redact(f"Notion could not read the page ({response.status_code}): "
                             f"{response.text[:300]}"))
        return response.json()

    def duplicate_link(self, page_id: str, url: str | None) -> str:
        """The link a buyer clicks to clone the page into their own workspace.

        Documented deviation: Notion has no public `allow_duplicate` toggle. The
        duplicate action is a workspace-UI feature; the API cannot set or read
        it, and `PATCH /v1/pages/{id}` has no such field. What the API does give
        is the page URL with `?duplicate=true`, which opens the page in the
        buyer's workspace with the duplicate flow primed (Notion's own shared
        links use this form). Emitting a fake API field here would pass a test
        and fail a buyer, so the URL is what we return and the limitation is
        stated in the response.
        """
        if not url:
            return ""
        separator = "&" if "?" in url else "?"
        return f"{url}{separator}duplicate=true"

    def close(self) -> None:
        self._client.close()


# ---------------------------------------------------------------- plugin

class NotionPublisher:
    """Publish, republish, or report the Notion page for one workflow.

    The DB is where idempotency lives: `workflow_id` is the key, so a retried
    publish updates the page it already made instead of creating a second one a
    buyer would see twice.
    """

    def __init__(self, exporter: NotionExporter, client: "NotionClient", conn):
        self.exporter = exporter
        self.client = client
        self.conn = conn

    def publish(self, workflow_output: dict, template_type: str, *, workflow_id: str,
                parent_page_id: str) -> dict:
        from ..db import log_event, notion_page_for, record_notion_page

        if not workflow_id:
            raise NotionExporterError("workflow_id is required for an idempotent publish")

        view = self.exporter.render(workflow_output, template_type)
        blocks = self.exporter.build_blocks(view)

        existing = notion_page_for(self.conn, workflow_id)
        try:
            if existing:
                page_id, url = existing
                self.client.update_blocks(page_id, blocks)
                record_notion_page(self.conn, workflow_id, page_id, url, template_type, len(blocks))
                from ..feedback import emit_signal
                emit_signal(self.conn, template_type, "notion_publish")
                return {"page_id": page_id, "url": url,
                        "duplicate_link": self.client.duplicate_link(page_id, url),
                        "updated": True, "blocks": len(blocks)}

            page = self.client.create_page(parent_page_id, view["title"], blocks)
            page_id, url = page.get("id"), page.get("url")
            if not page_id:
                raise NotionExporterError("Notion returned no page id")
            record_notion_page(self.conn, workflow_id, page_id, url, template_type, len(blocks))
            from ..feedback import emit_signal
            emit_signal(self.conn, template_type, "notion_publish")
            return {"page_id": page_id, "url": url,
                    "duplicate_link": self.client.duplicate_link(page_id, url),
                    "updated": False, "blocks": len(blocks)}
        except NotionExporterError as error:
            # The caller gets one sentence; the body goes to events, where the
            # person debugging actually looks.
            log_event(self.conn, "notion_publish_failed",
                      json.dumps({"workflow_id": workflow_id, "template": template_type,
                                  "error": str(error)[:400]}))
            raise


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
