# Local Embedding Service

A containerised HTTP API for generating semantic text embeddings locally using [nomic-embed-text-v1.5](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5). No cloud calls, no per-request costs — runs entirely on your machine.

**Port:** 9877  
**Model:** nomic-embed-text-v1.5 (768 dimensions, texts up to 4000 tokens by default)  
**Requires:** Docker, a free HuggingFace account

---

## Quick start

### 1. HuggingFace setup (one-time)

The model requires accepting Nomic's license before downloading:

1. Create a free account at [huggingface.co](https://huggingface.co) if you don't have one
2. Accept the license at [huggingface.co/nomic-ai/nomic-embed-text-v1.5](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5) → "Agree and access repository"
3. Create a read-only access token at [huggingface.co/settings/tokens](https://huggingface.co/settings/tokens)

### 2. Configure your token

```bash
cp .env.example .env
# Open .env, uncomment HUGGING_FACE_HUB_TOKEN and set it to your token
```

### 3. Start the service

```bash
docker compose up -d
docker compose logs -f   # watch for the download (~270MB, ~1 min on first start)
```

The model caches at `~/.local-embed/models/` — subsequent starts are instant.

### 4. Download the model

Once the service is running, trigger the model download:

```bash
curl -X POST http://localhost:9877/models/nomic-embed-text-v1.5/pull
```

Or click **Download** in the browser UI at [http://localhost:9877](http://localhost:9877).

Poll until ready:

```bash
curl http://localhost:9877/health
# → { "status": "ok", "model_loaded": true, ... }
```

### 5. Generate an embedding

```bash
curl -s -X POST http://localhost:9877/embed \
  -H 'Content-Type: application/json' \
  -d '{"text": "The quick brown fox"}' | jq '{dimensions: (.embeddings[0] | length), model}'
```

---

## Browser UI

A test interface is available at [http://localhost:9877](http://localhost:9877). It lets you:

- Check service and model status
- Download/delete models
- Generate embeddings with task and dimension controls
- Compare two texts with cosine similarity

---

## API overview

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/health` | GET | Service and model status |
| `/models` | GET | List available models |
| `/models/:name/pull` | POST | Download a model |
| `/models/:name` | DELETE | Remove a downloaded model |
| `/embed` | POST | Embed one or more texts |
| `/embed/batch` | POST | Batch embedding (alias for `/embed` with `texts` field) |

Full API reference: [API.md](./API.md)

### Key parameters for `/embed`

| Field | Default | Notes |
|-------|---------|-------|
| `text` | required | String or array of strings |
| `task` | `search_document` | Use `search_query` for the query side of a search |
| `dimensions` | `768` | Supported: 64, 128, 256, 512, 768 |

Embeddings are L2-normalised. Cosine similarity = dot product between two vectors.

---

## Configuration

Copy `.env.example` to `.env` and edit as needed, then run `docker compose up -d` to apply:

| Variable | Default | Description |
|----------|---------|-------------|
| `HUGGING_FACE_HUB_TOKEN` | — | **Required for model download** |
| `PORT` | `9877` | Service port (the host port with Docker) |
| `BIND_ADDRESS` | `127.0.0.1` | Host address to listen on, with Docker |
| `HOST` | `127.0.0.1` | The same, without Docker |
| `ALLOWED_HOSTS` | — | Extra host names to accept, comma-separated |
| `EMBED_MODEL` | `nomic-embed-text-v1.5` | Default model |
| `EMBED_PREWARM` | `true` with Docker, else `false` | Load model at startup, if downloaded |
| `EMBED_CACHE_DIR` | `~/.local-embed/models` | Model cache path; without Docker only |
| `EMBED_BATCH_LIMIT` | `512` | Max texts per request |
| `EMBED_MAX_TOKENS` | `4000` | Longest text accepted, in tokens; raising it needs more memory |
| `EMBED_MEMORY_LIMIT` | `4g` | Memory limit, with Docker |

---

## Stopping and updating

```bash
# Stop
docker compose down

# Update (pull latest image, restart)
docker compose up -d --build
```

Stopping waits up to 25 seconds for active requests to finish.

`docker compose ps` shows whether the service is healthy. `docker compose logs -t` shows errors, refused requests and requests that took over 2 seconds. The text you embed is never logged.

Model files are preserved in `~/.local-embed/models/` across restarts and updates.

---

## Network access

There is no login. By default only this machine can connect, and web pages on other sites are refused.

### From another container

| Docker setup | What to do | URL |
|---|---|---|
| Docker Desktop | Nothing | `http://host.docker.internal:9877` |
| Docker Engine on Linux | Uncomment `COMPOSE_FILE` in `.env` | `http://host.docker.internal:9877` |
| Any | Attach the calling container to the `local-embed` network | `http://local-embed:9877` |

On Docker Engine, the calling container also needs `--add-host host.docker.internal:host-gateway` (`extra_hosts` in Compose). If your bridge address isn't `172.17.0.1`, set `DOCKER_BRIDGE_IP` to the result of:

```bash
docker network inspect bridge -f '{{(index .IPAM.Config 0).Gateway}}'
```

A host firewall such as `ufw` may also need to allow containers to reach the port. The `local-embed` network avoids all of this.

### From another device

Set `BIND_ADDRESS=0.0.0.0` and leave `COMPOSE_FILE` commented out, as that address already covers the bridge. Anyone on your network can then use the service and delete models. To connect by name rather than IP address, add the name to `ALLOWED_HOSTS`.

---

## Programmatic use (Node.js)

```bash
npm install @vinnyvinnyvinny/local-embed
```

```typescript
import { EmbeddingService } from '@vinnyvinnyvinny/local-embed';

const svc = new EmbeddingService();
await svc.load();

const result = await svc.embed(['hello world'], { task: 'search_document' });
// result.embeddings: number[][]
```
