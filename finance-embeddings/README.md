# finance-embeddings

The finance embeddings model lives here: `model.onnx` (128 MiB) and
`tokenizer.json`, exported from the fine-tuned checkpoint.

**They are not committed.** 128 MiB does not belong in a git tree, and the
model is published as a release instead:
<https://github.com/sdachary/finance-embeddings/releases/tag/finance-embeddings@v1>

Two ways to get them:

- **At runtime** — the plugin downloads both files on first use into
  `$NARAD_DATA_DIR/finance_embeddings` (default `/data/finance_embeddings`).
  Nothing to do; this is the path a customer takes.
- **In the image** — the `Dockerfile` copies this directory into the image,
  so a build that has the files locally bakes them in and the container
  starts without a download. Put them here before `docker compose build`:

  ```bash
  curl -L -o model.onnx \
    "https://github.com/sdachary/finance-embeddings/releases/download/finance-embeddings%40v1/model.onnx"
  curl -L -o tokenizer.json \
    "https://github.com/sdachary/finance-embeddings/releases/download/finance-embeddings%40v1/tokenizer.json"
  ```

This README is tracked so the directory exists in a fresh clone — the
`COPY` in the Dockerfile needs it, and a missing directory fails the build.
See `docs/EMBEDDINGS.md` for the model itself.
