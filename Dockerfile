# Narad - Security & DevOps Observer
FROM python:3.12-slim

# Install system dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl git ca-certificates \
    kubectl \
    age \
    && rm -rf /var/lib/apt/lists/*

# Install sops from GitHub release
RUN curl -fsSL https://github.com/getsops/sops/releases/download/v3.8.1/sops-v3.8.1.linux.amd64 -o /usr/local/bin/sops \
    && chmod +x /usr/local/bin/sops

WORKDIR /app

# Install Python dependencies directly
RUN pip install --no-cache-dir \
    fastapi>=0.109 \
    uvicorn[standard]>=0.27 \
    httpx>=0.27 \
    pydantic>=2.6 \
    pydantic-settings>=2.1 \
    pyyaml>=6.0 \
    sqlalchemy>=2.0 \
    aiosqlite>=0.19 \
    redis>=5.0 \
    python-telegram-bot>=20.7 \
    kubernetes>=29.0 \
    rich>=13.7 \
    textual>=0.52 \
    ollama>=0.3 \
    croniter>=2.0 \
    python-dateutil>=2.8 \
    psutil>=5.9 \
    click>=8.1 \
    onnxruntime>=1.18 \
    tokenizers>=0.19

WORKDIR /app

# Copy application code
COPY daemon/ ./daemon/
COPY config/ ./config/
COPY web/ ./web/

# Ensure source files stay readable by the non-root runtime user (uid 1000).
RUN chmod -R a+rX /app/daemon /app/config /app/web

# Bundle model files in image (when they are present in the build context).
# A fresh clone has only the README here — the plugin then downloads the
# model on first use (docs/EMBEDDINGS.md).
RUN mkdir -p /data/events /data/finance_embeddings
COPY finance-embeddings/ /data/finance_embeddings/

ENV PYTHONUNBUFFERED=1
ENV PYTHONPATH=/app

EXPOSE 8082

CMD ["python", "-m", "daemon.main"]
