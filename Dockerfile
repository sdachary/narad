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

# Install Python dependencies
COPY pyproject.toml .
RUN pip install --no-cache-dir -e .

WORKDIR /app

# Copy application code
COPY daemon/ ./daemon/
COPY config/ ./config/
COPY web/ ./web/

# Create data directories
RUN mkdir -p /data/events

ENV PYTHONUNBUFFERED=1
ENV PYTHONPATH=/app

EXPOSE 8082

CMD ["python", "-m", "daemon.main"]