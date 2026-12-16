# EMBEDDINGS — the finance embeddings model (Pro tier)

Pro adds the finance embeddings plugin to the bundle. It runs **on your CPU**,
against an ONNX model: no API key, no per-call cost, no data leaving the box.

---

## What it is

| | |
|---|---|
| Model | `model.onnx` (128 MiB), exported from the fine-tuned checkpoint |
| Tokenizer | `tokenizer.json` |
| Release | `finance-embeddings@v1` — the download URL is in `MANIFEST.md` |
| Output | `sentence_embedding`, a 384-dimensional vector |
| Pooling | CLS, then L2 normalisation — **already baked into the graph** |
| Runtime | `onnxruntime` + `tokenizers` (both in `requirements.txt`) |

Do not pool the output again. The graph has already pooled and normalised it;
mean-pooling a second time changes every vector (cosine 0.90 against the
correct one — measured, not guessed).

## Getting the model

```bash
mkdir -p data/finance_embeddings
curl -L -o data/finance_embeddings/model.onnx \
  "https://github.com/sdachary/finance-embeddings/releases/download/finance-embeddings%40v1/model.onnx"
curl -L -o data/finance_embeddings/tokenizer.json \
  "https://github.com/sdachary/finance-embeddings/releases/download/finance-embeddings%40v1/tokenizer.json"
```

The plugin downloads the same two files itself on first use if they are not
already there, into `$NARAD_DATA_DIR/finance_embeddings` (default `/data`).
That is the path a customer takes — there is nothing to set up.

Your Enterprise repo also has `finance-embeddings/README.md` (and only that
file): the `Dockerfile` copies that directory into the image, so the directory
has to exist in the build context. If you would rather bake the model into
the image, follow the README's `curl` commands before `docker compose build`.

If the release asks you for a login, reply to your onboarding email and we
will send you the files.

## Turning it on

In `config/narad.yaml`:

```yaml
plugins:
  finance_embeddings:
    enabled: true
```

and restart the daemon. The plugin then loads the model once and keeps it in
memory.

## Calling it

```bash
curl -sS -X POST http://127.0.0.1:8082/api/embed \
  -H 'content-type: application/json' \
  -d '{"texts": ["GST payable on the November invoice", "Cash box balance"]}'
```

```json
{
  "embeddings": [[0.0123, -0.0456, "…384 values…"]],
  "dimension": 384,
  "model": "finance-embeddings-v1",
  "count": 2
}
```

The endpoint is a **premium feature**: it needs a Pro or Enterprise licence
and answers `402` without one. It is also audited — the log records the
hashed user id, the number of inputs and the model name, never the text.

It is also **loopback-only** (KAN-301): the direct TCP peer must be
`127.0.0.1`/`::1`, so the public internet cannot reach it even with a licence.
The Cloudflare Tunnel terminates locally, which is how remote callers reach it.
Reverse-proxy headers are not trusted for this check.

## What it is for

Semantic search over your own data: transaction descriptions, invoice lines,
customer notes. The model was fine-tuned on 45k synthetic Indian finance
rows (GST, tax slabs, transactions), so "money owed" and "money received"
land near each other even when the words do not match.

A worked example — semantic transaction search over a Postgres-backed
transactions table, with a rate-limited search endpoint — ships in the sampada
repository (`worker/src/api/search.ts`). The pattern is: embed the query,
embed the rows once (at write time), score by cosine similarity.

## Rules of thumb

- Embed **at write time**, not at query time. Embedding a table on every
  search is the difference between a 20 ms query and a 20-minute one.
- Compare with cosine similarity. The vectors are already normalised, so
  cosine similarity is a dot product.
- The model is CPU-only and fast enough for a laptop: a batch of 32 short
  texts takes well under a second.
