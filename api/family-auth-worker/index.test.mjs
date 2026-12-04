import assert from 'node:assert/strict';
import test from 'node:test';
import { handleRequest, isAllowedGitHubLogin } from './index.mjs';

const parentPage = 'https://simoouahbi.github.io/protectedUSERS_root_path_secure/';
const noaPage = 'https://noaouahbi.github.io/protectedUSERS_root_path_secure/';
const adamPage = 'https://adamghaliouahbi.github.io/protectedUSERS_root_path_secure/';

class FakeD1 {
  statements = [];
  returnUrl = null;

  prepare(query) {
    const statement = {
      bind: (...values) => {
        statement.values = values;
        return statement;
      },
      run: async () => {
        this.statements.push({ query, values: statement.values ?? [] });
        if (query.includes('INSERT INTO oauth_states')) this.returnUrl = statement.values[1];
        return { success: true };
      },
      first: async () => {
        if (query.includes('SELECT return_url FROM oauth_states')) {
          return this.returnUrl ? { return_url: this.returnUrl } : null;
        }
        if (query.includes('SELECT id FROM protected_users')) return { id: 'user-1' };
        if (query.includes('FROM protected_user_sessions s')) {
          return {
            expires_at: Date.now() + 60_000,
            id: 'user-1',
            github_id: '12345',
            username: 'NoaOuahbi',
            display_name: 'Noa Ouahbi',
            email: null,
            avatar_url: null,
            profile_url: 'https://github.com/NoaOuahbi',
            created_at: '2026-12-01T00:00:00.000Z',
            last_login_at: '2026-12-02T00:00:00.000Z',
          };
        }
        return { ok: 1 };
      },
    };
    return statement;
  }
}

function makeEnv(overrides = {}) {
  return {
    AUTH_DB: new FakeD1(),
    FRONTEND_URL: 'https://simoouahbi.github.io',
    GITHUB_CLIENT_ID: 'test-client-id',
    GITHUB_CLIENT_SECRET: 'test-client-secret',
    GITHUB_CALLBACK_URL: 'https://simoouahbi-family-auth.example.workers.dev/auth/github/callback',
    ...overrides,
  };
}

test('parent login is parent-only while child sites accept all three family accounts', () => {
  assert.equal(isAllowedGitHubLogin('SimoOuahbi', parentPage), true);
  assert.equal(isAllowedGitHubLogin('NoaOuahbi', parentPage), false);
  assert.equal(isAllowedGitHubLogin('ADAMGHALIOUAHBI', parentPage), false);
  for (const page of [noaPage, adamPage]) {
    assert.equal(isAllowedGitHubLogin('simoouahbi', page), true);
    assert.equal(isAllowedGitHubLogin('NoaOuahbi', page), true);
    assert.equal(isAllowedGitHubLogin('ADAMGHALIOUAHBI', page), true);
  }
  assert.equal(isAllowedGitHubLogin('unrelated-account', noaPage), false);
});

test('OAuth start saves the requested child return URL and sets a secure state cookie', async () => {
  const env = makeEnv();
  const response = await handleRequest(
    new Request(`https://auth.example.workers.dev/auth/github?return_to=${encodeURIComponent(noaPage)}`),
    env,
  );
  const location = new URL(response.headers.get('Location'));
  const cookie = response.headers.get('Set-Cookie') ?? '';
  const insert = env.AUTH_DB.statements.find(({ query }) => query.includes('INSERT INTO oauth_states'));

  assert.equal(response.status, 302);
  assert.equal(location.origin, 'https://github.com');
  assert.equal(location.pathname, '/login/oauth/authorize');
  assert.equal(location.searchParams.get('client_id'), 'test-client-id');
  assert.equal(insert.values[1], noaPage);
  assert.match(insert.values[0], /^[a-f0-9]{64}$/);
  assert.match(cookie, /^simo_family_oauth_state=[A-Za-z0-9_-]+;/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /; Secure/);
  assert.doesNotMatch(cookie, /Domain=/i);
});

test('unsafe return URLs fall back to the father site', async () => {
  const env = makeEnv();
  await handleRequest(
    new Request('https://auth.example.workers.dev/auth/github?return_to=https%3A%2F%2Fevil.example'),
    env,
  );
  const insert = env.AUTH_DB.statements.find(({ query }) => query.includes('INSERT INTO oauth_states'));

  assert.equal(insert.values[1], parentPage);
});

