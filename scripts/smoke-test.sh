#!/usr/bin/env bash
# Starts an image, which downloads the real model by itself, and embeds a text.
# Usage: scripts/smoke-test.sh IMAGE
set -euo pipefail

name="local-embed-smoke-$$"
trap 'docker logs "$name" || true; docker rm -f -v "$name" >/dev/null' EXIT
docker run -d --name "$name" --memory 4g -e EMBED_AUTO_DOWNLOAD=true -p 127.0.0.1::9877 "$1" >/dev/null
url="http://$(docker port "$name" 9877/tcp)"

for _ in $(seq 60); do
  curl -fs "$url/health" >/dev/null && break
  sleep 1
done
# The model must arrive by itself, without being asked for.
for _ in $(seq 300); do
  curl -fsS "$url/health" | jq -e .model_ready >/dev/null && break
  sleep 1
done
curl -fsS "$url/health" | jq -e .model_ready >/dev/null
docker exec "$name" node dist/cli.js pull nomic-embed-text-v1.5 # already there, so this only checks the command

result=$(curl -fsS "$url/embed" -H 'content-type: application/json' -d '{"text": "The quick brown fox"}')
jq -e '.count == 1 and (.embeddings[0] | length) == 768 and ((.embeddings[0] | map(. * .) | add) - 1 | fabs) < 0.001' <<<"$result" >/dev/null

# OpenAI's API: the same numbers, or packed as 4 bytes each, which is what its libraries ask for.
openai() { curl -sS "$url/v1/embeddings" -H 'content-type: application/json' -d "$1"; }
openai '{"model": "text-embedding-3-small", "input": "The quick brown fox"}' \
  | jq -e --argjson own "$result" '.data[0].embedding == $own.embeddings[0] and .usage.total_tokens > 4' >/dev/null
openai '{"model": "nomic-embed-text-v1.5", "input": ["a", "b"], "encoding_format": "base64"}' \
  | jq -e '[.data[].embedding | length] == [4096, 4096]' >/dev/null
openai '{"model": "other", "input": "a"}' | jq -e '.error.code == "unknown_model"' >/dev/null
curl -fsS "$url/v1/models" | jq -e '.data[0].id == "nomic-embed-text-v1.5"' >/dev/null

echo "Smoke test passed: $1"
