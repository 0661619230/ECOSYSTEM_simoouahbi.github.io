# Simoouahbi portfolio API

The optional API supports GitHub sign-in and profile-click counting. It is not
configured by default; the static portfolio works without deploying it.

For local development, copy `api/.env.example` to `api/.env`, provide your own
OAuth and database settings, and keep `ALLOWED_GITHUB_LOGINS` set to the
`simoouahbi` GitHub account only. The API denies sign-in if that allowlist is
empty or does not include the account. Then run:

```sh
npm --prefix api install
npm --prefix api run dev
```

Never commit `api/.env` or production credentials. Apply the same
`ALLOWED_GITHUB_LOGINS=simoouahbi` setting to the production API environment.
