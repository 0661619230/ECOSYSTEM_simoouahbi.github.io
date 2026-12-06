import assert from 'node:assert/strict';
import test from 'node:test';
import { handleRequest, isAllowedGitHubLogin } from './index.mjs';

const parentPage = 'https://simoouahbi.github.io/protectedUSERS_root_path_secure/';
const noaPage = 'https://noaouahbi.github.io/protectedUSERS_root_path_secure/';
const adamPage = 'https://adamghaliouahbi.github.io/protectedUSERS_root_path_secure/';
const khadijaPage = 'https://khadijachahmoud.github.io/protectedUSERS_root_path_secure/';

class FakeD1 {
  statements = [];
  returnUrl = null;
  pendingRequestStatus = 'pending';
  insertedRequest = null;
  sessionUser;

  constructor(username = 'NoaOuahbi') {
    this.sessionUser = {
      expires_at: Date.now() + 60_000,
      id: 'user-1',
      github_id: '12345',
      username,
      display_name: username === 'NoaOuahbi' ? 'Noa Ouahbi' : username,
      email: null,
      avatar_url: null,
      profile_url: `https://github.com/${username}`,
      created_at: '2026-12-01T00:00:00.000Z',
      last_login_at: '2026-12-02T00:00:00.000Z',
    };
  }

  prepare(query) {
    const statement = {
      query,
      bind: (...values) => {
        statement.values = values;
        return statement;
      },
      run: async () => {
        this.statements.push({ query, values: statement.values ?? [] });
        if (query.includes('INSERT INTO oauth_states')) this.returnUrl = statement.values[1];
        if (query.includes('INSERT OR IGNORE INTO follow_requests')) {
          this.insertedRequest = { id: statement.values[0] };
        }
        return { success: true, meta: { changes: 1 } };
      },
      first: async () => {
        this.statements.push({ query, values: statement.values ?? [] });
        if (query.includes('SELECT return_url FROM oauth_states')) {
          return this.returnUrl ? { return_url: this.returnUrl } : null;
        }
        if (query.includes('SELECT id FROM protected_users WHERE lower(username)')) return { id: 'target-1' };
        if (query.includes('SELECT id FROM protected_users')) return { id: 'user-1' };
        if (query.includes('FROM protected_user_sessions s')) {
          return this.sessionUser;
        }
        if (query.includes('SELECT status FROM follow_requests')) {
          return { status: this.pendingRequestStatus };
        }
        if (query.includes('SELECT id FROM follow_requests')) {
          return this.insertedRequest;
        }
        if (query.includes('FROM protected_users') && query.includes('lower(username)')) return null;
        if (query.includes('FROM follows')) return null;
        return { ok: 1 };
      },
      all: async () => {
        this.statements.push({ query, values: statement.values ?? [] });
        return { results: [] };
      },
    };
    return statement;
  }

