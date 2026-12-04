# Simoouahbi family sign-in setup

This is a separate Cloudflare Worker for GitHub sign-in on the Simoouahbi, NoaOuahbi, and AdamGhaliOuahbi sites. These are separate existing GitHub repositories under their respective owners. Do not deploy it with the repository-root `wrangler.jsonc`; that file belongs to the existing music-sync Worker.

The access rules are:

- `simoouahbi.github.io`: `simoouahbi` only.
- `noaouahbi.github.io` and `adamghaliouahbi.github.io`: `simoouahbi`, `noaouahbi`, or `adamghaliouahbi`.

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
- Permissions: **Workers Scripts: Edit**, **D1: Edit**, and **Workers R2 Storage: Edit**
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

## 4. Create the GitHub OAuth App under the father account

While signed in to GitHub as **Simoouahbi** (not KhadijaDaughter or `simoouahbiGHALINOA`), open **Settings → Developer settings → OAuth Apps → New OAuth App**.

Enter:

- Application name: `Simoouahbi Family Sign-In`
- Homepage URL: `https://simoouahbi.github.io`
- Authorization callback URL: the callback URL from step 3

Register the app. Copy its Client ID into `GITHUB_CLIENT_ID` in `wrangler.jsonc`, and set the exact same callback URL in `GITHUB_CALLBACK_URL`.

Store the Client Secret only as a Cloudflare Worker secret. From this directory, run:

```powershell
wrangler secret put GITHUB_CLIENT_SECRET --config .\wrangler.jsonc
```

Paste the Client Secret only into Wrangler's secure prompt. Never put it in this repository, a GitHub Actions variable, or a chat message. Then deploy again:

```powershell
wrangler deploy --config .\wrangler.jsonc
```

## 5. Point the three Pages builds to the shared Worker

For each GitHub Pages repository, add the repository **Actions variable** `VITE_FAMILY_AUTH_API_URL` with the Worker URL (without a trailing slash):

- `simoouahbi/simoouahbi.github.io`
- `NoaOuahbi/NoaOuahbi.github.io`
- `ADAMGHALIOUAHBI/AdamGhaliOuahbi.github.io`

The Pages workflow reads this variable at build time. The existing `VITE_API_BASE_URL` remains unchanged for the other site APIs.
After the code and variable are in each repository, run its **Deploy GitHub Pages** workflow (or push the changes to its `main` branch).

## 6. Verify

From the Worker directory:

```powershell
node --test .\index.test.mjs
curl.exe -i <WORKER_URL>/healthz
```

Open each `/protectedUSERS_root_path_secure/` page and sign in with the intended GitHub account. A signed-out `/api/auth/me` request returning `401` is normal; after sign-in it should return `200`.
