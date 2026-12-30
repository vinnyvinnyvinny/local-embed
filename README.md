# Local Embedding Service

A containerised HTTP API for generating semantic text embeddings locally using [nomic-embed-text-v1.5](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5). No cloud calls, no per-request costs — runs entirely on your machine.

It is part of [local-ai-kit](https://github.com/vinnyvinnyvinny/local-ai-kit), the local building blocks for AI apps. The kit can put it inside your Docker Compose app, or run it alongside search, transcription, speech and links between things.

**Port:** 9877  
**Model:** nomic-embed-text-v1.5 (768 dimensions, texts up to 4000 tokens by default)  
**Requires:** Docker

---

## Quick start

### 1. Start the service

In a new folder:

```bash
curl -fO https://raw.githubusercontent.com/vinnyvinnyvinny/local-embed/v1.8.0/docker-compose.yml
docker compose up -d
```

To change any [settings](#configuration), also download [.env.example](.env.example) and save it as `.env`.

### 2. Download the model (once, about 138 MB)

Click **Download** in the browser UI at [http://localhost:9877](http://localhost:9877), or run:

```bash
curl -X POST http://localhost:9877/models/nomic-embed-text-v1.5/pull
```

Then check progress until `downloading` is `false`. If it failed, `download_error` says why:

```bash
curl http://localhost:9877/models
```

The model is kept in a Docker volume, so this is only needed once. No Hugging Face account is needed.

To skip this step, set `EMBED_AUTO_DOWNLOAD=true` in `.env` before starting. The service then downloads the model by itself, and `model_ready` in `GET /health` becomes `true` once it has arrived.

### 3. Generate an embedding

```bash
curl -s -X POST http://localhost:9877/embed \
  -H 'Content-Type: application/json' \
  -d '{"text": "The quick brown fox"}' | jq '{dimensions: (.embeddings[0] | length), model}'
```

---

## Browser UI

A test interface is available at [http://localhost:9877](http://localhost:9877). It lets you:

- Check service and model status
- Download models
- Generate embeddings with task and dimension controls
- Compare two texts with cosine similarity

---

## API overview

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/health` | GET | Service and model status |
| `/models` | GET | List available models |
| `/v1/embeddings` | POST | Embeddings, for apps written for OpenAI. See [below](#apps-written-for-openai) |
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

## Apps written for OpenAI

Apps that use OpenAI's embeddings API can use this service instead. In the app's settings, set:

| Setting | Value |
|---------|-------|
| Base URL | `http://localhost:9877/v1`, or the address in [Network access](#network-access) if the app runs in a container |
| API key | Anything, unless you [set one](#api-key) |
| Model | `nomic-embed-text-v1.5`. OpenAI's names, such as `text-embedding-3-small`, also mean the default model |
| Dimensions | `768`, or a smaller size from the table above |

Embeddings from OpenAI and from this service can't be compared, so embed everything again when you switch. Searches work best if the app can also [say which texts are queries](API.md#post-v1embeddings).

---

## Configuration

Copy `.env.example` to `.env` and edit as needed, then run `docker compose up -d` to apply:

| Variable | Default | Description |
|----------|---------|-------------|
| `HUGGING_FACE_HUB_TOKEN` | — | Optional; the model is public. Used for downloads if set, with Docker |
| `PORT` | `9877` | Service port (the host port with Docker) |
| `BIND_ADDRESS` | `127.0.0.1` | Host address to listen on, with Docker. Another one needs an [API key](#api-key) |
| `HOST` | `127.0.0.1` | The same, without Docker |
| `ALLOWED_HOSTS` | — | Extra host names to accept, comma-separated |
| `API_KEY` | — | A key that every request must send, or `open` for none. See [API key](#api-key) |
| `READ_API_KEY` | — | A second key that can't change anything. See [Read-only key](#read-only-key) |
| `EMBED_MODEL` | `nomic-embed-text-v1.5` | Default model |
| `EMBED_PREWARM` | `true` with Docker, else `false` | Load model at startup, if downloaded |
| `EMBED_AUTO_DOWNLOAD` | `false` | Download the default model at startup, if it isn't there yet |
| `EMBED_CACHE_DIR` | `~/.local-embed/models` | Model cache path; without Docker only |
| `EMBED_BATCH_LIMIT` | `512` | Max texts per request |
| `EMBED_MAX_TOKENS` | `4000` | Longest text accepted, in tokens; raising it needs more memory |
| `EMBED_MEMORY_LIMIT` | `4g` | Memory limit, with Docker |

---

## Running it

```bash
docker compose ps        # is it healthy?
docker compose logs -t   # errors, refused requests, and requests over 2 seconds
docker compose down      # stop; the model is kept
```

The text you embed is never logged. ONNX Runtime, which runs the model, can send usage data to Microsoft; the service turns that off. Stopping waits up to 25 seconds for active requests to finish.

## Updating

`docker-compose.yml` names an exact version, so nothing changes until you choose to update. **A new version can produce slightly different embeddings.** If you store embeddings, don't mix old and new: the [changelog](CHANGELOG.md) says when they need regenerating.

To update, download `docker-compose.yml` from the new version's tag, as in step 1, and run `docker compose up -d`.

---

## Network access

By default only this machine can connect, no key is needed, and web pages on other sites are refused.

### API key

To let in only apps that know a key, make one:

```bash
openssl rand -hex 32
```

Put it in `.env` as `API_KEY=...` and run `docker compose up -d`. Then send it with every request:

```bash
curl http://localhost:9877/models -H "Authorization: Bearer YOUR_KEY"
```

Apps written for OpenAI send it this way already: put it in their API key setting. The browser page asks for it, and forgets it when you close the tab. To check that it is on, the same command without the header should answer `401`.

- `GET /health` and the page itself stay open, so that Docker and apps can see the service is running. Neither shows your data or the key.
- Whoever has this key can do anything the service can. For apps that only need to use it, there is a [read-only key](#read-only-key).
- **If other devices can connect, it needs a key.** With `BIND_ADDRESS=0.0.0.0` and no key at all, the service doesn't start. If you want to let anyone who can connect do everything, set `API_KEY=open`.
- **The key isn't encrypted on its way,** and nor is anything else. Beyond this computer, use a network you trust, or put a proxy with HTTPS in front.

The `embed` command reads the same setting.

### Read-only key

An app or person that only uses the service can have a key that can't change it. Make another key, and put it in `.env` as `READ_API_KEY=...`, beside `API_KEY`. Then give them this key instead.

- It can make embeddings, and see which models there are. It can't download or delete a model: those answer `403`, with the code `read_only_key`. The browser page works with it, and hides what it can't do.
- It must be different from `API_KEY`, or the service refuses to start.
- **With only this key, and no `API_KEY`, the service is read-only for everyone.** Every request then needs it, and nobody can make changes until you set `API_KEY`.

### From another container

| Docker setup | What to do | URL |
|---|---|---|
| Docker Desktop | Nothing | `http://host.docker.internal:9877` |
| Docker Engine on Linux | Download [docker-compose.linux.yml](docker-compose.linux.yml) next to `docker-compose.yml`, then uncomment `COMPOSE_FILE` in `.env` | `http://host.docker.internal:9877` |
| Any | Attach the calling container to the `local-embed` network | `http://local-embed:9877` |

On Docker Engine, the calling container also needs `--add-host host.docker.internal:host-gateway` (`extra_hosts` in Compose). If your bridge address isn't `172.17.0.1`, set `DOCKER_BRIDGE_IP` to the result of:

```bash
docker network inspect bridge -f '{{(index .IPAM.Config 0).Gateway}}'
```

A host firewall such as `ufw` may also need to allow containers to reach the port. The `local-embed` network avoids all of this.

### From another device

Set `BIND_ADDRESS=0.0.0.0` and [an API key](#api-key), and leave `COMPOSE_FILE` commented out, as that address already covers the bridge. Without a key, the service doesn't start, unless you set `API_KEY=open`. Anyone on your network can then use it and delete models. To connect by name rather than IP address, add the name to `ALLOWED_HOSTS`.

---

## Development

Its errors, field names and settings follow [the rules that all of local-ai-kit's tools share](https://github.com/vinnyvinnyvinny/local-ai-kit/blob/main/CONVENTIONS.md).

Needs Node.js 22 and pnpm 9.

```bash
pnpm install
pnpm test
```

Tests that need the real model are skipped unless it is in `~/.local-embed/models`, or the folder named by `EMBED_CACHE_DIR`.

To run your changes in Docker beside an installed copy, on port 9878:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

To check whether a change affects embeddings, compare two running copies on the same machine:

```bash
node scripts/compare-embeddings.mjs http://localhost:9877 http://localhost:9878
```

### Releasing

1. Set the new version in `package.json`, `docker-compose.yml` and the README's download link, and describe it in `CHANGELOG.md`, including whether embeddings change.
2. Once that is on `main` and its checks pass, push a matching tag such as `v1.0.1`.

GitHub then tests the image on Intel/AMD and ARM, and publishes it only if both pass.

---

## Licence

[MIT](LICENSE). The model, [nomic-embed-text-v1.5](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5), is downloaded separately under its own licence (Apache 2.0). The Docker image also contains third-party packages under their own licences; see [the notices](THIRD-PARTY-NOTICES.txt).