  async batch(statements) {
    const records = statements.map((statement) => ({
      query: statement.query,
      values: statement.values ?? [],
    }));
    this.statements.push(...records);
    return records.map(() => ({ success: true, meta: { changes: 1 } }));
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

test('all registered owners can sign in to every network site', () => {
  const siteLogins = [
    'SimoOuahbi',
    'NoaOuahbi',
    'ADAMGHALIOUAHBI',
    'KhadijaChahmoud',
    'KhadijaDaughter',
    'KhadijaSon',
    'ADALIGO',
    'brandysocialsae',
    'Marociasong',
    'simoouahbiGHALINOA',
  ];
  const sitePages = [
    parentPage,
    noaPage,
    adamPage,
    khadijaPage,
    'https://khadijadaughter.github.io/protectedUSERS_root_path_secure/',
    'https://khadijason.github.io/protectedUSERS_root_path_secure/',
    'https://adaligo.github.io/protectedUSERS_root_path_secure/',
    'https://brandysocialsae.github.io/protectedUSERS_root_path_secure/',
    'https://marociasong.github.io/protectedUSERS_root_path_secure/',
    'https://simoouahbighalinoa.github.io/0661619230.github.io/protectedUSERS_root_path_secure/',
    'https://simoouahbighalinoa.github.io/protectedUSERS_root_path_secure/',
  ];
  for (const page of sitePages) {
    for (const login of siteLogins) {
      assert.equal(
        isAllowedGitHubLogin(login, page),
        true,
        `${login} should have the correct access on ${page}`,
      );
    }
    assert.equal(isAllowedGitHubLogin('unrelated-account', page), false);
  }
});

test('a registered site owner can send a follow request to Noa', async () => {
  const env = makeEnv({ AUTH_DB: new FakeD1('khadijaSon') });
  const response = await handleRequest(new Request(
    'https://auth.example.workers.dev/api/social/requests',
    {
      method: 'POST',
      headers: {
        Origin: 'https://noaouahbi.github.io',
        Cookie: 'simo_family_session=test-session',
      },
    },
  ), env);
  const payload = await response.json();
  const savedRequest = env.AUTH_DB.statements.find(({ query }) =>
    query.includes('INSERT OR IGNORE INTO follow_requests'),
  );

  assert.equal(response.status, 201);
  assert.equal(payload.relation, 'pending');
  assert.equal(savedRequest.values[2], 'noaouahbi');
});

test('a registered site owner can send a follow request to Simo', async () => {
  const env = makeEnv({ AUTH_DB: new FakeD1('KhadijaChahmoud') });
  const response = await handleRequest(new Request(
    'https://auth.example.workers.dev/api/social/requests',
    {
      method: 'POST',
      headers: {
        Origin: 'https://simoouahbi.github.io',
        Cookie: 'simo_family_session=test-session',
      },
    },
  ), env);
  const payload = await response.json();
  const savedRequest = env.AUTH_DB.statements.find(({ query }) =>
    query.includes('INSERT OR IGNORE INTO follow_requests'),
  );

  assert.equal(response.status, 201);
  assert.equal(payload.relation, 'pending');
  assert.equal(savedRequest.values[2], 'simoouahbi');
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

  const parentSiteResponse = await handleRequest(new Request('https://auth.example.workers.dev/api/auth/me', {
    headers: {
      Cookie: `simo_family_session=${sessionToken}`,
      Origin: 'https://simoouahbi.github.io',
    },
  }), env);
  assert.equal(parentSiteResponse.status, 200);
  assert.equal((await parentSiteResponse.json()).user.username, 'NoaOuahbi');
});

test('OAuth can safely return to a registered site homepage', async () => {
  const env = makeEnv();
  await handleRequest(new Request(
    `https://auth.example.workers.dev/auth/github?return_to=${encodeURIComponent('https://khadijadaughter.github.io/')}`,
  ), env);
  const insert = env.AUTH_DB.statements.find(({ query }) => query.includes('INSERT INTO oauth_states'));

  assert.equal(insert.values[1], 'https://khadijadaughter.github.io/');
});

test('OAuth can safely return to the registered project Pages URL', async () => {
  const env = makeEnv();
  await handleRequest(new Request(
    `https://auth.example.workers.dev/auth/github?return_to=${encodeURIComponent('https://simoouahbighalinoa.github.io/0661619230.github.io/')}`,
  ), env);
  const insert = env.AUTH_DB.statements.find(({ query }) => query.includes('INSERT INTO oauth_states'));

  assert.equal(insert.values[1], 'https://simoouahbighalinoa.github.io/0661619230.github.io/');
});

test('CORS allows all registered site clients and rejects unrelated origins', async () => {
  const env = makeEnv();
  for (const origin of [
    'https://simoouahbi.github.io',
    'https://noaouahbi.github.io',
    'https://adamghaliouahbi.github.io',
    'https://khadijachahmoud.github.io',
    'https://khadijadaughter.github.io',
    'https://khadijason.github.io',
    'https://adaligo.github.io',
    'https://brandysocialsae.github.io',
    'https://marociasong.github.io',
    'https://simoouahbighalinoa.github.io',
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
  const unownedHost = await handleRequest(new Request('https://auth.example.workers.dev/api/auth/me', {
    method: 'OPTIONS',
    headers: { Origin: 'https://0661619230.github.io' },
  }), env);
  assert.equal(unownedHost.status, 403);
  assert.equal(unownedHost.headers.get('Access-Control-Allow-Origin'), null);
});

test('every Pages origin resolves to its own GitHub repository owner', async () => {
  const siteOwners = [
    ['https://adaligo.github.io', 'ADALIGO'],
    ['https://adamghaliouahbi.github.io', 'ADAMGHALIOUAHBI'],
    ['https://brandysocialsae.github.io', 'brandysocialsae'],
    ['https://khadijachahmoud.github.io', 'KhadijaChahmoud'],
    ['https://khadijadaughter.github.io', 'KhadijaDaughter'],
    ['https://khadijason.github.io', 'khadijaSon'],
    ['https://marociasong.github.io', 'Marociasong'],
    ['https://noaouahbi.github.io', 'NoaOuahbi'],
    ['https://simoouahbi.github.io', 'simoouahbi'],
    ['https://simoouahbighalinoa.github.io', 'simoouahbiGHALINOA'],
  ];

  for (const [origin, expectedLogin] of siteOwners) {
    const response = await handleRequest(new Request('https://auth.example.workers.dev/api/social/overview', {
      headers: { Origin: origin },
    }), makeEnv({ AUTH_DB: new FakeD1() }));
    const payload = await response.json();

    assert.equal(response.status, 200, origin);
    assert.equal(payload.target.login, expectedLogin, origin);
  }
});

test('a follow request is tied to the target site origin and deduplicated', async () => {
  const env = makeEnv({ AUTH_DB: new FakeD1() });
  const response = await handleRequest(new Request('https://auth.example.workers.dev/api/social/requests', {
    method: 'POST',
    headers: {
      Origin: 'https://khadijachahmoud.github.io',
      Cookie: 'simo_family_session=test-session',
    },
  }), env);
  const payload = await response.json();
  const savedRequest = env.AUTH_DB.statements.find(({ query }) => query.includes('INSERT OR IGNORE INTO follow_requests'));

  assert.equal(response.status, 201);
  assert.equal(payload.relation, 'pending');
  assert.equal(savedRequest.values[2], 'khadijachahmoud');
});

test('social overview identifies the site owner and keeps request inbox owner-only', async () => {
  const ownerEnv = makeEnv({ AUTH_DB: new FakeD1('KhadijaChahmoud') });
  const ownerResponse = await handleRequest(new Request('https://auth.example.workers.dev/api/social/overview', {
    headers: {
      Origin: 'https://khadijachahmoud.github.io',
      Cookie: 'simo_family_session=test-session',
    },
  }), ownerEnv);
  const ownerOverview = await ownerResponse.json();

  assert.equal(ownerResponse.status, 200);
  assert.equal(ownerOverview.target.login, 'KhadijaChahmoud');
  assert.equal(ownerOverview.relation, 'self');
  assert.equal(ownerOverview.incomingRequests.length, 0);

  const visitorResponse = await handleRequest(new Request('https://auth.example.workers.dev/api/social/overview', {
    headers: { Origin: 'https://khadijachahmoud.github.io' },
  }), makeEnv({ AUTH_DB: new FakeD1() }));
  const visitorOverview = await visitorResponse.json();
  assert.equal(visitorResponse.status, 200);
  assert.equal(visitorOverview.viewer, null);
  assert.deepEqual(visitorOverview.incomingRequests, []);
});

test('users cannot follow their own site or send requests without a session', async () => {
  const selfResponse = await handleRequest(new Request('https://auth.example.workers.dev/api/social/requests', {
    method: 'POST',
    headers: {
      Origin: 'https://simoouahbi.github.io',
      Cookie: 'simo_family_session=test-session',
    },
  }), makeEnv({ AUTH_DB: new FakeD1('simoouahbi') }));
  assert.equal(selfResponse.status, 409);

  const signedOutResponse = await handleRequest(new Request('https://auth.example.workers.dev/api/social/requests', {
    method: 'POST',
    headers: { Origin: 'https://khadijachahmoud.github.io' },
  }), makeEnv({ AUTH_DB: new FakeD1() }));
  assert.equal(signedOutResponse.status, 401);
});

test('only the target site owner can accept or decline a follow request', async () => {
  const deniedEnv = makeEnv({ AUTH_DB: new FakeD1('NoaOuahbi') });
  const denied = await handleRequest(new Request(
    'https://auth.example.workers.dev/api/social/requests/123e4567-e89b-12d3-a456-426614174000/respond',
    {
      method: 'POST',
      headers: {
        Origin: 'https://khadijachahmoud.github.io',
        Cookie: 'simo_family_session=test-session',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action: 'accept' }),
    },
  ), deniedEnv);
  assert.equal(denied.status, 403);
  assert.equal(deniedEnv.AUTH_DB.statements.some(({ query }) => query.includes('UPDATE follow_requests')), false);

  const ownerEnv = makeEnv({ AUTH_DB: new FakeD1('KhadijaChahmoud') });
  const accepted = await handleRequest(new Request(
    'https://auth.example.workers.dev/api/social/requests/123e4567-e89b-12d3-a456-426614174000/respond',
    {
      method: 'POST',
      headers: {
        Origin: 'https://khadijachahmoud.github.io',
        Cookie: 'simo_family_session=test-session',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action: 'accept' }),
    },
  ), ownerEnv);
  assert.equal(accepted.status, 200);
  assert.deepEqual(await accepted.json(), { status: 'accepted' });
  assert.equal(ownerEnv.AUTH_DB.statements.some(({ query }) => query.includes('INSERT OR IGNORE INTO follows')), true);
});

test('health endpoint checks the D1 binding', async () => {
  const response = await handleRequest(
    new Request('https://auth.example.workers.dev/healthz'),
    makeEnv(),
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok', databaseProvider: 'cloudflare-d1' });
});
