# Talkbikes

Talkbikes is an AI mobility assistant that uses GBFS data to answer questions about bike, scooter and car sharing in a given area.

## Prelude

This project will not be actively developed by me (or whatever ai agent I use). I will work on stuff from time to time but don't expect much if it gets quiet around here.
I will not deploy this anywhere since i don't own any spare gpus for selfhosted LLM models or want to pay for any ai provider.

### Bigger deployment problem
Right now im using Openstreetmap Nominatim API for geocoding which effectivly stops me being able to deploy this anyway as that would most likely exceed 1req/s which would violate it's usage policy.

## Contributing

If you're interested in contributing to Talkbikes you can open a issue and explain what problem you encountered or feature you'd like to see. Im not accepting any pull requests at the moment.

## Local development

Requirements: Node (see `.nvmrc`), pnpm, Docker, and a supported LLM provider (see below).

```sh
pnpm install
pnpm --filter @talkbikes/shared build   # backend and frontend import the built package
docker compose up -d
pnpm dev                                # backend on :3000, frontend on :4200
```

After changing anything in `packages/shared/src`, rebuild it with `pnpm --filter @talkbikes/shared build`. If the
frontend dev server still uses the old version, restart it.

### Redis

The backend caches GBFS feeds, the systems list, the coverage index and geocoding results in Redis at
`redis://localhost:6379`. To use another instance, set `REDIS_URL` in `backend/.env`, e.g.
`REDIS_URL=redis://user:password@host:6379`. Without Redis the backend still answers, but every cache access waits for a 5 s timeout,
so requests get very slow.

### LLM providers

The user picks the LLM provider in the UI.

- **Ollama** (default): needs a local Ollama with the `gemma4:e2b` model (`ollama pull gemma4:e2b`).
  - Other models obviously work too
- **Cloudflare Workers AI**: set `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` in `backend/.env` (see
  `backend/.env.example`).
