# Shared repository sign-in and follow service

This Cloudflare Worker provides GitHub sign-in and the shared follow-request service for the separate GitHub Pages repositories below. Do not deploy it with the repository-root `wrangler.jsonc`; that file belongs to the existing music-sync Worker.

Each site origin is mapped to its repository owner's GitHub account. Sign-in permissions are site-specific: Simo's site is private to `simoouahbi`, while Noa's and Adam's sites allow those three family accounts. Other listed sites retain the existing registered-owner sign-in policy. Follow requests always target the owner mapped to the request's `Origin`, and only that owner can accept or decline a request.

| Site | Owner | Allowed sign-ins |
| --- | --- | --- |
| `https://simoouahbighalinoa.github.io/0661619230.github.io/` | `simoouahbiGHALINOA` | All registered owners |
| `ADALIGO.github.io` | `ADALIGO` | All registered owners |
| `adamghaliouahbi.github.io` | `ADAMGHALIOUAHBI` | `simoouahbi`, `NoaOuahbi`, `ADAMGHALIOUAHBI` |
| `brandysocialsae.github.io` | `brandysocialsae` | All registered owners |
| `KhadijaChahmoud.github.io` | `KhadijaChahmoud` | All registered owners |
| `KhadijaDaughter.github.io` | `KhadijaDaughter` | All registered owners |
| `KhadijaSon.github.io` | `khadijaSon` | All registered owners |
| `Marociasong.github.io` | `Marociasong` | All registered owners |
| `noaouahbi.github.io` | `NoaOuahbi` | `simoouahbi`, `NoaOuahbi`, `ADAMGHALIOUAHBI` |
| `simoouahbi.github.io` | `simoouahbi` | `simoouahbi` only |
| `simoouahbiGHALINOA.github.io` | `simoouahbiGHALINOA` | All registered owners |

The social API is:

- `GET /api/social/overview` returns the current site's public followers/following lists and, for the signed-in owner, pending requests.
- `POST /api/social/requests` sends a request to the owner associated with the caller's exact site origin.
- `POST /api/social/requests/{id}/respond` accepts or declines a request; only the target site owner may respond.
- `DELETE /api/social/follow` cancels the caller's pending request or removes an accepted follow.

The frontend must send `credentials: 'include'`. Requests only create a one-way follow when accepted; the owner can follow back separately.
The owner-only inbox is available in both the site's follow widget and the protected account area. It refreshes while visible every 30 seconds; this is not a browser push notification. Both frontends use this Worker so the same owner session can review requests across registered site subdomains.

## 1. Sign in to the correct Cloudflare account

In a terminal, run:

```powershell
wrangler whoami
```

Confirm the account ID is `412129c771d1d128b3aa01c471123005`. The current local Wrangler login may show a different Simo account; do not create or deploy resources until the ID matches. If it does not match, run `wrangler logout`, then `wrangler login` and authenticate to the account that owns the `simoouahbi-github-io` Workers Build. Run `wrangler whoami` again before proceeding. The separate Worker config pins the build-log account ID so it cannot deploy into Khadija's account or the unrelated `simoouahbiGHALINOA` project.

### Optional 30-day API token for Wrangler

Workers Builds uses its own Cloudflare connection; this API token is only needed for local Wrangler commands. In Cloudflare, open **My Profile → API Tokens → Create Token → Custom token** and configure:

- Name: `simoouahbi-family-deploy-30d`
- Expiration: **30 days**
- Policy: **Allow**, **Account**, select only the account with ID `412129c771d1d128b3aa01c471123005`
- Permissions: **Workers Scripts: Edit** and **D1: Edit**. This service does not use R2.
- Do not select all accounts. Leave IP filtering unrestricted unless you know the fixed public IP from which Wrangler will run.

The Cloudflare token UI scopes these permissions to the selected account, not to one Worker. Store the token in a password manager and supply it only to Wrangler; never put it in Git, a Pages variable, or chat. If Wrangler reports an access error, confirm `wrangler whoami` and the selected account before changing permissions.

If a token has already been pasted into a chat, revoke it in **My Profile → API Tokens** and create a fresh token before continuing.

## 2. Create the D1 database

From the workspace root, explicitly target Simo's Cloudflare account:

```powershell
$env:CLOUDFLARE_ACCOUNT_ID = '412129c771d1d128b3aa01c471123005'
wrangler d1 create simoouahbi-family-auth --location weur
Remove-Item Env:\CLOUDFLARE_ACCOUNT_ID
```

Copy the returned database ID into `wrangler.jsonc`, replacing `REPLACE_WITH_D1_DATABASE_ID`. Apply the schema:

```powershell
Set-Location .\simoouahbi.github.io\api\family-auth-worker
wrangler d1 migrations apply simoouahbi-family-auth --remote --config .\wrangler.jsonc
```

## 3. Deploy once to obtain the Worker URL

The first deployment can run without OAuth credentials; sign-in endpoints remain unavailable until step 4, while `/healthz` is available for verification.

```powershell
wrangler deploy --config .\wrangler.jsonc
```

Copy the resulting `workers.dev` URL. The callback URL is:

```text
<WORKER_URL>/auth/github/callback
```

## 4. GitHub OAuth app

The shared OAuth app is registered under **Simoouahbi**. Its public Client ID and callback URL are already set in `wrangler.jsonc`; its Client Secret remains stored as a Cloudflare Worker secret. It authenticates the ten unique owners listed above. Do not create another OAuth app or put the Client Secret in this repository.

## 5. Point the Pages builds to the shared Worker

The protected-users frontends default to the shared Worker URL, so `VITE_FAMILY_AUTH_API_URL` is optional. If an override is needed, set it to the Worker URL without a trailing slash. The existing `VITE_API_BASE_URL` remains unchanged for the other site APIs. The `0661619230.github.io` project site is hosted under the `simoouahbighalinoa.github.io` origin and returns to that project path after sign-in.

## 6. Apply and verify

From the Worker directory:

```powershell
wrangler d1 migrations apply simoouahbi-family-auth --remote --config .\wrangler.jsonc
node --test .\index.test.mjs
curl.exe -i <WORKER_URL>/healthz
```

The follow tables are added by migration `0002_social_follows.sql`. A signed-out `/api/auth/me` request returning `401` is normal; after sign-in it should return `200`. The Pages deployment in each listed repository must include the follow widget before that site exposes the feature.
