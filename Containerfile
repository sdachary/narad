# Narad - Security & DevOps Observer
FROM python:3.12-slim

# Install system dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl git ca-certificates \
    kubectl \
    sops \
    age \
    psutil \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Python dependencies
COPY pyproject.toml .
RUN pip install --no-cache-dir -e .

# Copy application code
COPY daemon/ ./daemon/
COPY config/ ./config/
COPY narad_tui.py .

# Create data directories
RUN mkdir -p /data/events

ENV PYTHONUNBUFFERED=1
ENV PYTHONPATH=/app

EXPOSE 8082

CMD ["python", "-m", "daemon.main"]