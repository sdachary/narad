# TEMPLATE_AUTHORING — how to add a Notion template

A template is two files next to each other:

```
daemon/plugins/notion_templates/
    my_report.j2               # the Jinja2 template
    schema/
        my_report.schema.json  # the input contract
```

`notion_exporter.py` finds them by name: the template type you pass to
`POST /api/notion/publish` is the file stem. `my_report` means
`my_report.j2` and `schema/my_report.schema.json`.

---

## 1. The contract

Two steps, in this order:

1. **Validate** the workflow output against the schema. The payload is
   rejected before the template is even opened, and the error names the exact
   field path (`$.accounts[0].balance`).
2. **Render** the template with the payload as the context. The rendered text
   must be **valid JSON** — that JSON is the template's "view".

The view is what the exporter turns into Notion blocks. One shape for every
template, so a template never has to know what a Notion block is:

```json
{
  "title": "Acme Traders — finance",
  "subtitle": "As of 2026-12-08 · INR",
  "callout_emoji": "💰",
  "callouts": ["Net worth 1250000.0 · income 240000.0"],
  "sections": [
    {
      "heading": "Accounts",
      "table": {
        "columns": ["Account", "Kind", "Balance"],
        "rows": [["Current account", "bank", 412000.0]]
      }
    },
    {
      "heading": "Upcoming obligations",
      "bullets": ["GST for November · due 2026-12-20 · 42000.0"]
    },
    {
      "heading": "Nothing to report",
      "empty": "No invoices in this period."
    }
  ]
}
```

What the exporter does with it:

| In the view | Out in Notion |
|---|---|
| `title` | a heading_1 |
| `subtitle` | a paragraph |
| each `callouts` entry | a callout block (with `callout_emoji`) |
| a section with `table.rows` | a heading_2 + a database block |
| a section with `bullets` | a heading_2 + bulleted list items |
| a section with `empty` and nothing else | a heading_2 + a paragraph |
| a section with none of the above | **nothing at all** — no empty heading |

That last row is deliberate: a missing section must not leave a heading over
a blank paragraph.

---

## 2. The template file

It is Jinja2, with three settings you must live with:

- `StrictUndefined` — a typo in a variable name is a **loud error**, not an
  empty cell. If the template says `{{ accounts[0].balaance }}`, you get an
  error naming it, not a page with a blank row.
- `autoescape=False` — the template produces JSON, not HTML.
- `trim_blocks=True`, `lstrip_blocks=True` — whitespace control is on, so
  `{% for %}` lines do not leave blank lines in the output.

The payload is the context, so every top-level key of your schema is a
variable:

```jinja
{
  "title": {{ title|tojson }},
  "subtitle": {{ ("As of " ~ as_of ~ " · " ~ currency)|tojson }},
  "callout_emoji": "💰",
  "callouts": [
    {{ ("Net worth " ~ summary.net_worth)|tojson }}
  ],
  "sections": [
    {
      "heading": "Accounts",
      "table": {
        "columns": ["Account", "Kind", "Balance"],
        "rows": [
          {% for a in accounts %}
          {{ [a.name, a.kind, a.balance]|tojson }}{% if not loop.last %},{% endif %}
          {% endfor %}
        ]
      },
      "empty": "No accounts recorded."
    }
  ]
}
```

Three rules that will save you an afternoon:

1. **Use `|tojson` for every value you interpolate.** Jinja's `{{ value }}`
   renders Python's `True`, not JSON's `true`, and a string containing a quote
   breaks the JSON. `|tojson` handles both.
2. **The output must parse as JSON.** The exporter does `json.loads()` on it
   and tells you so if it fails.
3. **Do not emit Notion blocks.** The exporter builds them. A template that
   emits blocks directly drifts from the other templates and breaks the
   structural check.

---

## 3. The schema file

A small JSON Schema subset is supported — narad has no `jsonschema`
dependency, and this contract needs a handful of keywords, not the whole
specification:

`type`, `required`, `properties`, `items`, `enum`, `pattern`, `minLength`,
`maxLength`, `minItems`, `maxItems`, `minimum`, `additionalProperties`.

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "my_report",
  "type": "object",
  "required": ["title", "as_of", "rows"],
  "additionalProperties": false,
  "properties": {
    "title": {"type": "string", "minLength": 1, "maxLength": 120},
    "as_of": {"type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}$"},
    "rows": {
      "type": "array",
      "maxItems": 200,
      "items": {
        "type": "object",
        "required": ["label", "amount"],
        "properties": {
          "label": {"type": "string", "minLength": 1},
          "amount": {"type": "number"}
        }
      }
    }
  }
}
```

Notes:

- `additionalProperties: false` is worth setting. It turns a typo in the
  producer into a clear error instead of a silently ignored field.
- `pattern` is a regular expression, matched with `re.search`.
- `minimum`/`maxItems` and friends are checked; unknown keywords are ignored,
  so a schema copied from elsewhere may check less than you think. If you
  need a keyword that is not listed above, add it to `validate()` in
  `notion_exporter.py` — and add a test for it.

---

## 4. Test it, the way the shipped templates are tested

The shipped templates are pinned to a **golden block tree**: a committed input
fixture and the exact blocks it must produce. A change that moves a block
shows up as a reviewable diff in the fixture, not as silent drift in a
customer's workspace.

To add a template the same way:

1. Create `tests/fixtures/notion/my_report.input.json` — synthetic data, no
   real customer names, no real identifiers.
2. Generate the expected tree once and read it before you commit it:

   ```bash
   python - <<'PY'
   import json
   from daemon.plugins.notion_exporter import NotionExporter
   payload = json.load(open("tests/fixtures/notion/my_report.input.json"))
   out = NotionExporter().export(payload, "my_report", dry_run=True)
   print(json.dumps(out["blocks"], indent=2))
   ```

   Write that to `tests/fixtures/notion/my_report.expected.json`.
3. Add your template to the `TEMPLATES` tuple in
   `tests/test_notion_templates_golden.py`. The test then checks that the
   template reproduces the golden tree exactly, that the tree is structurally
   valid, and that the fixture passes its own schema.
4. Run the tests:

   ```bash
   python -m pytest tests/test_notion_templates_golden.py tests/test_notion_exporter.py -q
   ```

---

## 5. Publish it

```bash
curl -sS -X POST http://127.0.0.1:8082/api/notion/publish \
  -H 'content-type: application/json' \
  -d '{"workflow_id": "my-report-1", "template_type": "my_report", "workflow_output": <your payload>}'
```

`workflow_id` is the idempotency key: publishing the same id again updates the
page instead of creating a second one.
