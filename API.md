# Local Embedding Service — API Reference

Base URL: `http://localhost:9877`  
From another Docker container: `http://host.docker.internal:9877`

Requests with an unrecognised `Host`, or from a web page on another site, get `403`. See "Network access" in the README.

If the service has a key, send it with every request except `GET /` and `GET /health`, as `Authorization: Bearer YOUR_KEY`. Otherwise the answer is `401`. That is its `API_KEY`. Its `READ_API_KEY`, if it has one, works too, except for downloading and deleting models, which answer `403` with the code `read_only_key`.

---

## Errors

Errors are JSON, with a message for people in `error` and a fixed name for programs in `code`. Under `/v1` they have [OpenAI's shape](#post-v1embeddings).

```json
{ "error": "Unknown model: other", "code": "unknown_model" }
```

| Status | `code` |
|--------|--------|
| `400` | `missing_input`, `invalid_parameter`, `unknown_model`, `unsupported_dimensions`, `too_many_texts`, `text_too_long`, `invalid_request` |
| `401` | `invalid_api_key` |
| `403` | `forbidden`, `read_only_key` |
| `404` | `unknown_model`, `model_not_downloaded`, `not_found` |
| `409` | `download_in_progress` |
| `413` | `invalid_request` |
| `500` | `model_load_failed`, `embedding_failed`, `internal_error` |
| `503` | `model_not_downloaded` |

---

## Workflow

Models must be downloaded before use. On first run:

1. `GET /models` — check what's available and whether it's downloaded
2. `POST /models/nomic-embed-text-v1.5/pull` — download the model (~138 MB)
3. Poll `GET /models` until `downloading` is `false`, then check `download_error`
4. `POST /embed` — generate embeddings

---

## Endpoints

### GET /access

```json
{ "access": "read_only" }
```

`read_only` if the request was sent with the `READ_API_KEY`, and `read_write` if it can also make changes, including when the service has no key.

### GET /health

Returns service and model status.

```json
{
  "status": "ok",
  "version": "1.7.0",
  "model": "nomic-embed-text-v1.5",
  "model_loaded": true,
  "model_ready": true
}
```

`model_loaded: false` means the model isn't in memory. If it is downloaded, it loads on the first embed request; `GET /models` shows whether it is. `model` is `null` until then.

`model_ready` says whether the default model is downloaded, so an app can wait for it. With `EMBED_AUTO_DOWNLOAD=true` that happens by itself. `status` is `ok` either way.

---

### GET /models

Lists all available models.

```json
[
  {
    "name": "nomic-embed-text-v1.5",
    "xenova_id": "nomic-ai/nomic-embed-text-v1.5",
    "size_mb": 138,
    "max_tokens": 4000,
    "dimensions": 768,
    "matryoshka_dimensions": [64, 128, 256, 512, 768],
    "downloaded": true,
    "downloading": false,
    "download_error": null,
    "is_default": true
  }
]
```

---

### POST /models/:name/pull

Start downloading a model (fire-and-forget — returns immediately).

```
POST /models/nomic-embed-text-v1.5/pull
```

Response `202`:
```json
{ "status": "accepted", "model": "nomic-embed-text-v1.5" }
```

Errors:
- `404` — unknown model name
- `409` — download already in progress

Poll `GET /models` until `downloading` is `false`. The download worked if `downloaded` is `true` and `download_error` is `null`; otherwise `download_error` says what went wrong. A download that receives no data for 60 seconds is stopped and reported as failed. Call this again to retry: files that already arrived are kept.

If a complete model won't load, calling this replaces it with a fresh copy, and keeps the old one if that fails.

---

### DELETE /models/:name

Delete a downloaded model from disk, or clear up after a partial download. Returns `404` if there is nothing to delete, and `409` while a download is running.

```
DELETE /models/nomic-embed-text-v1.5
```

Response `200`:
```json
{ "status": "deleted", "model": "nomic-embed-text-v1.5" }
```

---

### POST /embed

Generate embeddings for one or more texts.

**Request:**
```json
{
  "text": "The quick brown fox",
  "task": "search_document",
  "dimensions": 768,
  "model": "nomic-embed-text-v1.5"
}
```

| Field | Type | Required | Default | Notes |
|-------|------|----------|---------|-------|
| `text` | string or string[] | yes | — | Single string or array for batch |
| `task` | string | no | `search_document` | See task types below |
| `dimensions` | number | no | `768` | Must be in `[64, 128, 256, 512, 768]` |
| `model` | string | no | `nomic-embed-text-v1.5` | Currently the only available model |

**Task types:**
- `search_document` — for passages/documents you want to retrieve (default)
- `search_query` — for the query you're searching with
- `classification` — for classification tasks
- `clustering` — for clustering tasks

Use matching tasks: embed documents with `search_document`, embed queries with `search_query`.

**Response `200`:**
```json
{
  "embeddings": [[0.0231, -0.1452, ...]],
  "model": "nomic-embed-text-v1.5",
  "dimensions": 768,
  "count": 1
}
```

`embeddings` is always an array of arrays, even for a single input. Vectors are L2-normalised.

**Batch input:**
```json
{ "text": ["first document", "second document", "third document"] }
```

Default batch limit: 512 texts per request.

Default text limit: 4000 tokens each (`EMBED_MAX_TOKENS`). If any text is longer, the whole request is refused with `400`.

Texts are embedded one at a time, so a text gets the same vector whether it is sent alone or in a batch.

**Errors:**
- `400` — missing/invalid `text`, unknown `model`, unsupported `dimensions`, invalid `task`, batch too large, text over the token limit
- `503` with `model_not_downloaded: true` — model not yet downloaded; call `POST /models/:name/pull` first
- `413` — request body over 1 MB; send fewer texts at a time
- `500` — model load timeout or inference error

---

### POST /embed/batch

Alias for `POST /embed` with array input, using `texts` (plural) instead of `text`.

```json
{
  "texts": ["first", "second", "third"],
  "task": "search_document",
  "dimensions": 768
}
```

Response shape is identical to `/embed`. Unlike `/embed`, it accepts empty texts and an empty list.

---

### POST /v1/embeddings

Accepts the same request as OpenAI's embeddings API, for apps and libraries written for it. Set their base URL to `http://localhost:9877/v1`. They may insist on an API key: any will do, unless the service has an `API_KEY`.

```python
from openai import OpenAI

client = OpenAI(base_url="http://localhost:9877/v1", api_key="unused")
response = client.embeddings.create(
    model="nomic-embed-text-v1.5",
    input="How do I reset my password?",
    extra_body={"task": "search_query"},
)
vector = response.data[0].embedding
```

| Field | Notes |
|-------|-------|
| `input` | A string or array of strings, none empty. The limits are the same as for `/embed`. OpenAI's token numbers are refused |
| `model` | A name from `GET /models`. Names starting with `text-embedding-` mean the default model |
| `dimensions` | `64`, `128`, `256`, `512` or `768` (default) |
| `encoding_format` | `float` (default) or `base64` |
| `task` | Not part of OpenAI's API. A task type from `/embed`; `search_document` if left out. Use `search_query` for the query side of a search. In OpenAI's Python library, pass it in `extra_body` |
| `user` | Ignored |

If an app can't send `task`, its queries are embedded as documents. Searches still work, but may be less accurate.

LangChain's `OpenAIEmbeddings` sends token numbers unless you set `check_embedding_ctx_length=False`. It also sends up to 1000 texts at a time, so set `chunk_size` to 512 or less.

Response `200`:

```json
{
  "object": "list",
  "data": [{ "object": "embedding", "index": 0, "embedding": [0.0231, -0.1452, ...] }],
  "model": "nomic-embed-text-v1.5",
  "usage": { "prompt_tokens": 12, "total_tokens": 12 }
}
```

Under `/v1`, errors have OpenAI's shape:

```json
{ "error": { "message": "Unknown model: other. Choose from: nomic-embed-text-v1.5", "type": "invalid_request_error", "param": null, "code": "unknown_model" } }
```

| Status | `code` |
|--------|--------|
| `400` | `missing_input`, `invalid_parameter`, `tokens_not_supported`, `unsupported_dimensions`, `too_many_texts`, `text_too_long`, `invalid_request` |
| `403` | `forbidden` |
| `404` | `unknown_model` |
| `413` | `invalid_request` |
| `500` | `model_load_failed`, `embedding_failed`, `internal_error` |
| `503` | `model_not_downloaded` |

### GET /v1/models

Lists the models in OpenAI's format. `GET /models` says more, including whether each is downloaded.

---

## Cosine similarity

Vectors are L2-normalised, so cosine similarity = dot product:

```python
import numpy as np
def cosine_similarity(a, b):
    return float(np.dot(a, b))  # vectors already unit-length
```

```js
function cosineSimilarity(a, b) {
  return a.reduce((sum, v, i) => sum + v * b[i], 0);
}
```

---

## Matryoshka dimensions

The model supports truncated embeddings via Matryoshka Representation Learning. Smaller dimensions are faster to store and compare, with a small accuracy trade-off:

| Dimensions | Use case |
|------------|----------|
| 768 | Full quality (default) |
| 512 | Good quality, 33% smaller |
| 256 | Moderate quality |
| 128 | Fast/cheap, lower accuracy |
| 64 | Minimal storage |

Always use the same dimension value when comparing embeddings.
