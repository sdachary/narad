# opencode runs inside the same container; auth mounted at start (no interactive login)
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends curl git ca-certificates openssh-client \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir httpx \
    && (curl -fsSL https://opencode.ai/install | bash) \
    # binary installs to /root/.opencode/bin (root-only traversal) -> relocate for the narad user
    && mv /root/.opencode/bin/opencode /usr/local/bin/opencode && chmod 755 /usr/local/bin/opencode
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
# opencode auth: OPENCODE_API_KEY arrives via env_file; entrypoint writes auth.json (opencode zen)
CMD ["/bin/bash", "-c", "mkdir -p \"$HOME/.local/share/opencode\"; if [ -n \"${OPENCODE_API_KEY:-}\" ]; then printf '{\"opencode\":{\"type\":\"api\",\"key\":\"%s\"}}' \"$OPENCODE_API_KEY\" > \"$HOME/.local/share/opencode/auth.json\"; fi; exec python3 -m daemon.main"]
