#!/bin/bash
# Deploy Cloudflare Worker for SSE Proxy
# This script deploys the SSE proxy worker to Cloudflare

set -e

WORKER_SCRIPT="cloudflare-worker-sse.js"
WORKER_NAME="narad-sse-proxy"
ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID}"
ZONE_ID="${CLOUDFLARE_ZONE_ID}"
API_TOKEN="${CLOUDFLARE_API_TOKEN}"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo -e "${GREEN}Deploying Cloudflare Worker: ${WORKER_NAME}${NC}"

# Check required environment variables
if [ -z "$ACCOUNT_ID" ]; then
    echo -e "${RED}Error: CLOUDFLARE_ACCOUNT_ID not set${NC}"
    exit 1
fi

if [ -z "$API_TOKEN" ]; then
    echo -e "${RED}Error: CLOUDFLARE_API_TOKEN not set${NC}"
    exit 1
fi

if [ ! -f "$WORKER_SCRIPT" ]; then
    echo -e "${RED}Error: Worker script not found at $WORKER_SCRIPT${NC}"
    exit 1
fi

# Check if wrangler is installed
if ! command -v wrangler &> /dev/null; then
    echo -e "${YELLOW}Wrangler not found. Installing...${NC}"
    npm install -g wrangler
fi

# Login to Cloudflare (if not already)
echo -e "${YELLOW}Checking Cloudflare authentication...${NC}"
wrangler whoami || wrangler login

# Deploy using wrangler
echo -e "${YELLOW}Deploying worker...${NC}"
wrangler deploy $WORKER_NAME \
    --account-id $ACCOUNT_ID \
    --config wrangler.toml \
    $WORKER_SCRIPT

echo -e "${GREEN}Worker deployed successfully!${NC}"
echo -e "${GREEN}Worker URL: https://${WORKER_NAME}.${CLOUDFLARE_ACCOUNT_ID}.workers.dev${NC}"
echo ""
echo "Next steps:"
echo "1. Add route in Cloudflare Dashboard: yourdomain.com/api/stream* -> Worker"
echo "2. Test SSE connection: curl https://yourdomain.com/api/stream"
echo "3. Verify no buffering: Check for real-time events"