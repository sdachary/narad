# opencode runs inside the same container; auth mounted at start (no interactive login)
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends curl git ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir httpx \
    && curl -fsSL https://opencode.ai/install | bash
WORKDIR /app
COPY daemon/ daemon/
COPY config/ config/
COPY rules/ rules/
COPY workflows/ workflows/
COPY scripts/healthcheck.sh /usr/local/bin/narad-healthcheck
RUN chmod +x /usr/local/bin/narad-healthcheck
RUN adduser --disabled-password --gecos "" narad && mkdir -p /data
ENV HOME=/home/narad
USER narad
# entrypoint runs /install-auth.sh (mounted, root-provided) once, then the daemon:
CMD ["/bin/bash", "-c", "[ -f /opt/narad/install-auth.sh ] && bash /opt/narad/install-auth.sh; exec python3 -m daemon.main"]
