#!/bin/bash
# Deploy Narad to Cloudflare Pages

set -e

echo "🚀 Deploying Narad to Cloudflare Pages..."

# Check if wrangler is installed
if ! command -v wrangler &> /dev/null; then
    echo "❌ wrangler not found. Installing..."
    npm install -g wrangler
fi

# Check authentication
echo "🔐 Checking Cloudflare authentication..."
wrangler whoami

# Build check (for future use if needed)
# echo "🔨 Building project..."
# npm run build 2>/dev/null || true

# Deploy to Cloudflare Pages
echo "📦 Deploying to Cloudflare Pages..."
wrangler pages deploy web --project-name=narad

echo "✅ Deployment complete!"
echo ""
echo "📋 Next steps:"
echo "1. Go to Cloudflare Dashboard > Pages > narad"
echo "2. Add custom domain: narad.vayalabs.in"
echo "3. Set environment variables in Pages project settings:"
echo "   - ORIGIN_HOST = narad.vayalabs.in"
echo "   - ORIGIN_IP = 68.233.97.153"
echo "4. Verify deployment:"
echo "   - https://narad.vayalabs.in/shell/"
echo "   - https://narad.vayalabs.in/api/state"
echo "   - https://narad.vayalabs.in/api/stream (SSE)"