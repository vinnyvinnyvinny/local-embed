# Changelog

Every entry says whether embeddings change. If they do, regenerate any you have stored.

## 1.8.0

- The model is now downloaded in one exact version, so that every new install makes the same embeddings. It is the version that new installs got until now, and nobody has to download it again.
- **If other devices can connect, the service now needs a key to start.** That is with `BIND_ADDRESS=0.0.0.0`, and the new `docker-compose.yml`. To let anyone who can connect do everything, as before, set `API_KEY=open`.
- Without a key, the log now says so if other devices may be able to connect.
- In [local-ai-kit](https://github.com/vinnyvinnyvinny/local-ai-kit), a main key that was left empty no longer turns off the shared one. Only `open` does.

**Embeddings:** unchanged.

## 1.7.0

- In [local-ai-kit](https://github.com/vinnyvinnyvinny/local-ai-kit), the keys that all the tools share now work here even if this tool has its own. Before, its own replaced them. Outside the kit, nothing changes.

**Embeddings:** unchanged.

## 1.6.0

- `READ_API_KEY` now works without `API_KEY`. Every request then needs it, and nobody can make changes. Before, the service refused to start.

**Embeddings:** unchanged.

## 1.5.0

- An optional read-only key. Set `READ_API_KEY` as well as `API_KEY`, and give it to apps and people who should use the service but not change its models. The browser page works with it, and hides what it can't do. With Docker, download the new `docker-compose.yml`: older ones don't pass it on. `GET /access` says which kind of key was sent.

**Embeddings:** unchanged.

## 1.4.0

- Every error has a fixed `code` as well as a message, listed in [the API reference](API.md#errors).
- For a body that isn't JSON, or an unknown address, `error` now says what went wrong, instead of only "Bad Request" or "Not Found". `message` still has it too.
- Requests that say they are JSON but are empty, such as deletes from some HTTP helpers, are no longer refused for that.

**Embeddings:** unchanged.

## 1.3.0

- An optional API key. Set `API_KEY`, and every request except `GET /health` and the browser page must send it, in the header OpenAI's libraries use. The page asks for it. With Docker, download the new `docker-compose.yml`: older ones don't pass the key on, so the service would stay open.

**Embeddings:** unchanged.

## 1.2.0

- Apps written for OpenAI's embeddings API can use this service, through `POST /v1/embeddings` and `GET /v1/models`. See [the API reference](API.md#post-v1embeddings).
- `EMBED_AUTO_DOWNLOAD=true` downloads the default model at startup. If that fails, it is tried again, less and less often. With Docker, download the new `docker-compose.yml` to use it.
- `GET /health` says whether the default model is downloaded, in `model_ready`.

**Embeddings:** unchanged.

## 1.1.0

- The service now turns off ONNX Runtime's usage reporting to Microsoft itself. In 1.0.0 it was already off, but only because another library happened to do it.

**Embeddings:** unchanged.

## 1.0.0

First public release.

**Embeddings:** the baseline for later versions. They differ slightly from copies built before this release.