test('OAuth denial returns to the originating child site, not the father site', async () => {
  const env = makeEnv();
  const start = await handleRequest(new Request(
    `https://auth.example.workers.dev/auth/github?return_to=${encodeURIComponent(adamPage)}`,
  ), env);
  const state = new URL(start.headers.get('Location')).searchParams.get('state');
  const callback = await handleRequest(new Request(
    `https://auth.example.workers.dev/auth/github/callback?error=access_denied&state=${state}`,
    { headers: { Cookie: `simo_family_oauth_state=${state}` } },
  ), env);
  const location = new URL(callback.headers.get('Location'));

  assert.equal(callback.status, 302);
  assert.equal(location.origin, 'https://adamghaliouahbi.github.io');
  assert.equal(location.pathname, '/protectedUSERS_root_path_secure/');
  assert.equal(location.searchParams.get('auth'), 'access_denied');
  assert.equal(env.AUTH_DB.statements.some(({ query }) => query.includes('INSERT INTO protected_users')), false);
});

test('a child can sign in as a sibling and the session response is credentialed', async (context) => {
  const env = makeEnv();
  const start = await handleRequest(new Request(
    `https://auth.example.workers.dev/auth/github?return_to=${encodeURIComponent(adamPage)}`,
  ), env);
  const state = new URL(start.headers.get('Location')).searchParams.get('state');
  const originalFetch = globalThis.fetch;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async (input) => {
    if (String(input) === 'https://github.com/login/oauth/access_token') {
      return Response.json({ access_token: 'temporary-test-access-token' });
    }
    assert.equal(String(input), 'https://api.github.com/user');
    return Response.json({
      id: 12345,
      login: 'NoaOuahbi',
      name: 'Noa Ouahbi',
      html_url: 'https://github.com/NoaOuahbi',
    });
  };

  const callback = await handleRequest(new Request(
    `https://auth.example.workers.dev/auth/github/callback?code=one-time-code&state=${state}`,
    { headers: { Cookie: `simo_family_oauth_state=${state}` } },
  ), env);
  const location = new URL(callback.headers.get('Location'));
  const cookies = callback.headers.get('Set-Cookie') ?? '';
  const sessionToken = cookies.match(/simo_family_session=([^;,]+)/)?.[1];

  assert.equal(callback.status, 302);
  assert.equal(location.origin, 'https://adamghaliouahbi.github.io');
  assert.equal(location.pathname, '/protectedUSERS_root_path_secure/');
  assert.ok(sessionToken);
  assert.match(cookies, /SameSite=None/);
  assert.match(cookies, /; Secure/);
  assert.doesNotMatch(cookies, /Domain=/i);
  assert.equal(JSON.stringify(env.AUTH_DB.statements).includes('temporary-test-access-token'), false);

  const meResponse = await handleRequest(new Request('https://auth.example.workers.dev/api/auth/me', {
    headers: {
      Cookie: `simo_family_session=${sessionToken}`,
      Origin: 'https://adamghaliouahbi.github.io',
    },
  }), env);
  assert.equal(meResponse.status, 200);
  assert.equal(meResponse.headers.get('Access-Control-Allow-Credentials'), 'true');
  assert.deepEqual((await meResponse.json()).user, {
    id: 'user-1',
    githubId: '12345',
    username: 'NoaOuahbi',
    displayName: 'Noa Ouahbi',
    email: null,
    avatarUrl: null,
    profileUrl: 'https://github.com/NoaOuahbi',
    createdAt: '2026-12-01T00:00:00.000Z',
    lastLoginAt: '2026-12-02T00:00:00.000Z',
  });
});

test('CORS allows all three family sites and rejects unrelated origins', async () => {
  const env = makeEnv();
  for (const origin of [
    'https://simoouahbi.github.io',
    'https://noaouahbi.github.io',
    'https://adamghaliouahbi.github.io',
  ]) {
    const response = await handleRequest(new Request('https://auth.example.workers.dev/api/auth/me', {
      method: 'OPTIONS',
      headers: { Origin: origin },
    }), env);
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
    assert.equal(response.headers.get('Access-Control-Allow-Credentials'), 'true');
  }
  const rejected = await handleRequest(new Request('https://auth.example.workers.dev/api/auth/me', {
    method: 'OPTIONS',
    headers: { Origin: 'https://evil.example' },
  }), env);
  assert.equal(rejected.status, 403);
  assert.equal(rejected.headers.get('Access-Control-Allow-Origin'), null);
});

test('health endpoint checks the D1 binding', async () => {
  const response = await handleRequest(
    new Request('https://auth.example.workers.dev/healthz'),
    makeEnv(),
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok', databaseProvider: 'cloudflare-d1' });
});
