# Cloudflare music sync

The GitHub Pages site remains static at `https://simoouahbi.github.io`. The
shared relay runs separately as a Cloudflare Worker. Use the `workers.dev`
URL printed by a successful deployment in the target Simoouahbi Cloudflare
account; do not reuse a URL from a different Cloudflare account.

The Worker serves the Vite assets and the `/v1/*` music API. A SQLite-backed
Durable Object keeps each room's library metadata, playback state, and live
connections. Only saved audio URLs sync between sites; imported audio files
stay local to the browser. This setup does not require R2.

`MUSIC_ROOMS` is a Durable Object binding, not a D1 binding. Do not add it under
`d1_databases`; its SQLite storage is created by the Durable Object migration.
The separate family-auth Worker uses D1 under the `AUTH_DB` binding.

## One-time Cloudflare setup

Before creating resources or deploying, run `wrangler whoami` and confirm the
account ID is `412129c771d1d128b3aa01c471123005`.

1. In Workers & Pages, keep the project root at the repository root, set the
   build command to `npm run build`, and the deploy command to
   `npx wrangler deploy`.
2. Deploy the project. Wrangler reads `wrangler.jsonc` and provisions the
   `MUSIC_ROOMS` SQLite Durable Object binding.
   The configured `ALLOWED_ORIGINS` lists the GitHub Pages sites allowed to
   connect; add any other exact HTTPS origins there before deploying.
3. Visit the Worker URL followed by `/healthz`. It should return HTTP 200 and
   `{"status":"ok"}`.

Pairing codes are scoped to the relay that created them. The Simoouahbi and
Adam frontends use the shared relay
`https://simoouahbighalinoa-github-io.simoouahbi-483.workers.dev` so they can
read rooms created by the other sites using that relay. This repository's
Worker remains available for a separate local build by setting
`VITE_MUSIC_SYNC_URL`; all sites using a given pairing code must use the same
relay URL. GitHub Pages itself cannot run the relay backend.

If Cloudflare Workers Builds defines an `ALLOWED_ORIGINS` override, set it to
`https://simoouahbi.github.io,https://noaouahbi.github.io,https://adamghaliouahbi.github.io`.
Do not set it to the Worker name; the Worker rejects requests whose `Origin`
is not in this list.

## Usage limits

Workers and Durable Objects have usage limits. Check Cloudflare's current
[Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
and [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/).

## Pairing

Open the music library on the source site, choose **Create a private code**, and
approve the sharing prompt. On each other site, paste that code and choose
**Connect this site**. Wait until the status says **Private pairing ·
connected**. Saved audio URLs sync to the room. Imported audio files stay
local to each browser and are not uploaded or shared. Public playlist items are
not copied.

Treat pairing codes as private bearer credentials: anyone with a code can view,
listen to, or remove that room's shared tracks.

## Local checks

```sh
npm --prefix api/music-sync test
```
