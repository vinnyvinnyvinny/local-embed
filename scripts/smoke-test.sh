#!/usr/bin/env bash
# Starts an image, downloads the real model and embeds a text.
# Usage: scripts/smoke-test.sh IMAGE
set -euo pipefail

name="local-embed-smoke-$$"
trap 'docker logs "$name" || true; docker rm -f -v "$name" >/dev/null' EXIT
docker run -d --name "$name" --memory 4g -p 127.0.0.1::9877 "$1" >/dev/null
url="http://$(docker port "$name" 9877/tcp)"

for _ in $(seq 60); do
  curl -fs "$url/health" >/dev/null && break
  sleep 1
done
docker exec "$name" node dist/cli.js pull nomic-embed-text-v1.5

result=$(curl -fsS "$url/embed" -H 'content-type: application/json' -d '{"text": "The quick brown fox"}')
jq -e '.count == 1 and (.embeddings[0] | length) == 768 and ((.embeddings[0] | map(. * .) | add) - 1 | fabs) < 0.001' <<<"$result" >/dev/null
echo "Smoke test passed: $1"
